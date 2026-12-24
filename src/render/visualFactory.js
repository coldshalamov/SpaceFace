import { wholeHulkVisualForEntity } from '../data/wholeShipVisualIdentity.js';
import { isIntactMawWorksiteBody } from '../missions/mawWorksite.js';
import { buildSiteBankPlateVisual, buildSwarmFortifyVisual } from './swarmFortifyVisuals.js';
import { ironKrakenProfileFor } from '../data/ironKraken.js';
import { createIronKrakenVisual } from './ironKrakenVisuals.js';
import { createIronKrakenWreckVisual, ironKrakenWreckProfileFor } from './ironKrakenWreckVisuals.js';
import { lastShiftPackagedFile } from './lastShiftVisualIdentity.js';
export { lastShiftPackagedFile };
import { buildRigWorkshopBody, isRigWorkshopBody } from '../features/rigWorkshop/view.js';
import { buildLanternWardVisual, isLanternWardBody } from './lanternWardVisuals.js';
import { foundryCoreColor, PORT_FINISH } from './look.js';
import { isOrchardFrame, ORCHARD_FRAME_FILE } from '../data/anvilOrchardIdentity.js';
import { isLatchActor } from './latchNineVisuals.js';
import { isTallyThreeAssessor } from './tallyThreeVisuals.js';
import { isBorrowedVoiceRing } from '../data/borrowedVoiceBody.js';
import { isCeresWorkfleetPlace, ceresWorkfleetPlaceFile } from './ceresWorkfleetVisuals.js';
import { CERES_SHIPBREAK_FILES, isCeresShipbreakSection } from './ceresShipbreakVisuals.js';
import { LAST_SHIFT, lastShiftBodyKey } from '../data/lastShift.js';
import { worldPhase } from './worldFrame.js';
import { resolveTetherCableView } from './masslinePresentation.js';
// Builds Three.js meshes for entities from primitives, deterministic procedural maps, and visual
// libraries that were fully decoded before flight admission. Contract: createVisualFactory() ->
// { build(entity) }
// where build(entity) returns a THREE.Object3D whose +X axis is the ship's nose (the renderer
// sets mesh.rotation.y = -entity.rot, so +X must point forward). Build must NEVER publish a
// substitute identity: unsupported or failed visuals return an invisible diagnostic root.
//
// PERF / CACHING (per the art spec + the renderer's per-entity disposer in renderer.js):
//   disposeObject() in renderer.js disposes geometry+material on entity:destroyed but NOT textures.
//   So we tier the cache:
//     - textures   : cached globally, never disposed (canvas generation is the costly part);
//     - shared geo : cached by key and given a no-op .dispose so the per-entity disposer can't
//                    free a buffer still used by other live entities (the cached set is bounded
//                    and meant to live the whole session);
//     - shared mat : same treatment (clone()'d only when an instance needs unique emissive pulse).
//   Asteroids use a small pool of seeded displacement variants per type (deterministic, bounded)
//   rather than a unique geometry per rock.
import * as THREE from 'three';
import { STEEL, layBoxOnSheet, wearSteelSheet } from './arenaSets/foundrySteelSheet.js';
import { addWorkLamp, foundryThreeValuePost, machinedBoxGeometry, arenaMaterials } from './arenaFinish.js';
import { linkObjectProgramsWhileHidden } from './shaderLinkReporter.js';
import { buildMorrowVisual } from './characters/morrowModel.js';
import { buildVesperVisual } from './characters/vesperModel.js';
import { buildBracketVisual } from './characters/bracketModel.js';
import { buildRavelVisual } from './characters/ravelModel.js';
import { buildSolsticeVisual } from './characters/solsticeModel.js';
import { buildRubricVisual } from './characters/rubricModel.js';
import { buildRuckusVisual } from './characters/ruckusModel.js';
import { buildRuudVisual } from './characters/ruudModel.js';
import { modelTruthMountFractions } from '../data/modelTruth.js';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { mergeCompatibleGeometries } from './geometryMerge.js';
import { getReadyRockSurfaceTextures, rockSurfaceVariantSpec, ROCK_SURFACE_FRESH_BROKEN_SPEC, ROCK_SURFACE_VARIANTS } from './rockSurfaceLibrary.js';
import { getReadyRockFamilies, rockFamilyFor, ROCK_FAMILY_TINT_MIX, ROCK_FAMILY_EMISSIVE_LIFT } from './rockFamilyLibrary.js';
import { isGlassMaterial, proceduralSurfaceKey } from './materials/registry.js';
import { installTriplanarRock, ROCK_TRIPLANAR_FLAT } from './rockTriplanar.js';
import { getReadyVolatileSurface, preloadVolatileSurface } from './volatileSurfaceLibrary.js';
import { preloadSurveyorSurface, surveyorSurfaceRendererLifecycle } from './surveyorSurfaceLibrary.js';
import {
  COMMON_ROCK_MATERIAL_ROLES,
  COMMON_ROCK_MINERAL_SHEEN,
  COMMON_ROCK_UV_TRANSFORMS,
  COMMON_ROCK_VARIANTS,
  displacementScalar as geologyDisplacement,
  familySilhouette as geologyFamilySilhouette,
  silhouetteRadius as geologySilhouetteRadius,
  surfaceResponse as geologySurfaceResponse,
} from './objectSpaceGeology.js';
import { configurePlanarAdditiveMaterial } from './planarAdditivePolicy.js';
import { holdStaticBatchGeometry, releaseStaticBatchGeometryForObject, retainStaticBatchGeometryForObject } from './staticBatchGeometryCache.js';
import { SHARED_MATERIAL_ROLE, stampSharedMaterialRole } from './sharedMaterialRoles.js';
import { canonicalizeObjectSurfaceProgramKeys, canonicalizeObjectSurfaceProgramKeysSteps, installIllustratedSurface } from './illustratedSurface.js';
import { prepareHullLayoutGeometry } from './illustratedHullLayout.js';
import { stencilPayloadFor } from './illustratedStencils.js';
import { opticCellGeometry, opticCellBodyMaterial, opticCellKindOf, dressOpticCell, opticCellPoolResources, registerCommonRockPbrConfigure } from './opticCellPresentation.js';
import { buildPlanetSiteVisual } from './planetSiteVisual.js'; // PQ-013 colossal planet-site body
import { buildFaunaMesh } from './faunaVisuals.js'; // Alien Ecology program — organic fauna bodies
import { buildNurseryMineralRib } from './veilRayNurseryVisuals.js';
import { buildMachineMesh } from './machineVisuals.js'; // Verge-Layer machines — pale procedural bodies
import { buildFoldAberrantVisual, buildFoldPayloadVisual } from './foldAberrantVisual.js';
import { detachBoundaryResolvingMarker, installBoundaryResolvingMarker } from './visualOverrides.js';
import { cloneMaterialPreservingShaderHooks, cloneObjectPreservingUserData } from './materialClone.js';
import { installWreckBurntPlate } from './authoredMaterialProfiles.js';
import { freezeStaticChildMatrices, freezeStaticChildMatricesSteps, freezeStaticTransformRootMarked, updateMatrixWorldSteps } from './staticChildMatrices.js';
import {
  makeNoiseTexture, makeGreebleTexture, makeHullPanelTexture,
  makeHullNormalMap, makeGreebleDetailTexture, makeDecalSheet,
  makeGrimeTexture, makePatchTexture, makeNoseArtTexture,
} from './canvasTextures.js';
import { hydrateCanvasTextures, installHydratedTextures, persistCanvasTexture, storeStats } from './canvasTextureStore.js';
import { FACTION_PALETTES, SHIP_RECIPES, WEAR_BY_CLASS, civilLiveryDecalId, paintProfileFor, paintDecalForPersonality, PLAYER_NOSE_ART, wearClassFor } from '../data/palettes.js';
import { paletteWithShipAppearance, resolveShipDecal } from '../core/shipAppearance.js';
import { SHIPS } from '../data/ships.js';
import { WEAPONS } from '../data/weapons.js';
import { MODULES } from '../data/modules.js';
import { commodityPresentationFor } from '../data/commodities.js';
import { SITE_MACHINE_BY_ID } from '../data/sites.js';
import { buildPickupGeometry, pickupShapeForCommodity } from './pickupShapes.js';
import { isSurvivorPodEntity, MAYDAY_LAMP_COLOR, MAYDAY_LAMP_CORE_COLOR } from './survivorPodVisual.js';
import { worthTierFor, worthReadFor } from './pickupWorthRead.js';
import {
  PICKUP_KIND,
  isRepairCanisterEntity,
  isPowerChargeEntity,
  isScrapPickupEntity,
} from '../core/pickupKind.js';
import { PICKUP_ROLE, buildPickupRoleGeometry, pickupRoleForEntity } from './vfx/fragmentFamilies.js';
import { FACTION_PERSONALITY_BY_ID } from '../data/factions.js';
import { configureMaterialLibrary } from './materialLibrary.js';
import { yieldToBrowser, yieldToNextPresent } from './residencyManager.js';
import { notePacedFrameSpend, pacedFrameSpend, PACED_FRAME_BUDGET_MS } from './decodeTasks.js';
import { createEnergyMaterial } from './energy/energyMaterials.js';
import * as kit from './ships/shipKit.js';
import { applyProjectedDetailLod, attachStationHlod, isFarDetailSurface } from './hlod.js';
import { attachLodState } from './lod.js';
import { loadAuthoredPart } from './assetLoader.js';
import {
  isFlightStaticPackageObject,
  isFlightStaticRenderPackageEligible,
  materializeFlightStaticPackagePrimitivesSteps,
  disposeDetachedPackagedGroupSteps,
} from './renderPackageLoader.js';
import {
  isPackageGeometryDetached,
  preparePackageGeometryForBinding,
  retainPackageGeometryCpu,
} from './packageCpuDetach.js';
import { attachAuthoredMotionDriver, bindInstanceMotion, bindInstanceMotionSteps } from './authoredMotion.js';
import { createReadyPackagedBodyCache, readyBodyMaterialSource } from './readyPackagedBodies.js';
import { WRECK_PACKAGED_FILES, WRECK_PART_FILES } from './bodyAdmissionFamilies.js';
import { hullHalfFor, HULL_HALVES } from '../data/hullHalves.js';
import { applyFractureStripe } from './illustratedLivery.js';
import { getAssetResidency } from './residencyManager.js';
import { primeDrawnCullStamps, installVisualBounds, invalidateVisualBounds } from './visualCullRadius.js';
import {
  admissionOwnerInactive,
  authoredAdmissionRetriableStatus,
  AUTHORED_ADMISSION_RETRY_MAX,
  authoredReadmissionStatus,
  boundaryLiveEntity,
  carryAdmittedOnceStamp,
  markAuthoredBoundaryForReadmission,
  prepareAuthoredVisualPipelines,
  queuePacedDetachedTeardown,
  releaseBoundaryResidency,
  registerOwnerRelease,
  residencyOptionsForBoundary,
  staleAuthoredRunVerdict,
  waitForOpeningGraphPublicationRelease,
  wholeShipVisualForEntity,
  kestrelWearsPersonalMark,
  paletteFor,
  wearLivePaint,
} from './partsLibrary.js';
import { interactionProfileForEntity } from '../data/entityInteractionProfiles.js';
import { resolveCollisionProxyManifest, effectiveCorridorBearingDeg } from '../data/collisionProxyManifests.js';
import { foundryPlateShape } from '../data/foundryPlate.js';
import { foundryFurnitureShape } from '../data/foundryFurniture.js';
import { createFoundryBankSurface } from './foundryBankSurface.js';
import { resolveWeaponPresentationFamily } from './vfxProfiles.js';
import { boltHueFor } from './weapons/boltHue.js';
import { engineGlowForSilhouette } from '../data/enemyEngineGlow.js';
import { SWARM_BROOD_FAMILIES, swarmBroodFamily } from '../data/swarmBrood.js';
import { SWARM_BROOD_LATE_FAMILIES, swarmBroodLateFamily } from '../data/swarmBroodLate.js';
import { ROCK_SIZE_CLASSES } from '../data/rockSubstances.js';
import { foundryGeologyRecipes } from '../runtime/representativeCombatActors.js';

// ---------------------------------------------------------------------------------------------
// Lookups + palette resolution
// ---------------------------------------------------------------------------------------------
const SHIP_BY_ID = new Map(SHIPS.map((s) => [s.id, s]));
const WPN_BY_ID = new Map(WEAPONS.map((w) => [w.id, w]));
const MOD_BY_ID = new Map(MODULES.map((m) => [m.id, m]));

// Player cyan / hostile red; otherwise the faction palette (else a neutral fallback).
const PLAYER_PAL = { hull: '#9fb2c8', accent: '#39d0ff', emissive: '#39d0ff', thruster: '#7fe0ff' };
const HOSTILE_PAL = { hull: '#5a3038', accent: '#ff3b30', emissive: '#ff5470', thruster: '#ff7a3c' };
const NEUTRAL_PAL = { hull: '#6b7280', accent: '#b0b8c4', emissive: '#9fb2c8', thruster: '#aebfd6' };

// The renderer injects the baked PMREM nebula env-map here (setEnvMapForShips) so chrome/authority
// hulls can mirror the actual space around them. Null until the bake completes — chrome then falls
// back to high-metalness matte, which is still a clean-shiny read, just not mirror.
let SHIP_ENV_MAP = null;
export function setEnvMapForShips(env) {
  SHIP_ENV_MAP = env;
  // Materials minted before a relight keep the previous PMREM render-target texture — which the
  // bake then disposes, leaving stale/black reflections on the next mount. Re-point every cached
  // env-mapped material; scene-attached materials are swept separately by replaceSceneEnvMap.
  for (const material of _mat.values()) {
    if (material && material.envMap && material.envMap !== env) {
      material.envMap = env;
      material.needsUpdate = true;
    }
  }
}

// Resolve the colors + the paint profile (grime/chrome/nose-art) for an entity. The profile comes
// from the faction's `personality`, so the dirty-outlaw vs clean-authority look is data-driven and
// self-applies to every NPC; personal markings are resolved separately from the faction finish.
export function resolvePalette(e) {
  const factionPersonality = FACTION_PERSONALITY_BY_ID.get(e.factionId);
  const personality = factionPersonality || 'independent';
  // paintProfileFor returns shared faction recipe data. Entity wear is presentation state, so keep
  // it local instead of leaking one ship's wear into every later ship from the same manufacturer.
  const profile = { ...paintProfileFor(personality) };
  let colors;
  if (e.team === 0) colors = PLAYER_PAL;
  else if (e.team === 1) colors = HOSTILE_PAL;
  else {
    const fp = e.factionId && FACTION_PALETTES[e.factionId];
    colors = fp
      ? { hull: fp.hull, accent: fp.accent || fp.primary, emissive: fp.emissive || fp.primary, thruster: fp.thruster || fp.accent }
      : NEUTRAL_PAL;
  }
  // Row 490 (CRAFT-READ): a hostile's drive glow is its role read — the silhouette family picks
  // the burn colour so a stranger names the role before any ring exists. Never mutate the shared
  // PAL constants; clone once the glow applies.
  const roleGlow = e.data && engineGlowForSilhouette(e.data.silhouette);
  if (roleGlow && roleGlow !== colors.thruster) colors = { ...colors, thruster: roleGlow };
  const appearance = paletteWithShipAppearance(e, colors);
  if (Number.isFinite(Number(appearance.wear))) profile.grime = appearance.wear;
  const factionDecal = paintDecalForPersonality(personality);
  const ownedDecal = resolveShipDecal(e, appearance.decalId);
  const livery = !ownedDecal && (e.type === 'ship' || e.type === 'freighter')
    && wearClassFor(e, { personality: factionPersonality }) === 'civil_trader'
    ? civilLiveryDecalId(e.factionId, factionDecal) : null;
  if (livery) {
    profile.grime = WEAR_BY_CLASS.civil_trader;
    profile.patches = 0;
  }
  const decalId = ownedDecal || livery || factionDecal || undefined;
  return Object.assign({}, appearance, { profile, isPlayer: e.isPlayer === true, ownedDecal: !!ownedDecal, decalId });
}

// Stable hash from an entity id (number or string) → small int, for seeding per-entity variety.
function hashId(id) {
  let h = 2166136261;
  const s = String(id);
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0);
}

// Map a ship def to its visual silhouette family. Prefers the per-hull `visuals.family` (the
// overhaul's source of truth) and falls back to the role→family mapping for any def lacking one.
function familyFor(defId) {
  const def = SHIP_BY_ID.get(defId);
  if (def && def.visuals && def.visuals.family) return def.visuals.family;
  const role = def && def.role;
  switch (role) {
    case 'fighter': case 'interceptor': return 'fighter';
    case 'freighter': case 'heavy_hauler': return 'freighter';
    case 'mining': case 'mining_barge': return 'miner';
    case 'corvette': case 'gunship': return 'frigate';
    case 'battlecruiser': case 'flagship': return 'capital';
    case 'explorer': case 'multirole': return 'multirole';
    case 'starter': return 'scout';
    default: return 'multirole';
  }
}

// Resolve the visual tier row for a loadout. Tier = sum of fitted module/weapon tiers; pick the
// highest tier row whose minTier the loadout meets (default Mk.I at row 0). NPCs (which bypass the
// fittings path) set data.visualTier to force a tier by danger level instead. Returns {name,hints}.
function tierForLoadout(defId, fittings, visualTierOverride) {
  const def = SHIP_BY_ID.get(defId);
  const rows = def && def.visuals && def.visuals.tiers;
  if (!rows || !rows.length) return { name: 'Mk.I', hints: {} };
  // explicit override (NPC danger scaling) wins over loadout sum
  if (typeof visualTierOverride === 'number' && visualTierOverride > 0) {
    let chosen = rows[0];
    for (const r of rows) if (visualTierOverride >= (r.minTier || 0)) chosen = r;
    return chosen;
  }
  let sum = 0;
  if (fittings && fittings.length) {
    for (const fid of fittings) {
      if (!fid) continue;
      const d = WPN_BY_ID.get(fid) || MOD_BY_ID.get(fid);
      if (d && typeof d.tier === 'number') sum += d.tier;
    }
  }
  let chosen = rows[0];
  for (const r of rows) if (sum >= (r.minTier || 0)) chosen = r;
  return chosen;
}

// Summarize the fitted loadout into the props the builder needs to place. Reads e.data (fittings +
// weapons + miningBeam) which the ships system keeps in sync (incl. NPC weapon backfill).
function loadoutProps(e) {
  const data = e.data || {};
  const fittings = data.fittings || [];
  const def = SHIP_BY_ID.get(data.defId);
  const slots = def && def.slots;
  // engines: count + class from fitted engine modules (topSpeed proxy for nozzle size)
  let engineClass = 0, engineCount = 0;
  // mining fitted?
  let hasMining = false, miningTier = 0;
  // utility count (antennas/sensors)
  let utilityCount = 0;
  if (slots) {
    for (const t of ['engine', 'mining', 'utility']) {
      const arr = slots[t] || [];
      for (let i = 0; i < arr.length; i++) {
        const fid = fittings[i + slotOffset(slots, t)];
        if (!fid) continue;
        const d = MOD_BY_ID.get(fid) || WPN_BY_ID.get(fid);
        if (!d) continue;
        if (t === 'engine') { engineCount++; engineClass = Math.max(engineClass, (d.mods && d.mods.topSpeed) || 60); }
        else if (t === 'mining') { hasMining = true; miningTier = Math.max(miningTier, d.tier || 1); }
        else if (t === 'utility') { utilityCount++; }
      }
    }
  }
  // mining beam can also be implied by data.miningBeam (player default mk1) even without a module
  if (!hasMining && data.miningBeam) { hasMining = true; miningTier = Math.max(miningTier, 1); }
  return { engineClass, engineCount, hasMining, miningTier, utilityCount };
}
// offset of a slot-type group within buildSlotList order (weapon,shield,engine,cargo,mining,utility)
function slotOffset(slots, type) {
  const order = ['weapon', 'shield', 'engine', 'cargo', 'mining', 'utility'];
  let off = 0;
  for (const t of order) { if (t === type) return off; off += (slots[t] || []).length; }
  return off;
}

// ---------------------------------------------------------------------------------------------
// Cache singleton (shared across all factory instances for max GPU resource reuse)
// ---------------------------------------------------------------------------------------------
const _tex = new Map();
const _geo = new Map();
const _mat = new Map();
const _pendingVolatileMaterials = new Set();

// One counter for every build() throw that sank to the generic fallback. Play never logs it;
// world-stills and ui-bench print it so a broken builder cannot hide as a quiet scene. The
// global mirror exists only because those harnesses read it from a browser page.
export const visualFactoryFallbackCount = { count: 0 };
if (typeof globalThis !== 'undefined') globalThis.__SF_VISUAL_FALLBACK_COUNT__ = visualFactoryFallbackCount;

// Procedural-texture persistence (B5): the store hydrates while the loading screens play and
// getTexture serves from it; any key that loses the race (or the first boot ever) builds and
// backfills. Same pixels by construction — the store keeps lossless PNG of the seeded build.
const _storedTex = new Map();
let prefetchActive = true;

// Ownership transfers to _tex on use. Only unclaimed bitmaps can be closed
// on return to title, since a retained material can still reference its map.
export function releaseCanvasPrefetch() {
  prefetchActive = false;
  for (const t of _storedTex.values()) {
    t.dispose();
    t.image?.close?.();
  }
  _storedTex.clear();
}
// The predicate spends no bitmap decode on a key this boot already owns (fresh-built
// or already retained); installHydratedTextures rechecks ownership when the decoded
// set lands, releasing any hydrated texture that lost the decode race instead of
// discarding it with its ImageBitmap still open.
hydrateCanvasTextures((key) => prefetchActive && !_tex.has(key) && !_storedTex.has(key)).then((stored) => {
  // Keys already built this boot keep their fresh texture; the rest waits in the
  // store map for getTexture to serve them.
  installHydratedTextures(stored, _tex, _storedTex);
  if (!prefetchActive) releaseCanvasPrefetch();
}).catch(() => { /* an unreadable store behaves like an empty one */ });

function noDispose(obj) { obj.dispose = () => {}; return obj; }

// Cosmetic clock (seconds) for self-animation, read inside onBeforeRender by spinning gems,
// blinking nav lights and engine flicker. The live renderer pushes the WorldFrame's moment each
// prepareFrame so these hold still with the world (pause, hit-stop, a held frame). Null (benches,
// tests, stages that never run prepareFrame) reads the world phase clock instead.
let _presentationNow = null;

export function setFactoryPresentationNow(seconds) {
  _presentationNow = Number.isFinite(seconds) ? seconds : null;
}
/** Read-only probe for tests: the presentation lane the renderer last pushed (null = wall clock). */
export function factoryPresentationNow() {
  return _presentationNow;
}

// The render layer reports facts the simulation must own instead of writing them
// into entity.data (snapshotEntity hashes data; worker-lane entities are read-only
// mirrors). 'wreck:ruptureFired' is forwarded to the sim lane, where
// aftermathWrecks stamps the durable latch that wreck markers persist.
let eventBus = null;
export function setFactoryEventBus(bus) {
  eventBus = bus && typeof bus.emit === 'function' ? bus : null;
}

// Local suppression for the sim-stamped latch's transit: the durable truth is
// entity.data.fractureRuptureFired (sim-owned), but the worker lane only ships
// data at spawn — a live piece that re-admits before a respawn must still skip a
// second kick. Records key on id + occupantGeneration so a recycled id cannot
// inherit a dead occupant's latch, and the root stamp covers same-root retries.
const ruptureClipFiredById = new Map();

function ruptureClipAlreadyFired(entity, root) {
  const data = entity && entity.data;
  if (data && data.fractureRuptureFired === true) return true;
  if (root && root.userData && root.userData.fractureRuptureFired === true) return true;
  const generation = entity && entity.occupantGeneration;
  return generation != null && ruptureClipFiredById.get(entity.id) === generation;
}

export function stampRuptureClipFired(entity, root) {
  invalidateVisualBounds(root);
  const generation = entity && entity.occupantGeneration;
  if (entity && generation != null) ruptureClipFiredById.set(entity.id, generation);
  if (root && root.userData) root.userData.fractureRuptureFired = true;
  if (eventBus) {
    eventBus.emit('wreck:ruptureFired', {
      id: entity && entity.id,
      entityId: entity && entity.id,
      occupantGeneration: generation ?? null,
      fired: true,
    });
  }
}

// The orphaned-commit path restores the latch so a later admission of the same
// piece re-fires its kick: unwind the local stamps and report the reversal —
// the sim clears its durable flag so marker write-back never saw a false fire.
export function unstampRuptureClipFired(entity, root) {
  invalidateVisualBounds(root);
  const generation = entity && entity.occupantGeneration;
  if (entity && generation != null && ruptureClipFiredById.get(entity.id) === generation) {
    ruptureClipFiredById.delete(entity.id);
  }
  if (root && root.userData) root.userData.fractureRuptureFired = false;
  if (eventBus) {
    eventBus.emit('wreck:ruptureFired', {
      id: entity && entity.id,
      entityId: entity && entity.id,
      occupantGeneration: generation ?? null,
      fired: false,
    });
  }
}
function nowSec() {
  if (_presentationNow != null) return _presentationNow;
  return worldPhase();
}

// Recipe lookup with safe fallback so a missing/unknown defId never throws.
function recipeFor(defId) {
  return (defId && SHIP_RECIPES[defId]) || { engineCount: 2, wingSpan: 0.8, panelCount: 12, detailLevel: 2, antennaCount: 1 };
}

function getTexture(key, build) {
  let t = _storedTex.get(key);
  if (t) {
    _storedTex.delete(key);
    storeStats.served += 1;
  } else {
    t = _tex.get(key);
  }
  if (!t) {
    t = build();
    storeStats.built += 1;
    persistCanvasTexture(key, t);
  }
  _tex.set(key, t);
  return t;
}

// Wire the material library (graphics spec Workstream A) so its named roles
// (bodyPrimary / trim / glass / hazard / reward / emissiveSignal / ...) can pull the same
// procedural canvas textures this factory caches. Injected once at module load; the library
// degrades gracefully to plain-color materials if a builder is missing.
configureMaterialLibrary({
  cache: (key, make) => getTexture(key, make),
  hullPanel: (opts) => makeHullPanelTexture(opts),
  greeble: (opts) => makeGreebleTexture(opts),
  noise: (opts) => makeNoiseTexture(opts),
  hullNormal: (opts) => makeHullNormalMap(opts),
  decal: (opts) => makeDecalSheet(opts),
});
function getGeometry(key, build) {
  let g = _geo.get(key);
  if (!g) { g = noDispose(build()); _geo.set(key, g); }
  return g;
}
function getMaterial(key, build) {
  let m = _mat.get(key);
  if (!m) {
    m = noDispose(build());
    // Procedural rocks, worksite fittings and faction-built hulls share the same illustrated
    // lighting as release models. Their own geology/texture hooks are already installed here.
    installIllustratedSurface(m);
    _mat.set(key, m);
  }
  return m;
}

// Merge safe opaque child meshes under the same parent/material. This keeps the authored primitive
// look intact while turning many repeated hull plates, vents, spars, and caps into a few draw calls.
const BATCH_MIN_MESHES = 2;
const _batchInv = new THREE.Matrix4();
const _batchLocal = new THREE.Matrix4();
const _batchNormal = new THREE.Matrix3();
const _batchPos = new THREE.Vector3();
const _batchNrm = new THREE.Vector3();

export function optimizeStaticBatchesForRoot(root) {
  optimizeStaticBatches(root);
  mergeRigidOpaqueAcrossRoot(root);
  return root;
}

/**
 * Merge rigid opaque leaves across the whole root by material, not just siblings.
 * A unique station like Helios has ~12 materials and 100+ plates under many parents;
 * per-parent merge cannot collapse that. Far-detail (greeble/decal) stays in its own
 * bucket so projected HLOD can still hide it.
 */
export function mergeRigidOpaqueAcrossRoot(root) {
  if (!root) return { groups: 0, mergedMeshes: 0, sourceMeshes: 0 };
  root.updateMatrixWorld(true);
  const groups = new Map();
  root.traverse((obj) => {
    if (!isBatchCandidate(obj)) return;
    if (obj.userData && obj.userData.spacefaceSocket) return;
    const far = isFarDetailSurface(obj) ? 'far' : 'body';
    const key = `${far}|${batchKey(obj, root)}`;
    let rec = groups.get(key);
    if (!rec) {
      rec = {
        parent: root,
        material: obj.material,
        renderOrder: obj.renderOrder || 0,
        far,
        meshes: [],
        vertexCount: 0,
      };
      groups.set(key, rec);
    }
    rec.meshes.push(obj);
    const pos = obj.geometry.getAttribute('position');
    rec.vertexCount += obj.geometry.index ? obj.geometry.index.count : (pos ? pos.count : 0);
  });

  let mergedMeshes = 0;
  let sourceMeshes = 0;
  for (const rec of groups.values()) {
    if (rec.meshes.length < BATCH_MIN_MESHES || rec.vertexCount <= 0) continue;
    let mergedMesh;
    try {
      const geometry = mergeMeshGeometries(rec);
      if (!geometry) continue;
      mergedMesh = new THREE.Mesh(geometry, rec.material);
      retainStaticBatchGeometryForObject(mergedMesh);
      mergedMesh.name = rec.far === 'far' ? 'sf-static-merge-far' : 'sf-static-merge-body';
      mergedMesh.renderOrder = rec.renderOrder;
      mergedMesh.userData.staticMerge = true;
      mergedMesh.userData.spacefaceTags = rec.far === 'far' ? { greeble: true } : {};
      if (rec.meshes.some((m) => m.castShadow)) mergedMesh.castShadow = true;
      if (rec.meshes.some((m) => m.receiveShadow)) mergedMesh.receiveShadow = true;
      rec.parent.add(mergedMesh);
      for (const mesh of rec.meshes) {
        if (mesh.parent) mesh.parent.remove(mesh);
        releaseStaticBatchGeometryForObject(mesh);
      }
      mergedMeshes += 1;
      sourceMeshes += rec.meshes.length;
    } catch (_) {
      if (mergedMesh && mergedMesh.parent) mergedMesh.parent.remove(mergedMesh);
      releaseStaticBatchGeometryForObject(mergedMesh);
      if (mergedMesh && mergedMesh.geometry
        && !(mergedMesh.geometry.userData && mergedMesh.geometry.userData.spacefaceSharedAsset)) {
        mergedMesh.geometry.dispose();
      }
    }
  }
  return { groups: groups.size, mergedMeshes, sourceMeshes };
}

function freezeStaticPresentation(root, options = {}) {
  // merge:false keeps every child on its shared cached geometry. The per-entity merge produces a
  // unique sf-static-merge buffer per build, which a mid-round spawn then pays as a first-draw
  // upload inside the fight; shared children upload once at warm time and never again.
  if (options.merge !== false) optimizeStaticBatchesForRoot(root);
  freezeStaticChildMatrices(root);
  // The root itself only transforms at mount/seat/repose — those writers call updateMatrix()
  // through the matrixAutoUpdate === false dirty hook (PERF-59).
  freezeStaticTransformRootMarked(root);
  return root;
}

function optimizeStaticBatches(root) {
  if (!root) return root;
  root.updateMatrixWorld(true);

  const groups = new Map();
  root.traverse((obj) => {
    if (!isBatchCandidate(obj)) return;
    const parent = obj.parent;
    if (!parent) return;
    const key = batchKey(obj, parent);
    let rec = groups.get(key);
    if (!rec) {
      rec = {
        parent,
        material: obj.material,
        renderOrder: obj.renderOrder || 0,
        meshes: [],
        vertexCount: 0,
      };
      groups.set(key, rec);
    }
    rec.meshes.push(obj);
    const pos = obj.geometry.getAttribute('position');
    rec.vertexCount += obj.geometry.index ? obj.geometry.index.count : (pos ? pos.count : 0);
  });

  for (const rec of groups.values()) {
    if (rec.meshes.length < BATCH_MIN_MESHES || rec.vertexCount <= 0) continue;
    let mergedMesh;
    try {
      const geometry = mergeMeshGeometries(rec);
      if (!geometry) continue;
      mergedMesh = new THREE.Mesh(geometry, rec.material);
      retainStaticBatchGeometryForObject(mergedMesh);
      mergedMesh.name = 'sf-static-merge';
      mergedMesh.renderOrder = rec.renderOrder;
      mergedMesh.userData.staticMerge = true;
      if (rec.meshes.some((mesh) => isFarDetailSurface(mesh))) {
        mergedMesh.userData.spacefaceTags = { greeble: true };
      }
      // GR-2: preserve shadow intent across the merge. If ANY source mesh was a shadow caster or
      // receiver, the merged mesh inherits it — otherwise optimizeStaticBatches would silently strip
      // the per-mesh receiveShadow/castShadow flags set by the builders (station pads, asteroid rock).
      if (rec.meshes.some((m) => m.castShadow)) mergedMesh.castShadow = true;
      if (rec.meshes.some((m) => m.receiveShadow)) mergedMesh.receiveShadow = true;
      rec.parent.add(mergedMesh);
      for (const mesh of rec.meshes) {
        rec.parent.remove(mesh);
        releaseStaticBatchGeometryForObject(mesh);
      }
    } catch (_) {
      if (mergedMesh && mergedMesh.parent) mergedMesh.parent.remove(mergedMesh);
      releaseStaticBatchGeometryForObject(mergedMesh);
      if (mergedMesh && mergedMesh.geometry
        && !(mergedMesh.geometry.userData && mergedMesh.geometry.userData.spacefaceSharedAsset)) {
        mergedMesh.geometry.dispose();
      }
    }
  }

  return root;
}

function isBatchCandidate(obj) {
  if (!obj || !obj.isMesh || obj.isBatchedMesh || obj.isInstancedMesh) return false;
  if (isFlightStaticPackageObject(obj)) return false;
  if (obj.userData?.contactShadowReceiver === true) return false;
  if (obj.onBeforeRender && obj.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender) return false;
  if (obj.children && obj.children.length) return false;
  const g = obj.geometry, m = obj.material;
  if (!g || !g.getAttribute || !g.getAttribute('position')) return false;
  if (!m || Array.isArray(m) || m.transparent || m.alphaTest > 0) return false;
  if (!(m.isMeshStandardMaterial || m.isMeshPhysicalMaterial || m.isMeshBasicMaterial || m.isMeshPhongMaterial || m.isMeshLambertMaterial)) return false;
  return true;
}

// The merged sf-static-merge output is byte-identical across same-spec builds (source geometries
// are getGeometry-cached and subtree transforms are deterministic), so key it by content and share
// one BufferGeometry: the warm compose uploads it once and later same-spec entities draw resident
// buffers instead of paying a first-draw upload mid-round.
const _staticMergeGeometryCache = new Map();
const STATIC_MERGE_CACHE_LIMIT = 128;
// SIM-WASTE-1: a merge is a real geometry build. Count misses/evictions so a surprise rebuild
// rate can be attributed to this cache instead of guessed at.
const _staticMergeGeometryStats = { builds: 0, hits: 0, misses: 0, evictions: 0 };
export function staticMergeGeometryCacheStats() {
  return { ..._staticMergeGeometryStats, size: _staticMergeGeometryCache.size };
}

function rememberStaticMergeGeometry(signature, geometry) {
  if (_staticMergeGeometryCache.has(signature)) return;
  const release = holdStaticBatchGeometry(geometry);
  if (_staticMergeGeometryCache.size >= STATIC_MERGE_CACHE_LIMIT) {
    const oldestKey = _staticMergeGeometryCache.keys().next().value;
    const oldest = _staticMergeGeometryCache.get(oldestKey);
    _staticMergeGeometryCache.delete(oldestKey);
    oldest.release();
    _staticMergeGeometryStats.evictions++;
  }
  _staticMergeGeometryStats.builds++;
  _staticMergeGeometryCache.set(signature, { geometry, release });
}

function mergeMeshGeometries(rec) {
  const first = rec.meshes[0].geometry;
  const attrNames = Object.keys(first.attributes).sort();
  const attrDefs = attrNames.map((name) => {
    const attr = first.getAttribute(name);
    return { name, itemSize: attr.itemSize, normalized: attr.normalized, Ctor: attr.array.constructor };
  });

  // Signature pass: the merged bytes are a pure function of each source geometry plus its
  // parent-relative transform. Identical builds therefore share the cached merge.
  _batchInv.copy(rec.parent.matrixWorld).invert();
  const sigParts = [first.uuid, String(rec.meshes.length)];
  for (const mesh of rec.meshes) {
    _batchLocal.multiplyMatrices(_batchInv, mesh.matrixWorld);
    sigParts.push(mesh.geometry.uuid);
    sigParts.push(Array.prototype.join.call(_batchLocal.elements, ','));
  }
  const signature = sigParts.join('|');
  const cached = _staticMergeGeometryCache.get(signature);
  if (cached) {
    _staticMergeGeometryStats.hits++;
    _staticMergeGeometryCache.delete(signature);
    _staticMergeGeometryCache.set(signature, cached);
    return cached.geometry;
  }
  _staticMergeGeometryStats.misses++;

  // The old merge expanded every indexed triangle into three distinct vertices. Stations and
  // place props often use cylinders, spheres and rings, so that multiplied their resident
  // attributes and repeated their vertex work after the merge had reduced draw calls. Compact
  // only referenced source vertices, then retain the original triangle order with one index.
  // Non-indexed meshes can join the same batch: their vertices receive sequential indices.
  // Keep the old non-indexed output when an index would be larger than the bytes it saves.
  const remaps = new Array(rec.meshes.length);
  let uniqueVertices = 0;
  let hasIndexedMesh = false;
  for (let mi = 0; mi < rec.meshes.length; mi++) {
    const geometry = rec.meshes[mi].geometry;
    const position = geometry.getAttribute('position');
    const index = geometry.index;
    if (!index) {
      uniqueVertices += position.count;
      continue;
    }
    hasIndexedMesh = true;
    const remap = new Uint32Array(position.count);
    let count = 0;
    for (let i = 0; i < index.count; i++) {
      const original = index.getX(i);
      if (remap[original] === 0) remap[original] = ++count;
    }
    remaps[mi] = remap;
    uniqueVertices += count;
  }
  const indexBytes = uniqueVertices > 65535 ? 4 : 2;
  const bytesPerVertex = attrDefs.reduce((bytes, def) => bytes + def.itemSize * def.Ctor.BYTES_PER_ELEMENT, 0);
  const indexed = hasIndexedMesh
    && uniqueVertices * bytesPerVertex + rec.vertexCount * indexBytes < rec.vertexCount * bytesPerVertex;
  const count = indexed ? uniqueVertices : rec.vertexCount;
  const arrays = new Map();
  for (const def of attrDefs) arrays.set(def.name, new def.Ctor(count * def.itemSize));

  if (indexed) {
    const mergedIndex = indexBytes === 2 ? new Uint16Array(rec.vertexCount) : new Uint32Array(rec.vertexCount);
    let vertexBase = 0;
    let indexWrite = 0;
    for (let mi = 0; mi < rec.meshes.length; mi++) {
      const mesh = rec.meshes[mi];
      const g = mesh.geometry;
      const index = g.index;
      const sourceCount = g.getAttribute('position').count;
      const remap = remaps[mi];
      const sources = attrDefs.map((def) => g.getAttribute(def.name));
      const destinations = attrDefs.map((def) => arrays.get(def.name));
      _batchLocal.multiplyMatrices(_batchInv, mesh.matrixWorld);
      _batchNormal.getNormalMatrix(_batchLocal);
      let meshVertices = 0;
      for (let sourceIndex = 0; sourceIndex < sourceCount; sourceIndex++) {
        const mapped = remap ? remap[sourceIndex] : sourceIndex + 1;
        if (mapped === 0) continue;
        meshVertices++;
        const vertex = vertexBase + mapped - 1;
        for (let ai = 0; ai < attrDefs.length; ai++) {
          const def = attrDefs[ai], src = sources[ai], dst = destinations[ai];
          const offset = vertex * def.itemSize;
          if (def.name === 'position') {
            _batchPos.fromBufferAttribute(src, sourceIndex).applyMatrix4(_batchLocal);
            dst[offset] = _batchPos.x; dst[offset + 1] = _batchPos.y; dst[offset + 2] = _batchPos.z;
          } else if (def.name === 'normal') {
            _batchNrm.fromBufferAttribute(src, sourceIndex).applyNormalMatrix(_batchNormal);
            dst[offset] = _batchNrm.x; dst[offset + 1] = _batchNrm.y; dst[offset + 2] = _batchNrm.z;
          } else {
            for (let c = 0; c < def.itemSize; c++) dst[offset + c] = src.getComponent(sourceIndex, c);
          }
        }
      }
      const length = index ? index.count : sourceCount;
      for (let i = 0; i < length; i++) {
        mergedIndex[indexWrite++] = vertexBase + (index ? remap[index.getX(i)] - 1 : i);
      }
      vertexBase += meshVertices;
    }
    const geometry = new THREE.BufferGeometry();
    for (const def of attrDefs) {
      geometry.setAttribute(def.name, new THREE.BufferAttribute(arrays.get(def.name), def.itemSize, def.normalized));
    }
    geometry.setIndex(new THREE.BufferAttribute(mergedIndex, 1));
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    rememberStaticMergeGeometry(signature, geometry);
    return geometry;
  }

  let write = 0;
  for (const mesh of rec.meshes) {
    const g = mesh.geometry;
    const index = g.index;
    const count = index ? index.count : g.getAttribute('position').count;
    _batchLocal.multiplyMatrices(_batchInv, mesh.matrixWorld);
    _batchNormal.getNormalMatrix(_batchLocal);

    for (let i = 0; i < count; i++) {
      const srcIndex = index ? index.getX(i) : i;
      for (const def of attrDefs) {
        const src = g.getAttribute(def.name);
        const dst = arrays.get(def.name);
        const offset = write * def.itemSize;
        if (def.name === 'position') {
          _batchPos.fromBufferAttribute(src, srcIndex).applyMatrix4(_batchLocal);
          dst[offset] = _batchPos.x; dst[offset + 1] = _batchPos.y; dst[offset + 2] = _batchPos.z;
        } else if (def.name === 'normal') {
          _batchNrm.fromBufferAttribute(src, srcIndex).applyNormalMatrix(_batchNormal);
          dst[offset] = _batchNrm.x; dst[offset + 1] = _batchNrm.y; dst[offset + 2] = _batchNrm.z;
        } else {
          for (let c = 0; c < def.itemSize; c++) dst[offset + c] = src.getComponent(srcIndex, c);
        }
      }
      write++;
    }
  }

  const geometry = new THREE.BufferGeometry();
  for (const def of attrDefs) {
    geometry.setAttribute(def.name, new THREE.BufferAttribute(arrays.get(def.name), def.itemSize, def.normalized));
  }
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  rememberStaticMergeGeometry(signature, geometry);
  return geometry;
}

function batchKey(obj, parent) {
  const g = obj.geometry;
  const attrs = Object.keys(g.attributes).sort().map((name) => {
    const a = g.attributes[name];
    return `${name}:${a.itemSize}:${a.normalized ? 1 : 0}:${a.array.constructor.name}`;
  }).join('|');
  // A first-stage merge used to produce non-indexed geometry regardless of its inputs.
  // Preserve that logical grouping for the across-root pass, even when we physically
  // retain indices, so it merges exactly the same material/shadow cohorts as before.
  const idx = obj.userData?.staticMerge === true
    ? 'noidx'
    : (g.index ? `idx:${g.index.array.constructor.name}` : 'noidx');
  const far = isFarDetailSurface(obj) ? 'far' : 'body';
  return `${parent.uuid}|${far}|${obj.material.uuid}|${obj.renderOrder || 0}|${idx}|${attrs}`;
}

// ---------------------------------------------------------------------------------------------
// Shared materials
// ---------------------------------------------------------------------------------------------
function hullMaterial(pal, panelCount = 14) {
  // quantize panelCount into a few buckets so we don't make a unique texture per ship
  const pc = panelCount <= 8 ? 6 : panelCount <= 16 ? 12 : panelCount <= 28 ? 20 : 30;
  const key = `hull:${pal.hull}:${pal.accent}:${pc}`;
  return getMaterial(key, () => {
    const seed = hashId(pal.hull + pal.accent + pc) & 0xffff;
    const albedo = getTexture(`hullpanel:${pal.hull}:${pal.accent}:${pc}`, () =>
      makeHullPanelTexture({ size: 256, seed, hull: pal.hull, accent: pal.accent, panelCount: pc, wear: 0.5 }));
    const rough = getTexture('noise:rough', () =>
      makeNoiseTexture({ size: 256, seed: 99, octaves: 4, baseCells: 5, contrast: 1.1, brightness: 0.1 }));
    // tangent-space normal map of the panel bevels so hull surfaces catch the key/rim/fill lights.
    const normal = getTexture(`hullnrm:${pc}`, () =>
      makeHullNormalMap({ size: 256, seed: seed + 1, panelCount: pc, bevel: 0.55 }));
    // Painted pressure shell: primarily dielectric (low metalness) per spec §4.5/§11.1 — a coated
    // hull should read as paint, not bare metal, so the metalness contrast with exposed hardware
    // (gunmetal/graphite at 0.78–0.88) carries the material hierarchy instead of a uniform sparkle.
    // Roughness is raised slightly so age reads; roughnessMap still provides the local history.
    return stampSharedMaterialRole(new THREE.MeshStandardMaterial({
      map: albedo, roughnessMap: rough, normalMap: normal, color: 0xffffff,
      roughness: 0.66, metalness: 0.16,
      normalScale: new THREE.Vector2(0.7, 0.7),
      emissive: new THREE.Color(pal.emissive), emissiveIntensity: 0.04,
    }), SHARED_MATERIAL_ROLE.HULL);
  });
}

// Transparent overlay material for the greeble-detail + decal sheets (faction stripes, warning
// triangles, vent micro-detail). Used on a slightly-larger shell mesh above the hull.
function decalMaterial(pal, kind) {
  const key = `decal:${pal.hull}:${pal.accent}:${kind}`;
  return getMaterial(key, () => {
    const seed = hashId(pal.hull + pal.accent + kind) & 0xffff;
    const tex = kind === 'greeble'
      ? getTexture(`greebleDetail:${pal.hull}:${pal.accent}`, () =>
          makeGreebleDetailTexture({ size: 256, seed, density: 1.0, accent: pal.accent }))
      : getTexture(`decal:${pal.hull}:${pal.accent}`, () =>
          makeDecalSheet({ size: 256, seed: seed + 3, accent: pal.accent, stripe: true, chevron: kind !== 'scout', warning: true }));
    return stampSharedMaterialRole(new THREE.MeshStandardMaterial({
      map: tex, transparent: true, depthWrite: false,
      color: 0xffffff, roughness: 0.7, metalness: 0.2,
      emissive: new THREE.Color(pal.emissive), emissiveIntensity: 0.04,
    }), SHARED_MATERIAL_ROLE.HULL);
  });
}

// Additive-ish emissive material for accent strips / cockpit / weapon ports.
function emissiveMaterial(color, intensity = 1.6, role = SHARED_MATERIAL_ROLE.HULL) {
  const key = `emis:${color}:${intensity}:${role}`;
  return getMaterial(key, () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    color: 0x070709, emissive: new THREE.Color(color), emissiveIntensity: intensity,
    roughness: 1, metalness: 0,
  }), role));
}

// Shaded signal for surfaces big enough to fill a pixel block (warheads, rings, stripes).
// A near-black base with emissiveIntensity above ~1 tone-maps to a flat white polygon.
function hotSurface(color, intensity = 0.46) {
  const key = `hot:${color}:${intensity}`;
  return getMaterial(key, () => {
    const base = new THREE.Color(color);
    return stampSharedMaterialRole(new THREE.MeshStandardMaterial({
      color: base.clone().multiplyScalar(0.34),
      emissive: base,
      emissiveIntensity: intensity,
      roughness: 0.48,
      metalness: 0.2,
    }), SHARED_MATERIAL_ROLE.HULL);
  });
}

// Cockpit glass: dark tinted, semi-transparent, with a soft interior glow (the lit flight deck) and
// a glossy low-roughness surface so it reads as a reflective canopy rather than an opaque emissive
// blob. The emissive is kept modest so it doesn't blow out to white through bloom.
function cockpitGlassMaterial(pal) {
  const tint = pal.accent || '#39d0ff';
  const key = `glass:${tint}`;
  return getMaterial(key, () => stampSharedMaterialRole(new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#0a1018'),
    emissive: new THREE.Color(tint), emissiveIntensity: 0.6,
    roughness: 0.12, metalness: 0.0,
    transparent: true, opacity: 0.78,
    transmission: 0.0, // keep it cheap (no real refraction); tint + opacity gives the glass read
    clearcoat: 1.0, clearcoatRoughness: 0.15,
    side: THREE.DoubleSide,
  }), SHARED_MATERIAL_ROLE.CANOPY));
}

// Hot lamp as a fixture: metal cup + emissive lens. Bloom comes from the surface, not a sprite.
function lampFixture(color, scale, intensity = 1.15) {
  const root = new THREE.Group();
  const cup = new THREE.Mesh(
    getGeometry('lamp:cup', () => new THREE.CylinderGeometry(0.38, 0.52, 0.28, 8)),
    getMaterial('lamp:cup', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
      color: 0x16191e, roughness: 0.4, metalness: 0.82,
    }), SHARED_MATERIAL_ROLE.HULL)),
  );
  const lens = new THREE.Mesh(
    getGeometry('lamp:lens', () => new THREE.SphereGeometry(0.34, 12, 10)),
    emissiveMaterial(color, intensity),
  );
  lens.position.y = 0.16;
  root.add(cup, lens);
  root.scale.setScalar(scale);
  return root;
}

const DART_FUSE_ARMED = new THREE.Color(0xff5030);
const DART_FUSE_HELD = new THREE.Color(0x39d0ff);

/** Private lens state shared by both procedural and authored Dart hulls. */
export function createDetonatorDartFuse(scale) {
  const root = lampFixture('#ff5030', scale, 1.1);
  const lens = root.children[1];
  lens.name = 'Detonator Dart fuse';
  lens.material = cloneMaterialPreservingShaderHooks(lens.material);
  const material = lens.material;
  const steady = material.emissiveIntensity;
  const update = (entity, _time, a11y, state) => {
    const player = state?.player;
    const { tether } = resolveTetherCableView(player?.tether, player?.remoteMassline, state?.render?.combatLine);
    const held = tether?.active === true && tether.targetId === entity.id
      && (tether.targetGeneration ?? null) === (entity.occupantGeneration ?? null);
    const color = held ? DART_FUSE_HELD : DART_FUSE_ARMED;
    // A parked stock root can restore its material before the next life claims it.
    if (!material.emissive.equals(color)) material.emissive.copy(color);
    let until = entity.data?.dartLessonUntilTick;
    if (until == null && state?.run?.wave === 3 && Number.isSafeInteger(entity.occupantGeneration)) {
      // Packet actors keep their recipe data. The dated introduction belongs to this spawned life.
      const spawned = state.entities?.get?.(entity.id);
      if (spawned?.occupantGeneration === entity.occupantGeneration) until = spawned.data?.dartLessonUntilTick;
    }
    const left = until - state?.tick;
    const pulse = !held && a11y?.reducedFlash !== true && left > 0 && left <= 240;
    const intensity = pulse ? steady * (0.66 + 0.34 * Math.cos(left * Math.PI / 30)) : steady;
    if (material.emissiveIntensity !== intensity) material.emissiveIntensity = intensity;
  };
  return { root, material, update };
}

// --- Energy-shader bolt material (the modern replacement for basic-material + sprite-halo bolts) ---
// Reuses the HDR energy-volume shader (energyMaterials.js) as a sibling of the thruster plume and
// massline tether: hot core + fbm turbulence scroll along local +X + fresnel rim, writing radiance
// >1.0 with toneMapped:false so the bloom pipeline picks it up SELECTIVELY (per the taste constitution
// §3: "Bloom is selective — raise per-material emissiveIntensity, never the global bloom"). This is the
// professional 2026 energy-weapon primitive, not a flat additive sprite.
//
// Caching: keyed by `bolt:<color>:<variant>` so each team×variant pair gets its own tuned material
// instance (variants differ in geometry AND in shader params like flowSpeed/intensity). Three.js caches
// the GPU program by shader source, not material instance, so all 18 team×variant materials share ONE
// compiled program — the per-instance cost is just the uniform block, not a shader compile.
function boltMaterial(color, fringe, variant) {
  return getMaterial(`bolt:${color}:${variant}`, () => {
    const mat = createEnergyMaterial({
      name: `SpaceFaceBolt:${variant}:${color}`,
      colorA: color,
      colorB: fringe,
      // Bolts are smaller and faster-moving than plumes: higher intensity to read through bloom,
      // tighter noise scale for a crackling energy edge rather than a roiling flame.
      intensity: 6.0,
      opacity: 0.95,
      fresnelPower: 2.4,
      noiseScale: 2.6,
      flowSpeed: 9.0,
      pulse: 1.0,
      core: 0.62,
      edgeNoise: 0.55,
      // No depth-soft intersection: bolts are additive, short-lived, and read fine without it.
      depthTest: true,
    });
    return mat;
  });
}

// Build one energy-shader bolt mesh from a cached geometry + team material, hooking onBeforeRender to
// advance the shared material's uTime clock via nowSec() (the established self-animation pattern — see
// the comment at nowSec()). Because the material is shared per team×variant, every bolt redundantly
// writes the same uTime value; that is harmless and idempotent.
function boltMesh(geometryKey, geometryFactory, color, fringe, variant, scale) {
  const mesh = new THREE.Mesh(getGeometry(geometryKey, geometryFactory), boltMaterial(color, fringe, variant));
  mesh.scale.setScalar(scale);
  mesh.onBeforeRender = () => {
    const u = mesh.material.uniforms;
    if (u && u.uTime) u.uTime.value = nowSec();
  };
  return mesh;
}

// ---------------------------------------------------------------------------------------------
// SHIPS — distinct silhouettes per role, faction-colored, built from cached primitives.
// All geometry is authored with the nose along +X.
// ---------------------------------------------------------------------------------------------
// Additive flame material for the exhaust plume (directional, NOT a giant round halo).
function plumeMaterial(color) {
  return getMaterial(`plume:${color}`, () => stampSharedMaterialRole(new THREE.MeshBasicMaterial({
    color: new THREE.Color(color), blending: THREE.AdditiveBlending,
    transparent: true, opacity: 0.55, depthWrite: false,
  }), SHARED_MATERIAL_ROLE.PLUME));
}
function engineGlow(pal, x, z, scale) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  // bright nozzle ring at the hull
  const nozzle = new THREE.Mesh(
    getGeometry('eng:nozzle', () => new THREE.CylinderGeometry(0.34, 0.22, 0.32, 12).rotateZ(Math.PI / 2)),
    emissiveMaterial(pal.thruster, 0.85, SHARED_MATERIAL_ROLE.PLUME),
  );
  nozzle.scale.setScalar(scale);
  nozzle.userData.spacefaceTags = { vfxRole: 'driveNozzleGlow' };
  g.add(nozzle);
  // tight exhaust plume: a short, fat cone trailing back (-X) — a flame, not a needle. apex points
  // -X (rear) via rotateZ(+90deg). A brighter inner cone gives a white-hot core.
  const plume = new THREE.Mesh(
    getGeometry('eng:plume', () => new THREE.ConeGeometry(0.34, 0.95, 16).rotateZ(Math.PI / 2)),
    plumeMaterial(pal.thruster),
  );
  plume.scale.set(scale * 0.95, scale * 0.74, scale * 0.74);
  plume.position.x = -0.72 * scale;
  plume.userData.spacefaceTags = { vfxRole: 'drivePlume' };
  g.add(plume);
  g.userData.plume = plume;
  const core = new THREE.Mesh(
    getGeometry('eng:plumecore', () => new THREE.ConeGeometry(0.18, 0.62, 14).rotateZ(Math.PI / 2)),
    plumeMaterial('#eaffff'),
  );
  core.scale.set(scale * 0.9, scale * 0.6, scale * 0.6);
  core.position.x = -0.52 * scale;
  core.userData.spacefaceTags = { vfxRole: 'driveCore' };
  g.add(core);
  return g;
}

// =============================================================================================
// SHIP MESH BUILDER (overhaul) — layered composition per hull.
//
// Every ship is now built from a family-specific multi-section hull (nose / midsection / engine
// block as separate beveled forms) plus a kit of shared props placed at author-defined mounts:
//   • weapons — a barrel/battery per fitted weapon, sized by weapon size+tier, oriented by facing
//   • engines — nozzles+plumes at engineMounts[], sized by the fitted engine class
//   • mining drill / beam emitter when a mining module is fitted
//   • cargo pod stacks, shield emitter ring, sensor/utility masts, nav blinkers
// Tier (Mk.I/II/III, from the sum of fitted module tiers) scales armor plating, greeble, fin arrays
// and secondary structures so an upgraded ship visibly reads as upgraded. Geometry is cached by key
// (family+section+tier) so the bounded _geo/_mat/_tex caches stay bounded; the per-entity Object3D
// graph is what the renderer disposes on rebuild. Build never publishes a placeholder on failure.
//
// Nose is +X. `g` is the bankable hull group (rolled by the renderer); `outer` holds position/yaw.
// =============================================================================================

// Facing → yaw rotation (around Y) so a barrel points along its hardpoint facing. +X is nose.
const FACING_YAW = { front: 0, right: -Math.PI / 2, rear: Math.PI, left: Math.PI / 2, turret: 0 };

// ---- shared geometry primitives, cached ------------------------------------------------------
// Beveled hull slab: an aerospace plate with its vertical edges chamfered and beveled — reads as
// real plating rather than a flat box because the chamfers and bevels catch light and starlight reflections.
function hullSlabGeo(lx, ly, lz) {
  const key = `slab:${q(lx)}:${q(ly)}:${q(lz)}`;
  return getGeometry(key, () => {
    const c = Math.min(lx, lz) * 0.12;
    const b = Math.min(c * 0.4, ly * 0.2);
    const shape = new THREE.Shape();
    const hx = Math.max(0.01, lx * 0.5 - b);
    const hz = Math.max(0.01, lz * 0.5 - b);
    const chamfer = Math.max(0.005, c - b);
    shape.moveTo(-hx + chamfer, -hz);
    shape.lineTo(hx - chamfer, -hz);
    shape.lineTo(hx, -hz + chamfer);
    shape.lineTo(hx, hz - chamfer);
    shape.lineTo(hx - chamfer, hz);
    shape.lineTo(-hx + chamfer, hz);
    shape.lineTo(-hx, hz - chamfer);
    shape.lineTo(-hx, -hz + chamfer);
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: Math.max(0.01, ly - 2 * b),
      bevelEnabled: true,
      bevelSegments: 1,
      steps: 1,
      bevelSize: b,
      bevelThickness: b,
    });
    geo.center();
    geo.rotateX(Math.PI / 2);
    return geo;
  });
}
function q(v) { return Math.round(v * 100) / 100; }

// Tapered nose cone along +X (apex forward). radius at base, length forward.
function noseConeGeo(rBase, len, seg = 8) {
  const key = `nose:${q(rBase)}:${q(len)}:${seg}`;
  return getGeometry(key, () => new THREE.ConeGeometry(rBase, len, seg).rotateZ(-Math.PI / 2));
}

// Cockpit canopy: half-ellipsoid (squashed sphere) — recessed glass.
function canopyGeo() { return getGeometry('ship:canopy', () => new THREE.SphereGeometry(1, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2)); }

// Build a recessed cockpit: glass dome + dark interior deck + faint accent frame, added to ctx.g.
// `pos`/`scale` are in world units (already ×R). The interior deck sits just under the glass so the
// canopy reads as a real recessed cockpit with depth, not a flat glass blob.
function recessedCanopy(ctx, px, py, pz, sx, sy, sz) {
  const { g, pal, cockpit } = ctx;
  // The dome is a unit hemisphere. sx/sz are its half-extents. Clamp them to the
  // fuselage half-width the builder measured, so the bubble cannot be wider than the hull.
  const cap = ctx.fit && ctx.fit.canopyHalf != null ? ctx.fit.canopyHalf * ctx.R : null;
  if (cap > 0) {
    sz = Math.min(sz, cap * 0.78);
    sx = Math.min(sx, cap * 1.05);
    sy = Math.min(sy, cap * 0.72);
  }
  const glass = new THREE.Mesh(canopyGeo(), cockpit);
  glass.scale.set(sx, sy, sz); glass.position.set(px, py, pz); g.add(glass);
  // dark interior deck (a squat box just below the glass) — gives the canopy depth
  const deck = new THREE.Mesh(getGeometry('ship:canopydeck', () => new THREE.BoxGeometry(0.6, 0.1, 0.5)),
    emissiveMaterial(pal.accent, 0.35));
  deck.scale.set(sx * 0.72, sy, sz * 0.72); deck.position.set(px, py - sy * 0.08, pz); g.add(deck);
  // frame ring around the canopy base (accent emissive, reads as a canopy seal)
  const frame = new THREE.Mesh(getGeometry('ship:canopyframe', () => new THREE.TorusGeometry(0.5, 0.04, 6, 14)),
    emissiveMaterial(pal.accent, 0.5));
  frame.rotation.x = Math.PI / 2; frame.scale.set(sx, sz, sz); frame.position.set(px, py - sy * 0.02, pz); g.add(frame);
}

// ---- weapon props ----------------------------------------------------------------------------
// The thermal driver applies one heat value to every fin on a weapon. Bake the rigid box layout
// once per pattern while retaining a separate animated material and barrel child for each weapon.
export function weaponCoolingFinGeometry(isBeam, count = 3) {
  const finCount = isBeam ? 3 : count;
  return getGeometry(`wpn:cooling-fins:${isBeam ? 'beam' : 'gun'}:${finCount}`, () => {
    const source = isBeam ? new THREE.BoxGeometry(0.04, 0.14, 0.04) : new THREE.BoxGeometry(0.05, 0.03, 0.26);
    const parts = [];
    try {
      for (let i = 0; i < finCount; i++) {
        if (isBeam) parts.push(source.clone().translate(-0.1 - i * 0.12, 0.18, 0));
        else for (const sign of [1, -1]) parts.push(source.clone().translate(i * 0.14, sign * 0.17, 0));
      }
      const geometry = mergeCompatibleGeometries(parts);
      if (!geometry) throw new Error('Unable to merge weapon cooling fins');
      return geometry;
    } finally {
      source.dispose();
      for (const part of parts) part.dispose();
    }
  });
}

// Build a weapon mount (base housing + barrel) for a fitted weapon def, sized by size+tier, and
// oriented so the barrel points along `facing`. Returns a Group added at the hardpoint position.
function weaponProp(wdefId, facing, size, pal, R, tier) {
  const g = new THREE.Group();
  const w = WPN_BY_ID.get(wdefId);
  const tracking = (w && w.tracking) || 'fixed';
  // scale by slot size and tier (bigger/tiered guns read as heavier)
  const sizeK = size === 'L' ? 1.5 : size === 'M' ? 1.1 : 0.8;
  const tierK = 1 + Math.min(2, (tier || 1) - 1) * 0.12;
  const s = R * 0.16 * sizeK * tierK;
  const housingMat = hullMaterial(pal, 10);
  const accentMat = emissiveMaterial(pal.accent, 1.8);
  const isTurret = facing === 'turret' || tracking === 'auto_turret';
  const isHoming = tracking === 'homing';
  const isBeam = tracking === 'hitscan' || (w && w.id && w.id.includes('beam'));

  // turret base ring (so it reads as a rotating mount)
  if (isTurret) {
    const base = new THREE.Mesh(getGeometry('wpn:turretbase', () => new THREE.CylinderGeometry(0.5, 0.55, 0.22, 10)), housingMat);
    base.scale.setScalar(s); g.add(base);
  }
  // housing block the barrel sits on
  const housing = new THREE.Mesh(hullSlabGeo(0.7, 0.4, 0.5), housingMat);
  housing.scale.setScalar(s); g.add(housing);

  // barrel shape by weapon type — each reads as a distinct weapon system
  let barrel;
  const coolingFins = [];
  g.userData.coolingFins = coolingFins;
  if (isHoming) {
    // missile/torpedo rack: cluster of launch tubes + a loader rail
    const rack = new THREE.Group();
    const tubeMat = hullMaterial(pal, 6);
    const tubes = size === 'L' ? 4 : 3;
    for (let i = 0; i < tubes; i++) {
      const tube = new THREE.Mesh(getGeometry('wpn:tube', () => new THREE.CylinderGeometry(0.11, 0.11, 1.1, 6).rotateZ(Math.PI / 2)), tubeMat);
      tube.position.set(0.2, 0, (i - (tubes - 1) / 2) * 0.2); tube.scale.setScalar(s); rack.add(tube);
      // tube mouth ring
      const mouth = new THREE.Mesh(getGeometry('wpn:tubemouth', () => new THREE.TorusGeometry(0.11, 0.015, 5, 8).rotateY(Math.PI / 2)), darkWpnMat());
      mouth.position.set(0.74 * s, 0, (i - (tubes - 1) / 2) * 0.2 * s); rack.add(mouth);
    }
    barrel = rack;
  } else if (isBeam) {
    // beam/lance: a focusing-array housing with a primary lens + secondary emitter crystals + heat fins
    const lensHousing = new THREE.Mesh(getGeometry('wpn:lens', () => new THREE.CylinderGeometry(0.28, 0.32, 0.9, 8).rotateZ(Math.PI / 2)), housingMat);
    lensHousing.scale.setScalar(s); barrel = lensHousing;
    const emitter = new THREE.Mesh(getGeometry('wpn:emitter', () => new THREE.SphereGeometry(0.18, 12, 10)), accentMat);
    emitter.position.x = 0.5 * s; barrel.add(emitter);
    // secondary focusing crystals flanking the lens
    for (const sgn of [1, -1]) {
      const crystal = new THREE.Mesh(getGeometry('wpn:crystal', () => new THREE.OctahedronGeometry(0.07, 0)), accentMat);
      crystal.position.set(0.3 * s, 0.12 * s, sgn * 0.16 * s); barrel.add(crystal);
    }
    // heat-dissipation fins along the housing
    const fin = new THREE.Mesh(weaponCoolingFinGeometry(true), cloneMaterialPreservingShaderHooks(housingMat));
    fin.scale.setScalar(s); barrel.add(fin);
    coolingFins.push(fin);
  } else {
    // kinetic/energy gun: a long barrel + recoil housing + COOLING FINS (the signature of a real gun)
    const len = (w && w.range ? Math.min(1.4, 0.7 + w.range / 2000) : 1.0);
    // recoil/recuperator housing block behind the breech
    const breech = new THREE.Mesh(getGeometry('wpn:breech', () => new THREE.BoxGeometry(0.22, 0.28, 0.28)), housingMat);
    breech.position.x = -0.1 * s; breech.scale.setScalar(s); barrel = new THREE.Group(); barrel.add(breech);
    const cyl = new THREE.Mesh(getGeometry('wpn:barrel', () => new THREE.CylinderGeometry(0.1, 0.1, 1.0, 10).rotateZ(Math.PI / 2)), housingMat);
    cyl.position.x = 0.05 * s; cyl.scale.set(s * len, s, s); barrel.add(cyl);
    // muzzle brake (thicker ring at the end)
    const muzzle = new THREE.Mesh(getGeometry('wpn:muzzle', () => new THREE.TorusGeometry(0.14, 0.05, 8, 12).rotateY(Math.PI / 2)), housingMat);
    muzzle.position.x = (0.05 + 0.5 * len) * s; muzzle.scale.setScalar(s); barrel.add(muzzle);
    // cooling fins wrapping the barrel (read as a heavy machine gun / railgun) — sized to be clearly visible
    const finCount = size === 'L' ? 5 : size === 'M' ? 4 : 3;
    const fin = new THREE.Mesh(weaponCoolingFinGeometry(false, finCount), cloneMaterialPreservingShaderHooks(housingMat));
    fin.scale.setScalar(s); barrel.add(fin);
    coolingFins.push(fin);
    // a ventral ammo/feed belt box on kinetic guns (damageType hint)
    if (w && w.damageType === 'kinetic') {
      const belt = new THREE.Mesh(getGeometry('wpn:belt', () => new THREE.BoxGeometry(0.16, 0.1, 0.14)), darkWpnMat());
      belt.position.set(-0.05 * s, -0.2 * s, 0); belt.scale.setScalar(s); barrel.add(belt);
    }
  }
  g.add(barrel);
  g.userData.barrel = barrel;
  g.userData.barrelBaseX = barrel.position.x;
  g.userData.animated = true;
  barrel.userData.animated = true;
  const port = new THREE.Mesh(
    getGeometry('wpn:port', () => new THREE.CylinderGeometry(0.07, 0.05, 0.09, 10).rotateZ(Math.PI / 2)),
    emissiveMaterial(pal.accent, 0.9),
  );
  port.position.x = 0.6 * s;
  port.scale.setScalar(s);
  g.add(port);
  // turrets get a rotating head: stash the barrel group so the per-frame driver can sweep it slowly,
  // selling the "tracks its target" read. (Static ships still get a gentle idle sweep.)
  if (isTurret) {
    g.userData.turretHead = barrel;
    g.userData.isTurret = true;
  }
  // orient the whole prop to its facing (barrel default points +X = front)
  g.rotation.y = FACING_YAW[facing] != null ? FACING_YAW[facing] : 0;
  return g;
}

// dark machinery material for weapon internals (breech blocks, tube mouths, ammo belts)
function darkWpnMat() {
  return getMaterial('wpn:dark', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    color: 0x10141a, roughness: 0.7, metalness: 0.66,
  }), SHARED_MATERIAL_ROLE.HULL));
}

// ---- engine props ----------------------------------------------------------------------------
// An engine block + nozzle + plume sized by engine class. Reuses the existing engineGlow plume but
// adds a housing so engines read as machinery, not floating glows.
function engineProp(pal, R, scaleK, engineClass) {
  const g = new THREE.Group();
  const s = R * 0.22 * scaleK * (0.85 + Math.min(0.5, (engineClass || 60) / 240));
  const housingMat = hullMaterial(pal, 8);
  const nozzleMat = emissiveMaterial(pal.thruster, 0.85, SHARED_MATERIAL_ROLE.PLUME);
  const darkMat = getMaterial('eng:dark', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    color: 0x0c1016, roughness: 0.72, metalness: 0.68,
  }), SHARED_MATERIAL_ROLE.HULL));
  // engine nacelle housing (cylinder lying along X) with an intake lip at the front
  const nacelle = new THREE.Mesh(getGeometry('eng:nacelle', () => new THREE.CylinderGeometry(0.3, 0.34, 0.7, 12).rotateZ(Math.PI / 2)), housingMat);
  nacelle.scale.set(s, s, s); g.add(nacelle);
  // intake lip (flared ring at the front of the nacelle)
  const intake = new THREE.Mesh(getGeometry('eng:intake', () => new THREE.TorusGeometry(0.3, 0.04, 6, 12).rotateY(Math.PI / 2)), housingMat);
  intake.position.x = 0.36 * s; intake.scale.setScalar(s); g.add(intake);
  // bright nozzle ring at the rear
  const nozzle = new THREE.Mesh(getGeometry('eng:nozzle2', () => new THREE.CylinderGeometry(0.30, 0.20, 0.18, 12).rotateZ(Math.PI / 2)), nozzleMat);
  nozzle.position.x = -0.34 * s; nozzle.scale.set(s, s, s);
  nozzle.userData.spacefaceTags = { vfxRole: 'driveNozzleGlow' };
  g.add(nozzle);
  // VISIBLE TURBINE FAN inside the nozzle — a spoked disk that the per-frame driver spins, so engines
  // read as real machinery with moving internals, not a glowing tube. Sat just inside the nozzle.
  const fan = new THREE.Group();
  const hub = new THREE.Mesh(getGeometry('eng:hub', () => new THREE.CylinderGeometry(0.06, 0.06, 0.04, 8).rotateZ(Math.PI / 2)), darkMat);
  fan.add(hub);
  const bladeGeo = getGeometry('eng:blade', () => new THREE.BoxGeometry(0.02, 0.22, 0.05));
  for (let i = 0; i < 6; i++) {
    const blade = new THREE.Mesh(bladeGeo, darkMat);
    blade.rotation.x = (i / 6) * Math.PI * 2; blade.rotation.z = 0.5; // pitched fan blades
    fan.add(blade);
  }
  fan.position.x = -0.3 * s; fan.scale.setScalar(s); g.add(fan);
  g.userData.fan = fan;
  // exhaust manifold ribs (heat-management fins on the nacelle exterior)
  for (let i = 0; i < 3; i++) {
    const rib = new THREE.Mesh(getGeometry('eng:manifold', () => new THREE.CylinderGeometry(0.35, 0.35, 0.03, 12).rotateZ(Math.PI / 2)), darkMat);
    rib.position.x = (0.1 - i * 0.14) * s; rib.scale.setScalar(s); g.add(rib);
  }
  // exhaust plume (the existing directional flame) via engineGlow, scaled
  const flame = engineGlow(pal, -0.55 * s, 0, s * 0.9);
  g.add(flame);
  g.userData.plume = flame.userData.plume;
  g.userData.plumePose = flame.userData.plume ? kit.captureDrivePose(flame.userData.plume) : null;
  g.userData.plumeBase = flame.userData.plume ? { x: flame.userData.plume.scale.x, y: flame.userData.plume.scale.y, z: flame.userData.plume.scale.z } : null;
  g.userData.trailSocketOffset = new THREE.Vector3(-0.55 * s, 0, 0);
  g.userData.nacelleScale = s;
  return g;
}

// Pull a nozzle onto the hull's aft face. Authored mount fractions are measured on the
// packaged mesh and land behind the procedural stern, which reads as a floating engine.
function seatEngineOnHull(engine, ctx) {
  const fit = ctx.fit;
  const s = engine.userData && engine.userData.nacelleScale;
  if (!fit || fit.aftX == null || !(s > 0) || !(ctx.R > 0)) return;
  const aft = fit.aftX * ctx.R;
  // Nozzle ring is at local x = -0.34*s. Sit that ring just proud of the aft face.
  const seatedX = aft + 0.32 * s;
  if (engine.position.x < seatedX) engine.position.x = seatedX;
}

function addShipSocket(parent, name, position, role, forward = [1, 0, 0]) {
  const socket = new THREE.Object3D();
  socket.name = name;
  socket.position.set(position[0], position[1], position[2]);
  socket.userData = { spacefaceSocket: true, role, forward };
  parent.add(socket);
  return socket;
}

function addEngineTrailSocket(parent, engine, index) {
  if (!parent || !engine) return null;
  const offset = engine.userData && engine.userData.trailSocketOffset;
  const name = index === 0 ? 'SOCKET_Trail_Main' : `SOCKET_Trail_${index}`;
  return addShipSocket(parent, name, [
    engine.position.x + (offset ? offset.x : 0),
    engine.position.y + (offset ? offset.y : 0),
    engine.position.z + (offset ? offset.z : 0),
  ], 'vfx', [-1, 0, 0]);
}

// ---- mining drill prop -----------------------------------------------------------------------
function miningProp(pal, R, tier) {
  const g = new THREE.Group();
  const s = R * 0.18 * (1 + Math.min(1, (tier || 1) - 1) * 0.18);
  const housingMat = hullMaterial(pal, 6);
  // drill housing
  const housing = new THREE.Mesh(getGeometry('mine:housing', () => new THREE.CylinderGeometry(0.3, 0.36, 0.5, 8).rotateZ(Math.PI / 2)), housingMat);
  housing.scale.setScalar(s); g.add(housing);
  // auger bit (cone + spiral hint via stacked rings)
  const bit = new THREE.Mesh(getGeometry('mine:bit', () => new THREE.ConeGeometry(0.22, 0.8, 7).rotateZ(-Math.PI / 2)), housingMat);
  bit.position.x = 0.6 * s; bit.scale.setScalar(s); g.add(bit);
  g.userData.drillBit = bit;
  g.userData.animated = true;
  bit.userData.animated = true;
  // glowing emitter tip (ore-cutter laser)
  const tip = new THREE.Mesh(getGeometry('mine:tip2', () => new THREE.OctahedronGeometry(0.14, 0)), emissiveMaterial('#ffb347', 0.7));
  tip.position.x = 1.0 * s; tip.scale.setScalar(s); g.add(tip);
  return g;
}

// ---- nav blinkers (port green / starboard red aerospace cueing) ------------------------------
function addNavBlinkers(g, R, halfWidth, length, blinkers, fit) {
  // Aerospace nav-light convention: green on PORT (+Z here), red on STARBOARD (-Z), white stern at
  // the rear center. Seat them on the fuselage skin. halfWidth is the whole-ship beam and
  // puts the lamps in empty space beside a narrower body.
  const halfZ = fit && fit.beam != null ? fit.beam * 0.5 * R * 0.9 : R * halfWidth * 0.72;
  const y = fit && fit.deckY != null ? fit.deckY * R * 0.55 : R * 0.05;
  const xMid = fit && fit.centerX != null ? fit.centerX * R : 0;
  const sternX = fit && fit.aftX != null ? fit.aftX * R + R * 0.03 : -R * length * 0.42;
  const lamp = Math.min(R * 0.045, Math.max(R * 0.02, halfZ * 0.16));
  const gr = blinkerFixture('#3dff7a', lamp, 0.0, blinkers); gr.position.set(xMid, y, halfZ); g.add(gr);
  const rd = blinkerFixture('#ff4040', lamp, 0.5, blinkers); rd.position.set(xMid, y, -halfZ); g.add(rd);
  const stern = blinkerFixture('#eaf2ff', lamp * 0.85, 0.25, blinkers); stern.position.set(sternX, y, 0); g.add(stern);
}

// =============================================================================================
// PROCEDURAL SURFACE DETAIL — scatters greeble clusters (vents, hatches, pipe runs, frame ribs,
// RCS thrusters, coolant fins) across the hull deck. This is the single biggest lever for perceived
// craftsmanship: it deepens EVERY ship uniformly without touching the family builders. Density
// scales with tier (Mk.I sparse → Mk.III dense) so upgraded hulls read as busier/reinforced.
//
// Detail is laid out on a loose grid across the deck footprint (length × halfWidth in R-fractions),
// jittered so it doesn't look mechanical. Each cluster is built from cached primitives.
// =============================================================================================

function surfaceDetail(ctx) {
  const { g, R, pal, hm, vis, hints, seed } = ctx;
  const L = vis.length, H = vis.height;
  // Scatter on the fuselage, not out at the wing tips.
  const W = ctx.fit && ctx.fit.beam != null ? ctx.fit.beam * 0.5 : vis.halfWidth;
  const density = hints.greeble != null ? hints.greeble : 0.5;       // 0..1
  const armored = hints.plating === 'armored';
  const rnd = mulberryLite(seed ^ 0x9e37);
  // deck bounds the detail scatters within (keep clear of the nose/engine/cockpit zones)
  const xMin = -L * 0.40, xMax = L * 0.30;
  const span = xMax - xMin;
  const cellsX = Math.max(3, Math.round(span * 6));                  // grid resolution along X
  const cellsZ = Math.max(2, Math.round(W * 2 * 6));
  const deckY = (ctx.fit && ctx.fit.deckY != null ? ctx.fit.deckY : H * 0.5) * R;

  // shared cached geos
  const ventGeo = getGeometry('greeb:vent', () => new THREE.BoxGeometry(0.12, 0.03, 0.06));
  const hatchGeo = getGeometry('greeb:hatch', () => new THREE.BoxGeometry(0.1, 0.025, 0.1));
  const ribGeo = getGeometry('greeb:rib', () => new THREE.BoxGeometry(0.05, 0.05, 0.32));
  const pipeGeo = getGeometry('greeb:pipe', () => new THREE.CylinderGeometry(0.018, 0.018, 0.4, 5).rotateZ(Math.PI / 2));
  const rcsGeo = getGeometry('greeb:rcs', () => new THREE.CylinderGeometry(0.035, 0.05, 0.06, 6));
  const finGeo = getGeometry('greeb:fin', () => new THREE.BoxGeometry(0.04, 0.12, 0.08));
  const ventMat = hm;
  const darkMat = getMaterial('greeb:dark', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    color: 0x14181f, roughness: 0.74, metalness: 0.62,
  }), SHARED_MATERIAL_ROLE.HULL));
  const glowMat = emissiveMaterial(pal.accent, 0.85, SHARED_MATERIAL_ROLE.PLUME);

  // walk the grid; each cell has a probability of hosting a cluster, gated by density
  for (let ix = 0; ix < cellsX; ix++) {
    for (let iz = 0; iz < cellsZ; iz++) {
      if (rnd() > density * 0.55) continue;                          // sparseness control
      const fx = xMin + (ix + 0.5) / cellsX * span;
      const fz = (iz + 0.5) / cellsZ - 0.5;                          // -0.5..0.5 → ×2W
      const z = fz * 2 * W;
      // keep detail off the very edges (where wings/weapons live)
      const edgeFade = 1 - Math.min(1, Math.abs(fz) * 1.4);
      if (rnd() > edgeFade + 0.15) continue;
      const px = fx * R, py = deckY, pz = z * R;
      const roll = rnd();
      if (roll < 0.34) {
        // vent cluster: 2-3 slats
        const v = new THREE.Mesh(ventGeo, darkMat); v.position.set(px, py, pz); v.scale.setScalar(R); g.add(v);
        const v2 = cloneObjectPreservingUserData(v, true); v2.position.z = pz + 0.08 * R; g.add(v2);
      } else if (roll < 0.55) {
        // access hatch with a handle
        const h = new THREE.Mesh(hatchGeo, ventMat); h.position.set(px, py, pz); h.scale.setScalar(R); g.add(h);
        const handle = new THREE.Mesh(getGeometry('greeb:handle', () => new THREE.BoxGeometry(0.02, 0.015, 0.03)), darkMat);
        handle.position.set(px, py + 0.02 * R, pz); handle.scale.setScalar(R); g.add(handle);
      } else if (roll < 0.72) {
        // frame rib spanning across the hull (reads as internal structure)
        const r = new THREE.Mesh(ribGeo, ventMat); r.position.set(px, py, pz); r.scale.setScalar(R); g.add(r);
      } else if (roll < 0.85) {
        // pipe run along X
        const p = new THREE.Mesh(pipeGeo, darkMat); p.position.set(px, py, pz); p.scale.setScalar(R); g.add(p);
      } else {
        // RCS thruster quad (small attitude jets at the corners) — emissive
        const t = new THREE.Mesh(rcsGeo, glowMat); t.position.set(px, py, pz); t.scale.setScalar(R); g.add(t);
      }
    }
  }
  // coolant/radiator fins lining both flanks (tier Mk.II+) — reads as heat-management machinery
  if (density > 0.55) {
    const finCount = Math.round(density * 5);
    for (let i = 0; i < finCount; i++) {
      for (const sgn of [1, -1]) {
        const f = new THREE.Mesh(finGeo, ventMat);
        f.position.set((xMin + 0.1 + i * 0.12) * R, H * 0.35 * R, sgn * W * 0.95 * R);
        f.rotation.y = sgn * 0.3; f.scale.setScalar(R); g.add(f);
      }
    }
  }
  // armored scallop plates (Mk.III) — overlapping defense plates along the spine
  if (armored) {
    const plateGeo = getGeometry('greeb:plate', () => new THREE.BoxGeometry(0.16, 0.04, 0.5));
    for (let i = 0; i < 5; i++) {
      const p = new THREE.Mesh(plateGeo, ventMat);
      p.position.set((xMin + 0.15 + i * 0.14) * R, H * 0.52 * R, 0);
      p.scale.setScalar(R); g.add(p);
    }
  }
  // battle-damage scorch marks (highest tier only) — darkened emissive patches implying survived combat
  if (armored && density >= 0.9) {
    const scorchGeo = getGeometry('greeb:scorch', () => new THREE.CircleGeometry(0.08, 8));
    for (let i = 0; i < 3; i++) {
      const s = new THREE.Mesh(scorchGeo, getMaterial('greeb:scorch', () =>
        stampSharedMaterialRole(new THREE.MeshStandardMaterial({
          color: 0x0a0a0a, emissive: 0x000000, roughness: 1, transparent: true, opacity: 0.85,
        }), SHARED_MATERIAL_ROLE.HULL)));
      s.position.set((xMin + 0.2 + i * 0.3 + rnd() * 0.1) * R, H * 0.51 * R, (rnd() - 0.5) * W * R);
      s.rotation.x = -Math.PI / 2; s.scale.setScalar(R); g.add(s);
    }
  }
}

// ---- decal overlay shell ---------------------------------------------------------------------
// A slightly-larger transparent shell carrying the greeble-detail + livery decals over the hull's
// dominant faces. Only added on higher tiers / larger hulls to keep small craft clean.
function addDecalShell(g, pal, R, lx, ly, lz, kind, centerX = 0) {
  const shell = new THREE.Mesh(hullSlabGeo(lx * 1.02, ly * 1.02, lz * 1.02), decalMaterial(pal, kind));
  shell.scale.setScalar(R);
  shell.position.x = centerX * R;
  g.add(shell);
}

// =============================================================================================
// PAINT PROFILE — the soul of the art direction. Applies grime, chrome, nose-art and repair patches
// to a hull based on its faction personality. This is what makes the dirty-outlaw vs clean-authority
// contrast read instantly. Called from the orchestrator (step 2c) for every ship.
//
//   • grime    — transparent overlay shell carrying oil/rust/soot/dust (outlaw hulls)
//   • chrome   — raises the hull material's metalness + attaches the baked nebula env-map so the
//                surface mirrors the scene (authority hulls). Falls back to shiny-matte if no env-map.
//   • noseArt  — a decal panel on each flank: bomber shark-mouth+motto+kill-tally (player/pirate),
//                punk spray tags (smuggler/pirate), or a clean authority crest.
//   • patches  — bolted repair-plate overlay (battle-scarred hulls)
// =============================================================================================
function applyPaintProfile(ctx, e, chromeMaterials) {
  const { g, R, pal, vis, seed } = ctx;
  const profile = (pal && pal.profile) || null;
  if (!profile) return;
  const L = vis.length, W = vis.halfWidth, H = vis.height;
  const fit = ctx.fit || null;
  // Shells and flank decals use the fuselage cross-section (fit.beam is the full
  // width of that slab), not 1.5× the wing span.
  const ext = {
    lx: fit ? fit.length : L * 0.7,
    ly: fit ? fit.height : H,
    lz: fit ? fit.beam : W * 1.05,
    x: fit ? (fit.centerX || 0) : 0,
    deck: fit ? fit.deckY : H * 0.4,
  };
  const defId = e.data && e.data.defId;

  // --- CHROME: authority hulls mirror the scene. We bump the existing hull material's metalness
  //     and attach the env-map. The hull material is shared/cached, so rather than mutate it (which
  //     would chrome ALL ships using it), we set envMapIntensity per-mesh via onBeforeRender is
  //     overkill — instead we add a thin chrome foil shell only when chrome > 0.3. This keeps the
  //     shared material untouched and isolates the mirror look to authority ships.
  if (profile.chrome > 0.3) {
    const chromeMaterial = chromeMaterials?.get ?? getMaterial;
    const foilMat = chromeMaterial(`chrome:${q(profile.chrome)}`, () => {
      const m = new THREE.MeshStandardMaterial({
        color: 0xffffff, metalness: 1.0, roughness: 0.12 - profile.chrome * 0.08,
        envMap: chromeMaterials ? chromeMaterials.environment : SHIP_ENV_MAP, envMapIntensity: profile.chrome,
        transparent: true, opacity: 0.55 + profile.chrome * 0.35,
        depthWrite: false,
      });
      return stampSharedMaterialRole(m, SHARED_MATERIAL_ROLE.HULL);
    });
    const foil = new THREE.Mesh(hullSlabGeo(ext.lx, ext.ly, ext.lz), foilMat);
    foil.scale.setScalar(R); foil.position.x = ext.x * R; g.add(foil);
  }

  // --- GRIME: transparent overlay with oil/rust/soot/dust. Skipped entirely for clean authority.
  if (profile.grime > 0.15) {
    const grimeMat = getMaterial(`grime:${q(profile.grime)}:${pal.hull}`, () => {
      const tex = getTexture(`grime:${pal.hull}:${q(profile.grime)}`, () =>
        makeGrimeTexture({ size: 256, seed: (seed ^ 0x51) & 0xffff, intensity: profile.grime }));
      return stampSharedMaterialRole(new THREE.MeshStandardMaterial({
        map: tex, transparent: true, depthWrite: false,
        color: 0xffffff, roughness: 0.9, metalness: 0.0,
      }), SHARED_MATERIAL_ROLE.HULL);
    });
    const grime = new THREE.Mesh(hullSlabGeo(ext.lx * 1.02, ext.ly * 1.02, ext.lz * 1.02), grimeMat);
    grime.scale.setScalar(R); grime.position.x = ext.x * R; g.add(grime);
  }

  // --- REPAIR PATCHES: bolted plates over old battle damage (scarred veterans).
  if (profile.patches > 0.15) {
    const patchMat = getMaterial(`patch:${q(profile.patches)}:${pal.hull}`, () => {
      const tex = getTexture(`patch:${pal.hull}:${q(profile.patches)}`, () =>
        makePatchTexture({ size: 256, seed: (seed ^ 0x73) & 0xffff, density: profile.patches }));
      return stampSharedMaterialRole(new THREE.MeshStandardMaterial({
        map: tex, transparent: true, depthWrite: false,
        color: 0xffffff, roughness: 0.85, metalness: 0.3,
      }), SHARED_MATERIAL_ROLE.HULL);
    });
    const patch = new THREE.Mesh(hullSlabGeo(ext.lx, ext.ly, ext.lz), patchMat);
    patch.scale.setScalar(R); patch.position.x = ext.x * R; g.add(patch);
  }

  // --- NOSE-ART: a decal panel on each flank. A Kestrel with the personal decal keeps its
  //     "BORROWED TIME" look (shark mouth + ghost mascot + 13 kill marks) even when parked.
  if (profile.noseArt) {
    const noseCfg = kestrelWearsPersonalMark(pal) ? PLAYER_NOSE_ART[defId] : null;
    // Passing undefined would revive makeNoseArtTexture's legacy Borrowed Time defaults.
    const motto = noseCfg?.motto || '';
    const mascot = noseCfg?.mascot || null;
    const tally = (profile.killMarks && noseCfg?.tally) ? noseCfg.tally : 0;
    const style = profile.noseArt;
    const noseKey = `nose:${style}:${pal.accent}:${defId || 'x'}:${noseCfg ? 'personal' : 'generic'}`;
    const naMat = getMaterial(noseKey, () => {
      const tex = getTexture(noseKey, () =>
        makeNoseArtTexture({
          size: 256, seed: (seed ^ 0x99) & 0xffff, style, accent: pal.accent,
          motto, mascot, tally,
        }));
      return stampSharedMaterialRole(new THREE.MeshStandardMaterial({
        map: tex, transparent: true, depthWrite: false,
        color: 0xffffff, roughness: 0.6, metalness: 0.1,
        emissive: new THREE.Color(pal.emissive), emissiveIntensity: 0.05,
        side: THREE.DoubleSide,
      }), SHARED_MATERIAL_ROLE.HULL);
    });
    // Flank decal, lying on the fuselage skin (plane normal ±Z). A 90° yaw turns the
    // card edge-on and sticks its width out past the taper.
    const panelGeo = getGeometry('nose:panel', () => new THREE.PlaneGeometry(1, 1));
    const along = Math.min(ext.lx * R * 0.34, ext.ly * R * 1.4);
    const tall = Math.min(ext.ly * R * 0.62, ext.lx * R * 0.4);
    const halfZ = ext.lz * 0.5 * R;
    for (const sgn of [1, -1]) {
      const panel = new THREE.Mesh(panelGeo, naMat);
      panel.position.set(ext.x * R, ext.deck * R * 0.35, sgn * halfZ * 0.995);
      panel.rotation.y = sgn > 0 ? 0 : Math.PI;
      panel.scale.set(Math.max(0.08 * R, along), Math.max(0.06 * R, tall), 1);
      g.add(panel);
    }
  }
}



// =============================================================================================
// FAMILY BUILDERS — each composes a multi-section hull scaled by `vis` (proportions) + `tier`.
// They receive (ctx) where ctx = { g, R, pal, hm, accent, cockpit, vis, tier, hints, seed, blinkers }
// and add geometry to ctx.g. Returns nothing.
// =============================================================================================

function buildScout(ctx) {
  const { g, R, pal, hm, cockpit, vis, hints } = ctx;
  const L = vis.length, W = vis.halfWidth, H = vis.height;
  // Fore slab is the narrow body the canopy, grime and lamps must fit. The aft slab is wider.
  ctx.fit = {
    beam: W * 0.8, height: H * 0.8, length: L * 0.62, centerX: L * 0.02,
    aftX: -L * 0.45, deckY: H * 0.4, canopyX: L * 0.18, canopyHalf: W * 0.4,
  };
  // forward fuselage (tapered) + aft hull slab + cheek fins
  const aft = new THREE.Mesh(hullSlabGeo(L * 0.6, H, W * 1.4), hm); aft.scale.setScalar(R); aft.position.x = -L * 0.15 * R; g.add(aft);
  const fore = new THREE.Mesh(hullSlabGeo(L * 0.35, H * 0.8, W * 0.8), hm); fore.scale.setScalar(R); fore.position.x = L * 0.32 * R; g.add(fore);
  const nose = new THREE.Mesh(noseConeGeo(W * 0.36, L * 0.28, 10), hm); nose.position.x = L * 0.58 * R; nose.scale.setScalar(R); g.add(nose);
  // cockpit canopy (recessed glass) — width clamped to the fore fuselage
  recessedCanopy(ctx, L * 0.18 * R, H * 0.42 * R, 0, R * 0.22, R * 0.14, R * 0.14);
  // cheek fins (tier-gated)
  const finCount = hints.finCount || 0;
  for (let i = 0; i < finCount; i++) {
    for (const sgn of [1, -1]) {
      const fin = new THREE.Mesh(hullSlabGeo(0.3, 0.18, 0.1), hm);
      fin.position.set(-L * 0.25 * R, H * (0.3 + i * 0.2) * R, sgn * W * (1.1 + i * 0.1) * R); fin.scale.setScalar(R); g.add(fin);
    }
  }
  // spine ribs (Mk.III)
  for (let r = 0; r < (hints.spineRibs || 0); r++) {
    const rib = new THREE.Mesh(getGeometry(`scout:rib${r}`, () => new THREE.BoxGeometry(0.06, 0.1, 0.4)), hm);
    rib.position.set((0.1 - r * 0.18) * R, H * 0.5 * R, 0); rib.scale.setScalar(R); g.add(rib);
  }
}

function buildFighter(ctx) {
  const { g, R, pal, hm, cockpit, vis, hints } = ctx;
  const L = vis.length, W = vis.halfWidth, H = vis.height;
  const sweep = hints.wingSweep || 0.6;
  ctx.fit = {
    beam: W * 0.5, height: H, length: L * 0.55, centerX: 0,
    aftX: -L * 0.275, deckY: H * 0.5, canopyX: L * 0.05, canopyHalf: W * 0.25,
  };
  // central fuselage (long, narrow) + nose
  const fus = new THREE.Mesh(hullSlabGeo(L * 0.55, H, W * 0.5), hm); fus.scale.setScalar(R); g.add(fus);
  const nose = new THREE.Mesh(noseConeGeo(W * 0.22, L * 0.36, 10), hm); nose.position.x = L * 0.42 * R; nose.scale.setScalar(R); g.add(nose);
  // swept delta wings (the signature silhouette) — beveled so the planform isn't a plank
  for (const sgn of [1, -1]) {
    const wing = new THREE.Mesh(hullSlabGeo(0.82, 0.05, 0.78), hm);
    wing.position.set(-L * 0.08 * R, 0, sgn * W * 0.7 * R); wing.rotation.y = sgn * sweep;
    wing.scale.set(R, R, R); g.add(wing);
    // wingtip rail
    const rail = new THREE.Mesh(hullSlabGeo(0.16, 0.04, 0.05), hm);
    rail.position.set(L * 0.18 * R, 0, sgn * W * 1.05 * R); rail.scale.setScalar(R); g.add(rail);
  }
  // canard foreplanes (tier-gated) near the nose
  if (hints.canard) {
    for (const sgn of [1, -1]) {
      const can = new THREE.Mesh(hullSlabGeo(0.2, 0.035, 0.22), hm);
      can.position.set(L * 0.22 * R, 0, sgn * W * 0.35 * R); can.rotation.y = sgn * 0.3; can.scale.setScalar(R); g.add(can);
    }
  }
  // cockpit
  recessedCanopy(ctx, L * 0.05 * R, H * 0.5 * R, 0, R * 0.2, R * 0.12, R * 0.12);
  // vertical stabilizer (tier Mk.II+)
  if ((hints.plating === 'paneled') || (hints.plating === 'armored')) {
    const stab = new THREE.Mesh(hullSlabGeo(0.26, 0.24, 0.04), hm);
    stab.position.set(-L * 0.2 * R, H * 0.7 * R, 0); stab.scale.setScalar(R); g.add(stab);
  }
  // armored cheek plates (Mk.III)
  if (hints.plating === 'armored') {
    for (const sgn of [1, -1]) {
      const plate = new THREE.Mesh(hullSlabGeo(0.4, 0.08, 0.12), hm);
      plate.position.set(L * 0.1 * R, -H * 0.2 * R, sgn * W * 0.3 * R); plate.scale.setScalar(R); g.add(plate);
    }
  }
}

function buildFreighter(ctx) {
  const { g, R, pal, hm, cockpit, vis, hints } = ctx;
  const L = vis.length, W = vis.halfWidth, H = vis.height;
  ctx.fit = {
    beam: W * 0.9, height: H * 0.7, length: L * 0.8, centerX: -L * 0.05,
    aftX: -L * 0.45, deckY: H * 0.35, canopyX: L * 0.32, canopyHalf: W * 0.28,
  };
  // long boxy spine + upswept bow
  const spine = new THREE.Mesh(hullSlabGeo(L * 0.8, H * 0.7, W * 0.9), hm); spine.scale.setScalar(R); spine.position.x = -L * 0.05 * R; g.add(spine);
  const bow = new THREE.Mesh(hullSlabGeo(L * 0.22, H * 0.6, W * 0.8), hm); bow.position.x = L * 0.4 * R; bow.scale.setScalar(R); g.add(bow);
  // bridge superstructure up front (the "cab")
  const bridge = new THREE.Mesh(hullSlabGeo(L * 0.18, H * 0.7, W * 0.5), hm); bridge.position.set(L * 0.32 * R, H * 0.7 * R, 0); bridge.scale.setScalar(R); g.add(bridge);
  const cab = new THREE.Mesh(getGeometry('frt:cab', () => new THREE.BoxGeometry(0.035, 0.07, 0.2)), cockpitGlassMaterial(pal)); cab.position.set(L * 0.4 * R, H * 0.78 * R, 0); cab.scale.setScalar(R); g.add(cab);
  // stacked cargo pods along the spine (count scales with tier hints)
  const cols = hints.podCols || 1, rows = hints.podRows || 2;
  const podMat = hullMaterial(pal, 16);
  for (let c = 0; c < cols; c++) {
    for (let r = 0; r < rows; r++) {
      for (const sgn of (cols > 1 ? [1, -1] : [0])) {
        const pod = new THREE.Mesh(hullSlabGeo(0.32, 0.4, 0.36), podMat);
        const px = (-L * 0.3 + c * 0.36) * R;
        const py = (r - (rows - 1) / 2) * 0.4 * R;
        pod.position.set(px, py, sgn * W * 0.55 * R); pod.scale.setScalar(R); g.add(pod);
        // pod end cap glow
        const cap = new THREE.Mesh(getGeometry('frt:cap', () => new THREE.CircleGeometry(0.08, 10)), emissiveMaterial(pal.accent, 0.4));
        cap.position.set(px - 0.17 * R, py, sgn * W * 0.55 * R); cap.rotation.y = -Math.PI / 2; cap.scale.setScalar(R); g.add(cap);
      }
    }
  }
  // spine accent strip
  const stripMat = emissiveMaterial(pal.accent, 0.36);
  const strip = new THREE.Mesh(getGeometry('frt:strip', () => new THREE.BoxGeometry(L * 0.62, 0.025, 0.03)), stripMat);
  strip.position.set(-L * 0.05 * R, H * 0.34 * R, 0); strip.scale.setScalar(R); g.add(strip);
}

function buildMiner(ctx) {
  const { g, R, pal, hm, cockpit, vis, hints } = ctx;
  const L = vis.length, W = vis.halfWidth, H = vis.height;
  ctx.fit = {
    beam: W * 1.1, height: H, length: L * 0.55, centerX: -L * 0.05,
    aftX: -L * 0.325, deckY: H * 0.5, canopyX: L * 0.05, canopyHalf: W * 0.55,
  };
  ctx.hasDrill = true;
  // wide industrial body (chunky, tall)
  const body = new THREE.Mesh(hullSlabGeo(L * 0.55, H, W * 1.1), hm); body.scale.setScalar(R); body.position.x = -L * 0.05 * R; g.add(body);
  const bow = new THREE.Mesh(hullSlabGeo(L * 0.2, H * 0.8, W * 0.8), hm); bow.position.x = L * 0.32 * R; bow.scale.setScalar(R); g.add(bow);
  // reinforced drill prow mount (always present — miners are defined by their head)
  const drillMount = new THREE.Mesh(getGeometry('miner:mount', () => new THREE.CylinderGeometry(0.28, 0.34, 0.36, 12).rotateZ(Math.PI / 2)), hm);
  drillMount.position.x = L * 0.4 * R; drillMount.scale.setScalar(R); g.add(drillMount);
  const bit = new THREE.Mesh(noseConeGeo(0.2, 0.48, 10), hm);
  bit.position.x = (L * 0.4 + 0.36) * R; bit.scale.setScalar(R); g.add(bit);
  // industrial side arms / scoop frames (count scales with tier)
  const armCount = hints.armCount || 2;
  const armMat = hullMaterial(pal, 8);
  for (let a = 0; a < armCount / 2; a++) {
    for (const sgn of [1, -1]) {
      const arm = new THREE.Mesh(hullSlabGeo(0.42, 0.08, 0.12), armMat);
      arm.position.set((L * 0.05 - a * 0.18) * R, H * (0.2 - a * 0.15) * R, sgn * W * (1.0 + a * 0.12) * R); arm.scale.setScalar(R); g.add(arm);
      // scoop bucket at the arm end
      const scoop = new THREE.Mesh(hullSlabGeo(0.16, 0.14, 0.14), armMat);
      scoop.position.set((L * 0.05 - a * 0.18) * R, H * (0.2 - a * 0.15) * R, sgn * W * (1.15 + a * 0.12) * R); scoop.scale.setScalar(R); g.add(scoop);
    }
  }
  // cockpit (raised, overlooking the drill)
  recessedCanopy(ctx, L * 0.05 * R, H * 0.55 * R, 0, R * 0.2, R * 0.12, R * 0.16);
  // dorsal machinery block
  const mach = new THREE.Mesh(hullSlabGeo(0.36, 0.22, 0.4), hm);
  mach.position.set(-L * 0.15 * R, H * 0.6 * R, 0); mach.scale.setScalar(R); g.add(mach);
}

function buildFrigate(ctx) {
  const { g, R, pal, hm, cockpit, vis, hints } = ctx;
  const L = vis.length, W = vis.halfWidth, H = vis.height;
  ctx.fit = {
    beam: W * 1.0, height: H, length: L * 0.7, centerX: -L * 0.05,
    aftX: -L * 0.4, deckY: H * 0.5, canopyHalf: W * 0.42,
  };
  // wedge hull: wide aft, narrowing forward
  const hull = new THREE.Mesh(hullSlabGeo(L * 0.7, H, W * 1.0), hm); hull.scale.setScalar(R); hull.position.x = -L * 0.05 * R; g.add(hull);
  const prow = new THREE.Mesh(noseConeGeo(W * 0.42, L * 0.32, 8), hm); prow.position.x = L * 0.42 * R; prow.scale.setScalar(R); g.add(prow);
  // tiered bridge tower (a warship's command island)
  const towerTiers = hints.towerTiers || 1;
  for (let t = 0; t < towerTiers; t++) {
    const tw = W * (0.45 - t * 0.12);
    const tower = new THREE.Mesh(hullSlabGeo(0.3, 0.18, Math.max(0.08, tw)), hm);
    tower.position.set(L * 0.12 * R, (H * 0.55 + t * 0.2) * R, 0); tower.scale.setScalar(R); g.add(tower);
    // tower window strip — a lit slit, not a white bar
    const win = new THREE.Mesh(getGeometry('frig:win', () => new THREE.BoxGeometry(0.04, 0.025, 0.2)), emissiveMaterial('#ffd98a', 0.45));
    win.position.set((L * 0.12 + 0.16) * R, (H * 0.55 + t * 0.2) * R, 0); win.scale.setScalar(R); g.add(win);
  }
  // broadside gun sponsons (the side battery bulges)
  const broadside = hints.broadsideGuns || 1;
  for (const sgn of [1, -1]) {
    for (let b = 0; b < broadside; b++) {
      const spon = new THREE.Mesh(hullSlabGeo(0.2, 0.14, 0.14), hm);
      spon.position.set((L * 0.05 - b * 0.22) * R, H * 0.1 * R, sgn * W * (0.46 + b * 0.04) * R); spon.scale.setScalar(R); g.add(spon);
    }
  }
  // armored belt strip along the waterline-equivalent
  const belt = new THREE.Mesh(getGeometry('frig:belt', () => new THREE.BoxGeometry(L * 0.58, 0.04, 0.03)), emissiveMaterial(pal.accent, 0.34));
  belt.position.set(-L * 0.05 * R, 0, W * 0.46 * R); belt.scale.setScalar(R); g.add(belt);
  const belt2 = cloneObjectPreservingUserData(belt, true); belt2.position.z = -W * 0.46 * R; g.add(belt2);
}

function buildCapital(ctx) {
  const { g, R, pal, hm, cockpit, vis, hints } = ctx;
  const L = vis.length, W = vis.halfWidth, H = vis.height;
  ctx.fit = {
    beam: W * 0.85, height: H * 0.85, length: L * 0.6, centerX: -L * 0.12,
    aftX: -L * 0.455, deckY: H * 0.42, canopyHalf: W * 0.32,
  };
  // massive multi-block spine (fore / mid / aft) — the leviathan silhouette
  const aft = new THREE.Mesh(hullSlabGeo(L * 0.35, H, W * 1.0), hm); aft.position.x = -L * 0.28 * R; aft.scale.setScalar(R); g.add(aft);
  const mid = new THREE.Mesh(hullSlabGeo(L * 0.3, H * 0.85, W * 0.85), hm); mid.scale.setScalar(R); g.add(mid);
  const fore = new THREE.Mesh(hullSlabGeo(L * 0.2, H * 0.7, W * 0.7), hm); fore.position.x = L * 0.3 * R; fore.scale.setScalar(R); g.add(fore);
  const prow = new THREE.Mesh(noseConeGeo(W * 0.3, L * 0.2, 8), hm); prow.position.x = L * 0.46 * R; prow.scale.setScalar(R); g.add(prow);
  // command tower cluster (beveled tiers, each narrower than the one under it)
  const towerTiers = hints.towerTiers || 2;
  for (let t = 0; t < towerTiers; t++) {
    const tw = Math.max(0.08, W * (0.42 - t * 0.1));
    const tower = new THREE.Mesh(hullSlabGeo(0.34, 0.22, tw), hm);
    tower.position.set(L * 0.08 * R, (H * 0.5 + t * 0.24) * R, 0); tower.scale.setScalar(R); g.add(tower);
    const win = new THREE.Mesh(getGeometry(`cap:win${t}`, () => new THREE.BoxGeometry(0.03, 0.02, 0.16)), emissiveMaterial('#ffd98a', 0.42));
    win.position.set((L * 0.08 + 0.18) * R, (H * 0.5 + t * 0.24) * R, 0); win.scale.setScalar(R); g.add(win);
  }
  // fin arrays grow from the flank, not from empty air beside it
  const finArrays = hints.finArrays || 1;
  for (let f = 0; f < finArrays; f++) {
    for (const sgn of [1, -1]) {
      const fin = new THREE.Mesh(hullSlabGeo(0.4, 0.28, 0.05), hm);
      fin.position.set((-L * 0.1 - f * 0.18) * R, H * (0.35 + f * 0.08) * R, sgn * W * (0.4 + f * 0.04) * R); fin.scale.setScalar(R); g.add(fin);
    }
  }
  // Collar around the top tier only. A hull-radius ring sliced through the tower.
  // Tube radius stays in normalized units; the mesh scale applies R once.
  const top = Math.max(0, towerTiers - 1);
  const collar = Math.max(0.06, W * (0.42 - top * 0.1) * 0.62);
  const ring = new THREE.Mesh(
    getGeometry(`cap:ring:${q(collar)}`, () => new THREE.TorusGeometry(collar, Math.max(0.008, collar * 0.12), 6, 28)),
    getMaterial(`cap:ring-mat:${pal.accent}:soft`, () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
      color: new THREE.Color(pal.accent).multiplyScalar(0.35),
      emissive: new THREE.Color(pal.accent),
      emissiveIntensity: 0.4,
      metalness: 0.2,
      roughness: 0.4,
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
    }), SHARED_MATERIAL_ROLE.HULL)),
  );
  ring.rotation.x = Math.PI / 2;
  ring.position.set(L * 0.08 * R, (H * 0.5 + top * 0.24 + 0.16) * R, 0);
  ring.scale.setScalar(R); g.add(ring);
  ctx.sensorRing = ring;
  const hangar = new THREE.Mesh(hullSlabGeo(0.42, 0.08, 0.32), hm);
  hangar.position.set(-L * 0.05 * R, -H * 0.4 * R, 0); hangar.scale.setScalar(R); g.add(hangar);
}

function buildMultirole(ctx) {
  const { g, R, pal, hm, cockpit, vis, hints } = ctx;
  const L = vis.length, W = vis.halfWidth, H = vis.height;
  ctx.fit = {
    beam: W * 1.0, height: Math.max(H, W), length: L * 0.6, centerX: 0,
    aftX: -L * 0.3, deckY: W * 0.5, canopyX: L * 0.12, canopyHalf: W * 0.48,
  };
  // cylindrical fuselage + nose + winglets (the balanced explorer/drifter shape)
  const fus = new THREE.Mesh(getGeometry('mul:fus', () => new THREE.CylinderGeometry(W * 0.46, W * 0.62, L * 0.6, 16).rotateZ(Math.PI / 2)), hm);
  fus.scale.setScalar(R); g.add(fus);
  const nose = new THREE.Mesh(noseConeGeo(W * 0.4, L * 0.32, 12), hm); nose.position.x = L * 0.42 * R; nose.scale.setScalar(R); g.add(nose);
  // engine nacelles on pylons (count scales with tier). Open-ish bells hide the flat end cap.
  const nacelles = hints.nacelles || 2;
  for (let n = 0; n < nacelles / 2; n++) {
    for (const sgn of [1, -1]) {
      const pz = sgn * W * (0.72 + n * 0.12) * R;
      const pylon = new THREE.Mesh(hullSlabGeo(0.26, 0.05, 0.08), hm);
      pylon.position.set(-L * 0.12 * R, -H * 0.05 * R, pz * 0.72); pylon.scale.setScalar(R); g.add(pylon);
      const nacelle = new THREE.Mesh(getGeometry(`mul:nacelle${n}`, () => new THREE.CylinderGeometry(0.13, 0.15, 0.48, 16).rotateZ(Math.PI / 2)), hm);
      nacelle.position.set(-L * 0.16 * R, -H * 0.12 * R, pz); nacelle.scale.setScalar(R); g.add(nacelle);
      const bell = new THREE.Mesh(getGeometry('mul:bell', () => new THREE.CylinderGeometry(0.17, 0.1, 0.14, 16).rotateZ(Math.PI / 2)), hm);
      bell.position.set((-L * 0.16 - 0.28) * R, -H * 0.12 * R, pz); bell.scale.setScalar(R); g.add(bell);
    }
  }
  // winglets
  if (hints.winglets) {
    for (const sgn of [1, -1]) {
      const wl = new THREE.Mesh(hullSlabGeo(0.32, 0.03, 0.14), hm);
      wl.position.set(L * 0.02 * R, -H * 0.02 * R, sgn * W * 0.7 * R); wl.rotation.y = sgn * 0.25; wl.scale.setScalar(R); g.add(wl);
    }
  }
  recessedCanopy(ctx, L * 0.12 * R, W * 0.42 * R, 0, R * 0.16, R * 0.1, R * 0.12);
}

// =============================================================================================
// ENEMY FAMILY BUILDERS (graphics spec Workstream D)
// Each enemy archetype renders as its OWN hostile silhouette — not a recolored player hull.
// Design rule (model-recipes §"Obstacle And Enemy Families"): each must have a unique silhouette,
// a material cue for danger, and telegraph its role from distance. Dark-shape distinctiveness is
// the acceptance test: no two may share an outline.
// All builders reuse the same ctx contract as player families: { g, R, pal, hm, accent, cockpit,
// vis, tier, hints, seed, blinkers }. They add geometry to ctx.g and return nothing.
// =============================================================================================

// drone_swarm — Wasp Swarmer. Tiny, asymmetric, spiked. Reads: disposable, numerous, fragile.
function buildDroneSwarm(ctx) {
  const { g, R, hm, accent, vis } = ctx;
  const s = (vis.length || 1.0) * 0.7;
  const body = new THREE.Mesh(getGeometry('edr:droneBody', () => new THREE.OctahedronGeometry(0.55, 0)), hm);
  body.scale.set(s * R, s * R * 0.62, s * R); body.rotation.y = Math.PI / 4; g.add(body);
  const reach = 0.55 * s;
  const spike = getGeometry('edr:spike', () => new THREE.ConeGeometry(0.12, 0.62, 6));
  const front = new THREE.Mesh(spike, hm);
  front.rotation.x = Math.PI / 2;
  // Cone half-length is 0.31*R. Base sits inside the forward vertex; apex clears it.
  front.position.set(0, 0, reach * 0.42 * R + 0.31 * R);
  front.scale.setScalar(R); g.add(front);
  const lSpike = new THREE.Mesh(spike, hm);
  lSpike.rotation.set(Math.PI / 2, 0, 0.85);
  lSpike.position.set(-reach * 0.28 * R, 0, -reach * 0.05 * R);
  lSpike.scale.setScalar(R * 0.62); g.add(lSpike);
  const rSpike = new THREE.Mesh(spike, hm);
  rSpike.rotation.set(Math.PI / 2, 0, -0.85);
  rSpike.position.set(reach * 0.28 * R, 0, -reach * 0.05 * R);
  rSpike.scale.setScalar(R * 0.62); g.add(rSpike);
  const nozLen = 0.24;
  const noz = new THREE.Mesh(getGeometry('edr:droneNoz', () => new THREE.CylinderGeometry(0.1, 0.16, nozLen, 10).rotateX(Math.PI / 2)), hm);
  const aft = -reach * 0.55 * R;
  noz.position.set(0, 0, aft - nozLen * 0.22 * R);
  noz.scale.setScalar(R); g.add(noz);
  const glow = new THREE.Mesh(getGeometry('edr:droneGlow', () => new THREE.CircleGeometry(0.09, 12)), accent);
  glow.position.set(0, 0, noz.position.z - 0.1 * R);
  glow.scale.setScalar(R * 0.7); g.add(glow);
}

// sniper_lance — Lancer Sniper. Slim needle, very long barrel, exposed cooling fins. Reads: keep distance.
function buildSniperLance(ctx) {
  const { g, R, hm, accent, vis } = ctx;
  const L = vis.length || 1.6, W = (vis.halfWidth || 0.35) * 0.6;
  // CapsuleGeometry is along Y; rotate around X to lie along Z (the ship's forward axis).
  // (rotation.z would lay it sideways along X — wrong.)
  const fuse = new THREE.Mesh(getGeometry('edr:lanceFuse', () => new THREE.CapsuleGeometry(0.18, 0.9, 4, 8)), hm);
  fuse.rotation.x = Math.PI / 2; fuse.scale.set(R * 0.9, R, R * 0.9); g.add(fuse);
  const lanceLen = 1.05;
  const lance = new THREE.Mesh(getGeometry('edr:lance', () => new THREE.CylinderGeometry(0.05, 0.09, lanceLen, 8)), hm);
  lance.rotation.x = Math.PI / 2; lance.position.set(0, 0, L * R * 0.55); lance.scale.setScalar(R); g.add(lance);
  const lanceTip = new THREE.Mesh(getGeometry('edr:lanceTip', () => new THREE.ConeGeometry(0.055, 0.16, 8)), accent);
  lanceTip.rotation.x = Math.PI / 2;
  // Base of the tip meets the muzzle. Apex is +Z after the X rotation.
  lanceTip.position.set(0, 0, L * R * 0.55 + lanceLen * 0.5 * R + 0.05 * R);
  lanceTip.scale.setScalar(R); g.add(lanceTip);
  const finGeo = () => getGeometry('edr:radiator', () => hullSlabGeo(0.035, 0.32, 0.36).clone());
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const fin = new THREE.Mesh(finGeo(), hm);
    fin.position.set(Math.cos(a) * W * R * 1.1, Math.sin(a) * W * R * 1.1, -L * R * 0.25);
    fin.rotation.z = a; fin.scale.setScalar(R); g.add(fin);
  }
  for (const dx of [-0.12, 0.12]) {
    const n = new THREE.Mesh(getGeometry('edr:lanceNoz', () => new THREE.CylinderGeometry(0.06, 0.09, 0.2, 8).rotateX(Math.PI / 2)), hm);
    n.position.set(dx * R, 0, -0.66 * R); n.scale.setScalar(R); g.add(n);
  }
}

// bruiser_armor — Bruiser Brawler. Bulky hex slab, layered armor plates, turret nacelles. Reads: tanky, slow.
function buildBruiserArmor(ctx) {
  const { g, R, hm, accent, vis } = ctx;
  const L = vis.length || 1.2, W = vis.halfWidth || 0.75;
  // CylinderGeometry(radiusTop, radiusBottom, height) is along Y. Rotate around X → height maps
  // to Z (forward). So local Y (height) must carry the ship length L; radii (local X,Z) carry the
  // beam/height profile. Scale order: (radiusX=W, height=L, radiusZ=profile).
  const body = new THREE.Mesh(getGeometry('edr:bruiserBody', () => new THREE.CylinderGeometry(0.55, 0.65, 1.0, 12)), hm);
  body.rotation.x = Math.PI / 2; body.scale.set(W * 1.3 * R, L * R, R); g.add(body);
  const armorMat = cloneMaterialPreservingShaderHooks(hm); armorMat.color.multiplyScalar(0.55);
  for (let i = 0; i < 3; i++) {
    const plate = new THREE.Mesh(hullSlabGeo(0.46, 0.06, 0.26), armorMat);
    plate.position.set(0, R * (0.38 + i * 0.045), L * R * (0.12 - i * 0.16)); plate.scale.setScalar(R); g.add(plate);
  }
  for (const dx of [-0.7, 0.7]) {
    const nace = new THREE.Mesh(getGeometry('edr:turretNace', () => new THREE.CylinderGeometry(0.16, 0.2, 0.3, 8)), hm);
    nace.position.set(dx * W * R, R * 0.15, 0); nace.scale.setScalar(R); g.add(nace);
    const barbette = new THREE.Mesh(getGeometry('edr:barbette', () => new THREE.CylinderGeometry(0.04, 0.05, 0.32, 8)), accent);
    barbette.rotation.x = Math.PI / 2; barbette.position.set(dx * W * R, R * 0.15, R * 0.3); barbette.scale.setScalar(R); g.add(barbette);
  }
  for (let i = -1; i <= 1; i++) {
    const n = new THREE.Mesh(getGeometry('edr:bruiserNoz', () => new THREE.CylinderGeometry(0.12, 0.17, 0.26, 10).rotateX(Math.PI / 2)), hm);
    n.position.set(i * 0.22 * R, 0, -L * R * 0.5 - 0.06 * R); n.scale.setScalar(R); g.add(n);
  }
}

// trader_haul — Fleeing Trader. Bulbous cargo hull, container stacks, wide 4-nozzle engine bank. Reads: prey.
function buildTraderHaul(ctx) {
  const { g, R, hm, vis } = ctx;
  const L = vis.length || 1.3;
  const hold = new THREE.Mesh(getGeometry('edr:hold', () => new THREE.SphereGeometry(0.5, 12, 8)), hm);
  hold.scale.set(R * 0.9, R * 0.8, L * R * 0.85); hold.position.set(0, 0, -L * R * 0.05); g.add(hold);
  const cock = new THREE.Mesh(getGeometry('edr:traderCock', () => new THREE.SphereGeometry(0.18, 8, 6)), ctx.cockpit);
  cock.scale.setScalar(R); cock.position.set(0, R * 0.1, L * R * 0.45); g.add(cock);
  const contMat = cloneMaterialPreservingShaderHooks(hm); contMat.color.multiplyScalar(0.75);
  for (let i = 0; i < 3; i++) {
    const c = new THREE.Mesh(hullSlabGeo(0.36, 0.18, 0.26), contMat);
    c.position.set((i - 1) * 0.22 * R, 0.34 * R, L * R * (0.02 - i * 0.1)); c.scale.setScalar(R); g.add(c);
  }
  const aftPole = -L * R * 0.05 - 0.5 * L * R * 0.85;
  for (let i = 0; i < 4; i++) {
    const dx = (i % 2 === 0 ? -1 : 1) * (0.12 + Math.floor(i / 2) * 0.08);
    const dy = Math.floor(i / 2) === 0 ? -0.08 : 0.1;
    const n = new THREE.Mesh(getGeometry('edr:traderNoz', () => new THREE.CylinderGeometry(0.08, 0.12, 0.22, 10).rotateX(Math.PI / 2)), hm);
    n.position.set(dx * R, dy * R, aftPole - 0.04 * R); n.scale.setScalar(R); g.add(n);
  }
}

// pirate_swoop — Reaver Pirate. Asymmetric, greeble-heavy, exposed mismatched engines. Reads: raider/scavenger.
function buildPirateSwoop(ctx) {
  const { g, R, hm, accent, vis } = ctx;
  const L = vis.length || 1.3, W = vis.halfWidth || 0.55;
  const hullShape = new THREE.Shape();
  hullShape.moveTo(0, L * 0.6); hullShape.lineTo(W * 0.8, -L * 0.4);
  hullShape.lineTo(W * 0.3, -L * 0.55); hullShape.lineTo(-W * 1.0, -L * 0.2);
  hullShape.lineTo(-W * 0.5, L * 0.3); hullShape.closePath();
  // ExtrudeGeometry lies in XY; rotate -90° around X so the flat hull deck lies in the XZ plane
  // (top-down ship plane) with the extrude depth becoming the hull's vertical thickness.
  const hullGeo = getGeometry('edr:swoopHull', () => new THREE.ExtrudeGeometry(hullShape, { depth: 0.3, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.08, bevelSegments: 1 }));
  hullGeo.center();
  const hull = new THREE.Mesh(hullGeo, hm);
  hull.rotation.x = -Math.PI / 2; hull.scale.setScalar(R); g.add(hull);
  const swoopX = [-0.40, -0.15, 0.10, 0.28, 0.42];
  const swoopZ = [0.20, -0.25, 0.15, -0.10, 0.30];
  for (let i = 0; i < 5; i++) {
    const box = new THREE.Mesh(hullSlabGeo(0.12, 0.08, 0.12), hm);
    box.position.set(swoopX[i] * W * R, R * 0.16, swoopZ[i] * L * R);
    box.scale.setScalar(R); g.add(box);
  }
  const sizes = [0.16, 0.11, 0.13];
  for (let i = 0; i < 3; i++) {
    const n = new THREE.Mesh(getGeometry(`edr:swoopNoz${i}`, () => new THREE.CylinderGeometry(sizes[i] * 0.7, sizes[i], 0.2, 8).rotateX(Math.PI / 2)), hm);
    n.position.set((i - 1) * 0.16 * R, -0.04 * R, -L * R * 0.42); n.scale.setScalar(R); g.add(n);
  }
  const stripe = new THREE.Mesh(getGeometry('edr:stripe', () => new THREE.BoxGeometry(W * 0.9, 0.025, 0.05)), accent);
  stripe.position.set(0, R * 0.16, L * R * 0.08); stripe.scale.setScalar(R); g.add(stripe);
}

// corsair_blade — Corsair Raider. Sharp angular blade wings, swept, elite pirate. Reads: fast, dangerous, elite.
function buildCorsairBlade(ctx) {
  const { g, R, hm, vis } = ctx;
  const L = vis.length || 1.4, W = vis.halfWidth || 0.7;
  const fuse = new THREE.Mesh(getGeometry('edr:bladeFuse', () => new THREE.ConeGeometry(0.28, L, 4)), hm);
  fuse.rotation.x = Math.PI / 2; fuse.scale.set(R * 0.9, R * 0.7, R); g.add(fuse);
  for (const dx of [-1, 1]) {
    const wingShape = new THREE.Shape();
    wingShape.moveTo(0, L * 0.2); wingShape.lineTo(dx * W * 1.0, -L * 0.1);
    wingShape.lineTo(dx * W * 0.7, -L * 0.35); wingShape.lineTo(0, -L * 0.1); wingShape.closePath();
    // ExtrudeGeometry lies in the XY plane (shape) extruded along +Z. For a top-down ship the wing
    // must be flat in the XZ plane, so rotate -90° around X: shape-Y → world -Z (forward), extrude-Z → world Y (thin).
    const wingGeo = getGeometry(`edr:bladeWing${dx}`, () => new THREE.ExtrudeGeometry(wingShape, { depth: 0.07, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.02, bevelSegments: 1 }));
    wingGeo.center();
    const wing = new THREE.Mesh(wingGeo, hm);
    wing.rotation.x = -Math.PI / 2; wing.scale.setScalar(R); g.add(wing);
  }
  for (const dx of [-1, 1]) {
    // Wing geometry is centered, so the outer tip lands near ±W/2, not at the uncentered shape point.
    const tip = lampFixture('#ff4a3a', R * 0.035, 1.05);
    tip.position.set(dx * W * 0.5 * R, 0.05 * R, 0.02 * L * R); g.add(tip);
  }
  for (const dx of [-0.18, 0.18]) {
    const n = new THREE.Mesh(getGeometry('edr:bladeNoz', () => new THREE.CylinderGeometry(0.09, 0.13, 0.24, 10).rotateX(Math.PI / 2)), hm);
    n.position.set(dx * R, 0, -L * 0.35 * R - 0.05 * R); n.scale.setScalar(R); g.add(n);
  }
}

// patrol_interdict — Patrol Interceptor. Angular, interdiction webs, blue authority lights. Reads: police/pursuit.
function buildPatrolInterdict(ctx) {
  const { g, R, hm, vis } = ctx;
  const L = vis.length || 1.5, W = vis.halfWidth || 0.55;
  // CapsuleGeometry along Y → rotate around X to lie along Z (forward axis).
  const fuse = new THREE.Mesh(getGeometry('edr:interdictFuse', () => new THREE.CapsuleGeometry(0.22, 1.0, 4, 10)), hm);
  fuse.rotation.x = Math.PI / 2; fuse.scale.set(R * 0.85, R, R * 0.85); g.add(fuse);
  for (const dx of [-1, 1]) {
    // Horizontal vane. A RingGeometry stands in XY and disappears edge-on from the chase camera.
    const web = new THREE.Mesh(hullSlabGeo(0.55, 0.04, 0.42), hm);
    web.position.set(dx * 0.42 * R, 0, -0.08 * R); web.scale.setScalar(R); g.add(web);
    const glow = lampFixture('#3aa0ff', R * 0.036, 1.05);
    glow.position.set(dx * 0.62 * R, 0.02 * R, -0.08 * R); g.add(glow);
  }
  for (const dx of [-1, 1]) {
    const light = lampFixture('#3aa0ff', R * 0.03, 1.0);
    light.position.set(dx * 0.16 * R, 0.16 * R, 0.42 * R); g.add(light);
  }
  for (const dx of [-0.14, 0.14]) {
    const n = new THREE.Mesh(getGeometry('edr:interdictNoz', () => new THREE.CylinderGeometry(0.08, 0.11, 0.22, 10).rotateX(Math.PI / 2)), hm);
    n.position.set(dx * R, 0, -0.7 * R); n.scale.setScalar(R); g.add(n);
  }
}

// dreadnought_enemy — Dreadnought 'Iron Maw' (boss). Hand-authored capital: multi-section spine,
// command tower, sensor ring, broadside turrets, signature split prow. The showpiece enemy.
function buildDreadnoughtEnemy(ctx) {
  const { g, R, hm, accent, vis, hints } = ctx;
  const L = vis.length || 2.6, W = vis.halfWidth || 0.9;
  const towerTiers = hints.towerTiers || 3;
  const fore = new THREE.Mesh(getGeometry('edr:dreadFore', () => new THREE.CylinderGeometry(0.35, 0.5, 0.9, 8)), hm);
  fore.rotation.x = Math.PI / 2; fore.scale.set(R, R, R); fore.position.set(0, 0, L * R * 0.3); g.add(fore);
  const mid = new THREE.Mesh(hullSlabGeo(1.15, 0.42, 1.0), hm);
  mid.scale.setScalar(R); g.add(mid);
  const aft = new THREE.Mesh(getGeometry('edr:dreadAft', () => new THREE.CylinderGeometry(0.55, 0.4, 0.8, 8)), hm);
  aft.rotation.x = Math.PI / 2; aft.scale.set(R, R, R); aft.position.set(0, 0, -L * R * 0.35); g.add(aft);
  for (let i = 0; i < towerTiers; i++) {
    const tw = 0.4 - i * 0.08;
    const tier = new THREE.Mesh(hullSlabGeo(Math.max(0.12, tw), 0.14, Math.max(0.12, tw)), hm);
    tier.position.set(0, R * (0.3 + i * 0.2), L * R * 0.05); tier.scale.setScalar(R); g.add(tier);
  }
  const ring = new THREE.Mesh(getGeometry('edr:dreadRing', () => new THREE.TorusGeometry(0.42, 0.028, 8, 24)), hm);
  ring.rotation.x = Math.PI / 2; ring.position.set(0, R * 0.5, -L * R * 0.1); ring.scale.setScalar(R); g.add(ring);
  const turretN = 4 + (hints.greeble > 0.8 ? 2 : 0);
  for (let i = 0; i < turretN; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const zt = L * R * (0.3 - Math.floor(i / 2) * 0.4);
    const base = new THREE.Mesh(getGeometry(`edr:dreadTurretB${i}`, () => new THREE.CylinderGeometry(0.12, 0.15, 0.2, 8)), hm);
    base.position.set(side * W * R * 0.75, R * 0.15, zt); base.scale.setScalar(R); g.add(base);
    const barrel = new THREE.Mesh(getGeometry(`edr:dreadTurret${i}`, () => new THREE.CylinderGeometry(0.04, 0.05, 0.4, 6)), accent);
    barrel.rotation.x = Math.PI / 2; barrel.position.set(side * W * R * 0.75, R * 0.15, zt + R * 0.3); barrel.scale.setScalar(R); g.add(barrel);
  }
  for (let i = 0; i < 4; i++) {
    const dx = (i % 2 === 0 ? -1 : 1) * (0.2 + Math.floor(i / 2) * 0.08);
    const n = new THREE.Mesh(getGeometry(`edr:dreadNoz${i}`, () => new THREE.CylinderGeometry(0.11, 0.15, 0.28, 10).rotateX(Math.PI / 2)), hm);
    n.position.set(dx * R, 0, -L * R * 0.35 - 0.48 * R); n.scale.setScalar(R); g.add(n);
  }
  // signature split prow — the "iron maw" that names the boss.
  for (const dx of [-1, 1]) {
    const jaw = new THREE.Mesh(getGeometry(`edr:jaw${dx}`, () => new THREE.ConeGeometry(0.18, 0.6, 4)), hm);
    jaw.rotation.x = -Math.PI / 2; jaw.position.set(dx * 0.18 * R, -R * 0.05, L * R * 0.75); jaw.scale.setScalar(R); g.add(jaw);
  }
}

// detonator_dart — Detonator Dart. A warhead with an engine strapped on: fat bomb nose,
// cruciform tail fins, one hot fuse lamp. Reads: flying bomb — it is not here to shoot you.
function buildDetonatorDart(ctx) {
  const { g, R, hm, accent, vis } = ctx;
  const L = vis.length || 1.1;
  // The payload is most of the silhouette — the hull is a bomb first and a ship second.
  const warhead = new THREE.Mesh(getGeometry('edr:dartWarhead', () => new THREE.SphereGeometry(0.42, 16, 12)), hm);
  warhead.scale.set(R * 0.95, R * 0.8, R * 0.95); warhead.position.set(0, 0, 0.22 * R); g.add(warhead);
  const band = new THREE.Mesh(getGeometry('edr:dartBand', () => new THREE.TorusGeometry(0.4, 0.028, 6, 18)), accent);
  band.scale.set(R * 0.95, R * 0.8, R * 0.95); band.position.set(0, 0, 0.22 * R); g.add(band);
  const cap = new THREE.Mesh(getGeometry('edr:dartCap', () => new THREE.ConeGeometry(0.16, 0.3, 8)), hm);
  cap.rotation.x = Math.PI / 2; cap.position.set(0, 0, 0.68 * R); cap.scale.setScalar(R); g.add(cap);
  const neck = new THREE.Mesh(getGeometry('edr:dartNeck', () => new THREE.CylinderGeometry(0.14, 0.2, 0.55, 8)), hm);
  neck.rotation.x = Math.PI / 2; neck.position.set(0, 0, -L * R * 0.12); neck.scale.setScalar(R); g.add(neck);
  // Cruciform tail fins: the flying-bomb planform — no other hostile silhouette carries them.
  const finGeo = getGeometry('edr:dartFin', () => hullSlabGeo(0.3, 0.04, 0.22).clone());
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const fin = new THREE.Mesh(finGeo, hm);
    fin.position.set(Math.cos(a) * 0.2 * R, Math.sin(a) * 0.2 * R, -L * R * 0.12 - 0.06 * R);
    fin.rotation.z = a; fin.scale.setScalar(R); g.add(fin);
  }
  const noz = new THREE.Mesh(getGeometry('edr:dartNoz', () => new THREE.CylinderGeometry(0.1, 0.16, 0.24, 10).rotateX(Math.PI / 2)), hm);
  noz.position.set(0, 0, -L * R * 0.12 - 0.34 * R); noz.scale.setScalar(R); g.add(noz);
  const glow = new THREE.Mesh(getGeometry('edr:dartGlow', () => new THREE.CircleGeometry(0.08, 10)), accent);
  glow.position.set(0, 0, noz.position.z - 0.1 * R); glow.scale.setScalar(R * 0.75); g.add(glow);
  // The lit fuse lamp above the warhead: the one light on this hull that means "running".
  const fuse = createDetonatorDartFuse(R * 0.04);
  fuse.root.position.set(0, 0.4 * R, 0.22 * R);
  g.add(fuse.root);
  ctx.updateFuseLamp = fuse.update;
}

// One specialist fallback body for the recovery-role silhouettes. Normal play selects the
// packaged authored whole ships; this shape only stands in when that admission has no body
// (dev/test/asset-missing), so one role-readable hull covers all four silhouette keys.
// The factory's frame is +X forward, +Y up, and the body stays in a child group so canonical
// hardpoints, engines, weapons and the native body stay untouched.
function buildEnemyRoleFallback(ctx) {
  const { R, hm, accent } = ctx;
  const key = ctx.roleVariant || 'specialist';
  const root = new THREE.Group();
  root.name = `enemy-role-fallback:${key}`;
  root.userData.roleFallbackGeometry = key;
  ctx.g.add(root);
  const part = (geometry, material, x, y, z) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x * R, y * R, z * R);
    mesh.scale.setScalar(R);
    root.add(mesh);
    return mesh;
  };
  const core = part(getGeometry('role:core', () => new THREE.BoxGeometry(1.42, 0.24, 0.17)), hm, -0.02, 0, 0);
  core.name = 'role-core';
  part(getGeometry('role:aft', () => new THREE.BoxGeometry(0.76, 0.20, 0.36)), hm, -0.34, 0, 0);
  const plate = getGeometry('role:plate', () => new THREE.BoxGeometry(0.16, 0.06, 0.34));
  for (let i = 0; i < 2; i++) part(plate, hm, -0.56 + i * 0.19, 0.13 + i * 0.025, 0);
  const nozzle = getGeometry('role:nozzle', () => new THREE.CylinderGeometry(0.045, 0.055, 0.12, 8));
  for (let i = 0; i < 2; i++) {
    const mesh = part(nozzle, hm, -0.70, 0, (i - 0.5) * 0.08);
    mesh.rotation.z = Math.PI / 2;
  }
  const nose = new THREE.Group();
  nose.name = 'role-nose';
  nose.position.x = 0.48 * R;
  root.add(nose);
  const noseMesh = new THREE.Mesh(getGeometry('role:nose', () => new THREE.ConeGeometry(0.075, 0.42, 6)), hm);
  noseMesh.scale.setScalar(R);
  noseMesh.rotation.z = -Math.PI / 2;
  nose.add(noseMesh);
  // The role-readable signature: two outboard pylons with vanes and lit orbs, tagged so the
  // dispatch contract stays visible to tests and probes.
  const sig = new THREE.Group();
  sig.name = `enemy-role-variant:${key}`;
  sig.userData.roleVariant = key;
  root.add(sig);
  const pylon = getGeometry('role:pylon', () => new THREE.CylinderGeometry(0.035, 0.045, 0.48, 6));
  const vane = getGeometry('role:vane', () => new THREE.BoxGeometry(0.24, 0.32, 0.025));
  const orb = getGeometry('role:orb', () => new THREE.SphereGeometry(0.05, 10, 8));
  for (const side of [-1, 1]) {
    const tilt = side * 0.02;
    const p = new THREE.Mesh(pylon, hm);
    p.position.set(-0.33 * R, 0.28 * R, side * 0.20 * R);
    p.scale.setScalar(R); p.rotation.x = tilt; sig.add(p);
    const v = new THREE.Mesh(vane, accent);
    v.position.set(-0.33 * R, 0.46 * R, side * 0.20 * R);
    v.scale.setScalar(R); v.rotation.x = tilt; sig.add(v);
    const o = new THREE.Mesh(orb, accent);
    o.position.set(-0.33 * R, 0.64 * R, side * 0.20 * R);
    o.scale.setScalar(R); sig.add(o);
  }
}

const ENEMY_ROLE_FALLBACK_BUILDERS = {
  warden_screen: buildEnemyRoleFallback,
  anchor_dish: buildEnemyRoleFallback,
  jackal_rack: buildEnemyRoleFallback,
  customs_prow: buildEnemyRoleFallback,
};

const ENEMY_FAMILY_BUILDERS = {
  drone_swarm: buildDroneSwarm,
  sniper_lance: buildSniperLance,
  bruiser_armor: buildBruiserArmor,
  trader_haul: buildTraderHaul,
  pirate_swoop: buildPirateSwoop,
  corsair_blade: buildCorsairBlade,
  patrol_interdict: buildPatrolInterdict,
  dreadnought_enemy: buildDreadnoughtEnemy,
  detonator_dart: buildDetonatorDart,
  last_argument: buildDreadnoughtEnemy,
  kilnback: buildBruiserArmor,
  mothlight: buildSniperLance,
  pallet_jack: buildTraderHaul,
  // Specialist recovery art only: production admits the selected authored whole ship.
  ...ENEMY_ROLE_FALLBACK_BUILDERS,
};

const FAMILY_BUILDERS = {
  scout: buildScout, fighter: buildFighter, freighter: buildFreighter, miner: buildMiner,
  frigate: buildFrigate, capital: buildCapital, multirole: buildMultirole,
};

// =============================================================================================
// ORCHESTRATOR
// =============================================================================================
// These silhouettes are authored +Z forward. The orchestrator grafts (canopy, grime slab,
// engines, dish, blinkers, nose art) are +X parts measured on the packaged ship. Putting
// them on a +Z body cuts a Kestrel across the beam. Role-variant fallbacks stay +X and
// still receive the grafts.
const Z_FORWARD_SILHOUETTES = new Set([
  'drone_swarm', 'sniper_lance', 'bruiser_armor', 'trader_haul', 'pirate_swoop',
  'corsair_blade', 'patrol_interdict', 'dreadnought_enemy', 'detonator_dart',
  'last_argument', 'kilnback', 'mothlight', 'pallet_jack',
]);

// Project the shared stencil in hull space before the procedural parts are batched.
function paintProceduralLivery(hull, baseMaterial, decalId) {
  const box = new THREE.Box3().setFromObject(hull);
  const center = box.getCenter(new THREE.Vector3()).toArray();
  const size = box.getSize(new THREE.Vector3()).toArray();
  const material = getMaterial(`livery:${baseMaterial.id}:${decalId}:${center}:${size}`, () => {
    const painted = cloneMaterialPreservingShaderHooks(baseMaterial);
    painted.userData.spacefaceHullStencils = stencilPayloadFor(decalId, { center, size }, WEAR_BY_CLASS.civil_trader);
    return painted;
  });
  hull.traverse((mesh) => {
    if (!mesh.isMesh || mesh.material !== baseMaterial) return;
    mesh.geometry = prepareHullLayoutGeometry(mesh.geometry, mesh.matrixWorld);
    mesh.material = material;
  });
}

function buildShipMesh(e, pal, chromeMaterials) {
  const R = e.radius || 12;
  const defId = (e.data && e.data.defId) || 'ship_kestrel';
  const def = SHIP_BY_ID.get(defId) || SHIP_BY_ID.get('ship_kestrel');
  const vis = (def && def.visuals) || {};
  // Enemy silhouette override (graphics spec Workstream D): an NPC carrying data.silhouette
  // renders as its OWN hostile family, not the player ship-def's family. Player ships have no
  // silhouette field and fall through to familyFor() as before.
  const enemySil = e.data && e.data.silhouette;
  const family = (enemySil && ENEMY_FAMILY_BUILDERS[enemySil]) ? enemySil : familyFor(defId);
  const isEnemyFamily = !!enemySil && !!ENEMY_FAMILY_BUILDERS[enemySil];
  const recipe = recipeFor(defId);
  const tierRow = tierForLoadout(defId, (e.data && e.data.fittings) || [], e.data && e.data.visualTier);
  const seed = hashId(`${defId}|${family}|${tierRow.name || ''}|${Math.round(R)}`);
  const hints = Object.assign({ plating: 'smooth', greeble: 0.5 }, tierRow.hints || {});
  const loadout = loadoutProps(e);
  const blinkers = [];

  const hm = hullMaterial(pal, recipe.panelCount);
  const accent = hotSurface(pal.accent, 0.46);
  const cockpit = cockpitGlassMaterial(pal);

  // Two-layer structure for banking: `g` is rolled by the renderer; `outer` holds yaw+position.
  const g = new THREE.Group();
  const outer = new THREE.Group();
  outer.add(g);
  outer.userData.hull = g;
  outer.userData.engines = [];
  outer.userData.tierName = tierRow.name || 'Mk.I';

  const ctx = { g, R, pal, hm, accent, cockpit, vis: { length: 1.4, halfWidth: 0.5, height: 0.35, ...(vis.proportions || {}) }, tier: tierRow, hints, seed, blinkers };
  ctx.roleVariant = isEnemyFamily ? family : null;

  // 1) build the family hull — player families from FAMILY_BUILDERS, enemy silhouettes from
  //    ENEMY_FAMILY_BUILDERS (graphics spec Workstream D: enemies render as their own hostile forms).
  const builder = isEnemyFamily ? ENEMY_FAMILY_BUILDERS[family] : (FAMILY_BUILDERS[family] || buildMultirole);
  builder(ctx);
  if (pal.decalId?.startsWith('livery:')) paintProceduralLivery(g, hm, pal.decalId);
  // +Z hostile silhouettes already carry their own nozzles, lamps and planform.
  const zForwardEnemy = isEnemyFamily && Z_FORWARD_SILHOUETTES.has(family);

  if (!zForwardEnemy) {
  // 2) armor panel shell (tier Mk.II paneled / Mk.III armored): a slightly-larger shell with denser
  //    plating + decals so upgraded ships visibly read as reinforced. Sized to the fuselage.
  if (hints.plating === 'paneled' || hints.plating === 'armored') {
    const fit = ctx.fit;
    const L = fit ? fit.length : ctx.vis.length;
    const beam = fit ? fit.beam : ctx.vis.halfWidth;
    const H = fit ? fit.height : ctx.vis.height;
    addDecalShell(g, pal, R, L, H, beam, hints.plating === 'armored' ? 'greeble' : 'decal', fit ? fit.centerX || 0 : 0);
  }

  // 2b) PROCEDURAL SURFACE DETAIL — scatter greeble clusters (vents, hatches, ribs, pipes, RCS jets,
  //     coolant fins, armor plates, battle scorch) across the deck. The single biggest craftsmanship
  //     lever: deepens every player ship uniformly, density scales with tier. Enemies use their own
  //     bespoke detail in their family builders, so skip them here.
  if (!isEnemyFamily) surfaceDetail(ctx);

  // 2c) PAINT PROFILE — grime, chrome, nose-art and patches, measured against ctx.fit so the
  //     shell cannot be wider than the fuselage that was just built.
  applyPaintProfile(ctx, e, chromeMaterials);

  // 3) cockpit/bridge glass if the hull authored a position (fighters/scout/multirole use cockpit,
  //    freighters/frigates/capitals use the bridge built into their family hull).
  if (vis.cockpit && family !== 'scout' && family !== 'fighter' && family !== 'miner' && family !== 'multirole') {
    // families that don't already draw their own canopy get a recessed one at the authored seat
    recessedCanopy(ctx, vis.cockpit[0] * R, vis.cockpit[1] * R, vis.cockpit[2] * R, R * 0.3, R * 0.2, R * 0.2);
  }

  // 4) WEAPONS — place a barrel at each authored hardpoint whose slot has a fitted weapon.
  const slots = def && def.slots;
  const hardpoints = modelTruthMountFractions(def && def.id, 'SOCKET_Weapon_');
  if (!outer.userData.weapons) outer.userData.weapons = [];
  if (slots && hardpoints.length) {
    const weaponFit = (e.data && e.data.fittings) || [];
    const wOffset = slotOffset(slots, 'weapon');
    for (let i = 0; i < hardpoints.length && i < (slots.weapon || []).length; i++) {
      const hp = hardpoints[i];
      const fid = weaponFit[wOffset + i];
      if (!fid) continue; // empty slot → no barrel
      const w = WPN_BY_ID.get(fid);
      const prop = weaponProp(fid, hp.facing || 'front', hp.size || 'S', pal, R, (w && w.tier) || 1);
      prop.position.set((hp.pos[0] || 0) * R, (hp.pos[1] || 0) * R, (hp.pos[2] || 0) * R);
      prop.userData.slotIndex = i;
      g.add(prop);
      outer.userData.weapons.push(prop);
    }
  }

  // 5) ENGINES — nozzles+plumes at authored engineMounts, sized by fitted engine class,
  //    then pulled forward onto the procedural aft face when the mount hangs in space.
  const mounts = modelTruthMountFractions(def && def.id, 'SOCKET_Engine_');
  for (let i = 0; i < mounts.length; i++) {
    const m = mounts[i];
    const en = engineProp(pal, R, m.scaleK || 1, loadout.engineClass || 60);
    en.position.set((m.pos[0] || 0) * R, (m.pos[1] || 0) * R, (m.pos[2] || 0) * R);
    seatEngineOnHull(en, ctx);
    g.add(en);
    addEngineTrailSocket(g, en, i);
    outer.userData.engines.push(en);
  }
  // fallback: if no mounts authored, place a pair by recipe (back-compat for defs lacking visuals)
  if (!mounts.length) {
    const n = Math.max(1, Math.min(6, recipe.engineCount || 2));
    const halfZ = ctx.fit ? ctx.fit.beam * 0.5 * R * 0.55 : R * 0.2;
    for (let i = 0; i < n; i++) {
      const z = n === 1 ? 0 : ((i / Math.max(1, n - 1)) - 0.5) * 2 * halfZ;
      const en = engineProp(pal, R, 0.9, loadout.engineClass || 60);
      en.position.set((ctx.fit && ctx.fit.aftX != null ? ctx.fit.aftX * R : -0.7 * R), 0, z);
      seatEngineOnHull(en, ctx);
      g.add(en); addEngineTrailSocket(g, en, i); outer.userData.engines.push(en);
    }
  }

  // 6) MINING drill/emitter when a mining module or beam is fitted.
  //    Miners already wear a prow bit; a second prop would stack on it.
  if (loadout.hasMining && vis.drill && !ctx.hasDrill) {
    const drill = miningProp(pal, R, loadout.miningTier);
    drill.position.set(vis.drill[0] * R, vis.drill[1] * R, vis.drill[2] * R);
    g.add(drill);
    outer.userData.drill = drill;
  }

  // 8) SENSOR — one short mast and a dish that fit the fuselage, aft of the canopy.
  if (vis.sensor) {
    const fit = ctx.fit;
    const halfZ = fit ? fit.beam * 0.5 * R : ctx.vis.halfWidth * R * 0.45;
    const deck = fit ? fit.deckY * R : vis.sensor[1] * R;
    const mastH = Math.min(R * 0.14, Math.max(R * 0.05, (fit ? fit.height : ctx.vis.height) * R * 0.28));
    const dishR = Math.min(R * 0.06, halfZ * 0.28);
    let sx = vis.sensor[0] * R;
    if (fit && fit.canopyX != null && fit.canopyHalf != null) {
      const canopyRear = (fit.canopyX - fit.canopyHalf * 1.15) * R;
      if (sx > canopyRear) sx = canopyRear;
    }
    const mastScale = mastH / 0.45;
    const ant = new THREE.Mesh(getGeometry('ship:antenna', () => new THREE.CylinderGeometry(0.02, 0.03, 0.45, 6)), hm);
    ant.position.set(sx, deck + mastH * 0.5, 0);
    ant.scale.setScalar(mastScale); g.add(ant);
    const tip = lampFixture(pal.accent, Math.min(R * 0.028, dishR * 0.55), 1.05);
    tip.position.set(sx, deck + mastH, 0); g.add(tip);
    const dish = new THREE.Mesh(getGeometry('ship:dish', () => new THREE.SphereGeometry(0.12, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2)), hm);
    dish.position.set(sx, deck + mastH * 0.72, 0);
    dish.scale.setScalar(dishR / 0.12); g.add(dish);
  }

  // 9) NAV BLINKERS (port green / starboard red / white stern) seated on the fuselage.
  addNavBlinkers(g, R, ctx.vis.halfWidth, ctx.vis.length, blinkers, ctx.fit);
  } else if (!outer.userData.weapons) {
    outer.userData.weapons = [];
  }

  // 10) self-animation: engine plume throb + fan spin + nav blinker pulse + capital sensor ring
  //     spin + turret-head idle sweep. The driver must live on a renderable child (Three only fires
  //     onBeforeRender on meshes/sprites).
  const engines = outer.userData.engines;
  // collect turret heads (weapon props flagged isTurret) so the driver can sweep them
  const turretHeads = [];
  g.traverse((c) => { if (c.userData && c.userData.isTurret && c.userData.turretHead) turretHeads.push(c.userData.turretHead); });
  const driver = firstMesh(g);
  if (driver) {
    driver.frustumCulled = false;
    const ph = (seed % 100) / 100 * Math.PI * 2;
    driver.onBeforeRender = () => {
      const t = nowSec();
      for (let i = 0; i < engines.length; i++) {
        const b = engines[i].userData.plumeBase;
        const p = engines[i].userData.plume;
        const pose = engines[i].userData.plumePose || (p ? kit.captureDrivePose(p) : null);
        if (p && b && pose) {
          const s = 1 + 0.18 * Math.sin(t * 9 + ph + i);
          kit.applyDrivePoseScale(p, pose, { x: s, y: 1, z: 1 }, { lockForwardEdgeX: true });
        }
        const fan = engines[i].userData.fan;       // spin the turbine fan — reads as live machinery
        if (fan) fan.rotation.x = t * 18;
      }
      for (let i = 0; i < blinkers.length; i++) {
        const bl = blinkers[i], bd = bl.userData.blink;
        const on = ((((t * (bd.hz || 0.6)) + bd.phase) % 1) + 1) % 1 > 0.5 ? 1 : 0.25;
        bl.material.emissiveIntensity = (bd.base || 1.25) * (0.18 + 0.82 * on);
      }
      if (ctx.sensorRing) ctx.sensorRing.rotation.z = t * 0.3;
      // turret heads sweep ±35° seeking a target — sells the "auto-tracking" read even when idle
      for (let i = 0; i < turretHeads.length; i++) {
        turretHeads[i].rotation.y = Math.sin(t * 0.8 + i * 1.7) * 0.6;
      }
    };
  }
  outer.userData.kind = 'ship';
  if (ctx.updateFuseLamp) outer.userData.updateAuthoredMotion = ctx.updateFuseLamp;

  // GR-5: persistent 3D shield bubble. Shared via shipKit so authored compositions use the same
  // geometry/material contract; per-instance material carries its own flash state.
  const shieldBubble = kit.createShieldBubble(pal.accent || '#5fd0ff', R);
  outer.add(shieldBubble);
  outer.userData.shieldBubble = shieldBubble;

  // Attach LOD support so procedural ships demote gracefully at distance
  let activeLod = 'lod0';
  outer.userData.updateLod = function updateProceduralShipLod(level) {
    if (level === activeLod) return;
    activeLod = level;
    const isFar = level === 'lod2';
    applyProjectedDetailLod(outer, level);
    if (outer.userData.weapons) {
      for (const w of outer.userData.weapons) {
        if (w) w.visible = !isFar;
      }
    }
  };
  attachLodState(outer);

  return outer;
}

// first renderable Mesh descendant (the body/spine/hull is always added first) — used as the
// host for onBeforeRender drivers, since Three never fires that callback on a plain Group.
function firstMesh(obj) {
  let found = null;
  obj.traverse((c) => { if (!found && c.isMesh) found = c; });
  return found;
}

// lightweight deterministic rng for layout jitter (separate from sim rng; cosmetic only)
function mulberryLite(seed) {
  let a = (seed >>> 0) || 1;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------------------------
// ASTEROIDS — fractured geological silhouettes with rough stone + selective ore/crystal accents.
// ---------------------------------------------------------------------------------------------
const AST_TYPE = {
  // Every procedural family builds broken fracture-plane silhouettes at sensible hero detail
  // (500–720 tris) and rough, low-metal stone surfaces. Only worn iron ridges and protruding
  // crystal faces catch bright speculars or controlled inner glow — never mirror-chrome balls
  // or neon-blanketed icospheres.
  ast_common_rock: { color: 0xffffff, rough: 0.88, metal: 0.02, emissive: 0x000000, ei: 0, detail: 4, displace: 0.24, flat: false, variant: 'rock' },
  ast_metallic:    { color: 0x56606c, rough: 0.86, metal: 0.06, emissive: 0x000000, ei: 0, detail: 4, displace: 0.22, flat: false, variant: 'metal' },
  ast_icy:         { color: 0x8fd8f0, rough: 0.46, metal: 0.00, emissive: 0x000000, ei: 0, detail: 4, displace: 0.18, flat: false, variant: 'ice' },
  ast_crystalline: { color: 0x3b3448, rough: 0.84, metal: 0.04, emissive: 0x000000, ei: 0, detail: 4, displace: 0.24, flat: false, variant: 'crystal' },
  ast_gas_cloud:   { color: 0x2f433e, rough: 0.92, metal: 0.00, emissive: 0x000000, ei: 0, detail: 3, displace: 0.22, flat: false, variant: 'gas' },
  ast_rare_exotic: { color: 0x2a2434, rough: 0.84, metal: 0.06, emissive: 0x000000, ei: 0, detail: 4, displace: 0.24, flat: false, variant: 'exotic' },
};

// Legacy/alias ids used by live spawners. `ast_rock` is what src/main.js seeds the opening belt with,
// and it is NOT a key in AST_TYPE — so the `def` lookup fell through to ast_common_rock's numbers
// while every path that gated on the literal string `'ast_common_rock'` silently opted out. That cost
// those rocks the authored PBR surface set (base colour + normal + ORM from the rock surface
// library, leaving a plain white 0xffffff standard material) AND their place in the instanced
// asteroid pool. Canonicalising once, at the single point where the id enters the visual layer,
// fixes both without touching spawn data or save payloads.
// The opening's rescue rock (`ast_rescue_rock`, the mass you swing and throw lights into) and the
// rescue wall (`ast_rescue_wall`, the rock the light hulls die against) are common rock in the
// fiction and in every gameplay law, but their type ids were not aliases, so `AST_TYPE` fell to the
// common-rock NUMBERS while every path gated on the literal `'ast_common_rock'` (the PBR surface
// library, the UV transform, the vertex colours) opted out: the first two rocks a new player meets
// were flat white icospheres for the whole session (seen at the shipping camera 2026-09-12).
const AST_TYPE_ALIASES = {
  ast_rock: 'ast_common_rock',
  ast_rescue_rock: 'ast_common_rock',
  ast_rescue_wall: 'ast_common_rock',
};

function canonicalAstTypeId(typeId) {
  const id = typeId || 'ast_common_rock';
  return AST_TYPE_ALIASES[id] || id;
}

function applyBoxAsteroidUvs(geometry, scaleU = 0.5, scaleV = 0.5) {
  const pos = geometry.getAttribute('position');
  const uv = geometry.getAttribute('uv');
  if (!pos || !uv) return;
  const ax = new THREE.Vector3(), bx = new THREE.Vector3(), cx = new THREE.Vector3();
  const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), fn = new THREE.Vector3();
  const verts = [ax, bx, cx];
  for (let i = 0; i + 2 < pos.count; i += 3) {
    ax.fromBufferAttribute(pos, i);
    bx.fromBufferAttribute(pos, i + 1);
    cx.fromBufferAttribute(pos, i + 2);
    e1.subVectors(bx, ax);
    e2.subVectors(cx, ax);
    fn.crossVectors(e1, e2);
    const nx = Math.abs(fn.x), ny = Math.abs(fn.y), nz = Math.abs(fn.z);
    for (let k = 0; k < 3; k++) {
      const p = verts[k];
      let uRaw, vRaw;
      if (ny >= nx && ny >= nz) {
        uRaw = p.x;
        vRaw = fn.y >= 0 ? -p.z : p.z;
      } else if (nx >= nz) {
        uRaw = fn.x >= 0 ? -p.z : p.z;
        vRaw = p.y;
      } else {
        uRaw = fn.z >= 0 ? p.x : -p.x;
        vRaw = p.y;
      }
      uv.setXY(i + k, uRaw * scaleU + 0.5, vRaw * scaleV + 0.5);
    }
  }
  uv.needsUpdate = true;
}

function transformCommonRockUvs(geometry, variantIdx) {
  const uv = geometry.getAttribute('uv');
  const transform = COMMON_ROCK_UV_TRANSFORMS[variantIdx];
  if (!uv || !transform) return null;
  const cosine = Math.cos(transform.rotation);
  const sine = Math.sin(transform.rotation);
  for (let index = 0; index < uv.count; index++) {
    const centeredU = uv.getX(index) - 0.5;
    const centeredV = uv.getY(index) - 0.5;
    const rotatedU = centeredU * cosine - centeredV * sine;
    const rotatedV = centeredU * sine + centeredV * cosine;
    uv.setXY(
      index,
      rotatedU * transform.scale[0] + 0.5 + transform.offset[0],
      rotatedV * transform.scale[1] + 0.5 + transform.offset[1],
    );
  }
  uv.needsUpdate = true;
  return transform;
}

function astDisplacedGeometry(typeId, def, variantIdx) {
  const key = `ast:geology-v7:${typeId}:${variantIdx}`;
  return getGeometry(key, () => {
    const geo = new THREE.IcosahedronGeometry(1, def.detail + 1);
    const pos = geo.attributes.position;
    const normal = geo.attributes.normal;
    const isCommonRock = typeId === 'ast_common_rock';
    const isIce = typeId === 'ast_icy';
    const colors = isCommonRock ? new Float32Array(pos.count * 3) : null;
    const geologyPbr = isCommonRock ? new Float32Array(pos.count * 4) : null;
    const dominantRoleCounts = { matrix: 0, fracture: 0, regolith: 0, ferrite: 0 };
    const responseRanges = {
      ao: [Infinity, -Infinity],
      roughness: [Infinity, -Infinity],
      metalness: [Infinity, -Infinity],
      normalStrength: [Infinity, -Infinity],
      silhouetteRadius: [Infinity, -Infinity],
    };
    const v = new THREE.Vector3();
    const surfaceNormal = new THREE.Vector3();
    const rnd = mulberryLite(hashId(typeId) + variantIdx * 911);
    // per-geometry random lattice offsets so each variant displaces differently but deterministically
    const ox = rnd() * 100, oy = rnd() * 100, oz = rnd() * 100;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      // Micro-breakup stays subordinate to the object-space fracture planes and strata fields.
      surfaceNormal.copy(v).normalize();
      let d = 0, amp = 1, f = 1.7;
      for (let o = 0; o < 3; o++) {
        d += amp * Math.sin(surfaceNormal.x * f * 3.1 + ox)
          * Math.cos(surfaceNormal.y * f * 2.7 + oy)
          * Math.sin(surfaceNormal.z * f * 3.3 + oz);
        amp *= 0.5; f *= 2.0;
      }
      const silhouetteRadius = isCommonRock
        ? geologySilhouetteRadius(surfaceNormal.x, surfaceNormal.y, surfaceNormal.z, variantIdx)
        : geologyFamilySilhouette(surfaceNormal.x, surfaceNormal.y, surfaceNormal.z, def.variant, variantIdx);
      const scale = isCommonRock
        ? silhouetteRadius
          + geologyDisplacement(surfaceNormal.x, surfaceNormal.y, surfaceNormal.z, variantIdx) * 1.9
          + def.displace * d * 0.16
        : silhouetteRadius + def.displace * d * 0.14;
      v.multiplyScalar(Math.max(0.5, scale));
      pos.setXYZ(i, v.x, v.y, v.z);
      // Keep an intermediate radial normal for deterministic geology tone sampling. Final normals
      // below are rebuilt directly from displaced triangle geometry across shared positions.
      surfaceNormal.copy(v).normalize();
      normal.setXYZ(i, surfaceNormal.x, surfaceNormal.y, surfaceNormal.z);
      if (isCommonRock) {
        const response = geologySurfaceResponse(
          surfaceNormal.x,
          surfaceNormal.y,
          surfaceNormal.z,
          variantIdx,
        );
        colors[i * 3] = response.baseColor[0];
        colors[i * 3 + 1] = response.baseColor[1];
        colors[i * 3 + 2] = response.baseColor[2];
        geologyPbr[i * 4] = response.ao;
        geologyPbr[i * 4 + 1] = response.roughness;
        geologyPbr[i * 4 + 2] = response.metalness;
        geologyPbr[i * 4 + 3] = response.normalStrength;
        const dominantRole = Object.entries(response.roleWeights)
          .reduce((best, entry) => (entry[1] > best[1] ? entry : best))[0];
        dominantRoleCounts[dominantRole]++;
        for (const [field, value] of Object.entries({
          ao: response.ao,
          roughness: response.roughness,
          metalness: response.metalness,
          normalStrength: response.normalStrength,
          silhouetteRadius,
        })) {
          responseRanges[field][0] = Math.min(responseRanges[field][0], value);
          responseRanges[field][1] = Math.max(responseRanges[field][1], value);
        }
      }
    }
    normal.needsUpdate = true;
    if (colors) geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    if (geologyPbr) geo.setAttribute('sfGeologyPbr', new THREE.BufferAttribute(geologyPbr, 4));
    // Box-projected UVs eliminate the spherical +/-Y polar pinch and meridian wrap seam on
    // displaced icospheres while compensating for ROCK_FAMILY_REPEAT [4, 2] on family ores.
    const isFamilyRock = def.variant === 'metal' || def.variant === 'crystal' || def.variant === 'exotic';
    if (isCommonRock) applyBoxAsteroidUvs(geo, 0.52, 0.52);
    else if (isFamilyRock) applyBoxAsteroidUvs(geo, 0.25, 0.5);
    else applyBoxAsteroidUvs(geo, 0.5, 0.5);
    const uvTransform = isCommonRock ? transformCommonRockUvs(geo, variantIdx) : null;
    if (isCommonRock) {
      // toCreasedNormals merges exclusively on quantized position, preserving smooth intra-plane
      // normals across UV projection boundaries as well as crisp 34-degree geological fracture breaks.
      const denseSmooth = toCreasedNormals(geo, THREE.MathUtils.degToRad(34));
      denseSmooth.computeBoundingSphere();
      denseSmooth.userData.spacefaceGeology = {
        schema: 'spaceface.commonRockGeology.v4',
        surfaceRevision: 'pooled-fracture-mineral-v5',
        variantIndex: variantIdx,
        variantName: COMMON_ROCK_VARIANTS[variantIdx].name,
        materialRoles: Object.keys(COMMON_ROCK_MATERIAL_ROLES),
        dominantRoleCounts,
        responseRanges,
        uvTransform,
        deterministic: true,
        pbrAttribute: 'sfGeologyPbr',
        pbrAttributeChannels: ['ao', 'roughness', 'metalness', 'normalStrength'],
        normalPolicy: '34-degree selective crease with smooth intra-plane normals',
      };
      return denseSmooth;
    }
    const creaseDegrees = isIce ? 30 : (def.variant === 'metal' || def.variant === 'exotic' ? 32 : def.variant === 'crystal' ? 34 : 38);
    const surfaced = toCreasedNormals(geo, THREE.MathUtils.degToRad(creaseDegrees));
    surfaced.computeBoundingSphere();
    surfaced.userData.spacefaceGeology = {
      schema: 'spaceface.asteroidSurfaceNormals.v1',
      typeId,
      variantIndex: variantIdx,
      normalPolicy: `${creaseDegrees}-degree displaced-surface crease`,
      deterministic: true,
    };
    return surfaced;
  });
}

const COMMON_ROCK_PBR_SHADER_KEY = 'spaceface-common-rock-geology-pbr-v5';

function replaceRequiredShaderSource(source, needle, replacement, label) {
  if (typeof source !== 'string' || !source.includes(needle)) {
    throw new Error(`[render] common-rock PBR shader contract changed: missing ${label}`);
  }
  return source.replace(needle, replacement);
}

function configureCommonRockPbr(material) {
  material.name = 'SF_CommonRock_GeologicalPBR_v5';
  material.userData.spacefaceMaterialRoles = Object.keys(COMMON_ROCK_MATERIAL_ROLES);
  material.userData.spacefacePbrAttribute = 'sfGeologyPbr';
  material.userData.spacefaceSurfaceModel = 'macro-object-space+variant-uv+micro-texture';
  material.userData.spacefaceNoEmissiveBlanket = true;
  stampSharedMaterialRole(material, SHARED_MATERIAL_ROLE.ROCK);
  material.customProgramCacheKey = () => COMMON_ROCK_PBR_SHADER_KEY;
  material.onBeforeCompile = (shader) => {
    // Preserve Three's current tangent-space normal implementation, but scale its XY perturbation
    // with the geological role stored in sfGeologyPbr.a. Fracture walls carry a sharper response;
    // ferrite and accumulated regolith remain calmer instead of sharing one plastic normal strength.
    const geologyNormalChunk = replaceRequiredShaderSource(
      THREE.ShaderChunk.normal_fragment_maps,
      'mapN.xy *= normalScale;',
      'mapN.xy *= normalScale * vSfGeologyPbr.a;',
      'normal-map scale hook',
    );
    shader.vertexShader = replaceRequiredShaderSource(
      shader.vertexShader,
      '#include <common>',
      '#include <common>\nattribute vec4 sfGeologyPbr;\nvarying vec4 vSfGeologyPbr;',
      'vertex common chunk',
    );
    shader.vertexShader = replaceRequiredShaderSource(
      shader.vertexShader,
      '#include <begin_vertex>',
      '#include <begin_vertex>\nvSfGeologyPbr = sfGeologyPbr;',
      'vertex position hook',
    );
    shader.fragmentShader = replaceRequiredShaderSource(
      shader.fragmentShader,
      '#include <common>',
      '#include <common>\nvarying vec4 vSfGeologyPbr;',
      'fragment common chunk',
    );
    shader.fragmentShader = replaceRequiredShaderSource(
      shader.fragmentShader,
      '#include <normal_fragment_maps>',
      geologyNormalChunk,
      'fragment normal chunk',
    );
    shader.fragmentShader = replaceRequiredShaderSource(
      shader.fragmentShader,
      '#include <map_fragment>',
      [
        '#include <map_fragment>',
        '// Neutralize muddy brown scan bias toward cut weathered grey/slate stone and lift lit contrast.',
        'float sfRockLuma = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));',
        'vec3 sfStoneNeutral = mix(diffuseColor.rgb, vec3(sfRockLuma) * vec3(0.92, 0.96, 1.04), 0.86);',
        'diffuseColor.rgb = max((sfStoneNeutral - 0.07) * 1.48 + 0.12, vec3(0.035));',
        'float sfMineralExposure = smoothstep(0.10, 0.55, vSfGeologyPbr.b);',
        `diffuseColor.rgb = mix(diffuseColor.rgb, vec3(sfRockLuma) * vec3(${COMMON_ROCK_MINERAL_SHEEN.join(', ')}), sfMineralExposure * 0.68);`,
      ].join('\n'),
      'fragment substrate color chunk',
    );
    shader.fragmentShader = replaceRequiredShaderSource(
      shader.fragmentShader,
      '#include <roughnessmap_fragment>',
      [
        '#include <roughnessmap_fragment>',
        '// Blend the micro roughness map toward the object-space geological role response.',
        'roughnessFactor = clamp(mix(roughnessFactor, vSfGeologyPbr.g, 0.84), 0.24, 1.0);',
      ].join('\n'),
      'fragment roughness chunk',
    );
    shader.fragmentShader = replaceRequiredShaderSource(
      shader.fragmentShader,
      '#include <metalnessmap_fragment>',
      [
        '#include <metalnessmap_fragment>',
        '// Sparse ferrite can become metallic; matrix/fracture/regolith remain dielectric.',
        'metalnessFactor = clamp(mix(metalnessFactor, vSfGeologyPbr.b, 0.9), 0.0, 1.0);',
      ].join('\n'),
      'fragment metalness chunk',
    );
    shader.fragmentShader = replaceRequiredShaderSource(
      shader.fragmentShader,
      '#include <aomap_fragment>',
      [
        '#include <aomap_fragment>',
        '// Recess-linked macro occlusion supplements the packed micro AO without a screen pass.',
        'reflectedLight.indirectDiffuse *= vSfGeologyPbr.r;',
        'reflectedLight.indirectSpecular *= mix(0.72, 1.0, vSfGeologyPbr.r);',
      ].join('\n'),
      'fragment AO chunk',
    );
  };
  return material;
}
// One-way wiring: the optic stone skin borrows this exact configurator so its
// absorber rock compiles the shared common-rock program (OPTIC-LOOK-1).
registerCommonRockPbrConfigure(configureCommonRockPbr);

// ROCK-03: every non-common procedural asteroid AND every tinted/substance-tagged common rock
// rides the shared object-space triplanar family — the same shader program the authored place_rock
// bodies wear — so no rock ever falls through to a flat untextured plastic sphere or glowing ball.
const AST_VARIANT_TRIPLANAR = Object.freeze({
  metal: 'metal', crystal: 'crystal', exotic: 'exotic', ice: 'ice', gas: 'gas',
});
const TINTED_SUBSTANCE_TRIPLANAR = Object.freeze({
  silicate: 'silicate', calcite: 'silicate', rock: 'silicate',
  slag: 'slag', cooked_rock: 'cooked', volatile: 'cooked',
  metallic_ore: 'metal', reef_metal: 'metal', metal: 'metal',
  ice: 'ice', cryo: 'ice', crystal: 'crystal',
  junk: 'junk', debris: 'junk',
});

const SPECIALIZED_SUBSTANCE_TRIPLANAR = Object.freeze({
  slag: 'slag', cooked_rock: 'cooked',
  metallic_ore: 'metal', reef_metal: 'metal',
  ice: 'ice', crystal: 'crystal', junk: 'junk',
});

function resolveTintedRockTriplanar(substance, envMaterial) {
  const s = typeof substance === 'string' ? substance.toLowerCase() : '';
  if (s && TINTED_SUBSTANCE_TRIPLANAR[s]) return TINTED_SUBSTANCE_TRIPLANAR[s];
  const m = typeof envMaterial === 'string' ? envMaterial.toLowerCase() : '';
  if (m && TINTED_SUBSTANCE_TRIPLANAR[m]) return TINTED_SUBSTANCE_TRIPLANAR[m];
  return 'silicate';
}

function resolveCommonRockTriplanar(tint, substance, envMaterial) {
  if (tint != null) return resolveTintedRockTriplanar(substance, envMaterial);
  const s = typeof substance === 'string' ? substance.toLowerCase() : '';
  return (s && SPECIALIZED_SUBSTANCE_TRIPLANAR[s]) || null;
}

function astMaterial(typeId, def, tint, variantIdx = 0, substance = null, envMaterial = null, ownedSurface = null, freshBroken = false) {
  const tpFamily = typeId === 'ast_common_rock'
    ? resolveCommonRockTriplanar(tint, substance, envMaterial)
    : (AST_VARIANT_TRIPLANAR[def.variant] || null);
  const wantsCommonSurface = typeId === 'ast_common_rock' && !tpFamily;
  const commonSurfaceReady = wantsCommonSurface
    ? (ownedSurface ? ownedSurface.library.textures : getReadyRockSurfaceTextures())
    : null;
  const bare = wantsCommonSurface && !commonSurfaceReady;
  // PIC-02: each displacement variant answers the shared maps with its own tint/ORM response so
  // the five pooled chunks are not one texture painted five times. SHIFT-33: a fresh broken
  // chunk (data.isChunk) keeps its geometry variant but answers with the lighter
  // fresh-broken spec instead, so its mined face differs from untouched rock.
  const variantSpec = commonSurfaceReady
    ? (freshBroken ? ROCK_SURFACE_FRESH_BROKEN_SPEC : rockSurfaceVariantSpec(variantIdx))
    : null;
  const variantKey = variantSpec ? (freshBroken ? ':fresh-broken' : `:v${ROCK_SURFACE_VARIANTS.indexOf(variantSpec)}`) : '';
  const family = (typeId === 'ast_common_rock' || tpFamily) ? null : rockFamilyFor(def.variant);
  const tpKey = tpFamily ? `:tp:${tpFamily}` : '';
  const key = `astmat:${typeId}:${tint ?? 'def'}${variantKey}${bare ? ':bare' : ''}${family ? ':fam' : ''}${tpKey}`;
  const buildMaterial = () => {
    const commonSurface = commonSurfaceReady;
    let color = tint != null ? new THREE.Color(tint) : new THREE.Color(def.color);
    if (variantSpec) color.multiply(new THREE.Color(...variantSpec.tint));
    if (family) color = new THREE.Color(0xffffff).lerp(color, ROCK_FAMILY_TINT_MIX[def.variant] ?? 0.25);
    const skipRoughNoise = !!commonSurface || !!tpFamily || def.variant === 'crystal' || def.variant === 'ice';
    const rough = skipRoughNoise
      ? null
      : getTexture('noise:astrough', () =>
        makeNoiseTexture({ size: 256, seed: 41, octaves: 4, baseCells: 6, contrast: 1.4, brightness: -0.05 }));

    // Keep host rock bodies non-emissive when using triplanar surfacing: crystals and exotic seams
    // glow through their dedicated shard meshes and fissure masks, never as a whole-body neon lamp.
    const eiBoost = tpFamily ? 0 : def.ei;

    const material = new THREE.MeshStandardMaterial({
      color,
      map: commonSurface && commonSurface.baseColor || family && family.baseColor || null,
      normalMap: commonSurface && commonSurface.normal || family && family.normal || null,
      emissiveMap: family && family.emissive || null,
      normalScale: commonSurface
        ? new THREE.Vector2(variantSpec.normalScale, variantSpec.normalScale)
        : new THREE.Vector2(1, 1),
      aoMap: commonSurface && commonSurface.orm || null,
      aoMapIntensity: commonSurface ? variantSpec.aoIntensity : 1,
      roughness: commonSurface ? variantSpec.roughness : def.rough,
      metalness: commonSurface ? 1 : def.metal,
      roughnessMap: commonSurface && commonSurface.orm
        || (def.variant === 'crystal' ? null : rough),
      metalnessMap: commonSurface && commonSurface.orm || null,
      vertexColors: !!commonSurface,
      emissive: new THREE.Color(tpFamily ? 0x000000 : def.emissive),
      emissiveIntensity: family && family.emissive ? Math.min(3.2, eiBoost * ROCK_FAMILY_EMISSIVE_LIFT) : eiBoost,
      flatShading: def.flat,
    });
    if (bare) {
      material.userData = {
        ...(material.userData || {}),
        spacefaceBareRock: { typeId, tint: tint == null ? null : tint, variant: variantIdx | 0, freshBroken: !!freshBroken },
      };
    }
    // ROCK-03: the triplanar install goes on BEFORE getMaterial chains installIllustratedSurface,
    // which is exactly the order the shared family is built for — the Look's governor, rim and
    // rock fill keep working on top of the substance surface.
    // A procedural fallback carries no authored stone colour; without this its maps-off branch
    // is the neutral `def.color` (white), which is the pale placeholder read on the road. The
    // substance's own colour keeps the body reading as iron/ice/stone from its first frame.
    if (tpFamily) installTriplanarRock(material, tpFamily, { flatColor: ROCK_TRIPLANAR_FLAT[tpFamily] });
    if (!family && !tpFamily && typeId !== 'ast_common_rock' && def.variant !== 'ice') {
      material.userData = {
        ...(material.userData || {}),
        spacefaceFamilylessRock: { typeId, tint: tint == null ? null : tint, variant: variantIdx | 0 },
      };
    }
    return commonSurface
      ? configureCommonRockPbr(material)
      : stampSharedMaterialRole(material, SHARED_MATERIAL_ROLE.ROCK);
  };
  // Keep the fast recipe lookup, but intern compatible recipes by their actual
  // sampling and shader inputs within the lifetime of the texture owner.
  const local = commonSurfaceReady && ownedSurface;
  if (!local && !tpFamily) return getMaterial(key, buildMaterial);
  const pool = local ? ownedSurface.materials : _mat;
  const known = pool.get(key);
  if (known) return known;
  const source = buildMaterial();
  const binding = 'astmat:surface:' + proceduralSurfaceKey(source);
  let material = pool.get(binding);
  if (!material) {
    material = local ? source : noDispose(source);
    installIllustratedSurface(material);
    material.userData.spacefaceSharedAsset = true;
    pool.set(binding, material);
  }
  pool.set(key, material);
  return material;
}

/**
 * Re-skin every common rock under `root` that was built before the rock surface library decoded.
 * Returns how many meshes changed material. Safe to call any time; a no-op until the library is
 * ready and for roots that carry no bare rock.
 */
export function upgradeBareRockMaterials(root) {
  if (!root || typeof root.traverse !== 'function' || !getReadyRockSurfaceTextures()) return 0;
  let count = 0;
  root.traverse((node) => {
    const tag = node && node.material && node.material.userData && node.material.userData.spacefaceBareRock;
    if (!tag) return;
    const typeId = canonicalAstTypeId(tag.typeId);
    const def = AST_TYPE[typeId] || AST_TYPE.ast_common_rock;
    const next = astMaterial(typeId, def, tag.tint == null ? undefined : tag.tint, tag.variant, null, null, null, tag.freshBroken === true);
    if (next && next !== node.material) {
      node.material = next;
      count += 1;
    }
  });
  return count;
}

/**
 * Re-skin every non-common rock under `root` that was built before its generated family maps
 * decoded. Unlike the bare common-rock path this also improves the picture: the procedural
 * tint/noise material is replaced by the decoded base-colour/normal/emissive family.
 */
export function upgradeFamilylessRockMaterials(root) {
  if (!root || typeof root.traverse !== 'function' || !getReadyRockFamilies()) return 0;
  let count = 0;
  root.traverse((node) => {
    const tag = node && node.material && node.material.userData
      && node.material.userData.spacefaceFamilylessRock;
    if (!tag) return;
    const typeId = canonicalAstTypeId(tag.typeId);
    const def = AST_TYPE[typeId] || AST_TYPE.ast_common_rock;
    if (!rockFamilyFor(def.variant)) return;
    const next = astMaterial(typeId, def, tag.tint == null ? undefined : tag.tint, tag.variant);
    if (next && next !== node.material) {
      node.material = next;
      count += 1;
    }
  });
  return count;
}

const _astVA = new THREE.Vector3();
const _astVB = new THREE.Vector3();
const _astVC = new THREE.Vector3();
const _astCenter = new THREE.Vector3();
const _astNormal = new THREE.Vector3();
const _astTangent = new THREE.Vector3();
const _astBitangent = new THREE.Vector3();
const _astEdgeA = new THREE.Vector3();
const _astEdgeB = new THREE.Vector3();
const _astEdgeC = new THREE.Vector3();
const _astEdgeTmp = new THREE.Vector3();
const _astUp = new THREE.Vector3(0, 1, 0);

function sampleAsteroidSurfaceFace(geo, faceIndex) {
  const pos = geo.getAttribute('position');
  const idx = geo.getIndex();
  const base = faceIndex * 3;
  const i0 = idx ? idx.getX(base) : base;
  const i1 = idx ? idx.getX(base + 1) : base + 1;
  const i2 = idx ? idx.getX(base + 2) : base + 2;
  _astVA.fromBufferAttribute(pos, i0);
  _astVB.fromBufferAttribute(pos, i1);
  _astVC.fromBufferAttribute(pos, i2);
  _astCenter.copy(_astVA).add(_astVB).add(_astVC).multiplyScalar(1 / 3);
  _astEdgeA.subVectors(_astVB, _astVA);
  _astEdgeB.subVectors(_astVC, _astVB);
  _astEdgeC.subVectors(_astVA, _astVC);
  _astNormal.crossVectors(_astEdgeA, _astEdgeTmp.subVectors(_astVC, _astVA)).normalize();
  if (_astNormal.dot(_astCenter) < 0) _astNormal.negate();
  const lenA = _astEdgeA.length(), lenB = _astEdgeB.length(), lenC = _astEdgeC.length();
  let longest = _astEdgeA, maxLen = lenA;
  if (lenB > maxLen) { longest = _astEdgeB; maxLen = lenB; }
  if (lenC > maxLen) { longest = _astEdgeC; maxLen = lenC; }
  _astTangent.copy(longest).normalize();
  _astBitangent.crossVectors(_astTangent, _astNormal).normalize();
  // Re-orthogonalize tangent against normal in case of tiny numerical drift.
  _astTangent.crossVectors(_astNormal, _astBitangent).normalize();
  return maxLen;
}

function buildCrystalShardMaterial(key, colorHex, emissiveHex, emissiveIntensity, metalness = 0.12) {
  return getMaterial(key, () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    color: new THREE.Color(colorHex),
    roughness: 0.14,
    metalness,
    emissive: new THREE.Color(emissiveHex),
    emissiveIntensity,
    envMapIntensity: 1.45,
    flatShading: true,
  }), SHARED_MATERIAL_ROLE.ROCK));
}

function pickCrystalClusterFaces(geo, count, rnd) {
  const pos = geo.getAttribute('position');
  const idx = geo.getIndex();
  const faceCount = Math.floor((idx ? idx.count : (pos ? pos.count : 0)) / 3);
  if (faceCount <= 0) return [];
  // Prefer distinct azimuth sectors with upward/equatorial facing so crystal clusters always read
  // cleanly from the top-down gameplay camera as well as when tumbling.
  const chosen = [];
  const used = new Set();
  const baseYaw = rnd() * Math.PI * 2;
  for (let slot = 0; slot < count; slot++) {
    const targetYaw = baseYaw + (slot * (Math.PI * 2)) / count;
    const tx = Math.cos(targetYaw), tz = Math.sin(targetYaw);
    let bestFace = -1, bestScore = -Infinity;
    for (let k = 0; k < 28; k++) {
      const f = Math.floor(rnd() * faceCount);
      if (used.has(f)) continue;
      sampleAsteroidSurfaceFace(geo, f);
      const horiz = _astNormal.x * tx + _astNormal.z * tz;
      const upBias = slot < 2 ? _astNormal.y * 1.1 : _astNormal.y * 0.45;
      const score = horiz + upBias;
      if (score > bestScore) { bestScore = score; bestFace = f; }
    }
    if (bestFace >= 0) { used.add(bestFace); chosen.push(bestFace); }
  }
  return chosen;
}

function buildAsteroid(e, ownedRockSurface) {
  const R = e.radius || 12;
  const typeId = canonicalAstTypeId(e.data && e.data.typeId);
  const def = AST_TYPE[typeId] || AST_TYPE.ast_common_rock;
  const tint = e.data && e.data.tint; // optional sector tint override
  const substance = e.data && e.data.substance;
  const envMaterial = e.data && e.data.material;
  const variantIdx = hashId(e.id) % 5; // 5 displacement variants per type, intact and chunk alike
  // SHIFT-33: chunk/broken rocks carry data.isChunk (stamped by the mining split in
  // systems/mining.js and rupture fragments in systems/environmentMaterials.js). They keep
  // the hash-picked geometry variant above but wear the fresh-broken surface spec.
  const isChunk = !!(e.data && e.data.isChunk);
  // Optic lattice cells are tinted asteroids — they ride this same constructor but wear a
  // dedicated skin (opticCellPresentation.js): matte rock / forged iron reflector / clear prism.
  const opticKind = opticCellKindOf(e);
  const geo = (opticKind && opticCellGeometry(opticKind)) || astDisplacedGeometry(typeId, def, variantIdx);
  const mesh = new THREE.Mesh(geo,
    opticKind
      ? opticCellBodyMaterial(opticKind, variantIdx)
      : astMaterial(typeId, def, tint, variantIdx, substance, envMaterial, ownedRockSurface, isChunk));
  mesh.scale.setScalar(R);
  // GR-2: large asteroids are shadow receivers (and casters).
  mesh.castShadow = true;
  mesh.receiveShadow = true;

  const g = new THREE.Group();
  g.add(mesh);
  g.userData.asteroidBody = mesh;
  mesh.userData.animated = true;
  g.userData.animated = true;
  g.userData.asteroidInstanceBody = mesh;
  if (typeId === 'ast_common_rock' && !resolveCommonRockTriplanar(tint, substance, envMaterial) && !isChunk) {
    mesh.userData.asteroidInstanceTypeId = 'ast_common_rock';
    mesh.userData.asteroidInstanceVariant = variantIdx;
  }
  if (isChunk) {
    // No variant-bucket tag: the five pooled buckets each hold one material, so a
    // fresh-broken material must not claim one. Untagged, the instance pool keys this leaf
    // by its geometry+material pair instead (instanceLayer adoptPoolLeaf keyed path).
    mesh.userData.freshBrokenRock = true;
  }
  // Glossy faceted crystal clusters & exotic mineral blades erupting from rough dark host stone.
  if (!opticKind && (def.variant === 'crystal' || def.variant === 'exotic')) {
    const rnd = mulberryLite(hashId(e.id));
    const isExotic = def.variant === 'exotic';
    const shardMat = isExotic
      ? buildCrystalShardMaterial('ast:exotic_shard', 0xd82e86, 0xa41c60, 0.62, 0.25)
      : buildCrystalShardMaterial('ast:crystal_shard', 0x864cf4, 0x6226d6, 0.58, 0.12);
    const clusterCount = 3;
    const perCluster = isExotic ? 3 : 4;
    const anchorFaces = pickCrystalClusterFaces(geo, clusterCount, rnd);
    const shardGeo = getGeometry('ast:shard', () => new THREE.OctahedronGeometry(0.18, 0));
    const _clusterOffset = new THREE.Vector3();
    for (let c = 0; c < anchorFaces.length; c++) {
      sampleAsteroidSurfaceFace(geo, anchorFaces[c]);
      const cx = _astCenter.x, cy = _astCenter.y, cz = _astCenter.z;
      const nx = _astNormal.x, ny = _astNormal.y, nz = _astNormal.z;
      const tx = _astTangent.x, ty = _astTangent.y, tz = _astTangent.z;
      const bx = _astBitangent.x, by = _astBitangent.y, bz = _astBitangent.z;
      for (let j = 0; j < perCluster; j++) {
        const shard = new THREE.Mesh(shardGeo, shardMat);
        const lead = j === 0;
        const baseScale = lead
          ? ((isExotic ? 0.92 : 1.02) + rnd() * 0.32)
          : ((isExotic ? 0.55 : 0.62) + rnd() * 0.36);
        const spread = lead ? 0 : (0.07 + rnd() * 0.08);
        const ang = (j * 2.15) + rnd() * 0.8;
        _clusterOffset.set(
          tx * Math.cos(ang) * spread + bx * Math.sin(ang) * spread,
          ty * Math.cos(ang) * spread + by * Math.sin(ang) * spread,
          tz * Math.cos(ang) * spread + bz * Math.sin(ang) * spread,
        );
        // Seat each faceted crystal prism deep into the host fracture crevice so clusters erupt organically.
        shard.position.set(cx, cy, cz)
          .add(_clusterOffset)
          .addScaledVector(_astNormal.set(nx, ny, nz), -0.04 * baseScale)
          .multiplyScalar(R);
        shard.quaternion.setFromUnitVectors(_astUp, _astNormal);
        const splay = lead ? 0.22 : 0.58;
        shard.rotateX((rnd() - 0.5) * splay);
        shard.rotateZ((rnd() - 0.5) * splay);
        shard.scale.set(
          R * baseScale * (isExotic ? 0.68 : 0.86),
          R * baseScale * (isExotic ? 2.05 : 1.78),
          R * baseScale * (isExotic ? 0.68 : 0.86),
        );
        shard.userData.spacefaceTags = { greeble: true };
        shard.userData.asteroidInstanceDetail = true;
        g.add(shard);
      }
    }
  }

  if (opticKind) dressOpticCell(g, mesh, e, opticKind, variantIdx);
  g.userData.kind = 'asteroid';
  // Mirror shipKit: only re-walk far-detail surfaces when the hysteresis band changes.
  let asteroidLodLevel = null;
  g.userData.updateLod = function updateAsteroidLod(level) {
    if (level === asteroidLodLevel) return;
    asteroidLodLevel = level;
    applyProjectedDetailLod(g, level);
  };
  attachLodState(g);
  return g;
}

/** The one steel every loose Foundry load wears, off the hall's worn sheet. */
const foundryFreightMaterial = () => getMaterial('foundrytoy:freight-steel', () => stampSharedMaterialRole(wearSteelSheet(
  new THREE.MeshStandardMaterial({
    color: 0xe0dcd4, roughness: 1, metalness: 0, envMapIntensity: 0, // a closed hall has no sky to shine on its sides
  })), SHARED_MATERIAL_ROLE.STATION));

/**
 * The Foundry crane's steel billet (src/data/foundryArenaPlan.js FOUNDRY_BILLET): a square-section
 * ingot exactly on its floor collider's box (sg02's rock box, half extents 0.78 x 0.8 x 0.86 of the
 * radius), worn bolted steel with a clamp boss and banks of hot vents on the cheeks. The
 * Foundry set hangs the same build (same shared geometry and materials) on the crane's trolley when a
 * round clear takes the live load off the clamp, so the trolley carries it home without a blink.
 */
export function buildFoundryBillet(e) {
  const R = Math.max(6, Number(e.radius) || 40);
  const g = new THREE.Group();
  const hx = 0.78 * R, hy = 0.8 * R, hz = 0.86 * R;
  const body = new THREE.Mesh(getGeometry('foundry:billet:' + R,
    () => layBoxOnSheet(new THREE.BoxGeometry(2 * hx, 2 * hy, 2 * hz), STEEL.hub, STEEL.tooth)), foundryFreightMaterial());
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);
  // Pairs of recessed slots in the clamp cheeks. A dark lip falls away to
  // red heat with a few white pinches. The steel between them stays cold.
  const vents = getGeometry('foundry:billet-vents:' + R, () => {
    const positions = [], colors = [], indices = [];
    for (const side of [-1, 1]) for (const end of [-1, 1]) {
      for (let slot = 0; slot < 4; slot++) {
        const x = side * .8 * hx;
        const z = end * (.43 + slot * .125) * hz;
        for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) {
          const k = positions.length / 3;
          const heat = (1 - Math.abs(i) * .5) * (1 - .5 * Math.abs(j)) * (.6 + .36 * Math.sin(slot * 5 + side * end));
          positions.push(x + i * .072 * hx + j * .016 * hx, hy + .12, z + j * .026 * hz);
          colors.push(.003 + heat, .004 + heat ** 2, .006 + heat ** 3);
          if (i > -2 && j > -2) indices.push(k - 6, k - 1, k, k, k - 5, k - 6);
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    return geo;
  });
  g.add(new THREE.Mesh(vents, getMaterial('foundry:vent-heat',
    () => new THREE.MeshBasicMaterial({ color: foundryCoreColor(), vertexColors: true }))));
  g.userData.kind = 'prop';
  g.userData.roomToy = 'billet';
  return g;
}

/** Kiln's loose freight. The same spray tag reads from above and from either end. */
export function buildFoundrySpillCrate(e) {
  const R = Math.max(6, Number(e.radius) || 18);
  const g = new THREE.Group();
  // Bolted plate with ochre corner castings, all off the hall's worn-steel sheet in one draw.
  const body = new THREE.Mesh(getGeometry('foundry:spill-crate:' + R, () => {
    const casting = (x, z) => layBoxOnSheet(new THREE.BoxGeometry(0.26 * R, 1.22 * R, 0.26 * R), STEEL.toothOchre)
      .translate(x * 0.69 * R, 0, z * 0.69 * R);
    return mergeCompatibleGeometries([
      layBoxOnSheet(new THREE.BoxGeometry(1.6 * R, 1.2 * R, 1.6 * R), STEEL.tooth),
      casting(1, 1), casting(1, -1), casting(-1, 1), casting(-1, -1),
    ]);
  }), foundryFreightMaterial());
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);

  const decal = getMaterial('foundrytoy:spill-crate-decal', () => {
    const tex = getTexture('foundrytoy:spill-crate-decal', buildSpillCrateDecal);
    return stampSharedMaterialRole(new THREE.MeshStandardMaterial({
      map: tex, alphaTest: 0.5, roughness: 0.8,
      emissive: 0x5a0f4c, emissiveMap: tex, emissiveIntensity: 0.6,
      // The paint rides 0.01R off the plate; pull it forward so it never flickers at full zoom-out.
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
    }), SHARED_MATERIAL_ROLE.STATION);
  });
  const lid = new THREE.Mesh(getGeometry('foundry:spill-crate-lid:' + R,
    () => new THREE.PlaneGeometry(1.4 * R, 1.4 * R)), decal);
  // Hall +X is screen left and +Z is up the screen: turned to be read from the pilot's side.
  lid.rotation.set(-Math.PI / 2, 0, Math.PI);
  lid.position.y = 0.62 * R;
  const side = getGeometry('foundry:spill-crate-side:' + R, () => new THREE.PlaneGeometry(1.4 * R, R));
  const front = new THREE.Mesh(side, decal);
  front.position.z = 0.81 * R;
  const back = new THREE.Mesh(side, decal);
  back.position.z = -0.81 * R;
  back.rotation.y = Math.PI;
  g.add(lid, front, back);
  g.userData.kind = 'prop';
  g.userData.roomToy = 'spill_crate';
  return g;
}

/**
 * A poured slag puck (src/systems/yardSlag.js): a squat basalt disc with an ember rim and
 * core. Fresh pours spawn hot (tag hotUntil ahead) and glow, then cool in place over the
 * Smelter's slag.hotS; cold re-spawns on sector entry wear the same disc dark. The cooling
 * decay is presentation-only and rides the body mesh's onBeforeRender, like animateStation's
 * blinkers; a hot puck marks its group animated so no static-freeze path parks the glow.
 */
export function buildYardSlagPuck(e) {
  const R = Math.max(3, Number(e.radius) || 5);
  const hot = (Number(e.data?.yardSlag?.hotUntil) || 0) > 0;
  const g = new THREE.Group();
  const body = new THREE.Mesh(
    getGeometry('yardslag:puck', () => new THREE.CylinderGeometry(1, 0.88, 0.55, 14)),
    getMaterial('yardslag:basalt', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
      color: 0x2e2622, roughness: 0.95, metalness: 0.08,
    }), SHARED_MATERIAL_ROLE.HULL)),
  );
  body.scale.set(R, R, R);
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);

  const ember = hot
    ? cloneMaterialPreservingShaderHooks(emissiveMaterial('#ff7a26', 2.4))
    : getMaterial('yardslag:cold', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
        color: 0x17100d, emissive: new THREE.Color('#93350f'), emissiveIntensity: 0.06,
        roughness: 1, metalness: 0,
      }), SHARED_MATERIAL_ROLE.HULL));
  const rim = new THREE.Mesh(
    getGeometry('yardslag:rim', () => new THREE.TorusGeometry(0.97, 0.1, 8, 20).rotateX(Math.PI / 2)),
    ember,
  );
  rim.scale.setScalar(R);
  rim.position.y = 0.24 * R;
  const core = new THREE.Mesh(
    getGeometry('yardslag:core', () => new THREE.CylinderGeometry(0.52, 0.52, 0.06, 14)),
    ember,
  );
  core.scale.setScalar(R);
  core.position.y = 0.29 * R;
  g.add(rim, core);

  if (hot) {
    const t0 = nowSec();
    const hotS = Math.max(1, Number(SITE_MACHINE_BY_ID.get('sm_refinery')?.slag?.hotS) || 30);
    body.frustumCulled = false;
    body.onBeforeRender = () => {
      const left = 1 - (nowSec() - t0) / hotS;
      if (left <= 0) { ember.emissiveIntensity = 0; body.onBeforeRender = null; return; }
      ember.emissiveIntensity = 2.4 * left * left;
    };
    g.userData.animated = true;
  }
  g.userData.kind = 'prop';
  g.userData.roomToy = 'yard_slag';
  return g;
}

function buildSpillCrateDecal() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d');
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#e9e2cf';
  ctx.font = 'bold 26px sans-serif';
  ctx.fillText('KILN & DAUGHTERS', 128, 64, 236);
  ctx.font = 'bold 24px sans-serif';
  ctx.fillText('THIS SIDE UP', 128, 104, 236);

  const w = ctx.measureText('THIS SIDE UP').width;
  const u = ctx.measureText('UP').width;
  const x1 = 128 + w / 2 - u - 4, x2 = 128 + w / 2 + 4;
  ctx.strokeStyle = ctx.fillStyle = '#ff2bd6';
  function sprayTag() {
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(x1, 110);
    ctx.lineTo(x2, 98);
    ctx.stroke();
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(196, 196, 35, 0, 2 * Math.PI);
    ctx.stroke();
    for (const x of [184, 208]) {
      ctx.beginPath();
      ctx.arc(x, 186, 4, 0, 2 * Math.PI);
      ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(196, 198, 18, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.stroke();
  }
  sprayTag();
  ctx.translate(2, 2);
  ctx.globalAlpha = 0.5;
  sprayTag();
  ctx.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function foundryEmberMaterial() {
  return getMaterial('foundry:ember', () => new THREE.MeshBasicMaterial({ color: foundryCoreColor() }));
}

/** Dark industrial furniture. Matte, no white rings, no hostile-red lamps. */
function buildFoundryToy(e) {
  const R = Math.max(6, Number(e.radius) || 16);
  const kind = (e.data && e.data.roomKind) || 'plate';
  const furniture = foundryFurnitureShape(e);
  const g = new THREE.Group();
  // X1 third review: gate, block and shutter carry a three-value deck in ONE body mesh. The
  // bank plate keeps its bespoke vertex-coloured slab; the furnace keeps its ember mouth and
  // stays a two-solid (body + mouth). None of them gains a third solid.
  const threeValue = kind !== 'plate' && kind !== 'furnace';
  const mat = kind === 'plate'
    ? getMaterial('foundrytoy:bank-steel', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
      color: 0xffffff, vertexColors: true, roughness: 0.72, metalness: 0.38,
    }), SHARED_MATERIAL_ROLE.STATION))
    : threeValue
      ? arenaMaterials().threeValue
      : getMaterial('foundrytoy:furnace', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
        color: 0x3a2418,
        roughness: 0.94,
        metalness: 0.06,
      }), SHARED_MATERIAL_ROLE.STATION));
  let body;
  if (kind === 'plate') {
    const shape = foundryPlateShape(e);
    body = new THREE.Mesh(getGeometry('foundry:bank-steel-slab', createFoundryBankSurface), mat);
    body.scale.set(shape.halfWidth, shape.halfHeight, shape.halfDepth);
  } else if (kind === 'gate') {
    const shape = furniture.body;
    body = new THREE.Mesh(getGeometry(
      `foundry:post:${shape.radiusTop}:${shape.radiusBottom}:${shape.height}:${shape.radialSegments}`,
      () => foundryThreeValuePost(
        shape.radiusTop, shape.radiusBottom, shape.height, shape.radialSegments),
    ), mat);
  } else if (kind === 'furnace') {
    const shape = furniture.body;
    body = new THREE.Mesh(getGeometry('foundry:kiln', () => machinedBoxGeometry()), mat);
    body.scale.set(shape.width, shape.height, shape.depth);
    body.scale.multiplyScalar(furniture?.scale || R);
  } else {
    const shape = furniture?.body || { width: 1.5, height: 0.32, depth: 0.42 };
    // The shutter/block wears the bank deck itself: the same vertex-coloured light deck, mid
    // clamp rails and dark recessed channel, scaled onto the block's collision datum.
    body = new THREE.Mesh(getGeometry('foundry:three-value-block', createFoundryBankSurface), mat);
    // The bank surface spans ±1 in every axis; the proxy stores full width/height/depth, so the
    // mesh scale is the HALF extent times the furniture scale.
    body.scale.set(shape.width * 0.5, shape.height * 0.5, shape.depth * 0.5);
    body.scale.multiplyScalar(furniture?.scale || R);
  }
  if (kind === 'gate') body.scale.setScalar(furniture?.scale || R);
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);
  // X1 finish: one lit work point so the machine reads as powered at the chase camera.
  // Posts and blocks get a cap lamp. The bank plate carries no trim mesh at all: its
  // foundation skirt, clamp rails, lamp housing and safety band are painted into the one
  // vertex-coloured bank surface (foundryBankSurface.js) so the picture stays exactly
  // inside the authored collision slab and the batch keeps a single specimen.
  if (kind === 'plate') {
    // no extra draw: the deck's value structure lives in the shared surface's colour attribute
  } else if (kind === 'gate') {
    // The work lamp is mounted on the post's top cap, so its whole footprint stays inside the
    // authored hex contact polygon while the lit bar still reads from the chase camera. The old
    // face-mounted 2.4-wide lamp put 4 of its 8 footprint corners outside the hex at radius 16.
    const topY = (furniture?.body?.height || 1.5) * 0.5 * (furniture?.scale || R);
    addWorkLamp(g, {
      width: 1.6, height: 0.4, depth: 0.9,
      y: topY + 0.1, z: 0,
    });
  } else if (kind === 'furnace') {
    // The ember mouth below is the furnace's lit point; a second lamp would push the
    // furnace past the two-solid foundry-furniture cap.
  } else {
    // Shutter / block: the work lamp rides the top deck, proud of the surface, never buried in
    // the body or above the solid's silhouette. The bank deck's painted lens bar is a value
    // detail; this is the one real emitter.
    const topY = (furniture?.body?.height || 0.32) * 0.5 * (furniture?.scale || R);
    addWorkLamp(g, {
      width: 2, height: 0.3, depth: 0.9,
      y: topY + 0.1,
    });
  }
  if (kind === 'furnace') {
    const shape = furniture.mouth;
    const mouth = new THREE.Mesh(
      getGeometry('foundry:mouth', () => new THREE.BoxGeometry(shape.width, shape.height, shape.depth)),
      foundryEmberMaterial(),
    );
    mouth.position.set(0, furniture.scale * shape.offsetY, furniture.scale * shape.offsetZ);
    mouth.scale.setScalar(furniture.scale);
    g.add(mouth);
  }
  g.userData.kind = 'station';
  g.userData.roomToy = kind;
  return g;
}

// ---------------------------------------------------------------------------------------------
// STATIONS — greebled core cluster + rings + docking spars + blinking nav lights.
// Gates render as a big glowing portal ring.
// ---------------------------------------------------------------------------------------------
function stationMaterial(pal) {
  const key = `stat:${pal.hull}`;
  return getMaterial(key, () => {
    const seed = hashId(pal.hull) & 0xffff;
    const greeble = getTexture(`greeble:${pal.hull}`, () =>
      makeGreebleTexture({ size: 256, seed, base: pal.hull, plate: shade(pal.hull, 1.25), line: shade(pal.hull, 0.4), accent: pal.accent }));
    return stampSharedMaterialRole(new THREE.MeshStandardMaterial({
      map: greeble, roughness: PORT_FINISH.roughness, metalness: 0.5, color: 0xffffff,
      envMapIntensity: PORT_FINISH.environment,
    }), SHARED_MATERIAL_ROLE.STATION);
  });
}
function shade(hex, mul) {
  const c = new THREE.Color(hex).multiplyScalar(mul);
  return '#' + c.getHexString();
}

function blinkerFixture(color, scale, phase, blinkers) {
  const root = new THREE.Group();
  const cup = new THREE.Mesh(
    getGeometry('nav:cup', () => new THREE.CylinderGeometry(0.46, 0.58, 0.32, 8)),
    getMaterial('nav:cup', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
      color: 0x171a1f, roughness: 0.42, metalness: 0.78,
    }), SHARED_MATERIAL_ROLE.HULL)),
  );
  const lens = new THREE.Mesh(
    getGeometry('nav:lens', () => new THREE.SphereGeometry(0.36, 12, 10)),
    cloneMaterialPreservingShaderHooks(emissiveMaterial(color, 1.25)),
  );
  lens.position.y = 0.18;
  lens.userData.blink = { phase: phase || 0, hz: 0.6 + ((phase || 0) % 0.6), base: 1.25 };
  lens.userData.spacefaceTags = { damageRole: 'navLight', vfxRole: 'navBlinker' };
  root.add(cup, lens);
  root.scale.setScalar(scale);
  root.userData.spacefaceTags = { damageRole: 'navLight', vfxRole: 'navBlinker' };
  if (blinkers) blinkers.push(lens);
  return root;
}

// Attach a self-animating onBeforeRender that pulses nav blinkers. The driver MUST be hosted on
// a renderable child mesh — Three fires onBeforeRender only on render-list objects (isMesh/
// isSprite), never on a plain Group. `host` is that always-present mesh. Transform motion (rings,
// portal swirl, hub glow) is owned by infrastructureMotion's sim-time tracker — writing wall-clock
// absolutes here would stomp the approach-reactive spins every render pass.
function animateStation(host, blinkers) {
  if (!host || !blinkers.length) return;
  host.frustumCulled = false; // keep blinkers ticking while the core is on-screen
  host.onBeforeRender = () => {
    const t = nowSec();
    for (let i = 0; i < blinkers.length; i++) {
      const b = blinkers[i], bl = b.userData.blink;
      const on = (((t * bl.hz + bl.phase) % 1) + 1) % 1 > 0.5 ? 1 : 0.25; // step(0.5, fract(...))
      b.material.emissiveIntensity = bl.base * (0.18 + 0.82 * on);
    }
  };
}

function structureVisualRadius(e, fallback = 40) {
  const data = e && e.data || {};
  for (const value of [data.visualRadius, data.dockRadius, data.stationRadius, e && e.radius]) {
    const n = Number(value);
    if (Number.isFinite(n) && n > 0) return Math.max(4, n);
  }
  return fallback;
}

// Aperture lensing (feature 19): a shader disc laid a hair ahead of the event-horizon gradient.
// Concentric interference bands shear into a slow spiral — the "gravitational lensing" read —
// without spending a framebuffer refraction pass. infrastructureMotion feeds it simTime and a
// counter-rotation against the portal so the two layers parallax.
const GATE_LENS_VERTEX = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const GATE_LENS_FRAGMENT = `
  precision highp float;
  varying vec2 vUv;
  uniform float uTime;
  uniform vec3 uColorA;      // bright lensing tone
  uniform vec3 uColorB;      // deep throat tone
  uniform float uIntensity;

  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    if (r > 1.0) discard;
    float theta = atan(p.y, p.x);
    // Spiral shear tightens toward the rim so the bands bend like a lensed accretion face.
    float warp = theta + (1.0 - r) * 2.6 + uTime * 0.45;
    float rings = sin(r * 34.0 - uTime * 2.4 + sin(warp * 3.0) * 0.8);
    float band = smoothstep(0.55, 1.0, rings);
    float counter = smoothstep(0.7, 1.0, sin(r * 17.0 + uTime * 1.3 - warp));
    // A photon ring near r=0.7 anchors the read; the throat stays dark and the rim feathers out.
    float photon = exp(-pow((r - 0.72) * 6.0, 2.0));
    float rimFade = smoothstep(1.0, 0.86, r);
    float coreDark = smoothstep(0.10, 0.42, r);
    float a = (band * 0.5 + counter * 0.3 + photon * 0.45) * rimFade * coreDark;
    vec3 col = mix(uColorB, uColorA, band) + uColorA * photon * 0.6;
    gl_FragColor = vec4(col * uIntensity, a * uIntensity * 0.42);
  }
`;

function gateLensMaterial(isWormhole) {
  return getMaterial(isWormhole ? 'gate:lens:wh' : 'gate:lens', () => {
    const material = new THREE.ShaderMaterial({
      name: isWormhole ? 'GateLensWormhole' : 'GateLens',
      uniforms: {
        uTime: { value: 0 },
        uColorA: { value: new THREE.Color(isWormhole ? '#c070ff' : '#39d0ff') },
        uColorB: { value: new THREE.Color(isWormhole ? '#4a1a6a' : '#0e3a66') },
        uIntensity: { value: 1 },
      },
      vertexShader: GATE_LENS_VERTEX,
      fragmentShader: GATE_LENS_FRAGMENT,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    configurePlanarAdditiveMaterial(material);
    return material;
  });
}

// EVENT HORIZON face — a structured, time-driven construction, not a painted card. The old face
// was a static radial-gradient canvas (the soft-card read VFX_TECHNIQUE_STANDARD bans for
// objects); this one carries internal structure AND travelling motion:
//   - a 3-armed log-spiral fold rosette whose radial phase advances with uTime, so every crest
//     travels INWARD toward the throat (the mesh swirl infrastructureMotion applies cannot
//     express radial infall — the two motions compose, and the disc counter-rotates against the
//     lens disc above for parallax);
//   - differential rotation: the fold field runs prograde, the dark channel field slow
//     retrograde, so the combined rosette shears over time instead of spinning as one decal;
//   - fine counter-drifting filaments and dark channels that cut the glow into arms, so the
//     face reads as infalling matter, never as a filled soft square.
// Seam safety: every angular frequency is an integer multiple of theta, so the atan(±π) branch
// cut is invisible — same guarantee as the lens shader. Instruction set is exactly the lens
// family (atan/sin/exp/pow/smoothstep/log), which this project already runs on the software
// rasterizer.
const GATE_PORTAL_FRAGMENT = `
  precision highp float;
  varying vec2 vUv;
  uniform float uTime;
  uniform vec3 uColorCore;   // hot throat tone (was the gradient's centre stop)
  uniform vec3 uColorArm;    // fold / filament mid tone (was the gradient's mid stop)
  uniform vec3 uColorDeep;   // deep body tone between the folds (was the gradient's outer stop)
  uniform float uOpacity;    // legacy additive envelope: 0.55 gate / 0.7 wormhole
  uniform float uIntensity;

  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    if (r > 1.0) discard;
    float theta = atan(p.y, p.x);

    // Differential rotation: folds prograde, channels slow retrograde.
    float angF = theta - uTime * 0.50;
    float angC = theta + uTime * 0.13;

    // Infall: adding uTime to the radial phase moves every crest toward r=0 over time.
    float fall = uTime * 0.34;
    float radial = r + fall;

    // Log-spiral fold coordinate (integer angular multiplier keeps the atan seam hidden).
    float spiralF = angF * 3.0 - 4.6 * log(r + 0.14) + radial * 3.1;
    // Quasi-organic wobble from two incommensurate seam-safe terms — no hash noise needed.
    float wob = sin(angF * 2.0 + r * 7.0 - uTime * 0.7) * 0.5
              + sin(angC * 3.0 - r * 4.0 + uTime * 0.4) * 0.5;
    float folds = smoothstep(0.10, 0.95, sin(spiralF + wob * 1.4));

    // Fine counter-drifting filaments, strongest mid-disc where the folds read.
    float fil = smoothstep(0.55, 1.0, sin(angF * 9.0 - 12.6 * log(r + 0.14) + radial * 6.2 - wob * 1.9));
    float midWeight = smoothstep(0.05, 0.28, r) * smoothstep(1.0, 0.60, r);

    // Dark channels cut the glow into arms so the face never reads as a filled card.
    float channels = smoothstep(0.40, 0.88, sin(angC * 5.0 + 2.4 * log(r + 0.14) + wob));
    float channelDark = mix(1.0, 0.20, channels * midWeight);

    // Hot throat keeps the established bright-centre silhouette; slow breath, no strobe.
    float core = exp(-r * r * 6.0) * (0.86 + 0.14 * sin(uTime * 1.3));
    float rim = exp(-pow((r - 0.94) * 9.5, 2.0));
    float rimFade = smoothstep(1.0, 0.80, r);

    float structure = (folds * 0.62 + fil * 0.38) * midWeight * channelDark;
    vec3 col = mix(uColorDeep, uColorArm, clamp(structure * 1.4, 0.0, 1.0));
    col = mix(col, uColorCore, clamp(core + rim * 0.5, 0.0, 1.0));

    float a = clamp(core * 0.92 + structure * 0.85 + rim * 0.34, 0.0, 1.0) * rimFade * uOpacity;
    gl_FragColor = vec4(col * uIntensity, a);
  }
`;

// One material per portal TYPE (never per gate instance) — the pre-existing cache keys.
function gatePortalMaterial(isWormhole) {
  return getMaterial(isWormhole ? 'gate:portal:wh' : 'gate:portal', () => {
    const material = new THREE.ShaderMaterial({
      name: isWormhole ? 'GatePortalWormhole' : 'GatePortal',
      uniforms: {
        uTime: { value: 0 },
        uColorCore: { value: new THREE.Color(isWormhole ? '#f0c0ff' : '#bff4ff') },
        uColorArm: { value: new THREE.Color(isWormhole ? '#9030ff' : '#39d0ff') },
        uColorDeep: { value: new THREE.Color(isWormhole ? '#3a0a4a' : '#0a1830') },
        uOpacity: { value: isWormhole ? 0.7 : 0.55 },
        uIntensity: { value: 1 },
      },
      vertexShader: GATE_LENS_VERTEX,
      fragmentShader: GATE_PORTAL_FRAGMENT,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    configurePlanarAdditiveMaterial(material);
    return material;
  });
}

// Vertical jump gate: a chunky portal you fly THROUGH. The ring plane contains the
// world Y axis + the radial-in direction (toward sector center), so a ship approaching
// from the sector center passes cleanly through the opening. Built from primitives +
// procedural canvas textures only — outer hull ring, inner energy ring, four cardinal
// pylons with greebled strut boxes, a hub behind the portal, and the swirling event
// horizon. Wormholes reuse the same chassis with a hostile palette + unstable swirl.
function buildGate(e, pal) {
  const R = structureVisualRadius(e, 70);
  const isWormhole = !!(e.data && e.data.isWormhole);
  const g = new THREE.Group();
  const blinkers = [];

  // Orient the opening along the stamped approach bearing. world.js stamps
  // data.corridorBearingDeg = world bearing toward the sector origin — the same bearing the
  // gate_jump_ring proxy uses as its +X fly-through axis — so the drawn portal and the open
  // collider throat agree. Torus/Circle geometries live in the XY plane (vertical, opening
  // facing +Z); a Y-rotation of atan2(dx,dz) points +Z toward (dx,dz). With the approach
  // direction (cosB, sinB), yaw = atan2(cosB, sinB) = π/2 − B. Fallback for un-stamped
  // fixtures: aim at the local origin (the legacy -(pos) guess — only valid for origin sectors).
  const bearingDeg = e.data && Number.isFinite(e.data.corridorBearingDeg)
    ? e.data.corridorBearingDeg : null;
  const yaw = bearingDeg != null
    ? Math.PI / 2 - bearingDeg * (Math.PI / 180)
    : Math.atan2(-((e.pos && e.pos.x) || 1), -((e.pos && e.pos.z) || 0));
  const orient = new THREE.Group();
  orient.rotation.y = yaw;
  g.add(orient);

  // Textured hull material (cached) — greebled plates like stations, not a bare donut.
  const hullMat = gateHullMaterial(pal, isWormhole);

  // OUTER hull ring — thick torus in the XY plane (vertical). The `orient` group's Y
  // rotation aims the opening at sector center (see yaw above).
  const outerRing = new THREE.Mesh(
    getGeometry('gate:outer', () => new THREE.TorusGeometry(0.9, 0.14, 16, 48)),
    hullMat,
  );
  outerRing.scale.setScalar(R);
  orient.add(outerRing);

  // INNER thinner ring, offset, rotating — the "energy ring" rotating inside the hull.
  const innerRing = new THREE.Mesh(
    getGeometry('gate:inner', () => new THREE.TorusGeometry(0.72, 0.04, 10, 36)),
    emissiveMaterial(isWormhole ? '#b14dff' : pal.emissive, 1.4),
  );
  innerRing.scale.setScalar(R);
  orient.add(innerRing);

  // EVENT HORIZON — structured additive disc filling the opening (see GATE_PORTAL_FRAGMENT):
  // an infalling fold rosette cut by dark channels, time-driven, not a static gradient card.
  const portalMat = gatePortalMaterial(isWormhole);
  const portal = new THREE.Mesh(
    getGeometry('gate:disc', () => new THREE.CircleGeometry(0.78, 48)),
    portalMat,
  );
  // Shared-material clock: every gate of a type writes the same uTime (idempotent — the boltMesh
  // pattern). nowSec() is the presentation sim clock, so the face holds still with the world on
  // pause/hit-stop. infrastructureMotion owns the reduced-motion decision and maintains
  // userData.motionScale (same 0.25 convention as the lens). Guarded so the canvas fallback
  // material (no uniforms) is left untouched.
  portal.onBeforeRender = () => {
    const u = portalMat.uniforms;
    if (u && u.uTime) u.uTime.value = nowSec() * (portalMat.userData.motionScale || 1);
  };
  portal.scale.setScalar(R);
  orient.add(portal);

  // LENSING disc — shimmering interference bands a hair ahead of the event horizon. The mesh
  // counter-rotates against the portal in infrastructureMotion so the layers parallax.
  const lens = new THREE.Mesh(
    getGeometry('gate:lens', () => new THREE.CircleGeometry(0.72, 40)),
    gateLensMaterial(isWormhole),
  );
  lens.scale.setScalar(R);
  lens.position.z = R * 0.02;
  orient.add(lens);

  // FOUR CARDINAL PYLONS — strut boxes anchoring the ring, "chunked-on" structure.
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4; // diagonals look heavier than cardinals
    const pylon = new THREE.Mesh(
      getGeometry('gate:pylon', () => new THREE.BoxGeometry(0.14, 0.34, 0.14)),
      hullMat,
    );
    const cx = Math.cos(a) * 0.9, cy = Math.sin(a) * 0.9;
    pylon.position.set(cx * R, cy * R, 0);
    pylon.scale.setScalar(R);
    pylon.rotation.z = a;
    orient.add(pylon);

    // greebled cap box on each pylon for surface detail
    const cap = new THREE.Mesh(
      getGeometry('gate:pyloncap', () => new THREE.BoxGeometry(0.22, 0.1, 0.22)),
      hullMat,
    );
    cap.position.set(cx * R, cy * R, R * 0.06);
    cap.scale.setScalar(R);
    cap.rotation.z = a;
    orient.add(cap);
  }

  // HUB — a chunky cylinder behind the portal, reads as the gate's power core.
  const hub = new THREE.Mesh(
    getGeometry('gate:hub', () => new THREE.CylinderGeometry(0.16, 0.2, 0.34, 10)),
    hullMat,
  );
  hub.rotation.x = Math.PI / 2; hub.position.z = -R * 0.28; hub.scale.setScalar(R);
  orient.add(hub);
  const hubGlow = new THREE.Mesh(
    getGeometry('gate:hubglow', () => new THREE.CircleGeometry(0.14, 20)),
    emissiveMaterial(isWormhole ? '#d090ff' : pal.emissive, 2.2),
  );
  hubGlow.position.z = -R * 0.1; hubGlow.scale.setScalar(R);
  orient.add(hubGlow);

  // NAV LIGHTS — 6 blinkers around the rim, alternating accent/green.
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const b = blinkerFixture(i % 2 ? pal.accent : '#5fffa0', R * 0.035, i * 0.31, blinkers);
    b.position.set(Math.cos(a) * R * 0.9, Math.sin(a) * R * 0.9, R * 0.08);
    orient.add(b);
  }

  // Animate: pulse blinkers. Ring spin, portal swirl, and hub glow live in infrastructureMotion.
  animateGate(outerRing, blinkers);
  // Gates carry the faction's paint profile too (grimy frontier jump-rings vs pristine chrome
  // core gates) so the world reads consistently across stations and travel infrastructure.
  applyStructureProfile(g, pal, R, hashId(e.id));
  g.userData.kind = 'station';
  g.userData.innerRing = innerRing;
  g.userData.portal = portal;
  g.userData.hubGlow = hubGlow;
  g.userData.lensMesh = lens;
  return g;
}

// Gate hull material: greebled plate texture (cached), tinted toward the faction palette.
// Wormholes get a darker, more violent base.
function gateHullMaterial(pal, isWormhole) {
  const base = isWormhole ? '#1a0a22' : pal.hull;
  const accent = isWormhole ? '#7a2aaa' : pal.accent;
  const key = `gatehull:${base}:${accent}`;
  return getMaterial(key, () => {
    const seed = hashId(base + accent) & 0xffff;
    const greeble = getTexture(`greeble:${base}:${accent}`, () =>
      makeGreebleTexture({ size: 256, seed, base, plate: shade(base, 1.25), line: shade(base, 0.35), accent, density: 1.1 }));
    return stampSharedMaterialRole(new THREE.MeshStandardMaterial({
      map: greeble, roughness: 0.72, metalness: 0.6, color: 0xffffff,
    }), SHARED_MATERIAL_ROLE.STATION);
  });
}

// Blinkers only — inner-ring spin, portal swirl, and hub-glow breath are owned by
// infrastructureMotion (sim-time, player-approach reactive, reduced-motion aware). Wall-clock
// absolute writes here ran after the tracker every render pass and silently defeated it.
function animateGate(host, blinkers) {
  if (!host || !blinkers.length) return;
  host.frustumCulled = false;
  host.onBeforeRender = () => {
    const t = nowSec();
    for (let i = 0; i < blinkers.length; i++) {
      const b = blinkers[i], bl = b.userData.blink;
      const on = (((t * bl.hz + bl.phase) % 1) + 1) % 1 > 0.5 ? 1 : 0.25;
      b.material.emissiveIntensity = bl.base * (0.18 + 0.82 * on);
    }
  };
}


function addStationSolidity(g, R, material) {
  // The fallback ring needs a load-bearing floor below the flight plane, not a
  // second hull kit or a yard spine several station radii outside its collider.
  const deck = new THREE.Mesh(
    getGeometry('stat:solidDeck', () => new THREE.CylinderGeometry(0.84, 0.84, 0.04, 48)),
    material,
  );
  deck.name = 'Station_ContactDeck';
  deck.position.y = -0.32 * R;
  deck.scale.setScalar(R);
  deck.receiveShadow = true;
  // Keep this one receiver identifiable through static merging. Its true top
  // plane and inscribed footprint are the contact-shadow contract.
  deck.userData.contactShadowReceiver = true;
  g.add(deck);
  g.userData.contactShadowReceivers = [{
    nodeName: deck.name, centerX: 0, centerZ: 0, y: 0.02,
    innerRadius: 0, outerRadius: 0.838,
  }];
}

/** Something the arena stood in the room. What the pilot carries out of its round is loose, and looks the same. */
const isArenaToy = e => e.data?.roomOwner === 'survival-arena' || e.data?.roomToyId != null;

function buildStation(e) {
  const R = structureVisualRadius(e, 40);
  const pal = resolvePalette(e);
  const isGate = e.data && (e.data.isGate || e.data.isWormhole);
  if (isGate) return buildGate(e, pal);
  // Foundry room solids are furniture (plates, posts, kiln), not stations and not hostiles.
  // The generic white greeble cluster read as a geodesic enemy sitting on the pilot.
  if (isArenaToy(e)) return buildFoundryToy(e);
  const m = stationMaterial(pal);
  const g = new THREE.Group();
  const blinkers = [];

  // greeble core cluster
  const rnd = mulberryLite(hashId(e.id));
  const core = new THREE.Mesh(getGeometry('stat:core', () => new THREE.CylinderGeometry(0.42, 0.46, 0.6, 10)), m);
  core.scale.setScalar(R); g.add(core);
  for (let i = 0; i < 8; i++) {
    const geoBuilder = () => (i % 2 === 0
      ? new THREE.CylinderGeometry(0.10, 0.12, 0.20, 6)
      : new THREE.CylinderGeometry(0.12, 0.10, 0.18, 8));
    const box = new THREE.Mesh(getGeometry(`stat:gb${i}`, geoBuilder), m);
    box.userData.spacefaceTags = { greeble: true };
    const a = (i / 8) * Math.PI * 2;
    box.position.set(Math.cos(a) * R * (0.35 + rnd() * 0.2), (rnd() - 0.5) * R * 0.5, Math.sin(a) * R * (0.35 + rnd() * 0.2));
    box.scale.setScalar(R * (0.7 + rnd() * 0.8)); box.rotation.y = rnd() * 3; g.add(box);
  }
  // rings on two axes
  const ringMat = m;
  // Compound-proxy stations cut a real navigable gap in ring1 at the (snapped) corridor bearing —
  // the same opening the proxy's ring-chain leaves, so the drawn ring and the collider agree.
  // Stations without a proxy manifest keep the full ring.
  const stationProxy = resolveCollisionProxyManifest(e);
  const corridorDeg = stationProxy && stationProxy.docking
    ? effectiveCorridorBearingDeg(stationProxy, e)
    : null;
  const r1 = corridorDeg == null
    ? new THREE.Mesh(getGeometry('stat:ring1', () => new THREE.TorusGeometry(0.8, 0.06, 8, 28)), ringMat)
    : new THREE.Mesh(getGeometry('stat:ring1:arc', () => new THREE.TorusGeometry(0.8, 0.06, 8, 28, Math.PI * 2 - (50 * Math.PI / 180))), ringMat);
  r1.rotation.x = Math.PI / 2;
  if (corridorDeg != null) {
    // TorusGeometry sweeps from local +X CCW; after rotation.x the ring lies flat with local angle
    // mapping 1:1 to the proxy's (cos,sin)→(x,z) bearing. Arc covers [0,310°]; the gap centers at
    // spin+335°, so spin = bearing+25° puts it on the corridor lane. gapLocked tells the
    // infrastructure tracker this ring's arc must NOT spin (the collider gap would drift).
    r1.rotation.z = (corridorDeg + 25) * (Math.PI / 180);
    r1.userData.gapLocked = true;
  }
  r1.scale.setScalar(R); g.add(r1); g.userData.ring1 = r1;
  if (corridorDeg != null) {
    // Gate-post pylons cap the cut ring ends + paired guide lights mark the lane into the berth.
    for (const side of [-1, 1]) {
      const a = (corridorDeg + side * 25) * (Math.PI / 180);
      const cx = Math.cos(a), cz = Math.sin(a);
      const cap = new THREE.Mesh(getGeometry('stat:ringcap', () => new THREE.CylinderGeometry(0.08, 0.09, 0.34, 8)), ringMat);
      cap.position.set(cx * R * 0.8, 0, cz * R * 0.8);
      cap.scale.setScalar(R);
      cap.receiveShadow = true; cap.castShadow = true;
      g.add(cap);
      const guide = blinkerFixture(side < 0 ? '#5fffa0' : pal.accent, R * 0.05, side * 0.5, blinkers);
      guide.position.set(cx * R * 0.8, R * 0.2, cz * R * 0.8);
      g.add(guide);
    }
  }
  const r2 = new THREE.Mesh(getGeometry('stat:ring2', () => new THREE.TorusGeometry(0.62, 0.05, 8, 24)), ringMat);
  r2.name = 'stat:ring2';
  // True 0.6-rad tilt about the X axis — matches the proxy's projected ellipse (0.62 × 0.51, minor
  // on Z). The previous set(π/2, 0, 0.6) was an in-plane spin: the ring rendered flat and the
  // collider under-covered the silhouette.
  r2.rotation.set(Math.PI / 2 + 0.6, 0, 0); r2.scale.setScalar(R); g.add(r2); g.userData.ring2 = r2;
  // docking spars
  const spars = [];
  for (let i = 0; i < 4; i++) {
    const arm = new THREE.Mesh(getGeometry('stat:spar', () => {
      const shape = new THREE.Shape();
      shape.moveTo(-0.08, -0.06);
      shape.lineTo(0.08, -0.06);
      shape.lineTo(0.06, 0.06);
      shape.lineTo(-0.06, 0.06);
      shape.closePath();
      const geo = new THREE.ExtrudeGeometry(shape, {
        depth: 0.70,
        bevelEnabled: true,
        bevelSegments: 1,
        steps: 1,
        bevelSize: 0.015,
        bevelThickness: 0.015,
      });
      geo.center();
      return geo;
    }), m);
    const a = i * Math.PI / 2;
    arm.position.set(Math.cos(a) * R * 0.55, 0, Math.sin(a) * R * 0.55);
    arm.rotation.y = -a; arm.scale.setScalar(R); g.add(arm); spars.push(arm);
  }
  // GR-2: the station's large flat surfaces (core, rings, docking spars) are the natural shadow
  // receivers — a ship docking should cast its shadow across the spar/deck it's landing on, and the
  // station body should catch shadows from its own rings and nearby ships. Setting receiveShadow on
  // these opaque meshes also engages the renderer's auto-gated shadow system (no receivers = maps off,
  // so this is what actually turns real shadows on for the whole sector). We set it per-surface rather
  // than traversing the group so the tiny emissive nav-lights/window-strips stay cheap (no shadow pass).
  core.receiveShadow = true; core.castShadow = true;
  r1.receiveShadow = true; r1.castShadow = true;
  r2.receiveShadow = true; r2.castShadow = true;
  for (const arm of spars) { arm.receiveShadow = true; arm.castShadow = true; }
  // window strips
  const winMat = emissiveMaterial('#ffd98a', PORT_FINISH.window, SHARED_MATERIAL_ROLE.STATION);
  for (let i = 0; i < 3; i++) {
    const w = new THREE.Mesh(getGeometry('stat:win', () => new THREE.BoxGeometry(0.5, 0.04, 0.04)), winMat);
    w.position.set(0, R * (-0.2 + i * 0.18), R * 0.44); w.scale.setScalar(R); g.add(w);
  }
  // blinking nav lights (green/blue, or red for pirate-ish accent)
  const navColor = pal.accent;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const b = blinkerFixture(i % 2 ? navColor : '#5fffa0', R * 0.04, i * 0.31, blinkers);
    b.position.set(Math.cos(a) * R * 0.82, (i % 2 ? 1 : -1) * R * 0.22, Math.sin(a) * R * 0.82);
    g.add(b);
  }
  // PAINT PROFILE for stations — the same dirty-vs-clean art direction as ships: grimy frontier
  // outposts (grime + patches), pristine chrome core stations (env-map foil + insignia). Reads the
  // faction personality via resolvePalette's profile, exactly like ships.
  addStationSolidity(g, R, m);
  applyStructureProfile(g, pal, R, hashId(e.id));
  animateStation(core, blinkers);
  g.userData.kind = 'station';
  return g;
}

// PAINT PROFILE for large structures (stations, gates). Same dirty-outlaw vs clean-authority lever
// as applyPaintProfile for ships, but without global transparent shells: stations should read as
// their actual structure, not a colored glass bubble. Independent of the ship helper so station
// geometry/scale assumptions don't leak into ship code.
function applyStructureProfile(g, pal, R, seed) {
  const profile = (pal && pal.profile) || null;
  if (!profile) return;
  // --- FACTION INSIGNIA: a large glowing faction banner panel on the station flank — reads the
  //     faction identity at a glance (authority crest, punk tag, or bomber insignia).
  if (profile.noseArt) {
    const naMat = getMaterial(`nose:struct:${profile.noseArt}:${pal.accent}`, () => {
      const tex = getTexture(`nose:struct:${profile.noseArt}:${pal.accent}`, () =>
        makeNoseArtTexture({ size: 256, seed: (seed ^ 0x99) & 0xffff, style: profile.noseArt,
          accent: pal.accent, motto: '', mascot: null, tally: 0 }));
      return stampSharedMaterialRole(new THREE.MeshStandardMaterial({
        map: tex, transparent: true, depthWrite: false, color: 0xffffff, roughness: 0.6, metalness: 0.1,
        emissive: new THREE.Color(pal.emissive), emissiveIntensity: 0.08, side: THREE.DoubleSide,
      }), SHARED_MATERIAL_ROLE.STATION);
    });
    const banner = new THREE.Mesh(getGeometry('stat:banner', () => new THREE.PlaneGeometry(0.6, 0.4)), naMat);
    banner.position.set(0, R * 0.1, R * 0.92); banner.scale.setScalar(R); g.add(banner);
  }
}

// ---------------------------------------------------------------------------------------------
// PICKUPS — spinning gem colored by commodity. Bloom comes from the gem's own emissive surface.
// ---------------------------------------------------------------------------------------------
function payloadCommodityId(data) {
  if (!data) return null;
  if (data.commodityId) return data.commodityId;
  const pool = data.salvagePool;
  if (!pool || typeof pool !== 'object') return null;
  for (const [id, qty] of Object.entries(pool)) {
    if (Number(qty) > 0 && id) return id;
  }
  return null;
}

function commodityColor(e) {
  const d = e.data || {};
  if (d.kind === 'credits' || d.kind === 'credit_chip') return '#ffcc44';
  const commodityId = payloadCommodityId(d);
  if (commodityId) return commodityPresentationFor(commodityId).color;
  if (d.kind === 'module' || d.kind === 'cargo') return '#9b6cff';
  return '#7af7d0';
}

function isCreditChipEntity(e) {
  const d = e && e.data || {};
  return d.kind === 'credit_chip' || d.kind === 'credits';
}

// Minted salvage-rights chit: a short hexagonal token with a raised stamp and rim.
// Top-down it reads as a coin; from the side it has thickness. Not a recolored
// ore octahedron and not a camera-facing glow card.
function buildCreditChip(e) {
  const R = Math.max(1.4, Number(e && e.radius) || 2.2);
  const g = new THREE.Group();
  const bodyMat = getMaterial('creditchip:body', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    color: 0xd4aa54,
    emissive: 0x5c3a0e,
    emissiveIntensity: 0.42,
    metalness: 0.88,
    roughness: 0.24,
  }), SHARED_MATERIAL_ROLE.HULL));
  const rimMat = getMaterial('creditchip:rim', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    color: 0x5a4220,
    emissive: 0x1a1004,
    emissiveIntensity: 0.12,
    metalness: 0.78,
    roughness: 0.42,
  }), SHARED_MATERIAL_ROLE.HULL));
  const stampMat = getMaterial('creditchip:stamp', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    color: 0xf6d884,
    emissive: 0xb87a1c,
    emissiveIntensity: 0.85,
    metalness: 0.74,
    roughness: 0.2,
  }), SHARED_MATERIAL_ROLE.HULL));
  const insetMat = getMaterial('creditchip:inset', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    color: 0x2a2112,
    emissive: 0x6a4810,
    emissiveIntensity: 0.35,
    metalness: 0.55,
    roughness: 0.38,
  }), SHARED_MATERIAL_ROLE.HULL));

  const stack = new THREE.Group();
  stack.name = 'CreditChipStack';
  const chipGeo = getGeometry('creditchip:stack', () => {
    const source = new THREE.CylinderGeometry(0.78, 0.78, 0.16, 6);
    const offsets = [
      { y: -0.14, rot: 0.08, scale: 1 },
      { y: 0.02, rot: -0.18, scale: 0.94 },
      { y: 0.16, rot: 0.12, scale: 0.86 },
    ];
    const parts = offsets.map(({ y, rot, scale }) => source.clone().applyMatrix4(
      new THREE.Matrix4().compose(new THREE.Vector3(0, y, 0),
        new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rot),
        new THREE.Vector3(scale, scale, scale)),
    ));
    const merged = mergeCompatibleGeometries(parts);
    source.dispose();
    for (const part of parts) part.dispose();
    if (!merged) throw new Error('credit chip stack geometry could not be merged');
    return merged;
  });
  const chip = new THREE.Mesh(chipGeo, bodyMat);
  chip.name = 'CreditChipBody';
  stack.add(chip);

  const rim = new THREE.Mesh(
    getGeometry('creditchip:rim', () => new THREE.TorusGeometry(0.78, 0.045, 6, 6)),
    rimMat,
  );
  rim.name = 'CreditChipRim';
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.16;
  stack.add(rim);

  const stamp = new THREE.Mesh(
    getGeometry('creditchip:stamp', () => new THREE.CylinderGeometry(0.28, 0.28, 0.06, 6)),
    stampMat,
  );
  stamp.name = 'CreditChipStamp';
  stamp.position.y = 0.26;
  stack.add(stamp);

  const bar = new THREE.Mesh(
    getGeometry('creditchip:bar', () => new THREE.BoxGeometry(0.34, 0.05, 0.08)),
    insetMat,
  );
  bar.name = 'CreditChipMintBar';
  bar.position.y = 0.30;
  stack.add(bar);

  stack.scale.setScalar(R);
  g.add(stack);
  g.userData.kind = 'pickup';
  g.userData.interactionKind = 'pickup';
  g.userData.pickupKind = PICKUP_KIND.SCRAP;
  g.userData.pickupHalo = null;
  g.userData.pickupVisual = 'credit_chip';
  g.userData.visualLanguage = 'minted-credit-chip';
  // Tumble/bob/vortex/intake transforms are owned by pickupMotionPresentation (sim-time,
  // tractor-aware). Wall-clock writes here stomped the intake alignment every render pass.
  return g;
}

// ---------------------------------------------------------------------------------------------
// REPAIR CANISTER / SWARM REPAIR CELL (PQ-135 + CX-093) — green-white lit band on an upright
// patch-kit canister. Glows from its own lit belly band, white-hot lid weld seam, and crown
// cross — zero rims, rings, or floating icons.
// ---------------------------------------------------------------------------------------------
const SWARM_REPAIR_GLOW = '#84ffd2';
const REPAIR_BAND_GLOW = '#b8ffe6';
const POWER_CHARGE_VIOLET = '#b45cff';
const CARGO_AMBER_PLACARD = '#ffaa2b';
const SCRAP_WARM_METAL_ALBEDO = 0xd9a86c;
const SCRAP_WARM_METAL_GLINT = '#a86c28';

function isSwarmRepairEntity(e) {
  return isRepairCanisterEntity(e);
}

// A pulse keeps its own intensity when drawn directly. The pickup instance
// batch borrows the original shared finish and transports just that scalar.
function pickupPulseMaterial(base) {
  const material = cloneMaterialPreservingShaderHooks(base);
  material.pickupPulseSource = base;
  return material;
}

// The direct draw owns a private finish. A retained draw samples the same
// animation into its own seat without touching either finish. Only the
// cartridge turns here; pickup motion supplies its wobble and frozen pose.
function bindPickupPulse(root, leaf, material, phase, { steady, rate, depth, spin = 0 }) {
  function sample() {
    const t = nowSec();
    if (spin && root.userData.swarmDropMotionReduced !== true) {
      const yaw = t * spin + phase;
      if (leaf.rotation.y !== yaw) {
        leaf.rotation.y = yaw;
        // The parent is already posed. Finish this turn and clear the
        // deferred matrix flag before the carrier reads the leaf.
        leaf.updateMatrixWorld();
      }
    }
    return root.userData.pickupFlashReduced === true
      ? steady : steady * (1 + depth * Math.sin(t * rate + phase));
  }
  leaf.samplePickupPulse = sample;
  leaf.onBeforeRender = () => { material.emissiveIntensity = sample(); };
}

function buildSwarmRepairCell(e) {
  const R = Math.max(1.4, Number(e && e.radius) || 2.2);
  const g = new THREE.Group();
  g.name = 'SF_SwarmRepairCell';
  const shell = getMaterial('swarmrepair:shell', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    color: 0xc2d2c6, emissive: 0x16281e, emissiveIntensity: 0.28,
    metalness: 0.44, roughness: 0.46,
  }), SHARED_MATERIAL_ROLE.HULL));
  const band = getMaterial('swarmrepair:band', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    color: 0x38423c, emissive: 0x0a140f, emissiveIntensity: 0.25,
    metalness: 0.74, roughness: 0.40,
  }), SHARED_MATERIAL_ROLE.HULL));
  const weld = getMaterial('swarmrepair:weld', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    color: 0x202b25, emissive: new THREE.Color('#f2fff8'), emissiveIntensity: 2.4,
    metalness: 0.1, roughness: 0.3,
  }), SHARED_MATERIAL_ROLE.HULL));
  // CX-093: green-white lit band wrapping the canister waist so repair canisters read from any angle.
  const litBand = pickupPulseMaterial(getMaterial('swarmrepair:litband', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    color: 0xdcfff2, emissive: new THREE.Color(REPAIR_BAND_GLOW), emissiveIntensity: 2.6,
    metalness: 0.12, roughness: 0.22,
  }), SHARED_MATERIAL_ROLE.HULL)));
  // The crown cross is the heal mark; the material is cloned per drop so the breathe below
  // never paints a sibling cell (same per-entity clone convention as the gem glint).
  const cross = pickupPulseMaterial(getMaterial('swarmrepair:cross', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    color: 0x0c2218, emissive: new THREE.Color(SWARM_REPAIR_GLOW), emissiveIntensity: 2.0,
    metalness: 0.15, roughness: 0.4,
  }), SHARED_MATERIAL_ROLE.HULL)));

  const body = new THREE.Group();
  body.name = 'SwarmRepairCellBody';
  const add = (geoKey, geoBuild, material, name, pos) => {
    const m = new THREE.Mesh(getGeometry(geoKey, geoBuild), material);
    m.name = name;
    if (pos) m.position.set(pos[0], pos[1], pos[2]);
    body.add(m);
    return m;
  };
  // The static barrel/lid and clamp bands each share one material and move as one body.
  const mergeRepairPieces = (parts) => {
    const merged = mergeCompatibleGeometries(parts);
    for (const part of parts) part.dispose();
    if (!merged) throw new Error('repair cell geometry could not be merged');
    return merged;
  };
  // Squat barrel on a planted flange — the upright stance is half the identity at a glance.
  add('swarmrepair:shell-pair', () => mergeRepairPieces([
    new THREE.CylinderGeometry(0.46, 0.54, 0.66, 10).translate(0, -0.02, 0),
    new THREE.CylinderGeometry(0.5, 0.45, 0.18, 10).translate(0, 0.37, 0),
  ]), shell, 'SwarmRepairBarrel');
  add('swarmrepair:flange', () => new THREE.CylinderGeometry(0.64, 0.7, 0.12, 10),
    band, 'SwarmRepairFootFlange', [0, -0.37, 0]);
  add('swarmrepair:band-pair', () => mergeRepairPieces([
    new THREE.TorusGeometry(0.52, 0.05, 6, 18).rotateX(Math.PI / 2).translate(0, -0.16, 0),
    new THREE.TorusGeometry(0.52, 0.05, 6, 18).rotateX(Math.PI / 2).translate(0, 0.14, 0),
  ]), band, 'SwarmRepairClampBandLo');
  // Green-white lit band recessed between the two gunmetal clamp bands (CX-093).
  const litBandMesh = add('swarmrepair:litband', () => new THREE.CylinderGeometry(0.535, 0.565, 0.22, 12),
    litBand, 'SwarmRepairLitBand', [0, -0.01, 0]);
  // The weld seam where the lid seats — white-hot, the mark of a fresh patch kit.
  add('swarmrepair:weldseam', () => new THREE.TorusGeometry(0.475, 0.032, 6, 18).rotateX(Math.PI / 2),
    weld, 'SwarmRepairWeldSeam', [0, 0.27, 0]);
  // The crown cross — two perpendicular bars sharing one cached geometry.
  const crossBar = () => new THREE.BoxGeometry(0.58, 0.1, 0.17);
  const barA = add('swarmrepair:crossbar', crossBar, cross, 'SwarmRepairCrossBarA', [0, 0.51, 0]);
  const barB = add('swarmrepair:crossbar', crossBar, cross, 'SwarmRepairCrossBarB', [0, 0.51, 0]);
  barB.rotation.y = Math.PI / 2;
  body.scale.setScalar(R);
  g.add(body);

  // No orbiting halo torus around repair cells (owner 2026-11-23 / CX-093): the upright banded
  // canister, green-white lit band, white-hot weld seam, and mint crown cross carry the read.
  const entityKind = e && e.type === 'payload' ? 'payload' : 'pickup';
  g.userData.kind = entityKind;
  g.userData.interactionKind = entityKind;
  g.userData.gem = body;
  g.userData.pickupHalo = null;
  g.userData.pickupKind = PICKUP_KIND.REPAIR_CANISTER;
  g.userData.pickupShape = 'repair_cell';
  g.userData.pickupVisual = 'swarm_repair';
  g.userData.visualLanguage = 'swarm-repair-cell';
  g.userData.pickupRole = null;
  g.userData.animated = true;
  // Heal pulse: lit band and crown cross breathe on the same phase, steady under reducedFlash.
  const ph = (hashId(e && e.id) % 100) / 100 * Math.PI * 2;
  bindPickupPulse(g, litBandMesh, litBand, ph, { steady: 2.6, rate: 2.6, depth: 0.35 });
  for (const bar of [barA, barB]) {
    bindPickupPulse(g, bar, cross, ph, { steady: 2.4, rate: 2.6, depth: 0.55 });
  }
  return g;
}

// ---------------------------------------------------------------------------------------------
// POWER CHARGE / CHARGE CELL (CX-093) — dark machined containment cage framing an exposed
// glowing violet core. Zero rings, zero floating icons; reads as power by its own violet core.
// ---------------------------------------------------------------------------------------------
function buildPowerChargeCell(e) {
  const R = Math.max(1.4, Number(e && e.radius) || 2.6);
  const g = new THREE.Group();
  g.name = 'SF_PowerChargeCell';

  const housingMat = getMaterial('powercharge:housing', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    color: 0x2c3040, emissive: 0x0e081c, emissiveIntensity: 0.24,
    metalness: 0.84, roughness: 0.30,
  }), SHARED_MATERIAL_ROLE.HULL));
  const coreMat = pickupPulseMaterial(getMaterial('powercharge:core', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    color: 0x3c146c, emissive: new THREE.Color(POWER_CHARGE_VIOLET), emissiveIntensity: 2.8,
    metalness: 0.12, roughness: 0.18,
  }), SHARED_MATERIAL_ROLE.HULL)));

  const body = new THREE.Group();
  body.name = 'PowerChargeCellBody';

  const housingGeo = getGeometry('powercharge:housing', () => {
    const parts = [
      new THREE.CylinderGeometry(0.56, 0.62, 0.16, 8).translate(0, -0.42, 0),
      new THREE.CylinderGeometry(0.46, 0.56, 0.14, 8).translate(0, 0.40, 0),
    ];
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const strut = new THREE.BoxGeometry(0.11, 0.78, 0.13);
      strut.rotateY(-a);
      strut.translate(Math.cos(a) * 0.48, -0.01, Math.sin(a) * 0.48);
      parts.push(strut);
    }
    const merged = mergeCompatibleGeometries(parts);
    for (const part of parts) part.dispose();
    if (!merged) throw new Error('power charge housing geometry could not be merged');
    return merged;
  });
  const housing = new THREE.Mesh(housingGeo, housingMat);
  housing.name = 'PowerChargeHousing';
  body.add(housing);

  const coreGeo = getGeometry('powercharge:core', () => {
    const raw = [
      new THREE.CylinderGeometry(0.36, 0.36, 0.72, 8).translate(0, -0.01, 0),
      new THREE.OctahedronGeometry(0.36, 0).scale(1.0, 0.65, 1.0).translate(0, 0.48, 0),
    ];
    const parts = raw.map((geo) => {
      const flat = geo.index ? geo.toNonIndexed() : geo.clone();
      flat.deleteAttribute('uv');
      flat.computeVertexNormals();
      geo.dispose();
      return flat;
    });
    const merged = mergeCompatibleGeometries(parts);
    for (const part of parts) part.dispose();
    if (!merged) throw new Error('power charge core geometry could not be merged');
    merged.computeBoundingSphere();
    return merged;
  });
  const core = new THREE.Mesh(coreGeo, coreMat);
  core.name = 'PowerChargeCore';
  body.add(core);

  body.scale.setScalar(R);
  g.add(body);

  const entityKind = e && e.type === 'payload' ? 'payload' : 'pickup';
  g.userData.kind = entityKind;
  g.userData.interactionKind = entityKind;
  g.userData.gem = body;
  g.userData.pickupHalo = null;
  g.userData.pickupKind = PICKUP_KIND.POWER_CHARGE;
  g.userData.pickupShape = 'power_charge';
  g.userData.pickupVisual = 'power_charge';
  g.userData.visualLanguage = 'power-charge-core';
  g.userData.pickupRole = PICKUP_ROLE.POD;
  g.userData.animated = true;

  const ph = (hashId(e && e.id) % 100) / 100 * Math.PI * 2;
  bindPickupPulse(g, core, coreMat, ph, { steady: 2.8, rate: 2.8, depth: 0.32 });
  return g;
}

// ---------------------------------------------------------------------------------------------
// Swarm drops (src/systems/swarmDrops.js): eight rare pickups that fall out of enemies. Each has
// its own hue and none of them is the chip's gold, the repair cell's mint or an ore tint: a dark
// metal cartridge with one lit recessed lens (no orbiting rings — owner 2026-11-23).
// ---------------------------------------------------------------------------------------------
const SWARM_DROP_HUES = Object.freeze({
  full_rack: '#ffd24a', heavy_hands: '#ff5a3d', dead_weight: '#a98bff', magnet: '#4fc3ff',
  big_bang: '#ff4fa0', double_scrap: '#e8ff5a', loose_cannon: '#ff9a2a', free_forge: '#9fe8ff',
});

function isSwarmDropEntity(e) {
  const d = (e && e.data) || {};
  return d.kind === 'swarm_drop' || d.swarmDrop === true;
}

function swarmDropCartridgeGeometry() {
  const slab = new THREE.CylinderGeometry(0.62, 0.7, 0.5, 6, 1, false);
  const lens = new THREE.CylinderGeometry(0.42, 0.42, 0.08, 18, 1, false).translate(0, 0.22, 0);
  const clampL = new THREE.BoxGeometry(0.16, 0.34, 0.62).translate(-0.61, 0, 0);
  const clampR = new THREE.BoxGeometry(0.16, 0.34, 0.62).translate(0.61, 0, 0);
  return mergeCompatibleGeometries([slab, lens, clampL, clampR], { useGroups: true });
}

function buildSwarmDrop(e) {
  const R = Math.max(1.8, Number(e && e.radius) || 2.6);
  const hue = SWARM_DROP_HUES[e && e.data && e.data.dropId] || '#9fe8ff';
  const g = new THREE.Group();
  g.name = 'SF_SwarmDrop';
  const shell = getMaterial('swarmdrop:shell', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    color: 0x3a3530, emissive: 0x000000, emissiveIntensity: 0,
    metalness: 0.8, roughness: 0.35, flatShading: true,
  }), SHARED_MATERIAL_ROLE.HULL));
  const lens = pickupPulseMaterial(getMaterial(`swarmdrop:lens:${hue}`, () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    color: new THREE.Color(hue).multiplyScalar(0.18), emissive: new THREE.Color(hue), emissiveIntensity: 1.8,
    metalness: 0.15, roughness: 0.22, flatShading: true,
  }), SHARED_MATERIAL_ROLE.HULL)));
  const body = new THREE.Mesh(
    getGeometry('swarmdrop:cartridge:v1', swarmDropCartridgeGeometry),
    [shell, lens, shell, shell],
  );
  body.name = 'SwarmDropCartridge';
  body.scale.setScalar(R * 1.4);
  g.add(body);
  g.userData.kind = 'pickup';
  g.userData.interactionKind = 'pickup';
  g.userData.gem = body;
  g.userData.lensMaterial = lens;
  g.userData.pickupHalo = null;
  g.userData.pickupShape = 'swarm_drop';
  g.userData.pickupVisual = 'swarm_drop';
  g.userData.visualLanguage = 'swarm-drop';
  g.userData.pickupRole = null;
  const ph = (hashId(e && e.id) % 100) / 100 * Math.PI * 2;
  bindPickupPulse(g, body, lens, ph, { steady: 1.8, rate: 3.1, depth: 0.3, spin: 1.6 });
  return g;
}

// Cargo amber: CX-093 cargo canisters and custody pods read by their amber placard light.
const CUSTODY_POD_BEACON = CARGO_AMBER_PLACARD;

function buildPickup(e) {
  // FB-075: a volatile lot in a pickup body is still the hazard bottle — the silhouette carries
  // the warning regardless of which spawn path dropped it.
  if (e.data && (e.data.volatileClass || e.data.volatileLamp)) return buildVolatilePod(e);
  if (isPowerChargeEntity(e)) return buildPowerChargeCell(e);
  if (isSwarmRepairEntity(e)) return buildSwarmRepairCell(e);
  if (e.data && (e.data.freightCustodyPod || e.data.kind === 'cargo')) {
    const canister = buildPayload(e);
    canister.userData.kind = 'pickup';
    canister.userData.interactionKind = 'pickup';
    canister.userData.pickupKind = PICKUP_KIND.CARGO;
    canister.userData.pickupRole = PICKUP_ROLE.POD;
    canister.userData.pickupHalo = null;
    // Custody cargo canisters carry the amber placard light and breathe on their transponder.
    if (e.data.freightCustodyPod) {
      const lamp = canister.getObjectByName('PayloadTransponder');
      if (lamp && lamp.material && typeof lamp.material.clone === 'function') {
        const beacon = cloneMaterialPreservingShaderHooks(lamp.material);
        if (beacon.color) beacon.color.set(CUSTODY_POD_BEACON);
        if (beacon.emissive) beacon.emissive.set(CUSTODY_POD_BEACON);
        beacon.emissiveIntensity = 2.2;
        lamp.material = beacon;
        lamp.scale.setScalar(1.4);
        const ph = (hashId(e.id) % 100) / 100 * Math.PI * 2;
        lamp.onBeforeRender = () => {
          beacon.emissiveIntensity = canister.userData.pickupFlashReduced === true
            ? 2.2 : 2.2 * (1 + 0.45 * Math.sin(nowSec() * 3 + ph));
        };
        canister.userData.custodyBeacon = 'transponder';
      }
    }
    return canister;
  }
  if (isCreditChipEntity(e)) {
    const chip = buildCreditChip(e);
    chip.userData.pickupRole = PICKUP_ROLE.CHIP;
    return chip;
  }
  if (isSwarmDropEntity(e)) return buildSwarmDrop(e);
  const R = e.radius || 2.2;
  const scrapPickup = isScrapPickupEntity(e);
  const color = scrapPickup ? SCRAP_WARM_METAL_GLINT : commodityColor(e);
  const g = new THREE.Group();
  // GFX-16: one authored silhouette per commodity category (pickupShapes.js); scrap uses the
  // salvage chunk silhouette; modules and unknown kinds keep the octahedron.
  const shapeName = pickupShapeForCommodity(payloadCommodityId(e.data) || (scrapPickup ? 'cmdty_scrap_metal' : null));
  // inf-pod-worth + CX-093: real 3D metallic/mineral body catching key light with material glint,
  // never a near-black flat sticker flooded by uniform emissive, and zero orbiting rings.
  const worthTier = worthTierFor(e && e.data);
  const worth = worthReadFor(worthTier);
  const baseEmissive = scrapPickup
    ? 0.72
    : (worth.doubleBand ? 1.55 : 1.15);
  const matKey = scrapPickup ? 'pickup:scrap:warm-metal' : `gemmat:${color}`;
  const gem = new THREE.Mesh(
    shapeName
      ? getGeometry(`pickup:shape:${shapeName}`, () => buildPickupGeometry(shapeName))
      : getGeometry('pickup:gem', () => new THREE.OctahedronGeometry(1, 0)),
    getMaterial(matKey, () => stampSharedMaterialRole(new THREE.MeshStandardMaterial(
      scrapPickup
        ? {
          color: SCRAP_WARM_METAL_ALBEDO,
          emissive: new THREE.Color(SCRAP_WARM_METAL_GLINT),
          emissiveIntensity: baseEmissive,
          metalness: 0.92,
          roughness: 0.22,
        }
        : {
          color: new THREE.Color(color).multiplyScalar(0.55).lerp(new THREE.Color(0x6e6254), 0.3),
          emissive: new THREE.Color(color),
          emissiveIntensity: baseEmissive,
          metalness: 0.82,
          roughness: 0.24,
        },
    ), SHARED_MATERIAL_ROLE.HULL)),
  );
  gem.scale.setScalar(R);
  gem.material = pickupPulseMaterial(gem.material);
  g.add(gem);
  g.userData.pickupHalo = null;
  g.userData.kind = 'pickup'; g.userData.gem = gem;
  g.userData.pickupKind = PICKUP_KIND.SCRAP;
  g.userData.pickupShape = shapeName || 'octahedron';
  if (scrapPickup) g.userData.pickupVisual = 'scrap';
  g.userData.worthTier = worthTier;
  // FB-075: the ore role resolves to the kit's faceted block; other categories keep their own
  // kit silhouette. The stamp is the inspectable role identity, the geometry stays authored.
  g.userData.pickupRole = shapeName === 'raw_ore' ? PICKUP_ROLE.ORE
    : (pickupRoleForEntity(e) || null);
  const ph = (hashId(e.id) % 100) / 100 * Math.PI * 2;
  bindPickupPulse(g, gem, gem.material, ph, { steady: baseEmissive * worth.glintHeat, rate: 3, depth: 0.42 });
  return g;
}

// ---------------------------------------------------------------------------------------------
// PROJECTILES — bright additive tracer (cylinder along +X) + halo. Missiles get a body+cone.
// ---------------------------------------------------------------------------------------------
function buildProjectile(e) {
  const R = e.radius || 0.7;
  const wid = (e.data && e.data.weaponId) || '';
  const presentation = resolveWeaponPresentationFamily(wid, e.data || null);
  const isMissile = presentation.family === 'missile';
  // One faction -> bolt-hue rule for every presenter. Each projectile keeps its own body,
  // warhead and exhaust geometry; the hue family is the player's read of who is shooting.
  const hue = boltHueFor(e.team);
  const color = hue.core;
  const fringe = hue.sheath;
  const g = new THREE.Group();
  if (isMissile) {
    const body = new THREE.Mesh(getGeometry('proj:mbody', () => new THREE.CylinderGeometry(0.4, 0.4, 2.0, 6).rotateZ(Math.PI / 2)),
      getMaterial('proj:mmat', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
        color: 0x3a3f4a, roughness: 0.6, metalness: 0.4,
      }), SHARED_MATERIAL_ROLE.HULL)));
    body.scale.setScalar(R); g.add(body);
    body.name = 'ProjectileMissileBody';
    const tip = new THREE.Mesh(getGeometry('proj:mtip', () => new THREE.ConeGeometry(0.4, 0.8, 8).rotateZ(-Math.PI / 2)),
      getMaterial('proj:warhead', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
        color: 0x747b86, roughness: 0.46, metalness: 0.52,
      }), SHARED_MATERIAL_ROLE.HULL)));
    tip.position.x = R * 1.4; tip.scale.setScalar(R); g.add(tip);
    tip.name = 'ProjectileMissileWarhead';
    const isTorpedo = presentation.variant === 'torpedo' || wid.includes('torpedo');
    if (isTorpedo) {
      g.userData.isTorpedo = true;
      tip.material = cloneMaterialPreservingShaderHooks(tip.material);
      tip.material.emissive = new THREE.Color(0xff3300);
      tip.material.emissiveIntensity = 0.6;
      g.userData.warhead = tip;
      tip.userData.animated = true;
    } else {
      g.userData.isMissile = true;
    }
    g.userData.animated = true;
    const exhaust = boltMesh('proj:missile:exhaust',
      () => new THREE.CapsuleGeometry(0.20, 1.55, 3, 8).rotateZ(Math.PI / 2), '#fff8df', color, 'missile-exhaust', R);
    exhaust.name = 'ProjectileMissileExhaust';
    exhaust.position.x = -R * 1.55;
    tuneBoltMaterial(exhaust.material, { intensity: 5.8, core: 0.78, opacity: 0.94, flowSpeed: 9.0, noiseScale: 2.8 });
    g.add(exhaust);
    const exhaustSheath = boltMesh('proj:missile:sheath',
      () => new THREE.CapsuleGeometry(0.38, 2.05, 3, 8).rotateZ(Math.PI / 2), color, fringe, 'missile-sheath', R);
    exhaustSheath.name = 'ProjectileMissileExhaustSheath';
    exhaustSheath.position.x = -R * 1.8;
    tuneBoltMaterial(exhaustSheath.material, { intensity: 2.2, core: 0.16, opacity: 0.30, flowSpeed: 7.0, noiseScale: 2.1 });
    exhaustSheath.renderOrder = 20;
    exhaust.renderOrder = 21;
    g.add(exhaustSheath);
  } else {
    // Energy / tracer families are drawn by the weapon presenter (stretched card + ribbon).
    // A 3D cylinder here is the 1999–2008 laser the chase camera collapses to a tube.
    g.name = 'ProjectileEnergyLocator';
    g.userData.weaponPresenter = 'energy-card';
    g.userData.variant = presentation.variant;
  }
  g.userData.kind = 'projectile';
  return g;
}

// Per-variant uniform tuning applied once when a variant's material is first cached. Because
// boltMaterial is keyed by `bolt:<color>:<variant>`, each team×variant pair owns its own material
// instance, so tuning siege differently from pulse is safe — they never share a material instance.
// (They do share a GPU program — three.js keys programs by shader source — so this stays cheap.)
function tuneBoltMaterial(material, opts) {
  if (!material || !material.uniforms) return;
  const u = material.uniforms;
  if (u.uIntensity && Number.isFinite(opts.intensity)) u.uIntensity.value = opts.intensity;
  if (u.uOpacity && Number.isFinite(opts.opacity)) u.uOpacity.value = opts.opacity;
  if (u.uCore && Number.isFinite(opts.core)) u.uCore.value = opts.core;
  if (u.uFresnelPower && Number.isFinite(opts.fresnelPower)) u.uFresnelPower.value = opts.fresnelPower;
  if (u.uNoiseScale && Number.isFinite(opts.noiseScale)) u.uNoiseScale.value = opts.noiseScale;
  if (u.uFlowSpeed && Number.isFinite(opts.flowSpeed)) u.uFlowSpeed.value = opts.flowSpeed;
}

// ---------------------------------------------------------------------------------------------
// DRONE / WRECK / fallback
// ---------------------------------------------------------------------------------------------
// PQ-193.05 — flying drones and generic wrecks publish packaged hardware when the GLB is
// already on disk. Hidden procedural children stay for headless identity tests; live play
// never unhides them. Mines and mass seeds have no dedicated package (commission-last).
const RELEASE_PART_ROOT = 'assets/ships/release/parts/';
const DRONE_PACKAGED_FILE = 'places/place_mining_drone.glb';
// Only hidden admission subjects may fill the reserve. A late, live kill must
// never pay to duplicate its graph for a future collision.
const breakAdmissionSpecs = new WeakSet();

function packagedPartUrl(relativeFile) {
  return `${RELEASE_PART_ROOT}${String(relativeFile || '').replace(/^[\\/]+/, '')}`;
}

// A dead ship is drawn at the length it flew at (a composed hull is 1.72 radii long), so it never
// swells as it dies. That holds for one killed whole, for a half at the size it had on the ship, and for
// the heavy piece of a ship with no halves of its own, whatever smaller body the solver gave the piece.
const FLOWN_HALF_LENGTH = 0.86;
function wreckFitRadius(entity) {
  const data = entity && entity.data;
  const flown = Number(data && data.fractureVictimRadius);
  const half = flown > 0 && builtHalfForEntity(entity);
  if (half) return flown * FLOWN_HALF_LENGTH * half.share;
  const radius = entity && entity.radius;
  const whole = !data ? 0 : data.fracturePiece === 'remainder' ? flown
    : data.killedAt != null && !data.fracturePiece ? radius : 0;
  return whole > 0 && hulkPackagedFileForEntity(entity) ? whole * FLOWN_HALF_LENGTH : radius;
}

// A kill wreck is the ship you killed, not generic debris (CV-SO): the marker carries the
// same visual-identity fields the victim's own admission read, so this resolves through the
// same wholeship selector — hostile-family, silhouette, and faction-kit files included.
// Files without a packaged-live pilot resolve null inside the selector and fall back to the
// aftermath piece below.
/**
 * The intact body a fracture piece came off, resolved from the victim's own
 * visual identity (data.fractureVisual) through the same wholeship selector a
 * live ship uses — never from the shared ship def, which several unlike
 * bodies draw. A piece naming one authored part (partId) has no whole body.
 */
export function fractureBodyFileForEntity(e) {
  const data = e && e.data;
  if (!data || (data.fracturePiece !== 'seam' && data.fracturePiece !== 'remainder')) return null;
  const visual = data.fractureVisual;
  if (!visual || typeof visual !== 'object' || visual.partId) return null;
  return wholeHulkVisualForEntity(
    { type: 'wreck', data: { hulkVisual: visual, hulkFactionId: visual.factionId ?? null } },
    wholeShipVisualForEntity)?.file || null;
}

/** The sawn half this piece is, when the ship it came off was built with a cut. */
function builtHalfForEntity(e) {
  return e?.data?.fracturePiece ? hullHalfFor(fractureBodyFileForEntity(e), e.data) : null;
}

function hulkPackagedFileForEntity(e) {
  if (ironKrakenWreckProfileFor(e)) return null;
  const half = builtHalfForEntity(e);
  if (half) return half.file;
  const data = e && e.data;
  const split = data && data.fracturePiece === 'remainder' && !data.hulkVisual && !data.hulkOfDefId
    && data.fractureVisual && !data.fractureVisual.partId ? data.fractureVisual : null;
  // A piece drawn before its wreck marker is stamped still knows which ship it came off.
  if (split) return fractureBodyFileForEntity(e);
  return wholeHulkVisualForEntity(e, wholeShipVisualForEntity)?.file || null;
}

// Mission evidence has a persistent semantic identity. Runtime entity IDs are reallocated
// on Continue and must never choose which physical source the player is investigating.

export function wreckPackagedFile(e) {
  if (ironKrakenWreckProfileFor(e)) return null;
  const evidence = lastShiftPackagedFile(e);
  if (evidence) return evidence;
  if (isOrchardFrame(e)) return ORCHARD_FRAME_FILE;
  if (isCeresWorkfleetPlace(e)) return ceresWorkfleetPlaceFile(e);
  if (isCeresShipbreakSection(e)) return CERES_SHIPBREAK_FILES[e.data.placeId];
  // Row 448: a torn capital plate names its authored part (fractureVisual.partId) — it must
  // draw as the armor slab it is, not a hash-picked aftermath piece. Whitelisted part ids only.
  const partId = e && e.data && e.data.fractureVisual && e.data.fractureVisual.partId;
  if (partId && Object.hasOwn(WRECK_PART_FILES, partId)) return WRECK_PART_FILES[partId];
  const hulkFile = hulkPackagedFileForEntity(e);
  if (hulkFile) return hulkFile;
  const identity = interactionProfileForEntity(e);
  const data = e && e.data || {};
  if (identity.hazardous) return 'places/place_aftermath_aft_engine_section.glb';
  if (data.wreckClass === 'military' || data.parentType === 'military') {
    return 'places/place_aftermath_wreck_corvette_turret.glb';
  }
  return WRECK_PACKAGED_FILES[hashId(e && e.id) % WRECK_PACKAGED_FILES.length];
}

/**
 * PQ-210.00 — hidden exemplar specs covering every packaged body a mid-round kill can land.
 * wreckPackagedFile picks across WRECK_PACKAGED_FILES by hashId(id), so the exemplar ids scan
 * the prefix until every residue class is represented; the hazardous identity resolves to index
 * 0 of the same table, and the military class resolves to the corvette turret explicitly. These
 * are admission subjects only — never registered as entities.
 */
export function wreckVisualExemplarSpecs(idPrefix = 'survival-roster-prewarm:wreck:') {
  const prefix = String(idPrefix || 'survival-roster-prewarm:wreck:');
  const specs = [];
  const covered = new Set();
  for (let i = 0; covered.size < WRECK_PACKAGED_FILES.length && i < 64; i += 1) {
    const id = `${prefix}${i}`;
    const variant = hashId(id) % WRECK_PACKAGED_FILES.length;
    if (covered.has(variant)) continue;
    covered.add(variant);
    specs.push({
      id,
      type: 'wreck',
      pos: { x: 0, y: 0, z: 0 },
      radius: 12,
      alive: true,
      data: { wreckClass: 'battlefield', parentType: 'ship' },
    });
  }
  specs.push({
    id: `${prefix}military`,
    type: 'wreck',
    pos: { x: 0, y: 0, z: 0 },
    radius: 14,
    alive: true,
    data: { wreckClass: 'military', parentType: 'military' },
  });
  // A kill on a reactor-hulled ship mints an unstable_reactor_wreck — the glowing core is a
  // separate emissive material family the plain battlefield/military exemplars never build,
  // so its first draw linked inside the round (the +19.9 s Group:wreck draw-time link).
  specs.push({
    id: `${prefix}reactor`,
    type: 'wreck',
    pos: { x: 0, y: 0, z: 0 },
    radius: 14,
    alive: true,
    data: { wreckClass: 'battlefield', parentType: 'reactor' },
  });
  for (const spec of specs) breakAdmissionSpecs.add(spec);
  return specs;
}

/**
 * One wreck exemplar per roster ship, carrying the same visual-identity surface the kill
 * marker stamps (hulkVisual + hulkFactionId). The dead-hulk attach decodes the victim's file
 * under the 'place' slot — a second blueprint the live hull's 'hull' decode never produces —
 * so without these the first mid-round kill decodes, instantiates and links the hulk inside
 * the fight. Admission subjects only — never registered with the sim.
 */
export function hulkExemplarSpecsForShips(shipSpecs, idPrefix = 'crucible-warm:hulk:') {
  const prefix = String(idPrefix || 'crucible-warm:hulk:');
  const specs = [];
  const coveredFiles = new Set();
  for (const ship of shipSpecs || []) {
    const data = ship && ship.data || {};
    const visual = {};
    let any = false;
    for (const field of ['defId', 'lootTableId', 'silhouette', 'assetRef', 'trafficRole']) {
      if (data[field]) { visual[field] = data[field]; any = true; }
    }
    if (!any) continue;
    const spec = {
      id: `${prefix}${ship.id || specs.length}`,
      type: 'wreck',
      pos: { x: 0, y: 0, z: 0 },
      radius: Number.isFinite(ship.radius) ? ship.radius : 10,
      alive: true,
      data: {
        wreckClass: 'battlefield',
        parentType: 'ship',
        hulkOfDefId: data.defId || null,
        hulkVisual: visual,
        hulkFactionId: ship.factionId || null,
      },
    };
    // Several roster ships resolve the same hulk file (wasp_swarmer/choir_zealot both draw
    // ashline_dart) — one exemplar per resolved file, not per ship, or the warm decodes and
    // instantiates the same blueprint half a dozen times. The static character has its own
    // shared geometry/palette key and must not alias its stat-only Bastion backing file.
    const file = ironKrakenWreckProfileFor(spec) ? 'character:iron-kraken-static-wreck' : hulkPackagedFileForEntity(spec);
    if (file && !coveredFiles.has(file)) {
      coveredFiles.add(file);
      specs.push(spec);
      // One hard throw needs both halves in the same picture.
      if (HULL_HALVES[file]) {
        for (const piece of ['seam', 'remainder']) {
          specs.push({ ...spec, id: `${spec.id}:${piece}`, data: {
            ...spec.data, fracturePiece: piece, fractureSeamId: 'light_forward_canopy',
            fractureVisual: { ...visual, factionId: ship.factionId || null }, fractureVictimRadius: spec.radius,
          } });
        }
      }
    }
    // Two enemies sharing a hull can have different fracture tables. Dedup
    // each child by its own authored file, independently of the intact hull.
    if (data.lootTableId === 'dreadnought_boss' || data.capitalBodyId) {
      for (const [partId, partFile] of Object.entries(WRECK_PART_FILES)) {
        // The ordinary wreck roster already covers the other capital pieces.
        if (WRECK_PACKAGED_FILES.includes(partFile) || coveredFiles.has(partFile)) continue;
        coveredFiles.add(partFile);
        specs.push({ ...spec, id: `${spec.id}:${partId}`, data: {
          wreckClass: 'battlefield', parentType: 'ship', fractureVisual: { partId },
        } });
      }
    }
  }
  for (const spec of specs) breakAdmissionSpecs.add(spec);
  return specs;
}

/**
 * PQ-210.00 — one real buildAsteroid root per canonical type. Sector field records promote into
 * entities by approach, so the first rock of a type the ruleset can spawn must not compose its
 * leaf/detail materials inside the round. Variant detail layouts are id-seeded, but every
 * material is shared-cache — one exemplar per type covers all variants' programs.
 */
export function asteroidVisualExemplarSpecs(idPrefix = 'survival-roster-prewarm:asteroid:') {
  const prefix = String(idPrefix || 'survival-roster-prewarm:asteroid:');
  const specs = Object.keys(AST_TYPE).map((typeId) => ({
    id: `${prefix}${typeId}`,
    type: 'asteroid',
    pos: { x: 0, y: 0, z: 0 },
    radius: 12,
    alive: true,
    data: { typeId },
  }));
  // A tinted common rock takes the flat tint + noise branch instead of the packed common
  // surface, so its program is not the untinted exemplar's. Warm one representative tint;
  // the colour value is a uniform and every tint shares the same program.
  specs.push({
    id: `${prefix}ast_common_rock:tinted`,
    type: 'asteroid',
    pos: { x: 0, y: 0, z: 0 },
    radius: 12,
    alive: true,
    data: { typeId: 'ast_common_rock', tint: '#ffffff' },
  });
  return specs;
}

/**
 * The Swarm arena's pebble ammunition: authored-geology pebbles carrying `swarmArenaDebris`, which
 * select the hot-slag triplanar rock variant. They spawn with the round, so no entity census can see
 * them at load; the opening place-prop warm builds one specimen per pebble body through the
 * production build function so the rock program links behind the loading veil, never in round one. The data is the live
 * recipe's own (the spawn stamps exactly it), so the material key is the live key.
 */
export function swarmPebbleExemplarSpecs(idPrefix = 'survival-roster-prewarm:swarm-pebble:') {
  const prefix = String(idPrefix || 'survival-roster-prewarm:swarm-pebble:');
  const radius = ROCK_SIZE_CLASSES.pebble.radius;
  const specs = [];
  for (const recipe of foundryGeologyRecipes()) {
    const data = recipe && recipe.data;
    if (!data || data.swarmArenaDebris !== true || !/_pebble$/i.test(String(data.placeId || ''))) continue;
    specs.push({
      id: `${prefix}${data.placeId}`,
      type: 'asteroid',
      pos: { x: 0, y: 0, z: 0 },
      radius,
      alive: true,
      data: { ...data, placeTargetRadius: radius },
    });
  }
  return specs;
}

/**
 * The shared leaf pair (displaced geometry + surface material) for one asteroid type and
 * displacement variant — the exact cached objects buildAsteroid hands to the live leaf mesh.
 * The pool warm binds these so a pre-created chunk is byte-identical to what real rocks
 * register with. A tint is a different material key and a different map set for common rock,
 * so untinted does not cover a tinted sector rock; buildAsteroidLeafWarmGroup mounts one.
 */
export function asteroidLeafResources(typeId, variantIdx) {
  const canonical = canonicalAstTypeId(typeId);
  const def = AST_TYPE[canonical] || AST_TYPE.ast_common_rock;
  const variant = Math.abs(variantIdx | 0) % 5;
  return {
    typeId: canonical,
    variant,
    geometry: astDisplacedGeometry(canonical, def, variant),
    material: astMaterial(canonical, def, null, variant),
  };
}

/**
 * Every keyed (geometry, material) pair the instance pool can ever create beyond the
 * common-rock variant buckets: non-common bodies per displacement variant, optic cell
 * skins, and the stamped detail children (ore veins, crystal shards, prism inclusions —
 * never the translucent gas hull, which the pool's transparent gate excludes anyway).
 * `key` is the census logical key asteroidPoolCensusKeys counts against.
 */
export function asteroidPoolWarmResources() {
  const resources = [];
  for (const typeId of Object.keys(AST_TYPE)) {
    if (typeId === 'ast_common_rock') continue;
    const def = AST_TYPE[typeId];
    for (let variant = 0; variant < 5; variant++) {
      const res = asteroidLeafResources(typeId, variant);
      resources.push({
        key: `b:${typeId}:${variant}`,
        geometry: res.geometry,
        material: res.material,
        castShadow: true,
        receiveShadow: true,
      });
    }
    if (def.variant === 'crystal') {
      resources.push({
        key: 'd:shard',
        geometry: getGeometry('ast:shard', () => new THREE.OctahedronGeometry(0.18, 0)),
        material: buildCrystalShardMaterial('ast:crystal_shard', 0x864cf4, 0x6226d6, 0.58, 0.12),
        castShadow: false,
        receiveShadow: false,
      });
    } else if (def.variant === 'exotic') {
      resources.push({
        key: 'd:exotic_shard',
        geometry: getGeometry('ast:shard', () => new THREE.OctahedronGeometry(0.18, 0)),
        material: buildCrystalShardMaterial('ast:exotic_shard', 0xd82e86, 0xa41c60, 0.62, 0.25),
        castShadow: false,
        receiveShadow: false,
      });
    }
  }
  for (const res of opticCellPoolResources((variant) => {
    const common = AST_TYPE.ast_common_rock;
    return astDisplacedGeometry('ast_common_rock', common, variant);
  })) {
    resources.push(res);
  }
  return resources;
}

/**
 * The logical pool keys one asteroid record contributes — body bucket key plus one entry
 * per detail record (veins, shards, inclusions), so a field census can size each keyed
 * chunk to its real record count. Untinted common rocks contribute nothing: the variant
 * census already sizes them.
 */
export function asteroidPoolCensusKeys(entity) {
  const data = entity && entity.data || {};
  const variant = hashId(entity && entity.id) % 5;
  const keys = [];
  const opticKind = opticCellKindOf(entity);
  if (opticKind) {
    keys.push(opticKind === 'stone' ? `o:stone:${variant}` : `o:${opticKind}`);
    if (opticKind === 'diamond' || opticKind === 'spent') {
      const facet = `o:facet:${opticKind === 'diamond' ? 'live' : 'dead'}`;
      for (let i = 0; i < 5; i++) keys.push(facet);
    }
    return keys;
  }
  const typeId = canonicalAstTypeId(data.typeId);
  if (typeId === 'ast_common_rock' && !resolveCommonRockTriplanar(data.tint, data.substance, data.material)) return keys;
  const def = AST_TYPE[typeId] || AST_TYPE.ast_common_rock;
  keys.push(`b:${typeId}:${variant}`);
  if (def.variant === 'crystal') for (let i = 0; i < 12; i++) keys.push('d:shard');
  if (def.variant === 'exotic') for (let i = 0; i < 9; i++) keys.push('d:exotic_shard');
  return keys;
}

/**
 * One leaf mesh per (canonical type, displacement variant) — 6 types × 5 variants. The exemplar
 * builds above only touch the hashId-picked variant; a rock of another variant promoted
 * mid-round draws a sibling geometry whose buffers would upload on first draw. Mounting every
 * leaf pair here lets one compile+touch pass upload them all behind the shell.
 */
export function buildAsteroidLeafWarmGroup() {
  const root = new THREE.Group();
  root.name = 'SF_AsteroidLeafPrewarm';
  for (const typeId of Object.keys(AST_TYPE)) {
    for (let variant = 0; variant < 5; variant++) {
      const res = asteroidLeafResources(typeId, variant);
      const mesh = new THREE.Mesh(res.geometry, res.material);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData.rosterPrewarmLeaf = `asteroid:${res.typeId}:${variant}`;
      root.add(mesh);
    }
    // Leaf pairs alone never mount the variant extras — crystal shards, the translucent gas
    // hull, ore veins — which are their own shared material families a mid-round rock of that
    // type draws live (the residual Asteroid_* color link at +21 s of seed 4242). One real
    // buildAsteroid root per type links them behind the shell; every extra is shared-cache, so
    // a single exemplar covers every variant of the type.
    const exemplar = buildAsteroid({
      id: `leafwarm:${typeId}`, type: 'asteroid', pos: { x: 0, y: 0, z: 0 },
      radius: 12, alive: true, data: { typeId },
    });
    if (exemplar) {
      exemplar.userData.rosterPrewarmLeaf = `asteroid:${typeId}:full`;
      root.add(exemplar);
    }
  }
  // Sector-tinted common rocks deliberately skip the pooled common surface (flat tint + noise),
  // so the untinted exemplars above do not link their program — the first tinted rock admitted
  // in flight paid an illustrated-surface link (Asteroid_652/653/654). Tint is a colour uniform,
  // not a program axis: one representative tinted exemplar covers every tint value.
  const tintedCommon = buildAsteroid({
    id: 'leafwarm:ast_common_rock:tinted', type: 'asteroid', pos: { x: 0, y: 0, z: 0 },
    radius: 12, alive: true, data: { typeId: 'ast_common_rock', tint: '#ffffff' },
  });
  if (tintedCommon) {
    tintedCommon.userData.rosterPrewarmLeaf = 'asteroid:ast_common_rock:tinted';
    root.add(tintedCommon);
  }
  return root;
}

/**
 * PQ-210.00 — the fight mints entities that are not roster hulls: the jackal doctrine drops mines,
 * deploy weapons can field vector mines, and kills drop loot pickups. One exemplar per material
 * set covers the class — the commodity gem is a single feature-identical program family across
 * colors, while credit chips and custody pods build different material sets and get their own.
 * These are admission subjects only — never registered as entities.
 */
export function combatSpawnableExemplarSpecs(idPrefix = 'survival-roster-prewarm:spawnable:') {
  const prefix = String(idPrefix || 'survival-roster-prewarm:spawnable:');
  const base = () => ({
    pos: { x: 0, y: 0, z: 0 },
    prevPos: { x: 0, y: 0, z: 0 },
    vel: { x: 0, y: 0, z: 0 },
    rot: 0,
    alive: true,
    flags: {},
  });
  return [
    { ...base(), id: `${prefix}mine`, type: 'mine', radius: 6, data: { kind: 'mine' } },
    { ...base(), id: `${prefix}vectormine`, type: 'vectormine', radius: 1.6, data: { kind: 'vector_mine' } },
    { ...base(), id: `${prefix}pickup:gem`, type: 'pickup', radius: 2.2, data: { kind: 'commodity' } },
    { ...base(), id: `${prefix}pickup:scrap`, type: 'pickup', radius: 2.2, data: { kind: 'scrap', commodityId: 'cmdty_scrap_metal' } },
    { ...base(), id: `${prefix}pickup:credit`, type: 'pickup', radius: 2.2, data: { kind: 'credit_chip' } },
    { ...base(), id: `${prefix}pickup:repair`, type: 'pickup', radius: 5, data: { kind: 'repair_canister', repairCanister: true } },
    { ...base(), id: `${prefix}pickup:power`, type: 'pickup', radius: 2.6, data: { kind: 'power_charge', powerCharge: true } },
    { ...base(), id: `${prefix}pickup:pod`, type: 'pickup', radius: 3, data: { freightCustodyPod: true } },
    // POI/lane beacons clone their lens material per entity — without an exemplar the clone's
    // program family is novel the first time a beacon mounts inside a live round.
    { ...base(), id: `${prefix}beacon`, type: 'beacon', radius: 10, data: {} },
    { ...base(), id: `${prefix}beacon:dead`, type: 'beacon', radius: 10, data: { laneBeaconDead: true } },
    ...['gravity_beacon', 'repulsor_pylon', 'tesla_pair', 'kinetic_turret'].map(deviceId => ({
      ...base(), id: `${prefix}fortify:${deviceId}`, type: 'beacon', radius: 12,
      hull: 140, hullMax: 140, data: { swarmFortify: { deviceId } },
    })),
    // Scripted-intro species the entity-driven cook never sees: the rescue cast's scout is a
    // drone, the grab pod a payload, the run beacon a rescueExit beacon — each mounts the same
    // procedural + packaged-body families a live spawn draws. The data flags are exactly the
    // ones packagedPropSpec reads, so these exemplars carry the live requestAuthoredUpgrade
    // hook and admit their authored body through the production lane.
    { ...base(), id: `${prefix}beacon:rescue`, type: 'beacon', radius: 60,
      data: { rescueExit: true } },
    { ...base(), id: `${prefix}drone`, type: 'drone', radius: 8, team: 1,
      factionId: 'faction_scn', data: {} },
    { ...base(), id: `${prefix}payload`, type: 'payload', radius: 8, data: {} },
    { ...base(), id: `${prefix}payload:charge_cell`, type: 'payload', radius: 3,
      data: { payloadType: 'charge_cell', chargeCell: { version: 1, charge: 50, collectAfter: 0, createdTick: 0 } } },
    { ...base(), id: `${prefix}payload:rescue`, type: 'payload', radius: 8,
      data: { tetherPayload: true, distressBeacon: true, rescuePriority: true } },
    // Lane traffic haulers bypass the authored path entirely (`case 'freighter'` builds the
    // procedural mule directly — cockpit-glass clearcoat, tinted hull, glow trims). A hauler
    // that mounts on the residency-hold release otherwise links that whole family in-flight.
    // Every seeded layout variant builds the same mule, so one exemplar warms the family.
    { ...base(), id: `${prefix}freighter:0`, type: 'freighter', radius: 12,
      data: { laneVariant: 0 } },
    // Brood kills mint physical ammunition after the wave is already moving. Warm the real
    // authored remain recipe (not a lookalike material) so its shell/glow/glass programs are
    // already linked when the first corpse becomes a throwable body.
    ...SWARM_BROOD_FAMILIES.concat(SWARM_BROOD_LATE_FAMILIES)
      .filter((family) => family && family.remains && typeof family.remains.kind === 'string')
      .map((family) => ({
        ...base(), id: `${prefix}brood-remain:${family.id}`, type: 'payload',
        radius: Math.max(1, Number(family.remains.radius) || family.radius || 3),
        data: {
          payloadType: 'brood_remains',
          broodRemain: { kind: family.remains.kind, familyId: family.id },
        },
      })),
  ];
}

function isLod0Primitive(primitive) {
  const lod = primitive && primitive.tags && primitive.tags.lod;
  if (lod && String(lod).toLowerCase() !== 'lod0') return false;
  const name = String(primitive && primitive.name || '');
  if (/LOD[12][_-]/i.test(name)) return false;
  return true;
}

export function instantiatePackagedPrimitives(record, parent, options = {}) {
  const it = instantiatePackagedPrimitivesSteps(record, parent, options);
  for (;;) { const step = it.next(); if (step.done) return step.value; }
}

// Stepped twin of the flat-primitive mint above: a hulk record's hundreds of
// primitives pace at strides inside a commit leg instead of minting atomically.
// Warmth passes set includeAllLods: a dedicated lod1/lod2 file's primitives carry
// the non-lod0 tag themselves, and filtering them would warm an empty holder.
// The flat-primitive mount replays the same decoded package the instance route
// exposes, so the boundary stamp belongs here too: the opening census's
// productionBoundary walk finds `spacefaceRenderPackage` on descendants (D157) —
// it runs first so a suspended walk still leaves the provenance visible to any
// intervening census.
export function* instantiatePackagedPrimitivesSteps(record, parent, options = {}, tmp = new THREE.Matrix4()) {
  const includeAllLods = options && options.includeAllLods === true;
  if (parent && record?.renderPackage?.packageBounds) {
    parent.userData.packageBounds = record.renderPackage.packageBounds;
    parent.userData.tierBounds = includeAllLods ? null : record.renderPackage.tierBounds;
  }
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
    const materialized = yield* materializeFlightStaticPackagePrimitivesSteps(record, parent, {
      includeAllLods,
    });
    if (materialized) return;
  }
  const primitives = (record && record.primitives) || [];
  // Same-material opaque leaves collapse into one mesh (shared cached geometry per record):
  // a hulk fragment is ~50 leaves over ~12 materials. The flat route bakes every transform
  // and binds no pivots, so nothing addresses a leaf by name.
  const mergeable = includeAllLods ? null : new Map();
  const sourceGeometries = primitives.map((primitive) => primitive && primitive.geometry).filter(Boolean);
  const detachedSource = sourceGeometries.some(isPackageGeometryDetached);
  const releaseSourceCpu = retainPackageGeometryCpu(sourceGeometries);
  try {
    for (let i = 0; i < primitives.length; i++) {
      if (i > 0 && (i % 128) === 0) yield;
      const primitive = primitives[i];
      if (!primitive || !primitive.geometry || !primitive.material) continue;
      if (!includeAllLods && !isLod0Primitive(primitive)) continue;
      if (primitive.matrix && primitive.matrix.isMatrix4) tmp.copy(primitive.matrix);
      else if (Array.isArray(primitive.matrix) && primitive.matrix.length === 16) tmp.fromArray(primitive.matrix);
      else tmp.identity();
      // A mirrored leaf relies on three flipping the front face from the mesh matrix; baked vertices would not.
      // A detached source has no CPU arrays to bake: keep the leaf on its shared geometry so the
      // residency restore path refills it before any draw.
      if (mergeable && !detachedSource && tmp.determinant() > 0 && isMergeablePackagedPrimitive(primitive)) {
        let list = mergeable.get(primitive.material);
        if (!list) { list = []; mergeable.set(primitive.material, list); }
        list.push({ primitive, matrix: tmp.clone() });
        continue;
      }
      const mesh = new THREE.Mesh(primitive.geometry, primitive.material);
      mesh.name = primitive.name || 'PackagedPrimitive';
      mesh.applyMatrix4(tmp);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      parent.add(mesh);
    }
    if (!mergeable) return;
    for (const [material, list] of mergeable) {
      yield;
      const merged = list.length > 1 && !detachedSource ? mergedPackagedGeometry(record, material, list) : null;
      if (merged) {
        const mesh = new THREE.Mesh(merged, material);
        mesh.name = `${list[0].primitive.name || 'PackagedPrimitive'}+${list.length}`;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        parent.add(mesh);
        continue;
      }
      for (const { primitive, matrix } of list) {
        const mesh = new THREE.Mesh(primitive.geometry, primitive.material);
        mesh.name = primitive.name || 'PackagedPrimitive';
        mesh.applyMatrix4(matrix);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        parent.add(mesh);
      }
    }
  } finally {
    releaseSourceCpu();
  }
}

function isMergeablePackagedPrimitive(primitive) {
  const material = primitive.material, geometry = primitive.geometry;
  if (Array.isArray(material) || !geometry.isBufferGeometry || !geometry.getAttribute('position')) return false;
  if (material.transparent === true || material.depthWrite === false || material.blending !== THREE.NormalBlending
      || (material.transmission || 0) > 0) return false;
  if (geometry.groups.length > 0 || geometry.drawRange.start !== 0 || geometry.drawRange.count !== Infinity) return false;
  if (geometry.getAttribute('skinIndex') || (geometry.morphAttributes && geometry.morphAttributes.position)) return false;
  if (/collision/i.test(String(primitive.name || ''))) return false;
  return true;
}

// Cached per decoded record + material so every wreck of one file shares a single GPU upload.
// A bounded LRU really disposes the oldest; a disposed entry still drawn just re-uploads.
const _packagedMergeCache = new WeakMap();
const _packagedMergeLru = [];
const PACKAGED_MERGE_LRU_MAX = 96;

function mergedPackagedGeometry(record, material, list) {
  if (!record || typeof record !== 'object') return null;
  let byMaterial = _packagedMergeCache.get(record);
  if (!byMaterial) { byMaterial = new Map(); _packagedMergeCache.set(record, byMaterial); }
  const sig = `${list.length}:${list.map((item) => item.primitive.name).join('|')}`;
  let entry = byMaterial.get(material);
  if (entry && entry.sig === sig) return entry.geometry;
  const geometry = mergePackagedLeafGeometries(list);
  if (!geometry) return null;
  geometry.userData = { ...(geometry.userData || {}), spacefaceSharedAsset: true };
  const realDispose = geometry.dispose.bind(geometry);
  geometry.dispose = () => {};
  entry = { sig, geometry, realDispose };
  byMaterial.set(material, entry);
  _packagedMergeLru.push(entry);
  if (_packagedMergeLru.length > PACKAGED_MERGE_LRU_MAX) {
    const old = _packagedMergeLru.shift();
    try { old.realDispose(); } catch (_) { /* best effort */ }
  }
  return geometry;
}

const _mergeV = new THREE.Vector3();
const _mergeN = new THREE.Vector3();
const _mergeNormalMatrix = new THREE.Matrix3();

// Bakes each leaf's matrix into float vertex data. Reads through getX() so quantized
// (normalized Int16/Int8) glTF attributes decode instead of clamping.
function mergePackagedLeafGeometries(list) {
  const first = list[0].primitive.geometry;
  const names = Object.keys(first.attributes).sort();
  const indexed = !!first.index;
  let vertexTotal = 0, indexTotal = 0;
  for (const { primitive } of list) {
    const g = primitive.geometry;
    const other = Object.keys(g.attributes).sort();
    if (other.length !== names.length || other.some((n, i) => n !== names[i]) || !!g.index !== indexed) return null;
    for (const n of names) {
      const a = g.attributes[n];
      if (a.isInterleavedBufferAttribute === true || a.itemSize !== first.attributes[n].itemSize) return null;
    }
    vertexTotal += g.attributes.position.count;
    if (indexed) indexTotal += g.index.count;
  }
  if (vertexTotal > 4000000) return null;
  const out = {};
  for (const n of names) out[n] = new Float32Array(vertexTotal * first.attributes[n].itemSize);
  const index = indexed ? new Uint32Array(indexTotal) : null;
  let vOffset = 0, iOffset = 0;
  for (const { primitive, matrix } of list) {
    const g = primitive.geometry;
    const count = g.attributes.position.count;
    _mergeNormalMatrix.getNormalMatrix(matrix);
    for (const n of names) {
      const a = g.attributes[n], size = a.itemSize, dst = out[n];
      for (let v = 0; v < count; v++) {
        const o = (vOffset + v) * size;
        if (n === 'position') {
          _mergeV.set(a.getX(v), a.getY(v), a.getZ(v)).applyMatrix4(matrix);
          dst[o] = _mergeV.x; dst[o + 1] = _mergeV.y; dst[o + 2] = _mergeV.z;
        } else if (n === 'normal') {
          _mergeN.set(a.getX(v), a.getY(v), a.getZ(v)).applyMatrix3(_mergeNormalMatrix).normalize();
          dst[o] = _mergeN.x; dst[o + 1] = _mergeN.y; dst[o + 2] = _mergeN.z;
        } else if (n === 'tangent' && size === 4) {
          _mergeN.set(a.getX(v), a.getY(v), a.getZ(v)).transformDirection(matrix);
          dst[o] = _mergeN.x; dst[o + 1] = _mergeN.y; dst[o + 2] = _mergeN.z; dst[o + 3] = a.getW(v);
        } else {
          for (let c = 0; c < size; c++) dst[o + c] = c === 0 ? a.getX(v) : c === 1 ? a.getY(v) : c === 2 ? a.getZ(v) : a.getW(v);
        }
      }
    }
    if (indexed) {
      const src = g.index;
      for (let k = 0; k < src.count; k++) index[iOffset + k] = src.getX(k) + vOffset;
      iOffset += src.count;
    }
    vOffset += count;
  }
  const merged = new THREE.BufferGeometry();
  for (const n of names) merged.setAttribute(n, new THREE.BufferAttribute(out[n], first.attributes[n].itemSize));
  if (index) merged.setIndex(new THREE.BufferAttribute(index, 1));
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

export function fitPackagedGroup(group, targetRadius) {
  if (!group) return;
  group.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(group);
  if (box.isEmpty()) return;
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const envelope = Math.max(size.x, size.y, size.z, 1e-6);
  const radius = Number(targetRadius);
  const fitScale = Number.isFinite(radius) && radius > 0 ? (radius * 2) / envelope : 1;
  group.scale.setScalar(fitScale);
  // The recenter composes with the scale: a child at authored point v lands at
  // position + s·v, so the measured center reaches origin only at position = -s·c.
  group.position.set(-center.x * fitScale, -center.y * fitScale, -center.z * fitScale);
}

// Stepped twin: the forced compose yields at strides and the bounds union walks
// Box3.expandByObject(object, precise=false) iteratively — same pre-order DFS,
// same object-else-geometry box per node — so a hulk-scale subtree paces inside
// a commit leg instead of paying two whole-subtree walks atomically.
export function* fitPackagedGroupSteps(group, targetRadius) {
  if (!group) return;
  yield* updateMatrixWorldSteps(group, true);
  const box = new THREE.Box3();
  const scratch = new THREE.Box3();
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
        scratch.copy(node.boundingBox);
      } else {
        if (geometry.boundingBox === null) geometry.computeBoundingBox();
        scratch.copy(geometry.boundingBox);
      }
      scratch.applyMatrix4(node.matrixWorld);
      box.union(scratch);
    }
    const children = node.children;
    for (let i = children.length - 1; i >= 0; i -= 1) stack.push(children[i]);
  }
  if (box.isEmpty()) return;
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const envelope = Math.max(size.x, size.y, size.z, 1e-6);
  const radius = Number(targetRadius);
  const fitScale = Number.isFinite(radius) && radius > 0 ? (radius * 2) / envelope : 1;
  group.scale.setScalar(fitScale);
  group.position.set(-center.x * fitScale, -center.y * fitScale, -center.z * fitScale);
}

function hideProceduralChildren(root) {
  for (const child of root.children) {
    // An earlier admitted packaged body stays mounted across re-admissions — only the
    // procedural substrate layers toggle.
    if (child.userData && child.userData.packagedAuthoredBody === true) continue;
    child.visible = false;
    child.userData = child.userData || {};
    child.userData.authoredReadableFallbackLayer = true;
  }
}

/**
 * Terminal failure of an OPTIONAL packaged body (wreck / drone — never a required-authored hull):
 * bring the hidden procedural children back as the same-semantic fallback instead of leaving the
 * entity permanently invisible. Verdicts still inside the bounded retry budget stay 'unavailable'
 * so the renderer's retryFailedAuthoredAdmission poll can re-arm the admission — the flag that
 * poll reads (`authoredReadableFallbackRetained`) is only set once the fallback is truly on
 * screen, which is also what keeps a late retry from popping a second identity over it.
 */
function restorePackagedBodyFallback(root, reason) {
  const data = root.userData;
  const attempts = data.authoredAdmissionRetryCount || 0;
  if (authoredAdmissionRetriableStatus(data.authoredAssetState)
      && attempts < AUTHORED_ADMISSION_RETRY_MAX) {
    return false;
  }
  for (const child of root.children) {
    if (child.userData && child.userData.authoredReadableFallbackLayer === true) {
      child.visible = true;
    }
  }
  data.authoredReadableFallbackRetained = true;
  data.authoredAssetState = 'same-semantic-fallback';
  data.authoredVisualRoot = 'procedural-packaged-body-fallback';
  data.authoredFallbackReason = reason;
  data.renderContract = {
    ...(data.renderContract || {}),
    assetBoundary: 'same-semantic packaged-body fallback',
    gracefulFallback: true,
  };
  return true;
}

// Dead-hulk presentation: the victim's own authored hull with every light out. Shared
// authored materials feed live ships, so each mesh gets a clone — killed emissive, a little
// darker and rougher paint that still says which ship it was. Additive sheets are pure glow
// (engine throats, nav bloom): a dead hull emits nothing, so those meshes hide outright
// instead of cloning dark.
const HULK_COLOR_SCALE = 0.75;
const HULK_ENVMAP_SCALE = 0.45;
// A thrown chunk is lit metal, not a flat silhouette: keep it rough enough to read scorched, but
// let the key and IBL catch its plates (0.92 flattened every face into the same dark tone).
const HULK_MIN_ROUGHNESS = 0.6;
// A fresh kill is still hot: the clones carry the seam-ember hue (WRECK_SEAM_EMISSIVE,
// asteroidMotionPresentation.js VEIN_EMBER family) and cool from HDR 1.8 to a faint 0.2 over six
// seconds of presentation time, then go cold. Emissive colour + intensity are uniforms — fading
// them never re-keys a program. Under reducedFlash the ember holds a steady 0.8 with no fade.
export const HULK_EMBER_COLOR = 0xff6a2a;
export const HULK_EMBER_SECONDS = 6;
export const HULK_EMBER_PEAK = 1.8;
export const HULK_EMBER_FLOOR = 0.2;
export const HULK_EMBER_REDUCED_FLASH = 0.8;

export function hulkEmberIntensityAt(ageS) {
  const age = Number(ageS);
  if (!(age > 0)) return HULK_EMBER_PEAK;
  if (age > HULK_EMBER_SECONDS) return 0;
  if (age >= HULK_EMBER_SECONDS) return HULK_EMBER_FLOOR;
  const u = age / HULK_EMBER_SECONDS;
  return HULK_EMBER_PEAK + (HULK_EMBER_FLOOR - HULK_EMBER_PEAK) * u;
}

// Each wreck owns its paint and its ember, and the crowd draw reads both from the wreck's own row: every wreck of a
// hull is one draw a surface, hot or cold. Cooling and joining a haul only change numbers on that row.
const HULK_DEAD_SOURCE = new WeakMap(); // dead clone -> the live material it was cloned from

// The body file is painted at the yard; the ship you killed wore its side's colours, its sheet's accent
// and its bands. Its wreck keeps them under the soot, whichever wreck of the kind was built first.
export function paintDeadHulk(materials, entity) {
  const data = entity?.data;
  const visual = data?.fractureVisual?.team != null ? data.fractureVisual : data?.hulkVisual;
  if (!materials) return;
  if (visual?.team == null) {
    // No side on record: back to the yard's paint, not the last ship's.
    for (const material of materials) {
      const base = material.userData.sfDeadPaint ? livePaintOf(material) : null;
      if (!base?.color) continue;
      material.color.copy(base.color).multiplyScalar(HULK_COLOR_SCALE);
      delete material.userData.sfDeadPaint;
    }
    return;
  }
  const hue = visual.hue ?? (visual.stripe ? parseInt(visual.stripe.slice(1), 16) : null);
  const palette = paletteFor({ type: 'ship', team: visual.team, radius: entity.radius,
    factionId: data.hulkFactionId ?? visual.factionId ?? null,
    data: { ...visual, swarmCharacter: hue == null ? undefined : { hue } } });
  for (const material of materials) {
    const base = livePaintOf(material);
    if (!base?.color || !material.color || material.userData.spacefaceWreckPaint) continue;
    wearLivePaint(material, base, palette).color.multiplyScalar(HULK_COLOR_SCALE);
    material.userData.sfDeadPaint = true;
  }
}

// Which live material a dead clone stands for. A hulk built through the ready-body cache (every
// hulk after the first of its kind) clones the cached blueprint's materials instead of running
// the stepped deaden pass, so its clones are traced back through that blueprint.
function livePaintOf(material) {
  if (!material) return null;
  const dead = HULK_DEAD_SOURCE.get(material);
  if (dead) return dead;
  // live body clone -> blueprint (captured) -> the captured hulk's dead clone -> its live material
  const blueprint = readyBodyMaterialSource(material);
  if (!blueprint) return null;
  const captured = readyBodyMaterialSource(blueprint) || blueprint;
  return HULK_DEAD_SOURCE.get(captured) || captured;
}

/** Cool the wreck to `simTime` (Infinity puts it out). True once it is cold for good. */
export function updateHulkEmber(ember, simTime, reducedFlash = false) {
  if (!ember || !ember.mats) return true;
  const age = (Number(simTime) || 0) - (Number(ember.killedAt) || 0);
  // reducedFlash: hold one steady ember through the six-second window instead of a brightness
  // ramp, then go cold on the same clock as every other wreck (no indefinite glow).
  const intensity = reducedFlash
    ? (age >= HULK_EMBER_SECONDS ? 0 : HULK_EMBER_REDUCED_FLASH)
    : hulkEmberIntensityAt(age);
  for (const m of ember.mats) {
    if (!m) continue;
    if (m.userData?.hulkCut) coolCut(m, age, reducedFlash);
    else m.emissiveIntensity = intensity * (m.userData?.hulkEmberGain ?? 1);
  }
  return intensity === 0;
}

// Where the ship tore is the hottest thing on it: white at the break, then yellow, then ember, then dark.
const CUT_HEAT = [
  { at: 0, color: new THREE.Color(0xfff0d8), glow: 5 },
  { at: 1.2, color: new THREE.Color(0xffd98a), glow: 4 },
  { at: 3, color: new THREE.Color(0xff8a34), glow: 2.6 },
  { at: HULK_EMBER_SECONDS, color: new THREE.Color(0xc83210), glow: 0.5 },
];
function coolCut(material, age, reducedFlash) {
  const t = reducedFlash ? 2 : Math.max(0, age);
  let i = 1;
  while (i < CUT_HEAT.length - 1 && CUT_HEAT[i].at < t) i++;
  const a = CUT_HEAT[i - 1], b = CUT_HEAT[i], k = Math.min(1, (t - a.at) / (b.at - a.at));
  material.emissive.lerpColors(a.color, b.color, k);
  material.emissiveIntensity = age >= HULK_EMBER_SECONDS ? 0
    : (a.glow + (b.glow - a.glow) * k) * (reducedFlash ? 0.5 : 1);
}

// A burnt cockpit is black and still catches the light. Nothing shows through it, so the canopies of a pack
// of wrecks are drawn together like the rest of them.
function burntGlass(glass) {
  const burnt = new THREE.MeshStandardMaterial({ name: glass.name, color: 0x0b0a0c, roughness: 0.32, metalness: 0,
    envMap: glass.envMap, envMapIntensity: HULK_ENVMAP_SCALE });
  Object.assign(burnt.userData, { hulkEmberGain: 0, spacefaceWreckPaint: true });
  return burnt;
}

// Collect the subtree's meshes in one DFS, then run the per-node deaden body at slice strides —
// the clone work and the walk pace inside a commit leg instead of one atomic span at hulk scale.
export function* deadenPackagedHulkSteps(group) {
  const clones = new Map();
  if (group && typeof group.traverse === 'function') {
    const meshes = [];
    const stack = [group];
    let visited = 0;
    while (stack.length > 0) {
      const node = stack.pop();
      if ((++visited % 1024) === 0) yield;
      if (node && node.isMesh) meshes.push(node);
      const children = node && node.children;
      if (children) for (let i = children.length - 1; i >= 0; i -= 1) stack.push(children[i]);
    }
    for (let i = 0; i < meshes.length; i++) {
      const node = meshes[i];
      const mats = Array.isArray(node.material) ? node.material : [node.material];
      if (mats.every((m) => m && m.blending === THREE.AdditiveBlending)) {
        node.visible = false;
      } else {
        const dead = mats.map((m) => {
          if (!m) return m;
          let clone = clones.get(m);
          if (!clone && isGlassMaterial(m)) clones.set(m, clone = burntGlass(m));
          if (!clone) {
            clone = cloneMaterialPreservingShaderHooks(m);
            // The value floor and red rim mark a living enemy (hostileRimParams reads this live).
            clone.userData.sfHostile = false;
            // Material.clone() drops own-property shader patches — without these the dead
            // material keys a fresh program and links it at the kill moment (the +4
            // wreck_PackagedBody links). The dead state only moves uniforms, so the clone
            // should share the live hull's already-linked program.
            clone.onBeforeCompile = m.onBeforeCompile;
            clone.customProgramCacheKey = m.customProgramCacheKey;
            HULK_DEAD_SOURCE.set(clone, m);
            if (clone.color && typeof clone.color.multiplyScalar === 'function') {
              clone.color.multiplyScalar(HULK_COLOR_SCALE);
            }
            // Ember hue at zero intensity: dark now, hot later only through emissiveIntensity.
            if (clone.emissive && typeof clone.emissive.setHex === 'function') {
              clone.emissive.setHex(HULK_EMBER_COLOR);
            }
            clone.emissiveIntensity = 0;
            const heatName = String(m.name || '').toLowerCase();
            clone.userData.hulkCut = heatName.endsWith('_cut');
            // The scorched-plate + ember-seam surface rides only the per-wreck dead clone, never the
            // shared live blueprint (a flying ship draws the same authored material). Installed here,
            // before the hidden admission compile, so its program links while the picture is not shown.
            // Only its seams glow, so a surface that takes no seams (glass, rubber, markings, lamps) takes no heat.
            const seamless = clone.userData.hulkCut || (/glass|rubber|decal|marking|nav|sensor/.test(heatName)
              && !/drivecore|drive_core|reactor|engine|radiator|heat|coolant|mechanical/.test(heatName));
            const burns = !seamless && installWreckBurntPlate(clone);
            clone.userData.hulkEmberGain = burns ? 1 : 0;
            if ('envMapIntensity' in clone) {
              clone.envMapIntensity = (Number.isFinite(clone.envMapIntensity) ? clone.envMapIntensity : 1) * HULK_ENVMAP_SCALE;
            }
            if ('roughness' in clone && Number.isFinite(clone.roughness)) {
              clone.roughness = Math.max(clone.roughness, HULK_MIN_ROUGHNESS);
            }
            clone.needsUpdate = true;
            clones.set(m, clone);
          }
          return clone;
        });
        node.material = Array.isArray(node.material) ? dead : dead[0];
        node.userData.hulkDeadBody = true;
      }
      if ((i % 256) === 255) yield;
    }
    group.userData.hulkDeadBody = true;
  }
  return [...clones.values()];
}

function disposeDetachedPackagedGroup(group) {
  if (!group) return;
  const steps = disposeDetachedPackagedGroupSteps(group);
  if (!queuePacedDetachedTeardown(group, steps)) {
    for (const _ of steps) { /* synchronous fallback */ }
  }
}

function packagedBodyTemplateKey(relativeFile, entity) {
  return `${relativeFile}|${relativeFile === hulkPackagedFileForEntity(entity) ? 'dead' : 'normal'}`;
}

export function weatherWreckPaintMaterial(material) {
  if (!material || material.name !== 'Forge_ore_barge_paint' || !material.color
    || material.userData?.spacefaceWreckPaint === true) return false;
  material.userData = { ...(material.userData || {}), spacefaceWreckPaint: true };
  material.color.multiplyScalar(0.68);
  if (Number.isFinite(material.roughness)) material.roughness = Math.min(1, Math.max(material.roughness, 0.78));
  return true;
}

// A split piece with no fragment model of its own draws generic debris, which is authored with its
// lamps lit. It is still a dead ship. Only this body changes, and only in emissive strength and
// visibility, so it keeps the prewarmed template and the programs already linked for it.
function snuffSplitPieceLamps(body, privateCopy = null) {
  const snuffed = new Map();
  const snuff = (material) => {
    if (!material?.emissive || material.emissive.getHex() === 0 || !(material.emissiveIntensity > 0)) return material;
    let dark = snuffed.get(material);
    if (!dark) {
      dark = privateCopy ? privateCopy(material) : material;
      dark.emissiveIntensity = 0;
      snuffed.set(material, dark);
    }
    return dark;
  };
  body.traverse((node) => {
    if (!node.isMesh) return;
    const many = Array.isArray(node.material);
    const mats = many ? node.material : [node.material];
    if (mats.every((m) => m?.blending === THREE.AdditiveBlending)) node.visible = false;
    else node.material = many ? mats.map(snuff) : snuff(node.material);
  });
}

/** Do one small piece of work after a picture is shown, once that picture has time left for it. */
async function workAfterPicture(work) {
  do await yieldToNextPresent(); while (pacedFrameSpend() >= PACED_FRAME_BUDGET_MS);
  const from = performance.now();
  try { work(); } finally { notePacedFrameSpend(performance.now() - from); }
}

function prepareBreak(root, motionBank) {
  const wrapper = new THREE.Group();
  wrapper.add(root);
  return { wrapper, controller: bindInstanceMotion(root, motionBank) };
}

export function captureReadyWreck(cache, relativeFile, entity, packaged, record, admissionGeneration) {
  if (!cache) return false;
  return cache.capture(packagedBodyTemplateKey(relativeFile, entity), packaged, {
    record, fitRadius: wreckFitRadius(entity),
    motionBank: record.motionBank, gpuAdmitted: true, admissionGeneration,
    prepareBreak: breakAdmissionSpecs.has(entity) ? prepareBreak : null,
  });
}

function readyPackagedWreck(cache, relativeFile, entity) {
  if (!cache) return null;
  const key = packagedBodyTemplateKey(relativeFile, entity);
  const ready = cache.acquire(key, {
    prepareBreak,
    warming: breakAdmissionSpecs.has(entity),
    fitRadius: wreckFitRadius(entity),
    patchMaterial: material => {
      if (material.envMap) material.envMap = SHIP_ENV_MAP;
      if (material.userData?.hulkEmberGain != null) material.emissiveIntensity = 0;
      // Wreck paint is old paint. The ore-barge cream is authored at fresh-yard value; on a large
      // torn face under the sector key it clips to a flat near-white slab and the panel albedo's
      // seams disappear. Weather it down once per template so the cream reads as paint with its
      // panel grid, without touching the live ore-barge traffic that shares the same atlas.
      weatherWreckPaintMaterial(material);
    },
  });
  if (!ready) return null;
  paintDeadHulk(ready.materials, entity);
  applyFractureStripe(ready.materials, entity);
  const { wrapper: root, controller } = ready.prepared;
  const packaged = ready.root;
  if (entity.data?.fracturePiece && !key.endsWith('|dead')) snuffSplitPieceLamps(packaged);
  const identity = interactionProfileForEntity(entity);
  root.userData.kind = 'wreck';
  root.userData.interactionKind = identity.kind;
  root.userData.visualLanguage = identity.hazardous ? 'mechanical-reactor-hazard' : 'mechanical-wreckage';
  try {
    if (controller) {
      attachAuthoredMotionDriver(root, entity, [controller]);
      if (entity.data?.fracturePiece && !ruptureClipAlreadyFired(entity, root)) {
        controller.handleEvent?.('wreck:rupture', { pieceId: entity.id }, factoryPresentationNow() ?? 0);
        stampRuptureClipFired(entity, root);
      }
    }
    const emberMats = ready.materials.filter(material => material.userData?.hulkEmberGain != null);
    if (emberMats.length) root.userData.hulkEmber = { mats: emberMats, killedAt: Number(entity.data?.killedAt) || 0 };
    root.userData.hull = packaged;
    carryAdmittedOnceStamp(packaged, root);
    root.userData.assetId = ready.record.assetId || relativeFile;
    root.userData.authoredAssetState = 'authored';
    root.userData.authoredPackageUrl = packagedPartUrl(relativeFile);
    root.userData.authoredVisualRoot = ready.record.assetId || root.userData.authoredPackageUrl;
    root.userData.renderContract = { assetBoundary: 'admitted packaged wreck', gracefulFallback: false };
    registerOwnerRelease(root, ready.release);
    return root;
  } catch (error) {
    root.userData.detachAuthoredMotion?.(); ready.release();
    for (const material of ready.materials) material.dispose();
    throw error;
  }
}

function attachPackagedBody(root, relativeFile, entity, readyBodies = null) {
  if (!root || !relativeFile) {
    // No packaged file resolved — stamp the terminal identity so the root never sits
    // 'missing' in front of the readiness gate (same wedge class as buildFallback).
    if (root) {
      root.userData.authoredAssetState = 'unavailable';
      root.userData.authoredVisualRoot = 'none-build-failed';
    }
    return root;
  }
  const url = packagedPartUrl(relativeFile);
  // The packaged file IS the victim's own hull only when the hulk selector chose it —
  // a wreck that fell back to a generic aftermath piece must not be dead-stated.
  const deadHulk = relativeFile === hulkPackagedFileForEntity(entity);
  // The procedural children are the stand-in a stranger must not see (D192). They stay
  // in the graph, hidden, so a terminal load miss can restore them. The authored commit
  // publishes the packaged body; until then this boundary has no drawable stand-in.
  hideProceduralChildren(root);
  root.userData.authoredPendingFallbackDrawn = false;
  // The hidden substrate leaves an invisible seat for the whole admission window — the
  // void the scenario-prop path already covers with installBoundaryResolvingMarker.
  // Wreck/drone packaged bodies are authored-only while pending, so arm the same marker
  // against the commit's own fit frame: no substitute identity, detaches at commit.
  const markerFitRadius = wreckFitRadius(entity);
  installBoundaryResolvingMarker(root, entity, {
    standInFile: relativeFile,
    // Commit fits the packaged body's longest axis to 2*fitRadius via
    // fitPackagedGroupSteps — arm the same max-axis basis so the marker previews
    // the committed extent instead of the entity collider.
    standInFitLength: Number.isFinite(markerFitRadius) && markerFitRadius > 0
      ? markerFitRadius * 2 : undefined,
    // fitPackagedGroupSteps recenters the measured box onto origin on all three axes —
    // preview the same committed frame or the silhouette teleports at commit.
    standInRecenter: 'xyz',
  });
  root.userData.authoredAssetState = 'awaiting-authored-admission';
  root.userData.authoredPackageUrl = url;
  root.userData.authoredVisualRoot = 'none-pending-admission';
  root.userData.renderContract = {
    ...(root.userData.renderContract || {}),
    assetBoundary: 'packaged body pointed from visualFactory',
    gracefulFallback: false,
  };
  const start = (renderer, scene, requestOptions = {}) => {
    const state = root.userData.authoredAssetState;
    const existing = root.userData.authoredUpgradePromise;
    // An orphaned admission settles its promise while the kept boundary stays mounted —
    // honouring it would suppress the restored owner's re-admission forever.
    if (existing && !authoredReadmissionStatus(state)) {
      // A glass-visible re-request joins the in-flight packaged decode at the visible class —
      // loadAuthoredPart's deadlineJoin re-grades the shared task's remaining posts without
      // queuing a second decode.
      if (renderer && requestOptions && requestOptions.admissionVisible === true) {
        const joiner = typeof requestOptions.loadAuthoredPart === 'function'
          ? requestOptions.loadAuthoredPart
          : loadAuthoredPart;
        Promise.resolve(joiner(url, {
          renderer, slot: 'place', optional: true, admissionVisible: true,
        })).catch(() => {});
      }
      return existing;
    }
    if (existing) delete root.userData.authoredUpgradePromise;
    if (!renderer) return null;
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
    const readyGeneration = readyBodies?.generation;
    // Same admission barrier as the scenario-prop packaged path (visualOverrides.js): the group
    // is compiled and its buffers uploaded while still detached, and publication waits on the
    // opening-graph release. Attaching straight to the live root linked the packaged materials
    // inside the first bloomScene draw — a hitch at the exact kill moment — and left the
    // pending wreck drawing nothing while 'awaiting-authored-admission'.
    // Hoisted for the catch: a generator/driver throw mid-commit must still dispose the
    // detached partial group — nothing else owns it once the run aborts.
    let detachedCommitGroup = null;
    const completion = loadPart(url, {
      renderer,
      slot: 'place',
      optional: true,
      // A mounted-but-unready packaged body sits on the glass behind ambient decodes;
      // deadline class keeps any un-warmed file (drone, post-evict promote) ahead of them.
      admissionDeadline: true,
      ...requestOptions,
    }).then(async (record) => {
      if (!record || !root.parent) {
        if (!record && staleAuthoredRunVerdict(root, mintedAdmissionOptions)) {
          return { status: 'stale-verdict-superseded' };
        }
        root.userData.authoredAssetState = record ? 'orphaned-before-swap' : 'unavailable';
        if (!record) restorePackagedBodyFallback(root, 'packaged-body-load-missed');
        return { status: record ? 'orphaned-before-swap' : 'unavailable' };
      }
      const packaged = new THREE.Group();
      detachedCommitGroup = packaged;
      packaged.name = `${root.userData.kind || 'entity'}_PackagedBody`;
      packaged.userData.packagedAuthoredBody = true;
      // The publish stretch used to be one contiguous main-thread turn
      // (createInstance → fit → freeze → mount) landing wherever the microtask
      // drained — including inside the gap before a presented frame. Yield at
      // leg boundaries; the body stays admission-hidden until publish so the
      // spread changes nothing visible. The mount tail (hide → add → canonicalize
      // → shadow-policy sync) stays atomic so no presented frame sees the graft
      // with minted default shadow flags.
      let ruptureRefired = false;
      // Each resume leg below is contiguous — debit the shared paced ledger so other
      // frame slicers see its cost instead of stacking their own budget on top.
      const legNow = () => (
        typeof performance !== 'undefined' && typeof performance.now === 'function'
          ? performance.now() : Date.now()
      );
      let legStarted = legNow();
      const packagedCommitOrphaned = (releaseReason = 'packaged-body-orphaned-mid-commit') => {
        if (root.parent) return false;
        releaseBoundaryResidency(renderer, root,
          releaseReason, mintedAdmissionOptions.admissionEpoch);
        root.userData.authoredAssetState = 'orphaned-before-swap';
        // A rupture re-fired on this commit dies with the disposed subtree — restore the
        // latch so a later re-admission of the same entity fires its kick again.
        if (ruptureRefired && entity) unstampRuptureClipFired(entity, root);
        return true;
      };
      // Drives a Steps twin across its own yields — each internal slice debits the
      // shared paced ledger, and an orphan detected mid-leg aborts the walk at the
      // next stride (the commit exits through the same orphaned-before-swap path).
      const COMMIT_ORPHANED = Symbol('packaged-commit-orphaned');
      const driveLeg = async (iter) => {
        try {
          for (;;) {
            const legStep = iter.next();
            if (legStep.done) return legStep.value;
            notePacedFrameSpend(legNow() - legStarted);
            await yieldToBrowser();
            legStarted = legNow();
            if (packagedCommitOrphaned()) return COMMIT_ORPHANED;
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
        // A replacement binds only after the immutable package source has restored any CPU
        // arrays an earlier residency pass retired; the lease keeps them until the packaged
        // build finishes reading/binding them.
        packageCpuLease = await preparePackageGeometryForBinding(sourceGeometries);
      } catch (error) {
        root.userData.authoredAssetState = 'unavailable';
        restorePackagedBodyFallback(root, 'packaged-body-geometry-refill-failed');
        console.warn('[visualFactory] packaged body geometry refill failed', error);
        return { status: 'fallback-after-error' };
      }
      // Banked packages (mining drone, fracture fragments) mount through the node graph so the
      // MOTION_* pivots the motion bank drives actually exist in the scene — the flat-primitive
      // path bakes every transform into world-space meshes and leaves the rig no nodes.
      const motionControllers = [];
      try {
        const direct = isFlightStaticRenderPackageEligible(record);
        if (direct || (record.motionBank && record.renderPackage?.createInstanceSteps)) {
          const options = {
            name: `RenderPackage_PackagedBody_${record.assetId || record.url}`,
            residencyOwner: root,
            residencyRole: 'live-boundary',
          };
          const instance = direct
            ? record.renderPackage.createFlightInstance(options)
            : await driveLeg(record.renderPackage.createInstanceSteps(options));
          if (instance === COMMIT_ORPHANED) {
            disposeDetachedPackagedGroup(packaged);
            return { status: 'orphaned-before-swap' };
          }
          const packageRoot = instance?.root;
          if (packageRoot?.isObject3D) {
            packageRoot.userData.spacefaceRenderPackageDirect = true;
            packageRoot.userData.spacefacePartUrl = record.url;
            if (direct) packageRoot.userData.spacefaceFlightStaticV3 = true;
            const tagsByName = direct ? null : new Map([
              ...(record.primitives || []).map(primitive => [primitive.name, primitive.tags]),
              ...(record.markers || []).map(marker => [marker.name, marker.tags]),
            ]);
            for (const node of instance.planNodes || []) {
              // Never unhide a template's collision shell.
              if (node === packageRoot || node.visible === false) continue;
              const tags = direct ? node.userData.spacefaceTags : tagsByName.get(node.name);
              node.visible = !tags?.lod || tags.lod === 'lod0';
              if (direct && node.isMesh) {
                const materials = Array.isArray(node.material) ? node.material : [node.material];
                node.castShadow = materials.some(m => m && !m.transparent && m.depthWrite !== false);
                node.receiveShadow = materials.some(m => m && !m.transparent);
              }
            }
            packaged.add(packageRoot);
            packaged.userData.renderPackageInstance = instance;
            if (record.motionBank) {
              notePacedFrameSpend(legNow() - legStarted);
              const controller = await driveLeg(bindInstanceMotionSteps(packageRoot, record.motionBank));
              if (controller === COMMIT_ORPHANED) {
                disposeDetachedPackagedGroup(packaged);
                return { status: 'orphaned-before-swap' };
              }
              if (controller) motionControllers.push(controller);
            }
          } else instance?.dispose?.();
        }
        notePacedFrameSpend(legNow() - legStarted);
        await yieldToBrowser();
        legStarted = legNow();
        if (packagedCommitOrphaned()) {
          disposeDetachedPackagedGroup(packaged);
          return { status: 'orphaned-before-swap' };
        }
        if (!packaged.children.length) {
          if ((await driveLeg(instantiatePackagedPrimitivesSteps(record, packaged))) === COMMIT_ORPHANED) {
            disposeDetachedPackagedGroup(packaged);
            return { status: 'orphaned-before-swap' };
          }
        }
        if (!packaged.children.length) {
          if (staleAuthoredRunVerdict(root, mintedAdmissionOptions)) {
            return { status: 'stale-verdict-superseded' };
          }
          root.userData.authoredAssetState = 'unavailable';
          restorePackagedBodyFallback(root, 'packaged-body-empty');
          return { status: 'unavailable' };
        }
        if (motionControllers.length) attachAuthoredMotionDriver(root, liveEntity, motionControllers);
        // ANI-08: hull:fractured fires at spawn — long before this packaged body's async
        // admission lands — so the controller registry was empty at dispatch. Re-fire the
        // rupture here: the flap/mast kick starts as the fragment becomes visible.
        if (motionControllers.length && entity && entity.data && entity.data.fracturePiece
            && !ruptureClipAlreadyFired(entity, root)) {
          stampRuptureClipFired(entity, root);
          ruptureRefired = true;
          const now = factoryPresentationNow() ?? 0;
          for (const controller of motionControllers) {
            controller.handleEvent?.('wreck:rupture', { pieceId: entity.id }, now);
          }
        }
        if (deadHulk) {
          const emberMats = await driveLeg(deadenPackagedHulkSteps(packaged));
          if (emberMats === COMMIT_ORPHANED) {
            disposeDetachedPackagedGroup(packaged);
            return { status: 'orphaned-before-swap' };
          }
          packaged.userData.hulkOfDefId = entity && entity.data && entity.data.hulkOfDefId || null;
          if (emberMats.length) {
            paintDeadHulk(emberMats, entity);
            root.userData.hulkEmber = {
              mats: emberMats,
              killedAt: Number(entity && entity.data && entity.data.killedAt) || 0,
            };
          }
        }
        if ((await driveLeg(fitPackagedGroupSteps(packaged, wreckFitRadius(entity)))) === COMMIT_ORPHANED) {
          disposeDetachedPackagedGroup(packaged);
          return { status: 'orphaned-before-swap' };
        }
        if ((await driveLeg(freezeStaticChildMatricesSteps(packaged))) === COMMIT_ORPHANED) {
          disposeDetachedPackagedGroup(packaged);
          return { status: 'orphaned-before-swap' };
        }
        // Canonicalization only mutates the packaged subtree's materials and reads no
        // parentage, so it can run pre-graft instead of inside the atomic mount tail.
        if ((await driveLeg(canonicalizeObjectSurfaceProgramKeysSteps(packaged))) === COMMIT_ORPHANED) {
          disposeDetachedPackagedGroup(packaged);
          return { status: 'orphaned-before-swap' };
        }
      } finally {
        packageCpuLease.release();
      }
      root.userData.authoredAssetState = 'compiling-pipelines';
      let prepared;
      try {
        prepared = await prepareAuthoredVisualPipelines(packaged, mintedAdmissionOptions);
      } catch (error) {
        releaseBoundaryResidency(renderer, root, 'packaged-body-pipeline-failed', mintedAdmissionOptions.admissionEpoch);
        // The freeze/canonicalize/pipeline-prepared subtree is still detached here —
        // every other exit disposes it; a verdict return would leak its GPU payload.
        try { disposeDetachedPackagedGroup(packaged); } catch (_) { /* teardown */ }
        if (staleAuthoredRunVerdict(root, mintedAdmissionOptions)) return false;
        // Same lifecycle abort partsLibrary classifies: an owner that dies mid-admission has no
        // visual to publish — a breadcrumb, not a composition defect.
        const causes = error && Array.isArray(error.errors) && error.errors.length
          ? error.errors
          : [error];
        const ownerInactive = admissionOwnerInactive(mintedAdmissionOptions, liveEntity, error)
          || causes.every((cause) => cause && /owner became inactive/i.test(String(cause && (cause.message || cause))));
        if (ownerInactive) {
          if (root.parent) {
            markAuthoredBoundaryForReadmission(root, 'packaged-body-owner-inactive');
            return { status: 'awaiting-authored-admission' };
          }
          root.userData.authoredAssetState = 'unavailable';
          return { status: 'orphaned-before-swap' };
        }
        root.userData.authoredAssetState = 'unavailable';
        restorePackagedBodyFallback(root, 'packaged-body-pipeline-failed');
        console.warn('[visualFactory] packaged body pipeline admission failed', error);
        return { status: 'fallback-after-error' };
      }
      // Serial-link route: pay the driver link of every compiled variant while the picture is
      // still hidden, so the detached body never publishes with an unlinked program.
      try { linkObjectProgramsWhileHidden(renderer, packaged); } catch (_) { /* draw path links */ }
      if (packagedCommitOrphaned('packaged-body-orphaned-after-compile')) {
        disposeDetachedPackagedGroup(packaged);
        return { status: 'orphaned-before-swap' };
      }
      const publicationWait = waitForOpeningGraphPublicationRelease({
        entity: boundaryLiveEntity(root, entity) || entity,
      });
      if (publicationWait) await publicationWait;
      // The compile + publication gate can span several presents — the tail
      // debit below must cover the mount tail alone, or the wallet reads a
      // whole multi-present wait as CPU spent this frame. Same restamp the
      // scenario-prop twin keeps after its own publication wait.
      legStarted = legNow();
      if (packagedCommitOrphaned('packaged-body-orphaned-before-publication')) {
        disposeDetachedPackagedGroup(packaged);
        return { status: 'orphaned-before-swap' };
      }
      // Same stale-run guard the cargo/place/ship commits carry: a run parked at the
      // publication wait while its boundary re-admitted under a newer epoch must not mount
      // its packaged root over the replacement's — the live epoch owns the boundary.
      if ((mintedAdmissionOptions.admissionEpoch != null && root.userData.admissionEpoch != null
            && root.userData.admissionEpoch !== mintedAdmissionOptions.admissionEpoch)
          || (typeof mintedAdmissionOptions.isAbortedStalledAdmission === 'function' && mintedAdmissionOptions.isAbortedStalledAdmission())
          || admissionOwnerInactive(mintedAdmissionOptions, liveEntity)) {
        disposeDetachedPackagedGroup(packaged);
        return { status: 'stale-verdict-superseded' };
      }
      // Re-hide in case a retained fallback (or a retry already in flight) re-showed the
      // procedural children while this admission was mid-flight.
      // Keep the old picture visible while the mounted body is touched against the
      // final owner and shadow state. The exact-target owner temporarily reveals
      // its subject for the touch; ordinary presentation must not see it yet.
      packaged.visible = false;
      root.add(packaged);
      // The committed subtree's meshes carry three.js castShadow=false until a policy
      // traverse covers them; re-syncing here applies the live caster policy in this
      // continuation instead of at the next unrelated band flip.
      const packagedShadowSync = mintedAdmissionOptions.syncPackagedBodyShadowPolicy;
      if (typeof packagedShadowSync === 'function') {
        try { packagedShadowSync(root, liveEntity || entity, packaged); } catch (_) { /* best effort */ }
      }
      const touch = mintedAdmissionOptions.touchAuthoredExactTarget;
      if (prepared?.pipelines?.exactTargetDeferred === true) {
        try {
          if (typeof touch !== 'function') throw new Error('Packaged body exact-target touch unavailable');
          const receipt = await touch(packaged);
          if (!receipt || receipt.skipped || receipt.incomplete || receipt.contextLost || receipt.readinessTimedOut || receipt.ok === false) {
            throw new Error('Packaged body exact-target touch did not complete');
          }
        } catch (error) {
          root.remove(packaged);
          releaseBoundaryResidency(renderer, root, 'packaged-body-touch-failed', mintedAdmissionOptions.admissionEpoch);
          disposeDetachedPackagedGroup(packaged);
          detachedCommitGroup = null;
          throw error;
        }
      }
      if ((mintedAdmissionOptions.admissionEpoch != null && root.userData.admissionEpoch != null
            && root.userData.admissionEpoch !== mintedAdmissionOptions.admissionEpoch)
          || (typeof mintedAdmissionOptions.isAbortedStalledAdmission === 'function' && mintedAdmissionOptions.isAbortedStalledAdmission())
          || !root.parent || admissionOwnerInactive(mintedAdmissionOptions, liveEntity)) {
        root.remove(packaged);
        releaseBoundaryResidency(renderer, root, 'packaged-body-touch-stale', mintedAdmissionOptions.admissionEpoch);
        disposeDetachedPackagedGroup(packaged);
        detachedCommitGroup = null;
        return { status: 'stale-verdict-superseded' };
      }
      // Same seam the scenario-prop twin detaches at: the mounted body reveals this
      // frame, so the resolving marker's coverage ends here — no pending gap, no overlap.
      detachBoundaryResolvingMarker(root);
      hideProceduralChildren(root);
      packaged.visible = true;
      carryAdmittedOnceStamp(packaged, root);
      root.userData.hull = packaged;
      root.userData.authoredReadableFallbackRetained = false;
      root.userData.authoredAssetState = 'authored';
      root.userData.authoredVisualRoot = record.assetId || url;
      installVisualBounds(root);
      // The roster's normal admission paid every geometry/program/motion preparation cost.
      // Future wrecks can draw that complete identity immediately rather than substitute rubble.
      captureReadyWreck(readyBodies, relativeFile, entity, packaged, record, readyGeneration);
      // Capture the neutral template before touching a single ship's paint.
      if (entity?.data?.fracturePiece != null && entity.data.fractureVisual?.sourceId != null) {
        if (root.userData.hulkEmber) {
          applyFractureStripe(root.userData.hulkEmber.mats, entity);
        } else {
          // Generic chunks use shared primitives on a cold load. Isolate the
          // one plate only. The usual ready-body route owns private copies.
          const holders = new Map();
          packaged.traverse(node => {
            if (Array.isArray(node.material)) for (const mat of node.material) holders.set(mat, node);
            else if (node.material) holders.set(node.material, node);
          });
          applyFractureStripe(holders.keys(), entity, mat => {
            const node = holders.get(mat), copy = cloneMaterialPreservingShaderHooks(mat);
            copy.userData.spacefaceSharedAsset = false;
            node.material = Array.isArray(node.material) ? node.material.map(m => m === mat ? copy : m) : copy;
            return copy;
          });
        }
      }
      if (entity?.data?.fracturePiece && !deadHulk) {
        snuffSplitPieceLamps(packaged, mat => {
          const copy = cloneMaterialPreservingShaderHooks(mat);
          copy.userData.spacefaceSharedAsset = false;
          return copy;
        });
      }
      notePacedFrameSpend(legNow() - legStarted);
      return true;
    }).catch((error) => {
      if (detachedCommitGroup && !detachedCommitGroup.parent) {
        try { disposeDetachedPackagedGroup(detachedCommitGroup); } catch (_) { /* teardown */ }
      }
      detachedCommitGroup = null;
      if (staleAuthoredRunVerdict(root, mintedAdmissionOptions)) {
        return { status: 'stale-verdict-superseded' };
      }
      if (root.parent && admissionOwnerInactive(null, entity, error)) {
        markAuthoredBoundaryForReadmission(root, 'packaged-body-owner-inactive');
        return { status: 'awaiting-authored-admission' };
      }
      root.userData.authoredAssetState = 'unavailable';
      restorePackagedBodyFallback(root, 'packaged-body-load-error');
      return { status: root.parent ? 'fallback-after-error' : 'orphaned-before-swap' };
    });
    root.userData.authoredUpgradePromise = completion;
    return completion;
  };
  root.userData.requestAuthoredUpgrade = start;
  return root;
}

// Excavation robot (site Robot Factory body): a squat four-legged digger with an amber
// gear ring — deliberately not the player's packaged mining drone. No GLB exists for it,
// so the procedural body owns the silhouette (partsLibrary census returns null for its
// kind rather than substituting the mining-drone package). While data.digging, a short
// telescoping arm extends to the rock with a lit amber tip and ore chips flicking off —
// neon clockwork ticks, never steam.
function buildExcavationRobotVisual(e) {
  const R = e.radius || 4;
  const pal = resolvePalette(e);
  const g = new THREE.Group();
  const hull = hullMaterial(pal);
  const amber = emissiveMaterial(0xffa64d, 2.2);
  const body = new THREE.Mesh(getGeometry('robotdig:body', () => new THREE.BoxGeometry(1.35, 0.55, 0.95)), hull);
  body.castShadow = true;
  g.add(body);
  const cab = new THREE.Mesh(getGeometry('robotdig:cab', () => new THREE.BoxGeometry(0.6, 0.32, 0.6)), hull);
  cab.position.set(-0.15, 0.42, 0);
  cab.castShadow = true;
  g.add(cab);
  // Four track feet on struts — a walker, not a flyer silhouette.
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const foot = new THREE.Mesh(getGeometry('robotdig:foot', () => new THREE.BoxGeometry(0.55, 0.2, 0.34)), hull);
    foot.position.set(sx * 0.55, -0.42, sz * 0.52);
    foot.castShadow = true;
    g.add(foot);
    const strut = new THREE.Mesh(getGeometry('robotdig:strut', () => new THREE.CylinderGeometry(0.07, 0.07, 0.55, 6)), hull);
    strut.position.set(sx * 0.5, -0.2, sz * 0.45);
    strut.rotation.x = sz * 0.5;
    g.add(strut);
  }
  // Amber gear ring on the back, turning while it digs.
  const ringGroup = new THREE.Group();
  ringGroup.position.set(0.25, 0.36, 0);
  const ring = new THREE.Mesh(getGeometry('robotdig:ring', () => new THREE.TorusGeometry(0.34, 0.07, 8, 20).rotateX(Math.PI / 2)), amber);
  ringGroup.add(ring);
  for (let i = 0; i < 8; i++) {
    const tooth = new THREE.Mesh(getGeometry('robotdig:tooth', () => new THREE.BoxGeometry(0.1, 0.09, 0.14)), amber);
    const a = (i / 8) * Math.PI * 2;
    tooth.position.set(Math.cos(a) * 0.42, 0, Math.sin(a) * 0.42);
    tooth.rotation.y = -a;
    ringGroup.add(tooth);
  }
  g.add(ringGroup);
  // Telescoping dig arm at the front (+X local). Hidden until data.digging.
  const arm = new THREE.Group();
  arm.position.set(0.68, -0.05, 0);
  const segment = new THREE.Mesh(
    getGeometry('robotdig:arm', () => new THREE.CylinderGeometry(0.07, 0.09, 1, 8).rotateZ(-Math.PI / 2).translate(0.5, 0, 0)), hull);
  segment.castShadow = true;
  arm.add(segment);
  const tip = new THREE.Mesh(getGeometry('robotdig:tip', () => new THREE.SphereGeometry(0.13, 8, 6)), amber);
  arm.add(tip);
  const chipCount = 6;
  const chipPos = new Float32Array(chipCount * 3);
  const chipGeo = new THREE.BufferGeometry();
  chipGeo.setAttribute('position', new THREE.BufferAttribute(chipPos, 3));
  const chips = new THREE.Points(chipGeo, new THREE.PointsMaterial({
    color: 0xffc07a, size: 0.14, sizeAttenuation: true, transparent: true, opacity: 0.95, depthWrite: false,
  }));
  chips.frustumCulled = false;
  arm.add(chips);
  arm.visible = false;
  g.add(arm);
  g.scale.setScalar(R * 1.05);
  g.userData.kind = 'excavation_robot';
  g.userData.updateRuntimeState = (entity, now) => {
    const digging = !!(entity && entity.data && entity.data.digging);
    const t = Number(now) || 0;
    ringGroup.rotation.y = t * (digging ? 2.4 : 0.35);
    arm.visible = digging;
    if (!digging) return;
    const len = 1.5 + 0.45 * Math.sin(t * 7);
    segment.scale.set(Math.max(0.2, len), 1, 1);
    tip.position.set(len, 0, 0);
    const pos = chipGeo.getAttribute('position');
    for (let i = 0; i < chipCount; i++) {
      const cyc = (t * 1.8 + i / chipCount) % 1;
      const spread = 0.25 + cyc * 0.8;
      pos.setXYZ(i,
        len + cyc * 0.9,
        Math.sin(i * 2.4 + t * 9) * spread * 0.5,
        Math.cos(i * 1.7 + t * 7) * spread * 0.5);
    }
    pos.needsUpdate = true;
  };
  g.userData.updateRuntimeState(e, 0);
  return g;
}

function buildDrone(e) {
  if (e.data && e.data.kind === 'excavation_robot') return buildExcavationRobotVisual(e);
  const R = e.radius || 4;
  const pal = resolvePalette(e);
  const g = new THREE.Group();
  // Core + both arms share one hull material: one cached unit-space merged body is a single
  // draw instead of three. Only the emissive glow stays separate (different material).
  const core = new THREE.Mesh(getGeometry('drone:body', () => {
    const parts = [new THREE.OctahedronGeometry(0.6, 0)];
    for (const sgn of [1, -1]) {
      parts.push(new THREE.CylinderGeometry(0.08, 0.08, 0.9, 6).rotateZ(Math.PI / 2).translate(0, 0, sgn * 0.5));
    }
    const flat = parts.map((part) => (part.index ? part.toNonIndexed() : part));
    return mergeCompatibleGeometries(flat) || flat[0];
  }), hullMaterial(pal));
  core.scale.setScalar(R); g.add(core);
  const glow = new THREE.Mesh(getGeometry('drone:glow', () => new THREE.SphereGeometry(0.22, 8, 6)), emissiveMaterial(pal.accent, 2.2));
  glow.scale.setScalar(R); g.add(glow);
  g.userData.kind = 'drone';
  return attachPackagedBody(g, DRONE_PACKAGED_FILE, e);
}

function wreckSurfaceTexture(role, channel = 'basecolor') {
  return getTexture(`wreck-surface-v2:${role}:${channel}`, () => {
    const size = 96;
    const data = new Uint8Array(size * size * 4);
    const palette = {
      structure: [48, 57, 62],
      plate: [82, 70, 58],
      edge: [70, 48, 36],
      ceramic: [156, 145, 123],
      heat: [106, 48, 23],
      cage: [57, 65, 67],
      conduit: [39, 45, 42],
    }[role] || [72, 72, 72];
    const rnd = mulberryLite(hashId(`wreck:${role}:${channel}`));
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const index = (y * size + x) * 4;
        const verticalSeam = x % 24 < 2;
        const horizontalSeam = y % 32 < 2;
        const seam = verticalSeam || horizontalSeam;
        const directionalWear = Math.max(0, Math.sin((x * 0.14) + (y * 0.035) + role.length));
        const restrainedNoise = (rnd() - 0.5) * 9;
        if (channel === 'normal') {
          data[index] = verticalSeam ? 88 : verticalSeam || horizontalSeam ? 128 : 126;
          data[index + 1] = horizontalSeam ? 88 : 128;
          data[index + 2] = seam ? 238 : 255;
        } else if (channel === 'roughness') {
          const base = role === 'structure' || role === 'cage' ? 150
            : role === 'ceramic' ? 218 : role === 'heat' ? 205 : role === 'conduit' ? 184 : 194;
          const value = Math.max(38, Math.min(242,
            base + restrainedNoise + directionalWear * 16 + (seam ? 22 : 0)));
          data[index] = value;
          data[index + 1] = value;
          const packedMetalness = role === 'structure' || role === 'cage' ? 208
            : role === 'edge' ? 224
              : role === 'heat' ? 168
                : role === 'conduit' ? 96
                  : role === 'ceramic' ? 4 : 34;
          data[index + 2] = packedMetalness;
        } else {
          const heatBand = role === 'heat' ? Math.max(0, 1 - Math.abs(x / size - 0.55) * 3.2) : 0;
          const shade = (seam ? 0.62 : 0.9 + directionalWear * 0.12) + restrainedNoise / 255;
          data[index] = Math.max(0, Math.min(255, palette[0] * shade + heatBand * 72));
          data[index + 1] = Math.max(0, Math.min(255, palette[1] * shade + heatBand * 20));
          data[index + 2] = Math.max(0, Math.min(255, palette[2] * shade));
        }
        data[index + 3] = 255;
      }
    }
    const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
    texture.name = `WreckSurface_${role}_${channel}`;
    texture.colorSpace = channel === 'basecolor' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(1.5, 1.5);
    texture.anisotropy = 4;
    texture.needsUpdate = true;
    return texture;
  });
}

function wreckRoleMaterial(key, role, options = {}) {
  return getMaterial(key, () => {
    const material = new THREE.MeshStandardMaterial({
      color: options.color || 0xffffff,
      map: wreckSurfaceTexture(role, 'basecolor'),
      normalMap: wreckSurfaceTexture(role, 'normal'),
      normalScale: new THREE.Vector2(options.normalStrength || 0.65, options.normalStrength || 0.65),
      roughnessMap: wreckSurfaceTexture(role, 'roughness'),
      metalnessMap: wreckSurfaceTexture(role, 'roughness'),
      roughness: options.roughness ?? 0.72,
      metalness: options.metalness ?? 0.35,
      emissive: options.emissive || 0x000000,
      emissiveIntensity: options.emissiveIntensity || 0,
    });
    material.name = key;
    // Maps stay per wreck role; the GPU program family is the shared hull.
    material.userData.spacefaceMaterialRole = options.materialRole || `wreck-${role}`;
    material.userData.spacefaceSurfaceSource = 'deterministic-role-texture-v2';
    material.userData.spacefaceSharedMaterial = true;
    return stampSharedMaterialRole(material, SHARED_MATERIAL_ROLE.HULL);
  });
}

function buildWreck(e) {
  const R = e.radius || 6;
  const g = new THREE.Group();
  const identity = interactionProfileForEntity(e);
  const structure = wreckRoleMaterial('wreck:structure', 'structure', {
    roughness: 0.6, metalness: 0.78, materialRole: 'load-bearing-metal',
  });
  const plate = wreckRoleMaterial('wreck:plate', 'plate', {
    roughness: 0.83, metalness: 0.18, materialRole: 'damaged-coated-hull',
  });
  const cutEdge = wreckRoleMaterial('wreck:cut-edge', 'edge', {
    roughness: 0.68, metalness: 0.72, emissive: 0x230900, emissiveIntensity: 0.1,
    materialRole: 'torn-exposed-metal',
  });
  const rnd = mulberryLite(hashId(lastShiftPackagedFile(e) ? e.data.lastShiftBodyKey : e.id));

  // A long, broken load-bearing spine gives wrecks an unmistakable manufactured axis. The old
  // five-box clump plus a broad orange halo read as a molten asteroid at flight scale.
  const spine = new THREE.Mesh(
    getGeometry('wreck:spine', () => new THREE.CylinderGeometry(0.11, 0.15, 1.75, 8).rotateZ(Math.PI / 2)),
    structure,
  );
  spine.name = 'Wreck_Spine_Broken';
  spine.scale.setScalar(R);
  spine.rotation.x = (rnd() - 0.5) * 0.18;
  spine.rotation.y = (rnd() - 0.5) * 0.25;
  g.add(spine);

  for (let i = 0; i < 4; i++) {
    const side = i % 2 ? -1 : 1;
    const hullPlate = new THREE.Mesh(
      getGeometry(`wreck:hull-plate:${i}`, () => {
        const shape = new THREE.Shape();
        if (i === 0) {
          shape.moveTo(-0.36, -0.22);
          shape.lineTo(0.28, -0.23);
          shape.lineTo(0.36, -0.08);
          shape.lineTo(0.24, 0.22);
          shape.lineTo(-0.30, 0.21);
          shape.lineTo(-0.36, 0.05);
        } else if (i === 1) {
          shape.moveTo(-0.34, -0.20);
          shape.lineTo(0.35, -0.22);
          shape.lineTo(0.22, 0.22);
          shape.lineTo(-0.28, 0.24);
        } else if (i === 2) {
          shape.moveTo(-0.35, -0.18);
          shape.lineTo(0.32, -0.22);
          shape.lineTo(0.36, 0.12);
          shape.lineTo(0.18, 0.23);
          shape.lineTo(-0.32, 0.19);
        } else {
          shape.moveTo(-0.36, -0.23);
          shape.lineTo(0.34, -0.21);
          shape.lineTo(0.28, 0.02);
          shape.lineTo(0.35, 0.15);
          shape.lineTo(-0.20, 0.23);
          shape.lineTo(-0.34, 0.10);
        }
        shape.closePath();
        const geo = new THREE.ExtrudeGeometry(shape, {
          depth: 0.10,
          bevelEnabled: true,
          bevelSegments: 1,
          steps: 1,
          bevelSize: 0.018,
          bevelThickness: 0.015,
        });
        geo.center();
        return geo;
      }),
      i === 3 ? cutEdge : plate,
    );
    hullPlate.name = `Wreck_HullPlate_${i + 1}`;
    hullPlate.position.set(R * (-0.55 + i * 0.34), R * (0.02 + (rnd() - 0.5) * 0.12), side * R * (0.28 + rnd() * 0.16));
    hullPlate.rotation.set((rnd() - 0.5) * 0.55, (rnd() - 0.5) * 0.35, side * (0.16 + rnd() * 0.34));
    hullPlate.scale.setScalar(R * (0.72 + rnd() * 0.18));
    g.add(hullPlate);
  }

  for (let i = 0; i < 3; i++) {
    const rib = new THREE.Mesh(
      getGeometry(`wreck:torn-rib:${i}`, () => new THREE.TorusGeometry(0.34, 0.045, 6, 14, Math.PI * 1.45)),
      structure,
    );
    rib.name = `Wreck_TornRib_${i + 1}`;
    rib.position.x = R * (-0.5 + i * 0.5);
    rib.rotation.set(Math.PI / 2 + (rnd() - 0.5) * 0.18, 0, rnd() * Math.PI * 2);
    rib.scale.setScalar(R);
    g.add(rib);
  }

  for (let i = 0; i < 2; i++) {
    const spar = new THREE.Mesh(
      getGeometry('wreck:spar', () => new THREE.CylinderGeometry(0.035, 0.035, 0.92, 6).rotateX(Math.PI / 2)),
      structure,
    );
    spar.name = `Wreck_ServiceSpar_${i + 1}`;
    spar.position.set(R * (i ? 0.38 : -0.28), R * 0.08, R * (i ? -0.34 : 0.38));
    spar.rotation.z = (rnd() - 0.5) * 0.7;
    spar.scale.setScalar(R);
    g.add(spar);
  }

  if (identity.hazardous) {
    const coreMaterial = getMaterial('wreck:reactor-core', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
      color: 0xffd0a0,
      emissive: 0xff4b0b,
      emissiveIntensity: 1.35,
      roughness: 0.32,
      metalness: 0.12,
    }), SHARED_MATERIAL_ROLE.HULL));
    const core = new THREE.Mesh(
      getGeometry('wreck:reactor-core-v2', () => new THREE.CylinderGeometry(0.16, 0.16, 0.48, 12).rotateZ(Math.PI / 2)),
      coreMaterial,
    );
    core.name = 'Wreck_ReactorCore_Unstable';
    core.position.set(R * 0.12, 0, 0);
    core.scale.setScalar(R);
    g.add(core);
    const ceramicMaterial = wreckRoleMaterial('wreck:reactor-ceramic', 'ceramic', {
      roughness: 0.9, metalness: 0.04, materialRole: 'reactor-ceramic', normalStrength: 0.38,
    });
    const heatMaterial = wreckRoleMaterial('wreck:heat-zone', 'heat', {
      roughness: 0.76, metalness: 0.42, emissive: 0x351004, emissiveIntensity: 0.18,
      materialRole: 'heat-affected-metal',
    });
    const cageMaterial = wreckRoleMaterial('wreck:reactor-cage', 'cage', {
      roughness: 0.54, metalness: 0.82, materialRole: 'reactor-cage-metal',
    });
    const conduitMaterial = wreckRoleMaterial('wreck:reactor-conduit', 'conduit', {
      roughness: 0.82, metalness: 0.24, materialRole: 'reactor-service-conduit',
    });
    for (const offset of [-0.19, 0.19]) {
      const collar = new THREE.Mesh(
        getGeometry('wreck:reactor-ceramic-collar', () => new THREE.CylinderGeometry(0.22, 0.22, 0.1, 12).rotateZ(Math.PI / 2)),
        ceramicMaterial,
      );
      collar.name = `Wreck_ReactorCeramic_${offset < 0 ? 'A' : 'B'}`;
      collar.position.set(R * (0.12 + offset), 0, 0);
      collar.scale.setScalar(R);
      g.add(collar);
    }
    for (let i = 0; i < 3; i++) {
      const cage = new THREE.Mesh(
        getGeometry('wreck:reactor-cage', () => new THREE.TorusGeometry(0.27, 0.028, 6, 16)),
        cageMaterial,
      );
      cage.name = `Wreck_ReactorCage_${i + 1}`;
      cage.position.copy(core.position);
      cage.rotation.set(i === 0 ? Math.PI / 2 : 0, i === 1 ? Math.PI / 2 : 0, i === 2 ? Math.PI / 2 : 0);
      cage.scale.setScalar(R);
      g.add(cage);
    }
    for (let i = 0; i < 4; i++) {
      const radiator = new THREE.Mesh(
        getGeometry('wreck:reactor-radiator', () => {
          const shape = new THREE.Shape();
          shape.moveTo(-0.17, -0.09);
          shape.lineTo(0.17, -0.09);
          shape.lineTo(0.14, 0.09);
          shape.lineTo(-0.14, 0.09);
          shape.closePath();
          const geo = new THREE.ExtrudeGeometry(shape, {
            depth: 0.035,
            bevelEnabled: true,
            bevelSegments: 1,
            steps: 1,
            bevelSize: 0.006,
            bevelThickness: 0.005,
          });
          geo.center();
          return geo;
        }),
        heatMaterial,
      );
      radiator.name = `Wreck_ReactorRadiator_${i + 1}`;
      const side = i % 2 ? -1 : 1;
      radiator.position.set(R * (0.08 + (i > 1 ? 0.18 : -0.08)), side * R * 0.29, side * R * (i > 1 ? -0.12 : 0.12));
      radiator.rotation.x = side * (0.3 + i * 0.08);
      radiator.scale.setScalar(R);
      g.add(radiator);
    }
    for (let i = 0; i < 2; i++) {
      const conduit = new THREE.Mesh(
        getGeometry('wreck:reactor-conduit', () => new THREE.TorusGeometry(0.31, 0.025, 6, 18, Math.PI * 1.45)),
        conduitMaterial,
      );
      conduit.name = `Wreck_ReactorConduit_${i + 1}`;
      conduit.position.set(R * (i ? 0.22 : 0.02), R * (i ? -0.08 : 0.08), 0);
      conduit.rotation.set(Math.PI / 2, i ? Math.PI : 0, i ? 0.5 : -0.5);
      conduit.scale.setScalar(R);
      g.add(conduit);
    }
  }
  g.userData.kind = 'wreck';
  g.userData.interactionKind = identity.kind;
  g.userData.visualLanguage = identity.hazardous ? 'mechanical-reactor-hazard' : 'mechanical-wreckage';
  consolidateWreckDrawCalls(g);
  return g;
}

/**
 * Same look, fewer draws: bake per-piece transforms and merge meshes that already share one
 * material. Hot reactor cores stay discrete so emissive read and future VFX hooks survive.
 */
function consolidateWreckDrawCalls(group) {
  if (!group || !group.children || group.children.length < 2) return;
  const byMaterial = new Map();
  const retained = [];
  for (const child of [...group.children]) {
    if (!child || !child.isMesh || !child.material) {
      retained.push(child);
      continue;
    }
    if ((Number(child.material.emissiveIntensity) || 0) > 0.5) {
      retained.push(child);
      continue;
    }
    const list = byMaterial.get(child.material) || [];
    list.push(child);
    byMaterial.set(child.material, list);
  }
  while (group.children.length) group.remove(group.children[0]);
  for (const child of retained) group.add(child);
  for (const [material, meshes] of byMaterial) {
    if (meshes.length === 1) {
      group.add(meshes[0]);
      continue;
    }
    const geos = [];
    for (const mesh of meshes) {
      mesh.updateMatrix();
      const cloned = mesh.geometry.clone();
      cloned.applyMatrix4(mesh.matrix);
      geos.push(cloned);
    }
    const merged = mergeCompatibleGeometries(geos);
    for (const geo of geos) geo.dispose();
    if (!merged) {
      for (const mesh of meshes) group.add(mesh);
      continue;
    }
    const batch = new THREE.Mesh(merged, material);
    batch.name = `Wreck_Batch_${material.name || material.userData?.spacefaceProgramFamily || 'shared'}`;
    batch.castShadow = true;
    batch.receiveShadow = true;
    group.add(batch);
  }
}

function buildMine(e) {
  const R = Math.max(1, Number(e && e.radius) || 6);
  const g = new THREE.Group();
  // Dropped ordnance, not a board token: the casing wears the same generated panel/bevel/wear
  // surface language as the ship hulls (gunmetal panels, amber ordnance markings), so a mine
  // reads as a machined canister that belongs in the same foundry as the ships around it.
  const casing = hullMaterial({ hull: '#29333a', accent: '#d98a2b', emissive: '#000000' }, 8);
  const exposed = getMaterial('mine:exposed-alloy', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    color: 0x7d8488, roughness: 0.36, metalness: 0.84,
    roughnessMap: getTexture('noise:rough', () =>
      makeNoiseTexture({ size: 256, seed: 99, octaves: 4, baseCells: 5, contrast: 1.1, brightness: 0.1 })),
  }), SHARED_MATERIAL_ROLE.HULL));
  const darkwork = getMaterial('mine:darkwork', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    color: 0x161c20, roughness: 0.62, metalness: 0.6,
    roughnessMap: getTexture('noise:rough', () =>
      makeNoiseTexture({ size: 256, seed: 99, octaves: 4, baseCells: 5, contrast: 1.1, brightness: 0.1 })),
  }), SHARED_MATERIAL_ROLE.HULL));
  const warningSafe = getMaterial('mine:warning-lens:safe', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    name: 'MineWarningLensSafe',
    color: 0x421d17, emissive: 0x160300, emissiveIntensity: 0.08,
    roughness: 0.51, metalness: 0.12,
  }), SHARED_MATERIAL_ROLE.HULL));
  const warningArmed = getMaterial('mine:warning-lens:armed', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    name: 'MineWarningLensArmed',
    color: 0xff7b28, emissive: 0xff2e08, emissiveIntensity: 1.35,
    roughness: 0.24, metalness: 0.12,
  }), SHARED_MATERIAL_ROLE.HULL));

  // Lathe-turned pressure canister: rolled base rim, straight wall, shoulder, recessed deck —
  // the silhouette of a munition body, not a flat-sided puck.
  const hull = new THREE.Mesh(
    getGeometry('mine:canister-hull-v2', () => new THREE.LatheGeometry([
      [0.00, -0.26], [0.30, -0.26], [0.40, -0.23], [0.46, -0.13], [0.475, 0.00],
      [0.46, 0.10], [0.40, 0.17], [0.31, 0.215], [0.26, 0.235], [0.00, 0.245],
    ].map(([x, y]) => new THREE.Vector2(x, y)), 20)),
    casing,
  );
  hull.name = 'MinePressureHull';
  g.add(hull);

  // Anchor spikes under the skirt — an emplaced charge visibly seats into the surface below.
  const spikeGeo = getGeometry('mine:anchor-spike-set', () => {
    const source = new THREE.ConeGeometry(0.07, 0.20, 4).rotateX(Math.PI);
    const parts = Array.from({ length: 3 }, (_, i) => {
      const a = i * Math.PI * 2 / 3 + Math.PI / 6;
      return source.clone().translate(Math.cos(a) * 0.30, -0.30, Math.sin(a) * 0.30);
    });
    const result = mergeCompatibleGeometries(parts);
    source.dispose();
    for (const part of parts) part.dispose();
    if (!result) throw new Error('mine anchor spike geometry could not be merged');
    return result;
  });
  const spikes = new THREE.Mesh(spikeGeo, darkwork);
  spikes.name = 'MineAnchorSpike_1';
  g.add(spikes);

  // Bolted girth band: the armor ring plus evenly spaced stud heads, a clamped casing joint.
  const armorRing = new THREE.Mesh(
    getGeometry('mine:armor-ring-v2', () => new THREE.TorusGeometry(0.475, 0.042, 8, 24).rotateX(Math.PI / 2)),
    exposed,
  );
  armorRing.name = 'MineArmorRing';
  armorRing.position.y = -0.02;
  g.add(armorRing);
  const studGeo = getGeometry('mine:ring-stud-set', () => {
    const source = new THREE.CylinderGeometry(0.026, 0.03, 0.075, 6).rotateZ(Math.PI / 2);
    const parts = Array.from({ length: 8 }, (_, i) => {
      const a = i * Math.PI / 4;
      return source.clone().rotateY(-a).translate(Math.cos(a) * 0.478, -0.02, Math.sin(a) * 0.478);
    });
    const result = mergeCompatibleGeometries(parts);
    source.dispose();
    for (const part of parts) part.dispose();
    if (!result) throw new Error('mine ring stud geometry could not be merged');
    return result;
  });
  const studs = new THREE.Mesh(studGeo, darkwork);
  studs.name = 'MineRingStud_1';
  g.add(studs);

  // Top deck: machined access cap, service panel, and a domed warning beacon recessed in a bezel.
  const cap = new THREE.Mesh(
    getGeometry('mine:canister-cap-v2', () => new THREE.CylinderGeometry(0.28, 0.33, 0.05, 16)),
    exposed,
  );
  cap.name = 'MineAccessCap';
  cap.position.y = 0.25;
  g.add(cap);
  const panel = new THREE.Mesh(
    getGeometry('mine:data-panel', () => new THREE.BoxGeometry(0.16, 0.022, 0.11)),
    darkwork,
  );
  panel.name = 'MineDataPanel';
  panel.position.set(0.19, 0.272, 0.10);
  panel.rotation.y = -0.35;
  g.add(panel);
  const bezel = new THREE.Mesh(
    getGeometry('mine:lens-bezel', () => new THREE.TorusGeometry(0.155, 0.032, 8, 20).rotateX(Math.PI / 2)),
    darkwork,
  );
  bezel.name = 'MineLensBezel';
  bezel.position.y = 0.265;
  g.add(bezel);
  const lens = new THREE.Mesh(
    getGeometry('mine:warning-lens-dome', () =>
      new THREE.SphereGeometry(0.115, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.5)),
    warningSafe,
  );
  lens.name = 'MineArmingLens';
  lens.position.y = 0.255;
  g.add(lens);

  // Whip aerials off the deck — proximity sensor rods; static hardware, not part of the sweep.
  const whipGeo = getGeometry('mine:whip-aerial', () => mergeCompatibleGeometries([
    new THREE.CylinderGeometry(0.012, 0.02, 0.5, 6).translate(0, 0.25, 0),
    new THREE.SphereGeometry(0.032, 8, 6).translate(0, 0.51, 0),
  ]));
  const whipSpecs = [
    { a: -Math.PI * 0.28, tilt: -0.26 },
    { a: Math.PI * 0.72, tilt: 0.32 },
  ];
  for (let i = 0; i < whipSpecs.length; i++) {
    const { a, tilt } = whipSpecs[i];
    const whip = new THREE.Mesh(whipGeo, darkwork);
    whip.name = `MineWhipAerial_${i + 1}`;
    whip.position.set(Math.cos(a) * 0.22, 0.27, Math.sin(a) * 0.22);
    whip.rotation.set(0, -a, tilt);
    g.add(whip);
  }

  // Bearing race under the orbiting sensor crown — the rail the vanes ride on.
  const track = new THREE.Mesh(
    getGeometry('mine:sensor-track', () => new THREE.TorusGeometry(0.72, 0.028, 6, 28).rotateX(Math.PI / 2)),
    darkwork,
  );
  track.name = 'MineSensorTrack';
  track.position.y = -0.055;
  g.add(track);

  // Sensor crown: instrument paddles riding the track, horn pickups outboard. Names + orbit
  // radii are the pinned contract updateRuntimeState sweeps each frame.
  const vaneGeometry = getGeometry('mine:sensor-vane-v2', () => mergeCompatibleGeometries([
    new THREE.BoxGeometry(0.42, 0.055, 0.13),
    new THREE.CylinderGeometry(0.055, 0.055, 0.10, 8).translate(-0.24, 0.02, 0),
    new THREE.BoxGeometry(0.10, 0.08, 0.15).translate(0.20, 0.01, 0),
  ]));
  const tipGeometry = getGeometry('mine:prox-horn', () => mergeCompatibleGeometries([
    new THREE.CylinderGeometry(0.028, 0.036, 0.14, 6).translate(-0.10, 0.0, 0),
    new THREE.ConeGeometry(0.075, 0.18, 8).rotateZ(-Math.PI / 2).translate(0.04, 0.0, 0),
  ]));
  for (let i = 0; i < 4; i++) {
    const angle = i * Math.PI / 2;
    const vane = new THREE.Mesh(vaneGeometry, casing);
    vane.name = `MineSensorVane_${i + 1}`;
    vane.position.set(Math.cos(angle) * 0.67, 0, Math.sin(angle) * 0.67);
    vane.rotation.y = -angle;
    g.add(vane);
    const tip = new THREE.Mesh(tipGeometry, exposed);
    tip.name = `MineProximityAntenna_${i + 1}`;
    tip.position.set(Math.cos(angle) * 0.96, 0, Math.sin(angle) * 0.96);
    tip.rotation.y = -angle;
    g.add(tip);
  }
  g.scale.setScalar(R);
  g.userData.kind = 'mine';
  g.userData.interactionKind = 'combat-mine';
  g.userData.visualLanguage = 'armored-proximity-mine';
  const mineVanes = [];
  for (const child of g.children) {
    if (child.name && (child.name.indexOf('MineSensorVane') === 0
        || child.name.indexOf('MineProximityAntenna') === 0)) {
      mineVanes.push(child);
    }
  }
  const minePhase = (hashId(e.id) % 100) / 100 * Math.PI * 2;
  let visualArmed = null;
  let armedAt = -1;
  g.userData.updateRuntimeState = (entity, now) => {
    const nextArmed = entity?.data?.armed === true;
    const t = Number.isFinite(now) ? now : 0;
    if (nextArmed !== visualArmed) {
      visualArmed = nextArmed;
      lens.material = nextArmed ? warningArmed : warningSafe;
      lens.scale.setScalar(nextArmed ? 1 : 0.82);
      g.userData.visualArmed = nextArmed;
      if (nextArmed) armedAt = t;
    }
    // Sensor sweep: vanes and proximity tips orbit the hull once the field goes live.
    const spin = nextArmed ? t * 0.55 + minePhase : 0;
    for (let i = 0; i < mineVanes.length; i++) {
      const v = mineVanes[i];
      const a = (i % 4) * Math.PI / 2 + spin;
      const r = v.name.indexOf('MineProximityAntenna') === 0 ? 0.96 : 0.67;
      v.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
      v.rotation.y = -a;
    }
    // Arm pop: the pressure hull snaps a brief swell as the field spins up.
    let pop = 1;
    if (nextArmed && armedAt >= 0) {
      const age = t - armedAt;
      if (age < 0.5) pop = 1 + 0.10 * Math.exp(-age * 8);
    }
    g.scale.setScalar(R * pop);
  };
  g.userData.updateRuntimeState(e, 0);
  return g;
}

// SF-10 vector mine (type 'vectormine'). A compact IMPULSE emitter — deliberately distinct from the
// armored, orange-warning damage mine above: a cool-blue charge core caged in a machined gimbal
// cradle, four radial emitter arms riding the equator (the directional-shove motif), and an arming
// pip on a mast that lights when it goes live.
function buildVectorMine(e) {
  const R = Math.max(0.8, Number(e && e.radius) || 1.6);
  const g = new THREE.Group();
  const shell = getMaterial('vmine:shell-v2', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    color: 0x1c2a3a, roughness: 0.5, metalness: 0.66,
    roughnessMap: getTexture('noise:rough', () =>
      makeNoiseTexture({ size: 256, seed: 99, octaves: 4, baseCells: 5, contrast: 1.1, brightness: 0.1 })),
  }), SHARED_MATERIAL_ROLE.HULL));
  const emitterSafe = getMaterial('vmine:emitter:safe', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    name: 'VectorMineEmitterSafe',
    color: 0x27506e, emissive: 0x0a2038, emissiveIntensity: 0.22, roughness: 0.4, metalness: 0.3,
  }), SHARED_MATERIAL_ROLE.HULL));
  const emitterArmed = getMaterial('vmine:emitter:armed', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    name: 'VectorMineEmitterArmed',
    color: 0x5ab4ff, emissive: 0x2a8cff, emissiveIntensity: 1.5, roughness: 0.28, metalness: 0.2,
  }), SHARED_MATERIAL_ROLE.HULL));
  const core = new THREE.Mesh(getGeometry('vmine:core-v2', () => new THREE.OctahedronGeometry(0.44, 0)), shell);
  core.name = 'VectorMineCore';
  g.add(core);
  // Fixed gimbal cradle: two perpendicular machined arcs caging the spinning core — the charge
  // sits in a frame, so it reads as a field generator, not a spinning jewel.
  const gimbalGeo = getGeometry('vmine:gimbal', () =>
    new THREE.TorusGeometry(0.42, 0.038, 6, 22, Math.PI * 0.92));
  const gimbalA = new THREE.Mesh(gimbalGeo, shell);
  gimbalA.name = 'VectorMineGimbalA';
  gimbalA.rotation.z = Math.PI * 0.54;
  g.add(gimbalA);
  const gimbalB = new THREE.Mesh(gimbalGeo, shell);
  gimbalB.name = 'VectorMineGimbalB';
  gimbalB.rotation.set(0, Math.PI / 2, Math.PI * 0.54);
  g.add(gimbalB);
  // Deployed keel + foot: the body visibly sits on something, not floating jewelry.
  const keel = new THREE.Mesh(
    getGeometry('vmine:keel', () => mergeCompatibleGeometries([
      new THREE.CylinderGeometry(0.10, 0.14, 0.16, 8).translate(0, -0.30, 0),
      new THREE.CylinderGeometry(0.22, 0.24, 0.05, 8).translate(0, -0.40, 0),
    ])),
    shell,
  );
  keel.name = 'VectorMineKeel';
  g.add(keel);
  // Emitter arms carry material groups: the blade + root boss stay machined shell while only the
  // nozzle cone takes the armed/safe emitter material — the field lights the tips, not a glowing
  // pinwheel.
  const finGeo = getGeometry('vmine:emitter-v2', () => mergeCompatibleGeometries([
    new THREE.BoxGeometry(0.38, 0.07, 0.15),
    new THREE.CylinderGeometry(0.055, 0.07, 0.11, 6).rotateZ(Math.PI / 2).translate(-0.22, 0, 0),
    new THREE.ConeGeometry(0.065, 0.15, 6).rotateZ(-Math.PI / 2).translate(0.235, 0, 0),
  ], { useGroups: true }));
  const emitters = [];
  for (let i = 0; i < 4; i++) {
    const angle = i * Math.PI / 2;
    const fin = new THREE.Mesh(finGeo, [shell, shell, emitterSafe]);
    fin.name = `VectorMineEmitter_${i + 1}`;
    fin.position.set(Math.cos(angle) * 0.62, 0, Math.sin(angle) * 0.62);
    fin.rotation.y = -angle;
    g.add(fin);
    emitters.push(fin);
  }
  // Arming pip rides a short mast above the cradle — a beacon, not a floating shard.
  const mast = new THREE.Mesh(
    getGeometry('vmine:pip-mast', () => new THREE.CylinderGeometry(0.045, 0.06, 0.10, 6)),
    shell,
  );
  mast.name = 'VectorMinePipMast';
  mast.position.y = 0.30;
  g.add(mast);
  const pip = new THREE.Mesh(getGeometry('vmine:pip', () => new THREE.OctahedronGeometry(0.16, 0)), emitterSafe);
  pip.name = 'VectorMineArmingPip';
  pip.position.y = 0.36;
  g.add(pip);
  emitters.push(pip);
  g.scale.setScalar(R);
  g.userData.kind = 'vectormine';
  g.userData.interactionKind = 'impulse-mine';
  g.userData.visualLanguage = 'radial-impulse-emitter';
  const vmPhase = (hashId(e.id) % 100) / 100 * Math.PI * 2;
  const vmFins = emitters.slice(0, 4); // pip is emitters[4]
  let visualArmed = null;
  g.userData.updateRuntimeState = (entity, now) => {
    const nextArmed = entity?.data?.armed === true;
    const t = Number.isFinite(now) ? now : 0;
    if (nextArmed !== visualArmed) {
      visualArmed = nextArmed;
      for (const m of emitters) {
        m.material = Array.isArray(m.material)
          ? [shell, shell, nextArmed ? emitterArmed : emitterSafe]
          : (nextArmed ? emitterArmed : emitterSafe);
      }
      g.userData.visualArmed = nextArmed;
    }
    // Armed: the radial emitter fins orbit the core — a live field generator visibly spinning —
    // and the arming pip rides a slow bob on top.
    const spin = nextArmed ? t * 0.9 + vmPhase : 0;
    for (let i = 0; i < vmFins.length; i++) {
      const fin = vmFins[i];
      const a = i * Math.PI / 2 + spin;
      fin.position.set(Math.cos(a) * 0.62, 0, Math.sin(a) * 0.62);
      fin.rotation.y = -a;
    }
    pip.position.y = 0.36 + (nextArmed ? Math.sin(t * 3.1 + vmPhase) * 0.05 : 0);
    core.rotation.y = spin * 1.6;
  };
  g.userData.updateRuntimeState(e, 0);
  return g;
}

// Closed-list props (charge, bomb, mass seed, snare anchor) are resident actors: the shape is built
// once at unit size from shared geometry and materials, a live spawn clones its nodes, and bind*()
// gives the clone its own scale and runtime state. No per-body material is ever made.
function chargeStatusMaterials() {
  const safe = getMaterial('charge:status-strip:safe', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    name: 'ImpulseChargeStatusSafe',
    color: 0x293331, emissive: 0x00100b, emissiveIntensity: 0.06,
    roughness: 0.58, metalness: 0.18,
  }), SHARED_MATERIAL_ROLE.HULL));
  const armed = getMaterial('charge:status-strip:armed', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    name: 'ImpulseChargeStatusArmed',
    color: 0xffa23a, emissive: 0xff4a08, emissiveIntensity: 1.1,
    roughness: 0.31, metalness: 0.18,
  }), SHARED_MATERIAL_ROLE.HULL));
  return { safe, armed };
}

function buildImpulseChargeShape() {
  const g = new THREE.Group();
  const shell = getMaterial('charge:shell', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    color: 0x31393e, roughness: 0.54, metalness: 0.64,
  }), SHARED_MATERIAL_ROLE.HULL));
  const ceramic = getMaterial('charge:ceramic-band', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    color: 0xd1c6ab, roughness: 0.77, metalness: 0.04,
  }), SHARED_MATERIAL_ROLE.HULL));
  const { safe } = chargeStatusMaterials();

  const body = new THREE.Mesh(
    getGeometry('charge:body', () => new THREE.CylinderGeometry(0.34, 0.4, 1.15, 12).rotateZ(Math.PI / 2)),
    shell,
  );
  body.name = 'ImpulseChargePressureBody';
  g.add(body);
  for (const x of [-0.42, 0.42]) {
    const collar = new THREE.Mesh(
      getGeometry('charge:ceramic-collar', () => new THREE.TorusGeometry(0.38, 0.055, 6, 14).rotateY(Math.PI / 2)),
      ceramic,
    );
    collar.position.x = x;
    g.add(collar);
  }
  const statusStrip = new THREE.Mesh(
    getGeometry('charge:status-strip', () => new THREE.BoxGeometry(0.5, 0.045, 0.08)),
    safe,
  );
  statusStrip.name = 'ImpulseChargeArmingStrip';
  statusStrip.position.set(0, 0.36, 0);
  g.add(statusStrip);
  const padGeometry = getGeometry('charge:adhesion-pad', () => new THREE.BoxGeometry(0.26, 0.08, 0.22));
  for (const x of [-0.27, 0.27]) {
    const pad = new THREE.Mesh(padGeometry, shell);
    pad.name = 'ImpulseChargeAdhesionPad';
    pad.position.set(x, -0.39, 0);
    g.add(pad);
  }
  g.userData.kind = 'charge';
  g.userData.interactionKind = 'impulse-charge';
  g.userData.visualLanguage = 'sticky-impulse-charge';
  return g;
}

function bindImpulseCharge(g, e) {
  const R = Math.max(0.4, Number(e && e.radius) || 1.2);
  const { safe, armed } = chargeStatusMaterials();
  const body = g.getObjectByName('ImpulseChargePressureBody');
  const statusStrip = g.getObjectByName('ImpulseChargeArmingStrip');
  g.scale.setScalar(R);
  const chargePhase = (hashId(e.id) % 100) / 100 * Math.PI * 2;
  let visualArmed = null;
  g.userData.updateRuntimeState = (entity, now) => {
    const nextArmed = entity?.data?.armed === true;
    const t = Number.isFinite(now) ? now : 0;
    if (nextArmed !== visualArmed) {
      visualArmed = nextArmed;
      statusStrip.material = nextArmed ? armed : safe;
      g.userData.visualArmed = nextArmed;
    }
    // A live charge hums: status strip breathes on x, and the pressure body carries a tiny
    // high-frequency shiver so "armed" reads in silhouette, not just color.
    if (nextArmed) {
      statusStrip.scale.set(1 + Math.sin(t * 4.6 + chargePhase) * 0.12, 1, 1);
      body.position.y = Math.sin(t * 41.0 + chargePhase) * 0.012;
    } else {
      statusStrip.scale.set(0.72, 1, 1);
      body.position.y = 0;
    }
  };
  g.userData.updateRuntimeState(e, 0);
  return g;
}

// PQ-011 / SF-11 deployable anchor Mass Seed (type 'massSeed'). A contained-mass/frame-lock
// device — deliberately NOT a glowing orb: a dense faceted containment core carried by four
// folding frame struts. The struts are the state readout: folded along the hull in flight,
// extending outward as the frame lock spins up, fully deployed while the anchor is live, half
// retracted inside the expiry warning, and folded shut as the seed collapses. Color is redundant
// with silhouette; the expiry countdown lives in the HUD (non-color, non-motion primary).
function massSeedBeaconMaterials() {
  const dim = getMaterial('mseed:beacon:dim', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    name: 'MassSeedBeaconDim',
    color: 0x2a3438, emissive: 0x062026, emissiveIntensity: 0.25, roughness: 0.4, metalness: 0.3,
  }), SHARED_MATERIAL_ROLE.HULL));
  const active = getMaterial('mseed:beacon:active', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    name: 'MassSeedBeaconActive',
    color: 0x9fe8ff, emissive: 0x2fc4ef, emissiveIntensity: 1.2, roughness: 0.3, metalness: 0.2,
  }), SHARED_MATERIAL_ROLE.HULL));
  const warning = getMaterial('mseed:beacon:warning', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    name: 'MassSeedBeaconWarning',
    color: 0xffc35c, emissive: 0xef8a1e, emissiveIntensity: 1.35, roughness: 0.32, metalness: 0.18,
  }), SHARED_MATERIAL_ROLE.HULL));
  return { dim, active, warning };
}

function buildMassSeedShape() {
  const g = new THREE.Group();
  const frame = getMaterial('mseed:frame', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    color: 0x2b3138, roughness: 0.48, metalness: 0.72,
  }), SHARED_MATERIAL_ROLE.HULL));
  const coreMat = getMaterial('mseed:core', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    color: 0x14181f, emissive: 0x0a1626, emissiveIntensity: 0.35, roughness: 0.3, metalness: 0.85,
  }), SHARED_MATERIAL_ROLE.HULL));
  const ringMat = getMaterial('mseed:gyro', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    color: 0x3d4a57, emissive: 0x1a2c40, emissiveIntensity: 0.5, roughness: 0.36, metalness: 0.7,
  }), SHARED_MATERIAL_ROLE.HULL));
  const beaconDim = massSeedBeaconMaterials().dim;
  const chevronMat = getMaterial('mseed:chevron', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    name: 'MassSeedChevron',
    color: 0x6fb7d8, emissive: 0x1f7ea8, emissiveIntensity: 0.8, roughness: 0.4, metalness: 0.25,
  }), SHARED_MATERIAL_ROLE.HULL));

  const core = new THREE.Mesh(getGeometry('mseed:core', () => new THREE.BoxGeometry(0.52, 0.38, 0.52)), coreMat);
  core.name = 'MassSeedContainmentCore';
  g.add(core);

  const ring = new THREE.Mesh(
    getGeometry('mseed:gyro-ring', () => new THREE.TorusGeometry(0.52, 0.045, 6, 18).rotateX(Math.PI / 2)),
    ringMat,
  );
  ring.name = 'MassSeedFrameLockGyro';
  g.add(ring);

  const strutGeometry = getGeometry('mseed:strut', () => new THREE.BoxGeometry(0.46, 0.06, 0.12));
  const pylonGeometry = getGeometry('mseed:pylon', () => new THREE.ConeGeometry(0.09, 0.3, 4));
  for (let i = 0; i < 4; i++) {
    const angle = (i * Math.PI) / 2 + Math.PI / 4;
    const strut = new THREE.Mesh(strutGeometry, frame);
    strut.name = `MassSeedFrameStrut_${i + 1}`;
    strut.userData.anchorAngle = angle;
    g.add(strut);
    if (i < 3) {
      const pylon = new THREE.Mesh(pylonGeometry, frame);
      pylon.name = `MassSeedAnchorPylon_${i + 1}`;
      pylon.userData.anchorAngle = (i * Math.PI * 2) / 3;
      g.add(pylon);
    }
  }

  const beacon = new THREE.Mesh(getGeometry('mseed:beacon', () => new THREE.OctahedronGeometry(0.15, 0)), beaconDim);
  beacon.name = 'MassSeedStatusBeacon';
  beacon.position.y = 0.5;
  g.add(beacon);

  const chevronGeometry = getGeometry('mseed:chevron', () => new THREE.ConeGeometry(0.1, 0.26, 3).rotateZ(Math.PI / 2));
  for (const z of [-0.16, 0.16]) {
    const chevron = new THREE.Mesh(chevronGeometry, chevronMat);
    chevron.name = 'MassSeedTravelChevron';
    chevron.position.set(-0.5, 0, z);
    g.add(chevron);
  }

  g.userData.kind = 'massSeed';
  g.userData.interactionKind = 'anchor-seed';
  g.userData.visualLanguage = 'frame-lock-containment-anchor';
  return g;
}

function bindMassSeed(g, e) {
  const R = Math.max(0.8, Number(e && e.radius) || 1.6);
  const { dim: beaconDim, active: beaconActive, warning: beaconWarning } = massSeedBeaconMaterials();
  const struts = [], pylons = [], chevrons = [];
  const ring = g.getObjectByName('MassSeedFrameLockGyro');
  const beacon = g.getObjectByName('MassSeedStatusBeacon');
  for (const child of g.children) {
    if (child.name.startsWith('MassSeedFrameStrut_')) struts.push(child);
    else if (child.name.startsWith('MassSeedAnchorPylon_')) pylons.push(child);
    else if (child.name === 'MassSeedTravelChevron') chevrons.push(child);
  }
  g.scale.setScalar(R);

  // Phase-driven pose. Wall-clock eases are render-only (the sim contract allows cosmetic render
  // time); all STATE comes from entity.data.massSeedState. No per-frame allocation.
  let lastPhase = null;
  let phaseWallT = 0;
  let phaseStartDeploy = 0;
  let deploy = 0;
  const ease = (t) => { const u = t < 0 ? 0 : t > 1 ? 1 : t; return u * u * (3 - 2 * u); };
  g.userData.updateRuntimeState = (entity, now) => {
    const seedState = entity && entity.data && entity.data.massSeedState;
    const phase = seedState && seedState.phase || 'travel';
    if (phase !== lastPhase) {
      lastPhase = phase;
      phaseWallT = Number.isFinite(now) ? now : 0;
      phaseStartDeploy = deploy;
    }
    const t = Number.isFinite(now) ? Math.max(0, now - phaseWallT) : 1;
    // Strut deployment target per phase: 0 folded (travel/collapse), 1 deployed (locked anchor),
    // partial in the frame-lock spin-up and the expiry warning (an unmistakable silhouette delta).
    let deployTarget = 0;
    let beaconMat = beaconDim;
    let gyroSpin = 0;
    if (phase === 'locking') { deployTarget = 1; beaconMat = beaconDim; gyroSpin = 6; }
    else if (phase === 'active') { deployTarget = 1; beaconMat = beaconActive; }
    else if (phase === 'warning') { deployTarget = 0.82; beaconMat = beaconWarning; }
    // Continue from the last rendered pose, including an unfinished lock ease. Restarting from
    // zero folds the live anchor on activation and makes the warning retract then reopen.
    deploy = phase === 'travel' || phase === 'collapsing'
      ? 0
      : phaseStartDeploy + (deployTarget - phaseStartDeploy) * ease(t / 0.35);
    for (const strut of struts) {
      const a = strut.userData.anchorAngle;
      const radius = 0.34 + deploy * 0.44;
      strut.position.set(Math.cos(a) * radius, 0, Math.sin(a) * radius);
      strut.rotation.y = -a;
      strut.scale.x = 0.72 + deploy * 0.62;
    }
    for (const pylon of pylons) {
      const a = pylon.userData.anchorAngle;
      pylon.position.set(Math.cos(a) * (0.5 + deploy * 0.2), -0.28 - deploy * 0.14, Math.sin(a) * (0.5 + deploy * 0.2));
      pylon.scale.setScalar(Math.max(0.001, deploy));
    }
    ring.rotation.y = gyroSpin > 0 ? t * gyroSpin : 0;
    ring.scale.setScalar(0.9 + deploy * 0.2);
    beacon.material = beaconMat;
    beacon.scale.setScalar(phase === 'warning' ? 1.25 : 1);
    for (const chevron of chevrons) chevron.visible = phase === 'travel';
    g.userData.visualPhase = phase;
  };
  g.userData.updateRuntimeState(e, 0);
  return g;
}

// Payload accent colors for the drift-bomb family — mirrors src/data/bombs.js `visual` fields
// (hex there, integer here). Kept local so visualFactory stays import-light.
const BOMB_ACCENTS = Object.freeze({
  bomb_frag: 0xff8a3a,
  bomb_concussion: 0x39d0ff,
  bomb_singularity: 0x7de8ff,
  bomb_goo: 0x8ac043,
  bomb_emp: 0x8f8dff,
  bomb_thermite: 0xff5a2a,
  bomb_scrambler: 0xd86fff,
  bomb_anchor: 0x2fa898,
});

// Drift-bomb bay (type 'bomb', src/systems/bombs.js). Eight payloads, eight silhouettes —
// color is always redundant with form (the family law: a bomb's job must read from its shape
// before its paint). All share one chassis grammar (dark ordnance shell + payload accent +
// arming pip that lights when the fuze goes live) so the bay reads as one manufacturer:
//   frag        studded drum + nose cone + tail fins      — the classic killing cassette
//   concussion  wide shove drum + heavy rim torus         — the pure-impulse plate
//   singularity dense core + twin counter-gyros           — the neutron slug (gyros spin live)
//   goo         squashed bladder + bands + nozzles        — the tarburst (bladder pulses live)
//   emp         slim spool + stacked coils + whip antenna — the static bomb
//   thermite    vented canister + hot warning band        — the starter
//   scrambler   irregular polyhedron + wild vanes         — the havoc pod
//   anchor      dense box slug + collar rings + pylons    — the ballast
function bombPayloadId(e) { return String(e && e.data && e.data.bombId || 'bomb_frag'); }

function bombPipMaterials(payloadId) {
  const dim = getMaterial('bomb:pip:dim', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    name: 'BombPipDim',
    color: 0x2a3336, emissive: 0x0a1418, emissiveIntensity: 0.18, roughness: 0.5, metalness: 0.2,
  }), SHARED_MATERIAL_ROLE.HULL));
  const accentColor = BOMB_ACCENTS[payloadId] || 0xff8a3a;
  const armed = getMaterial(`bomb:pip:armed:${payloadId}`, () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    name: `BombPipArmed_${payloadId}`,
    color: accentColor, emissive: accentColor, emissiveIntensity: 1.6, roughness: 0.26, metalness: 0.2,
  }), SHARED_MATERIAL_ROLE.HULL));
  return { dim, armed };
}

// Node each payload's arming pip lives on (the bomb's own authored names).
const BOMB_PIP_NODE = Object.freeze({
  bomb_concussion: 'ConcussionPip', bomb_singularity: 'NeutronSlugPip', bomb_goo: 'TarburstPip',
  bomb_emp: 'StaticBombTip', bomb_thermite: 'ThermitePip', bomb_scrambler: 'HavocPip',
  bomb_anchor: 'BallastPip', bomb_frag: 'FragPip',
});

function buildBombShape(payloadId) {
  const g = new THREE.Group();

  const shell = getMaterial('bomb:shell', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    color: 0x272e33, roughness: 0.6, metalness: 0.62,
  }), SHARED_MATERIAL_ROLE.HULL));
  const alloy = getMaterial('bomb:alloy', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    color: 0x6d7478, roughness: 0.42, metalness: 0.8,
  }), SHARED_MATERIAL_ROLE.HULL));
  const { dim } = bombPipMaterials(payloadId);
  const accentColor = BOMB_ACCENTS[payloadId] || 0xff8a3a;
  const accentMat = getMaterial(`bomb:accent:${payloadId}`, () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    name: `BombAccent_${payloadId}`,
    color: accentColor, emissive: accentColor, emissiveIntensity: 0.55, roughness: 0.34, metalness: 0.3,
  }), SHARED_MATERIAL_ROLE.HULL));

  let pip = null;

  switch (payloadId) {
    case 'bomb_concussion': {
      const drum = new THREE.Mesh(
        getGeometry('bomb:conc:drum', () => new THREE.CylinderGeometry(0.56, 0.56, 0.4, 14).rotateZ(Math.PI / 2)),
        shell,
      );
      drum.name = 'ConcussionDrum';
      g.add(drum);
      const rim = new THREE.Mesh(
        getGeometry('bomb:conc:rim', () => new THREE.TorusGeometry(0.55, 0.08, 6, 16).rotateY(Math.PI / 2)),
        alloy,
      );
      rim.name = 'ConcussionRim';
      g.add(rim);
      const seam = new THREE.Mesh(
        getGeometry('bomb:conc:seam', () => new THREE.CylinderGeometry(0.65, 0.65, 0.06, 16).rotateZ(Math.PI / 2)),
        accentMat,
      );
      seam.name = 'ConcussionSeam';
      g.add(seam);
      const faceRing = new THREE.Mesh(
        getGeometry('bomb:conc:face', () => new THREE.CylinderGeometry(0.35, 0.35, 0.45, 14).rotateZ(Math.PI / 2)),
        accentMat,
      );
      faceRing.name = 'ConcussionFaceRing';
      g.add(faceRing);
      const hub = new THREE.Mesh(
        getGeometry('bomb:conc:hub', () => new THREE.CylinderGeometry(0.2, 0.2, 0.5, 10).rotateZ(Math.PI / 2)),
        alloy,
      );
      hub.name = 'ConcussionHub';
      g.add(hub);
      const lugGeo = getGeometry('bomb:conc:lug', () => new THREE.BoxGeometry(0.46, 0.09, 0.12));
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2 + Math.PI / 4;
        const lug = new THREE.Mesh(lugGeo, shell);
        lug.name = `ConcussionLug_${i + 1}`;
        lug.position.set(0, Math.sin(a) * 0.58, Math.cos(a) * 0.58);
        lug.rotation.x = -a;
        g.add(lug);
      }
      const fuse = new THREE.Mesh(
        getGeometry('bomb:conc:fuse', () => new THREE.CylinderGeometry(0.11, 0.14, 0.14, 8)),
        alloy,
      );
      fuse.name = 'ConcussionFuse';
      fuse.position.y = 0.65;
      g.add(fuse);
      pip = new THREE.Mesh(getGeometry('bomb:conc:pip', () => new THREE.CylinderGeometry(0.075, 0.075, 0.07, 8)), dim);
      pip.name = 'ConcussionPip';
      pip.position.y = 0.74;
      g.add(pip);
      break;
    }
    case 'bomb_singularity': {
      const core = new THREE.Mesh(
        getGeometry('bomb:sing:core', () => new THREE.OctahedronGeometry(0.34, 0)),
        getMaterial('bomb:sing:coremat', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
          name: 'NeutronSlugCore',
          color: 0x14202e, emissive: 0x123a52, emissiveIntensity: 0.8, roughness: 0.25, metalness: 0.85,
        }), SHARED_MATERIAL_ROLE.HULL)),
      );
      core.name = 'NeutronSlugCore';
      g.add(core);
      const gyroGeo = getGeometry('bomb:sing:gyro', () => new THREE.TorusGeometry(0.52, 0.035, 6, 20));
      const gyroA = new THREE.Mesh(gyroGeo, alloy);
      gyroA.name = 'NeutronSlugGyroA';
      gyroA.rotation.x = Math.PI / 2;
      g.add(gyroA);
      const gyroB = new THREE.Mesh(gyroGeo, alloy);
      gyroB.name = 'NeutronSlugGyroB';
      g.add(gyroB);
      pip = new THREE.Mesh(getGeometry('bomb:sing:pip', () => new THREE.OctahedronGeometry(0.12, 0)), dim);
      pip.name = 'NeutronSlugPip';
      pip.position.y = 0.62;
      g.add(pip);
      break;
    }
    case 'bomb_goo': {
      const bladder = new THREE.Mesh(
        getGeometry('bomb:goo:bladder', () => new THREE.SphereGeometry(0.42, 14, 10)),
        getMaterial('bomb:goo:shell', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
          color: 0x3d4a2c, roughness: 0.72, metalness: 0.08,
        }), SHARED_MATERIAL_ROLE.HULL)),
      );
      bladder.name = 'TarburstBladder';
      bladder.scale.set(1.15, 0.8, 1.15);
      g.add(bladder);
      const bandGeo = getGeometry('bomb:goo:band', () => new THREE.TorusGeometry(0.44, 0.05, 6, 16).rotateX(Math.PI / 2));
      for (const y of [-0.16, 0.16]) {
        const band = new THREE.Mesh(bandGeo, alloy);
        band.name = 'TarburstBand';
        band.position.y = y;
        band.scale.setScalar(1.08 - Math.abs(y));
        g.add(band);
      }
      const nozzleGeo = getGeometry('bomb:goo:nozzle', () => new THREE.ConeGeometry(0.09, 0.24, 6));
      for (let i = 0; i < 3; i++) {
        const a = (i * Math.PI * 2) / 3 + 0.5;
        const nozzle = new THREE.Mesh(nozzleGeo, accentMat);
        nozzle.name = `TarburstNozzle_${i + 1}`;
        nozzle.position.set(Math.cos(a) * 0.38, -0.42, Math.sin(a) * 0.38);
        nozzle.rotation.x = Math.PI;
        g.add(nozzle);
      }
      pip = new THREE.Mesh(getGeometry('bomb:goo:pip', () => new THREE.SphereGeometry(0.1, 8, 6)), dim);
      pip.name = 'TarburstPip';
      pip.position.y = 0.4;
      g.add(pip);
      break;
    }
    case 'bomb_emp': {
      const spool = new THREE.Mesh(
        getGeometry('bomb:emp:spool', () => new THREE.CylinderGeometry(0.22, 0.22, 1.0, 10).rotateZ(Math.PI / 2)),
        shell,
      );
      spool.name = 'StaticBombSpool';
      g.add(spool);
      const coilGeo = getGeometry('bomb:emp:coil', () => new THREE.TorusGeometry(0.3, 0.05, 6, 16).rotateY(Math.PI / 2));
      for (const x of [-0.28, 0, 0.28]) {
        const coil = new THREE.Mesh(coilGeo, accentMat);
        coil.name = 'StaticBombCoil';
        coil.position.x = x;
        g.add(coil);
      }
      const whip = new THREE.Mesh(
        getGeometry('bomb:emp:whip', () => new THREE.CylinderGeometry(0.018, 0.018, 0.6, 5)),
        alloy,
      );
      whip.name = 'StaticBombWhip';
      whip.position.y = 0.5;
      g.add(whip);
      const tip = new THREE.Mesh(getGeometry('bomb:emp:tip', () => new THREE.SphereGeometry(0.07, 8, 6)), dim);
      tip.name = 'StaticBombTip';
      tip.position.y = 0.82;
      g.add(tip);
      pip = tip;
      break;
    }
    case 'bomb_thermite': {
      const can = new THREE.Mesh(
        getGeometry('bomb:therm:can', () => new THREE.CylinderGeometry(0.34, 0.34, 0.9, 12).rotateZ(Math.PI / 2)),
        shell,
      );
      can.name = 'ThermiteCanister';
      g.add(can);
      const band = new THREE.Mesh(
        getGeometry('bomb:therm:band', () => new THREE.TorusGeometry(0.36, 0.06, 6, 16).rotateY(Math.PI / 2)),
        accentMat,
      );
      band.name = 'ThermiteWarningBand';
      g.add(band);
      const ventGeo = getGeometry('bomb:therm:vent', () => new THREE.BoxGeometry(0.34, 0.05, 0.2));
      for (let i = 0; i < 4; i++) {
        const a = i * Math.PI / 2 + Math.PI / 4;
        const vent = new THREE.Mesh(ventGeo, alloy);
        vent.name = `ThermiteVentFin_${i + 1}`;
        vent.position.set(0, Math.sin(a) * 0.4, Math.cos(a) * 0.4);
        vent.rotation.x = -a;
        g.add(vent);
      }
      pip = new THREE.Mesh(getGeometry('bomb:therm:pip', () => new THREE.BoxGeometry(0.14, 0.05, 0.14)), dim);
      pip.name = 'ThermitePip';
      pip.position.x = 0.52;
      g.add(pip);
      break;
    }
    case 'bomb_scrambler': {
      const body = new THREE.Mesh(
        getGeometry('bomb:scr:body', () => new THREE.IcosahedronGeometry(0.36, 0)),
        shell,
      );
      body.name = 'HavocPodBody';
      g.add(body);
      const vaneGeo = getGeometry('bomb:scr:vane', () => new THREE.BoxGeometry(0.52, 0.05, 0.16));
      const angles = [0.4, 2.4, 4.3];
      for (let i = 0; i < 3; i++) {
        const a = angles[i];
        const vane = new THREE.Mesh(vaneGeo, accentMat);
        vane.name = `HavocVane_${i + 1}`;
        vane.position.set(Math.cos(a) * 0.42, Math.sin(a * 1.7) * 0.3, Math.sin(a) * 0.42);
        vane.rotation.set(a * 0.6, -a, a * 0.3);
        g.add(vane);
      }
      pip = new THREE.Mesh(getGeometry('bomb:scr:pip', () => new THREE.TetrahedronGeometry(0.12, 0)), dim);
      pip.name = 'HavocPip';
      pip.position.y = 0.48;
      g.add(pip);
      break;
    }
    case 'bomb_anchor': {
      const slug = new THREE.Mesh(
        getGeometry('bomb:anch:slug', () => new THREE.BoxGeometry(0.62, 0.5, 0.62)),
        getMaterial('bomb:anch:mat', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
          color: 0x1b2426, roughness: 0.38, metalness: 0.9,
        }), SHARED_MATERIAL_ROLE.HULL)),
      );
      slug.name = 'BallastSlug';
      g.add(slug);
      const collarGeo = getGeometry('bomb:anch:collar', () => new THREE.TorusGeometry(0.4, 0.07, 6, 14).rotateX(Math.PI / 2));
      for (const y of [-0.18, 0.18]) {
        const collar = new THREE.Mesh(collarGeo, alloy);
        collar.name = 'BallastCollar';
        collar.position.y = y;
        g.add(collar);
      }
      const pylonGeo = getGeometry('bomb:anch:pylon', () => new THREE.ConeGeometry(0.11, 0.3, 4));
      for (let i = 0; i < 4; i++) {
        const a = i * Math.PI / 2;
        const pylon = new THREE.Mesh(pylonGeo, accentMat);
        pylon.name = `BallastPylon_${i + 1}`;
        pylon.position.set(Math.cos(a) * 0.5, -0.34, Math.sin(a) * 0.5);
        pylon.rotation.x = Math.PI;
        g.add(pylon);
      }
      pip = new THREE.Mesh(getGeometry('bomb:anch:pip', () => new THREE.BoxGeometry(0.16, 0.07, 0.16)), dim);
      pip.name = 'BallastPip';
      pip.position.y = 0.36;
      g.add(pip);
      break;
    }
    default: {
      // bomb_frag — the classic studded drum.
      const drum = new THREE.Mesh(
        getGeometry('bomb:frag:drum', () => new THREE.CylinderGeometry(0.32, 0.32, 0.95, 12).rotateZ(Math.PI / 2)),
        shell,
      );
      drum.name = 'FragCassetteDrum';
      g.add(drum);
      const nose = new THREE.Mesh(
        getGeometry('bomb:frag:nose', () => new THREE.ConeGeometry(0.32, 0.34, 12).rotateZ(-Math.PI / 2)),
        alloy,
      );
      nose.name = 'FragCassetteNose';
      nose.position.x = 0.64;
      g.add(nose);
      const studGeo = getGeometry('bomb:frag:stud', () => new THREE.BoxGeometry(0.1, 0.09, 0.09));
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3;
        const stud = new THREE.Mesh(studGeo, accentMat);
        stud.name = `FragStud_${i + 1}`;
        stud.position.set(Math.sin(a * 2) * 0.2, Math.sin(a) * 0.34, Math.cos(a) * 0.34);
        stud.rotation.y = -a;
        g.add(stud);
      }
      const finGeo = getGeometry('bomb:frag:fin', () => new THREE.BoxGeometry(0.26, 0.04, 0.2));
      for (let i = 0; i < 4; i++) {
        const a = i * Math.PI / 2;
        const fin = new THREE.Mesh(finGeo, alloy);
        fin.name = `FragTailFin_${i + 1}`;
        fin.position.set(-0.5, Math.sin(a) * 0.3, Math.cos(a) * 0.3);
        fin.rotation.x = -a;
        g.add(fin);
      }
      pip = new THREE.Mesh(getGeometry('bomb:frag:pip', () => new THREE.CylinderGeometry(0.09, 0.09, 0.08, 8)), dim);
      pip.name = 'FragPip';
      pip.position.set(-0.3, 0.38, 0);
      g.add(pip);
      break;
    }
  }

  g.userData.kind = 'bomb';
  g.userData.interactionKind = 'drift-bomb';
  g.userData.payloadId = payloadId;
  g.userData.visualLanguage = `drift-bomb-${payloadId}`;
  return g;
}

function bindBomb(g, e) {
  const payloadId = g.userData.payloadId;
  const R = Math.max(0.6, Number(e && e.data && e.data.visualRadius) || 1.4);
  const { dim, armed } = bombPipMaterials(payloadId);
  const pip = g.getObjectByName(BOMB_PIP_NODE[payloadId] || BOMB_PIP_NODE.bomb_frag);
  let animate = null;
  if (payloadId === 'bomb_singularity') {
    const gyroA = g.getObjectByName('NeutronSlugGyroA'), gyroB = g.getObjectByName('NeutronSlugGyroB');
    const core = g.getObjectByName('NeutronSlugCore');
    animate = (now) => {
      const t = Number.isFinite(now) ? now * 0.001 : 0;
      gyroA.rotation.z = t * 3.1;
      gyroB.rotation.x = Math.PI / 2 + t * 2.2;
      core.rotation.y = t * 1.4;
    };
  } else if (payloadId === 'bomb_goo') {
    const bladder = g.getObjectByName('TarburstBladder');
    animate = (now) => {
      const t = Number.isFinite(now) ? now * 0.001 : 0;
      bladder.scale.set(1.15 + Math.sin(t * 5) * 0.05, 0.8 - Math.sin(t * 5) * 0.04, 1.15 + Math.sin(t * 5) * 0.05);
    };
  }
  g.scale.setScalar(R);
  let visualArmed = null;
  g.userData.updateRuntimeState = (entity, now) => {
    if (animate) animate(now);
    const nextArmed = entity?.data?.armed === true;
    if (nextArmed === visualArmed) return;
    visualArmed = nextArmed;
    if (pip) pip.material = nextArmed ? armed : dim;
    if (pip) pip.scale.setScalar(nextArmed ? 1.18 : 1);
    g.userData.visualArmed = nextArmed;
  };
  g.userData.updateRuntimeState(e, 0);
  return g;
}

// PQ-030 Transverse Snare endpoint. The two compact forged brackets use both hue and silhouette
// (square A / diamond B) so the line remains parseable under color-vision deficiency and reduced
// effects. The cable itself is rendered by the existing Massline ribbon owner.
function snareEndpoint(e) { return String(e && e.data && e.data.endpoint || 'A'); }
function snareRadius(e) { return Math.max(0.8, Number(e && e.radius) || 2.4); }

// Built at unit size; the clone's root scale carries the entity radius (every child is linear in R).
function buildMasslineSnareAnchorShape(endpoint) {
  const R = 1;
  const accent = endpoint === 'B' ? 0xffb45f : 0x7de0ff;
  const g = new THREE.Group();
  const frame = getMaterial('snare-anchor:frame', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    color: 0x28323a, roughness: 0.5, metalness: 0.78,
  }), SHARED_MATERIAL_ROLE.HULL));
  const glow = getMaterial(`snare-anchor:glow:${endpoint}`, () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    color: accent, emissive: accent, emissiveIntensity: 1.7, roughness: 0.24, metalness: 0.45,
  }), SHARED_MATERIAL_ROLE.HULL));
  const core = new THREE.Mesh(
    getGeometry('snare-anchor:core', () => new THREE.CylinderGeometry(0.42, 0.5, 0.28, 8)),
    frame,
  );
  core.scale.setScalar(R);
  g.add(core);
  const railGeo = getGeometry('snare-anchor:rail', () => new THREE.BoxGeometry(1.35, 0.18, 0.18));
  const railA = new THREE.Mesh(railGeo, frame);
  const railB = new THREE.Mesh(railGeo, frame);
  railA.position.z = 0.48 * R;
  railB.position.z = -0.48 * R;
  railA.scale.setScalar(R);
  railB.scale.setScalar(R);
  g.add(railA, railB);
  const signal = new THREE.Mesh(
    getGeometry('snare-anchor:signal', () => new THREE.TorusGeometry(0.56, 0.07, 5, 16)),
    glow,
  );
  signal.rotation.x = Math.PI / 2;
  signal.position.y = 0.2 * R;
  signal.scale.setScalar(R);
  g.add(signal);
  if (endpoint === 'B') g.rotation.y = Math.PI / 4;
  g.userData.kind = 'masslineSnareAnchor';
  g.userData.endpoint = endpoint;
  return g;
}

function bindMasslineSnareAnchor(g, e) {
  g.scale.setScalar(snareRadius(e));
  return g;
}

// A Circuit hive node is a rooted sac, not the fighter it was spawned as.
function buildCircuitNode(e) {
  const g = new THREE.Group();
  const R = Math.max(4, (e && e.radius) || 8);
  const flesh = cloneMaterialPreservingShaderHooks(emissiveMaterial('#d2642a', 0.9));
  const rootMat = cloneMaterialPreservingShaderHooks(emissiveMaterial('#6a3418', 0.4));
  const bulb = new THREE.Mesh(
    getGeometry('circuit-node:bulb', () => new THREE.SphereGeometry(0.62, 18, 14)),
    flesh,
  );
  bulb.name = 'circuit-node';
  bulb.scale.set(R * 1.15, R * 0.82, R * 1.15);
  bulb.position.y = R * 0.55;
  g.add(bulb);
  const stalk = new THREE.Mesh(
    getGeometry('circuit-node:root', () => new THREE.CylinderGeometry(0.22, 0.46, 1, 8)),
    rootMat,
  );
  stalk.scale.set(R, R * 0.7, R);
  stalk.position.y = R * 0.15;
  g.add(stalk);
  g.userData.kind = 'ship';
  g.userData.visualLanguage = 'circuit-node';
  return g;
}

// The commander wears a dorsal gold crown diamond above the hull instead of a floor ring
// (no rings around things, owner 2026-11-23).
function markCircuitCommander(mesh, e) {
  const R = Math.max(4, (e && e.radius) || 12);
  const crown = new THREE.Mesh(
    getGeometry('circuit-commander:crown', () => new THREE.OctahedronGeometry(0.32, 0).scale(1, 1.5, 1)),
    cloneMaterialPreservingShaderHooks(emissiveMaterial('#ffd27a', 2.2)),
  );
  crown.name = 'circuit-commander';
  crown.position.y = R * 0.75;
  crown.scale.setScalar(R);
  mesh.add(crown);
  return mesh;
}

function buildFallback(e) {
  const root = new THREE.Group();
  root.name = `VisualBuildFailed_${e && e.type || 'unknown'}`;
  root.visible = false;
  root.userData.visualBuildFailed = true;
  root.userData.failedEntityType = e && e.type || 'unknown';
  // A builder throw on a gate-bound contact would otherwise sit 'missing' forever and
  // hold flight-ready hostage; stamp the terminal fail-closed identity like
  // unavailableVisual so the readiness scan releases it.
  root.userData.authoredAssetState = 'unavailable';
  root.userData.authoredVisualRoot = 'none-build-failed';
  return root;
}

// The Circuit hold and the reach gate are a circle the ship stands inside, not a post.
// The band sits on the gameplay radius. A small buoy marks the center.
function buildCircuitZone(e, ringRadius) {
  const g = new THREE.Group();
  const band = Math.max(1.6, ringRadius * 0.045);
  const inner = Math.max(1, ringRadius - band);
  const ring = new THREE.Mesh(
    getGeometry(`circuit-zone:${inner}:${ringRadius}`, () => new THREE.RingGeometry(inner, ringRadius, 72)),
    (() => {
      const mat = cloneMaterialPreservingShaderHooks(emissiveMaterial('#ffb03a', 1.6));
      mat.side = THREE.DoubleSide;
      return mat;
    })(),
  );
  ring.name = 'circuit-zone';
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.35;
  g.add(ring);
  g.add(buildBeacon({ id: e && e.id, radius: 8, data: {} }));
  g.userData.kind = 'beacon';
  g.userData.interactionKind = 'beacon';
  g.userData.visualLanguage = 'circuit-zone';
  g.userData.animated = true;
  return g;
}

// Route/nav buoy: a mast + fins + head lens scaled to the entity radius (lane beacons ~14,
// story buoys ~5). Lane beacons carry data.laneBeaconDead — the OFFLINE tell is a dark unlit
// lens so the dropout reads before the drive drops, matching the scanner label's contract.
// Live beacons blink amber via the shared animateStation driver hosted on the mast mesh.
function buildBeacon(e) {
  const ringRadius = e && e.data && e.data.circuitMark === true ? Number(e.data.ringRadius) : 0;
  if (ringRadius > 4) return buildCircuitZone(e, ringRadius);
  const R = Math.max(1, (e && e.radius) || 10);
  const dead = !!(e && e.data && e.data.laneBeaconDead);
  const g = new THREE.Group();
  const hull = getMaterial('beacon:hull', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    color: 0x2c343c, roughness: 0.55, metalness: 0.7,
  }), SHARED_MATERIAL_ROLE.HULL));
  const mast = new THREE.Mesh(
    getGeometry('beacon:mast', () => new THREE.CylinderGeometry(0.07, 0.11, 1.5, 8)),
    hull,
  );
  g.add(mast);
  const base = new THREE.Mesh(
    getGeometry('beacon:base', () => new THREE.CylinderGeometry(0.3, 0.42, 0.2, 8)),
    hull,
  );
  base.position.y = -0.72;
  g.add(base);
  for (const side of [-1, 1]) {
    const fin = new THREE.Mesh(
      getGeometry('beacon:fin', () => new THREE.BoxGeometry(0.04, 0.3, 0.5)),
      getMaterial('beacon:fin', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
        color: 0x1d2733, roughness: 0.4, metalness: 0.85, emissive: 0x16324a, emissiveIntensity: 0.2,
      }), SHARED_MATERIAL_ROLE.HULL)),
    );
    fin.position.set(side * 0.26, 0.05, 0);
    g.add(fin);
  }
  const lens = new THREE.Mesh(
    getGeometry('beacon:lens', () => new THREE.SphereGeometry(0.24, 12, 10)),
    dead
      ? getMaterial('beacon:lens:dead', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
          color: 0x23272c, roughness: 0.6, metalness: 0.3, emissive: 0x11151a, emissiveIntensity: 0.2,
        }), SHARED_MATERIAL_ROLE.HULL))
      : cloneMaterialPreservingShaderHooks(emissiveMaterial('#ffb03a', 3.2)),
  );
  lens.position.y = 0.86;
  g.add(lens);
  if (!dead) {
    lens.userData.blink = { phase: (hashId(e && e.id) % 97) / 97, hz: 0.55, base: 3.2 };
    lens.userData.spacefaceTags = { damageRole: 'navLight', vfxRole: 'navBlinker' };
    animateStation(mast, [lens]);
  }
  g.scale.setScalar(R);
  g.userData.kind = 'beacon';
  g.userData.interactionKind = 'beacon';
  g.userData.visualLanguage = 'route-nav-buoy';
  g.userData.animated = !dead;
  return g;
}

// Lane traffic (type 'freighter') is closed-form route furniture: it has no defId, no team and no
// fittings, so it cannot ride the ship path raw — a default kestrel in player cyan would read as a
// friendly fighter. Wrap it as a neutral-team Mule hauler: the same silhouette the manufactured
// routes are described by, in a neutral gray instead of the player's palette.
//
// The build seeds its deck-scatter/paint layout with hashId(id) — unbounded per entity, so every
// hauler's merged static-batch geometry is byte-unique and a mid-round spawn owes a first-draw
// upload inside the fight. Bound the layout identity to LANE_FREIGHTER_VARIANTS instead: the warm
// exemplar builds one representative mule, its merged buffers are shared+cached, and a live
// hauler's first draw is all resident memory. Variety stays visible (8 distinct layouts), just
// finite — the same contract the asteroid field already keeps (5 displacement variants/rock type).
const LANE_FREIGHTER_VARIANTS = 8;
function laneTrafficVisualEntity(e) {
  const data = (e && e.data) || {};
  const variant = Number.isFinite(Number(data.laneVariant))
    ? Math.abs(data.laneVariant | 0) % LANE_FREIGHTER_VARIANTS
    : hashId(e && e.id) % LANE_FREIGHTER_VARIANTS;
  return {
    ...e,
    id: `lane-freighter-variant:${variant}`,
    team: 2,
    data: { ...data, defId: data.defId || 'ship_mule' },
  };
}

// FB-075 — volatile cargo reads as a pressure vessel, with a physical warning band
// that distinguishes the hazard class without making the whole shell glow.
const VOLATILE_LAMP_COLOR = Object.freeze({
  // keyed by class id and by the stamped lamp name — the sim writes both
  explosive: 0xffb340, corrosive: 0x7dd66a, superdense: 0xa77dff, cryogenic: 0x8fe1fa,
  amber: 0xffb340, green: 0x7dd66a, violet: 0xa77dff, cyan: 0x8fe1fa, red: 0xff5c4a,
  default: 0xffb340,
});

function volatileLampColor(e) {
  const data = e && e.data;
  return VOLATILE_LAMP_COLOR[data?.volatileClass]
    || VOLATILE_LAMP_COLOR[data?.volatileLamp]
    || VOLATILE_LAMP_COLOR.default;
}

function volatileFallbackTexture() {
  return getTexture('payload:volatile:white-map', () => {
    const texture = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.needsUpdate = true;
    return texture;
  });
}

function applyVolatileSurface(material, texture) {
  material.map = texture;
  material.color.setRGB(1, 1, 1);
  material.roughness = 0.68;
  material.metalness = 0.35;
  material.emissiveIntensity = 0;
}

function volatileBottleMaterial() {
  return getMaterial('payload:volatile:shell', () => {
    const surface = getReadyVolatileSurface();
    const material = stampSharedMaterialRole(new THREE.MeshStandardMaterial({
      // Keep the map shader while decoding; the physical band carries the class color even
      // when the image fails, instead of turning the entire vessel into a neon warning lamp.
      map: surface || volatileFallbackTexture(), color: 0x898f91, roughness: 0.68, metalness: 0.35,
      emissiveIntensity: 0,
    }), SHARED_MATERIAL_ROLE.HULL);
    if (surface) applyVolatileSurface(material, surface);
    else _pendingVolatileMaterials.add(material);
    return material;
  });
}

function volatileContainmentGeometry(lamp) {
  const base = getGeometry('payload:volatile:containment-base', () => {
    // The three straps seat against the unchanged .68/.78-radius shell; the flanges
    // and valve remain within the entity's unit-radius collision envelope.
    const parts = [
      new THREE.TorusGeometry(0.902, 0.035, 4, 20),
      new THREE.TorusGeometry(0.902, 0.035, 4, 20).rotateY(Math.PI / 2),
      new THREE.TorusGeometry(0.902, 0.035, 4, 20).rotateX(Math.PI / 2),
    ];
    for (const sign of [-1, 1]) {
      parts.push(new THREE.CylinderGeometry(0.17, 0.17, 0.12, 8)
        .rotateZ(Math.PI / 2).translate(sign * 0.87, 0, 0));
    }
    const valveStart = parts.length;
    parts.push(
      new THREE.CylinderGeometry(0.075, 0.075, 0.10, 6).rotateZ(Math.PI / 2).translate(0.93, 0, 0),
      new THREE.BoxGeometry(0.04, 0.24, 0.07).translate(0.96, 0, 0),
    );
    const warningRanges = [];
    let offset = 0;
    for (let i = 0; i < parts.length; i++) {
      const count = parts[i].attributes.position.count;
      const color = new THREE.Color(i < valveStart ? 0x73818b : 0x16232c);
      const colors = new Float32Array(count * 3);
      for (let j = 0; j < colors.length; j += 3) color.toArray(colors, j);
      parts[i].setAttribute('color', new THREE.BufferAttribute(colors, 3));
      if (i === 2 || i === parts.length - 1) warningRanges.push([offset, offset + count]);
      offset += count;
    }
    const merged = mergeCompatibleGeometries(parts);
    for (const part of parts) part.dispose();
    merged.userData.warningRanges = warningRanges;
    return merged;
  });
  return getGeometry(`payload:volatile:containment:${lamp}`, () => {
    const geometry = new THREE.BufferGeometry();
    geometry.setIndex(base.index);
    for (const [name, attribute] of Object.entries(base.attributes)) {
      geometry.setAttribute(name, name === 'color' ? attribute.clone() : attribute);
    }
    const colors = geometry.getAttribute('color');
    const paint = new THREE.Color(lamp);
    for (const [start, end] of base.userData.warningRanges) {
      for (let i = start; i < end; i++) colors.setXYZ(i, paint.r, paint.g, paint.b);
    }
    return geometry;
  });
}

function buildVolatilePod(e) {
  const R = Math.max(1, (e && e.radius) || 3);
  const g = new THREE.Group();
  const lamp = volatileLampColor(e);
  const bottle = new THREE.Mesh(
    getGeometry('payload:volatile:pressure-shell', () => new THREE.SphereGeometry(0.68 / 0.78, 20, 12)),
    volatileBottleMaterial(),
  );
  bottle.name = 'VolatilePod_Bottle';
  // Motion owns child zero, so keep the containment fittings under the bottle.
  const cage = new THREE.Mesh(volatileContainmentGeometry(lamp),
    getMaterial('payload:volatile:containment', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
      color: 0xffffff, vertexColors: true, roughness: 0.5, metalness: 0.68,
    }), SHARED_MATERIAL_ROLE.HULL)));
  cage.name = 'VolatilePod_ContainmentAndValve';
  bottle.add(cage);
  g.add(bottle);
  g.scale.setScalar(R);
  g.userData.kind = e && e.type === 'pickup' ? 'pickup' : 'payload';
  g.userData.interactionKind = g.userData.kind;
  g.userData.visualLanguage = 'volatile-pressure-bottle';
  g.userData.pickupRole = PICKUP_ROLE.VOLATILE;
  g.userData.animated = true;
  return g;
}

// ---------------------------------------------------------------------------------------------
// W-BLOOM-LOW REMAINS — a brood death leaves latchable ammunition, and the kind IS the read:
// throw selection happens at glance range (the sac splashes, the leech pins, the eel whips,
// the plate is just heavy). Every kind keeps the payload interaction contract — userData.kind
// and interactionKind 'payload', pickupRole POD, the ordnance tumble — so latch, hold and
// release flow through the same machinery as the sealed canister; only silhouette and paint
// are family-authored. Children are shared-cached primitives in deterministic poses (no RNG,
// no wall clock); paint is the dying family's own bodyColor/bodyEmissive so the remain reads
// as a piece of the thing it was. A kind with no authored recipe falls through to the generic
// canister — the body still latches, throws and retires.
// ---------------------------------------------------------------------------------------------

// kind -> family: `remains.kind` is authored once per family (swarmBroodIssues validates the
// spec), so the kind alone resolves the family paint — base roster plus the late folds.
const REMAIN_FAMILY_OF_KIND = (() => {
  const map = new Map();
  for (const family of [...SWARM_BROOD_FAMILIES, ...SWARM_BROOD_LATE_FAMILIES]) {
    const kind = family && family.remains && family.remains.kind;
    if (kind && !map.has(kind)) map.set(kind, family);
  }
  return map;
})();

function broodRemainFamily(e, kind) {
  const familyId = e && e.data && e.data.broodRemain && e.data.broodRemain.familyId;
  return swarmBroodFamily(familyId) || swarmBroodLateFamily(familyId)
    || REMAIN_FAMILY_OF_KIND.get(kind) || null;
}

function remainChannel(family, slot, fallback) {
  const c = family && Array.isArray(family[slot]) && family[slot].length === 3 ? family[slot] : fallback;
  return new THREE.Color(c[0], c[1], c[2]);
}

// Carapace/skin paint for the remain's main mass — the family's own colors. Facets are
// baked into the low-poly geometry below rather than minting a second FLAT_SHADED program
// permutation at the first corpse: baked normals read the same once the shard is on field.
function remainShellMaterial(kind, family) {
  const col = remainChannel(family, 'bodyColor', [0.42, 0.38, 0.3]);
  const emi = remainChannel(family, 'bodyEmissive', [0, 0, 0]);
  return getMaterial(`remain:${kind}:shell:${col.getHexString()}:${emi.getHexString()}`,
    () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
      color: col.clone().multiplyScalar(0.72), emissive: emi, emissiveIntensity: 0.09, // more glow than this hides the facets
      roughness: 0.74, metalness: 0.12,
      userData: { spacefaceBakedFacets: true },
    }), SHARED_MATERIAL_ROLE.HULL));
}

// The hot spot a kind's authored consequence earns (the sac's bloom bead). Shared-cache,
// keyed on the resolved emissive so a family retune cannot paint a stale recipe.
function remainGlowMaterial(kind, family, intensity) {
  const emi = remainChannel(family, 'bodyEmissive', [0.3, 0.6, 0.3]);
  return getMaterial(`remain:${kind}:glow:${emi.getHexString()}:${intensity}`,
    () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
      color: emi.clone().multiplyScalar(0.35), emissive: emi, emissiveIntensity: intensity,
      roughness: 0.5, metalness: 0.05,
    }), SHARED_MATERIAL_ROLE.HULL));
}

// Silicate glass: the grazer's shell reads through, not just lit — translucent and sharp.
function remainGlassMaterial(kind, family) {
  const col = remainChannel(family, 'bodyColor', [0.55, 0.62, 0.58]);
  const emi = remainChannel(family, 'bodyEmissive', [0.2, 0.3, 0.26]);
  return getMaterial(`remain:${kind}:glass:${col.getHexString()}:${emi.getHexString()}`,
    () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
      color: col, emissive: emi, emissiveIntensity: 0.6,
      roughness: 0.14, metalness: 0.05, transparent: true, opacity: 0.5,
      userData: { spacefaceBakedFacets: true },
    }), SHARED_MATERIAL_ROLE.HULL));
}

function bakeFacetedGeometry(geometry) {
  if (!geometry || !geometry.isBufferGeometry) return geometry;
  const nonIndexed = geometry.index && typeof geometry.toNonIndexed === 'function'
    ? geometry.toNonIndexed()
    : geometry;
  if (nonIndexed !== geometry && typeof geometry.dispose === 'function') geometry.dispose();
  if (typeof nonIndexed.deleteAttribute === 'function') nonIndexed.deleteAttribute('normal');
  if (typeof nonIndexed.computeVertexNormals === 'function') nonIndexed.computeVertexNormals();
  return nonIndexed;
}

function remainMesh(parent, geoKey, geoBuild, material, name, pos, rotY, extra = null) {
  const baked = material && material.userData && material.userData.spacefaceBakedFacets === true;
  const facetedBuild = () => (baked ? bakeFacetedGeometry(geoBuild()) : geoBuild());
  const m = new THREE.Mesh(getGeometry(geoKey, facetedBuild), material);
  m.name = name;
  if (pos) m.position.set(pos[0], pos[1], pos[2]);
  if (extra && extra.rotation) m.rotation.set(extra.rotation[0], extra.rotation[1], extra.rotation[2]);
  else if (rotY != null) m.rotation.y = rotY;
  if (extra && extra.scale) m.scale.set(extra.scale[0], extra.scale[1], extra.scale[2]);
  parent.add(m);
  return m;
}

// PERF-03: these payload groups' leaves never move relative to their root — the ordnance
// tumble and every intake/scoop pose writer transforms the group, no leaf — so every
// same-material leaf batch bakes into one content-keyed merged geometry (shared across
// same-spec entities, like the primitive cache). The authored leaf meshes stay mounted,
// hidden: each body still reads as its composed pieces to any presenter that walks the
// recipe, while the field pays one draw per material per body instead of one per leaf.
// Transparent glass keeps its own leaves — batch candidates already exclude it.
function consolidateStaticGroupDrawCalls(g) {
  g.updateMatrixWorld(true);
  const groups = new Map();
  for (const child of g.children) {
    if (!isBatchCandidate(child)) continue;
    const key = batchKey(child, g);
    let rec = groups.get(key);
    if (!rec) {
      rec = { parent: g, material: child.material, renderOrder: child.renderOrder || 0, meshes: [], vertexCount: 0 };
      groups.set(key, rec);
    }
    rec.meshes.push(child);
    const pos = child.geometry.getAttribute('position');
    rec.vertexCount += child.geometry.index ? child.geometry.index.count : (pos ? pos.count : 0);
  }
  for (const rec of groups.values()) {
    if (rec.meshes.length < BATCH_MIN_MESHES || rec.vertexCount <= 0) continue;
    let mergedMesh;
    try {
      const geometry = mergeMeshGeometries(rec);
      if (!geometry) continue;
      mergedMesh = new THREE.Mesh(geometry, rec.material);
      retainStaticBatchGeometryForObject(mergedMesh);
      mergedMesh.name = 'sf-static-merge';
      mergedMesh.renderOrder = rec.renderOrder;
      mergedMesh.userData.staticMerge = true;
      if (rec.meshes.some((m) => m.castShadow)) mergedMesh.castShadow = true;
      if (rec.meshes.some((m) => m.receiveShadow)) mergedMesh.receiveShadow = true;
      g.add(mergedMesh);
      for (const mesh of rec.meshes) mesh.visible = false;
    } catch (_) {
      if (mergedMesh && mergedMesh.parent) mergedMesh.parent.remove(mergedMesh);
      releaseStaticBatchGeometryForObject(mergedMesh);
      if (mergedMesh && mergedMesh.geometry
        && !(mergedMesh.geometry.userData && mergedMesh.geometry.userData.spacefaceSharedAsset)) {
        mergedMesh.geometry.dispose();
      }
    }
  }
}

// husk_shards — a mite's chipped carapace: a scatter of thin jagged flakes plus one splinter.
// Small, flat and irregular — the lightest read on the field.
function buildRemainHuskShards(g, kind, family) {
  const shell = remainShellMaterial(kind, family);
  // Each flake peaks off centre, so its faces take the light differently.
  const flake = () => new THREE.ConeGeometry(0.54, 0.44, 5).scale(1, 1, 0.6)
    .applyMatrix4(new THREE.Matrix4().makeShear(0.5, 0, 0, 0, 0, 0));
  const poses = [
    { p: [0.14, 0.02, 0.10], ry: 0.5, s: [1.0, 1.0, 1.0] },
    { p: [-0.16, 0.07, -0.10], ry: 2.4, s: [0.8, 0.8, 0.8] },
    { p: [-0.02, 0.12, 0.04], ry: 4.3, s: [0.62, 0.62, 0.62] },
  ];
  let i = 0;
  for (const pose of poses) {
    remainMesh(g, `remain:husk_shards:flake`, flake, shell,
      `BroodRemain_HuskShard_Flake_${i++}`, pose.p, pose.ry, { scale: pose.s });
  }
  remainMesh(g, 'remain:husk_shards:splinter', () => new THREE.BoxGeometry(0.52, 0.09, 0.18),
    shell, 'BroodRemain_HuskShard_Splinter', [0.05, 0.05, -0.18], null,
    { rotation: [0.1, -0.7, 0.35] });
}

// acid_sac — the spitter's thrown sac: a dark ribbed bladder swollen over its acid, tied at the
// neck. The glow is only what shows through the creases and at the knot, so it reads as a full
// skin under any light: a bladder that is all glow has no shading and lands as a green dot.
const SAC_RIBS = 7;
function acidSacSkin() {
  const skin = new THREE.SphereGeometry(1, SAC_RIBS * 4, 10);
  const p = skin.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const rib = Math.abs(Math.sin(Math.atan2(z, x) * SAC_RIBS / 2)) ** 0.7;
    const r = 0.47 + 0.16 * rib * Math.sqrt(Math.hypot(x, z));
    p.setXYZ(i, x * r, y * r * 0.85 + 0.05, z * r * 0.92);
  }
  skin.computeVertexNormals();
  return skin;
}
function buildRemainAcidSac(g, kind, family) {
  const shell = remainGlowMaterial(kind, family, 0.16);
  const acid = remainGlowMaterial(kind, family, 2.4);
  remainMesh(g, 'remain:acid_sac:body', acidSacSkin, shell, 'BroodRemain_AcidSac_Body');
  remainMesh(g, 'remain:acid_sac:neck', () =>
    new THREE.CylinderGeometry(0.08, 0.15, 0.34, 7),
    shell, 'BroodRemain_AcidSac_Neck', [0.12, 0.56, 0.05], null, { rotation: [0.1, 0, -0.55] });
  remainMesh(g, 'remain:acid_sac:acid', () => new THREE.SphereGeometry(0.51, 14, 8).scale(1, 0.85, 0.92).translate(0, 0.05, 0),
    acid, 'BroodRemain_AcidSac_Acid');
  remainMesh(g, 'remain:acid_sac:bead', () =>
    new THREE.SphereGeometry(0.13, 8, 6),
    acid, 'BroodRemain_AcidSac_Bead', [0.22, 0.7, 0.08]);
}

// horn_plate — the charger's heavy wedge: a flat triangular plate broken off the skull boss.
// The biggest, bluntest silhouette — "this one is just heavy".
// Grown in stepped rings, with a ridge along the top so the two cheeks take the light differently.
function hornGeometry() {
  const horn = new THREE.ConeGeometry(0.66, 1.4, 3, 8);
  const p = horn.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const ring = Math.round((0.7 - p.getY(i)) / 0.175);
    if (ring % 2 && ring < 8) p.setXYZ(i, p.getX(i) * 0.78, p.getY(i), p.getZ(i) * 0.78);
  }
  return horn.rotateZ(-Math.PI / 2).rotateX(Math.PI).scale(1, 0.55, 1);
}
function buildRemainHornPlate(g, kind, family) {
  const shell = remainShellMaterial(kind, family);
  remainMesh(g, 'remain:horn_plate:wedge', () =>
    hornGeometry(),
    shell, 'BroodRemain_HornPlate_Wedge');
  remainMesh(g, 'remain:horn_plate:boss', () =>
    new THREE.BoxGeometry(0.42, 0.4, 0.8),
    shell, 'BroodRemain_HornPlate_Boss', [-0.5, 0.04, 0], null, { rotation: [0, 0.12, 0.06] });
}

// leech_glue — the still-sticky leech curled in on itself: a C-curl of body with a head bulb
// at the open end. The only ring-crescent silhouette on the field.
function buildRemainLeechGlue(g, kind, family) {
  const shell = remainShellMaterial(kind, family);
  const headMat = remainGlowMaterial(kind, family, 0.9);
  remainMesh(g, 'remain:leech_glue:curl', () =>
    new THREE.TorusGeometry(0.44, 0.14, 7, 18, 4.4).rotateX(Math.PI / 2),
    shell, 'BroodRemain_LeechGlue_Curl', [0, 0.12, 0]);
  // Torus arc starts at local +X; after rotateX(PI/2) the open end sits at (+X, Z-plane).
  remainMesh(g, 'remain:leech_glue:head', () =>
    new THREE.SphereGeometry(0.19, 9, 7).scale(1.25, 0.8, 1),
    headMat, 'BroodRemain_LeechGlue_Head', [0.52, 0.14, 0]);
  remainMesh(g, 'remain:leech_glue:tail', () =>
    new THREE.SphereGeometry(0.1, 7, 5),
    shell, 'BroodRemain_LeechGlue_Tail', [-0.16, 0.12, -0.44]);
}

// glass_shards — the grazer's shell broken into translucent spikes: tall sharp crystals
// leaning off a shared stump. The only see-through silhouette — it reads brittle.
function buildRemainGlassShards(g, kind, family) {
  const glass = remainGlassMaterial(kind, family);
  const spike = () => new THREE.OctahedronGeometry(0.3, 0).scale(0.5, 2.1, 0.5);
  const poses = [
    { p: [0, 0.1, 0], r: [0.12, 0, -0.06], s: [1, 1.15, 1] },
    { p: [-0.3, 0.02, 0.14], r: [0.2, 0.3, 0.5], s: [0.72, 0.72, 0.72] },
    { p: [0.3, 0.0, -0.15], r: [0.34, -0.2, -0.48], s: [0.6, 0.6, 0.6] },
  ];
  let i = 0;
  for (const pose of poses) {
    remainMesh(g, 'remain:glass_shards:spike', spike, glass,
      `BroodRemain_GlassShards_Spike_${i++}`, pose.p, null, { rotation: pose.r, scale: pose.s });
  }
}

// eel_body — the wake eel dead and slack: a jointed body caught mid-coil, blunt head, paddle tail, its
// lamps still lit down the spine. The longest silhouette on the field — held on the line it reads as
// the whip it is.
const eelCoil = x => 0.17 * Math.sin((x + 1.08) * 2.9);
function eelJoints() {
  const rows = [];
  for (let i = 0; i <= 26; i++) {
    const t = i / 26, joint = i % 3 === 0 ? 0.62 : i % 3 === 1 ? 1.12 : 0.92;
    rows.push(new THREE.Vector2((0.25 - 0.17 * t) * joint, -1.1 + 2.2 * t));
  }
  const body = new THREE.LatheGeometry(rows, 9).rotateZ(-Math.PI / 2);
  const p = body.attributes.position;
  for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) + eelCoil(p.getX(i)));
  body.computeVertexNormals();
  return body;
}
function buildRemainEelBody(g, kind, family) {
  const shell = remainShellMaterial(kind, family);
  remainMesh(g, 'remain:eel_body:body', () => mergeCompatibleGeometries([eelJoints(),
    new THREE.ConeGeometry(0.17, 0.5, 4).rotateZ(-Math.PI / 2).scale(1, 0.5, 1.6).translate(1.26, 0, eelCoil(1.1))]),
  shell, 'BroodRemain_EelBody_Body');
  remainMesh(g, 'remain:eel_body:head', () =>
    new THREE.SphereGeometry(0.24, 9, 7).scale(1.35, 0.75, 0.85),
    shell, 'BroodRemain_EelBody_Head', [-1.08, 0, 0]);
  remainMesh(g, 'remain:eel_body:lamps', () => mergeCompatibleGeometries([0, 1, 2, 3, 4, 5, 6].map((i) => {
    const x = -0.86 + i * 0.27, r = 0.25 - 0.17 * (x + 1.1) / 2.2;
    return new THREE.SphereGeometry(r * 0.3, 6, 4).scale(1.7, 0.7, 1).translate(x, r * 0.98, eelCoil(x));
  })), remainGlowMaterial(kind, family, 1.6), 'BroodRemain_EelBody_Lamps');
}

// cracked_shell — the burrower's burst-open carapace: a shallow bowl split into two
// offset dish halves with a kicked-up flake at the seam. The only broken-dish silhouette
// — "it shatters on impact" reads as the pieces it already is.
function buildRemainCrackedShell(g, kind, family) {
  const shell = remainShellMaterial(kind, family);
  const dish = (phiStart) => () => new THREE
    .SphereGeometry(0.62, 10, 5, phiStart, Math.PI * 0.92, 0, Math.PI * 0.42)
    .scale(1, 0.55, 1);
  remainMesh(g, 'remain:cracked_shell:dish_a', dish(0), shell,
    'BroodRemain_CrackedShell_DishA', [-0.16, 0.18, 0], null, { rotation: [0.22, 0.4, -0.12] });
  remainMesh(g, 'remain:cracked_shell:dish_b', dish(Math.PI * 1.04), shell,
    'BroodRemain_CrackedShell_DishB', [0.2, 0.12, 0.1], null, { rotation: [-0.14, -2.3, 0.3] });
  remainMesh(g, 'remain:cracked_shell:flake', () =>
    new THREE.TetrahedronGeometry(0.24, 0).scale(1, 0.4, 0.8),
    shell, 'BroodRemain_CrackedShell_Flake', [0.02, 0.36, -0.3], 1.1);
}

// spent_charge — the remora's dead-fuse casing: a stubby dart-canister, blunt nose, tail
// fins, and a faint ember at the nozzle — the "it still pops, weakly" tell. The only
// stubby-ordnance silhouette (the eel is long and limber, the horn a flat wedge).
function buildRemainSpentCharge(g, kind, family) {
  const shell = remainShellMaterial(kind, family);
  const ember = remainGlowMaterial(kind, family, 0.9);
  remainMesh(g, 'remain:spent_charge:body', () =>
    new THREE.CylinderGeometry(0.24, 0.28, 0.72, 9).rotateZ(-Math.PI / 2),
    shell, 'BroodRemain_SpentCharge_Body');
  remainMesh(g, 'remain:spent_charge:nose', () =>
    new THREE.ConeGeometry(0.24, 0.34, 9).rotateZ(-Math.PI / 2),
    shell, 'BroodRemain_SpentCharge_Nose', [-0.52, 0, 0]);
  remainMesh(g, 'remain:spent_charge:fin_v', () =>
    new THREE.BoxGeometry(0.26, 0.05, 0.34),
    shell, 'BroodRemain_SpentCharge_FinV', [0.34, 0.14, 0], null, { rotation: [0, 0, 0.18] });
  remainMesh(g, 'remain:spent_charge:fin_h', () =>
    new THREE.BoxGeometry(0.26, 0.34, 0.05),
    shell, 'BroodRemain_SpentCharge_FinH', [0.34, 0, 0.14], null, { rotation: [0.18, 0, 0] });
  remainMesh(g, 'remain:spent_charge:ember', () =>
    new THREE.SphereGeometry(0.11, 8, 6),
    ember, 'BroodRemain_SpentCharge_Ember', [0.46, 0, 0]);
}

const REMAIN_BUILDERS = Object.freeze({
  husk_shards: buildRemainHuskShards,
  acid_sac: buildRemainAcidSac,
  horn_plate: buildRemainHornPlate,
  leech_glue: buildRemainLeechGlue,
  glass_shards: buildRemainGlassShards,
  eel_body: buildRemainEelBody,
  cracked_shell: buildRemainCrackedShell,
  spent_charge: buildRemainSpentCharge,
});

function buildBroodRemainVisual(e) {
  const rem = e && e.data && e.data.broodRemain;
  const kind = rem && typeof rem.kind === 'string' ? rem.kind : null;
  const builder = kind && REMAIN_BUILDERS[kind];
  if (!builder) return null;
  const family = broodRemainFamily(e, kind);
  const R = Math.max(1, (e && e.radius) || 3);
  const g = new THREE.Group();
  g.name = `SF_BroodRemain_${kind}`;
  builder(g, kind, family);
  consolidateStaticGroupDrawCalls(g);
  g.scale.setScalar(R);
  g.userData.kind = 'payload';
  g.userData.interactionKind = 'payload';
  g.userData.visualLanguage = `brood-remain-${kind}`;
  g.userData.broodRemainKind = kind;
  g.userData.pickupRole = PICKUP_ROLE.POD;
  g.userData.animated = true;
  return g;
}

// ---------------------------------------------------------------------------------------------
// SURVIVOR EJECTION POD — a mayday is a person, not cargo (inf-mayday-pod).
// The causal eject loop (src/systems/survivorPod.js) used to render through the generic
// sealed-cargo canister, so a 180-second oxygen mayday was visually just another freight
// drop in the field. The lifeboat composes from survivorPodVisual.js decisions: a blunt
// capsule with a viewport on the nose, a retro block on the tail, a foam crash collar, and
// a distress lamp mast running the two-short-one-long group. The lamp's strobe is painted
// per-frame by ordnanceMotionPresentation on the CLONED lamp material this factory hands
// over via userData.survivorMaydayLamp (per-pod material, so pods never share a strobe —
// the shared-material pose contract stays intact). userData carries the payload contract
// intact so tether, scan and loot owners keep working unchanged.
// ---------------------------------------------------------------------------------------------
function buildSurvivorPod(e) {
  const R = Math.max(1, (e && e.radius) || 5);
  const g = new THREE.Group();
  const shell = getMaterial('survivorpod:shell', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    color: 0x9aa4ac, roughness: 0.52, metalness: 0.38, flatShading: true,
  }), SHARED_MATERIAL_ROLE.HULL));
  const collar = getMaterial('survivorpod:collar', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    color: 0x2e3438, roughness: 0.85, metalness: 0.2,
  }), SHARED_MATERIAL_ROLE.HULL));
  const retro = getMaterial('survivorpod:retro', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    color: 0x46515a, roughness: 0.6, metalness: 0.55,
  }), SHARED_MATERIAL_ROLE.HULL));
  const viewport = getMaterial('survivorpod:viewport', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    color: 0x1d2b30, emissive: new THREE.Color(MAYDAY_LAMP_CORE_COLOR), emissiveIntensity: 0.9,
    roughness: 0.25, metalness: 0.1,
  }), SHARED_MATERIAL_ROLE.HULL));
  const body = new THREE.Group();
  body.name = 'SurvivorPodBody';
  const add = (geoKey, geoBuild, material, name, pos) => {
    const m = new THREE.Mesh(getGeometry(geoKey, geoBuild), material);
    m.name = name;
    if (pos) m.position.set(pos[0], pos[1], pos[2]);
    m.frustumCulled = false;
    body.add(m);
    return m;
  };
  // Blunt capsule along X — barrel, rounded nose, and the tail the retro block bolts to.
  add('survivorpod:barrel', () => new THREE.CylinderGeometry(0.34, 0.36, 0.92, 10).rotateZ(Math.PI / 2),
    shell, 'SurvivorPodBarrel', [0, 0, 0]);
  add('survivorpod:nose', () => new THREE.SphereGeometry(0.34, 10, 8),
    shell, 'SurvivorPodNose', [0.46, 0, 0]);
  // The viewport: a ringed eye on the nose with a warm burn behind it — the lamp's steady
    // read between strobe groups (maydayViewportBurn paints the cloned lamp, this glass is the
    // always-lit promise that someone is alive in here).
  add('survivorpod:viewportring', () => new THREE.TorusGeometry(0.16, 0.035, 6, 14).rotateY(Math.PI / 2),
    collar, 'SurvivorPodViewportRing', [0.62, 0, 0]);
  add('survivorpod:viewportglass', () => new THREE.SphereGeometry(0.13, 8, 6),
    viewport, 'SurvivorPodViewportGlass', [0.6, 0, 0]);
  // Foam crash collar around the mid — a thrown lifeboat, not a machined cargo drum.
  add('survivorpod:crashcollar', () => new THREE.TorusGeometry(0.4, 0.075, 6, 14).rotateY(Math.PI / 2),
    collar, 'SurvivorPodCrashCollar', [0, 0, 0]);
  // Retro block on the tail: the burn that flung it clear, dead since.
  add('survivorpod:retroblock', () => new THREE.BoxGeometry(0.22, 0.42, 0.42),
    retro, 'SurvivorPodRetroBlock', [-0.52, 0, 0]);
  // Distress lamp mast on top: warning red (the luminaire family's warning color), per-pod
  // cloned so the two-short-one-long group phases per pod.
  add('survivorpod:mast', () => new THREE.CylinderGeometry(0.025, 0.035, 0.3, 6),
    retro, 'SurvivorPodLampMast', [-0.1, 0.49, 0]);
  const lampMat = cloneMaterialPreservingShaderHooks(getMaterial('survivorpod:lamp', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    color: 0x2a0f0c, emissive: new THREE.Color(MAYDAY_LAMP_COLOR), emissiveIntensity: 1.2,
    roughness: 0.4, metalness: 0.1,
  }), SHARED_MATERIAL_ROLE.HULL)));
  add('survivorpod:lamp', () => new THREE.SphereGeometry(0.09, 8, 6),
    lampMat, 'SurvivorPodDistressLamp', [-0.1, 0.66, 0]);
  body.scale.setScalar(R);
  g.add(body);
  const causal = (e && e.data && e.data.survivorPodCausal) || null;
  g.userData.survivorMaydayLamp = {
    material: lampMat,
    ejectedAt: causal ? causal.ejectedAt : (e && e.data && e.data.ejectedAt),
    expireAt: causal ? causal.expireAt : (e && e.data && e.data.expireAt),
    phase: (hashId(e && e.id) % 256) / 256,
  };
  g.userData.kind = 'payload';
  g.userData.interactionKind = 'payload';
  g.userData.visualLanguage = 'ejection-lifeboat';
  g.userData.pickupRole = PICKUP_ROLE.POD;
  g.userData.animated = true;
  return g;
}

// Station fuel tank (fh2-u-station-parts, look pass CX-fh2-u-station-parts-look): an upright
// steel drum seated on the station flank. Upright is the read: from the fixed top-down chase
// camera a horizontal drum is a rectangle, but an upright drum shows its circular top cap, three
// ribbed bands, a diagonal hazard stripe and the amber gear-tick dots on the middle band from
// every heading. Local +X points away from the station (the renderer sets rotation.y =
// -entity.rot and the tank's rot is the berth angle), so the cradle struts run local -X back
// into the hull. Wreck: the same drum blackened and split down one side, lid peeled back, the
// middle band broken with one piece hanging off a bent stub, ember glints inside the split —
// never steam, never a gem.
function buildStationFuelTank(e) {
  const wrecked = !!(e.data && e.data.stationPartWreck === true);
  const R = Math.max(1, (e && e.radius) || 3);
  const g = new THREE.Group();
  const shellMat = getMaterial(wrecked ? 'stank2:wreck:shell' : 'stank2:shell', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial(
    wrecked
      ? { color: 0x23242b, roughness: 0.94, metalness: 0.28, side: THREE.DoubleSide }
      : { color: 0x8b95a1, roughness: 0.52, metalness: 0.62 },
  ), SHARED_MATERIAL_ROLE.HULL));
  const darkMat = getMaterial(wrecked ? 'stank2:wreck:dark' : 'stank2:dark', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial(
    wrecked
      ? { color: 0x0c0d10, roughness: 0.95, metalness: 0.18 }
      : { color: 0x2e333b, roughness: 0.6, metalness: 0.52 },
  ), SHARED_MATERIAL_ROLE.HULL));
  const hazardYellow = getMaterial(wrecked ? 'stank2:wreck:hazdim' : 'stank2:hazyellow', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial(
    wrecked
      ? { color: 0x4a3d1e, roughness: 0.9, metalness: 0.2 }
      : { color: 0xd8a52a, emissive: 0x2a1a00, emissiveIntensity: 0.7, roughness: 0.55, metalness: 0.3 },
  ), SHARED_MATERIAL_ROLE.HULL));
  const hazardBlack = getMaterial('stank2:hazblack', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    color: wrecked ? 0x101114 : 0x17181c, roughness: 0.8, metalness: 0.3,
  }), SHARED_MATERIAL_ROLE.HULL));
  const emberEdgeMat = getMaterial('stank2:wreck:emedge', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    color: 0x1c0e04, emissive: new THREE.Color(0xff5a1f), emissiveIntensity: 1.15, roughness: 0.9, metalness: 0.1,
  }), SHARED_MATERIAL_ROLE.HULL));
  const glyphMat = wrecked ? darkMat : getMaterial('stank2:glyph', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    color: 0x3a2002, emissive: new THREE.Color(0xff9b1f), emissiveIntensity: 1.8, roughness: 0.4, metalness: 0.2,
  }), SHARED_MATERIAL_ROLE.HULL));

  const GAP_HALF = 0.85; // the wreck split: an open wedge centred on local +Z
  const drum = new THREE.Group();
  drum.name = 'StationFuelTankDrum';
  if (wrecked) { drum.rotation.set(-0.05, 0, 0.1); drum.position.y = -0.08; }
  g.add(drum);

  const bodyGeo = wrecked
    ? () => new THREE.CylinderGeometry(0.8, 0.8, 2.2, 28, 1, true, GAP_HALF, Math.PI * 2 - GAP_HALF * 2)
    : () => new THREE.CylinderGeometry(0.8, 0.8, 2.2, 28);
  const body = new THREE.Mesh(getGeometry(wrecked ? 'stank2:wreckbody' : 'stank2:body', bodyGeo), shellMat);
  body.name = 'StationFuelTankBody';
  body.position.y = 0.15;
  drum.add(body);

  const rimGeo = () => new THREE.TorusGeometry(0.8, 0.09, 10, 36).rotateX(Math.PI / 2);
  if (!wrecked) {
    const topRim = new THREE.Mesh(getGeometry('stank2:toprim', rimGeo), darkMat);
    topRim.name = 'StationFuelTankTopRim';
    topRim.position.y = 1.24;
    drum.add(topRim);
    const capDisc = new THREE.Mesh(
      getGeometry('stank2:capdisc', () => new THREE.CylinderGeometry(0.36, 0.44, 0.18, 20)), darkMat);
    capDisc.name = 'StationFuelTankCap';
    capDisc.position.y = 1.32;
    drum.add(capDisc);
    const neck = new THREE.Mesh(
      getGeometry('stank2:neck', () => new THREE.CylinderGeometry(0.12, 0.15, 0.26, 12)), darkMat);
    neck.name = 'StationFuelTankNeck';
    neck.position.set(0.34, 1.36, 0.18);
    drum.add(neck);
    const lid = new THREE.Mesh(
      getGeometry('stank2:lid', () => new THREE.CylinderGeometry(0.17, 0.17, 0.08, 12)), hazardYellow);
    lid.name = 'StationFuelTankLid';
    lid.position.set(0.34, 1.52, 0.18);
    drum.add(lid);
  } else {
    const floor = new THREE.Mesh(
      getGeometry('stank2:wreckfloor', () => new THREE.CylinderGeometry(0.8, 0.8, 0.09, 28)), shellMat);
    floor.name = 'StationFuelTankFloor';
    floor.position.y = -0.92;
    drum.add(floor);
    // The peeled top: cap disc hinged back off the crown, tilted past vertical.
    const lid = new THREE.Mesh(
      getGeometry('stank2:wrecklid', () => new THREE.CylinderGeometry(0.8, 0.8, 0.08, 28)), shellMat);
    lid.name = 'StationFuelTankWreckLid';
    lid.position.set(0.28, 1.52, 0.44);
    lid.rotation.set(0.95, 0, 0.15);
    drum.add(lid);
    const hinge = new THREE.Mesh(
      getGeometry('stank2:hinge', () => new THREE.BoxGeometry(0.32, 0.1, 0.26)), darkMat);
    hinge.name = 'StationFuelTankHinge';
    hinge.position.set(0.1, 1.24, 0.76);
    hinge.rotation.x = 0.5;
    drum.add(hinge);
  }
  const botRim = new THREE.Mesh(getGeometry('stank2:botrim', rimGeo), darkMat);
  botRim.name = 'StationFuelTankBottomRim';
  botRim.position.y = -0.94;
  drum.add(botRim);

  // Three raised ribbed bands. Intact: steel-dark; the middle band carries the gear-tick dots.
  // Wreck: the middle band is broken into two tilted arcs and a third piece hangs off a stub.
  const bandGeo = () => getGeometry('stank2:band', () => new THREE.TorusGeometry(0.85, 0.12, 10, 36).rotateX(Math.PI / 2));
  const bandArcGeo = (arc) => () => new THREE.TorusGeometry(0.85, 0.12, 10, 36, arc).rotateX(Math.PI / 2);
  for (const [i, y] of [[0, -0.55], [2, 0.85]]) {
    const band = new THREE.Mesh(bandGeo(), darkMat);
    band.name = 'StationFuelTankBand';
    band.position.y = y;
    drum.add(band);
  }
  if (!wrecked) {
    const midBand = new THREE.Mesh(bandGeo(), darkMat);
    midBand.name = 'StationFuelTankBand';
    midBand.position.y = 0.15;
    drum.add(midBand);
  } else {
    const arcA = new THREE.Mesh(getGeometry('stank2:wreckbandA', bandArcGeo(2.7)), darkMat);
    arcA.name = 'StationFuelTankBand';
    arcA.position.y = 0.2;
    arcA.rotation.set(0.32, -Math.PI / 2 - GAP_HALF + 0.4, 0.08);
    drum.add(arcA);
    const arcB = new THREE.Mesh(getGeometry('stank2:wreckbandB', bandArcGeo(1.9)), darkMat);
    arcB.name = 'StationFuelTankBand';
    arcB.position.y = 0.02;
    arcB.rotation.set(-0.28, -Math.PI / 2 - GAP_HALF + 3.4, -0.1);
    drum.add(arcB);
    const stub = new THREE.Mesh(
      getGeometry('stank2:stub', () => new THREE.BoxGeometry(0.14, 0.72, 0.14)), darkMat);
    stub.name = 'StationFuelTankBentStub';
    stub.position.set(0.9, -0.18, 0.44);
    stub.rotation.z = -0.55;
    drum.add(stub);
    const hanging = new THREE.Mesh(getGeometry('stank2:hangband', bandArcGeo(2.3)), darkMat);
    hanging.name = 'StationFuelTankHangingBand';
    hanging.position.set(1.06, -0.58, 0.52);
    hanging.rotation.set(0.45, 0.6, 1.15);
    drum.add(hanging);
  }

  // Diagonal hazard stripe: amber/black plates stepping down one plate-height per revolution
  // between the middle and top bands. Wreck plates are dim, some torn away, some askew.
  for (let i = 0; i < 16; i++) {
    if (wrecked && i % 4 === 1) continue;
    const a = (i / 16) * Math.PI * 2;
    const plate = new THREE.Mesh(
      getGeometry('stank2:hazplate', () => new THREE.BoxGeometry(0.3, 0.3, 0.06)),
      i % 2 === 0 ? hazardYellow : hazardBlack,
    );
    plate.position.set(Math.sin(a) * 0.84, 0.55 - (a / (Math.PI * 2)) * 0.36, Math.cos(a) * 0.84);
    plate.rotation.y = a;
    if (wrecked) plate.rotation.x = ((i * 37) % 10 - 5) * 0.05;
    plate.name = 'StationFuelTankHazardPlate';
    drum.add(plate);
  }

  if (!wrecked) {
    // Gear-tick ring: emissive amber dots on the middle band, lit and pulsing slowly.
    const dotBase = getMaterial('stank2:dot', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
      color: 0x3a2002, emissive: new THREE.Color(0xff9b1f), emissiveIntensity: 1.9, roughness: 0.35, metalness: 0.2,
    }), SHARED_MATERIAL_ROLE.HULL));
    const dotMat = cloneMaterialPreservingShaderHooks(dotBase);
    const ph = (hashId(e.id) % 100) / 100 * Math.PI * 2;
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2;
      const dot = new THREE.Mesh(
        getGeometry('stank2:dot', () => new THREE.BoxGeometry(0.1, 0.1, 0.1)), dotMat);
      dot.position.set(Math.sin(a) * 0.98, 0.15, Math.cos(a) * 0.98);
      dot.rotation.y = a;
      dot.name = 'StationFuelTankGearDot';
      if (i === 0) {
        dot.onBeforeRender = () => {
          dotMat.emissiveIntensity = g.userData.pickupFlashReduced === true
            ? 1.6 : 1.55 + 0.55 * Math.sin(nowSec() * 1.7 + ph);
        };
      }
      drum.add(dot);
    }
  } else {
    // Jagged teeth along both edges of the split, a couple still ember-hot.
    for (const s of [-1, 1]) {
      for (let k = 0; k < 3; k++) {
        const a = s * GAP_HALF;
        const tooth = new THREE.Mesh(
          getGeometry('stank2:tooth', () => new THREE.BoxGeometry(0.16, 0.32, 0.1)),
          k === 1 ? emberEdgeMat : darkMat,
        );
        tooth.position.set(Math.sin(a) * 0.79, -0.55 + k * 0.68 + ((k * 13 + (s > 0 ? 3 : 0)) % 7) * 0.03, Math.cos(a) * 0.79);
        tooth.rotation.set(((k * 29) % 10 - 5) * 0.06, a, s * 0.18);
        tooth.name = 'StationFuelTankSplitTooth';
        drum.add(tooth);
      }
    }
    // Ember glints inside the split: small hot points, slow irregular flicker, never smoke.
    const emberBase = getMaterial('stank2:wreck:ember', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
      color: 0x2a0d02, emissive: new THREE.Color(0xff5a1f), emissiveIntensity: 2.0, roughness: 0.7,
    }), SHARED_MATERIAL_ROLE.HULL));
    const ph = (hashId(e.id) % 100) / 100 * Math.PI * 2;
    [[-0.2, 0.3, 0.3], [0.25, -0.45, 0.2], [0.05, 0.78, 0.05]].forEach(([x, y, z], i) => {
      const ember = new THREE.Mesh(
        getGeometry('stank2:ember', () => new THREE.OctahedronGeometry(0.14, 0)),
        cloneMaterialPreservingShaderHooks(emberBase),
      );
      ember.position.set(x, y, z);
      ember.scale.set(1, 0.65, 1);
      ember.name = 'StationFuelTankEmber';
      const mat = ember.material;
      ember.onBeforeRender = () => {
        mat.emissiveIntensity = g.userData.pickupFlashReduced === true
          ? 1.3 : 1.0 + Math.max(0, Math.sin(nowSec() * (1.3 + i * 0.5) + ph + i * 2.1)) * 1.5;
      };
      drum.add(ember);
    });
  }

  // Fuel-glyph plates: on the outward (+X) and starboard (+Z) faces so one reads from the
  // chase camera whatever the berth angle. Burnt blank on the wreck.
  for (const [px, pz, ry] of [[0.84, 0, Math.PI / 2], [0, 0.84, 0]]) {
    const plateG = new THREE.Group();
    const plate = new THREE.Mesh(
      getGeometry('stank2:glyphplate', () => new THREE.BoxGeometry(0.54, 0.42, 0.07)), darkMat);
    plate.name = 'StationFuelTankGlyphPlate';
    plateG.add(plate);
    const drop = new THREE.Mesh(
      getGeometry('stank2:glyphdrop', () => new THREE.OctahedronGeometry(0.12, 0)), glyphMat);
    drop.name = 'StationFuelTankGlyph';
    drop.scale.set(1, 1.45, 0.45);
    drop.position.set(0, 0.06, 0.07);
    plateG.add(drop);
    for (const [w, y] of [[0.32, -0.1], [0.22, -0.18]]) {
      const slat = new THREE.Mesh(
        getGeometry('stank2:glyphslat', () => new THREE.BoxGeometry(1, 0.05, 0.03)), glyphMat);
      slat.scale.x = w;
      slat.position.set(w === 0.32 ? 0 : -0.05, y, 0.07);
      plateG.add(slat);
    }
    plateG.position.set(px, 0.15, pz);
    plateG.rotation.y = ry;
    drum.add(plateG);
  }

  // Cradle and bracket struts back to the hull (local -X). The back plate beds into the station
  // flank; the two struts at the drum's shoulders are the visible clamp stubs.
  const cradle = new THREE.Mesh(
    getGeometry('stank2:cradle', () => new THREE.TorusGeometry(0.88, 0.1, 10, 36).rotateX(Math.PI / 2)), darkMat);
  cradle.name = 'StationFuelTankCradle';
  cradle.position.y = -1.04;
  g.add(cradle);
  for (const sz of [-1, 1]) {
    const strut = new THREE.Mesh(
      getGeometry('stank2:strut', () => new THREE.BoxGeometry(1.55, 0.2, 0.27)), darkMat);
    strut.name = 'StationFuelTankStrut';
    strut.position.set(-1.08, -0.6, sz * 0.62);
    if (wrecked && sz > 0) strut.rotation.z = 0.3; // one stub sagged in the blow
    g.add(strut);
    if (!(wrecked && sz < 0)) {
      const brace = new THREE.Mesh(
        getGeometry('stank2:brace', () => new THREE.BoxGeometry(1.15, 0.13, 0.17)), darkMat);
      brace.name = 'StationFuelTankBrace';
      brace.position.set(-1.02, 0.02, sz * 0.62);
      brace.rotation.z = Math.PI / 4;
      g.add(brace);
    }
  }
  const backplate = new THREE.Mesh(
    getGeometry('stank2:backplate', () => new THREE.BoxGeometry(0.16, 1.35, 1.6)), darkMat);
  backplate.name = 'StationFuelTankBackplate';
  backplate.position.set(-1.82, -0.3, 0);
  if (wrecked) { backplate.position.x = -1.7; backplate.rotation.y = 0.15; }
  g.add(backplate);

  // Unit-space drum (radius 0.8, height 2.2) at 1.45x the body radius: a 30 wu drum on the
  // 13 wu collider, so it reads at chase zoom. The wreck body already rides at 0.9 scale in
  // the sim, so the same factor keeps it the same object, slightly smaller.
  g.scale.setScalar(R * 1.45);
  g.userData.kind = 'payload';
  g.userData.interactionKind = 'payload';
  g.userData.pickupKind = PICKUP_KIND.CARGO;
  g.userData.pickupHalo = null;
  g.userData.visualLanguage = wrecked ? 'station-fuel-tank-wreck' : 'station-fuel-tank';
  g.userData.pickupRole = PICKUP_ROLE.POD;
  g.userData.pickupShape = wrecked ? 'station_fuel_tank_wreck' : 'station_fuel_tank';
  g.userData.animated = true;
  return g;
}

// Tethys Switchyard freight car (fh2-u-switchyard-F): a long freight container on the
// rails, not a canister. Ribbed side panels, corner posts, and an amber gear-tick
// strip along both roof edges (NEON CLOCKWORK, never steam). A derailed car sits
// rolled off its line. Unit space like the fuel drum: the group scales by radius.
function buildSwitchyardFreight(e) {
  const derailed = !!(e.data && e.data.switchyardDerailed === true);
  const R = Math.max(1, (e && e.radius) || 13);
  const g = new THREE.Group();
  const shellMat = getMaterial('swyard:shell', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    color: 0x6d7681, roughness: 0.55, metalness: 0.6,
  }), SHARED_MATERIAL_ROLE.HULL));
  const darkMat = getMaterial('swyard:dark', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    color: 0x2c3138, roughness: 0.62, metalness: 0.5,
  }), SHARED_MATERIAL_ROLE.HULL));
  const tickBase = getMaterial('swyard:tick', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    color: 0x3a2002, emissive: new THREE.Color(0xff9b1f), emissiveIntensity: 1.9, roughness: 0.35, metalness: 0.2,
  }), SHARED_MATERIAL_ROLE.HULL));
  const tickMat = cloneMaterialPreservingShaderHooks(tickBase);
  const ph = (hashId(e.id) % 100) / 100 * Math.PI * 2;

  const body = new THREE.Mesh(
    getGeometry('swyard:body', () => new THREE.BoxGeometry(3.4, 0.9, 1.1)), shellMat);
  body.name = 'SwitchyardFreightBody';
  body.position.y = 0.1;
  g.add(body);
  // Ribbed side panels: thin vertical ribs proud of both long faces.
  for (const sz of [-1, 1]) {
    for (let i = 0; i < 7; i++) {
      const rib = new THREE.Mesh(
        getGeometry('swyard:rib', () => new THREE.BoxGeometry(0.1, 0.86, 0.07)), darkMat);
      rib.name = 'SwitchyardFreightRib';
      rib.position.set(-1.36 + i * 0.453, 0.1, sz * 0.585);
      g.add(rib);
    }
  }
  // Corner posts, taller than the box so the silhouette reads at chase zoom.
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const post = new THREE.Mesh(
        getGeometry('swyard:post', () => new THREE.BoxGeometry(0.16, 1.12, 0.16)), darkMat);
      post.name = 'SwitchyardFreightCornerPost';
      post.position.set(sx * 1.66, 0.16, sz * 0.51);
      g.add(post);
    }
  }
  // Roof gear-tick strip: lit amber ticks along both roof edges, slow pulse.
  for (const sz of [-1, 1]) {
    for (let i = 0; i < 10; i++) {
      const tick = new THREE.Mesh(
        getGeometry('swyard:tick', () => new THREE.BoxGeometry(0.12, 0.07, 0.1)), tickMat);
      tick.name = 'SwitchyardFreightGearTick';
      tick.position.set(-1.5 + i * 0.333, 0.59, sz * 0.46);
      if (i === 0 && sz < 0) {
        tick.onBeforeRender = () => {
          tickMat.emissiveIntensity = g.userData.pickupFlashReduced === true
            ? 1.6 : 1.55 + 0.55 * Math.sin(nowSec() * 1.7 + ph);
        };
      }
      g.add(tick);
    }
  }
  // End caps darker, so nose/tail read against the ribbed flanks.
  for (const sx of [-1, 1]) {
    const cap = new THREE.Mesh(
      getGeometry('swyard:cap', () => new THREE.BoxGeometry(0.08, 0.8, 0.96)), darkMat);
    cap.name = 'SwitchyardFreightEndCap';
    cap.position.set(sx * 1.72, 0.1, 0);
    g.add(cap);
  }
  if (derailed) {
    g.rotation.z = 0.35;
    g.position.y = -0.18;
  }
  g.scale.setScalar(R * 1.05);
  g.userData.kind = 'payload';
  g.userData.interactionKind = 'payload';
  g.userData.pickupKind = PICKUP_KIND.CARGO;
  g.userData.pickupHalo = null;
  g.userData.visualLanguage = derailed ? 'switchyard-freight-derailed' : 'switchyard-freight';
  g.userData.pickupRole = PICKUP_ROLE.POD;
  g.userData.pickupShape = 'switchyard_freight';
  g.userData.animated = true;
  return g;
}

// Switchyard rail strip (fh2-u-switchyard-F, look pass CX-fh2-u-switchyard-look):
// two amber-glowing lines along one loop segment with evenly spaced gear-tick
// cross-ties between them, so the loop reads as one lit rectangle from above.
// Unit length along local +X stretched to the segment length; the lines sit a
// rail gauge apart under the car edges. The first pass (dim blue steel, 1.1
// thick) vanished at yard framing distance — the loop must glow to be seen.
function buildSwitchyardRail(e) {
  // Built at world scale: thin lit rails under the cars, dark steel ties
  // between them, and a lit amber tick every fourth tie so the NEON
  // CLOCKWORK gear-tick reads without the loop becoming a saturated ladder.
  // The first passes either vanished at yard framing (dim steel) or dwarfed
  // the freight cars (unlit full-strength amber bars) — lit-but-thin reads
  // as rail at any distance.
  const g = new THREE.Group();
  const len = Math.max(20, Number(e.data && e.data.railLength) || 200);
  const lineMat = getMaterial('swrail:line-lit', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    color: 0x9a6420, emissive: 0xcf7a1e, emissiveIntensity: 0.3,
    roughness: 0.5, metalness: 0.6,
  }), SHARED_MATERIAL_ROLE.HULL));
  // Dark steel under the yard's warm key light: the reviewer's 0x57493a
  // rendered saturated orange-brown in the still, so the albedo sits darker
  // (same warm steel family) to actually read dark against the lit lines.
  const tieMat = getMaterial('swrail:tie-steel', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    color: 0x38332c, roughness: 0.72, metalness: 0.55,
  }), SHARED_MATERIAL_ROLE.HULL));
  for (const sz of [-1, 1]) {
    const line = new THREE.Mesh(
      getGeometry(`swrail:line:${Math.round(len)}`, () => new THREE.BoxGeometry(len, 0.9, 1.4)), lineMat);
    line.name = 'SwitchyardRailLine';
    // Long thin world-scale boxes: never let a per-mesh sphere test at the
    // segment midpoint hide a line whose ends are on screen.
    line.frustumCulled = false;
    line.position.set(0, -0.2, sz * 6.5);
    g.add(line);
  }
  // Gear-tick cross-ties: short dark bars spanning the gauge about 6 percent
  // of the length apart; every fourth tie carries the lit amber tick.
  const tieStep = len * 0.06;
  const tieCount = Math.max(2, Math.round((len * 0.92) / tieStep) + 1);
  for (let i = 0; i < tieCount; i++) {
    const tick = i % 4 === 3;
    const tie = new THREE.Mesh(
      getGeometry('swrail:tie-w', () => new THREE.BoxGeometry(3, 0.7, 20)), tick ? lineMat : tieMat);
    tie.name = 'SwitchyardRailTie';
    tie.frustumCulled = false;
    tie.position.set(-len * 0.46 + i * tieStep, -0.6, 0);
    g.add(tie);
  }
  // The drawn envelope IS the segment: without this stamp every cull gate
  // (entityVisualCullRadius, live-glass, residency) sees only the entity's
  // 13 WU collision radius at the midpoint and the strip never submits.
  g.userData.visualBounds = { center: [0, 0, 0], size: [len, 1.2, 20] };
  g.userData.kind = 'payload';
  g.userData.interactionKind = 'payload';
  g.userData.pickupKind = PICKUP_KIND.CARGO;
  g.userData.pickupHalo = null;
  g.userData.visualLanguage = 'switchyard-rail';
  g.userData.pickupRole = PICKUP_ROLE.POD;
  g.userData.pickupShape = 'switchyard_rail';
  g.userData.animated = false;
  return g;
}

function buildPayload(e) {
  // Tethys Switchyard: freight cars are containers on rails, rails are lit strips.
  if (e && e.data && e.data.payloadType === 'switchyard_freight') return buildSwitchyardFreight(e);
  if (e && e.data && e.data.payloadType === 'switchyard_rail') return buildSwitchyardRail(e);
  // A pod from a killed crew is a lifeboat with a mayday to shout, never a canister.
  if (isSurvivorPodEntity(e)) return buildSurvivorPod(e);
  // FB-075: a pod carrying a volatile lot is a pressure bottle with a collar, not a canister —
  // the silhouette is the hazard warning at chase distance.
  if (e && e.data && (e.data.volatileClass || e.data.volatileLamp)) return buildVolatilePod(e);
  // CX-093: power charges / charge cells read by their exposed violet core; repair canisters
  // read by their green-white lit band.
  if (isPowerChargeEntity(e)) return buildPowerChargeCell(e);
  if (isRepairCanisterEntity(e)) return buildSwarmRepairCell(e);
  // W-BLOOM-LOW: a brood remain is ammunition the kill left behind, not cargo — the family's
  // authored kind IS the silhouette the throw-selection reads. Unknown kinds keep the canister.
  if (e && e.data && e.data.payloadType === 'brood_remains') {
    const remain = buildBroodRemainVisual(e);
    if (remain) return remain;
  }
  // fh2-u-station-parts: the berth fuel tank is a station structure, not cargo — a banded drum
  // with a hazard stripe (intact) or the same drum split and blackened (wreck). Procedural,
  // unit-space like every other payload shape; the group scales by the body's radius.
  if (e && e.data && (e.data.stationPartId === 'fuelTank' || e.data.payloadType === 'station_fuel_tank')) return buildStationFuelTank(e);
  const R = Math.max(1, (e && e.radius) || 3);
  const g = new THREE.Group();
  const commodityId = payloadCommodityId(e && e.data);
  const presentation = commodityId ? commodityPresentationFor(commodityId) : null;
  const shellKey = presentation ? `payload:shell:${presentation.id}` : 'payload:shell';
  const bandKey = presentation ? `payload:band:${presentation.id}` : 'payload:band';
  const shell = getMaterial(shellKey, () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    color: presentation ? new THREE.Color(presentation.color).multiplyScalar(0.45) : 0x46515a,
    roughness: 0.64, metalness: 0.58,
  }), SHARED_MATERIAL_ROLE.HULL));
  const band = getMaterial(bandKey, () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
    color: presentation ? presentation.color : 0xd7862c,
    roughness: 0.5, metalness: 0.34,
  }), SHARED_MATERIAL_ROLE.HULL));
  const body = new THREE.Mesh(
    getGeometry('payload:body', () => new THREE.CylinderGeometry(0.42, 0.48, 1.25, 10).rotateZ(Math.PI / 2)),
    shell,
  );
  g.add(body);
  for (const x of [-0.48, 0.48]) {
    const collar = new THREE.Mesh(
      getGeometry('payload:collar', () => new THREE.TorusGeometry(0.48, 0.055, 6, 12).rotateY(Math.PI / 2)),
      band,
    );
    collar.position.x = x;
    g.add(collar);
  }
  // CX-093: amber manifest placard light seated flush on the dorsal hull so cargo reads at a glance.
  const placard = new THREE.Mesh(
    getGeometry('payload:amber-placard', () => new THREE.BoxGeometry(0.62, 0.08, 0.34)),
    getMaterial('payload:amber-placard', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
      color: 0x522e08, emissive: new THREE.Color(CARGO_AMBER_PLACARD), emissiveIntensity: 2.3,
      roughness: 0.28, metalness: 0.16,
    }), SHARED_MATERIAL_ROLE.HULL)),
  );
  placard.name = 'CargoAmberPlacard';
  placard.position.set(0, 0.43, 0);
  g.add(placard);
  const transponder = new THREE.Mesh(
    getGeometry('payload:transponder', () => new THREE.OctahedronGeometry(0.14, 0)),
    getMaterial('payload:transponder', () => stampSharedMaterialRole(new THREE.MeshStandardMaterial({
      color: 0xffd27a, emissive: 0xff9b1f, emissiveIntensity: 1.6, roughness: 0.34, metalness: 0.16,
    }), SHARED_MATERIAL_ROLE.HULL)),
  );
  transponder.name = 'PayloadTransponder';
  transponder.position.set(0.32, 0.49, 0);
  g.add(transponder);
  // inf-jettison-claim: a pod YOU jettisoned holds a brief claim window on its transponder —
  // the sim stamps playerJettisonOrigin (only when the owner is this player) and embargoes
  // the re-pickup. The lamp is a per-pod CLONE handed to the pose pass via userData (the
  // mayday-lamp grammar) — the shared transponder material is never touched, so ordinary
  // payloads keep one static light and pay nothing.
  if (e && e.data && e.data.playerJettisonOrigin
      && Number.isFinite(Number(e.data.pickupEmbargoUntil))) {
    const claimMat = cloneMaterialPreservingShaderHooks(transponder.material);
    transponder.material = claimMat;
    g.userData.jettisonClaimLamp = {
      material: claimMat,
      until: Number(e.data.pickupEmbargoUntil),
      base: claimMat.emissiveIntensity,
    };
  }
  consolidateStaticGroupDrawCalls(g);
  g.scale.setScalar(R);
  g.userData.kind = 'payload';
  g.userData.interactionKind = 'payload';
  g.userData.pickupKind = PICKUP_KIND.CARGO;
  g.userData.pickupHalo = null;
  g.userData.visualLanguage = 'sealed-cargo-canister';
  g.userData.pickupRole = PICKUP_ROLE.POD;
  g.userData.animated = true;
  if (presentation) {
    g.userData.commodityPresentationId = presentation.id;
    g.userData.commodityPresentationColor = presentation.color;
  }
  return g;
}

// ---------------------------------------------------------------------------------------------
// Public factory
// ---------------------------------------------------------------------------------------------
// WebGL context restore: the module-level caches hold CPU-side geometry/material/texture
// descriptors, but externally loaded images and any GPU upload handles may be stale. Clear them
// so the next build() re-creates fresh Three objects against the restored context.
function disposeMapValues(map) {
  for (const obj of map.values()) {
    if (!obj) continue;
    try { if (typeof obj.dispose === 'function') obj.dispose(); } catch (_) { /* ignore */ }
  }
  map.clear();
}

export function invalidateVisualFactoryCaches() {
  _pendingVolatileMaterials.clear();
  disposeMapValues(_tex);
  disposeMapValues(_geo);
  disposeMapValues(_mat);
  SHIP_ENV_MAP = null;
}

function stampBuiltVisual(root) {
  if (root) {
    canonicalizeObjectSurfaceProgramKeys(root);
    // Producer-owned marker: every generated visual exits through this stamp, so the opening
    // census's ensure helper can publish the deterministic leaf recipe as this root's
    // production boundary (D157). Procedural roots mount no authored byte package, and the
    // census itself must never synthesize provenance from renderer counters — it only reads
    // what the producer declared here.
    if (root.userData && !root.userData.generatedVisualProducer) {
      root.userData.generatedVisualProducer = 'visual-factory-procedural';
    }
    const assetState = root.userData.authoredAssetState;
    if (!assetState || assetState.startsWith('authored')) installVisualBounds(root, !assetState);
    // Character-family builders stamp 'authored' with no visualBounds — the
    // first drawn-cull consult would pay the box walk inside a presented pass.
    // Pre-pay it here: builds already run inside paced residency lanes.
    if (root.userData && String(root.userData.authoredAssetState || '').startsWith('authored')) {
      primeDrawnCullStamps(root);
    }
  }
  return root;
}

// Reuse the existing nine-part Maw at its collision footprint. Keep scale on a parent:
// installFaunaMotion owns/resets the child root scale on every breath.
export function buildMawWorksiteVisual(entity) {
  if (!isIntactMawWorksiteBody(entity)) return null;
  const body = buildFaunaMesh(entity);
  if (!body) return null;
  const root = new THREE.Group();
  root.name = 'SF_MawWorksite';
  const collisionRadius = (live) => {
    const radius = Number(live?.mawPresentationRadius ?? live?.physicsBody?.radius);
    return Number.isFinite(radius) && radius > 0 ? radius : live.radius;
  };
  root.scale.setScalar(collisionRadius(entity) / 18);
  root.add(body);
  root.userData = { ...body.userData, mawWorksite: true };
  root.userData.updateAuthoredMotion = (live, now, a11y, state) => {
    root.scale.setScalar(collisionRadius(live) / 18);
    body.userData.updateAuthoredMotion(live, now, a11y, state);
    root.userData.faunaMotionRead = body.userData.faunaMotionRead;
    root.userData.faunaDriveState = body.userData.faunaDriveState;
  };
  return root;
}

// What the load makes resident: the closed list of cloned props, one template per distinct shape.
const residentWarmWarned = new Set();
const RESIDENT_ACTOR_WARM_LIST = Object.freeze([
  ['charge', 'charge', buildImpulseChargeShape],
  ['massSeed', 'massSeed', buildMassSeedShape],
  ...['A', 'B'].map(endpoint => ['masslineSnareAnchor', endpoint, () => buildMasslineSnareAnchorShape(endpoint)]),
  ...Object.keys(BOMB_ACCENTS).map(id => ['bomb', id, () => buildBombShape(id)]),
]);

export function createVisualFactory({
  renderer = null, readyPackagedBodies = null, planetDetailAdmission = null, rockSurfaceLibrary = null,
  ownChromeMaterials = false,
} = {}) {
  // Optional independent prewarm: a missing Surveyor map never joins opening waits.
  if (renderer) void preloadSurveyorSurface(renderer);
  if (renderer) preloadVolatileSurface(renderer).then((texture) => {
    if (!texture) return;
    for (const material of _pendingVolatileMaterials) applyVolatileSurface(material, texture);
    _pendingVolatileMaterials.clear();
  });
  const readyBodies = readyPackagedBodies || (renderer
    ? createReadyPackagedBodyCache({ residency: getAssetResidency(renderer), afterPicture: workAfterPicture }) : null);
  // Closed-list resident actors. A hit clones the template made at load; a miss counts a late build and
  // goes through the same shape + bind code, leaving the template behind for the next spawn.
  const residentActors = readyBodies && typeof readyBodies.cloneResidentActor === 'function' ? readyBodies : null;
  const residentActor = (kind, key, entity, shape, bind) => {
    if (!residentActors) return bind(shape(), entity);
    let root = residentActors.cloneResidentActor(kind, key);
    if (!root) {
      residentActors.noteLateBuild(kind);
      residentActors.captureResidentActor(kind, key, shape());
      root = residentActors.cloneResidentActor(kind, key);
      // The cache closed under us (renderer teardown): build the plain way.
      if (!root) return bind(shape(), entity);
    }
    return bind(root, entity);
  };
  const warmResidentActors = () => {
    if (!residentActors) return;
    for (const [kind, key, shape] of RESIDENT_ACTOR_WARM_LIST) {
      // A builder that throws leaves the template out; the spawn falls back to the late-build path.
      try {
        if (!residentActors.hasResidentActor(kind, key)) residentActors.captureResidentActor(kind, key, shape());
      } catch (err) {
        // Never escapes into renderer init or context-loss recovery; said once per template.
        const warnKey = `${kind}|${key}`;
        if (!residentWarmWarned.has(warnKey)) {
          residentWarmWarned.add(warnKey);
          console.warn('[visualFactory] resident prop warm failed', kind, key, err);
        }
      }
    }
  };
  warmResidentActors();
  const ownedRockSurface = rockSurfaceLibrary ? { library: rockSurfaceLibrary, materials: new Map() } : null;
  const ownedChrome = ownChromeMaterials ? new Map() : null;
  const chromeMaterials = ownedChrome && {
    environment: null,
    get(key, create) {
      if (!ownedChrome.has(key)) {
        const material = create();
        // Several detached roots can share this foil, but only this factory
        // retires it. Keep the same shader hook as the ordinary material cache.
        material.userData.spacefaceSharedAsset = true;
        installIllustratedSurface(material);
        ownedChrome.set(key, material);
      }
      return ownedChrome.get(key);
    },
  };
  return {
    setChromeEnvironment(environment) {
      if (!chromeMaterials || chromeMaterials.environment === environment) return;
      chromeMaterials.environment = environment;
      for (const material of ownedChrome.values()) {
        material.envMap = environment;
        material.needsUpdate = true;
      }
    },
    disposeOwnedChromeMaterials() {
      if (!ownedChrome) return;
      chromeMaterials.environment = null;
      for (const material of ownedChrome.values()) material.dispose();
      ownedChrome.clear();
    },
    disposeOwnedRockMaterials() {
      if (!ownedRockSurface) return;
      for (const material of new Set(ownedRockSurface.materials.values())) material.dispose();
      ownedRockSurface.materials.clear();
    },
    clearReadyPackagedBodies(reason) {
      surveyorSurfaceRendererLifecycle(renderer, reason);
      readyBodies?.clear(reason);
      if (reason !== 'renderer-destroyed') warmResidentActors();
    },
    readyPackagedBodyDiagnostics() { return readyBodies?.diagnostics() || { templates: 0, geometryBytes: 0, residentActors: 0, actorClones: 0, actorLateBuilds: 0 }; },
    build(e) {
      if (isRigWorkshopBody(e)) return stampBuiltVisual(buildRigWorkshopBody(e));
      if (isLanternWardBody(e)) return stampBuiltVisual(buildLanternWardVisual(e));
      try {
        if (!e) return null;
        // This mission keeps asteroid physics for the existing massline impact contract.
        // Reuse the authored vent-bowl; ordinary rock and ambient fauna keep their owners.
        if (isIntactMawWorksiteBody(e)) return stampBuiltVisual(buildMawWorksiteVisual(e));
        if (ironKrakenWreckProfileFor(e)) return stampBuiltVisual(createIronKrakenWreckVisual(e));
        // An articulated character owns its graph; static ship batching would freeze its arms.
        if (ironKrakenProfileFor(e)) return stampBuiltVisual(createIronKrakenVisual(e));
        if (isBorrowedVoiceRing(e)) {
          const root = new THREE.Group(); root.name = 'BorrowedVoiceRingAuthoredPending'; return root;
        }
        if (Number.isInteger(e.data?.veilNurseryRib)) return stampBuiltVisual(buildNurseryMineralRib(e));
        if (isLatchActor(e) || isTallyThreeAssessor(e)) {
          const root = new THREE.Group(); root.name = isLatchActor(e) ? 'LatchNineAuthoredPending' : 'TallyThreeAuthoredPending'; return root;
        }
        if (e.data?.ruckusPart) return stampBuiltVisual(buildRuckusVisual(e));
        if (e.data?.ruudPart) return stampBuiltVisual(buildRuudVisual(e));
        if (e.data?.ravelPart) return stampBuiltVisual(buildRavelVisual(e));
        if (e.data?.bracketPart) return stampBuiltVisual(buildBracketVisual(e));
        if (e.data?.solsticePart) return stampBuiltVisual(buildSolsticeVisual(e));
        // RUBRIC: the marker and its paint marks are authored; the filing hull (rubricPart 'hull') is an ordinary wreck.
        if (e.data?.rubricPart === 'body' || e.data?.rubricPart === 'mark') return stampBuiltVisual(buildRubricVisual(e));
        switch (e.type) {
          case 'ship': {
            if (e.data?.circuitNode === true) return stampBuiltVisual(buildCircuitNode(e));
            // The commander ring has to land even when a headless build cannot paint the hull.
            // In the game the hull builds, and the ring is added to that hull.
            const marked = e.data?.boss?.kind === 'commander';
            let hull = null;
            try {
              hull = stampBuiltVisual(optimizeStaticBatches(buildShipMesh(e, resolvePalette(e), chromeMaterials)));
            } catch (err) {
              if (!marked) throw err;
              hull = new THREE.Group();
            }
            if (marked) return markCircuitCommander(hull, e);
            return hull;
          }
          case 'asteroid': return stampBuiltVisual(freezeStaticPresentation(buildAsteroid(e, ownedRockSurface), { merge: false }));
          case 'station': return stampBuiltVisual(freezeStaticPresentation(attachStationHlod(buildStation(e), e)));
          case 'pickup': return stampBuiltVisual(buildPickup(e));
          case 'projectile': return stampBuiltVisual(buildProjectile(e));
          case 'drone': return stampBuiltVisual(e.data?.foldAberrant ? buildFoldAberrantVisual(e) : e.data?.vesper === true ? buildVesperVisual(e) : e.data?.morrow === true ? buildMorrowVisual(e) : buildDrone(e));
          case 'container': return stampBuiltVisual(buildPayload(e));
          case 'payload': return stampBuiltVisual(e.data?.foldAberrant ? buildFoldPayloadVisual(e) : buildPayload(e));
          case 'mine': return stampBuiltVisual(buildMine(e));
          case 'vectormine': return stampBuiltVisual(buildVectorMine(e));
          case 'charge': return stampBuiltVisual(residentActor('charge', 'charge', e, buildImpulseChargeShape, bindImpulseCharge));
          case 'bomb': {
            const payloadId = bombPayloadId(e);
            return stampBuiltVisual(residentActor('bomb', payloadId, e, () => buildBombShape(payloadId), bindBomb));
          }
          case 'massSeed': return stampBuiltVisual(residentActor('massSeed', 'massSeed', e, buildMassSeedShape, bindMassSeed));
          case 'masslineSnareAnchor': {
            const endpoint = snareEndpoint(e);
            return stampBuiltVisual(residentActor('masslineSnareAnchor', endpoint, e, () => buildMasslineSnareAnchorShape(endpoint), bindMasslineSnareAnchor));
          }
          case 'wreck': {
            const file = wreckPackagedFile(e);
            return stampBuiltVisual(readyPackagedWreck(readyBodies, file, e)
              || attachPackagedBody(freezeStaticPresentation(buildWreck(e), { merge: false }), file, e, readyBodies));
          }
          // Alien Ecology: organic fauna — procedural bodies, no authored GLB in the slice.
          case 'fauna': return stampBuiltVisual(buildFaunaMesh(e));
          // Verge-Layer: machine entities — kinematic procedural bodies (prism/custodian/auditor).
          case 'machine': return stampBuiltVisual(buildMachineMesh(e));
          // PQ-013: the colossal planet-site body (Q18 identity transaction spawns exactly one).
          case 'planet': return stampBuiltVisual(freezeStaticPresentation(buildPlanetSiteVisual(e, { detailAdmission: planetDetailAdmission })));
          // Lane/route infrastructure: buoys are scannable props (OFFLINE reads as an unlit lens);
          // traffic haulers are closed-form route visuals that must render as haulers, not as
          // player-cyan default kestrels — hence the neutral-team mule wrap.
          case 'beacon': return stampBuiltVisual(buildSiteBankPlateVisual(e) || buildSwarmFortifyVisual(e) || buildBeacon(e));
          case 'freighter': return stampBuiltVisual(optimizeStaticBatches(buildShipMesh(laneTrafficVisualEntity(e), resolvePalette(laneTrafficVisualEntity(e)))));
          case 'fx': return null; // fx entities are handled by the vfx particle system, not meshed
          // The Foundry billet and loose freight are procedural. Other props wear their package.
          case 'prop':
            if (e.data?.yardSlag) return stampBuiltVisual(buildYardSlagPuck(e));
            if (isArenaToy(e)) {
              if (e.data.propRole === 'billet') return stampBuiltVisual(buildFoundryBillet(e));
              if (e.data.propRole === 'spill_crate') return stampBuiltVisual(buildFoundrySpillCrate(e));
            }
            return stampBuiltVisual(buildFallback(e));
          default: return stampBuiltVisual(buildFallback(e));
        }
      } catch (err) {
        visualFactoryFallbackCount.count += 1;
        if (globalThis && globalThis.__SF_VISUAL_FACTORY_THROW__) throw err;
        if (globalThis && globalThis.__SF_VISUAL_FACTORY_LOG_FALLBACKS__) {
          const kind = e && e.type ? e.type : 'unknown';
          const defId = e && e.data && e.data.defId ? e.data.defId : '';
          console.warn(`[visualFactory] fallback ${kind}${defId ? `:${defId}` : ''}`, err);
        }
        try { return stampBuiltVisual(buildFallback(e)); } catch (_e) { return null; }
      }
    },
  };
}
