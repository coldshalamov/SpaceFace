import { npcPropulsionVisible } from './npcPropulsionOwnership.js';
import { getLoadSession } from './loadSession.js';
import { foundryGroundEventSpec } from './arenaSets/foundryEventLight.js';
import { getWorldFrame, noteWorldLayer, worldNowFor } from './worldFrame.js';
import { isLatchActor,latchNinePropulsionAwake,createLatchNinePlumeBatch } from './latchNineVisuals.js';
import { createParticlePriorityIndex } from './particlePriorityIndex.js';
// VFX system (ARCHITECTURE §2.4, §4.4; design/specs/10). A purely-cosmetic presentation layer.
// It owns a pooled GPU shard cloud, folded impulse sheets, baked density-film transients and
// a sorted normal-blended smoke bucket, and is
// driven entirely by event-bus events — it NEVER writes sim state. update(frameDt) is called every
// animation frame inside renderFrame (after render.draw), so it integrates/ages pools and the new
// state is drawn on the following frame. Determinism is irrelevant here: VFX may use Math.random()
// (cosmetic, never serialized).
//
// ── NAVIGATION INDEX (2,765 lines) — grep destinations for common queries ──
//   Public surface:  EVENT_LIGHT_POOL_SIZE (L15), eventLightPoolSizeFor (L16), vfx{} (L85), createVfxPrecompileSalvo (L2510)
//   Lifecycle:       init (L88) · inspect/diagnostics (L126) · _initPools (L147) · _subscribe (L256) · update (L1928)
//   Spawn helpers:   _spawnParticle (L318) · _spawnSprite (L337) · _activate/_retireParticle (L371/377) · _activate/_retireSprite (L394/399)
//   Combat effects:  _onFire/muzzle flash (L590) · _onProjectileHit (L635) · _onDamage/shield ripple (L676)
//   VFX NEXT ports:  impact_concussion → 'concussive-slam' case + _onCollisionConsequence ·
//                    destruction_light → _emitDestructionLightBeats (ignition, non-capital) ·
//                    massline_latch → _onTetherLatch · massline_tension → _updateTetherCable ·
//                    massline_release → _onTetherSnap target-end momentum-aimed burst (the R3B
//                    clean-release grammar is acceptance-pinned particle-silent)
//   Explosions:      _onKilled · _onDestroyed · _queueExplosion · _emitExplosionPhase
//   Mining:          _initMiningBeam (L1072) · _onMiningStart/Stop (L1112/1128) · _updateMiningBeam (L1136) · _onMiningTick (L1607) · _onMiningYield (L1649) · _initSeamMarkers (L1397)
//   Tether:          _initTetherCable (L1202) · _updateTetherCable (L1278) · _onTetherSnap (L1461) · _onTetherLatch (L1483) · _initArcPreview/_updateArcPreview (rung 12, after _updateTetherCable)
//   Cruise/jump:     _onCruiseCharging/Engaged/Dropped · _onDirectTravelPresentationCue · _spawnTravelVectorWake
//   Engine trails:   _onThrust (L1670) · _emitEngineTrail (L1849) · _emitReverseNozzleTrail (L1691) · _onBoost (L1729) · _onDash (L1761)
//   AI cues:         doctrine tells (./vfx/doctrineTellVfx.js; pool/wiring remain here)
//   NPC jobs:        signatures and contact pictures (./vfx/npcJobSignatureMethods.js; cadence/pools remain here)
//   Presentation:    _onPresentationCue (L772) · _presentationStyle (L863) · _spawnPresentationSprite (L828)
//   Trails/sockets:  _refreshTrailCandidates (L463) · _trailSocketObjects (L560) · _writeTrailSocketPose (L496)
//   Energy volumes:  _initEnergy (L1971) · _updateEnergy (L1961)  [createEnergyVolume imported from ./energy/]
//   Pickup/loot:     _onPickup (L1828) · _onChargeDetonated (L1553)
//   Event→handler wiring: see _subscribe (L256). Full event routing map: docs/EVENT_ROUTING.md
// ── end index ──
import * as THREE from 'three';
import { createIronKrakenDebris, ironKrakenDeathProfile } from './ironKrakenDebris.js';
import { ironKrakenProfileFor } from '../data/ironKraken.js';
import { occupantGenerationOf } from '../core/entity.js';
import { publishMaterialFields } from './vfx/materialEnvironment.js';
import { createMaterialContactRead, readMaterialContact } from './vfx/materialDirector.js';
import { bolusCableStyle, applyBolusCableProfile } from './bolusCable.js';
import { createLineHardware } from './lineHardware.js';
import { readLineVisualProfile, applyLineClassCableProfile } from './lineVisualProfile.js';
import { modelTruthPlumeSocketName, modelTruthTrailSocketName } from '../data/modelTruth.js';
import { isCeresWorkfleetPropulsion, ceresWorkfleetPropulsionAwake, createCeresWorkfleetPlumeBatch } from './ceresWorkfleetVisuals.js';
import { ActionVfx, ACTION_VFX_EVENTS } from './actionVfx.js';
import { StationOperationVfx } from './vfx/stationOperationVfx.js';
import { BombDetonationVfx } from './vfx/bombDetonationVfx.js';
import { createDoctrineTellMethods } from './vfx/doctrineTellVfx.js';
import { createTetherCableEventMethods } from './vfx/tetherCableEventMethods.js';
import { createNpcJobSignatureMethods } from './vfx/npcJobSignatureMethods.js';
import { StatusMatterVfx, collectHeatedMaterialBodies } from './vfx/statusMatterVfx.js';
import { CombatContactVfx } from './vfx/combatContactVfx.js';
import { DamagedPortVfxPlanner } from './vfx/damagedPortVfx.js';
import { resolveWreckAgeS, wreckBurnPicture } from './vfx/wreckAftermathState.js';
import {
  arrivalReadForSpawn,
  ARRIVAL_FLASH_LIFE_S,
  ARRIVAL_SHEET_LIFE_S,
  ARRIVAL_BRAKE_LIFE_S,
  ARRIVAL_STREAK_LIFE_S,
} from './arrivalRead.js';
import {
  SEEKER_TELL_COLOR_OTHER,
  SEEKER_TELL_COLOR_YOU,
  SEEKER_TELL_GAIN_OTHER,
  SEEKER_TELL_GAIN_YOU,
  SEEKER_TELL_LIFE_S,
  SEEKER_TELL_MAX_ACTIVE,
  SEEKER_TELL_MAX_RANGE_WU,
  SEEKER_TELL_REDUCED_PERIOD_MUL,
  seekerTellHuntsPlayer,
  seekerTellLit,
  seekerTellOfProjectile,
  seekerTellPhase,
  seekerTellSizes,
} from './seekerTell.js';
import { createToolConduitGeometry, installToolConduitShader } from './toolConduit.js';
import { FieldForcePresentation } from './forceLanguage/fieldForcePresentation.js';
import { GyreSnarePresentation } from './forceLanguage/gyreSnarePresentation.js';
import { createSwitchbackView } from '../features/convoyRaid/view.js';
import { createStormChasePresentation, readStormChaseView } from '../features/stormChase/index.js';
import { createCatalystPresentationAdapter } from '../features/kineticCatalysts/presentation.js'; // PORT-PRO-FIVE KINETIC CATALYSTS
import { getPromptDeck } from '../ui/promptDeck.js';
import { createEmergentPrimitivePools } from './forceLanguage/emergentPrimitivePools.js';
import { EmergentPayloadPresentation } from './forceLanguage/emergentPayloadPresentation.js';
import { fieldSignature } from './forceLanguage/catalog.js';
import { createForceSurfacePrecompileMesh, SweptSurfaceBatch } from './forceLanguage/sweptSurfaceBatch.js';
import { createEnergyVolume, createMasslineRibbonMaterial, createPlumeMaterial, createPlumeVolume, updateEnergyMaterial } from './energy/energyMaterials.js';
import {
  commitTrailStreakInstances,
  createPrecompileTrailSurfaces,
  createRibbonTrail,
  createRibbonTrailBatch,
  initTrailStreakPool,
  updateTrailStreakInstance,
} from './engineTrailSurfaces.js';
import {
  createShardStreakCloud,
  resizeShardStreakCloud,
  SHARD_BUFFER_BINDINGS,
} from './particleShards.js';
import { isHostileToPlayer } from '../systems/scannerReadModel.js';
import { indexedShipLikeScan, indexedTypeScan, entityIndexLaneVersion, entityIndexVersion } from '../world/livingWorldViews.js';
import { resolveFractureProgress, resolveVeinFracturePattern } from './asteroidMotionPresentation.js';
import { resolveFunnelMoteStream, spiralMoteWithinDraw } from './pickupMotionPresentation.js';
import { notePresentationFrame } from './worldFrame.js';
import { MOMENTUM_SINK_FRAME_KIND } from '../combat/momentumSink.js';
import { MOMENTUM_SINK_STATUS_ID } from '../data/combatDefs.js';
import {
  partIdFromSlotUrls,
  resolveEngineProfile,
  resolveEngineProfileId,
  getEngineProfileBase,
  resolveMuzzleProfile,
  resolveProjectileTrailProfile,
  resolveImpactPresentationProfile,
  buildProjectileTrailSpawnPlan,
  createProjectileTrailSpawnPlanScratch,
  assertProjectileTrailProfileContracts,
} from './vfxProfiles.js';
import { createRenderFrameMembrane } from './frameCoordinates.js';
import { createBroodPresentation } from './broodPresentation.js';
import {
  beginPresentedAnchorFrame, endPresentedAnchorFrame, presentedAnchorRot, presentedAnchorXZ,
} from './presentedAnchor.js';
import { representativeActorForId, representativePlayer, structuralActorIsSuperseded } from './representativeCombatActors.js';
import { tetherVisualRadius } from '../runtime/combatLineFrames.js';
import { ACTIVE_COMBAT_BEAM_CAPACITY } from '../runtime/combatBeamFrames.js';
import { weaponReceiptOwner } from '../runtime/requiredWeaponOutcomes.js';
import { readOwnedExceptionalSpeed } from './velocityLanguage.js';
import { noteShadowCensusLightMutation } from './shadowDepthAdmission.js';
import {
  lootMagnetFocusDelta,
  shouldDrawLootMagnetTrail,
  shouldDrawTableVfx,
  TABLE_LOOT_MAGNET_CAP_WU,
  tableLookAtDelta,
  tableLookAtOrigin,
  tableNpcTrailTier,
  tableVfxDrawWuFromState,
  projectileOnReadableFrame,
} from './tabletopPolicy.js';
import { hasActiveSpatialHash } from '../core/spatialQuery.js';
import { PROJECTILE_DRAW_PAD_WU } from '../combat/projectileFlight.js';
import { applyFlashAccessibility, resolveVfxAccessibilityProfile, clampFlashToScreenCap } from './vfxAccessibility.js';
import { EVENT_LIGHT_DECAY, EVENT_LIGHT_GAIN, presetFor, scalePreset } from './vfxColorLightDirector.js';
import { AMBIENT_FIXTURE_KEYS, makeAmbientFixtureReads, selectAmbientFixtures } from './ambientFixtures.js';
import { createSceneLight, nocturneForScene, eventPriorityClass } from './nocturne/bridge.js';
import { NOCTURNE_PRIORITY } from './nocturne/registry.js';
import {
  collectStatusAttachedVictims,
  planStatusAttachedEmit,
  statusAttachedAccessibility,
} from './statusAttachedVfx.js';
import { addShieldContact } from './weapons/shieldContacts.js';
import { isMortalBlowContact, resolveMortalBlowPlan } from './vfx/mortalBlowRead.js';
import {
  isSurvivorEjectMoment,
  SURVIVOR_EJECT_CUE_ID,
  SURVIVOR_EJECT_FLARE_PLAN,
  SURVIVOR_EJECT_PRIORITY,
} from './vfx/survivorEjectRead.js';
import {
  isBroodBurstMoment,
  broodBurstHue,
  broodBurstPlan,
  BROOD_BURST_PRIORITY,
} from './vfx/broodBurstRead.js';
import {
  isMineStrikeMoment,
  isMineTurnMoment,
  mineStrikeHue,
  mineStrikeColorCss,
  mineStrikePlan,
  mineTurnPlan,
  MINE_STRIKE_PRIORITY,
} from './vfx/mineStrikeRead.js';
// The strike scrape's fixed scatter fan (radians off the contact bearing).
const MINE_STRIKE_SCATTER_FAN = Object.freeze([-0.45, 0.1, 0.6]);
import {
  isWreckResolveMoment,
  wreckResolvePlan,
  MARKER_RGB,
  WRECK_PING_WINDOW_S,
  WRECK_RESOLVE_PRIORITY,
} from './vfx/wreckResolveRead.js';
import {
  isCrushMoment,
  crushHue,
  crushColorCss,
  crushPlan,
  CRUSH_PRIORITY,
} from './vfx/crushRead.js';
import {
  isGhostRevealMoment,
  isGhostEscapeMoment,
  ghostResolvePlan,
  ghostEscapePlan,
  ghostEscapePosition,
  ghostColorCss,
  ghostHues,
  GHOST_RESOLVE_PRIORITY,
} from './vfx/ghostResolveRead.js';
// The crush spark fan (radians off the closing bearing) — fixed, no per-event randomness.
const CRUSH_SPARK_FAN = Object.freeze([-0.7, -0.25, 0.2, 0.65]);
// The ghost melt's fixed dissolve drift directions (radians) — no per-event randomness.
const GHOST_MELT_FAN = Object.freeze([0.4, 1.9, 3.4, 4.9]);
import { isHiveSacBody, HIVE_SAC_VOICE } from './vfx/hiveSacRead.js';
import { collisionThrowRead, impactAxisAngle, impactRead } from './combat/impactRead.js';
import {
  collisionDisplayDeltaV,
  collisionImpactLight,
  collisionImpactMagnitude,
} from './combat/collisionImpactScale.js';
import { readWantedSearchVolume } from '../presentation/wantedSearchVolume.js';
import { readCustomsWeir } from '../presentation/customsWeir.js';
import { routeRibbon, ROUTE_RIBBON_BRIGHTNESS, setPieceRibbons } from '../presentation/routeRibbon.js';
import {
  broadcastDishBeatRecord,
  createStationSideEventVfxFrameScratch,
  resolveStationSideEventVfxProfile,
  STATION_SIDE_EVENT_VFX_CAPACITY,
  writeStationSideEventVfxFrame,
} from './stationSideEventVfx.js';
import {
  createNpcJobSignatureFrameScratch,
  NPC_JOB_SIGNATURE_CAPACITY,
} from './npcJobSignatureVfx.js';
import {
  CERES_JOB_ACTION_RECEIPT_EVENT,
  CERES_JOB_ACTION_VFX_ADMISSION_PRIORITY,
  createCeresJobActionVfxController,
} from './ceresJobActionVfx.js';
import {
  LAW_HEAT_ADMISSION,
  LAW_HEAT_COLORS,
  LAW_HEAT_LIGHT_KEY,
  LAW_HEAT_WORST_CASE_LIGHT_SLOTS,
  createLawHeatTelegraphController,
  scanSweepAngle,
  scanSweepIntensity,
  suspicionDisplayIntensity,
} from './lawHeatTelegraphVfx.js';
import { ContinuousPlumeSystem } from './thruster/systems/continuousPlume.js';
import { RcsImpulseSystem } from './thruster/systems/rcsImpulse.js';
import {
  FamilyProductionFleet,
  FLEET_MAX_SHIPS,
  FLEET_SOCKETS_PER_SHIP,
} from './thruster/systems/familyFleet.js';
import { PlasmaStreamSystem } from './thruster/systems/plasmaStream.js';
import { combatPaceThrusterStretch } from './combatPacePresentation.js';
import { VolumetricPlumeSystem } from './thruster/systems/volumetricPlume.js';
import {
  PLAYER_PLASMA_STREAM_RECIPE,
  PLAYER_RETRO_VOLUME_RECIPE,
} from './thruster/recipes/plasmaStreamRecipe.js';
import {
  applyPlayerRetroVolume,
  PlayerRetroJets,
  reverseNeedleEmissionAllowed,
} from './thruster/systems/playerRetroVolume.js';
import {
  OverflowRibbonJets,
  OVERFLOW_ROLE_MAIN,
  OVERFLOW_ROLE_REVERSE_LEFT,
  OVERFLOW_ROLE_REVERSE_RIGHT,
  OVERFLOW_ROLE_VENT_PORT,
  OVERFLOW_ROLE_VENT_STARBOARD,
} from './thruster/systems/overflowRibbonJets.js';
import {
  KESTREL_MAIN_PLUME_RECIPE,
  KESTREL_RCS_RECIPE,
} from './thruster/recipes/kestrelRecipes.js';
import {
  resolveThrusterRecipes,
  collectThrusterTextureIds,
  listThrusterRecipePacks,
} from './thruster/recipes/registry.js';
import {
  allocateThrusters,
  buildCommandedWrench,
  createAllocationOutput,
  detectExternalPull,
  resolveHullThrusterLayout,
  THRUSTER_DEADBAND,
  THRUSTER_ROLES,
} from './thruster/thrusterAllocator.js';
import { arenaFloorLawFor } from '../data/arenaFloorLaw.js';
import { PersistentCombatBeamPool, beamViewDistance, createPersistentBeamPrecompileMeshes } from './combat/persistentBeams.js';
import { isComposedMiningCue, isComposedTravelCue } from './vfx/worldCueRecipes.js';
import { FLIPBOOK_SHEETS, flipbookSheetPath, isCachedFlipbookTexture } from './combat/flipbookSprites.js';
import {
  BOLT_VARIANT,
  FLIGHT_MODE,
  createWeaponVfxPresenter,
  createEnergyBoltPrecompileMesh,
  WeaponDischargePool,
  IMPACT_KIND,
  WeaponRibbonPool,
  DistortionField,
  HullScorchPool,
  recipeUsesSweptMuzzle,
  recipeUsesRibbonWake,
  resolveWeaponRecipe,
  WEAPON_SOCKET_NAME,
  visiblePointLightBudget as weaponVisiblePointLightBudget,
  WEAPON_LIGHT_POOL_SIZE,
  worldSizeForPixels,
} from './weapons/index.js';
import {
  explosionPattern01,
  explosionPatternSigned,
  PhasedExplosionLifecycle,
} from './combat/phasedExplosions.js';
// IMPACTS LANE. One contact becomes ONE composed recipe: authored structure, then the gas layer's
// material, then the debris layer's solids. Those two layers must never subscribe to a simulation
// event themselves; they are called from `emitImpact`, which is the sole trigger.
import {
  createImpactRecordPool,
  writeImpactRecord,
} from './combat/impactEventRecord.js';
import { markKindForMaterial } from './weapons/contactMarks.js';
import { ArcadeStructuralFx } from './combat/arcadeStructuralFx.js';
import { createGasSystem } from './combat/gas/gasVolumeField.js';
import { isVfxBudgetActive, VFX_BUDGET } from './vfx/vfxBudget.js';
import {
  createGpuParticlePool,
  effectsLeanEnabled,
  particleLifeAlpha,
  particleLifeSize,
  spritePuffGrowth,
} from './vfx/gpuParticlePool.js';
import { FRAGMENT_FAMILY, createFragmentAtlas, resolveFragmentFamily } from './vfx/fragmentFamilies.js';
import { impactOutwardNormal, impactTangentFraction } from './combat/impactEventRecord.js';
import { setSharedGpuParticlePool } from './vfx/gpuParticlePool.js';

const _leanImpactNormal = { x: 0, y: 0, z: 0 };
import {
  VFX_WAKE_PHASE_AFTER,
  buildVfxWakeTable,
  createVfxWakeRegistry,
} from './vfx/vfxWakeRegistry.js';
import {
  BODY_SOCKET_ROLES,
  LEGACY_RCS_SOCKET_KEY,
  createBodySocketReader,
  socketAuthoredForward,
  socketRetroIris,
} from './thruster/bodySockets.js';
import { GAS_VOLUME_PAYLOAD_READY } from './combat/gas/gasVolumeData.js';
import { DENSITY_VOLUME_PAYLOAD_READY } from './combat/densityVolumeData.js';
import { ExplosionRupture, explosionSourceMaterial } from './combat/explosionRupture.js';
import { TetherWebFx } from './combat/tetherWebFx.js';
import { RockCuePresentation } from './rockCuePresentation.js';
import { NpcCableFx } from './combat/npcCableFx.js';
import {
  commitInstancedSpriteBuckets,
  createInstancedSpriteBuckets,
  flipbookSheetTexture,
  resetInstancedSpriteBuckets,
  writeInstancedSprite,
  writeInstancedSpriteFields,
} from './combat/instancedSpritePool.js';
import {
  assertDynamicBufferOwnerWritable,
  commitDynamicBufferOwner,
  markDynamicBufferItems,
  registerDynamicBufferOwner,
  replaceDynamicBufferAttribute,
  unregisterDynamicBufferOwner,
} from './dynamicBufferRanges.js';
import { resolveRcsFirings, resolveActuatorScale, mainDriveDemand } from './rcsJets.js';
import { PROPULSION_PROFILES, resolvePropulsionProfile } from '../core/flight/propulsionCatalog.js';
import {
  resolveForceNeonScale,
  resolveMasslineCableProfile,
  resolveMasslineCableRadiance,
  resolveMasslineWhipGlow,
  resolveTetherCableView,
  tetherEndpointIsStale,
  resolveTumbleContinuousVfxPlan,
} from './masslinePresentation.js';
import {
  MASSLINE_CABLE_COLLAR_COUNT,
  MASSLINE_CABLE_SEGMENT_CAPACITY,
  createMasslineCenterline,
  createMasslineCollarSurface,
  createMasslineRibbonSurface,
  writeMasslineCenterline,
  writeMasslineCollarSurface,
  writeMasslineRibbonSurface,
} from './masslineCableSurface.js';
import { INACTIVE_TUMBLE_VFX_PLAN, tumbleVfxLooksActive } from './inactiveVfxPlan.js';
import {
  createMasslineReleaseArcPlan,
  resolveMasslineReleaseArcPlan,
} from './masslineReleaseArc.js';
import { MasslineReleaseMatter } from './vfx/masslineReleaseMatter.js';
import {
  MASSLINE_SWING_TRACE_CAPACITY,
  MASSLINE_SWING_TRACE_LIFE_S,
  MASSLINE_SWING_TRACE_MIN_TANGENTIAL,
  createMasslineSwingTrace,
  createMasslineSwingTraceGeometry,
  pushMasslineSwingSample,
  resetMasslineSwingTrace,
  writeMasslineSwingTraceGeometry,
} from './masslineSwingTrace.js';
import {
  createMasslineLatchRim,
  resolveMasslineLatchRimPlan,
  updateMasslineLatchRim,
} from './masslineLatchRim.js';
import { createPowerPreview } from './powerPreview.js';
import { PowerFx, createPowerFxPrecompileGroup } from './vfx/kit/powerFx.js';
import { applyPowerLight, hasPowerDeck } from './vfx/kit/powerVisualShared.js';
import { pinEngineDrive } from './vfx/kit/powerPinBomb.js';
import { ShipMarkers } from './vfx/kit/shipMarkers.js';
import { powerHeld, powerPreviewPlan } from '../data/powerPreview.js';
import {
  createMasslineChainReadout,
  createMasslineChainReadoutGeometry,
  resetMasslineChainReadout,
  resolveMasslineChainReadoutPlan,
  masslineChainNoteRelease,
  masslineChainNoteContact,
  masslineChainNoteAftermath,
  masslineChainBindMarker,
  masslineChainBindWreckEntity,
  writeMasslineChainReadoutGeometry,
} from './masslineChainReadout.js';
import {
  createDockingCradle,
  createDockingCradleGeometry,
  releaseDockingCradle,
  resetDockingCradle,
  updateDockingCradle,
  writeDockingCradleGeometry,
} from './dockingCradle.js';
import {
  buildDockApproachLayout,
  createDockApproachGeometry,
  DOCK_APPROACH_MAX_RANGE_WU,
  DOCK_APPROACH_STATION_CAP,
  resolveDockApproachPlan,
  writeDockApproachGeometry,
} from './dockApproachBeacons.js';
import {
  createSalvageLampGeometry,
  SALVAGE_LAMP_CAP,
  SALVAGE_LAMP_MAX_RANGE_WU,
  salvageLampGlow01,
  salvageLampHalfWidthWu,
  salvageLampLive,
  writeSalvageLampQuads,
} from './salvageLamp.js';
import {
  resolveStormCrossingBeat,
  stormStaticTickPlan,
  STORM_STATIC_CADENCE_HZ,
  STORM_STATIC_REDUCED_CADENCE_HZ,
} from './hazardStormRead.js';
import { resolveStormDepartureBeat } from './stormDepartureRead.js';
import { resolveHullDustWakePlan } from './hullDustWake.js';
import {
  gateEmergenceArm,
  gateEmergenceTickPlan,
} from './gateEmergenceRead.js';
import {
  createStormZoneGeometry,
  resolveStormZonePlans,
  writeStormZoneGeometry,
} from './stormZoneField.js';
import {
  APRON_FLOOD_INDICES_PER_QUAD,
  APRON_FLOOD_MAX_RANGE_WU,
  APRON_FLOOD_STATION_CAP,
  buildApronFloodLayout,
  APRON_FLOOD_VERTICES_PER_QUAD,
  createApronFloodGeometry,
  resolveApronFloodPlan,
  writeApronFloodGeometry,
} from './apronFloodlights.js';
import {
  ENGINE_WASH_RANGE_WU,
  ENGINE_WASH_SURFACE_KINDS,
  engineWashEmitPayload,
  engineWashSlot,
  resolveEngineWashContact,
  shouldEmitEngineWash,
} from './engineWash.js';
import { pitchPresentationEpoch, shipPitchCandidates } from './shipPitchPresentation.js';
import {
  MOMENTUM_SINK_VFX_COLORS,
  MOMENTUM_SINK_VFX_HZ,
  MOMENTUM_SINK_VFX_TARGET_CAPACITY,
  createMomentumSinkVfxPlanScratch,
  resolveMomentumSinkVfxPlan,
} from './momentumSinkVfx.js';
import {
  DEFAULT_VFX_ADMISSION_PRIORITY,
  deriveVfxAdmissionMetadata,
  isPlayerFacingVfxAdmission,
  normalizeVfxAdmissionPriority,
} from '../presentation/vfxAdmissionPriority.js';
import { emitImpactAudioCue } from '../systems/presentationAdapters.js';
import {
  admitStructuralFxCue,
  STRUCTURAL_FX_CUE_KIND,
} from '../presentation/cueArbitration.js';
import { impactMaterialForTarget, resolveCausalVfxPresentation } from '../presentation/causalVfxGrammar.js';
import { impactRadiusWU, impactSeverityForAmount } from './vfx/impactFeel.js';
import { createExplosionPresentationMethods } from './vfx/explosionPresentationVfx.js';
import { createWeaponImpactVfxMethods } from './vfx/weaponImpactVfx.js';
import { CauseMarkLayer } from './vfx/causeMarks.js';
import { StationNightLightLayer } from './vfx/stationNightLights.js';
import { collectHullWounds, resolveWoundBeat, resolveWoundMetalHeat, woundWorldPoint } from './vfx/woundSmoke.js';
import { WOUND_METAL_HEAT_S } from './vfx/woundSmoke.js';
import { bodyHitEnabled, bodyDamageTier as bodyDamageTierRaw, tierEmitRates, seed01, seedSigned, reflectAxis, corkscrewOffset, BODY_TIER_SPARKS, BODY_TIER_FIRE } from './vfx/bodyHitRead.js';
import { hullHitFlashBook } from './hullHitFlash.js';
const _bodyReflectOut = { x: 0, z: 0 };
// With the A/B switch off the ladder is the old one: smoke from 40 % hull, nothing above it.
function bodyDamageTier(hull, hullMax) {
  if (bodyHitEnabled()) return bodyDamageTierRaw(hull, hullMax);
  return hullMax > 0 && hull > 0 && hull / hullMax < 0.4 ? 1 : 0;
}
import { resolveLineShieldSustain, shieldBiteDir } from './vfx/lineShieldBite.js';
import { BeaconLampLayer } from './beaconLampLife.js';
import {
  presentShipBoost,
  presentShipDash,
  presentShipRcsPulse,
} from './vfx/shipManeuverVfx.js';
import {
  createMonofilamentBlade,
  hideMonofilamentBlade,
  MONOFILAMENT_BLADE_HEAD,
  MONOFILAMENT_BLADE_TAUT_RATIO,
  updateMonofilamentBlade,
} from './vfx/monofilamentBlade.js';
export { MONOFILAMENT_BLADE_HEAD, MONOFILAMENT_BLADE_TAUT_RATIO } from './vfx/monofilamentBlade.js';
import {
  plumeAchievedPicture,
  collisionEventClass,
  hullLocalHit,
  createSpectacleBook,
  spectacleFor,
  createProjectileBodies,
  stepProjectileBody,
  stopProjectileBody,
  releaseCuePicture,
  releaseCutMark,
  bindKillStreak,
  ricochetSecondPath,
  duplicateBombDropsFlash,
  causeSilhouetteSegments,
} from './vfx/effectsCause.js';
import { resolveAdditionalActionVfxReceipt } from './vfx/actionEventRecipes.js';
import { spawnCausalStructuralBurst } from './combat/causalStructuralBurst.js';
import { stampOpeningSubmissionPackage } from './openingSubmissionPlan.js';
import { dedupError } from '../core/warnDedup.js';

// Wave-143 (boot F1): shared readiness for the deferred _initPools — both volume payloads
// arrive via dynamic import kicked at their module evals (see the two data modules).
const VFX_VOLUME_PAYLOAD_READY = Promise.all([GAS_VOLUME_PAYLOAD_READY, DENSITY_VOLUME_PAYLOAD_READY]);

const EMPTY_TRAIL_SOCKETS = Object.freeze([]);
const VFX_TRAIL_LANES = ['shipLike'];
const WRECK_WISPS_LANES = ['wrecks'];
const LOOT_MAGNET_LANES = ['pickups', 'payloads'];
/** Membership lanes for the seam-marker / projectile-trail quiet latches — seam reads
 * asteroids, projectile trails read projectiles; other churn can't wake them. */
const VFX_SEAM_LANES = ['asteroids'];
const VFX_PROJECTILE_LANES = ['projectiles'];

function vfxMembershipVersion(state, lanes) {
  const laneVersion = entityIndexLaneVersion(state, lanes);
  return laneVersion === -1 ? entityIndexVersion(state) : laneVersion;
}

// FB-096 — contact scratch is part of slot construction, never a first-contact gift.
// A working hull's first weld/sampler beat used to mint three Vector3s, a Box3, and the
// traverse closure inside the presenting frame; every npc-job signature slot and the pirate
// scratch now owns them from pool fill. `_emitNpcJobContact` keeps this as its defensive
// fallback for harness-built bare slots only — pool slots never re-enter it.
export function initNpcJobContactScratch(slot) {
  slot.contactVertex = new THREE.Vector3();
  slot.contactPoint = new THREE.Vector3();
  slot.contactFrom = new THREE.Vector3();
  slot.contactBox = new THREE.Box3();
  slot.contactVisit = (part) => {
    const attr = part.isMesh && part.geometry && part.geometry.attributes.position;
    if (!attr) return;
    const stride = Math.max(1, Math.ceil(attr.count / 128));
    for (let i = 0; i < attr.count; i += stride) {
      slot.contactVertex.fromBufferAttribute(attr, i).applyMatrix4(part.matrixWorld);
      const d2 = slot.contactVertex.distanceToSquared(slot.contactFrom);
      if (d2 < slot.contactBest) {
        slot.contactBest = d2;
        slot.contactPoint.copy(slot.contactVertex);
      }
    }
  };
  return slot;
}

// SF-266 — deterministic order for spatial-hash candidate lists. EntityList/index order is
// not guaranteed inside a radius result, so seam-marker iteration sorts by stable id.
// The query opts stay a frozen constant: a literal in the 20 Hz beat would allocate.
const SEAM_MARKER_QUERY_OPTS = Object.freeze({ countDiagnostics: false });
function compareSeamCandidateIds(left, right) {
  const a = left && left.id, b = right && right.id;
  if (Number.isFinite(a) && Number.isFinite(b)) return a - b;
  const sa = String(a), sb = String(b);
  return sa < sb ? -1 : sa > sb ? 1 : 0;
}

// Release-side counterpart: a recycled slot drops its target and sampled surface without
// allocating — vectors and the box are reset in place so the next claim starts empty, never
// holding a departed client's transform or mesh root.
export function resetNpcJobContactScratch(slot) {
  slot.contactRef = null;
  slot.contactRefreshAt = 0;
  slot.contactTarget = null;
  slot.contactBest = Infinity;
  slot.contactSurfaceRoot = null;
  slot.contactSurfaceUntil = 0;
  if (slot.contactVertex) slot.contactVertex.set(0, 0, 0);
  if (slot.contactPoint) slot.contactPoint.set(0, 0, 0);
  if (slot.contactFrom) slot.contactFrom.set(0, 0, 0);
  if (slot.contactBox) slot.contactBox.makeEmpty();
  return slot;
}

const EMPTY_PROJECTILE_DATA = Object.freeze({});
const EMPTY_VIDEO_SETTINGS = Object.freeze({});
// Shared no-options token for _eventLight so light calls stay allocation-free.
const _FLASH_LIGHT_BLANK_OPTS = Object.freeze({});
const PROJECTILE_TRAIL_DIAG_CLASSES = Object.freeze([
  'kinetic', 'rail', 'missile', 'plasma', 'pulse', 'emp', 'other',
]);

// ── RCS truth (ledger RC-3) ──────────────────────────────────────────────────────────────────
// Signed actuator demand selects the correct nozzles. The pooled production recipe owns their
// directional shape, reduced-motion behavior, and lifecycle; no second particle-puff owner exists.
// The event-light pool size is part of the shader-program cache key (three bakes visible light
// count into every program). Keep the visible-light count invariant across live settings changes;
// accessibility scales intensity at the event choke point instead of adding/removing lights and
// forcing a whole-scene shader recompile.
export const EVENT_LIGHT_POOL_SIZE = 6;
// Sustained residents (player plume, field-power glows, living-material contact, gyre payload) may
// never hold every slot: at least this many stay transient-claimable so a contact/impact flash
// always has a home. A resident that cannot fit degrades for the frame and re-upserts next frame.
export const EVENT_LIGHT_TRANSIENT_RESERVE = 2;
// Incoming fire on the player, and any contact the player caused or aimed at, is not ambient. Its
// derived band must clear the authored impact/collision preset rows (0.6/0.75) or a busy NPC fight
// can out-prioritize the hit that is landing on the player. Explosions and shield breaks (0.9+)
// still outrank it, so the event hierarchy stays honest.
export const PLAYER_FACING_CONTACT_PRIORITY_FLOOR = 0.78;
export { WEAPON_LIGHT_POOL_SIZE };
const PLAYER_PLUME_EVENT_LIGHT_KEY = 'player-plume';
const PLAYER_PLUME_EVENT_LIGHT_PRIORITY = 0.72;
// Sustained power-glow slots. Two at most; with the plume and the other named residents the whole
// sustained set is still capped below EVENT_LIGHT_POOL_SIZE, leaving the transient reserve free.
const FIELD_POWER_LIGHT_KEYS = Object.freeze(['field-power-0', 'field-power-1']);

// Engine plumeCore ('#36c8ff'-style) as raw 0..1 RGB, matching the family eventLight recipe
// convention (parsed hex, no color-management round trip). Scratch-filled, never allocated.
function enginePlumeCoreRgbInto(engine, out) {
  const hex = engine && typeof engine.plumeCore === 'string'
    && /^#[0-9a-fA-F]{6}$/.test(engine.plumeCore)
    ? engine.plumeCore : '#36c8ff';
  out.r = parseInt(hex.slice(1, 3), 16) / 255;
  out.g = parseInt(hex.slice(3, 5), 16) / 255;
  out.b = parseInt(hex.slice(5, 7), 16) / 255;
  return out;
}
export function eventLightPoolSizeFor(_video) {
  return EVENT_LIGHT_POOL_SIZE;
}
export function visiblePointLightBudget(_video) {
  return weaponVisiblePointLightBudget(EVENT_LIGHT_POOL_SIZE);
}

export function activeWeaponRenderGraph(state) {
  const graph = state && state.render && state.render.renderGraph;
  return graph && state?.settings?.video?.renderGraph === true ? graph : state?.render?.bloom || null;
}

export function weaponPresenterDepthTexture(_activeGraph) {
  // SpaceRenderGraph currently exposes only sceneTarget.depthTexture. That texture is attached to
  // the framebuffer while presenter bolts draw, so sampling it would be undefined feedback. Keep
  // soft-depth fade disabled until the graph exposes a separate resolved depth texture.
  return null;
}

export function richEngineTrailsEnabled(video) {
  if (!video || video.engineTrails === false) return false;
  if (video.particleQuality === 'low' || video.motionReduce) return false;
  return true;
}

// Duplicate lightweight external texture loader (same as visualFactory) so VFX can use our generated fx_* and ore assets without extra modules.
// Falls back silently.
const _extTexVfx = new Map();
function getExternalTexture(path) {
  if (_extTexVfx.has(path)) return _extTexVfx.get(path);
  const tex = new THREE.TextureLoader().load(
    path,
    () => { tex.needsUpdate = true; },
    undefined,
    () => { /* silent fallback to procedural */ }
  );
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  _extTexVfx.set(path, tex);
  return tex;
}

// Thruster masks are authored as linear flow/envelope data, not display color. Keeping them in a
// separate cache avoids the old external-texture helper's sRGB transform and gives the shader the
// exact deterministic bytes generated by scripts/generate-thruster-textures.mjs.
const _thrusterTexVfx = new Map();
function getThrusterTexture(id) {
  if (_thrusterTexVfx.has(id)) return _thrusterTexVfx.get(id);
  if (typeof document === 'undefined' && typeof Image === 'undefined') {
    const tex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, THREE.RGBAFormat);
    tex.name = `sf-thruster-test:${id}`;
    tex.colorSpace = THREE.NoColorSpace;
    tex.needsUpdate = true;
    tex.userData.spacefaceThrusterTexture = true;
    tex.userData.headlessPlaceholder = true;
    _thrusterTexVfx.set(id, tex);
    return tex;
  }
  const tex = new THREE.TextureLoader().load(
    `assets/fx/thruster/${id}.png`,
    () => { tex.needsUpdate = true; },
    undefined,
    () => { tex.userData.spacefaceLoadFailed = true; },
  );
  configureVfxImage(tex, 'thruster', id, THREE.NoColorSpace, 4);
  tex.userData.spacefaceThrusterTexture = true;
  _thrusterTexVfx.set(id, tex);
  return tex;
}

function configureVfxImage(texture, family, id, colorSpace, anisotropy) {
  texture.name = `sf-${family}:${id}`;
  texture.colorSpace = colorSpace;
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = anisotropy;
}

function kestrelThrusterTextureIds() {
  // Loads the full live propulsion-family texture set (shared deterministic pack).
  const ids = new Set(collectThrusterTextureIds());
  // Ensure accepted Kestrel substrate textures remain present even if registry drifts.
  for (const recipe of [KESTREL_MAIN_PLUME_RECIPE, KESTREL_RCS_RECIPE]) {
    for (const layer of recipe.layers) {
      const id = layer.texture && layer.texture.id;
      if (id) ids.add(id);
    }
  }
  return ids;
}

function loadKestrelThrusterTextures() {
  const textures = Object.create(null);
  for (const id of kestrelThrusterTextureIds()) textures[id] = getThrusterTexture(id);
  return textures;
}

/** Prepare authored VFX images for one picture lifetime. The caller owns the returned binding. */
export async function preparePictureVfxTextures({ loadTexture, signal, flipbooks = true }) {
  signal?.throwIfAborted();
  const thrusterTextures = Object.create(null);
  const flipbookTextures = flipbooks ? Object.create(null) : null;
  const owned = new Set();
  function dispose() {
    for (const texture of owned) texture.dispose();
    owned.clear();
  }
  async function load(path, id, family, colorSpace, anisotropy) {
    const colorSpaceConversion = colorSpace === THREE.NoColorSpace ? 'none' : 'default';
    try {
      const texture = await loadTexture(path, signal, { colorSpace, colorSpaceConversion });
      owned.add(texture);
      signal?.throwIfAborted();
      configureVfxImage(texture, family, id, colorSpace, anisotropy);
      return texture;
    } catch (cause) {
      if (signal?.aborted) signal.throwIfAborted();
      throw new Error(`Could not prepare authored VFX texture ${path}`, { cause });
    }
  }
  const pending = [];
  for (const id of kestrelThrusterTextureIds()) {
    pending.push((async () => {
      const texture = await load(`assets/fx/thruster/${id}.png`, id, 'thruster', THREE.NoColorSpace, 4);
      texture.userData.spacefaceThrusterTexture = true;
      thrusterTextures[id] = texture;
    })());
  }
  for (const id of flipbooks ? Object.keys(FLIPBOOK_SHEETS) : []) {
    pending.push((async () => {
      const texture = await load(flipbookSheetPath(id), id, 'flipbook', THREE.SRGBColorSpace, 2);
      texture.userData.spacefaceFlipbook = true;
      flipbookTextures[id] = texture;
    })());
  }
  const results = await Promise.allSettled(pending);
  const failure = results.find((result) => result.status === 'rejected');
  if (failure || signal?.aborted) {
    dispose();
    signal?.throwIfAborted();
    throw failure.reason;
  }
  return Object.freeze({
    thrusterTextures: Object.freeze(thrusterTextures),
    flipbookTextures: flipbookTextures && Object.freeze(flipbookTextures),
    owns: (texture) => owned.has(texture),
    dispose,
  });
}

// ---- pool caps by particle-quality setting (spec: low/med/high -> 1500/3000/4000) ----
const PARTICLE_CAP = { low: 1500, med: 2000, medium: 2000, high: 4000 };
// A01-02 freight lane lights: runway dashes along the Foundry's haul lane.
const FREIGHT_LANE_DASHES = 11;
const FREIGHT_LANE_QUADS = 16;
const PARTICLE_POSITION = 0;
const PARTICLE_COLOR = 1;
const PARTICLE_SIZE = 2;
const PARTICLE_ALPHA = 3;
const PARTICLE_TRAIL_AXIS = 4;
const PARTICLE_TRAIL_STRETCH = 5;
const INSTANCED_MATRIX_BUFFER = 0;
const INSTANCED_COLOR_BUFFER = 1;
const PARTICLE_BUFFER_BINDINGS = SHARD_BUFFER_BINDINGS;
const SPRITE_CAP = 256;
// VFX-02 smoke proximity cap: the hulls a smoke body may never bury. The player is always one of
// them; the wave's champion (the capital/champion hull the round is built around) is the other.
// `SMOKE_NEAR_BODY_MIN_OPACITY` is the floor a smoke body keeps while its disc overlaps a
// protected hull — enough to still read as matter, never enough to hide what the player is shooting.
const SMOKE_NEAR_BODY_MIN_OPACITY = 0.12;
/** A hull a smoke body may never bury: the player, and any hull the wave stamped as its champion. */
function smokeProtectedHull(state, id) {
  if (id == null || !state || !state.entities) return null;
  const body = typeof state.entities.get === 'function' ? state.entities.get(id) : null;
  if (!body || body.alive === false || !body.pos) return null;
  if (id === state.playerId) return body;
  const data = body.data;
  if (data && data.boss != null) return body;
  return null;
}
// Dedicated procedural streak-mesh pool (ShaderMaterial planes) — not the additive sprite pool.
const TRAIL_STREAK_CAP = 96;
const CONTACT_SPARK_COOLDOWN_TICKS = 6;
const COLLISION_PRESENTATION_CACHE_CAP = 128;


function isCollisionEntityId(value) {
  return (typeof value === 'number' && Number.isFinite(value))
    || (typeof value === 'string' && value.length > 0);
}

function isProductionPhysicsImpactReceipt(payload) {
  if (!payload || (payload.backend !== 'rapier-dynamic' && payload.backend !== 'custom')) return false;
  if (payload.consequenceKernelVersion !== 1
    || !Number.isFinite(payload.tick) || payload.tick < 0
    || !isCollisionEntityId(payload.aId) || !isCollisionEntityId(payload.bId)
    || String(payload.aId) === String(payload.bId)
    || !payload.pos || !Number.isFinite(payload.pos.x) || !Number.isFinite(payload.pos.z)
    || !Number.isFinite(payload.impulse) || !(payload.impulse > 0)) return false;
  return true;
}

function isLegacyCollisionReceipt(payload) {
  if (!payload
    || !isCollisionEntityId(payload.aId) || !isCollisionEntityId(payload.bId)
    || String(payload.aId) === String(payload.bId)
    || !payload.pos || !Number.isFinite(payload.pos.x) || !Number.isFinite(payload.pos.z)) return false;
  const hasImpulse = Number.isFinite(payload.impulse) && payload.impulse > 0;
  const hasDeltaMomentum = Number.isFinite(payload.dp) && payload.dp > 0;
  return hasImpulse || hasDeltaMomentum;
}

// Sprite "kinds" — drive how a pooled sprite ages (scale/opacity curve).
const SPR_FLASH = 0;   // punch-out flash (muzzle, impact, explosion core): scale grows, opacity fades
const SPR_RING = 1;    // expanding shockwave / shield ripple ring: radius eases out, opacity fades
const SPR_PUFF = 2;    // soft drifting puff (dust, smoke): gentle grow + drift, opacity fades
const SPR_FRESNEL = 3; // shield-hit fresnel ripple: bright rim ring that snaps to size then fades
const SPR_COMBUSTION = 4; // asymmetric flame body: irregular edge, directional aspect, fast core-to-sheath fade
const IMPULSE_SHOVE_RENDER_CAP = 8;

// Per-quality spawn multiplier so "punchier" effects scale with the particle budget instead of
// blindly multiplying spawns against a 1500-particle low cap (where recycle is O(cap) per spawn).
const QUALITY_BURST = { low: 0.55, med: 0.8, medium: 0.8, high: 1.0 };
const BOOST_BURST_NOZZLE_CLEARANCE = 0.9;
const SHIP_MANEUVER_VFX_HELPERS = Object.freeze({
  sprites: Object.freeze({ flash: SPR_FLASH, ring: SPR_RING }),
  boostNozzleClearance: BOOST_BURST_NOZZLE_CLEARANCE,
  resolveEntity: (owner, id) => owner._ent(id),
  usesProductionThruster: (owner, entity) => owner._usesProductionThruster(entity),
  trailSocketWorldPose: (owner, entity) => owner._trailSocketWorldPose(entity),
  engineColor: (owner, entity) => owner._engineColor(entity),
  spawnSprite: (owner, ...args) => owner._spawnSprite(...args),
  eventLight: (owner, ...args) => owner._eventLight(...args),
  spawnParticle: (owner, ...args) => owner._spawnParticle(...args),
  isReduced: (owner) => owner._isReduced(),
});
const TRAIL_NOZZLE_CLEARANCE = 0.35;
// G18-04 (EC-G18 §3) — the engine-feel garnish: the ignition cough and the turn puffs.
const IGNITION_COUGH_LIFE_S = 0.4;      // the packet's single short puff behind the ship
const TURN_PUFF_PERIOD_S = 0.25;        // at most 4 side-thruster puffs a second
const TURN_PUFF_YAW_FRACTION = 0.7;     // a hard turn is yaw rate above 70% of the hull's max
const ENERGY_PLUME_NOZZLE_CLEARANCE = 1.15;
const ENERGY_PLUME_WIDTH_CLEARANCE = 1.05;
const TETHER_MARKER_SURFACE_EPS = 0.12;

// ---- HDR energy radiance vs. the bloom setting (see _bloomRadianceScale) ----
// Bloom strength is a compositor SPILL control. Source radiance stays at one named authored baseline
// across off, zero, epsilon, and non-zero settings; scaling both stages made the control superlinear
// and made toggling spill also rewrite the source material itself.
const BLOOM_SOURCE_RADIANCE = 1.4;

/** Pure counterpart to the live VFX method. The compositor owns the strength ramp exactly once. */
export function resolveBloomRadianceScale(video = null) {
  return BLOOM_SOURCE_RADIANCE;
}

const MASSLINE_A11Y_FULL = Object.freeze({
  animateMotion: true,
  animatePulse: true,
  motionAmplitudeScale: 1,
  pulseScale: 1,
  radianceScale: 1,
  opacityScale: 1,
});
const MASSLINE_A11Y_MOTION = Object.freeze({
  ...MASSLINE_A11Y_FULL,
  animateMotion: false,
  animatePulse: false,
  motionAmplitudeScale: 0,
  pulseScale: 0,
});
const MASSLINE_A11Y_FLASH = Object.freeze({
  ...MASSLINE_A11Y_FULL,
  animatePulse: false,
  pulseScale: 0,
  radianceScale: 0.62,
  opacityScale: 0.72,
});
const MASSLINE_A11Y_BOTH = Object.freeze({
  ...MASSLINE_A11Y_FLASH,
  animateMotion: false,
  motionAmplitudeScale: 0,
});

/** Shared, allocation-free policy for both Massline render paths. */
export function resolveMasslineAccessibilityPolicy(settings) {
  const profile = resolveVfxAccessibilityProfile(settings);
  if (profile.id === 'reduced-motion-and-flash') return MASSLINE_A11Y_BOTH;
  if (profile.id === 'reduced-motion') return MASSLINE_A11Y_MOTION;
  if (profile.id === 'reduced-flash') return MASSLINE_A11Y_FLASH;
  return MASSLINE_A11Y_FULL;
}

// ---- Massline presentation (grammar §9.2 / §9.2.1) ----
// The rope is the signature verb and is meant to be the brightest object on screen.
// NOTE ON THE COLOUR RAMP: the red end is RARE BY DESIGN. The line is deliberately near-unbreakable
// (combatDefs tether_standard.breakTension, automaticBreakPolicy 'extreme_load_only') and a break is
// an ENGINEERED event, not an ambient one. These constants read strain/load telemetry; none of them
// touches a break threshold, and nothing here is tuned to make the red end easier to reach.
const TETHER_RELEASE_FADE_RATE = 3.5;   // /s — clean release fades out quickly
const TETHER_SNAP_FADE_RATE = 2.6;      // /s — a break holds long enough to show its recoil
const TETHER_SNAP_WHIP_S = 0.30;        // seconds of violent recoil after a break
const TETHER_LOAD_SHIVER_WU = 0.52;     // peak lateral shiver at full presentation load (~10 px)
// Latch kinetic wave: seconds for the bright hitch band to run the chord from the anchor back to
// the ship. Slightly quicker than the 0.55 s settle whip so the two reads separate — the wave is
// the hook's energy arriving home; the whip is the rope physically settling onto its bite.
const TETHER_LATCH_WAVE_S = 0.42;
// Where the load ramp switches from "working" to "fighting". tether.load is a phase-floored
// presentation signal (tetherGameplay LOAD_BASE_BY_PHASE): slack 0 / capture 0.35 / loaded 0.55 /
// overload 0.9. Measured with scripts/probe-tether-visual-drive.mjs (640-mass rock, full main
// thrust opposing the line, 240 ticks): load peaks at 0.55 and phase never leaves loaded. So a gate
// at 0.5 engages on a real hard pull, and everything above 0.72 stays out of ordinary play — which
// is the point. See the note at the strain read in _updateTetherCable.
const TETHER_TAUT_LOAD = 0.5;
const TETHER_OVERLOAD_LOAD = 0.88;
const TETHER_SPARK_LOAD = 0.72;
// The capture floor. Load below this is "the line just caught"; the visible-strain reads measure
// how far PAST it the line is, so a merely-captured line is quiet and a worked one is not.
const TETHER_CAPTURE_FLOOR = 0.35;
// Solid-slug weapon variants that shed armor spall on a hull hit. Energy/beam/explosive families
// stay out — they have their own contact grammar and no metal-on-metal read.
const KINETIC_SPALL_VARIANTS = new Set(['autocannon', 'railgun', 'siege-lance', 'concussion-slug', 'flak']);

// Feature 13 — the death tell. A hull at 0 HP holds its final blast for a beat while the reactor
// runs away: interior light swells, thrusters sputter, whine rises. Audio mirrors the same 0.4 s
// (audioSystem._onKilled already delays the capital boom by 400 ms; small kills now match).
const OVERLOAD_FLARE_S = 0.4;
const PENDING_DETONATION_POOL = 12;
// Packet 08 - a decisive kill's successor wreck fails for a bounded, mass-shaped window
// (src/systems/dyingHull.js) before it ruptures; the held detonation waits for that rupture and
// only falls back to its own timer this long after the scheduled rupture if the event never lands.
const DYING_HOLD_SLACK_S = 0.35;
const DYING_TRAIL_CADENCE_S = 0.034;
const DYING_TRAIL_CADENCE_REDUCED_S = 0.07;
const DYING_TRAIL_CAP = 12;

// Feature 19 gate transit sweep: seven cyan streaks marching bow→stern over ~0.55 s while the
// ship crosses the throat — the "light sweeps the hull" read without a full-screen flash.
const TRANSIT_SWEEP_DUR = 0.55;
const TRANSIT_SWEEP_COUNT = 7;

// Engine-trail relevance gating. Player/target stay full. NPC ribbons follow
// the live table (tableNpcTrailTier). Leftover 2200/3600/2800 horizons retired.
const TRAIL_TIER = Object.freeze({ FULL: 'full', NORMAL: 'normal', REDUCED: 'reduced', SKIP: 'skip' });
const _trailFallbackPos = { x: 0, z: 0 };
const TRAIL_SCREEN_CHECK_MAX = 8;
const TRAIL_REDUCED_CADENCE = 3;
const TRAIL_REDUCED_EMIT_CAP = 18;

// M1 doctrine telegraphs (ai:telegraph). Sim already holds fire ≥30 ticks; VFX sustains a
// doctrine-specific world cue for that window, linked to the live enemy or a truthful offscreen
// directional marker. Fixed pool — no per-event allocation in the update loop.
// Lifetime ownership: state.tick / startTick / deadlineTick (pause/tab render dt must not
// consume the pre-consequence window). Frame-dt age is only a headless fallback when tick is absent.
const DOCTRINE_TELL_POOL = 4;
const DOCTRINE_TELL_KIND = Object.freeze({
  FLYBY: 'flyby',
  TETHER: 'tether',
  CHARGE: 'charge',
  DETONATOR: 'detonator',
  PACK_CALL: 'pack_call',
  GENERIC: 'generic',
});
// 30 ticks @ 60 Hz = 0.5s; floor keeps a readable window even if payload omits durationTicks.
const DOCTRINE_TELL_MIN_LIFE = 0.5;
const DOCTRINE_TELL_PULSE = 0.11;


// Optional subsystem cadence (Hz) for EMISSION and re-plans only; anything that moves runs every frame.
// The player Hitch continuous plume is intentionally NOT cadence-gated: it is ship-attached
// nozzle geometry, and lagging pose updates at high speed creates a ghosted double thruster.
// Loot magnet comet trails. The magnet itself is real physics (src/systems/mining.js: range 420,
// accel 900 wu/s², velocity-inheriting homing) and it already works — but a drop flying home looked
// like a small drifting rock, so the single most repeated reward in the game read as nothing. This
// draws it as light. Fully asleep when nothing is homing.
// Tractor physics still reaches 420–780 WU. Trails only paint on the live table, and never
// farther than TABLE_LOOT_MAGNET_CAP_WU even on a zoomed-out wide lens. Off-table pull stays
// real and dim. The tractor cap is player-centered; the glass cull uses the live look-at.
const LOOT_MAGNET_DRAW_RANGE = TABLE_LOOT_MAGNET_CAP_WU;
const _lootMagnetFocusScratch = { x: 0, z: 0 };
const _lootMagnetMotePosScratch = { x: 0, z: 0 };
const _tableLookAtScratch = { x: 0, z: 0 };
// Weapon-scar identity scratch: parse the striking weapon's core color once per noted hit.
const _weaponScarColor = new THREE.Color();
const _weaponScarRgb = [0, 0, 0];
// Wreck cryo-coolant wisps: dead hulks slowly vent split coolant lines. A cadence-gated scan of
// the indexed wrecks bucket; per-wreck vent slots are deterministic (id-hashed phase against sim
// time), so a hulk sighs every couple of seconds instead of shimmering every frame.
const VFX_WRECK_WISP_HZ = 4;
const WRECK_WISP_INTERVAL_S = 2.4;
const WRECK_WISP_MAX_TRACKED = 64;
// Wreck aftermath scratch: one picture per emitted wisp (wreckAftermathState writes it).
const _wreckBurnScratch = { burn: 0, smoke: 0, vent: 1 };
const _funnelMoteScratch = { cycle: 0, angle: 0 };
const _veinPatternScratch = {
  axisAngle: 0,
  swell: 0,
  veins: [{ angle: 0, open: 0 }, { angle: 0, open: 0 }, { angle: 0, open: 0 }],
};

function hashVfxId(id) {
  const s = String(id || '');
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  }
  return h;
}
const _arcadeStructuralCullPos = { x: 0, z: 0 };
// Resident default options for _composeImpact, so a contact allocates nothing.
const _emptyImpactOpts = Object.freeze({
  vx: 0, vy: 0, vz: 0, serial: 0, targetId: null, eventClass: undefined, priority: 0.5, hero: false,
});
const _impactOpts = {
  vx: 0, vy: 0, vz: 0, serial: 0, targetId: null, eventClass: undefined, priority: 0.5, hero: false,
};
// Mortal-blow contact plan scratch (mortalBlowRead.js) — refilled per killing-blow receipt.
const _mortalBlowPlan = {
  mortal: false, measured: false, exitX: 0, exitZ: 0, exitRadius: 0,
  flashSize: 0, flashLife: 0, pierceLife: 0, lightSeverity: 'mortal',
};
const _arcadeStructuralBurstReq = {
  x: 0,
  z: 0,
  y: NaN,
  classId: 'ordinary',
  radius: 6,
  dirX: 0,
  dirZ: 0,
  hasDir: 0,
  velX: 0,
  velY: 0,
  velZ: 0,
  priority: DEFAULT_VFX_ADMISSION_PRIORITY,
  cause: 'kill',
  victimId: null,
  axisAngle: 0,
  magnitude: 1,
  dv: 0,
  terrain: 0,
  hero: 0,
};
// Causal grammar families whose raw receipts already own a physical voice elsewhere on the bus
// (entity:killed, tether:broken, physics:impact/collision, ricochet continuations). Their semantic
// cues still travel the audio lanes for observability, but playback stays suppressed — the same
// treatment presentationAdapters gives shield.collapse.
const OWNED_CAUSAL_FAMILIES = new Set(['direct', 'tether', 'collision', 'terrain', 'bank', 'chain']);
const _arcadeStructuralSpawnSpec = {
  priority: DEFAULT_VFX_ADMISSION_PRIORITY,
  life: 0.12,
  x: 0,
  y: NaN,
  z: 0,
  vx: 0,
  vy: 0,
  vz: 0,
  drag: NaN,
  gravity: NaN,
  angle: 0,
  angularVelocity: 0,
  pitch: 0,
  pitchVelocity: 0,
  roll: 0,
  rollVelocity: 0,
  length: NaN,
  length0: 1,
  length1: 1,
  width: NaN,
  width0: 1,
  width1: 1,
  minWidthPixels: 0,
  minLengthPixels: 0,
  intensity: 1,
  color: '#ffffff',
  endColor: '#ffffff',
};

function mixArcadeVictimId(id) {
  if (typeof id === 'number' && Number.isFinite(id)) return id | 0;
  if (typeof id !== 'string' || id.length === 0) return 0;
  let hash = 2166136261;
  for (let i = 0; i < id.length; i++) {
    hash = Math.imul(hash ^ id.charCodeAt(i), 16777619);
  }
  return hash | 0;
}

function writeArcadeSpawnSpec(
  spec,
  priority, life, x, y, z, vx, vy, vz, drag, gravity,
  angle, angularVelocity, pitch, pitchVelocity, roll, rollVelocity,
  length0, length1, width0, width1, minWidthPixels, minLengthPixels,
  intensity, color, endColor,
) {
  spec.priority = priority;
  spec.life = life;
  spec.x = x;
  spec.y = y;
  spec.z = z;
  spec.vx = vx;
  spec.vy = vy;
  spec.vz = vz;
  spec.drag = drag;
  spec.gravity = gravity;
  spec.angle = angle;
  spec.angularVelocity = angularVelocity;
  spec.pitch = pitch;
  spec.pitchVelocity = pitchVelocity;
  spec.roll = roll;
  spec.rollVelocity = rollVelocity;
  spec.length = NaN;
  spec.length0 = length0;
  spec.length1 = length1;
  spec.width = NaN;
  spec.width0 = width0;
  spec.width1 = width1;
  spec.minWidthPixels = minWidthPixels;
  spec.minLengthPixels = minLengthPixels;
  spec.intensity = intensity;
  spec.color = color;
  spec.endColor = endColor;
  return spec;
}
const LOOT_MAGNET_MIN_SPEED = 26;        // wu/s; below this a drop is drifting, not being pulled
const LOOT_MAGNET_MAX_TRAILED = 24;      // hard cap on simultaneously trailed drops
// A swarm repair cell pulls the repair verb's mint thread (actionVfx 'beam:repaired', 0x84ffd2):
// the one drop that buys hull back never wakes as cargo amber, credit gold or pod green.
const LOOT_TRAIL_SWARM_REPAIR = '#84ffd2';
const VFX_RIBBON_TRAILS_HZ = 30;
// Owner call 2026-08-11: half the long "tube" wake. History still trails past positions, but the
// retained path is roughly ~half the prior 72×2.4 WU arc so the jet reads as exhaust, not a cable.
// (Player ribbons were retired: the player wake is the unified plasma stream, so only the NPC
// budget below still feeds live mints — including the shared batch's per-lane history depth.)
const NPC_RIBBON_SEGMENTS = 24;
const RIBBON_MIN_SAMPLE_SPACING_WU = 2.0;
const RIBBON_DISCONTINUITY_FLOOR_WU = 160;
export const RIBBON_DISCONTINUITY_MAX_WU = 640;
export const RIBBON_NPC_OWNER_CAP = 8;
// Seam and station-side draw range follow the live table (tableVfxDrawWuFromState).
// Ambient station movers are event-driven, pooled VFX, posed every frame while a side-event is active.
// Row 493: the held-key preview re-plans this often; between plans its rings follow their bodies.
const VFX_POWER_PREVIEW_HZ = 15;
// NPC work signatures ("The Working Light"). Same 12 Hz as the station movers: the underlying job
// phases change on the order of seconds, so a faster pose write would buy nothing, and the shared
// cadence keeps the two ambient layers from beating against each other. Slept entirely when no live
// job is in range — an empty sector costs one integer compare per frame.
const VFX_NPC_JOB_SIGNATURE_HZ = 12;
// The cut beam's fallback length when the worked rock cannot be resolved, in world units. Long
// enough to read as contact with something out of frame, short enough not to cross a lane.
// Furthest a barge may claim to be cutting. Beyond this the geometry says it is pointing at a rock,
// not touching one, so the beam reverts to the short local one. Sized against the camera's ~45-50
// unit visible ground-plane depth (design/graphics-sprints/CAMERA_VISIBLE_BUBBLE.md): a real cut
// crosses at most a couple of frames' worth of space, never hundreds of units.
// Field shapes and semantics: forceLanguage/fieldForcePresentation.js and
// docs/visual-assets/VFX_FORCE_LANGUAGE_STANDARD_2026-09-16.md. No legacy particle fallback.

function emptyTrailBudgetDiag() {
  return {
    trailCandidates: 0,
    trailEmittersFull: 0,
    trailEmittersNormal: 0,
    trailEmittersReduced: 0,
    trailEmittersSkipped: 0,
    trailParticlesSpawned: 0,
    trailStreaksSpawned: 0,
    trailSpritesSpawned: 0, // legacy alias mirrored from trailStreaksSpawned for perfRuntime
  };
}

function resetTrailBudgetDiag(diag) {
  diag.trailCandidates = 0;
  diag.trailEmittersFull = 0;
  diag.trailEmittersNormal = 0;
  diag.trailEmittersReduced = 0;
  diag.trailEmittersSkipped = 0;
  diag.trailParticlesSpawned = 0;
  diag.trailStreaksSpawned = 0;
  diag.trailSpritesSpawned = 0;
  return diag;
}

function emptyProjectileTrailDiag() {
  const diag = {
    candidates: 0,
    particlesSpawned: 0,
    streaksSpawned: 0,
    spritesSpawned: 0,
    byClass: {},
  };
  for (let i = 0; i < PROJECTILE_TRAIL_DIAG_CLASSES.length; i++) {
    diag.byClass[PROJECTILE_TRAIL_DIAG_CLASSES[i]] = { particles: 0, streaks: 0, sprites: 0 };
  }
  return diag;
}

function resetProjectileTrailDiag(diag) {
  diag.candidates = 0;
  diag.particlesSpawned = 0;
  diag.streaksSpawned = 0;
  diag.spritesSpawned = 0;
  for (let i = 0; i < PROJECTILE_TRAIL_DIAG_CLASSES.length; i++) {
    const totals = diag.byClass[PROJECTILE_TRAIL_DIAG_CLASSES[i]];
    totals.particles = 0;
    totals.streaks = 0;
    totals.sprites = 0;
  }
  return diag;
}

function fieldFrac(x) { return x - Math.floor(x); } // PQ-012 low-discrepancy spawn distribution (no RNG)

/** Hex nibble from charCode (0-9/A-F/a-f). -1 if invalid. Module-scoped — no per-call alloc. */
function hexNibbleFromCharCode(c) {
  if (c >= 48 && c <= 57) return c - 48;
  if (c >= 65 && c <= 70) return c - 55;
  if (c >= 97 && c <= 102) return c - 87;
  return -1;
}

function createCurvedVaneGeometry() {
  const geom = new THREE.BufferGeometry();
  const segments = 3;
  const positions = [];
  const normals = [];
  const indices = [];

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const r = 0.18 + t * 0.82;
    const angle = t * 0.65;
    const cx = r * Math.cos(angle);
    const cz = r * Math.sin(angle);

    const nx = Math.cos(angle + Math.PI / 2);
    const nz = Math.sin(angle + Math.PI / 2);

    const w = 0.20 * (1.0 - 0.55 * t);
    const h = 0.08 * (1.0 - 0.70 * t);

    positions.push(cx - nx * w,  h, cz - nz * w);
    positions.push(cx + nx * w,  h, cz + nz * w);
    positions.push(cx + nx * w, -h, cz + nz * w);
    positions.push(cx - nx * w, -h, cz - nz * w);

    normals.push(-nx, 0.7, -nz,  nx, 0.7, nz,  nx, -0.7, nz,  -nx, -0.7, -nz);
  }

  for (let i = 0; i < segments; i++) {
    const b = i * 4;
    indices.push(b, b + 1, b + 5);
    indices.push(b, b + 5, b + 4);
    indices.push(b + 3, b + 7, b + 6);
    indices.push(b + 3, b + 6, b + 2);
    indices.push(b + 1, b + 2, b + 6);
    indices.push(b + 1, b + 6, b + 5);
    indices.push(b, b + 4, b + 7);
    indices.push(b, b + 7, b + 3);
  }
  indices.push(0, 3, 2); indices.push(0, 2, 1);
  const last = segments * 4;
  indices.push(last, last + 1, last + 2); indices.push(last, last + 2, last + 3);

  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geom.setIndex(indices);
  return geom;
}

function emptyVfxSubsystemDiag() {
  return {
    trails: 0,
    ribbons: 0,
    projectileTrails: 0,
    miningBeam: 0,
    tetherCable: 0,
    masslineReleaseArc: 0,
    masslineLatchRim: 0, // latched body's Line-colour rim ring (row 492)
    swingTrace: 0,      // attached-body swept-path ribbon (luminous arc of the flail's travel)
    brood: 0,           // SWARM-07: the Brood tier, instanced bodies drawn this frame
    masslineChainReadout: 0, // thrown mass's accepted release→contact→kill ancestry trace
    monofilamentBlade: 0, // taut monofilament chord: one world-XZ segment, gone the tick it slacks
    dockingCradle: 0,   // holo berth pad on the bay floor while a corridor engagement is live
    dockApproachBeacons: 0, // station approach beacons: gate pair + inbound lane, pre-approach dressing
    apronFlood: 0,      // apron work lights: rig pair + deck pools at the dock mouth
    salvageLamp: 0,     // a paying wreck's amber work-lamp — which hulk is worth a stop
    engineWash: 0,      // a burning drive stirring dust off the surface it hangs over
    apexFlare: 0,       // chromatic apex-release flare around the ship
    momentumSink: 0,
    seamMarkers: 0,
    combatBeams: 0,
    explosions: 0,
    energy: 0,
    particles: 0,
    sprites: 0,
    eventLights: 0,
    fieldFlow: 0,       // PQ-012 continuous field flow particles emitted this frame (pool share)
    lootMagnet: 0,      // magnet-pulled drops drawn as incoming light this frame
    stationSideEvents: 0, // seeded station operations drawn on pooled sprite/trail substrates
    npcJobSignatures: 0,  // "The Working Light" — live NPC jobs showing their working state
    ceresJobActions: 0,   // R6B receipt-bound punctuation; detached from sim authority after intake
    lawHeatTelegraph: 0,  // WF-12 scan-sweep / suspicion / WANTED-flip via shared event-light pool
    seekerTell: 0,      // a guided round's pursuit lamp — which tracers are hunting you
  };
}

// Death presentation — mass + cause already on the kill receipt / live body, mapped onto the
// three explosion-pool class ids. A light dies small and fast, a heavy dies large and slow.
// Seams from src/data/ships.js (scout 16 … capital 600): light <30, medium 30–79, heavy 80–199,
// capital ≥200. Existing capital deaths (flag / radius≥55 / class name) never downgrade.
export const DEATH_MASS_TIER_THRESHOLDS = Object.freeze({
  lightMaxExclusive: 30,
  mediumMaxExclusive: 80,
  heavyMaxExclusive: 200,
});

export const DEATH_TIER_RADIUS_SCALE = Object.freeze({
  light: 0.85,
  medium: 1,
  heavy: 1.45,
  capital: 1.9,
});

export const DEATH_TIER_CLASS_ID = Object.freeze({
  light: 'small',
  medium: 'ordinary',
  heavy: 'heavy',
  capital: 'capital',
});

const DEATH_EXPLOSION_CLASS_IDS = Object.freeze(['small', 'ordinary', 'heavy', 'capital']);
const DEATH_CAPITAL_CLASS_RE = /capital|flagship|cruiser|gunship|battleship|dread/i;
const DEATH_DIRECTION_EPS = 1e-8;
const DEATH_DEFAULT_MASS = 48;
const DEATH_DEFAULT_RADIUS = 6;
const DEATH_RADIUS_FLOOR = 2;
// ships.js scout (Wasp) is mass 16 on collisionRadius 14. Entity radius tracks that footprint,
// so missing mass estimates as radius * (16/14). Capital never comes from this estimate alone.
const DEATH_MASS_PER_RADIUS = 16 / 14;

function finiteDeathNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : NaN;
}

function isCapitalDeathVictim(victim) {
  if (!victim) return false;
  if (victim.capital) return true;
  if ((Number(victim.radius) || 0) >= 55) return true;
  const cls = String(victim.victimClass || victim.type || '').toLowerCase();
  return DEATH_CAPITAL_CLASS_RE.test(cls);
}

function deathTierFromMass(mass) {
  if (mass < DEATH_MASS_TIER_THRESHOLDS.lightMaxExclusive) return 'light';
  if (mass < DEATH_MASS_TIER_THRESHOLDS.mediumMaxExclusive) return 'medium';
  if (mass < DEATH_MASS_TIER_THRESHOLDS.heavyMaxExclusive) return 'heavy';
  return 'capital';
}

function estimateDeathMassFromRadius(radius) {
  const r = finiteDeathNumber(radius);
  if (!(r > 0)) return DEATH_DEFAULT_MASS;
  return r * DEATH_MASS_PER_RADIUS;
}

function presentationCause(presentation) {
  const cause = presentation && presentation.cause;
  return typeof cause === 'string' && cause ? cause : 'generic';
}

function isUsableDeathVector(value) {
  if (!value || typeof value !== 'object') return false;
  const x = value.x;
  const z = value.z;
  return Number.isFinite(x) && Number.isFinite(z) && Math.hypot(x, z) > DEATH_DIRECTION_EPS;
}

function deathPresentationIsDirectional(presentation) {
  if (!presentation || typeof presentation !== 'object') return false;
  return isUsableDeathVector(presentation.direction) || isUsableDeathVector(presentation.normal);
}

export function resolveDeathPresentationClass(victim) {
  const src = victim && typeof victim === 'object' ? victim : {};
  const massValue = finiteDeathNumber(src.mass);
  const radiusValue = finiteDeathNumber(src.radius);
  const mass = Number.isFinite(massValue) ? massValue : estimateDeathMassFromRadius(radiusValue);
  let tier = deathTierFromMass(mass);
  if (isCapitalDeathVictim(src)) tier = 'capital';
  const classId = DEATH_TIER_CLASS_ID[tier];
  const presentation = src.presentation && typeof src.presentation === 'object'
    ? src.presentation
    : null;
  return Object.freeze({
    classId: DEATH_EXPLOSION_CLASS_IDS.includes(classId) ? classId : 'ordinary',
    tier,
    mass,
    cause: presentationCause(presentation),
    directional: deathPresentationIsDirectional(presentation),
  });
}

export function scaleDeathExplosionRadius(radius, tier) {
  const scale = DEATH_TIER_RADIUS_SCALE[tier] || DEATH_TIER_RADIUS_SCALE.medium;
  const base = finiteDeathNumber(radius);
  const raw = Number.isFinite(base) && base > 0 ? base : DEATH_DEFAULT_RADIUS;
  return Math.max(DEATH_RADIUS_FLOOR, raw * scale);
}

// Grazing kinetic incidence, presentation-only. A round is "grazing" when its approach sits
// within ~22 degrees of the plate (0 < -(a·n) <= limit): head-on hits dig in, separating
// contacts are ignored, and only the acute band skips. Returns the mirror direction or null.
export const RICOCHET_COS_LIMIT = 0.38;

export function resolveRicochet(ax, az, nx, nz, out = null) {
  const alen = Math.hypot(ax, az);
  const nlen = Math.hypot(nx, nz);
  if (!(alen > 1e-6) || !(nlen > 1e-6)) return null;
  const ux = ax / alen;
  const uz = az / alen;
  const vx = nx / nlen;
  const vz = nz / nlen;
  const dot = ux * vx + uz * vz;
  const into = -dot;
  if (!(into > 0) || into > RICOCHET_COS_LIMIT) return null;
  let rx = ux - 2 * dot * vx;
  let rz = uz - 2 * dot * vz;
  const rlen = Math.hypot(rx, rz) || 1;
  rx /= rlen;
  rz /= rlen;
  if (out) {
    out.rx = rx;
    out.rz = rz;
    out.graze = into;
    return out;
  }
  return { rx, rz, graze: into };
}

// Mining beam spool envelope: a beam driven straight off the mining input popped on/off (B10).
// Attack is shorter than release, and stopping from mid-spool fades from the current power.
export const MINING_BEAM_ATTACK_S = 0.07;
export const MINING_BEAM_RELEASE_S = 0.98;


export const vfx = {
  name: 'vfx',

  init(ctx) {
    invokeVfxDisposer(this._openingPlayerPlasma, 'opening player plasma');
    this._openingPlayerPlasma = null;
    this._openingPlayerPlasmaWarmOwner = null;
    this._ironKrakenDebris?.dispose();
    this._ironKrakenDebris = null;
    this._ironKrakenDebrisOptions = { frameOrigin: null, reducedMotion: false, reducedFlash: false };
    this._ironKrakenDeathEpoch = 0;
    this._ironKrakenDeathReceipts = new WeakMap();
    this._destroyed = false;
    this.state = ctx.state;
    this.bus = ctx.bus;
    this.helpers = ctx.helpers;
    this._vfxTextures = ctx.vfxTextures || null;
    this._t = 0;
    this._scene = null;
    this._ambientFixtureReads = null;
    this._ambientFixtureClock = 0;
    this._subs = [];
    this._trailCandidates = [];
    this._ribbonCandidates = [];
    this._trailCacheDirty = true;
    this._trailListRef = null;
    this._trailListLength = -1;
    this._socketScratch = { x: 0, y: 0, z: 0, forwardX: -1, forwardY: 0, forwardZ: 0, angle: Math.PI, rotationY: 0 };
    this._socketWorldPos = new THREE.Vector3();
    this._socketWorldQuat = new THREE.Quaternion();
    this._socketWorldScale = new THREE.Vector3();
    this._socketForward = new THREE.Vector3();
    this._socketLocalForward = new THREE.Vector3();
    this._socketForwardQuat = new THREE.Quaternion();
    this._socketReferenceForward = new THREE.Vector3(-1, 0, 0);
    // Socket pose cache: retained out-struct for _socketWorldPoseCached and the per-update tick
    // that lets sibling sockets on one view share a single ancestor walk.
    this._socketPoseOut = { x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 };
    // Lean frame E3: thruster nozzles come from the body query (bodySockets.js). The query is
    // injected (setBodyQuery, or helpers.bodyQuery); on the legacy path it only answers bodies
    // with no view root to walk, so every legacy hull keeps its socket-object path unchanged.
    this._bodySocketReader = createBodySocketReader();
    this._socketsViaQuery = effectsLeanEnabled();
    if (this._bodyQuery === undefined) this._bodyQuery = null;
    this._vfxFrameSeq = 0;
    this._driveScratch = {
      drive: 0, throttle: 0, speed: 0, speedDrive: 0, boost: 0,
      cruise: 0, reverse: 0, retroOnly: false, brake: 0, dashFired: false,
    };
    // Set by the ship:dash handler, consumed once by _engineDriveFor.
    this._plumeDashPending = false;
    this._mainDriveDemandScratch = { main: 0, reverse: 0, retroOnly: false };
    this._productionDriveSignals = {
      cruise: 0, reverse: 0, retroOnly: false, brake: 0, speedDrive: 0,
    };
    this._productionEngineProfileId = null;
    // Sized to the fleet's sanity ceiling, not its initial allocation — the fleet ship
    // table grows on demand, and this scratch must be able to name every owned ship.
    this._productionOwnedIds = new Array(FLEET_MAX_SHIPS);
    this._productionOwnedCount = 0;
    // Eager trail culling scratch — first live frame must not allocate these.
    this._trailContextScratch = {
      playerId: null,
      playerX: 0,
      playerZ: 0,
      playerTeam: null,
      targetId: null,
      radarRange: 4000,
      cameraX: 0,
      cameraZ: 0,
      camera: null,
      state: null,
      tableWu: 0,
    };
    this._trailScreenCheckScratch = { remaining: TRAIL_SCREEN_CHECK_MAX };
    this._cFaction = new THREE.Color('#88aaff');
    // Scratch for parsing faction thruster hex → RGB without per-frame Color alloc on set.
    this._factionRgbScratch = { r: 0.533, g: 0.667, b: 1.0 };
    this._rcsPoseScratch = { x: 0, z: 0, rot: 0, radius: 6 };
    this._actuatorScratch = { reverse: 0, lateral: 0, yaw: 0, main: 0 };
    this._thrusterPullScratch = { active: false, pullX: 0, pullZ: 0, strength: 0, source: 'none' };
    this._thrusterWrenchScratch = {
      fx: 0, fz: 0, tau: 0, boosting: false, boostFraction: 0,
      fightingPull: false, pullSource: 'none', pullEffort: 0, hasForce: false,
    };
    this._thrusterAllocScratch = createAllocationOutput(8);
    this._enemyRcsCooldowns = new Map();
    this._rcsDefaultScale = resolveActuatorScale(null);
    this._rcsScaleCache = new Map();
    for (const driveId of Object.keys(PROPULSION_PROFILES)) {
      this._rcsScaleCache.set(driveId, resolveActuatorScale(PROPULSION_PROFILES[driveId]));
    }
    this._productionPlumeSockets = [
      { x: 0, y: 0, z: 0, ax: 1, ay: 0, az: 0 },
      { x: 0, y: 0, z: 0, ax: 1, ay: 0, az: 0 },
      { x: 0, y: 0, z: 0, ax: 1, ay: 0, az: 0 },
      { x: 0, y: 0, z: 0, ax: 1, ay: 0, az: 0 },
    ];
    this._productionPlumeSocketView = this._productionPlumeSockets.slice(0, 1);
    this._productionThrusterA11y = {
      reducedMotion: false,
      reducedFlash: false,
      lowQuality: false,
      qualityTier: 'high',
    };
    // Fleet jets share one budget; the player's separate plasma stream keeps its chosen tier.
    this._fleetThrusterA11y = {
      reducedMotion: false,
      reducedFlash: false,
      lowQuality: true,
      qualityTier: 'low',
    };
    this._productionThrusterOpts = {
      boost: 0,
      a11y: this._productionThrusterA11y,
      cruise: 0,
      reverse: 0,
      retroOnly: false,
      brake: 0,
      speedDrive: 0,
    };
    this._rcsOrigins = [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]];
    this._rcsAxes = [[1, 0, 0], [-1, 0, 0], [1, 0, 0], [-1, 0, 0]];
    this._productionRcsFirings = [];
    Object.defineProperty(this._productionRcsFirings, '__rcsRecords', {
      value: [{}, {}, {}, {}],
      configurable: true,
    });
    this._zeroPos = { x: 0, z: 0 };
    // M2: VFX particle/sprite/trail XZ is frame-local; spawn inputs stay galactic-global.
    this._frameMembrane = createRenderFrameMembrane().reset(ctx.state);
    this._spawnLocalXZ = { x: 0, z: 0 };
    this._combatBeamLocalizer = (x, z, out) => this._toLocalXZ(x, z, out);
    this._weaponPresenterLocalizer = (x, z, out) => this._toLocalXZ(x, z, out);
    this._weaponPresenterContext = {
      state: ctx.state,
      helpers: ctx.helpers,
      toLocalXZ: this._weaponPresenterLocalizer,
      camera: null,
      interpolationAlpha: 1,
      viewportHeight: 0,
      depthTexture: null,
      depthWidth: 0,
      depthHeight: 0,
    };
    this._beamDamageCueNext = new Map();
    // Raised from 24. Eviction is now class-aware (a small death cannot interrupt a capital
    // breakup), but headroom is still what keeps a genuine massacre from clipping its own tail.
    this._explosions = new PhasedExplosionLifecycle({ capacity: 40 });
    // Reactor-overload detonation queue: entity:killed opens a ~0.4 s flare window (feature 13)
    // and only then does the phased explosion start. Records are pooled — kills must not allocate
    // in the render loop — and keyed to simTime so a paused sim holds the tell frozen.
    this._pendingDetonations = [];
    for (let i = 0; i < PENDING_DETONATION_POOL; i++) {
      this._pendingDetonations.push({
        active: false, at: 0, sputterAt: 0,
        p: null, classId: null, radius: 0, cause: null,
        x: 0, z: 0, wreckId: null,
      });
    }
    // Quiet settled flight: empty pending-detonation pool still walked all 12
    // slots every tick. Latch after first empty observe; wake on schedule
    // (_scheduleDetonation clears the latch). Soft-GPU fps not claimed.
    this._pendingDetonationsQuietEmpty = false;
    // Packet 08: smoke/vent trail state for hulls in their failure window (cap = the detonation pool).
    this._dyingHulls = [];
    // victimId -> begin payload, for a `dyingHull:begin` that reaches presentation before the kill's
    // own slice (the sim stamps inside the kill's emit, so queue order is not kill-first).
    this._dyingBegins = new Map();
    // victimIds whose held detonation already fired on the fallback timer: a late rupture is ignored.
    this._dyingBlasted = new Set();
    // Transit sweep (feature 19): a fixed count of cyan streaks marching bow→stern over ~0.55 s
    // while the ship passes the gate throat. Scalar fields only — the render loop must not allocate.
    this._transitSweepT = -1;
    this._transitSweepSpawned = 0;
    this._impactRecords = createImpactRecordPool(8);
    this._impactView = {
      x: 0, y: 0.4, z: 0, priority: 0.5, reduced: false, forcedColors: false, hero: false,
      partial: false,
    };
    // One-shot: the next _composeImpact admits per primitive group because the contact is
    // player-facing. Cleared at the top of _composeImpact (and by the call site) so no later
    // ambient compose can inherit it.
    this._impactPartialAdmission = false;
    // Slot index of the last successful event light, so a duplicate contact receipt can take over
    // the SAME light instead of claiming a second one.
    this._lastEventLightSlot = -1;
    this._arcadeStructural = null;
    this._actionVfx = null;
    this._stationOperationVfx = null;
    this._bombDetonationVfx = null;
    this._statusMatterVfx = null;
    this._combatContactVfx = null;
    this._damagedPortVfx = new DamagedPortVfxPlanner();
    this._damagedPortVfxRows = [];
    this._arcadeStructuralSerial = 0;
    this._collisionContactTicks = new Map();
    this._collisionMediumTicks = new Map();
    // Contact receipt identity: `projectile:hit` and `combat:damage` are two receipts for ONE
    // contact when they carry the same attacker/target/tick. The record lets the first receipt own
    // the contact light and picture; the other contributes residue only.
    this._contactReceipts = new Map();
    this._wreckWispSlots = new Map();
    // Quiet settled flight: no-wrecks still paid player resolve + indexedTypeScan
    // + Map.clear every tick. Latch after first empty observe; wake on
    // entityIndexVersion. Soft-GPU fps not claimed.
    this._wreckWispsQuietIdle = false;
    this._wreckWispsQuietIndexVersion = -1;
    this._collisionPresentationTick = -1;
    this._spawnAdmissionPriority = DEFAULT_VFX_ADMISSION_PRIORITY;
    this._admissionSerial = 0;
    this._explosionEmitter = (phase, entry) => {
      const previousPriority = this._spawnAdmissionPriority;
      this._spawnAdmissionPriority = normalizeVfxAdmissionPriority(entry && entry.priority);
      try {
        return this._emitExplosionPhase(phase, entry);
      } finally {
        this._spawnAdmissionPriority = previousPriority;
      }
    };
    this._flashAccessibilityScratch = { life: 0, size0: 0, size1: 0, opacity0: 0, opacity1: 0 };
    this._entityLocalXZ = { x: 0, z: 0 };
    // Renderer prepareFrame calls this on frameOriginSeq change. Local one-shot effects reproject;
    // camera-prominent ribbon history clears and reseeds to avoid bridging coordinate spaces.
    this._vfxReprojectFramePort = (dx, dz) => this.reprojectFrame(dx, dz);
    if (ctx.state && ctx.state.render) {
      ctx.state.render.vfxReprojectFrame = this._vfxReprojectFramePort;
    }
    this._liveSpriteCount = 0;
    this._activeLightCount = 0;
    this._presentationCueCount = 0;
    this._presentationParticleCount = 0;
    this._presentationLightCount = 0;
    this._lastPresentationCue = null;
    this._trailFrameIndex = 0;
    this._trailBudgetDiag = emptyTrailBudgetDiag();
    this._trailSpawnScratch = { particles: 0, streaks: 0 };
    this._vfxSubsystemLast = emptyVfxSubsystemDiag();
    // Tier-1 causal counter sink, refreshed per update frame. Null while counters are disabled, so
    // the spawn hot paths pay one null check and nothing else (perfCounters zero-cost contract).
    this._tier1Spawn = null;
    this._cadenceRibbon = 0;
    this._ribbonTrailsEnabledLast = null;
    this._cadenceMomentumSink = 0;
    this._momentumSinkPlanScratch = createMomentumSinkVfxPlanScratch();
    this._momentumSinkInputScratch = {
      targetPosition: null,
      targetVelocity: null,
      frameVelocity: null,
      frameReady: false,
      radius: 0,
      motionReduce: false,
      flashReduce: false,
      playerCaused: false,
      targetRelevant: false,
    };
    this._momentumSinkCandidates = new Array(MOMENTUM_SINK_VFX_TARGET_CAPACITY);
    this._momentumSinkCandidateStatuses = new Array(MOMENTUM_SINK_VFX_TARGET_CAPACITY);
    this._momentumSinkCandidatePriorities = new Float64Array(MOMENTUM_SINK_VFX_TARGET_CAPACITY);
    this._momentumSinkCandidateCount = 0;
    // Quiet settled flight: empty MOMENTUM_SINK bag still paid for-in over
    // combat.entities + status probes every 12 Hz cadence. Latch after first
    // empty collect when statusNextPendingSeq is trustworthy; wake on seq bump.
    // Soft-GPU fps not claimed.
    this._momentumSinkQuietEmpty = false;
    this._momentumSinkQuietSeq = -1;
    this._momentumSinkParticleStart = new THREE.Color(MOMENTUM_SINK_VFX_COLORS.particleStart);
    this._momentumSinkParticleEnd = new THREE.Color(MOMENTUM_SINK_VFX_COLORS.particleEnd);
    this._lootMagnetLive = 0;
    // Quiet settled flight: empty pickups+payloads buckets still paid player
    // resolve + dual indexedTypeScan every tick. Latch after first empty-bucket
    // observe; wake on entityIndexVersion. Soft-GPU fps not claimed.
    this._lootMagnetQuietEmpty = false;
    this._lootMagnetQuietIndexVersion = -1;
    this._stationSideEventSlots = [];
    for (let i = 0; i < STATION_SIDE_EVENT_VFX_CAPACITY; i++) {
      this._stationSideEventSlots.push({
        alive: false,
        age: 0,
        duration: 0,
        eventId: null,
        stationId: null,
        entityId: null,
        kind: null,
        profile: null,
        bearing: 0,
        fromX: 0,
        fromZ: 0,
        toX: 0,
        toZ: 0,
        centerX: 0,
        centerZ: 0,
        lastEmitStep: -1,
        frame: createStationSideEventVfxFrameScratch(),
      });
    }
    this._stationSideEventCursor = 0;
    this._stationSideEventActive = 0;
    this._stationSideEventStarts = 0;
    this._lastStationSideEventKind = null;
    // NPC work signatures. Unlike the station movers above these are NOT event-installed: the
    // renderer PULLS the live job bag each cadence tick (see _updateNpcJobSignatures). A slot is
    // therefore a pure per-job scratch cache keyed by jobId, not a lifecycle record — a job that
    // disappears simply stops matching and its slot is reused, so there is no retire path to leak.
    this._cadenceNpcJobSignature = 0;
    this._npcJobSignatureSlots = [];
    for (let i = 0; i < NPC_JOB_SIGNATURE_CAPACITY; i++) {
      const slot = initNpcJobContactScratch({
        jobId: null,
        profileId: null,
        elapsed: 0,
        lastEmitStep: -1,
        seed: 0,
        gen: -1, // declared here so the slot's hidden class never changes on first claim
        deploy: 0,        // 0 stowed .. 1 gear fully out
        reaction: 'none', // what this hull is doing about the player
        reactionT: 0,     // 0 .. 1 as the player closes
        frame: createNpcJobSignatureFrameScratch(),
        // Contact-effect scratch (see _npcJobContactTarget / _emitNpcJobContact). Declared up
        // front so the first contact beat never reshapes the slot's hidden class; the
        // Vector3/Box3/visit objects are filled by initNpcJobContactScratch above (FB-096).
        contactRef: null,
        contactRefreshAt: 0,
        contactTarget: null,
        contactBest: Infinity,
        contactSurfaceRoot: null,
        contactSurfaceUntil: 0,
        contactVertex: null,
        contactPoint: null,
        contactFrom: null,
        contactBox: null,
        contactVisit: null,
      });
      this._npcJobSignatureSlots.push(slot);
    }
    // One reused scratch for pirate intercept light. Pirates are not npcJobs; the hunt beam
    // is pulled from live combat/activity targets and must not reshape a job slot.
    this._pirateInterceptScratch = initNpcJobContactScratch({
      elapsed: 0,
      lastEmitStep: -1,
      jobId: null,
      profileId: null,
      seed: 0,
      gen: -1,
      deploy: 0,
      reaction: 'none',
      reactionT: 0,
      frame: createNpcJobSignatureFrameScratch(),
      contactRef: null,
      contactRefreshAt: 0,
      contactTarget: null,
      contactBest: Infinity,
      contactSurfaceRoot: null,
      contactSurfaceUntil: 0,
      contactVertex: null,
      contactPoint: null,
      contactFrom: null,
      contactBox: null,
      contactVisit: null,
      job: { kind: 'pirate', phase: 'hold', routeIndex: 0, route: null },
      cadence: { cadenceHz: 3.2, reducedCadenceHz: 1.2 },
    });
    this._npcJobSignatureActive = 0;
    this._npcJobSignatureDrawn = 0;
    // Quiet settled flight: empty npcJobs bag still paid existence probe +
    // 12-slot sleep clear every tick. Latch after first empty sleep when
    // npcJobs.revision is trustworthy; wake on revision bump. Soft-GPU fps not claimed.
    this._npcJobSignaturesQuietAsleep = false;
    this._npcJobSignaturesQuietRev = -1;
    this._lastNpcJobSignatureId = null;
    // R6B is event-driven rather than phase-pulled. The controller owns only fixed scalar slots;
    // this bound emitter is allocated once so the render loop never creates a callback.
    this._ceresJobActionVfx = createCeresJobActionVfxController();
    this._ceresJobActionEmitter = (slot, profile, pulse, reducedMotion, reducedFlash) => {
      this._emitCeresJobActionVfx(slot, profile, pulse, reducedMotion, reducedFlash);
    };
    // WF-12 law/heat telegraph: scan sweep, suspicion build, WANTED flip. Shares EVENT_LIGHT_POOL.
    this._lawHeatTelegraph = createLawHeatTelegraphController();
    this._lawHeatTelegraphLocal = { x: 0, z: 0 };
    // Quiet-empty residual: consecutive idle ticks still paid a11y resolve + stamp()
    // alloc + light-pool find/release with no live cues. Latch after first empty
    // update; wake when scan/heat accept bumps _lawHeatWakeSeq. Soft-GPU fps not claimed.
    this._lawHeatQuietEmpty = false;
    this._lawHeatQuietSeq = -1;
    this._lawHeatWakeSeq = 0;
    this._projectileCandidates = [];
    this._projectileCacheDirty = true;
    this._projectileListRef = null;
    this._projectileListLength = -1;
    this._projectileTrailDiag = emptyProjectileTrailDiag();
    this._projectileTrailPlanScratch = createProjectileTrailSpawnPlanScratch();
    this._projectileTrailsWereRelevant = false;
    // Quiet settled flight: empty projectile bag still paid indexedTypeScan +
    // entityIndexVersion + candidate cache check + resetProjectileTrailDiag
    // every tick. Latch after first empty observe; wake on entityIndexVersion
    // or _projectileCacheDirty. Soft-GPU fps not claimed.
    this._projectileTrailsQuietEmpty = false;
    this._projectileTrailsQuietIndexVersion = -1;
    // Quiet settled flight: overlay quartet (wanted ring / customs weir /
    // route ribbon / payload release ghost) still paid four truth readers +
    // mesh hide writes every tick while all inactive. Latch after first
    // empty observe; wake on cheap identity/ref snapshot (heatZone flags,
    // customsWeir ref, nav/autopilot/waypoint/target refs, tether phase/
    // targetId, payloadReleaseGhost ref) — not a full truth re-read.
    // Soft-GPU fps not claimed. Different angle from held truth-reread wake.
    this._overlayQuartetQuietEmpty = false;
    this._overlayQuartetHeatActive = false;
    this._overlayQuartetHeatLevel = 0;
    this._overlayQuartetHeatRadius = 0;
    this._overlayQuartetWeirRef = null;
    this._overlayQuartetNavRef = null;
    this._overlayQuartetApActive = false;
    this._overlayQuartetWaypointRef = null;
    this._overlayQuartetApTargetRef = null;
    this._overlayQuartetTetherPhase = null;
    this._overlayQuartetTetherTargetId = null;
    this._overlayQuartetGhostRef = null;
    // inf-storm-crossing: live zone families on the player hull (zoneType -> intensity) and
    // the sustained-static tick latch, both presentation-local scratch.
    this._stormPresence = {};
    this._stormStaticLastStep = null;
    this._seamMarkersWereRelevant = false;
    // Quiet settled flight: irrelevant seam path used to re-walk asteroids +
    // commitDynamicBufferOwner(0) every tick. Latch after first sleep; clear on
    // cheap dirty wake (player quantum / index version / drawWu / mining pulse /
    // periodic re-probe). Soft-GPU fps not claimed.
    this._seamMarkersQuietHidden = false;
    this._seamMarkersQuietPlayerQX = 0;
    this._seamMarkersQuietPlayerQZ = 0;
    this._seamMarkersQuietIndexVersion = null;
    this._seamMarkersQuietDrawWu = 0;
    this._seamMarkersQuietPulseKey = '';
    this._seamMarkersQuietAt = 0;
    // Quiet settled flight: status-attached collect walked combat.entities via
    // Object.keys every presented frame even with zero burn/goo victims. Latch
    // after first empty collect+empty cooldown; wake on statusNextPendingSeq.
    // Soft-GPU fps not claimed.
    this._statusAttachedQuietEmpty = false;
    this._statusAttachedQuietSeq = -1;
    // Quiet settled flight: tumble body-language walked shipPitchCandidates every
    // tick with zero active tumble/thrownTrail. Latch after first empty walk+empty
    // cadence; wake on pitchPresentationEpoch (tumble can start without
    // entityIndexVersion bump). Soft-GPU fps not claimed.
    this._tumbleBodyQuietEmpty = false;
    this._tumbleBodyQuietEpoch = -1;
    // Quiet settled flight: _emitTrails walked all shipLike candidates through
    // _engineDriveFor every emit tick even when every drive was below the idle
    // band. Latch after first empty emit; wake on cheap throttle/speed/actuator
    // proxy (+ entityIndexVersion). Soft-GPU fps not claimed. Shared with empty
    // _updateRibbonTrails when the ribbon map is empty.
    this._trailEmitQuietIdle = false;
    this._trailEmitQuietIndexVersion = -1;
    // Quiet settled flight: massline swing-trace still paid tether resolve +
    // a11y + writeMasslineSwingTraceGeometry every tick with no live latch and
    // empty fade/count. Latch after first empty publish; cheap tether.active
    // wake. Soft-GPU fps not claimed.
    this._swingTraceQuietIdle = false;
    // Quiet settled flight: empty gas pool still paid resolveVfxAccessibilityProfile
    // + setAccessibility + empty update every tick. Latch after first empty observe
    // (liveCount===0 after update publishes 0); wake on liveCount>0 (emit). Soft-GPU
    // fps not claimed. (vm-drop gas-quiet-empty-latch)
    this._gasQuietEmpty = false;
    this._energyPlumeWasRelevant = false;
    // Quiet settled flight: _hideEnergyPlumes used to re-run plasma/retro/fleet.reset
    // every idle tick (fleet walks ships + family plume/rcs and clears the #100
    // asleep latch). Latch after the first hide; clear on plume/massline wake.
    this._energyQuietHidden = false;
    this._doctrineTells = [];
    for (let i = 0; i < DOCTRINE_TELL_POOL; i++) {
      this._doctrineTells.push({
        alive: false, age: 0, life: 0, pulse: 0, entityId: null, targetId: null,
        kind: DOCTRINE_TELL_KIND.GENERIC, doctrineId: null, telegraphKind: null,
        durationTicks: 30, startTick: null, deadlineTick: null,
        offscreen: false, reduced: false,
      });
    }
    this._doctrineTellActive = 0;
    this._doctrineTellStarts = 0;
    this._lastDoctrineTell = null;
    this._doctrineTellScreenScratch = new THREE.Vector3();
    this._lastMasslineReleaseVfx = {
      stage: 'idle', targetId: null, endpointCount: 0,
      classification: null, releaseScore: 0,
      velocityAxisX: 0, velocityAxisZ: 0,
      cameraTargetRequested: false,
    };
    this._masslineReleaseToken = {
      active: false, targetId: null, sourceId: null, tick: null,
    };

    // colour scratch objects (reused; no per-event allocation)
    this._c0 = new THREE.Color();
    this._c1 = new THREE.Color();
    this._ctmp = new THREE.Color();
    this._cFaction = new THREE.Color('#88aaff');

    // Wave-143 (boot F1): the gas/density volume payloads load via dynamic import kicked at
    // module eval — _initPools is the first synchronous decode consumer (the instanced-sprite
    // buckets and the gas volume field both decode film data), so in the browser it waits for
    // arrival rather than racing the fetch. initAsync's per-system checkpoints resolve that
    // fetch long before this line in practice; the deferral below is what makes "payload before
    // decode" structural instead of a timing assumption. Node/unit tests keep the synchronous
    // path — they resolve bytes through require() inside packed() (and have no scene anyway,
    // so _initPools early-returns exactly as before).
    if (typeof window === 'undefined') {
      this._initPools();
    } else {
      // W144-F1: the update() reattach lane must not call _initPools while the
      // payload is still in flight — packed() throws mid-build and each retry
      // orphans another partial pool set. Pending/failed latches gate it below.
      this._volumePoolsPending = true;
      VFX_VOLUME_PAYLOAD_READY.then(() => {
        this._volumePoolsPending = false;
        if (this._destroyed === true || !this.state) return;
        this._initPools();
      }, (error) => {
        this._volumePoolsPending = false;
        this._volumePoolsFailed = true;
        console.error('[vfx] volume payload failed to load; transient/gas pools degrade', error);
        this._scene = null;
      });
    }
    // The renderer's loading-stage residency pass runs after every system has initialized. Publish
    // the exact live VFX roots so their already-created textures are uploaded under the loading
    // shell instead of on the first ambient impact during exposed flight. The getter stays live
    // because particle-quality changes can replace the point-cloud geometry without changing the
    // renderer/VFX ownership boundary.
    this._collectVfxGpuResidencyRoots = () => this._vfxOwnerRoots();
    this._collectVfxContextLossResources = () => this._vfxContextLossResources();
    this._prepareOpeningVfxFrame = () => this._publishOpeningPersistentVfx();
    this._warmupLiveFlightEffects = () => this.warmupLiveFlightEffectsForLoading();
    this._restLiveFlightEffectsAfterCook = () => this.restLiveFlightEffectsAfterCook();
    this._warmupOpeningEffectSubset = (options) => this.warmupOpeningEffectSubsetForLoading(options);
    this._releaseOpeningEffectSubset = () => this.releaseOpeningEffectSubset();
    if (ctx.state && ctx.state.render) {
      ctx.state.render.collectVfxGpuResidencyRoots = this._collectVfxGpuResidencyRoots;
      ctx.state.render.collectVfxContextLossResources = this._collectVfxContextLossResources;
      ctx.state.render.prepareOpeningVfxFrame = this._prepareOpeningVfxFrame;
      ctx.state.render.warmupLiveFlightEffects = this._warmupLiveFlightEffects;
      ctx.state.render.restLiveFlightEffectsAfterCook = this._restLiveFlightEffectsAfterCook;
      ctx.state.render.warmupOpeningEffectSubset = this._warmupOpeningEffectSubset;
      ctx.state.render.releaseOpeningEffectSubset = this._releaseOpeningEffectSubset;
    }
    // Measurement-only VFX owner seam. It snapshots only roots this system owns;
    // event lights remain visible/intensity-driven to avoid shader recompiles.
    this._perfVfxIsolationRestore = null;
    this._perfVfxIsolationPort = {
      hideAll: () => this._hidePerfVfxRoots(),
      restore: () => this._restorePerfVfxRoots(),
      reassert: () => this._reassertPerfVfxRoots(),
      inspect: () => ({
        active: !!this._perfVfxIsolationRestore,
        hidden: this._perfVfxIsolationRestore ? this._perfVfxIsolationRestore.length : 0,
        scope: this._perfVfxIsolationRestore ? 'vfx_owner_roots' : null,
      }),
    };
    if (ctx.state && ctx.state.render) {
      ctx.state.render.perfVfxIsolation = this._perfVfxIsolationPort;
    }
    // Lean effects (Track E2, SF_RENDER_PATH): the wake registry runs the per-frame sub-updaters
    // that have something to do; idle ones sleep until an event, a lane or a probe wakes them.
    this._wakeRegistry = effectsLeanEnabled()
      ? createVfxWakeRegistry(buildVfxWakeTable({ powerHeld, pitchPresentationEpoch }))
      : null;
    this._wakeFrozenLast = false;
    this._subscribe();
  },

  destroy() {
    if (this._destroyed === true) return false;
    this._destroyed = true;

    invokeVfxCall(this._restorePerfVfxRoots, this, 'performance VFX restore');
    for (const unsubscribe of this._subs || []) {
      if (typeof unsubscribe !== 'function') continue;
      try { unsubscribe(); } catch (error) {
        dedupError('vfx.unsubscribe', '[vfx] unsubscribe failed', error);
      }
    }
    this._subs = [];

    const render = this.state && this.state.render;
    if (render) {
      if (render.collectVfxGpuResidencyRoots === this._collectVfxGpuResidencyRoots) {
        delete render.collectVfxGpuResidencyRoots;
      }
      if (render.collectVfxContextLossResources === this._collectVfxContextLossResources) {
        delete render.collectVfxContextLossResources;
      }
      if (render.prepareOpeningVfxFrame === this._prepareOpeningVfxFrame) {
        delete render.prepareOpeningVfxFrame;
      }
      if (render.warmupLiveFlightEffects === this._warmupLiveFlightEffects) {
        delete render.warmupLiveFlightEffects;
      }
      if (render.restLiveFlightEffectsAfterCook === this._restLiveFlightEffectsAfterCook) {
        delete render.restLiveFlightEffectsAfterCook;
      }
      if (render.warmupOpeningEffectSubset === this._warmupOpeningEffectSubset) {
        delete render.warmupOpeningEffectSubset;
      }
      if (render.releaseOpeningEffectSubset === this._releaseOpeningEffectSubset) {
        delete render.releaseOpeningEffectSubset;
      }
      if (render.perfVfxIsolation === this._perfVfxIsolationPort) delete render.perfVfxIsolation;
      if (render.vfxReprojectFrame === this._vfxReprojectFramePort) delete render.vfxReprojectFrame;
    }

    // Dynamic upload owners must be detached while the renderer's scene/coordinator still exists;
    // the renderer is a registry teardown owner and follows this dependent.
    releaseVfxDynamicBufferOwner(this._particleDynamicBufferOwner);
    releaseVfxDynamicBufferOwner(this._trailStreakPool && this._trailStreakPool.dynamicBufferOwner);
    for (const bucket of spriteBucketValues(this._spriteBatches)) {
      releaseVfxDynamicBufferOwner(bucket && bucket.dynamicBufferOwner);
    }
    releaseVfxDynamicBufferOwner(this._seamMarkers && this._seamMarkers.dynamicBufferOwner);
    // The lean pool's families (vfx-gpu-pool-shard/streak/puff) are dynamic upload owners too.
    for (const family of this._leanEffects ? this._leanEffects.familyList() : []) {
      if (family && releaseVfxDynamicBufferOwner(family.owner)) family.owner = null;
    }
    invokeVfxDisposer(this._fieldGeom, 'field force surfaces');
    invokeVfxDisposer(this._statusMatterVfx, 'attached status matter');
    this._statusMatterVfx = null;
    invokeVfxDisposer(this._combatContactVfx, 'combat contact matter');
    this._combatContactVfx = null;
    invokeVfxDisposer(this._bombDetonationVfx, 'bomb material handoffs');
    this._bombDetonationVfx = null;
    invokeVfxDisposer(this._actionVfx, 'action answers');
    this._actionVfx = null;
    invokeVfxDisposer(this._broodPresentation, 'swarm brood');
    this._broodPresentation = null;
    invokeVfxDisposer(this._ironKrakenDebris, 'Iron Kraken death pieces');
    this._ironKrakenDebris = null;
    this._ironKrakenDebrisOptions = null;
    this._ironKrakenDeathReceipts = null;
    invokeVfxDisposer(this._stationOperationVfx, 'station operation matter');
    this._stationOperationVfx = null;
    this._stationNightLightsDispose();
    this._beaconLampLifeDispose();
    invokeVfxDisposer(this._emergentPools, 'emergent primitive pools');
    invokeVfxDisposer(this._emergentPayloads, 'emergent payloads');
    this._emergentPayloads = null;

    // Child presenters own their internal pools/materials. They are retired before their parent
    // references are cleared, and every call is isolated so one optional presentation feature
    // cannot prevent the remaining VFX roots from being detached.
    invokeVfxDisposer(this._weaponPresenter, 'weapon presenter');
    this._weaponPresenter = null;
    invokeVfxDisposer(this._combatBeams, 'combat beams');
    this._combatBeams = null;
    invokeVfxCall(this._unbindArcadeContextLoss, this, 'arcade context loss unbind');
    invokeVfxDisposer(this._arcadeStructural, 'arcade structural FX');
    this._arcadeStructural = null;
    invokeVfxDisposer(this._gas, 'gas volumes');
    this._gas = null;
    invokeVfxDisposer(this._explosionRupture, 'explosion rupture sheets');
    this._explosionRupture = null;
    invokeVfxDisposer(this._tetherWebFx, 'Snarl cables');
    this._tetherWebFx = null;
    invokeVfxDisposer(this._rockCue, 'rock cue line');
    this._rockCue = null;
    invokeVfxDisposer(this._npcCableFx, 'NPC cables');
    this._npcCableFx = null;
    // The gyre presentation holds ShaderMaterials/geometries/a lump pool + a scene handle —
    // skipping teardown leaks GPU resources and leaves _initGyreSnare's stale-handle early
    // return permanently muting gyre VFX after a scene rebuild.
    invokeVfxDisposer(this._gyreSnareFx, 'gyre snare');
    this._gyreSnareFx = null;
    invokeVfxDisposer(this._switchback, 'Switchback convoy');
    this._switchback = null;
    invokeVfxDisposer(this._stormChaseFx, 'GLASSWAKE');
    this._stormChaseFx = null;
    invokeVfxDisposer(this._kineticCatalystsFx, 'KINETIC CATALYSTS');
    this._kineticCatalystsFx = null;

    invokeVfxDisposer(this._overflowJets, 'overflow jets');
    this._overflowJets = null;
    invokeVfxCall(this._disposeEnergy, this, 'energy resources');

    const disposeState = createVfxDisposeState(this._vfxTextures);
    disposeVfxRoot(this._shardMesh, disposeState);
    for (const mesh of this._leanEffects ? this._leanEffects.meshes() : []) {
      disposeVfxRoot(mesh, disposeState);
    }
    // The root walk freed geometry, material and non-shared textures; the pool's own dispose frees
    // each InstancedMesh's instance buffer and retries any owner whose release failed above.
    invokeVfxDisposer(this._leanEffects, 'lean effects pool');
    this._leanEffects = null;
    disposeVfxRoot(this._trailStreakPool && this._trailStreakPool.mesh, disposeState);
    for (const bucket of spriteBucketValues(this._spriteBatches)) {
      disposeVfxRoot(bucket && bucket.mesh, disposeState);
    }
    for (const slot of this._lights || []) {
      if (slot?.obj?._nocturneSource) slot.obj.dispose();
      else disposeVfxRoot(slot && slot.obj, disposeState);
    }
    disposeVfxRoot(this._miningBeam && this._miningBeam.mesh, disposeState);
    disposeVfxRoot(this._miningBeam && this._miningBeam.glow, disposeState);
    this._lineHardware?.dispose();
    this._lineHardware = null;
    for (const key of ['mesh', 'glow', 'band', 'anchorCore']) {
      disposeVfxRoot(this._tetherCable && this._tetherCable[key], disposeState);
    }
    disposeVfxRoot(this._arcPreview && this._arcPreview.mesh, disposeState);
    invokeVfxDisposer(this._masslineReleaseArc?.matter, 'Massline receiver load');
    invokeVfxDisposer(this._apexFlare, 'Massline apex release');
    disposeVfxRoot(this._monofilamentBlade && this._monofilamentBlade.mesh, disposeState);
    invokeVfxDisposer(this._selectionSigil, 'selection sigil');
    this._selectionSigil = null;
    invokeVfxDisposer(this._powerFx, 'power vfx kit');
    this._powerFx = null;
    invokeVfxDisposer(this._shipMarkers, 'ship markers');
    this._shipMarkers = null;
    invokeVfxDisposer(this._powerPreview, 'power preview');
    this._powerPreview = null;
    this._powerPreviewPlan = null;
    disposeVfxRoot(this._seamMarkers && this._seamMarkers.mesh, disposeState);
    disposeVfxRoot(this._masslineSwingTrace && this._masslineSwingTrace.mesh, disposeState);
    disposeVfxRoot(this._masslineLatchRim && this._masslineLatchRim.mesh, disposeState);
    this._masslineLatchRim = null;
    disposeVfxRoot(this._masslineChainReadout && this._masslineChainReadout.mesh, disposeState);
    disposeVfxRoot(this._dockingCradle && this._dockingCradle.mesh, disposeState);
    disposeVfxRoot(this._stormZones && this._stormZones.mesh, disposeState);
    disposeVfxRoot(this._dockApproach && this._dockApproach.mesh, disposeState);
    disposeVfxRoot(this._freightLane && this._freightLane.mesh, disposeState);
    disposeVfxRoot(this._apronFlood && this._apronFlood.mesh, disposeState);
    disposeVfxRoot(this._salvageLamp && this._salvageLamp.mesh, disposeState);

    const planetSkim = this._planetSkim;
    for (const slot of planetSkim && planetSkim.slots || []) {
      disposeVfxRoot(slot && slot.thin, disposeState);
      disposeVfxRoot(slot && slot.plasma, disposeState);
    }
    for (const trail of this._ribbonTrails && this._ribbonTrails.values() || []) {
      invokeVfxDisposer(trail, 'ribbon trail');
    }
    invokeVfxDisposer(this._ribbonBatch, 'ribbon trail batch');

    // Release CPU-side pools and back-references as well as scene/GPU roots. The destroyed guard
    // makes late render/update callbacks harmless even though the object retains its methods.
    this._explosions?.clear?.();
    this._ribbonTrails?.clear?.();
    this._beamDamageCueNext?.clear?.();
    this._collisionContactTicks?.clear?.();
    this._collisionMediumTicks?.clear?.();
    this._contactReceipts?.clear?.();
    this._wreckWispSlots?.clear?.();
    this._fieldActiveIds?.clear?.();
    this._hexRgbCache?.clear?.();
    this._rcsScaleCache?.clear?.();
    this._tumbleVfxCd?.clear?.();
    this._statusAttachedCd?.clear?.();
    this._trailCandidates = null;
    this._ribbonCandidates = null;
    this._projectileCandidates = null;
    this._ts = null;
    this._spr = null;
    this._doctrineTells = null;
    this._stationSideEventSlots = null;
    this._npcJobSignatureSlots = null;
    this._productionOwnedIds = null;
    this._productionRcsFirings = null;
    this._productionPlumeSockets = null;
    this._productionPlumeSocketView = null;
    this._rcsOrigins = null;
    this._rcsAxes = null;
    this._retroSockets = null;
    this._retroSocketView = null;
    this._momentumSinkPlanScratch = null;
    this._momentumSinkInputScratch = null;
    this._activeParticles = null;
    this._activeParticlePos = null;
    this._pPackedParticleSlots = null;
    this._freeParticles = null;
    this._activeTrailStreaks = null;
    this._activeTrailStreakPos = null;
    this._freeTrailStreaks = null;
    this._trailStreakColor = null;
    this._activeSprites = null;
    this._activeSpritePos = null;
    this._smokeSpriteOrder = null;
    this._freeSprites = null;
    this._momentumSinkCandidates = null;
    this._momentumSinkCandidateStatuses = null;
    this._momentumSinkCandidatePriorities = null;
    this._ribbonTrails = null;
    this._ribbonBatch = null;
    this._beamDamageCueNext = null;
    this._collisionContactTicks = null;
    this._collisionMediumTicks = null;
    this._contactReceipts = null;
    this._wreckWispSlots = null;
    this._fieldActiveIds = null;
    this._hexRgbCache = null;
    this._rcsScaleCache = null;
    this._tumbleVfxCd = null;
    this._shardMesh = null;
    this._cloud = null;
    this._pGeo = null;
    this._particleMat = null;
    this._particleDynamicBufferOwner = null;
    this._pPos = null;
    this._pCol = null;
    this._pSize = null;
    this._pAlpha = null;
    this._pTrailAxis = null;
    this._pTrailStretch = null;
    this._px = null;
    this._py = null;
    this._pz = null;
    this._vx = null;
    this._vy = null;
    this._vz = null;
    this._age = null;
    this._life = null;
    this._drag = null;
    this._size0 = null;
    this._size1 = null;
    this._cr0 = null;
    this._cg0 = null;
    this._cb0 = null;
    this._cr1 = null;
    this._cg1 = null;
    this._cb1 = null;
    this._particleTrailAxis = null;
    this._particleTrailStretch = null;
    this._particleAdmissionPriority = null;
    this._particleAdmissionSerial = null;
    this._particlePriorityIndex = null;
    this._alive = null;
    this._glowTex = null;
    this._ringTex = null;
    this._trailStreakPool = null;
    this._spriteBatches = null;
    this._seamMarkers = null;
    this._fieldGeom = null;
    this._fieldGeomInitialized = false;
    this._emergentPools = null;
    this._planetSkim = null;
    this._miningBeam = null;
    this._tetherCable = null;
    this._arcPreview = null;
    this._masslineReleaseArc = null;
    this._apexFlare = null;
    this._monofilamentBlade = null;
    this._masslineSwingTrace = null;
    this._masslineChainReadout = null;
    this._dockingCradle = null;
    this._dockApproach = null;
    this._freightLane = null;
    this._freightLaneState = null;
    this._apronFlood = null;
    this._salvageLamp = null;
    this._stormPresence = {};
    this._stormStaticLastStep = null;
    this._stormZones = null;
    this._selectionSigil = null;
    this._lights = [];
    this._ambientFixtureReads = null;
    this._ambientFixtureClock = 0;
    this._freeLights = null;
    this._energy = null;
    this._explosions = null;
    this._ceresJobActionVfx = null;
    this._lawHeatTelegraph = null;
    this._frameMembrane = null;
    this._weaponPresenterContext = null;
    this._explosionEmitter = null;
    this._vfxReprojectFramePort = null;
    this._collectVfxGpuResidencyRoots = null;
    this._collectVfxContextLossResources = null;
    this._prepareOpeningVfxFrame = null;
    this._warmupLiveFlightEffects = null;
    this._restLiveFlightEffectsAfterCook = null;
    this._warmupOpeningEffectSubset = null;
    this._releaseOpeningEffectSubset = null;
    if (this._openingRibbonExemplar) {
      try { this._openingRibbonExemplar.dispose(); } catch (_) { /* scene already torn down */ }
      this._openingRibbonExemplar = null;
    }
    this._pirateInterceptScratch = null;
    this._perfVfxIsolationRestore = null;
    this._perfVfxIsolationPort = null;
    this._scene = null;
    this.state = null;
    this.bus = null;
    this.helpers = null;
    this._bodyQuery = null;
    this._vfxTextures = null;
    return true;
  },

  _vfxOwnerRoots() {
    const roots = [];
    const seen = new Set();
    const add = (object) => {
      if (!object || object.isObject3D !== true || seen.has(object)) return;
      seen.add(object);
      roots.push(object);
    };
    add(this._shardMesh);
    for (const mesh of this._leanEffects ? this._leanEffects.meshes() : []) add(mesh);
    add(this._powerFx && this._powerFx.sparks.mesh);
    add(this._powerFx && this._powerFx.shells.mesh);
    add(this._powerFx?.sheets?.root);
    add(this._shipMarkers && this._shipMarkers.mesh);
    add(this._trailStreakPool && this._trailStreakPool.mesh);
    add(this._spriteBatches && this._spriteBatches.glow.mesh);
    add(this._spriteBatches && this._spriteBatches.ring.mesh);
    add(this._spriteBatches && this._spriteBatches.smoke.mesh);
    add(this._spriteBatches && this._spriteBatches.combustion.mesh);
    if (this._spriteBatches && this._spriteBatches.lo) {
      add(this._spriteBatches.lo.glow.mesh); add(this._spriteBatches.lo.ring.mesh);
    }
    if (this._spriteBatches && this._spriteBatches.flip) {
      for (const key of ['fire', 'smoke', 'ring', 'spark', 'wisp']) add(this._spriteBatches.flip[key].mesh);
    }
    add(this._explosionRupture && this._explosionRupture.mesh);
    if (this._miningBeam) { add(this._miningBeam.mesh); add(this._miningBeam.glow); }
    if (this._tetherCable) {
      for (const key of ['mesh', 'glow', 'band', 'anchorCore']) add(this._tetherCable[key]);
    }
    add(this._arcPreview && this._arcPreview.mesh);
    add(this._masslineReleaseArc && this._masslineReleaseArc.mesh);
    add(this._masslineLatchRim && this._masslineLatchRim.mesh);
    add(this._apexFlare && this._apexFlare.mesh);
    add(this._monofilamentBlade && this._monofilamentBlade.mesh);
    add(this._selectionSigil && this._selectionSigil.mesh);
    add(this._seamMarkers && this._seamMarkers.mesh);
    add(this._combatBeams && this._combatBeams.group);
    add(this._fieldGeom && this._fieldGeom.mesh);
    // Gas volume textures are ref-counted outside the scene object graph. The field mesh normally
    // lives in the scene, but it can be detached during a boundary/menu transition while its
    // shared Data3DTextures remain owned by this VFX instance. Keep it in the loss walk so the
    // dying renderer listener is detached before GasVolumeField.releaseGasVolumeTextures runs.
    add(this._gas && this._gas.mesh);
    add(this._actionVfx && this._actionVfx.mesh);
    add(this._stationOperationVfx && this._stationOperationVfx.mesh);
    add(this._bombDetonationVfx && this._bombDetonationVfx.mesh);
    add(this._statusMatterVfx && this._statusMatterVfx.mesh);
    add(this._combatContactVfx && this._combatContactVfx.mesh);
    add(this._ironKrakenDebris && this._ironKrakenDebris.group);
    add(this._emergentPools && this._emergentPools.group);
    add(this._emergentPayloads && this._emergentPayloads.group);
    const arcadeRoots = this._arcadeStructural && (
      this._arcadeStructural.getOwnerRoots?.() || this._arcadeStructural.getMeshes?.()
    );
    for (const root of arcadeRoots || []) add(root);
    add(this._tetherWebFx?.mesh);
    add(this._rockCue?.mesh);
    add(this._npcCableFx?.group);
    const presenterRoots = this._weaponPresenter && (
      this._weaponPresenter.getOwnerRoots?.() || this._weaponPresenter.getMeshes?.()
    );
    for (const root of presenterRoots || []) add(root);
    add(this._overflowJets && this._overflowJets.group);
    add(this._openingPlayerPlasma && this._openingPlayerPlasma.group);
    if (this._energy) {
      add(this._energy.ribbon);
      add(this._energy.plasmaStream && this._energy.plasmaStream.group);
      add(this._energy.retroVolume && this._energy.retroVolume.group);
      add(this._energy.plumeSystem && this._energy.plumeSystem.group);
      add(this._energy.rcsSystem && this._energy.rcsSystem.group);
      // Ceres and Latch are wrapper batches around dedicated ContinuousPlumeSystem instances;
      // their `.group` is one level below the wrapper and therefore is not covered by the fleet
      // family loop below. Both systems can be detached before ordinary VFX teardown.
      add(this._energy.ceresWorkfleet && this._energy.ceresWorkfleet.plume
        && this._energy.ceresWorkfleet.plume.group);
      add(this._energy.latchNine && this._energy.latchNine.plume
        && this._energy.latchNine.plume.group);
      for (const family of this._energy.fleet?.families || []) {
        add(family && family.plume && family.plume.group);
        add(family && family.rcs && family.rcs.group);
      }
    }
    // Batched NPC ribbon pool owns ONE mesh for every batched lane; each lane's getMesh() returns
    // the same object, so `seen` dedupes it either way — add it explicitly for the empty-map case.
    add(this._ribbonBatch && this._ribbonBatch.mesh);
    for (const trail of this._ribbonTrails?.values?.() || []) add(trail.getMesh?.());
    for (const root of roots) {
      if (!root.userData?.openingSubmissionPackage) this._publishOpeningVfxPackage(root);
    }
    return roots;
  },

  /**
   * Raw GPU identities owned by VFX systems that are not guaranteed to remain under an Object3D.
   * This deliberately calls provider seams rather than walking arbitrary owner internals: the
   * context-loss detach pass must preserve exact renderer listener provenance and foreign owners.
   */
  _vfxContextLossResources() {
    const resources = [];
    const seen = new Set();
    const add = (resource) => {
      if (!resource || typeof resource !== 'object' || seen.has(resource)) return;
      if (!resource.isObject3D && !resource.isBufferGeometry && !resource.isMaterial
        && !resource.isTexture && !resource.isWebGLRenderTarget) return;
      seen.add(resource);
      resources.push(resource);
    };
    const addProvider = (provider) => {
      if (!provider || typeof provider.contextLossResources !== 'function') return;
      let owned;
      try { owned = provider.contextLossResources(); } catch (_) { return; }
      if (Array.isArray(owned)) for (const resource of owned) add(resource);
    };

    // Sprite volume films live in ShaderMaterial uniform dictionaries. Publish the bucket-owned
    // identities explicitly instead of broadening the context walker to arbitrary uniform values.
    for (const bucket of spriteBucketValues(this._spriteBatches)) add(bucket && bucket.texture);
    addProvider(this._gas);
    addProvider(this._arcadeStructural);
    addProvider(this._weaponPresenter);
    addProvider(this._openingPlayerPlasma);
    // The cooked ribbon is parked outside the live scene until we reuse it or close.
    add(this._openingRibbonExemplar?.getMesh?.());
    if (this._energy) {
      addProvider(this._energy.ceresWorkfleet?.plume);
      addProvider(this._energy.latchNine?.plume);
      addProvider(this._energy.plasmaStream);
      addProvider(this._energy.retroVolume);
      addProvider(this._energy.fleet);
      if (!this._energy.fleet) {
        addProvider(this._energy.plumeSystem);
        addProvider(this._energy.rcsSystem);
      }
    }
    return resources;
  },

  _publishOpeningPersistentVfx() {
    if (!this._scene) return false;
    // Continue can restore a moving ship. Publish the persistent propulsion picture at zero
    // elapsed time before renderer freezes its exact opening census; otherwise the first flight
    // update creates the real plume geometry after the receipt. This does not emit transient trail
    // particles, advance cosmetic clocks, or mutate simulation state.
    this._syncFrameMembrane();
    this._tableVfxDrawWu = tableVfxDrawWuFromState(this.state);
    const energy = this._updateEnergy(0);
    if (this._fieldGeomInitialized || this._fieldFlowRelevant()) this._updateFieldGeometry(0);
    return energy;
  },

  _publishOpeningVfxPackage(root) {
    if (!root || !root.userData) return null;
    const geometry = [];
    const materials = [];
    if (typeof root.traverse === 'function') {
      root.traverse((object) => {
        if (object && object.geometry) {
          const drawRange = object.geometry.drawRange;
          geometry.push({
            name: object.name || object.type || '',
            attributes: Object.keys(object.geometry.attributes || {}).sort(),
            drawRange: drawRange
              ? { start: Number(drawRange.start) || 0, count: Number(drawRange.count) || 0 }
              : null,
          });
        }
        const list = Array.isArray(object && object.material)
          ? object.material
          : object && object.material ? [object.material] : [];
        for (const material of list) {
          if (!material) continue;
          materials.push({
            type: material.type || 'Material',
            customProgramCacheKey: typeof material.customProgramCacheKey === 'function'
              ? (() => { try { return String(material.customProgramCacheKey() || ''); } catch (_) { return ''; } })()
              : '',
          });
        }
      });
    }
    return stampOpeningSubmissionPackage(root, {
      schema: 'spaceface.vfxProducerManifest.v1',
      producer: 'vfx-owner-pool',
      version: 1,
      owner: root.userData.vfxOwner || root.name || root.type || 'vfx',
      geometry,
      materials,
    }, {
      producer: 'vfx-owner-pool',
      assetId: root.userData.assetId || root.name || 'vfx-owner-pool',
      replace: false,
    });
  },

  _perfVfxRoots() {
    return this._vfxOwnerRoots();
  },

  _hidePerfVfxRoots() {
    if (this._perfVfxIsolationRestore) throw new Error('VFX isolation already active');
    const restore = this._perfVfxRoots().map((object) => [object, object.visible]);
    this._perfVfxIsolationRestore = restore;
    this._reassertPerfVfxRoots();
    return { active: true, hidden: restore.length, scope: 'vfx_owner_roots' };
  },

  _reassertPerfVfxRoots() {
    if (!this._perfVfxIsolationRestore) return { active: false, hidden: 0 };
    const captured = new Set(this._perfVfxIsolationRestore.map(([object]) => object));
    for (const object of this._perfVfxRoots()) {
      if (captured.has(object)) continue;
      this._perfVfxIsolationRestore.push([object, object.visible]);
      captured.add(object);
    }
    for (const [object] of this._perfVfxIsolationRestore) if (object) object.visible = false;
    return { active: true, hidden: this._perfVfxIsolationRestore.length };
  },

  _restorePerfVfxRoots() {
    const restore = this._perfVfxIsolationRestore;
    if (!restore) return { restored: true, active: false, restoredCount: 0 };
    for (const [object, wasVisible] of restore) if (object) object.visible = wasVisible;
    this._perfVfxIsolationRestore = null;
    return { restored: true, active: false, restoredCount: restore.length, scope: 'vfx_owner_roots' };
  },

  inspect() {
    const last = this._lastPresentationCue ? { ...this._lastPresentationCue } : null;
    const lastTell = this._lastDoctrineTell ? { ...this._lastDoctrineTell } : null;
    return {
      schema: 'spaceface.vfxInspect.v1',
      sceneAttached: !!this._scene,
      particleCap: this._cap || 0,
      particleBurst: this._burst || 0,
      liveParticles: (this._liveCount || 0)
        + (this._leanEffects ? this._leanEffects.liveCount('shard') : 0),
      leanEffects: this._leanEffects ? {
        liveShards: this._leanEffects.liveCount('shard'),
        liveStreaks: this._leanEffects.liveCount('streak'),
        livePuffs: this._leanEffects.liveCount('puff'),
        spawns: this._leanEffects.stats.spawns,
        dropped: this._leanEffects.stats.dropped,
      } : null,
      liveSprites: this._liveSpriteCount || 0,
      activeLights: this._activeLightCount || 0,
      presentation: {
        applied: this._presentationCueCount || 0,
        particlesSpawned: this._presentationParticleCount || 0,
        lightsActivated: this._presentationLightCount || 0,
        last,
      },
      doctrineTells: {
        starts: this._doctrineTellStarts || 0,
        active: this._doctrineTellActive || 0,
        last: lastTell,
      },
      trails: this._trailBudgetDiag ? { ...this._trailBudgetDiag } : emptyTrailBudgetDiag(),
      projectileTrails: this._projectileTrailDiag ? { ...this._projectileTrailDiag } : emptyProjectileTrailDiag(),
      subsystems: {
        lastFrame: this._vfxSubsystemLast ? { ...this._vfxSubsystemLast } : emptyVfxSubsystemDiag(),
      },
      // Declared share, per PERF_BUDGET doctrine: how many drops the magnet presentation is
      // currently trailing, against its own cap.
      lootMagnet: {
        trailed: this._lootMagnetLive || 0,
        cap: LOOT_MAGNET_MAX_TRAILED,
      },
      stationSideEvents: {
        active: this._stationSideEventActive || 0,
        starts: this._stationSideEventStarts || 0,
        lastKind: this._lastStationSideEventKind || null,
        capacity: STATION_SIDE_EVENT_VFX_CAPACITY,
      },
      // `active` counts live jobs in the bag; `drawn` counts those that survived virtualization and
      // range culling to actually paint. The gap between them IS the cull, so a regression that
      // silently stops drawing is visible here rather than only in a screenshot.
      npcJobSignatures: {
        active: this._npcJobSignatureActive || 0,
        drawn: this._npcJobSignatureDrawn || 0,
        lastSignal: this._lastNpcJobSignatureId || null,
        reacting: this._npcJobReacting || 0,
        lastReaction: this._lastNpcJobReaction || null,
        capacity: NPC_JOB_SIGNATURE_CAPACITY,
      },
      ceresJobActions: this._ceresJobActionVfx
        ? this._ceresJobActionVfx.inspect()
        : null,
      lawHeatTelegraph: this._lawHeatTelegraph
        ? {
          ...this._lawHeatTelegraph.inspect(),
          worstCaseLightSlots: LAW_HEAT_WORST_CASE_LIGHT_SLOTS,
          lightKeys: LAW_HEAT_LIGHT_KEY,
        }
        : null,
      fieldForceLanguage: this._fieldGeom ? this._fieldGeom.inspect() : null,
      ironKrakenDebris: this._ironKrakenDebris ? this._ironKrakenDebris.diagnostics() : null,
      arcadeStructuralFx: this._arcadeStructural ? this._arcadeStructural.inspect() : null,
      arcadeStructuralFxStats: this._arcadeStructural ? this._arcadeStructural.stats() : null,
    };
  },

  // -------------------------------------------------------------------------
  // Pool construction
  // -------------------------------------------------------------------------
  _initPools() {
    const state = this.state;
    const scene = state.render && state.render.scene;
    if (!scene) { this._scene = null; return; } // render not up yet (e.g. unit test) — degrade to no-op
    this._scene = scene;
    // Pools (and the owners updaters gate on) are new: every registered updater re-checks once.
    this._wakeRegistry?.wakeAll();
    this._ensureOverflowJets();
    // Action answers (tether/boost/turn receipts) used to mint this batch lazily on the first
    // event, so its swept-surface/particle programs were never in the first-flight cook and the
    // first draw linked 12-15 programs inside bloomScene (241 ms / 485 ms Intel bricks,
    // freeze-hunt 2026-11-07). Mint it behind the loading shell; `_onActionVfx` keeps the lazy
    // fallback for non-boot harnesses.
    if (!this._actionVfx) {
      this._actionVfx = new ActionVfx(this._scene,
        this._combatBeamLocalizer || ((x, z, out) => this._toLocalXZ(x, z, out)));
    }

    const q = (state.settings.video && state.settings.video.particleQuality) || 'high';
    const cap = PARTICLE_CAP[q] || PARTICLE_CAP.high;
    this._cap = cap;
    this._burst = QUALITY_BURST[q] || 1.0; // scales discrete-effect spawn counts

    this._initEventLights();
    this._initRibbonTrails();
    this._initMiningBeam();
    // The VFX kit draws once, hidden, as soon as the scene exists: its programs link and its
    // instanced buffers upload behind the menu / armory, never inside the first fight frame.
    if (this._ensurePowerFx()) this._powerFx.warm();
    if (this._scene && typeof this._scene.add === 'function' && !this._shipMarkers) { this._shipMarkers = new ShipMarkers(this._scene); this._shipMarkers.warm(); }
    this._initTetherCable();
    this._npcCableFx = new NpcCableFx(this._scene, this._combatBeamLocalizer, resolveMasslineAccessibilityPolicy);
    this._initArcPreview();
    // No ring rides the Line's bodies (owner, 2026-11-23): the release annulus round the aimed or
    // held body and the cyan rim on the latched body are not built. The cable shows what is bound,
    // the release path and the 'RMB · THROW' tag show the throw, the verdict pill grades it.
    this._initMasslineSwingTrace();
    this._initPowerPreview();
    this._initMasslineChainReadout();
    this._initMonofilamentBlade();
    this._initDockingCradle();
    this._initDockApproach();
    this._initFreightLane();
    this._initStormZones();
    this._initApexFlare();
    this._initSeamMarkers();
    this._initBroodPresentation();
    this._initCombatBeams();
    this._initArcadeStructural();
    this._initFieldGeometry();
    this._initWeaponPresenter();
    // ---- instanced shard-streak cloud (sparks/chips/embers as oriented fluid streaks) ----
    // Replaces the retired gaussian point-sprite cloud: same packed upload contract, but every
    // particle renders as real world-space geometry in the shared trail language.
    const cloud = createShardStreakCloud(scene, cap);
    this._shardMesh = cloud.mesh;
    this._cloud = cloud;
    this._pGeo = cloud.geometry;
    this._particleMat = cloud.material;
    this._pPos = cloud.position.array;
    this._pCol = cloud.color.array;
    this._pSize = cloud.size.array;
    this._pAlpha = cloud.alpha.array;
    this._pTrailAxis = cloud.trailAxis.array;
    this._pTrailStretch = cloud.trailStretch.array;

    // per-particle CPU state (Structure-of-Arrays; index == particle slot)
    this._px = new Float32Array(cap);
    this._py = new Float32Array(cap);
    this._pz = new Float32Array(cap);
    this._vx = new Float32Array(cap);
    this._vy = new Float32Array(cap);
    this._vz = new Float32Array(cap);
    this._age = new Float32Array(cap);
    this._life = new Float32Array(cap);
    this._drag = new Float32Array(cap);
    this._size0 = new Float32Array(cap);
    this._size1 = new Float32Array(cap);
    this._cr0 = new Float32Array(cap); this._cg0 = new Float32Array(cap); this._cb0 = new Float32Array(cap);
    this._cr1 = new Float32Array(cap); this._cg1 = new Float32Array(cap); this._cb1 = new Float32Array(cap);
    this._particleTrailAxis = new Float32Array(cap);
    this._particleTrailStretch = new Float32Array(cap);
    this._particleAdmissionPriority = new Float64Array(cap);
    this._particleAdmissionPriority.fill(DEFAULT_VFX_ADMISSION_PRIORITY);
    this._particleAdmissionSerial = new Float64Array(cap);
    this._particleAdmissionSerial.fill(-1);
    this._particlePriorityIndex = null;
    this._alive = new Uint8Array(cap);
    this._head = 0;        // round-robin allocation cursor
    this._liveCount = 0;
    this._pDrawMax = 0;
    // After the first quiet commit(0), skip re-assert/re-commit while live===0.
    this._particlesPublishedIdle = false;
    this._activeParticles = new Int32Array(cap);
    this._activeParticlePos = new Int32Array(cap);
    this._activeParticlePos.fill(-1);
    // GPU point records are packed in active-list order. Keep the last packed source-slot identity
    // so immutable trail shape channels move only when a slot is added, recycled, or swapped.
    this._pPackedParticleSlots = new Int32Array(cap);
    this._pPackedParticleSlots.fill(-1);
    this._freeParticles = new Int32Array(cap);
    for (let i = 0; i < cap; i++) this._freeParticles[i] = cap - 1 - i;
    this._freeParticleCount = cap;
    this._bindParticleDynamicBuffers();

    // ---- bounded transient pool: folded impulse sheets and baked 3D density ----
    // The admission API keeps its historical sprite names. No camera-facing flash/smoke
    // textures are generated here; the material owner shares one compact density film.
    this._glowTex = null;
    this._ringTex = null;
    this._trailStreakPool = initTrailStreakPool(scene, TRAIL_STREAK_CAP);
    this._ts = [];
    for (let i = 0; i < TRAIL_STREAK_CAP; i++) {
      this._ts.push({
        alive: false, age: 0, life: 1, size0: 1, size1: 1, op0: 1,
        x: 0, y: 0, z: 0, vx: 0, vz: 0, ax: 1, az: 0, stretch: 3.2, r: 1, g: 1, b: 1,
        admissionPriority: DEFAULT_VFX_ADMISSION_PRIORITY, admissionSerial: -1,
        ceresJobActionOwner: false,
      });
    }
    this._trailStreakColor = new THREE.Color();
    this._tsHead = 0;
    this._liveTrailStreakCount = 0;
    this._activeTrailStreaks = new Int32Array(TRAIL_STREAK_CAP);
    this._activeTrailStreakPos = new Int32Array(TRAIL_STREAK_CAP);
    this._activeTrailStreakPos.fill(-1);
    this._freeTrailStreaks = new Int32Array(TRAIL_STREAK_CAP);
    for (let i = 0; i < TRAIL_STREAK_CAP; i++) this._freeTrailStreaks[i] = TRAIL_STREAK_CAP - 1 - i;
    this._freeTrailStreakCount = TRAIL_STREAK_CAP;

    // Engine jets/history keep their dedicated owners; discrete event effects use this pool.
    this._spr = []; // parallel CPU state
    this._spriteBatches = createInstancedSpriteBuckets(
      scene, SPRITE_CAP, undefined, undefined, undefined, undefined, this._vfxTextures?.flipbookTextures,
    );
    // Gas / smoke / dust: combustion aftermath, fracture dust, coolant venting and environmental
    // particulate, each playing its own offline-baked density film. It owns the MATTER only -
    // every trigger stays with the owner that already has it, and nothing under combat/gas/
    // subscribes to the bus, so one event cannot become two bursts.
    this._gas = createGasSystem(scene, {
      localize: (x, z, out) => this._toLocalXZ(x, z, out),
    });
    this._explosionRupture = new ExplosionRupture(scene, {
      localize: (x, z, out) => this._toLocalXZ(x, z, out),
    });
    this._gasAblationAt = new Map();
    for (let i = 0; i < SPRITE_CAP; i++) {
      this._spr.push({
        alive: false, kind: SPR_FLASH, age: 0, life: 1, size0: 1, size1: 1,
        op0: 1, op1: 0, x: 0, y: 0, z: 0, vx: 0, vz: 0, roll: 0, aspect: 1, seed: 0, axis: 0,
        admissionPriority: DEFAULT_VFX_ADMISSION_PRIORITY, admissionSerial: -1,
        ceresJobActionOwner: false,
        r: 1, g: 1, b: 1,
      });
    }
    this._sHead = 0;
    this._activeSprites = new Int32Array(SPRITE_CAP);
    // Normal-blended smoke must be written far-to-near. Keep its ordering workspace bounded and
    // resident so dense explosions do not allocate or sort unrelated additive sprite families.
    this._smokeSpriteOrder = new Int32Array(SPRITE_CAP);
    this._activeSpritePos = new Int32Array(SPRITE_CAP);
    this._activeSpritePos.fill(-1);
    this._freeSprites = new Int32Array(SPRITE_CAP);
    for (let i = 0; i < SPRITE_CAP; i++) this._freeSprites[i] = SPRITE_CAP - 1 - i;
    this._freeSpriteCount = SPRITE_CAP;
    this._liveSpriteCount = 0;
    // After the first quiet reset+commit(0) across 4 sprite buckets, skip
    // re-assert/re-commit while liveSpriteCount===0. Soft-GPU fps not claimed.
    this._spritesPublishedIdle = false;
    this._initLeanEffects(scene, cap);

    // Tier-1 pool-capacity events: initial pool construction is the baseline "active capacity".
    const tier1Init = state.perfRuntime && state.perfRuntime.tier1;
    if (tier1Init && tier1Init.isEnabled()) {
      tier1Init.countVfxPoolGrowth('particle-pool-init', cap);
      tier1Init.countVfxPoolGrowth('sprite-pool-init', SPRITE_CAP);
      tier1Init.countVfxPoolGrowth('trail-streak-pool-init', TRAIL_STREAK_CAP);
    }
  },

  _bindParticleDynamicBuffers() {
    if (!this._scene || !this._shardMesh || !this._pGeo) {
      this._particleDynamicBufferOwner = null;
      return null;
    }
    const attributes = PARTICLE_BUFFER_BINDINGS.map(({ name, key }) => {
      const attribute = this._pGeo.getAttribute(key);
      attribute.setUsage(THREE.DynamicDrawUsage);
      return { name, attribute };
    });
    // The shard cloud draws through the dynamic owner's live-count commit (mesh.count); this count
    // is the coordinator's matching eligibility signal, not a per-vertex draw range.
    this._shardMesh.count = 0;
    this._particleDynamicBufferOwner = registerDynamicBufferOwner(this._scene, {
      id: 'vfx-particle-shard-streaks',
      mesh: this._shardMesh,
      attributes,
    });
    return this._particleDynamicBufferOwner;
  },

  // Reconcile the one GPU point cloud with the live particle-quality setting. The Points object,
  // material, sprite pools, and subscriptions stay stable; only its geometry/SoA capacity moves.
  // This makes current→max→current a resource migration rather than a second VFX init.
  _syncParticleQuality() {
    const video = this.state && this.state.settings && this.state.settings.video || {};
    const quality = video.particleQuality || 'high';
    const nextCap = PARTICLE_CAP[quality] || PARTICLE_CAP.high;
    this._burst = QUALITY_BURST[quality] || 1.0;
    if (!this._scene || !this._shardMesh || !this._pGeo || nextCap === this._cap) return false;
    this._leanEffects?.resize('shard', nextCap);

    const oldCap = this._cap || 0;
    const oldLiveCount = this._liveCount || 0;
    const oldActive = this._activeParticles;
    const old = {};
    const scalarFields = [
      '_px', '_py', '_pz', '_vx', '_vy', '_vz', '_age', '_life', '_drag',
      '_size0', '_size1', '_cr0', '_cg0', '_cb0', '_cr1', '_cg1', '_cb1',
      '_particleTrailAxis', '_particleTrailStretch',
    ];
    for (const field of scalarFields) old[field] = this[field];
    old._pPos = this._pPos;
    old._pCol = this._pCol;
    old._pSize = this._pSize;
    old._pAlpha = this._pAlpha;
    old._pTrailAxis = this._pTrailAxis;
    old._pTrailStretch = this._pTrailStretch;
    old._pPackedParticleSlots = this._pPackedParticleSlots;
    old._particleAdmissionPriority = this._particleAdmissionPriority;
    old._particleAdmissionSerial = this._particleAdmissionSerial;
    if (!old._particleAdmissionPriority || old._particleAdmissionPriority.length !== oldCap) {
      old._particleAdmissionPriority = new Float64Array(oldCap);
      old._particleAdmissionPriority.fill(DEFAULT_VFX_ADMISSION_PRIORITY);
    }
    if (!old._particleAdmissionSerial || old._particleAdmissionSerial.length !== oldCap) {
      old._particleAdmissionSerial = new Float64Array(oldCap);
      old._particleAdmissionSerial.fill(-1);
      for (let cursor = 0; cursor < oldLiveCount; cursor++) {
        const slot = oldActive[cursor];
        if (slot >= 0 && slot < oldCap) old._particleAdmissionSerial[slot] = cursor;
      }
    }

    // A quality downgrade is itself an admission event. Retain the most important residents; for
    // equal priority, dropping the oldest first matches saturated-pool eviction semantics.
    let retainedActive = null;
    if (oldLiveCount > nextCap) {
      retainedActive = Array.from({ length: oldLiveCount }, (_, cursor) => oldActive[cursor]);
      retainedActive.sort((a, b) => old._particleAdmissionPriority[b]
        - old._particleAdmissionPriority[a]
        || old._particleAdmissionSerial[b] - old._particleAdmissionSerial[a]);
    }

    const geo = resizeShardStreakCloud(this._cloud, nextCap);
    this._pGeo = geo;
    this._shardMesh.geometry = geo;
    this._pPos = this._cloud.position.array;
    this._pCol = this._cloud.color.array;
    this._pSize = this._cloud.size.array;
    this._pAlpha = this._cloud.alpha.array;
    this._pTrailAxis = this._cloud.trailAxis.array;
    this._pTrailStretch = this._cloud.trailStretch.array;

    for (const field of scalarFields) {
      if (field === '_pTrailAxis' || field === '_pTrailStretch') continue;
      this[field] = new Float32Array(nextCap);
    }
    this._alive = new Uint8Array(nextCap);
    this._activeParticles = new Int32Array(nextCap);
    this._activeParticlePos = new Int32Array(nextCap);
    this._activeParticlePos.fill(-1);
    this._pPackedParticleSlots = new Int32Array(nextCap);
    this._pPackedParticleSlots.fill(-1);
    this._particleAdmissionPriority = new Float64Array(nextCap);
    this._particleAdmissionPriority.fill(DEFAULT_VFX_ADMISSION_PRIORITY);
    this._particleAdmissionSerial = new Float64Array(nextCap);
    this._particleAdmissionSerial.fill(-1);
    this._particlePriorityIndex = null;
    this._freeParticles = new Int32Array(nextCap);

    const keep = Math.min(oldLiveCount, nextCap);
    for (let dst = 0; dst < keep; dst++) {
      const src = retainedActive ? retainedActive[dst] : oldActive[dst];
      if (!(src >= 0 && src < oldCap)) continue;
      for (const field of scalarFields) this[field][dst] = old[field][src];
      // Every instance channel is rewritten from CPU state on the next integration, so the
      // migration only has to carry the sim-side SoA and the spawn-authored trail channels.
      const life = old._life[src];
      const t = life > 1e-8 ? Math.max(0, Math.min(1, old._age[src] / life)) : 1;
      const dst3 = dst * 3;
      this._pPos[dst3] = old._px[src];
      this._pPos[dst3 + 1] = old._py[src];
      this._pPos[dst3 + 2] = old._pz[src];
      this._pCol[dst3] = old._cr0[src] + (old._cr1[src] - old._cr0[src]) * t;
      this._pCol[dst3 + 1] = old._cg0[src] + (old._cg1[src] - old._cg0[src]) * t;
      this._pCol[dst3 + 2] = old._cb0[src] + (old._cb1[src] - old._cb0[src]) * t;
      this._pSize[dst] = particleLifeSize(old._size0[src], old._size1[src], t);
      let mSeed = (old._particleAdmissionSerial[src] * 0.618033988749895) % 1;
      if (mSeed < 0) mSeed += 1;
      this._pAlpha[dst] = particleLifeAlpha(t, mSeed);
      this._pTrailAxis[dst] = old._particleTrailAxis[src];
      this._pTrailStretch[dst] = old._particleTrailStretch[src];
      this._alive[dst] = 1;
      this._particleAdmissionPriority[dst] = old._particleAdmissionPriority[src];
      this._particleAdmissionSerial[dst] = old._particleAdmissionSerial[src];
      this._activeParticles[dst] = dst;
      this._activeParticlePos[dst] = dst;
      this._pPackedParticleSlots[dst] = dst;
    }

    this._cap = nextCap;
    this._liveCount = keep;
    this._head = keep % nextCap;
    this._pDrawMax = keep;
    this._freeParticleCount = nextCap - keep;
    for (let i = 0; i < this._freeParticleCount; i++) this._freeParticles[i] = nextCap - 1 - i;
    if (!Number.isFinite(this._admissionSerial)) this._admissionSerial = keep;
    if (this._particleDynamicBufferOwner) {
      for (let index = 0; index < PARTICLE_BUFFER_BINDINGS.length; index++) {
        const { key } = PARTICLE_BUFFER_BINDINGS[index];
        const attribute = geo.getAttribute(key);
        attribute.setUsage(THREE.DynamicDrawUsage);
        replaceDynamicBufferAttribute(
          this._particleDynamicBufferOwner,
          index,
          attribute,
          'particle-quality',
        );
      }
      commitDynamicBufferOwner(this._particleDynamicBufferOwner, keep);
      this._particlesPublishedIdle = keep <= 0;
    } else {
      for (const attr of Object.values(geo.attributes)) {
        attr.setUsage(THREE.DynamicDrawUsage);
        attr.needsUpdate = true;
      }
      this._shardMesh.count = keep;
      this._particlesPublishedIdle = keep <= 0;
    }
    // Tier-1 pool-capacity event: the particle cloud migrated to a new capacity.
    const tier1Grow = this.state && this.state.perfRuntime && this.state.perfRuntime.tier1;
    if (tier1Grow && tier1Grow.isEnabled()) tier1Grow.countVfxPoolGrowth('particle-pool-grow', nextCap);
    return true;
  },

  _subscribe() {
    const bus = this.bus;
    // Lean: a handler's event wakes the updaters it can arm, right after the handler ran (same
    // delivery options, so the wake lands exactly when the armed state does).
    const wakeRegistry = this._wakeRegistry;
    const add = wakeRegistry
      ? (name, fn, opts) => this._subs.push(bus.on(name, (p, e) => {
        try { return fn(p, e); } finally { wakeRegistry.noteEvent(name); }
      }, opts))
      : (name, fn, opts) => this._subs.push(bus.on(name, fn, opts));
    for (const name of ACTION_VFX_EVENTS) {
      // Enemy wind-ups are drawn by the VFX kit as job tells (dive line, charge line, cable, swell).
      if (name === 'ai:telegraph') continue;
      add(name, (p) => this._onActionVfx(name, p));
    }
    add('ai:telegraph', (p) => this._ensurePowerFx()?.telegraph(p, this.state), { committedPresentation: true });
    // FB-073 — undock also plays the docking cradle backwards (brackets release, chevrons run
    // outbound over the same 0.28 s fade). The ACTION_VFX_EVENTS row above owns the vent
    // primitive; this subscription is the cradle hologram's half of the same departure.
    add('dock:undocked', () => this._releaseDockingCradle());
    add('game:newGame', () => this._powerFx?.resetLifecycle());
    add('save:restoring', () => this._powerFx?.resetLifecycle());
    for (const name of ['sector:exit', 'sector:enter', 'game:new', 'game:newGame', 'game:exitToMenu', 'save:restoring', 'save:loaded']) {
      add(name, () => {
        this._ironKrakenDeathEpoch = (this._ironKrakenDeathEpoch || 0) + 1;
        this._ironKrakenDebris?.clear();
      });
      add(name, () => {
        invokeVfxDisposer(this._switchback, 'Switchback boundary');
        this._switchback = null;
      });
      // GLASSWAKE's pooled geometry survives sector/run boundaries as stale
      // coordinates otherwise; clear() keeps the adapter for the next view.
      add(name, () => { this._stormChaseFx?.clear(); });
      // KINETIC CATALYSTS: captured orbits/links die with the sector or run;
      // clear() empties the batch without throwing the adapter away.
      add(name, () => { this._kineticCatalystsFx?.clear(); });
      add(name, () => { this._actionVfx?.clear(); this._stationOperationVfx?.clear(); this._bombDetonationVfx?.clear(); this._statusMatterVfx?.clear(); this._combatContactVfx?.clear(); this._emergentPayloads?.clear(); this._retireEventLightSlot(this._findSustainedEventLight('gyre-payload')); this._releaseTransientEventLights(); });
      add(name, () => this._clearWorldTransientMatter());
      add(name, () => { this._freightLaneState = null; });
      add(name, () => this._resetDamagedPortVfx());
    }
    const clearTumbleCadenceFor = (p) => {
      const id = p && (p.id ?? p.entityId ?? p.targetId);
      if (id == null) return;
      const evMap = this.state && this.state.render && this.state.render.tumbleEvents;
      if (evMap) evMap.delete(id);
      const cd = this._tumbleVfxCd;
      if (!cd) return;
      cd.delete(id);
      const indexed = this.state && this.state.entities && this.state.entities.get(id);
      if (indexed) cd.delete(indexed);
      // Removal may precede this event, so also retire any resident entity-object cadence key.
      for (const key of cd.keys()) {
        if (key && typeof key === 'object' && key.id === id) cd.delete(key);
      }
    };

    add('tether:attached', (p) => this._onTetherLatch(p));
    add('tether:released', (p) => this._onTetherRelease(p));
    add('tether:releaseRated', (p) => this._onTetherReleaseRated(p));
    add('tether:broken', (p) => { this._onTetherSnap(p); this._onArcadeCausalReceipt('tether:broken', p); });
    const committedImpact = (fn) => (p) => {
      if (p?.reliableGameplayFact === true) return;
      fn(p);
    };
    add('combat:fire', (p) => this._onFire(p), { committedPresentation: true });
    add('combat:beamStop', (p) => this._onBeamStop(p), { committedPresentation: true });
    add('projectile:hit', committedImpact((p) => this._onProjectileHit(p)), { committedPresentation: true });
    add('projectile:bank', (p) => this._onArcadeBankShot(p, 'projectile:bank'));
    add('projectile:ricochet', (p) => this._onArcadeBankShot(p, 'projectile:ricochet'));
    add('combat:bankShot', (p) => this._onArcadeBankShot(p, 'combat:bankShot'));
    add('combat:bounceContinued', (p) => this._onArcadeBankShot(p, 'combat:bounceContinued'));
    add('combat:damage', committedImpact((p) => this._onDamage(p)), { committedPresentation: true });
    add('combat:weakPointHit', (p) => this._onWeakPointHit(p));
    add('physics:impact', (p) => { this._onPhysicsImpact(p); this._onChainPhysicsImpact(p); });
    // FLOOR-GRAVITY-1: a body crashing onto an arena floor throws grit and sparks off the deck.
    add('physics:floorLanding', (p) => this._onFloorLanding(p));
    // A01-02 — the Foundry freight lane publishes its endpoints on warning; the lane lights
    // burn from that truth until freight:clear (last container past) or a world reset.
    add('freight:warning', (p) => this._onFreightLaneWarning(p));
    add('freight:clear', () => { this._freightLaneState = null; });
    add('collision', (p) => this._onCollision(p));
    // SF-10: the PQ-009 collision-consequence receipts (a hull slammed into terrain — the concussion
    // cannon's kill move) had no renderer. Wire the wall-impact payoff on pooled substrates: consumes
    // the receipt's pos/normal/count directly (no broadphase query), scales with reduced-flash, and
    // emits no juice cue so cue-count contracts stay frozen.
    add('combat:collisionConsequence', (p) => this._onCollisionConsequence(p));
    add('combat:collisionDebris', (p) => this._onCollisionDebris(p));
    add('collision:tearOff', (p) => this._onCollisionTearOff(p));
    add('combat:statusApplied', (p) => {
      this._onArcadeCausalReceipt('combat:statusApplied', p);
      // Damage-path statuses spend ≥1 tick in pendingStatuses and land via applyActive
      // with no statusNextPendingSeq bump — a cadence pull inside that window would
      // re-latch and hide the sink for its whole life. Wake on the sink's application.
      if (p?.statusId === 'status_burning') {
        // Application happens after scheduling; the empty presentation latch must wake on both.
        this._statusAttachedQuietEmpty = false;
        this._statusAttachedQuietSeq = -1;
      }
      if (p && p.statusId === MOMENTUM_SINK_STATUS_ID) {
        this._momentumSinkQuietEmpty = false;
        this._momentumSinkQuietSeq = -1;
      }
    });
    // Kill/despawn bursts fan out to these tails inside one emit — the per-kill structural
    // spawn + spall compose is the single heaviest tail — so they ride the presentation
    // tier's per-frame drain instead of the sim tick.
    // Capture the real occupant before the corpse sweep recycles its numeric id. Keep the epoch
    // too: a sliced kill from the outgoing world cannot repopulate a cleared owner. The immutable
    // presentation record also identifies shallow copies; never relabel a replay as a new death.
    add('entity:killed', (p) => {
      const live = this.state?.entities?.get(p?.id);
      if (!ironKrakenDeathProfile(p, live)) return;
      const records = this._ironKrakenDeathReceipts ||= new WeakMap();
      const presentation = p.presentation && typeof p.presentation === 'object' ? p.presentation : null;
      const prior = records.get(p) || (presentation && records.get(presentation));
      if (prior) { records.set(p, prior); return; }
      // combat.kill marks the victim dead before emitting. A live occupant here proves an old
      // receipt was replayed after that id changed hands; it is not a second legitimate kill.
      const record = { epoch: this._ironKrakenDeathEpoch || 0, entity: live || null,
        generation: occupantGenerationOf(live), stale: live?.alive === true };
      records.set(p, record);
      if (presentation) records.set(presentation, record);
    });
    add('entity:killed', committedImpact((p) => { clearTumbleCadenceFor(p); this._forgetMomentumSinkEntity(p); this._markEntityCacheDirty(); this._onKilled(p); this._onChainEntityKilled(p); }), { committedPresentation: true });
    // Packet 08: the kill's successor hull fails for a window, then ruptures once. The sim owns
    // the schedule; presentation only holds the already-queued death explosion for it.
    add('dyingHull:begin', (p) => this._onDyingHullBegin(p), { presentation: true });
    add('dyingHull:ruptured', (p) => this._onDyingHullRuptured(p), { presentation: true });
    add('dyingHull:lost', (p) => this._onDyingHullLost(p), { presentation: true });
    add('entity:destroyed', (p) => {
      clearTumbleCadenceFor(p);
      this._forgetMomentumSinkEntity(p);
      this._markEntityCacheDirtyIfTrailType(p);
      this._onDestroyed(p);
    }, { presentation: true });
    add('entity:spawned', (p) => { this._markEntityCacheDirtyIfTrailType(p); this._onChainEntitySpawned(p); this._offerWreckHandoff(p); });
    // Drop-in arrival read (inf-drop-in-read): a hull arriving mid-session through an ingress
    // lane or a warp tear wears one hard flash + inbound wake + brake flare in its faction tint.
    // The grace origin is re-stamped on every world (re)materialization so sector population,
    // a fresh run and a restored save never flash as arrivals.
    add('entity:spawned', (p) => this._onShipDropIn(p));
    for (const name of ['sector:enter', 'game:new', 'game:newGame', 'save:loaded']) {
      add(name, () => { this._dropInEnteredAtT = this._causeNow(); });
    }
    add('weapons:mineDeployed', (p) => this._noteWellDeployed(p));
    add('weapons:mineExpired', (p) => { if (this._causeMarks && p) this._causeMarks.forgetWell(p.mineId); });
    // NXB-050 chain readout — accepted ancestry of one thrown body. Whip/sweep contacts
    // carry the real contact point on the record; kills and wreck markers close the chain.
    add('tether:whipImpact', (p) => this._onChainContactPayload(p, 'victimId'));
    add('massline:sweepImpact', (p) => this._onChainContactPayload(p, 'victimId'));
    add('aftermathWreck:recorded', (p) => this._onChainWreckRecorded(p));
    add('sector:enter', () => this._resetMasslineChainReadout());
    add('sector:exit', () => this._resetMasslineChainReadout());
    add('game:new', () => this._resetMasslineChainReadout());
    add('game:newGame', () => this._resetMasslineChainReadout());
    add('save:restoring', () => this._resetMasslineChainReadout());
    add('save:loaded', () => this._resetMasslineChainReadout());
    add('ship:appearanceChanged', (p) => { this._invalidateTrailSocket(p && p.id); this._resetRibbonTrails(p && p.id); this._markEntityCacheDirty(); });
    add(CERES_JOB_ACTION_RECEIPT_EVENT, (p) => this._onCeresJobActionReceipt(p));
    // WF-12 law/heat telegraph — authoritative scan + heat observation only (GDX-A25).
    add('player:scannedByPatrol', (p) => this._onLawHeatScan(p));
    add('heat:changed', (p) => this._onLawHeatChanged(p));
    add('sector:enter', () => { this._markEntityCacheDirty(); this._markProjectileCacheDirty(); this._combatBeams?.clear(); this._beamDamageCueNext.clear(); this._explosions.clear(); this._explosionRupture?.clear(); this._arcadeStructural?.clear(); this._clearTrailStreaks(); this._resetRibbonTrails(); this._tumbleVfxCd?.clear(); this.state?.render?.tumbleEvents?.clear?.(); this._statusAttachedCd?.clear(); this._statusAttachedQuietEmpty = false; this._statusAttachedQuietSeq = -1; this._tumbleBodyQuietEmpty = false; this._tumbleBodyQuietEpoch = -1; this._trailEmitQuietIdle = false; this._trailEmitQuietIndexVersion = -1; this._projectileTrailsQuietEmpty = false; this._projectileTrailsQuietIndexVersion = -1; this._overlayQuartetQuietEmpty = false; this._lootMagnetQuietEmpty = false; this._lootMagnetQuietIndexVersion = -1; this._gasQuietEmpty = false; this._wreckWispsQuietIdle = false; this._wreckWispsQuietIndexVersion = -1; this._npcJobSignaturesQuietAsleep = false; this._npcJobSignaturesQuietRev = -1; this._resetMomentumSinkPresentation(); this._resetCollisionPresentation(); this._clearStationSideEvents(); this._clearCeresJobActionVfx(); this._clearLawHeatTelegraph(); this._resetMasslineReleaseArc(); this._resetMasslineSwingTrace(); this._resetMonofilamentBlade(); this._resetApexFlare(); this._resetPendingDetonations(); this._resetDockingCradle(); this._resetEnergyForBoundary(); });
    add('sector:exit', () => { this._resetRibbonTrails(); this._clearStationSideEvents(); this._resetMomentumSinkPresentation(); this._clearCeresJobActionVfx(); this._clearLawHeatTelegraph(); });
    add('game:new', () => { this._markEntityCacheDirty(); this._resetRibbonTrails(); this._releaseDoctrineTells(); });
    add('game:newGame', () => { this._markEntityCacheDirty(); this._combatBeams?.clear(); this._beamDamageCueNext.clear(); this._explosions.clear(); this._explosionRupture?.clear(); this._arcadeStructural?.clear(); this._clearTrailStreaks(); this._resetRibbonTrails(); this._tumbleVfxCd?.clear(); this.state?.render?.tumbleEvents?.clear?.(); this._statusAttachedCd?.clear(); this._statusAttachedQuietEmpty = false; this._statusAttachedQuietSeq = -1; this._tumbleBodyQuietEmpty = false; this._tumbleBodyQuietEpoch = -1; this._trailEmitQuietIdle = false; this._trailEmitQuietIndexVersion = -1; this._projectileTrailsQuietEmpty = false; this._projectileTrailsQuietIndexVersion = -1; this._overlayQuartetQuietEmpty = false; this._lootMagnetQuietEmpty = false; this._lootMagnetQuietIndexVersion = -1; this._gasQuietEmpty = false; this._wreckWispsQuietIdle = false; this._wreckWispsQuietIndexVersion = -1; this._npcJobSignaturesQuietAsleep = false; this._npcJobSignaturesQuietRev = -1; this._resetMomentumSinkPresentation(); this._resetCollisionPresentation(); this._clearCeresJobActionVfx(); this._clearLawHeatTelegraph(); this._resetMasslineReleaseArc(); this._resetMasslineSwingTrace(); this._resetMonofilamentBlade(); this._resetApexFlare(); this._resetPendingDetonations(); this._resetDockingCradle(); this._resetEnergyForBoundary(); });
    add('save:restoring', () => this._resetRibbonTrails());
    add('save:loaded', () => { this._markEntityCacheDirty(); this._markProjectileCacheDirty(); this._combatBeams?.clear(); this._beamDamageCueNext.clear(); this._explosions.clear(); this._explosionRupture?.clear(); this._arcadeStructural?.clear(); this._clearTrailStreaks(); this._resetRibbonTrails(); this._tumbleVfxCd?.clear(); this.state?.render?.tumbleEvents?.clear?.(); this._statusAttachedCd?.clear(); this._statusAttachedQuietEmpty = false; this._statusAttachedQuietSeq = -1; this._tumbleBodyQuietEmpty = false; this._tumbleBodyQuietEpoch = -1; this._trailEmitQuietIdle = false; this._trailEmitQuietIndexVersion = -1; this._projectileTrailsQuietEmpty = false; this._projectileTrailsQuietIndexVersion = -1; this._overlayQuartetQuietEmpty = false; this._lootMagnetQuietEmpty = false; this._lootMagnetQuietIndexVersion = -1; this._gasQuietEmpty = false; this._wreckWispsQuietIdle = false; this._wreckWispsQuietIndexVersion = -1; this._npcJobSignaturesQuietAsleep = false; this._npcJobSignaturesQuietRev = -1; this._resetMomentumSinkPresentation(); this._resetCollisionPresentation(); this._clearStationSideEvents(); this._clearCeresJobActionVfx(); this._clearLawHeatTelegraph(); this._resetMasslineReleaseArc(); this._resetMasslineSwingTrace(); this._resetMonofilamentBlade(); this._resetApexFlare(); this._resetPendingDetonations(); this._resetDockingCradle(); this._resetEnergyForBoundary(); });
    add('world:playerRelocated', () => this._resetRibbonTrails());
    add('settings:changed', (p) => {
      if (!p || p.section !== 'video') return;
      if (p.key === 'particleQuality' || p.key == null) this._syncParticleQuality();
    });
    add('player:death', (p) => { this._resetMomentumSinkPresentation(); this._releasePlayerPlumeEventLight(); this._explode({ pos: p && p.pos, radius: 12 }, true); });
    add('mining:start', (p) => this._onMiningStart(p));
    add('mining:stop', () => this._onMiningStop());
    add('mining:tick', (p) => this._onMiningTick(p));
    add('salvage:cutComplete', (p) => this._onSalvageCutComplete(p));
    add('salvage:completed', (p) => this._onSalvageCompleted(p));
    add('mining:yield', (p) => this._onMiningYield(p));
    // inf-storm-crossing: the hazard boundary answers on the hull — the sim already publishes
    // hazard:enter/exit with zone type and intensity; the picture finally reads them.
    add('hazard:enter', (p) => this._onHazardBoundary(p, true));
    add('hazard:exit', (p) => this._onHazardBoundary(p, false));
    // inf-gate-emergence: the far gate answers the crossing — the throat you were spat out
    // of rebounds. A sector enter without a jump clears any stale arm first (jump:arrive
    // arms after its own enterSector, so the arrival read always wins).
    add('sector:enter', () => this._resetGateEmergence());
    add('jump:arrive', (p) => this._onJumpArriveGateEmergence(p));
    add('asteroid:destroyed', (p) => this._onAsteroidShatter(p, false));
    add('environment:detonated', (p) => this._onEnvironmentDetonated(p));
    add('asteroid:chunked', (p) => this._onAsteroidShatter(p, true));
    // inf-brood-burst-read: a brood bomb's death blast finally reads. The engine has
    // carried the swarm:broodBurst receipt (pos, radius, familyId, strain) since the
    // burst families landed — the shove was always real — but no render path subscribed,
    // so a cyst's spore burst or a volatile pop went off invisibly. broodBurstRead owns
    // the plan; the sprites ride the normal admission and flash accessibility.
    add('swarm:broodBurst', (p) => this._onBroodBurst(p));
    // S6: every brood kill winks out — a ≤0.25 s pop on the instanced spark pool at the kill
    // receipt's own position, so the horde visibly thins under your fire.
    add('swarm:broodKills', (p) => this._onBroodKills(p));
    // inf-mayday-flare: a mayday starts here — the pod tearing clear of a killed crew reads
    // on the glass, not just in the speaker.
    add('survivorPod:ejected', (p) => this._onSurvivorPodEjected(p));
    add('weapons:vent', (p) => this._onWeaponVent(p));
    add('station:sideEvent', (p) => this._onStationSideEvent(p));
    add('station:broadcastTic', (p) => {
      const rec = broadcastDishBeatRecord(p);
      if (!rec) return;
      this._onStationSideEvent({
        kind: rec.profileId,
        eventId: `broadcast:${rec.stationId}:${rec.tic}`,
        stationId: rec.stationId,
        from: rec.pos,
        to: rec.pos,
      });
    });
    add('ship:thrust', (p) => this._onThrust(p));
    add('ship:boostStart', (p) => this._onBoost(p, true));
    add('ship:boostStop', (p) => this._onBoost(p, false));
    add('ship:dash', (p) => this._onDash(p));                      // Phase 3 dash impulse — violet afterburner burst
    add('cruise:charging', (p) => this._onCruiseCharging(p));
    add('cruise:engaged', (p) => this._onCruiseEngaged(p));
    add('cruise:dropped', (p) => this._onCruiseDropped(p));
    add('charge:detonated', (p) => this._onChargeDetonated(p));
    // The powers drawn with the VFX kit (vfx/kit/powerFx.js): light fronts, sparks, true edges.
    add('fields:deployed', (p) => this._ensurePowerFx()?.onFieldDeployed(p, this.state));
    add('massSeed:deployed', (p) => this._ensurePowerFx()?.pinFired(p));
    add('massSeed:stakeCast', (p) => this._ensurePowerFx()?.stakeCast(p, this.state));
    add('pilot:levelUp', (p) => this._ensurePowerFx()?.levelUp(p, this.state));
    add('pilot:nodeTaken', (p) => this._ensurePowerFx()?.nodeTaken(p, this.state));
    add('fields:plowLaunched', (p) => this._ensurePowerFx()?.plowLaunched(p, this.state));
    add('massSeed:staked', (p) => this._ensurePowerFx()?.staked(p, this.state));
    add('massSeed:stakeReleased', (p) => this._powerFx?.stakeReleased(p, this.state));
    add('massSeed:locking', (p) => this._ensurePowerFx()?.pinLanding(p, false));
    add('massSeed:locked', (p) => this._ensurePowerFx()?.pinLanding(p, true));
    for (const ev of ['massSeed:cleared', 'massSeed:collapsed', 'massSeed:destroyed']) add(ev, () => this._powerFx?.pinEnded());
    // Drift-bomb bay (design/ORDNANCE_BOMBS_SPEC.md): per-payload reads, never one generic ball.
    add('bombs:detonated', (p) => this._onBombDetonated(p));
    add('bombs:fieldEnded', (p) => this._onBombFieldEnded(p));
    add('bombs:destroyed', (p) => this._onBombDestroyed(p));
    // inf-fence-strike-read: the fence answers the throw on the glass — a strike's contact
    // scrape keyed to the throw's speed and custody, and a field-turned mine's claim beat.
    add('mines:struck', (p) => this._onMineStruck(p));
    add('mines:turned', (p) => this._onMineTurned(p));
    // inf-wreck-resolve-read: the first pulse that resolves a derelict lands at the hull —
    // a landing beat plus the quiet marker lamp that holds for the ping window.
    add('scan:wreckResolved', (p) => this._onWreckResolved(p));
    // inf-crush-read: the crush verdict reads at the anvil — the room's signature death.
    add('combat:crushed', (p) => this._onCrushed(p));
    // inf-ghost-resolve-read: the deception loop's two ends both read — the contact your
    // pulses harden snaps into a hull, and the one you failed to hold melts away.
    add('scanner:ghostRevealed', (p) => this._onGhostResolved(p));
    add('scanner:ghostEscaped', (p) => this._onGhostEscaped(p));
    // Hull-burst shockwave sweep: each body the sim front overtakes answers with one
    // small surface read — the wave becomes a sequence of responses, nearest first.
    add('combat:shockwavePass', (p) => this._onShockwavePass(p));
    add('combat:tumbled', (p) => this._onCombatTumbled(p), { presentation: true });
    add('massline:recovering', (p) => this._onTumbleRecovering(p), { presentation: true });
    add('massline:recovered', (p) => this._onTumbleRecovered(p), { presentation: true });
    add('ai:telegraph', (p) => this._onAiTelegraph(p), { committedPresentation: true });
    add('ai:doctrinePhase', (p) => this._onDoctrineTellPhase(p), { committedPresentation: true });
    add('ai:flee', (p) => this._onAiFlee(p));
    add('ai:formationBroken', (p) => this._onAiFormationBroken(p));
    add('presentation:cue', (p) => this._onDirectMiningPresentationCue(p));
    add('presentation:cue', (p) => this._onDirectTravelPresentationCue(p));
    add('presentation:cue', (p) => {
      if (p?.id === 'subsystem.disabled' || p?.id === 'subsystem.restored') this._emitCombatContact(p.id, p);
    });
    add('presentation:vfxCue', (p) => this._onPresentationCue(p));
    add('pickup:collected', (p) => this._onPickup(p));
    // Aerospace locomotion receipts, emitted render-side by shipMicroMotion (never sim).
    add('ship:rcsPulse', (p) => this._onShipRcsPulse(p));
    add('ship:deathPop', (p) => this._onShipDeathPop(p));
    add('ship:deathFlash', (p) => this._onShipDeathFlash(p));
  },

  // Spec2/02 §3 juice-stack trace: emit a presentation cue + audio cue for every
  // significant combat/AI/cruise moment so headless contract checks can count them.
  // Always emits the cue pair (even headless) so audio and downstream systems see the event.
  _emitJuiceCue(id, p, magnitude = 1) {
    const pos = this._posFrom(p, p && (p.targetId ?? p.entityId ?? p.sourceId ?? p.id));
    const reduced = this._isReduced();
    this.bus.emit('presentation:vfxCue', {
      id,
      lane: id.split('.')[0],
      pos: pos || (p && p.pos) || null,
      magnitude,
      flashReduced: reduced,
    });
    this.bus.emit('audio:cue', { id });
  },

  _isReduced() {
    const settings = this.state && this.state.settings;
    const v = settings && settings.video;
    const a = settings && settings.accessibility;
    // motionReduce lives under video; flashReduce is authored under accessibility (and may be
    // mirrored onto video by settings UI). Either flag must keep danger tells readable, not silent.
    return !!(
      (v && (v.motionReduce || v.flashReduce))
      || (a && a.flashReduce)
    );
  },

  // -------------------------------------------------------------------------
  // M2 frame-local membrane (spawn inputs are galactic-global; GPU state is local)
  // -------------------------------------------------------------------------
  _syncFrameMembrane() {
    if (!this._frameMembrane) return null;
    const rebase = this._frameMembrane.sync(this.state);
    if (rebase.changed) this.reprojectFrame(rebase.dx, rebase.dz);
    return rebase;
  },

  _toLocalXZ(x, z, out) {
    const target = out || this._spawnLocalXZ || { x: 0, z: 0 };
    if (!this._frameMembrane) {
      target.x = Number.isFinite(x) ? x : 0;
      target.z = Number.isFinite(z) ? z : 0;
      return target;
    }
    // Reuse target as the global input scratch (globalToFrame reads before writing).
    const gx = Number.isFinite(x) ? x : 0;
    const gz = Number.isFinite(z) ? z : 0;
    target.x = gx;
    target.z = gz;
    return this._frameMembrane.toLocal(target, target);
  },

  /**
   * Shift live local VFX anchors by origin rebase delta. Ribbon history shifts with the frame
   * (INF-047): the laid samples are still true, only re-expressed — wiping them would retract
   * a wake across a mere coordinate change. Aligns the internal membrane to the current world
   * origin so a later sync is a no-op (no double shift).
   */
  reprojectFrame(dx, dz) {
    const ox = Number.isFinite(dx) ? dx : 0;
    const oz = Number.isFinite(dz) ? dz : 0;
    if (ox !== 0 || oz !== 0) {
      if (this._gas) this._gas.reproject(ox, oz);
      if (this._explosionRupture) this._explosionRupture.reproject(ox, oz);
      this._ironKrakenDebris?.reproject(ox, oz);
      // GPU-aged records (lean effects): one shift uniform carries every live record.
      this._leanEffects?.reproject(ox, oz);
      // Particles
      if (this._px && this._pz && this._alive) {
        const n = this._cap || 0;
        for (let i = 0; i < n; i++) {
          if (!this._alive[i]) continue;
          this._px[i] += ox;
          this._pz[i] += oz;
        }
      }
      // Sprites
      if (this._spr) {
        for (let i = 0; i < this._spr.length; i++) {
          const st = this._spr[i];
          if (!st || !st.alive) continue;
          st.x += ox;
          st.z += oz;
        }
      }
      // Trail streaks
      if (this._ts) {
        for (let i = 0; i < this._ts.length; i++) {
          const st = this._ts[i];
          if (!st || !st.alive) continue;
          st.x += ox;
          st.z += oz;
        }
      }
      // Event lights
      if (this._lights) {
        for (const slot of this._lights) {
          if (!slot || !slot.obj) continue;
          slot.obj.position.x += ox;
          slot.obj.position.z += oz;
        }
      }
      // Endpoints live in uniforms now. Carry the short shutdown tail across a frame rebase too.
      const conduit = this._miningBeam?.shaderShared;
      if (conduit) {
        conduit.start.value.x += ox; conduit.start.value.z += oz;
        conduit.end.value.x += ox; conduit.end.value.z += oz;
      }
      // The two loaded-matter owners retain global anchors and local GPU descriptors.
      this._masslineReleaseArc?.matter?.reproject(ox, oz);
      this._apexFlare?.reproject(ox, oz);
      // A frame-origin jump is a discontinuity for a camera-prominent wake. Clear/reseed at the
      // current nozzle on the next update instead of risking one frame that joins two coordinate
      // spaces with a screen-crossing strip.
      if (this._ribbonTrails && this._ribbonTrails.size) {
        // INF-047: a frame-origin jump is a coordinate change, not a teleport — the laid
        // samples are still true, so re-express them in the new frame instead of wiping the
        // wake. Only trails without a shift path fall back to clear.
        for (const trail of this._ribbonTrails.values()) {
          if (!trail) continue;
          if (typeof trail.reproject === 'function') trail.reproject(ox, oz);
          else if (typeof trail.clear === 'function') trail.clear();
        }
      }
      if (this._weaponPresenter && typeof this._weaponPresenter.reproject === 'function') {
        this._weaponPresenter.reproject(ox, oz);
      }
      // The player's recorded wake is world-space history, so a frame rebase has to carry it or the
      // ship flies out of its own contrail and the whole wake pops out for a second and a bit.
      // Unlike the NPC ribbons above it is not cleared: the samples are still true, they just need
      // re-expressing in the new frame. Optional-called so an older plasmaStream is a no-op.
      this._energy?.plasmaStream?.reproject?.(ox, oz);
      this._arcadeStructural?.reproject(dx, dz);
      this._fieldGeom?.reproject(ox, oz);
      this._powerFx?.reproject(ox, oz);
      this._actionVfx?.reproject(ox, oz);
      this._stationOperationVfx?.reproject(ox, oz);
      this._bombDetonationVfx?.reproject(ox, oz);
      this._statusMatterVfx?.reproject(ox, oz);
      this._combatContactVfx?.reproject(ox, oz);
      this._selectionSigil?.reproject(ox, oz);
    }
    // Prevent double-reproject when both renderer prepareFrame and vfx.update observe the same seq.
    if (this._frameMembrane) this._frameMembrane.reset(this.state);
  },

  // -------------------------------------------------------------------------
  // Particle / sprite allocation
  // -------------------------------------------------------------------------
  _lowestPriorityParticleSlot() {
    if (this._liveCount <= 0) return -1;
    // Build only on the first saturation. Ordinary unsaturated effects keep their O(1)
    // free-stack path; once saturated, subsequent bursts never repeat a full-pool scan.
    if (!this._particlePriorityIndex) {
      this._particlePriorityIndex = createParticlePriorityIndex(this._cap,
        this._particleAdmissionPriority, this._particleAdmissionSerial, this._activeParticlePos);
      for (let cursor = 0; cursor < this._liveCount; cursor++) {
        this._particlePriorityIndex.add(this._activeParticles[cursor]);
      }
    }
    return this._particlePriorityIndex.peek();
  },

  /**
   * VFX-02 — how much of a smoke body's authored opacity may be drawn at (x, z).
   *
   * A kill's lingering smoke used to be free to grow over anything. Three.js cannot sort the
   * instances inside one transparent batch, so a billow parked over a boss or over the player's own
   * hull is drawn either in front of it (hiding the fight) or behind it (a grey halo leaking around
   * the silhouette). Both read as "the game is covering what I am shooting at".
   *
   * The answer is a proximity cap, not a deletion: a smoke body still draws at full authored
   * opacity in open space, and fades to SMOKE_NEAR_BODY_MIN_OPACITY as its radius closes on a
   * protected hull. It is measured in world units against the hull's own drawn radius, so it holds
   * at any zoom or aspect. Nothing here writes simulation state; it only scales an alpha.
   */
  /**
   * The hulls a smoke body may never bury, rebuilt once per smoke publish (the writer clears
   * `_smokeProtectedFrame` at the top of each pass). Once per pass, not once per billow: smoke
   * instances are few and the entity list can be long, so a per-billow scan would be the expensive
   * way to answer a question whose answer cannot change inside one frame. Rebuilding per pass also
   * keeps a hull that dies mid-fight honest on the very next frame.
   */
  _smokeProtectedHulls() {
    if (this._smokeProtectedFrame === true) return this._smokeProtectedList;
    const state = this.state;
    const list = [];
    const player = smokeProtectedHull(state, state && state.playerId);
    if (player) list.push(player);
    const entities = state && state.entityList;
    if (Array.isArray(entities)) {
      for (let i = 0; i < entities.length; i++) {
        const e = entities[i];
        if (!e || e.alive === false || e.id === state.playerId) continue;
        const data = e.data;
        if (!data || data.boss == null) continue;
        list.push(e);
      }
    }
    this._smokeProtectedFrame = true;
    this._smokeProtectedList = list;
    return list;
  },

  _smokeOpacityCapNear(x, z, scale) {
    const hulls = this._smokeProtectedHulls();
    if (!hulls.length) return 1;
    const radius = Math.max(0.5, Number(scale) || 0);
    let cap = 1;
    for (let i = 0; i < hulls.length; i++) {
      const hull = hulls[i];
      const bodyRadius = Math.max(2, Number(hull.radius) || 2);
      const distance = Math.hypot((hull.pos.x || 0) - x, (hull.pos.z || 0) - z);
      // Overlap begins when the billow's own disc reaches the hull's disc.
      const overlap = distance - (radius * 0.5 + bodyRadius);
      const t = Math.max(0, Math.min(1, overlap / Math.max(8, bodyRadius * 2.4)));
      const allowed = SMOKE_NEAR_BODY_MIN_OPACITY + (1 - SMOKE_NEAR_BODY_MIN_OPACITY) * t;
      if (allowed < cap) cap = allowed;
    }
    return cap;
  },

  _lowestPrioritySpriteSlot() {
    if (!(this._liveSpriteCount > 0)) return -1;
    const active = this._activeSprites;
    let lowest = active[0];
    for (let cursor = 1; cursor < this._liveSpriteCount; cursor++) {
      const candidate = active[cursor];
      const a = this._spr[candidate];
      const b = this._spr[lowest];
      if (a.admissionPriority < b.admissionPriority
        || (a.admissionPriority === b.admissionPriority
          && a.admissionSerial < b.admissionSerial)) lowest = candidate;
    }
    return lowest;
  },

  _spawnParticle(
    x, z, vx, vz, life, size0, size1, c0, c1, drag, y, vy, trailAxis, trailStretch,
    admissionPriority,
  ) {
    if (getLoadSession(this.state?.render)?.holds.vfxFrozen === true) return null;
    if (!this._scene) return;
    if (this._leanEffects) {
      return this._spawnLeanParticle(
        x, z, vx, vz, life, size0, size1, c0, c1, drag, y, vy, trailAxis, trailStretch,
        admissionPriority,
      );
    }
    assertDynamicBufferOwnerWritable(this._particleDynamicBufferOwner);
    const cap = this._cap;
    const priority = normalizeVfxAdmissionPriority(
      admissionPriority,
      this._spawnAdmissionPriority,
    );
    // Prefer the O(1) free stack; saturation consults the retained priority index.
    let i;
    if (this._freeParticleCount > 0) i = this._freeParticles[--this._freeParticleCount];
    else {
      i = this._lowestPriorityParticleSlot();
      if (i < 0 || priority < this._particleAdmissionPriority[i]) return null;
      this._retireParticle(i);
      i = this._freeParticles[--this._freeParticleCount];
    }
    this._head = (i + 1) % cap;
    this._particleAdmissionPriority[i] = priority;
    this._particleAdmissionSerial[i] = this._admissionSerial++;
    if (!this._alive[i]) this._activateParticle(i);

    // Galactic-global spawn → frame-local GPU pose (Helios origin-zero is identity).
    const local = this._toLocalXZ(x, z, this._spawnLocalXZ);
    this._px[i] = local.x; this._py[i] = y || 0; this._pz[i] = local.z;
    this._vx[i] = vx; this._vy[i] = vy || 0; this._vz[i] = vz;
    this._age[i] = 0; this._life[i] = life; this._drag[i] = drag;
    this._size0[i] = size0; this._size1[i] = size1;
    this._cr0[i] = c0.r; this._cg0[i] = c0.g; this._cb0[i] = c0.b;
    this._cr1[i] = c1.r; this._cg1[i] = c1.g; this._cb1[i] = c1.b;
    // Shard presentation: heading defaults to the launch axis and length to a speed-scaled
    // multiple of the shard width, so every spark renders as a motion-oriented streak even when a
    // spawn site authors no trail channels (drag decelerates without turning, so it stays true).
    const spawnSpeed = Math.hypot(vx, vz);
    this._particleTrailAxis[i] = Number.isFinite(trailAxis) ? trailAxis
      : (spawnSpeed > 1e-4 ? Math.atan2(vz, vx) : 0);
    this._particleTrailStretch[i] = Number.isFinite(trailStretch) ? trailStretch
      : (size0 || 1) * (1.6 + Math.min(spawnSpeed * 0.045, 3.2));
    const packedIndex = this._activeParticlePos[i];
    if (packedIndex >= 0 && this._pPackedParticleSlots) {
      this._pPackedParticleSlots[packedIndex] = -1;
    }
    this._alive[i] = 1;
    if (this._tier1Spawn) this._tier1Spawn.countVfxEmissions(1, 'particle');
    return i;
  },

  // -------------------------------------------------------------------------
  // Lean effects (Track E, SF_RENDER_PATH): the GPU-aged pool. Spawn helpers keep their legacy
  // contracts (counts, colours, sizes, lifetimes, admission priority, frame-local coordinates);
  // the records then age in the vertex stage, so no per-particle CPU work runs after spawn.
  // -------------------------------------------------------------------------
  _initLeanEffects(scene, cap) {
    this._leanEffects?.dispose();
    this._leanEffects = null;
    if (!effectsLeanEnabled() || !scene) return null;
    // Smoke puffs move only when the authored smoke sheet is resident; the volume-smoke fallback
    // (flipbooks off) keeps its CPU depth-sorted path.
    const smokeSheet = flipbookSheetTexture(this._spriteBatches, 'smoke');
    const fireSheet = flipbookSheetTexture(this._spriteBatches, 'fire');
    if (!this._fragmentAtlas) this._fragmentAtlas = createFragmentAtlas();
    this._leanEffects = createGpuParticlePool(scene, {
      shardCapacity: cap,
      streakCapacity: TRAIL_STREAK_CAP,
      puffCapacity: smokeSheet ? SPRITE_CAP : 0,
      smokeSheet,
      fireSheet,
      chipCapacities: { 'chip-metal': 256, 'chip-stone': 256, 'chip-ice': 128, 'chip-cargo': 128 },
      moteCapacity: 512,
      flashCapacity: 192,
      shockfrontCapacity: 64,
      combustionCapacity: fireSheet ? SPRITE_CAP : 0,
      fragmentAtlas: this._fragmentAtlas,
    });
    setSharedGpuParticlePool(this._leanEffects);
    if (!this._leanReceipt) this._leanReceipt = { lean: true, slot: -1, life: 0, size0: 0, size1: 0, op0: 0 };
    return this._leanEffects;
  },

  // Solid fragment debris on the lean pool's chip families — the migration of the quarks
  // collisionSpall / miningEjecta / iceSpall families (F4-VFX). Parameters mirror the authored
  // quarks twins: counts, lifetimes, speeds, sizes, cone/sphere shapes and heat ramps; the 3-stop
  // colour ramps ride their endpoints (hot birth to cold retirement) on the pool's two-endpoint
  // track. All per-particle variation is hash(seed, j) inside the pool burst.
  // The impacts lane's solid-matter layer on the pool (F4-VFX migration of quarks
  // emitFromImpact): the same admission, severity/tangent budget, family routing and
  // outward-normal-or-symmetric-pair grammar; the matter itself is hash-seeded chip bursts.
  _leanImpactDebris() {
    if (!this._leanEffects) return null;
    if (!this._leanImpactDebrisAdapter) {
      const self = this;
      this._leanImpactDebrisAdapter = {
        emitFromImpact: (rec) => self._emitLeanImpactDebris(rec),
      };
    }
    return this._leanImpactDebrisAdapter;
  },

  _emitLeanImpactDebris(rec) {
    const pool = this._leanEffects;
    if (!pool || !rec) return 0;
    const family = resolveFragmentFamily(rec.materialId);
    if (!family) return 0; // shield, energy, unknown: this lane stays silent
    const severity = Math.min(1, Math.max(0, Number(rec.severity) || 0));
    if (!(severity > 0)) return 0;
    const x = Number(rec.x) || 0;
    const y = Number(rec.y) || 0;
    const z = Number(rec.z) || 0;
    const tangent = Math.min(1, Math.max(0, impactTangentFraction(rec)));
    const budget = Math.max(1, Math.round((1 + severity * 7) * (1 - tangent * 0.45)));
    // Authored family parameters, verbatim from the quarks systems they replace.
    const params = family === FRAGMENT_FAMILY.METAL
      ? { id: 'chip-metal', speedMin: 10, speedMax: 32, lifeMin: 0.55, lifeMax: 1.1, size0: 1.6, hot: [1.35, 1.0, 0.72], cold: [0.52, 0.55, 0.6] }
      : family === FRAGMENT_FAMILY.ICE
        ? { id: 'chip-ice', speedMin: 10, speedMax: 26, lifeMin: 1.0, lifeMax: 2.1, size0: 1.1, hot: [1.05, 1.1, 1.18], cold: [0.5, 0.58, 0.68] }
        : family === FRAGMENT_FAMILY.CARGO
          ? { id: 'chip-cargo', speedMin: 8, speedMax: 26, lifeMin: 0.65, lifeMax: 1.4, size0: 1.3, hot: [1.12, 1.02, 0.9], cold: [0.5, 0.49, 0.47] }
          : { id: 'chip-stone', speedMin: 9, speedMax: 24, lifeMin: 1.1, lifeMax: 2.3, size0: 1.2, hot: [1.15, 1.1, 1.02], cold: [0.45, 0.43, 0.4] };
    const seed = (Number(rec.serial) || 0) * 0.613 + x * 0.071 + z * 0.113;
    const burst = (bx, by, bz, count) => pool.spawnChipBurst(params.id, x, y, z, bx, by, bz, {
      count, coneAngle: 0.85, speedMin: params.speedMin, speedMax: params.speedMax,
      lifeMin: params.lifeMin, lifeMax: params.lifeMax, size0: params.size0, size1: 0.3,
      sizeSpread: 0.9, hot: params.hot, cold: params.cold, seed,
    });
    _leanImpactNormal.x = 0; _leanImpactNormal.y = 0; _leanImpactNormal.z = 0;
    const outward = impactOutwardNormal(rec, _leanImpactNormal);
    if (outward) return burst(outward.x, outward.y, outward.z, budget);
    const ax = Number(rec.nx) || 0;
    const ay = Number(rec.ny) || 0;
    const az = Number(rec.nz) || 0;
    const half = Math.max(1, Math.round(budget * 0.5));
    return burst(ax, ay, az, half) + burst(-ax, -ay, -az, budget - half);
  },

  _spallLeanDebris(kind, x, y, z, dx, dy, dz, count, materialHint) {
    const pool = this._leanEffects;
    if (!pool || !(count > 0)) return 0;
    const ice = resolveFragmentFamily(materialHint) === FRAGMENT_FAMILY.ICE;
    const family = ice ? 'chip-ice' : 'chip-stone';
    const serial = this._admissionSerial++;
    if (kind === 'mining') {
      return pool.spawnChipBurst(family, x, y, z, dx, dy, dz, {
        count, coneAngle: 0.8, speedMin: 8, speedMax: 24, lifeMin: 0.4, lifeMax: 0.85,
        size0: 1.05, size1: 0.2, sizeSpread: 0.52,
        hot: [1.08, 1.0, 0.9], cold: [0.52, 0.5, 0.48],
        seed: serial, priority: this._spawnAdmissionPriority,
      });
    }
    return pool.spawnChipBurst(family, x, y, z, dx, dy, dz, {
      count, coneAngle: Math.PI, speedMin: 9, speedMax: 24, lifeMin: 1.1, lifeMax: 2.3,
      size0: 2.5, size1: 0.3, sizeSpread: 0.52,
      hot: ice ? [1.0, 1.04, 1.1] : [1.15, 1.1, 1.02],
      cold: ice ? [0.5, 0.55, 0.65] : [0.45, 0.43, 0.4],
      seed: serial, priority: this._spawnAdmissionPriority,
    });
  },

  _leanSpawnReceipt(slot, life, size0, size1, op0) {
    const receipt = this._leanReceipt
      || (this._leanReceipt = { lean: true, slot: -1, life: 0, size0: 0, size1: 0, op0: 0 });
    receipt.slot = slot;
    receipt.life = life;
    receipt.size0 = size0;
    receipt.size1 = size1;
    receipt.op0 = op0;
    return receipt;
  },

  _spawnLeanParticle(
    x, z, vx, vz, life, size0, size1, c0, c1, drag, y, vy, trailAxis, trailStretch,
    admissionPriority,
  ) {
    const priority = normalizeVfxAdmissionPriority(admissionPriority, this._spawnAdmissionPriority);
    const local = this._toLocalXZ(x, z, this._spawnLocalXZ);
    const serial = this._admissionSerial++;
    let seed = (serial * 0.618033988749895) % 1;
    if (seed < 0) seed += 1;
    const spawnSpeed = Math.hypot(vx, vz);
    const axis = Number.isFinite(trailAxis) ? trailAxis
      : (spawnSpeed > 1e-4 ? Math.atan2(vz, vx) : 0);
    const stretch = Number.isFinite(trailStretch) ? trailStretch
      : (size0 || 1) * (1.6 + Math.min(spawnSpeed * 0.045, 3.2));
    const slot = this._leanEffects.spawnShard(
      local.x, y || 0, local.z, vx, vy || 0, vz, life, size0, size1,
      c0.r, c0.g, c0.b, c1.r, c1.g, c1.b, drag, axis, stretch, seed, priority,
    );
    if (slot < 0) return null;
    if (this._tier1Spawn) this._tier1Spawn.countVfxEmissions(1, 'particle');
    return slot;
  },

  // F4-VFX: the flash core rides the pool's flash family — the same accessibility-clamped
  // parameters, the ramp endpoints equal at birth and death exactly as the legacy single
  // colour (the family still interpolates, so callers may pass HDR values later).
  _spawnLeanFlash(x, y, z, life, size0, size1, op0, op1, color, admissionPriority) {
    const priority = normalizeVfxAdmissionPriority(admissionPriority, this._spawnAdmissionPriority);
    const local = this._toLocalXZ(x, z, this._spawnLocalXZ);
    const serial = this._admissionSerial++;
    const seed = (serial * 0.618033988749895) % 1;
    this._ctmp.set(color);
    const slot = this._leanEffects.spawnFlash(
      local.x, y || 0, local.z, life, size0, size1,
      this._ctmp.r, this._ctmp.g, this._ctmp.b, op0,
      this._ctmp.r, this._ctmp.g, this._ctmp.b, op1, seed, priority,
    );
    if (slot < 0) return null;
    if (this._tier1Spawn) this._tier1Spawn.countVfxEmissions(1, 'sprite');
    return this._leanSpawnReceipt(slot, life, size0, size1, op0);
  },

  _spawnLeanCombustion(x, y, z, life, size0, size1, op0, color, vx, vz, roll, admissionPriority) {
    const priority = normalizeVfxAdmissionPriority(admissionPriority, this._spawnAdmissionPriority);
    const local = this._toLocalXZ(x, z, this._spawnLocalXZ);
    const serial = this._admissionSerial++;
    const seed = (serial * 0.618033988749895) % 1;
    const spin = Number.isFinite(roll) ? roll : Math.random() * Math.PI * 2;
    this._ctmp.set(color);
    const slot = this._leanEffects.spawnCombustion(
      local.x, y || 0, local.z, vx || 0, vz || 0, life, size0, size1, op0,
      this._ctmp.r, this._ctmp.g, this._ctmp.b, spin, seed, priority,
    );
    if (slot < 0) return null;
    if (this._tier1Spawn) this._tier1Spawn.countVfxEmissions(1, 'sprite');
    return this._leanSpawnReceipt(slot, life, size0, size1, op0);
  },

  _spawnLeanPuff(x, y, z, life, size0, size1, op0, op1, color, vx, vz, aspect, roll, admissionPriority) {
    const priority = normalizeVfxAdmissionPriority(admissionPriority, this._spawnAdmissionPriority);
    const local = this._toLocalXZ(x, z, this._spawnLocalXZ);
    const serial = this._admissionSerial++;
    const seed = (serial * 0.618033988749895) % 1;
    const spin = Number.isFinite(roll) ? roll : Math.random() * Math.PI * 2;
    this._ctmp.set(color);
    const slot = this._leanEffects.spawnPuff(
      local.x, y || 0, local.z, vx || 0, vz || 0, life, size0, size1, op0, op1,
      this._ctmp.r, this._ctmp.g, this._ctmp.b, spin, seed,
      Math.max(0.35, Math.min(3.5, Number(aspect) || 1)), priority,
    );
    if (slot < 0) return null;
    if (this._tier1Spawn) this._tier1Spawn.countVfxEmissions(1, 'sprite');
    return this._leanSpawnReceipt(slot, life, size0, size1, op0);
  },

  _spawnLeanStreak(x, y, z, life, width, length, op0, color, vx, vz, axisX, axisZ, admissionPriority) {
    const priority = normalizeVfxAdmissionPriority(admissionPriority, this._spawnAdmissionPriority);
    const w = Math.max(0.04, width);
    const len = Math.max(0.5, length);
    const baseSize = w / 0.42;
    const local = this._toLocalXZ(x, z, this._spawnLocalXZ);
    const svx = vx || 0;
    const svz = vz || 0;
    let ax = Number.isFinite(axisX) ? axisX : svx;
    let az = Number.isFinite(axisZ) ? axisZ : svz;
    if (Math.hypot(ax, az) < 1e-6) { ax = 1; az = 0; }
    this._trailStreakColor.set(color);
    // The legacy instance writer placed an unset height at 0.4 (updateTrailStreakInstance).
    const slot = this._leanEffects.spawnStreak(
      local.x, (y || 0) || 0.4, local.z, svx, svz, life, baseSize, len / baseSize, Math.atan2(az, ax),
      this._trailStreakColor.r, this._trailStreakColor.g, this._trailStreakColor.b, op0, priority,
    );
    if (slot < 0) return null;
    // Legacy streaks were published the moment they spawned; keep that first-frame read.
    this._leanEffects.setTrailUniforms(this._t || 0, ((this._t || 0) * 0.35) % 1);
    this._leanEffects.commitFamily('streak');
    return this._leanSpawnReceipt(slot, life, baseSize, baseSize, op0);
  },

  _commitLeanEffects(budgetActive, spriteChargeFresh = false) {
    const pool = this._leanEffects;
    if (!pool) return;
    pool.setTrailUniforms(this._t || 0, ((this._t || 0) * 0.35) % 1);
    if (pool.hasPuffFamily()) {
      const puffsLive = pool.families.puff.highWater > 0;
      if (puffsLive) {
        // VFX-02 protected-hull census, fresh for this frame (the sprite pass rebuilds its own).
        this._smokeProtectedFrame = false;
        pool.setSmokeProtection(this._smokeProtectedHulls(),
          budgetActive ? VFX_BUDGET.spriteMaxSmokeScale : Infinity);
        this._smokeProtectedFrame = false;
      }
      if (budgetActive && puffsLive) {
        // Integrated-GPU budget: the sprite bucket cap and the shared overdraw area limit which
        // puffs DRAW this frame (smoke is charged last, after flashes, rings and combustion, as
        // the legacy smoke pass was); every puff stays alive for its full life.
        const batches = this._spriteBatches;
        const budget = this._leanPuffBudget || (this._leanPuffBudget = {
          cam: { x: 0, y: 0, z: 0, k: 0 }, cap: 0, maxArea: 0, maxSmokeScale: 0, index: 0, area: 0,
        });
        const cam0 = this.state && this.state.render && this.state.render.camera;
        if (cam0 && cam0.position && Number.isFinite(cam0.fov)) {
          budget.cam.x = cam0.position.x;
          budget.cam.y = cam0.position.y;
          budget.cam.z = cam0.position.z;
          budget.cam.k = 1 / (2 * Math.tan(cam0.fov * Math.PI / 360));
        } else {
          budget.cam.x = 0; budget.cam.y = 0; budget.cam.z = 0; budget.cam.k = 0;
        }
        budget.cap = VFX_BUDGET.spriteBucketCaps.flipSmoke;
        budget.maxArea = VFX_BUDGET.spriteMaxOverdrawArea;
        budget.maxSmokeScale = VFX_BUDGET.spriteMaxSmokeScale;
        const fresh = spriteChargeFresh && batches;
        budget.area = fresh ? batches.overdrawArea || 0 : 0;
        budget.index = fresh && batches.flip && batches.flip.smoke ? batches.flip.smoke.writeCount || 0 : 0;
        const charged = pool.applyPuffDrawBudget(budget);
        if (batches) {
          batches.overdrawArea = charged.area;
          batches.budgetDropped = (fresh ? batches.budgetDropped || 0 : 0) + charged.hidden;
        }
      } else {
        pool.applyPuffDrawBudget(null);
      }
    }
    pool.commit();
  },

  _spawnSprite(
    kind, x, y, z, life, size0, size1, op0, op1, color, vx, vz, aspect = 1, roll = null,
    admissionPriority,
  ) {
    if (getLoadSession(this.state?.render)?.holds.vfxFrozen === true) return null;
    if (!this._scene) return null;
    // Status-attached marks arrive pre-scaled by their own accessibility plan and life-clipped to
    // the owning status; a second pass here would double-dim them and clamp short-lived marks'
    // life UP past the status owner (flashMinLife), so they spawn with the bypass raised.
    if ((kind === SPR_FLASH || kind === SPR_COMBUSTION) && !this._spawnFlashAccessibilityBypass) {
      // A reduced harness may construct this owner without init(); keep the first flash
      // from dereferencing a missing pooled scratch.
      const authored = this._flashAccessibilityScratch
        || (this._flashAccessibilityScratch = { life: 0, size0: 0, size1: 0, opacity0: 0, opacity1: 0 });
      authored.life = life;
      authored.size0 = size0;
      authored.size1 = size1;
      authored.opacity0 = op0;
      authored.opacity1 = op1;
      applyFlashAccessibility(
        authored,
        resolveVfxAccessibilityProfile(this.state && this.state.settings),
        authored,
      );
      life = authored.life;
      size0 = authored.size0;
      size1 = authored.size1;
      op0 = authored.opacity0;
      op1 = authored.opacity1;
    }
    if (kind === SPR_FLASH && !this._spawnFlashAccessibilityBypass) {
      // Global law: a flash never covers more than FLASH_SCREEN_FRACTION_CAP of the screen and
      // never outlives FLASH_LIFE_CAP_S — the AUDIT full-screen bomb beat cannot return.
      const zoom = this.state && this.state.camera && this.state.camera.liveZoom;
      const authored = this._flashAccessibilityScratch
        || (this._flashAccessibilityScratch = { life: 0, size0: 0, size1: 0, opacity0: 0, opacity1: 0 });
      authored.life = life;
      authored.size0 = size0;
      authored.size1 = size1;
      clampFlashToScreenCap(authored, zoom);
      life = authored.life;
      size0 = authored.size0;
      size1 = authored.size1;
    }
    if (kind === SPR_PUFF && this._leanEffects && this._leanEffects.hasPuffFamily()) {
      return this._spawnLeanPuff(x, y, z, life, size0, size1, op0, op1, color, vx, vz, aspect, roll,
        admissionPriority);
    }
    if (kind === SPR_FLASH && this._leanEffects && this._leanEffects.hasFlashFamily && this._leanEffects.hasFlashFamily()) {
      return this._spawnLeanFlash(x, y, z, life, size0, size1, op0, op1, color, admissionPriority);
    }
    if (kind === SPR_COMBUSTION && this._leanEffects && this._leanEffects.hasCombustionFamily && this._leanEffects.hasCombustionFamily()) {
      return this._spawnLeanCombustion(x, y, z, life, size0, size1, op0, color, vx, vz, roll,
        admissionPriority);
    }
    const priority = normalizeVfxAdmissionPriority(
      admissionPriority,
      this._spawnAdmissionPriority,
    );
    const n = SPRITE_CAP;
    let i;
    if (this._freeSpriteCount > 0) i = this._freeSprites[--this._freeSpriteCount];
    else {
      i = this._lowestPrioritySpriteSlot();
      if (i < 0 || priority < this._spr[i].admissionPriority) return null;
      this._retireSprite(i);
      i = this._freeSprites[--this._freeSpriteCount];
    }
    this._sHead = (i + 1) % n;

    const local = this._toLocalXZ(x, z, this._spawnLocalXZ);
    const st = this._spr[i];
    const wasAlive = st.alive;
    st.alive = true; st.kind = kind; st.age = 0; st.life = life;
    st.ceresJobActionOwner = false;
    st.admissionPriority = priority;
    st.admissionSerial = this._admissionSerial++;
    st.size0 = size0; st.size1 = size1; st.op0 = op0; st.op1 = op1;
    st.x = local.x; st.y = y || 0; st.z = local.z; st.vx = vx || 0; st.vz = vz || 0;
    st.roll = Number.isFinite(roll) ? roll : Math.random() * Math.PI * 2;
    // Preserve an explicit force direction. Isotropic calls retain a stable per-event heading;
    // neither camera motion nor changing alpha rotates an existing event.
    st.axis = Number.isFinite(roll) ? roll
      : (Math.hypot(st.vx, st.vz) > 1e-6 ? Math.atan2(st.vz, st.vx) : st.roll);
    st.seed = (st.admissionSerial * 0.618033988749895) % 1;
    st.aspect = Math.max(0.35, Math.min(3.5, Number(aspect) || 1));

    if (!wasAlive) this._activateSprite(i);
    this._ctmp.set(color);
    st.r = this._ctmp.r;
    st.g = this._ctmp.g;
    st.b = this._ctmp.b;
    if (this._tier1Spawn) this._tier1Spawn.countVfxEmissions(1, 'sprite');
    return st;
  },

  _lowestPriorityTrailStreakSlot() {
    if (this._liveTrailStreakCount <= 0) return -1;
    const active = this._activeTrailStreaks;
    let weakest = active[0];
    for (let cursor = 1; cursor < this._liveTrailStreakCount; cursor++) {
      const candidateIndex = active[cursor];
      const candidate = this._ts[candidateIndex];
      const resident = this._ts[weakest];
      if (candidate.admissionPriority < resident.admissionPriority
        || (candidate.admissionPriority === resident.admissionPriority
          && candidate.admissionSerial < resident.admissionSerial)) weakest = candidateIndex;
    }
    return weakest;
  },

  _claimTrailStreak(admissionPriority) {
    const priority = normalizeVfxAdmissionPriority(
      admissionPriority,
      this._spawnAdmissionPriority,
    );
    let index;
    if (this._freeTrailStreakCount > 0) {
      index = this._freeTrailStreaks[--this._freeTrailStreakCount];
    } else {
      index = this._lowestPriorityTrailStreakSlot();
      if (index < 0 || priority < this._ts[index].admissionPriority) return -1;
    }
    this._tsHead = (index + 1) % TRAIL_STREAK_CAP;
    const slot = this._ts[index];
    slot.admissionPriority = priority;
    slot.admissionSerial = this._admissionSerial++;
    return index;
  },

  _spawnTrailStreak(x, y, z, life, size0, size1, op0, color, vx, vz, admissionPriority) {
    if (getLoadSession(this.state?.render)?.holds.vfxFrozen === true) return null;
    if (!richEngineTrailsEnabled(this.state && this.state.settings && this.state.settings.video)) return null;
    if (!this._scene || !this._trailStreakPool) return null;
    if (this._leanEffects) {
      const receipt = this._spawnLeanStreak(x, y, z, life, size0, size1, op0, color, vx, vz,
        null, null, admissionPriority);
      if (receipt && this._tier1Spawn) this._tier1Spawn.countVfxEmissions(1, 'trail-streak');
      return receipt;
    }
    const i = this._claimTrailStreak(admissionPriority);
    if (i < 0) return null;
    const st = this._ts[i];
    const wasAlive = st.alive;
    const width = Math.max(0.04, size0);
    const length = Math.max(0.5, size1);
    const baseSize = width / 0.42;
    const local = this._toLocalXZ(x, z, this._spawnLocalXZ);
    st.alive = true;
    st.ceresJobActionOwner = false;
    st.age = 0;
    st.life = life;
    st.size0 = baseSize;
    st.size1 = baseSize;
    st.op0 = op0;
    st.x = local.x;
    st.y = y || 0;
    st.z = local.z;
    st.vx = vx || 0;
    st.vz = vz || 0;
    st.ax = st.vx;
    st.az = st.vz;
    if (Math.hypot(st.ax, st.az) < 1e-6) { st.ax = 1; st.az = 0; }
    st.stretch = length / baseSize;
    this._trailStreakColor.set(color);
    st.r = this._trailStreakColor.r;
    st.g = this._trailStreakColor.g;
    st.b = this._trailStreakColor.b;
    if (!wasAlive) this._activateTrailStreak(i);
    this._writeTrailStreakInstance(i, this._activeTrailStreakPos[i], baseSize, op0);
    this._commitTrailStreakInstances();
    if (this._tier1Spawn) this._tier1Spawn.countVfxEmissions(1, 'trail-streak');
    return st;
  },

  // Projectile rail wisps — thin constant-width streak; not gated on engineTrails setting.
  _spawnProjectileTrailStreak(
    x, y, z, life, width, length, op0, color, vx, vz, axisX = null, axisZ = null,
    admissionPriority,
  ) {
    if (getLoadSession(this.state?.render)?.holds.vfxFrozen === true) return null;
    if (!this._scene || !this._trailStreakPool) return null;
    if (this._leanEffects) {
      return this._spawnLeanStreak(x, y, z, life, width, length, op0, color, vx, vz,
        axisX, axisZ, admissionPriority);
    }
    const i = this._claimTrailStreak(admissionPriority);
    if (i < 0) return null;
    const st = this._ts[i];
    const wasAlive = st.alive;
    const w = Math.max(0.04, width);
    const len = Math.max(0.5, length);
    const baseSize = w / 0.42;
    const local = this._toLocalXZ(x, z, this._spawnLocalXZ);
    st.alive = true;
    st.ceresJobActionOwner = false;
    st.age = 0;
    st.life = life;
    st.size0 = baseSize;
    st.size1 = baseSize;
    st.op0 = op0;
    st.x = local.x;
    st.y = y || 0;
    st.z = local.z;
    st.vx = vx || 0;
    st.vz = vz || 0;
    st.ax = Number.isFinite(axisX) ? axisX : st.vx;
    st.az = Number.isFinite(axisZ) ? axisZ : st.vz;
    if (Math.hypot(st.ax, st.az) < 1e-6) { st.ax = 1; st.az = 0; }
    st.stretch = len / baseSize;
    this._trailStreakColor.set(color);
    st.r = this._trailStreakColor.r;
    st.g = this._trailStreakColor.g;
    st.b = this._trailStreakColor.b;
    if (!wasAlive) this._activateTrailStreak(i);
    this._writeTrailStreakInstance(i, this._activeTrailStreakPos[i], baseSize, op0);
    this._commitTrailStreakInstances();
    return st;
  },

  _activateTrailStreak(i) {
    this._activeTrailStreakPos[i] = this._liveTrailStreakCount;
    this._activeTrailStreaks[this._liveTrailStreakCount++] = i;
  },

  _retireTrailStreak(i) {
    const st = this._ts[i];
    if (!st || !st.alive) return;
    st.alive = false;
    st.ceresJobActionOwner = false;
    st.admissionPriority = DEFAULT_VFX_ADMISSION_PRIORITY;
    st.admissionSerial = -1;
    const pos = this._activeTrailStreakPos[i];
    if (pos >= 0) {
      const lastPos = --this._liveTrailStreakCount;
      const moved = this._activeTrailStreaks[lastPos];
      if (pos !== lastPos) {
        this._activeTrailStreaks[pos] = moved;
        this._activeTrailStreakPos[moved] = pos;
      }
      this._activeTrailStreakPos[i] = -1;
    }
    this._freeTrailStreaks[this._freeTrailStreakCount++] = i;
  },

  _clearTrailStreaks() {
    this._leanEffects?.clear(['streak']);
    if (!this._ts || !this._activeTrailStreaks) return false;
    while (this._liveTrailStreakCount > 0) {
      this._retireTrailStreak(this._activeTrailStreaks[this._liveTrailStreakCount - 1]);
    }
    this._tsHead = 0;
    if (this._trailStreakPool) this._commitTrailStreakInstances();
    return true;
  },

  _clearWorldTransientMatter() {
    this._clearSeekerTells();
    // A new world can reuse the same scene-local coordinates while the sim is paused. Retire
    // the CPU residents and publish empty draws immediately; waiting for their ordinary lifetime
    // would show the previous world's sparks, smoke and debris over the new scene.
    if (this._activeParticles) {
      while (this._liveCount > 0) {
        this._retireParticle(this._activeParticles[this._liveCount - 1]);
      }
      this._head = 0;
      this._particlesPublishedIdle = false;
      this._integrateParticles(0);
    }
    if (this._activeSprites) {
      while (this._liveSpriteCount > 0) {
        this._retireSprite(this._activeSprites[this._liveSpriteCount - 1]);
      }
      this._sHead = 0;
      this._spritesPublishedIdle = false;
      this._integrateSprites(0);
    }
    this._leanEffects?.clear();
    this._gas?.clear();
    this._gasAblationAt?.clear();
    this._gasQuietEmpty = true;
    this._weaponPresenter?.resetTransientMatter?.();
  },

  _writeTrailStreakInstance(i, packedIndex, scale, opacity) {
    const s = this._ts[i];
    updateTrailStreakInstance(this._trailStreakPool, packedIndex, {
      x: s.x, y: s.y, z: s.z, vx: s.ax, vz: s.az,
      width: scale * 0.42,
      length: scale * (s.stretch || 3.2),
      opacity,
      color: s,
    });
  },

  _commitTrailStreakInstances() {
    const scroll = ((this._t || 0) * 0.35) % 1;
    commitTrailStreakInstances(this._trailStreakPool, this._liveTrailStreakCount, {
      scroll,
      time: this._t || 0,
    });
  },

  _activateParticle(i) {
    this._alive[i] = 1;
    this._activeParticlePos[i] = this._liveCount;
    this._activeParticles[this._liveCount++] = i;
    this._particlePriorityIndex?.add(i);
    this._particlesPublishedIdle = false;
  },

  _retireParticle(i) {
    this._particlePriorityIndex?.remove(i);
    if (!this._alive[i]) return;
    this._alive[i] = 0;
    const pos = this._activeParticlePos[i];
    if (pos >= 0) {
      const lastPos = --this._liveCount;
      const moved = this._activeParticles[lastPos];
      if (pos !== lastPos) {
        this._activeParticles[pos] = moved;
        this._activeParticlePos[moved] = pos;
        this._particlePriorityIndex?.changed(moved);
        if (this._pPackedParticleSlots) this._pPackedParticleSlots[pos] = -1;
      }
      this._activeParticlePos[i] = -1;
      if (this._pPackedParticleSlots) this._pPackedParticleSlots[lastPos] = -1;
    }
    if (this._particleAdmissionPriority) {
      this._particleAdmissionPriority[i] = DEFAULT_VFX_ADMISSION_PRIORITY;
    }
    if (this._particleAdmissionSerial) this._particleAdmissionSerial[i] = -1;
    this._freeParticles[this._freeParticleCount++] = i;
  },

  _activateSprite(i) {
    this._activeSpritePos[i] = this._liveSpriteCount;
    this._activeSprites[this._liveSpriteCount++] = i;
    this._spritesPublishedIdle = false;
  },

  _retireSprite(i) {
    const st = this._spr[i];
    if (!st || !st.alive) return;
    st.alive = false;
    st.ceresJobActionOwner = false;
    const pos = this._activeSpritePos[i];
    if (pos >= 0) {
      const lastPos = --this._liveSpriteCount;
      const moved = this._activeSprites[lastPos];
      if (pos !== lastPos) {
        this._activeSprites[pos] = moved;
        this._activeSpritePos[moved] = pos;
      }
      this._activeSpritePos[i] = -1;
    }
    st.admissionPriority = DEFAULT_VFX_ADMISSION_PRIORITY;
    st.admissionSerial = -1;
    this._freeSprites[this._freeSpriteCount++] = i;
  },

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------
  _factionPalette(factionId) {
    const pals = (this.state.content && this.state.content.factionPalettes) || null;
    if (pals && factionId && pals[factionId]) return pals[factionId];
    return null;
  },
  _engineColor(e) {
    const fid = (e && (e.factionId || (e.data && e.data.factionId))) || null;
    const pal = this._factionPalette(fid);
    return (pal && pal.thruster) || '#88AAFF';
  },
  _entityMeshMeta(entityId) {
    return this.helpers && this.helpers.entityMeshMeta
      ? this.helpers.entityMeshMeta(entityId)
      : null;
  },
  /**
   * Pure profile id — no object allocation, no object-literal cache miss path.
   * resolveEngineProfileId accepts null meta + defIdFallback without constructing wrappers.
   */
  _engineProfileIdFor(e) {
    if (!e) return 'engine_ion_small';
    const meta = this._entityMeshMeta(e.id);
    const defId = e.data && typeof e.data.defId === 'string' ? e.data.defId : null;
    return resolveEngineProfileId(meta || null, defId);
  },

  /**
   * Frozen base engine profile — no faction tint object allocation on the hot path.
   * Faction hue is applied at emit time via _engineColor when needed.
   */
  _engineProfile(e) {
    return getEngineProfileBase(this._engineProfileIdFor(e));
  },
  _muzzleProfile(p, owner) {
    const exactMesh = p?.ownerGeneration == null || this.state.render?.meshes?.get(p.ownerId)
      ?.userData?.presentationOccupantGeneration === p.ownerGeneration;
    const meta = p && p.ownerId != null && exactMesh ? this._entityMeshMeta(p.ownerId) : null;
    const idx = Number.isFinite(p && p.hardpointIdx) ? p.hardpointIdx : 0;
    const weaponPartId = meta ? partIdFromSlotUrls(meta.slots, 'weapon', idx) : null;
    const profile = resolveMuzzleProfile(p && p.weaponId, weaponPartId);
    if (owner) {
      const accent = this._shieldColor(owner.factionId || (owner.data && owner.data.factionId));
      profile.accentColor = profile.lane === 'energy' ? accent : profile.accentColor;
    }
    return profile;
  },
  _shieldColor(factionId) {
    const pal = this._factionPalette(factionId);
    return (pal && (pal.accent || pal.emissive)) || '#66ccff';
  },
  _ent(id) {
    if (id == null) return null;
    return this.state.entities.get(id) || null;
  },
  // resolve a {x,z} position from a payload, falling back to an entity transform
  _posFrom(p, entId) {
    if (p && p.pos && typeof p.pos.x === 'number') return p.pos;
    if (p && p.hitPoint && typeof p.hitPoint.x === 'number') return p.hitPoint;
    if (p && p.position && typeof p.position.x === 'number') return p.position;
    if (p && p.contactPos && typeof p.contactPos.x === 'number') return p.contactPos;
    if (p && p.fromPos && typeof p.fromPos.x === 'number') return p.fromPos;
    if (p && p.toPos && typeof p.toPos.x === 'number') return p.toPos;
    const e = this._ent(entId);
    return e ? e.pos : null;
  },

  _markEntityCacheDirty() {
    this._trailCacheDirty = true;
  },

  _markProjectileCacheDirty() {
    this._projectileCacheDirty = true;
  },

  _markEntityCacheDirtyIfTrailType(p) {
    const t = p && p.type;
    if (!t || t === 'ship' || t === 'drone') this._markEntityCacheDirty();
    if (t === 'projectile') this._markProjectileCacheDirty();
  },

  _refreshTrailCandidates() {
    const list = indexedShipLikeScan(this.state);
    // Index membership can churn in place at a stable length (swap-remove + append), so the
    // version watch catches same-length changes that the ref/length pair would miss. The
    // cache is ship/drone-only, so it latches the shipLike lane — projectile/pickup churn
    // no longer re-sorts two arrays every frame. -1 (index unready) acts like the old
    // null: constant sentinel, ref+length legs carry the entityList fallback path.
    const version = entityIndexLaneVersion(this.state, VFX_TRAIL_LANES);
    if (!this._trailCacheDirty && this._trailListRef === list
      && this._trailListLength === list.length && this._trailListVersion === version) return;
    this._trailCandidates.length = 0;
    this._ribbonCandidates.length = 0;
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (!e || (e.type !== 'ship' && e.type !== 'drone')) continue;
      this._trailCandidates.push(e);
      // The player's velocity wake is part of ordinary-route feedback regardless of hull radius;
      // large NPCs retain it as a fleet-scale motion cue.
      if (e.id === this.state.playerId || (e.radius || 0) >= 22) this._ribbonCandidates.push(e);
    }
    this._trailListRef = list;
    this._trailListLength = list.length;
    this._trailListVersion = version;
    this._trailCacheDirty = false;
  },

  _invalidateTrailSocket(id) {
    if (id == null) {
      for (const e of this._trailCandidates) {
        if (e && e.view) {
          delete e.view.__vfxTrailSocket;
          delete e.view.__vfxTrailSockets;
          delete e.view.__vfxRcsSockets;
          delete e.view.__vfxSocketPose;
        }
      }
      return;
    }
    const e = this._ent(id);
    if (e && e.view) {
      delete e.view.__vfxTrailSocket;
      delete e.view.__vfxTrailSockets;
      delete e.view.__vfxRcsSockets;
      delete e.view.__vfxSocketPose;
    }
  },

  // Per-view socket world-pose memo. A cached entry stays valid while the
  // renderer's pose-write stamp (root.userData.sfPoseWriteSeq — the same signal
  // _applyPresentationPose sets on every applied pose) and the socket's composed matrixWorld both
  // hold — so a parked emitter pays zero matrix walks while a reposed hull recomputes that frame.
  // Sibling sockets on the same view share one ancestor walk per vfx pass via ancestorsTick.
  _socketPoseCacheFor(view) {
    if (!view) return null;
    const root = view.root || null;
    const poseSeq = (root && root.userData && root.userData.sfPoseWriteSeq) | 0;
    let cache = view.__vfxSocketPose;
    if (!cache || cache.root !== root) {
      cache = view.__vfxSocketPose = { root, poseSeq, ancestorsTick: -1, poses: new Map() };
    } else {
      cache.poseSeq = poseSeq;
    }
    return cache;
  },

  // Decomposed world pose for `socket`, memoized per view. Returns the retained _socketPoseOut
  // record { x, y, z, qx, qy, qz, qw } — copy fields out before the next call on this instance.
  _socketWorldPoseCached(socket, view) {
    if (!socket) return null;
    const out = this._socketPoseOut
      || (this._socketPoseOut = { x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 });
    const cache = view ? this._socketPoseCacheFor(view) : null;
    const elements = socket.matrixWorld && socket.matrixWorld.elements;
    let entry = cache && cache.poses.get(socket);
    if (entry && entry.poseSeq === cache.poseSeq && elements) {
      const m = entry.m;
      if (m[0] === elements[0] && m[1] === elements[1] && m[2] === elements[2]
        && m[3] === elements[3] && m[4] === elements[4] && m[5] === elements[5]
        && m[6] === elements[6] && m[7] === elements[7] && m[8] === elements[8]
        && m[9] === elements[9] && m[10] === elements[10] && m[11] === elements[11]
        && m[12] === elements[12] && m[13] === elements[13] && m[14] === elements[14]
        && m[15] === elements[15]) {
        out.x = entry.x; out.y = entry.y; out.z = entry.z;
        out.qx = entry.qx; out.qy = entry.qy; out.qz = entry.qz; out.qw = entry.qw;
        this._socketWorldPos.set(out.x, out.y, out.z);
        this._socketWorldQuat.set(out.qx, out.qy, out.qz, out.qw);
        return out;
      }
    }
    // Ancestors were already refreshed for this view this pass → leaf-only compose is enough.
    if (cache && cache.ancestorsTick === this._vfxFrameSeq) {
      socket.updateWorldMatrix(false, false);
    } else {
      socket.updateWorldMatrix(true, false);
      if (cache) cache.ancestorsTick = this._vfxFrameSeq;
    }
    socket.matrixWorld.decompose(this._socketWorldPos, this._socketWorldQuat, this._socketWorldScale);
    out.x = this._socketWorldPos.x; out.y = this._socketWorldPos.y; out.z = this._socketWorldPos.z;
    out.qx = this._socketWorldQuat.x; out.qy = this._socketWorldQuat.y;
    out.qz = this._socketWorldQuat.z; out.qw = this._socketWorldQuat.w;
    if (cache) {
      if (!entry) {
        entry = { poseSeq: 0, m: new Float64Array(16), x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 };
        cache.poses.set(socket, entry);
      }
      entry.poseSeq = cache.poseSeq;
      entry.m.set(socket.matrixWorld.elements);
      entry.x = out.x; entry.y = out.y; entry.z = out.z;
      entry.qx = out.qx; entry.qy = out.qy; entry.qz = out.qz; entry.qw = out.qw;
    }
    return out;
  },

  _writeTrailSocketPose(x, y, z, forwardX, forwardY, forwardZ) {
    const scratch = this._socketScratch;
    const fx = Number.isFinite(forwardX) ? forwardX : -1;
    const fy = Number.isFinite(forwardY) ? forwardY : 0;
    const fz = Number.isFinite(forwardZ) ? forwardZ : 0;
    const len = Math.hypot(fx, fy, fz) || 1;
    scratch.x = Number.isFinite(x) ? x : 0;
    scratch.y = Number.isFinite(y) ? y : 0;
    scratch.z = Number.isFinite(z) ? z : 0;
    scratch.forwardX = fx / len;
    scratch.forwardY = fy / len;
    scratch.forwardZ = fz / len;
    scratch.angle = Math.atan2(scratch.forwardZ, scratch.forwardX);
    scratch.rotationY = Math.PI - scratch.angle;
    return scratch;
  },

  _trailSocketPoseFromObject(socket, view) {
    // A socket is an authored Object3D (view path) or a body-query pose record (bodySockets.js).
    if (!loadSocketWorldPose(this, socket, view)) return null;
    const f = socketAuthoredForward(socket) || [-1, 0, 0];
    const fx = Array.isArray(f) ? f[0] : f.x;
    const fy = Array.isArray(f) ? f[1] : f.y;
    const fz = Array.isArray(f) ? f[2] : f.z;
    this._socketForward.set(
      Number.isFinite(fx) ? fx : -1,
      Number.isFinite(fy) ? fy : 0,
      Number.isFinite(fz) ? fz : 0,
    );
    if (this._socketForward.lengthSq() < 1e-8) this._socketForward.set(-1, 0, 0);
    this._socketForward.normalize().applyQuaternion(this._socketWorldQuat).normalize();
    // Mesh matrix is frame-local; spawn helpers expect galactic-global XZ (convert once here).
    const globalXZ = this._entityLocalXZ;
    globalXZ.x = this._socketWorldPos.x;
    globalXZ.z = this._socketWorldPos.z;
    if (this._frameMembrane) this._frameMembrane.toGlobal(globalXZ, globalXZ);
    return this._writeTrailSocketPose(
      globalXZ.x,
      this._socketWorldPos.y,
      globalXZ.z,
      this._socketForward.x,
      this._socketForward.y,
      this._socketForward.z,
    );
  },

  // `viaBodyQuery` false: the hero plasma stream's own path (socket objects only, never the query).
  _trailSocketWorldPose(e, viaBodyQuery = true) {
    const queried = viaBodyQuery && typeof this._queryBodySockets === 'function'
      ? this._queryBodySockets(e, BODY_SOCKET_ROLES.PLUME) : null;
    if (queried) {
      if (queried.length) return this._trailSocketPoseFromObject(queried[0], null);
      return namedTrailSocketPose(this, e, modelTruthPlumeSocketName(e));
    }
    const sockets = this._trailSocketObjects(e);
    if (sockets.length) return this._trailSocketPoseFromObject(sockets[0], e && e.view);
    return namedTrailSocketPose(this, e, modelTruthPlumeSocketName(e));
  },

  // The recorded wake anchors at the authored 'vfx' trail stations (SOCKET_Trail_*), not the
  // nozzle mount face: on a hull whose drive mount is not its trailing edge — ship_saucer's
  // ventral field core sits at hull center — a nozzle-anchored ribbon head records history
  // from mid-body, visibly detached from the silhouette. Nozzle-less hulls fall back to the
  // same census chain the plume pose uses, with the trail-preferred name pick.
  _wakeTrailSocketWorldPose(e) {
    const queried = typeof this._queryBodySockets === 'function'
      ? this._queryBodySockets(e, BODY_SOCKET_ROLES.WAKE) : null;
    if (queried) {
      if (queried.length) return this._trailSocketPoseFromObject(queried[0], null);
      return namedTrailSocketPose(this, e, modelTruthTrailSocketName(e));
    }
    this._trailSocketObjects(e);
    const cache = e && e.view && e.view.__vfxTrailSockets;
    if (cache && Array.isArray(cache.wake) && cache.wake.length) {
      return this._trailSocketPoseFromObject(cache.wake[0], e && e.view);
    }
    return namedTrailSocketPose(this, e, modelTruthTrailSocketName(e));
  },

  /**
   * Lean frame E3: inject the body query (track B) whose socketsOf(id, role) answers nozzle poses
   * for legacy and lean bodies alike (contract: thruster/bodySockets.js). null clears it.
   */
  setBodyQuery(query) {
    this._bodyQuery = query && typeof query.socketsOf === 'function' ? query : null;
  },

  /**
   * The body query's sockets for `e` in `role` (a reader-owned pose list), or null when there is no
   * query, the query does not know the body, or this is the legacy path and the body still has a
   * view root to walk (legacy hulls keep the socket-object path byte for byte).
   */
  _queryBodySockets(e, role) {
    if (!e || e.id === undefined || e.id === null) return null;
    const query = this._bodyQuery || (this.helpers && this.helpers.bodyQuery) || null;
    if (!query || typeof query.socketsOf !== 'function') return null;
    if (!this._socketsViaQuery) {
      const view = e.view;
      if (view && view.root) return null;
    }
    const reader = this._bodySocketReader || (this._bodySocketReader = createBodySocketReader());
    return reader.read(query, e.id, role);
  },

  _trailSocketObjects(e) {
    const view = e && e.view;
    const root = view && view.root;
    if (root && typeof root.traverse === 'function') {
      let cache = view.__vfxTrailSockets;
      const assetState = root.userData && root.userData.authoredAssetState;
      const compositionId = root.userData && root.userData.authoredCompositionId;
      const childCount = root.children ? root.children.length : 0;
      if (!cache || cache.root !== root || cache.assetState !== assetState
        || cache.compositionId !== compositionId || cache.childCount !== childCount) {
        const nozzles = [];
        const sockets = [];
        const drivePlumes = [];
        root.traverse((o) => {
          if (!o || !o.userData || o.userData.spacefaceEnergyPlume) return;
          if (isNozzleSocketObject(o)) nozzles.push(o);
          else if (isTrailSocketObject(o)) sockets.push(o);
          else if (isDrivePlumeAnchor(o)) drivePlumes.push(o);
        });
        nozzles.sort(sortNozzleAnchors);
        sockets.sort(sortTrailAnchors);
        drivePlumes.sort(sortTrailAnchors);
        cache = view.__vfxTrailSockets = {
          root,
          assetState,
          compositionId,
          childCount,
          sockets: nozzles.length ? nozzles : (sockets.length ? sockets : drivePlumes),
          // Recorded-wake anchors prefer the authored 'vfx' trail stations; the nozzle mount
          // face remains the fallback when a hull authors no SOCKET_Trail_* objects.
          wake: sockets.length ? sockets : (nozzles.length ? nozzles : drivePlumes),
        };
        view.__vfxTrailSocket = { root, socket: cache.sockets[0] || null };
      }
      return cache.sockets;
    }
    return EMPTY_TRAIL_SOCKETS;
  },

  _rcsSocketObjects(e) {
    const view = e && e.view;
    const root = view && view.root;
    if (!root || typeof root.getObjectByName !== 'function') return null;
    let cache = view.__vfxRcsSockets;
    const assetState = root.userData && root.userData.authoredAssetState;
    const compositionId = root.userData && root.userData.authoredCompositionId;
    const childCount = root.children ? root.children.length : 0;
    if (!cache || cache.root !== root || cache.assetState !== assetState
      || cache.compositionId !== compositionId || cache.childCount !== childCount) {
      cache = view.__vfxRcsSockets = {
        root,
        assetState,
        compositionId,
        childCount,
        port: root.getObjectByName('SOCKET_RCS_Port') || null,
        starboard: root.getObjectByName('SOCKET_RCS_Starboard') || null,
        bowPort: root.getObjectByName('SOCKET_RCS_Bow_Port') || null,
        bowStarboard: root.getObjectByName('SOCKET_RCS_Bow_Starboard') || null,
        sternPort: root.getObjectByName('SOCKET_RCS_Stern_Port') || null,
        sternStarboard: root.getObjectByName('SOCKET_RCS_Stern_Starboard') || null,
        retroPort: root.getObjectByName('SOCKET_Retro_Port') || root.getObjectByName('SOCKET_Retro_Left') || null,
        retroStarboard: root.getObjectByName('SOCKET_Retro_Starboard') || root.getObjectByName('SOCKET_Retro_Right') || null,
      };
    }
    return cache;
  },

  _writeRetroSocketPose(socket, sock, view) {
    if (!socket || !sock) return false;
    if (!loadSocketWorldPose(this, socket, view)) return false;
    const f = socketAuthoredForward(socket);
    const arrayForward = Array.isArray(f);
    const fx = arrayForward ? f[0] : (f && f.x);
    const fy = arrayForward ? f[1] : (f && f.y);
    const fz = arrayForward ? f[2] : (f && f.z);
    this._socketForward.set(
      Number.isFinite(fx) ? fx : 1,
      Number.isFinite(fy) ? fy : 0,
      Number.isFinite(fz) ? fz : 0,
    );
    if (this._socketForward.lengthSq() < 1e-8) return false;
    this._socketForward.normalize().applyQuaternion(this._socketWorldQuat).normalize();
    const globalXZ = this._entityLocalXZ;
    globalXZ.x = this._socketWorldPos.x;
    globalXZ.z = this._socketWorldPos.z;
    if (this._frameMembrane) this._frameMembrane.toGlobal(globalXZ, globalXZ);
    const local = this._toLocalXZ(globalXZ.x, globalXZ.z, this._spawnLocalXZ);
    sock.x = local.x;
    sock.y = this._socketWorldPos.y;
    sock.z = local.z;
    sock.ax = -this._socketForward.x;
    // Keep the vertical component: a gimbaling pack pitches its jet as well as yawing it.
    sock.ay = -this._socketForward.y;
    sock.az = -this._socketForward.z;
    sock.retroIris = socketRetroIris(socket);
    return true;
  },

  _writeRcsSocketPose(socket, origin, axis, view) {
    if (!socket || !origin || !axis) return false;
    if (!loadSocketWorldPose(this, socket, view)) return false;
    const f = socketAuthoredForward(socket);
    const arrayForward = Array.isArray(f);
    const fx = arrayForward ? f[0] : (f && f.x);
    const fy = arrayForward ? f[1] : (f && f.y);
    const fz = arrayForward ? f[2] : (f && f.z);
    this._socketForward.set(
      Number.isFinite(fx) ? fx : 0,
      Number.isFinite(fy) ? fy : 0,
      Number.isFinite(fz) ? fz : 0,
    );
    if (this._socketForward.lengthSq() < 1e-8) return false;
    this._socketForward.normalize().applyQuaternion(this._socketWorldQuat).normalize();
    const globalXZ = this._entityLocalXZ;
    globalXZ.x = this._socketWorldPos.x;
    globalXZ.z = this._socketWorldPos.z;
    if (this._frameMembrane) this._frameMembrane.toGlobal(globalXZ, globalXZ);
    const local = this._toLocalXZ(globalXZ.x, globalXZ.z, this._spawnLocalXZ);
    origin[0] = local.x;
    origin[1] = this._socketWorldPos.y;
    origin[2] = local.z;
    axis[0] = this._socketForward.x;
    axis[1] = this._socketForward.y;
    axis[2] = this._socketForward.z;
    return true;
  },

  _trailSocketWorldPos(e) {
    return this._trailSocketWorldPose(e);
  },

  // -------------------------------------------------------------------------
  // Event handlers (each pushes pooled visuals; no per-event allocation of GPU objects)
  // -------------------------------------------------------------------------
  _initCombatBeams() {
    if (!this._scene || this._combatBeams) return;
    this._combatBeams = new PersistentCombatBeamPool(THREE, {
      maxBeams: ACTIVE_COMBAT_BEAM_CAPACITY,
      timeoutS: 0.14,
      scene: this._scene,
    });
    // Sustained beams are refreshed once per simulation tick, so a turning ship used to drag its
    // aperture in 60 Hz steps behind the hull. This resolver re-seats the DRAWN origin on the
    // firing socket every displayed frame. It cannot touch the contact end, which stays exactly
    // where the simulation put it, so no hit can be invented here.
    const beamPose = { x: 0, z: 0, toX: 0, toZ: 0 };
    const targetPose = { x: 0, z: 0 };
    this._beamOriginResolver = (entry) => {
      if (entry.thermalClass) {
        const owner = this._ent(entry.ownerId);
        if (!owner || owner.alive === false || (entry.sourceLife != null && owner.occupantGeneration !== entry.sourceLife)) return null;
        const alpha = this._renderInterpolationAlpha();
        presentedAnchorXZ(owner, alpha, beamPose, -1, this.state);
        const yaw = presentedAnchorRot(owner, alpha, -1, this.state);
        const c = Math.cos(yaw), s = Math.sin(yaw);
        beamPose.x += c * entry.sourceLocalForward - s * entry.sourceLocalSide;
        beamPose.z += s * entry.sourceLocalForward + c * entry.sourceLocalSide;
        beamPose.toX = entry.toX; beamPose.toZ = entry.toZ;
        if (!entry.blocked) {
          const length = Math.hypot(entry.toX - entry.fromX, entry.toZ - entry.fromZ);
          beamPose.toX = beamPose.x + c * length; beamPose.toZ = beamPose.z + s * length;
        } else if (entry.contactId != null && Number.isFinite(entry.contactLocalX)) {
          const victim = this._ent(entry.contactId);
          if (victim && victim.alive !== false && (entry.contactLife == null || victim.occupantGeneration === entry.contactLife)) {
            presentedAnchorXZ(victim, alpha, targetPose, -1, this.state);
            const a = presentedAnchorRot(victim, alpha, -1, this.state);
            beamPose.toX = targetPose.x + Math.cos(a) * entry.contactLocalX - Math.sin(a) * entry.contactLocalZ;
            beamPose.toZ = targetPose.z + Math.sin(a) * entry.contactLocalX + Math.cos(a) * entry.contactLocalZ;
          }
        }
        // An interpolated victim seat may move laterally during a fast turn. Clip the
        // displayed ray by its longitudinal projection; never draw a gimballed twin.
        if (entry.blocked) {
          const along = Math.max(0, (beamPose.toX - beamPose.x) * c + (beamPose.toZ - beamPose.z) * s);
          beamPose.toX = beamPose.x + c * along;
          beamPose.toZ = beamPose.z + s * along;
        }
        return beamPose;
      }
      const helpers = this.helpers;
      if (!helpers || typeof helpers.socketWorldPose !== 'function') return null;
      if (entry.ownerGeneration != null && this.state.render?.meshes?.get(entry.ownerId)
          ?.userData?.presentationOccupantGeneration !== entry.ownerGeneration) return null;
      return helpers.socketWorldPose(entry.ownerId, WEAPON_SOCKET_NAME);
    };
    this._packetBeamProfile = (beam) => this._muzzleProfile(beam, weaponReceiptOwner(this.state, beam));
    this._scene.add(this._combatBeams.group);
  },

  _initArcadeStructural() {
    if (!this._scene || this._arcadeStructural) return;
    this._arcadeStructural = new ArcadeStructuralFx(this._scene);
    // The gas and debris lanes are SUPPORTING layers of the impact recipe, not independent
    // subscribers. Binding them here is what makes one contact draw one burst instead of three.
    // Both are bound as RESOLVERS, not as objects: the renderer builds these subsystems in an
    // order no single lane controls, and binding the value would pin whatever happened to exist at
    // this moment -- usually null -- for the rest of the session. Both calls inside emitImpact are
    // guarded, so a layer that never arrives costs nothing.
    this._arcadeStructural.attachSupportingLayers({
      gas: () => this._suppressBreakupGas ? null : this._gas || null,
      debris: () => this._leanImpactDebris(),
    });
    this._tetherWebFx = new TetherWebFx(this._scene, this._combatBeamLocalizer);
    // OVH-08: the Kick-gun rock cue chalk line mounts on the same scene/cursor feed as the
    // massline presentations — one preallocated line, hidden whenever no cue is honest.
    this._rockCue = new RockCuePresentation(this._scene);
    this._bindArcadeContextLoss();
  },

  _arcadeContextLossCanvas() {
    const renderer = this.state && this.state.render && this.state.render.renderer;
    return renderer && renderer.domElement || null;
  },

  _bindArcadeContextLoss() {
    const canvas = this._arcadeContextLossCanvas();
    if (!canvas || typeof canvas.addEventListener !== 'function') return;
    if (this._arcadeContextLostHandler) return;
    this._arcadeContextLostHandler = () => this._onArcadeWebGlContextLost();
    canvas.addEventListener('webglcontextlost', this._arcadeContextLostHandler);
  },

  _unbindArcadeContextLoss() {
    const canvas = this._arcadeContextLossCanvas();
    if (canvas && this._arcadeContextLostHandler && typeof canvas.removeEventListener === 'function') {
      canvas.removeEventListener('webglcontextlost', this._arcadeContextLostHandler);
    }
    this._arcadeContextLostHandler = null;
  },

  _onArcadeWebGlContextLost() {
    if (this._arcadeStructural && typeof this._arcadeStructural.handleContextLost === 'function') {
      this._arcadeStructural.handleContextLost();
    } else if (this._arcadeStructural && typeof this._arcadeStructural.dispose === 'function') {
      this._arcadeStructural.dispose();
    }
    this._arcadeStructural = null;
  },

  _initWeaponPresenter() {
    if (!this._scene || this._weaponPresenter) return;
    this._weaponPresenter = createWeaponVfxPresenter({
      state: this.state,
      scene: this._scene,
      helpers: this.helpers,
      toLocalXZ: this._weaponPresenterLocalizer,
      leanEffects: () => this._leanEffects,
    });
    const graph = this.state && this.state.render && this.state.render.renderGraph;
    if (graph) this._weaponPresenter.attachGraph(graph);
  },

  ...createWeaponImpactVfxMethods({
    IMPULSE_SHOVE_RENDER_CAP,
    KINETIC_SPALL_VARIANTS,
    PLAYER_FACING_CONTACT_PRIORITY_FLOOR,
    SPR_COMBUSTION,
    SPR_FLASH,
    SPR_PUFF,
    _impactOpts,
    hashVfxId,
    resolveRicochet,
  }),
  _onDamage(p) {
    if (!this._scene) return;
    const pos = this._posFrom(p, p.targetId);
    if (!pos) return;
    const tgt = collisionVisualEntity(this, p.targetId, p.targetGeneration);
    // OVH-06b: the struck hull flashes for two frames (a hit on bare hull or armor; a held shield
    // answers with its own ripple instead). One slot write, no allocation.
    if (tgt && (p.hullHit || p.armorHit) && p.weaponId !== 'wpn_incinerator_m' && bodyHitEnabled()) {
      const maxHull = Number(tgt.hullMax) || 0;
      const share = maxHull > 0 ? Math.min(1, 0.45 + ((Number(p.amount) || 0) / maxHull) * 4) : 0.7;
      // One bolt on a hull the size of a building does not light the whole building: the flash
      // fades with body size (radius past ~40 WU), so heavies and big plates only warm.
      const radius = Number(tgt.radius) || 0;
      const sizeScale = radius > 40 ? Math.max(0.25, 40 / radius) : 1;
      hullHitFlashBook.noteHit(tgt.id, Number(this.state && worldNowFor(this.state)) || 0, share * sizeScale);
    }
    const fid = (tgt && tgt.factionId) || p.factionId || null;
    const impactProfile = resolveImpactPresentationProfile(p && p.weaponId, p);
    let nx = p && p.normal && Number(p.normal.x);
    let nz = p && p.normal && Number(p.normal.z);
    if (!Number.isFinite(nx) || !Number.isFinite(nz) || Math.hypot(nx, nz) < 1e-6) {
      const approach = p && p.approach;
      nx = approach && Number.isFinite(approach.x) ? -approach.x : 0;
      nz = approach && Number.isFinite(approach.z) ? -approach.z : 0;
    }
    if (!Number.isFinite(nx) || !Number.isFinite(nz) || Math.hypot(nx, nz) < 1e-6) {
      // SFQ-B183 — the packet carries no measured direction (a DoT, a field tick). The receipt's
      // own contact point relative to the struck body is the honest placement hint; an invented
      // +X is not. When even that is degenerate the axis stays zero and the read draws unaimed.
      if (tgt && tgt.pos && p && p.pos) {
        nx = Number(p.pos.x) - Number(tgt.pos.x);
        nz = Number(p.pos.z) - Number(tgt.pos.z);
      }
    }
    const normalLength = Math.hypot(nx, nz) || 1;
    // A measured axis is signed; the degenerate all-zero case (no normal, no approach, no usable
    // pos offset) is not, and normalAngle's atan2(0,0) = 0 must never aim a cone at +X.
    const normalSigned = normalLength > 1e-6;
    nx /= normalLength;
    nz /= normalLength;
    const normalAngle = Math.atan2(nz, nx);
    const hitRead = impactRead(p);
    const impulseAngle = impactAxisAngle(hitRead);
    // OVH-06b: a spark spray leaves the hit point along the shot's REFLECTION off the plate, three
    // seeded streaks fanned a little either side. Bare hull and armor only; a held shield has its own read.
    if ((p.hullHit || p.armorHit) && p.weaponId !== 'wpn_incinerator_m' && bodyHitEnabled() && normalSigned && p.approach
      && (Number(p.approach.x) || Number(p.approach.z))) {
      reflectAxis(Number(p.approach.x) || 0, Number(p.approach.z) || 0, nx, nz, _bodyReflectOut);
      const sprayKey = (this.state && this.state.tick | 0) + (tgt && Number(tgt.id) | 0) * 31;
      const sprayReduced = this._isReduced();
      for (let k = 0; k < 3; k++) {
        const fan = seedSigned(p.attackerId, sprayKey, 101 + k) * 0.5;
        const c = Math.cos(fan); const sn = Math.sin(fan);
        const rx = _bodyReflectOut.x * c - _bodyReflectOut.z * sn;
        const rz = _bodyReflectOut.x * sn + _bodyReflectOut.z * c;
        const speed = 26 + seed01(p.attackerId, sprayKey, 111 + k) * 30;
        this._spawnProjectileTrailStreak(pos.x + nx * 0.4, 0.3, pos.z + nz * 0.4,
          0.2 + seed01(p.attackerId, sprayKey, 121 + k) * 0.1, 0.1, 2.2 + k * 0.6,
          sprayReduced ? 0.45 : 0.9, p.armorHit ? '#ffe9c4' : '#ffb870',
          rx * speed, rz * speed, rx, rz);
      }
    }
    if (impactProfile.family === 'beam') {
      if (this._combatBeams && p.weaponId !== 'wpn_incinerator_m') this._combatBeams.retarget(p, this._t);
      const cueKey = p.weaponId === 'wpn_incinerator_m' && p.origin?.beamKey
        ? `${String(p.attackerId)}:thermal-hit:${p.origin.beamKey}`
        : `${String(p.attackerId)}:${String(p.targetId)}:${String(p.weaponId)}`;
      const now = Number(this.state && worldNowFor(this.state)) || this._t;
      if (!p.brokeShield && now < (this._beamDamageCueNext.get(cueKey) || 0)) return;
      this._beamDamageCueNext.set(cueKey, now + 0.08);
      if (p.weaponId === 'wpn_incinerator_m' && !p.shieldAbsorbed && !p.brokeShield) {
        // The heat-specific work face is seated by the authoritative ray receipt, not by
        // generic projectile breach flashes every tick. Keep a real combat feedback cue.
        if (p.hullHit) this._emitJuiceCue('combat.damage.hull', p, 1);
        else if (p.armorHit) this._emitJuiceCue('combat.damage.armor', p, 1);
        return;
      }
    }
    // The contact's own receipt decides admission. `combat:damage` carries the attacker/target
    // pair, so a player-caused or player-target hit derives the high priority its player deserves,
    // while an NPC-on-NPC or terrain tick keeps the ambient band.
    const admission = deriveVfxAdmissionMetadata(p || {}, this.state);
    const playerContact = isPlayerFacingVfxAdmission(admission);
    const contactPriority = playerContact
      ? Math.max(admission.admissionPriority, PLAYER_FACING_CONTACT_PRIORITY_FLOOR)
      : admission.admissionPriority;
    const contact = this._contactReceipt(p);
    // A repeat of the same contact (same attacker/target/tick) contributes residue only: its
    // authored structural sheet and pooled light are already on screen for this contact.
    const primaryPicture = contact == null || contact.damagePictured !== true;
    if (contact && primaryPicture) contact.damagePictured = true;
    // NOTE: on combat:damage, `p.type` is the DAMAGE type (kinetic/energy/…), not a shield flag — so
    // the shield branch keys off `shieldAbsorbed` (authoritative: true when any shield HP absorbed
    // damage this hit) plus `brokeShield` (shield HP just hit zero). Both trigger shield VFX.
    if (p.shieldAbsorbed || p.brokeShield) {
      this._emitJuiceCue('combat.damage.shield', p, p.brokeShield ? 2 : 1);
      const col = this._shieldColor(fid);
      const r = (tgt && tgt.radius) || 8;
      const cx = tgt ? tgt.pos.x : pos.x, cz = tgt ? tgt.pos.z : pos.z;
      const reducedFlash = this._isReduced();

      if (p.brokeShield) {
        // Shield break: the tear, not the scar as well. Five fixed tangent tears crawl the shell.
        if (!reducedFlash) {
          this._emitContactLight(
            contact, { x: cx, z: cz }, 'shield', { severity: 'break' },
            playerContact ? contactPriority : undefined,
          );
        }
        if (this._leanEffects) {
          // Shield break migration (F4-VFX): the blue HDR shard cone verbatim — life 0.2-0.45,
          // speed 9-22, cone 0.85 about the outward normal (up-biased as before).
          const local = this._toLocalXZ(cx, cz, this._spawnLocalXZ);
          const serial = this._admissionSerial++;
          this._leanEffects.spawnShardBurst(local.x, 0.35, local.z, 0, 1, 0, {
            count: 24, coneAngle: 0.85, speedMin: 9, speedMax: 22, lifeMin: 0.2, lifeMax: 0.45,
            size0: 1.0, size1: 0.6, sizeSpread: 0.5,
            hot: [1.7, 3.3, 4.2], cold: [0.04, 0.2, 0.7],
            seed: serial, priority: this._spawnAdmissionPriority,
          });
        }
        this._c0.set(col); this._c1.set('#102040');
        const bn = Math.max(8, Math.round(14 * (this._burst || 1)));
        for (let k = 0; k < bn; k++) {
          const a = normalAngle + (Math.random() - 0.5) * 2.5;
          const dist = r * (0.78 + Math.random() * 0.3);
          const sp = 24 + Math.random() * 34;
          this._spawnParticle(cx + Math.cos(a) * dist, cz + Math.sin(a) * dist,
            Math.cos(a) * sp, Math.sin(a) * sp, 0.36, 2.0, 0.0, this._c0, this._c1, 2.0, 0, 0);
        }
        for (let k = 0; k < 5; k++) {
          const a = normalAngle - 1.25 + k * 0.62 + Math.random() * 0.16;
          const tx = -Math.sin(a);
          const tz = Math.cos(a);
          this._spawnProjectileTrailStreak(cx + Math.cos(a) * r * 0.75, 0.22, cz + Math.sin(a) * r * 0.75,
            0.28, 0.12, r * (0.45 + Math.random() * 0.28), 0.58, col,
            0, 0, tx, tz);
        }
      } else if (tgt) {
        // Ordinary shield receipt is the contact scar only. A second streak reads as a second hit.
        addShieldContact(tgt.id, nx, 0.12, nz, 1.0);
        if (!reducedFlash) {
          this._emitContactLight(
            contact, { x: pos.x, z: pos.z }, 'shield', { severity: 'contact', color: col },
            playerContact ? contactPriority : undefined,
          );
        }
      }
    }
    if (p.armorHit) {
      this._emitJuiceCue('combat.damage.armor', p, 1);
      // IMPACTS: armour is the hard-surface case. A signed normal is legitimate here — a projectile
      // contact normal really does face the side the round came from — so the spall fan is
      // reflected off the ACTUAL incoming path rather than blown symmetrically off the surface.
      // The `_impactParticleCone` fallback below runs only if the structural mount is unavailable;
      // it is the generic Math.random cone this recipe replaces.
      _impactOpts.vx = (p.approach && Number(p.approach.x)) || 0;
      _impactOpts.vy = 0;
      _impactOpts.vz = (p.approach && Number(p.approach.z)) || 0;
      _impactOpts.serial = hashVfxId(String(p.attackerId) + ':' + String(p.targetId));
      _impactOpts.targetId = p.targetId ?? null;
      _impactOpts.eventClass = undefined;
      // Legacy authored floor, lifted by the receipt's derived priority. A player contact never
      // loses to an ambient one; an ambient tick keeps exactly the band it had.
      _impactOpts.priority = Math.max(0.45, contactPriority);
      _impactOpts.hero = false;
      this._impactPartialAdmission = playerContact;
      const armorAmount = Number.isFinite(p.armorDamage) ? p.armorDamage : (Number(p.amount) || 0);
      const armored = primaryPicture && this._composeImpact(
        pos.x, 0.18, pos.z, nx, 0, nz, true,
        impactSeverityForAmount(armorAmount, impactProfile),
        impactMaterialForTarget(tgt, 'armor'),
        impactRadiusWU((tgt && tgt.radius) || 6, armorAmount, impactProfile), _impactOpts,
      );
      this._impactPartialAdmission = false;
      if (!armored && primaryPicture && !playerContact && normalSigned) {
        // The cone is the mount-unavailable fallback; with no measured axis it would aim at a
        // fabricated +X, so a directionless armor tick refuses it (SFQ-B183). A player contact
        // never falls back to this fixed-palette cone: its own group admission keeps the primary
        // structure, and a fully saturated pool draws residue instead of a generic replacement.
        const count = Math.max(5, Math.min(10, Math.round(8 * (this._burst || 1))));
        this._impactParticleCone(pos.x, pos.z, normalAngle, 0.82, 24, 56, count,
          0.23, 0.82, '#f6ead2', '#514c46', 2.8);
      }
      this._spawnProjectileTrailStreak(pos.x, 0.16, pos.z, 0.17, 0.18, 2.2,
        0.44, '#b7aa96', 0, 0, nx, nz);
      if (!this._isReduced()) {
        this._emitContactLight(
          contact, { x: pos.x, z: pos.z }, 'graze', undefined,
          playerContact ? contactPriority : undefined,
        );
      }
    }
    if (p.hullHit) {
      this._emitJuiceCue('combat.damage.hull', p, 1);
      // Hull penetration vents one directional smoke tongue and a few hot internal fragments.
      this._spawnSprite(SPR_PUFF, pos.x + nx * 0.3, 0, pos.z + nz * 0.3,
        0.58, 1.2, 3.8, 0.48, 0.0, '#292521', nx * 5, nz * 5,
        2.2, normalAngle);
      this._spawnSprite(SPR_COMBUSTION, pos.x, 0.14, pos.z, 0.22, 0.55, 1.35,
        0.42, 0, impactProfile.family === 'plasma' ? '#ff6a24' : '#d87332',
        nx * 2, nz * 2, 1.7, normalAngle);
      // IMPACTS: a hull penetration is a BREACH — the event's subject is the hole. Hot interior
      // vents out of it and a torn flap stays on the rim, instead of another orange spray.
      _impactOpts.vx = (p.approach && Number(p.approach.x)) || 0;
      _impactOpts.vy = 0;
      _impactOpts.vz = (p.approach && Number(p.approach.z)) || 0;
      _impactOpts.serial = hashVfxId(String(p.attackerId) + ':h:' + String(p.targetId));
      _impactOpts.targetId = p.targetId ?? null;
      _impactOpts.eventClass = undefined;
      _impactOpts.priority = Math.max(0.55, contactPriority);
      _impactOpts.hero = false;
      this._impactPartialAdmission = playerContact;
      const hullAmount = Number.isFinite(p.hullDamage) ? p.hullDamage : (Number(p.amount) || 0);
      const breached = primaryPicture && this._composeImpact(
        pos.x, 0.2, pos.z, nx, 0, nz, true,
        impactSeverityForAmount(hullAmount, impactProfile),
        impactMaterialForTarget(tgt, 'hull'),
        impactRadiusWU((tgt && tgt.radius) || 6, hullAmount, impactProfile), _impactOpts,
      );
      this._impactPartialAdmission = false;
      if (!breached && primaryPicture && !playerContact && normalSigned) {
        // An aimed cone needs a measured direction: the impulse axis when the hit carries one,
        // else the contact axis rebuilt above from the receipt geometry. With neither, no cone
        // draws — atan2(0,0) = 0 would aim one at a fabricated +X (SFQ-B183). Player contacts are
        // exempt: a refused player contact must never be replaced by this generic cone.
        const coneAngle = hitRead.signed ? impulseAngle : normalAngle;
        this._impactParticleCone(pos.x, pos.z, coneAngle, 0.95, 9, 24,
          Math.max(3, Math.round(5 * (this._burst || 1))), 0.48, 0.78,
          '#ffb36a', '#3a1710', 1.2);
      }
      // MORTAL BLOW — the strike that emptied the hull (before.hull > 0, after.hull <= 0) reads
      // as its own event at the contact, before the kill receipt's overload flare opens: the
      // round punches THROUGH and out the far side, a short white core marks the breach, and the
      // contact light wears the `mortal` severity. The ordinary breach vent above still draws —
      // this is the exclamation mark on it, not a replacement.
      // W1: a non-lethal pierce-through reads with the same blow-through evidence a mortal kill
      // gets — the streak and exit spall — while the white breach core stays mortal-only. The exit
      // axis prefers the tagged bolt direction so the streak rides the true line of flight.
      if (isMortalBlowContact(p) || p.pierceThrough === true) {
        const victimRadius = (tgt && tgt.radius) || 8;
        resolveMortalBlowPlan({
          targetRadius: victimRadius,
          amount: Number(p.amount) || 0,
          overkill: Math.max(0, (Number(p.amount) || 0) - (Number(p.before && p.before.hull) || 0)),
          normalX: p.pierceDir && Number.isFinite(p.pierceDir.x) ? p.pierceDir.x : nx,
          normalZ: p.pierceDir && Number.isFinite(p.pierceDir.z) ? p.pierceDir.z : nz,
          approachX: p.approach && Number(p.approach.x),
          approachZ: p.approach && Number(p.approach.z),
        }, _mortalBlowPlan);
        if (_mortalBlowPlan.measured) {
          const ex = _mortalBlowPlan.exitX;
          const ez = _mortalBlowPlan.exitZ;
          const exitXw = pos.x + ex * _mortalBlowPlan.exitRadius;
          const exitZw = pos.z + ez * _mortalBlowPlan.exitRadius;
          // Blow-through: a bright pierce streak rides the exit axis out past the far side...
          this._spawnProjectileTrailStreak(exitXw, 0.2, exitZw,
            _mortalBlowPlan.pierceLife, 0.14, victimRadius * 1.15,
            0.72, '#eaf6ff', ex * 30, ez * 30, ex, ez,
            playerContact ? contactPriority : undefined);
          // ...and the exit tears a small spall cone through the wound the round made.
          this._impactParticleCone(exitXw, exitZw, Math.atan2(ez, ex), 0.6, 18, 44, 6,
            0.2, 0.6, '#f6ead2', '#514c46', 1.6);
        }
      }
      if (isMortalBlowContact(p)) {
        if (!this._isReduced()) {
          // White core at the breach. Its life is authored to burn out as the overload flare
          // window (0.4 s) opens, so the two reads hand off instead of stacking.
          this._spawnSprite(SPR_FLASH, pos.x, 0.26, pos.z, _mortalBlowPlan.flashLife,
            _mortalBlowPlan.flashSize, _mortalBlowPlan.flashSize * 0.72, 0.92, 0,
            '#eaf6ff', 0, 0, 1.25, normalAngle);
        }
      }
      if (!this._isReduced()) {
        this._emitContactLight(
          contact, { x: pos.x, z: pos.z }, 'impact',
          { severity: isMortalBlowContact(p) ? 'mortal' : 'hull' },
          playerContact ? contactPriority : undefined,
        );
      }
    }
  },

  _onPresentationCue(p) {
    if (!this._scene || !p) return;
    if (p.id === 'inertFieldPass' || p.kind === 'inertFieldPass') {
      this._drawInertFieldPass(p);
      return;
    }
    if (p.id === 'thermal.mark' || p.kind === 'thermalMark') {
      this._drawThermalMark(p);
      return;
    }
    // The normalized cue retains measured subsystem identity before the generic adapter drops it.
    if (p.id === 'subsystem.disabled' || p.id === 'subsystem.restored') return;
    // Pin already owns its stake, cable and one retained source on these same receipts.
    if (p.id === 'massSeed.frameLock' || p.id === 'massSeed.collapse') return;
    if (p.lane === STRUCTURAL_FX_CUE_KIND || p.kind === STRUCTURAL_FX_CUE_KIND) {
      this._onArcadeStructuralPresentationCue(p);
      return;
    }
    // Cruise owns its directional travel grammar directly below. Keep the legacy cue receipt for
    // audio/contracts, but do not fan it back into the generic presentation particle family.
    if (typeof p.id === 'string' && p.id.startsWith('cruise.')) return;
    // These phases have an explicit retained surface owner. Do not stack the old generic
    // particle ring/flash on top; deny/interact and unknown field cues keep their normal route.
    if (typeof p.id === 'string' && p.id.startsWith('field.')) {
      const parts = p.id.split('.');
      if (fieldSignature(parts[1]) && (parts[2] === 'deploy' || parts[2] === 'collapse')) return;
    }
    // R3B owns release shape through the paired retained endpoints, destination annulus, and the
    // released body's actual-velocity streak. Keep the normalized cue for camera/audio/UI/caption
    // lanes, but never layer the generic tether ring/particle family over that causal handoff.
    if (typeof p.id === 'string' && p.id.startsWith('tether.release.')) return;
    const particlesRequested = budgetInt(p.particles);
    const lightsRequested = budgetInt(p.lights);
    if (particlesRequested <= 0 && lightsRequested <= 0) return;
    const pos = this._presentationPos(p);
    if (!pos) return;

    const style = this._presentationStyle(p);
    const radius = this._presentationRadius(p);
    const angle = this._dirAngle(p.direction, p.sourceId);
    const admissionPriority = normalizeVfxAdmissionPriority(p.admissionPriority);
    const particlesSpawned = particlesRequested > 0
      ? this._spawnPresentationParticles(
        p, pos, style, particlesRequested, angle, radius, admissionPriority,
      )
      : 0;
    if (particlesRequested > 0) {
      this._spawnPresentationSprite(p, pos, style, radius, admissionPriority);
    }

    const maxLights = Math.min(lightsRequested, this._LIGHT_NPOOL || 0);
    let lightsActivated = 0;
    for (let i = 0; i < maxLights; i++) {
      const off = i - (maxLights - 1) * 0.5;
      const dx = Math.cos(angle + Math.PI / 2) * off * radius * 0.35;
      const dz = Math.sin(angle + Math.PI / 2) * off * radius * 0.35;
      if (this._eventLight(
        { x: pos.x + dx, z: pos.z + dz },
        'cue',
        {
          color: style.lightColor || style.color0,
          peak: style.lightPeak,
          decay: style.lightDecay,
          distance: style.lightDistance,
          priority: admissionPriority,
        },
      )) {
        lightsActivated++;
      }
    }

    this._presentationCueCount++;
    this._presentationParticleCount += particlesSpawned;
    this._presentationLightCount += lightsActivated;
    this._lastPresentationCue = {
      id: p.id || null,
      lane: p.lane || null,
      material: p.material || 'unknown',
      particlesRequested,
      particlesSpawned,
      lightsRequested,
      lightsActivated,
      flashReduced: !!p.flashReduced,
      admissionPriority,
    };
  },

  // A body the field does not catch still touches the face. No ring around the body
  // (owner 2026-11-23): a compact cool glint + slip puff carry the read.
  _drawInertFieldPass(p) {
    const pos = (p && (p.position || p.pos)) || null;
    if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return;
    const radius = Math.max(1.5, Math.min(24, Number(p.radius) || 4));
    const ink = '#c5ccd4';
    const glint = this._spawnSprite(
      SPR_FLASH, pos.x, 0.16, pos.z, 0.24, radius * 0.24, radius * 0.85, 0.72, 0.0, ink, 0, 0, 2.2, 0,
    );
    const puff = this._spawnSprite(
      SPR_PUFF, pos.x, 0.08, pos.z, 0.32, radius * 0.18, radius * 0.62, 0.5, 0.0, ink, 0, 0, 1, 0,
    );
    this._lastInertFieldPass = {
      shape: glint ? 'glint' : null,
      puff: !!puff,
      bloomIndependent: true,
      lights: 0,
      opacity: glint ? glint.op0 : 0,
    };
  },

  // A burn or coolant patch reads as a soft combustion/vapor patch in its hue (no ring).
  _drawThermalMark(p) {
    const pos = (p && (p.position || p.pos)) || null;
    if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return;
    const radius = Math.max(1.5, Math.min(160, Number(p.radius) || 8));
    const life = Math.max(0.15, Math.min(4, Number(p.life) || 0.4));
    const ink = typeof p.color === 'string' && p.color
      ? p.color
      : (p.thermalKind === 'coolant' ? '#7ec8e8' : '#e85a20');
    const patch = this._spawnSprite(
      SPR_PUFF, pos.x, 0.16, pos.z, life, radius * 0.35, radius, 0.58, 0.0, ink, 0, 0, 1, 0,
    );
    this._lastThermalMark = {
      color: ink,
      life,
      radius,
      shape: patch ? 'patch' : null,
      lights: 0,
    };
  },

  _onDirectMiningPresentationCue(p) {
    const id = p && p.id || '';
    if (!id.startsWith('mining.')) return;
    if (isComposedMiningCue(id)) return;
    const tags = Array.isArray(p.tags) ? p.tags : [];
    if (id === 'mining.seam.quality') {
      if (tags.includes('on_seam')) {
        this._miningSeamPulseId = p.targetId;
        this._miningSeamPulseUntil = (this.state && worldNowFor(this.state) || 0) + 0.6;
      } else if (this._miningSeamPulseId === p.targetId) {
        this._miningSeamPulseId = null;
      }
      return;
    }
    if (!this._scene) return;
    const pos = this._posFrom(p, p.targetId);
    if (!pos) return;
    const target = this._ent(p.targetId);
    const radius = Math.max(4, target && target.radius || 8);
    if (id === 'mining.fracture.anticipation') {
      // The rock straining before it lets go: a hot stress line across the face, then a colder
      // hairline crack racing the same seam. Two narrow sheets, not two rings.
      const seam = Math.random() * Math.PI * 2;
      this._spawnSprite(SPR_COMBUSTION, pos.x, 0, pos.z, 0.5, radius * 0.45, radius * 1.12, 0.62, 0, '#ffb35c', 0, 0, 0.3, seam);
      this._spawnSprite(SPR_COMBUSTION, pos.x, 0, pos.z, 0.78, radius * 0.3, radius * 0.86, 0.38, 0, '#d7e6ff', 0, 0, 0.22, seam + 0.35);
      return;
    }
    if (id === 'mining.fracture.released') {
      // The break itself: a violent hot slab shearing off the face, then the cold dust cloud it
      // throws up. The slab is directional; the dust is not.
      const shear = Math.random() * Math.PI * 2;
      this._spawnSprite(SPR_COMBUSTION, pos.x, 0, pos.z, 0.42, radius * 0.7, radius * 2.6, 0.72, 0, '#ffb35c', 0, 0, 0.38, shear);
      this._spawnSprite(SPR_PUFF, pos.x, 0, pos.z, 0.85, radius * 0.65, radius * 2.1, 0.34, 0, '#d7e6ff', 0, 0);
      return;
    }
    if (id === 'mining.rich_core.exposed') {
      // The vein showing through: a bright seam of ore light, then a colder halo bleeding out of
      // it. The seam is a narrow sheet along the fracture, not a ring.
      const seam = Math.random() * Math.PI * 2;
      this._spawnSprite(SPR_COMBUSTION, pos.x, 0, pos.z, 0.7, radius * 0.3, radius * 1.5, 0.82, 0, '#8d66ff', 0, 0, 0.28, seam);
      this._spawnSprite(SPR_COMBUSTION, pos.x, 0, pos.z, 1.0, radius * 0.18, radius * 1.05, 0.58, 0, '#d7e6ff', 0, 0, 0.2, seam + 0.5);
      this._eventLight({ x: pos.x, z: pos.z }, 'vein');
      return;
    }
    if (id === 'mining.rich_core.charge') {
      // The core sucking light in before it blows: a cold sheet collapsing into the seam.
      const seam = Math.random() * Math.PI * 2;
      this._spawnSprite(SPR_COMBUSTION, pos.x, 0, pos.z, 0.75, radius * 0.78, radius * 0.34, 0.62, 0, '#d7e6ff', 0, 0, 0.3, seam);
      return;
    }
    if (id === 'mining.rich_core.completed') {
      // The payout: two hot slabs of ore light shearing out of the core, then the shard burst.
      const seam = Math.random() * Math.PI * 2;
      this._spawnSprite(SPR_COMBUSTION, pos.x, 0, pos.z, 0.58, radius * 0.25, radius * 2.2, 0.9, 0, '#8d66ff', 0, 0, 0.32, seam);
      this._spawnSprite(SPR_COMBUSTION, pos.x, 0, pos.z, 0.82, radius * 0.18, radius * 1.55, 0.7, 0, '#d7e6ff', 0, 0, 0.24, seam + 0.6);
      this._c0.set('#d7e6ff'); this._c1.set('#8d66ff');
      const count = Math.max(6, Math.min(12, Math.round(8 * (this._burst || 1))));
      for (let k = 0; k < count; k++) {
        const a = Math.random() * Math.PI * 2;
        const speed = 7 + Math.random() * 12;
        this._spawnParticle(pos.x, pos.z, Math.cos(a) * speed, Math.sin(a) * speed,
          0.65 + Math.random() * 0.3, 3.0, 0.45, this._c0, this._c1, 1.6, 0, 3 + Math.random() * 4);
      }
      this._eventLight({ x: pos.x, z: pos.z }, 'vein', { severity: 'payout' });
      return;
    }
    if (id === 'mining.rich_core.fizzle') {
      // The core dying: a red sheet collapsing into nothing, not a ring shrinking.
      const seam = Math.random() * Math.PI * 2;
      this._spawnSprite(SPR_COMBUSTION, pos.x, 0, pos.z, 0.55, radius * 1.1, radius * 0.2, 0.54, 0, '#ff5c5c', 0, 0, 0.35, seam);
      return;
    }
    if (id === 'mining.chunk.tether_required') {
      // The chunk hanging there, too big to pull free: a hot sheet straining against the rock.
      const seam = Math.random() * Math.PI * 2;
      this._spawnSprite(SPR_COMBUSTION, pos.x, 0, pos.z, 0.82, radius * 0.9, radius * 1.35, 0.58, 0, '#ffb35c', 0, 0, 0.4, seam);
    }
  },

  _onDirectTravelPresentationCue(p) {
    const id = p && p.id || '';
    if (!id.startsWith('travel.') || id.startsWith('travel.cruise.')) return;
    if (isComposedTravelCue(id)) return;
    if (!this._scene) return;
    const player = this.helpers && this.helpers.player ? this.helpers.player() : this._ent(this.state.playerId);
    const pos = p.position || this._posFrom(p, p.targetId ?? p.sourceId) || (player && player.pos);
    if (!pos) return;
    const reduced = this._isReduced();
    const payload = p.payload || {};
    const heading = Number.isFinite(payload.heading)
      ? payload.heading
      : (player && Number.isFinite(player.rot) ? player.rot : 0);
    const supplied = p.direction;
    const dx = supplied && Number.isFinite(supplied.x) ? supplied.x : Math.cos(heading);
    const dz = supplied && Number.isFinite(supplied.z) ? supplied.z : Math.sin(heading);
    const palette = this._travelPalette(p.tags);
    const critical = id === 'travel.interdiction.triggered' || id === 'travel.jump.failed';
    if (reduced && !critical) {
      this._spawnSprite(SPR_COMBUSTION, pos.x, 0, pos.z, 0.48, 4, 11, 0.24, 0, palette.primary, dx * 2, dz * 2, 0.5, Math.atan2(dz, dx));
      return;
    }

    if (id === 'travel.gate.approach') {
      // Gate approach is a lane of guide chevrons, not a stack of rings: the gate's machinery is
      // already there, so the cue points the way down the throat instead of radiating.
      for (let i = 0; i < 3; i++) {
        const offset = 10 + i * 9;
        this._spawnSprite(SPR_COMBUSTION, pos.x - dx * offset, 0, pos.z - dz * offset,
          0.58 + i * 0.12, 4 + i, 9 + i * 2, 0.5 - i * 0.1, 0, i === 0 ? '#39d0ff' : '#d7e6ff',
          dx * 5, dz * 5, 0.42, Math.atan2(dz, dx));
      }
      return;
    }
    if (id === 'travel.corridor.continuity') {
      // Corridor continuity is the current flowing along the lane: three elongated streaks
      // drifting down-heading, so the player reads "keep going this way", not "something pulsed".
      for (let i = -1; i <= 1; i++) {
        const along = i * 10;
        this._spawnSprite(SPR_COMBUSTION, pos.x + dx * along, 0, pos.z + dz * along,
          0.55 + (i + 1) * 0.08, 3.5, 7.5, 0.2 + (i + 1) * 0.08, 0, palette.primary,
          dx * 5, dz * 5, 0.3, Math.atan2(dz, dx));
      }
      return;
    }
    if (id === 'travel.jump.aligning') {
      // Alignment is a collapse, not an expansion: the world squeezes into the jump point, so the
      // sheets converge inward and tighten their aspect as the drive locks on.
      this._spawnSprite(SPR_COMBUSTION, pos.x, 0, pos.z, 0.72, 16, 6, 0.55, 0, '#39d0ff', 0, 0, 0.5, Math.atan2(dz, dx));
      this._spawnSprite(SPR_COMBUSTION, pos.x, 0, pos.z, 0.92, 24, 9, 0.3, 0, '#d7e6ff', 0, 0, 0.38, Math.atan2(dz, dx) + Math.PI / 2);
      return;
    }
    if (id === 'travel.jump.commit_window') {
      // The commit window is a hot blade ahead of the bow — the one moment the player can still
      // abort, so it reads as a narrow door, not another ring.
      this._spawnSprite(SPR_COMBUSTION, pos.x, 0, pos.z, 0.48, 13, 5, 0.68, 0, '#ffb35c', dx * 4, dz * 4, 0.36, Math.atan2(dz, dx));
      return;
    }
    if (id === 'travel.jump.committed') {
      this._spawnTravelVectorWake(pos, dx, dz, 24, '#d7e6ff', '#39d0ff', 78, 1.15);
      this._spawnSprite(SPR_COMBUSTION, pos.x + dx * 5, 0, pos.z + dz * 5, 1.18, 4, 24, 0.58, 0, '#39d0ff', dx * 18, dz * 18, 0.3, Math.atan2(dz, dx));
      return;
    }
    if (id === 'travel.transition.continuity') {
      this._spawnSprite(SPR_COMBUSTION, pos.x - dx * 8, 0, pos.z - dz * 8, 1.18, 14, 3, 0.38, 0, '#d7e6ff', dx * 22, dz * 22, 0.34, Math.atan2(dz, dx));
      // Nose-to-tail cyan sweep across the hull while the ship crosses the throat (feature 19).
      if (!reduced) { this._transitSweepT = 0; this._transitSweepSpawned = 0; }
      return;
    }
    if (id === 'travel.arrival.oriented') {
      this._spawnTravelVectorWake(pos, dx, dz, reduced ? 5 : 12, palette.secondary, palette.primary, 38, 0.62);
      this._spawnSprite(SPR_COMBUSTION, pos.x + dx * 8, 0, pos.z + dz * 8, 0.68, 4, 16, 0.52, 0, palette.primary, dx * 6, dz * 6, 0.4, Math.atan2(dz, dx));
      return;
    }
    if (id === 'travel.arrival.sector_identity') {
      this._spawnSprite(SPR_COMBUSTION, pos.x, 0, pos.z, 0.9, 7, 24, 0.38, 0, palette.primary, 0, 0, 0.55, Math.atan2(dz, dx));
      return;
    }
    if (id === 'travel.discovery.mapped') {
      // Discovery already owns the map/toast/postcard receipt. Keep this semantic cue visual-silent
      // so arrival remains one readable world-space beat instead of another concentric ring.
      return;
    }
    if (id === 'travel.interdiction.triggered') {
      // Interdiction is a wall, not a wave: the danger slams shut across the heading, so the
      // compression sheets collapse inward instead of blooming outward.
      this._spawnSprite(SPR_COMBUSTION, pos.x, 0, pos.z, 0.6, 26, 8, reduced ? 0.44 : 0.72, 0, '#ff5c5c', 0, 0, 0.5, Math.atan2(dz, dx) + Math.PI / 2);
      this._spawnSprite(SPR_COMBUSTION, pos.x, 0, pos.z, 0.82, 34, 12, reduced ? 0.26 : 0.42, 0, '#ffb35c', 0, 0, 0.42, Math.atan2(dz, dx) + Math.PI / 2);
      this._spawnTravelVectorWake(pos, -dx, -dz, reduced ? 4 : 10, '#ffb35c', '#ff5c5c', 34, 0.54);
      return;
    }
    if (id === 'travel.jump.failed') {
      // A failed jump is the drive tearing, not a shockwave: two ragged sheets flare and die.
      this._spawnSprite(SPR_COMBUSTION, pos.x, 0, pos.z, 0.58, 14, 4, reduced ? 0.4 : 0.62, 0, '#ff5c5c', 0, 0, 0.55, Math.atan2(dz, dx));
      this._spawnSprite(SPR_COMBUSTION, pos.x, 0, pos.z, 0.8, 20, 7, reduced ? 0.2 : 0.3, 0, '#ffb35c', 0, 0, 0.45, Math.atan2(dz, dx) + Math.PI / 2);
      return;
    }
    if (id === 'travel.recovery.resumed') {
      this._spawnSprite(SPR_COMBUSTION, pos.x, 0, pos.z, 0.72, 4, 17, 0.44, 0, '#39d0ff', dx * 3, dz * 3, 0.4, Math.atan2(dz, dx));
      return;
    }
    if (id === 'travel.aftermath.contested') {
      // The immediately preceding interdiction receipt owns the danger compression rings.
      return;
    }
    if (id === 'travel.aftermath.clear') {
      this._spawnSprite(SPR_COMBUSTION, pos.x, 0, pos.z, 0.82, 5, 20, 0.32, 0, palette.secondary, 0, 0, 0.6, Math.atan2(dz, dx));
    }
  },

  // Drop-in arrival read (inf-drop-in-read). The sim already publishes the arrival truth —
  // spawnContext producers mean "arrived from elsewhere mid-session", and SF-053 ingress squads
  // materialize with nose and velocity still carrying them down the lane. This is the read the
  // player never had: WHERE they came in and THAT they are new here, at gameplay camera.
  // Sprites age on the presentation clock (presFrameDt — sim-scaled), so a frozen sim freezes
  // the beat; eligibility lives in arrivalRead.js (pure, headless-tested).
  _onShipDropIn(p) {
    const entity = p && p.entity;
    const plan = arrivalReadForSpawn(entity, {
      simTime: this._causeNow(),
      sectorEnteredAtT: this._dropInEnteredAtT,
      playerPos: this._playerPos(),
      playerId: this.state && this.state.playerId,
      reducedMotion: this._isReduced(),
    });
    if (!plan) return;
    const pal = this._factionPalette(entity.factionId || (entity.data && entity.data.factionId));
    const primary = (pal && pal.primary) || '#39d0ff';
    const secondary = (pal && pal.secondary) || '#d7e6ff';
    const dx = Math.cos(plan.headingRad);
    const dz = Math.sin(plan.headingRad);
    const r = plan.radius;
    // The arrival flash: one hard punch at the drop point, faction-tinted. No ring — the
    // travel grammar keeps arrival a single readable world-space beat.
    this._spawnSprite(SPR_FLASH, plan.x, 0.4, plan.z, ARRIVAL_FLASH_LIFE_S,
      r * 1.6, r * 4.2, 0.9, 0, primary, 0, 0, 1, plan.headingRad);
    // The door it came through: thin sheets perpendicular to the lane, at the drop point.
    for (let i = 0; i < plan.sheets; i++) {
      const along = (i - (plan.sheets - 1) / 2) * r * 1.3;
      this._spawnSprite(SPR_COMBUSTION, plan.x + dx * along, 0.1, plan.z + dz * along,
        ARRIVAL_SHEET_LIFE_S, r * 0.9, r * 2.6, 0.3, 0, secondary, 0, 0, 0.38,
        plan.headingRad + Math.PI / 2);
    }
    // The lane it flew in on: a wake still streaming behind the hull down its inbound heading.
    this._spawnTravelVectorWake({ x: plan.x, z: plan.z }, dx, dz,
      plan.wakeCount, secondary, primary, plan.wakeSpeed, ARRIVAL_STREAK_LIFE_S);
    // The brake: one flare at the tail washing against travel while the drive kills ingress speed.
    this._spawnSprite(SPR_COMBUSTION, plan.x - dx * r * 1.1, 0.2, plan.z - dz * r * 1.1,
      ARRIVAL_BRAKE_LIFE_S, r * 0.5, r * 1.8, plan.brakeOpacity, 0, primary,
      -dx * 8, -dz * 8, 0.4, plan.headingRad);
    // The picture lights its surroundings for the one moment the hull is still slow.
    this._eventLight({ x: plan.x, z: plan.z }, 'impact', { color: primary, peak: 3.4, decay: 7, distance: 190 });
  },

  _travelPalette(tags) {
    const list = Array.isArray(tags) ? tags : [];
    if (list.includes('palette_belt')) return { primary: '#ffb35c', secondary: '#d7e6ff' };
    if (list.includes('palette_fringe')) return { primary: '#ff5c5c', secondary: '#ffb35c' };
    if (list.includes('palette_anomaly')) return { primary: '#8d66ff', secondary: '#54ffb0' };
    return { primary: '#39d0ff', secondary: '#d7e6ff' };
  },

  _spawnTravelVectorWake(pos, dx, dz, count, color0, color1, speed, life) {
    this._c0.set(color0);
    this._c1.set(color1);
    const nx = -dz;
    const nz = dx;
    for (let i = 0; i < count; i++) {
      const row = i % 5;
      const lateral = (row - 2) * 1.7;
      const behind = 4 + Math.floor(i / 5) * 3.2;
      const x = pos.x - dx * behind + nx * lateral;
      const z = pos.z - dz * behind + nz * lateral;
      const stride = speed * (0.72 + row * 0.06);
      this._spawnParticle(x, z, dx * stride, dz * stride, life, 2.1, 0, this._c0, this._c1, 0.7, 0, 0);
    }
  },

  _presentationPos(p) {
    const pos = this._posFrom(p, p.targetId ?? p.sourceId);
    if (pos) return pos;
    const player = this._ent(this.state && this.state.playerId);
    return player ? player.pos : null;
  },

  _presentationRadius(p) {
    const e = this._ent(p && p.targetId);
    const base = (e && e.radius) || 8;
    const mag = Math.max(1, Math.min(6, Number(p && p.magnitude) || 1));
    return Math.max(4, base * (0.7 + Math.log2(mag + 1) * 0.18));
  },

  _spawnPresentationSprite(p, pos, style, radius, admissionPriority) {
    const reduced = !!(p && p.flashReduced);
    // No rings around things (owner 2026-11-23): downgrade any SPR_RING/SPR_FRESNEL presentation
    // request to a compact flash or puff so impacts, shields, and breaks never paint circles.
    const rawKind = reduced ? SPR_PUFF : style.spriteKind;
    const kind = (rawKind === SPR_RING || rawKind === SPR_FRESNEL) ? SPR_FLASH : rawKind;
    const opacity = reduced ? Math.min(style.spriteOpacity, 0.38) : style.spriteOpacity;
    this._spawnSprite(
      kind, pos.x, 0, pos.z, Math.min(style.spriteLife, kind === SPR_FLASH ? 0.24 : style.spriteLife),
      radius * style.spriteSize0, radius * style.spriteSize1 * (kind === SPR_FLASH ? 0.75 : 1),
      opacity, 0.0, style.color0, 0, 0, kind === SPR_FLASH ? 1.8 : 1, null, admissionPriority,
    );
  },

  _spawnPresentationParticles(p, pos, style, requested, angle, radius, admissionPriority) {
    const burst = this._burst || 1;
    const count = Math.max(1, Math.min(requested, Math.round(requested * burst)));
    this._c0.set(style.color0);
    this._c1.set(style.color1);
    const radial = style.radial || (p && p.id && (p.id.includes('shield') || p.id.includes('signal') || p.id.includes('branch')));
    let spawned = 0;
    for (let k = 0; k < count; k++) {
      const a = radial ? Math.random() * Math.PI * 2 : angle + (Math.random() - 0.5) * style.spread;
      const sp = style.speed0 + Math.random() * style.speedJitter;
      const dist = radial ? Math.random() * radius * 0.45 : (Math.random() - 0.5) * radius * 0.35;
      const sx = pos.x + Math.cos(a) * dist;
      const sz = pos.z + Math.sin(a) * dist;
      const slot = this._spawnParticle(
        sx, sz,
        Math.cos(a) * sp, Math.sin(a) * sp,
        style.life0 + Math.random() * style.lifeJitter,
        style.size0, style.size1,
        this._c0, this._c1,
        style.drag,
        style.y, style.vy,
        0, 0, admissionPriority,
      );
      if (slot != null) spawned++;
    }
    return spawned;
  },

  _presentationStyle(p) {
    const id = (p && p.id) || '';
    const lane = (p && p.lane) || '';
    // Hull-burst cues (systems/hullBurst.js): a directional white-hot flare in the burst type's own colour
    // (cold blue gravity, orange lance, green grip), cast along the wedge. Not the default violet ring.
    if (lane === 'hullburst' || id.startsWith('hullburst.')) {
      const tint = id === 'hullburst.lance' ? '#ff8a3d' : id === 'hullburst.catch' ? '#79f0c8' : '#7f9cff';
      return presentationStyle('#ffffff', tint, id === 'hullburst.ignite' ? SPR_FLASH : SPR_RING, {
        echoRing: true, spread: 0.55, lightPeak: 5.5, lightDistance: 210, speed0: 64, speedJitter: 84,
        life0: 0.28, lifeJitter: 0.2, size0: 2.3, spriteLife: 0.3, spriteSize0: 0.4, spriteSize1: 3.1, spriteOpacity: 0.9,
      });
    }
    if (id === 'combat.near_miss' || lane.includes('combat_near_miss')) {
      return presentationStyle('#d7e6ff', '#ffb35c', SPR_FLASH, {
        spread: 0.18,
        lightPeak: 0,
        lightDistance: 0,
        speed0: 52,
        speedJitter: 20,
        life0: 0.18,
        lifeJitter: 0.08,
        size0: 0.8,
        size1: 0.08,
        spriteLife: 0.12,
        spriteSize0: 0.25,
        spriteSize1: 1.5,
        spriteOpacity: 0.5,
      });
    }
    if (id === 'shield.collapse' || lane.includes('shield')) {
      return presentationStyle('#ffffff', '#66ccff', SPR_FRESNEL, { radial: true, echoRing: true, lightPeak: 6.0, lightDistance: 220, speed0: 24, speedJitter: 44, size0: 2.1 });
    }
    if (id === 'subsystem.disabled' || lane.includes('subsystem')) {
      return presentationStyle('#fff4c0', '#ff8a30', SPR_FLASH, { spread: 1.35, lightPeak: 3.2, lightDistance: 120, speed0: 34, speedJitter: 34, size0: 1.8 });
    }
    if (id === 'tether.break' || lane.includes('tether_break')) {
      return presentationStyle('#ffffff', '#5fe0ff', SPR_RING, { echoRing: true, lightPeak: 5.0, lightDistance: 190, speed0: 46, speedJitter: 58, size0: 2.4 });
    }
    // Massline force cues MUST sit above the generic tether.* catch-all: whip_impact id is
    // `tether.whip_impact` and would otherwise return the mild cyan ring instead of neon force.
    // UVP neon pass: force cues scale above hull-neutral via resolveForceNeonScale.
    if (id === 'tether.whip_impact' || lane.includes('whip_impact') || (lane.includes('whip') && !lane.includes('tether_break'))) {
      const neon = resolveForceNeonScale('whip', this._forceNeonMetrics({
        severity: p && p.magnitude != null ? Number(p.magnitude) / 100 : 0.6,
        rating: p && (p.rating || (Array.isArray(p.tags) ? p.tags.find((t) => t === 'crushing' || t === 'solid' || t === 'glance') : null)),
      }));
      return presentationStyle('#ffffff', '#ff8a40', SPR_FLASH, {
        radial: true,
        lightPeak: 3.4 * neon.lightPeak,
        lightDistance: 160 + neon.coreWhite * 50,
        speed0: 48 * neon.particleBoost,
        speedJitter: 52,
        life0: 0.28,
        size0: 1.9 * neon.energy * 0.5,
        size1: 0.12,
        drag: 1.2,
        spriteOpacity: Math.min(1, 0.7 * neon.energy),
        forceNeonKind: 'whip',
        forceNeonEnergy: neon.energy,
        forceNeonLightPeak: neon.lightPeak,
      });
    }
    if (id === 'massline.throw' || lane.includes('massline_throw')) {
      const neon = resolveForceNeonScale('throw', this._forceNeonMetrics());
      return presentationStyle('#fff8e8', '#ffb347', SPR_FLASH, {
        spread: 0.35,
        lightPeak: 4.2 * neon.lightPeak,
        lightDistance: 170 + neon.coreWhite * 40,
        speed0: 58 * neon.particleBoost,
        speedJitter: 44,
        size0: 2.0 * (0.9 + neon.coreWhite * 0.35),
        size1: 0.15,
        spriteOpacity: Math.min(1, 0.72 * neon.energy),
        forceNeonKind: 'throw',
        forceNeonEnergy: neon.energy,
        forceNeonLightPeak: neon.lightPeak,
      });
    }
    if (id === 'ship.tumble' || lane.includes('massline_tumble') || id === 'ship.tumble.recover') {
      const neon = resolveForceNeonScale('tumble', this._forceNeonMetrics({
        rcsThrash: lane.includes('recover') ? 0.2 : 0.65,
      }));
      return presentationStyle('#fff2d6', '#ff9a42', SPR_FLASH, {
        radial: false,
        spread: 1.4,
        lightPeak: 2.2 * neon.lightPeak,
        lightDistance: 105,
        speed0: 32 * neon.particleBoost,
        speedJitter: 44,
        life0: 0.24,
        lifeJitter: 0.14,
        size0: 1.15 * neon.energy * 0.5,
        size1: 0.1,
        spriteLife: 0.14,
        spriteSize0: 0.28,
        spriteSize1: 1.35,
        spriteOpacity: 0.55,
        drag: 2.2,
        forceNeonKind: 'tumble',
        forceNeonEnergy: neon.energy,
        forceNeonLightPeak: neon.lightPeak,
      });
    }
    if (id.startsWith('tether.') || lane.includes('tether')) {
      return presentationStyle('#dffcff', '#2bb7ff', SPR_RING, { lightPeak: 3.0, lightDistance: 140, speed0: 28, speedJitter: 30, size0: 1.8 });
    }
    // SF-10 vector-mine detonation — a fast cool-blue radial SHOVE (an impulse front driven outward),
    // deliberately a punch-flash burst rather than a primary ring (graphics-checkpoint reject list),
    // and distinct from the impulse charge's rings and the red tumble puff.
    if (id === 'combat.vectorMine.detonate') {
      return presentationStyle('#e6f2ff', '#5aa0ff', SPR_FLASH, { radial: true, lightPeak: 3.2, lightDistance: 170, speed0: 52, speedJitter: 40, life0: 0.32, size0: 1.8, size1: 0.2, drag: 1.1 });
    }
    // Hull-burst shockwave sweep — the wave the blast shove belongs to. A broad, slow,
    // cool-white ring racing the sim front outward (echoRing repeats it), so the eye reads
    // one expanding pressure front rather than a fireball; objects flash as the ring
    // overtakes them via combat:shockwavePass.
    if (id === 'combat.shockwaveSweep') {
      return presentationStyle('#eef6ff', '#8fb6ff', SPR_RING, {
        radial: true, echoRing: true, lightPeak: 2.2, lightDistance: 190,
        speed0: 64, speedJitter: 46, life0: 0.5, size0: 2.2, size1: 0.3, drag: 0.9,
      });
    }
    // SF-10 RCS-disruptor tell — small, fast ion-blue sparks skittering off the hull (attitude
    // drift), a punch-flash spark spray distinct from both the tumble puff and the mine shove.
    if (id === 'ship.rcsDisrupt') {
      return presentationStyle('#d8f4ff', '#5f8cff', SPR_FLASH, { radial: true, lightPeak: 1.8, lightDistance: 90, speed0: 30, speedJitter: 46, life0: 0.3, size0: 0.9, size1: 0.1, drag: 1.6 });
    }
    if (lane.includes('pod_beacon') || id.includes('objective')) {
      return presentationStyle('#fff0a8', '#ffcc44', SPR_RING, { radial: true, echoRing: true, lightPeak: 3.4, lightDistance: 160, speed0: 18, speedJitter: 22, life0: 0.45 });
    }
    if (lane.includes('comms')) {
      return presentationStyle('#e6fbff', '#5fd7ff', SPR_PUFF, { radial: true, lightPeak: 0, lightDistance: 0, speed0: 10, speedJitter: 18, life0: 0.55, size0: 1.7, size1: 0.2, drag: 0.9 });
    }
    if (lane.includes('branch') || id.includes('branch')) {
      return presentationStyle('#fff8d8', '#f5d06f', SPR_RING, { radial: true, echoRing: true, lightPeak: 4.0, lightDistance: 180, speed0: 18, speedJitter: 32, life0: 0.5 });
    }
    // Rated cluster detonation — the whole clump cooked off at once. A hot detonation punch,
    // deliberately NOT the well's cool cyan sink pulse: this is the ammunition going off.
    if (id.startsWith('fields.cluster')) {
      return presentationStyle('#ffffff', '#ff8a40', SPR_FLASH, {
        radial: true,
        lightPeak: 4.2,
        lightDistance: 200,
        speed0: 56,
        speedJitter: 48,
        life0: 0.34,
        size0: 2.2,
        size1: 0.15,
        drag: 1.1,
      });
    }
    // PQ-012 field deploy/collapse event beats (one-shot punch, NOT the continuous identity — that
    // is the swept force surfaces in _updateFieldGeometry). Distinct per kind; the boundary/direction
    // read lives in the continuous surfaces, so these are brief state-change pulses only.
    if (lane === 'field' || id.startsWith('field.')) {
      if (id.startsWith('field.repulsor')) {
        return presentationStyle('#fff2d0', '#ffb35c', SPR_FLASH, { radial: true, lightPeak: 2.6, lightDistance: 150, speed0: 62, speedJitter: 40, life0: 0.3, size0: 1.8, size1: 0.2, drag: 1.2 });
      }
      if (id.startsWith('field.cone')) {
        return presentationStyle('#eaffff', '#39d0ff', SPR_FLASH, { spread: 0.4, lightPeak: 2.0, lightDistance: 130, speed0: 54, speedJitter: 30, life0: 0.28, size0: 1.5, size1: 0.15 });
      }
      // well — cool inward cyan sink pulse
      return presentationStyle('#a6f0ff', '#39d0ff', SPR_FLASH, { radial: true, lightPeak: 2.8, lightDistance: 150, speed0: 40, speedJitter: 46, life0: 0.32, size0: 1.6, size1: 0.2, drag: 1.1 });
    }
    return presentationStyle('#ffffff', '#b060ff', SPR_RING, { radial: true, lightPeak: 3.2, lightDistance: 150, speed0: 18, speedJitter: 32 });
  },

  _collisionPairKey(aId, bId, payload = null) {
    // physics:impact carries the pre-joined key; only build the string when absent.
    if (payload && typeof payload.pairKey === 'string') return payload.pairKey;
    const a = String(aId);
    const b = String(bId);
    return a < b ? `${a}\u0000${b}` : `${b}\u0000${a}`;
  },

  _boundedCollisionTickWrite(map, key, tick) {
    if (!map) return;
    if (!map.has(key) && map.size >= COLLISION_PRESENTATION_CACHE_CAP) {
      const oldest = map.keys().next();
      if (!oldest.done) map.delete(oldest.value);
    }
    map.set(key, tick);
  },

  _admitLowCollisionContact(p) {
    if (!this._collisionContactTicks) this._collisionContactTicks = new Map();
    const tick = Number.isFinite(p && p.tick)
      ? Math.max(0, Math.trunc(p.tick))
      : Math.max(0, Math.trunc(this.state && this.state.tick || 0));
    if (Number.isFinite(this._collisionPresentationTick) && this._collisionPresentationTick >= 0
      && tick < this._collisionPresentationTick) {
      // A simulation restart/load can move tick backwards before its boundary event reaches render.
      // Old cooldowns, medium tokens and tick-keyed contact receipts belong to the prior epoch.
      this._collisionContactTicks.clear();
      if (this._collisionMediumTicks) this._collisionMediumTicks.clear();
      if (this._contactReceipts) this._contactReceipts.clear();
    }
    this._collisionPresentationTick = tick;
    const key = this._collisionPairKey(p && p.aId, p && p.bId, p);
    const previous = this._collisionContactTicks.get(key);
    if (Number.isFinite(previous) && tick - previous < CONTACT_SPARK_COOLDOWN_TICKS) return false;
    const playerId = this.state && this.state.playerId;
    const isPlayerContact = playerId != null && (p?.aId === playerId || p?.bId === playerId);
    if (!isPlayerContact) {
      if (this._ambientCollisionTick !== tick) {
        this._ambientCollisionTick = tick;
        this._ambientCollisionCount = 0;
      }
      if (this._ambientCollisionCount >= 4) return false;
      this._ambientCollisionCount += 1;
    }
    this._boundedCollisionTickWrite(this._collisionContactTicks, key, tick);
    return true;
  },

  _rememberMediumCollision(p) {
    if (!this._collisionMediumTicks) this._collisionMediumTicks = new Map();
    const tick = Number.isFinite(p && p.tick)
      ? Math.max(0, Math.trunc(p.tick))
      : Math.max(0, Math.trunc(this.state && this.state.tick || 0));
    const key = this._collisionPairKey(p && p.targetId, p && p.otherId);
    this._boundedCollisionTickWrite(this._collisionMediumTicks, key, tick);
  },

  _consumeMediumCollision(p) {
    if (!this._collisionMediumTicks) return false;
    const tick = Number.isFinite(p && p.tick)
      ? Math.max(0, Math.trunc(p.tick))
      : Math.max(0, Math.trunc(this.state && this.state.tick || 0));
    const key = this._collisionPairKey(p && p.targetId, p && p.otherId);
    if (this._collisionMediumTicks.get(key) !== tick) return false;
    this._collisionMediumTicks.delete(key);
    return true;
  },

  _resetCollisionPresentation() {
    if (this._collisionContactTicks) this._collisionContactTicks.clear();
    if (this._collisionMediumTicks) this._collisionMediumTicks.clear();
    if (this._contactReceipts) this._contactReceipts.clear();
    this._collisionPresentationTick = -1;
    this._ambientCollisionTick = -1;
    this._ambientCollisionCount = 0;
  },

  _collisionContactAxis(p) {
    let nx = Number(p && p.normal && p.normal.x);
    let nz = Number(p && p.normal && p.normal.z);
    if (!Number.isFinite(nx) || !Number.isFinite(nz) || Math.hypot(nx, nz) < 1e-8) {
      const a = this.state && this.state.entities && this.state.entities.get(p && p.aId);
      const b = this.state && this.state.entities && this.state.entities.get(p && p.bId);
      nx = Number(a && a.pos && a.pos.x) - Number(b && b.pos && b.pos.x);
      nz = Number(a && a.pos && a.pos.z) - Number(b && b.pos && b.pos.z);
    }
    const length = Math.hypot(nx, nz);
    if (!(length > 1e-8)) return 0;
    nx /= length;
    nz /= length;
    // SG-02 contact normals are axes, not signed outward directions. Canonicalize the axis so
    // swapping either collider (and therefore normal sign) cannot reverse presentation grammar.
    if (nx < -1e-8 || (Math.abs(nx) <= 1e-8 && nz < 0)) { nx = -nx; nz = -nz; }
    if (Math.abs(nx) < 1e-12) nx = 0;
    if (Math.abs(nz) < 1e-12) nz = 0;
    return Math.atan2(nz, nx);
  },

  // A collision receipt names a PAIR (aId/bId, or targetId/otherId), not an attacker/target. The
  // player's side is read from whichever slot carries the player id, so a player ram is
  // player-caused and a player hit is player-target — both outrank ambient NPC/terrain scrapes.
  // A receipt that already names a victim and its other body keeps that truthful relation; only
  // the unordered aId/bId pair needs the player moved onto the actor side.
  // Reused scratch: a collision must not allocate a cue wrapper.
  _collisionAdmission(p, severity) {
    const cue = this._collisionAdmissionCue || (this._collisionAdmissionCue = {
      sourceId: null,
      targetId: null,
      pos: null,
      severity: 0.5,
    });
    const a = p && (p.aId ?? p.otherId ?? p.targetId);
    const b = p && (p.bId ?? p.targetId ?? p.otherId);
    const rolePair = !!(p && p.otherId != null && p.targetId != null);
    const playerId = this.state && this.state.playerId;
    const swap = !rolePair && playerId != null && b === playerId && a !== playerId;
    cue.sourceId = (swap ? b : a) ?? null;
    cue.targetId = (swap ? a : b) ?? null;
    cue.pos = p && p.pos ? p.pos : null;
    cue.severity = Number.isFinite(severity) ? severity : 0.5;
    const admission = deriveVfxAdmissionMetadata(cue, this.state);
    // A player ram / a collision landing on the player is a player-facing contact, not ambient
    // scrape: floor its band above the authored collision preset so the pooled light and the
    // structural sheet speak for the body the player is actually in or aiming at.
    if (isPlayerFacingVfxAdmission(admission)) {
      admission.admissionPriority = Math.max(
        admission.admissionPriority, PLAYER_FACING_CONTACT_PRIORITY_FLOOR,
      );
    }
    return admission;
  },

  _collisionPatternSerial(p) {
    let hash = Math.trunc(Number(p && p.tick) || Number(this.state && this.state.tick) || 0);
    // physics:impact already carries the joined pair string — one pass instead of two
    // String() coercions plus a channel loop per emitted contact.
    if (p && typeof p.pairKey === 'string') {
      const text = p.pairKey;
      for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
      return hash | 0;
    }
    for (let channel = 0; channel < 2; channel++) {
      const value = channel === 0
        ? p && (p.aId ?? p.targetId)
        : p && (p.bId ?? p.otherId);
      const text = String(value);
      for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
    }
    return hash | 0;
  },

  _causeNow() {
    return Number.isFinite(this.state && worldNowFor(this.state)) ? worldNowFor(this.state) : (this._t || 0);
  },

  _ensureCauseMarks() {
    if (this._causeMarks || !this._scene) return this._causeMarks || null;
    this._causeMarks = new CauseMarkLayer(this._scene, (x, z, out) => this._toLocalXZ(x, z, out));
    this._causeSectorId = this.state && this.state.sectorId;
    return this._causeMarks;
  },

  _spectacleGate(kind, x, z) {
    if (!this._spectacle) this._spectacle = createSpectacleBook();
    return spectacleFor(this._spectacle, kind, this._causeNow(), x, z, this._isReduced());
  },

  _updateCauseMarks() {
    const layer = this._causeMarks || this._ensureCauseMarks();
    if (!layer) return;
    const sector = this.state && this.state.sectorId;
    if (sector !== this._causeSectorId) {
      this._causeSectorId = sector;
      layer.clear();
    }
    const entities = this.state && this.state.entities;
    const now = this._causeNow();
    if (entities && typeof entities.get === 'function') {
      bindKillStreak(layer.handoff, entities, now, indexedTypeScan(this.state, 'wrecks'));
    }
    this._causeEntityResolver ||= (id, generation) => collisionVisualEntity(this, id, generation);
    layer.update(now, this._causeEntityResolver, this._isReduced(), entities);
  },

  _noteHullScarFromContact(p, tx, tz, severity) {
    const layer = this._ensureCauseMarks();
    if (!layer || !p || !p.pos) return;
    const ids = [p.aId, p.bId, p.targetId, p.otherId];
    let hull = null;
    let generation = null;
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      if (id == null) continue;
      const life = (id === p.targetId ? p.targetGeneration : id === p.otherId ? p.otherGeneration : null)
        ?? (id === p.aId ? p.aGeneration : id === p.bId ? p.bGeneration : null);
      const ent = collisionVisualEntity(this, id, life);
      if (!ent || !ent.pos || ent.alive === false) continue;
      if (ent.type === 'ship' || ent.type === 'drone' || ent.type === 'wreck' || ent.type === 'station') {
        hull = ent;
        generation = life;
        break;
      }
    }
    if (!hull) return;
    const local = hullLocalHit(hull, p.pos.x, p.pos.z, tx, tz);
    layer.noteScar({
      hullId: hull.id,
      hullGeneration: generation,
      lx: local.lx,
      lz: local.lz,
      tx: local.tx,
      tz: local.tz,
      severity,
      now: this._causeNow(),
    });
  },

  // The wound remembers the weapon: an unshielded hull hit leaves a short scar that glows in the
  // striking weapon's own colors for a moment (scarDrawColor cools it into the shared burn amber),
  // so a crowd of sparks and scars reads as who is hitting whom with what. Presentation only:
  // reads the live contact, writes nothing to the sim. Collisions stay unnamed — only weapons
  // carry identity here.
  _noteWeaponHitScar(pos, hull, approachX, approachZ, profile) {
    if (!hull || !hull.pos || hull.alive === false) return;
    if (hull.type !== 'ship' && hull.type !== 'drone' && hull.type !== 'station' && hull.type !== 'wreck') return;
    const player = this.helpers && this.helpers.player ? this.helpers.player() : this._ent(this.state && this.state.playerId);
    if (player && player.pos) {
      const drawWu = this._tableVfxDrawWu || tableVfxDrawWuFromState(this.state);
      const dx = hull.pos.x - player.pos.x;
      const dz = hull.pos.z - player.pos.z;
      if (dx * dx + dz * dz > drawWu * drawWu) return;
    }
    const layer = this._ensureCauseMarks();
    if (!layer) return;
    const nx = -approachZ;
    const nz = approachX; // the scar runs across the approach, along the struck surface
    const local = hullLocalHit(hull, pos.x, pos.z, nx, nz);
    let weapon = null;
    if (profile && profile.coreColor) {
      _weaponScarColor.set(profile.coreColor);
      _weaponScarRgb[0] = _weaponScarColor.r;
      _weaponScarRgb[1] = _weaponScarColor.g;
      _weaponScarRgb[2] = _weaponScarColor.b;
      weapon = _weaponScarRgb;
    }
    const scale = (profile && profile.scale) || 1;
    layer.noteScar({
      hullId: hull.id,
      lx: local.lx,
      lz: local.lz,
      tx: local.tx,
      tz: local.tz,
      severity: Math.min(0.9, 0.22 + 0.3 * scale),
      now: this._causeNow(),
      weapon,
    });
  },

  _noteKillHandoff(p, pos) {
    const layer = this._ensureCauseMarks();
    if (!layer || !p || !pos) return;
    const now = this._causeNow();
    layer.noteKill({ ...p, pos: { x: pos.x, z: pos.z } }, now);
    const entities = this.state && this.state.entities;
    if (entities && typeof entities.get === 'function') {
      bindKillStreak(layer.handoff, entities, now, indexedTypeScan(this.state, 'wrecks'));
    }
  },

  _offerWreckHandoff(p) {
    if (!p) return;
    const id = p.id != null ? p.id : (p.entity && p.entity.id);
    if (id == null) return;
    const entity = this._ent(id);
    if (!entity || entity.type !== 'wreck') return;
    const layer = this._ensureCauseMarks();
    if (!layer) return;
    layer.offerWreck(entity, this._causeNow());
  },

  _noteWellDeployed(p) {
    if (!p || p.mineId == null) return;
    const ent = this._ent(p.mineId);
    const data = ent && ent.data;
    const weaponId = String((p && p.weaponId) || (data && data.weaponId) || '');
    if ((data && data.kind) !== 'gravity_well' && weaponId !== 'wpn_gravity_well_m') return;
    const layer = this._ensureCauseMarks();
    if (!layer) return;
    layer.noteWell({
      id: p.mineId,
      radius: Number(data && data.blastRadius) || 0,
      expireAt: Number(data && data.dieAt),
      now: this._causeNow(),
    });
  },

  _stepShotBody(entity, dt) {
    if (!this._projectileBodies) this._projectileBodies = createProjectileBodies();
    return stepProjectileBody(this._projectileBodies, entity, dt);
  },

  // FLOOR-GRAVITY-1: a landing is a contact with the deck: the same pooled contact matter as a
  // terrain graze, its severity from the body's real momentum into the floor.
  _onFloorLanding(p) {
    if (!p || !(p.speed > 0) || !Number.isFinite(p.x) || !Number.isFinite(p.z)) return false;
    const receipt = this._floorLandingReceipt || (this._floorLandingReceipt = {
      pos: { x: 0, y: 0, z: 0 }, normal: { x: 1, z: 0 }, aId: null, bId: null, tick: 0,
      dp: 0, impulse: 0, preSolveClosingSpeed: 0, surface: 'terrain', floorLanding: true,
    });
    const serial = (Number(p.entityId) || 0) * 0.618 + (Number(this.state && this.state.tick) || 0) * 0.37;
    receipt.pos.x = p.x; receipt.pos.y = Number.isFinite(p.y) ? p.y : 0; receipt.pos.z = p.z;
    receipt.normal.x = Math.cos(serial); receipt.normal.z = Math.sin(serial);
    receipt.aId = p.entityId ?? null;
    receipt.tick = Number(this.state && this.state.tick) || 0;
    const mass = Number.isFinite(p.mass) && p.mass > 0 ? p.mass : 16;
    receipt.dp = p.speed * mass * 0.5;
    receipt.impulse = receipt.dp;
    receipt.preSolveClosingSpeed = p.speed;
    return this._emitLowCollisionContact(receipt);
  },

  _emitLowCollisionContact(p) {
    if (!this._scene || !p || !p.pos) return false;
    const video = this.state && this.state.settings && this.state.settings.video;
    const lowQuality = !!video && (
      video.particleQuality === 'low'
      || video.qualityPreset === 'low'
      || video.qualityPreset === 'integrated'
      || video.qualityPreset === 'igpu60'
    );
    const maxLowContacts = lowQuality ? 6 : 12;
    if ((this._frameLowContactEmits | 0) >= maxLowContacts) return false;
    this._frameLowContactEmits = (this._frameLowContactEmits | 0) + 1;
    // The contact seat can draw and still must not skip the slam class or the scar.
    const seated = this._emitCombatContact('contact', p) === true;
    const accessibility = resolveVfxAccessibilityProfile(this.state && this.state.settings);
    const reduced = accessibility.flashOpacityScale < 1;
    const base = this._collisionContactAxis(p);
    const nx = Math.cos(base);
    const nz = Math.sin(base);
    const tx = -nz;
    const tz = nx;
    const serial = this._collisionPatternSerial(p);
    // Severity from real exchanged momentum: dp is impulse·impactScale (mass·wu/s), so a full
    // speed hull contact (~8-20k) reads meaningfully hotter than a docking graze (~hundreds).
    // The composed hit and the bespoke spall scale together — a hard bounce throws further.
    const impactDp = Number(p && p.dp) || Math.abs(Number(p && p.impulse)) || 0;
    const severity = Math.max(0.06, Math.min(0.95, 0.06 + impactDp / 14000));
    const mag = 0.7 + severity * 0.9;
    // The receipt's own causality decides its structural band: a player ram outranks an ambient
    // NPC/terrain scrape, and a player-facing contact admits per primitive group.
    const admission = this._collisionAdmission(p, severity);
    const playerContact = isPlayerFacingVfxAdmission(admission);
    const pairCount = reduced ? 1 : 2;
    if (!seated) {
    this._c0.set('#fff4dc');
    this._c1.set('#8b6b4b');
    for (let pair = 0; pair < pairCount; pair++) {
      const angleOffset = 0.22 + pair * 0.18
        + explosionPatternSigned(serial, 'terrain-spall', pair, 21) * 0.06;
      const speed = ((reduced ? 9 : 14)
        + explosionPattern01(serial, 'terrain-spall', pair, 22) * (reduced ? 5 : 12)) * mag;
      for (let half = 0; half < 2; half++) {
        const angle = base + angleOffset + half * Math.PI;
        this._spawnParticle(p.pos.x, p.pos.z, Math.cos(angle) * speed, Math.sin(angle) * speed,
          reduced ? 0.20 : 0.30, reduced ? 0.65 : 0.9, 0,
          this._c0, this._c1, 2.6, 0, 0, angle, (reduced ? 1.8 : 2.6) * mag);
      }
    }
    }
    // Opposed tangent scars and dust tongues keep the contact axis readable without inventing an
    // outward half-space or escalating a routine solver contact into damage/control/destruction.
    const gate = this._spectacleGate('impact', p.pos.x, p.pos.z);
    this._noteHullScarFromContact(p, tx, tz, severity);
    if (!seated) {
    for (const side of [-1, 1]) {
      this._spawnProjectileTrailStreak(
        p.pos.x + nx * side * 0.06, 0.16, p.pos.z + nz * side * 0.06,
        reduced ? 0.20 : 0.28, 0.05 * mag, (reduced ? 1.1 : 1.8) * mag,
        (reduced ? 0.24 : 0.46) * accessibility.flashOpacityScale,
        '#ead6b8', 0, 0, tx * side, tz * side,
      );
      if (gate.drawSprites) {
        this._spawnSprite(SPR_PUFF,
          p.pos.x + nx * side * 0.12, 0.04, p.pos.z + nz * side * 0.12,
          reduced ? 0.36 : 0.52, 0.45 * mag, (reduced ? 1.1 : 1.8) * mag,
          (reduced ? 0.12 : 0.22) * accessibility.flashOpacityScale * gate.peakScale, 0,
          '#786a5b', nx * side * 1.2 * mag, nz * side * 1.2 * mag, 2.2, base,
        );
      }
    }
    }
    // IMPACTS: the composed contact. The receipt normal is oriented aId→bId now (SFQ-B183), but
    // the composed contact keeps axisSigned FALSE on purpose: two bodies met, so the recipe draws
    // a mirrored pair and neither half is "outward". The legacy quarks spall call above is
    // superseded by the debris layer that emitImpact composes; drop the block below once the
    // debris lane's entry point is wired.
    _impactOpts.vx = 0; _impactOpts.vy = 0; _impactOpts.vz = 0;
    _impactOpts.serial = serial;
    _impactOpts.targetId = p.aId ?? p.targetId ?? null;
    _impactOpts.eventClass = collisionEventClass(severity);
    _impactOpts.priority = Math.max(0.3 + severity * 0.4, admission.admissionPriority);
    _impactOpts.hero = false;
    this._impactPartialAdmission = playerContact;
    const composed = this._composeImpact(
      p.pos.x, 0.2, p.pos.z, nx, 0, nz, false, severity, 'hull', 1.6 * mag, _impactOpts,
    );
    this._impactPartialAdmission = false;
    if (!seated && !composed && this._leanEffects) {
      const local = this._toLocalXZ(p.pos.x, p.pos.z, this._spawnLocalXZ);
      this._spallLeanDebris('collision', local.x, 0.2, local.z, nx, 0.4, nz, reduced ? 6 : 12);
    }
    return true;
  },

  // THE contact entry point. Everything at and after a contact is this lane's: the weapons lane
  // emits nothing here, and gas/debris are composed rather than triggered. Returns false when the
  // renderer has no structural mount yet, so every caller can fall through to its legacy path.
  //
  // `axisSigned` is the load-bearing argument. Pass true ONLY when the normal genuinely points
  // from the struck surface toward the side the energy came from (a projectile's contact normal,
  // a weak point's outward face). Pass false for a solver contact axis, whose sign depends on
  // which collider was listed first. Passing true for one of those manufactures a force that did
  // not happen, which is the defect standard rule E2 exists to prevent.
  _composeImpact(worldX, worldY, worldZ, nx, ny, nz, axisSigned, severity, materialId, radiusWU, opts) {
    // One-shot player-contact admission: a player-facing contact admits per primitive group, so a
    // full shard pool keeps its contact blade. Cleared here, before any return, so a later ambient
    // compose can never inherit it.
    const partialAdmission = this._impactPartialAdmission === true;
    this._impactPartialAdmission = false;
    if (!this._scene) return false;
    this._initArcadeStructural();
    const fx = this._arcadeStructural;
    if (!fx || typeof fx.emitImpact !== 'function') return false;
    if (this.state && this.state.render && getLoadSession(this.state.render).holds.vfxFrozen === true) return false;
    const options = opts || _emptyImpactOpts;
    const acc = resolveVfxAccessibilityProfile(this.state && this.state.settings);
    // _composeImpact can be reached before _initPools on partial/staged instances, so the pool
    // is created on demand rather than assumed. Same fixed ring of 8 either way.
    const recPool = this._impactRecords || (this._impactRecords = createImpactRecordPool(8));
    const rec = writeImpactRecord(
      recPool.acquire(),
      worldX,
      Number.isFinite(worldY) ? worldY : 0.2,
      worldZ,
      nx,
      ny,
      nz,
      axisSigned,
      severity,
      materialId,
      radiusWU,
      Number.isFinite(this.state && worldNowFor(this.state)) ? worldNowFor(this.state) : (this._t || 0),
      options.vx,
      options.vy,
      options.vz,
      options.serial,
      options.targetId,
      options.eventClass,
    );
    const local = this._toLocalXZ(worldX, worldZ, this._spawnLocalXZ);
    const view = this._impactView || (this._impactView = { x: 0, y: 0.4, z: 0, priority: 0.5, reduced: false, forcedColors: false, hero: false });
    view.x = local.x;
    view.y = rec.y;
    view.z = local.z;
    view.priority = normalizeVfxAdmissionPriority(options.priority);
    view.reduced = acc.flashOpacityScale < 1 || this._isReduced();
    view.forcedColors = !!(this.state && this.state.settings && this.state.settings.accessibility
      && this.state.settings.accessibility.forcedColors);
    view.hero = !!options.hero;
    view.partial = partialAdmission;
    const emitted = fx.emitImpact(rec, view) > 0;
    if (emitted) {
      // The raw damage receipt already owns the audible layer voice; this semantic lane carries
      // the same material/event identity for captions and observability without replaying audio.
      emitImpactAudioCue(this.bus, rec, {
        position: { x: worldX, z: worldZ },
        importance: view.priority,
        reducedMotion: view.reduced,
        playbackOwnedByRaw: true,
      });
    }
    return emitted;
  },

  _onPhysicsImpact(p) {
    // Shipping SG-02/Rapier publishes only this versioned receipt. Custom station contact also
    // publishes only this receipt; ordinary custom contact follows it with legacy `collision`, which
    // the shared pair/tick cooldown consumes rather than drawing twice.
    if (!isProductionPhysicsImpactReceipt(p) || !this._admitLowCollisionContact(p)) return false;
    return this._emitLowCollisionContact(p);
  },

  _onCollision(p) {
    if (!isLegacyCollisionReceipt(p) || !this._admitLowCollisionContact(p)) return false;
    return this._emitLowCollisionContact(p);
  },

  _krakenDebrisOptions() {
    const options = this._ironKrakenDebrisOptions || (this._ironKrakenDebrisOptions = {});
    options.frameOrigin = this._frameMembrane?.origin || this.state?.world?.frameOrigin || null;
    options.reducedMotion = !!this.state?.settings?.video?.motionReduce;
    options.reducedFlash = resolveVfxAccessibilityProfile(this.state?.settings).flashOpacityScale < 1;
    return options;
  },

  _spawnIronKrakenDebris(p, live, receiptRecord) {
    if (!this._scene || !ironKrakenDeathProfile(p, live)) return 0;
    this._syncFrameMembrane();
    this._ironKrakenDebris ||= createIronKrakenDebris(this._scene);
    const options = this._krakenDebrisOptions();
    options.occupantGeneration = receiptRecord ? receiptRecord.generation : occupantGenerationOf(live);
    return this._ironKrakenDebris.spawn(p, live, live?.mesh || live?.view?.root,
      Number.isFinite(worldNowFor(this.state)) ? worldNowFor(this.state) : this._t || 0,
      options);
  },

  _onKilled(p) {
    const receiptRecord = this._ironKrakenDeathReceipts?.get(p);
    if (receiptRecord && (receiptRecord.stale || receiptRecord.epoch !== (this._ironKrakenDeathEpoch || 0))) return;
    const entities = this.state && this.state.entities;
    let live = entities && typeof entities.get === 'function' && p && p.id != null
      ? entities.get(p.id)
      : null;
    if ((p?.reason === 'save_restore' || p?.reason === 'reset' || p?.reason === 'game_reset')
        && ironKrakenProfileFor(p?.lootTableId || p?.enemyTypeId || live)) return;
    if (receiptRecord) {
      live = receiptRecord.entity;
      if (occupantGenerationOf(live) !== receiptRecord.generation) live = null;
    }
    // The one real kill receipt owns the parts. Do not repeat its ordinary boom on a duplicate
    // Kraken receipt either. lootTableId still identifies a victim removed before this drain.
    const kraken = ironKrakenDeathProfile(p, live);
    if (this._scene && kraken && !this._spawnIronKrakenDebris(p, live, receiptRecord)) return;
    this._emitJuiceCue('combat.damage.kill', p, 2);
    const victim = {
      mass: Number.isFinite(live && live.mass) ? live.mass : p?.mass ?? kraken?.mass,
      radius: Number.isFinite(live && live.radius) ? live.radius : p?.radius ?? kraken?.coreRadius,
      capital: !!(live && live.capital) || !!(p && p.capital),
      victimClass: (p && p.victimClass)
        || (live && live.victimClass)
        || (live && live.data && live.data.shipClass)
        || null,
      type: (p && p.type) || (live && live.type) || null,
      presentation: p && p.presentation,
    };
    const death = resolveDeathPresentationClass(victim);
    const scaledRadius = scaleDeathExplosionRadius(victim.radius, death.tier);
    // Feature 13 — the ~0.4 s reactor-overload tell before the blast. The resolved record is the
    // ONE decision point for how this death presents: mass picks the class and the radius, cause
    // picks the cadence. The flare opens now; _queueExplosion runs when the window closes.
    this._scheduleDetonation(p, death.classId, scaledRadius, death.cause);
  },

  /**
   * Open the overload window for a fresh kill: emit the runaway flare at the kill site, queue the
   * phased explosion behind OVERLOAD_FLARE_S, and voice the rising whine. Presentation only — the
   * sim already removed the hull; what the player sees is the wreck husk blooming with interior
   * light before the shockwave lands.
   */
  _scheduleDetonation(p, classId, scaledRadius, cause) {
    const now = Number.isFinite(this.state && worldNowFor(this.state))
      ? worldNowFor(this.state) : (this._t || 0);
    const pos = this._posFrom(p, p && p.id);
    if (pos && this._scene) {
      this._emitOverloadFlare(pos, scaledRadius, p);
      this._noteKillHandoff(p, pos);
    }
    // No juice cue here: the raw entity:killed audio route already owns the whine + delayed boom
    // (audioSystem._onKilled). Emitting a second semantic id would only double the voice.
    // Pool pressure: under a massacre the oldest queued tell detonates immediately rather than
    // dropping the explosion outright.
    let rec = null;
    let held = null;
    for (let i = 0; i < this._pendingDetonations.length; i++) {
      const slot = this._pendingDetonations[i];
      if (!slot.active) { rec = slot; held = null; break; }
      // Packet 08: a slot held for a dying hull is evicted only as a last resort (see below).
      if (slot.wreckId != null) { if (!held || slot.at < held.at) held = slot; continue; }
      if (!rec || slot.at < rec.at) rec = slot;
    }
    if (!rec && held) rec = held;
    if (rec && rec.active) {
      if (rec.wreckId != null) {
        // Releasing a held slot must NOT detonate it at the stale kill site: that hull's own
        // `dyingHull:ruptured` still owns its single explosion (the recycled-slot path).
        rec.wreckId = null;
      } else {
        this._queueExplosion(rec.p, rec.classId, rec.radius, rec.cause);
      }
    }
    if (!rec) return;
    // Dirty-wake: a fresh queued kill must leave the quiet empty latch.
    this._pendingDetonationsQuietEmpty = false;
    rec.active = true;
    rec.at = now + OVERLOAD_FLARE_S;
    rec.sputterAt = now + OVERLOAD_FLARE_S * 0.5;
    rec.wreckId = null;
    rec.p = p;
    rec.classId = classId;
    rec.radius = scaledRadius;
    rec.cause = cause;
    if (pos) { rec.x = pos.x; rec.z = pos.z; } else { rec.x = NaN; rec.z = NaN; }
    // Packet 08: the sim's dying-hull begin may already have arrived (it is stamped inside the kill's
    // own emit): hold this fresh slot for that hull's scheduled rupture.
    const stashed = this._dyingBegins && p && p.id != null ? this._dyingBegins.get(p.id) : null;
    if (stashed) { this._holdDetonation(rec, stashed); this._dyingBegins.delete(p.id); }
  },

  /**
   * The tell itself: a swelling interior-light core plus a few erratic drive sputters along the
   * hull's last heading. Short SPR_FLASH carries the "light through the panels" read; the streaks
   * are directional (dead-man's drift / spin), not a generic radial burst.
   */
  _emitOverloadFlare(pos, radius, p) {
    const reduced = this._isReduced();
    const r = Math.max(4, radius || 6);
    // Interior light: fast attack, swell, and a hard cutoff into the explosion — SPR_FLASH opacity
    // fades over life so the brightest instant lands right at detonation.
    this._spawnSprite(SPR_FLASH, pos.x, 0.3, pos.z, OVERLOAD_FLARE_S,
      r * 0.35, r * 1.35, 0.35, 0.9, '#ffdca8', 0, 0);
    this._c0.set('#ff9a3c'); this._c1.set('#3a1c08');
    const sputters = reduced ? 2 : 4;
    const vel = p && (p.targetVelocity || p.vel) || null;
    const hx = vel && Number.isFinite(vel.x) ? vel.x : 0;
    const hz = vel && Number.isFinite(vel.z) ? vel.z : 0;
    for (let k = 0; k < sputters; k++) {
      // Erratic thruster spits: biased along the hull's motion, jittered hard across it.
      const a = Math.atan2(hz, hx) + (Math.random() - 0.5) * 2.6 + (k / sputters) * Math.PI;
      const sp = 9 + Math.random() * 16;
      const dx = Math.cos(a), dz = Math.sin(a);
      this._spawnProjectileTrailStreak(
        pos.x + dx * r * 0.3, 0.4, pos.z + dz * r * 0.3,
        0.12 + Math.random() * 0.1, 0.10, 0.7, 0.9, '#ffb35c',
        dx * sp, dz * sp, dx, dz,
      );
    }
  },

  /** Mid-window sputter and the detonation drain. Runs on the sim clock like the gas phase. */
  _updatePendingDetonations() {
    const list = this._pendingDetonations;
    if (!list) return;
    // Quiet settled flight: empty 12-slot walk every tick. Latch after first
    // empty observe; wake via _scheduleDetonation / _resetPendingDetonations.
    // Soft-GPU fps not claimed.
    if (this._pendingDetonationsQuietEmpty) return;
    const now = Number.isFinite(this.state && worldNowFor(this.state))
      ? worldNowFor(this.state) : (this._t || 0);
    let anyActive = false;
    for (let i = 0; i < list.length; i++) {
      const rec = list[i];
      if (!rec.active) continue;
      if (now >= rec.sputterAt && rec.sputterAt < rec.at) {
        rec.sputterAt = rec.at; // one mid-window spit per kill
        if (Number.isFinite(rec.x) && this._scene && !this._isReduced()) {
          this._c0.set('#ffcf8a'); this._c1.set('#40200a');
          for (let k = 0; k < 2; k++) {
            const a = Math.random() * Math.PI * 2;
            const sp = 12 + Math.random() * 14;
            this._spawnParticle(rec.x + Math.cos(a) * 1.5, rec.z + Math.sin(a) * 1.5,
              Math.cos(a) * sp, Math.sin(a) * sp, 0.16, 0.9, 0, this._c0, this._c1, 1.4, 0, 0);
          }
        }
      }
      if (now >= rec.at) {
        rec.active = false;
        let payload = rec.p;
        rec.p = null;
        // A held (dying-hull) detonation whose rupture event never landed still blows where the
        // hull actually is now, not where it was killed - and a rupture arriving after that is
        // ignored, so the hull explodes once.
        if (rec.wreckId != null) {
          const wreck = this._ent(rec.wreckId);
          if (wreck && wreck.pos) payload = this._dyingBlastPayload(payload, wreck.pos, wreck.vel, null);
          this._removeDyingTrail(rec.wreckId);
          this._markDyingBlasted(payload && payload.id);
          rec.wreckId = null;
        }
        this._queueExplosion(payload, rec.classId, rec.radius, rec.cause);
      } else {
        anyActive = true;
      }
    }
    if (!anyActive) this._pendingDetonationsQuietEmpty = true;
  },

  /**
   * Packet 08 - the kill opened an ordinary 0.4 s overload window; the sim now says the successor
   * hull will fail for `windowS` instead. Re-time the held detonation to the scheduled rupture and
   * start the smoke/vent trail on the real wreck. No new explosion path: the same queued death
   * explosion simply waits for the hull to arrive at its rupture.
   */
  _onDyingHullBegin(p) {
    if (!p || p.wreckId == null) return;
    const rec = this._pendingDetonationFor(p.victimId);
    if (rec) this._holdDetonation(rec, p);
    else if (p.victimId != null) {
      // The kill's own presentation slice has not run yet: keep the begin for _scheduleDetonation.
      const begins = this._dyingBegins || (this._dyingBegins = new Map());
      if (begins.size >= DYING_TRAIL_CAP * 2) begins.delete(begins.keys().next().value);
      begins.set(p.victimId, p);
    }
    const list = this._dyingHulls || (this._dyingHulls = []);
    if (list.length >= DYING_TRAIL_CAP) list.shift();
    const now = Number.isFinite(this.state && worldNowFor(this.state)) ? worldNowFor(this.state) : (this._t || 0);
    list.push({
      wreckId: p.wreckId,
      victimId: p.victimId,
      startedAt: Number.isFinite(p.killedAt) ? p.killedAt : now,
      ruptureAt: Number.isFinite(p.ruptureAt) ? p.ruptureAt : now + OVERLOAD_FLARE_S,
      windowS: Math.max(0.1, Number(p.windowS) || OVERLOAD_FLARE_S),
      tier: p.tier || 'light',
      acc: 0,
      sputters: 0,
    });
  },

  _holdDetonation(rec, p) {
    rec.at = (Number.isFinite(p.ruptureAt) ? p.ruptureAt : rec.at) + DYING_HOLD_SLACK_S;
    rec.sputterAt = rec.at; // the static kill-site spit is replaced by a trail that follows the hull
    rec.wreckId = p.wreckId;
    this._pendingDetonationsQuietEmpty = false;
  },

  _markDyingBlasted(victimId) {
    if (victimId == null) return;
    const set = this._dyingBlasted || (this._dyingBlasted = new Set());
    if (set.size >= 64) set.delete(set.values().next().value);
    set.add(victimId);
  },

  _onDyingHullRuptured(p) {
    if (!p) return;
    this._removeDyingTrail(p.wreckId);
    if (this._dyingBegins) this._dyingBegins.delete(p.victimId);
    if (this._dyingBlasted && this._dyingBlasted.has(p.victimId)) {
      this._dyingBlasted.delete(p.victimId); // already blasted on the fallback timer: exactly once
      return;
    }
    const rec = this._pendingDetonationFor(p.victimId);
    if (rec) {
      const payload = this._dyingBlastPayload(rec.p, p.pos, p.vel, p.direction);
      const classId = rec.classId, radius = rec.radius, cause = rec.cause;
      rec.active = false;
      rec.p = null;
      rec.wreckId = null;
      this._queueExplosion(payload, classId, radius, cause);
      return;
    }
    // The pooled slot was recycled under a massacre: the rupture still gets its one explosion.
    const victim = { mass: p.mass, radius: p.radius, victimClass: null, type: 'ship', presentation: { cause: p.cause } };
    const death = resolveDeathPresentationClass(victim);
    const payload = this._dyingBlastPayload({ id: p.victimId, type: 'ship', radius: p.radius, mass: p.mass }, p.pos, p.vel, p.direction);
    this._queueExplosion(payload, death.classId, scaleDeathExplosionRadius(p.radius, death.tier), death.cause);
  },

  _onDyingHullLost(p) {
    if (!p) return;
    this._removeDyingTrail(p.wreckId);
    if (this._dyingBegins) this._dyingBegins.delete(p.victimId);
    const rec = this._pendingDetonationFor(p.victimId);
    // The world the hold described is gone (teardown) or the body was destroyed by something that
    // owns its own explosion: release the hold without a second blast.
    if (rec) { rec.active = false; rec.p = null; rec.wreckId = null; }
  },

  _pendingDetonationFor(victimId) {
    if (victimId == null || !this._pendingDetonations) return null;
    for (let i = 0; i < this._pendingDetonations.length; i++) {
      const slot = this._pendingDetonations[i];
      if (slot.active && slot.p && slot.p.id === victimId) return slot;
    }
    return null;
  },

  _removeDyingTrail(wreckId) {
    const list = this._dyingHulls;
    if (!list || wreckId == null) return;
    for (let i = list.length - 1; i >= 0; i--) if (list[i].wreckId === wreckId) list.splice(i, 1);
  },

  /** The kill payload re-seated on the hull's CURRENT motion so the burst starts where it is. */
  _dyingBlastPayload(base, pos, vel, direction) {
    const src = base && typeof base === 'object' ? base : {};
    const presentation = src.presentation && typeof src.presentation === 'object' ? src.presentation : {};
    const at = pos && Number.isFinite(pos.x) ? { x: pos.x, z: pos.z } : (src.pos || null);
    const tv = vel && Number.isFinite(vel.x) ? { x: vel.x, y: 0, z: vel.z } : (presentation.targetVelocity || null);
    const dir = direction && Number.isFinite(direction.x) ? { x: direction.x, z: direction.z } : presentation.direction;
    return {
      ...src,
      pos: at,
      presentation: { ...presentation, position: at, targetVelocity: tv, direction: dir },
    };
  },

  /**
   * Smoke and venting from the failing hull itself, scaled to how far through the failure it is.
   * Reuses the wounded-ship damage smoke (critical band) on the real wreck body, plus two hot
   * nozzle sputters off the stern. Reduced motion keeps the location + state cue (sparser trail,
   * no sputter streaks).
   */
  _updateDyingHulls(dt) {
    const list = this._dyingHulls;
    if (!list || !list.length || !this._scene) return;
    const now = Number.isFinite(this.state && worldNowFor(this.state)) ? worldNowFor(this.state) : (this._t || 0);
    const reduced = this._isReduced();
    const cadence = reduced ? DYING_TRAIL_CADENCE_REDUCED_S : DYING_TRAIL_CADENCE_S;
    for (let i = list.length - 1; i >= 0; i--) {
      const d = list[i];
      const wreck = this._ent(d.wreckId);
      if (!wreck || wreck.alive === false || !wreck.pos || now > d.ruptureAt + DYING_HOLD_SLACK_S) {
        list.splice(i, 1);
        continue;
      }
      const progress = Math.max(0, Math.min(1, (now - d.startedAt) / d.windowS));
      d.acc += dt;
      if (d.acc >= cadence) {
        d.acc = 0;
        // wounded (<40%) at the start of the window, "death's door" by the end
        this._emitDamageSmoke(wreck, 0.22 * (1 - progress), cadence);
        // VANQUISH-1: while the hull is still failing, fire licks out of the breach rather than
        // waiting for one clean burst at the end. One narrow pooled combustion card every other
        // smoke cadence keeps the flame attached to the moving, tumbling wreck; the pattern is
        // keyed to the wreck id, so replaying the same kill licks in the same places.
        d.fireIndex = (d.fireIndex || 0) + 1;
        if (!reduced && (d.fireIndex & 1) === 0) {
          const serial = hashVfxId(d.wreckId);
          const r = Math.max(2, wreck.radius || 4);
          const heading = Number.isFinite(wreck.rot) ? wreck.rot : 0;
          const side = explosionPattern01(serial, 'ignition', d.fireIndex, 91) < 0.5 ? -1 : 1;
          const seamAngle = heading + side * (Math.PI * 0.5)
            + explosionPatternSigned(serial, 'ignition', d.fireIndex, 92) * 0.55;
          const outAngle = seamAngle + explosionPatternSigned(serial, 'ignition', d.fireIndex, 93) * 0.34;
          const ox = Math.cos(seamAngle), oz = Math.sin(seamAngle);
          const vx = wreck.vel && Number.isFinite(wreck.vel.x) ? wreck.vel.x : 0;
          const vz = wreck.vel && Number.isFinite(wreck.vel.z) ? wreck.vel.z : 0;
          const tierScale = d.tier === 'capital' ? 1.35 : (d.tier === 'heavy' ? 1.15 : 0.9);
          const px = wreck.pos.x + ox * r * (0.34 + explosionPattern01(serial, 'ignition', d.fireIndex, 94) * 0.22);
          const pz = wreck.pos.z + oz * r * (0.34 + explosionPattern01(serial, 'ignition', d.fireIndex, 95) * 0.22);
          const outward = (4 + explosionPattern01(serial, 'ignition', d.fireIndex, 96) * 8) * tierScale;
          this._spawnSprite(SPR_COMBUSTION, px, -0.42, pz,
            0.20 + progress * 0.10,
            r * 0.09 * tierScale, r * (0.24 + progress * 0.12) * tierScale,
            0.48 + progress * 0.18, 0, progress > 0.65 ? '#fff0bd' : '#ff8f32',
            vx * 0.58 + Math.cos(outAngle) * outward,
            vz * 0.58 + Math.sin(outAngle) * outward,
            2.25, outAngle);
        }
      }
      const due = d.sputters === 0 ? progress >= 0.12 : d.sputters === 1 ? progress >= 0.55 : false;
      if (due) {
        d.sputters++;
        if (!reduced) this._emitDyingSputter(wreck);
      }
    }
  },

  /** A damaged nozzle spitting hot streaks off the stern of a hull that has lost thrust authority. */
  _emitDyingSputter(wreck) {
    const r = Math.max(2, wreck.radius || 4);
    const heading = Number.isFinite(wreck.rot) ? wreck.rot : 0;
    const bx = -Math.cos(heading), bz = -Math.sin(heading);
    this._c0.set('#ff9a3c'); this._c1.set('#3a1c08');
    for (let k = 0; k < 3; k++) {
      const a = Math.atan2(bz, bx) + (k - 1) * 0.55;
      const sp = 14 + k * 5;
      const dx = Math.cos(a), dz = Math.sin(a);
      this._spawnProjectileTrailStreak(
        wreck.pos.x + bx * r * 0.7, 0.4, wreck.pos.z + bz * r * 0.7,
        0.16, 0.10, 0.75, 0.9, '#ffb35c',
        dx * sp + (wreck.vel ? wreck.vel.x * 0.6 : 0), dz * sp + (wreck.vel ? wreck.vel.z * 0.6 : 0), dx, dz,
      );
    }
  },

  _resetPendingDetonations() {
    if (!this._pendingDetonations) return;
    for (const rec of this._pendingDetonations) { rec.active = false; rec.p = null; rec.wreckId = null; }
    if (this._dyingHulls) this._dyingHulls.length = 0;
    if (this._dyingBegins) this._dyingBegins.clear();
    if (this._dyingBlasted) this._dyingBlasted.clear();
    this._pendingDetonationsQuietEmpty = false;
    this._transitSweepT = -1;
    this._transitSweepSpawned = 0;
  },

  /** Feature 19: cyan streaks step bow→stern across the hull for ~0.55 s during gate transit. */
  _updateTransitSweep(dt) {
    if (this._transitSweepT < 0) return false;
    this._transitSweepT += dt;
    const k = this._transitSweepT / TRANSIT_SWEEP_DUR;
    const player = this.helpers && this.helpers.player ? this.helpers.player() : this._ent(this.state && this.state.playerId);
    if (k >= 1 || !player || !player.pos) {
      this._transitSweepT = -1;
      return false;
    }
    const heading = Number.isFinite(player.rot) ? player.rot : 0;
    const dx = Math.cos(heading), dz = Math.sin(heading);
    const half = (Number.isFinite(player.radius) ? player.radius : 3) * 2.2;
    const want = Math.floor(k * TRANSIT_SWEEP_COUNT);
    while (this._transitSweepSpawned < want) {
      const s = this._transitSweepSpawned / Math.max(1, TRANSIT_SWEEP_COUNT - 1);
      const off = half * (1 - 2 * s);
      this._spawnSprite(SPR_COMBUSTION,
        player.pos.x + dx * off, 0.3, player.pos.z + dz * off,
        0.4, 0.6, 1.8, 0.75, 0, '#7fe8ff', dx * 6, dz * 6, 0.3, Math.atan2(dz, dx));
      this._transitSweepSpawned++;
    }
    return true;
  },

  _isCapitalKill(p) {
    return isCapitalDeathVictim(p);
  },
  _onDestroyed(p) {
    // entity:destroyed fires for ALL entities (incl. projectiles/pickups). Only blow up things with
    // meaningful size; projectiles/pickups despawn cleanly. entity:killed already handled ships, so
    // here we cover asteroids/wrecks/drones that never emit entity:killed.
    // Save restore and new-game boot retire the outgoing roster after clearing transient pools.
    // The intact Counterweight bodies also retire silently after scoring.
    const reason = p?.reason;
    if (reason === 'save_restore' || reason === 'run_reset' || reason === 'counterweight_retire') return;
    if (!this._scene) return;
    const t = p.type;
    if (t === 'projectile' || t === 'pickup' || t === 'fx') return;
    if (t === 'ship') return; // ships handled by entity:killed (avoid double explosion)
    this._explode(p, false);
  },

  /**
   * Combustion aftermath: the cooling body left BEHIND the flash. The explosion pool still owns
   * the flash, the shock and the debris; this is the matter that lingers and dissipates after it,
   * with the hot cavities cooling from the inside out.
   */
  _emitGasAftermath(p, radius, capital) {
    if (!this._gas) return false;
    const pos = this._posFrom(p, null);
    if (!pos) return false;
    const severity = Math.max(0.35, Math.min(1, radius / 46));
    const bodies = capital ? 3 : (radius >= 16 ? 2 : 1);
    let emitted = false;
    for (let i = 0; i < bodies; i++) {
      // Deterministic spread off the victim id. A presentation seed must not read ambient
      // randomness, or the same death looks different on a replay of the same seed.
      const h = (((p && p.id != null ? (p.id | 0) : 0) * 2654435761) + i * 40503) >>> 0;
      const angle = ((h & 0xffff) / 0xffff) * Math.PI * 2;
      const spread = radius * 0.34 * (i / Math.max(1, bodies));
      emitted = this._gas.emitCombustion({
        x: pos.x + Math.cos(angle) * spread,
        y: 0.4,
        z: pos.z + Math.sin(angle) * spread,
        heading: angle,
        severity: severity * (1 - i * 0.16),
        scale: radius * (1.35 - i * 0.18),
        seed: ((h >>> 16) & 0xffff) / 0xffff,
        occluderX: pos.x,
        occluderY: 0,
        occluderZ: pos.z,
        occluderRadius: radius * 0.55,
      }) || emitted;
    }
    return emitted;
  },

  _queueExplosion(p, classId, radiusOverride, causeOverride) {
    if (!this._scene || !this._explosions) return false;
    // The rupture owner supplies cause-specific cooling matter. The legacy volume envelope is
    // only a fallback; stacking it here made every rock, fuel tank and reactor the same puff.
    if (!this._explosionRupture) this._emitGasAftermath(
      p,
      Number.isFinite(radiusOverride) ? radiusOverride : Math.max(3, (p && p.radius) || 6),
      classId === 'capital',
    );
    const presentation = p && p.presentation && typeof p.presentation === 'object'
      ? p.presentation
      : null;
    const pos = presentation && presentation.position
      ? presentation.position
      : this._posFrom(p, p && p.id);
    if (!pos) return false;
    const direction = presentation && Object.hasOwn(presentation, 'direction')
      ? presentation.direction
      : p && (p.direction || p.vel || p.approach) || null;
    const normal = presentation && Object.hasOwn(presentation, 'normal')
      ? presentation.normal
      : p && p.normal || null;
    const targetVelocity = presentation && Object.hasOwn(presentation, 'targetVelocity')
      ? presentation.targetVelocity
      : p && (p.targetVelocity || p.vel) || null;
    // A ship's death also gets the kit's blast grammar (shock front, sparks, chips, soot); the phased
    // explosion keeps its fireball and owns the light. Forward velocity so plumes carry momentum.
    if (p && p.type === 'ship') {
      this._ensurePowerFx()?.bomb(
        pos.x, pos.z,
        Number.isFinite(radiusOverride) ? radiusOverride : (p.radius || 12),
        p.id,
        { light: false, cast: false, velocity: targetVelocity },
      );
    }
    const admission = deriveVfxAdmissionMetadata(p || {}, this.state);
    const radius = Number.isFinite(radiusOverride)
      ? Math.max(2, radiusOverride)
      : Math.max(2, Number(p && p.radius) || 6);
    const sourceMaterial = explosionSourceMaterial(p || {}, p?.entity || this._ent(p?.id));
    const mineralSource = sourceMaterial === 'rock' || sourceMaterial === 'ice';
    const krakenPieces = !!ironKrakenDeathProfile(p, p?.entity || this._ent(p?.id));
    const entry = this._explosions.start({
      classId,
      x: pos.x,
      z: pos.z,
      radius,
      direction,
      normal,
      targetVelocity,
      cause: (typeof causeOverride === 'string' && causeOverride)
        || presentation && presentation.cause || p && p.cause || 'generic',
      sourceType: p && (p.type || p.victimClass) || null,
      priority: admission.admissionPriority,
    });
    if (entry) {
      entry.materialId = sourceMaterial;
      entry.hasDirection = !!(direction && Number.isFinite(direction.x)
        && Number.isFinite(direction.z) && Math.hypot(direction.x, direction.z) > 1e-8);
    }
    const req = _arcadeStructuralBurstReq;
    req.x = pos.x;
    req.z = pos.z;
    req.y = NaN;
    req.classId = classId;
    req.radius = radius;
    if (direction && Number.isFinite(direction.x) && Number.isFinite(direction.z)) {
      req.dirX = direction.x;
      req.dirZ = direction.z;
      req.hasDir = 1;
    } else {
      req.dirX = 0;
      req.dirZ = 0;
      req.hasDir = 0;
    }
    if (targetVelocity && Number.isFinite(targetVelocity.x)) {
      req.velX = targetVelocity.x;
      req.velY = Number.isFinite(targetVelocity.y) ? targetVelocity.y : 0;
      req.velZ = Number.isFinite(targetVelocity.z) ? targetVelocity.z : 0;
    } else {
      req.velX = 0;
      req.velY = 0;
      req.velZ = 0;
    }
    req.priority = admission.admissionPriority;
    req.cause = 'kill';
    req.victimId = p && p.id;
    // Breach heat (inf-debris-wound-heat): solids torn out of this death start their cooling
    // track at the freshest wound's heated-metal color — the wreck field remembers what killed
    // it for a beat. Consumed-and-cleared by the burst spawn, so it never leaks into the next
    // collision or bank burst on this shared scratch.
    req.breachHeat = this._killBreachHeat(req.victimId);
    req.axisAngle = 0;
    req.magnitude = 1;
    req.dv = 0;
    req.terrain = 0;
    // Mineral spall owns rock/ice fragments, and fuel gas has no solid material to throw.
    // Keep admitted audio without adding the generic hull shards to these material families.
    this._admitAndSpawnArcadeStructural('entity:killed', p || {}, !krakenPieces && !mineralSource && sourceMaterial !== 'fuel');
    // IMPACTS: a large death EXPOSES structure. The breakup sheet parts plates first, shows the hot
    // interior between them, parts more, and only then settles -- instead of hiding the ship inside
    // a white ball. Only ordinary and capital classes qualify; a small hull keeps its existing
    // phased beats untouched.
    if (classId !== 'small' && !krakenPieces && !mineralSource && sourceMaterial !== 'fuel') {
      _impactOpts.vx = req.velX; _impactOpts.vy = req.velY; _impactOpts.vz = req.velZ;
      _impactOpts.serial = mixArcadeVictimId(p && p.id);
      _impactOpts.targetId = (p && p.id) ?? null;
      _impactOpts.eventClass = 'breakup';
      _impactOpts.priority = admission.admissionPriority;
      _impactOpts.hero = classId === 'capital';
      this._suppressBreakupGas = !!this._explosionRupture;
      try {
        this._composeImpact(
          pos.x, 0.4, pos.z,
          direction && Number.isFinite(direction.x) ? direction.x : 0, 0,
          direction && Number.isFinite(direction.z) ? direction.z : 1,
          false, classId === 'capital' ? 0.95 : 0.84, 'armor',
          Math.min(radius * 0.36, 5 + Math.sqrt(radius) * 0.65), _impactOpts,
        );
      } finally {
        this._suppressBreakupGas = false;
      }
    } else if (classId === 'small' && p && p.type === 'ship'
      && !krakenPieces && !mineralSource && sourceMaterial !== 'fuel'
      && this._arcadeStructural && this._arcadeStructural.shards
      && !this._tableVfxCulled(pos.x, pos.z)) {
      // Compact lit 3D hull shards for light craft kills (Wasps/scouts) carrying ship momentum
      // downrange without enlarging the flash or altering medium/capital breakup composition.
      const local = this._toLocalXZ(pos.x, pos.z, this._spawnLocalXZ);
      const spec = this._smallKillShardSpec || (this._smallKillShardSpec = {
        priority: 0.78, life: 1.05, delay: 0,
        x: 0, y: 0.9, z: 0, vx: 0, vy: 4, vz: 0,
        drag: 0.65, gravity: -11,
        angle: 0, angularVelocity: 8, pitch: 0, pitchVelocity: 7, roll: 0, rollVelocity: 7,
        length0: 1.8, length1: 1.8, width0: 1.0, width1: 1.0,
        minWidthPixels: 2.5, minLengthPixels: 3.6,
        intensity: 1, color: 0xffd28e, endColor: 0x4b433d,
      });
      const baseSeed = mixArcadeVictimId(p.id);
      const shardCount = this._isReduced() ? 2 : 4;
      const baseDir = req.hasDir ? Math.atan2(req.dirZ, req.dirX) : (baseSeed % 628) * 0.01;
      const pieceLen = Math.max(1.4, Math.min(3.2, radius * 0.28));
      for (let k = 0; k < shardCount; k++) {
        const spread = ((k + 0.5) / shardCount) * Math.PI * 2 + ((baseSeed >>> (k * 3)) & 7) * 0.14;
        const a = baseDir + spread;
        const sp = 24 + (((baseSeed >>> (k * 4 + 1)) & 15) / 15) * 42;
        spec.priority = Math.max(0.72, admission.admissionPriority);
        spec.life = 0.85 + (((baseSeed >>> (k * 2)) & 7) / 7) * 0.55;
        spec.x = local.x + Math.cos(a) * radius * 0.22;
        spec.y = 0.9 + (k % 2) * 0.5;
        spec.z = local.z + Math.sin(a) * radius * 0.22;
        spec.vx = req.velX * 0.82 + Math.cos(a) * sp;
        spec.vy = 3.2 + (k % 3) * 1.6;
        spec.vz = req.velZ * 0.82 + Math.sin(a) * sp;
        spec.angle = a;
        spec.angularVelocity = (k % 2 ? 1 : -1) * (7.5 + k * 1.4);
        spec.pitch = a * 0.6;
        spec.pitchVelocity = (k % 2 ? -1 : 1) * 7.2;
        spec.roll = a * 0.4;
        spec.rollVelocity = (k % 2 ? 1 : -1) * 6.8;
        spec.length0 = pieceLen * (0.85 + (k % 2) * 0.3);
        spec.length1 = spec.length0;
        spec.width0 = spec.length0 * 0.55;
        spec.width1 = spec.width0;
        this._arcadeStructural.shards.spawn(spec);
      }
    }
    if (this._leanEffects) {
      const local = this._toLocalXZ(pos.x, pos.z, this._spawnLocalXZ);
      // A freighter coming apart throws freight. Cosmetic only: quarks cargo debris creates no
      // pickup, carries no value and adds no body — authoritative cargo stays with the cargo system.
      const killedEntity = this.state && this.state.entities
        && typeof this.state.entities.get === 'function' && p && p.id != null
        ? this.state.entities.get(p.id) : null;
      const killedData = (killedEntity && killedEntity.data) || null;
      const killedRole = String((killedData && (killedData.trafficRole || killedData.role || killedData.shipClass))
        || (killedEntity && killedEntity.ai && killedEntity.ai.role) || '').toLowerCase();
      const cargoShare = /haul|trade|freight|transport|barge|tanker|miner/.test(killedRole) ? 0.55 : 0;
      if (mineralSource) {
        this._spallLeanDebris(
          'collision', local.x, 0.4, local.z, entry?.dirX || 1, 0.25, entry?.dirZ || 0,
          Math.min(24, Math.max(8, Math.round(radius))), sourceMaterial,
        );
        // The dust lags behind the cleavage fan by design (mineral law); a shot-killed rock
        // owns the same dispersal the mining shatter plays, seeded off the entry serial.
        if (this._gas && entry) {
          const seed = explosionPattern01(entry.serial, 'rupture', 0, 71);
          this._gas.emitFractureDust({
            x: pos.x, y: 0.3, z: pos.z,
            heading: Math.atan2(entry.dirZ || 0, entry.dirX || 1) + (seed - 0.5) * 1.4,
            severity: 0.95,
            scale: radius * 2.0,
            seed,
            occluderX: pos.x, occluderY: 0, occluderZ: pos.z, occluderRadius: radius * 0.7,
          });
        }
      } else if (!krakenPieces && sourceMaterial !== 'fuel' && this._leanEffects) {
        // F4-VFX: the quarks spawnExplosion recipe verbatim on the pool — metal shrapnel plates
        // (lit solids, sphere burst, heat ramp) plus cargo debris for haulers, with the heat
        // flow as field motes expanding through the blast radius. Deterministic per seed.
        const exCount = Math.min(48, Math.max(12, Math.round(radius * 2.5)));
        const exSeed = entry ? entry.serial * 0.773 + radius : radius * 1.31;
        const plates = Math.max(3, Math.round(exCount * 0.45 * (1 - cargoShare * 0.5)));
        this._leanEffects.spawnChipBurst('chip-metal', local.x, 0.4, local.z, 0, 1, 0, {
          count: plates, coneAngle: Math.PI, speedMin: 10, speedMax: 32,
          lifeMin: 0.55, lifeMax: 1.1, size0: 1.6, size1: 0.5, sizeSpread: 0.9,
          hot: [1.35, 1.0, 0.72], cold: [0.52, 0.55, 0.6], seed: exSeed,
        });
        if (cargoShare > 0) {
          this._leanEffects.spawnChipBurst('chip-cargo', local.x, 0.4, local.z, 0, 1, 0, {
            count: Math.round(exCount * 0.3 * cargoShare), coneAngle: Math.PI,
            speedMin: 8, speedMax: 26, lifeMin: 0.65, lifeMax: 1.4,
            size0: 1.3, size1: 0.4, sizeSpread: 0.9,
            hot: [1.12, 1.02, 0.9], cold: [0.5, 0.49, 0.47], seed: exSeed + 0.37,
          });
        }
        // The deck wave under the blast: one floor-lying shockfront, never attached to the
        // hull that died (the no-rings ruling) — the deck owns it.
        if (this._leanEffects.hasShockfrontFamily && this._leanEffects.hasShockfrontFamily()) {
          this._leanEffects.spawnShockfront(local.x, 0.15, local.z, 0.55,
            Math.max(2, radius * 0.4), radius * 2.2,
            1.9, 1.2, 0.5, 0.85, 0.4, 0.12, 0.02, 0, exSeed + 0.19);
        }
        const heatRadius = Math.max(6, Math.min(55, exCount * 0.7));
        this._leanEffects.spawnMoteBurst(local.x, 0.5, local.z, 1, 0, 0, {
          count: Math.min(30, Math.max(8, Math.round(exCount * 0.8))),
          coneAngle: Math.PI, speedMin: heatRadius * 0.25, speedMax: heatRadius * 0.8,
          lifeMin: 0.55, lifeMax: 0.85, size0: 0.7, size1: 1.9, sizeSpread: 0.5,
          hot: [1.9, 1.15, 0.42], cold: [0.35, 0.08, 0.01],
          swirl: 1.6, drag: 1.2, seed: exSeed + 0.71,
        });
      }
    }
    return !!entry;
  },

  _admitAndSpawnArcadeStructural(eventName, payload, emitStructure = true, contactKind = null) {
    const admitted = admitStructuralFxCue(eventName, payload || {}, this.state);
    if (!admitted) return false;
    const req = _arcadeStructuralBurstReq;
    req.priority = admitted.admissionPriority;
    req.cause = admitted.family;
    req.hero = admitted.hero ? 1 : 0;
    // The grammar declares a semantic audio id per cause; emit it on ADMISSION, not on spawn
    // success — spawn refusal is visual-only (camera cull, frozen opening, headless pool) and
    // must not swallow the ear's share of the event. playbackOwnedByRaw keeps ids whose raw
    // receipt already speaks from double-firing; only unvoiced families actually play.
    const audioId = admitted.audioCue;
    if (audioId && this._claimCausalAudioEmit(audioId)) {
      const audioPayload = {
        id: audioId,
        cueId: audioId,
        lane: 'audio.combat_causal',
        position: { x: req.x, z: req.z },
        gain: 0.65,
        playbackOwnedByRaw: OWNED_CAUSAL_FAMILIES.has(admitted.family),
      };
      this.bus.emit('presentation:audioCue', audioPayload);
      this.bus.emit('audio:cue', audioPayload);
    }
    let emitted = false;
    if (contactKind && this._emitCombatContact(contactKind, payload)) emitted = true;
    if (emitStructure && this._spawnArcadeStructuralBurst(req)) emitted = true;
    return emitted;
  },

  // First voice per cue id per tick wins; a massacre tick adds at most one causal voice per
  // family on top of what the raw events already play.
  _claimCausalAudioEmit(audioId) {
    const tick = (this.state && this.state.tick) | 0;
    if (this._causalAudioTick !== tick || !this._causalAudioSeen) {
      this._causalAudioTick = tick;
      this._causalAudioSeen = new Set();
    }
    if (this._causalAudioSeen.has(audioId)) return false;
    this._causalAudioSeen.add(audioId);
    return true;
  },

  _onArcadeCausalReceipt(eventName, p) {
    if (!this._scene || !p) return false;
    const pos = this._posFrom(p, p.targetId ?? p.entityId ?? p.sourceId ?? p.id);
    if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return false;
    const direction = p.direction || p.dir || null;
    const req = _arcadeStructuralBurstReq;
    req.x = pos.x;
    req.z = pos.z;
    req.y = Number.isFinite(pos.y) ? pos.y : NaN;
    req.classId = 'ordinary';
    req.radius = Math.max(2, Number(p.radius) || Number(p.magnitude) || 4);
    if (direction && Number.isFinite(direction.x) && Number.isFinite(direction.z)) {
      req.dirX = direction.x;
      req.dirZ = direction.z;
      req.hasDir = 1;
    } else {
      req.dirX = 0;
      req.dirZ = 0;
      req.hasDir = 0;
    }
    req.velX = 0;
    req.velY = 0;
    req.velZ = 0;
    req.victimId = p.targetId ?? p.entityId ?? p.sourceId ?? p.id;
    req.axisAngle = 0;
    req.magnitude = Math.max(0.6, Number(p.magnitude) || 1);
    req.dv = 0;
    req.terrain = 0;
    req.hero = 0;
    return this._admitAndSpawnArcadeStructural(eventName, p);
  },

  _onArcadeBankShot(p, eventName) {
    if (!this._scene || !p) return false;
    const pos = p.receipt?.point || this._posFrom(p, p.targetId ?? p.id);
    if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return false;
    const approach = p.outgoing || p.approach || p.direction || p.dir || null;
    const req = _arcadeStructuralBurstReq;
    req.x = pos.x;
    req.z = pos.z;
    req.y = Number.isFinite(pos.y) ? pos.y : NaN;
    req.classId = 'ordinary';
    req.radius = Math.max(2, Number(p.radius) || 4);
    if (approach && Number.isFinite(approach.x) && Number.isFinite(approach.z)) {
      req.dirX = approach.x;
      req.dirZ = approach.z;
      req.hasDir = 1;
    } else {
      req.dirX = 0;
      req.dirZ = 0;
      req.hasDir = 0;
    }
    req.velX = 0;
    req.velY = 0;
    req.velZ = 0;
    req.victimId = p.targetId ?? p.id;
    req.axisAngle = 0;
    req.magnitude = Math.max(0.6, Number(p.magnitude) || 1);
    req.dv = 0;
    req.terrain = 0;
    const material = p.material || p.receipt?.material;
    const contactKind = material === 'mirror' ? 'mirror' : material === 'bank_stone' ? 'bank' : null;
    return this._admitAndSpawnArcadeStructural(eventName, p, true, contactKind);
  },

  _onArcadeStructuralPresentationCue(p) {
    const pos = (p && p.position) || this._posFrom(p, p && (p.targetId ?? p.sourceId));
    if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return false;
    const direction = p.direction || null;
    const req = _arcadeStructuralBurstReq;
    req.x = pos.x;
    req.z = pos.z;
    req.y = Number.isFinite(pos.y) ? pos.y : NaN;
    req.classId = 'ordinary';
    req.radius = Math.max(2, Number(p.radius) || Number(p.magnitude) || 4);
    if (direction && Number.isFinite(direction.x) && Number.isFinite(direction.z)) {
      req.dirX = direction.x;
      req.dirZ = direction.z;
      req.hasDir = 1;
    } else {
      req.dirX = 0;
      req.dirZ = 0;
      req.hasDir = 0;
    }
    req.velX = 0;
    req.velY = 0;
    req.velZ = 0;
    req.victimId = p.targetId ?? p.sourceId ?? p.id;
    req.axisAngle = 0;
    req.magnitude = Math.max(0.6, Number(p.magnitude) || 1);
    req.dv = 0;
    req.terrain = 0;
    return this._admitAndSpawnArcadeStructural('presentation:vfxCue', p);
  },

  // Kill, hard-collision, and bank-shot receipts request blades/arcs/shards through
  // admitStructuralFxCue (deriveVfxAdmissionMetadata). Combat owns the bank receipt; the
  // renderer never invents a bounce from an ordinary projectile:hit.
  // One live-table envelope test for every structural burst, including the small-kill shard
  // branch that composes outside the shared burst admission. World coordinates.
  _tableVfxCulled(x, z) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return true;
    const player = this.helpers && this.helpers.player
      ? this.helpers.player()
      : this._ent(this.state && this.state.playerId);
    if (!player || !player.pos) return false;
    const drawWu = this._tableVfxDrawWu || tableVfxDrawWuFromState(this.state);
    _arcadeStructuralCullPos.x = x;
    _arcadeStructuralCullPos.z = z;
    const look = tableLookAtDelta(this.state, player.pos, _arcadeStructuralCullPos, _tableLookAtScratch);
    return !shouldDrawTableVfx(look.x, look.z, drawWu);
  },

  _spawnArcadeStructuralBurst(req) {
    this._initArcadeStructural();
    if (!this._arcadeStructural || !req) return false;
    if (getLoadSession(this.state?.render)?.holds.vfxFrozen === true) return false;
    // Consume-and-clear the death receipt's breach heat: whatever burst runs next on this
    // shared scratch starts clean.
    const breachHeat = req.breachHeat || null;
    req.breachHeat = null;
    const x = req.x;
    const z = req.z;
    if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
    if (this._tableVfxCulled(x, z)) return false;

    const acc = resolveVfxAccessibilityProfile(this.state && this.state.settings);
    const reduced = !!(acc && acc.flashOpacityScale < 1) || this._isReduced();
    const serial = (this._arcadeStructuralSerial | 0) + 1;
    this._arcadeStructuralSerial = serial;
    const mixed = (mixArcadeVictimId(req.victimId) ^ Math.imul(serial, 0x85ebca6b)) | 0;
    const family = req.cause || 'direct';
    const collision = family === 'collision' || family === 'terrain';
    const presentation = resolveCausalVfxPresentation(family, {
      hero: req.hero === 1,
      capital: req.classId === 'capital',
      reduced,
      forcedColors: !!(this.state && this.state.settings && this.state.settings.accessibility
        && this.state.settings.accessibility.forcedColors),
    });
    const phase = presentation.phase;
    const local = this._toLocalXZ(x, z, this._spawnLocalXZ);
    const lx = local.x;
    const lz = local.z;
    const ly = Number.isFinite(req.y) ? req.y : NaN;
    const priority = normalizeVfxAdmissionPriority(req.priority);
    const radius = Math.max(2, Number(req.radius) || 6);
    const tvx = Number.isFinite(req.velX) ? req.velX : 0;
    const tvy = Number.isFinite(req.velY) ? req.velY : 0;
    const tvz = Number.isFinite(req.velZ) ? req.velZ : 0;
    let baseAngle;
    if (req.hasDir && (req.dirX * req.dirX + req.dirZ * req.dirZ) > 1e-16) {
      baseAngle = Math.atan2(req.dirZ, req.dirX);
    } else if (collision && Number.isFinite(req.axisAngle)) {
      baseAngle = req.axisAngle;
    } else {
      baseAngle = explosionPattern01(mixed, phase, 0, 0) * Math.PI * 2;
    }

    return spawnCausalStructuralBurst({
      fx: this._arcadeStructural,
      spec: _arcadeStructuralSpawnSpec,
      writeSpec: writeArcadeSpawnSpec,
      presentation,
      mixed,
      phase,
      baseAngle,
      lx,
      ly,
      lz,
      tvx,
      tvy,
      tvz,
      radius,
      priority,
      dv: Number(req.dv) || 0,
      reduced,
      pattern01: explosionPattern01,
      patternSigned: explosionPatternSigned,
      // Breach heat (inf-debris-wound-heat): consumed from the death receipt above; null for
      // every other burst family, forced-colors and mineral terrain keep their authored greys.
      breachHeat,
    }) > 0;
  },

  // The freshest wound's remaining heat for a killed hull, read from the same scar book the
  // wound smoke plans from. Presentation only; null when the death carries no such wound.
  _killBreachHeat(victimId) {
    if (victimId == null) return null;
    const layer = this._causeMarks || this._ensureCauseMarks();
    if (!layer) return null;
    const now = this._causeNow();
    let freshest = null;
    for (const slot of layer.scars.slots) {
      if (!slot || slot.hullId !== victimId || slot.wr == null || !Number.isFinite(slot.born)) continue;
      const age = now - slot.born;
      if (age < 0 || age >= WOUND_METAL_HEAT_S) continue;
      if (!freshest || slot.born > freshest.born) freshest = slot;
    }
    if (!freshest) return null;
    const heat = resolveWoundMetalHeat(freshest, now, this._breachHeatScratch || (this._breachHeatScratch = {}));
    return heat.gain01 > 0 ? heat : null;
  },

  ...createExplosionPresentationMethods({
    SPR_COMBUSTION,
    SPR_FLASH,
    SPR_PUFF,
    SPR_RING,
  }),
  _explode(p, big) {
    if (!this._scene) return false;
    const radius = Math.max(3, p && p.radius || 6);
    const classId = big || radius >= 45 ? 'capital' : (radius < 9 ? 'small' : 'ordinary');
    return this._queueExplosion(p, classId);
  },

  // -------------------------------------------------------------------------
  // Seeded station-side operations. The simulation director owns occurrence, path, and lifetime;
  // VFX owns a fixed six-record pool that samples those paths onto the existing instanced trail and
  // sprite substrates. No ambient event creates a sim entity here, and duplicate event ids are a
  // no-op. Each family has a silhouette + trajectory read, not merely a different tint.
  // -------------------------------------------------------------------------
  _onStationSideEvent(p) {
    this._wakeVfx('stationSideEvents', 'stationOperation');
    const profile = resolveStationSideEventVfxProfile(p && p.kind);
    const from = p && p.from;
    const to = p && p.to;
    if (!profile || !from || !to
      || !Number.isFinite(from.x) || !Number.isFinite(from.z)
      || !Number.isFinite(to.x) || !Number.isFinite(to.z)) return false;

    const eventId = p.eventId == null ? null : String(p.eventId);
    const slots = this._stationSideEventSlots;
    if (!slots || !slots.length) return false;
    if (eventId != null) {
      for (let i = 0; i < slots.length; i++) {
        if (slots[i].alive && slots[i].eventId === eventId) return false;
      }
    }

    let station = this._ent(p.stationId);
    if (!station && typeof p.stationId === 'string') {
      const numericId = Number(p.stationId);
      if (Number.isFinite(numericId)) station = this._ent(numericId);
    }
    // Orbit/crawl paths require their station center. Refuse a phantom local loop if the station
    // vanished on a sector boundary before the renderer saw the event.
    if ((profile.trajectory === 'hull-crawl' || profile.trajectory === 'docking-orbit'
      || profile.trajectory === 'dish-sweep')
      && (!station || !station.pos)) return false;

    let slot = null;
    for (let i = 0; i < slots.length; i++) {
      const index = (this._stationSideEventCursor + i) % slots.length;
      if (!slots[index].alive) {
        slot = slots[index];
        this._stationSideEventCursor = (index + 1) % slots.length;
        break;
      }
    }
    if (!slot) {
      slot = slots[this._stationSideEventCursor];
      this._stationSideEventCursor = (this._stationSideEventCursor + 1) % slots.length;
    } else {
      this._stationSideEventActive++;
    }

    slot.alive = true;
    slot.age = 0;
    slot.duration = Math.max(0.25, Math.min(180,
      Number.isFinite(p.durationS) ? p.durationS : profile.defaultDurationS));
    slot.eventId = eventId;
    slot.stationId = station && station.id != null ? station.id : p.stationId;
    slot.entityId = p.entityIds && p.entityIds.length ? p.entityIds[0] : null;
    slot.kind = profile.id;
    slot.profile = profile;
    slot.bearing = Number.isFinite(p.bearing) ? p.bearing : 0;
    slot.fromX = from.x;
    slot.fromZ = from.z;
    slot.toX = to.x;
    slot.toZ = to.z;
    slot.centerX = station && station.pos ? station.pos.x : (from.x + to.x) * 0.5;
    slot.centerZ = station && station.pos ? station.pos.z : (from.z + to.z) * 0.5;
    slot.lastEmitStep = -1;

    this._stationSideEventStarts++;
    this._lastStationSideEventKind = profile.id;
    this._getStationOperationVfx().acceptStation(slot, this.state);
    return true;
  },

  _retireStationSideEvent(slot) {
    if (!slot || !slot.alive) return;
    slot.alive = false;
    slot.eventId = null;
    slot.stationId = null;
    slot.entityId = null;
    slot.kind = null;
    slot.profile = null;
    slot.lastEmitStep = -1;
    this._stationSideEventActive = Math.max(0, this._stationSideEventActive - 1);
  },

  _clearStationSideEvents() {
    this._stationOperationVfx?.clear('station');
    const slots = this._stationSideEventSlots;
    if (slots) {
      for (let i = 0; i < slots.length; i++) this._retireStationSideEvent(slots[i]);
    }
    this._stationSideEventActive = 0;
  },

  _stationSideEventsRelevant() {
    return (this._stationSideEventActive || 0) > 0;
  },

  _updateStationSideEvents(step) {
    const slots = this._stationSideEventSlots;
    if (!slots || !slots.length) return 0;
    const settings = this.state && this.state.settings || null;
    const video = settings && settings.video || null;
    const accessibility = settings && settings.accessibility || null;
    const reducedMotion = !!(
      (video && video.motionReduce)
      || (accessibility && accessibility.motionPreference === 'reduce')
    );
    const player = this.helpers && this.helpers.player
      ? this.helpers.player()
      : this._ent(this.state.playerId);
    const drawWu = this._tableVfxDrawWu || tableVfxDrawWuFromState(this.state);
    let emitted = 0;

    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i];
      if (!slot.alive) continue;
      slot.age += step;
      if (slot.age >= slot.duration) {
        this._retireStationSideEvent(slot);
        continue;
      }

      const station = this._ent(slot.stationId);
      if (station && station.pos) {
        slot.centerX = station.pos.x;
        slot.centerZ = station.pos.z;
      } else if (slot.profile.trajectory === 'hull-crawl'
        || slot.profile.trajectory === 'docking-orbit'
        || slot.profile.trajectory === 'dish-sweep') {
        this._retireStationSideEvent(slot);
        continue;
      }
      const frame = writeStationSideEventVfxFrame(
        slot.profile,
        slot.age,
        slot.duration,
        slot.fromX,
        slot.fromZ,
        slot.toX,
        slot.toZ,
        slot.centerX,
        slot.centerZ,
        slot.bearing,
        reducedMotion,
        slot.frame,
      );

      // A budgeted patrol has a real sim ship. Decorate its live pose rather than drawing a second
      // fake mover; the pure from→to path remains the fallback if spawning degraded to cosmetics.
      const entity = slot.entityId != null ? this._ent(slot.entityId) : null;
      if (slot.kind === 'patrol_launch' && slot.entityId != null
        && (!entity || entity.alive === false || !entity.pos)) {
        this._retireStationSideEvent(slot);
        continue;
      }
      if (entity && entity.alive !== false && entity.pos) {
        frame.x = entity.pos.x;
        frame.z = entity.pos.z;
        let dx = entity.vel && Number(entity.vel.x) || 0;
        let dz = entity.vel && Number(entity.vel.z) || 0;
        const speed = Math.hypot(dx, dz);
        if (speed <= 1e-5) {
          const heading = Number.isFinite(entity.rot) ? entity.rot : slot.bearing;
          dx = Math.cos(heading);
          dz = Math.sin(heading);
        }
        const length = Math.hypot(dx, dz) || 1;
        frame.dirX = dx / length;
        frame.dirZ = dz / length;
        frame.normalX = -frame.dirZ;
        frame.normalZ = frame.dirX;
      }
      if (player && player.pos) {
        const look = tableLookAtDelta(this.state, player.pos, frame, _tableLookAtScratch);
        if (!shouldDrawTableVfx(look.x, look.z, drawWu)) continue;
      }

      if (frame.emitStep === slot.lastEmitStep) continue;
      slot.lastEmitStep = frame.emitStep;
      emitted += this._emitStationSideEventAccent(slot, reducedMotion);
    }
    return emitted;
  },

  _getStationOperationVfx() {
    if (!this._stationOperationVfx) this._stationOperationVfx = new StationOperationVfx(
      this._scene, this._combatBeamLocalizer);
    return this._stationOperationVfx;
  },

  _updateStationOperationVfx() {
    return this._stationOperationVfx?.update(this.state) || 0;
  },

  // The released station owns these emissive window and navigation surfaces.
  _updateStationNightLights() {
    if (!this.state) return 0;
    if (!this._stationNightLights) this._stationNightLights = new StationNightLightLayer();
    return this._stationNightLights.update(indexedTypeScan(this.state, 'stations'), this.state);
  },

  _stationNightLightsDispose() {
    this._stationNightLights?.dispose();
    this._stationNightLights = null;
  },

  // Beacon lamp life (inf-beacon-lamp): world beacons — a claim buoy holding a paid-for safe
  // zone, a permanent route buoy — carry a working lamp read. Bead slots ride the beacon view
  // roots. Beacons have no typed index lane, so the scan walks radarContacts (falling back to
  // the fat entityList) and the layer keeps the beacon predicate in both modes. Runs every
  // frame: the warn double-flash's pulses are shorter than any sane scan cadence.
  _updateBeaconLampLife() {
    if (!this.state) return 0;
    if (!this._beaconLampLife) this._beaconLampLife = new BeaconLampLayer();
    const accessibility = resolveVfxAccessibilityProfile(this.state && this.state.settings);
    return this._beaconLampLife.update(
      indexedTypeScan(this.state, 'radarContacts'),
      Number.isFinite(worldNowFor(this.state)) ? worldNowFor(this.state) : this._t,
      accessibility.id !== 'full',
    );
  },

  _beaconLampLifeDispose() {
    this._beaconLampLife?.dispose();
    this._beaconLampLife = null;
  },

  _emitStationSideEventAccent() {
    // Native cadence still owns operation timing; the retained matter owner renders
    // continuous paths each frame instead of respawning tiny strokes at each beat.
    return 0;
  },

  _spawnStationSideEventStreak(
    x, y, z, life, width, length, opacity, color, vx, vz, axisX, axisZ,
  ) {
    // Restored: ce36f6f5f deleted this forwarder with the station-operation
    // migration but the NPC-job-signature call sites still use it (TypeError
    // every frame). Same forward as before, 1/0 emitted convention.
    return this._spawnProjectileTrailStreak(
      x, y, z, life, width, length, opacity, color, vx, vz, axisX, axisZ,
    ) ? 1 : 0;
  },

  // -------------------------------------------------------------------------
  // R6B authored Ceres action punctuation. Traffic validates and applies the action; this event
  // consumer revalidates the exact receipt against still-live authority, snapshots global points,
  // and thereafter draws only from the controller's detached scalar slots.
  // -------------------------------------------------------------------------

  _onCeresJobActionReceipt(receipt) {
    this._wakeVfx('ceresJobActions', 'stationOperation');
    if (!this._ceresJobActionVfx?.accept(receipt, this.state, this.helpers)) return false;
    for (const slot of this._ceresJobActionVfx.slots) {
      if (slot.alive && slot.receiptId === receipt.receiptId) {
        this._getStationOperationVfx().acceptJob(slot, receipt, this.state);
        break;
      }
    }
    return true;
  },

  _updateCeresJobActionVfx(dt) {
    if (!this._ceresJobActionVfx) return 0;
    const accessibility = resolveVfxAccessibilityProfile(this.state && this.state.settings);
    const reducedMotion = accessibility.id === 'reduced-motion'
      || accessibility.id === 'reduced-motion-and-flash';
    return this._ceresJobActionVfx.update(
      dt,
      reducedMotion,
      accessibility.flashOpacityScale < 1,
      this._ceresJobActionEmitter,
    );
  },

  // -------------------------------------------------------------------------
  // WF-12 law/heat telegraph (scan sweep · suspicion · WANTED flip).
  // Presentation only: stamps from player:scannedByPatrol / heat:changed, draws via the shared
  // event-light pool. Never writes heat/law state. No full-screen flash path.
  // -------------------------------------------------------------------------

  _onLawHeatScan(payload) {
    this._wakeVfx('lawHeatTelegraph');
    if (!this._lawHeatTelegraph) return false;
    this._lawHeatWakeSeq = (this._lawHeatWakeSeq | 0) + 1;
    this._lawHeatQuietEmpty = false;
    const p = payload && typeof payload === 'object' ? { ...payload } : {};
    const state = this.state;
    // Resolve scanned hull position from authoritative entity truth when the payload omits pos.
    if (!(p.pos && Number.isFinite(p.pos.x) && Number.isFinite(p.pos.z))) {
      const targetId = p.targetId != null
        ? p.targetId
        : (state && state.playerId != null ? state.playerId : null);
      if (p.targetId == null && targetId != null) p.targetId = targetId;
      const ent = targetId != null ? this._ent(targetId) : null;
      if (ent && ent.pos) p.pos = { x: ent.pos.x || 0, z: ent.pos.z || 0 };
    } else if (p.targetId == null && state && state.playerId != null) {
      p.targetId = state.playerId;
    }
    const nowS = state && Number.isFinite(worldNowFor(state)) ? worldNowFor(state) : this._t || 0;
    return this._lawHeatTelegraph.acceptScan(p, nowS);
  },

  _onLawHeatChanged(payload) {
    this._wakeVfx('lawHeatTelegraph');
    if (!this._lawHeatTelegraph) return null;
    this._lawHeatWakeSeq = (this._lawHeatWakeSeq | 0) + 1;
    this._lawHeatQuietEmpty = false;
    return this._lawHeatTelegraph.acceptHeat(payload || {});
  },

  _updateLawHeatTelegraph(dt) {
    if (!this._lawHeatTelegraph) return 0;
    // Quiet settled flight: idle law/heat still paid a11y resolve + controller.update
    // + stamp() alloc + light-pool find/release every tick with no live cues. Latch
    // after first empty publish; wake on scan/heat accept seq. Soft-GPU fps not claimed.
    const wakeSeq = this._lawHeatWakeSeq | 0;
    if (this._lawHeatQuietEmpty && wakeSeq === this._lawHeatQuietSeq) {
      return 0;
    }
    const accessibility = resolveVfxAccessibilityProfile(this.state && this.state.settings);
    const reducedMotion = accessibility.id === 'reduced-motion'
      || accessibility.id === 'reduced-motion-and-flash';
    const reducedFlash = accessibility.flashOpacityScale < 1
      || accessibility.eventLightPeakScale < 1;
    const heatValue = this.state && this.state.player && Number.isFinite(this.state.player.heat)
      ? this.state.player.heat
      : null;
    const live = this._lawHeatTelegraph.update(dt, { reducedMotion, heatValue });
    this._applyLawHeatTelegraphLights(reducedMotion, reducedFlash, accessibility);
    if (live === 0) {
      this._lawHeatQuietEmpty = true;
      this._lawHeatQuietSeq = wakeSeq;
    } else {
      this._lawHeatQuietEmpty = false;
    }
    return live;
  },

  _applyLawHeatTelegraphLights(reducedMotion, reducedFlash, accessibility) {
    const ctrl = this._lawHeatTelegraph;
    if (!ctrl) return;
    const snap = ctrl.stamp();
    const peakScale = accessibility && Number.isFinite(accessibility.eventLightPeakScale)
      ? accessibility.eventLightPeakScale
      : 1;
    // Combat event lights follow eventLightPeakScale (FB-077: a 0.1 floor, never zero).
    // Sustained law status cues are not combat flashes — a calm floor keeps the same
    // authoritative facts readable (GDX-A25). That combat floor sits under the calm floor;
    // using it raw drops a low suspicion cue through the 0.02 light cull.
    const statusPeak = reducedMotion
      ? Math.max(peakScale, reducedFlash ? 0.22 : 0.35)
      : peakScale;
    const flashDim = reducedFlash ? 0.55 : 1;

    // ── Scan sweep: sustained directional pass over the scanned hull ──
    if (snap.scanSweep && snap.scanSweep.active) {
      const sweep = snap.scanSweep;
      let x = sweep.x;
      let z = sweep.z;
      if (sweep.targetId != null) {
        const ent = this._ent(sweep.targetId);
        if (ent && ent.pos) {
          x = ent.pos.x || 0;
          z = ent.pos.z || 0;
          const radius = Math.max(4, ent.radius || 6);
          const angle = scanSweepAngle(sweep.age, sweep.life, reducedMotion);
          x += Math.cos(angle) * radius * 1.15;
          z += Math.sin(angle) * radius * 1.15;
        }
      }
      const intensity = scanSweepIntensity(sweep.age, sweep.life, reducedMotion)
        * flashDim
        * statusPeak;
      this._upsertLawHeatSustainedLight(
        LAW_HEAT_LIGHT_KEY.SCAN_SWEEP,
        x, z,
        LAW_HEAT_COLORS.scanSweep,
        intensity * 2.4,
        90,
        LAW_HEAT_ADMISSION.SCAN_SWEEP,
      );
    } else {
      this._releaseLawHeatSustainedLight(LAW_HEAT_LIGHT_KEY.SCAN_SWEEP);
    }

    // ── Suspicion: low persistent cue scaling with heat approach to WANTED ──
    if (snap.suspicion && snap.suspicion.active) {
      const pp = this._playerPos();
      const intensity = suspicionDisplayIntensity(snap.suspicion.intensity, reducedMotion)
        * flashDim
        * statusPeak;
      this._upsertLawHeatSustainedLight(
        LAW_HEAT_LIGHT_KEY.SUSPICION,
        pp.x || 0, pp.z || 0,
        LAW_HEAT_COLORS.suspicion,
        intensity * 1.6,
        110,
        LAW_HEAT_ADMISSION.SUSPICION,
      );
    } else {
      this._releaseLawHeatSustainedLight(LAW_HEAT_LIGHT_KEY.SUSPICION);
    }

    // ── WANTED flip: one bounded accent (transient pool slot). Never full-screen. ──
    const pulseSerial = ctrl.consumeWantedPulse && ctrl.consumeWantedPulse();
    if (pulseSerial) {
      const pp = this._playerPos();
      // _flashLight already multiplies by eventLightPeakScale. FB-077 keeps a 0.1 floor under
      // reduced motion, so this branch still runs there — the 'calm' severity is its authored
      // reduced form. Only a zeroed floor takes the sustained-light path for a calm landed
      // accent that still respects no full-screen flash.
      if (peakScale > 0) {
        this._eventLight(
          { x: pp.x || 0, z: pp.z || 0 },
          'law',
          {
            severity: reducedMotion ? 'calm' : undefined,
            color: LAW_HEAT_COLORS.wantedFlip,
            peakMul: flashDim,
            priority: LAW_HEAT_ADMISSION.WANTED_FLIP,
          },
        );
      } else {
        // Calm one-shot via a short sustained claim that the stamp lifetime will release.
        this._upsertLawHeatSustainedLight(
          'law-wanted-flip',
          pp.x || 0, pp.z || 0,
          LAW_HEAT_COLORS.wantedFlip,
          (reducedFlash ? 0.9 : 1.4) * statusPeak,
          140,
          LAW_HEAT_ADMISSION.WANTED_FLIP,
        );
      }
    }
    // Retire the reduced-motion WANTED accent when the flip stamp ends.
    if (!(snap.wantedFlip && snap.wantedFlip.active) && peakScale <= 0) {
      this._releaseLawHeatSustainedLight('law-wanted-flip');
    }
  },

  _upsertLawHeatSustainedLight(key, x, z, color, intensity, range, priority) {
    if (!this._lights || !key) return false;
    const peak = Math.max(0, intensity);
    if (peak <= 0.02) {
      this._releaseLawHeatSustainedLight(key);
      return false;
    }
    let slot = this._findSustainedEventLight(key);
    if (!slot) {
      slot = this._claimEventLightSlot(priority, key);
      if (!slot) return false;
    }
    const local = this._toLocalXZ(
      Number.isFinite(x) ? x : 0,
      Number.isFinite(z) ? z : 0,
      this._lawHeatTelegraphLocal || this._spawnLocalXZ,
    );
    slot.obj.position.set(local.x, 10, local.z);
    if (typeof color === 'number') slot.obj.color.setHex(color);
    else slot.obj.color.set(color);
    slot.obj.distance = range || 100;
    slot.obj.intensity = peak * EVENT_LIGHT_GAIN;
    slot.intensity = peak;
    slot.peak = peak;
    slot.decay = 0;
    slot.t = 0;
    slot.sustained = true;
    slot.admissionPriority = priority;
    return true;
  },

  _releaseLawHeatSustainedLight(key) {
    return this._retireEventLightSlot(this._findSustainedEventLight(key));
  },

  _emitCeresJobActionVfx() {
    // The validating controller retains the original pulse/cap rhythm. Its accepted
    // scalar slot is consumed by StationOperationVfx without another admission path.
    return 0;
  },

  _clearCeresJobActionVfx() {
    this._stationOperationVfx?.clear('job');
    if (this._ceresJobActionVfx) this._ceresJobActionVfx.clear();
    let cursor = 0;
    while (this._spr && cursor < this._liveSpriteCount) {
      const index = this._activeSprites[cursor];
      if (this._spr[index].ceresJobActionOwner === true) this._retireSprite(index);
      else cursor++;
    }
    cursor = 0;
    while (this._ts && cursor < this._liveTrailStreakCount) {
      const index = this._activeTrailStreaks[cursor];
      if (this._ts[index].ceresJobActionOwner === true) this._retireTrailStreak(index);
      else cursor++;
    }
    if (this._trailStreakPool) this._commitTrailStreakInstances();
    if (this._spriteBatches) this._integrateSprites(0);
    return true;
  },

  _clearLawHeatTelegraph() {
    if (this._lawHeatTelegraph) this._lawHeatTelegraph.clear();
    this._releaseLawHeatSustainedLight(LAW_HEAT_LIGHT_KEY.SCAN_SWEEP);
    this._releaseLawHeatSustainedLight(LAW_HEAT_LIGHT_KEY.SUSPICION);
    this._releaseLawHeatSustainedLight('law-wanted-flip');
    this._lawHeatQuietEmpty = false;
    this._lawHeatQuietSeq = -1;
    return true;
  },

  // -------------------------------------------------------------------------
  // NPC work signatures — "The Working Light" (design/fiction/THE_WORKING_LIGHT.md).
  //
  // The job kernel already knows what every civilian hull is doing; until now nothing drew it, so a
  // miner mid-cut and a hauler asleep at a waypoint were the same silent shape. This layer PULLS the
  // live job bag each cadence tick and paints the working state onto the SAME instanced trail/sprite
  // substrates everything else here uses — no per-ship mesh, no new draw call, no sim writes.
  //
  // Pull rather than listen: the runtime emits `npcjobs:*` on PHASE COMPLETION, so a slot installed
  // from an event is permanently one phase stale, and a dropped event leaves a ghost signalling a job
  // that ended. Reading the bag makes the renderer stateless about lifecycle instead.
  // -------------------------------------------------------------------------

  /** Cheap enough to run every frame: returns on the first key without allocating an array. */
  _npcJobSignaturesRelevant() {
    const bag = this.state && this.state.npcJobs;
    const byId = bag && bag.byId;
    if (!byId) return false;
    // eslint-disable-next-line no-unreachable-loop -- existence probe; the first key is the answer.
    for (const key in byId) { if (byId[key]) return true; break; }
    return false;
  },

  _sleepNpcJobSignatures() {
    const slots = this._npcJobSignatureSlots;
    if (slots) {
      for (let i = 0; i < slots.length; i++) {
        slots[i].jobId = null;
        slots[i].profileId = null;
        slots[i].lastEmitStep = -1;
        slots[i].elapsed = 0;
      }
    }
    this._npcJobSignatureActive = 0;
    this._npcJobSignatureDrawn = 0;
    this._cadenceNpcJobSignature = 0;
    const pirateSlot = this._pirateInterceptScratch;
    if (pirateSlot) {
      pirateSlot.elapsed = 0;
      resetNpcJobContactScratch(pirateSlot);
    }
  },

  /**
   * Pull/sleep NPC job signatures with quiet-empty latch.
   * Empty bag still paid existence probe + 12-slot sleep every tick; latch after first
   * empty sleep when npcJobs.revision is trustworthy; wake on revision bump.
   * Soft-GPU fps not claimed.
   * @returns {boolean} true when the subsystem drew this frame
   */
  _syncNpcJobSignatures(dt) {
    if (this._npcJobSignaturesQuietAsleep) {
      const bag = this.state && this.state.npcJobs;
      const rev = bag && Number.isInteger(bag.revision) ? bag.revision : null;
      if (rev != null && rev === this._npcJobSignaturesQuietRev) {
        return false;
      }
      this._npcJobSignaturesQuietAsleep = false;
    }
    if (this._npcJobSignaturesRelevant()) {
      const jobStep = this._consumeCadence(
        '_cadenceNpcJobSignature',
        dt,
        VFX_NPC_JOB_SIGNATURE_HZ,
      );
      return jobStep > 0 && this._updateNpcJobSignatures(jobStep) > 0;
    }
    this._sleepNpcJobSignatures();
    const bag = this.state && this.state.npcJobs;
    const rev = bag && Number.isInteger(bag.revision) ? bag.revision : null;
    if (rev != null) {
      this._npcJobSignaturesQuietAsleep = true;
      this._npcJobSignaturesQuietRev = rev;
    } else {
      this._npcJobSignaturesQuietAsleep = false;
      this._npcJobSignaturesQuietRev = -1;
    }
    return false;
  },

  ...createNpcJobSignatureMethods({
    SPR_FLASH,
    SPR_PUFF,
    SPR_RING,
    _tableLookAtScratch,
    initNpcJobContactScratch,
    resetNpcJobContactScratch,
  }),

  _initMiningBeam() {
    if (!this._scene) return;
    const geo = createToolConduitGeometry();

    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#60d0ff'),
      transparent: true, opacity: 0.7,
      depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      forceSinglePass: true,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 10;
    mesh.visible = false;
    this._scene.add(mesh);

    // Core glow — a second, wider, dimmer beam layered underneath for bloom feel.
    const geo2 = geo.clone();
    const mat2 = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#60d0ff'),
      transparent: true, opacity: 0.25,
      depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      forceSinglePass: true,
    });
    const glow = new THREE.Mesh(geo2, mat2);
    glow.frustumCulled = false;
    glow.renderOrder = 9;
    glow.visible = false;
    this._scene.add(glow);

    const shaderShared = {
      time: { value: 0 }, flow: { value: 1 }, power: { value: 0 }, motion: { value: 1 },
      verb: { value: 0 }, stop: { value: -1 }, seed: { value: 0 },
      contactRadius: { value: 5 }, targetRadius: { value: 6 },
      start: { value: new THREE.Vector3() }, end: { value: new THREE.Vector3() },
      coreRadius: { value: 0.8 }, sheathRadius: { value: 2.5 },
    };
    installToolConduitShader(mat, shaderShared, 'core');
    installToolConduitShader(mat2, shaderShared, 'sheath');

    this._miningBeam = {
      mesh, glow, active: false, t: 0, attack: 0, release: 0, serial: 0, sparkAcc: 0,
      sourceAnchor: { x: 0, z: 0 }, targetAnchor: { x: 0, z: 0 },
      socketPoint: new THREE.Vector3(), sourceSocket: null, color: '#60d0ff', shaderShared,
    };
  },

  _onMiningStart(p) {
    this._wakeVfx('miningBeam', 'seamMarkers');
    if (!this._miningBeam) {
      if (!this._scene) return;
      this._initMiningBeam();
    }
    if (!this._miningBeam) return;
    const beam = this._miningBeam;
    // Retargeting mid-beam must not re-spool: the attack only resets on an inactive -> active edge.
    if (!beam.active) {
      beam.attack = 0; beam.t = 0; beam.sparkAcc = 0;
      beam.shaderShared.seed.value = (++beam.serial * 2.399963 + String(p?.targetId || '').length * .71) % 6.283185;
      const player = this.helpers?.player?.() || this._ent(this.state.playerId);
      beam.sourceSocket = player?.view?.root?.getObjectByName?.('SOCKET_Mining_Front') || null;
    }
    beam.shaderShared.stop.value = -1;
    beam.release = 0;
    beam.active = true;
    beam.cutContact = null;
    this._miningBeam.targetId = (p && p.targetId) || null;
    this._miningBeam.verb = (p && p.verb) || 'extract';
    beam.shaderShared.verb.value = beam.verb === 'cut' ? 1 : beam.verb === 'repair' ? 2 : beam.verb === 'transfer' ? 3 : 0;
    const target = p && p.targetId ? this._ent(p.targetId) : null;
    let col = '#60d0ff';
    if (this._miningBeam.verb === 'cut') {
      col = '#fffaf0';
    } else if (this._miningBeam.verb === 'repair') {
      col = '#ffc35c';
    } else if (this._miningBeam.verb === 'transfer') {
      col = '#39d0ff';
    } else if (target && target.data) {
      col = oreColor(target.data.typeId);
    }
    this._miningBeam.color = col;
    if (this._miningBeam.mesh && this._miningBeam.mesh.material) this._miningBeam.mesh.material.color.set(col);
    if (this._miningBeam.glow && this._miningBeam.glow.material) this._miningBeam.glow.material.color.set(col);
  },

  _onMiningStop() {
    if (!this._miningBeam) return;
    const beam = this._miningBeam;
    if (!beam.active) return;
    // Stop feeding immediately; already launched matter clears the chord before the work faces cool.
    beam.active = false;
    beam.release = 1;
    beam.shaderShared.stop.value = beam.t;
  },

  _updateMiningBeam(dt) {
    const beam = this._miningBeam;
    if (!beam || (!beam.active && beam.release <= 0)) return;
    const accessibility = resolveVfxAccessibilityProfile(this.state?.settings);
    const reduced = accessibility.id.includes('motion');
    beam.t += dt;
    beam.shaderShared.time.value = beam.t;
    beam.shaderShared.power.value = accessibility.flashOpacityScale;
    beam.shaderShared.motion.value = reduced ? 0 : 1;
    beam.shaderShared.flow.value = beam.verb === 'extract' ? -1 : 1;
    if (!beam.active) {
      beam.release = Math.max(0, beam.release - dt / MINING_BEAM_RELEASE_S);
      if (beam.release <= 0) { beam.mesh.visible = beam.glow.visible = false; return; }
    } else beam.attack = Math.min(1, beam.attack + dt / MINING_BEAM_ATTACK_S);
    const player = this.helpers?.player?.() || this._ent(this.state.playerId);
    const target = beam.targetId ? this._ent(beam.targetId) : null;
    if (!player?.alive || !target?.alive) { this._onMiningStop(); return; }
    const alpha = this._renderInterpolationAlpha();
    const source = presentedAnchorXZ(player, alpha, beam.sourceAnchor);
    const destination = presentedAnchorXZ(target, alpha, beam.targetAnchor);
    const heading = presentedAnchorRot(player, alpha);
    let sxG = source.x + Math.cos(heading) * (player.radius || 6) * .82;
    let szG = source.z + Math.sin(heading) * (player.radius || 6) * .82, sy = 1.5;
    const pose = this.helpers?.socketWorldPose?.(player.id, 'SOCKET_Mining_Front');
    if (pose) { sxG = pose.x; szG = pose.z; sy = pose.y || 0; }
    else if (beam.sourceSocket?.parent) {
      beam.sourceSocket.updateWorldMatrix(true, false);
      beam.sourceSocket.getWorldPosition(beam.socketPoint);
      const global = beam.sourceAnchor;
      global.x = beam.socketPoint.x; global.z = beam.socketPoint.z;
      this._frameMembrane?.toGlobal(global, global);
      sxG = global.x; szG = global.z; sy = beam.socketPoint.y;
    }
    const dx = sxG - destination.x, dz = szG - destination.z, dist = Math.hypot(dx, dz) || 1;
    const r = target.radius || 6;
    let txG = destination.x + dx / dist * r;
    let tzG = destination.z + dz / dist * r;
    if (beam.cutContact) {
      const yaw = presentedAnchorRot(target, alpha);
      const c = Math.cos(yaw), s = Math.sin(yaw);
      const { x, z } = beam.cutContact;
      txG = destination.x + x * c - z * s;
      tzG = destination.z + x * s + z * c;
    }
    const start = this._toLocalXZ(sxG, szG, this._spawnLocalXZ);
    const end = this._toLocalXZ(txG, tzG, this._entityLocalXZ);
    beam.shaderShared.start.value.set(start.x, sy, start.z);
    beam.shaderShared.end.value.set(end.x, 1.5, end.z);
    const verb = beam.verb || 'extract';
    // Substantial three-dimensional channels, independent of arrival/cutoff. The shader moves
    // material through them and articulates the receiving surface, including the cooling tail.
    // A tight beam, not a searchlight: a thin hot core in a narrow sheath; the CONTACT carries the
    // energy (kit: hot point, chips and sparks at the rock), so the line itself stays slim.
    beam.shaderShared.coreRadius.value = verb === 'cut' ? 0.7 : verb === 'repair' ? 0.9 : 0.8;
    beam.shaderShared.sheathRadius.value = verb === 'cut' ? 1.2 : verb === 'repair' ? 1.5 : 1.4;
    if (beam.active && !reduced) this._ensurePowerFx()?.miningContact(txG, tzG, dx / dist, dz / dist, verb, dt);
    beam.shaderShared.contactRadius.value = Math.max(3.6, Math.min(8, r * .65));
    beam.shaderShared.targetRadius.value = r;
    beam.mesh.visible = beam.glow.visible = true;
    beam.mesh.material.opacity = verb === 'cut' ? .82 : .72;
    beam.glow.material.opacity = .14;
    if (verb === 'cut' && beam.active && !reduced) {
      // Fixed cadence and seeded direction avoid frame-rate dependent spark showers.
      beam.sparkAcc += dt;
      if (beam.sparkAcc >= .055) {
        beam.sparkAcc %= .055;
        const k = Math.floor(beam.t / .055), phase = beam.shaderShared.seed.value + k * 2.399963;
        const angle = Math.atan2(dz, dx) + Math.sin(phase) * 1.15;
        const speed = 16 + 14 * (.5 + .5 * Math.sin(phase * 1.7));
        this._spawnProjectileTrailStreak(txG, 1.6, tzG, .32, .16, 1.6, .8,
          k % 3 ? '#ffc35c' : '#fff1da', Math.cos(angle) * speed, Math.sin(angle) * speed,
          Math.cos(angle), Math.sin(angle));
      }
    }
  },

  // -------------------------------------------------------------------------
  // Tether cable (GDD §4.3): the player-facing read of the massline. A segmented additive ribbon
  // between the ship's NOSE and the latched target: bows with slack, straightens and heats
  // cyan→amber→red with tether.load / tether.phase (the presentation signals — sim writes, we
  // read). Physical tether.strain is an UPPER path only, never the sole key: see the long note at
  // the strain read in _updateTetherCable for why (it is ~1e-4 in real play). Runs a decaying
  // traveling wave for the first beat after latch (the "whip"). Cut = quick fade;
  // break = spark burst at both ends (tether:broke). Pure cosmetics — never touches sim state.
  // -------------------------------------------------------------------------
  _initTetherCable() {
    if (!this._scene) return;
    // Resident cable surface. The span count is chosen per frame from the curve's own sampling
    // error (masslinePresentation resolveMasslineCableProfile), so a quiet or reduced-motion line
    // draws 6 spans and a worked one draws 32-48 - which is where the old fixed 24 was
    // under-sampling its own load shiver into the jagged read its comment set out to avoid.
    const core = createMasslineRibbonSurface(MASSLINE_CABLE_SEGMENT_CAPACITY);
    const sheath = createMasslineRibbonSurface(MASSLINE_CABLE_SEGMENT_CAPACITY);
    const collars = createMasslineCollarSurface(MASSLINE_CABLE_COLLAR_COUNT);
    const centerline = createMasslineCenterline(MASSLINE_CABLE_SEGMENT_CAPACITY);
    const geo = core.geometry;

    // Core draw: the white-hot filament. `sheath: 0` selects the tight cross-section that saturates
    // to white and runs far above 1.0 in linear HDR, which is what clips through ACES and feeds the
    // bloom bright pass. Grammar §9.2 — the taut Massline is meant to be the brightest thing here.
    const mat = createMasslineRibbonMaterial({
      name: 'sf-tether-core',
      color: 0x39d0ff,
      intensity: 6.2,
      opacity: 0.78,
      pulseSpeed: 3.1,
      sheath: 0,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 10;
    mesh.visible = false;
    this._scene.add(mesh);

    const glowGeo = sheath.geometry;
    // Halo draw: the wide saturated sheath around the core. `sheath: 1` keeps the tension colour
    // instead of washing to white, so the cable reads as a coloured volume with a white centre
    // rather than as one flat tinted stripe.
    const glowMat = createMasslineRibbonMaterial({
      name: 'sf-tether-halo',
      color: 0x39d0ff,
      intensity: 2.8,
      opacity: 0.2,
      pulseSpeed: 2.4,
      sheath: 1,
    });
    const glow = new THREE.Mesh(glowGeo, glowMat);
    glow.frustumCulled = false;
    glow.renderOrder = 9;
    glow.visible = false;
    this._scene.add(glow);

    // Load ferrules. These were ten flat additive rectangles on a plain MeshBasicMaterial - the one
    // named open defect left in this family (VFX_POLISH_PASS_2026-09-18, "Tether band flashes are
    // plain additive cards"). Each is now a swept four-station profile (lip, crown, crown, lip)
    // three vertices wide, drawn with the Massline ribbon shader so its own cross-section term
    // gives the ring a lit centre and darker flanks instead of a uniform card. sheath 0.6 keeps it
    // a COLOURED body rather than a second white filament competing with the rope's own core, and
    // it shares the compiled program with the two ribbon draws.
    const BANDS = MASSLINE_CABLE_COLLAR_COUNT;
    const bandGeo = collars.geometry;
    const bandMat = createMasslineRibbonMaterial({
      name: 'sf-tether-ferrules',
      color: 0xd7e6ff,
      intensity: 1.6,
      opacity: 0.22,
      pulseSpeed: 2.4,
      sheath: 0.6,
    });
    const band = new THREE.Mesh(bandGeo, bandMat);
    band.frustumCulled = false;
    band.renderOrder = 11;
    band.visible = false;
    this._scene.add(band);

    // 2026-09-17 (owner direction): the hitch RING is gone. A closed ring sitting at the contact
    // point read as the object being lassoed — a loop thrown around the hull — when a tether is
    // supposed to be a line physically stuck to it. The attachment is now the hot `anchorCore`
    // point alone (below); the rope runs straight into it with no loop around the body.
    // (The former `anchor` RingGeometry and the large-anchor `targetHalo` outline were both this
    // same read and were removed together.)

    // The hitch core: a genuine soft hot point, not a flat disc. A CircleGeometry fans from a single
    // centre vertex, so painting the centre white and the rim black and blending additively gives a
    // real radial falloff for the cost of one vertex-colour attribute — the same white-core /
    // coloured-surround structure the rope has, at the point where the force is applied. It is now
    // the ONLY attachment marker, so it carries the whole "the line is biting here" read.
    const anchorCoreGeo = new THREE.CircleGeometry(0.42, 32);
    anchorCoreGeo.rotateX(-Math.PI / 2);
    {
      const vertCount = anchorCoreGeo.attributes.position.count;
      const falloff = new Float32Array(vertCount * 3);
      falloff[0] = 1; falloff[1] = 1; falloff[2] = 1;   // fan centre
      anchorCoreGeo.setAttribute('color', new THREE.BufferAttribute(falloff, 3));
    }
    const anchorCoreMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#a6f0ff'),
      vertexColors: true,
      transparent: true, opacity: 0.74,
      depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      forceSinglePass: true,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
    });
    const anchorCore = new THREE.Mesh(anchorCoreGeo, anchorCoreMat);
    anchorCore.frustumCulled = false;
    anchorCore.renderOrder = 13;
    anchorCore.visible = false;
    this._scene.add(anchorCore);

    this._tetherCable = {
      mesh, glow, band, anchorCore, SEG: MASSLINE_CABLE_SEGMENT_CAPACITY, BANDS,
      core, sheath, collars, centerline,
      // Resident scratch so the frame path stays allocation-free.
      profile: resolveMasslineCableProfile({}),
      profileInput: {
        chord: 0, load: 0, taut: false, whip: 0, reel: 0,
        bowMagnitude: 0, whipAmplitude: 0, shiverAmplitude: 0,
        whipCycles: 0, shiverCycles: 0, parting: false,
        collarCount: MASSLINE_CABLE_COLLAR_COUNT,
        segmentCapacity: MASSLINE_CABLE_SEGMENT_CAPACITY,
      },
      curveFrame: {
        ax: 0, az: 0, dx: 0, dz: 0, px: 0, pz: 0, segments: 1, slackBow: 0,
        whipAmplitude: 0, whipHarmonic: 3, whipPhase: 0, whipFreq: 0,
        shiverAmplitude: 0, shiverPhase: 0, shiverPhaseFast: 0,
      },
      wasActive: false,
      lastSourceId: null,
      lastTargetId: null,
      lastSourceGeneration: null,
      lastTargetGeneration: null,
      lastAttachmentId: null,
      lastRemote: false,
      endpointScratch: {
        ax: 0, az: 0, bx: 0, bz: 0,
        dirX: 1, dirZ: 0, chord: 0, targetRadius: 4,
      },
      latchAge: 999,      // seconds since latch (drives the whip wave)
      snapAge: 999,       // seconds since break (drives the violent recoil whip)
      fade: 0,            // 0..1 visibility envelope (release = fade out, latch = snap in)
      fadeRate: TETHER_RELEASE_FADE_RATE,
      bowSide: 1,
      strainSmooth: 0,
      loadSmooth: 0,
      reelGlow: 0,
      windowGlow: 0,
      sparkAcc: 0,        // massline_tension port: framerate-independent spark-shed accumulator
      stressFlashAt: -1,  // last endpoint stress flash (visualTime seconds)
      stressFlashEnd: false, // alternates which endpoint flashes
    };
    this._tetherColorCool = new THREE.Color('#39d0ff');
    this._tetherColorWarm = new THREE.Color('#ffb35c');
    this._tetherColorHot = new THREE.Color('#ff5c5c');
    this._tetherColorOverheat = new THREE.Color('#ff2808');
    this._tetherColorWhite = new THREE.Color('#eaffff');
    // The best-release window, drawn on the cable itself: a pale gold-white no load ramp produces.
    this._tetherColorWindow = new THREE.Color('#fff2b8');
  },

  // -------------------------------------------------------------------------
  // Arc preview (massline rung 12): a faint dashed ribbon ahead of the ship showing the PREDICTED
  // sling exit — direction from telemetry.arcPreview.exitAngle, length scaled to peakSpeed,
  // shown only while tethered + the preview reads viable (masslineTelemetry rung 11 owns the
  // data; we only read it). Pure cosmetics — never touches sim state; Math.random shimmer is
  // fine here (VFX is exempt from the determinism rule).
  // -------------------------------------------------------------------------
  _arcPreview: null,
  _initArcPreview() {
    if (!this._scene) return;
    const DASHES = 9;
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(DASHES * 4 * 3);
    const posAttr = new THREE.BufferAttribute(pos, 3);
    posAttr.usage = THREE.DynamicDrawUsage;
    geo.setAttribute('position', posAttr);
    const idx = [];
    for (let i = 0; i < DASHES; i++) {
      const a = i * 4;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    geo.setIndex(idx);
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#7ce4ff'),
      transparent: true, opacity: 0.22,
      depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      forceSinglePass: true,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 8;   // under the cable/bands so the live line stays the hero read
    mesh.visible = false;
    this._scene.add(mesh);
    this._arcPreview = { mesh, DASHES, fade: 0, t: 0 };
  },

  _updateArcPreview(dt) {
    const arc = this._arcPreview;
    if (!arc) return;
    arc.t += dt;
    const tether = this.state.player && this.state.player.tether;
    const telemetry = this.state.player && this.state.player.masslineTelemetry;
    const preview = telemetry && telemetry.arcPreview;
    const player = this.helpers && this.helpers.player ? this.helpers.player() : this._ent(this.state.playerId);
    const show = !!(tether && tether.active && preview && preview.viable && player && player.alive);

    // Opacity envelope tied to viability: snap in while the sling would convert, quick fade when
    // it stops reading viable (or the line drops).
    arc.fade = show ? Math.min(1, arc.fade + dt * 6) : Math.max(0, arc.fade - dt * 6);
    if (arc.fade <= 0.01 || !player || !preview) {
      if (arc.mesh.visible) arc.mesh.visible = false;
      return;
    }

    // Ray from just off the hull along the predicted exit vector; length scales with the
    // convertible speed so a hotter swing draws a longer throw.
    // Direction is origin-invariant; start point is projected to frame-local for mesh verts.
    const ux = Math.cos(preview.exitAngle), uz = Math.sin(preview.exitAngle);
    const px = -uz, pz = ux;   // ray perpendicular
    const startR = (player.radius || 6) + 2;
    const sLocal = this._toLocalXZ(player.pos.x + ux * startR, player.pos.z + uz * startR, this._spawnLocalXZ);
    const sx = sLocal.x, sz = sLocal.z;
    const len = Math.max(24, Math.min(130, (preview.peakSpeed || 0) * 0.8));

    const DASHES = arc.DASHES;
    const dashLen = (len / DASHES) * 0.55;      // 55% dash, 45% gap
    const posArr = arc.mesh.geometry.attributes.position.array;
    for (let i = 0; i < DASHES; i++) {
      const t0 = (i / DASHES) * len;
      const tip = 1 - (i / DASHES) * 0.55;      // taper toward the far end
      const w = 0.55 * tip;
      const x0 = sx + ux * t0, z0 = sz + uz * t0;
      const x1 = sx + ux * (t0 + dashLen), z1 = sz + uz * (t0 + dashLen);
      const o = i * 12;
      posArr[o] = x0 + px * w; posArr[o + 1] = 1.45; posArr[o + 2] = z0 + pz * w;
      posArr[o + 3] = x0 - px * w; posArr[o + 4] = 1.45; posArr[o + 5] = z0 - pz * w;
      posArr[o + 6] = x1 + px * w; posArr[o + 7] = 1.45; posArr[o + 8] = z1 + pz * w;
      posArr[o + 9] = x1 - px * w; posArr[o + 10] = 1.45; posArr[o + 11] = z1 - pz * w;
    }
    arc.mesh.geometry.attributes.position.needsUpdate = true;
    // Faint by design (a hint, not a HUD element): gentle pulse + a whisper of dash shimmer.
    arc.mesh.material.opacity = (0.16 + 0.08 * Math.sin(arc.t * 7) + Math.random() * 0.03) * arc.fade;
    arc.mesh.visible = true;
  },

  _ensureWorldSegment(slot, color) {
    if (this[slot]) return this[slot];
    if (!this._scene) return null;
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(12);
    const attr = new THREE.BufferAttribute(pos, 3);
    attr.usage = THREE.DynamicDrawUsage;
    geo.setAttribute('position', attr);
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.visible = false;
    mesh.renderOrder = 12;
    this._scene.add(mesh);
    this[slot] = { mesh, pos };
    return this[slot];
  },

  _writeWorldSegment(slot, color, x0, z0, x1, z1, opacity) {
    const seg = this._ensureWorldSegment(slot, color);
    if (!seg) return;
    const ux = x1 - x0;
    const uz = z1 - z0;
    const len = Math.hypot(ux, uz) || 1;
    const px = (-uz / len) * 0.35;
    const pz = (ux / len) * 0.35;
    const a = this._toLocalXZ(x0, z0, this._spawnLocalXZ);
    const b = this._toLocalXZ(x1, z1, this._spawnLocalXZ);
    const p = seg.pos;
    p[0] = a.x + px; p[1] = 1.2; p[2] = a.z + pz;
    p[3] = a.x - px; p[4] = 1.2; p[5] = a.z - pz;
    p[6] = b.x + px; p[7] = 1.2; p[8] = b.z + pz;
    p[9] = b.x - px; p[10] = 1.2; p[11] = b.z - pz;
    seg.mesh.geometry.attributes.position.needsUpdate = true;
    seg.mesh.material.opacity = opacity;
    seg.mesh.visible = opacity > 0.01;
  },

  // Cheap identity wake for overlay-quartet quiet latch. Compares heatZone
  // flags, customsWeir ref, nav/autopilot identity, tether phase/target, and
  // payloadReleaseGhost ref — avoids re-running readWantedSearchVolume /
  // routeRibbon / etc. while latched. Soft-GPU fps not claimed.
  _overlayQuartetQuietMaybeAwake() {
    return this._overlayQuartetIdentityChanged();
  },

  _overlayQuartetIdentityChanged() {
    const state = this.state;
    const player = state && state.player;
    const hz = player && player.heatZone;
    if (!!(hz && hz.active) !== this._overlayQuartetHeatActive) return true;
    if ((hz ? hz.level : 0) !== this._overlayQuartetHeatLevel) return true;
    if ((hz ? hz.radius : 0) !== this._overlayQuartetHeatRadius) return true;
    const weir = state && state.lawSecurity ? state.lawSecurity.customsWeir : null;
    if (weir !== this._overlayQuartetWeirRef) return true;
    const nav = player && player.nav;
    if (nav !== this._overlayQuartetNavRef) return true;
    const ap = nav && nav.autopilot;
    if (!!(ap && ap.active === true) !== this._overlayQuartetApActive) return true;
    if ((nav ? nav.waypoint : null) !== this._overlayQuartetWaypointRef) return true;
    if ((ap ? ap.target : null) !== this._overlayQuartetApTargetRef) return true;
    const tether = player && player.tether;
    if ((tether ? tether.phase : null) !== this._overlayQuartetTetherPhase) return true;
    if ((tether ? tether.targetId : null) !== this._overlayQuartetTetherTargetId) return true;
    const ghost = player && player.masslineTelemetry
      ? player.masslineTelemetry.payloadReleaseGhost
      : null;
    if (ghost !== this._overlayQuartetGhostRef) return true;
    return false;
  },

  _overlayQuartetCaptureIdentity() {
    const state = this.state;
    const player = state && state.player;
    const hz = player && player.heatZone;
    this._overlayQuartetHeatActive = !!(hz && hz.active);
    this._overlayQuartetHeatLevel = hz ? hz.level : 0;
    this._overlayQuartetHeatRadius = hz ? hz.radius : 0;
    this._overlayQuartetWeirRef = state && state.lawSecurity ? state.lawSecurity.customsWeir : null;
    const nav = player && player.nav;
    this._overlayQuartetNavRef = nav || null;
    const ap = nav && nav.autopilot;
    this._overlayQuartetApActive = !!(ap && ap.active === true);
    this._overlayQuartetWaypointRef = nav ? nav.waypoint : null;
    this._overlayQuartetApTargetRef = ap ? ap.target : null;
    const tether = player && player.tether;
    this._overlayQuartetTetherPhase = tether ? tether.phase : null;
    this._overlayQuartetTetherTargetId = tether ? tether.targetId : null;
    this._overlayQuartetGhostRef = player && player.masslineTelemetry
      ? player.masslineTelemetry.payloadReleaseGhost
      : null;
  },

  _overlayQuartetIsQuiet() {
    const state = this.state;
    const player = state && state.player;
    const hz = player && player.heatZone;
    if (hz && hz.active === true && hz.radius > 0 && hz.level > 0) return false;
    const weir = state && state.lawSecurity ? state.lawSecurity.customsWeir : null;
    if (weir && weir.active === true && Array.isArray(weir.segments) && weir.segments.length > 0) {
      return false;
    }
    const nav = player && player.nav;
    const ap = nav && nav.autopilot;
    if ((ap && ap.active === true) || (nav && nav.waypoint) || (ap && ap.target)) return false;
    const ghost = player && player.masslineTelemetry
      ? player.masslineTelemetry.payloadReleaseGhost
      : null;
    if (ghost && ghost.active === true) return false;
    return true;
  },

  _overlayQuartetQuietLatch() {
    this._overlayQuartetQuietEmpty = true;
    this._overlayQuartetCaptureIdentity();
  },

  _updatePayloadReleaseGhost() {
    const ghost = this.state && this.state.player && this.state.player.masslineTelemetry
      && this.state.player.masslineTelemetry.payloadReleaseGhost;
    // CX-010 gap 4 — one prediction at a time. While a throw is armed and the HUD is drawing the
    // dashed armed path to the predicted meeting, the "if cut now" segment stands down. The two
    // answer different questions, but side by side they read as two destinations for one mass.
    const throwState = this.state && this.state.massline2 && this.state.massline2.throw;
    const armedPathDrawn = !!(throwState && throwState.armed
      && throwState.solution && throwState.solution.valid === true
      && throwState.solution.degraded !== true
      && throwState.solution.decisionStale !== true
      && throwState.solution.predicted);
    if (!ghost || ghost.active !== true || armedPathDrawn) {
      if (this._payloadGhost) this._payloadGhost.mesh.visible = false;
      return;
    }
    this._writeWorldSegment('_payloadGhost', 0x9fd8ff, ghost.x0, ghost.z0, ghost.x1, ghost.z1, 0.55);
  },

  _updateWantedSearchRing() {
    const volume = readWantedSearchVolume(this.state,
      this._wantedVolume || (this._wantedVolume = {}));
    if (!this._wantedRing && this._scene) {
      // Shader ring on the same one mesh the hairline annulus used: the quiet
      // full circumference IS the search boundary and always draws; a brighter
      // scanning sweep and an fwidth rim ride on top of it. The band geometry is
      // coverage only — the shader's rim sits inside it, filter-width widened so
      // no tessellation edge can silhouette at any mesh scale.
      const geo = new THREE.RingGeometry(0.98, 1.005, 64);
      geo.rotateX(-Math.PI / 2);
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uCol: { value: new THREE.Color(0xff5c5c) },
          uOp: { value: 0 },
          uTime: { value: 0 },
        },
        vertexShader: `
          varying vec2 vP;
          void main() { vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
        `,
        fragmentShader: `
          uniform vec3 uCol; uniform float uOp; uniform float uTime;
          varying vec2 vP;
          void main() {
            float r = length(vP);
            vec2 n = vP / max(r, 1e-6);
            // Rim width rides a pixel-multiple of the radius derivative — the
            // mesh scale carries the world radius, so the hairline keeps one
            // readable weight from a skirmish ring to a siege-wide one. The
            // width clamps to the coverage margin (band 0.98-1.005, rim center
            // 0.9925): fwidth grows as the ring shrinks on screen, and past the
            // margin the geometry edge would become the visible cutoff — below
            // the clamp the rim hardens to the weight the old unfiltered
            // geometry already showed at that size.
            float px = min(fwidth(r) * 0.75 + 1e-7, 0.005);
            float rim = 1.0 - smoothstep(0.0075 - px, 0.0075 + px, abs(r - 0.9925));
            // One brighter sweep: a soft angular window riding a rotating
            // direction (dot against the unit dir — no per-fragment atan).
            vec2 d = vec2(cos(uTime * 1.35), sin(uTime * 1.35));
            float arc = smoothstep(0.9724, 0.9956, dot(n, d));
            gl_FragColor = vec4(uCol, uOp * rim * (0.85 + 0.9 * arc));
          }
        `,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.renderOrder = 4;
      this._scene.add(mesh);
      this._wantedRing = mesh;
    }
    const mesh = this._wantedRing;
    if (!mesh) return;
    if (!volume) {
      mesh.visible = false;
      return;
    }
    const local = this._toLocalXZ(volume.x, volume.z, this._spawnLocalXZ);
    mesh.position.set(local.x, 0.6, local.z);
    mesh.scale.set(volume.radius, 1, volume.radius);
    // A ShaderMaterial ignores material.opacity — the volume alpha rides uOp.
    // The sweep clock uses the established sim-time pattern, written before the
    // ring re-shows so a reappearance never draws on a stale phase (the quartet
    // latch only holds while every overlay here is hidden — a live heatZone
    // keeps this reader running).
    mesh.material.uniforms.uTime.value = this._causeNow();
    mesh.material.uniforms.uOp.value = volume.opacity;
    mesh.visible = true;
  },

  // Two edges, not a disc: Helios is a corridor, Tethys is a cone, Dione is a funnel.
  // Brighter while you are inside.
  _updateCustomsWeirLines() {
    const live = readCustomsWeir(this.state);
    const segments = live && live.segments ? live.segments : [];
    for (let i = 0; i < 2; i++) {
      const slot = `_weirEdge${i}`;
      const seg = segments[i];
      if (!seg) {
        if (this[slot] && this[slot].mesh) this[slot].mesh.visible = false;
        continue;
      }
      this._writeWorldSegment(slot, 0x7ec8ff, seg.x0, seg.z0, seg.x1, seg.z1, live.seen ? 0.62 : 0.28);
    }
  },

  _updateRouteRibbon() {
    const ribbon = routeRibbon(this.state);
    if (!ribbon || ribbon.active !== true) {
      if (this._routeRibbon) this._routeRibbon.mesh.visible = false;
    } else {
      const start = ribbon.points[0];
      const end = ribbon.points[1];
      this._writeWorldSegment(
        '_routeRibbon',
        0xc8a15a,
        start.x,
        start.z,
        end.x,
        end.z,
        (ROUTE_RIBBON_BRIGHTNESS / 6.5) * 0.4,
      );
    }
    // FB-137 — spoken set-piece travel lines ride as second-destination ribbons: distinct
    // teal, dimmer than the primary route, one slot per mission id, hidden the frame the
    // model stops returning them (transition settled or the run left the sector).
    const lines = setPieceRibbons(this.state) || [];
    const seen = this._setPieceRibbonSeen || (this._setPieceRibbonSeen = new Map());
    for (const key of seen.keys()) seen.set(key, false);
    for (const line of lines.slice(0, 3)) {
      const slot = `_setPieceLine_${String(line.missionId).replace(/\W/g, '_')}`;
      seen.set(slot, true);
      const a = line.points[0];
      const b = line.points[1];
      this._writeWorldSegment(slot, 0x5ac8a1, a.x, a.z, b.x, b.z,
        (line.brightness / 6.5) * 0.4);
    }
    for (const [slot, live] of seen) {
      if (!live && this[slot]) this[slot].mesh.visible = false;
    }
  },

  _arcPreviewActive() {
    const arc = this._arcPreview;
    if (!arc) return false;
    if (arc.fade > 0.001) return true;
    const tether = this.state.player && this.state.player.tether;
    const preview = this.state.player && this.state.player.masslineTelemetry
      && this.state.player.masslineTelemetry.arcPreview;
    return !!(tether && tether.active && preview && preview.viable);
  },

  _selectionSigil: null,
  _resetBroodPresentation() {
    if (this._broodPresentation) this._broodPresentation.dispose();
    this._broodPresentation = null;
  },
  // R3B release window: a preallocated, vertex-coloured annulus around the captured world target.
  // The pure planner consumes only the transient releaseTarget + existing predictor/rating truth;
  // this adapter owns Three.js buffers, frame-local projection, fade, and accessibility.
  _masslineReleaseArc: null,
  _initMasslineReleaseArc() {
    if (!this._scene) return;
    const matter = new MasslineReleaseMatter(this._scene,
      (x, z, out) => this._toLocalXZ(x, z, out), 'SF_MasslineReceiverLoad');
    this._masslineReleaseArc = {
      mesh: matter.mesh,
      matter,
      scratch: { plan: createMasslineReleaseArcPlan() },
      input: {
        active: false,
        held: false,
        releaseTarget: null,
        liveTarget: null,
        predictor: null,
        classification: null,
        releaseScore: 0,
        radiusPadding: 4,
        y: 1.5,
        timeS: 0,
        reducedMotion: false,
        reducedFlash: false,
      },
      postTarget: {
        kind: 'entity', source: 'release-rated', targetId: null,
        pos: { x: NaN, z: NaN }, radius: 0,
      },
      fade: 0,
      ratingAge: Infinity,
      ratingLife: 0,
      ratingTargetId: null,
      ratingClassification: null,
      ratingScore: 0,
    };
  },

  _resetMasslineReleaseArc() {
    this._resetMasslineReleaseToken();
    const arc = this._masslineReleaseArc;
    if (!arc) return;
    arc.fade = 0;
    arc.ratingAge = Infinity;
    arc.ratingLife = 0;
    arc.ratingTargetId = null;
    arc.ratingClassification = null;
    arc.ratingScore = 0;
    clearMasslineReleaseTarget(arc.postTarget);
    arc.matter.clear();
    // Pin the drained state on the mesh itself, not only inside the batch: a save/sector boundary
    // must never leave a visible echo behind. The draw path re-arms both fields on the next live
    // release — batch.end() sets visible = count > 0 and commitDynamicBufferOwner writes
    // mesh.count — so this cannot stick the arc hidden. geometry.drawRange is deliberately NOT
    // touched: nothing re-arms it, and a zero drawRange would silence this instanced surface
    // permanently.
    arc.mesh.visible = false;
    arc.mesh.count = 0;
  },

  _resetMasslineReleaseToken() {
    const token = this._masslineReleaseToken;
    if (!token) return;
    token.active = false;
    token.targetId = null;
    token.sourceId = null;
    token.tick = null;
  },

  _masslineReleaseArcActive() {
    const arc = this._masslineReleaseArc;
    if (!arc) return false;
    if (arc.fade > 0.001 || arc.ratingAge < arc.ratingLife) return true;
    const tether = this.state.player && this.state.player.tether;
    // Row 492: while the Line is held (latched, carried) the annulus is always drawn — the
    // release arc does not wait for the aiming window to open.
    if (tether && tether.active && tether.targetId != null) return true;
    const throwState = this.state.massline2 && this.state.massline2.throw;
    return !!(tether && tether.active
      && throwState && throwState.armed
      && throwState.releaseTarget
      && throwState.solution && throwState.solution.valid === true);
  },

  _updateMasslineReleaseArc(dt) {
    const arc = this._masslineReleaseArc;
    if (!arc) return false;
    arc.ratingAge += dt;
    const state = this.state;
    const tether = state.player && state.player.tether;
    const throwState = state.massline2 && state.massline2.throw;
    const postActive = arc.ratingAge < arc.ratingLife;
    const preActive = !postActive && !!(tether && tether.active
      && throwState && throwState.armed
      && throwState.releaseTarget
      && throwState.solution && throwState.solution.valid === true);
    // Row 492: a held line draws its quiet annulus too — latched, carried, aiming window or not.
    // The planner falls back to the held profile only when no predictor and no rating exist, so
    // the armed window and the post-release read stay the louder, more specific states.
    const heldActive = !postActive && !preActive
      && !!(tether && tether.active && tether.targetId != null);
    const input = arc.input;
    input.active = postActive || preActive || heldActive;
    input.held = heldActive;
    input.timeS = this._t;
    input.reducedMotion = masslineReleaseMotionReduced(state && state.settings);
    input.reducedFlash = masslineReleaseFlashReduced(state && state.settings);
    input.classification = postActive ? arc.ratingClassification : null;
    input.releaseScore = postActive ? arc.ratingScore : 0;
    input.predictor = preActive ? throwState.solution : null;

    if (postActive) {
      input.releaseTarget = arc.postTarget;
      input.liveTarget = arc.postTarget.targetId != null ? this._ent(arc.postTarget.targetId) : null;
    } else if (preActive) {
      input.releaseTarget = throwState.releaseTarget;
      // The annulus rides the per-tick resolved holder — the seeded targetId names a slot that
      // can recycle mid-swing; only an unstamped bind still trusts its seed id.
      const liveId = throwState.aimTargetId != null
        ? throwState.aimTargetId
        : (throwState.releaseTarget && !throwState.releaseTarget.stable
          ? throwState.releaseTarget.targetId : null);
      input.liveTarget = liveId != null ? this._ent(liveId) : null;
    } else if (heldActive) {
      // The held annulus rides the latched body itself; a missing body fails the plan's center
      // resolution and the arc fades, so nothing latched never draws.
      input.releaseTarget = null;
      input.liveTarget = this._ent(tether.targetId);
    } else {
      input.releaseTarget = null;
      input.liveTarget = null;
    }

    const plan = resolveMasslineReleaseArcPlan(arc.scratch.plan, input);
    arc.fade = plan.visible
      ? Math.min(1, arc.fade + dt * 10)
      : Math.max(0, arc.fade - dt * 8);
    return arc.matter.receiver(plan, input.liveTarget, this._t, arc.fade);
  },

  // -------------------------------------------------------------------------
  // Massline swing trace — the luminous arc of where the tethered body has just swept.
  // Not the predictor's release annulus and not a projectile trail: this is the flail head's
  // own history on the XZ plane, so the pilot can read the swing they are about to spend.
  // -------------------------------------------------------------------------
  _masslineSwingTrace: null,
  _monofilamentBlade: null,

  // -------------------------------------------------------------------------
  // SWARM-07 B1 — the Brood tier. One InstancedMesh over the sim's flat arrays;
  // the room's second population costs one draw call. Hidden whenever the run
  // fields no brood; reduced motion drops the idle bob, never the bodies.
  // -------------------------------------------------------------------------
  _broodPresentation: null,

  _initBroodPresentation() {
    if (!this._scene || this._broodPresentation) return;
    this._broodPresentation = createBroodPresentation(this._scene, 400);
  },

  _updateBroodPresentation(dt) {
    const pres = this._broodPresentation;
    if (!pres) return false;
    const state = this.state;
    const view = state && state.swarmBrood;
    if (!view || !(view.aliveCount > 0)) return pres.update(null, dt, {});
    const settings = state.settings || null;
    const video = settings && settings.video;
    const access = settings && settings.accessibility;
    const reducedMotion = !!(video && video.motionReduce) || !!(access && access.flashReduce);
    return pres.update(view, dt, { simTime: worldNowFor(state), reducedMotion });
  },

  _initMasslineSwingTrace() {
    if (!this._scene) return;
    const trace = createMasslineSwingTrace(MASSLINE_SWING_TRACE_CAPACITY);
    const scratch = createMasslineSwingTraceGeometry(MASSLINE_SWING_TRACE_CAPACITY - 1);
    const geo = new THREE.BufferGeometry();
    const position = new THREE.BufferAttribute(scratch.positions, 3);
    const color = new THREE.BufferAttribute(scratch.colors, 3);
    position.usage = THREE.DynamicDrawUsage;
    color.usage = THREE.DynamicDrawUsage;
    geo.setAttribute('position', position);
    geo.setAttribute('color', color);
    geo.setIndex(new THREE.BufferAttribute(scratch.indices, 1));
    geo.setDrawRange(0, 0);
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(1.25, 1.25, 1.25),
      vertexColors: true,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      toneMapped: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'sf-massline-swing-trace';
    mesh.frustumCulled = false;
    mesh.renderOrder = 7;
    mesh.visible = false;
    this._scene.add(mesh);
    this._masslineSwingTrace = { mesh, trace, scratch, samplePos: { x: 0, z: 0 } };
    this._swingTraceQuietIdle = false;
  },

  _masslineLatchRim: null,
  _initMasslineLatchRim() {
    if (!this._scene) return;
    const rim = createMasslineLatchRim();
    rim.mesh.name = 'sf-massline-latch-rim';
    rim.mesh.renderOrder = 7;
    this._scene.add(rim.mesh);
    this._masslineLatchRim = rim;
  },

  // Row 492: the latched body wears the Line's colour on its rim. Reads the same presented
  // tether mirror the swing trace uses (remote massline wins, player tether otherwise); load
  // and whip are the published presentation reads — no second strain law here.
  _updateMasslineLatchRim(dt) {
    const rim = this._masslineLatchRim;
    const state = this.state;
    const playerTether = state && state.player && state.player.tether;
    const remoteTether = state && state.player && state.player.remoteMassline;
    const remote = !!(remoteTether && remoteTether.active
      && remoteTether.sourceId != null && remoteTether.targetId != null);
    const tether = remote ? remoteTether : playerTether;
    const target = tether && tether.active && tether.targetId != null ? this._ent(tether.targetId) : null;
    const load = target ? (tether && Number.isFinite(tether.load) ? tether.load : 0) : 0;
    const whip = target ? resolveMasslineWhipGlow(tether) : 0;
    // Sustained strain bite (inf-line-shield-bite): a loaded line holding a shielded hull
    // re-asserts its contact on the shell's own wire, so the lattice visibly carries the load
    // between hull hits instead of the bite dying a quarter-second after the latch.
    const shieldUp = !!(target && Number.isFinite(target.shield) && target.shield > 0);
    if (shieldUp) {
      const source = remote ? this._ent(tether.sourceId) : (this.helpers && this.helpers.player ? this.helpers.player() : this._ent(state && state.playerId));
      if (source && source.pos) {
        const sustain = resolveLineShieldSustain(
          this._causeNow(), this._lineShieldBiteAt, load, whip, shieldUp, this._isReduced(),
          this._lineShieldSustainScratch || (this._lineShieldSustainScratch = {}),
        );
        if (sustain.bite) {
          const dir = shieldBiteDir(source.pos.x, source.pos.z, target.pos.x, target.pos.z,
            this._lineShieldBiteScratch || (this._lineShieldBiteScratch = { x: 0, z: 0 }));
          if (dir) {
            addShieldContact(target.id, dir.x, 0.12, dir.z, sustain.strength);
            this._lineShieldBiteAt = this._causeNow();
          }
        }
      }
    }
    if (!rim) return false;
    const plan = resolveMasslineLatchRimPlan(tether, target, load, whip, rim.plan);
    this._latchRimLocalizer ||= (x, z) => this._toLocalXZ(x, z, this._spawnLocalXZ);
    return updateMasslineLatchRim(rim, plan, dt, this._latchRimLocalizer);
  },

  _powerFx: null,
  _shipMarkers: null,
  _powerPreview: null,
  _powerPreviewPlan: null,
  _powerPreviewLocalize: null,
  _initPowerPreview() {
    if (!this._scene) return;
    this._powerPreview = createPowerPreview({ THREE, scene: this._scene });
    this._powerPreviewLocalize = (x, z, out) => this._toLocalXZ(x, z, out);
  },

  // Row 493: hold a power's key and every body letting go will move shows an outline and its
  // predicted path in that power's tint. The plan is the deterministic, read-only data seam,
  // re-planned at VFX_POWER_PREVIEW_HZ (and at once when the held power changes); this only
  // draws it. No key held costs one WeakMap read.
  _updatePowerPreview(dt) {
    const pv = this._powerPreview;
    if (!pv) return false;
    const state = this.state;
    const held = state ? powerHeld(state) : null;
    if (!held) {
      if (this._powerPreviewPlan || pv.group.visible) {
        this._powerPreviewPlan = null;
        this._cadencePowerPreview = 0;
        pv.update(null);
      }
      return false;
    }
    const replan = this._consumeCadence('_cadencePowerPreview', dt, VFX_POWER_PREVIEW_HZ);
    if (replan || !this._powerPreviewPlan || this._powerPreviewPlan.power !== held) {
      this._powerPreviewPlan = powerPreviewPlan(state, held);
    }
    return pv.update(this._powerPreviewPlan, this._powerPreviewLocalize, state);
  },

  _resetMasslineSwingTrace() {
    const st = this._masslineSwingTrace;
    if (!st) return;
    resetMasslineSwingTrace(st.trace);
    st.mesh.visible = false;
    st.mesh.material.opacity = 0;
    st.mesh.geometry.setDrawRange(0, 0);
    this._swingTraceQuietIdle = false;
  },

  // Cheap dirty wake for quiet swing-trace latch — player/remote tether live only.
  // False-wake falls through to one full update and re-latches when empty.
  _swingTraceQuietMaybeAwake() {
    const player = this.state && this.state.player;
    if (!player) return false;
    const pt = player.tether;
    if (pt && pt.active && pt.targetId != null) return true;
    const rt = player.remoteMassline;
    if (rt && rt.active && rt.sourceId != null && rt.targetId != null) return true;
    return false;
  },

  _updateMasslineSwingTrace(dt) {
    const st = this._masslineSwingTrace;
    if (!st) return false;
    // Quiet settled flight: swing-trace still paid tether resolve + a11y +
    // writeMasslineSwingTraceGeometry every tick with no live latch and empty
    // fade/count. Latch after first empty publish; cheap tether.active wake.
    // Soft-GPU fps not claimed.
    if (this._swingTraceQuietIdle) {
      if (!this._swingTraceQuietMaybeAwake()) return false;
      this._swingTraceQuietIdle = false;
    }
    const trace = st.trace;
    const state = this.state;
    const playerTether = state && state.player && state.player.tether;
    const remoteTether = state && state.player && state.player.remoteMassline;
    const remote = !!(remoteTether && remoteTether.active
      && remoteTether.sourceId != null && remoteTether.targetId != null);
    const tether = remote ? remoteTether : playerTether;
    const live = !!(tether && tether.active && tether.targetId != null);
    const target = live ? this._ent(tether.targetId) : null;
    const source = live
      ? (remote ? this._ent(tether.sourceId) : (this.helpers && this.helpers.player
        ? this.helpers.player() : this._ent(state.playerId)))
      : null;

    if (live && target && target.alive !== false && source && target.pos && target.vel) {
      // A new latch restarts the trail — never let one target's arc bleed into the next.
      if (trace.targetId !== target.id) {
        resetMasslineSwingTrace(trace);
        trace.targetId = target.id;
      }
      // Only a real swing draws the arc. A straight tow leaves the swept ribbon off so the cue
      // keeps meaning "this body is orbiting you", not "a line exists".
      const sv = source.vel || { x: 0, z: 0 };
      const rx = target.pos.x - source.pos.x;
      const rz = target.pos.z - source.pos.z;
      const dist = Math.hypot(rx, rz);
      const tangential = dist > 1e-6
        ? Math.abs(rx * (target.vel.z - sv.z) - rz * (target.vel.x - sv.x)) / dist
        : 0;
      if (tangential >= MASSLINE_SWING_TRACE_MIN_TANGENTIAL) {
        presentedAnchorXZ(target, this._renderInterpolationAlpha(), st.samplePos);
        pushMasslineSwingSample(trace, st.samplePos.x, st.samplePos.z, this._t);
      }
      trace.fade = Math.min(1, trace.fade + dt * 8);
    } else {
      // Release/break/target-loss: let the arc dissolve where it was instead of popping away.
      trace.fade = Math.max(0, trace.fade - dt * 3.5);
      if (trace.fade <= 0 && trace.count > 0) resetMasslineSwingTrace(trace);
    }

    const accessibility = resolveVfxAccessibilityProfile(state && state.settings);
    const geometry = writeMasslineSwingTraceGeometry(st.scratch, trace, {
      nowS: this._t,
      lifeS: Math.min(MASSLINE_SWING_TRACE_LIFE_S, 0.95),
      fade: trace.fade * accessibility.flashOpacityScale,
      y: 1.35,
      width: 1.45,
      brightness: 0.34,
    });
    if (!(geometry.indexCount > 0)) {
      if (st.mesh.visible) {
        st.mesh.visible = false;
        st.mesh.material.opacity = 0;
        st.mesh.geometry.setDrawRange(0, 0);
      }
      // Fully idle empty (no fade, no samples, no live tether) → quiet latch.
      if (!(trace.fade > 0) && !(trace.count > 0) && !this._swingTraceQuietMaybeAwake()) {
        this._swingTraceQuietIdle = true;
      }
      return false;
    }
    this._swingTraceQuietIdle = false;
    const positions = geometry.positions;
    for (let vertex = 0; vertex < geometry.indexCount / 6 * 4; vertex += 1) {
      const offset = vertex * 3;
      const local = this._toLocalXZ(positions[offset], positions[offset + 2], this._spawnLocalXZ);
      positions[offset] = local.x;
      positions[offset + 2] = local.z;
    }
    st.mesh.geometry.setDrawRange(0, geometry.indexCount);
    st.mesh.geometry.attributes.position.needsUpdate = true;
    st.mesh.geometry.attributes.color.needsUpdate = true;
    st.mesh.material.opacity = Math.min(0.8, trace.fade * 0.8);
    st.mesh.visible = true;
    return true;
  },

  // -------------------------------------------------------------------------
  // Massline chain readout — one thrown body's accepted ancestry (release -> contacts ->
  // resolving kill) as a bounded world-anchored trace. Follows a physical chain across
  // camera scale without touching the camera: nodes are captured world points, marker
  // size is zoom-compensated, and the aftermath rides the resolved wreck entity.
  // -------------------------------------------------------------------------
  _masslineChainReadout: null,

  _initMasslineChainReadout() {
    if (!this._scene || this._masslineChainReadout) return;
    const record = createMasslineChainReadout();
    const scratch = createMasslineChainReadoutGeometry(record.capacity);
    const geo = new THREE.BufferGeometry();
    const position = new THREE.BufferAttribute(scratch.positions, 3);
    const color = new THREE.BufferAttribute(scratch.colors, 3);
    position.usage = THREE.DynamicDrawUsage;
    color.usage = THREE.DynamicDrawUsage;
    geo.setAttribute('position', position);
    geo.setAttribute('color', color);
    geo.setIndex(new THREE.BufferAttribute(scratch.indices, 1));
    geo.setDrawRange(0, 0);
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(1, 1, 1),
      vertexColors: true,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      toneMapped: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'sf-massline-chain-readout';
    mesh.frustumCulled = false;
    mesh.renderOrder = 7;
    mesh.visible = false;
    this._scene.add(mesh);
    this._masslineChainReadout = {
      mesh,
      record,
      scratch,
      plan: {
        visible: false, phase: 'idle', fade: 0, markerWu: 0, segWidthWu: 0, y: 0,
        nodeCount: 0, resolved: false, hasAftermath: false,
        wreckEntityId: null, aftermathX: NaN, aftermathZ: NaN,
      },
      wreckPos: { x: 0, z: 0 },
    };
  },

  _resetMasslineChainReadout() {
    const chain = this._masslineChainReadout;
    if (!chain) return;
    resetMasslineChainReadout(chain.record);
    chain.mesh.visible = false;
    chain.mesh.geometry.setDrawRange(0, 0);
  },

  _updateMasslineChainReadout(dt) {
    const chain = this._masslineChainReadout;
    if (!chain) return false;
    const record = chain.record;
    if (!record.active && !chain.mesh.visible) return false;

    const state = this.state;
    // The aftermath marker rides the resolved wreck entity — the usable body the
    // aftermath system bound to the kill — never a stale pin at a prior position.
    let wreckPos = null;
    if (record.wreckEntityId != null) {
      const wreck = this._ent(record.wreckEntityId);
      if (wreck && wreck.alive !== false && wreck.pos) {
        wreckPos = presentedAnchorXZ(wreck, this._renderInterpolationAlpha(), chain.wreckPos);
      }
    }
    const drawWu = this._tableVfxDrawWu || tableVfxDrawWuFromState(state);
    // Zoom compensation sizes the glyph only — node origins stay on their captured
    // world points at every camera scale.
    const markerWu = Math.min(9, Math.max(1.4, drawWu * 0.011));
    const accessibility = resolveVfxAccessibilityProfile(state && state.settings);

    const plan = resolveMasslineChainReadoutPlan(record, {
      nowS: this._t,
      selectedId: state && state.player ? state.player.targetId : null,
      wreckPos,
      markerWu,
      y: 1.32,
      fadeScale: accessibility.flashOpacityScale,
    }, chain.plan);
    const geometry = writeMasslineChainReadoutGeometry(chain.scratch, record, plan);
    if (!(geometry.indexCount > 0)) {
      if (chain.mesh.visible) {
        chain.mesh.visible = false;
        chain.mesh.geometry.setDrawRange(0, 0);
      }
      return false;
    }
    const positions = geometry.positions;
    const vertexCount = (geometry.indexCount / 6) * 4;
    for (let vertex = 0; vertex < vertexCount; vertex += 1) {
      const offset = vertex * 3;
      const local = this._toLocalXZ(positions[offset], positions[offset + 2], this._spawnLocalXZ);
      positions[offset] = local.x;
      positions[offset + 2] = local.z;
    }
    chain.mesh.geometry.setDrawRange(0, geometry.indexCount);
    chain.mesh.geometry.attributes.position.needsUpdate = true;
    chain.mesh.geometry.attributes.color.needsUpdate = true;
    chain.mesh.visible = true;
    return true;
  },

  _onChainContactPayload(p, victimIdField) {
    const chain = this._masslineChainReadout;
    const record = chain && chain.record;
    if (!record || !record.active || record.phase === 'resolved' || !p) return false;
    if (record.thrownId == null || p.targetId !== record.thrownId) return false;
    const pos = p.pos;
    if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return false;
    // The accepted contact point anchors the node; the record's incoming approach
    // (unit vector, else normalized relative velocity) orients its tick.
    const approach = p.approach;
    let dirX = 0;
    let dirZ = 0;
    if (approach && Number.isFinite(approach.x) && Number.isFinite(approach.z)) {
      dirX = approach.x;
      dirZ = approach.z;
    } else {
      const vel = p.vel;
      const speed = vel && Math.hypot(Number(vel.x), Number(vel.z));
      if (speed > 1e-6) { dirX = vel.x / speed; dirZ = vel.z / speed; }
    }
    return masslineChainNoteContact(record, {
      victimId: p[victimIdField],
      x: pos.x,
      z: pos.z,
      dirX,
      dirZ,
      nowS: this._t,
    }) >= 0;
  },

  _onChainPhysicsImpact(p) {
    const chain = this._masslineChainReadout;
    const record = chain && chain.record;
    if (!record || !record.active || record.phase === 'resolved' || !p) return false;
    if (record.thrownId == null) return false;
    const pos = p.pos;
    if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return false;
    let victimId = null;
    if (p.aId === record.thrownId) victimId = p.bId;
    else if (p.bId === record.thrownId) victimId = p.aId;
    else return false;
    const n = p.normal;
    return masslineChainNoteContact(record, {
      victimId,
      x: pos.x,
      z: pos.z,
      dirX: n && Number.isFinite(n.x) ? n.x : 0,
      dirZ: n && Number.isFinite(n.z) ? n.z : 0,
      nowS: this._t,
    }) >= 0;
  },

  _onChainEntityKilled(p) {
    const chain = this._masslineChainReadout;
    const record = chain && chain.record;
    if (!record || !record.active || record.phase === 'resolved' || !p) return false;
    // The thrown body dying unresolved ends the ancestry without an aftermath node.
    if (p.id === record.thrownId) {
      record.phase = 'resolved';
      record.resolvedS = this._t;
      return true;
    }
    const pos = p.pos;
    if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return false;
    return masslineChainNoteAftermath(record, {
      victimId: p.id,
      x: pos.x,
      z: pos.z,
      nowS: this._t,
    });
  },

  _onChainWreckRecorded(marker) {
    const chain = this._masslineChainReadout;
    const record = chain && chain.record;
    if (!record || !marker) return false;
    return masslineChainBindMarker(record, marker.markerId, marker.victimId);
  },

  _onChainEntitySpawned(p) {
    const chain = this._masslineChainReadout;
    const record = chain && chain.record;
    if (!record || !record.active || record.aftermathMarkerId == null) return false;
    const entity = p && (p.entity || (p.id != null ? this._ent(p.id) : null));
    return masslineChainBindWreckEntity(record, entity);
  },

  // Monofilament blade — the taut sweep itself, drawn beside the swing trace. One world-XZ
  // segment along the chord. Slack, break, and release drop it this frame; it does not fade.
  _initMonofilamentBlade() {
    if (!this._scene || this._monofilamentBlade) return;
    this._monofilamentBlade = createMonofilamentBlade(this._scene);
    this._monofilamentBlade.writeEndpoints = (source, target, remote, out, alpha) =>
      writeTetherVisualEndpoints(source, target, remote, out, alpha, this.state);
  },

  _resetMonofilamentBlade() {
    hideMonofilamentBlade(this._monofilamentBlade);
  },

  _updateMonofilamentBlade() {
    if (!this._monofilamentBlade) return false;
    const state = this.state;
    const tether = state && state.player && state.player.tether;
    const player = this.helpers && typeof this.helpers.player === 'function'
      ? this.helpers.player()
      : (state && this._ent(state.playerId));
    return updateMonofilamentBlade(
      this._monofilamentBlade,
      state,
      tether,
      player,
      this._ent,
      this,
      this._monofilamentBlade.writeEndpoints,
      this._renderInterpolationAlpha,
      this._toLocalXZ,
      resolveMasslineAccessibilityPolicy,
    );
  },

  // -------------------------------------------------------------------------
  // Magnetic docking cradle (feature 14) — the green holo pad on the bay floor. The sim-side
  // dockingCorridor system owns the capture assist; this adapter owns ONLY the hologram, fed by
  // the published state.dockingCorridor readout + the matching collisionProxies diagnostics row.
  // -------------------------------------------------------------------------
  _dockingCradle: null,

  _initDockingCradle() {
    if (!this._scene) return;
    const cradle = createDockingCradle();
    const scratch = createDockingCradleGeometry();
    const geo = new THREE.BufferGeometry();
    const position = new THREE.BufferAttribute(scratch.positions, 3);
    const color = new THREE.BufferAttribute(scratch.colors, 3);
    position.usage = THREE.DynamicDrawUsage;
    color.usage = THREE.DynamicDrawUsage;
    geo.setAttribute('position', position);
    geo.setAttribute('color', color);
    geo.setIndex(new THREE.BufferAttribute(scratch.indices, 1));
    geo.setDrawRange(0, 0);
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(1.1, 1.1, 1.1),
      vertexColors: true,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      toneMapped: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'sf-docking-cradle';
    mesh.frustumCulled = false;
    mesh.renderOrder = 6;
    mesh.visible = false;
    this._scene.add(mesh);
    this._dockingCradle = { mesh, cradle, scratch };
    this._dockingCradleQuietHidden = false;
  },

  _releaseDockingCradle() {
    this._wakeVfx('dockingCradle');
    const dc = this._dockingCradle;
    if (!dc) return;
    releaseDockingCradle(dc.cradle);
    // A quiet-latched cradle would otherwise skip the whole beat — wake it for the fade.
    this._dockingCradleQuietHidden = false;
  },

  _resetDockingCradle() {
    const dc = this._dockingCradle;
    if (!dc) return;
    resetDockingCradle(dc.cradle);
    dc.mesh.visible = false;
    dc.mesh.material.opacity = 0;
    dc.mesh.geometry.setDrawRange(0, 0);
    this._dockingCradleQuietHidden = false;
  },

  // Cheap dirty wake for quiet cradle latch — corridor phase/berth only.
  // False-wake falls through to one full update and re-latches when faded.
  _dockingCradleQuietMaybeAwake(readout) {
    if (!readout) return false;
    const phase = readout.phase || 'none';
    if (phase === 'none') return false;
    return !!(readout.berth);
  },

  _updateDockingCradle(dt) {
    const dc = this._dockingCradle;
    if (!dc) return false;
    const state = this.state;
    const hasProjection = !!state && Object.prototype.hasOwnProperty.call(state, 'dockingPresentation');
    const projection = hasProjection ? state.dockingPresentation : null;
    const sameSector = !hasProjection || !!projection && (projection.sectorId == null
      || projection.sectorId === state.world?.currentSectorId);
    let readout = sameSector ? (hasProjection ? projection?.readout : state?.dockingCorridor) : null;
    const rows = sameSector ? (hasProjection ? projection?.rows : state?.physicsRuntime?.collisionProxies) : null;
    let proxy = null;
    if (readout && Array.isArray(rows)) {
      for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        if (!row || (readout.stationId != null ? row.stationId !== readout.stationId : row.proxyId !== readout.proxyId)) continue;
        // Liveness/generation gating applies only to rows that NAME their station entity — the
        // same guard shape the capture/berthed readers use. An anonymous diagnostics row must
        // still bind its pad: a proxy-less readout silently nulls the whole cradle engagement.
        const station = row.entityId != null ? state.entities?.get?.(row.entityId) : null;
        if (row.entityId != null && (!station || station.alive === false
          || (row.generation != null && station.occupantGeneration !== row.generation))) continue;
        proxy = row;
        break;
      }
    }
    // No live matching station means the saved/mirrored engagement is no longer current.
    if (!proxy) readout = null;
    // Quiet settled flight: cradle still paid proxy scan + updateDockingCradle +
    // writeDockingCradleGeometry + a11y resolve every tick after fade-out. Latch
    // when fully faded; cheap phase/berth wake. Soft-GPU fps not claimed.
    if (this._dockingCradleQuietHidden) {
      if (!this._dockingCradleQuietMaybeAwake(readout)) return false;
      this._dockingCradleQuietHidden = false;
    }
    const wasPhase = dc.cradle.phase;
    const cradle = updateDockingCradle(dc.cradle, dt, readout, proxy);
    // The magnetic latch grabbing is a one-shot voice, not a loop — emit on the transition only.
    if (cradle.phase === 'capture' && wasPhase !== 'capture') {
      this._emitJuiceCue('presentation.dock.capture', {
        pos: { x: cradle.berthX, z: cradle.berthZ }, stationId: readout && readout.stationId,
      }, 0.5);
    }
    const accessibility = resolveVfxAccessibilityProfile(state && state.settings);
    const video = state && state.settings && state.settings.video;
    const reducedMotion = !!(video && video.motionReduce);
    // Berthed/docked: the ship is not flying the approach lane, so only the pad settle mark draws.
    // The rails/ticks/chevrons sit in open space beyond the pad and read as detached markers once
    // the camera parks at the station.
    const docked = state?.mode === 'station' || readout?.phase === 'berthed';
    const geometry = writeDockingCradleGeometry(dc.scratch, cradle, {
      y: 0.35,
      reducedMotion,
      gain: accessibility.flashOpacityScale,
      docked,
    });
    if (!(geometry.indexCount > 0)) {
      if (dc.mesh.visible) {
        dc.mesh.visible = false;
        dc.mesh.material.opacity = 0;
        dc.mesh.geometry.setDrawRange(0, 0);
      }
      if (cradle.visible01 <= 0.004 && !this._dockingCradleQuietMaybeAwake(readout)) {
        this._dockingCradleQuietHidden = true;
      }
      return false;
    }
    const positions = geometry.positions;
    for (let vertex = 0; vertex < (geometry.indexCount / 6) * 4; vertex += 1) {
      const offset = vertex * 3;
      const local = this._toLocalXZ(positions[offset], positions[offset + 2], this._spawnLocalXZ);
      positions[offset] = local.x;
      positions[offset + 2] = local.z;
    }
    dc.mesh.geometry.setDrawRange(0, geometry.indexCount);
    dc.mesh.geometry.attributes.position.needsUpdate = true;
    dc.mesh.geometry.attributes.color.needsUpdate = true;
    // The pilot's near-field course and docking chip carry the call to action.
    // Keep the projected hardware legible over the hull without washing out the berth.
    dc.mesh.material.opacity = cradle.visible01 * 0.36;
    dc.mesh.visible = true;
    return true;
  },

  // -------------------------------------------------------------------------
  // inf-storm-crossing — the hazard storm reads on the hull. The sim damages you every tick
  // inside a zone and publishes hazard:enter/exit plus state.world.hazardPresence; until now
  // the picture was silent about all of it, so the storm that was killing you was invisible.
  // Crossing the boundary plays a charge beat around the hull (a pooled event light keyed by
  // the bite at the line); riding the storm keeps a sparse deterministic static crawling the
  // hull at the sustained cadence; leaving it sheds one last discharge flicker drifting off
  // the hull (inf-storm-departure, thinner and slower than the entry charge). Colors are per
  // hazard family (radiation chartreuse, nebula violet, debris slate); reduced motion thins
  // the static and halves the beats, never to zero.
  // -------------------------------------------------------------------------
  _onHazardBoundary(p, entering) {
    this._wakeVfx('stormRead', 'stormZones');
    const state = this.state;
    if (!state || !p || p.entityId == null) return;
    // Only the player's own hull reads the boundary; NPC zone traffic stays unhurried.
    if (p.entityId !== state.playerId) return;
    const zoneType = String(p.zoneType || '');
    if (!zoneType) return;
    if (!entering) {
      const hadPresence = this._stormPresence && this._stormPresence[zoneType] != null;
      if (this._stormPresence) delete this._stormPresence[zoneType];
      // inf-storm-departure: leaving the zone sheds — one last discharge flicker of the
      // zone's own hue drifting OFF the hull, thinner and slower than the entry charge.
      // The sustained static stops with the presence flag; the shed is the goodbye.
      if (!this._scene) return;
      const shedPlayer = (this.helpers && this.helpers.player ? this.helpers.player() : this._ent(state.playerId));
      if (!shedPlayer || shedPlayer.alive === false || !shedPlayer.pos) return;
      const shedAccess = resolveVfxAccessibilityProfile(state && state.settings);
      const shedReduced = shedAccess.id.includes('motion');
      const shedSimTime = Number.isFinite(worldNowFor(state)) ? worldNowFor(state) : 0;
      const shed = resolveStormDepartureBeat(p, shedSimTime, shedReduced);
      if (!shed) return;
      const shedR = Math.max(4, shedPlayer.radius || 6);
      this._c0.set(shed.colorHex); this._c1.set(shed.colorHex);
      for (let k = 0; k < shed.angles.length; k++) {
        const a = shed.angles[k];
        this._spawnParticle(
          shedPlayer.pos.x + Math.cos(a) * shedR * 1.05,
          shedPlayer.pos.z + Math.sin(a) * shedR * 1.05,
          Math.cos(a) * shed.shedSpeed, Math.sin(a) * shed.shedSpeed,
          shed.lifeS, 1.4, 0.2, this._c0, this._c1, 1.4, 0.5, 0, a, 1.6,
        );
      }
      if (shedAccess.eventLightPeakScale > 0 && hadPresence) {
        this._eventLight({ x: shedPlayer.pos.x, z: shedPlayer.pos.z }, 'impact', {
          severity: shed.lightSeverity,
          color: shed.colorHex,
          peakMul: 0.45 + shed.intensity * 0.3,
        });
      }
      return;
    }
    const intensity = Math.max(0, Math.min(1, Number(p.intensity) || 0));
    this._stormPresence = this._stormPresence || {};
    this._stormPresence[zoneType] = intensity;
    if (!this._scene) return;
    const player = (this.helpers && this.helpers.player ? this.helpers.player() : this._ent(state.playerId));
    if (!player || player.alive === false || !player.pos) return;
    const accessibility = resolveVfxAccessibilityProfile(state && state.settings);
    const reduced = accessibility.id.includes('motion');
    const simTime = Number.isFinite(worldNowFor(state)) ? worldNowFor(state) : 0;
    const beat = resolveStormCrossingBeat(p, simTime, reduced);
    if (!beat) return;
    const r = Math.max(4, player.radius || 6);
    for (let k = 0; k < beat.angles.length; k++) {
      const a = beat.angles[k];
      const speed = 13 + beat.intensity * 15;
      this._c0.set(beat.colorHex); this._c1.set(beat.colorHex);
      this._spawnParticle(
        player.pos.x + Math.cos(a) * r * 0.9, player.pos.z + Math.sin(a) * r * 0.9,
        Math.cos(a) * speed, Math.sin(a) * speed,
        0.28 + beat.intensity * 0.22, 1.7, 0.3, this._c0, this._c1, 2.2, 0.5, 0, a, 2.4,
      );
    }
    if (accessibility.eventLightPeakScale > 0) {
      this._eventLight({ x: player.pos.x, z: player.pos.z }, 'impact', {
        severity: beat.lightSeverity,
        color: beat.colorHex,
        peakMul: 0.7 + beat.intensity * 0.5,
      });
    }
  },

  _updateStormRead() {
    const state = this.state;
    const presence = this._stormPresence;
    const types = presence ? Object.keys(presence) : [];
    if (!types.length) {
      this._stormStaticLastStep = null;
      return false;
    }
    const player = this.helpers && this.helpers.player ? this.helpers.player() : this._ent(state.playerId);
    if (!player || player.alive === false || !player.pos || (player.flags && player.flags.docked)) {
      return false;
    }
    const accessibility = resolveVfxAccessibilityProfile(state && state.settings);
    const reduced = accessibility.id.includes('motion');
    const simTime = Number.isFinite(worldNowFor(state)) ? worldNowFor(state) : 0;
    const entry = stormStaticTickPlan(
      simTime, types, presence,
      reduced ? STORM_STATIC_REDUCED_CADENCE_HZ : STORM_STATIC_CADENCE_HZ,
      this._stormStaticLastStep,
    );
    if (!entry) return true;
    this._stormStaticLastStep = entry.step;
    const plan = entry.plan;
    const r = Math.max(4, player.radius || 6);
    for (let k = 0; k < plan.count; k++) {
      const a = plan.angle + k * 2.4;
      const jitter = 0.85 + 0.3 * (((plan.seed >>> (k * 5 + 3)) % 16) / 16);
      this._c0.set(plan.colorHex); this._c1.set(plan.colorHex);
      this._spawnParticle(
        player.pos.x + Math.cos(a) * r * jitter, player.pos.z + Math.sin(a) * r * jitter,
        Math.cos(a) * plan.speed, Math.sin(a) * plan.speed,
        0.34, 1.15, 0.2, this._c0, this._c1, 1.6, 0.6, 0, a, 1.8,
      );
    }
    return true;
  },

  // -------------------------------------------------------------------------
  // inf-storm-body — a hazard zone's own skin. The sim stamps every live zone (type, center,
  // radius, intensity) on activeSector.hazards each tick; this adapter binds the pure quad
  // field to one additive mesh and lets the live intensity own the density, so a boss-defeat
  // aftermath thins its storm on screen without any event wiring. Reduced motion slows the
  // churn; the skin stays lit — a hazard you cannot see is worse than one that sits still.
  // -------------------------------------------------------------------------
  _initStormZones() {
    if (!this._scene) return;
    const scratch = createStormZoneGeometry();
    const geo = new THREE.BufferGeometry();
    const position = new THREE.BufferAttribute(scratch.positions, 3);
    const color = new THREE.BufferAttribute(scratch.colors, 3);
    position.usage = THREE.DynamicDrawUsage;
    color.usage = THREE.DynamicDrawUsage;
    geo.setAttribute('position', position);
    geo.setAttribute('color', color);
    geo.setIndex(new THREE.BufferAttribute(scratch.indices, 1));
    geo.setDrawRange(0, 0);
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(1.1, 1.1, 1.1),
      vertexColors: true,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      toneMapped: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'sf-storm-zones';
    mesh.frustumCulled = false;
    mesh.renderOrder = 5;
    mesh.visible = false;
    this._scene.add(mesh);
    this._stormZones = { mesh, scratch };
  },

  _updateStormZones() {
    const sz = this._stormZones;
    if (!sz) return false;
    const state = this.state;
    const hazards = state && state.world && state.world.activeSector
      && state.world.activeSector.hazards;
    if (!Array.isArray(hazards) || !hazards.length) {
      if (sz.mesh.visible) {
        sz.mesh.visible = false;
        sz.mesh.material.opacity = 0;
        sz.mesh.geometry.setDrawRange(0, 0);
      }
      return false;
    }
    const player = this.helpers && this.helpers.player ? this.helpers.player() : this._ent(state.playerId);
    const focus = (state.camera && state.camera.focus) || (player && player.pos) || { x: 0, z: 0 };
    const accessibility = resolveVfxAccessibilityProfile(state && state.settings);
    const reducedMotion = accessibility.id.includes('motion');
    const simTime = Number.isFinite(worldNowFor(state)) ? worldNowFor(state) : 0;
    const plans = resolveStormZonePlans(hazards, focus, simTime);
    const geometry = writeStormZoneGeometry(sz.scratch, plans, simTime, reducedMotion, 0.22);
    if (!(geometry.indexCount > 0)) {
      if (sz.mesh.visible) {
        sz.mesh.visible = false;
        sz.mesh.material.opacity = 0;
        sz.mesh.geometry.setDrawRange(0, 0);
      }
      return false;
    }
    const positions = geometry.positions;
    for (let vertex = 0; vertex < (geometry.indexCount / 6) * 4; vertex += 1) {
      const offset = vertex * 3;
      const local = this._toLocalXZ(positions[offset], positions[offset + 2], this._spawnLocalXZ);
      positions[offset] = local.x;
      positions[offset + 2] = local.z;
    }
    sz.mesh.geometry.setDrawRange(0, geometry.indexCount);
    sz.mesh.geometry.attributes.position.needsUpdate = true;
    sz.mesh.geometry.attributes.color.needsUpdate = true;
    sz.mesh.material.opacity = Math.min(0.62, 0.5 * accessibility.flashOpacityScale);
    sz.mesh.visible = true;
    return true;
  },

  // -------------------------------------------------------------------------
  // Docking approach beacons (inf-dock-approach-beacons): the station's own answer to "where is
  // the dock and is it open", readable from two rings out. One additive mesh, one draw call;
  // the plan is the same dockingCorridor truth the cradle consumes, so the picture never
  // disagrees with the hologram. Deterministic off simTime; no lights are created or toggled.
  // -------------------------------------------------------------------------
  _dockApproach: null,

  // -------------------------------------------------------------------------
  // Freight lane lights (A01-02): the Foundry's hauler lane gets amber runway
  // dashes from `freight:warning` until `freight:clear` — one additive mesh,
  // deterministic 2 Hz blink off simTime, reduced-motion settles to a steady burn.
  // -------------------------------------------------------------------------
  _freightLane: null,
  _freightLaneState: null,

  _initDockApproach() {
    if (!this._scene) return;
    const scratch = createDockApproachGeometry();
    const geo = new THREE.BufferGeometry();
    const position = new THREE.BufferAttribute(scratch.positions, 3);
    const color = new THREE.BufferAttribute(scratch.colors, 3);
    position.usage = THREE.DynamicDrawUsage;
    color.usage = THREE.DynamicDrawUsage;
    geo.setAttribute('position', position);
    geo.setAttribute('color', color);
    geo.setIndex(new THREE.BufferAttribute(scratch.indices, 1));
    geo.setDrawRange(0, 0);
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(1.1, 1.1, 1.1),
      vertexColors: true,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      toneMapped: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'sf-dock-approach';
    mesh.frustumCulled = false;
    mesh.renderOrder = 6;
    mesh.visible = false;
    this._scene.add(mesh);
    this._dockApproach = { mesh, scratch, layouts: new Map(), plan: {}, lastRows: null };
  },

  _updateDockApproach() {
    const da = this._dockApproach;
    if (!da) return false;
    const state = this.state;
    const hasProjection = !!state && Object.prototype.hasOwnProperty.call(state, 'dockingPresentation');
    const rows = hasProjection ? state.dockingPresentation?.rows : state?.physicsRuntime?.collisionProxies;
    const readout = hasProjection ? state.dockingPresentation?.readout : state?.dockingCorridor;
    const now = Number.isFinite(state && worldNowFor(state)) ? worldNowFor(state) : 0;
    const reduced = !!(state && state.settings && state.settings.video && state.settings.video.motionReduce);
    const gain = resolveVfxAccessibilityProfile(state && state.settings).flashOpacityScale;
    // Row arrays are rebuilt per sector (the diagnostics publish retains the array object), so an
    // identity change is the cheap "layouts are stale" epoch — rebuild them, never grow a map
    // across departed stations.
    if (rows !== da.lastRows) { da.layouts.clear(); da.lastRows = rows; }
    const player = state && state.entities && state.entities.get(state.playerId);
    const px = player && player.pos && Number.isFinite(player.pos.x) ? player.pos.x : NaN;
    const pz = player && player.pos && Number.isFinite(player.pos.z) ? player.pos.z : NaN;
    const scratch = da.scratch;
    scratch.indexCount = 0;
    let live = 0;
    let base = 0;
    const sectorMatches = !state.dockingPresentation || state.dockingPresentation.sectorId == null
      || state.dockingPresentation.sectorId === state.world?.currentSectorId;
    if (sectorMatches && Array.isArray(rows) && Number.isFinite(px) && Number.isFinite(pz)) {
      const range2 = DOCK_APPROACH_MAX_RANGE_WU * DOCK_APPROACH_MAX_RANGE_WU;
      for (let i = 0; i < rows.length && live < DOCK_APPROACH_STATION_CAP; i++) {
        const row = rows[i];
        if (!row || row.stationId == null || !row.berth || !row.corridor || !row.pos) continue;
        const dx = px - row.pos.x, dz = pz - row.pos.z;
        if (dx * dx + dz * dz > range2) continue;
        const liveStation = state.entities?.get?.(row.entityId);
        if (row.entityId != null && (!liveStation || liveStation.alive === false
          || (row.generation != null && liveStation.occupantGeneration !== row.generation))) continue;
        let layout = da.layouts.get(row.stationId);
        if (!layout || layout.row !== row || layout.x !== row.pos.x || layout.z !== row.pos.z
          || layout.rot !== row.rot || layout.bearing !== row.corridorBearingDeg
          || layout.bx !== row.berth.x || layout.bz !== row.berth.z
          || layout.outer !== row.corridor.captureOuterRadius || layout.width !== row.corridor.captureHalfWidth) {
          layout = { row, x: row.pos.x, z: row.pos.z, rot: row.rot, bearing: row.corridorBearingDeg,
            bx: row.berth.x, bz: row.berth.z, outer: row.corridor.captureOuterRadius,
            width: row.corridor.captureHalfWidth, data: buildDockApproachLayout(row, {}) };
          da.layouts.set(row.stationId, layout);
        }
        if (!layout.data.live) continue;
        const plan = resolveDockApproachPlan(row, readout, now, reduced, da.plan);
        writeDockApproachGeometry(scratch, layout.data, plan, { gain: gain * .62, base });
        base = scratch.indexCount / 6;
        live += 1;
      }
    }
    for (const id of da.layouts.keys()) {
      let present = false;
      if (sectorMatches && Array.isArray(rows)) {
        for (let i = 0; i < rows.length; i++) if (rows[i]?.stationId === id) { present = true; break; }
      }
      if (!present) da.layouts.delete(id);
    }
    if (!(scratch.indexCount > 0)) {
      if (da.mesh.visible) {
        da.mesh.visible = false;
        da.mesh.material.opacity = 0;
        da.mesh.geometry.setDrawRange(0, 0);
      }
      return false;
    }
    const positions = scratch.positions;
    for (let vertex = 0; vertex < (scratch.indexCount / 6) * 4; vertex += 1) {
      const offset = vertex * 3;
      const local = this._toLocalXZ(positions[offset], positions[offset + 2], this._spawnLocalXZ);
      positions[offset] = local.x;
      positions[offset + 2] = local.z;
    }
    da.mesh.geometry.setDrawRange(0, scratch.indexCount);
    da.mesh.geometry.attributes.position.needsUpdate = true;
    da.mesh.geometry.attributes.color.needsUpdate = true;
    da.mesh.material.opacity = Math.min(0.8, gain);
    da.mesh.visible = true;
    return true;
  },

  _initFreightLane() {
    if (!this._scene) return;
    const scratch = createDockApproachGeometry(FREIGHT_LANE_QUADS);
    const geo = new THREE.BufferGeometry();
    const position = new THREE.BufferAttribute(scratch.positions, 3);
    const color = new THREE.BufferAttribute(scratch.colors, 3);
    position.usage = THREE.DynamicDrawUsage;
    color.usage = THREE.DynamicDrawUsage;
    geo.setAttribute('position', position);
    geo.setAttribute('color', color);
    geo.setIndex(new THREE.BufferAttribute(scratch.indices, 1));
    geo.setDrawRange(0, 0);
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(1.1, 1.1, 1.1),
      vertexColors: true,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      toneMapped: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'sf-freight-lane';
    mesh.frustumCulled = false;
    mesh.renderOrder = 6;
    mesh.visible = false;
    this._scene.add(mesh);
    this._freightLane = { mesh, scratch };
  },

  _onFreightLaneWarning(p) {
    this._wakeVfx('freightLane');
    if (!p) return;
    this._freightLaneState = {
      x0: Number.isFinite(p.x0) ? p.x0 : 0,
      z0: Number.isFinite(p.z0) ? p.z0 : 0,
      x1: Number.isFinite(p.x1) ? p.x1 : 0,
      z1: Number.isFinite(p.z1) ? p.z1 : 0,
      litSince: Number.isFinite(p.t) ? p.t : null,
      blinkHz: Number.isFinite(p.blinkHz) ? p.blinkHz : 2,
    };
  },

  _updateFreightLane() {
    const lane = this._freightLane;
    if (!lane) return false;
    const st = this._freightLaneState;
    const state = this.state;
    const now = Number.isFinite(state && worldNowFor(state)) ? worldNowFor(state) : 0;
    // Stale-truth guard: a missed clear can never leave a dead lane lit.
    if (st && st.litSince != null && now - st.litSince > 45) this._freightLaneState = null;
    const scratch = lane.scratch;
    scratch.indexCount = 0;
    if (!this._freightLaneState) {
      if (lane.mesh.visible) {
        lane.mesh.visible = false;
        lane.mesh.material.opacity = 0;
        lane.mesh.geometry.setDrawRange(0, 0);
      }
      return false;
    }
    const active = this._freightLaneState;
    const reduced = !!(state && state.settings && state.settings.video && state.settings.video.motionReduce);
    const gain = resolveVfxAccessibilityProfile(state && state.settings).flashOpacityScale;
    const period = active.blinkHz > 0 ? 1 / active.blinkHz : 0.5;
    const u01 = st.litSince != null ? (((now - st.litSince) / period) % 1 + 1) % 1 : 0;
    // 2 Hz square-ish caution blink with a dark floor — a dead lamp reads as broken, not off.
    const bright = reduced ? 0.8 : (u01 < 0.5 ? 1.35 : 0.08);
    const cr = 1.0, cg = 0.62, cb = 0.14; // hauler amber
    const positions = scratch.positions, colors = scratch.colors;
    const dirX = active.x1 - active.x0, dirZ = active.z1 - active.z0;
    const len = Math.hypot(dirX, dirZ) || 1;
    const ax = dirX / len, az = dirZ / len;
    const px = -az, pz = ax;
    const margin = 40;
    const span = Math.max(0, len - margin * 2);
    const deckY = 0.35, halfLen = 12, halfW = 2.4;
    for (let k = 0; k < FREIGHT_LANE_DASHES; k++) {
      const f = margin + span * ((k + 0.5) / FREIGHT_LANE_DASHES);
      const cx = active.x0 + ax * f, cz = active.z0 + az * f;
      const hx = ax * halfLen, hz = az * halfLen;
      const ox = px * halfW, oz = pz * halfW;
      const o = k * 12;
      positions[o] = cx - hx - ox; positions[o + 1] = deckY; positions[o + 2] = cz - hz - oz;
      positions[o + 3] = cx + hx - ox; positions[o + 4] = deckY; positions[o + 5] = cz + hz - oz;
      positions[o + 6] = cx + hx + ox; positions[o + 7] = deckY; positions[o + 8] = cz + hz + oz;
      positions[o + 9] = cx - hx + ox; positions[o + 10] = deckY; positions[o + 11] = cz - hz + oz;
      for (let v = 0; v < 4; v++) {
        colors[o + v * 3] = cr * bright;
        colors[o + v * 3 + 1] = cg * bright;
        colors[o + v * 3 + 2] = cb * bright;
      }
    }
    scratch.indexCount = FREIGHT_LANE_DASHES * 6;
    for (let vertex = 0; vertex < FREIGHT_LANE_DASHES * 4; vertex += 1) {
      const offset = vertex * 3;
      const local = this._toLocalXZ(positions[offset], positions[offset + 2], this._spawnLocalXZ);
      positions[offset] = local.x;
      positions[offset + 2] = local.z;
    }
    lane.mesh.geometry.setDrawRange(0, scratch.indexCount);
    lane.mesh.geometry.attributes.position.needsUpdate = true;
    lane.mesh.geometry.attributes.color.needsUpdate = true;
    lane.mesh.material.opacity = Math.min(0.9, gain * (bright > 1 ? 1 : 0.9));
    lane.mesh.visible = true;
    return true;
  },

  // -------------------------------------------------------------------------
  // Apron floodlights (inf-apron-flood): the station's physical work lights over the dock
  // apron — a rig pair at the berth mouth, taxi pools on the deck, a lit pad diamond over the
  // berth. The holo-green approach lane is the dock's signage; these are its working lights,
  // in the dock-sodium tint instead of green. The state read is the same docking proxy rows
  // the cradle and beacons consume; the apron steps up while a corridor works and holds while
  // berthed. One additive mesh, one draw call; deterministic off simTime; no lights created.
  // -------------------------------------------------------------------------
  _apronFlood: null,

  _initApronFlood() {
    if (!this._scene) return;
    const scratch = createApronFloodGeometry();
    const geo = new THREE.BufferGeometry();
    const position = new THREE.BufferAttribute(scratch.positions, 3);
    const color = new THREE.BufferAttribute(scratch.colors, 3);
    position.usage = THREE.DynamicDrawUsage;
    color.usage = THREE.DynamicDrawUsage;
    geo.setAttribute('position', position);
    geo.setAttribute('color', color);
    geo.setIndex(new THREE.BufferAttribute(scratch.indices, 1));
    geo.setDrawRange(0, 0);
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(1.1, 1.1, 1.1),
      vertexColors: true,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      toneMapped: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'sf-apron-flood';
    mesh.frustumCulled = false;
    mesh.renderOrder = 6;
    mesh.visible = false;
    this._scene.add(mesh);
    this._apronFlood = { mesh, scratch, layouts: new Map(), plan: {}, lastRows: null };
  },

  _updateApronFlood() {
    const af = this._apronFlood || (this._initApronFlood(), this._apronFlood);
    if (!af) return false;
    const state = this.state;
    const hasProjection = !!state && Object.prototype.hasOwnProperty.call(state, 'dockingPresentation');
    const rows = hasProjection ? state.dockingPresentation?.rows : state?.physicsRuntime?.collisionProxies;
    const readout = hasProjection ? state.dockingPresentation?.readout : state?.dockingCorridor;
    const now = Number.isFinite(state && worldNowFor(state)) ? worldNowFor(state) : 0;
    const reduced = !!(state && state.settings && state.settings.video && state.settings.video.motionReduce);
    const gain = resolveVfxAccessibilityProfile(state && state.settings).flashOpacityScale;
    if (rows !== af.lastRows) { af.layouts.clear(); af.lastRows = rows; }
    const player = state && state.entities && state.entities.get(state.playerId);
    const px = player && player.pos && Number.isFinite(player.pos.x) ? player.pos.x : NaN;
    const pz = player && player.pos && Number.isFinite(player.pos.z) ? player.pos.z : NaN;
    const scratch = af.scratch;
    scratch.indexCount = 0;
    let live = 0;
    let base = 0;
    const sectorMatches = !state.dockingPresentation || state.dockingPresentation.sectorId == null
      || state.dockingPresentation.sectorId === state.world?.currentSectorId;
    if (sectorMatches && Array.isArray(rows) && Number.isFinite(px) && Number.isFinite(pz)) {
      const range2 = APRON_FLOOD_MAX_RANGE_WU * APRON_FLOOD_MAX_RANGE_WU;
      for (let i = 0; i < rows.length && live < APRON_FLOOD_STATION_CAP; i++) {
        const row = rows[i];
        if (!row || row.stationId == null || !row.berth || !row.corridor || !row.pos) continue;
        const dx = px - row.pos.x, dz = pz - row.pos.z;
        if (dx * dx + dz * dz > range2) continue;
        const liveStation = state.entities?.get?.(row.entityId);
        if (row.entityId != null && (!liveStation || liveStation.alive === false
          || (row.generation != null && liveStation.occupantGeneration !== row.generation))) continue;
        let layout = af.layouts.get(row.stationId);
        if (!layout || layout.row !== row || layout.x !== row.pos.x || layout.z !== row.pos.z
          || layout.rot !== row.rot || layout.bearing !== row.corridorBearingDeg
          || layout.bx !== row.berth.x || layout.bz !== row.berth.z
          || layout.outer !== row.corridor.captureOuterRadius || layout.width !== row.corridor.captureHalfWidth) {
          layout = { row, x: row.pos.x, z: row.pos.z, rot: row.rot, bearing: row.corridorBearingDeg,
            bx: row.berth.x, bz: row.berth.z, outer: row.corridor.captureOuterRadius,
            width: row.corridor.captureHalfWidth, data: buildApronFloodLayout(row, {}) };
          af.layouts.set(row.stationId, layout);
        }
        if (!layout.data.live) continue;
        const plan = resolveApronFloodPlan(row, readout, now, reduced, af.plan);
        writeApronFloodGeometry(scratch, layout.data, plan, { gain, base });
        base = scratch.indexCount / APRON_FLOOD_INDICES_PER_QUAD;
        live += 1;
      }
    }
    if (!(scratch.indexCount > 0)) {
      if (af.mesh.visible) {
        af.mesh.visible = false;
        af.mesh.material.opacity = 0;
        af.mesh.geometry.setDrawRange(0, 0);
      }
      return false;
    }
    const positions = scratch.positions;
    for (let vertex = 0; vertex < base * APRON_FLOOD_VERTICES_PER_QUAD; vertex += 1) {
      const offset = vertex * 3;
      const local = this._toLocalXZ(positions[offset], positions[offset + 2], this._spawnLocalXZ);
      positions[offset] = local.x;
      positions[offset + 2] = local.z;
    }
    af.mesh.geometry.setDrawRange(0, scratch.indexCount);
    af.mesh.geometry.attributes.position.needsUpdate = true;
    af.mesh.geometry.attributes.color.needsUpdate = true;
    af.mesh.material.opacity = Math.min(0.85, gain);
    af.mesh.visible = true;
    return true;
  },

  // -------------------------------------------------------------------------
  // Salvage work-lamp (inf-salvage-lamp): a wreck whose salvagePool still pays wears a slow
  // amber work-lamp — the salvage crews' "worth a stop" convention — and a stripped husk goes
  // dark. The truth read is `data.salvagePool`, the same live predicate aftermathWrecks and the
  // beam consume. One additive mesh, one draw call; deterministic off simTime; no lights are
  // created or toggled; the plan is pure (salvageLamp.js, headless-tested).
  // -------------------------------------------------------------------------
  _salvageLamp: null,
  _salvageLampIdleCadence: 0,

  _initSalvageLamp() {
    if (!this._scene) return;
    const scratch = createSalvageLampGeometry();
    const geo = new THREE.BufferGeometry();
    const position = new THREE.BufferAttribute(scratch.positions, 3);
    const color = new THREE.BufferAttribute(scratch.colors, 3);
    position.usage = THREE.DynamicDrawUsage;
    color.usage = THREE.DynamicDrawUsage;
    geo.setAttribute('position', position);
    geo.setAttribute('color', color);
    geo.setIndex(new THREE.BufferAttribute(scratch.indices, 1));
    geo.setDrawRange(0, 0);
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(1.1, 1.1, 1.1),
      vertexColors: true,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      toneMapped: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'sf-salvage-lamps';
    mesh.frustumCulled = false;
    mesh.renderOrder = 5;
    mesh.visible = false;
    this._scene.add(mesh);
    this._salvageLamp = { mesh, scratch, idle: false };
  },

  _updateSalvageLamp(dt) {
    const sl = this._salvageLamp || (this._initSalvageLamp(), this._salvageLamp);
    if (!sl) return false;
    const state = this.state;
    const player = this.helpers && this.helpers.player ? this.helpers.player() : this._ent(state.playerId);
    const px = player && player.pos && Number.isFinite(player.pos.x) ? player.pos.x : NaN;
    const pz = player && player.pos && Number.isFinite(player.pos.z) ? player.pos.z : NaN;
    if (!Number.isFinite(px) || !Number.isFinite(pz)) {
      if (sl.mesh.visible) { sl.mesh.visible = false; sl.mesh.geometry.setDrawRange(0, 0); }
      sl.idle = true;
      return false;
    }
    // Idle watch: no paying wreck nearby re-checks on a slow cadence; a live lamp rewrites
    // every frame so only light moves (the breath), never geometry.
    this._salvageLampIdleCadence += Number.isFinite(dt) ? dt : 0;
    if (sl.idle && this._salvageLampIdleCadence < 0.5) return sl.mesh.visible;
    this._salvageLampIdleCadence = 0;
    const simTime = Number.isFinite(worldNowFor(state)) ? worldNowFor(state) : 0;
    const reduced = !!(state.settings && state.settings.video && state.settings.video.motionReduce);
    const gain = resolveVfxAccessibilityProfile(state.settings).flashOpacityScale;
    const scratch = sl.scratch;
    scratch.indexCount = 0;
    let live = 0;
    let baseQuads = 0;
    const range2 = SALVAGE_LAMP_MAX_RANGE_WU * SALVAGE_LAMP_MAX_RANGE_WU;
    const wrecks = indexedTypeScan(state, 'wrecks');
    for (let i = 0; i < wrecks.length && live < SALVAGE_LAMP_CAP; i++) {
      const e = wrecks[i];
      if (!e || e.alive === false || e.type !== 'wreck' || !e.pos) continue;
      if (!salvageLampLive(e.data && e.data.salvagePool)) continue;
      const dx = px - e.pos.x, dz = pz - e.pos.z;
      if (dx * dx + dz * dz > range2) continue;
      writeSalvageLampQuads(scratch, e.pos.x, e.pos.z,
        salvageLampHalfWidthWu(e.radius),
        salvageLampGlow01(e.id, simTime, reduced) * gain, baseQuads);
      baseQuads = scratch.indexCount / 6;
      live += 1;
    }
    sl.idle = live === 0;
    if (!(scratch.indexCount > 0)) {
      if (sl.mesh.visible) { sl.mesh.visible = false; sl.mesh.geometry.setDrawRange(0, 0); }
      return false;
    }
    const positions = scratch.positions;
    for (let vertex = 0; vertex < (scratch.indexCount / 6) * 4; vertex += 1) {
      const offset = vertex * 3;
      const local = this._toLocalXZ(positions[offset], positions[offset + 2], this._spawnLocalXZ);
      positions[offset] = local.x;
      positions[offset + 2] = local.z;
    }
    sl.mesh.geometry.setDrawRange(0, scratch.indexCount);
    sl.mesh.geometry.attributes.position.needsUpdate = true;
    sl.mesh.geometry.attributes.color.needsUpdate = true;
    sl.mesh.material.opacity = Math.min(0.62, 0.62 * Math.max(0.3, gain));
    sl.mesh.visible = true;
    return true;
  },

  // -------------------------------------------------------------------------
  // Engine wash (inf-engine-wash): a burning main drive stirring the dust off a surface it
  // hangs over. The contact law lives in engineWash.js (pure, headless-tested); this adapter
  // owns the walk: thrusting ships against the rock/station/wreck buckets, nearest surface
  // wins, quantized sim-time slots gate the emission, and the pooled gas dust family carries
  // the breath. Deterministic: no rng, no wall time, seeds hashed off ship id + slot.
  // -------------------------------------------------------------------------
  _engineWashSlots: null,
  _engineWashContact: null,
  _engineWashPayload: null,

  // inf-hull-dust-wake — the drift sheet's dust answers the hull. The sector wind moves the
  // ambient sheet (inf-belt-wind), but the biggest moving thing in the belt combed nothing:
  // open the throttle and the world stayed a painting. Now a hull past cruise leaves a wake —
  // sparse grains in the sector palette's own dust tint, combed off the flanks, trailing the
  // hull and shearing away downwind on the same wind the sheet rides. Reads the palette the
  // drift sheet already consumes plus the hull's published vel/maxSpeed; the emission tick
  // rides floor(simTime * cadence) so frame rate cannot stack grains and a frozen sim freezes
  // the wake mid-flight. Reduced motion thins the cadence, never to zero.
  _updateHullDustWake() {
    const state = this.state;
    if (!state) return false;
    const palette = state.render && state.render.sectorPalette;
    if (!palette) return false;
    const player = (this.helpers && this.helpers.player ? this.helpers.player() : this._ent(state.playerId));
    if (!player || player.alive === false || !player.pos || !player.vel) return false;
    if (player.flags && player.flags.docked) return false;
    const vx = Number.isFinite(player.vel.x) ? player.vel.x : 0;
    const vz = Number.isFinite(player.vel.z) ? player.vel.z : 0;
    if (vx === 0 && vz === 0) return false;
    const simTime = Number.isFinite(worldNowFor(state)) ? worldNowFor(state) : 0;
    const accessibility = resolveVfxAccessibilityProfile(state && state.settings);
    const reduced = accessibility.id.includes('motion');
    const plan = resolveHullDustWakePlan({
      velX: vx, velZ: vz,
      maxSpeed: player.maxSpeed,
      palette, simTime, reducedMotion: reduced,
      lastStep: this._hullDustWakeLastStep,
    });
    if (!plan) return false;
    this._hullDustWakeLastStep = plan.step;
    const r = Math.max(4, player.radius || 6);
    const heading = Math.atan2(vz, vx);
    const cosH = Math.cos(heading);
    const sinH = Math.sin(heading);
    this._c0.set(plan.dustHex); this._c1.set(plan.dustHex);
    for (const grain of plan.grains) {
      // Spawn at the flank (perpendicular to travel), a step behind the nose — the comb.
      const sx = player.pos.x + (-sinH) * grain.lateral * r * 0.6 - cosH * r * 0.6;
      const sz = player.pos.z + (cosH) * grain.lateral * r * 0.6 - sinH * r * 0.6;
      this._spawnParticle(
        sx, sz,
        grain.vx * grain.speedMul, grain.vz * grain.speedMul,
        plan.lifeS, 1.4, 0.25, this._c0, this._c1, 1.2, 0.4, 0, heading, 1.8,
      );
    }
    return true;
  },

  // inf-gate-emergence — the far gate answers the crossing. jump:arrive only killed the
  // departure pulse; the gate you emerged from played nothing, so the crossing's far stage
  // was silent. Now the arrival gate (the nearest data.isGate entity within the emergence
  // radius of the payload's toPos — a drive jump emerges in open space, no gate answers)
  // plays a 0.5 s rebound + 1.2 s settle: discharge ring batches shedding outward from the
  // throat on the door's own ion hue, violet for a wormhole, plus one pooled light at the
  // rebound. Transform-free: the gate mesh stays owned by infrastructureMotion. Reduced
  // motion thins the rings, never to zero; a frozen sim freezes the rebound with the world.
  _onJumpArriveGateEmergence(p) {
    this._wakeVfx('gateEmergence');
    const state = this.state;
    if (!state || !p || !p.toPos) { this._resetGateEmergence(); return; }
    const ents = state.entities;
    const gates = [];
    if (ents && typeof ents.forEach === 'function') {
      ents.forEach((ent) => {
        if (!ent || !ent.data || ent.data.isGate !== true || !ent.pos
          || !Number.isFinite(ent.pos.x) || !Number.isFinite(ent.pos.z)) return;
        if (ent.data.sectorId && p.sectorId && ent.data.sectorId !== p.sectorId) return;
        gates.push({
          id: ent.id,
          pos: ent.pos,
          wormhole: ent.data.isWormhole === true,
          throatR: Number.isFinite(ent.data.dockRadius) ? ent.data.dockRadius
            : (Number.isFinite(ent.radius) ? ent.radius * 2 : 70),
        });
      });
    }
    const accessibility = resolveVfxAccessibilityProfile(state && state.settings);
    const arm = gateEmergenceArm(
      p, gates,
      Number.isFinite(worldNowFor(state)) ? worldNowFor(state) : 0,
    );
    this._gateEmergenceReduced = accessibility.id.includes('motion');
    this._gateEmergenceLastStep = null;
    if (!arm) { this._gateEmergence = null; return; }
    arm.throatR = gates.length ? gates[0].throatR : 70;
    // Match the arm's gate to its entity throat radius (resolveGateEmergenceGate picked it).
    for (const g of gates) {
      if (String(g.id) === arm.gateId) { arm.throatR = g.throatR; break; }
    }
    this._gateEmergence = arm;
    if (this._scene && accessibility.eventLightPeakScale > 0) {
      this._eventLight({ x: arm.x, z: arm.z }, 'impact', {
        severity: 'contact',
        color: arm.hue,
        peakMul: arm.wormhole ? 1.1 : 0.9,
      });
    }
  },

  _updateGateEmergence() {
    const arm = this._gateEmergence;
    if (!arm) return false;
    const state = this.state;
    const simTime = Number.isFinite(worldNowFor(state)) ? worldNowFor(state) : 0;
    const plan = gateEmergenceTickPlan(
      arm, simTime, this._gateEmergenceReduced === true, this._gateEmergenceLastStep,
    );
    if (!plan) return false;
    this._gateEmergenceLastStep = plan.step;
    const throatR = Number.isFinite(arm.throatR) && arm.throatR > 0 ? arm.throatR : 70;
    this._c0.set(plan.hue); this._c1.set(plan.hue);
    const r0 = throatR * plan.radiusU;
    for (const a of plan.angles) {
      this._spawnParticle(
        plan.x + Math.cos(a) * r0, plan.z + Math.sin(a) * r0,
        Math.cos(a) * plan.radialSpeed, Math.sin(a) * plan.radialSpeed,
        plan.lifeS, 1.6, 0.3, this._c0, this._c1, 1.1, 0.6, 0, a, 2.0,
      );
    }
    return true;
  },

  _resetGateEmergence() {
    this._gateEmergence = null;
    this._gateEmergenceLastStep = null;
  },

  _updateEngineWash() {
    const gas = this._suppressBreakupGas ? null : this._gas;
    const state = this.state;
    if (!gas || !state || !state.entities || !state.entities.get) return false;
    const now = Number.isFinite(worldNowFor(state)) ? worldNowFor(state) : 0;
    const slot = engineWashSlot(now);
    // Candidates: ships whose plume is actually working. `_engineDriveFor` is the same read the
    // nozzles draw with, so the wash can never burn harder than the bell it belongs to.
    const ships = indexedShipLikeScan(state);
    const candidates = this._engineWashCandidates || (this._engineWashCandidates = []);
    const drives = this._engineWashDrives || (this._engineWashDrives = new Float64Array(8));
    candidates.length = 0;
    for (const e of ships) {
      if (!e || (e.type !== 'ship' && e.type !== 'drone') || e.alive === false
        || !e.pos || !Number.isFinite(e.pos.x) || !Number.isFinite(e.pos.z)) continue;
      if (e.id === state.playerId) {
        if ((state.ui && state.ui.docked === true) || e.flags?.docked) continue;
      } else if (e.flags?.docked || !npcPropulsionVisible(state, e, this._scene)) continue;
      const drive = this._engineDriveFor(e, this._engineWashDriveScratch ||= {}).drive;
      if (!(drive > 0.3)) continue; // below the resolver's own floor: skip the surface walk too
      drives[candidates.length] = drive; // copy now: the drive read refills one shared scratch
      candidates.push(e);
      if (candidates.length >= 8) break;
    }
    if (candidates.length === 0) return false;
    const slots = this._engineWashSlots || (this._engineWashSlots = new Map());
    if (slots.size > 48) slots.clear(); // bounded: an id churn burst resets the cadence book
    const active = this._engineWashActive || (this._engineWashActive = new Uint8Array(8));
    let activeCount = 0;
    for (let c = 0; c < candidates.length; c++) {
      const shipId = candidates[c].id != null ? candidates[c].id : c;
      active[c] = slots.get(shipId) !== slot && shouldEmitEngineWash(drives[c], slot, shipId) ? 1 : 0;
      activeCount += active[c];
    }
    // Keep the original first-eight admission order. A ship that already washed must not
    // be replaced by a ninth ship, but it no longer needs another surface walk this slot.
    if (activeCount === 0) return false;
    const surfaces = this._engineWashSurface || (this._engineWashSurface = { pos: { x: 0, z: 0 }, radius: 0, kind: 'rock' });
    const contact = this._engineWashContact || (this._engineWashContact = {});
    const payload = this._engineWashPayload || (this._engineWashPayload = {});
    let emitted = 0;
    // One pass per surface bucket per frame: each thrusting ship tests the surfaces in range.
    // Squared-distance rejects keep the common frame (ship far from everything) at a few hypots.
    for (const bucketName of ['asteroids', 'stations', 'wrecks']) {
      const bucket = indexedTypeScan(state, bucketName);
      if (!Array.isArray(bucket)) continue;
      for (let i = 0; i < bucket.length; i++) {
        const surf = bucket[i];
        if (!surf || surf.alive === false || !surf.pos
          || !Number.isFinite(surf.pos.x) || !Number.isFinite(surf.pos.z)) continue;
        const kind = surf.type === 'station' ? 'station'
          : surf.type === 'wreck' ? 'wreck' : 'rock';
        if (!ENGINE_WASH_SURFACE_KINDS.includes(kind)) continue;
        const surfR = Math.max(2, Number(surf.radius) || 10);
        for (let c = 0; c < candidates.length; c++) {
          if (!active[c]) continue;
          const ship = candidates[c];
          const drive = drives[c];
          const dx = surf.pos.x - ship.pos.x, dz = surf.pos.z - ship.pos.z;
          const range = ENGINE_WASH_RANGE_WU + ship.radius * 2;
          if (dx * dx + dz * dz > range * range) continue;
          surfaces.pos.x = surf.pos.x; surfaces.pos.z = surf.pos.z;
          surfaces.radius = surfR; surfaces.kind = kind;
          const wash = resolveEngineWashContact(ship, drive, surfaces, contact);
          if (!wash.hit) continue;
          const shipId = ship.id != null ? ship.id : c;
          slots.set(shipId, slot);
          active[c] = 0;
          activeCount--;
          engineWashEmitPayload(wash, shipId, slot, payload);
          gas.emitFractureDust({
            ...payload,
            occluderX: surf.pos.x,
            occluderY: 0,
            occluderZ: surf.pos.z,
            occluderRadius: surfR * 0.9,
          });
          emitted += 1;
          if (activeCount === 0) return true;
        }
      }
    }
    return emitted > 0;
  },

  // -------------------------------------------------------------------------
  // Slingshot apex: the actual thrown mass unloads three unequal folded channels.
  // The success beat follows its velocity and drains locally; it never claims an AOE.
  // -------------------------------------------------------------------------
  _apexFlare: null,

  _initApexFlare() {
    if (!this._scene) return;
    this._apexFlare = new MasslineReleaseMatter(this._scene,
      (x, z, out) => this._toLocalXZ(x, z, out), 'SF_MasslineApexRelease');
  },

  _resetApexFlare() {
    this._apexFlare?.clear();
  },

  _triggerApexFlare(target, score) {
    this._wakeVfx('apexFlare');
    return this._apexFlare?.release(target, this._t, score) || false;
  },

  _updateApexFlare(_dt) {
    const f = this._apexFlare;
    if (!f?.active) return false;
    return f.updateRelease(this._t, this._ent(f.targetId),
      masslineReleaseMotionReduced(this.state?.settings),
      masslineReleaseFlashReduced(this.state?.settings));
  },

  readWindowRecoveryLine() {
    const cable = this._tetherCable;
    if (!cable?.wasActive) return null;
    return { id: cable.lastAttachmentId, source: cable.lastSourceId, sourceLife: cable.lastSourceGeneration,
      target: cable.lastTargetId, targetLife: cable.lastTargetGeneration,
      roots: [cable.mesh, cable.glow, cable.band, cable.anchorCore] };
  },

  _updateTetherCable(dt) {
    const cable = this._tetherCable;
    if (!cable) return;
    const committed = this.state.render?.combatLine;
    const playerTether = this.state.player && this.state.player.tether;
    const remoteTether = this.state.player && this.state.player.remoteMassline;
    // A committed combat frame is authoritative ONLY while it actually carries a line. When the
    // frame is `managed` but empty (the tick before its attachment row lands, or a packet that
    // publishes no attachment), fall back to the legacy player tether instead of drawing nothing:
    // a latched Line must stay visible the whole time it is held, slack included.
    const view = resolveTetherCableView(playerTether, remoteTether, committed);
    const { remote, committed: committedLine } = view;
    const tether = view.tether;
    const player = representativePlayer(this.state)
      || (this.helpers && this.helpers.player ? this.helpers.player() : this._ent(this.state.playerId))
      || (committedLine && !remote ? tether?.source : null);
    const source = committedLine ? committedLineEntity(this.state, tether.source)
      : remote ? this._ent(tether.sourceId) : player;
    const active = !!(tether && tether.active && player && player.alive && source && source.alive);
    const target = active ? (committedLine ? committedLineEntity(this.state, tether.target)
      : exactLineEntity(this, tether.targetId, tether.targetGeneration)) : null;
    const live = active && target && target.alive;
    const sourceId = live ? source.id : null;
    const targetId = live ? target.id : null;
    const sourceGeneration = live ? source.occupantGeneration ?? null : null;
    const targetGeneration = live ? target.occupantGeneration ?? null : null;
    const attachmentId = live && tether.attachmentId != null ? tether.attachmentId : null;
    const identityChanged = live && (cable.lastSourceId !== sourceId
      || cable.lastTargetId !== targetId
      || cable.lastSourceGeneration !== sourceGeneration
      || cable.lastTargetGeneration !== targetGeneration
      || cable.lastAttachmentId !== attachmentId
      || cable.lastRemote !== remote);

    if (live && (!cable.wasActive || identityChanged)) {
      cable.latchAge = 0; cable.snapAge = 999; cable.fade = 1;
      cable.fadeRate = TETHER_RELEASE_FADE_RATE;
      cable.lastSourceId = sourceId;
      cable.lastTargetId = targetId;
      cable.lastSourceGeneration = sourceGeneration;
      cable.lastTargetGeneration = targetGeneration;
      cable.lastAttachmentId = attachmentId;
      cable.lastRemote = remote;
    }
    cable.wasActive = live;
    cable.latchAge += dt;
    cable.snapAge += dt;
    // Release fades quickly; a BREAK holds the line on screen for its recoil (see _onTetherSnap),
    // because a cable that simply disappears at the instant of the most violent event in the game
    // is the single biggest missed beat in the whole massline presentation.
    cable.fade = live ? 1 : Math.max(0, cable.fade - dt * (cable.fadeRate || TETHER_RELEASE_FADE_RATE));
    if (cable.fade <= 0 || !player) {
      if (cable.mesh.visible) setTetherCableVisible(cable, false);
      return;
    }
    const sourceEnt = live ? source : exactLineEntity(this, cable.lastSourceId, cable.lastSourceGeneration);
    const anchorEnt = live ? target : exactLineEntity(this, cable.lastTargetId, cable.lastTargetGeneration);
    if (!sourceEnt || !anchorEnt) {
      setTetherCableVisible(cable, false);
      return;
    }
    // The generation guard is for the RELEASE fade: the remembered endpoints must not bind a new
    // body that reused the id after the line ended. A live committed line's packet endpoints are
    // this frame's truth — checking them against the previous line's generation hid a freshly
    // latched line until the stale stamp happened to match, which is exactly the "the Line draws
    // nothing while it is held" report. Live wins; the guard still protects the fade.
    if (tetherEndpointIsStale({
      live,
      sourceGeneration: sourceEnt.occupantGeneration,
      targetGeneration: anchorEnt.occupantGeneration,
      lastSourceGeneration: cable.lastSourceGeneration,
      lastTargetGeneration: cable.lastTargetGeneration,
    })) {
      setTetherCableVisible(cable, false);
      return;
    }
    const bolusStyle = live && !remote && anchorEnt.data?.bolus?.role === 'uvula'
      ? bolusCableStyle(this.state) : null;

    // Ordinary line: player nose -> target surface. Remote heads: source surface -> target surface;
    // the player remains the controller but is never smuggled in as a physical third endpoint.
    // Stations use a small collision radius so docking feels sane, but their visible body/ring is
    // much larger. Using the collision radius made lines attach to empty space in station centers.
    // Chord math stays galactic-global; mesh buffer writes are frame-local.
    const endpoints = cable.endpointScratch;
    if (!writeTetherVisualEndpoints(sourceEnt, anchorEnt, cable.lastRemote, endpoints,
      this._renderInterpolationAlpha(), this.state)) {
      setTetherCableVisible(cable, false);
      return;
    }
    const axG = endpoints.ax;
    const azG = endpoints.az;
    const bxG = endpoints.bx;
    const bzG = endpoints.bz;
    const tr = endpoints.targetRadius;
    // The cable chord remains slightly inset for a firm latch, while the attachment markers sit
    // just outside the target surface. This bounded offset clears coplanar skin without pulling
    // the markers through unrelated foreground geometry.
    const mxG = anchorEnt.pos.x - endpoints.dirX * (tr + TETHER_MARKER_SURFACE_EPS);
    const mzG = anchorEnt.pos.z - endpoints.dirZ * (tr + TETHER_MARKER_SURFACE_EPS);
    let dx = bxG - axG; let dz = bzG - azG;
    const chord = endpoints.chord;
    const aLocal = this._toLocalXZ(axG, azG, this._spawnLocalXZ);
    const bLocal = this._toLocalXZ(bxG, bzG, this._entityLocalXZ);
    const bx = bLocal.x, bz = bLocal.z;
    const mLocal = this._toLocalXZ(mxG, mzG, this._entityLocalXZ);
    const ax = aLocal.x, az = aLocal.z;
    const mx = mLocal.x, mz = mLocal.z;
    const visualTime = Number.isFinite(this.state && worldNowFor(this.state))
      ? worldNowFor(this.state)
      : (this._t || 0);
    const masslineA11y = resolveMasslineAccessibilityPolicy(this.state && this.state.settings);
    const motionTime = masslineA11y.animateMotion ? visualTime : 0;
    const pulseTime = masslineA11y.animatePulse ? visualTime : 0;
    const px = -dz / chord, pz = dx / chord;   // chord perpendicular
    if (live && chord > 30 && masslineA11y.animateMotion
      && this._spriteBatches && this._spriteBatches.flip) {
      const w = this._tetherWisp || (this._tetherWisp = { ax: 0, az: 0, bx: 0, bz: 0, r: 1, g: 1, b: 1, opacity: 0 });
      const wl = Math.min(1, Math.max(cable.loadSmooth, cable.strainSmooth));
      w.ax = ax; w.az = az; w.bx = bx; w.bz = bz;
      // Cyan stays cyan; a working line warms the arc toward its load colour.
      // Tight, load-driven opacity keeps the crackle hugging the core without blanketing targets.
      const warm = Math.max(0, (wl - 0.45) / 0.55);
      w.r = 0.85 + warm * 0.55; w.g = 0.96 - warm * 0.30; w.b = 1.0 - warm * 0.65;
      w.opacity = (0.16 + 0.40 * wl) * cable.fade * masslineA11y.opacityScale;
      this._tetherWispLive = true;
    }

    // Slack bow from REAL slack (restLength - distance): a line reeled longer than the gap hangs
    // lazy; a stretched line snaps straight. The bow lags the swing — it flips away from the
    // player's tangential velocity so the cable trails like a real line under centripetal motion.
    // WHY NOTHING HERE KEYS OFF tether.strain ALONE.
    //
    // tether.strain is the honest physical ratio lastTension / breakTension, and breakTension is
    // 10500000 (src/data/combatDefs.js tether_standard) because the Massline is deliberately
    // near-unbreakable. Measured with scripts/probe-tether-visual-drive.mjs — 640-mass asteroid
    // latched, full main thrust opposing the line for 240 ticks, line HELD — strain peaked at
    // 1.0e-4. Every threshold this file used to key on strain (taut > 0.7, overload > 0.95,
    // sparks > 0.55, the shiver amplitude) was therefore unreachable dead code: the rope always
    // rendered at its slack core width no matter how hard you pulled.
    //
    // The fix is NOT to renormalize strain — the enormous breakTension is a hand-tuned protected
    // value and making the rope look about to snap during ordinary play re-introduces exactly the
    // feeling that tuning removed. Instead the visible reads key off tether.load / tether.phase,
    // which are presentation-oriented and actually vary in play (same probe: load 0 → 0.55, phase
    // slack → capture → loaded). strainSmooth is kept and used as an UPPER path only: if physical
    // strain ever does climb — an engineered extreme-load event — it overtakes the presentation
    // read rather than being ignored. It never lowers it.
    const strain = Math.max(0, Math.min(1.5, (tether && tether.strain) || 0));
    cable.strainSmooth += (strain - cable.strainSmooth) * Math.min(1, dt * 8);
    const loadRaw = tether && Number.isFinite(tether.load)
      ? Math.max(0, Math.min(1, tether.load))
      : Math.min(1, strain);   // saves from before tether.load existed: degrade to the strain read
    cable.loadSmooth += (loadRaw - cable.loadSmooth) * Math.min(1, dt * 8);
    const rest = (tether && tether.restLength) || 0;
    const slack = Math.max(0, rest - chord);
    const tangential = sourceEnt.vel ? (sourceEnt.vel.x * px + sourceEnt.vel.z * pz) : 0;
    if (Math.abs(tangential) > 4) cable.bowSide = tangential > 0 ? -1 : 1;
    // The bow flattens as the line works. Keyed off the smoothed load, not strainSmooth: against a
    // 10.5M breakTension the old term was a constant 1.0 and the bow never straightened.
    const slackBow = bolusStyle ? bolusStyle.sag * cable.bowSide : Math.min(slack * 0.42, 24)
      * Math.max(0.15, 1 - Math.min(1, Math.max(cable.loadSmooth, cable.strainSmooth)))
      * cable.bowSide;

    // Whip waves. Two envelopes, because a latch and a break are not the same event:
    //   LATCH — a decaying traveling sine for ~0.55 s: the line settling onto its anchor.
    //   SNAP  — a much harder, faster, shorter recoil (~0.30 s) at roughly double the amplitude and
    //           frequency, forced white-hot through uWhip. This is the violent whip the design asks
    //           for; the line used to just vanish on break.
    const latchEnv = Math.max(0, 1 - cable.latchAge / 0.55);
    const snapEnv = Math.max(0, 1 - cable.snapAge / TETHER_SNAP_WHIP_S);
    const snapping = snapEnv > 0;
    const whipT = snapping ? cable.snapAge : cable.latchAge;
    const whipEnv = snapping ? snapEnv * snapEnv : latchEnv * latchEnv;
    // All event transients share one accessibility choke point. The steady load-colored cable,
    // banding, and contact point remain; reduced motion/flash removes the whip/snap modulation itself.
    const transientScale = masslineA11y.pulseScale;
    const visualWhip = whipEnv * transientScale;
    const visualSnap = snapEnv * transientScale;
    const whipFreq = snapping ? 46 : 26;
    const whipHarmonic = snapping ? 5 : 3;
    const whipAmp = whipEnv * Math.min(chord * (snapping ? 0.52 : 0.28), snapping ? 52 : 26)
      * masslineA11y.motionAmplitudeScale;

    // Load color: cool cyan → amber → hot red with presentation load (rung 04) — a loaded line
    // reads loaded even at low strain. Winch-active reel ramps a separate HDR glow read.
    // `l` is the working read: presentation load, with physical strain able to overtake it.
    const l = Math.min(1, Math.max(cable.loadSmooth, cable.strainSmooth));
    const lineVisual = readLineVisualProfile(this.state, this._lineVisualScratch ||= {});
    const reelTarget = tether && tether.reeling ? Math.max(0, Math.min(1, tether.reelStrength || 0)) : 0;
    cable.reelGlow += (reelTarget - cable.reelGlow) * (1 - Math.exp(-(reelTarget > cable.reelGlow ? 11 : 6) * Math.max(0, dt || 0)));
    if (l < 0.55) this._ctmp.lerpColors(this._tetherColorCool, this._tetherColorWarm, l / 0.55);
    else this._ctmp.lerpColors(this._tetherColorWarm, this._tetherColorHot, (l - 0.55) / 0.45);
    if (bolusStyle && tether.phase !== 'overload') this._ctmp.setHex(bolusStyle.tint);
    // Winching lifts the line's heat, but it must not erase the tension colour: with the shader's
    // own reel term this used to triple-count and a fully-winched cable read as a plain white
    // noodle, losing the one channel that tells you how hard it is pulling.
    if (cable.reelGlow > 0.01) this._ctmp.lerp(this._tetherColorWhite, cable.reelGlow * 0.20);
    // The release window shows on the rope (FEEL / doc 18 §2.3): while the throw solver says the
    // release is on solution, the cable itself turns pale gold-white and its core burns hotter,
    // so the best moment reads without a word. Steady (no pulse) under reduced flash; the colour
    // and brightness shift stays because it is a state, not a flash.
    const windowSol = this.state && this.state.massline2 && this.state.massline2.throw
      && this.state.massline2.throw.solution;
    const windowOpen = !!(windowSol && windowSol.valid && windowSol.onSolution
      && !windowSol.decisionStale && !windowSol.degraded);
    const windowTarget = windowOpen ? 1 : 0;
    cable.windowGlow += (windowTarget - cable.windowGlow)
      * (1 - Math.exp(-(windowTarget > cable.windowGlow ? 18 : 8) * Math.max(0, dt || 0)));
    if (cable.windowGlow > 0.01) this._ctmp.lerp(this._tetherColorWindow, Math.min(0.85, cable.windowGlow * 0.85));
    // Sustained over-class heat is a steady physical warning, including reduced flash mode.
    if (lineVisual.heat > 0) this._ctmp.lerp(this._tetherColorOverheat, Math.min(1, lineVisual.heat * 1.8));
    // A parting line is white-hot regardless of what load it was carrying a frame ago: the physical
    // load telemetry is already gone by the time the break event lands.
    if (visualSnap > 0) this._ctmp.lerp(this._tetherColorWhite, Math.min(1, visualSnap * 0.95));
    // Taut / overload, re-keyed. `phase === 'loaded'` is the sim's own statement that the line is
    // past capture and pulling, so it engages the instant the state does; the smoothed load gate is
    // the continuous fallback (and the only path when a save predates tether.phase). Overload keeps
    // its physical escape hatch — if strain ever really does approach the envelope, it still fires.
    const phase = tether && tether.phase;
    const taut = phase === 'loaded' || phase === 'overload' || cable.loadSmooth > TETHER_TAUT_LOAD;
    const overload = phase === 'overload' || l > TETHER_OVERLOAD_LOAD || cable.strainSmooth > 0.95;
    // Visible-strain read: how far PAST the capture floor the line is working. Feeds the shader's
    // uStrain brightness chatter and the hitch tremble, so a line that has merely caught stays
    // quiet while a line being fought is unmistakable. Deliberately below `l` so the shader's
    // "hot-looking vs genuinely strained" split survives instead of collapsing onto one number.
    // (The geometry shiver keys off `l` directly — it needs the larger amplitude to read at all.)
    const s = Math.max(0, Math.min(1, (l - TETHER_CAPTURE_FLOOR) / (1 - TETHER_CAPTURE_FLOOR)));
    // Bloom is a spill control, not a switch: the cable still radiates with bloom disabled, while
    // the compositor applies the player's strength exactly once (see _bloomRadianceScale).
    const radiance = this._bloomRadianceScale();
    // The core carries HEAT and the halo carries COLOUR. The core intensity is deliberately high
    // enough that the filament clips through ACES — that white centre against the coloured falloff
    // is the whole "liquid neon" read (grammar §9.2) and is what the old flat 4.8-7.4 could not do.
    // UVP force-neon: taut / loaded lines push energy above hull-neutral; slack stays quieter.
    const neon = resolveForceNeonScale('taut', this._forceNeonMetrics({ load: l }));
    const neonMul = taut ? neon.energy : (1 + (neon.energy - 1) * 0.35);
    // Row 492: the strain → emissive law for core and sheath lives in one pure mapper
    // (resolveMasslineCableRadiance; exercised at chase-camera pixel numbers in
    // test/zc-a34-line-visuals.test.mjs). Its internal energy is this same neonMul read.
    const cableRadiance = resolveMasslineCableRadiance(this._forceNeonMetrics({
      load: l, whip: visualWhip, reel: cable.reelGlow, heat: lineVisual.heat, taut,
    }), this._cableRadianceScratch ||= {});
    // PIC-13: the stored-swing-energy glow. The sim publishes tether.strainGlow per tick (0 when
    // the line is inactive); this is a straight transport into the ribbon frame, not a re-derivation.
    const whipGlow = resolveMasslineWhipGlow(tether);
    const ribbonFrame = {
      time: pulseTime,
      color: this._ctmp,
      tension: l,
      // uStrain in the ribbon shader. Fed the past-capture working read, not tether.strain: the
      // physical ratio is ~1e-4 against a 10.5M breakTension, so uStrain*uStrain was always 0 and
      // the shader's brightness chatter never ran. (energyMaterials.js's uStrain declaration
      // carries the same correction.)
      strain: s * masslineA11y.pulseScale,
      // PIC-13: stored swing energy lights the rope, so a loaded whip reads before it snaps.
      glow: whipGlow,
      whip: visualWhip,
      // uLatchWave: the one-shot bright band running anchor→ship on latch. The shader keys the
      // band position off this value (0 = at the hitch, 1 = spent); with reduced motion/flash the
      // wave is simply already spent rather than frozen mid-chord.
      latchWave: transientScale > 0.01
        ? Math.min(1, cable.latchAge / TETHER_LATCH_WAVE_S)
        : 1,
      overload: overload && masslineA11y.pulseScale > 0,
      reel: cable.reelGlow * masslineA11y.pulseScale,
      pulseSpeed: masslineA11y.animatePulse
        ? 2.8 + l * 1.4 + cable.reelGlow * 4.8 + neon.coreWhite * 1.2
        : 0,
      // Core: the filament cross-section (pow 9-18) concentrates almost all of this into the middle
      // ~15% of the ribbon, so a number this size buys a two-to-four pixel white line, not a slab.
      // The strain term inside the mapper (2.6·load, up from the old 1.7·load) keeps a heavy
      // swing's filament a multi-pixel read at the shipping chase camera (tape 2026-10-21).
      intensity: cableRadiance.core * (1 + cable.windowGlow * (masslineA11y.pulseScale > 0 ? 0.9 : 0.5)) * radiance * masslineA11y.radianceScale,
      opacity: (taut ? 0.74 : 0.62) * cable.fade * masslineA11y.opacityScale,
    };
    updateEnergyMaterial(cable.mesh.material, ribbonFrame);
    updateEnergyMaterial(cable.glow.material, {
      ...ribbonFrame,
      // Halo: tight and coloured. Its centre clears the bright-pass threshold for a crisp bloom
      // skirt around the white filament without swelling into a translucent sheet over the fight.
      intensity: cableRadiance.sheath * radiance * masslineA11y.radianceScale,
      opacity: (0.18 + 0.16 * l + cable.reelGlow * 0.14 + visualWhip * 0.14 + lineVisual.heat * 0.18)
        * cable.fade * masslineA11y.opacityScale,
    });
    // Ferrules run on the same shader as the rope, so the load colour, the travelling pulse and the
    // whip all arrive through one frame object rather than through a separate flat tint.
    updateEnergyMaterial(cable.band.material, {
      ...ribbonFrame,
      intensity: (1.1 + l * 1.2 + cable.reelGlow * 0.9 + visualWhip * 1.3)
        * radiance * neonMul * masslineA11y.radianceScale,
      opacity: Math.min(0.9,
        (0.20 + 0.42 * l + cable.reelGlow * 0.22 + visualWhip * 0.2
          + (tether && tether.phase === 'capture' ? 0.08 : 0))
          * cable.fade * masslineA11y.opacityScale),
    });

    // Visible strain, in geometry rather than in colour: a loaded line shivers. The amplitude is
    // quadratic in LOAD (see the strain note above - physical strain is ~1e-4 in real play, so the
    // old s*s term was a hard zero and this whole effect never ran). Quadratic keeps the intent: a
    // just-captured line barely trembles (~1 px), a worked line clearly does (~3 px), and a line at
    // the edge of its envelope is unmistakably fighting (~8 px). Purely cosmetic - VFX is exempt
    // from the determinism rule and this never touches sim state.
    const shiverAmp = l * l * TETHER_LOAD_SHIVER_WU * Math.min(1, chord / 40)
      * masslineA11y.motionAmplitudeScale;
    const shiverPhase = motionTime * 41;
    const shiverPhaseFast = motionTime * 97;

    // ONE owner for the cable's shape: cross-section, ferrule cut and span count all come from the
    // pure profile. Widths are unchanged from the authored relation (taut reads thinner than slack;
    // load swells both draws), and no timing constant moves.
    const profileInput = cable.profileInput;
    profileInput.chord = chord;
    profileInput.load = l;
    profileInput.taut = taut;
    profileInput.whip = visualWhip;
    profileInput.reel = cable.reelGlow;
    profileInput.bowMagnitude = Math.abs(slackBow);
    profileInput.whipAmplitude = whipAmp;
    profileInput.shiverAmplitude = shiverAmp;
    // The whip term spans pi*harmonic radians over the line, so harmonic/2 spatial cycles; the
    // fastest shiver term is sin(t * 47.3), so 47.3 / 2pi.
    profileInput.whipCycles = whipHarmonic * 0.5;
    profileInput.shiverCycles = 47.3 / (Math.PI * 2);
    profileInput.collarCount = MASSLINE_CABLE_COLLAR_COUNT;
    // A BREAK is the line parting; a clean release is not. Only the break opens the ferrules' grip,
    // and it does so purely in geometry - no burst, no light, no change to either event's timing.
    profileInput.parting = snapping;
    const profile = resolveMasslineCableProfile(profileInput, cable.profile);
    applyBolusCableProfile(profile, bolusStyle);
    applyLineClassCableProfile(profile, lineVisual);

    const curve = cable.curveFrame;
    curve.ax = ax; curve.az = az;
    curve.dx = dx; curve.dz = dz;
    curve.px = px; curve.pz = pz;
    curve.segments = profile.segments;
    curve.slackBow = slackBow;
    curve.whipAmplitude = whipAmp;
    curve.whipHarmonic = whipHarmonic;
    curve.whipPhase = whipT;
    curve.whipFreq = whipFreq;
    curve.shiverAmplitude = shiverAmp;
    curve.shiverPhase = shiverPhase;
    curve.shiverPhaseFast = shiverPhaseFast;
    writeMasslineCenterline(cable.centerline, curve);
    writeMasslineRibbonSurface(cable.core, cable.centerline, profile.coreHalfWidth, 1.5);
    writeMasslineRibbonSurface(cable.sheath, cable.centerline, profile.sheathHalfWidth, 1.4);
    // Strain ladder. These used to be short wide rectangles wider than the rope itself, which read
    // as loose rungs floating alongside the cable. They are now machined rings threaded on the line
    // and spaced by ARC LENGTH, so slack visibly puts more rope between the anchors and pulling it
    // straight draws the same ten rings together.
    writeMasslineCollarSurface(cable.collars, cable.centerline, profile, 1.55);
    const isLargeAnchor = tr >= 18 || anchorEnt.type === 'station';
    const anchorScale = isLargeAnchor
      ? Math.max(4.5, Math.min(14, tr * 0.16))
      : Math.max(3.2, Math.min(10.5, tr * 0.14));
    // The contact point breathes with load and shivers with strain, so the spot where the force is
    // actually applied is the second-loudest thing after the rope itself. It is the only attachment
    // marker now — no ring, so no lasso read (owner direction 2026-09-17).
    const hitchBreath = 1 + l * 0.16
      + Math.sin(motionTime * (6 + l * 9)) * (0.03 + s * 0.09) * masslineA11y.motionAmplitudeScale;
    cable.anchorCore.position.set(mx, 1.64, mz);
    // The hitch core is the white-hot point of contact — it stays near-white so the line reads as
    // biting into the hull, the same core/halo split the rope itself uses.
    cable.anchorCore.scale.setScalar(Math.max(1.4, anchorScale * (0.44 + l * 0.16)) * hitchBreath);
    cable.anchorCore.rotation.y = -motionTime * (2.4 + l * 3.2);
    cable.anchorCore.material.color.copy(this._ctmp).lerp(this._tetherColorWhite,
      0.45 + l * 0.35 + visualWhip * 0.2);
    cable.anchorCore.material.opacity = Math.min(1,
      (0.72 + 0.28 * l + visualWhip * 0.28 + cable.reelGlow * 0.42)
      * cable.fade * masslineA11y.opacityScale);
    setTetherCableVisible(cable, true);

    // Sparks crawling the line — the about-to-part read, and the RAREST thing this effect does.
    //
    // This gate used to read `s > 0.55` against physical strain. It was harmless only because
    // strain is ~1e-4 in real play, and it was a live trap: the moment anyone renormalized strain
    // the rope would have sparked permanently. It now keys off the same load read as everything
    // else, at TETHER_SPARK_LOAD (0.72) — above the 0.55 'loaded' floor that a hard pull reaches,
    // so ordinary play NEVER sparks (measured: 0 spark ticks in 240 ticks of full opposing thrust
    // on a 640-mass rock), and only an overload phase or a genuinely large strain gets here.
    // A break is an engineered event; its telegraph has to be too.
    //
    // massline_tension port (VFX NEXT recipe): the shed is rate-accumulated (framerate-independent
    // — the chance-per-frame version it replaces spawned twice as much at 120 Hz), drawn from the
    // MID-SPAN rather than the endpoints, and ejected along the contact plane with speed scaled by
    // load. Matter leaving the line is the most legible "this is at its limit" signal there is.
    // Spawn expects galactic-global XZ.
    if (l > TETHER_SPARK_LOAD && transientScale > 0) {
      const heat = (l - TETHER_SPARK_LOAD) / (1 - TETHER_SPARK_LOAD);
      cable.sparkAcc = Math.min(8, cable.sparkAcc + heat * 90 * (this._burst || 1) * dt);
      const shedCount = Math.floor(cable.sparkAcc);
      cable.sparkAcc -= shedCount;
      for (let k = 0; k < shedCount; k++) {
        const frac = 0.2 + Math.random() * 0.6;
        this._c0.set('#ffffff'); this._c1.copy(this._tetherColorHot);
        const side = Math.random() < 0.5 ? -1 : 1;
        const eject = (10 + Math.random() * 26) * (0.5 + heat * 0.5) * side;
        this._spawnParticle(axG + dx * frac, azG + dz * frac,
          px * eject, pz * eject,
          0.2 + Math.random() * 0.35, 1.0 + heat * 0.8, 0.0, this._c0, this._c1, 2.2, 1.4, 0);
      }
    } else if (cable.sparkAcc !== 0) {
      cable.sparkAcc = 0;
    }
    // massline_tension port: endpoint stress flashes live only in the top decile of load and on a
    // throttled cadence, alternating ends — reserved so they still mean something when they fire.
    if (overload && transientScale > 0) {
      if (visualTime - cable.stressFlashAt > 0.09) {
        cable.stressFlashAt = visualTime;
        cable.stressFlashEnd = !cable.stressFlashEnd;
        const endX = cable.stressFlashEnd ? axG : bxG;
        const endZ = cable.stressFlashEnd ? azG : bzG;
        this._spawnSprite(SPR_FLASH, endX, 1.5, endZ, 0.07, 1.6, 4.4, 0.8, 0.0,
          '#ffffff', 0, 0);
      }
    }
  },

  // -------------------------------------------------------------------------
  // Mining seam markers (GDD §5.1): asteroids carry 1-4 fracture seams (asteroid.data.seams,
  // deterministic) where beam yield is 100% vs 35% off-seam — this layer makes them AIMABLE.
  // Always faintly visible in close range (discoverable by flying near), blazing for the scanner
  // highlight window after a C-pulse. One InstancedMesh, zero per-frame allocation.
  // -------------------------------------------------------------------------
  _initSeamMarkers() {
    if (!this._scene) return;
    const { mesh, capacity: CAP } = createSeamMarkerPipelineMesh();
    const dynamicBufferOwner = registerDynamicBufferOwner(this._scene, {
      id: 'vfx-seam-markers',
      mesh,
      attributes: [
        { name: 'matrix', attribute: mesh.instanceMatrix },
        { name: 'color', attribute: mesh.instanceColor },
      ],
    });
    this._scene.add(mesh);
    this._seamMarkers = { mesh, CAP, dynamicBufferOwner };
    this._seamMat4 = new THREE.Matrix4();
    this._seamDim = new THREE.Color('#ffb35c');     // amber — visible but quiet
    this._seamHot = new THREE.Color('#d7e6ff');     // scanner-lit — aim here
    this._seamLock = new THREE.Color('#39d0ff');    // active seam confirmation
    this._miningSeamPulseId = null;
    this._miningSeamPulseUntil = 0;
  },

  _updateSeamMarkers(dt) {
    const sm = this._seamMarkers;
    if (!sm) return;
    const state = this.state;
    const player = this.helpers && this.helpers.player ? this.helpers.player() : this._ent(state.playerId);
    if (!player) {
      if (!commitDynamicBufferOwner(sm.dynamicBufferOwner, 0) && sm.mesh.count) sm.mesh.count = 0;
      return;
    }
    assertDynamicBufferOwnerWritable(sm.dynamicBufferOwner);
    const simTime = worldNowFor(state) || 0;
    const pulse = 0.82 + 0.18 * Math.sin(this._t * 4.2);
    const drawWu = this._tableVfxDrawWu || tableVfxDrawWuFromState(state);
    let n = 0;
    const list = this._seamMarkerCandidates(state, player, drawWu);
    for (let i = 0; i < list.length && n < sm.CAP; i++) {
      const e = list[i];
      if (!e || !e.alive || e.type !== 'asteroid') continue;
      const seams = e.data && e.data.seams;
      if (!seams || !seams.length) continue;
      // Glass cull uses the live look-at (frame-local focus + frameOrigin).
      // Instance matrices stay frame-local.
      const look = tableLookAtDelta(state, player.pos, e.pos, _tableLookAtScratch);
      if (!shouldDrawTableVfx(look.x, look.z, drawWu)) continue;
      const scanned = (e.data.scanHighlightUntil || 0) > simTime;
      const seamLocked = e.id === this._miningSeamPulseId && simTime <= this._miningSeamPulseUntil;
      const cr = Math.cos(e.rot || 0), sr = Math.sin(e.rot || 0);
      for (let s = 0; s < seams.length && n < sm.CAP; s++) {
        const lo = seams[s].localOffset || { x: 0, z: 0 };
        const wxG = e.pos.x + lo.x * cr - lo.z * sr;
        const wzG = e.pos.z + lo.x * sr + lo.z * cr;
        const wLocal = this._toLocalXZ(wxG, wzG, this._spawnLocalXZ);
        const scale = (seamLocked ? 1.8 : scanned ? 1.5 : 0.9) * pulse * Math.min(2.2, 0.7 + (e.radius || 8) * 0.05);
        this._seamMat4.makeScale(scale, 1, scale);
        this._seamMat4.setPosition(wLocal.x, 1.8, wLocal.z);
        sm.mesh.setMatrixAt(n, this._seamMat4);
        this._ctmp.copy(seamLocked ? this._seamLock : scanned ? this._seamHot : this._seamDim);
        if (scanned || seamLocked) this._ctmp.multiplyScalar(pulse * 1.15);
        sm.mesh.setColorAt(n, this._ctmp);
        n++;
      }
    }
    if (sm.dynamicBufferOwner) {
      if (n > 0) {
        markDynamicBufferItems(sm.dynamicBufferOwner, INSTANCED_MATRIX_BUFFER, 0, n);
        markDynamicBufferItems(sm.dynamicBufferOwner, INSTANCED_COLOR_BUFFER, 0, n);
      }
      commitDynamicBufferOwner(sm.dynamicBufferOwner, n);
    } else if (sm.mesh.count !== n || n > 0) {
      sm.mesh.count = n;
      sm.mesh.instanceMatrix.needsUpdate = true;
      if (sm.mesh.instanceColor) sm.mesh.instanceColor.needsUpdate = true;
    }
  },

  ...createTetherCableEventMethods({
    SPR_FLASH,
    SPR_RING,
    TETHER_RELEASE_FADE_RATE,
    TETHER_SNAP_FADE_RATE,
    clearMasslineReleaseTarget,
    clamp01Finite,
    masslineChainNoteRelease,
    random: () => Math.random(),
    releaseClassification,
    releaseClassificationColor,
    releaseCuePicture,
    releaseCutMark,
    sameTetherIdentity,
    writeTetherVisualEndpoints,
  }),

  // Cruise state juice (spec2/02 §1 + §3), sharing the same directional travel grammar as jumps.
  // Locked palette only; no radial starburst or generic flash.
  _onCruiseCharging(p) {
    this._emitJuiceCue('cruise.charging', p, 1);
    if (!this._scene) return;
    const player = this.helpers && this.helpers.player ? this.helpers.player() : this._ent(this.state.playerId);
    if (!player || !player.pos) return;
    const dx = Math.cos(player.rot || 0), dz = Math.sin(player.rot || 0);
    if (!this._isReduced()) this._spawnTravelVectorWake(player.pos, dx, dz, 8, '#d7e6ff', '#39d0ff', 22, 0.48);
    this._spawnSprite(SPR_COMBUSTION, player.pos.x - dx * 4, 0, player.pos.z - dz * 4,
      0.52, 10, 4, this._isReduced() ? 0.24 : 0.45, 0, '#39d0ff', dx * 3, dz * 3, 0.36, Math.atan2(dz, dx));
  },

  _onCruiseEngaged(p) {
    this._emitJuiceCue('cruise.engaged', p, 2);
    if (!this._scene) return;
    const player = this.helpers && this.helpers.player ? this.helpers.player() : this._ent(this.state.playerId);
    if (!player || !player.pos) return;
    const dx = Math.cos(player.rot || 0), dz = Math.sin(player.rot || 0);
    if (!this._isReduced()) this._spawnTravelVectorWake(player.pos, dx, dz, 20, '#d7e6ff', '#39d0ff', 62, 0.72);
    this._spawnSprite(SPR_COMBUSTION, player.pos.x + dx * 5, 0, player.pos.z + dz * 5,
      0.62, 4, 18, this._isReduced() ? 0.28 : 0.56, 0, '#39d0ff', dx * 12, dz * 12, 0.32, Math.atan2(dz, dx));
  },

  _onCruiseDropped(p) {
    this._emitJuiceCue('cruise.dropped', p, 1);
    if (!this._scene) return;
    const player = this.helpers && this.helpers.player ? this.helpers.player() : this._ent(this.state.playerId);
    if (!player || !player.pos) return;
    const dx = Math.cos(player.rot || 0), dz = Math.sin(player.rot || 0);
    const quiet = p && p.reason === 'manual';
    const primary = quiet ? '#39d0ff' : '#ff5c5c';
    if (!quiet && !this._isReduced()) {
      this._spawnTravelVectorWake(player.pos, -dx, -dz, 10, '#ffb35c', '#ff5c5c', 30, 0.48);
    }
    this._spawnSprite(SPR_COMBUSTION, player.pos.x, 0, player.pos.z,
      quiet ? 0.35 : 0.55, quiet ? 8 : 16, quiet ? 11 : 4, this._isReduced() ? 0.24 : (quiet ? 0.34 : 0.56), 0, primary, 0, 0, 0.42, Math.atan2(dz, dx));
  },

  _onChargeDetonated(p) {
    this._emitJuiceCue('combat.damage.charge', p, 2);
    if (!this._scene || !p || !p.pos) return;
    // The charge's same pooled lamp becomes the room pulse; host metadata fixes the fireball
    // size and preserves kicked debris momentum after the simulation removes the charge.
    this._ensurePowerFx()?.bomb(p.pos.x, p.pos.z, Math.max(4, Number(p.radius) || 12), p.id ?? p.ownerId, { shoves: p.shoves, hostRadius: p.hostRadius, velocity: p.hostVelocity });
  },


  // Drift-bomb detonations (design/ORDNANCE_BOMBS_SPEC.md). One handler, eight payloads, one
  // law: the read is the CONSEQUENCE the payload authored (shove / pull / splat / pulse), never
  // a generic glow ball — same B-list rejects as every heavy-impact effect in this file. Real
  // shove directions come from the causal receipt (p.shoves); a payload with no shoves builds
  // its own directional geometry (spokes, convergence) instead of inventing an axis.
  _emitBombMaterial(event, p) {
    if (!this._scene || !p?.pos) return false;
    if (!this._bombDetonationVfx) this._bombDetonationVfx = new BombDetonationVfx(this._scene, {
      toLocal: this._combatBeamLocalizer || ((x, z, out) => this._toLocalXZ(x, z, out)),
    });
    return this._bombDetonationVfx.emit(event, p, this.state);
  },

  _bombFlashDropped(p) {
    if (!p || typeof p !== 'object') return false;
    if (!this._bombSpectacleSeen) this._bombSpectacleSeen = new WeakMap();
    if (this._bombSpectacleSeen.has(p)) return this._bombSpectacleSeen.get(p);
    let drop = false;
    const pos = p.pos;
    if (pos && Number.isFinite(pos.x) && Number.isFinite(pos.z)) {
      drop = duplicateBombDropsFlash(this._spectacleGate('field', pos.x, pos.z));
    }
    this._bombSpectacleSeen.set(p, drop);
    return drop;
  },

  _onBombDetonated(p) {
    if (p && p.pos && Number.isFinite(p.pos.x) && Number.isFinite(p.pos.z)) this._bombFlashDropped(p);
    return this._emitBombMaterial('bombs:detonated', p);
  },

  // One surface read per body the shockwave front overtakes: a small ring + directional
  // shimmer along the push, the visual counterpart of the sweep's graded shove. The sim
  // already moved the body; this is the wave's arrival mark, kept deliberately cheap
  // (two sprites, table draw distance, reduced-motion drops the particles).
  _onShockwavePass(p) {
    if (!this._scene || !p || p.level == null || getLoadSession(this.state?.render)?.holds.vfxFrozen === true) return;
    const body = this._ent(p.targetId);
    const pos = body && body.pos;
    if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return;
    const player = this._ent(this.state?.playerId);
    if (player && player.pos) {
      const look = tableLookAtDelta(this.state, player.pos, pos, _tableLookAtScratch);
      if (!shouldDrawTableVfx(look.x, look.z, this._tableVfxDrawWu || tableVfxDrawWuFromState(this.state))) return;
    }
    const reduced = this._isReduced();
    const tumble = p.level === 'tumble';
    const dirX = Number(p.dirX) || 0;
    const dirZ = Number(p.dirZ) || 0;
    const size = Math.max(2.4, (Number(body.radius) || 6) * 2.1);
    const angle = (dirX || dirZ) ? Math.atan2(dirZ, dirX) : 0;
    this._spawnSprite(SPR_FLASH, pos.x, 0.12, pos.z,
      reduced ? 0.14 : 0.20, size * 0.28, size * 0.7, tumble ? 0.42 : 0.28, 0, '#b8d8ff', dirX * 12, dirZ * 12, 2.4, angle, 0.72);
    if (!reduced && (dirX || dirZ)) {
      this._spawnSprite(SPR_PUFF, pos.x + dirX * (Number(body.radius) || 6) * 0.5, 0.1,
        pos.z + dirZ * (Number(body.radius) || 6) * 0.5,
        0.2, size * 0.22, 0.06, tumble ? 0.34 : 0.2, 0, '#e8f2ff', dirX * 26, dirZ * 26, 1, null, 0.66);
    }
  },
  _onBombFieldEnded(p) { return this._emitBombMaterial('bombs:fieldEnded', p); },
  _onBombDestroyed(p) { return this._emitBombMaterial('bombs:destroyed', p); },

  // Shared retained surface pool for received compression, reflected material and subsystem
  // state. Each construction uses the native contact/body; no camera-trauma value becomes WU.
  _emitCombatContact(kind, p) {
    if (!this._scene?.add || !p || getLoadSession(this.state?.render)?.holds.vfxFrozen === true) return false;
    const pos = p.receipt?.point || p.position || p.pos || this._ent(p.targetId ?? p.aId)?.pos;
    if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return false;
    const player = this._ent(this.state?.playerId);
    if (player?.pos) {
      const look = tableLookAtDelta(this.state, player.pos, pos, _tableLookAtScratch);
      if (!shouldDrawTableVfx(look.x, look.z, this._tableVfxDrawWu || tableVfxDrawWuFromState(this.state))) return false;
    }
    if (!this._combatContactVfx) this._combatContactVfx = new CombatContactVfx(this._scene, {
      toLocal: this._weaponPresenterLocalizer,
    });
    return this._combatContactVfx.emit(kind, p, this.state);
  },

  // Structural burst request for a collision consequence. Shared by the contact-matter and
  // fallback rungs so the tumble's arcs/shards read the same unoriented axis, victim extent,
  // and momentum whichever presentation layer accepted the receipt.
  _fillCollisionStructuralReq(p) {
    const victim = collisionVisualEntity(this, p.targetId, p.targetGeneration);
    const velocity = victim?.vel ?? p.targetVelocity ?? p.presentation?.targetVelocity;
    const normal = p.normal ?? p.presentation?.normal;
    const exactReceipt = p.targetGeneration != null || p.otherGeneration != null;
    const axisAngle = exactReceipt
      ? (Math.hypot(normal?.x, normal?.z) > 1e-8 ? this._collisionContactAxis({ normal }) : 0)
      : this._collisionContactAxis(p);
    const req = _arcadeStructuralBurstReq;
    req.x = p.pos.x;
    req.z = p.pos.z;
    req.y = NaN;
    req.classId = 'ordinary';
    req.radius = Math.max(2, Number(victim?.radius ?? p.targetRadius) || 6);
    // SFQ-B183 — a signed throw rides the burst's directional channel (hasDir = 1); the unsigned
    // axis keeps the unoriented read, exactly as before.
    const reqThrow = collisionThrowRead(p);
    if (reqThrow.signed) {
      req.dirX = reqThrow.x;
      req.dirZ = reqThrow.z;
      req.hasDir = 1;
    } else {
      req.dirX = Math.cos(axisAngle);
      req.dirZ = Math.sin(axisAngle);
      req.hasDir = 0;
    }
    req.velX = Number.isFinite(velocity?.x) ? velocity.x : 0;
    req.velY = Number.isFinite(velocity?.y) ? velocity.y : 0;
    req.velZ = Number.isFinite(velocity?.z) ? velocity.z : 0;
    req.victimId = p.targetId;
    req.axisAngle = axisAngle;
    req.magnitude = collisionImpactMagnitude(p);
    req.dv = collisionDisplayDeltaV(p);
    req.terrain = p.surface === 'terrain' ? 1 : 0;
    return req;
  },

  _onCollisionConsequence(p) {
    if (!this._scene || !p || !p.pos) return false;
    const realControl = p.control === 'stagger' || p.control === 'tumble';
    const realDamage = Math.max(0, Number(p.impactDamage) || 0) > 0;
    if (!realControl && !realDamage) return false;
    this._rememberMediumCollision(p);
    if (this._emitCombatContact('consequence', p)) {
      // The seat drew. The class and the scar still have to land on the hull the player sees.
      const seatAngle = this._collisionContactAxis(p);
      const seatNx = Math.cos(seatAngle);
      const seatNz = Math.sin(seatAngle);
      const seatDp = Number(p && p.exchangedMomentum)
        || Number(p && p.dp)
        || Math.abs(Number(p && p.impulse))
        || 0;
      const seatSeverity = Math.max(0.06, Math.min(0.95, 0.06 + seatDp / 14000));
      this._noteHullScarFromContact(p, -seatNz, seatNx, seatSeverity);
      // No impact-beats composition at the seat. The collision receipt's structural answer is the
      // ONE family burst below — arcs and shards on a tumble, nothing on a stagger (the arbiter's
      // verdict; a stag composing a graze sheet here leaked blades the family does not own). And
      // every consequence-bearing contact carries a physics:impact sibling whose low-contact rung
      // already owns the graze/slam/breakup matter ladder, so a seat compose double-spawned the
      // pools for real contacts. Matter seat, scar, light and throw spray still draw.
      // SFQ-B183 — a signed throw names which way the contact THREW the hull: this additive fan
      // draws only the thrown side at the receipt contact point, so the shove's displacement has
      // a visible cause before the drift begins. Unsigned receipts draw nothing — no direction,
      // no fan.
      const seatThrow = collisionThrowRead(p);
      if (seatThrow.signed) this._spawnCollisionThrowSpray(p, seatThrow);
      // Keep receipt admission/audio and the separate physical debris event. Geometry
      // now maps body extent and closing speed, never dimensionless camera trauma.
      if (p.control === 'tumble') {
        // A tumble still requests its structural shear on top of the contact seat — the
        // collision family owns opposed arcs and shards (no blades), same as the bank rung
        // that draws contact matter AND its burst. The request fields must be filled here:
        // _arcadeStructuralBurstReq is module-level scratch that otherwise carries whatever
        // the previous burst caller left behind.
        this._fillCollisionStructuralReq(p);
        this._admitAndSpawnArcadeStructural('combat:collisionConsequence', p);
      }
      const light = collisionImpactLight(p);
      const collisionAdmission = this._collisionAdmission(p, seatSeverity);
      this._eventLight(p.pos, 'collision', {
        severity: p.surface === 'terrain' ? 'terrain' : undefined,
        peak: light.intensity,
        distance: light.range,
        ...(isPlayerFacingVfxAdmission(collisionAdmission)
          ? { priority: collisionAdmission.admissionPriority } : null),
      });
      return true;
    }
    const pos = p.pos;
    const acc = resolveVfxAccessibilityProfile(this.state && this.state.settings);
    const reduced = acc.flashOpacityScale < 1;
    // §22 B5: the slam's size reads the pre-solve closing speed, not the solver-capped share —
    // a 150 WU/s ram must not draw a 40 WU/s nudge's flash.
    const dv = collisionDisplayDeltaV(p);
    const hard = p.control === 'tumble';
    const magnitude = collisionImpactMagnitude(p);
    const authoredScale = magnitude;
    const scale = magnitude * acc.flashSizeScale;
    const op = acc.flashOpacityScale;
    const axisAngle = this._collisionContactAxis(p);
    const axisX = Math.cos(axisAngle), axisZ = Math.sin(axisAngle);
    const tx = -axisZ, tz = axisX;
    const terrain = p.surface === 'terrain';
    // SFQ-B183 — the axis stays the presentation spine. Without a signed throw, the opposed bars
    // and tangent fans present the receipted contact axis without pretending either normal half
    // is outward. With one, the fan collapses to the thrown side: the spray names the direction
    // the hull was actually thrown, and nothing is drawn on the unthrown half.
    const fallbackThrow = collisionThrowRead(p);
    const sides = fallbackThrow.signed
      ? [Math.sign(Math.cos(fallbackThrow.angle) * axisX + Math.sin(fallbackThrow.angle) * axisZ) || 1]
      : [-1, 1];
    const puffsPerSide = reduced ? 1 : (hard ? 3 : 2);
    for (const side of sides) {
      this._spawnSprite(SPR_FLASH,
        pos.x + axisX * side * 0.08 * authoredScale, 0,
        pos.z + axisZ * side * 0.08 * authoredScale,
        0.10, 1.1 * authoredScale, 3.4 * authoredScale, 0.9, 0.0,
        terrain ? '#ffe9c4' : '#dfefff', axisX * side * 6, axisZ * side * 6,
        2.6, axisAngle);
      for (let k = 0; k < puffsPerSide; k++) {
        const spread = (k - (puffsPerSide - 1) * 0.5) * 0.5;
        const vx = axisX * side * (10 + dv * 0.4) + tx * spread * 14;
        const vz = axisZ * side * (10 + dv * 0.4) + tz * spread * 14;
        this._spawnSprite(SPR_PUFF,
          pos.x + axisX * side * 0.10, 0.05, pos.z + axisZ * side * 0.10,
          0.5 + 0.2 * scale, 1.6 * scale, 4.2 * scale,
          0.42 * op, 0.0, terrain ? '#c9a878' : '#aac4e0', vx, vz,
          1.8, Math.atan2(vz, vx));
      }
      // Reduced settings shorten travel/count/opacity but retain both explicit axis halves.
      this._spawnProjectileTrailStreak(
        pos.x + axisX * side * 0.06, 0.18, pos.z + axisZ * side * 0.06,
        reduced ? 0.24 : (hard ? 0.44 : 0.34),
        (reduced ? 0.07 : 0.10) * scale,
        (reduced ? 1.8 : (hard ? 4.8 : 3.4)) * scale,
        (reduced ? 0.28 : 0.60) * op,
        terrain ? '#f0d0a0' : '#d4e6f5',
        axisX * side * (reduced ? 4 : 10), axisZ * side * (reduced ? 4 : 10),
        axisX * side, axisZ * side,
      );
    }
    // impact_concussion port (VFX NEXT recipe, axis-only branch): the compressed core flash
    // COLLAPSES (size0 > size1) against the expanding compression bars above — the timing split
    // that keeps a heavy slam from reading as one soft blob — and a genuinely slower, dimmer
    // second front pair trails the lead bars (two fronts at different speeds turn "a ring" into
    // "a shock"). Bilateral like every element here: the SG-02 receipt licenses no side. Full
    // motion only — the reduced profile keeps the accepted bilateral bar pair alone, and the
    // SPR_FLASH auto transform applies its opacity/size scaling exactly once, same as the bars.
    if (!reduced) {
      this._spawnSprite(SPR_FLASH,
        pos.x, 0.24, pos.z,
        0.10, 3.4 * authoredScale, 1.1 * authoredScale, 0.92, 0.0,
        '#ffffff', 0, 0, 1, axisAngle);
      for (const side of [-1, 1]) {
        this._spawnSprite(SPR_FLASH,
          pos.x + axisX * side * 0.14 * authoredScale, 0.20,
          pos.z + axisZ * side * 0.14 * authoredScale,
          0.34, 1.2 * authoredScale, 3.8 * authoredScale, 0.34, 0.0,
          terrain ? '#e8c49a' : '#b8cfe8', 0, 0, 3.0, axisAngle);
      }
    }
    if (acc.eventLightPeakScale > 0) {
      const light = collisionImpactLight(p);
      const fallbackAdmission = this._collisionAdmission(p);
      this._eventLight({ x: pos.x, z: pos.z }, 'collision', {
        severity: terrain ? 'terrain' : undefined,
        peak: light.intensity,
        distance: light.range,
        ...(isPlayerFacingVfxAdmission(fallbackAdmission)
          ? { priority: fallbackAdmission.admissionPriority } : null),
      });
    }
    this._fillCollisionStructuralReq(p);
    // A stagger is a control, not a structural hit. The arbiter already refuses it.
    // A tumble uses that one admitted family (opposed arcs and shards, no blades).
    // A second impact sheet here was drawing blades the family does not own.
    let slammed = false;
    if (hard) {
      slammed = this._admitAndSpawnArcadeStructural('combat:collisionConsequence', p);
    }
    if (!slammed && hard && this._leanEffects) {
      const local = this._toLocalXZ(pos.x, pos.z, this._spawnLocalXZ);
      this._spallLeanDebris(
        'collision', local.x, 0.2, local.z,
        axisX, 0.4, axisZ,
        reduced ? 8 : 16,
      );
    }
    return true;
  },

  // SFQ-B183 — the one-sided displacement read, shared by the seat and fallback rungs of
  // _onCollisionConsequence. Streaks and dust leave ALONG the signed throw, anchored at the
  // receipt contact point; reduced motion shortens travel and keeps the counts. Never called
  // for an unsigned receipt — no throw, no fan.
  _spawnCollisionThrowSpray(p, throwRead) {
    if (!this._scene || !p || !p.pos || !throwRead || !throwRead.signed) return false;
    const acc = resolveVfxAccessibilityProfile(this.state && this.state.settings);
    const reduced = acc.flashOpacityScale < 1;
    const pos = p.pos;
    const serial = this._collisionPatternSerial(p);
    const terrain = p.surface === 'terrain';
    const tx = -throwRead.z, tz = throwRead.x;
    const streaks = reduced ? 1 : 2;
    for (let k = 0; k < streaks; k++) {
      const spread = explosionPatternSigned(serial, 'throw', k, 41) * 0.38;
      const angle = throwRead.angle + spread;
      const cx = Math.cos(angle), cz = Math.sin(angle);
      this._spawnProjectileTrailStreak(
        pos.x + cx * 0.08, 0.18, pos.z + cz * 0.08,
        reduced ? 0.26 : 0.4,
        (reduced ? 0.07 : 0.1) * 1.2,
        (reduced ? 2.4 : 4.4) * 1.2,
        (reduced ? 0.3 : 0.58) * acc.flashOpacityScale,
        terrain ? '#f0d0a0' : '#d4e6f5',
        cx * (reduced ? 5 : 11), cz * (reduced ? 5 : 11),
        cx, cz,
      );
    }
    const puffs = reduced ? 1 : 3;
    for (let k = 0; k < puffs; k++) {
      const spread = (k - (puffs - 1) * 0.5) * 0.42;
      const vx = throwRead.x * 12 + tx * spread * 12;
      const vz = throwRead.z * 12 + tz * spread * 12;
      this._spawnSprite(SPR_PUFF,
        pos.x + throwRead.x * 0.12, 0.05, pos.z + throwRead.z * 0.12,
        0.5, 1.4, 3.6,
        0.4 * acc.flashOpacityScale, 0.0, terrain ? '#c9a878' : '#aac4e0', vx, vz,
        1.8, Math.atan2(vz, vx));
    }
    return true;
  },

  // Deterministic paired debris from the receipt. The contact axis is oriented aId→bId now
  // (SFQ-B183), but the aftermath stays deliberately bilateral: chips fly both ways off a
  // compression, and a debris half chosen by pair order would still be causality theater.
  _onCollisionDebris(p) {
    if (!this._scene || !p || !p.pos || !this._consumeMediumCollision(p)) return false;
    const acc = resolveVfxAccessibilityProfile(this.state && this.state.settings);
    const count = Math.max(0, Math.min(18, Math.round(Number(p.count) || 0)));
    if (count <= 0) return false;
    const pos = p.pos;
    const baseAng = this._collisionContactAxis(p);
    const terrain = p.surface === 'terrain';
    this._c0.set(terrain ? '#d8c090' : '#c4d8ec');
    this._c1.set(terrain ? '#6a4a28' : '#33506e');
    const scaledCount = Math.max(1, Math.round(count * (acc.flashOpacityScale < 1 ? 0.5 : 1)));
    const emit = Math.min(18, Math.max(2, Math.ceil(scaledCount / 2) * 2));
    const serial = this._collisionPatternSerial(p);
    for (let pair = 0; pair < emit / 2; pair++) {
      const offset = explosionPatternSigned(serial, 'terrain-spall', pair, 23) * 0.7;
      const speed = 24 + explosionPattern01(serial, 'terrain-spall', pair, 24) * 60;
      const life = 0.3 + explosionPattern01(serial, 'terrain-spall', pair, 25) * 0.35;
      for (let half = 0; half < 2; half++) {
        const angle = baseAng + offset + half * Math.PI;
        this._spawnParticle(pos.x, pos.z, Math.cos(angle) * speed, Math.sin(angle) * speed,
          life, 1.2, 0.0, this._c0, this._c1, 2.2, 0, 0, angle,
          acc.flashOpacityScale < 1 ? 1.8 : 2.8);
      }
    }
    return true;
  },

  // Plating actually leaving a hull (collisionConsequences spawned the physical shards) gets a
  // darker, heavier burst than spall: dense metal chips along the contact axis plus a few short
  // smoking streaks. The tumbling debris bodies carry the persistent read — this sells the shear.
  _onCollisionTearOff(p) {
    if (!this._scene || !p || !p.pos) return false;
    const acc = resolveVfxAccessibilityProfile(this.state && this.state.settings);
    const reduced = acc.flashOpacityScale < 1;
    const momentum = Math.max(0, Number(p.momentum) || 0);
    const heat = Math.min(1, momentum / 22000);
    const baseAng = this._collisionContactAxis({ aId: p.victimId, otherId: null, normal: p.normal });
    const axisX = Math.cos(baseAng), axisZ = Math.sin(baseAng);
    const tx = -axisZ, tz = axisX;
    const serial = this._collisionPatternSerial({ aId: p.victimId, bId: p.victimId, tick: p.tick });
    this._c0.set('#e8ecff');
    this._c1.set('#4a3f2e');
    const chips = reduced ? 3 : 4 + Math.round(heat * 4);
    for (let i = 0; i < chips; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const spread = explosionPatternSigned(serial, 'tearoff', i, 31) * 0.55;
      const speed = (16 + explosionPattern01(serial, 'tearoff', i, 32) * 30) * (0.7 + heat * 0.6);
      const angle = baseAng + side * (0.5 + spread);
      this._spawnParticle(
        p.pos.x, p.pos.z, Math.cos(angle) * speed, Math.sin(angle) * speed,
        0.45 + heat * 0.35, 1.6, 0.0, this._c0, this._c1, 2.8, 0, 0, angle, reduced ? 2.0 : 3.2,
      );
    }
    for (const side of [-1, 1]) {
      this._spawnProjectileTrailStreak(
        p.pos.x + axisX * side * 0.1, 0.2, p.pos.z + axisZ * side * 0.1,
        reduced ? 0.3 : 0.5, 0.09, (reduced ? 2.2 : 4.0) * (0.7 + heat * 0.6),
        (reduced ? 0.3 : 0.55) * acc.flashOpacityScale,
        '#caa06a', axisX * side * 8, axisZ * side * 8, tx * side, tz * side,
      );
    }
    return true;
  },

  ...createDoctrineTellMethods({
    DOCTRINE_TELL_KIND,
    DOCTRINE_TELL_MIN_LIFE,
    DOCTRINE_TELL_POOL,
    DOCTRINE_TELL_PULSE,
    SPR_FLASH,
    SPR_FRESNEL,
    SPR_PUFF,
    SPR_RING,
    random: () => Math.random(),
  }),

  _onMiningTick(p) {
    if (!this._scene) return;
    const beam = this._miningBeam;
    if (beam?.active && p?.sourceEntityId === this.state.playerId && p.targetId === beam.targetId
      && Number.isFinite(p.contactLocal?.x) && Number.isFinite(p.contactLocal?.z)) {
      beam.cutContact = p.contactLocal;
    }
    const pos = this._posFrom(p, null);
    if (!pos) return;
    const col = oreColor(p.oreType);
    // A cutting contact, not a fountain: a brief tangential heat fan supported by solid
    // mineral chips and the existing fracture steam/scar. Matter has its own lit owner below.
    const miner = (p && (p.sourceEntityId || p.droneId || p.entityId) && this._ent(p.sourceEntityId || p.droneId || p.entityId))
      || (this.helpers && this.helpers.player ? this.helpers.player() : this._ent(this.state.playerId));
    const targetId = p.targetId ?? (miner?.id === this.state.playerId ? this._miningBeam?.targetId : null);
    let backA = null;
    if (miner && miner.pos) {
      const dx = miner.pos.x - pos.x, dz = miner.pos.z - pos.z;
      if (dx * dx + dz * dz > 1) backA = Math.atan2(dz, dx);
    }
    this._c0.set(col); this._c1.set(col);
    const n = Math.max(2, Math.round(5 * (this._burst || 1)));
    for (let k = 0; k < n; k++) {
      // Ejection off the work face toward the miner, with two tangential cutting lobes.
      const a = backA != null
        ? backA + (k % 2 ? 0.65 : -0.65) + (Math.random() - 0.5) * 0.3
        : Math.random() * Math.PI * 2;
      const sp = 16 + Math.random() * 18;
      this._spawnParticle(pos.x, pos.z, Math.cos(a) * sp, Math.sin(a) * sp,
        0.16 + Math.random() * 0.12, 0.45, 0.0, this._c0, this._c1, 2.5, 0.2, 0, a, 2.8);
    }
    // Bright contact flash — bigger, punchier
    this._spawnSprite(SPR_FLASH, pos.x, 0, pos.z, 0.18, 2.8, 5.8, 0.85, 0.0, col, 0, 0);
    // Drifting dust / debris cloud
    this._spawnSprite(SPR_PUFF, pos.x, 0, pos.z, 0.55, 2.2, 5.0, 0.55, 0.0, col,
      (Math.random() - 0.5) * 9, (Math.random() - 0.5) * 9);
    // Thermal-fracture steam: as the ore body cracks, superheated vapor vents from the vein
    // faces. Count and size scale with fracture progress — a fresh rock barely hisses while a
    // nearly-spent one visibly strains toward the shatter. Deterministic vein angles, cosmetic
    // velocity jitter.
    const steamTargetId = targetId;
    const steamRock = steamTargetId != null ? this._ent(steamTargetId) : null;
    if (steamRock && steamRock.pos) {
      const rd = steamRock.data || {};
      const fracture = resolveFractureProgress(
        Number.isFinite(rd.oreHP) ? rd.oreHP : steamRock.hull,
        Number.isFinite(rd.oreHPMax) ? rd.oreHPMax : steamRock.hullMax,
      );
      if (fracture > 0.05) {
        const pattern = resolveVeinFracturePattern(steamTargetId, fracture, _veinPatternScratch);
        const rockR = steamRock.radius || 8;
        const nSteam = Math.min(4, 1 + Math.floor(fracture * 3.999));
        for (let k = 0; k < nSteam; k++) {
          const vein = pattern.veins[k % pattern.veins.length];
          if (vein.open <= 0.05) continue;
          const vdx = Math.cos(vein.angle);
          const vdz = Math.sin(vein.angle);
          this._spawnSprite(SPR_PUFF,
            pos.x + vdx * rockR * 0.35, 0.35, pos.z + vdz * rockR * 0.35,
            0.7 + Math.random() * 0.4,
            0.9 + fracture * 1.1, 2.8 + fracture * 2.2,
            0.28 + vein.open * 0.22, 0.0, '#e8f2f8',
            vdx * (5 + fracture * 9) + (Math.random() - 0.5) * 3,
            vdz * (5 + fracture * 9) + (Math.random() - 0.5) * 3);
        }
      }
    }
    // Strong ore-tinted dynamic light at contact — brighter, wider
    this._eventLight({ x: pos.x, z: pos.z }, 'mining', { severity: 'contact', color: col });
    if (this._leanEffects) {
      const local = this._toLocalXZ(pos.x, pos.z, this._spawnLocalXZ);
      const nx = backA != null ? Math.cos(backA) : 0;
      const nz = backA != null ? Math.sin(backA) : 1;
      this._spallLeanDebris('mining', local.x, 0.3, local.z, nx, 0.4, nz, 8, p.oreType);
    }
    // IMPACTS: the worked face. A CUT has no ignition beat anywhere in its sheet -- the heat is the
    // cut, not a fire -- and its two ejecta beats stage so the second is slower and duller than the
    // first, which is what makes the face read as PROGRESSING. The normal points at the tool, which
    // is a real signed direction, so the chips leave toward it and never into the rock. This adds
    // no radial reward flash of any kind.
    if (backA != null) {
      _impactOpts.vx = 0; _impactOpts.vy = 0; _impactOpts.vz = 0;
      _impactOpts.serial = hashVfxId('mine:' + String(targetId));
      _impactOpts.targetId = targetId ?? null;
      _impactOpts.eventClass = 'cut';
      _impactOpts.priority = 0.4;
      _impactOpts.hero = false;
      this._composeImpact(
        pos.x, 0.25, pos.z, Math.cos(backA), 0, Math.sin(backA), true,
        0.1, 'rock', 2.4, _impactOpts,
      );
    }
    // Carve a molten work-face into the rock at a slow cadence. The shared 32-scar ring
    // absorbs combat and mining together, oldest first. Each miner's receipt names its own
    // worked body so drone cuts stay attached to that moving rock.
    if (this._weaponPresenter && typeof this._weaponPresenter.stampMiningScar === 'function') {
      const simTime = this.state && Number.isFinite(worldNowFor(this.state)) ? worldNowFor(this.state) : null;
      const now = simTime != null ? simTime : (this._t || 0);
      if (!Number.isFinite(this._miningScarAt)) this._miningScarAt = -10;
      if (now - this._miningScarAt >= 0.6) {
        this._miningScarAt = now;
        const scarLocal = this._toLocalXZ(pos.x, pos.z, this._spawnLocalXZ);
        const nx = backA != null ? Math.cos(backA + Math.PI) : 0;
        const nz = backA != null ? Math.sin(backA + Math.PI) : 1;
        // IMPACTS: a mined face is chipped rock, not molten metal. The scar pool now takes a mark
        // kind; `gouge` gives a dark rim around a fresh pale face with radial cracks, and the
        // fracture channel grows the crack count as the body is worked down.
        // The presenter forwards these material/progress values to HullScorchPool so the scar's
        // surface and crack pattern follow the worked rock rather than defaulting to a hull scorch.
        const scarRock = targetId != null ? this._ent(targetId) : null;
        const scarData = (scarRock && scarRock.data) || {};
        const scarFracture = scarRock
          ? resolveFractureProgress(
            Number.isFinite(scarData.oreHP) ? scarData.oreHP : scarRock.hull,
            Number.isFinite(scarData.oreHPMax) ? scarData.oreHPMax : scarRock.hullMax,
          )
          : 0;
        this._weaponPresenter.stampMiningScar(
          targetId, scarLocal.x, 0.3, scarLocal.z, nx, 0.4, nz, 1.7, 1.0,
          markKindForMaterial('rock'),
          scarFracture,
        );
      }
    }
  },

  _onMiningYield(p) {
    if (!this._scene) return;
    const pos = this._posFrom(p, null);
    if (!pos) return;
    const col = oreColor(p.commodityId);
    const qty = p.qty || 1;
    // The calved mineral carries the reward. One fracture flare and dust body accompany
    // the lit chips; no second white-to-ore firework or decorative expanding ring.
    this._spawnSprite(SPR_FLASH, pos.x, 0, pos.z, 0.35, 3.4, 7.0, 0.95, 0.0, col, 0, 0);
    this._spawnSprite(SPR_PUFF, pos.x, 0, pos.z, 0.6, 3.0, 7.0, 0.45, 0.0, col, 0, 0);
    if (this._gas) {
      const rock = this._miningBeam ? this._ent(this._miningBeam.targetId) : null;
      const rockPos = rock && rock.pos ? rock.pos : null;
      const rockR = Math.max(3, (rock && rock.radius) || 8);
      this._gas.emitFractureDust({
        x: pos.x,
        y: 0.3,
        z: pos.z,
        heading: rockPos ? Math.atan2(pos.z - rockPos.z, pos.x - rockPos.x) : 0,
        severity: Math.min(1, 0.32 + qty * 0.07),
        scale: rockR * 0.95,
        seed: (((qty * 2654435761) >>> 16) & 0xffff) / 0xffff,
        occluderX: rockPos ? rockPos.x : pos.x,
        occluderY: 0,
        occluderZ: rockPos ? rockPos.z : pos.z,
        occluderRadius: rockR * 0.9,
      });
    }
    this._eventLight({ x: pos.x, z: pos.z }, 'mining', { severity: 'yield', color: col });
    if (this._leanEffects) {
      const local = this._toLocalXZ(pos.x, pos.z, this._spawnLocalXZ);
      this._spallLeanDebris('mining', local.x, 0.3, local.z, 0, 1, 0, Math.min(12, 4 + qty), p.commodityId);
    }
  },

  // Yield shatter — the rock gives way: solid basalt fragments, fracture dust, and
  // a low thump cue pair. Fires on final depletion (asteroid:destroyed, position in payload) and
  // on every calved chunk (asteroid:chunked — position comes from the fresh chunk entity).
  _onAsteroidShatter(p, chunked) {
    if (!this._scene || !p) return;
    let pos = p.pos || null;
    if (!pos && p.chunkId != null) {
      const chunk = this._ent(p.chunkId);
      if (chunk && chunk.pos) pos = chunk.pos;
    }
    if (!pos) return;
    const source = this._ent(p.chunkId ?? p.id);
    const crystal = (p.material || source?.data?.material) === 'crystal';
    // inf-sac-death-voice: a Hive spawn sac is the room's win lever — its death takes the
    // tide with it — yet it died an anonymous rock's death: the same grey cleavage and the
    // default-ore flash as every barren stone. hiveSacRead re-voices the break in the
    // Hive's own acid green; the fracture stays physical (a sac is meat on rock).
    const sacVoice = isHiveSacBody(source) ? HIVE_SAC_VOICE : null;
    const materialId = crystal ? 'ice' : 'rock';
    const col = sacVoice ? sacVoice.lightColor
      : (crystal ? '#d8f6ff' : oreColor(p.commodityId || p.typeId));
    // IMPACTS: brittle failure. A rock does not explode -- it opens conchoidal cleavage planes in
    // sequence, cold, with the dust lagging behind them. No ignition, no reward firework.
    _impactOpts.vx = 0; _impactOpts.vy = 0; _impactOpts.vz = 0;
    _impactOpts.serial = hashVfxId('shatter:' + String(p.chunkId ?? p.id ?? p.commodityId));
    _impactOpts.targetId = p.chunkId ?? p.id ?? null;
    _impactOpts.eventClass = chunked ? 'fracture' : undefined;
    _impactOpts.priority = chunked ? 0.5 : 0.66;
    _impactOpts.hero = false;
    const fractured = this._composeImpact(
      pos.x, 0.3, pos.z, 0, 0, 1, false,
      chunked ? 0.34 : 0.62, materialId, Math.max(3, Number(p.radius) || source?.radius || (chunked ? 4 : 9)), _impactOpts,
    );
    if (!fractured && this._leanEffects) {
      const local = this._toLocalXZ(pos.x, pos.z, this._spawnLocalXZ);
      this._spallLeanDebris(
        'collision', local.x, 0.3, local.z, 0, 1, 0, chunked ? 6 : 10, crystal ? 'ice' : p.commodityId || p.typeId,
      );
    }
    this._spawnSprite(SPR_FLASH, pos.x, 0.4, pos.z, 0.3, 3.0, 8.0, 0.8, 0.0, col, 0, 0);
    this._spawnSprite(SPR_PUFF, pos.x, 0.3, pos.z, 0.9, 3.2, 9.0, 0.4, 0.0, crystal ? '#c2dce8' : col,
      (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6);
    if (this._gas) {
      // Granular fracture dust: lumpy, unlit, heavy, and it disperses instead of rising.
      const rock = p.chunkId != null ? this._ent(p.chunkId) : null;
      const rockR = Math.max(3, Number(p.radius) || (rock && rock.radius) || 9);
      const h = ((p.chunkId != null ? (p.chunkId | 0) : 0) * 2246822519) >>> 0;
      const angle = ((h & 0xffff) / 0xffff) * Math.PI * 2;
      this._gas.emitFractureDust({
        x: pos.x,
        y: 0.3,
        z: pos.z,
        heading: angle,
        severity: chunked ? 0.55 : 0.95,
        scale: rockR * (chunked ? 1.25 : 2.0),
        seed: ((h >>> 16) & 0xffff) / 0xffff,
        occluderX: pos.x,
        occluderY: 0,
        occluderZ: pos.z,
        occluderRadius: rockR * 0.7,
      });
    }
    this._eventLight({ x: pos.x, z: pos.z }, 'mining', { severity: 'shatter', color: col });
    // The sac's own two-beat burst layered over the ordinary shatter: the membrane's
    // white-green tear, the acid breath over the corpse, and the lit star that outlives
    // the tear so the read survives the flash. Ordinary rocks never play these.
    if (sacVoice) {
      this._spawnSprite(SPR_FLASH, pos.x, 0.4, pos.z, sacVoice.tear.life, sacVoice.tear.size0,
        sacVoice.tear.size1, sacVoice.tear.op0, 0.0, sacVoice.tear.color,
        (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2);
      this._spawnSprite(SPR_PUFF, pos.x, 0.3, pos.z, sacVoice.vent.life, sacVoice.vent.size0,
        sacVoice.vent.size1, sacVoice.vent.op0, 0.0, sacVoice.vent.color,
        (Math.random() - 0.5) * sacVoice.vent.drift, (Math.random() - 0.5) * sacVoice.vent.drift);
      this._spawnSprite(SPR_FLASH, pos.x, 0.5, pos.z, sacVoice.star.life, sacVoice.star.size0,
        sacVoice.star.size1, sacVoice.star.op0, 0.0, sacVoice.star.color, 0, 0);
    }
    this._emitJuiceCue(
      chunked ? 'presentation.mining.chunk' : 'presentation.mining.shatter',
      { pos },
      chunked ? 0.8 : 1.2,
    );
  },

  // inf-mayday-flare: a survivor pod tearing clear of a killed crew — one white retro
  // flash, a cold vent whiff from the torn mount, and the beacon's first full-power shout
  // (the lamp-red star that keeps burning after the flash dies). survivorEjectRead owns the
  // plan and the gate: only a causal eject plays; a rematerialized player pod re-emits its
  // event on every sector re-entry, and a re-entry is not an ejection. The light rides the
  // director's tell/mayday row so the pool owns admission and the a11y profile owns the peak.
  _onSurvivorPodEjected(p) {
    if (!isSurvivorEjectMoment(p)) return;
    const pod = p.entityId != null ? this._ent(p.entityId) : null;
    const pos = pod && pod.pos;
    if (!this._scene || !pos) return;
    const plan = SURVIVOR_EJECT_FLARE_PLAN;
    this._spawnSprite(SPR_FLASH, pos.x, 0.4, pos.z, plan.flash.life, plan.flash.size0,
      plan.flash.size1, plan.flash.op0, plan.flash.op1, plan.flash.color, 0, 0, 1, null,
      SURVIVOR_EJECT_PRIORITY);
    this._spawnSprite(SPR_PUFF, pos.x, 0.3, pos.z, plan.vent.life, plan.vent.size0,
      plan.vent.size1, plan.vent.op0, plan.vent.op1, plan.vent.color,
      (Math.random() - 0.5) * plan.vent.drift, (Math.random() - 0.5) * plan.vent.drift);
    this._spawnSprite(SPR_FLASH, pos.x, 0.5, pos.z, plan.star.life, plan.star.size0,
      plan.star.size1, plan.star.op0, plan.star.op1, plan.star.color, 0, 0, 1, null,
      SURVIVOR_EJECT_PRIORITY);
    this._eventLight({ x: pos.x, z: pos.z }, 'tell', { severity: 'mayday' });
    this._emitJuiceCue(SURVIVOR_EJECT_CUE_ID, { pos }, 0.9);
  },

  // inf-brood-burst-read: the bomb's death plays where the receipt says it went off.
  // flash is the white-hot core in the family's own hue pushed hot, vent is the
  // family-coloured gas drifting out over the blast's reach, and the star outlives the
  // flash — the shove the whole pack felt. The event light rides the explosion/beat row
  // in the family hue, reach-keyed. No juice cue: swarmJuice already speaks the kill,
  // and cue-count contracts stay frozen.
  _onBroodBurst(p) {
    if (!isBroodBurstMoment(p) || !this._scene) return;
    const pos = p.pos;
    const plan = broodBurstPlan(p.radius, broodBurstHue(p.familyId, p.strain));
    this._spawnSprite(SPR_FLASH, pos.x, 0.4, pos.z, plan.flash.life, plan.flash.size0,
      plan.flash.size1, plan.flash.op0, 0.0, plan.flash.color, 0, 0, 1, null,
      BROOD_BURST_PRIORITY);
    this._spawnSprite(SPR_PUFF, pos.x, 0.3, pos.z, plan.vent.life, plan.vent.size0,
      plan.vent.size1, plan.vent.op0, 0.0, plan.vent.color,
      (Math.random() - 0.5) * plan.vent.drift, (Math.random() - 0.5) * plan.vent.drift,
      1, null, BROOD_BURST_PRIORITY);
    this._spawnSprite(SPR_FLASH, pos.x, 0.5, pos.z, plan.star.life, plan.star.size0,
      plan.star.size1, plan.star.op0, 0.0, plan.star.color, 0, 0, 1, null,
      BROOD_BURST_PRIORITY);
    this._eventLight({ x: pos.x, z: pos.z }, 'explosion',
      { severity: plan.light.severity, color: plan.vent.color, distance: plan.light.distance });
  },

  // S6: the plain brood death — a wink, not an explosion. One flash + one cooling puff per
  // receipt at the kill centroid, ≤0.25 s, in the family's own acid tones. The bomb family's
  // authored blast keeps _onBroodBurst; this is the dart going out under your fire.
  _onBroodKills(p) {
    if (!p?.pos || !this._scene) return;
    const pos = p.pos;
    const pops = Math.min(3, Math.max(1, Math.trunc(p.count || 0) || Math.trunc(p.removedCount || 0) || 1));
    for (let i = 0; i < pops; i++) {
      this._spawnSprite(SPR_FLASH, pos.x, 0.4, pos.z, 0.2, 0.5, 2.1, 0.75, 0.0, '#c8ff70',
        0, 0, 1, null, BROOD_BURST_PRIORITY);
      this._spawnSprite(SPR_PUFF, pos.x, 0.3, pos.z, 0.24, 0.6, 1.7, 0.42, 0.0, '#3f6b28',
        (Math.random() - 0.5) * 2.5, (Math.random() - 0.5) * 2.5, 1, null, BROOD_BURST_PRIORITY);
    }
  },

  // inf-fence-strike-read: a strike is the CONTACT — the reason a thrown mass tripped the
  // fence — so the beat plays between the mine and the body that hit it, stretched along the
  // throw, in the custody's own hue, keyed to the strike speed. The star outlives the scrape
  // 3:1; the ordinary snap/blast receipts the same tick already carry the explosion side.
  // The body may be dead by the time the bus delivers (it took the blast), so its live
  // position is a courtesy read, not a gate — the receipt's mine position is the truth.
  _onMineStruck(p) {
    if (!isMineStrikeMoment(p) || !this._scene) return;
    const pos = p.pos;
    const body = p.bodyId != null ? this._ent(p.bodyId) : null;
    const contact = (body && body.pos && Number.isFinite(body.pos.x) && Number.isFinite(body.pos.z))
      ? {
        x: pos.x + (body.pos.x - pos.x) * 0.5,
        z: pos.z + (body.pos.z - pos.z) * 0.5,
      }
      : pos;
    const along = (body && body.pos && Number.isFinite(body.pos.x) && Number.isFinite(body.pos.z))
      ? Math.atan2(contact.z - pos.z, contact.x - pos.x)
      : null;
    const hue = mineStrikeHue(p.custody);
    const plan = mineStrikePlan(p.speed, hue, along);
    const vent = mineStrikeColorCss(hue);
    this._spawnSprite(SPR_FLASH, contact.x, 0.4, contact.z, plan.contact.life, plan.contact.size0,
      plan.contact.size1, plan.contact.op0, 0.0, plan.contact.color, 0, 0, 1,
      plan.contact.along, MINE_STRIKE_PRIORITY);
    if (plan.scrape) {
      // Sparks scatter downrange of the throw on a fixed fan (no per-event randomness —
      // the same strike replays the same scrape).
      for (let i = 0; i < MINE_STRIKE_SCATTER_FAN.length; i++) {
        const bearing = along + MINE_STRIKE_SCATTER_FAN[i];
        this._spawnSprite(SPR_PUFF, contact.x, 0.3, contact.z, plan.scrape.life, plan.scrape.size0,
          plan.scrape.size1, plan.scrape.op0, 0.0, vent,
          Math.cos(bearing) * plan.scrape.drift,
          Math.sin(bearing) * plan.scrape.drift,
          1, null, MINE_STRIKE_PRIORITY);
      }
    }
    this._spawnSprite(SPR_FLASH, contact.x, 0.5, contact.z, plan.star.life, plan.star.size0,
      plan.star.size1, plan.star.op0, 0.0, plan.star.color, 0, 0, 1, null, MINE_STRIKE_PRIORITY);
    this._eventLight({ x: contact.x, z: contact.z }, 'impact',
      { color: vent, peak: plan.light.peak, distance: plan.light.distance });
  },

  // inf-fence-strike-read: the field-turned mine claims the pilot's side — one quiet claim
  // beat in the armed/claim cyan on the mine itself. Nothing exploded yet; this is the
  // allegiance flip the band line names, on the glass.
  _onMineTurned(p) {
    if (!isMineTurnMoment(p) || !this._scene) return;
    const pos = p.pos;
    const plan = mineTurnPlan();
    this._spawnSprite(SPR_FLASH, pos.x, 0.5, pos.z, plan.claim.life, plan.claim.size0,
      plan.claim.size1, plan.claim.op0, 0.0, plan.claim.color, 0, 0, 1, null, MINE_STRIKE_PRIORITY);
    this._eventLight({ x: pos.x, z: pos.z }, 'impact',
      { color: plan.claim.color, peak: plan.light.peak, distance: plan.light.distance });
  },

  // inf-wreck-resolve-read: the first pulse that resolves a derelict lands at the hull.
  // The landing beat is the pulse arriving (ring out from the contact, white-hot core); the
  // marker lamp is the ANSWER — the resolved wreck stays quietly lit for the scanner's ping
  // window, so the hull you identified stays findable in a field of anonymous hulks. The
  // lamp is the utility: reduced motion keeps it steady and only halves the landing beat.
  _onWreckResolved(p) {
    if (!isWreckResolveMoment(p) || !this._scene) return;
    const pos = p.pos;
    const reduced = this._isReduced();
    const plan = wreckResolvePlan(WRECK_PING_WINDOW_S, reduced);
    // The scanner ping is a deck-centred expanding wave — the one ring in the game that was
    // never attached to a ship, so it moves onto the pool's floor-lying shockfront whole.
    if (this._leanEffects) {
      const local = this._toLocalXZ(pos.x, pos.z, this._spawnLocalXZ);
      this._leanEffects.spawnShockfront(local.x, 0.4, local.z, plan.landing.ring.life,
        plan.landing.ring.size0, plan.landing.ring.size1,
        MARKER_RGB[0] * 1.2, MARKER_RGB[1] * 1.2, MARKER_RGB[2] * 1.2, plan.landing.ring.op0,
        MARKER_RGB[0] * 0.3, MARKER_RGB[1] * 0.3, MARKER_RGB[2] * 0.3, 0,
        (pos.x * 0.613 + pos.z * 0.377) % 1);
    }
    this._spawnSprite(SPR_FLASH, pos.x, 0.5, pos.z, plan.landing.core.life, plan.landing.core.size0,
      plan.landing.core.size1, plan.landing.core.op0, 0.0, plan.landing.core.color,
      0, 0, 1, null, WRECK_RESOLVE_PRIORITY);
    // The marker lamp outlives the beat many times over — one quiet soft body per resolved
    // wreck. It rides the puff family, never a flash: the S8 law caps every flash at 0.2 s,
    // and a lamp is not a flash. All sprites retire on sector change, so the lamp can never
    // haunt the next sector.
    this._spawnSprite(SPR_PUFF, pos.x, 0.6, pos.z, plan.marker.life, plan.marker.size0,
      plan.marker.size1, plan.marker.op0, 0.0, plan.marker.color,
      0, 0, 1, null, WRECK_RESOLVE_PRIORITY);
    this._eventLight({ x: pos.x, z: pos.z }, plan.light.kind,
      { color: plan.marker.color, peak: plan.light.peak, distance: plan.light.distance });
  },

  // inf-crush-read: the crumple law's verdict plays at the anvil. The victim's own hit flash
  // is the ordinary combat:damage beat; THIS is the crush — a flat steel pop along the closing
  // bearing, sparks scattering off the contact, and (only when the receipt's target already
  // died of it) the kill star, because a crush that empties a hull is the room's signature
  // death. routeDamage precedes the emit, so a dead target IS the crush kill. The victim's
  // entity survives as a record even when dead — its position is the receipt's truth.
  _onCrushed(p) {
    if (!isCrushMoment(p) || !this._scene) return;
    const victim = p.entityId != null ? this._ent(p.entityId) : null;
    const pos = victim && victim.pos && Number.isFinite(victim.pos.x) && Number.isFinite(victim.pos.z)
      ? victim.pos
      : null;
    if (!pos) return;
    const killed = victim.alive === false;
    const vx = Number.isFinite(victim.vel?.x) ? victim.vel.x : 0;
    const vz = Number.isFinite(victim.vel?.z) ? victim.vel.z : 0;
    const moving = Math.hypot(vx, vz) > 1;
    const along = moving ? Math.atan2(vz, vx) : null;
    const reduced = this._isReduced();
    const plan = crushPlan(p.speed, p.damage, killed, along, reduced);
    const steel = crushColorCss(crushHue());
    // A bearing flattens the pop along the closing axis; without one it stays round rather
    // than lying about a direction it does not know.
    this._spawnSprite(SPR_FLASH, pos.x, 0.4, pos.z, plan.pop.life, plan.pop.size0,
      plan.pop.size1, plan.pop.op0, 0.0, plan.pop.color, 0, 0,
      along == null ? 1 : 2.2, plan.pop.along, CRUSH_PRIORITY);
    if (plan.sparks) {
      for (let i = 0; i < CRUSH_SPARK_FAN.length; i++) {
        const bearing = along + CRUSH_SPARK_FAN[i];
        this._spawnSprite(SPR_PUFF, pos.x, 0.3, pos.z, plan.sparks.life, plan.sparks.size0,
          plan.sparks.size1, plan.sparks.op0, 0.0, steel,
          Math.cos(bearing) * plan.sparks.drift,
          Math.sin(bearing) * plan.sparks.drift,
          1, null, CRUSH_PRIORITY);
      }
    }
    if (plan.kill) {
      this._spawnSprite(SPR_FLASH, pos.x, 0.5, pos.z, plan.kill.life, plan.kill.size0,
        plan.kill.size1, plan.kill.op0, 0.0, plan.kill.color, 0, 0, 1, null, CRUSH_PRIORITY);
    }
    this._eventLight({ x: pos.x, z: pos.z }, plan.light.kind,
      { severity: killed ? 'crush' : null, color: steel, peak: plan.light.peak, distance: plan.light.distance });
  },

  // inf-ghost-resolve-read: the pulse that hardens a ghost contact into a real ship plays at
  // the hull — a white-hot snap, a holo wisp settling, a cue light. The payloads carry only
  // ids, so the contact's own record owns the position; without one the read honestly skips.
  _onGhostResolved(p) {
    if (!isGhostRevealMoment(p) || !this._scene) return;
    const contact = p.entityId != null ? this._ent(p.entityId) : null;
    const pos = contact && contact.pos && Number.isFinite(contact.pos.x) && Number.isFinite(contact.pos.z)
      ? contact.pos
      : null;
    if (!pos) return;
    const plan = ghostResolvePlan(this._isReduced());
    const holo = ghostColorCss(ghostHues().holo);
    this._spawnSprite(SPR_FLASH, pos.x, 0.5, pos.z, plan.snap.life, plan.snap.size0,
      plan.snap.size1, plan.snap.op0, 0.0, plan.snap.color, 0, 0, 1, null, GHOST_RESOLVE_PRIORITY);
    this._spawnSprite(SPR_PUFF, pos.x, 0.4, pos.z, plan.settle.life, plan.settle.size0,
      plan.settle.size1, plan.settle.op0, 0.0, holo, plan.settle.drift, -plan.settle.drift,
      1, null, GHOST_RESOLVE_PRIORITY);
    this._eventLight({ x: pos.x, z: pos.z }, plan.light.kind,
      { color: holo, peak: plan.light.peak, distance: plan.light.distance });
  },

  // inf-ghost-resolve-read: the contact that held escape range dissolves at its last known
  // position — the melt, dimmer than the snap in every channel. An escaped ghost is already
  // dead; the receipt's stamped position (fix-ghost-escape-pos) or the record's last position
  // is the truth, and a record nobody ever placed gets no lie.
  _onGhostEscaped(p) {
    if (!isGhostEscapeMoment(p) || !this._scene) return;
    const contact = p.entityId != null ? this._ent(p.entityId) : null;
    const pos = ghostEscapePosition(p, contact);
    if (!pos) return;
    const plan = ghostEscapePlan(this._isReduced());
    const melt = ghostColorCss(ghostHues().melt);
    for (let i = 0; i < GHOST_MELT_FAN.length; i++) {
      const bearing = GHOST_MELT_FAN[i];
      this._spawnSprite(SPR_PUFF, pos.x, 0.4, pos.z, plan.dissolve.life, plan.dissolve.size0,
        plan.dissolve.size1, plan.dissolve.op0, 0.0, melt,
        Math.cos(bearing) * plan.dissolve.drift,
        Math.sin(bearing) * plan.dissolve.drift,
        1, null, GHOST_RESOLVE_PRIORITY);
    }
    this._eventLight({ x: pos.x, z: pos.z }, plan.light.kind,
      { color: melt, peak: plan.light.peak, distance: plan.light.distance });
  },

  _onEnvironmentDetonated(p) {
    if (!p?.pos || !Number.isFinite(p.pos.x) || !Number.isFinite(p.pos.z)) return false;
    // This receipt means volatile material actually reacted. Its legacy bomb:exploded
    // alias has no render subscriber; route once into the existing staged fuel rupture.
    // Fuel scrolls and cooling gas replace reactor tongues/hull plates for these bodies.
    return this._queueExplosion({ ...p, materialId: 'fuel', type: 'volatile', cause: 'explosive' },
      'ordinary', Math.max(5, Math.min(48, Number(p.radius) || 9)), 'explosive');
  },

  // Salvage plate release is owned by the normalized ActionVfx receipt. Keep this legacy adapter
  // only as the semantic cue bridge, with the real plate position as its anchor.
  _onSalvageCutComplete(p) {
    if (!p) return;
    const plate = p.payloadId != null ? this._ent(p.payloadId) : null;
    const target = p.targetId != null ? this._ent(p.targetId) : null;
    const pos = (plate && plate.pos) || (target && target.pos) || p.pos;
    if (!pos) return;
    this._emitJuiceCue('presentation.salvage.plate_release', { pos }, 1);
  },

  // Salvage completion audio remains a receipt-local cue. The native ActionVfx consumer owns the
  // visual collapse, so this legacy route must not add a second flash, dust body, or shard burst.
  _onSalvageCompleted(p) {
    if (!this._scene || !p) return;
    const pos = this._posFrom(p, p.wreckId != null ? p.wreckId : null);
    if (!pos) return;
    this.bus.emit('audio:cue', {
      id: 'sfx_salvage_plate',
      position: { x: pos.x, z: pos.z },
      gain: 0.7,
    });
  },

  _onWeaponVent(payload) {
    if (!this._scene || !payload || payload.phase !== 'start') return;
    const owner = this._ent(payload.ownerId);
    if (!owner || !owner.pos) return;
    // Lateral sheets when the overflow ribbon pool is live. Puffs stay only if that
    // pool was never built — a missing helper, not a second art language on top.
    if (!this._admitOverflowVent(owner)) {
      const heading = Number.isFinite(owner.rot) ? owner.rot : 0;
      for (const sgn of [1, -1]) {
        const jetAngle = heading + sgn * (Math.PI / 2);
        const jvx = Math.cos(jetAngle) * 32;
        const jvz = Math.sin(jetAngle) * 32;
        for (let k = 0; k < 4; k++) {
          this._spawnSprite(SPR_PUFF, owner.pos.x, 0.2, owner.pos.z,
            0.55 + Math.random() * 0.2, 1.2, 3.5, 0.45, 0.0,
            '#e2ecf8', jvx + (Math.random() - 0.5) * 8, jvz + (Math.random() - 0.5) * 8,
            2.0, jetAngle);
        }
      }
    }
    if (this._weaponPresenter && this._weaponPresenter.distortion) {
      this._weaponPresenter.distortion.spawn({
        x: owner.pos.x,
        y: 0.3,
        z: owner.pos.z,
        radius: (owner.radius || 5) * 2.2,
        strength: 0.6,
        life: 1.8,
      });
    }
  },

  /**
   * Production family plume owns the player always, plus NPCs sticky-bound from the
   * last fleet endFrame (trails run before energy in the frame; sticky avoids dual draw).
   */
  _usesProductionThruster(e) {
    if (isCeresWorkfleetPropulsion(e)) return true;
    if (!e || e.type !== 'ship') return false;
    if (e.id === this.state.playerId) return true;
    const owned = this._productionOwnedIds;
    const n = this._productionOwnedCount | 0;
    if (!owned || !n) return false;
    const id = e.id;
    for (let i = 0; i < n; i++) {
      if (owned[i] === id) return true;
    }
    return false;
  },

  /** @deprecated use _engineProfileIdFor — kept as alias for older call sites. */
  _productionEngineProfileIdFor(e) {
    return this._engineProfileIdFor(e);
  },

  _onThrust(p) {
    // Authoritative trail is the per-frame velocity-driven emitter in update(); this handler simply
    // gives an extra burst when an explicit ship:thrust event arrives (most ships drive it per-frame).
    const id = p && (p.id != null ? p.id : p.shipId);
    const e = this._ent(id);
    if (!e) return;
    if (this._usesProductionThruster(e)) return;
    const reverse = p && Number.isFinite(p.reverse) ? Math.max(0, Math.min(1, p.reverse)) : 0;
    const nozzles = p && Array.isArray(p.nozzles) ? p.nozzles : EMPTY_TRAIL_SOCKETS;
    if (reverse > 0) {
      for (let i = 0; i < nozzles.length; i++) {
        const n = nozzles[i];
        if (n && (n.role === 'reverse-left' || n.role === 'reverse-right')) {
          this._emitReverseNozzleTrail(e, n.role, reverse * Math.max(0.25, Math.min(1, Number.isFinite(n.strength) ? n.strength : 1)));
        }
      }
    }
    const explicit = p && Number.isFinite(p.throttle) ? p.throttle : null;
    const drive = explicit != null ? explicit : (this._engineDriveFor(e).drive || 1);
    if (drive > 0.03) this._emitEngineTrail(e, drive, 1 / 60);
  },

  _emitReverseNozzleTrail(e, role, strength) {
    if (!this._scene || !e || !(strength > 0)) return;
    if (!reverseNeedleEmissionAllowed(this._usesProductionThruster(e))) return;
    // Production reverse is the player bow pair. Everyone else gets one swept sheet
    // per bow, or silence when the pool cannot admit them. No flash, no needle.
    this._admitOverflowReverseJet(e, role, strength);
  },

  _onBoost(p, on) {
    const presented = presentShipBoost(this, p, on, SHIP_MANEUVER_VFX_HELPERS);
    // G18-03 — the boost ignition ring. `presentShipBoost` returns early for production-thruster
    // ships, so the player (who rides that path) lit the boost with no ring at all. One expanding
    // ring behind the ship — 0.35 s, fading out — reused from the same SPR_RING pool the death
    // shockwave rides. Player-scoped: NPC boost signatures stay as authored on both paths.
    if (!on || !this._scene || !p || p.shipId !== this.state.playerId) return presented;
    const entity = this._ent(p.shipId);
    if (!entity || !this._usesProductionThruster(entity)) return presented;
    const cf = Math.cos(entity.rot || 0);
    const sf = Math.sin(entity.rot || 0);
    const socket = this._trailSocketWorldPose(entity);
    const exhaustX = socket ? socket.forwardX : -cf;
    const exhaustZ = socket ? socket.forwardZ : -sf;
    const bx = (socket ? socket.x : entity.pos.x - cf * (entity.radius + 2))
      + exhaustX * BOOST_BURST_NOZZLE_CLEARANCE;
    const bz = (socket ? socket.z : entity.pos.z - sf * (entity.radius + 2))
      + exhaustZ * BOOST_BURST_NOZZLE_CLEARANCE;
    const reduced = this._isReduced();
    // Aft-directed ignition flare along the exhaust axis instead of a boost ring (owner 2026-11-23).
    this._spawnSprite(SPR_FLASH, bx, 0, bz, 0.22, 2.4, 12,
      reduced ? 0.28 : 0.55, 0.0, this._engineColor(entity),
      exhaustX * 12, exhaustZ * 12, 2.6, Math.atan2(exhaustZ, exhaustX));
    return presented;
  },

  _onDash(p) {
    return presentShipDash(this, p, SHIP_MANEUVER_VFX_HELPERS);
  },

  // Successful pickup receipts are consumed by the native ActionVfx route. Keeping this adapter
  // as a no-op prevents a second legacy flash/trail from stacking over the receipt composition.
  _onPickup(p) {
    // Native ActionVfx handles successful pickup receipts.
  },

  _onShipRcsPulse(p) {
    return presentShipRcsPulse(this, p, SHIP_MANEUVER_VFX_HELPERS);
  },

  // TUMBLE-ANIM-1 phase 1 ("in") entry jolt: HIT-FEEL-1 warm metallic hull flash, directional
  // hit sparks from the struck flank, and a failing-thruster sputter puff at the aft drive.
  _onCombatTumbled(p) {
    if (!this._scene || !p || p.victimId == null) return;
    if (this.state && p.victimId === this.state.playerId) return;
    const now = Number(this.state && worldNowFor(this.state)) || 0;
    if (this.state && this.state.render) {
      const evMap = this.state.render.tumbleEvents || (this.state.render.tumbleEvents = new Map());
      const startedAt = Number.isFinite(p.startedAt) ? p.startedAt : now;
      const until = Number.isFinite(p.until) ? p.until : (startedAt + Math.max(0.2, Number(p.durationS) || 1.2));
      evMap.set(p.victimId, {
        mode: 'tumbling',
        cause: typeof p.cause === 'string' ? p.cause : null,
        attackerId: p.attackerId == null ? null : p.attackerId,
        startedAt,
        until,
        spin: Number.isFinite(p.spin) ? p.spin : 0,
        flipSpin: Number.isFinite(p.flipSpin) ? p.flipSpin : (Number.isFinite(p.spin) ? p.spin : 0),
        leverArm: Number.isFinite(p.leverArm) ? p.leverArm : null,
        inDurationS: Number.isFinite(p.inDurationS) ? p.inDurationS : 0.133,
        dirX: Number.isFinite(p.dirX) ? p.dirX : NaN,
        dirZ: Number.isFinite(p.dirZ) ? p.dirZ : NaN,
        hitSide: p.hitSide === -1 ? -1 : 1,
        phase: 'in',
      });
    }
    const tgt = representativeActorForId(this.state, p.victimId)
      || (this.state && this.state.entities && typeof this.state.entities.get === 'function'
        ? this.state.entities.get(p.victimId)
        : null);
    if (!tgt || !tgt.alive || !tgt.pos) return;
    const r = Math.max(4, Number(tgt.radius) || 10);
    const reduced = this._isReduced();
    const u = Number.isFinite(p.u) ? Math.max(0.14, Math.min(1.5, p.u)) : 0.45;
    // 1. HIT-FEEL-1 hull flash: warm metallic glint (even on collision/throw tumbles).
    if (bodyHitEnabled()) {
      const strength = Math.min(1, 0.55 + u * 0.4);
      const sizeScale = r > 40 ? Math.max(0.25, 40 / r) : 1;
      hullHitFlashBook.noteHit(tgt.id, now, strength * sizeScale);
    }
    // 2. Directional hit spark burst off the struck flank (-dirX, -dirZ).
    let dx = Number(p.dirX);
    let dz = Number(p.dirZ);
    const dlen = Math.hypot(Number.isFinite(dx) ? dx : 0, Number.isFinite(dz) ? dz : 0);
    if (dlen > 1e-4) {
      dx /= dlen;
      dz /= dlen;
    } else {
      dx = Math.cos(Number(tgt.rot) || 0);
      dz = Math.sin(Number(tgt.rot) || 0);
    }
    const strikeX = tgt.pos.x - dx * r * 0.55;
    const strikeZ = tgt.pos.z - dz * r * 0.55;
    const baseAngle = Math.atan2(-dz, -dx);
    const tick = (this.state && this.state.tick | 0) || 0;
    const hullScale = Math.max(0.9, Math.min(2.4, r / 12));
    const sparkCount = reduced ? 3 : 6;
    for (let k = 0; k < sparkCount; k++) {
      const spread = seedSigned(tgt.id, tick + k, 211) * 0.95;
      const a = baseAngle + spread;
      const spd = (28 + seed01(tgt.id, tick + k, 223) * 44) * (0.75 + hullScale * 0.25);
      const ax = Math.cos(a);
      const az = Math.sin(a);
      this._spawnProjectileTrailStreak(
        strikeX, 0.28, strikeZ,
        0.18 + seed01(tgt.id, tick + k, 229) * 0.12,
        0.18 * hullScale, (3.4 + u * 1.8) * hullScale,
        reduced ? 0.52 : 0.96,
        k % 2 === 0 ? '#fff6dc' : '#ffbe62',
        ax * spd, az * spd, ax, az,
      );
    }
    // 3. Failing-thruster sputter puff at the aft drive nozzle as the main drive cuts out.
    const rot = Number(tgt.rot) || 0;
    const cf = Math.cos(rot);
    const sf = Math.sin(rot);
    const aftX = tgt.pos.x - cf * r * 0.85;
    const aftZ = tgt.pos.z - sf * r * 0.85;
    const svx = (tgt.vel && Number(tgt.vel.x)) || 0;
    const svz = (tgt.vel && Number(tgt.vel.z)) || 0;
    this._spawnSprite(
      SPR_PUFF, aftX, 0.12, aftZ,
      0.38, r * 0.34, r * 0.95,
      reduced ? 0.34 : 0.62, 0, '#857d76',
      svx * 0.25 - cf * 18, svz * 0.25 - sf * 18,
    );
    this._c0.set('#ffb464');
    this._c1.set('#302a26');
    const coughCount = reduced ? 2 : 4;
    for (let k = 0; k < coughCount; k++) {
      const spread = seedSigned(tgt.id, tick + k, 241) * 0.55;
      const ea = rot + Math.PI + spread;
      const esp = (18 + seed01(tgt.id, tick + k, 251) * 28) * (0.75 + hullScale * 0.25);
      this._spawnParticle(
        aftX, aftZ,
        svx * 0.2 + Math.cos(ea) * esp,
        svz * 0.2 + Math.sin(ea) * esp,
        0.30 + k * 0.05, 1.55 * hullScale, 0.3 * hullScale,
        this._c0, this._c1, 2.2, 0.12, 0.5,
      );
    }
  },

  _onTumbleRecovering(p) {
    if (!p || p.victimId == null || !this.state || !this.state.render) return;
    if (p.victimId === this.state.playerId) return;
    const now = Number(worldNowFor(this.state)) || 0;
    const evMap = this.state.render.tumbleEvents || (this.state.render.tumbleEvents = new Map());
    const startedAt = Number.isFinite(p.startedAt) ? p.startedAt : now;
    const durationS = Math.max(0.1, Number.isFinite(p.recoveryS) ? p.recoveryS : 0.9);
    const until = Number.isFinite(p.recoverUntil) ? p.recoverUntil : (startedAt + durationS);
    evMap.set(p.victimId, {
      mode: 'recover',
      startedAt,
      until,
      durationS,
      pulseCount: Number.isFinite(p.pulseCount) ? Math.max(2, Math.min(3, p.pulseCount | 0)) : 2,
      arrestFrac: Number.isFinite(p.arrestFrac) ? p.arrestFrac : 0.68,
      flipSign: p.flipSign === -1 ? -1 : 1,
      yawSign: p.yawSign === -1 ? -1 : 1,
      initialSpin: Number.isFinite(p.initialSpin) ? p.initialSpin : 0,
    });
    this._tumbleBodyQuietEmpty = false;
  },

  _onTumbleRecovered(p) {
    if (!p || p.victimId == null) return;
    const evMap = this.state && this.state.render && this.state.render.tumbleEvents;
    if (evMap) evMap.delete(p.victimId);
    if (!this._scene || !this.state || p.victimId === this.state.playerId) return;
    const poseEnt = representativeActorForId(this.state, p.victimId) || this._ent(p.victimId);
    if (!poseEnt || !poseEnt.alive || !poseEnt.pos) return;
    // Clear settle confirmation beat: brief stern drive relight + twin cold-gas trim vents so
    // the player reads the exact moment a tumbled ship locks back onto its helm.
    const pos = poseEnt.pos;
    const vel = poseEnt.vel;
    const r = Math.max(4, poseEnt.radius || 8);
    const hullScale = Math.max(0.85, Math.min(2.4, r / 10));
    const rot = Number(poseEnt.rot) || 0;
    const cf = Math.cos(rot);
    const sf = Math.sin(rot);
    const rx = -sf;
    const rz = cf;
    const reduced = this._isReduced();
    const vx = (vel && Number.isFinite(vel.x)) ? vel.x : 0;
    const vz = (vel && Number.isFinite(vel.z)) ? vel.z : 0;
    const sternX = pos.x - cf * r * 0.82;
    const sternZ = pos.z - sf * r * 0.82;
    this._spawnSprite(
      SPR_FLASH, sternX, 0.55, sternZ,
      0.13, 2.2 * hullScale, 5.2 * hullScale,
      reduced ? 0.44 : 0.84, 0, '#d8f4ff',
      vx * 0.35 - cf * 14, vz * 0.35 - sf * 14, 1.8, rot + Math.PI,
    );
    const jetLen = (reduced ? 6.0 : 10.5) * hullScale;
    const jetW = (reduced ? 0.42 : 0.68) * hullScale;
    this._spawnProjectileTrailStreak(
      sternX - cf * jetLen * 0.45, 0.42, sternZ - sf * jetLen * 0.45,
      0.16, jetW, jetLen,
      reduced ? 0.45 : 0.88, '#9be8ff',
      vx * 0.35 - cf * 44, vz * 0.35 - sf * 44,
      -cf, -sf, 0.82,
    );
    if (!reduced) {
      this._c0.set('#e8f7ff'); this._c1.set('#3b6078');
      for (let side = -1; side <= 1; side += 2) {
        this._spawnParticle(
          pos.x + cf * r * 0.42 + rx * side * r * 0.42,
          pos.z + sf * r * 0.42 + rz * side * r * 0.42,
          vx * 0.4 + rx * side * 20, vz * 0.4 + rz * side * 20,
          0.22, 1.5 * hullScale, 0.35 * hullScale,
          this._c0, this._c1, 2.6, 0.5, 0.4,
        );
      }
    }
  },

  _onShipDeathPop(p) {
    if (!this._scene || !p) return;
    if (!Number.isFinite(p.x) || !Number.isFinite(p.z)) return;
    const r = Math.max(2, Number(p.radius) || 6);
    const reduced = this._isReduced();
    const burst = this._burst || 1;
    const scale = Math.max(0.5, Math.min(1.6, r / 9)) * (reduced ? 0.75 : 1);
    // Armor-seam breach: white-hot crack slit, orange combustion tongue, ember cone.
    const seam = Number.isFinite(p.seam) ? p.seam : Math.random() * Math.PI * 2;
    this._spawnSprite(SPR_FLASH, p.x, 0.24, p.z, 0.12, 2.6 * scale, 1.0 * scale,
      reduced ? 0.7 : 0.95, 0, '#ffffff', 0, 0, 3.0, seam);
    this._spawnSprite(SPR_COMBUSTION, p.x, 0.2, p.z, 0.34, 1.1 * scale, 3.4 * scale,
      reduced ? 0.5 : 0.72, 0, '#ff7a2e',
      Math.cos(seam) * 5, Math.sin(seam) * 5, 2.1, seam);
    this._c0.set('#ffd9a0'); this._c1.set('#5a1c08');
    const count = Math.max(3, Math.round(6 * burst * (reduced ? 0.5 : 1)));
    for (let k = 0; k < count; k++) {
      const a = seam + (Math.random() - 0.5) * 1.6;
      const sp = 14 + Math.random() * 30;
      this._spawnParticle(p.x, p.z, Math.cos(a) * sp, Math.sin(a) * sp,
        0.4 + Math.random() * 0.3, 1.3, 0.1, this._c0, this._c1, 1.8, 0.15, 0);
    }
    this._eventLight({ x: p.x, z: p.z }, 'explosion', { severity: 'breach', sizeMul: scale });
  },

  _onShipDeathFlash(p) {
    if (!this._scene || !p) return;
    if (!Number.isFinite(p.x) || !Number.isFinite(p.z)) return;
    const r = Math.max(2, Number(p.radius) || 6);
    const reduced = this._isReduced();
    const burst = this._burst || 1;
    const scale = Math.max(0.6, Math.min(2.0, r / 8)) * (reduced ? 0.7 : 1);
    // Core detonation: collapsing white punch, hot debris fan, light (no shock ring).
    this._spawnSprite(SPR_FLASH, p.x, 0.3, p.z, 0.14, 3.2 * scale, 0.9 * scale,
      reduced ? 0.75 : 1.0, 0, '#ffffff', 0, 0, 1.4, 0);
    this._c0.set('#ffe9c0'); this._c1.set('#4a1c08');
    const count = Math.max(6, Math.round(14 * burst * (reduced ? 0.5 : 1)));
    for (let k = 0; k < count; k++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 20 + Math.random() * 55;
      this._spawnParticle(p.x, p.z, Math.cos(a) * sp, Math.sin(a) * sp,
        0.5 + Math.random() * 0.5, 1.6, 0.15, this._c0, this._c1, 1.2, 0.2, 0);
    }
    this._eventLight({ x: p.x, z: p.z }, 'explosion', {
      severity: 'detonation', sizeMul: scale, distance: 120 + r * 5,
    });
  },

  // The render alpha the renderer posed this frame's hulls with (accumulator/fixedDt, set in
  // prepareFrame before vfx.update runs). Sim-anchored presentation must blend prevPos→pos with
  // this same alpha to land on the drawn hull's moment; see presentedAnchor.js.
  _renderInterpolationAlpha() {
    const alpha = this.state && this.state.render && this.state.render.interpolationAlpha;
    return Number.isFinite(alpha) ? alpha : 1;
  },

  _presentedAnchorXZScratch() {
    return this._presentedAnchorXZ || (this._presentedAnchorXZ = { x: 0, z: 0 });
  },

  // engine trail emitter — called per ship per frame from update(), throttled by accumulator.
  // Production ships keep the fleet / plasma stream. Overflow ships get a short swept ribbon,
  // or nothing. The recorded flight-history wake is a different object and is not touched here.
  _emitEngineTrail(e, throttle, dt, out = this._trailSpawnScratch) {
    const result = out || (this._trailSpawnScratch = { particles: 0, streaks: 0 });
    result.particles = 0;
    result.streaks = 0;
    if (!this._scene || !e) return result;
    if (this._usesProductionThruster(e)) return result;
    const drive = Math.max(0, Math.min(1.35, Number.isFinite(throttle) ? throttle : 0));
    if (drive <= 0.03) return result;
    this._admitOverflowMainJet(e, drive);
    return result;
  },

  _ensureOverflowJets() {
    if (this._overflowJets || !this._scene) return this._overflowJets || null;
    const pool = new OverflowRibbonJets(THREE, { driveCapacity: 24 });
    pool.attach(this._scene);
    this._overflowJets = pool;
    return pool;
  },

  _overflowDist2(e) {
    const entities = this.state && this.state.entities;
    const player = entities && typeof entities.get === 'function'
      ? entities.get(this.state.playerId)
      : null;
    const px = player && player.pos && Number.isFinite(player.pos.x) ? player.pos.x : 0;
    const pz = player && player.pos && Number.isFinite(player.pos.z) ? player.pos.z : 0;
    const x = e && e.pos && Number.isFinite(e.pos.x) ? e.pos.x : 0;
    const z = e && e.pos && Number.isFinite(e.pos.z) ? e.pos.z : 0;
    const dx = x - px;
    const dz = z - pz;
    return dx * dx + dz * dz;
  },

  _placeOverflowJet(slot, originX, originZ, aftX, aftZ) {
    const local = this._toLocalXZ(originX, originZ, this._spawnLocalXZ);
    const nozzle = slot.nozzle;
    nozzle.x = local.x;
    nozzle.y = 0;
    nozzle.z = local.z;
    const len = Math.hypot(aftX, aftZ) || 1;
    nozzle.aftX = aftX / len;
    nozzle.aftY = 0;
    nozzle.aftZ = aftZ / len;
  },

  _tintOverflowJet(e, slot) {
    const rgb = this._factionRgbScratch;
    if (!rgb || !slot || typeof slot.paint !== 'function') return;
    this._factionThrusterRgbInto(e, rgb);
    slot.paint(rgb.r, rgb.g, rgb.b);
  },

  _admitOverflowMainJet(e, drive) {
    const pool = this._overflowJets;
    if (!pool || !e) return null;
    if (!npcPropulsionVisible(this.state, e, this._scene)) return null;
    const slot = pool.claim(e.id, OVERFLOW_ROLE_MAIN, this._overflowDist2(e));
    if (!slot) return null;
    const anchorAlpha = this._renderInterpolationAlpha();
    const anchorRot = presentedAnchorRot(e, anchorAlpha);
    const cf = Math.cos(anchorRot);
    const sf = Math.sin(anchorRot);
    const boosting = e.flags && e.flags.boosting ? 1 : 0;
    let ox;
    let oz;
    let aftX;
    let aftZ;
    const sock = this._trailSocketWorldPose(e);
    if (sock) {
      ox = sock.x;
      oz = sock.z;
      aftX = Math.cos(sock.angle);
      aftZ = Math.sin(sock.angle);
    } else {
      const back = (e.radius || 4) * 0.85;
      const anchor = presentedAnchorXZ(e, anchorAlpha, this._presentedAnchorXZScratch());
      ox = anchor.x - cf * back;
      oz = anchor.z - sf * back;
      aftX = -cf;
      aftZ = -sf;
    }
    const clearance = TRAIL_NOZZLE_CLEARANCE + boosting * 0.65;
    ox += aftX * clearance;
    oz += aftZ * clearance;
    this._placeOverflowJet(slot, ox, oz, aftX, aftZ);
    const lit = Math.max(0.2, Math.min(1.2, drive));
    slot.shape.drive = lit;
    slot.shape.boost = boosting;
    slot.shape.dash = 0;
    // Live jet only. Shorter than the player's plume, and not the recorded wake.
    slot.shape.jetLength = 7.2 * (0.62 + drive * 0.45) * (1 + boosting * 0.28);
    slot.shape.throatRadius = 0.9 * (1 + boosting * 0.06);
    slot.shape.spread = 1.05;
    slot.shape.opacity = 0.17;
    slot.baseRadiance = 1.25 * (0.65 + drive * 0.45) * (1 + boosting * 0.35);
    this._tintOverflowJet(e, slot);
    return slot;
  },

  _admitOverflowReverseJet(e, role, strength, firing = null) {
    const pool = this._overflowJets;
    if (!pool || !e) return null;
    if (!npcPropulsionVisible(this.state, e, this._scene)) return null;
    const roleId = role === 'reverse-left' ? OVERFLOW_ROLE_REVERSE_LEFT : OVERFLOW_ROLE_REVERSE_RIGHT;
    const slot = pool.claim(e.id, roleId, this._overflowDist2(e));
    if (!slot) return null;
    const authoredSocket = thrusterSocketFor(this, e, role === 'reverse-left'
      ? BODY_SOCKET_ROLES.RETRO_PORT : BODY_SOCKET_ROLES.RETRO_STARBOARD);
    let placed = false;
    if (authoredSocket && this._retroSockets && this._retroSockets[0]) {
      const sock = this._retroSockets[0];
      if (this._writeRetroSocketPose(authoredSocket, sock, socketViewFor(authoredSocket, e))) {
        slot.nozzle.x = sock.x;
        slot.nozzle.y = sock.y;
        slot.nozzle.z = sock.z;
        const elen = Math.hypot(sock.ax, sock.ay, sock.az) || 1;
        slot.nozzle.aftX = -sock.ax / elen;
        slot.nozzle.aftY = -sock.ay / elen;
        slot.nozzle.aftZ = -sock.az / elen;
        placed = true;
      }
    }
    if (!placed && firing && Number.isFinite(firing.x) && Number.isFinite(firing.z)) {
      this._placeOverflowJet(slot, firing.x, firing.z, firing.dirX, firing.dirZ);
      placed = true;
    }
    if (!placed) {
      const anchorAlpha = this._renderInterpolationAlpha();
      const rot = presentedAnchorRot(e, anchorAlpha);
      const cf = Math.cos(rot);
      const sf = Math.sin(rot);
      const rx = -sf;
      const rz = cf;
      const side = role === 'reverse-left' ? -1 : 1;
      const radius = e.radius || 6;
      const anchor = presentedAnchorXZ(e, anchorAlpha, this._presentedAnchorXZScratch());
      const ox = anchor.x + cf * radius * 0.62 + rx * side * radius * 0.26;
      const oz = anchor.z + sf * radius * 0.62 + rz * side * radius * 0.26;
      this._placeOverflowJet(slot, ox, oz, cf * 0.94 + rx * side * 0.34, sf * 0.94 + rz * side * 0.34);
    }
    const lit = Math.max(0.35, Math.min(1.1, strength));
    slot.shape.drive = lit;
    slot.shape.boost = Math.min(1, strength);
    slot.shape.dash = 0;
    slot.shape.jetLength = 5.4 * (0.7 + strength * 0.35);
    slot.shape.throatRadius = 0.78;
    slot.shape.spread = 0.7;
    slot.shape.opacity = 0.18;
    slot.baseRadiance = 1.45 * (0.7 + strength * 0.4);
    this._tintOverflowJet(e, slot);
    return slot;
  },

  _admitOverflowVent(owner) {
    const pool = this._overflowJets;
    if (!pool || !owner) return false;
    const anchorAlpha = this._renderInterpolationAlpha();
    const heading = presentedAnchorRot(owner, anchorAlpha);
    const anchor = presentedAnchorXZ(owner, anchorAlpha, this._presentedAnchorXZScratch());
    const radius = owner.radius || 5;
    for (let s = 0; s < 2; s++) {
      const sgn = s === 0 ? 1 : -1;
      const jetAngle = heading + sgn * (Math.PI / 2);
      const role = s === 0 ? OVERFLOW_ROLE_VENT_PORT : OVERFLOW_ROLE_VENT_STARBOARD;
      const slot = pool.claimVent(owner.id, role);
      if (!slot) continue;
      const ox = anchor.x + Math.cos(jetAngle) * radius * 0.55;
      const oz = anchor.z + Math.sin(jetAngle) * radius * 0.55;
      this._placeOverflowJet(slot, ox, oz, Math.cos(jetAngle), Math.sin(jetAngle));
      slot.shape.drive = 0.9;
      slot.shape.boost = 0;
      slot.shape.dash = 0;
      slot.shape.jetLength = 3.8;
      slot.shape.throatRadius = 0.62;
      slot.shape.spread = 0.55;
      slot.shape.opacity = 0.2;
      slot.baseRadiance = 1.15;
      if (typeof slot.paintSteam === 'function') slot.paintSteam();
    }
    return true;
  },

  _presentOverflowJets(dt) {
    const pool = this._overflowJets;
    if (!pool) return;
    const settings = this.state && this.state.settings;
    const video = settings && settings.video;
    const access = settings && settings.accessibility;
    const motion = video && video.motionReduce ? 0.12 : 1;
    const flash = access && access.flashReduce ? 0.72 : 1;
    const cam = this.state && this.state.render && this.state.render.camera;
    pool.endFrame(dt, cam || null, motion, flash);
  },

  // -------------------------------------------------------------------------
  // Per-frame integration (called inside renderFrame; frameDt = wall-clock seconds)
  // -------------------------------------------------------------------------
  // -------------------------------------------------------------------------
  // Force-language lifecycle v2: authored instanced folded surfaces for Seed, Well, Repulsor,
  // Cone and Skim. The active mirror owns existence; `engaged` is contact, never the animation
  // clock. Birth, sustained motion and full-body retirement are in FieldForcePresentation.
  // See docs/visual-assets/VFX_LIFECYCLE_STANDARD.md. No particle fallthrough or private rAF.
  // -------------------------------------------------------------------------
  _initFieldGeometry() {
    if (!this._scene || this._fieldGeomInitialized) return;
    this._fieldGeom = new FieldForcePresentation(this._scene, {
      toLocal: this._combatBeamLocalizer || ((x, z, out) => this._toLocalXZ(x, z, out)),
    });
    this._fieldGeomInitialized = true;
  },

  _onActionVfx(name, payload) {
    if (!this._scene) return false;
    if (name === 'bombs:detonated' && this._bombFlashDropped(payload)) return false;
    this._noteCauseSilhouette(name, payload);
    if (!this._actionVfx) {
      // A missing pre-cook warm must not compile a brand-new batch inside a presented flight
      // frame. The receipt is cosmetic; skip it for this tick rather than brick the picture.
      if (this.state && this.state.mode === 'flight') return false;
      this._actionVfx = new ActionVfx(this._scene,
        this._combatBeamLocalizer || ((x, z, out) => this._toLocalXZ(x, z, out)));
    }
    return this._actionVfx.emit(name, payload, this.state);
  },

  _noteCauseSilhouette(name, payload) {
    if (!this._scene || !payload || !this.state) return;
    const receipt = resolveAdditionalActionVfxReceipt(name, payload, this.state);
    if (!receipt || !receipt.pos || !Number.isFinite(receipt.pos.x) || !Number.isFinite(receipt.pos.z)) return;
    const dir = receipt.direction;
    const mark = causeSilhouetteSegments(name, receipt.pos.x, receipt.pos.z, dir && dir.x, dir && dir.z);
    if (!mark || mark.sprite === true || mark.vanish === true) return;
    // Create the layer only when a receipt actually marks — receipts that never silhouette must
    // not park an empty mesh in the scene.
    const layer = this._ensureCauseMarks();
    if (!layer) return;
    layer.noteSilhouette(mark, this._causeNow());
  },

  _setPowerLight(key, source) {
    const poolKey = `power:${key}`;
    let slot = this._findSustainedEventLight(poolKey);
    slot = slot || this._claimEventLightSlot(1, poolKey, NOCTURNE_PRIORITY.critical);
    if (!slot) return false;
    const accessibility = resolveVfxAccessibilityProfile(this.state && this.state.settings);
    const scratch = this._powerLightLocal || (this._powerLightLocal = { x: 0, z: 0 });
    const localize = this._powerLightLocalize || (this._powerLightLocalize = (x,z,out) => this._toLocalXZ(x,z,out));
    applyPowerLight(slot.obj, source, localize, EVENT_LIGHT_GAIN * accessibility.eventLightPeakScale, scratch);
    slot.intensity = slot.peak = Math.max(0, source.intensity) * accessibility.eventLightPeakScale;
    slot.decay = slot.t = 0; slot.sustained = true; slot.admissionPriority = 1;
    return true;
  },

  _ensurePowerFx() {
    if (this._powerFx || !this._scene || typeof this._scene.add !== 'function') return this._powerFx || null;
    this._powerFx = new PowerFx(this._scene, {
      toLocal: (x, z, out) => this._toLocalXZ(x, z, out),
      foundryDeck: () => hasPowerDeck(null, this.state),
      setPowerLight: (key, source) => this._setPowerLight(key, source),
      releasePowerLight: (key) => this._retireEventLightSlot(this._findSustainedEventLight(`power:${key}`)),
      // Through the light director like every other event light (kind 'impact', values authored here).
      flashLight: (pos, color, peak, decay, dist, priority) => this._eventLight(pos, 'impact', { color, peak, decay, distance: dist, priority }),
      distortion: (spec) => { const d = this._weaponPresenter && this._weaponPresenter.distortion; if (d) d.spawn(spec); },
      // World units per screen pixel at a local point (hits keep a minimum on-screen size).
      wuPerPx: (x, z) => { const w = this._weaponPresenter; return w && typeof w._pixelWorldAt === 'function' ? w._pixelWorldAt(x, 0, z) || 0 : 0; },
    });
    return this._powerFx;
  },
  // Ships pop from the floor: contact pool, team ring, the player's chevron (vfx/kit/shipMarkers.js).
  _updateShipMarkers() {
    if (!this._scene || !this.state || this.state.mode !== 'flight') {
      if (this._shipMarkers) this._shipMarkers.mesh.visible = false;
      return;
    }
    if (!this._shipMarkers) {
      if (typeof this._scene.add !== 'function') return;
      this._shipMarkers = new ShipMarkers(this._scene);
    }
    const time = Number.isFinite(worldNowFor(this.state)) ? worldNowFor(this.state) : 0;
    // The chevron points where the nose points: the front weapon socket relative to the hull.
    let heading = null;
    const me = this.state.entities && this.state.entities.get ? this.state.entities.get(this.state.playerId) : null;
    const sock = me && this.helpers && typeof this.helpers.socketWorldPos === 'function'
      ? this.helpers.socketWorldPos(me.id, 'SOCKET_Weapon_Front') : null;
    if (sock && me.pos && Math.hypot(sock.x - me.pos.x, sock.z - me.pos.z) > 0.5) heading = Math.atan2(sock.z - me.pos.z, sock.x - me.pos.x);
    if (!this._shipMarkerLocalize) this._shipMarkerLocalize = (x, z, out) => this._toLocalXZ(x, z, out);
    // The HUD's attention state (src/ui/hud.js publishes data-hud-attention): calm flight fades
    // the player's ring; fights and the teaching window keep it.
    let attention = 'fight';
    if (typeof document !== 'undefined') {
      if ((!this._hudAttentionEl || !this._hudAttentionEl.isConnected) && !((this._hudAttentionLook = (this._hudAttentionLook || 0) + 1) % 30)) {
        this._hudAttentionEl = document.querySelector('[data-hud-attention]');
      }
      const a = this._hudAttentionEl && this._hudAttentionEl.getAttribute('data-hud-attention');
      if (a) attention = a;
    }
    this._shipMarkers.update(this.state, this._shipMarkerLocalize, time, this._isReduced(), heading, attention);
  },
  _updatePowerFx(dt) {
    if (!this._powerFx) {
      // Normally created and warmed at init; this covers a scene that arrived later.
      if (!this.state || this.state.mode !== 'flight') return;
      if (!this._ensurePowerFx()) return;
      this._powerFx.warm();
    }
    this._powerFx.update(dt, this.state);
  },

  _updateFieldGeometry(dt) {
    if (!this._fieldGeomInitialized) {
      if (!this._fieldFlowRelevant()) return;
      this._initFieldGeometry();
    }
    if (this._fieldGeom) {
      // Swept surfaces grow every frame by the frame's own delta (no 30 Hz stepping).
      this._fieldGeomLast = this._fieldGeom.update(dt, this.state);
      return this._fieldGeomLast;
    }
  },

  // Gyre Snare presentation: the published state.gyreSnare mirror owns existence —
  // the beam exists while phase !== 'off' and the clump overlay while the bowling ball flies.
  _gyreRelevant() {
    const g = this.state && this.state.gyreSnare;
    return !!g && (g.phase !== 'off' || g.launchedId != null);
  },
  _initGyreSnare() {
    if (!this._scene || this._gyreSnareFx) return;
    this._gyreSnareFx = new GyreSnarePresentation(this._scene, {
      toLocal: this._combatBeamLocalizer || ((x, z, out) => this._toLocalXZ(x, z, out)),
    });
  },
  // PORT-PRO-FIVE expedition presentations. Each adapter owns bounded geometry and
  // reads the sim's public view/mirror; creation is lazy so an idle frame allocates nothing.
  _updateProBuildPresentations() {
    const state = this.state;
    if (!state || !this._scene) return;
    const localize = this._combatBeamLocalizer || ((x, z, out) => this._toLocalXZ(x, z, out));
    if (!this._switchback) {
      this._switchback = createSwitchbackView({ THREE, state, bus: this.bus,
        getDeck: getPromptDeck, toLocalXZ: localize });
    }
    this._switchback?.update();
    // GLASSWAKE: two folded front surfaces + two pooled line batches draw the
    // storm's instruments. Lazily built when the bounded view appears; keeps
    // updating on null so stale geometry clears through sector/game changes.
    const stormView = readStormChaseView(state);
    if (!this._stormChaseFx && stormView) {
      this._stormChaseFx = createStormChasePresentation({
        THREE, scene: this._scene,
        toLocal: (x, z, out) => localize(x, z, out),
        document: globalThis.document, container: globalThis.document?.getElementById?.('ui-root'),
      });
    }
    if (this._stormChaseFx) this._stormChaseFx.update(stormView, state.settings);
    // KINETIC CATALYSTS: capture orbits, echo charges and load-bridge links render
    // as swept force surfaces on a dedicated bounded batch. Lazily built when the
    // bounded view appears; keeps updating on null so stale geometry clears.
    const catalystView = state.kineticCatalystsPublic || null;
    if (!this._kineticCatalystsFx && catalystView) {
      this._kineticCatalystsFx = createCatalystPresentationAdapter({
        surfaceBatch: new SweptSurfaceBatch(this._scene, { capacity: 80, name: 'SF_KineticCatalysts', fieldVolume: true }),
        toLocal: (x, z, out) => localize(x, z, out),
      });
    }
    if (this._kineticCatalystsFx) {
      this._kineticCatalystsFx.update(catalystView, {
        simTime: worldNowFor(state),
        reducedMotion: state.settings?.reducedMotion === true,
        reducedFlash: state.settings?.reducedFlash === true,
      });
    }
  },
  _updateGyreSnare(dt) {
    if (!this._gyreSnareFx && this._gyreRelevant()) this._initGyreSnare();
    if (this._gyreSnareFx) this._gyreSnareFx.update(dt, this.state);
    this._updateGyrePayloadLight();
  },
  // A running power lights its surroundings for as long as it runs: up to FIELD_POWER_LIGHT_KEYS
  // sustained slots in the existing event pool (never a new light), the player's own fields
  // first. Each follows its field's ignition/release envelope and retires with the field.
  _syncFieldPowerLights() {
    if (!this._lights) return;
    const reads = this._fieldGlowReads || (this._fieldGlowReads = FIELD_POWER_LIGHT_KEYS.map(() => ({
      active: false, score: 0, x: 0, z: 0, radius: 0, level: 0, color: new THREE.Color(),
    })));
    if (this._fieldGeom) {
      const pp = this._playerPos();
      this._fieldGeom.glowRead(reads, this.state && this.state.playerId, pp.x, pp.z, this._powerFx?.castFields);
    } else {
      for (const r of reads) r.active = false;
    }
    const preset = presetFor('field', 'sustain');
    const accessibility = resolveVfxAccessibilityProfile(this.state && this.state.settings);
    for (let i = 0; i < FIELD_POWER_LIGHT_KEYS.length; i++) {
      const key = FIELD_POWER_LIGHT_KEYS[i];
      const read = reads[i];
      let slot = this._findSustainedEventLight(key);
      const intensity = read.active ? preset.peak * read.level * accessibility.eventLightPeakScale : 0;
      if (!(intensity > 0.02)) {
        if (slot) this._retireEventLightSlot(slot);
        continue;
      }
      slot = slot || this._claimEventLightSlot(preset.priority, key);
      if (!slot) continue;
      const spanScale = Math.min(2.2, Math.max(1, (read.radius * 0.5) / 22));
      const scaledIntensity = intensity * spanScale * spanScale;
      slot.obj.position.set(read.x, 26, read.z);
      slot.obj.color.copy(read.color);
      slot.obj.distance = Math.max(90, read.radius * preset.distance);
      slot.obj.intensity = scaledIntensity * EVENT_LIGHT_GAIN;
      slot.intensity = slot.peak = scaledIntensity;
      slot.decay = slot.t = 0;
      slot.sustained = true;
      slot.admissionPriority = preset.priority;
    }
  },
  // These are true PointLights at known light-emitting structures, not billboards or fake
  // halos. They borrow the existing event pool (never an added scene light or shader variant).
  // Stable allocations survive steady frames; movement and origin rebasing are followed every
  // update. A conservative quarter-second census keeps dense asteroid belts cheap.
  _syncAmbientFixtures(dt) {
    // NOCTURNE authors actual model sockets and allocates all sources together. The original
    // two-fixture bridge remains only for independent VFX fixtures without the runtime owner.
    if (nocturneForScene(this._scene)) return;
    if (!this._lights || !this.state) return;
    if (!this._ambientFixtureReads) this._ambientFixtureReads = makeAmbientFixtureReads();
    this._ambientFixtureClock -= Math.max(0, dt || 0);
    if (this._ambientFixtureClock <= 0) {
      const center = this._playerPos();
      selectAmbientFixtures(this.state, center, this._ambientFixtureReads);
      this._ambientFixtureClock = 0.25;
    }
    const reads = this._ambientFixtureReads;
    for (let i = 0; i < reads.length; i++) {
      const read = reads[i];
      const key = AMBIENT_FIXTURE_KEYS[i];
      let slot = this._findSustainedEventLight(key);
      const entity = read.entity;
      // An entity retired since the last census must lose its light on this same frame.
      if (!entity || entity.alive === false || !entity.pos
          || (this.state.entities && this.state.entities.get
            && this.state.entities.get(entity.id) !== entity)) {
        if (slot) this._retireEventLightSlot(slot);
        continue;
      }
      // Actual combat, field and propulsion lights have first claim on the six slots.
      // Decorative fixture lighting is never allowed to evict any of those residents.
      slot = slot || this._claimEventLightSlot(read.profile.priority, key);
      if (!slot) continue;
      const local = this._toLocalXZ(entity.pos.x, entity.pos.z, this._spawnLocalXZ);
      const y = Math.min(42, Math.max(16, (Number.isFinite(entity.radius) ? entity.radius : 20) * 0.45));
      slot.obj.position.set(local.x, y, local.z);
      slot.obj.color.setHex(read.profile.colorHex);
      slot.obj.distance = read.profile.range;
      slot.obj.intensity = read.profile.peak * EVENT_LIGHT_GAIN;
      slot.intensity = slot.peak = read.profile.peak;
      slot.decay = slot.t = 0;
      slot.sustained = true;
      slot.admissionPriority = read.profile.priority;
    }
  },

  _syncMaterialContactLight() {
    // One shared request, not one light per particle/system. Priority stays below actual weapon
    // hits and the player drive. Saturation simply denies this decorative contact request.
    if (!this._lights || !this._scene) return;
    const read = this._materialContactRead || (this._materialContactRead = createMaterialContactRead());
    const source = readMaterialContact(this._scene, read);
    let slot = this._findSustainedEventLight('living-material-contact');
    if (!source.active) { this._retireEventLightSlot(slot); return; }
    slot = slot || this._claimEventLightSlot(0.24, 'living-material-contact');
    if (!slot) return;
    slot.obj.position.set(source.x, source.y, source.z);
    slot.obj.color.setRGB(source.r, source.g, source.b);
    slot.obj.distance = source.range;
    slot.obj.intensity = source.intensity * EVENT_LIGHT_GAIN;
    slot.intensity = slot.peak = source.intensity;
    slot.decay = slot.t = 0; slot.sustained = true; slot.admissionPriority = 0.24;
  },

  _updateGyrePayloadLight() {
    const source = this._gyreSnareFx?.payloadLight;
    let slot = this._findSustainedEventLight('gyre-payload');
    if (!source?.active) { this._retireEventLightSlot(slot); return; }
    // One of the existing six event lights reveals actual gathered surfaces. No new light
    // or shader variant is created; the presenter owns position, intensity and accessibility.
    slot = slot || this._claimEventLightSlot(0.9, 'gyre-payload');
    if (!slot) return;
    slot.obj.position.set(source.x, source.y, source.z);
    slot.obj.color.set(source.color);
    slot.obj.distance = source.range;
    slot.obj.intensity = source.intensity * EVENT_LIGHT_GAIN;
    slot.intensity = slot.peak = source.intensity;
    slot.decay = slot.t = 0;
    slot.sustained = true;
    slot.admissionPriority = 0.9;
  },

  // Quiet overlay-quartet latch: skip four truth readers + hide writes
  // while identity snapshot unchanged. Soft-GPU fps not claimed.
  _runOverlayQuartet() {
    if (this._overlayQuartetQuietEmpty && !this._overlayQuartetQuietMaybeAwake()) {
      /* latched */
      return;
    }
    this._overlayQuartetQuietEmpty = false;
    this._updatePayloadReleaseGhost();
    this._updateWantedSearchRing();
    this._updateCustomsWeirLines();
    this._updateRouteRibbon();
    if (this._overlayQuartetIsQuiet()) this._overlayQuartetQuietLatch();
  },

  _runSeamMarkers(dt) {
    const sub = this._vfxSubsystemLast;
    // Quiet-hidden residual: consecutive irrelevant ticks still paid full
    // `_seamMarkersRelevant` asteroid walk + `_sleepSeamMarkers` commit. Cheap
    // dirty wake first; false-wake falls through to full relevant (sleep latch
    // re-arms). Soft-GPU fps not claimed.
    if (this._seamMarkersQuietHidden && !this._seamMarkersQuietMaybeAwake()) {
      sub.seamMarkers = 0;
    } else if (this._seamMarkersRelevant()) {
      this._seamMarkersQuietHidden = false;
      this._seamMarkersWereRelevant = true;
      // Markers ride their rocks every frame.
      this._updateSeamMarkers(dt);
      sub.seamMarkers = 1;
    } else {
      this._seamMarkersWereRelevant = false;
      this._sleepSeamMarkers();
      this._seamMarkersQuietLatch();
      sub.seamMarkers = 0;
    }
  },

  // Lean wake helper: an arming method wakes the updaters it armed (non-bus callers included).
  _wakeVfx(a, b) {
    const registry = this._wakeRegistry;
    if (!registry) return;
    registry.wake(a);
    if (b) registry.wake(b);
  },

  _fieldFlowRelevant() {
    // A live hull burst draws its wedge through the field presentation (forceLanguage/hullBurstField.js).
    return !!(this.state?.fields?.active?.length) || this.state?.hullBurst?.phase === 'active';
  },

  // One drawn frame of effects. Every anchor reader inside it shares one presented-pose read per
  // body (presentedAnchor.js frame cache); the cache is closed again before the frame is drawn.
  update(frameDt) {
    const wakeRegistry = this._wakeRegistry;
    if (wakeRegistry) this._npcJobGenAtFrameStart = this._npcJobSignatureGen;
    beginPresentedAnchorFrame();
    try {
      this._updateFrame(frameDt);
    } finally {
      endPresentedAnchorFrame();
    }
    // Lean: post-frame updaters (the npc-job live intake) — every frame, held frames included,
    // as the legacy update() wrapper delivered them.
    if (wakeRegistry) wakeRegistry.run(this, frameDt, VFX_WAKE_PHASE_AFTER);
  },

  _updateFrame(frameDt) {
    if (this._destroyed === true) return;
    this._frameLowContactEmits = 0;
    this._vfxFrameSeq = (this._vfxFrameSeq || 0) + 1;
    notePresentationFrame(this.state);
    // Refresh the Tier-1 sink once per frame: spawn paths then pay a single null check.
    const tier1Perf = this.state && this.state.perfRuntime;
    const tier1Counter = tier1Perf && tier1Perf.tier1;
    this._tier1Spawn = tier1Counter && tier1Counter.isEnabled() ? tier1Counter : null;
    if (!this._scene) {
      // render may have come up after vfx.init (defensive) — try once to attach pools.
      // While the deferred volume payload is in flight (or failed), init's own
      // READY continuation owns the attach — a mid-window call here throws on
      // packed() and would orphan a partial pool set per tick (W144-F1).
      if (!this._volumePoolsPending && !this._volumePoolsFailed
          && this.state.render && this.state.render.scene) { this._initPools(); this._subscribeOnce(); }
      if (!this._scene) return;
    }
    if (this._perfVfxIsolationRestore) {
      this._reassertPerfVfxRoots();
      return;
    }
    if (this.state && this.state.render && getLoadSession(this.state.render).holds.vfxFrozen === true) {
      // The loading boundary already captured every VFX leaf active in the exact first picture.
      // Do not activate a motion/weapon/drive pool between that census and its first submit; the
      // VFX hold releases at first paint and normal VFX cadence resumes on the next frame.
      // This is deliberately NOT openingGraphPublicationFrozen: that flag holds leftover authored
      // publications through the whole first-flight window, and reading it here froze exhaust,
      // bolt tracers and particles for the first 20 s of every run.
      // Exception: the Massline cable is already in the scene from init and is the taut-line
      // picture. Skipping it here left TWO_BODY swings with a live tether and a dark chord.
      this._syncFrameMembrane();
      if (this._wakeRegistry) this._wakeFrozenLast = true;
      const freezeDt = this._worldStep(frameDt);
      if (freezeDt > 0) {
        this._t += freezeDt;
        if (this._tetherCableActive()) this._updateTetherCable(freezeDt);
        this._npcCableFx?.update(this.state);
      }
      return;
    }
    // Observe frameOriginSeq even if renderer already reprojected — same-origin is a no-op.
    this._syncFrameMembrane();
    if (this._wakeFrozenLast) {
      // The opening hold ran only the cable: every updater re-checks on the first live frame.
      this._wakeFrozenLast = false;
      this._wakeRegistry?.wakeAll();
    }
    this._ironKrakenDebris?.update(
      Number.isFinite(worldNowFor(this.state)) ? worldNowFor(this.state) : this._t || 0,
      this._krakenDebrisOptions());
    // ONE WORLD CLOCK: every particle, trail, plume and presenter below advances by the seconds
    // the drawn world advanced this frame (worldFrame.js) — the same delta the hulls moved by.
    // A held world (dt 0) holds all of it; nothing here reads the wall clock or the state mirror.
    const dt = this._worldStep(frameDt);
    noteWorldLayer('vfx', dt);
    if (!(dt > 0)) return;
    this._t += dt;
    this._materialFieldLocalizer ||= ((x,z,out)=>this._toLocalXZ(x,z,out));
    publishMaterialFields(this._scene,this.state,this._materialFieldLocalizer);
    this._updateCauseMarks(dt);
    this._tableVfxDrawWu = tableVfxDrawWuFromState(this.state);
    // Owned exceptional-speed scalar: read once per update and shared by every
    // projectile surface this frame (presenter ribbons, trail-plan wakes).
    this._exceptionalSpeed = (this.state.settings && this.state.settings.video
      && this.state.settings.video.motionReduce)
      ? 0
      : readOwnedExceptionalSpeed(this.state);
    if (this._weaponPresenter) {
      const render = this.state && this.state.render;
      const activeGraph = activeWeaponRenderGraph(this.state);
      this._weaponPresenter.attachGraph(activeGraph);
      const context = this._weaponPresenterContext;
      context.state = this.state;
      context.helpers = this.helpers;
      context.camera = render && render.camera;
      context.interpolationAlpha = render && render.interpolationAlpha;
      context.viewportHeight = render && render.viewport && render.viewport.height;
      // The graph's depth texture is attached to the same sceneTarget that draws these bolts.
      // Sampling it during that draw is framebuffer feedback, so keep ordinary depth testing and
      // disable the optional soft-depth fade until a separately resolved depth source exists.
      context.depthTexture = weaponPresenterDepthTexture(activeGraph);
      context.depthWidth = 0;
      context.depthHeight = 0;
      context.exceptionalSpeed = this._exceptionalSpeed;
      this._weaponPresenter.update(dt, context);
    }
    this._updateDamageVenting(dt);
    if (!this._lineHardware) this._lineHardware = createLineHardware(this.state);
    this._lineHardware.update(this.helpers?.player?.() || this._ent(this.state.playerId));
    const trailScroll = (this._t * 0.35) % 1;
    if (this._particleMat) {
      if (this._particleMat.uniforms.uTrailScroll) this._particleMat.uniforms.uTrailScroll.value = trailScroll;
      if (this._particleMat.uniforms.uTrailTime) this._particleMat.uniforms.uTrailTime.value = this._t;
    }

    const sub = this._vfxSubsystemLast;
    sub.trails = this._emitTrails(dt) ? 1 : 0;
    this._updateEngineFeelPuffs(dt);
    sub.ribbons = this._updateRibbonTrails(dt) ? 1 : 0;
    if (this._projectileTrailsRelevant()) {
      this._projectileTrailsWereRelevant = true;
      // Every frame, by the frame's own delta. The old 45 Hz whole-step cadence advanced the wakes
      // 22/44/67 ms against 33/50/67 ms frames: the trails pumped while the bolts moved smoothly.
      this._emitProjectileTrails(dt);
      noteWorldLayer('projectile-trails', dt);
      sub.projectileTrails = 1;
    } else {
      this._projectileTrailsWereRelevant = false;
      // Diag reset owned by `_projectileTrailsRelevant` on first empty observe
      // (quiet latch). Soft-GPU fps not claimed.
      sub.projectileTrails = 0;
    }
    // Seeker tell (inf-seeker-tell): guided rounds wear a pursuit lamp so a furball names which
    // tracers are hunting you. Reads the same cached projectile candidates the trails lane uses.
    sub.seekerTell = this._emitSeekerTells(dt) ? 1 : 0;
    if (this._wakeRegistry) {
      // Lean: only awake updaters run, in this same order (vfx/vfxWakeRegistry.js).
      this._wakeRegistry.run(this, dt);
    } else {
      if (this._miningBeamActive()) {
        this._updateMiningBeam(dt);
        sub.miningBeam = 1;
      } else {
        sub.miningBeam = 0;
      }
      if (this._tetherCableActive()) {
        this._updateTetherCable(dt);
        sub.tetherCable = 1;
      } else {
        sub.tetherCable = 0;
      }
      sub.swingTrace = this._updateMasslineSwingTrace(dt) ? 1 : 0;
      sub.brood = this._updateBroodPresentation(dt) ? 1 : 0;
      sub.masslineChainReadout = this._updateMasslineChainReadout(dt) ? 1 : 0;
      sub.monofilamentBlade = this._updateMonofilamentBlade() ? 1 : 0;
      sub.dockingCradle = this._updateDockingCradle(dt) ? 1 : 0;
      sub.dockApproachBeacons = this._updateDockApproach() ? 1 : 0;
      sub.freightLane = this._updateFreightLane() ? 1 : 0;
      // inf-storm-crossing: sustained hull static while a hazard storm works the hull.
      sub.stormRead = this._updateStormRead(dt) ? 1 : 0;
      // inf-storm-body: the hazard zones' own skin, density keyed to live intensity.
      sub.stormZones = this._updateStormZones() ? 1 : 0;
      sub.apronFlood = this._updateApronFlood() ? 1 : 0;
      sub.salvageLamp = this._updateSalvageLamp(dt) ? 1 : 0;
      sub.engineWash = this._updateEngineWash() ? 1 : 0;
      // inf-hull-dust-wake: the hull combs the drift sheet's dust in cruise, shearing downwind.
      sub.hullDustWake = this._updateHullDustWake() ? 1 : 0;
      // inf-gate-emergence: the far gate's rebound after a gate arrival.
      sub.gateEmergence = this._updateGateEmergence() ? 1 : 0;
      sub.apexFlare = this._updateApexFlare(dt) ? 1 : 0;
      // Massline UVP: continuous tumble thrash puffs + spin ribbons while status_tumbling / drifting.
      this._updateTumbleBodyLanguageVfx(dt);
      this._updateEnvironmentMaterialVfx(dt);
      this._updateStatusAttachedVfx(dt);
      // The world selection sigil (the cyan astrolabe ring, ticks and hexagon round the selected
      // body) is not drawn: owner, 2026-11-23, no rings round things. The target card and the DOM
      // lock bracket say what is selected; the Line's aim tag and release path say where a throw goes.
      sub.selectionSigil = 0;
      // M1 doctrine telegraphs — sustain FLYBY/TETHER/CHARGE cues across the pre-fire window.
      if (this._doctrineTellActive > 0) this._updateDoctrineTells(dt);
      if (this._arcPreviewActive()) {
        this._updateArcPreview(dt);
        sub.arcPreview = 1;
      } else {
        sub.arcPreview = 0;
      }
      this._runOverlayQuartet();
      if (this._masslineReleaseArcActive()) {
        sub.masslineReleaseArc = this._updateMasslineReleaseArc(dt) ? 1 : 0;
      } else {
        sub.masslineReleaseArc = 0;
      }
      sub.masslineLatchRim = this._updateMasslineLatchRim(dt) ? 1 : 0;
      this._updatePowerPreview(dt);
      if (this._stationSideEventsRelevant()) {
        // Movers are posed every frame (the old 12 Hz pose writes stepped them along their paths).
        sub.stationSideEvents = this._updateStationSideEvents(dt) > 0 ? 1 : 0;
      } else {
        sub.stationSideEvents = 0;
      }
      sub.ceresJobActions = this._updateCeresJobActionVfx(dt) > 0 ? 1 : 0;
      this._updateStationOperationVfx();
      this._updateStationNightLights();
      this._updateBeaconLampLife();
      // WF-12 law/heat telegraph — scan sweep / suspicion / WANTED flip (shared event-light pool).
      sub.lawHeatTelegraph = this._updateLawHeatTelegraph(dt) > 0 ? 1 : 0;
      // "The Working Light" — civilian hulls showing what job they are on.
      sub.npcJobSignatures = this._syncNpcJobSignatures(dt) ? 1 : 0;
      this._runSeamMarkers(dt);
    }
    // Loot magnet — drops being vacuumed in read as light flying at you.
    if (this._lootMagnetRelevant()) {
      // Drops flying at the ship trail every frame.
      sub.lootMagnet = this._updateLootMagnet(dt);
    } else {
      this._lootMagnetLive = 0;
      sub.lootMagnet = 0;
    }
    // Wreck cryo-coolant wisps — dead hulks sigh split coolant vapor on a slow per-wreck beat.
    if (this._wreckWispsRelevant()) {
      const wispStep = this._consumeCadence('_cadenceWreckWisps', dt, VFX_WRECK_WISP_HZ);
      sub.wreckWisps = wispStep > 0
        ? (this._updateWreckWisps() > 0 ? 1 : (sub.wreckWisps || 0))
        : (sub.wreckWisps || 0);
    } else {
      // Cadence/slots cleared inside `_wreckWispsRelevant` on first empty observe
      // (quiet latch). Soft-GPU fps not claimed.
      this._cadenceWreckWisps = 0;
      sub.wreckWisps = 0;
    }
    // Continuous, family-specific swept surfaces replace sparse particle fallthrough. Update
    // an initialized owner even when empty so the full release lifecycle retires, then buffers sleep.
    if (this._fieldFlowRelevant() || this._fieldGeomInitialized) {
      const fields = this._updateFieldGeometry(dt);
      sub.fieldFlow = fields ? fields.surfaces : 0;
    } else sub.fieldFlow = 0;
    this._syncFieldPowerLights();
    this._updatePowerFx(dt);
    this._updateShipMarkers();
    if (this._gyreRelevant() || this._gyreSnareFx) this._updateGyreSnare(dt);
    this._updateProBuildPresentations();
    if (this._actionVfx) this._actionVfx.update(this.state);
    if (this._bombDetonationVfx) this._bombDetonationVfx.update(this.state);
    if (this._statusMatterVfx) this._statusMatterVfx.update(this.state);
    if (this._combatContactVfx) this._combatContactVfx.update(this.state);
    if (this.state && this.state.emergent && this.state.emergent.hot) {
      if (!this._emergentPayloads && this._scene) {
        this._emergentPayloads = new EmergentPayloadPresentation(this._scene, {
          toLocal: this._combatBeamLocalizer || ((x, z, out) => this._toLocalXZ(x, z, out)),
        });
      }
      if (!this._emergentPools && this._scene) {
        this._emergentPools = createEmergentPrimitivePools();
        this._scene.add(this._emergentPools.group);
      }
      if (this._emergentPools) {
        this._emergentPools.update(this.state, this._materialFieldLocalizer);
      }
    } else if (this._emergentPools) {
      this._emergentPools.update(this.state, this._materialFieldLocalizer);
    }
    // The sim ledger owns travel, attachments and expiry. Keep the presenter awake through its
    // short retirement even after the final mechanism has left the ledger.
    this._emergentPayloads?.update(dt, this.state);
    sub.energy = this._updateEnergy(dt) ? 1 : 0;
    this._presentOverflowJets(dt);
    // PQ-013 planetary skim — band scroll + reentry sheath pool; slept when no site is registered
    // (dormant sectors cost one boolean read; the sheath slots exist only after first relevance).
    if (this._planetSkimRelevant()) {
      this._initPlanetSkim();
      sub.planetSkim = this._updatePlanetSkim(dt) ? 1 : 0;
    } else {
      if (this._planetSkim) this._sleepPlanetSkim();
      sub.planetSkim = 0;
    }
    this._updatePendingDetonations();
    this._updateDyingHulls(dt);
    this._updateTransitSweep(dt);
    sub.explosions = this._explosions.update(dt, this._explosionEmitter) > 0 ? 1 : 0;
    this._explosionRupture?.update(Number.isFinite(worldNowFor(this.state)) ? worldNowFor(this.state) : this._t, this.state?.settings);
    const cam = this.state && this.state.render && this.state.render.camera;
    const viewportH = this.state && this.state.render && this.state.render.viewport
      && this.state.render.viewport.height || 1000;
    this._initArcadeStructural();
    if (this._arcadeStructural) {
      this._arcadeStructural.update(dt, cam, viewportH);
    }
    this._tetherWebFx?.update(this.state);
    this._npcCableFx?.update(this.state);
    this._rockCue?.update(this.state);
    if (this._combatBeams) {
      this._combatBeams.applyCombatFrame(this.state.render?.combatBeams, this._t, this._packetBeamProfile);
      // Quiet open-flight residual after #91: call site still paid camDist +
      // resolveVfxAccessibilityProfile + worldSizeForPixels every tick while
      // activeCount===0 (pool update already early-outs). Skip prep while empty;
      // upsert/_release keep activeCount truthful so the next live beam wakes.
      // Soft-GPU fps not claimed.
      if (!(this._combatBeams.activeCount > 0)) {
        sub.combatBeams = 0;
      } else {
        const player = this.helpers.player && this.helpers.player();
        const source = player?.pos
          ? this._toLocalXZ(player.pos.x, player.pos.z, this._spawnLocalXZ) : null;
        const camDist = beamViewDistance(cam, source, this.state.camera?.liveZoom || 144);
        sub.combatBeams = this._combatBeams.update(
          this._t,
          this._combatBeamLocalizer,
          resolveVfxAccessibilityProfile(this.state && this.state.settings),
          worldSizeForPixels(camDist, 8, cam && cam.fov, viewportH),
          this._beamOriginResolver,
        ) > 0 ? 1 : 0;
      }
    } else {
      sub.combatBeams = 0;
    }
    const vfxBudgetOn = isVfxBudgetActive(this.state);
    if (this._spriteBatches) this._spriteBatches.budgetActive = vfxBudgetOn;
    if (this._gas) {
      this._gas.setBudgetActive(vfxBudgetOn);
      // Quiet settled flight: empty gas still paid a11y resolve + setAccessibility +
      // empty update every tick. Latch after first empty observe; wake on liveCount
      // (emit). Soft-GPU fps not claimed. Different angle from held profile-id retain.
      if (this._gasQuietEmpty && !(this._gas.liveCount > 0)) {
        /* latched */
      } else {
        this._gasQuietEmpty = false;
        // Phase runs on the SIM clock, never the display clock: a paused sim holds the gas still
        // while frames keep being produced. An empty pool costs one branch and uploads nothing.
        const gasSimTime = this.state && Number.isFinite(worldNowFor(this.state))
          ? worldNowFor(this.state)
          : this._t;
        this._gas.setAccessibility(resolveVfxAccessibilityProfile(this.state && this.state.settings));
        this._gas.update(gasSimTime, cam);
        if (!(this._gas.liveCount > 0)) this._gasQuietEmpty = true;
      }
    }
    if (this._liveCount > 0) {
      this._integrateParticles(dt);
      sub.particles = 1;
    } else {
      this._integrateParticles(dt);
      sub.particles = 0;
    }
    if (this._leanEffects) {
      // Lean effects age on the GPU: the clock advances by the same step the CPU integrators
      // apply (at the point the legacy particle step ran), and only this frame's new records upload.
      this._leanEffects.advance(dt);
    }
    // The full sprite pass resets and recharges the overdraw budget; an idle one leaves it stale.
    const spriteChargeFresh = this._liveSpriteCount > 0 || this._tetherWispLive;
    if (this._liveSpriteCount > 0 || this._tetherWispLive || this._tetherWispPublished) {
      this._integrateSprites(dt);
      sub.sprites = 1;
    } else {
      sub.sprites = 0;
    }
    if (this._leanEffects) {
      // After the sprite pass: lean smoke is charged last against the overdraw budget, as the
      // legacy smoke pass was.
      this._commitLeanEffects(vfxBudgetOn, spriteChargeFresh);
      if (this._leanEffects.families.shard.highWater > 0) sub.particles = 1;
    }
    if (this._liveTrailStreakCount > 0) {
      this._integrateTrailStreaks(dt);
      sub.trails = 1;
    }
    // Emit after shared streak integration. Momentum residue is intentionally <= one 12 Hz period;
    // placing it earlier would let a clamped 100 ms frame create and retire the same cue before its
    // first draw. Status clear is still pull-validated and drains by the following cadence.
    const momentumSinkStep = this._consumeCadence(
      '_cadenceMomentumSink',
      dt,
      MOMENTUM_SINK_VFX_HZ,
    );
    if (momentumSinkStep > 0) {
      const momentumSinkTargets = this._updateMomentumSinkPresentation();
      sub.momentumSink = momentumSinkTargets > 0 ? 1 : 0;
      if (momentumSinkTargets > 0) sub.trails = 1;
    } else {
      sub.momentumSink = 0;
    }
    this._syncMaterialContactLight();
    this._syncAmbientFixtures(dt);
    sub.eventLights = this._decayEventLights(dt) ? 1 : 0;
    this._publishVfxSubsystemDiag();
  },

  // -------------------------------------------------------------------------
  // Loot magnet presentation.
  //
  // The pull itself is real and already tuned (src/systems/mining.js — 420 wu range, 900 wu/s²,
  // velocity-inheriting so a combat flyby sweeps drops up). What was missing is that it LOOKED like
  // nothing: a drop being vacuumed in at 280 wu/s rendered as a small tumbling rock, so the most
  // frequently repeated reward in the game had no reward read at all.
  //
  // Here each homing drop gets a stretched additive comet trail oriented along its own velocity
  // (the instanced sprite pool already carries aspect + roll) plus a bright head, tinted by the ore
  // it carries. Cost is bounded three ways: a cadence gate, a hard cap on trailed drops, and a
  // whole-subsystem sleep when nothing is homing.
  // -------------------------------------------------------------------------
  // Cheap dirty wake for quiet loot-magnet empty-bucket latch —
  // entityIndexVersion only. No index (version null) refuses the latch so
  // entityList fallback stays truthful. Soft-GPU fps not claimed.
  _lootMagnetQuietMaybeAwake() {
    // Members are pickups+payloads — latch those lanes so combat volleys can't wake the
    // empty latch every frame. -1 (index unready) plays the old null role.
    const laneVersion = entityIndexLaneVersion(this.state, LOOT_MAGNET_LANES);
    const version = laneVersion === -1 ? null : laneVersion;
    if (version == null) return true;
    return version !== this._lootMagnetQuietIndexVersion;
  },

  _lootMagnetRelevant() {
    const state = this.state;
    if (!state) return false;
    // Quiet settled flight: empty pickups+payloads still paid player resolve +
    // dual indexedTypeScan every tick. Latch after first empty-bucket observe;
    // wake on entityIndexVersion. Soft-GPU fps not claimed.
    if (this._lootMagnetQuietEmpty) {
      if (!this._lootMagnetQuietMaybeAwake()) return false;
      this._lootMagnetQuietEmpty = false;
    }
    const player = this.helpers && this.helpers.player ? this.helpers.player() : this._ent(state.playerId);
    if (!player || !player.alive || !player.pos) return false;
    const pickups = indexedTypeScan(state, 'pickups');
    const payloads = indexedTypeScan(state, 'payloads');
    if (!pickups.length && !payloads.length) {
      const magnetLane = entityIndexLaneVersion(state, LOOT_MAGNET_LANES);
      const version = magnetLane === -1 ? null : magnetLane;
      if (version != null) {
        this._lootMagnetQuietEmpty = true;
        this._lootMagnetQuietIndexVersion = version;
      } else {
        this._lootMagnetQuietEmpty = false;
        this._lootMagnetQuietIndexVersion = -1;
      }
      return false;
    }
    this._lootMagnetQuietEmpty = false;
    const tableWu = this._tableVfxDrawWu || tableVfxDrawWuFromState(state);
    for (let pass = 0; pass < 2; pass++) {
      const list = pass === 0 ? pickups : payloads;
      // Unindexed fallback returns the same entityList for both buckets — one pass covers it.
      if (list === pickups && pass === 1) break;
      for (let i = 0; i < list.length; i++) {
        const e = list[i];
        if (!e || !e.alive || (e.type !== 'pickup' && e.type !== 'payload') || !e.pos) continue;
        const pdx = e.pos.x - player.pos.x, pdz = e.pos.z - player.pos.z;
        const focus = lootMagnetFocusDelta(state, player.pos, e.pos, _lootMagnetFocusScratch);
        if (!shouldDrawLootMagnetTrail(pdx, pdz, focus.x, focus.z, tableWu)) continue;
        const vx = (e.vel && e.vel.x) || 0, vz = (e.vel && e.vel.z) || 0;
        if (vx * vx + vz * vz >= LOOT_MAGNET_MIN_SPEED * LOOT_MAGNET_MIN_SPEED) return true;
      }
    }
    return false;
  },

  _updateLootMagnet(step) {
    const state = this.state;
    const player = this.helpers && this.helpers.player ? this.helpers.player() : this._ent(state.playerId);
    if (!player || !player.pos) { this._lootMagnetLive = 0; return 0; }
    const pickups = indexedTypeScan(state, 'pickups');
    const payloads = indexedTypeScan(state, 'payloads');
    const tableWu = this._tableVfxDrawWu || tableVfxDrawWuFromState(state);
    const burst = this._burst || 1;
    let drawn = 0;
    for (let pass = 0; pass < 2 && drawn < LOOT_MAGNET_MAX_TRAILED; pass++) {
      const list = pass === 0 ? pickups : payloads;
      // Unindexed fallback returns the same entityList for both buckets — one pass covers it.
      if (list === pickups && pass === 1) break;
      for (let i = 0; i < list.length && drawn < LOOT_MAGNET_MAX_TRAILED; i++) {
      const e = list[i];
      if (!e || !e.alive || (e.type !== 'pickup' && e.type !== 'payload') || !e.pos) continue;
      const pdx = e.pos.x - player.pos.x, pdz = e.pos.z - player.pos.z;
      const focus = lootMagnetFocusDelta(state, player.pos, e.pos, _lootMagnetFocusScratch);
      if (!shouldDrawLootMagnetTrail(pdx, pdz, focus.x, focus.z, tableWu)) continue;
      const vx = (e.vel && e.vel.x) || 0, vz = (e.vel && e.vel.z) || 0;
      const speed = Math.hypot(vx, vz);
      if (speed < LOOT_MAGNET_MIN_SPEED) continue;
      drawn++;

      const col = lootTrailColorFor(e);
      // Closing hard reads hotter and longer: the trail is a speed gauge you never have to read.
      const rush = Math.min(1, speed / 260);
      const roll = Math.atan2(vz, vx);
      const stretch = 1.5 + rush * 2.0;

      // Head: a small white-cored spark riding the drop itself.
      this._spawnSprite(SPR_FLASH, e.pos.x, 1.2, e.pos.z,
        0.16 + rush * 0.10, 1.5 + rush * 1.3, 0.5,
        0.55 + rush * 0.35, 0.0, '#ffffff', vx * 0.35, vz * 0.35,
        Math.min(3.5, stretch), roll);
      // Tail: a coloured streak laid down behind it, drifting slower so it reads as a wake.
      this._spawnSprite(SPR_FLASH, e.pos.x - vx * step * 1.4, 1.1, e.pos.z - vz * step * 1.4,
        0.24 + rush * 0.16, 1.1 + rush * 1.9, 0.35,
        0.30 + rush * 0.28, 0.0, col, vx * 0.18, vz * 0.18,
        Math.min(3.5, stretch * 1.25), roll);
      // A couple of trailing embers so the wake has grain rather than being one clean smear.
      if (burst > 0.7) {
        this._c0.set('#ffffff'); this._c1.set(col);
        const jitter = (Math.random() - 0.5) * 8;
        this._spawnParticle(
          e.pos.x - vx * step, e.pos.z - vz * step,
          vx * 0.22 - vz * 0.02 + jitter, vz * 0.22 + vx * 0.02 + jitter,
          0.22 + Math.random() * 0.16, 0.9 + rush * 0.7, 0.0,
          this._c0, this._c1, 2.4, 1.1, 0, roll, 0.7 + rush * 0.5,
        );
        // Gravimetric funnel mote. The spiral sits on the live table disc, not a fixed
        // 200 WU ring that stays up after the glass has shrunk. Phase is still the drop id
        // plus sim time (resolveFunnelMoteStream); velocity aims at the bay.
        const mote = resolveFunnelMoteStream(e.id, this.state && Number.isFinite(worldNowFor(this.state)) ? worldNowFor(this.state) : 0, _funnelMoteScratch);
        const t = mote.cycle;
        const spiralR = (1 - t) * 3.5;
        const mx = e.pos.x - pdx * t + Math.cos(mote.angle) * spiralR;
        const mz = e.pos.z - pdz * t + Math.sin(mote.angle) * spiralR;
        _lootMagnetMotePosScratch.x = mx;
        _lootMagnetMotePosScratch.z = mz;
        const moteFocus = lootMagnetFocusDelta(state, player.pos, _lootMagnetMotePosScratch, _lootMagnetFocusScratch);
        if (spiralMoteWithinDraw(moteFocus.x, moteFocus.z, tableWu)) {
          const dl = Math.hypot(pdx, pdz) || 1;
          this._spawnSprite(SPR_FLASH, mx, 1.0, mz,
            0.22, 0.55, 0.18, 0.5, 0.0, col,
            (-pdx / dl) * 36, (-pdz / dl) * 36,
            1.4, mote.angle);
        }
      }
      }
    }
    this._lootMagnetLive = drawn;
    return drawn > 0 ? 1 : 0;
  },

  // -------------------------------------------------------------------------
  // Wreck cryo-coolant wisps.
  //
  // Dead hulks keep one quiet sign of life: split coolant lines sighing pale vapor on a slow
  // per-wreck beat. Vent slots are deterministic (id-hashed phase against sim time), so the
  // cadence scan is cheap, the rhythm never shimmers frame-to-frame, and the slot map is bounded
  // (stale ids expire two intervals after they leave the draw table).
  // -------------------------------------------------------------------------
  // Cheap dirty wake for quiet wreck-wisps empty latch —
  // entityIndexVersion only. No index (version null) refuses the latch so
  // entityList fallback stays truthful. Soft-GPU fps not claimed.
  _wreckWispsQuietMaybeAwake() {
    // Members are index.wrecks only — latch that lane so projectile/pickup churn can't
    // wake the empty latch every frame. -1 (index unready) plays the old null role.
    const laneVersion = entityIndexLaneVersion(this.state, WRECK_WISPS_LANES);
    const version = laneVersion === -1 ? null : laneVersion;
    if (version == null) return true;
    return version !== this._wreckWispsQuietIndexVersion;
  },

  _wreckWispsRelevant() {
    const state = this.state;
    if (!state) return false;
    // Quiet settled flight: no wrecks still paid player resolve +
    // indexedTypeScan + Map.clear every tick. Latch after first empty observe;
    // wake on entityIndexVersion. Soft-GPU fps not claimed.
    if (this._wreckWispsQuietIdle) {
      if (!this._wreckWispsQuietMaybeAwake()) return false;
      this._wreckWispsQuietIdle = false;
    }
    const player = this.helpers && this.helpers.player ? this.helpers.player() : this._ent(state.playerId);
    if (!player || !player.alive || !player.pos) {
      this._wreckWispsQuietIdle = false;
      return false;
    }
    const wrecks = indexedTypeScan(state, 'wrecks');
    let hasWreck = false;
    for (let i = 0; i < wrecks.length; i++) {
      const e = wrecks[i];
      if (e && e.alive !== false && e.type === 'wreck') { hasWreck = true; break; }
    }
    if (hasWreck) {
      this._wreckWispsQuietIdle = false;
      return true;
    }
    // Empty wrecks: clear residual slots once, then latch when version trustworthy.
    this._cadenceWreckWisps = 0;
    if (this._wreckWispSlots) this._wreckWispSlots.clear();
    const wispsLane = entityIndexLaneVersion(state, WRECK_WISPS_LANES);
    const version = wispsLane === -1 ? null : wispsLane;
    if (version != null) {
      this._wreckWispsQuietIdle = true;
      this._wreckWispsQuietIndexVersion = version;
    } else {
      this._wreckWispsQuietIdle = false;
      this._wreckWispsQuietIndexVersion = -1;
    }
    return false;
  },

  _updateWreckWisps() {
    const state = this.state;
    const player = this.helpers && this.helpers.player ? this.helpers.player() : this._ent(state.playerId);
    if (!player || !player.pos) return 0;
    const wrecks = indexedTypeScan(state, 'wrecks');
    const slots = this._wreckWispSlots || (this._wreckWispSlots = new Map());
    const simTime = Number.isFinite(worldNowFor(state)) ? worldNowFor(state) : (this._t || 0);
    const tableWu = this._tableVfxDrawWu || tableVfxDrawWuFromState(state);
    const drawSq = tableWu * tableWu;
    let emitted = 0;
    for (let i = 0; i < wrecks.length; i++) {
      const e = wrecks[i];
      if (!e || e.alive === false || e.type !== 'wreck' || !e.pos) continue;
      const pdx = e.pos.x - player.pos.x;
      const pdz = e.pos.z - player.pos.z;
      if (pdx * pdx + pdz * pdz > drawSq) continue;
      const h = hashVfxId(e.id);
      const phase = ((h & 0xffff) / 0xffff) * WRECK_WISP_INTERVAL_S;
      const slot = Math.floor((simTime + phase) / WRECK_WISP_INTERVAL_S);
      if (slots.get(e.id) === slot) continue;
      slots.set(e.id, slot);
      // A wreck the sim stamped as freshly killed burns and smokes at the breach, then cools
      // into the cold husk that only vents (wreckAftermathState shapes the envelopes; killedAt
      // is the sim's own kill-time truth). Unstamped set dressing stays cold, as before.
      const ageS = resolveWreckAgeS(e.data, simTime);
      const pic = wreckBurnPicture(ageS, _wreckBurnScratch);
      const a = (((h >>> 16) & 0xff) / 255) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const breach = (e.radius || 6) * 0.5;
      const rs = Math.min(2.2, Math.max(0.7, (e.radius || 6) / 8));
      const bx = e.pos.x + ca * breach;
      const bz = e.pos.z + sa * breach;
      const wobble = () => (Math.random() - 0.5) * 1.2;
      // The pressure vent was always here: pale gas drifting outward as the hull cools.
      this._spawnSprite(SPR_PUFF,
        bx, 0.5, bz,
        1.6, 0.9, 3.6, 0.20, 0.0, '#cfe8ff',
        ca * 1.6 + wobble(), sa * 1.6 + wobble());
      if (pic.burn > 0.02) {
        // Open flame: a combustion body licking out along the breach azimuth. SPR_COMBUSTION
        // carries its own accessibility scaling inside _spawnSprite — no extra dimming here.
        this._spawnSprite(SPR_COMBUSTION,
          bx, 0.5, bz,
          0.7 + Math.random() * 0.7, (0.9 + 0.5 * pic.burn) * rs, 3.2 * rs,
          0.55 * pic.burn, 0, '#ff8a3c',
          ca * 2.2, sa * 2.2, 1.3, a);
        // Dark smoke — normal-blended so it reads against the void while the metal is hot.
        if (pic.smoke > 0.05) {
          this._spawnSprite(SPR_PUFF,
            bx, 0.9, bz,
            2.0 + Math.random(), 1.1 * rs, 4.6 * rs,
            0.34 * pic.smoke, 0, '#17110d',
            ca * 1.1 + wobble() * 0.5, sa * 1.1 + wobble() * 0.5);
        }
        // Embers: hot flecks thrown off the breach while the fire is live.
        if (pic.burn > 0.4) {
          const ea = a + (Math.random() - 0.5) * 0.9;
          this._spawnSprite(SPR_COMBUSTION,
            bx, 0.4, bz,
            0.45 + Math.random() * 0.4, 0.3 * rs, 1.1 * rs,
            0.62 * pic.burn, 0, '#ffd9a0',
            Math.cos(ea) * (7 + Math.random() * 6), Math.sin(ea) * (7 + Math.random() * 6),
            2.2, ea);
        }
      }
      emitted++;
    }
    if (slots.size > WRECK_WISP_MAX_TRACKED) {
      const cutoff = Math.floor(simTime / WRECK_WISP_INTERVAL_S) - 2;
      for (const [id, slot] of slots) {
        if (slot < cutoff) slots.delete(id);
      }
    }
    return emitted;
  },

  _resetDamagedPortVfx() {
    this._damagedPortVfx?.reset();
    if (this._damagedPortVfxRows) this._damagedPortVfxRows.length = 0;
    this._damageVentingTimer = 0;
  },

  _updateDamageVenting(dt) {
    if (!this._damagedPortVfx || !this.state) return 0;
    this._damageVentingTimer = (this._damageVentingTimer || 0) + dt;
    if (this._damageVentingTimer < 0.14) return 0;
    this._damageVentingTimer = 0;

    const state = this.state;
    const rows = this._damagedPortVfx.collect(state, this._damagedPortVfxRows);
    if (!rows.length) return 0;
    const player = this.helpers && this.helpers.player ? this.helpers.player() : this._ent(state.playerId);
    const drawWu = this._tableVfxDrawWu || tableVfxDrawWuFromState(state);
    const drawSq = drawWu * drawWu;
    let emitted = 0;
    for (const row of rows) {
      const body = this._ent(row.entityId);
      if (player?.pos && body?.pos) {
        const dx = body.pos.x - player.pos.x;
        const dz = body.pos.z - player.pos.z;
        if (dx * dx + dz * dz > drawSq) continue;
      }
      const point = row.contactPoint;
      if (row.mode === 'rupture' && this._scene) {
        // ActionVfx owns the broad folded vent primitive. A subsystem-qualified kind keeps two
        // independent damaged ports on one hull from collapsing into one slot.
        if (this._onActionVfx('salvage:reactorVented', {
          targetId: row.entityId,
          subsystemId: row.subsystemId,
          kind: `${row.subsystemId}:${row.phase}`,
          contactPoint: point,
          direction: row.direction,
          radius: row.radius,
          attachToTarget: true,
          seed: row.seed,
        })) emitted++;
      }
      if (this._gas) {
        const occluder = row.occluder;
        if (this._gas.emitVent({
          world: true,
          x: point.x,
          y: point.y,
          z: point.z,
          heading: row.heading,
          severity: row.severity,
          scale: row.scale,
          lifeScale: row.lifeScale,
          seed: row.seed,
          occluderX: occluder.x,
          occluderY: occluder.y,
          occluderZ: occluder.z,
          occluderRadius: occluder.radius,
        })) emitted++;
      }
    }
    return emitted;
  },

  /**
   * Reentry ablation. The plasma sheath stays the energy shell it already is; this is the hull
   * matter it strips off, trailing behind the nose.
   */
  _emitGasAblation(entity, local, rot, heat) {
    if (!this._gas || !entity) return false;
    const simTime = this.state && Number.isFinite(worldNowFor(this.state))
      ? worldNowFor(this.state)
      : this._t;
    if (!this._gasAblationAt) this._gasAblationAt = new Map();
    const last = this._gasAblationAt.get(entity.id);
    if (last != null && simTime - last < 0.5) return false;
    this._gasAblationAt.set(entity.id, simTime);
    if (this._gasAblationAt.size > 12) {
      for (const [id, at] of this._gasAblationAt) {
        if (simTime - at > 4) this._gasAblationAt.delete(id);
      }
    }
    const radius = entity.radius || 8;
    const back = rot + Math.PI;
    return this._gas.emitAmbient({
      world: false,
      x: local.x + Math.cos(back) * radius * 1.6,
      y: 0.3,
      z: local.z + Math.sin(back) * radius * 1.6,
      heading: back,
      severity: Math.min(1, 0.35 + heat * 0.65),
      scale: radius * 2.8,
      lifeScale: 0.3,
      opacity: 0.85,
      seed: ((entity.id | 0) % 97) / 97,
    });
  },

  // -------------------------------------------------------------------------
  // Momentum Sink — target motion converging on the combat-owned attacker frame.
  //
  // Status clear has no event, so this is deliberately a cadence-gated pull from the live combat
  // bag. The planner and all candidate storage are retained. It never reacquires the attacker:
  // data.frameVelocity is the exact reference frame Momentum Sink preserves across disappearance
  // and Continue.
  // -------------------------------------------------------------------------
  _resetMomentumSinkPresentation() {
    this._cadenceMomentumSink = 0;
    this._momentumSinkCandidateCount = 0;
    this._momentumSinkQuietEmpty = false;
    this._momentumSinkQuietSeq = -1;
    const candidates = this._momentumSinkCandidates;
    const statuses = this._momentumSinkCandidateStatuses;
    if (candidates && statuses) {
      for (let i = 0; i < MOMENTUM_SINK_VFX_TARGET_CAPACITY; i++) {
        candidates[i] = null;
        statuses[i] = null;
      }
    }
    const input = this._momentumSinkInputScratch;
    if (input) {
      input.targetPosition = null;
      input.targetVelocity = null;
      input.frameVelocity = null;
      input.frameReady = false;
    }
  },

  _forgetMomentumSinkEntity(payload) {
    const id = payload && (payload.id ?? payload.entityId ?? payload.targetId);
    if (id == null || this._momentumSinkCandidateCount <= 0) return false;
    const candidates = this._momentumSinkCandidates;
    const statuses = this._momentumSinkCandidateStatuses;
    const priorities = this._momentumSinkCandidatePriorities;
    const count = this._momentumSinkCandidateCount;
    let write = 0;
    let removed = false;
    for (let read = 0; read < count; read++) {
      const entity = candidates[read];
      if (entity && entity.id === id) {
        removed = true;
        continue;
      }
      if (write !== read) {
        candidates[write] = entity;
        statuses[write] = statuses[read];
        priorities[write] = priorities[read];
      }
      write++;
    }
    for (let index = write; index < count; index++) {
      candidates[index] = null;
      statuses[index] = null;
      priorities[index] = 0;
    }
    this._momentumSinkCandidateCount = write;
    return removed;
  },

  _momentumSinkStatusFor(entity) {
    const state = this.state;
    if (!state || state.mode !== 'flight' || !entity || entity.alive !== true || entity.id == null) {
      return null;
    }
    const pos = entity.pos;
    const vel = entity.vel;
    if (!pos || !vel
      || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)
      || !Number.isFinite(vel.x) || !Number.isFinite(vel.z)) return null;
    if (!Number.isInteger(state.tick)) return null;
    const runtimes = state.combat && state.combat.entities;
    const runtime = runtimes && runtimes[String(entity.id)];
    const active = runtime && runtime.statuses && runtime.statuses[MOMENTUM_SINK_STATUS_ID];
    const data = active && active.data;
    const frame = data && data.frameVelocity;
    if (!active || !Number.isFinite(active.expiresTick) || !(active.expiresTick > state.tick)
      || !data || typeof data !== 'object'
      || data.frameKind !== MOMENTUM_SINK_FRAME_KIND || data.frameReady !== true
      || !frame || typeof frame !== 'object'
      || !Number.isFinite(frame.x) || !Number.isFinite(frame.z)) return null;
    return active;
  },

  _writeMomentumSinkInput(entity, active) {
    const input = this._momentumSinkInputScratch;
    const data = active.data;
    const playerState = this.state.player;
    input.targetPosition = entity.pos;
    input.targetVelocity = entity.vel;
    input.frameVelocity = data.frameVelocity;
    input.frameReady = data.frameReady === true;
    input.radius = entity.radius;
    input.motionReduce = !!(this.state.settings && this.state.settings.video
      && this.state.settings.video.motionReduce);
    input.flashReduce = !!(
      (this.state.settings && this.state.settings.video && this.state.settings.video.flashReduce)
      || (this.state.settings && this.state.settings.accessibility
        && this.state.settings.accessibility.flashReduce)
    );
    input.playerCaused = active.attackerId === this.state.playerId;
    input.targetRelevant = !!playerState && entity.id === playerState.targetId;
    return input;
  },

  _collectMomentumSinkCandidates() {
    const state = this.state;
    const runtimes = state && state.combat && state.combat.entities;
    if (!runtimes || typeof runtimes !== 'object') {
      this._momentumSinkCandidateCount = 0;
      return 0;
    }
    const entities = state.entities;
    const getEntity = entities && typeof entities.get === 'function'
      ? (id) => entities.get(id) || entities.get(Number(id))
      : null;
    if (!getEntity) {
      this._momentumSinkCandidateCount = 0;
      return 0;
    }
    const candidates = this._momentumSinkCandidates;
    const statuses = this._momentumSinkCandidateStatuses;
    const priorities = this._momentumSinkCandidatePriorities;
    const plan = this._momentumSinkPlanScratch;
    let count = 0;
    for (const id in runtimes) {
      const rt = runtimes[id];
      if (!rt || !rt.statuses || !rt.statuses[MOMENTUM_SINK_STATUS_ID]) continue;
      const entity = getEntity(id);
      const active = this._momentumSinkStatusFor(entity);
      if (!active) continue;
      resolveMomentumSinkVfxPlan(plan, this._writeMomentumSinkInput(entity, active));
      if (!plan.active) continue;
      const priority = plan.admissionPriority;
      let insertAt = 0;
      // Strict greater-than preserves entity-list order for equal-priority candidates.
      while (insertAt < count && priority <= priorities[insertAt]) insertAt++;
      if (count >= MOMENTUM_SINK_VFX_TARGET_CAPACITY
        && insertAt >= MOMENTUM_SINK_VFX_TARGET_CAPACITY) continue;
      const nextCount = Math.min(count + 1, MOMENTUM_SINK_VFX_TARGET_CAPACITY);
      for (let index = nextCount - 1; index > insertAt; index--) {
        candidates[index] = candidates[index - 1];
        statuses[index] = statuses[index - 1];
        priorities[index] = priorities[index - 1];
      }
      candidates[insertAt] = entity;
      statuses[insertAt] = active;
      priorities[insertAt] = priority;
      count = nextCount;
    }
    this._momentumSinkCandidateCount = count;
    return count;
  },

  _ensureStatusMatterVfx() {
    if (!this._statusMatterVfx && this._scene) this._statusMatterVfx = new StatusMatterVfx(this._scene, {
      toLocal: this._combatBeamLocalizer || ((x, z, out) => this._toLocalXZ(x, z, out)),
    });
    return this._statusMatterVfx;
  },

  _updateMomentumSinkPresentation() {
    // Quiet-empty residual: consecutive cadence ticks still paid combat.entities
    // for-in + MOMENTUM_SINK status probes with zero live sinks. Latch after first
    // empty collect when statusNextPendingSeq is trustworthy; wake on seq bump.
    // Soft-GPU fps not claimed.
    const combat = this.state && this.state.combat;
    const pendingSeq = combat && Number.isInteger(combat.statusNextPendingSeq)
      ? combat.statusNextPendingSeq
      : null;
    if (this._momentumSinkQuietEmpty
      && pendingSeq != null
      && pendingSeq === this._momentumSinkQuietSeq) {
      return 0;
    }
    const count = this._collectMomentumSinkCandidates();
    let emittedTargets = 0;
    for (let index = 0; index < count; index++) {
      const entity = this._momentumSinkCandidates[index];
      const active = this._momentumSinkCandidateStatuses[index];
      const plan = resolveMomentumSinkVfxPlan(
        this._momentumSinkPlanScratch,
        this._writeMomentumSinkInput(entity, active),
      );
      if (plan.active && this._ensureStatusMatterVfx()?.touchMomentum(entity, active, plan, this.state)) emittedTargets++;
      // Do not retain removed world entities or restored status records between cadence pulls.
      this._momentumSinkCandidates[index] = null;
      this._momentumSinkCandidateStatuses[index] = null;
    }
    this._momentumSinkCandidateCount = 0;
    const input = this._momentumSinkInputScratch;
    input.targetPosition = null;
    input.targetVelocity = null;
    input.frameVelocity = null;
    input.frameReady = false;
    if (count === 0 && pendingSeq != null) {
      this._momentumSinkQuietEmpty = true;
      this._momentumSinkQuietSeq = pendingSeq;
    } else {
      this._momentumSinkQuietEmpty = false;
    }
    return emittedTargets;
  },

  // ONE WORLD CLOCK: seconds this frame's world advanced. The live loop begins a WorldFrame before
  // every update; a headless caller that never begins one (tests, benches) is given its own dt.
  _worldStep(callerDt) {
    const frame = getWorldFrame();
    if (frame.frame > 0 && frame.frame !== this._worldFrameSeen) {
      this._worldFrameSeen = frame.frame;
      return frame.dt;
    }
    const dt = Number.isFinite(callerDt) ? Math.max(0, callerDt) : 0;
    return dt > 0.1 ? 0.1 : dt;
  },

  // EMISSION and re-plan cadence only (how often a lane spawns or re-plans). Anything that MOVES
  // integrates the frame's dt every frame; never gate motion through this.
  _consumeCadence(field, dt, hz) {
    const stepTarget = 1 / Math.max(1, hz);
    let acc = this[field] || 0;
    acc += dt;
    if (acc < stepTarget) {
      this[field] = acc;
      return 0;
    }
    const steps = Math.floor(acc / stepTarget);
    this[field] = acc - steps * stepTarget;
    return steps * stepTarget;
  },

  _miningBeamActive() {
    return !!(this._miningBeam
      && (this._miningBeam.active || this._miningBeam.release > 0));
  },

  _tetherCableActive() {
    const cable = this._tetherCable;
    if (!cable) return false;
    if (cable.fade > 0.001) return true;
    const view = resolveTetherCableView(
      this.state.player && this.state.player.tether,
      this.state.player && this.state.player.remoteMassline,
      this.state.render?.combatLine,
    );
    return !!(view.tether && view.tether.active);
  },

  // Fingerprint quiet-irrelevant seam sleep so consecutive ticks skip the
  // asteroid walk + zero-commit. Soft-GPU fps not claimed.
  _seamMarkersQuietLatch() {
    const state = this.state;
    const player = this.helpers && this.helpers.player
      ? this.helpers.player()
      : this._ent(state && state.playerId);
    const drawWu = this._tableVfxDrawWu || tableVfxDrawWuFromState(state);
    const cell = Math.max(16, drawWu * 0.1);
    const px = player && player.pos ? (player.pos.x || 0) : 0;
    const pz = player && player.pos ? (player.pos.z || 0) : 0;
    this._seamMarkersQuietPlayerQX = Math.round(px / cell);
    this._seamMarkersQuietPlayerQZ = Math.round(pz / cell);
    this._seamMarkersQuietIndexVersion = vfxMembershipVersion(state, VFX_SEAM_LANES);
    this._seamMarkersQuietDrawWu = drawWu;
    const pulseId = this._miningSeamPulseId;
    const pulseUntil = this._miningSeamPulseUntil || 0;
    this._seamMarkersQuietPulseKey = pulseId != null ? `${pulseId}|${pulseUntil}` : '';
    this._seamMarkersQuietAt = state && Number.isFinite(worldNowFor(state)) ? worldNowFor(state) : 0;
    this._seamMarkersQuietHidden = true;
  },

  // Cheap dirty wake while `_seamMarkersQuietHidden`. Conservative: may
  // false-wake into full relevant (sleep latch re-arms); must not miss a real
  // approach / spawn / pulse / drawWu change. Soft-GPU fps not claimed.
  _seamMarkersQuietMaybeAwake() {
    const state = this.state;
    const drawWu = this._tableVfxDrawWu || tableVfxDrawWuFromState(state);
    if (drawWu !== this._seamMarkersQuietDrawWu) return true;
    if (vfxMembershipVersion(state, VFX_SEAM_LANES) !== this._seamMarkersQuietIndexVersion) return true;
    const pulseId = this._miningSeamPulseId;
    const pulseUntil = this._miningSeamPulseUntil || 0;
    const pulseKey = pulseId != null ? `${pulseId}|${pulseUntil}` : '';
    if (pulseKey !== this._seamMarkersQuietPulseKey) return true;
    const simTime = state && Number.isFinite(worldNowFor(state)) ? worldNowFor(state) : 0;
    // Rock drift / slow approach safety: re-probe a few times per second.
    if (simTime - (this._seamMarkersQuietAt || 0) > 0.35) return true;
    const player = this.helpers && this.helpers.player
      ? this.helpers.player()
      : this._ent(state && state.playerId);
    const cell = Math.max(16, drawWu * 0.1);
    const px = player && player.pos ? (player.pos.x || 0) : 0;
    const pz = player && player.pos ? (player.pos.z || 0) : 0;
    const qx = Math.round(px / cell);
    const qz = Math.round(pz / cell);
    if (qx !== this._seamMarkersQuietPlayerQX || qz !== this._seamMarkersQuietPlayerQZ) return true;
    return false;
  },

  _seamMarkersRelevant() {
    const state = this.state;
    const player = this.helpers && this.helpers.player
      ? this.helpers.player()
      : this._ent(state.playerId);
    if (!player || !player.pos) return false;
    const px = player.pos.x || 0;
    const pz = player.pos.z || 0;
    const drawWu = this._tableVfxDrawWu || tableVfxDrawWuFromState(state);
    const range2 = drawWu * drawWu;
    // Motion/version latch: the verdict can only flip when the entity index changes, the draw
    // radius changes, or the gap between the player and the nearest seam-bearing asteroid is
    // closed by either side's motion. A full scan records that distance plus the movers' speeds;
    // the latch also expires on a sim-time bound so a rock bumped onto a closing drift can't
    // hold a stale "false" while the player sits parked.
    const v = vfxMembershipVersion(state, VFX_SEAM_LANES);
    const now = Number.isFinite(worldNowFor(state)) ? worldNowFor(state) : (state.tick | 0) / 60;
    const last = this._seamRelCache;
    if (last && last.v === v && last.drawWu === drawWu && last.versionMode === (v !== null)) {
      const mdx = px - last.px;
      const mdz = pz - last.pz;
      if (mdx * mdx + mdz * mdz <= last.margin * last.margin
        && now - last.t <= last.ttl) return last.result;
    }
    const list = indexedTypeScan(state, 'asteroids');
    let nearest2 = Infinity;
    let seamSpeed = 0;
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (!e || !e.alive || e.type !== 'asteroid') continue;
      const seams = e.data && e.data.seams;
      if (!seams || !seams.length) continue;
      const dx = e.pos.x - px;
      const dz = e.pos.z - pz;
      const d2 = dx * dx + dz * dz;
      if (d2 < nearest2) {
        nearest2 = d2;
        seamSpeed = Math.hypot(
          e.vel && Number.isFinite(e.vel.x) ? e.vel.x : 0,
          e.vel && Number.isFinite(e.vel.z) ? e.vel.z : 0,
        );
      }
    }
    const result = nearest2 <= range2;
    let margin = Infinity;
    let ttl = Infinity;
    if (Number.isFinite(nearest2)) {
      const dist = Math.sqrt(nearest2);
      margin = Math.abs(dist - drawWu) * 0.5;
      const plSpeed = Math.hypot(
        player.vel && Number.isFinite(player.vel.x) ? player.vel.x : 0,
        player.vel && Number.isFinite(player.vel.z) ? player.vel.z : 0,
      );
      ttl = Math.min(2, margin / Math.max(plSpeed + seamSpeed, 1e-3));
    }
    this._seamRelCache = { v, drawWu, px, pz, t: now, margin, ttl, result, versionMode: v !== null };
    return result;
  },

  _sleepSeamMarkers() {
    const sm = this._seamMarkers;
    if (!sm || !sm.mesh) return;
    if (!commitDynamicBufferOwner(sm.dynamicBufferOwner, 0) && sm.mesh.count) sm.mesh.count = 0;
  },

  // SF-266 — seam markers only ever draw inside the live table disc, but the candidate walk
  // used to visit every asteroid in the universe each beat. With a live spatial hash the
  // disc's colliders are the candidate set: queryRadius returns a conservative cell-level
  // superset, the loop's shouldDrawTableVfx predicate re-filters exactly, and iteration is
  // sorted by entity id so the emitted markers stay deterministic. Without a live hash the
  // lane falls back to the indexed type scan, unchanged.
  _seamMarkerCandidates(state, player, drawWu) {
    const hash = state && state.spatialHash;
    if (!hasActiveSpatialHash(hash)) return indexedTypeScan(state, 'asteroids');
    const candidates = this._seamMarkerCandidateList || (this._seamMarkerCandidateList = []);
    candidates.length = 0;
    const origin = tableLookAtOrigin(state, player.pos,
      this._seamMarkerOrigin || (this._seamMarkerOrigin = { x: 0, z: 0 }));
    hash.queryRadius(origin.x, origin.z, drawWu, candidates, SEAM_MARKER_QUERY_OPTS);
    candidates.sort(compareSeamCandidateIds);
    return candidates;
  },

  _energyMaterialsEnabled() {
    const video = this.state.settings && this.state.settings.video;
    return !!(video && video.energyMaterials);
  },

  _productionThrusterEnabled() {
    // Compact core propulsion feedback is part of flight readability, not optional wake dressing.
    // The Engine trails preference selects the lightweight core+sheath presentation below rather
    // than erasing the main drive and RCS completely.
    return true;
  },

  _extendedEngineTrailsEnabled() {
    const video = this.state.settings && this.state.settings.video;
    return !video || video.engineTrails !== false;
  },

  // Radiance multiplier for HDR energy volumes (grammar §9.2, build plan §2.5 item 3).
  //
  // This scales EMITTED RADIANCE, not visibility. Bloom-off remains a distinct bounded fallback:
  //
  //  * It returned 0 when bloom was off, which killed ALL energy radiance. That is wrong by
  //    construction: an energy volume is additive with toneMapped:false, so it is a light source in
  //    its own right. Turning bloom off should stop it SPILLING into its surroundings, not delete
  //    it. Bloom-off is selected automatically on software GL, so the weakest hardware was the
  //    hardware that lost the energy layer entirely.
  // Direct radiance remains a named authored value while the post-process alone controls spill. Do
  // not reintroduce strength here: source * compositor strength is the superlinear double response
  // that turned the wide Massline halo into a white blob at the top of the slider.
  _bloomRadianceScale() {
    const video = this.state.settings && this.state.settings.video;
    return resolveBloomRadianceScale(video);
  },

  // Cheap wake while `_energyQuietHidden`: input / actuators / throttle / boost /
  // speed-proxy only — no full `_engineDriveFor` trail walk. Conservative: may
  // false-wake into the full relevant path (hide latch still early-returns); must
  // not miss a real thrust/coast wake. Soft-GPU fps not claimed.
  _energyQuietMaybeAwake() {
    if (ceresWorkfleetPropulsionAwake(this.state) || latchNinePropulsionAwake(this.state)) return true;
    const energy = this._energy;
    if (energy && (
      energy.plumeDrive > 0.02
      || energy.boostBlend > 0.02
      || (energy.rcsSystem && energy.rcsSystem.pool.activeImpulseCount > 0)
      || this._energyJetsFading(energy)
    )) return true;
    const player = this.state.entities && this.state.entities.get(this.state.playerId);
    if (player && player.alive && player.type === 'ship' && !isCeresWorkfleetPropulsion(player) && this._usesProductionThruster(player)) {
      const actuators = this._actuatorsFor(player);
      if (actuators && (
        Math.abs(actuators.lateral || 0) > 0.001
        || Math.abs(actuators.yaw || 0) > 0.001
        || (actuators.reverse || 0) > 0.001
      )) return true;
      const inp = this.state.input;
      if (inp) {
        if (Number.isFinite(inp.turnIntent) && Math.abs(inp.turnIntent) > 0.2) return true;
        if (Number.isFinite(inp.moveZ) && inp.moveZ > 0.05) return true;
      }
      if (player.flags && player.flags.boosting) return true;
      const frame = player._flightFrame || {};
      if ((Number.isFinite(frame.throttle) && frame.throttle > 0.03)
        || (Number.isFinite(frame.commandedThrottle) && frame.commandedThrottle > 0.03)) {
        return true;
      }
      // Coast wake: same speedDrive thresholds full relevant uses (0.15 / brake band).
      const vx = player.vel && Number.isFinite(player.vel.x) ? player.vel.x : 0;
      const vz = player.vel && Number.isFinite(player.vel.z) ? player.vel.z : 0;
      if (vx !== 0 || vz !== 0) {
        const speed = Math.hypot(vx, vz);
        const maxFromEntity = Number.isFinite(player.maxSpeed) ? player.maxSpeed : 0;
        const maxFromFrame = Number.isFinite(frame.maxSpeed) ? frame.maxSpeed : 0;
        const maxSpeed = Math.max(1, maxFromEntity || maxFromFrame || 120);
        const speedDrive = Math.min(1, speed / Math.max(40, maxSpeed * 0.75));
        if (speedDrive > 0.15 || speedDrive * 0.40 > 0.03) return true;
      }
    }
    const list = this._trailCandidates;
    if (list) {
      for (let i = 0; i < list.length; i++) {
        const e = list[i];
        if (!e || !e.alive || e.type !== 'ship' || isCeresWorkfleetPropulsion(e)) continue;
        if (player && e.id === player.id) continue;
        if (e.flags && e.flags.docked) continue;
        if (e.flags && e.flags.boosting) return true;
        const frame = e._flightFrame || {};
        if ((Number.isFinite(frame.throttle) && frame.throttle > 0.03)
          || (Number.isFinite(frame.commandedThrottle) && frame.commandedThrottle > 0.03)) {
          return true;
        }
        const actuators = this._actuatorsFor(e);
        if (actuators && (
          Math.abs(actuators.lateral || 0) > 0.001
          || Math.abs(actuators.yaw || 0) > 0.001
          || (actuators.reverse || 0) > 0.001
          || (actuators.main || 0) > 0.03
        )) return true;
        const vx = e.vel && Number.isFinite(e.vel.x) ? e.vel.x : 0;
        const vz = e.vel && Number.isFinite(e.vel.z) ? e.vel.z : 0;
        if (vx !== 0 || vz !== 0) {
          const speed = Math.hypot(vx, vz);
          const maxFromEntity = Number.isFinite(e.maxSpeed) ? e.maxSpeed : 0;
          const maxFromFrame = Number.isFinite(frame.maxSpeed) ? frame.maxSpeed : 0;
          const maxSpeed = Math.max(1, maxFromEntity || maxFromFrame || 120);
          const speedDrive = Math.min(1, speed / Math.max(40, maxSpeed * 0.75));
          // Matches `_engineDriveFor` idle band: drive ≈ speedDrive*0.40 when throttle/boost idle.
          if (speedDrive * 0.40 > 0.03) return true;
        }
      }
    }
    return false;
  },

  // A released jet is still tapering away: keep the energy path awake until it has run out by
  // itself. Without this the sleep gate below (commanded drive already 0) calls
  // `plasmaStream.reset()` / `retroVolume.reset()` a frame after the release - a hard hide in the
  // middle of the taper (slice 1, thruster lifecycle).
  _energyJetsFading(energy) {
    if (!energy) return false;
    const stream = energy.plasmaStream;
    if (stream && typeof stream.isFading === 'function' && stream.isFading()) return true;
    const retro = energy.retroVolume;
    return !!(retro && typeof retro.isFading === 'function' && retro.isFading());
  },

  _energyPlumeRelevant() {
    if (!this._productionThrusterEnabled()) return false;
    if (ceresWorkfleetPropulsionAwake(this.state) || latchNinePropulsionAwake(this.state)) return true;
    const energy = this._energy;
    if (energy && (
      energy.plumeDrive > 0.02
      || energy.boostBlend > 0.02
      || (energy.rcsSystem && energy.rcsSystem.pool.activeImpulseCount > 0)
      || this._energyJetsFading(energy)
    )) return true;
    // Activity-gated, never "alive ship = awake": the idle-sleep invariant requires the energy
    // subsystem to do zero work when no ship is thrusting (master semantics, fleet-extended).
    const player = this.state.entities && this.state.entities.get(this.state.playerId);
    if (player && player.alive && player.type === 'ship' && !isCeresWorkfleetPropulsion(player) && this._usesProductionThruster(player)) {
      const actuators = this._actuatorsFor(player);
      if (actuators && (
        Math.abs(actuators.lateral || 0) > 0.001
        || Math.abs(actuators.yaw || 0) > 0.001
        || (actuators.reverse || 0) > 0.001
      )) return true;
      const turn = this.state.input && Number.isFinite(this.state.input.turnIntent)
        ? Math.abs(this.state.input.turnIntent)
        : 0;
      // Holding forward thrust must keep the nozzle path awake even when the speed governor has
      // temporarily zeroed applied main force (common right after boost / at the speed ceiling).
      const pilotForward = this.state.input && Number.isFinite(this.state.input.moveZ)
        ? this.state.input.moveZ
        : 0;
      const driveInfo = this._engineDriveFor(player);
      if (driveInfo.drive > 0.03 || driveInfo.boost > 0 || turn > 0.2 || pilotForward > 0.05 || driveInfo.speedDrive > 0.15 || driveInfo.brake > 0.1) {
        return true;
      }
    }
    // NPC fleet wake: any tracked candidate under thrust keeps production awake. The candidate
    // list is already refreshed by _emitTrails earlier in the frame, so this adds no spatial
    // pass and no allocation; idle ships (drive ~0, no boost) do not wake the subsystem.
    const list = this._trailCandidates;
    if (list) {
      for (let i = 0; i < list.length; i++) {
        const e = list[i];
        if (!e || !e.alive || e.type !== 'ship' || isCeresWorkfleetPropulsion(e)) continue;
        if (player && e.id === player.id) continue;
        if (e.flags && e.flags.docked) continue;
        const d = this._engineDriveFor(e);
        if (d.drive > 0.03 || d.boost > 0) return true;
      }
    }
    return false;
  },

  _energyMasslineRelevant() {
    const player = this.state.entities && this.state.entities.get(this.state.playerId);
    if (!player || !player.alive) return false;
    const attachments = this.state.combat
      && this.state.combat.attachments
      && this.state.combat.attachments.byId;
    if (!attachments) return false;
    for (const key in attachments) {
      const a = attachments[key];
      if (!a || a.state !== 'active') continue;
      if (a.ownerId === player.id && this._tetherCable) continue;
      if (a.ownerId !== player.id && a.targetId !== player.id) continue;
      const otherId = a.ownerId === player.id ? a.targetId : a.ownerId;
      const other = this.state.entities.get(otherId);
      if (other && other.alive) return true;
    }
    return false;
  },

  _publishVfxSubsystemDiag() {
    const perf = this.state.perfRuntime;
    if (perf && typeof perf.recordVfxSubsystems === 'function') {
      perf.recordVfxSubsystems(this._vfxSubsystemLast);
    }
  },

  // (defensive) only used if pools attached lazily; avoids double-subscription
  _subscribeOnce() { if (!this._subs.length) this._subscribe(); },

  // -------------------------------------------------------------------------
  // Production energy materials. The Kestrel plume is a batched, directional replacement for the
  // old polygon volume + particle beads, and remains legible without bloom. The Massline ribbon
  // continues to use its dedicated energy volume. Purely cosmetic — never sim state.
  // -------------------------------------------------------------------------
  _updateEnergy(dt) {
    const productionThrusterEnabled = this._productionThrusterEnabled();
    const legacyEnergyMaterialsEnabled = this._energyMaterialsEnabled();
    if (!productionThrusterEnabled && !legacyEnergyMaterialsEnabled) {
      this._disposeEnergy();
      return false;
    }
    // Quiet-hidden residual after #103: consecutive idle ticks still paid full
    // `_energyPlumeRelevant` (player `_engineDriveFor` + trail-candidate walk). Cheap
    // maybe-awake first; false-wake falls through to full relevant (hide latch holds).
    if (this._energyQuietHidden) {
      const masslineWake = legacyEnergyMaterialsEnabled && this._energyMasslineRelevant();
      if (!masslineWake && !(productionThrusterEnabled && this._energyQuietMaybeAwake())) {
        return false;
      }
    }
    // The production Hitch exhaust is the ship's primary propulsion feedback. It follows the
    // Engine trails setting and must not disappear because a legacy profile disabled the older
    // HDR-energy-material experiment. That legacy toggle continues to own only the Massline volume.
    const plumeRelevant = productionThrusterEnabled && this._energyPlumeRelevant();
    const masslineRelevant = legacyEnergyMaterialsEnabled && this._energyMasslineRelevant();
    if (!plumeRelevant && !masslineRelevant) {
      if (this._energy) {
        this._hideEnergyPlumes(0);
        if (this._energy.ribbon) this._energy.ribbon.visible = false;
      }
      return false;
    }
    if (!this._energy) this._initEnergy();
    if (!this._energy) return false;
    let active = false;
    if (plumeRelevant) {
      // Full display-rate pose/drive sample. Cadence here used to leave the jet one frame
      // behind the hull at high speed (~8u lag at SPD 255 / 30 Hz), which read as a doubled,
      // flickering thruster. The continuous plume is a few instanced cards — cheap enough.
      this._energyQuietHidden = false;
      this._energyPlumeWasRelevant = true;
      this._updateEnergyPlume(dt);
      active = true;
    } else {
      this._energyPlumeWasRelevant = false;
      this._hideEnergyPlumes(0);
    }
    if (masslineRelevant) {
      // Massline can wake energy while plumes stay quiet — drop the hide latch so a
      // later quiet hide still publishes one cold reset.
      this._energyQuietHidden = false;
      this._updateEnergyMassline(dt);
      active = true;
    } else if (this._energy.ribbon) {
      this._energy.ribbon.visible = false;
    }
    return active;
  },

  // ── PQ-013 planetary skim presentation ─────────────────────────────────────────────────────
  // Bands scroll on the planet entity's visual (userData.planetVisual.timeMats, cosmetic _t
  // family); the Sheath is a bounded pool of 5 bow-shock slots (player + 4 tracked ships), each a
  // thin ionization cone (skim read) + a two-layer plasma volume (commit/breakup read) — the
  // spike-proven construction (scripts/spike-pq013-planetary-sheath.mjs, REPORT.md Phase 1).
  // Accessibility: REDUCED_FLASH scales opacity ×0.3 / size ×0.68 and caps uBoost (no white-hot
  // peak — bible §7.4 names exactly these profile constants); REDUCED_MOTION freezes the scroll
  // clock (bands hold as a long-exposure static field) while pose/coverage stay truthful.
  _planetSkimRelevant() {
    const p = this.state && this.state.planet;
    return !!(p && p.active);
  },

  _initPlanetSkim() {
    if (!this._scene || this._planetSkim) return;
    const pts = [];
    const N = 14;
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      pts.push(new THREE.Vector2(0.22 + Math.pow(t, 0.72) * 3.1, -4 * t)); // apex x=0 → skirt x=-4
    }
    const geo = new THREE.LatheGeometry(pts, 40);
    geo.rotateZ(-Math.PI / 2); // lathe axis +Y → +X (the plume shader's axis convention)
    const slots = [];
    for (let i = 0; i < 5; i++) {
      const thin = new THREE.Mesh(geo, createPlumeMaterial({
        name: `sf-planet-sheath-thin-${i}`, colorA: 0x39d0ff, colorB: 0x2a7fb8,
        intensity: 2.6, opacity: 0.4, core: 0.5, boost: 0.1, swirl: 0.35, fork: 0.3,
      }));
      const plasma = createPlumeVolume(geo, {
        name: `sf-planet-sheath-plasma-${i}`, colorA: 0xffb35c, colorB: 0xff5c5c,
        // Route-gated tune: 3.4/0.7 tripped the 2% white-out gate at the commit framing by 0.14%;
        // the amber->red ramp carries the read, the white-hot apex only needs a whisper.
        coreIntensity: 3.0, haloIntensity: 1.5, coreOpacity: 0.62, haloOpacity: 0.26,
        boost: 0.82, swirl: 0.5, fork: 0.6,
      });
      thin.visible = false;
      plasma.visible = false;
      thin.frustumCulled = false;
      plasma.traverse((o) => { o.frustumCulled = false; });
      this._scene.add(thin);
      this._scene.add(plasma);
      slots.push({ thin, plasma });
    }
    this._planetSkim = { geo, slots, t: 0, localScratch: { x: 0, z: 0 } };
  },

  _sleepPlanetSkim() {
    const ps = this._planetSkim;
    if (!ps) return;
    for (const slot of ps.slots) { slot.thin.visible = false; slot.plasma.visible = false; }
  },

  _updatePlanetSkim(dt) {
    const ps = this._planetSkim;
    const state = this.state;
    const p = state.planet;
    if (!ps || !p || !p.active) return false;
    const profile = resolveVfxAccessibilityProfile(state.settings);
    const reducedMotion = profile.id === 'reduced-motion' || profile.id === 'reduced-motion-and-flash';
    const reducedFlash = profile.flashOpacityScale < 1;
    if (!reducedMotion) ps.t += dt; // cosmetic scroll clock only — gameplay state never reads it

    // Band scroll on the planet entity's visual.
    const planetEntity = state.entities && state.entities.get ? state.entities.get(p.entityId) : null;
    const visual = planetEntity && planetEntity.mesh && planetEntity.mesh.userData
      ? planetEntity.mesh.userData.planetVisual : null;
    if (visual && Array.isArray(visual.timeMats)) {
      for (const mat of visual.timeMats) updateEnergyMaterial(mat, { time: ps.t });
    }

    // Sheath slots: player first, then tracked ships (bounded by the pool).
    let used = 0;
    let anyVisible = false;
    const assign = (e, rec) => {
      if (used >= ps.slots.length || !e || e.alive === false || !rec) return;
      const heat = rec.heat || 0;
      const stage = rec.stage;
      if (heat < 0.03 && !stage) return;
      const slot = ps.slots[used++];
      const hot = stage === 'commit' || stage === 'breakup' || stage === 'descent';
      const mesh = hot ? slot.plasma : slot.thin;
      const other = hot ? slot.thin : slot.plasma;
      other.visible = false;
      mesh.visible = true;
      anyVisible = true;
      const local = this._toLocalXZ(e.pos.x, e.pos.z, ps.localScratch);
      const rot = e.rot || 0;
      const cf = Math.cos(rot), sf = Math.sin(rot);
      const nose = (e.radius || 8) * 0.9;
      const k = Math.max(0.6, (e.radius || 8) / 10) * profile.flashSizeScale;
      mesh.position.set(local.x + cf * nose, 0, local.z + sf * nose);
      mesh.rotation.y = -rot;
      if (hot) {
        this._emitGasAblation(e, local, rot, heat);
        mesh.scale.set(3.6 * k, 2.0 * k, 2.0 * k);
        const boost = Math.min(reducedFlash ? 0.6 : 1, 0.35 + heat * 0.5);
        updateEnergyMaterial(mesh.userData.energyCore.material, { time: ps.t, boost, opacity: 0.62 * profile.flashOpacityScale });
        updateEnergyMaterial(mesh.userData.energyHalo.material, { time: ps.t, boost, opacity: 0.26 * profile.flashOpacityScale });
      } else {
        mesh.scale.set(3.2 * k, 1.6 * k, 1.6 * k);
        updateEnergyMaterial(mesh.material, {
          time: ps.t,
          boost: Math.min(reducedFlash ? 0.5 : 1, heat),
          opacity: 0.4 * Math.min(1, 0.35 + heat * 2) * profile.flashOpacityScale,
        });
      }
    };

    const player = state.entities.get(state.playerId);
    assign(player, p.player);
    const ships = p.ships || {};
    for (const id in ships) {
      if (used >= ps.slots.length) break;
      const e = state.entities.get(Number.isFinite(Number(id)) ? Number(id) : id);
      assign(e, ships[id]);
    }
    for (let i = used; i < ps.slots.length; i++) {
      ps.slots[i].thin.visible = false;
      ps.slots[i].plasma.visible = false;
    }
    return anyVisible || !!visual;
  },

  warmupLiveFlightEffectsForLoading() {
    if (!this._scene) return { skipped: true, reason: 'no-scene' };
    // The pre-cook seam the renderer calls immediately before collecting the first-flight effect
    // cohort. Mint the action batch HERE as well as in _initPools: pool init waits on the async
    // volume payload and can settle after the cohort walk, which would reintroduce the first-use
    // in-frame link this warm exists to prevent.
    if (!this._actionVfx) {
      this._actionVfx = new ActionVfx(this._scene,
        this._combatBeamLocalizer || ((x, z, out) => this._toLocalXZ(x, z, out)));
    }
    if (!this._energy) this._initEnergy();
    // The cause-marks layer mints lazily on the first wound/scar event; ensure it now so its
    // sf-cause-marks material joins the first-flight cohort instead of linking on the first
    // scar inside a presented frame.
    this._ensureCauseMarks();
    const energy = this._energy;
    if (!energy) return { skipped: true, reason: 'no-energy' };
    const player = this.state.entities && this.state.entities.get(this.state.playerId);
    const dt = 1 / 60;
    const a11y = this._productionThrusterA11y || {
      reducedMotion: false,
      reducedFlash: false,
      lowQuality: false,
      qualityTier: 'high',
    };
    const video = this.state.settings && this.state.settings.video || {};
    const particleQuality = video.particleQuality || 'high';
    const compactPropulsion = !this._extendedEngineTrailsEnabled();
    a11y.reducedMotion = false;
    a11y.reducedFlash = false;
    a11y.lowQuality = particleQuality === 'low' || compactPropulsion;
    a11y.qualityTier = compactPropulsion
      ? 'low'
      : (particleQuality === 'med' ? 'medium' : particleQuality);
    let socketCount = 0;
    if (player && typeof this._writeProductionPlumeSockets === 'function') {
      socketCount = this._writeProductionPlumeSockets(player);
    }
    const sockets = socketCount > 0
      ? this._productionPlumeSocketView
      : [{ x: 0, y: 0, z: 0, ax: 1, ay: 0, az: 0 }];
    const driveInfo = {
      drive: 1,
      throttle: 1,
      speed: 0.45,
      speedDrive: 0.45,
      boost: 0.4,
      cruise: 0,
      reverse: 0,
      retroOnly: false,
      brake: 0,
    };
    if (energy.plasmaStream && typeof energy.plasmaStream.update === 'function') {
      const warmSockets = [];
      for (let i = 0; i < sockets.length; i++) {
        const sock = sockets[i] || {};
        warmSockets.push({
          x: sock.x || 0,
          y: sock.y || 0,
          z: sock.z || 0,
          ax: sock.ax == null ? 1 : sock.ax,
          ay: sock.ay || 0,
          az: sock.az || 0,
        });
      }
      // One parked sample leaves the history filament at drawRange 0, which the
      // 1x1 residency pass skips. Walk the nozzle so the snake has real buffers.
      for (let step = 0; step < 8; step++) {
        for (let i = 0; i < warmSockets.length; i++) warmSockets[i].x -= 0.75;
        energy.plasmaStream.update(dt, warmSockets, driveInfo, a11y, player || null);
      }
    }
    if (energy.retroVolume && typeof energy.retroVolume.update === 'function') {
      energy.retroVolume.update(dt, [
        { x: 1, y: 0, z: 0.45, ax: -1, ay: 0, az: 0 },
        { x: 1, y: 0, z: -0.45, ax: -1, ay: 0, az: 0 },
      ], {
        drive: 1,
        lengthWU: PLAYER_RETRO_VOLUME_RECIPE.lengthWU,
        tailRadiusWU: PLAYER_RETRO_VOLUME_RECIPE.exitRadiusWU * PLAYER_RETRO_VOLUME_RECIPE.tailFlare,
        exitRadiusWU: PLAYER_RETRO_VOLUME_RECIPE.exitRadiusWU,
        spread: PLAYER_RETRO_VOLUME_RECIPE.spread,
        radiance: PLAYER_RETRO_VOLUME_RECIPE.radiance,
        opacity: PLAYER_RETRO_VOLUME_RECIPE.opacity,
      });
    }
    if (!this._ribbonTrails) this._initRibbonTrails();
    let ribbons = 0;
    // Ribbon owners are exactly ships+drones — the index's shipLike bucket when it is ready,
    // the full entity walk when it is not (same member set either way, just cheaper input).
    const index = this.state && this.state.entityIndex;
    const ribbonCandidates = index && index.__spacefaceEntityIndexV1 && index.ready === true
      && Array.isArray(index.shipLike)
      ? index.shipLike
      : (this.state.entities && typeof this.state.entities.values === 'function'
        ? this.state.entities.values()
        : []);
    if (this._ribbonTrails) {
      const nearby = [];
      const originX = player && player.pos ? player.pos.x : 0;
      const originZ = player && player.pos ? player.pos.z : 0;
      for (const entity of ribbonCandidates) {
        if (!entity || !entity.alive) continue;
        if (entity.type !== 'ship' && entity.type !== 'drone') continue;
        if (player && entity.id === player.id) continue;
        if (entity.flags && entity.flags.docked) continue;
        const dx = ((entity.pos && entity.pos.x) || 0) - originX;
        const dz = ((entity.pos && entity.pos.z) || 0) - originZ;
        nearby.push({ entity, d2: dx * dx + dz * dz });
      }
      nearby.sort((a, b) => a.d2 - b.d2);
      const cap = Math.min(RIBBON_NPC_OWNER_CAP, nearby.length);
      for (let i = 0; i < cap; i++) {
        const entity = nearby[i].entity;
        if (this._ribbonTrails.has(entity.id)) {
          ribbons += 1;
          continue;
        }
        const width = Math.max(1.45, (entity.radius || 14) * 0.095);
        const trail = this._mintNpcRibbonTrail(entity, width, { compile: true });
        if (!trail) continue;
        this._ribbonTrails.set(entity.id, trail);
        ribbons += 1;
      }
    }
    // Warm-minted trails still retire behind the shell: their material dispose releases the
    // shared ribbon program's last reference, so the first live mint relinks it inside a
    // presented frame either way (PERF-04 late key 86,87). Mount the same hidden exemplar the
    // software-route subset uses even when live trails exist — its parked material pins the
    // program across every live trail's lifetime, and restLiveFlightEffectsAfterCook detaches
    // it without disposing.
    if (!this._openingRibbonExemplar) {
      this._openingRibbonExemplar = createRibbonTrail(this._scene,
        (player && this._engineColor(player)) || '#88AAFF', NPC_RIBBON_SEGMENTS, 1.45);
    }
    const exemplarMesh = this._openingRibbonExemplar
      && typeof this._openingRibbonExemplar.getMesh === 'function'
      ? this._openingRibbonExemplar.getMesh() : null;
    if (exemplarMesh) {
      if (!exemplarMesh.parent) this._scene.add(exemplarMesh);
      // Non-empty range for the cohort touch draw (zeroed positions: nothing visible).
      exemplarMesh.geometry.setDrawRange(0, 6);
      ribbons += 1;
    }
    const plumeOpts = { boost: 0.4, a11y };
    const fleetPlumes = new Set();
    const fleetPlumeOpts = { boost: 0.4, a11y: {
      reducedMotion: a11y.reducedMotion, reducedFlash: a11y.reducedFlash,
      lowQuality: true, qualityTier: 'low',
    } };
    let plumes = 0;
    const seen = new Set();
    const livePlumes = [];
    if (energy.plumeSystem) livePlumes.push(energy.plumeSystem);
    if (energy.ceresWorkfleet?.plume) livePlumes.push(energy.ceresWorkfleet.plume);
    if(energy.latchNine?.plume)livePlumes.push(energy.latchNine.plume);
    if (energy.fleet && Array.isArray(energy.fleet.families)) {
      for (const family of energy.fleet.families) {
        if (family && family.plume) {
          livePlumes.push(family.plume);
          fleetPlumes.add(family.plume);
        }
      }
    }
    for (const plume of livePlumes) {
      if (!plume || seen.has(plume) || typeof plume.update !== 'function') continue;
      seen.add(plume);
      plume.update(dt, 1, sockets, fleetPlumes.has(plume) ? fleetPlumeOpts : plumeOpts);
      plumes += 1;
    }
    const liveRcs = [];
    if (energy.rcsSystem) liveRcs.push(energy.rcsSystem);
    if (energy.fleet && Array.isArray(energy.fleet.families)) {
      for (const family of energy.fleet.families) {
        if (family && family.rcs) liveRcs.push(family.rcs);
      }
    }
    let rcs = 0;
    for (const system of liveRcs) {
      if (!system || seen.has(system)) continue;
      seen.add(system);
      if (typeof system.fire === 'function') system.fire([0, 0, 0], [1, 0, 0], 1);
      if (typeof system.update === 'function') system.update(dt, a11y);
      rcs += 1;
    }
    return {
      skipped: false,
      plumes,
      rcs,
      ribbons,
      retro: !!energy.retroVolume,
      plasma: !!energy.plasmaStream,
    };
  },

  // Opening effect warm subset (software GL never runs the live cook that calls the full warmup
  // above). Builds only what still first-links inside presented flight on master: the player's
  // liquid-plasma strands, plume systems whose layers match options.plumeMaterialRe, and one
  // hidden NPC ribbon-trail exemplar. No RCS, retro jets, other fleet families or per-NPC ribbons:
  // each of those queued its own pipeline admission on the opening critical path.
  warmupOpeningEffectSubsetForLoading(options = {}) {
    if (!this._scene) return { skipped: true, reason: 'no-scene' };
    const playerPlasmaOnly = options.playerPlasmaOnly === true;
    if (playerPlasmaOnly && (this.state?.mode !== 'loading' || !this._productionThrusterEnabled())) {
      return { skipped: true, reason: 'player-plasma-not-required' };
    }
    const clock = (typeof performance !== 'undefined' && typeof performance.now === 'function')
      ? () => performance.now() : () => Date.now();
    const startedAt = clock();
    // The finite opening owes the player's first thrust, not the fleet/retro/Massline graph.
    // Keep this real owner until _initEnergy adopts it; do not warm a disposable stand-in.
    if (playerPlasmaOnly && this._openingPlayerPlasma
        && this._openingPlayerPlasma.group?.parent !== this._scene) {
      invokeVfxDisposer(this._openingPlayerPlasma, 'superseded opening player plasma');
      this._openingPlayerPlasma = null;
    }
    if (playerPlasmaOnly && !this._energy?.plasmaStream && !this._openingPlayerPlasma) {
      this._openingPlayerPlasma = new PlasmaStreamSystem(THREE, PLAYER_PLASMA_STREAM_RECIPE);
      this._openingPlayerPlasma.attach(this._scene);
    }
    if (!playerPlasmaOnly && !this._energy) this._initEnergy();
    const initMs = clock() - startedAt;
    const energy = this._energy;
    const plasmaStream = energy?.plasmaStream || this._openingPlayerPlasma;
    if (!energy && !playerPlasmaOnly) return { skipped: true, reason: 'no-energy' };
    const player = this.state.entities && this.state.entities.get(this.state.playerId);
    const dt = 1 / 60;
    const video = this.state.settings && this.state.settings.video || {};
    const particleQuality = video.particleQuality || 'high';
    const compactPropulsion = !this._extendedEngineTrailsEnabled();
    const a11y = {
      reducedMotion: false,
      reducedFlash: false,
      lowQuality: particleQuality === 'low' || compactPropulsion,
      qualityTier: compactPropulsion ? 'low' : (particleQuality === 'med' ? 'medium' : particleQuality),
    };
    let socketCount = 0;
    if (player && typeof this._writeProductionPlumeSockets === 'function') {
      socketCount = this._writeProductionPlumeSockets(player);
    }
    const sockets = socketCount > 0
      ? this._productionPlumeSocketView
      : [{ x: 0, y: 0, z: 0, ax: 1, ay: 0, az: 0 }];
    let isActive, releaseWarmSamples;
    if (playerPlasmaOnly) {
      const state = this.state, scene = this._scene, render = state.render, world = state.world;
      const context = state.contextRestoreSeq, generation = render?.admissionRunGeneration;
      const sector = world?.currentSectorId, serial = world?.enterSerial;
      const owner = { plasmaStream, state, scene, render, world, context, generation };
      this._openingPlayerPlasmaWarmOwner = owner;
      isActive = () => this._openingPlayerPlasmaWarmOwner === owner
        && this._destroyed !== true && this.state === state && this._scene === scene
        && state.mode === 'loading' && state.render === render
        && state.world === world && world?.currentSectorId === sector && world?.enterSerial === serial
        && state.contextRestoreSeq === context && render?.admissionRunGeneration === generation
        && (this._openingPlayerPlasma === plasmaStream || this._energy?.plasmaStream === plasmaStream);
      releaseWarmSamples = () => {
        if (this._openingPlayerPlasmaWarmOwner !== owner) return false;
        const resetOwnedSamples = isActive();
        this._openingPlayerPlasmaWarmOwner = null;
        // A successor warm or real flight now owns its drive history. An old finally must
        // never clear it, even when the native VFX system itself was retained across runs.
        if (!resetOwnedSamples) return false;
        plasmaStream.reset();
        return true;
      };
    }
    let plasma = false;
    if (plasmaStream && typeof plasmaStream.update === 'function') {
      const driveInfo = {
        drive: 1, throttle: 1, speed: 0.45, speedDrive: 0.45, boost: 0.4,
        cruise: 0, reverse: 0, retroOnly: false, brake: 0,
      };
      const warmSockets = [];
      for (let i = 0; i < sockets.length; i++) {
        const sock = sockets[i] || {};
        warmSockets.push({
          x: sock.x || 0, y: sock.y || 0, z: sock.z || 0,
          ax: sock.ax == null ? 1 : sock.ax, ay: sock.ay || 0, az: sock.az || 0,
        });
      }
      // Same nozzle walk as the full warmup: one parked sample leaves drawRange 0.
      try {
        if (playerPlasmaOnly) plasmaStream.reset();
        for (let step = 0; step < 8; step++) {
          for (let i = 0; i < warmSockets.length; i++) warmSockets[i].x -= 0.75;
          plasmaStream.update(dt, warmSockets, driveInfo, a11y, player || null);
        }
      } catch (error) {
        releaseWarmSamples?.();
        throw error;
      }
      plasma = true;
    }
    if (playerPlasmaOnly) {
      return { skipped: false, plasma, plasmaRoot: plasmaStream.group, isActive, releaseWarmSamples,
        initMs, ms: clock() - startedAt };
    }
    let plumes = 0;
    const plumeRe = options.plumeMaterialRe instanceof RegExp ? options.plumeMaterialRe : null;
    if (plumeRe) {
      const livePlumes = [];
      if (energy.plumeSystem) livePlumes.push(energy.plumeSystem);
      if (energy.ceresWorkfleet && energy.ceresWorkfleet.plume) livePlumes.push(energy.ceresWorkfleet.plume);
      if (energy.latchNine && energy.latchNine.plume) livePlumes.push(energy.latchNine.plume);
      if (energy.fleet && Array.isArray(energy.fleet.families)) {
        for (const family of energy.fleet.families) if (family && family.plume) livePlumes.push(family.plume);
      }
      const seen = new Set();
      const matches = (plume) => {
        let hit = false;
        const group = plume.group;
        if (!group || typeof group.traverse !== 'function') return false;
        group.traverse((node) => {
          if (hit || !node.material) return;
          const mats = Array.isArray(node.material) ? node.material : [node.material];
          for (const m of mats) if (m && plumeRe.test(String(m.name || ''))) { hit = true; break; }
        });
        return hit;
      };
      for (const plume of livePlumes) {
        if (!plume || seen.has(plume) || typeof plume.update !== 'function') continue;
        seen.add(plume);
        if (!matches(plume)) continue;
        plume.update(dt, 1, sockets, { boost: 0.4, a11y });
        plumes += 1;
      }
    }
    let ribbon = false;
    if (!this._openingRibbonExemplar) {
      this._openingRibbonExemplar = createRibbonTrail(this._scene,
        (player && this._engineColor(player)) || '#88AAFF', NPC_RIBBON_SEGMENTS, 1.45);
    }
    const mesh = this._openingRibbonExemplar.getMesh();
    if (mesh) {
      if (!mesh.parent) this._scene.add(mesh);
      // Non-empty range for the touch draw (zeroed positions: degenerate, nothing visible).
      mesh.geometry.setDrawRange(0, 6);
      ribbon = true;
    }
    return { skipped: false, plasma, plumes, ribbon, initMs, ms: clock() - startedAt };
  },

  releaseOpeningEffectSubset() {
    const trail = this._openingRibbonExemplar;
    const mesh = trail && typeof trail.getMesh === 'function' ? trail.getMesh() : null;
    if (!mesh) return { skipped: true };
    // Detach, do not dispose: disposing the material releases the linked program and the first
    // live NPC trail would link it again inside a presented frame.
    mesh.geometry.setDrawRange(0, 0);
    mesh.visible = false;
    if (mesh.parent) mesh.parent.remove(mesh);
    return { skipped: false };
  },

  restLiveFlightEffectsAfterCook() {
    // The loading warmup drives every family plume at full drive, fires each RCS family and walks the
    // plasma nozzle so every layer has real buffers and programs. Return all of it (plasma, retro jets,
    // every fleet plume and RCS family) to the hidden idle state before the first picture; flight
    // re-lights whatever the ship actually commands.
    if (this._energy) this._hideEnergyPlumes();
    if (this._overflowJets) this._overflowJets.reset();
    // Park the cohort ribbon exemplar the same way releaseOpeningEffectSubset does: detach, do
    // not dispose — releasing its material frees the linked program the first live NPC trail
    // would otherwise relink inside a presented frame.
    const exemplar = this._openingRibbonExemplar;
    const exemplarMesh = exemplar && typeof exemplar.getMesh === 'function' ? exemplar.getMesh() : null;
    if (exemplarMesh) {
      exemplarMesh.geometry.setDrawRange(0, 0);
      exemplarMesh.visible = false;
      if (exemplarMesh.parent) exemplarMesh.parent.remove(exemplarMesh);
    }
    return { skipped: false };
  },

  _initEnergy() {
    if (!this._scene) return;
    // Fresh systems are not yet cold-published; allow the next hide to reset once.
    this._energyQuietHidden = false;
    const textures = this._vfxTextures?.thrusterTextures ?? loadKestrelThrusterTextures();
    const fleet = new FamilyProductionFleet(THREE, {
      textures,
      maxShips: FLEET_MAX_SHIPS,
      socketsPerShip: FLEET_SOCKETS_PER_SHIP,
      admitSubjectPipelines: (subject) => {
        const render = this.state && this.state.render;
        return render && typeof render.compileObjectPipelines === 'function'
          ? render.compileObjectPipelines(subject)
          : null;
      },
    });
    fleet.attachToScene(this._scene);
    const player = this.state.entities && this.state.entities.get(this.state.playerId);
    const profileId = this._engineProfileIdFor(player);
    const pack = resolveThrusterRecipes(profileId);
    this._productionEngineProfileId = pack.profileId;

    // Exact source nozzles, including the wreck-typed cutter head, share the production
    // continuous batch writer with sixteen retained independent channel responses.
    const ceresPlume = new ContinuousPlumeSystem(THREE, resolveThrusterRecipes('engine_industrial').main, {
      textures, maxSockets: 16, distortionEnabled: false,
    });
    this._scene.add(ceresPlume.group);
    ceresPlume.bindDynamicBuffers(this._scene);
    const ceresWorkfleet = createCeresWorkfleetPlumeBatch(ceresPlume, THREE.Vector3);
    const latchPlume=new ContinuousPlumeSystem(THREE,resolveThrusterRecipes('engine_industrial').main,{textures,maxSockets:8,distortionEnabled:false});this._scene.add(latchPlume.group);latchPlume.bindDynamicBuffers(this._scene);
    const latchNine=createLatchNinePlumeBatch(latchPlume,THREE.Vector3);

    // Unified plasma stream: player hero thruster (soft particles for root + history wake).
    // Solid ribbon + continuous card plume remain for NPCs / fallback; player hero uses plasma.
    const plasmaStream = this._openingPlayerPlasma
      || new PlasmaStreamSystem(THREE, PLAYER_PLASMA_STREAM_RECIPE);
    this._openingPlayerPlasma = null;
    plasmaStream.attach(this._scene);

    // Bow retro jets: the same swept-ribbon + forge family as the main drive, driven continuously
    // from signed reverse demand. See PLAYER_RETRO_VOLUME_RECIPE for why this is no longer an impulse.
    const retroVolume = new PlayerRetroJets(THREE, {
      name: 'sf-retro-jets',
      recipe: PLAYER_RETRO_VOLUME_RECIPE,
    });
    retroVolume.attach(this._scene);

    // Massline ribbon: a thin tube energy volume drawn between the player and a tethered target.
    // Reuses the energy shader (turbulent core + halo) rather than the dedicated ribbon shader so it
    // needs no per-vertex aAlong/aSide attributes (the tube geometry already provides them implicitly).
    const ribbonGeo = new THREE.CylinderGeometry(0.18, 0.18, 1.0, 8, 1, true);
    ribbonGeo.translate(0, 0.5, 0); // pivot at one end so we can scale along the tether axis
    ribbonGeo.rotateX(Math.PI / 2);
    const ribbonCore = createEnergyVolume(ribbonGeo, {
      name: 'sf-energy-massline',
      colorA: 0x42f5d4, colorB: 0x2ad4ff,
      coreIntensity: 5.0, haloIntensity: 2.2, noiseScale: 2.4, flowSpeed: 3.2, pulse: 1.4,
    });

    ribbonCore.visible = false;
    this._scene.add(ribbonCore);
    // Compatibility aliases: plumeSystem/rcsSystem point at the player's active family.
    const playerPlume = fleet.familyPlume(profileId) || fleet.families[0].plume;
    const playerRcs = fleet.playerRcsSystem() || fleet.families[0].rcs;
    this._energy = {
      fleet,
      ceresWorkfleet,
      latchNine,
      plumeSystem: playerPlume,
      rcsSystem: playerRcs,
      plasmaStream,
      retroVolume,
      thrusterTextures: textures,
      engineProfileId: pack.profileId,
      recipePack: pack,
      ribbon: ribbonCore,
      ribbonGeo,
      plumeDrive: 0,
      boostBlend: 0,
      rcsCooldown: 0,
      fleetDiag: null,
    };
    if (!this._plasmaIdleDrive) {
      this._plasmaIdleDrive = {
        drive: 0, throttle: 0, speed: 0, speedDrive: 0, boost: 0,
        cruise: 0, reverse: 0, retroOnly: false, brake: 0,
      };
    }
    if (!this._plasmaEmptySockets) this._plasmaEmptySockets = [];
    if (!this._retroSockets) {
      // Exactly the bow retro pair. Preallocated and mutated so the render path never allocates.
      this._retroSockets = [
        { x: 0, y: 0, z: 0, ax: 1, ay: 0, az: 0 },
        { x: 0, y: 0, z: 0, ax: 1, ay: 0, az: 0 },
      ];
      this._retroSocketView = [];
      // Last held bow pose in SHIP-LOCAL space (offset from hull origin + local axis), so a
      // released brake can spool down attached to the hull — a frozen render-local pose would
      // stay behind in the world while the ship flies on (B10).
      this._retroHeldSockets = [
        { lx: 0, ly: 0, lz: 0, lax: 1, laz: 0, role: 'reverse-left' },
        { lx: 0, ly: 0, lz: 0, lax: 1, laz: 0, role: 'reverse-right' },
      ];
      this._retroHeldCount = 0;
      this._retroParams = { ...PLAYER_RETRO_VOLUME_RECIPE, drive: 0, boost: 0, turbulence: 0 };
    }
  },

  /**
   * Fleet owns every live family at init — no per-frame rebind/dispose.
   * Kept as a no-op alias so older call sites remain safe.
   */
  _ensureProductionThrusterFamily(profileId) {
    const energy = this._energy;
    if (!energy || !energy.fleet) return;
    const id = profileId || 'engine_ion_small';
    energy.engineProfileId = id;
    energy.recipePack = resolveThrusterRecipes(id);
    energy.plumeSystem = energy.fleet.familyPlume(id) || energy.plumeSystem;
    energy.rcsSystem = energy.fleet.playerRcsSystem() || energy.rcsSystem;
    this._productionEngineProfileId = id;
  },

  _updateEnergyPlume(dt) {
    const energy = this._energy;
    if (!energy) {
      this._releasePlayerPlumeEventLight();
      return;
    }
    const a11y = this._productionThrusterA11y;
    const video = this.state.settings && this.state.settings.video || {};
    const accessibility = this.state.settings && this.state.settings.accessibility || {};
    const particleQuality = video.particleQuality || 'high';
    a11y.reducedMotion = !!video.motionReduce;
    a11y.reducedFlash = !!accessibility.flashReduce;
    const compactPropulsion = !this._extendedEngineTrailsEnabled();
    a11y.lowQuality = particleQuality === 'low' || compactPropulsion;
    a11y.qualityTier = compactPropulsion
      ? 'low'
      : (particleQuality === 'med' ? 'medium' : particleQuality);

    // Test/harness fallback: single plumeSystem mock without a fleet table.
    if (!energy.fleet) {
      // Only the retained fleet table can prove that this is the exact current player rather than
      // an aggregate/fallback family sample. Keep old single-plume harnesses visual-only.
      this._releasePlayerPlumeEventLight();
      const player = this.state.entities && this.state.entities.get(this.state.playerId);
      if (!player || !player.alive) {
        this._hideEnergyPlumes(0);
        energy.plumeDrive = 0;
        energy.boostBlend = 0;
        return;
      }
      const driveInfo = this._engineDriveFor(player);
      const socketCount = this._writeProductionPlumeSockets(player);
      if (energy.plasmaStream) {
        const cam = this.state.render && this.state.render.camera;
        if (cam && typeof energy.plasmaStream.setCamera === 'function') energy.plasmaStream.setCamera(cam);
        energy.plasmaStream.update(
          dt,
          socketCount > 0 ? this._productionPlumeSocketView : null,
          plumeAchievedPicture(driveInfo, this._actuatorsFor(player)),
          a11y,
          player,
          worldNowFor(this.state),
        );
        energy.plumeDrive = driveInfo.drive;
        energy.boostBlend = driveInfo.boost;
      } else {
        const opts = this._productionThrusterOpts;
        opts.boost = driveInfo.boost;
        opts.cruise = driveInfo.cruise;
        opts.reverse = driveInfo.reverse;
        opts.retroOnly = driveInfo.retroOnly;
        opts.brake = driveInfo.brake;
        opts.speedDrive = driveInfo.speedDrive;
        opts.a11y = a11y;
        if (energy.plumeSystem && typeof energy.plumeSystem.update === 'function') {
          const result = energy.plumeSystem.update(
            dt,
            driveInfo.drive,
            socketCount > 0 ? this._productionPlumeSocketView : null,
            opts,
          );
          energy.plumeDrive = result.drive;
          energy.boostBlend = result.boostBlend;
          energy.driveMode = result.mode;
        }
      }
      this._updateProductionRcs(player, dt, a11y);
      return;
    }

    const ceresActive = energy.ceresWorkfleet?.update(this.state, dt, a11y) || 0;
    const latchActive=energy.latchNine?.update(this.state,dt,a11y)||0;
    const fleet = energy.fleet;
    const fleetA11y = this._fleetThrusterA11y;
    fleetA11y.reducedMotion = a11y.reducedMotion;
    fleetA11y.reducedFlash = a11y.reducedFlash;
    fleet.beginFrame(fleetA11y);

    // Retention-safe two-phase (no per-frame arrays / closures):
    // 1) retainShip every eligible survivor by entityId (player first)
    // 2) beginAdmitPhase then admitShip newcomers into vacant/departed slots only
    // Candidate order cannot steal warmed survivors.
    const player = this.state.entities && this.state.entities.get(this.state.playerId);
    const rgb = this._factionRgbScratch;

    // Phase 1 — reclaim persistent slots only (no stale-slot reuse).
    // Player hero exhaust is the unified plasma stream (not continuous card plume).
    // Keep the fleet slot for RCS ownership, but write zero continuous-plume sockets/drive.
    if (player && player.alive && player.type === 'ship' && !isCeresWorkfleetPropulsion(player)) {
      const profileId = this._engineProfileIdFor(player);
      const ship = fleet.retainShip(player.id, profileId, true);
      if (ship) {
        const socketCount = this._writeProductionPlumeSockets(player);
        const driveInfo = this._engineDriveFor(player);
        if (energy.plasmaStream) {
          fleet.setShipSockets(ship, this._plasmaEmptySockets || [], 0);
          fleet.setShipDrive(ship, driveInfo);
          const a11y = this._productionThrusterA11y || {};
          const cam = this.state.render && this.state.render.camera;
          if (cam && typeof energy.plasmaStream.setCamera === 'function') energy.plasmaStream.setCamera(cam);
          energy.plasmaStream.update(
            dt,
            this._productionPlumeSocketView,
            plumeAchievedPicture(driveInfo, this._actuatorsFor(player)),
            a11y,
            player,
            worldNowFor(this.state),
          );
          energy.plumeDrive = Math.max(energy.plumeDrive || 0, driveInfo.drive);
          energy.boostBlend = driveInfo.boost;
        } else {
          fleet.setShipSockets(ship, this._productionPlumeSocketView, socketCount);
          fleet.setShipDrive(ship, driveInfo);
        }
        this._factionThrusterRgbInto(player, rgb);
        fleet.setShipFactionRgb(ship, rgb.r, rgb.g, rgb.b);
        energy.engineProfileId = profileId;
        energy.plumeSystem = fleet.familyPlume(profileId);
        energy.rcsSystem = fleet.playerRcsSystem();
      }
    }

    this._refreshTrailCandidates();
    const list = this._trailCandidates;
    const ctx = this._trailContext();
    const screenChecks = this._trailScreenChecks();
    // Phase 1 — only historical owners (hadEntity). Newcomers must not burn screen-check
    // budget here: retainShip would return null anyway, but tier resolution is not free.
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (!e || !e.alive || e.type !== 'ship' || isCeresWorkfleetPropulsion(e)) continue;
      if (player && e.id === player.id) continue;
      if (e.flags && e.flags.docked) continue;
      if (!fleet.hadEntity(e.id)) continue;
      if (!npcPropulsionVisible(this.state, e, this._scene)) continue;
      const tier = this._resolveTrailTier(e, ctx, screenChecks);
      if (tier === TRAIL_TIER.SKIP) continue;
      // Every on-glass plume is written every frame, reduced tier included. The fleet pool is
      // rebuilt per frame, so a hull skipped here is not drawn at all: the old one-in-three
      // cadence strobed far exhausts at a third of the frame rate and left them a hull behind.
      const profileId = this._engineProfileIdFor(e);
      const ship = fleet.retainShip(e.id, profileId, false);
      if (!ship) continue;
      const socketCount = this._writeProductionPlumeSockets(e, true);
      fleet.setShipSockets(ship, this._productionPlumeSocketView, socketCount);
      fleet.setShipDrive(ship, this._engineDriveFor(e));
      fleet.setShipSpin(ship, e.angVel);
      this._factionThrusterRgbInto(e, rgb);
      fleet.setShipFactionRgb(ship, rgb.r, rgb.g, rgb.b);
    }

    // Phase 2 — only true newcomers (!hadEntity) after every survivor had a retain chance.
    // Each candidate is tier-resolved in exactly one phase (no double screen-check cost).
    fleet.beginAdmitPhase();
    if (player && player.alive && player.type === 'ship' && !isCeresWorkfleetPropulsion(player) && !fleet.hasEntity(player.id)) {
      const profileId = this._engineProfileIdFor(player);
      const ship = fleet.admitShip(player.id, profileId, true);
      if (ship) {
        const socketCount = this._writeProductionPlumeSockets(player);
        const driveInfo = this._engineDriveFor(player);
        if (energy.plasmaStream) {
          fleet.setShipSockets(ship, this._plasmaEmptySockets || [], 0);
          fleet.setShipDrive(ship, this._plasmaIdleDrive || driveInfo);
          const cam = this.state.render && this.state.render.camera;
          if (cam && typeof energy.plasmaStream.setCamera === 'function') energy.plasmaStream.setCamera(cam);
          energy.plasmaStream.update(
            dt,
            this._productionPlumeSocketView,
            plumeAchievedPicture(driveInfo, this._actuatorsFor(player)),
            this._productionThrusterA11y || {},
            player,
            worldNowFor(this.state),
          );
        } else {
          fleet.setShipSockets(ship, this._productionPlumeSocketView, socketCount);
          fleet.setShipDrive(ship, driveInfo);
        }
        this._factionThrusterRgbInto(player, rgb);
        fleet.setShipFactionRgb(ship, rgb.r, rgb.g, rgb.b);
        energy.engineProfileId = profileId;
        energy.plumeSystem = fleet.familyPlume(profileId);
        energy.rcsSystem = fleet.playerRcsSystem();
      }
    }
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (!e || !e.alive || e.type !== 'ship' || isCeresWorkfleetPropulsion(e)) continue;
      if (player && e.id === player.id) continue;
      if (e.flags && e.flags.docked) continue;
      if (fleet.hadEntity(e.id)) continue;
      if (fleet.hasEntity(e.id)) continue;
      if (!npcPropulsionVisible(this.state, e, this._scene)) continue;
      const tier = this._resolveTrailTier(e, ctx, screenChecks);
      if (tier === TRAIL_TIER.SKIP) continue;
      const profileId = this._engineProfileIdFor(e);
      // Always attempt admit when tier-eligible. At cap, admitShip returns null and
      // increments saturated. Overflow thrust is a short swept ribbon, or nothing.
      const ship = fleet.admitShip(e.id, profileId, false);
      if (!ship) continue;
      const socketCount = this._writeProductionPlumeSockets(e, true);
      fleet.setShipSockets(ship, this._productionPlumeSocketView, socketCount);
      fleet.setShipDrive(ship, this._engineDriveFor(e));
      fleet.setShipSpin(ship, e.angVel);
      this._factionThrusterRgbInto(e, rgb);
      fleet.setShipFactionRgb(ship, rgb.r, rgb.g, rgb.b);
    }

    const diag = fleet.endFrame(dt);
    energy.fleetDiag = diag;
    // Sticky production ownership for the next trail pass (no alloc).
    let owned = 0;
    for (let i = 0; i < fleet.ships.length && owned < this._productionOwnedIds.length; i++) {
      const s = fleet.ships[i];
      if (!s.alive) continue;
      this._productionOwnedIds[owned++] = s.entityId;
    }
    this._productionOwnedCount = owned;
    // Awake signal is thrust, not admission: a parked nearby ship must not pin the energy
    // subsystem awake (idle-sleep invariant).
    energy.plumeDrive = latchActive > 0 || ceresActive > 0 || diag && (diag.shipsActive - (diag.idleShips || 0)) > 0 ? 1 : 0;
    // Player drive snapshot for sleep/relevance heuristics.
    if (player && player.alive) {
      const pd = this._engineDriveFor(player);
      energy.plumeDrive = Math.max(energy.plumeDrive, pd.drive);
      energy.boostBlend = pd.boost;
    }
    // Family endUpdate writes an aggregate max-drive light at a fallback socket. Reacquire the
    // retained player and its possibly migrated family only now, then overwrite that preallocated
    // CPU record from the player's smoothed drive state and exact frame-local nozzle.
    this._syncPlayerPlumeEventLight(player);
    this._updateProductionRcs(player, dt, a11y);
  },

  /**
   * Sustained hull light for the unified plasma stream. The family path below reads the fleet
   * record's driveState, which never leaves zero while the plasma stream draws the player's
   * exhaust (its fleet sockets are deliberately emptied so the two systems cannot double-draw).
   * Left as-is, the bell owed a hull light that could never exist — the owner's "thruster base
   * would be brighter" — so this derives everything from the stream's own live envelope and
   * exact nozzle instead: brighter with the smoothed drive, hotter on boost, engine-plume colour.
   */
  _syncPlayerPlasmaStreamLight(player) {
    const energy = this._energy;
    const stream = energy && energy.plasmaStream;
    if (!stream || typeof stream.eventLightSource !== 'function') return false;
    this._plumeLightRelease ||= () => this._releasePlayerPlumeEventLight();
    const release = this._plumeLightRelease;
    if (!player || !player.alive || player.type !== 'ship'
      || (player.flags && player.flags.docked)) {
      return release();
    }
    // Same authored-boundary gate as the family path: no published hull, no engine to glow —
    // without this an invisible ship parks a live point light on whatever it is docked at.
    const viewRoot = player.view && player.view.root;
    const visualRoot = viewRoot && viewRoot.userData && viewRoot.userData.authoredVisualRoot;
    if (typeof visualRoot === 'string' && visualRoot.startsWith('none-')) return release();
    const src = stream.eventLightSource();
    if (!src) return release();
    const a11y = resolveVfxAccessibilityProfile(this.state && this.state.settings);
    const peakScale = a11y && Number.isFinite(a11y.eventLightPeakScale)
      ? a11y.eventLightPeakScale : 1;
    if (!(peakScale > 0)) return release();
    const drive = Math.max(0, Math.min(1.4, src.drive || 0));
    const norm = Math.max(0, Math.min(1, (drive - 0.06) / 0.94));
    const boost = Math.max(0, Math.min(1, src.boost || 0));
    // CX-086: no thruster light without force.
    if (drive <= 0.02 && boost <= 0.02) return release();
    // Reduced-flash convention shared with the family presentation path (eventLightScale 0.25).
    const flashGate = (this._productionThrusterA11y && this._productionThrusterA11y.reducedFlash)
      ? 0.25 : 1;
    // `ramp` is the stream's chamber-heat ramp: the hull light lights and fades with the bell
    // instead of snapping on/off at ~24% of its brightness the frame the spool crosses a threshold.
    const lightRamp = Number.isFinite(src.ramp) ? Math.max(0, Math.min(1, src.ramp)) : 1;
    const intensity = Math.min(2.6,
      2.6 * (0.24 + 0.76 * norm) * (1 + boost * 0.28) * flashGate * peakScale * lightRamp);
    if (intensity <= 0.02) return release();
    const rgb = this._plumeCoreRgbScratch
      || (this._plumeCoreRgbScratch = { r: 0.38, g: 0.78, b: 1 });
    enginePlumeCoreRgbInto(getEngineProfileBase(this._engineProfileIdFor(player)), rgb);
    // CX-050 / CX-086: when flying low over a deck (e.g. Swarm Foundry floor at y = -24), extend
    // the heat-coloured plume light range so it visibly lands on and lights the deck below.
    let range = 10.5 * (0.5 + 0.5 * norm);
    const floorLaw = arenaFloorLawFor(this.state && this.state.run && this.state.run.arenaId);
    const floorY = floorLaw && Number.isFinite(floorLaw.floorTopY) ? floorLaw.floorTopY : null;
    if (floorY !== null) {
      const clearance = (src.y + 1.0) - floorY;
      if (clearance > 0 && clearance <= 48) {
        const deckReach = clearance + 18 * (0.55 + 0.45 * norm + 0.2 * boost);
        if (deckReach > range) range = deckReach;
        // Shift slightly toward white-hot core when boosting over deck
        if (boost > 0.05) {
          const hot = boost * 0.32;
          rgb.r = rgb.r + (1 - rgb.r) * hot;
          rgb.g = rgb.g + (0.98 - rgb.g) * hot;
          rgb.b = rgb.b + (0.95 - rgb.b) * hot;
        }
      }
    }
    return this._upsertPlayerPlumeEventLight({
      // `_upsertPlayerPlumeEventLight` rejects any source without `alive`; this object never carried it,
      // so the plasma stream's hull light was released every frame (the three event-light tests were
      // red on master for exactly this reason).
      alive: true,
      x: src.x,
      y: src.y + 1.0,
      z: src.z,
      r: rgb.r,
      g: rgb.g,
      b: rgb.b,
      intensity,
      range,
    });
  },

  _syncPlayerPlumeEventLight(player) {
    const energy = this._energy;
    if (energy && energy.plasmaStream) return this._syncPlayerPlasmaStreamLight(player);
    const fleet = energy && energy.fleet;
    if (!fleet || !player || !player.alive || player.type !== 'ship'
      || (player.flags && player.flags.docked)) {
      this._releasePlayerPlumeEventLight();
      return false;
    }
    const record = fleet.findShip(player.id);
    if (!record || !record.alive || !record.isPlayer || record.socketCount < 1
      || record.entityId !== player.id) {
      this._releasePlayerPlumeEventLight();
      return false;
    }
    // An authored boundary that has not published a hull has no engine to glow. Its sockets fall
    // back to the entity pose, so without this gate an invisible ship still parks a live point
    // light under whatever it is docked at — the "light strobing the station" defect.
    const viewRoot = player.view && player.view.root;
    const visualRoot = viewRoot && viewRoot.userData && viewRoot.userData.authoredVisualRoot;
    if (typeof visualRoot === 'string' && visualRoot.startsWith('none-')) {
      this._releasePlayerPlumeEventLight();
      return false;
    }
    const driveState = record.driveState;
    const drive = driveState && Number.isFinite(driveState.plumeDrive)
      ? Math.max(0, driveState.plumeDrive) : 0;
    const boost = driveState && Number.isFinite(driveState.boostBlend)
      ? Math.max(0, driveState.boostBlend) : 0;
    if (drive <= 0.02 && boost <= 0.02) {
      this._releasePlayerPlumeEventLight();
      return false;
    }
    // Capacity growth can replace a family's ContinuousPlumeSystem during endFrame. Always
    // reacquire it from the record rather than trusting energy.plumeSystem's earlier alias.
    const plume = fleet.familyPlume(record.profileId);
    const eventLights = plume && plume.eventLights;
    const presentation = plume && plume.pool && plume.pool._presentation;
    if (!eventLights || !presentation || !record.sockets[0]) {
      this._releasePlayerPlumeEventLight();
      return false;
    }
    energy.plumeSystem = plume;
    const snapshot = eventLights.updateMain(
      drive,
      record.sockets[0],
      presentation.eventLightScale,
      boost,
    );
    return this._upsertPlayerPlumeEventLight(snapshot && snapshot.lights && snapshot.lights[0]);
  },

  // `viaBodyQuery`: the fleet (non-hero) callers read nozzles through the body query; the player's
  // hero plasma stream keeps its own socket-object path (it never passes the flag).
  _writeProductionPlumeSockets(player, viaBodyQuery = false) {
    const queried = viaBodyQuery && typeof this._queryBodySockets === 'function'
      ? this._queryBodySockets(player, BODY_SOCKET_ROLES.PLUME) : null;
    const authored = queried || this._trailSocketObjects(player);
    const view = queried ? null : (player && player.view);
    const count = Math.min(this._productionPlumeSockets.length, Math.max(1, authored.length));
    this._productionPlumeSocketView.length = count;
    for (let i = 0; i < count; i++) {
      const out = this._productionPlumeSockets[i];
      this._productionPlumeSocketView[i] = out;
      let pose = null;
      if (authored[i]) pose = this._trailSocketPoseFromObject(authored[i], view);
      else if (i === 0) {
        // A queried body with no authored nozzle goes straight to the census chain (named socket,
        // then the hull-back pose below) — never a view walk.
        pose = queried ? namedTrailSocketPose(this, player, modelTruthPlumeSocketName(player))
          : this._trailSocketWorldPose(player, viaBodyQuery);
      }
      if (pose) {
        const local = this._toLocalXZ(pose.x, pose.z, this._spawnLocalXZ);
        out.x = local.x;
        out.y = pose.y;
        out.z = local.z;
        // Shader extends along -axis. Authored socket forward is exhaust direction.
        out.ax = -pose.forwardX;
        out.ay = -pose.forwardY;
        out.az = -pose.forwardZ;
      } else {
        const cf = Math.cos(player.rot || 0);
        const sf = Math.sin(player.rot || 0);
        const back = (player.radius || 4) * 0.85;
        const local = this._toLocalXZ(player.pos.x - cf * back, player.pos.z - sf * back, this._spawnLocalXZ);
        out.x = local.x;
        out.y = 0;
        out.z = local.z;
        out.ax = cf;
        out.ay = 0;
        out.az = sf;
      }
    }
    return count;
  },

  /**
   * CX-086: Least-squares commanded-force thruster allocation for any ship (player or enemy).
   * Presentation-only, allocation-free (writes into `out`).
   */
  _allocateShipThrusters(e, actuatorsOverride = null, out = this._thrusterAllocScratch) {
    if (!e || !e.pos) return null;
    const pose = this._rcsPoseScratch;
    pose.x = Number.isFinite(e.pos.x) ? e.pos.x : 0;
    pose.z = Number.isFinite(e.pos.z) ? e.pos.z : 0;
    pose.rot = Number.isFinite(e.rot) ? e.rot : 0;
    pose.radius = Number.isFinite(e.radius) && e.radius > 0 ? e.radius : 6;
    const actuators = actuatorsOverride !== null ? actuatorsOverride : this._actuatorsFor(e);
    const scale = this._rcsScaleFor(e._flightFrame);
    const pull = detectExternalPull(
      this.state,
      e,
      this._powerFx && this._powerFx.activeStakes,
      this._thrusterPullScratch,
    );
    const wrench = buildCommandedWrench(
      actuators,
      scale,
      {
        boosting: !!(e.flags && e.flags.boosting),
        rot: pose.rot,
        externalPull: pull,
      },
      this._thrusterWrenchScratch,
    );
    const layout = resolveHullThrusterLayout(e);
    return allocateThrusters(layout, wrench, pose, out);
  },

  _updateProductionRcs(player, dt, a11y) {
    const energy = this._energy;
    if (!energy) return;
    let playerRcsSystem = null;
    if (isCeresWorkfleetPropulsion(player)) {
      this._energy?.retroVolume?.reset();
      this._energy?.rcsSystem?.reset();
    } else {
      const actuators = this._actuatorsFor(player);
      const alloc = player ? this._allocateShipThrusters(player, actuators) : null;
      // Retro is a sustained bow jet and does not need the impulse RCS system. Lighting it only
      // after playerRcsSystem() resolved is how reverse demand could sit at 55 while the jets stayed dark.
      this._updateRetroVolume(player, actuators, dt, a11y, alloc);
      // Player RCS rides the active family system (corner quads from least-squares allocation).
      const rcsSystem = (energy.fleet && energy.fleet.playerRcsSystem()) || energy.rcsSystem;
      if (rcsSystem) {
        playerRcsSystem = rcsSystem;
        energy.rcsSystem = rcsSystem;
        energy.rcsCooldown = Math.max(0, energy.rcsCooldown - dt);
        // player can be absent between death and respawn while the family system still reports
        // actuators for it (_actuatorsFor treats a null entity as the player) — no pose, no firing.
        if (alloc && player && energy.rcsCooldown <= 0 && alloc.rcsPeak > THRUSTER_DEADBAND) {
          let fired = 0;
          for (let i = 0; i < alloc.litCount && fired < this._rcsOrigins.length; i++) {
            const jet = alloc.firings[i];
            if (!(jet.intensity > THRUSTER_DEADBAND)) continue;
            // Main and bow retro are sustained jets drawn by PlasmaStream / PlayerRetroJets.
            if (jet.role === THRUSTER_ROLES.MAIN
              || jet.role === THRUSTER_ROLES.RETRO_PORT
              || jet.role === THRUSTER_ROLES.RETRO_STARBOARD) continue;
            const origin = this._rcsOrigins[fired];
            const axis = this._rcsAxes[fired];
            const authoredSocket = thrusterSocketFor(this, player, jet.role);
            if (!this._writeRcsSocketPose(authoredSocket, origin, axis, socketViewFor(authoredSocket, player))) {
              const local = this._toLocalXZ(jet.x, jet.z, this._spawnLocalXZ);
              origin[0] = local.x; origin[1] = 0; origin[2] = local.z;
              axis[0] = jet.dirX; axis[1] = 0; axis[2] = jet.dirZ;
            }
            rcsSystem.fire(origin, axis, jet.intensity);
            fired++;
          }
          if (fired > 0) energy.rcsCooldown = a11y.reducedMotion ? 0.18 : 0.11;
        }
      }
    }
    this._updateEnemyAllocatedThrusters(player, dt, a11y, playerRcsSystem);
    // Update every active family RCS pool ONCE per frame after both player and enemy firings
    // have been queued, so newly fired impulses appear on the same frame with zero double-step.
    if (playerRcsSystem) playerRcsSystem.update(dt, a11y);
    const families = energy.fleet && energy.fleet.families;
    if (families) {
      for (let i = 0; i < families.length; i++) {
        const famRcs = families[i].rcs;
        if (!famRcs || famRcs === playerRcsSystem) continue;
        const pool = famRcs.pool;
        let hasLive = !!(pool && pool.activeImpulseCount > 0) || !!(famRcs.group && famRcs.group.visible);
        if (!hasLive && pool && pool.impulses) {
          for (let k = 0; k < pool.impulses.length; k++) {
            if (pool.impulses[k].alive) { hasLive = true; break; }
          }
        }
        if (hasLive) famRcs.update(dt, a11y);
      }
    }
  },

  /**
   * CX-086: Apply the exact same commanded-force thruster allocator to visible enemy hulls so
   * enemy intent reads visually (e.g. a Lancer's bow thrusters firing as it brakes to line up,
   * corner RCS quads firing into turns, and engines straining against wells/tow/Pin).
   */
  _updateEnemyAllocatedThrusters(player, dt, a11y, alreadyUpdatedRcs) {
    const energy = this._energy;
    const fleet = energy && energy.fleet;
    const list = this._trailCandidates;
    if (!fleet || !list || !list.length) return;
    const cds = this._enemyRcsCooldowns || (this._enemyRcsCooldowns = new Map());
    const rcsInterval = a11y && a11y.reducedMotion ? 0.22 : 0.13;
    const ctx = this._trailContext();
    const screenChecks = this._trailScreenChecks();
    const frameDt = Math.max(0, Math.min(0.1, Number.isFinite(dt) ? dt : 0));

    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (!e || !e.alive || e.type !== 'ship' || isCeresWorkfleetPropulsion(e)) continue;
      if (player && e.id === player.id) continue;
      if (e.flags && e.flags.docked) continue;
      if (!npcPropulsionVisible(this.state, e, this._scene)) continue;
      const tier = this._resolveTrailTier(e, ctx, screenChecks);
      if (tier === TRAIL_TIER.SKIP) continue;

      const alloc = this._allocateShipThrusters(e);
      if (!alloc || alloc.litCount === 0) continue;

      // Enemy bow retro jets: visible for EVERY braking or pull-fighting enemy hull (including
      // ships admitted to FamilyProductionFleet, which previously skipped bow retros).
      if (alloc.retroPortActivation > THRUSTER_DEADBAND || alloc.retroStarboardActivation > THRUSTER_DEADBAND) {
        if (!this._overflowJets) this._ensureOverflowJets();
        for (let j = 0; j < alloc.litCount; j++) {
          const f = alloc.firings[j];
          if (f.role === THRUSTER_ROLES.RETRO_PORT) {
            this._admitOverflowReverseJet(e, 'reverse-left', f.activation, f);
          } else if (f.role === THRUSTER_ROLES.RETRO_STARBOARD) {
            this._admitOverflowReverseJet(e, 'reverse-right', f.activation, f);
          }
        }
      }

      // Enemy corner RCS quads: fired into the ship's family RcsImpulseSystem (same CX-051 cone language).
      if (alloc.rcsPeak > THRUSTER_DEADBAND) {
        const prevCd = cds.get(e.id) || 0;
        const nextCd = prevCd - frameDt;
        if (nextCd <= 0) {
          const profileId = this._engineProfileIdFor(e);
          const famRcs = typeof fleet.familyRcs === 'function' ? fleet.familyRcs(profileId) : null;
          if (famRcs) {
            let fired = 0;
            for (let j = 0; j < alloc.litCount && fired < this._rcsOrigins.length; j++) {
              const f = alloc.firings[j];
              if (f.role === THRUSTER_ROLES.MAIN
                || f.role === THRUSTER_ROLES.RETRO_PORT
                || f.role === THRUSTER_ROLES.RETRO_STARBOARD) continue;
              const origin = this._rcsOrigins[fired];
              const axis = this._rcsAxes[fired];
              const authoredSocket = thrusterSocketFor(this, e, f.role);
              if (!this._writeRcsSocketPose(authoredSocket, origin, axis, socketViewFor(authoredSocket, e))) {
                const local = this._toLocalXZ(f.x, f.z, this._spawnLocalXZ);
                origin[0] = local.x; origin[1] = 0; origin[2] = local.z;
                axis[0] = f.dirX; axis[1] = 0; axis[2] = f.dirZ;
              }
              famRcs.fire(origin, axis, f.intensity);
              fired++;
            }
            if (fired > 0) cds.set(e.id, rcsInterval);
          }
        } else {
          cds.set(e.id, nextCd);
        }
      }
    }

    if (cds.size > 128) cds.clear();
  },

  /**
   * Continuous bow retro exhaust, driven straight off least-squares allocated bow demand
   * (braking AND fighting a forward external pull).
   *
   * Runs every frame rather than on the impulse cooldown, so holding the brake holds a lit jet and
   * releasing it lets the jet die, which is what the input actually is.
   */
  _updateRetroVolume(player, actuators, dt, a11y, allocation = null) {
    const energy = this._energy;
    const volume = energy && energy.retroVolume;
    if (!volume) return;
    if (!player || !player.pos) {
      this._retroBrakeEngaged = false;
      volume.reset();
      return;
    }
    if (typeof volume.configure === 'function') {
      volume.configure(this._engineProfileIdFor(player), player.radius);
    }

    const pose = this._rcsPoseScratch;
    pose.x = player.pos && Number.isFinite(player.pos.x) ? player.pos.x : 0;
    pose.z = player.pos && Number.isFinite(player.pos.z) ? player.pos.z : 0;
    pose.rot = player.rot || 0;
    pose.radius = player.radius || 6;

    let alloc = allocation;
    if (!alloc && actuators) {
      if (typeof this._allocateShipThrusters === 'function') {
        alloc = this._allocateShipThrusters(player, actuators);
      } else {
        const wrench = buildCommandedWrench(
          actuators,
          typeof this._rcsScaleFor === 'function' ? this._rcsScaleFor(player._flightFrame) : null,
          { boosting: !!(player.flags && player.flags.boosting), rot: pose.rot },
          this._thrusterWrenchScratch,
        );
        alloc = allocateThrusters(
          resolveHullThrusterLayout(player),
          wrench,
          pose,
          this._thrusterAllocScratch,
        );
      }
    }

    // Same rule as the main bell in _engineDriveFor: a thrusting carve projects backwards onto the
    // hull axis, but with forward held that is the turn, not a brake, so the bow pair stays cold
    // unless the ship is actively fighting a forward external pull.
    const input = this.state.input;
    const fightingPull = !!(alloc && alloc.fightingPull);
    const pilotHoldsDrive = !fightingPull
      && !!(input && Number.isFinite(input.moveZ) && input.moveZ > 0.05
      && !(actuators && actuators.pilotBrake));

    const view = this._retroSocketView;
    view.length = 0;
    let peak = 0;
    if (alloc && !pilotHoldsDrive && alloc.retroPeak > THRUSTER_DEADBAND) {
      for (let i = 0; i < alloc.litCount && view.length < this._retroSockets.length; i++) {
        const jet = alloc.firings[i];
        if (jet.role !== THRUSTER_ROLES.RETRO_PORT && jet.role !== THRUSTER_ROLES.RETRO_STARBOARD) continue;
        if (!(jet.activation > THRUSTER_DEADBAND)) continue;
        const retroRole = jet.role === THRUSTER_ROLES.RETRO_PORT ? 'reverse-left' : 'reverse-right';
        const sock = this._retroSockets[view.length];
        const authoredSocket = thrusterSocketFor(this, player, retroRole === 'reverse-left'
          ? BODY_SOCKET_ROLES.RETRO_PORT : BODY_SOCKET_ROLES.RETRO_STARBOARD);
        let usedAuthored = false;
        if (authoredSocket) {
          usedAuthored = this._writeRetroSocketPose(authoredSocket, sock, socketViewFor(authoredSocket, player));
        }
        if (!usedAuthored) {
          const local = this._toLocalXZ(jet.x, jet.z, this._spawnLocalXZ);
          sock.x = local.x;
          sock.y = 0;
          sock.z = local.z;
          // Socket convention: `a` points opposite the exhaust, and the plume grows along -a.
          sock.ax = -jet.dirX;
          sock.ay = 0;
          sock.az = -jet.dirZ;
        }
        sock.role = retroRole;
        view.push(sock);
        if (jet.activation > peak) peak = jet.activation;
      }
    }

    if (!view.length) {
      this._retroBrakeEngaged = false;
      // Release tail: the demand is gone but the spool may still be winding down. Rebuild the
      // bow pose under the hull's CURRENT transform so the pair shrinks in place on the ship
      // instead of being left hanging at the world spot where the brake let go (B10).
      const spool = Number.isFinite(volume.spool) ? volume.spool : 0;
      if (this._retroHeldCount > 0 && spool > 0) {
        const cf = Math.cos(pose.rot || 0);
        const sf = Math.sin(pose.rot || 0);
        const shipLocal = this._toLocalXZ(pose.x, pose.z, this._spawnLocalXZ);
        for (let i = 0; i < this._retroHeldCount; i++) {
          const held = this._retroHeldSockets[i];
          const sock = this._retroSockets[i];
          const mounted = thrusterSocketFor(this, player, held.role === 'reverse-left'
            ? BODY_SOCKET_ROLES.RETRO_PORT : BODY_SOCKET_ROLES.RETRO_STARBOARD);
          if (!this._writeRetroSocketPose(mounted, sock, socketViewFor(mounted, player))) {
            sock.x = shipLocal.x + held.lx * cf - held.lz * sf;
            sock.y = held.ly || 0;
            sock.z = shipLocal.z + held.lx * sf + held.lz * cf;
            sock.ax = held.lax * cf - held.laz * sf;
            sock.ay = 0;
            sock.az = held.lax * sf + held.laz * cf;
          }
          view.push(sock);
        }
        const cam = this.state.render && this.state.render.camera;
        if (cam) volume.setCamera(cam);
        applyPlayerRetroVolume(volume, view, 0, dt, a11y, this._retroParams);
        return;
      }
      volume.reset();
      this._retroBrakeEngaged = false;
      return;
    }

    // Retain the live pose in ship-local space for the release tail: store the socket's offset
    // from the hull origin and its axis rotated by -rot, so the tail can rebuild it wherever
    // the hull has moved (or turned) by the time demand dies.
    this._retroHeldCount = Math.min(view.length, this._retroHeldSockets.length);
    if (this._retroHeldCount > 0) {
      const cf = Math.cos(pose.rot || 0);
      const sf = Math.sin(pose.rot || 0);
      const shipLocal = this._toLocalXZ(pose.x, pose.z, this._spawnLocalXZ);
      for (let i = 0; i < this._retroHeldCount; i++) {
        const dst = this._retroHeldSockets[i];
        const src = view[i];
        const dx = src.x - shipLocal.x;
        const dz = src.z - shipLocal.z;
        dst.lx = dx * cf + dz * sf;
        dst.ly = src.y;
        dst.lz = -dx * sf + dz * cf;
        dst.lax = src.ax * cf + src.az * sf;
        dst.laz = -src.ax * sf + src.az * cf;
        dst.role = src.role;
      }
    }

    // The actuator supplies the real counter-force. A short view displacement at deliberate
    // high-speed engagement makes the hull's initial change of acceleration readable without
    // adding an unphysical velocity impulse or changing the ship's stopping distance.
    const vx = Number.isFinite(player.vel?.x) ? player.vel.x : 0;
    const vz = Number.isFinite(player.vel?.z) ? player.vel.z : 0;
    const speed = Math.hypot(vx, vz);
    const deliberateBrake = !!(actuators && actuators.pilotBrake && peak > 0.18 && speed > 20);
    if (deliberateBrake && !this._retroBrakeEngaged && !(a11y && a11y.reducedMotion)) {
      const ctrl = this.state.render && this.state.render.cameraCtrl;
      if (ctrl && typeof ctrl.pushZoom === 'function') ctrl.pushZoom(-0.014, 0.32);
      if (ctrl && typeof ctrl.impactKick === 'function') ctrl.impactKick(-vx, -vz, 0.34, 'boost');
    }
    this._retroBrakeEngaged = deliberateBrake;

    const cam = this.state.render && this.state.render.camera;
    if (cam) volume.setCamera(cam);

    // Envelope: PLAYER_RETRO_VOLUME_RECIPE (stubby jet). applyPlayerRetroVolume → volume.update(dt, view, params).
    applyPlayerRetroVolume(volume, view, peak, dt, a11y, this._retroParams);
  },

  _hideEnergyPlumes() {
    // Already cold after a prior quiet hide: skip plasma/retro/fleet.reset churn.
    // Wake paths (_updateEnergy maybe-awake / plume/massline relevant) clear _energyQuietHidden.
    if (this._energyQuietHidden) return;
    this._releasePlayerPlumeEventLight();
    const energy = this._energy;
    if (!energy) {
      this._energyQuietHidden = true;
      return;
    }
    if (energy.ceresWorkfleet) energy.ceresWorkfleet.reset();
    energy.latchNine?.reset();
    if (energy.plasmaStream) energy.plasmaStream.reset();
    if (energy.retroVolume) energy.retroVolume.reset();
    if (energy.fleet) energy.fleet.reset();
    else {
      if (energy.plumeSystem) energy.plumeSystem.reset();
      if (energy.rcsSystem) energy.rcsSystem.reset();
    }
    energy.plumeDrive = 0;
    energy.boostBlend = 0;
    energy.rcsCooldown = 0;
    // Production plume is hidden — never leave sticky ownership suppressing fallback trails.
    this._clearProductionOwnership();
    this._energyQuietHidden = true;
  },

  _resetEnergyForBoundary() {
    this._energyQuietHidden = false;
    this._hideEnergyPlumes();
    this._energyPlumeWasRelevant = false;
    if (this._energy && this._energy.ribbon) this._energy.ribbon.visible = false;
  },

  _updateEnergyMassline(dt) {
    const { ribbon } = this._energy;
    const player = this.state.entities && this.state.entities.get(this.state.playerId);
    if (!player || !player.alive) { ribbon.visible = false; return; }
    // Find an active attachment owned or targeted by the player to render the ribbon along.
    const attachments = this.state.combat && this.state.combat.attachments && this.state.combat.attachments.byId;
    let att = null;
    if (attachments) {
      for (const key in attachments) {
        const a = attachments[key];
        // Player-OWNED tethers are drawn by the segmented tether cable (sag/whip/strain) — the
        // straight HDR ribbon here would double-draw as a stiff stick on top of it. The ribbon
        // still covers attachments where the player is the TARGET (something latched onto us).
        if (a.state === 'active' && a.ownerId === player.id && this._tetherCable) continue;
        if (a.state === 'active' && (a.ownerId === player.id || a.targetId === player.id)) { att = a; break; }
      }
    }
    if (!att) { ribbon.visible = false; return; }
    const other = this.state.entities.get(att.ownerId === player.id ? att.targetId : att.ownerId);
    if (!other || !other.alive) { ribbon.visible = false; return; }
    const dx = other.pos.x - player.pos.x, dz = other.pos.z - player.pos.z;
    const dist = Math.hypot(dx, dz);
    if (!(dist > 0.5)) { ribbon.visible = false; return; }
    const pLocal = this._toLocalXZ(player.pos.x, player.pos.z, this._spawnLocalXZ);
    ribbon.position.set(pLocal.x, 0, pLocal.z);
    // The authored cylinder extends from local 0 to +Z; rotate that axis onto the other endpoint.
    ribbon.rotation.y = Math.atan2(dx, dz);
    ribbon.scale.set(1, 1, dist);
    ribbon.visible = true;
    // Tension from the massline controller telemetry (set by attachments.js); overload drives the
    // chatter + color shift baked into the energy shader via the pulse uniform.
    const ml = att.masslineTelemetry;
    const tension = ml ? Math.min(1, ml.tensionFraction || 0) : 0;
    const overload = !!(ml && ml.overloadRatio > 1);
    const core = ribbon.userData.energyCore;
    const halo = ribbon.userData.energyHalo;
    const intensity = 2.2 + tension * 2.4 + (overload ? 1.8 : 0);
    const radianceScale = this._bloomRadianceScale();
    const masslineA11y = resolveMasslineAccessibilityPolicy(this.state && this.state.settings);
    // Radiance is free to run above 1 (that is what makes a core clip to white); COVERAGE is not —
    // an alpha above ~0.8 on an additive volume stops reading as a volume and starts reading as a
    // painted decal. Clamp the two independently.
    const opacityScale = Math.min(1.35, Math.sqrt(radianceScale));
    const pulseTime = masslineA11y.animatePulse ? this._t : 0;
    if (core) updateEnergyMaterial(core.material, {
      time: pulseTime,
      intensity: intensity * radianceScale * masslineA11y.radianceScale,
      opacity: 0.42 * opacityScale * masslineA11y.opacityScale,
      pulse: (1.0 + tension * 0.9) * masslineA11y.pulseScale,
    });
    if (halo) updateEnergyMaterial(halo.material, {
      time: pulseTime,
      intensity: intensity * 0.35 * radianceScale * masslineA11y.radianceScale,
      opacity: 0.11 * opacityScale * masslineA11y.opacityScale,
      pulse: (1.0 + tension * 0.6) * masslineA11y.pulseScale,
    });
  },

  _disposeEnergy() {
    this._releasePlayerPlumeEventLight();
    this._openingPlayerPlasmaWarmOwner = null;
    invokeVfxDisposer(this._openingPlayerPlasma, 'opening player plasma');
    this._openingPlayerPlasma = null;
    if (!this._energy) return;
    this._energy.ceresWorkfleet?.dispose();
    this._energy.latchNine?.dispose();
    if (this._energy.plasmaStream) {
      this._energy.plasmaStream.dispose();
      this._energy.plasmaStream = null;
    }
    if (this._energy.retroVolume) {
      this._energy.retroVolume.dispose();
      this._energy.retroVolume = null;
    }
    if (this._energy.fleet) {
      this._energy.fleet.dispose();
    } else {
      const plumeSystem = this._energy.plumeSystem;
      const rcsSystem = this._energy.rcsSystem;
      if (plumeSystem && plumeSystem.group && plumeSystem.group.parent) plumeSystem.group.parent.remove(plumeSystem.group);
      if (rcsSystem && rcsSystem.group && rcsSystem.group.parent) rcsSystem.group.parent.remove(rcsSystem.group);
      if (plumeSystem) plumeSystem.dispose();
      if (rcsSystem) rcsSystem.dispose();
    }
    if (this._energy.ribbon && this._energy.ribbon.parent) this._energy.ribbon.parent.remove(this._energy.ribbon);
    disposeEnergyVolumeMaterials(this._energy.ribbon);
    if (this._energy.ribbonGeo) this._energy.ribbonGeo.dispose();
    this._energy = null;
    this._energyQuietHidden = false;
    this._clearProductionOwnership();
  },

  // ---------------------------------------------------------------------------------------------
  // RCS truth (ledger RC-3): the renderer consumes SIGNED actuator demand.
  //
  // Slice 0 published the demand; nothing read it. Presentation kept guessing nozzles from input
  // keys, so a turn fired both bow retros and every jet the pilot did not personally command —
  // assist drift-kill, autopilot manoeuvres, governor counter-thrust — was invisible. These three
  // methods are the consumer half. They add no physics and re-derive nothing: the sign, the
  // per-nozzle magnitudes and the drive-state flags all arrive from the telemetry seam.
  // ---------------------------------------------------------------------------------------------

  /** Per-drive normalization denominators, cached by driveId (the catalogue is immutable). */
  _rcsScaleFor(frame) {
    const driveId = frame && typeof frame.driveId === 'string' ? frame.driveId : null;
    return driveId && this._rcsScaleCache.get(driveId) || this._rcsDefaultScale;
  },

  /** Signed applied-acceleration truth published by flightV3; presentation never re-simulates physics. */
  _actuatorsFor(e) {
    const state = this.state;
    // INF-046 — the propulsion kernel publishes applied acceleration into EVERY stepped
    // entity's _flightFrame, so nozzle truth is no longer player-only. The player keeps the
    // richer runtime telemetry (manual/assist provenance); an NPC reads its own frame.
    // Returning the player's block for an NPC would light the wrong ship's nozzles.
    const isPlayer = !e || state.playerId == null || e.id === state.playerId;
    if (isPlayer) {
      const runtime = state.flightRuntime;
      const telemetry = runtime && runtime.telemetry;
      if (telemetry && telemetry.actuators) return telemetry.actuators;
    }
    const frame = e && e._flightFrame;
    if (frame && frame.actuators && Number.isFinite(frame.actuators.reverse)) return frame.actuators;
    const acc = frame && frame.acceleration;
    const scratch = this._actuatorScratch;
    if (!scratch || !acc) return null;
    const rot = e.rot || 0;
    const fx = Math.cos(rot);
    const fz = Math.sin(rot);
    const forward = (acc.x || 0) * fx + (acc.z || 0) * fz;
    scratch.main = forward > 0 ? forward : 0;
    scratch.reverse = forward < 0 ? -forward : 0;
    scratch.lateral = (acc.x || 0) * -fz + (acc.z || 0) * fx;
    scratch.yaw = Number.isFinite(frame.angularAcceleration) ? frame.angularAcceleration : 0;
    return scratch;
  },

  _engineDriveFor(e, out = this._driveScratch) {
    if (!out) {
      out = this._driveScratch = {
        drive: 0, throttle: 0, speed: 0, speedDrive: 0, boost: 0,
        cruise: 0, reverse: 0, retroOnly: false, brake: 0,
        hullFrac: 1, paceStretch: 1,
      };
    }
    if (!e || isCeresWorkfleetPropulsion(e)) {
      out.drive = 0; out.throttle = 0; out.speed = 0; out.speedDrive = 0; out.boost = 0;
      out.cruise = 0; out.reverse = 0; out.retroOnly = false; out.brake = 0;
      out.dashFired = false;
      out.paceStretch = 1;
      return out;
    }
    const frame = e._flightFrame || {};
    const vx = e.vel && Number.isFinite(e.vel.x) ? e.vel.x : 0;
    const vz = e.vel && Number.isFinite(e.vel.z) ? e.vel.z : 0;
    const speed = Math.hypot(vx, vz);
    const maxFromEntity = Number.isFinite(e.maxSpeed) ? e.maxSpeed : 0;
    const maxFromFrame = Number.isFinite(frame.maxSpeed) ? frame.maxSpeed : 0;
    const maxSpeed = Math.max(1, maxFromEntity || maxFromFrame || 120);
    let throttle = 0;
    if (Number.isFinite(frame.throttle)) throttle = Math.max(0, Math.min(1.15, frame.throttle));
    else if (Number.isFinite(frame.commandedThrottle)) throttle = Math.max(0, Math.min(1.15, frame.commandedThrottle));
    // Pilot forward command (player only). Kept separate from physics main so a speed governor
    // that zeros applied force after boost cannot extinguish nozzle VFX while W is still held.
    let pilotForward = 0;
    if (e.id === this.state.playerId) {
      const inp = this.state.input;
      if (inp && Number.isFinite(inp.moveZ) && inp.moveZ > 0) {
        pilotForward = Math.min(1.15, inp.moveZ);
        throttle = Math.max(throttle, pilotForward);
      }
    }
    // Prefer actual main force when the drive is producing it (assist/autopilot included).
    // When physics main is zero but the pilot still commands forward, keep pilot throttle so
    // post-boost / at-ceiling coast does not blank the thruster until the player turns.
    const actuators = this._actuatorsFor(e);
    const md = mainDriveDemand(
      actuators,
      this._rcsScaleFor(frame),
      this._mainDriveDemandScratch,
    );
    const reverse = md ? Math.max(0, md.reverse || 0) : Math.max(0, actuators && actuators.reverse || 0);
    // A velocity-vectoring carve swings the velocity ahead of the nose, so the net acceleration
    // (pure centripetal, speed held) projects backwards onto the hull axis and reads as retro
    // demand. With the pilot holding forward that is not a brake: the main jet blanked for the
    // whole of every thrusting turn. Only the pilot's own brake darkens the bell while W is held.
    const pilotHoldsDrive = pilotForward > 0.05 && !(actuators && actuators.pilotBrake);
    const retroOnly = !!(md && md.retroOnly) && !pilotHoldsDrive;
    if (md) {
      if (retroOnly || (reverse > 0.05 && !pilotHoldsDrive)) {
        throttle = md.main;
      } else if (md.main > 0.001) {
        throttle = md.main;
      } else if (pilotForward > 0.05) {
        throttle = Math.max(throttle, pilotForward);
      } else {
        throttle = md.main;
      }
    }
    const cf = Math.cos(e.rot || 0);
    const sf = Math.sin(e.rot || 0);
    const forwardSpeed = Number.isFinite(frame.forwardSpeed) ? frame.forwardSpeed : (vx * cf + vz * sf);
    let forwardDrive = Math.min(1.1, Math.max(0, forwardSpeed) / Math.max(35, maxSpeed * 0.75));
    let speedDrive = Math.min(1, speed / Math.max(40, maxSpeed * 0.75));
    // A ship on its retros has a cold main nozzle. Any leftover speed-derived glow still draws the
    // 17 WU cruise jet (driveLengthFloor) and reads as thrusting into the brake. The bow pair is
    // the brake picture; the main bell goes dark.
    if (retroOnly) { forwardDrive = 0; speedDrive = 0; }
    let boost = e.flags && e.flags.boosting ? 1 : 0;
    const cruising = e.id === this.state.playerId
      && this.state.player
      && this.state.player.cruise
      && this.state.player.cruise.phase === 'cruising';
    const cruise = cruising ? 1 : 0;
    // Brake continuum: residual forward heat while reverse/no throttle at speed.
    // Never mark brake while the pilot is still commanding forward thrust.
    let brake = 0;
    if (retroOnly || reverse > 0.05) brake = Math.min(1, 0.35 + speedDrive * 0.65);
    else if (pilotForward <= 0.05 && throttle < 0.08 && speedDrive > 0.2) {
      brake = Math.min(1, speedDrive * 0.55);
    }
    let drive = Math.min(1.35, Math.max(throttle, forwardDrive * 0.85, speedDrive * 0.40) + boost * 0.45);
    if (retroOnly) drive = 0;
    // Floor: while the pilot is commanding forward thrust, never let residual drive fall into the
    // idle/sleep band that blanks nozzle VFX (then only reappears when turning re-wakes the path).
    if (pilotForward > 0.05 && !retroOnly) {
      drive = Math.max(drive, Math.min(1.15, pilotForward * 0.9 + boost * 0.2));
      brake = 0;
    }
    // Dead thruster look when presentation marks drive-disabled / tumbling thrash fade-out.
    // boost must be `let` — deadThruster path multiplies it in place for the out.boost write.
    const tumblePres = e.presentation && e.presentation.tumble;
    if (tumblePres && Number.isFinite(tumblePres.deadThruster) && tumblePres.deadThruster > 0.05) {
      const kill = Math.max(0, Math.min(1, tumblePres.deadThruster));
      drive *= (1 - kill * 0.92);
      boost *= (1 - kill);
    }
    drive = pinEngineDrive(this.state, e, drive, this._powerFx?.activeStakes);
    let fightingPull = false;
    const extPull = detectExternalPull(
      this.state,
      e,
      this._powerFx && this._powerFx.activeStakes,
      this._thrusterPullScratch,
    );
    if (extPull.active && extPull.strength > 0.08) {
      const fightFwd = -extPull.pullX * cf - extPull.pullZ * sf;
      if (fightFwd > 0.15 || extPull.source === 'pin') {
        const strain = Math.min(1.35, 0.85 + extPull.strength * 0.42);
        drive = Math.max(drive, strain);
        throttle = Math.max(throttle, Math.min(1.15, strain));
        if (extPull.strength > 0.55) boost = Math.max(boost, 0.55);
        fightingPull = true;
      }
    }
    out.fightingPull = fightingPull;
    out.drive = drive;
    out.throttle = throttle;
    out.speed = speed;
    out.speedDrive = speedDrive;
    out.boost = boost;
    out.cruise = cruise;
    out.reverse = pilotHoldsDrive ? 0 : reverse;
    out.retroOnly = retroOnly;
    out.brake = brake;
    out.simTime = Number.isFinite(worldNowFor(this.state)) ? worldNowFor(this.state) : 0;
    // The dying tell (inf-dying-drive): the same hull truth the smoke trail reads. A hull
    // without hull fields (set dressing, props) reads intact and never gutters.
    if (Number.isFinite(e.hullMax) && e.hullMax > 0 && Number.isFinite(e.hull)) {
      out.hullFrac = Math.max(0, Math.min(1, e.hull / e.hullMax));
    } else {
      out.hullFrac = 1;
    }
    out.dashFired = !!this._plumeDashPending;
    this._plumeDashPending = false;
    out.paceStretch = e.id === this.state.playerId ? combatPaceThrusterStretch(this.state) : 1;
    return out;
  },

  _forceNeonMetrics(extra = {}) {
    const settings = this.state && this.state.settings || {};
    return {
      motionReduce: !!(settings.video && settings.video.motionReduce),
      flashReduce: !!(settings.accessibility && settings.accessibility.flashReduce),
      ...extra,
    };
  },

  _updateEnvironmentMaterialVfx(dt) {
    if (!this._scene || this.state?.mode !== 'flight') return;
    const now = Number(worldNowFor(this.state)) || 0;
    if (Number.isFinite(this._environmentMaterialSampleAt)
      && now >= this._environmentMaterialSampleAt && now - this._environmentMaterialSampleAt < .12) return;
    this._environmentMaterialSampleAt = now;
    const bodies = this._environmentMaterialBodies || (this._environmentMaterialBodies = []);
    const rocks = this._environmentMaterialRocks || (this._environmentMaterialRocks = []);
    collectHeatedMaterialBodies(this.state, bodies, rocks);
    if (!bodies.length) return;
    const owner = this._ensureStatusMatterVfx();
    for (const body of bodies) owner?.touchMaterial(body, this.state);
  },

  _updateStatusAttachedVfx(dt) {
    if (!this._scene || !this.state || this.state.mode !== 'flight') {
      this._statusAttachedQuietEmpty = false;
      return;
    }
    if (!this._statusAttachedCd) this._statusAttachedCd = new Map();
    if (!this._statusAttachedVictims) this._statusAttachedVictims = [];
    // Quiet-empty residual: consecutive idle ticks still paid Object.keys(combat.entities)
    // collect + Set/Map housekeeping with zero burn/goo victims. Latch after first
    // empty collect + empty cooldown; wake when statusNextPendingSeq advances (new
    // status apply). Soft-GPU fps not claimed.
    const combat = this.state.combat;
    const pendingSeq = combat && Number.isInteger(combat.statusNextPendingSeq)
      ? combat.statusNextPendingSeq
      : 0;
    if (this._statusAttachedQuietEmpty
      && pendingSeq === this._statusAttachedQuietSeq) {
      return;
    }
    const acc = statusAttachedAccessibility(this.state.settings);
    const victims = collectStatusAttachedVictims(this.state, this._statusAttachedVictims);
    const live = this._statusAttachedLive || (this._statusAttachedLive = new Set());
    live.clear();
    const cd = this._statusAttachedCd;
    const frameDt = Math.max(0, dt || 0);
    this._spawnFlashAccessibilityBypass = true;
    for (let i = 0; i < victims.length; i++) {
      const victim = victims[i];
      const key = victim.key;
      live.add(key);
      const plan = planStatusAttachedEmit(victim, cd.get(key) || 0, acc, frameDt);
      cd.set(key, plan.nextCadenceAgeS);
      if (!plan.emit) continue;
      this._ensureStatusMatterVfx()?.touchStatus(victim, this.state);
    }
    this._spawnFlashAccessibilityBypass = false;
    const stale = this._statusAttachedStale || (this._statusAttachedStale = []);
    stale.length = 0;
    for (const key of cd.keys()) {
      if (!live.has(key)) stale.push(key);
    }
    for (let i = 0; i < stale.length; i++) cd.delete(stale[i]);
    if (victims.length === 0 && cd.size === 0) {
      this._statusAttachedQuietEmpty = true;
      this._statusAttachedQuietSeq = pendingSeq;
    } else {
      this._statusAttachedQuietEmpty = false;
    }
  },

  /**
   * Continuous tumble / drift body-language VFX. Reads presentation intent written by
   * updateShipPitchPresentation; never writes sim. Cadence-gated thrash puffs, spin ribbons, and
   * a separate actual-velocity thrown-body streak.
   */
  _updateTumbleBodyLanguageVfx(dt) {
    if (!this._scene || !this.state || this.state.mode !== 'flight') {
      this._tumbleBodyQuietEmpty = false;
      return;
    }
    if (!this._tumbleVfxCd) this._tumbleVfxCd = new Map();
    // Quiet latch: after first empty shipLike walk + empty cadence, skip until
    // pitchPresentationEpoch advances (updateShipPitchPresentation wrote active
    // tumble/thrown/recover). entityIndexVersion alone is unsafe — tumble can
    // start on an existing ship without an index bump. Soft-GPU fps not claimed.
    const epoch = pitchPresentationEpoch();
    // Require empty cadence too — entity death / inactivity walks must still
    // retire stale cd keys even if presentation has not bumped the epoch.
    if (this._tumbleBodyQuietEmpty
      && epoch === this._tumbleBodyQuietEpoch
      && this._tumbleVfxCd.size === 0) {
      return;
    }
    const reduced = this._isReduced();
    const list = shipPitchCandidates(this.state);
    const cd = this._tumbleVfxCd;
    const frameDt = Math.max(0, dt || 0);
    let anyActive = false;
    for (const e of list) {
      if (!e) continue;
      if (!e.alive || !e.pos || (e.flags && e.flags.docked)) {
        if (e.id != null) cd.delete(e.id);
        cd.delete(e);
        continue;
      }
      if (e.id === this.state.playerId) {
        cd.delete(e.id);
        cd.delete(e);
        continue;
      }
      const tumble = e.presentation && e.presentation.tumble;
      const thrownTrail = e.presentation && e.presentation.thrownTrail;
      if (!tumbleVfxLooksActive(tumble, thrownTrail)) {
        if (e.id != null) cd.delete(e.id);
        cd.delete(e);
        continue;
      }
      const plan = resolveTumbleContinuousVfxPlan(tumble || INACTIVE_TUMBLE_VFX_PLAN);
      const thrownActive = !!(thrownTrail && thrownTrail.active);
      const recovering = !!(tumble && tumble.recovering);
      const angularActive = !!(plan.active
        && (plan.spawnThrash || plan.spawnMotionTrail || plan.tumblePhase === 'in'
          || plan.tumblePhase === 'over' || recovering));
      if (!angularActive && !thrownActive) {
        cd.delete(e.id);
        cd.delete(e);
        continue;
      }
      anyActive = true;
      const thrash = plan.thrash;
      let emitAngular = false;
      let angularAge = 0;
      let angularPeriod = 0;
      if (angularActive) {
        const cadenceHz = recovering && plan.spawnThrash
          ? Math.max(9, plan.thrashCadenceHz || 14)
          : (plan.spawnMotionTrail ? 12 : 9);
        angularPeriod = 1 / cadenceHz;
        angularAge = (cd.get(e.id) || 0) + frameDt;
        if (angularAge >= angularPeriod) {
          emitAngular = true;
          angularAge %= angularPeriod;
        }
        cd.set(e.id, angularAge);
      } else {
        cd.delete(e.id);
      }

      let emitThrown = false;
      if (thrownActive) {
        const thrownPeriod = 1 / Math.max(4, thrownTrail.cadenceHz || 0);
        if (!cd.has(e)) {
          emitThrown = true;
          cd.set(e, 0);
        } else {
          let thrownAge = (cd.get(e) || 0) + frameDt;
          if (thrownAge >= thrownPeriod) {
            emitThrown = true;
            thrownAge %= thrownPeriod;
          }
          cd.set(e, thrownAge);
        }
      } else {
        cd.delete(e);
      }

      if (!emitAngular && !emitThrown) continue;
      const poseEnt = representativeActorForId(this.state, e.id) || e;
      const pos = poseEnt.pos || e.pos;
      const vel = poseEnt.vel || e.vel;
      const r = Math.max(3, poseEnt.radius || e.radius || 6);
      if (emitThrown) {
        const centerX = pos.x - thrownTrail.axisX * thrownTrail.centerOffset;
        const centerZ = pos.z - thrownTrail.axisZ * thrownTrail.centerOffset;
        this._spawnProjectileTrailStreak(
          centerX, 0.16, centerZ,
          thrownTrail.life,
          thrownTrail.width,
          thrownTrail.length,
          thrownTrail.opacity,
          thrownTrail.color || '#d8fbff',
          thrownTrail.residentVelocityX,
          thrownTrail.residentVelocityZ,
          thrownTrail.axisX,
          thrownTrail.axisZ,
          thrownTrail.admissionPriority,
        );
      }
      if (!emitAngular) continue;
      const visualSpin = Number.isFinite(tumble && tumble.visualSpinRate)
        ? tumble.visualSpinRate
        : Math.abs((tumble && tumble.spin) || poseEnt.angVel || e.angVel || 0);
      // TUMBLE-ANIM-1 phase 3 ("out"): visible cold-gas RCS thruster bursts opposing the
      // actual spin in 2-3 distinct pulses (quiet during coast gaps, zero cartoon spin lines).
      if (recovering && plan.spawnThrash) {
        const rot = Number(poseEnt.rot) || 0;
        const cf = Math.cos(rot);
        const sf = Math.sin(rot);
        const rx = -sf;
        const rz = cf;
        const yawSign = (tumble && tumble.yawSign < 0) ? -1 : 1;
        const flipSign = (tumble && tumble.flipSign < 0) ? -1 : 1;
        const intensity = Math.max(0.32, Math.min(1, thrash));
        const hullScale = Math.max(0.85, Math.min(2.8, r / 11));
        const rcsOut = this._tumbleRcsScratch || (this._tumbleRcsScratch = {
          x: 0, z: 0, dirX: 1, dirZ: 0, intensity: 0, radius: 6, shipId: 0, runaway: false,
        });
        const emitOpposingJet = (px, pz, jx, jz, power) => {
          const jlen = Math.hypot(jx, jz) || 1;
          const ux = jx / jlen;
          const uz = jz / jlen;
          rcsOut.x = px;
          rcsOut.z = pz;
          rcsOut.dirX = ux;
          rcsOut.dirZ = uz;
          rcsOut.intensity = power;
          rcsOut.radius = r;
          rcsOut.shipId = e.id != null ? e.id : 0;
          presentShipRcsPulse(this, rcsOut, SHIP_MANEUVER_VFX_HELPERS);
          // Hull-scaled crisp cold-gas exhaust cone so heavy cruisers (Bruiser/Atlas) read
          // clearly from the 60-deg top-down camera during each opposing recovery pulse.
          const jetLen = (reduced ? 4.8 : 6.8 + power * 9.5) * hullScale;
          const jetW = (reduced ? 0.34 : 0.48 + power * 0.42) * hullScale;
          const jetSpeed = (28 + power * 36) * (0.8 + hullScale * 0.25);
          this._spawnProjectileTrailStreak(
            px + ux * (jetLen * 0.38), 0.34, pz + uz * (jetLen * 0.38),
            0.13 + power * 0.08,
            jetW, jetLen,
            reduced ? 0.56 : 0.94,
            '#eef9ff',
            ux * jetSpeed, uz * jetSpeed,
            ux, uz, 0.85,
          );
          const roll = Math.atan2(uz, ux);
          this._spawnSprite(
            SPR_FLASH, px + ux * r * 0.14, 0.52, pz + uz * r * 0.14,
            0.11 + power * 0.07,
            (1.35 + power * 1.1) * hullScale, (2.8 + power * 2.4) * hullScale,
            reduced ? 0.50 : 0.92, 0, '#dff4ff',
            ux * 16 * hullScale, uz * 16 * hullScale, 3.0, roll,
          );
        };
        // Pair 1: bow-corner opposing cold-gas jet.
        emitOpposingJet(
          pos.x + cf * r * 0.68 + rx * yawSign * r * 0.36,
          pos.z + sf * r * 0.68 + rz * yawSign * r * 0.36,
          rx * yawSign * 0.90 + cf * flipSign * 0.42,
          rz * yawSign * 0.90 + sf * flipSign * 0.42,
          intensity,
        );
        // Pair 2: opposing stern-corner counter-couple jet to arrest the rotation.
        emitOpposingJet(
          pos.x - cf * r * 0.68 - rx * yawSign * r * 0.36,
          pos.z - sf * r * 0.68 - rz * yawSign * r * 0.36,
          -rx * yawSign * 0.90 - cf * flipSign * 0.42,
          -rz * yawSign * 0.90 - sf * flipSign * 0.42,
          intensity * 0.92,
        );
      }
      // Translational bowling-ball motion wake while tumbling (readable at the 60-deg camera).
      const tvx = vel ? (vel.x || 0) : 0;
      const tvz = vel ? (vel.z || 0) : 0;
      const tsp = Math.hypot(tvx, tvz);
      const hullScale = Math.max(0.95, Math.min(2.3, r / 10));
      const simT = Number(this.state && worldNowFor(this.state)) || 0;
      const spinNorm = Math.min(1, Math.max(0, visualSpin / 4.5));
      if (!recovering && !thrownActive && plan.spawnMotionTrail && tsp > 14) {
        const ax = tvx / tsp;
        const az = tvz / tsp;
        const trailStr = plan.motionTrail;
        const len = ((reduced ? 9 : 13) + trailStr * (reduced ? 10 : 22)) * hullScale;
        const width = ((reduced ? 0.34 : 0.48) + trailStr * 0.42) * hullScale;
        const opacity = reduced ? (0.18 + trailStr * 0.14) : (0.36 + trailStr * 0.28);
        const cx = pos.x - ax * (r * 0.78 + len * 0.45);
        const cz = pos.z - az * (r * 0.78 + len * 0.45);
        this._spawnProjectileTrailStreak(
          cx, 0.28, cz,
          0.18 + trailStr * 0.10,
          width, len, opacity,
          '#d8eeff',
          tvx * 0.28, tvz * 0.28,
          ax, az, 0.68,
        );
      }
      // Short tangential spin smear off the flipping nose/tail extremity + centrifugal sparks
      // so end-over-end rotation reads immediately across consecutive gameplay frames.
      if (!recovering && !thrownActive && visualSpin > 0.75) {
        const rot = Number(poseEnt.rot) || 0;
        const cf = Math.cos(rot);
        const sf = Math.sin(rot);
        const pitchNow = Number.isFinite(poseEnt.pitch)
          ? poseEnt.pitch
          : (tumble && Number.isFinite(tumble.flipAngle) ? tumble.flipAngle : simT * visualSpin);
        const flipSign = (tumble && tumble.flipSign < 0) ? -1 : 1;
        const yawSign = (tumble && tumble.yawSign < 0) ? -1 : 1;
        const cosPitch = Math.cos(pitchNow);
        const endSign = cosPitch >= 0 ? 1 : -1;
        const reach = r * (0.48 + 0.52 * Math.abs(cosPitch));
        const tipX = pos.x + cf * endSign * reach;
        const tipZ = pos.z + sf * endSign * reach;
        // Tangential whip vector blends the end-over-end pitch sweep with lateral yaw spin.
        const tangRawX = -sf * yawSign * endSign * 0.85 - cf * flipSign * Math.sin(pitchNow) * 0.55;
        const tangRawZ = cf * yawSign * endSign * 0.85 - sf * flipSign * Math.sin(pitchNow) * 0.55;
        const tangLen = Math.hypot(tangRawX, tangRawZ) || 1;
        const tax = tangRawX / tangLen;
        const taz = tangRawZ / tangLen;
        const smearLen = ((reduced ? 3.4 : 4.8) + spinNorm * (reduced ? 3.8 : 7.6)) * hullScale;
        const smearW = ((reduced ? 0.24 : 0.34) + spinNorm * 0.28) * hullScale;
        this._spawnProjectileTrailStreak(
          tipX - tax * smearLen * 0.25, 0.65, tipZ - taz * smearLen * 0.25,
          reduced ? 0.08 : 0.11,
          smearW, smearLen,
          reduced ? 0.22 : (0.46 + spinNorm * 0.26),
          '#ffdfb0',
          tvx * 0.55 + tax * 18, tvz * 0.55 + taz * 18,
          tax, taz, 0.72,
        );
        // Centrifugal sparks flung off the spinning hull edge (deterministic, zero Math.random).
        if (!reduced) {
          const sparkAngle = rot + pitchNow * 1.7 + (Number(e.id) || 0) * 1.13 + simT * 9.3;
          const scos = Math.cos(sparkAngle);
          const ssin = Math.sin(sparkAngle);
          const sx = pos.x + scos * r * 0.62;
          const sz = pos.z + ssin * r * 0.62;
          const flingX = -ssin * yawSign * 0.82 + scos * 0.57;
          const flingZ = scos * yawSign * 0.82 + ssin * 0.57;
          const flingSpd = 34 + spinNorm * 42;
          this._c0.set('#fff1c4'); this._c1.set('#d94a14');
          this._spawnParticle(
            sx, sz,
            tvx * 0.65 + flingX * flingSpd, tvz * 0.65 + flingZ * flingSpd,
            0.34 + spinNorm * 0.16, 1.85 * hullScale, 0.25,
            this._c0, this._c1, 1.35, 0.92, 0.2,
          );
          const oppAngle = sparkAngle + 2.35;
          const ocos = Math.cos(oppAngle);
          const osin = Math.sin(oppAngle);
          const ofX = -osin * yawSign * 0.82 + ocos * 0.57;
          const ofZ = ocos * yawSign * 0.82 + osin * 0.57;
          this._spawnParticle(
            pos.x + ocos * r * 0.58, pos.z + osin * r * 0.58,
            tvx * 0.65 + ofX * (flingSpd * 0.82), tvz * 0.65 + ofZ * (flingSpd * 0.82),
            0.28 + spinNorm * 0.14, 1.45 * hullScale, 0.2,
            this._c0, this._c1, 1.45, 0.85, 0.2,
          );
          this._spawnProjectileTrailStreak(
            sx, 0.72, sz,
            0.14, 0.24 * hullScale, (4.8 + spinNorm * 3.2) * hullScale,
            0.80, '#ffd38a',
            tvx * 0.68 + flingX * (flingSpd * 1.15), tvz * 0.68 + flingZ * (flingSpd * 1.15),
            flingX, flingZ, 0.68,
          );
        }
      }
      // Real lit 3D tumbling metallic debris chips shed off the spin (all tumbling ships, zero alloc).
      if (!recovering && !reduced && visualSpin > 0.8 && this._arcadeStructural && this._arcadeStructural.shards) {
        const chipAngle = simT * (visualSpin * 2.1 + 5.7) + (Number(e.id) || 1) * 2.17;
        const ccos = Math.cos(chipAngle);
        const csin = Math.sin(chipAngle);
        const chipX = pos.x + ccos * r * 0.55;
        const chipZ = pos.z + csin * r * 0.55;
        const local = this._toLocalXZ(chipX, chipZ, this._spawnLocalXZ);
        const yawSign = (tumble && tumble.yawSign < 0) ? -1 : 1;
        const throwX = -csin * yawSign * 0.78 + ccos * 0.62;
        const throwZ = ccos * yawSign * 0.78 + csin * 0.62;
        const throwSpd = 22 + spinNorm * 34;
        const spec = this._tumbleShardSpec || (this._tumbleShardSpec = {
          priority: 0.62, life: 0.85, delay: 0,
          x: 0, y: 1.1, z: 0, vx: 0, vy: 3.5, vz: 0,
          drag: 0.9, gravity: -12,
          angle: 0, angularVelocity: 9, pitch: 0, pitchVelocity: 8, roll: 0, rollVelocity: 7,
          length0: 1.5, length1: 1.5, width0: 0.85, width1: 0.85,
          minWidthPixels: 2.2, minLengthPixels: 3.2,
          intensity: 1, color: 0xffcf86, endColor: 0x524b45,
        });
        const chipLen = (1.15 + spinNorm * 0.75) * hullScale;
        spec.life = 0.68 + spinNorm * 0.36;
        spec.x = local.x; spec.y = 1.1; spec.z = local.z;
        spec.vx = tvx * 0.72 + throwX * throwSpd;
        spec.vy = 2.8 + spinNorm * 3.2;
        spec.vz = tvz * 0.72 + throwZ * throwSpd;
        spec.angle = chipAngle;
        spec.angularVelocity = yawSign * (7.5 + spinNorm * 5.5);
        spec.pitch = chipAngle * 0.7;
        spec.pitchVelocity = 6.5 + spinNorm * 4.5;
        spec.roll = chipAngle * 0.5;
        spec.rollVelocity = -7.0 - spinNorm * 4.0;
        spec.length0 = chipLen; spec.length1 = chipLen;
        spec.width0 = chipLen * 0.58; spec.width1 = chipLen * 0.58;
        this._arcadeStructural.shards.spawn(spec);
      }
      // Corkscrewing damaged-drive wisp while tumbling (suppressed on thrown-trail tests).
      if (!recovering && !thrownActive && bodyHitEnabled() && tsp > 8) {
        const off = corkscrewOffset(e.id, simT, visualSpin || (tumble && tumble.spin), r * 0.65);
        const px = -tvz / tsp; const pz = tvx / tsp;
        const cx = pos.x + px * off; const cz = pos.z + pz * off;
        this._c0.set('#9e978f'); this._c1.set('#282420');
        this._spawnParticle(cx, cz, tvx * 0.12, tvz * 0.12, 0.56, 1.45 * hullScale, 3.2 * hullScale, this._c0, this._c1, 0.85, 0.52, 1.1);
      }
    }
    // Bound map growth: drop ids for dead entities occasionally.
    if (cd.size > 48) {
      for (const key of cd.keys()) {
        const id = key && typeof key === 'object' ? key.id : key;
        const ent = this.state.entities && this.state.entities.get(id);
        if (!ent || !ent.alive || (key && typeof key === 'object' && ent !== key)) cd.delete(key);
      }
    }
    if (!anyActive && cd.size === 0) {
      this._tumbleBodyQuietEmpty = true;
      this._tumbleBodyQuietEpoch = epoch;
    } else {
      this._tumbleBodyQuietEmpty = false;
    }
  },

  // Approximate commanded throttle for the plume: forward input, forward speed, or boost blend.
  _throttleFor(player) {
    return this._engineDriveFor(player).drive;
  },

  // -------------------------------------------------------------------------
  // Event lights (V2 §11 Tier-A rendering finish). A small pool of dynamic PointLights grabbed on
  // "hero" events — muzzle flashes, explosions near the player, mining impacts, shield breaks — so
  // they actually light their surroundings instead of just spraying additive sprites. This is the
  // single biggest "sheen" upgrade for a low, bounded cost: capped at NPOOL simultaneous lights,
  // player-proximate only (distant NPC fights don't light up), and decayed each frame.
  // -------------------------------------------------------------------------
  _LIGHT_NPOOL: EVENT_LIGHT_POOL_SIZE,
  _initEventLights() {
    if (!this._scene) return;
    // The pool is structural shader state and therefore exists at every quality/accessibility
    // setting. _flashLight applies the current accessibility intensity profile on every event, so
    // motion/flash reduction remains live without changing the visible PointLight count.
    this._activeLightCount = 0;
    this._lights = [];
    // Logical lights only: the GPU lights are the shared dynamic pool's constant set
    // (src/render/dynamicLightPool.js), so the count three bakes into programs never changes.
    const logicalCapacity = nocturneForScene(this._scene) ? 32 : this._LIGHT_NPOOL;
    for (let i = 0; i < logicalCapacity; i++) {
      const l = createSceneLight(this._scene, `vfx:${i}`, 'point', { decay: EVENT_LIGHT_DECAY });
      this._lights.push({
        slot: i,
        obj: l,
        intensity: 0,
        peak: 0,
        decay: 0,
        t: 0,
        active: false,
        admissionPriority: DEFAULT_VFX_ADMISSION_PRIORITY,
        admissionSerial: -1,
        sustainedKey: null,
        sustained: false,
      });
    }
    this._freeLights = new Int32Array(logicalCapacity);
    for (let i = 0; i < logicalCapacity; i++) this._freeLights[i] = logicalCapacity - 1 - i;
    this._freeLightCount = logicalCapacity;
    // Retained as an inspectable last-grab cursor; free allocation is stack-backed.
    this._lightCur = 0;
    // The pool mounts are a real light-census mutation (the deferred _initPools
    // path can land after lit programs linked) — bump the epoch so the census
    // memo and parked-lightSig compares re-verify instead of riding stale sigs.
    noteShadowCensusLightMutation();
  },

  _findSustainedEventLight(key) {
    const pool = this._lights;
    if (!pool || key == null) return null;
    for (let i = 0; i < pool.length; i++) {
      const slot = pool[i];
      if (slot.active && slot.sustainedKey === key) return slot;
    }
    return null;
  },

  /**
   * Claim one existing PointLight slot without allocating.
   *
   * Two rules keep contact lights alive under sustained load:
   *  - sustained residents (plume, field power, material contact, gyre payload) are capped at
   *    the existing logical pool length minus EVENT_LIGHT_TRANSIENT_RESERVE, so two slots stay
   *    transient-claimable;
   *  - a resident never evicts a live transient and never takes a slot when none is free. A refused
   *    resident degrades for the frame and re-upserts on the next one.
   * Transients may still evict weaker transients, exactly as before.
   */
  _claimEventLightSlot(priority, sustainedKey = null, sourcePriority = eventPriorityClass(priority)) {
    const pool = this._lights;
    if (!pool) return null;
    const sustained = sustainedKey != null;
    let slotIndex = -1;
    if (sustained) {
      if (this._freeLightCount <= 0) return null;
      let residents = 0;
      for (let i = 0; i < pool.length; i++) {
        if (pool[i].active && pool[i].sustainedKey != null) residents++;
      }
      if (residents >= pool.length - EVENT_LIGHT_TRANSIENT_RESERVE) return null;
      slotIndex = this._freeLights[--this._freeLightCount];
    } else if (this._freeLightCount > 0) {
      slotIndex = this._freeLights[--this._freeLightCount];
    } else {
      for (let i = 0; i < pool.length; i++) {
        const candidate = pool[i];
        if (candidate.sustainedKey != null) continue;
        if (slotIndex < 0) {
          slotIndex = i;
          continue;
        }
        const resident = pool[slotIndex];
        if (candidate.admissionPriority < resident.admissionPriority
          || (candidate.admissionPriority === resident.admissionPriority
            && candidate.admissionSerial < resident.admissionSerial)) slotIndex = i;
      }
      if (slotIndex < 0 || priority < pool[slotIndex].admissionPriority) return null;
    }
    const slot = pool[slotIndex];
    this._lightCur = (slotIndex + 1) % pool.length;
    if (!slot.active) {
      slot.active = true;
      this._activeLightCount++;
    }
    slot.sustainedKey = sustainedKey;
    slot.sustained = sustainedKey != null;
    slot.admissionPriority = priority;
    slot.admissionSerial = this._admissionSerial++;
    if (slot.obj._nocturneSource) {
      slot.obj._nocturneSource.priority = sourcePriority;
      slot.obj._nocturneSource.importance = sourcePriority === NOCTURNE_PRIORITY.critical
        ? 4 : 1 + Math.max(0, priority || 0);
    }
    return slot;
  },

  _retireEventLightSlot(slot) {
    if (!slot || !slot.active) return false;
    slot.active = false;
    slot.intensity = 0;
    slot.peak = 0;
    slot.decay = 0;
    slot.t = 0;
    slot.admissionPriority = DEFAULT_VFX_ADMISSION_PRIORITY;
    slot.admissionSerial = -1;
    slot.sustainedKey = null;
    slot.sustained = false;
    if (slot.obj) {
      slot.obj.intensity = 0;
      if (slot.obj._nocturneSource) slot.obj._nocturneSource.ground = null;
    }
    this._activeLightCount = Math.max(0, this._activeLightCount - 1);
    this._freeLights[this._freeLightCount++] = slot.slot;
    return true;
  },

  _releasePlayerPlumeEventLight() {
    return this._retireEventLightSlot(
      this._findSustainedEventLight(PLAYER_PLUME_EVENT_LIGHT_KEY),
    );
  },

  // Session/sector boundary: a mid-decay flash is yesterday's spectacle — an explosion flash
  // claimed before save:restoring must not light the restored scene at stale coordinates.
  // Sustained slots (the player plume) are live-state presentation that re-derives from flight
  // state every frame, so they ride through the boundary untouched.
  _releaseTransientEventLights() {
    const pool = this._lights;
    if (!pool || this._activeLightCount <= 0) return;
    for (const slot of pool) {
      if (slot && slot.active && slot.sustainedKey == null) this._retireEventLightSlot(slot);
    }
  },

  _upsertPlayerPlumeEventLight(source) {
    const finiteSource = source && source.alive
      && Number.isFinite(source.x) && Number.isFinite(source.y) && Number.isFinite(source.z)
      && Number.isFinite(source.r) && Number.isFinite(source.g) && Number.isFinite(source.b)
      && Number.isFinite(source.intensity) && Number.isFinite(source.range)
      && source.intensity > 0.02 && source.range > 0;
    if (!finiteSource) {
      this._releasePlayerPlumeEventLight();
      return false;
    }
    let slot = this._findSustainedEventLight(PLAYER_PLUME_EVENT_LIGHT_KEY);
    if (!slot) {
      slot = this._claimEventLightSlot(
        PLAYER_PLUME_EVENT_LIGHT_PRIORITY,
        PLAYER_PLUME_EVENT_LIGHT_KEY,
      );
      if (!slot) return false;
    }
    const intensity = Math.max(0, source.intensity);
    const range = Math.max(0, source.range);
    slot.obj.position.set(source.x, source.y, source.z);
    slot.obj.color.setRGB(
      Math.max(0, Math.min(1, source.r)),
      Math.max(0, Math.min(1, source.g)),
      Math.max(0, Math.min(1, source.b)),
    );
    slot.obj.distance = range;
    slot.obj.intensity = intensity * EVENT_LIGHT_GAIN;
    slot.intensity = intensity;
    slot.peak = intensity;
    slot.decay = 0;
    slot.t = 0;
    slot.sustained = true;
    slot.admissionPriority = PLAYER_PLUME_EVENT_LIGHT_PRIORITY;
    return true;
  },

  // FB-074 — every event light resolves its authored identity through the light director before
  // it reaches the pool. A call site names the event KIND and an optional severity (a tier,
  // phase or cause qualifier — 'capital', 'break', 'terrain', 'reactor-rupture'); the preset row
  // supplies colour, peak, decay, distance and admission priority. Options carry only size and
  // authored runtime sources, never a fresh identity: `color` for a colour the weapon profile,
  // doctrine style or ore tint already owns, `peak`/`decay`/`distance`/`priority` for values an
  // authored scaler (collisionImpactLight, force-neon metrics, LAW dimming, cue style) owns,
  // `peakMul` for a runtime gain, `sizeMul`/`boost` for the scalePreset curve.
  // The resolved identity lands on _lastEventLightPlan so probes/tests can audit WHICH authored
  // plan carried the event.
  _eventLight(pos, kind, opts) {
    const o = opts || _FLASH_LIGHT_BLANK_OPTS;
    const scaled = scalePreset(presetFor(kind, o.severity), o);
    if (!scaled) return false;
    const ok = this._flashLight(
      pos,
      o.color || scaled.color,
      (o.peak != null ? o.peak : scaled.peak) * (o.peakMul != null ? o.peakMul : 1),
      o.decay != null ? o.decay : scaled.decay,
      o.distance != null ? o.distance : scaled.distance,
      o.priority != null ? o.priority : scaled.priority,
    );
    if (ok) {
      const slot = this._lights && this._lastEventLightSlot >= 0 ? this._lights[this._lastEventLightSlot] : null;
      const source = slot?.obj?._nocturneSource;
      if (source) {
        const accessibility = resolveVfxAccessibilityProfile(this.state && this.state.settings);
        source.ground = foundryGroundEventSpec(kind, o.severity, {
          distance: o.distance != null ? o.distance : scaled.distance,
          intensityScale: accessibility.flashOpacityScale < 1 ? 0.5 : 1,
          groundSize: o.groundSize,
        });
      }
      this._lastEventLightPlan = {
        kind,
        severity: o.severity || null,
        presetColor: scaled.color,
        color: o.color || scaled.color,
        peak: o.peak != null ? o.peak : scaled.peak,
      };
    }
    return ok;
  },

  // Grab a pool light, position it at {x,z} (y lifted slightly above the plane), set its color +
  // peak intensity, and arm a decay rate. Intensity eases up over ~50ms then decays exponentially
  // — reads as a sharp flash, not a fade-in. `decayRate` ~ 6-10 (higher = snappier).
  // `color` may be a hex number (0xffb060) OR a CSS string ('#ffb060') — normalized internally.
  // `pos` is galactic-global XZ (same as entity.pos / event payloads); GPU placement is frame-local.
  // FB-074: callers should route through _eventLight so the light director owns the identity;
  // direct _flashLight use is reserved for sites carrying externally-authored plans.
  _flashLight(pos, color, peak, decayRate, dist, admissionPriority) {
    this._lastEventLightSlot = -1;
    const pool = this._lights;
    if (!pool || !pos) return false;
    const accessibility = resolveVfxAccessibilityProfile(this.state && this.state.settings);
    peak *= accessibility.eventLightPeakScale;
    if (peak <= 0) return false;
    // Cull if the event is far from the player (lights far away contribute nothing visible but
    // still cost a per-fragment eval). Generous radius so nearby fights still light up.
    // Distance uses global coordinates so the cull is origin-invariant.
    const pp = this._playerPos();
    const d = Math.hypot((pos.x || 0) - pp.x, (pos.z || 0) - pp.z);
    if (d > 700) return false;
    const priority = normalizeVfxAdmissionPriority(
      admissionPriority,
      this._spawnAdmissionPriority,
    );
    const slot = this._claimEventLightSlot(priority);
    if (!slot) return false;
    this._lastEventLightSlot = slot.slot;
    const obj = slot.obj;
    const local = this._toLocalXZ(pos.x || 0, pos.z || 0, this._spawnLocalXZ);
    obj.position.set(local.x, 12, local.z); // lift above the play plane
    if (typeof color === 'number') obj.color.setHex(color);
    else obj.color.set(color); // CSS string ('#ffb060', 'rgb(...)', named)
    if (dist) obj.distance = dist;
    slot.peak = peak;
    slot.intensity = peak * 0.3; // start ramped partway (fast attack)
    slot.decay = decayRate || 8;
    slot.t = 0;
    slot.sustainedKey = null;
    slot.sustained = false;
    return true;
  },

  // Effective admission priority an event light for `kind` will claim. `_eventLight` uses the same
  // rule (an explicit priority wins, else the authored preset row), so two receipts for one contact
  // compare like with like.
  _contactLightPriority(kind, opts, explicitPriority) {
    if (Number.isFinite(explicitPriority)) return normalizeVfxAdmissionPriority(explicitPriority);
    if (opts && Number.isFinite(opts.priority)) return normalizeVfxAdmissionPriority(opts.priority);
    const preset = presetFor(kind, opts && opts.severity);
    return normalizeVfxAdmissionPriority(preset && preset.priority);
  },

  /**
   * The ONE pooled event light for a contact. The first receipt to ask owns it; a later receipt for
   * the same attacker/target/tick re-arms that SAME slot only when it is strictly more
   * player-relevant (the preferred receipt). It never claims a second light.
   *
   * Ownership is the slot's admission serial, not its index. A saturated pool can retire this
   * contact's light and recycle the slot for a stronger unrelated event; a late receipt must not
   * re-arm that stranger's light. A stale record forgets its ownership and claims normally, so the
   * pool's own admission law still decides.
   * @returns {boolean} true when the contact has a light.
   */
  _emitContactLight(contact, pos, kind, opts, priority) {
    if (!contact) {
      return this._eventLight(
        pos, kind,
        Number.isFinite(priority)
          ? (opts ? { ...opts, priority } : { priority })
          : opts,
      );
    }
    const requestPriority = this._contactLightPriority(kind, opts, priority);
    if (contact.lightOwner != null) {
      const owned = this._lights && contact.lightSlot >= 0
        ? this._lights[contact.lightSlot] : null;
      if (!owned || !owned.active || owned.admissionSerial !== contact.lightSerial) {
        contact.lightOwner = null;
        contact.lightSlot = -1;
        contact.lightPriority = 0;
        contact.lightSerial = -1;
      }
    }
    if (contact.lightOwner == null) {
      // The explicit band must reach the pool: `_eventLight` only reads `opts.priority`, and the
      // authored preset row is the ambient fallback, not the player's derived band.
      const requestOpts = Number.isFinite(priority)
        ? (opts ? { ...opts, priority } : { priority })
        : opts;
      const ok = this._eventLight(pos, kind, requestOpts);
      if (ok) {
        contact.lightOwner = kind;
        contact.lightSlot = this._lastEventLightSlot;
        contact.lightPriority = requestPriority;
        const slot = this._lights && contact.lightSlot >= 0
          ? this._lights[contact.lightSlot] : null;
        contact.lightSerial = slot ? slot.admissionSerial : -1;
      }
      return ok;
    }
    if (requestPriority > contact.lightPriority + 1e-6
      && this._rearmContactLightSlot(contact, pos, kind, opts, priority)) {
      contact.lightOwner = kind;
      contact.lightPriority = requestPriority;
      const slot = this._lights && contact.lightSlot >= 0
        ? this._lights[contact.lightSlot] : null;
      contact.lightSerial = slot ? slot.admissionSerial : -1;
    }
    return true;
  },

  // Takeover in place: the preferred receipt changes the authorship of the contact's EXISTING
  // light (colour, peak, decay, priority) and leaves the visible light count untouched.
  _rearmContactLightSlot(contact, pos, kind, opts, priority) {
    const slot = this._lights && contact && contact.lightSlot >= 0
      ? this._lights[contact.lightSlot] : null;
    if (!slot || !slot.active || !pos) return false;
    // The index still points at a live light, but not necessarily THIS contact's light.
    if (slot.admissionSerial !== contact.lightSerial) return false;
    const o = opts || _FLASH_LIGHT_BLANK_OPTS;
    const scaled = scalePreset(presetFor(kind, o.severity), o);
    if (!scaled) return false;
    const accessibility = resolveVfxAccessibilityProfile(this.state && this.state.settings);
    const peak = (o.peak != null ? o.peak : scaled.peak)
      * (o.peakMul != null ? o.peakMul : 1)
      * accessibility.eventLightPeakScale;
    if (!(peak > 0)) return false;
    const local = this._toLocalXZ(pos.x || 0, pos.z || 0, this._spawnLocalXZ);
    slot.obj.position.set(local.x, 12, local.z);
    const color = o.color || scaled.color;
    if (typeof color === 'number') slot.obj.color.setHex(color);
    else slot.obj.color.set(color);
    const distance = o.distance != null ? o.distance : scaled.distance;
    if (distance) slot.obj.distance = distance;
    slot.peak = peak;
    slot.intensity = Math.max(slot.intensity, peak * 0.3);
    slot.decay = o.decay != null ? o.decay : (scaled.decay || 8);
    slot.t = 0;
    slot.admissionPriority = this._contactLightPriority(kind, opts, priority);
    slot.admissionSerial = this._admissionSerial++;
    return true;
  },

  // Identity of one damage contact: attacker + target + tick. `projectile:hit` (ownerId) and
  // `combat:damage` (attackerId) derive the same key for one hit. A receipt with no attacker — a
  // burn tick, a field — has no contact identity and always draws on its own.
  _contactReceipt(p) {
    if (!p) return null;
    const attackerId = p.attackerId ?? p.ownerId ?? p.sourceId;
    const targetId = p.targetId ?? p.entityId;
    if (attackerId == null || targetId == null) return null;
    const tick = Number.isFinite(p.tick)
      ? Math.max(0, Math.trunc(p.tick))
      : Math.max(0, Math.trunc(this.state && this.state.tick || 0));
    const key = String(attackerId) + '\u0000' + String(targetId) + '\u0000' + tick;
    let map = this._contactReceipts;
    if (!map) map = this._contactReceipts = new Map();
    let record = map.get(key);
    if (!record) {
      if (map.size >= COLLISION_PRESENTATION_CACHE_CAP) {
        const oldest = map.keys().next();
        if (!oldest.done) map.delete(oldest.value);
      }
      record = {
        tick,
        lightOwner: null,
        lightSlot: -1,
        lightPriority: 0,
        lightSerial: -1,
        damagePictured: false,
      };
      map.set(key, record);
    }
    return record;
  },

  _decayEventLights(dt) {
    const pool = this._lights;
    if (!pool || this._activeLightCount <= 0) return false;
    const ATTACK = 0.05; // seconds to reach peak after the initial partial ramp
    for (const slot of pool) {
      if (slot.sustainedKey != null) {
        slot.obj.intensity = slot.intensity * EVENT_LIGHT_GAIN;
        continue;
      }
      if (slot.peak <= 0) continue;
      slot.t += dt;
      if (slot.t < ATTACK) {
        // fast attack toward peak
        slot.intensity += (slot.peak - slot.intensity) * Math.min(1, dt / ATTACK);
      } else {
        // exponential decay toward 0
        slot.intensity += -slot.intensity * slot.decay * dt;
        if (slot.intensity < 0.02) {
          this._retireEventLightSlot(slot);
          continue;
        }
      }
      slot.obj.intensity = slot.intensity * EVENT_LIGHT_GAIN;
    }
    return this._activeLightCount > 0;
  },

  _playerPos() {
    const e = this.state.entities.get(this.state.playerId);
    return e ? e.pos : this._zeroPos;
  },

  /**
   * Persistent trail context — mutates preallocated scratch, never allocates.
   */
  _trailContext() {
    // Preallocated at VFX init — mutate in place, never allocate.
    const ctx = this._trailContextScratch;
    const state = this.state;
    const player = state.entities.get(state.playerId);
    const playerPos = player && player.pos ? player.pos : this._zeroPos;
    const camera = state.render && state.render.camera;
    const camPos = camera && camera.position;
    ctx.playerId = state.playerId;
    ctx.playerX = playerPos.x || 0;
    ctx.playerZ = playerPos.z || 0;
    ctx.playerTeam = player && player.team;
    ctx.targetId = state.player && state.player.targetId;
    ctx.radarRange = (state.ui && Number.isFinite(state.ui.radarRange)) ? state.ui.radarRange : 4000;
    ctx.cameraX = camPos && Number.isFinite(camPos.x) ? camPos.x : playerPos.x || 0;
    ctx.cameraZ = camPos && Number.isFinite(camPos.z) ? camPos.z : playerPos.z || 0;
    ctx.camera = camera;
    ctx.state = state;
    ctx.tableWu = this._tableVfxDrawWu || tableVfxDrawWuFromState(state);
    return ctx;
  },

  /** Persistent screen-check budget for trail/fleet culling — no per-call `{ remaining }`. */
  _trailScreenChecks() {
    this._trailScreenCheckScratch.remaining = TRAIL_SCREEN_CHECK_MAX;
    return this._trailScreenCheckScratch;
  },

  /**
   * Resolve faction thruster RGB into preallocated scratch (no Color/object/string alloc).
   * Direct charCode nibble parse — no String.slice / substring on the hot path.
   * @param {object} e entity
   * @param {{r:number,g:number,b:number}} out
   */
  _factionThrusterRgbInto(e, out) {
    const hex = this._engineColor(e) || '#88AAFF';
    if (typeof hex === 'string' && hex.length >= 7 && hex.charCodeAt(0) === 35) {
      const r0 = hexNibbleFromCharCode(hex.charCodeAt(1));
      const r1 = hexNibbleFromCharCode(hex.charCodeAt(2));
      const g0 = hexNibbleFromCharCode(hex.charCodeAt(3));
      const g1 = hexNibbleFromCharCode(hex.charCodeAt(4));
      const b0 = hexNibbleFromCharCode(hex.charCodeAt(5));
      const b1 = hexNibbleFromCharCode(hex.charCodeAt(6));
      if (r0 >= 0 && r1 >= 0 && g0 >= 0 && g1 >= 0 && b0 >= 0 && b1 >= 0) {
        out.r = (r0 * 16 + r1) / 255;
        out.g = (g0 * 16 + g1) / 255;
        out.b = (b0 * 16 + b1) / 255;
        return out;
      }
    }
    out.r = 0.533;
    out.g = 0.667;
    out.b = 1.0;
    return out;
  },

  /** Clear sticky production ownership so fallback trails are not suppressed after hide. */
  _clearProductionOwnership() {
    this._productionOwnedCount = 0;
    const ids = this._productionOwnedIds;
    if (ids) {
      for (let i = 0; i < ids.length; i++) ids[i] = null;
    }
  },

  _trailTierFor(e, ctx) {
    _trailFallbackPos.x = ctx.playerX;
    _trailFallbackPos.z = ctx.playerZ;
    return tableNpcTrailTier(
      ctx.state,
      e,
      ctx.playerId,
      ctx.targetId,
      _trailFallbackPos,
      _tableLookAtScratch,
      ctx.tableWu,
    );
  },

  _trailOnScreen(e, ctx) {
    const camera = ctx.camera;
    if (!camera || typeof camera.project !== 'function') return true;
    const scratch = this._trailScreenScratch;
    const local = this._toLocalXZ(
      e.pos && Number.isFinite(e.pos.x) ? e.pos.x : 0,
      e.pos && Number.isFinite(e.pos.z) ? e.pos.z : 0,
      this._entityLocalXZ,
    );
    scratch.set(local.x, 0, local.z);
    scratch.project(camera);
    const pad = 0.18;
    return scratch.x >= -1 - pad && scratch.x <= 1 + pad
      && scratch.y >= -1 - pad && scratch.y <= 1 + pad
      && scratch.z >= -1 && scratch.z <= 1;
  },

  _resolveTrailTier(e, ctx, screenChecks) {
    let tier = this._trailTierFor(e, ctx);
    if (tier !== 'screen-check') return tier;
    if (screenChecks.remaining <= 0) return TRAIL_TIER.REDUCED;
    screenChecks.remaining--;
    return this._trailOnScreen(e, ctx) ? TRAIL_TIER.REDUCED : TRAIL_TIER.SKIP;
  },

  _trailCadenceAllows(e, tier) {
    if (tier === TRAIL_TIER.FULL || tier === TRAIL_TIER.NORMAL) return true;
    if (tier !== TRAIL_TIER.REDUCED) return false;
    const id = (e && e.id) | 0;
    return ((this._trailFrameIndex + id) % TRAIL_REDUCED_CADENCE) === 0;
  },

  _recordTrailBudget(tier, spawned) {
    const diag = this._trailBudgetDiag;
    if (tier === TRAIL_TIER.FULL) diag.trailEmittersFull++;
    else if (tier === TRAIL_TIER.NORMAL) diag.trailEmittersNormal++;
    else if (tier === TRAIL_TIER.REDUCED) diag.trailEmittersReduced++;
    if (spawned) {
      diag.trailParticlesSpawned += spawned.particles || 0;
      diag.trailStreaksSpawned += spawned.streaks || 0;
      diag.trailSpritesSpawned = diag.trailStreaksSpawned;
    }
  },

  _publishTrailBudgetDiag() {
    const perf = this.state.perfRuntime;
    if (perf && typeof perf.recordVfxTrails === 'function') perf.recordVfxTrails(this._trailBudgetDiag);
  },

  _refreshProjectileCandidates() {
    const list = indexedTypeScan(this.state, 'projectiles');
    const version = vfxMembershipVersion(this.state, VFX_PROJECTILE_LANES);
    if (!this._projectileCacheDirty && this._projectileListRef === list
      && this._projectileListLength === list.length
      && this._projectileListVersion === version) return;
    this._projectileCandidates.length = 0;
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (!e || !e.alive || e.type !== 'projectile') continue;
      this._projectileCandidates.push(e);
    }
    this._projectileListRef = list;
    this._projectileListLength = list.length;
    this._projectileListVersion = version;
    this._projectileCacheDirty = false;
  },

  // Cheap dirty wake for quiet projectile-trails empty latch —
  // entityIndexVersion or explicit projectile cache dirty. No index (version
  // null) refuses the latch so entityList fallback stays truthful.
  // Soft-GPU fps not claimed.
  _projectileTrailsQuietMaybeAwake() {
    if (this._projectileCacheDirty) return true;
    const version = vfxMembershipVersion(this.state, VFX_PROJECTILE_LANES);
    if (version == null) return true;
    return version !== this._projectileTrailsQuietIndexVersion;
  },

  _projectileTrailsRelevant() {
    // Quiet settled flight: empty projectiles still paid indexedTypeScan +
    // version/ref cache check + resetProjectileTrailDiag every tick. Latch
    // after first empty observe; wake on entityIndexVersion / cache dirty.
    // Soft-GPU fps not claimed.
    if (this._projectileTrailsQuietEmpty) {
      if (!this._projectileTrailsQuietMaybeAwake()) return false;
      this._projectileTrailsQuietEmpty = false;
    }
    this._refreshProjectileCandidates();
    if (this._projectileCandidates.length > 0) {
      this._projectileTrailsQuietEmpty = false;
      return true;
    }
    // First empty observe — zero diag once, then latch.
    resetProjectileTrailDiag(this._projectileTrailDiag);
    const version = vfxMembershipVersion(this.state, VFX_PROJECTILE_LANES);
    if (version != null) {
      this._projectileTrailsQuietEmpty = true;
      this._projectileTrailsQuietIndexVersion = version;
    } else {
      this._projectileTrailsQuietEmpty = false;
      this._projectileTrailsQuietIndexVersion = -1;
    }
    return false;
  },

  _recordProjectileTrailClass(diag, cls, kind) {
    const totals = diag.byClass[cls] || diag.byClass.other;
    totals[kind]++;
  },

  _executeProjectileTrailPlan(plan, diag, exceptionalSpeed = 0) {
    const cls = plan.class || 'kinetic';
    const { x: bx, z: bz } = plan.origin;
    const { x: vx, z: vz } = plan.vel;
    const { x: backX, z: backZ } = plan.backVel;
    const trailAxis = plan.trailAxis;
    const exceptional = clamp01Finite(exceptionalSpeed);
    const exceptionalLength = Math.min(1.4, 1 + exceptional * 0.4);
    const exceptionalOpacity = Math.min(1.15, 1 + exceptional * 0.15);

    if ((plan.mode === 'streak' || plan.mode === 'tracer') && plan.streak) {
      const streak = this._spawnProjectileTrailStreak(
        bx, 0, bz, plan.life, plan.streak.width,
        plan.streak.length * exceptionalLength,
        exceptionalTrailOpacity(plan.streak.opacity, exceptionalOpacity),
        plan.coreColor, vx * 0.12, vz * 0.12,
      );
      if (streak) {
        diag.streaksSpawned++;
        this._recordProjectileTrailClass(diag, cls, 'streaks');
      } else {
        const fb = plan.streak.fallback || {};
        this._c0.set(plan.coreColor); this._c1.set(plan.tailColor);
        this._spawnParticle(bx, bz, vx * 0.06, vz * 0.06, plan.life, fb.size0 || 0.28, 0.0,
          this._c0, this._c1, plan.drag, 0, 0, trailAxis, fb.stretch || 2.2);
        diag.particlesSpawned++;
        this._recordProjectileTrailClass(diag, cls, 'particles');
      }
      return true;
    }

    if (plan.mode === 'propelled' && plan.streak && plan.sprite) {
      // The attached hot exhaust is continuous at the 45 Hz projectile cadence. Cooling vapor is
      // sampled at one-third cadence and stretched down-axis, so it overlaps into a coherent wake
      // instead of a row of independent smoke beads.
      const exhaust = this._spawnProjectileTrailStreak(
        bx, 0.12, bz, Math.min(0.12, plan.life * 0.4), plan.streak.width,
        plan.streak.length * exceptionalLength,
        exceptionalTrailOpacity(plan.streak.opacity, exceptionalOpacity), plan.coreColor,
        vx * 0.04, vz * 0.04, backX, backZ,
      );
      if (exhaust) {
        diag.streaksSpawned++;
        this._recordProjectileTrailClass(diag, cls, 'streaks');
      }
      if (plan.emitSmoke) {
        this._spawnSprite(SPR_PUFF, bx + backX * 0.45, 0, bz + backZ * 0.45,
          plan.life, plan.sprite.size0, plan.sprite.size1,
          0.22, 0.0, plan.tailColor, backX * 7, backZ * 7,
          plan.sprite.aspect || 2.5, Math.atan2(backZ, backX));
        diag.spritesSpawned++;
        this._recordProjectileTrailClass(diag, cls, 'sprites');
      }
      return true;
    }

    if (plan.mode === 'thermal-wake' && plan.streak) {
      // Two attached, overlapping streams create a directional thermal volume. Both share the
      // projectile axis and retire before gaps can form at the 45 Hz emitter cadence; unlike the
      // former point-particle recipe, neither layer can become a detached ball or bead trail.
      const inner = this._spawnProjectileTrailStreak(
        bx, 0.17, bz, plan.life, plan.streak.width, plan.streak.length * exceptionalLength,
        exceptionalTrailOpacity(plan.streak.opacity, exceptionalOpacity),
        plan.coreColor, vx * 0.055, vz * 0.055, backX, backZ,
      );
      const sheath = this._spawnProjectileTrailStreak(
        bx + backX * 0.22, 0.12, bz + backZ * 0.22, plan.life * 1.25,
        plan.streak.width * 1.85, plan.streak.length * 0.72 * exceptionalLength,
        exceptionalTrailOpacity(plan.streak.opacity * 0.32, exceptionalOpacity), plan.tailColor,
        vx * 0.035, vz * 0.035, backX, backZ,
      );
      if (inner) {
        diag.streaksSpawned++;
        this._recordProjectileTrailClass(diag, cls, 'streaks');
      }
      if (sheath) {
        diag.streaksSpawned++;
        this._recordProjectileTrailClass(diag, cls, 'streaks');
      }
      return true;
    }

    if (plan.particle) {
      for (let pi = 0; pi < plan.emitCount; pi++) {
        const j = (Math.random() - 0.5) * 0.5;
        this._c0.set(plan.coreColor); this._c1.set(plan.tailColor);
        this._spawnParticle(bx + j, bz + j, vx * 0.03, vz * 0.03, plan.life,
          plan.particle.size0, plan.particle.size1,
          this._c0, this._c1, plan.drag, 0, 0, trailAxis, plan.particle.stretch);
        diag.particlesSpawned++;
        this._recordProjectileTrailClass(diag, cls, 'particles');
      }
      return true;
    }
    return false;
  },

  _projectileTrailOnFrame(entity) {
    const state = this.state;
    const player = state && state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(state.playerId)
      : null;
    return projectileOnReadableFrame(
      state,
      entity && entity.pos,
      player && player.pos,
      this._tableVfxDrawWu || tableVfxDrawWuFromState(state),
      this._projectileFrameLook || (this._projectileFrameLook = { x: 0, z: 0 }),
    );
  },

  // Seeker tell (inf-seeker-tell): a guided round (data.kind 'missile' — stamped iff
  // tracking 'homing' — with turnRate > 0) carries a hard pursuit blinker, red-orange when it
  // hunts the pilot, amber when it hunts anyone else; dumb tracers stay cold. The decision is
  // pure (seekerTell.js, headless-tested); this adapter owns the per-round emit cadence, the
  // readability band, and the sprite pool. Sprites age on the presentation clock, so a frozen
  // sim freezes the lamp.
  _seekerTellNext: null,
  _seekerTellStamp: 0,

  _retireSeekerTell(entry) {
    const sprite = entry.sprite;
    if (sprite && sprite.alive && sprite.admissionSerial === entry.serial
      && this._spr[entry.slot] === sprite) {
      this._retireSprite(entry.slot);
      if (this._liveSpriteCount === 0) this._integrateSprites(0);
    }
    entry.sprite = null;
  },

  _clearSeekerTells() {
    if (!this._seekerTellNext) return;
    this._seekerTellRetireEach ||= (entry) => this._retireSeekerTell(entry);
    this._seekerTellNext.forEach(this._seekerTellRetireEach);
    this._seekerTellNext.clear();
  },

  _emitSeekerTells(dt) {
    if (!this._scene) return false;
    if (this._projectileTrailsQuietEmpty && !this._seekerTellNext?.size
      && !this._projectileTrailsQuietMaybeAwake()) return false;
    this._refreshProjectileCandidates();
    const list = this._projectileCandidates;
    if (!list.length) {
      this._clearSeekerTells();
      return false;
    }
    const state = this.state;
    const simTime = Number.isFinite(worldNowFor(state)) ? worldNowFor(state) : (this._t || 0);
    const reduced = !!(state.settings && state.settings.video && state.settings.video.motionReduce);
    const flashReduced = !!(state.settings?.accessibility?.flashReduce || state.settings?.video?.flashReduce);
    const player = this.helpers && this.helpers.player ? this.helpers.player() : this._ent(state.playerId);
    const px = player && player.pos && Number.isFinite(player.pos.x) ? player.pos.x : NaN;
    const pz = player && player.pos && Number.isFinite(player.pos.z) ? player.pos.z : NaN;
    if (player?.alive === false || !Number.isFinite(px) || !Number.isFinite(pz)) { this._clearSeekerTells(); return false; }
    const next = this._seekerTellNext || (this._seekerTellNext = new Map());
    const stamp = (this._seekerTellStamp = (this._seekerTellStamp + 1) >>> 0);
    const range2 = SEEKER_TELL_MAX_RANGE_WU * SEEKER_TELL_MAX_RANGE_WU;
    const sizes = this._seekerTellSizesScratch || (this._seekerTellSizesScratch = {});
    let retained = 0, anyLit = false;
    // Existing indexed candidates only; no second entity census. The two bounded passes admit
    // player-seeking rounds first, and allocate a cadence record only once per projectile life.
    for (let pass = 0; pass < 2; pass++) for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (!e || !e.alive || e.type !== 'projectile' || !e.pos || this._ent(e.id) !== e) continue;
      const data = e.data;
      const read = seekerTellOfProjectile(data);
      if (!read) continue;
      const huntsYou = seekerTellHuntsPlayer(data, state.playerId, player.occupantGeneration);
      if (huntsYou !== (pass === 0)) continue;
      const dx = px - e.pos.x, dz = pz - e.pos.z;
      if (dx * dx + dz * dz > range2) continue;
      if (retained++ >= SEEKER_TELL_MAX_ACTIVE) continue;
      let entry = next.get(e.id);
      if (entry && (entry.entity !== e || entry.generation !== e.occupantGeneration)) {
        this._retireSeekerTell(entry);
        next.delete(e.id); entry = null;
      }
      if (!entry) {
        entry = { entity: e, generation: e.occupantGeneration, phase: seekerTellPhase(e.id),
          sprite: null, slot: -1, serial: -1, stamp };
        next.set(e.id, entry);
      }
      entry.stamp = stamp;
      if (entry.huntsYou !== huntsYou || entry.reduced !== reduced || entry.flashReduced !== flashReduced) {
        this._retireSeekerTell(entry);
        entry.huntsYou = huntsYou; entry.reduced = reduced; entry.flashReduced = flashReduced;
      }
      if (!seekerTellLit(e.id, simTime, reduced, flashReduced, entry.phase)) {
        this._retireSeekerTell(entry); continue;
      }
      let sprite = entry.sprite;
      if (!sprite || !sprite.alive || sprite.admissionSerial !== entry.serial) {
        seekerTellSizes(e.radius, sizes);
        sprite = this._spawnSprite(SPR_FLASH, e.pos.x, 0.35, e.pos.z,
          SEEKER_TELL_LIFE_S * (reduced ? SEEKER_TELL_REDUCED_PERIOD_MUL : 1),
          sizes.size0, sizes.size1, huntsYou ? SEEKER_TELL_GAIN_YOU : SEEKER_TELL_GAIN_OTHER, 0,
          huntsYou ? SEEKER_TELL_COLOR_YOU : SEEKER_TELL_COLOR_OTHER, 0, 0, 1, 0);
        if (!sprite) continue;
        entry.sprite = sprite;
        entry.serial = sprite.admissionSerial;
        entry.slot = this._activeSprites[this._liveSpriteCount - 1];
      }
      // Attach to the current projectile pose, not a launch-time position or extrapolated aim.
      const local = this._toLocalXZ(e.pos.x, e.pos.z, this._spawnLocalXZ);
      sprite.x = local.x; sprite.z = local.z;
      if (flashReduced) sprite.age = 0;
      anyLit = true;
    }
    this._seekerTellCullEach ||= (entry, id) => {
      if (entry.stamp !== this._seekerTellStamp) { this._retireSeekerTell(entry); this._seekerTellNext.delete(id); }
    };
    next.forEach(this._seekerTellCullEach);
    return anyLit;
  },

  _projectileSmokeCadenceStep(bodyRec, entityId, dt) {
    if (!bodyRec) return false;
    const smokeIntervalS = 0.05;
    if (!Number.isFinite(bodyRec.smokeAccS) || bodyRec.reset) {
      bodyRec.smokeAccS = ((entityId >>> 0) % 3) * (smokeIntervalS / 3);
    }
    bodyRec.smokeAccS += Math.max(0, dt);
    if (bodyRec.smokeAccS < smokeIntervalS) return false;
    bodyRec.smokeAccS %= smokeIntervalS;
    return true;
  },

  _emitProjectileTrails(dt) {
    if (!this._scene) return false;
    resetProjectileTrailDiag(this._projectileTrailDiag);
    this._refreshProjectileCandidates();
    const list = this._projectileCandidates;
    const diag = this._projectileTrailDiag;
    diag.candidates = list.length;
    if (!list.length) return false;

    const video = this.state.settings && this.state.settings.video;
    const q = (video && video.particleQuality) || 'high';
    const qualityMul = q === 'low' ? 0.45 : (q === 'med' || q === 'medium' ? 0.72 : 1.0);
    const motionMul = (video && video.motionReduce) ? 0.5 : 1.0;
    const burst = (this._burst || 1) * qualityMul * motionMul;
    const exceptionalSpeed = this._exceptionalSpeed
      ?? ((video && video.motionReduce) ? 0 : readOwnedExceptionalSpeed(this.state));
    this._projectileTrailFrameIndex = ((this._projectileTrailFrameIndex || 0) + 1) >>> 0;

    let anySpawned = false;
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (!e || !e.alive || e.type !== 'projectile') continue;
      const bodyRec = this._stepShotBody(e, dt);
      if (bodyRec && (bodyRec.reset || bodyRec.stopped)) continue;
      const data = e.data || EMPTY_PROJECTILE_DATA;
      const recipe = resolveWeaponRecipe(data.weaponId, data);
      if (recipeUsesRibbonWake(recipe)) continue;
      const prof = resolveProjectileTrailProfile(data.weaponId, data);
      const plan = buildProjectileTrailSpawnPlan(prof, e, burst, this._projectileTrailPlanScratch);
      if (plan.skip) continue;
      // Trails are frame dressing. The round keeps flying; the wake is only
      // painted while the body is on the glass.
      if (!this._projectileTrailOnFrame(e)) continue;
      if (plan.mode === 'propelled') {
        // Smoke is time-cadenced (20 Hz), not frame-cadenced: a 30 Hz present must not halve
        // the wake density. The accumulator rides the projectile body record, so it dies with
        // the shot and each round keeps a stable phase offset instead of pulsing in lockstep.
        plan.emitSmoke = this._projectileSmokeCadenceStep(bodyRec, e.id, dt);
      }
      const playerExceptional = e.ownerId === this.state.playerId ? exceptionalSpeed : 0;
      if (this._executeProjectileTrailPlan(plan, diag, playerExceptional)) anySpawned = true;
    }
    return anySpawned;
  },

  // per-frame engine-trail emission for every thrusting ship/drone (steady-state, pooled)
  // Cheap wake while `_trailEmitQuietIdle`: input / actuators / throttle / boost /
  // speed-proxy only — no full `_engineDriveFor` walk. Conservative: may
  // false-wake into one emit walk (re-latches); must not miss a real
  // thrust/coast wake. Soft-GPU fps not claimed.
  _trailEmitQuietMaybeAwake() {
    const state = this.state;
    if (!state) return true;
    if (state.mode && state.mode !== 'flight') return true;
    const version = vfxMembershipVersion(state, VFX_TRAIL_LANES);
    if (version !== this._trailEmitQuietIndexVersion) return true;
    const player = state.entities && state.entities.get(state.playerId);
    if (player && player.alive && (player.type === 'ship' || player.type === 'drone')) {
      if (player.flags && player.flags.boosting) return true;
      const actuators = this._actuatorsFor(player);
      if (actuators && (
        Math.abs(actuators.lateral || 0) > 0.001
        || Math.abs(actuators.yaw || 0) > 0.001
        || (actuators.reverse || 0) > 0.001
        || (actuators.main || 0) > 0.03
      )) return true;
      const inp = state.input;
      if (inp) {
        if (Number.isFinite(inp.turnIntent) && Math.abs(inp.turnIntent) > 0.2) return true;
        if (Number.isFinite(inp.moveZ) && inp.moveZ > 0.05) return true;
      }
      const frame = player._flightFrame || {};
      if ((Number.isFinite(frame.throttle) && frame.throttle > 0.03)
        || (Number.isFinite(frame.commandedThrottle) && frame.commandedThrottle > 0.03)) {
        return true;
      }
      const vx = player.vel && Number.isFinite(player.vel.x) ? player.vel.x : 0;
      const vz = player.vel && Number.isFinite(player.vel.z) ? player.vel.z : 0;
      if (vx !== 0 || vz !== 0) {
        const speed = Math.hypot(vx, vz);
        const maxFromEntity = Number.isFinite(player.maxSpeed) ? player.maxSpeed : 0;
        const maxFromFrame = Number.isFinite(frame.maxSpeed) ? frame.maxSpeed : 0;
        const maxSpeed = Math.max(1, maxFromEntity || maxFromFrame || 120);
        const speedDrive = Math.min(1, speed / Math.max(40, maxSpeed * 0.75));
        // Idle emit band is drive < 0.055 ≈ speedDrive*0.40 when throttle/boost idle.
        if (speedDrive * 0.40 >= 0.055) return true;
      }
    }
    const list = this._trailCandidates;
    if (!list || !list.length) return false;
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (!e || !e.alive || (e.type !== 'ship' && e.type !== 'drone')) continue;
      if (player && e.id === player.id) continue;
      if (e.flags && e.flags.docked) continue;
      if (e.flags && e.flags.boosting) return true;
      const frame = e._flightFrame || {};
      if ((Number.isFinite(frame.throttle) && frame.throttle > 0.03)
        || (Number.isFinite(frame.commandedThrottle) && frame.commandedThrottle > 0.03)) {
        return true;
      }
      const actuators = this._actuatorsFor(e);
      if (actuators && (
        Math.abs(actuators.lateral || 0) > 0.001
        || Math.abs(actuators.yaw || 0) > 0.001
        || (actuators.reverse || 0) > 0.001
        || (actuators.main || 0) > 0.03
      )) return true;
      const vx = e.vel && Number.isFinite(e.vel.x) ? e.vel.x : 0;
      const vz = e.vel && Number.isFinite(e.vel.z) ? e.vel.z : 0;
      if (vx !== 0 || vz !== 0) {
        const speed = Math.hypot(vx, vz);
        const maxFromEntity = Number.isFinite(e.maxSpeed) ? e.maxSpeed : 0;
        const maxFromFrame = Number.isFinite(frame.maxSpeed) ? frame.maxSpeed : 0;
        const maxSpeed = Math.max(1, maxFromEntity || maxFromFrame || 120);
        const speedDrive = Math.min(1, speed / Math.max(40, maxSpeed * 0.75));
        if (speedDrive * 0.40 >= 0.055) return true;
      }
    }
    return false;
  },

  _emitTrails(dt) {
    // Leaving flight clears the quiet latch; do not require mode==='flight' to
    // emit (harnesses and pre-flight ticks still walk candidates).
    if (this.state && this.state.mode && this.state.mode !== 'flight') {
      this._trailEmitQuietIdle = false;
    }
    this._trailAcc = (this._trailAcc || 0) + dt;
    // emit at ~60 Hz cadence (one trail particle per ship per ~16ms)
    if (this._trailAcc < 0.016) return false;
    // Quiet idle residual: consecutive emit ticks still walked all shipLike
    // candidates through `_engineDriveFor` with every drive below the idle band.
    // Latch after first empty emit (no engine trail / no damage smoke this tick);
    // wake on cheap maybe-awake. Soft-GPU fps not claimed.
    if (this._trailEmitQuietIdle) {
      this._refreshTrailCandidates();
      if (!this._trailEmitQuietMaybeAwake()) {
        this._trailAcc = 0;
        return false;
      }
    }
    const step = this._trailAcc; this._trailAcc = 0;
    this._trailFrameIndex++;
    resetTrailBudgetDiag(this._trailBudgetDiag);
    this._refreshTrailCandidates();
    const list = this._trailCandidates;
    const ctx = this._trailContext();
    const screenChecks = this._trailScreenChecks();
    let reducedEmitted = 0;
    let anyBusy = false;
    this._trailBudgetDiag.trailCandidates = list.length;

    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (!e.alive || (e.type !== 'ship' && e.type !== 'drone')) continue;
      if (e.flags && e.flags.docked) continue;

      const driveInfo = this._engineDriveFor(e);
      const braking = !!(driveInfo.retroOnly || (driveInfo.reverse > 0.05));
      if (driveInfo.drive < 0.055 && !braking) {
        // OVH-06b: a wounded body smokes even at rest (the ladder is hull truth, not throttle).
        if (bodyHitEnabled() && e.hullMax && e.hull < e.hullMax && bodyDamageTier(e.hull, e.hullMax) > 0
          && this._resolveTrailTier(e, ctx, screenChecks) !== TRAIL_TIER.SKIP) {
          this._emitDamageSmoke(e, e.hull / e.hullMax, step);
          anyBusy = true;
        }
        continue; // idle ships emit no engine trail
      }
      const tier = this._resolveTrailTier(e, ctx, screenChecks);
      if (tier === TRAIL_TIER.SKIP) {
        this._trailBudgetDiag.trailEmittersSkipped++;
        continue;
      }
      if (tier === TRAIL_TIER.REDUCED) {
        if (!this._trailCadenceAllows(e, tier)) {
          this._trailBudgetDiag.trailEmittersSkipped++;
          continue;
        }
        if (reducedEmitted >= TRAIL_REDUCED_EMIT_CAP) {
          this._trailBudgetDiag.trailEmittersSkipped++;
          continue;
        }
        reducedEmitted++;
      }
      const spawned = this._trailSpawnScratch
        || (this._trailSpawnScratch = { particles: 0, streaks: 0 });
      spawned.particles = 0;
      spawned.streaks = 0;
      if (driveInfo.drive > 0.03) {
        this._emitEngineTrail(e, driveInfo.drive, step, spawned);
      }
      this._recordTrailBudget(tier, spawned);
      anyBusy = true;
      // Overflow brake is a bow sheet. Production ships already own an honest retro jet.
      if (braking && !this._usesProductionThruster(e)) {
        const strength = Math.max(driveInfo.reverse || 0, driveInfo.brake || 0, 0.45);
        this._emitReverseNozzleTrail(e, 'reverse-left', strength);
        this._emitReverseNozzleTrail(e, 'reverse-right', strength);
      }
      // Damage smoke: a wounded ship trails smoke so its state is readable at a glance (V2 §9:
      // particles are information). Two tiers — wounded (<40% hull) gets wispy grey smoke,
      // critical (<18%) adds orange embers + denser smoke. Even a stationary/idle damaged ship
      // smokes, so you can spot a limping enemy without HUD readouts.
      if (tier !== TRAIL_TIER.SKIP && e.hullMax && e.hull < e.hullMax) {
        const frac = e.hull / e.hullMax;
        if (bodyDamageTier(e.hull, e.hullMax) > 0) {
          this._emitDamageSmoke(e, frac, step);
          anyBusy = true;
        }
      }
    }
    this._publishTrailBudgetDiag();
    if (!anyBusy) {
      this._trailEmitQuietIdle = true;
      this._trailEmitQuietIndexVersion = vfxMembershipVersion(this.state, VFX_TRAIL_LANES);
    } else {
      this._trailEmitQuietIdle = false;
    }
    return true;
  },

  // G18-04 engine-feel garnish (EC-G18 §3), player-scoped and presentation-only — it writes no
  // sim state and costs no physics:
  //   · ignition cough — when the engine lights from rest (throttle edge 0 → >0 while speed
  //     < 5), ONE short dark-grey exhaust puff behind the ship (0.4 s, fades). It rides the
  //     same SPR_PUFF pool the damage smoke and contact dust already use.
  //   · turn puffs — on a hard turn (yaw rate above 70% of the hull's own max) small
  //     side-thruster puffs vent on the OUTSIDE of the turn, at most 4 a second.
  // Both are silent under reduced motion and keep their edge/rate books honest while
  // suppressed, so nothing banked fires the frame the setting lifts.
  _updateEngineFeelPuffs(dt) {
    const state = this.state;
    const player = state && state.entities && state.entities.get(state.playerId);
    const live = !!(this._scene && player && player.alive && player.type === 'ship'
      && !(player.flags && player.flags.docked)
      && !(state.mode && state.mode !== 'flight')
      && !isCeresWorkfleetPropulsion(player));
    if (!live) {
      this._engineFeelPrevThrottle = 0;
      this._engineFeelNextTurnPuffS = 0;
      return;
    }
    const drive = this._engineDriveFor(player);
    const throttle = drive.throttle;
    const prev = this._engineFeelPrevThrottle || 0;
    this._engineFeelPrevThrottle = throttle;
    const now = Number.isFinite(worldNowFor(state)) ? worldNowFor(state) : (this._t || 0);
    const a11y = resolveVfxAccessibilityProfile(state.settings);
    if (a11y.id === 'reduced-motion' || a11y.id === 'reduced-motion-and-flash') {
      this._engineFeelNextTurnPuffS = now;
      return;
    }
    const rot = player.rot || 0;
    const cf = Math.cos(rot);
    const sf = Math.sin(rot);
    if (prev <= 0.03 && throttle > 0.03 && drive.speed < 5) {
      // Ignition cough — anchored at the same stern socket the boost ring reads, one spent puff.
      const socket = this._trailSocketWorldPose(player);
      const exhaustX = socket ? socket.forwardX : -cf;
      const exhaustZ = socket ? socket.forwardZ : -sf;
      const bx = (socket ? socket.x : player.pos.x - cf * (player.radius || 6))
        + exhaustX * BOOST_BURST_NOZZLE_CLEARANCE;
      const bz = (socket ? socket.z : player.pos.z - sf * (player.radius || 6))
        + exhaustZ * BOOST_BURST_NOZZLE_CLEARANCE;
      this._spawnSprite(SPR_PUFF, bx, 0.05, bz, IGNITION_COUGH_LIFE_S, 0.9, 2.8,
        0.5, 0.0, this._SMOKE_DARK, exhaustX * 5, exhaustZ * 5,
        1.4, Math.atan2(exhaustZ, exhaustX));
    }
    const angVel = Number.isFinite(player.angVel) ? player.angVel : 0;
    const profile = resolvePropulsionProfile(player, state);
    const maxYaw = profile && Number.isFinite(profile.maxYawRate) ? profile.maxYawRate : 0;
    if (maxYaw > 0 && Math.abs(angVel) > TURN_PUFF_YAW_FRACTION * maxYaw) {
      if (now >= (this._engineFeelNextTurnPuffS || 0)) {
        this._engineFeelNextTurnPuffS = now + TURN_PUFF_PERIOD_S;
        // angVel > 0 swings the nose to starboard (the rcsJets sign convention), so the outside
        // of the turn is the port side — where the bow thruster's exhaust actually leaves.
        const side = angVel > 0 ? -1 : 1;
        const rx = -sf;
        const rz = cf;
        const radius = player.radius || 6;
        const ox = player.pos.x + rx * side * radius * 0.85;
        const oz = player.pos.z + rz * side * radius * 0.85;
        this._spawnSprite(SPR_PUFF, ox, 0.05, oz, 0.45, 0.5, 1.9,
          0.45, 0.0, this._engineColor(player), rx * side * 6, rz * side * 6,
          1.3, Math.atan2(rz * side, rx * side));
      }
    } else {
      // Out of the hard band — re-arm so the next onset puffs on its first frame.
      this._engineFeelNextTurnPuffS = now;
    }
  },

  // Persistent damage smoke/ember trail for wounded ships. Severe wounds smoke harder and add hot
  // embers; the smoke lingers (low drag, long life) so it leaves a visible trail even when slow.
  // c0/c1 are the color scratch pair; we reuse this._c0/_c1 like the other emitters.
  _SMOKE_GREY: '#3a3a40',
  _SMOKE_DARK: '#18181c',
  _EMBER_HOT: '#ff7a2c',
  _EMBER_DIM: '#7a2a10',
  // Ribbon trails for medium-large ships: maintained per entity, updated each trail tick
  _ribbonTrails: null,
  // NPC wake fleet batch — one BufferGeometry + one program for every batched ribbon lane
  // Lanes are checked out per entity id in _ribbonTrails;
  // the map's dispose() calls are slot checkouts, so joins/leaves never allocate.
  _ribbonBatch: null,
  _initRibbonTrails() {
    this._ribbonTrails = new Map();
    // The fleet wake batch is one mesh and one program for every NPC lane. Minted on the first
    // NPC thrust it linked that program inside the fight (the staged exemplar's copy had been
    // released with the exemplar). Minted with the scene, it is one of the VFX owner roots the
    // opening compiles and makes resident behind the veil, and its own material keeps the
    // program alive for the whole run.
    this._ensureRibbonBatch(false);
  },

  _ensureRibbonBatch(compile = false) {
    if (this._ribbonBatch || !this._scene) return this._ribbonBatch;
    const batch = createRibbonTrailBatch(this._scene, {
      capacity: RIBBON_NPC_OWNER_CAP,
      nSeg: NPC_RIBBON_SEGMENTS,
    });
    this._ribbonBatch = batch;
    // Compile once at mint: every lane shares this mesh, so one compileObjectPipelines call
    // covers the whole cohort (the solo path pays it per mesh).
    if (compile) {
      const trailRender = this.state && this.state.render;
      if (trailRender && typeof trailRender.compileObjectPipelines === 'function') {
        Promise.resolve(trailRender.compileObjectPipelines(batch.mesh)).catch(() => null);
      }
    }
    return batch;
  },

  _mintNpcRibbonTrail(entity, width, { compile = false } = {}) {
    const batch = this._ensureRibbonBatch(compile);
    // Full batch → null; the caller's update walk treats it like a skipped mint.
    return batch ? batch.acquire(this._engineColor(entity), width) : null;
  },

  _retireRibbonTrail(entityId, dispose = false) {
    if (!this._ribbonTrails) return;
    const trail = this._ribbonTrails.get(entityId);
    if (!trail) return;
    if (dispose) {
      trail.dispose();
      this._ribbonTrails.delete(entityId);
    } else {
      trail.clear();
    }
  },

  _resetRibbonTrails(entityId = null) {
    if (!this._ribbonTrails || !this._ribbonTrails.size) return;
    if (entityId != null) {
      const trail = this._ribbonTrails.get(entityId);
      if (trail && typeof trail.clear === 'function') trail.clear();
      return;
    }
    for (const trail of this._ribbonTrails.values()) {
      if (trail && typeof trail.clear === 'function') trail.clear();
    }
  },

  _updateRibbonTrails(dt) {
    if (!this._ribbonTrails || !this._scene) return false;
    const settings = this.state && this.state.settings;
    const video = settings && settings.video || EMPTY_VIDEO_SETTINGS;
    const enabled = richEngineTrailsEnabled(video);
    if (!enabled) {
      if (this._ribbonTrailsEnabledLast !== false) this._resetRibbonTrails();
      this._ribbonTrailsEnabledLast = false;
      return false;
    }
    this._ribbonTrailsEnabledLast = true;
    // Share `_trailEmitQuietIdle`: when no ribbon owners are live and emit is
    // quiet-latched, skip the candidate drive/tier walk. Retiring wakes still
    // need the loop while `_ribbonTrails.size > 0`. Soft-GPU fps not claimed.
    if (this._trailEmitQuietIdle
      && this._ribbonTrails.size === 0
      && !this._trailEmitQuietMaybeAwake()) {
      return false;
    }
    this._refreshTrailCandidates();
    const state = this.state;
    const ctx = this._trailContext();
    const screenChecks = this._trailScreenChecks();
    const accessibilityProfile = resolveVfxAccessibilityProfile(settings);
    const flashReduce = accessibilityProfile.flashOpacityScale < 1;
    let active = false;
    let npcOwners = 0;
    let ordinaryNpcOwners = 0;
    const targetEntity = ctx.targetId != null ? state.entities.get(ctx.targetId) : null;
    const reserveTargetOwner = !!(targetEntity && targetEntity.alive
      && (targetEntity.type === 'ship' || targetEntity.type === 'drone')
      && (targetEntity.radius || 0) >= 22);
    for (let i = 0; i < this._ribbonCandidates.length; i++) {
      const e = this._ribbonCandidates[i];
      if (!e.alive || (e.type !== 'ship' && e.type !== 'drone')) continue;
      const isPlayer = e.id === state.playerId;
      // Player history wake is the unified plasma stream — never the solid ribbon snake.
      if (isPlayer) {
        this._retireRibbonTrail(e.id, true);
        continue;
      }
      if (e.flags && e.flags.docked) {
        this._retireRibbonTrail(e.id, !isPlayer);
        continue;
      }
      const tier = this._resolveTrailTier(e, ctx, screenChecks);
      if (tier === TRAIL_TIER.SKIP) {
        this._retireRibbonTrail(e.id, !isPlayer);
        continue;
      }
      if (isCeresWorkfleetPropulsion(e)) {this._retireRibbonTrail(e.id, true);continue;}
      const driveInfo = this._engineDriveFor(e);
      const speed = Math.hypot((e.vel && e.vel.x) || 0, (e.vel && e.vel.z) || 0);
      if (speed < 4 && driveInfo.drive < 0.04) {
        // INF-047: a stopped hull stops EARNING history; the committed wake stays where it
        // was laid and fades by age alone (trail.retire), never wiped because the speed
        // read zero. Only the age factor changes its visibility.
        const retiring = this._ribbonTrails.get(e.id);
        if (retiring && typeof retiring.retire === 'function' && typeof retiring.rebuild === 'function') {
          retiring.retire(this._t);
          retiring.rebuild(0.6, (this._t * (flashReduce ? 0.18 : 0.34)) % 1, this._t, 1.5);
          if (retiring.inspect().visiblePointCount > 0) active = true;
        } else {
          this._retireRibbonTrail(e.id, !isPlayer);
        }
        continue;
      }
      if (!isPlayer) {
        const isPriorityTarget = reserveTargetOwner && e.id === ctx.targetId;
        const ordinaryCap = RIBBON_NPC_OWNER_CAP - (reserveTargetOwner ? 1 : 0);
        if ((!isPriorityTarget && ordinaryNpcOwners >= ordinaryCap)
          || (isPriorityTarget && npcOwners >= RIBBON_NPC_OWNER_CAP)) {
          this._retireRibbonTrail(e.id, true);
          continue;
        }
        if (!isPriorityTarget) ordinaryNpcOwners++;
        npcOwners++;
      }
      let trail = this._ribbonTrails.get(e.id);
      if (!trail) {
        const w = Math.max(1.45, (e.radius || 14) * 0.095);
        // Player ribbons were retired above; every live mint here is an NPC wake. The batched
        // lane shares the fleet geometry.
        trail = this._mintNpcRibbonTrail(e, w);
        if (!trail) continue;
        this._ribbonTrails.set(e.id, trail);
      }
      // sample from engine nozzle (rear of ship); socket/entity XZ are galactic-global → frame-local.
      // Socket-less fallback presents at the drawn hull's moment — the raw sim pose sits up to one
      // tick of travel ahead of the fence-blended hull and sawtooths against it every tick.
      const anchorAlpha = this._renderInterpolationAlpha();
      const anchorRot = presentedAnchorRot(e, anchorAlpha);
      const cf = Math.cos(anchorRot), sf = Math.sin(anchorRot);
      const back = (e.radius || 14) * 0.88;
      const sock = this._wakeTrailSocketWorldPose(e);
      const anchor = presentedAnchorXZ(e, anchorAlpha, this._presentedAnchorXZScratch());
      const txG = sock ? sock.x : anchor.x - cf * back;
      const tzG = sock ? sock.z : anchor.z - sf * back;
      const local = this._toLocalXZ(txG, tzG, this._spawnLocalXZ);
      const radius = Math.max(4, e.radius || 14);
      const spacing = Math.max(RIBBON_MIN_SAMPLE_SPACING_WU, radius * 0.12);
      const frameSeconds = Math.max(1 / 60, Math.min(0.1, Number.isFinite(dt) ? dt : 0));
      const expectedTravel = speed * frameSeconds;
      const discontinuity = Math.min(
        RIBBON_DISCONTINUITY_MAX_WU,
        Math.max(
          RIBBON_DISCONTINUITY_FLOOR_WU,
          radius * 12,
          expectedTravel * 1.75 + radius * 2,
        ),
      );
      trail.follow(
        local.x,
        local.z,
        sock ? sock.angle + Math.PI : e.rot,
        dt,
        e,
        spacing,
        discontinuity,
        1 / VFX_RIBBON_TRAILS_HZ,
      );
      const speedRatio = speed / Math.max(1, e.maxSpeed || (e.data && e.data.maxSpeed) || 1);
      const opacity = Math.min(0.86,
        0.28 + Math.min(1, driveInfo.drive) * 0.42 + driveInfo.boost * 0.12
          + Math.min(1, speedRatio / 2) * 0.10) * (flashReduce ? 0.58 : 1);
      const radiance = (1.5 + driveInfo.boost * 0.28 + Math.min(1, speedRatio / 2) * 0.22)
        * (flashReduce ? 0.72 : 1);
      const scroll = (this._t * (flashReduce ? 0.18 : 0.34)) % 1;
      const cadenceAllows = tier === TRAIL_TIER.REDUCED && this._trailCadenceAllows(e, tier);
      const cadenceFresh = !cadenceAllows || typeof trail.claimCadence !== 'function'
        || trail.claimCadence(this._trailFrameIndex);
      const fullGeometryUpdate = isPlayer || tier !== TRAIL_TIER.REDUCED
        || (cadenceAllows && cadenceFresh);
      if (fullGeometryUpdate || typeof trail.syncHead !== 'function') {
        trail.rebuild(opacity, scroll, this._t, radiance);
      } else {
        trail.syncHead(opacity, scroll, this._t, radiance);
      }
      active = active || !!(trail.getMesh && trail.getMesh().visible);
    }
    // Dispose dead/non-candidate entities; a replacement object retaining the same id is reset by
    // follow's owner-identity check before it can inherit the previous hull's wake.
    for (const [id, trail] of this._ribbonTrails) {
      const e = state.entities.get(id);
      const eligible = e && e.alive
        && (e.type === 'ship' || e.type === 'drone')
        && (e.id === state.playerId || (e.radius || 0) >= 22);
      if (!eligible) { trail.dispose(); this._ribbonTrails.delete(id); }
    }
    return active;
  },

  _emitDamageSmoke(e, frac, dt) {
    if (!this._scene) return;
    // severity 0..1: 0 at the first damage state (60%, OVH-06b), 1 at death's door (0%)
    const severe = bodyHitEnabled() ? Math.max(0, Math.min(1, (0.60 - frac) / 0.60))
      : Math.max(0, Math.min(1, (0.40 - frac) / 0.40));
    const bodyTier = bodyDamageTier(e.hull, e.hullMax);
    // Wound-local smoke (inf-wound-smoke): the scar book already knows where this hull was
    // opened — hull-local wound seats with a severity, an age, and the striking weapon's own
    // color. Smoke rises from those wounds, so the flank that took the fire smokes hardest and
    // the picture reads as a damage map, not a symmetric blob. A wound inside the vent window
    // still breathes a beat of the striking weapon's tinted vapor before it greys. Ships hurt
    // without a recorded contact (fields, DoTs) keep the legacy centre offsets below.
    const causeLayer = this._ensureCauseMarks();
    const wounds = causeLayer
      ? collectHullWounds(causeLayer.scars, e.id, this._causeNow(), this._woundScratch || (this._woundScratch = []))
      : null;
    const hasWounds = !!(wounds && wounds.length);
    if (hasWounds) {
      if (!this._woundPointScratch) this._woundPointScratch = { x: 0, z: 0 };
      if (!this._woundBeatScratch) this._woundBeatScratch = {};
    }
    // emit rate scales with severity; cap so a swarm of wounded ships can't drown the pool.
    // throttle the smoke to ~every other trail tick to stay cheap, harder when critical.
    // Per-body cadence: one global accumulator let a single wounded ship starve every other.
    const smokeAcc = this._smokeAccById || (this._smokeAccById = new Map());
    if (smokeAcc.size > 256) smokeAcc.clear();
    const acc = (smokeAcc.get(e.id) || 0) + dt * (0.6 + severe * 1.4);
    if (acc < 0.032) { smokeAcc.set(e.id, acc); return; }
    const n = acc >= 0.064 ? 2 : 1;
    smokeAcc.set(e.id, 0);

    const r = e.radius || 4;
    // emit from a few offsets around the hull center (a burning ship doesn't smoke from one point)
    const cf = Math.cos(e.rot), sf = Math.sin(e.rot);
    // carry slightly with the ship's motion so the trail streams behind
    const vx = -(e.vel.x || 0) * 0.15;
    const vz = -(e.vel.z || 0) * 0.15;
    const now = this._causeNow();

    for (let k = 0; k < n; k++) {
      let slot = null;
      let sx; let sz;
      if (hasWounds) {
        // Round-robin the hottest wounds so one emit cycle samples the damage map instead of
        // always the same hole. Deterministic off the emit counter — no sim RNG consumed.
        this._woundCursor = ((this._woundCursor || 0) + 1) % wounds.length;
        slot = wounds[this._woundCursor].slot;
        const point = woundWorldPoint(slot, e, this._woundPointScratch);
        if (!point) { slot = null; }
        else { sx = point.x; sz = point.z; }
      }
      if (!slot) {
        // pick a spot on the hull: alternate rear-ish and mid-side so the smoke looks like it's
        // venting from multiple breaches, not a single exhaust.
        const off = (k === 0 ? -0.3 : 0.25) * r + (Math.random() - 0.5) * r * 0.4;
        const lat = (Math.random() - 0.5) * r * 0.7;
        sx = e.pos.x + cf * off - sf * lat;
        sz = e.pos.z + sf * off + cf * lat;
      }
      const beat = slot ? resolveWoundBeat(slot, now, this._woundBeatScratch) : null;

      // grey smoke puff: grows, drifts back, fades. Long life + low drag = a lingering trail.
      this._c0.set(this._SMOKE_GREY); this._c1.set(this._SMOKE_DARK);
      const drift = 4 + Math.random() * 6;
      const da = Math.atan2(-(e.vel.z || drift), -(e.vel.x || 0)) + (Math.random() - 0.5) * 1.2;
      this._spawnParticle(
        sx, sz,
        vx + Math.cos(da) * drift * 0.4, vz + Math.sin(da) * drift * 0.4,
        0.9 + severe * 0.6,        // life: longer when worse
        2.2 + severe * 1.5,        // size0: small
        6.0 + severe * 5.0,        // size1: billows out
        this._c0, this._c1,
        0.6,                        // drag: low, so it lingers
        1.5 + Math.random() * 2.0,  // y: rises above the deck
        3.0 + Math.random() * 2.0,  // vy: buoyant rise
      );

      // Fresh energy-weapon wound: a short breath of the striking weapon's own tinted vapor,
      // dimmer and tighter than the grey billow, gone well before the scar's weapon glow —
      // the vent names the gun, the grey smoke keeps saying "hurt here" after it clears.
      if (beat && beat.vent01 > 0) {
        this._c0.setRGB(beat.r, beat.g, beat.b);
        this._c1.set(this._SMOKE_GREY);
        this._spawnParticle(
          sx, sz,
          vx * 0.5, vz * 0.5,
          0.45 + beat.vent01 * 0.25, // short breath, tied to the vent window
          1.2 + beat.heat,           // tighter than the grey puff
          3.4 + beat.heat * 1.6,
          this._c0, this._c1,
          1.2,                       // more drag: the gas stalls at the tear
          1.2, 4.2,
        );
      }

      // critical-only hot embers: bright orange sparks that flicker out fast — reads as "this ship
      // is about to die" without needing a health bar. Sparse so it doesn't spam the pool.
      // Wounded hulls throw them at the wound seat itself.
      if (severe > 0.55 && Math.random() < 0.5) {
        this._c0.set(this._EMBER_HOT); this._c1.set(this._EMBER_DIM);
        const ea = Math.random() * Math.PI * 2;
        const es = 10 + Math.random() * 16;
        this._spawnParticle(
          sx, sz,
          Math.cos(ea) * es, Math.sin(ea) * es,
          0.35, 1.0, 0.2,
          this._c0, this._c1,
          2.5, 1.0 + Math.random() * 1.5, 6.0 + Math.random() * 4.0,
        );
      }

      // OVH-06b damage ladder. <=60%: the smoke above. <=30%: sparks off the wound seat.
      // <=10%: flame at the seat. Seeded from the body id and the trail frame, so the same
      // moment draws the same picture and nothing here touches state.rng or Math.random.
      if (bodyTier >= BODY_TIER_SPARKS) {
        const rates = tierEmitRates(bodyTier);
        const frameKey = this._trailFrameIndex | 0;
        const flashReduced = this._isReduced();
        if (seed01(e.id, frameKey, 41 + k) < rates.spark / 24 * (flashReduced ? 0.5 : 1)) {
          const a = seedSigned(e.id, frameKey, 51 + k) * Math.PI;
          const sp = 14 + seed01(e.id, frameKey, 61 + k) * 22;
          this._spawnProjectileTrailStreak(sx, 0.3, sz, 0.22, 0.11, 2.6 + severe * 1.6,
            flashReduced ? 0.5 : 0.9, '#ffc873',
            Math.cos(a) * sp + vx, Math.sin(a) * sp + vz, Math.cos(a), Math.sin(a));
        }
        if (bodyTier >= BODY_TIER_FIRE && seed01(e.id, frameKey, 71 + k) < rates.fire / 24) {
          this._c0.set('#ff9a3a'); this._c1.set('#4a1a0a');
          const fa = seedSigned(e.id, frameKey, 81 + k) * 0.6;
          this._spawnParticle(
            sx, sz,
            vx + Math.cos(fa) * 3, vz + Math.sin(fa) * 3,
            0.34, 2.4, 0.6, this._c0, this._c1,
            1.6, 0.8, 7.0 + seed01(e.id, frameKey, 91 + k) * 3.0,
          );
        }
      }
    }
  },


  _integrateParticles(dt) {
    const dynamicOwner = this._particleDynamicBufferOwner;
    if (dynamicOwner && dynamicOwner.invalid) {
      if (this._shardMesh) this._shardMesh.count = 0;
      return;
    }
    if (this._liveCount <= 0) {
      this._pDrawMax = 0;
      // Quiet settled flight: vfx.update always calls integrate even when live===0.
      // After one commit(0), mesh.count is already 0 — re-assert + bindings sweep is pure CPU.
      if (this._particlesPublishedIdle) return;
      assertDynamicBufferOwnerWritable(dynamicOwner);
      if (!commitDynamicBufferOwner(dynamicOwner, 0) && this._shardMesh) this._shardMesh.count = 0;
      this._particlesPublishedIdle = true;
      return;
    }
    this._particlesPublishedIdle = false;
    assertDynamicBufferOwnerWritable(dynamicOwner);
    const pos = this._pPos, col = this._pCol, size = this._pSize, alpha = this._pAlpha;
    const active = this._activeParticles;
    const packedSlots = this._pPackedParticleSlots;
    const admissionSerials = this._particleAdmissionSerial;
    let cursor = 0;
    while (cursor < this._liveCount) {
      const i = active[cursor];
      let age = this._age[i] + dt;
      const life = this._life[i];
      if (age >= life) {
        this._retireParticle(i);
        continue;
      }
      this._age[i] = age;
      const t = age / life;

      const dr = this._drag[i];
      const damp = 1 - Math.min(1, dr * dt);
      this._vx[i] *= damp; this._vy[i] *= damp; this._vz[i] *= damp;
      this._px[i] += this._vx[i] * dt;
      this._py[i] += this._vy[i] * dt;
      this._pz[i] += this._vz[i] * dt;

      // CPU particle slots remain stable for lifetime/recycling semantics. GPU records instead
      // follow the already-dense active list so a high recycled slot cannot turn two particles
      // into a capacity-wide upload and hole-filled draw.
      const i3 = cursor * 3;
      pos[i3] = this._px[i]; pos[i3 + 1] = this._py[i]; pos[i3 + 2] = this._pz[i];
      col[i3] = this._cr0[i] + (this._cr1[i] - this._cr0[i]) * t;
      col[i3 + 1] = this._cg0[i] + (this._cg1[i] - this._cg0[i]) * t;
      col[i3 + 2] = this._cb0[i] + (this._cb1[i] - this._cb0[i]) * t;
      let seed = admissionSerials ? (admissionSerials[i] * 0.618033988749895) % 1 : 0.5;
      if (seed < 0) seed += 1;
      size[cursor] = particleLifeSize(this._size0[i], this._size1[i], t);
      alpha[cursor] = particleLifeAlpha(t, seed);
      if (!packedSlots || packedSlots[cursor] !== i) {
        this._pTrailAxis[cursor] = this._particleTrailAxis[i];
        this._pTrailStretch[cursor] = this._particleTrailStretch[i];
        if (dynamicOwner) {
          markDynamicBufferItems(dynamicOwner, PARTICLE_TRAIL_AXIS, cursor);
          markDynamicBufferItems(dynamicOwner, PARTICLE_TRAIL_STRETCH, cursor);
        }
        if (packedSlots) packedSlots[cursor] = i;
      }
      cursor++;
    }
    this._pDrawMax = this._liveCount;
    // The shard cloud draws mesh.count instances (set by the owner commit); no vertex drawRange.
    if (dynamicOwner) {
      if (this._liveCount > 0) {
        markDynamicBufferItems(dynamicOwner, PARTICLE_POSITION, 0, this._liveCount);
        markDynamicBufferItems(dynamicOwner, PARTICLE_COLOR, 0, this._liveCount);
        markDynamicBufferItems(dynamicOwner, PARTICLE_SIZE, 0, this._liveCount);
        markDynamicBufferItems(dynamicOwner, PARTICLE_ALPHA, 0, this._liveCount);
      }
      commitDynamicBufferOwner(dynamicOwner, this._liveCount);
    } else if (this._liveCount > 0) {
      this._pGeo.attributes.aShardPos.needsUpdate = true;
      this._pGeo.attributes.aColor.needsUpdate = true;
      this._pGeo.attributes.aSize.needsUpdate = true;
      this._pGeo.attributes.aAlpha.needsUpdate = true;
      this._pGeo.attributes.aTrailAxis.needsUpdate = true;
      this._pGeo.attributes.aTrailStretch.needsUpdate = true;
      this._shardMesh.count = this._liveCount;
    }
  },

  _integrateTrailStreaks(dt) {
    if (this._liveTrailStreakCount <= 0) return;
    const st = this._ts;
    const active = this._activeTrailStreaks;
    let cursor = 0;
    while (cursor < this._liveTrailStreakCount) {
      const i = active[cursor];
      const s = st[i];
      s.age += dt;
      const t = s.age / s.life;
      if (t >= 1) { this._retireTrailStreak(i); continue; }
      s.x += s.vx * dt;
      s.z += s.vz * dt;
      const scale = s.size0 + (s.size1 - s.size0) * t;
      // Hold the authored streak brightness, then erode the final stretch to nothing:
      // the streak runs out of material instead of popping out while still 15% visible.
      const erode = t < 0.55 ? 1 : 1 - smoothstep01((t - 0.55) / 0.45);
      const op = s.op0 * (1 - t * 0.85) * erode;
      this._writeTrailStreakInstance(i, cursor, scale, op);
      cursor++;
    }
    this._commitTrailStreakInstances();
  },

  _integrateSprites(dt) {
    if (this._liveSpriteCount <= 0 && !this._tetherWispLive) {
      this._tetherWispPublished = false;
      // Quiet settled flight: vfx.update still calls integrate when live===0.
      // After one reset+commit(0) across 4 buckets, mesh.count is already 0 —
      // re-assert + bindings sweep is pure CPU. Soft-GPU fps not claimed.
      if (this._spritesPublishedIdle) return;
      resetInstancedSpriteBuckets(this._spriteBatches);
      commitInstancedSpriteBuckets(this._spriteBatches);
      this._spritesPublishedIdle = true;
      return;
    }
    this._spritesPublishedIdle = false;
    resetInstancedSpriteBuckets(this._spriteBatches);
    {
      const cam0 = this.state && this.state.render && this.state.render.camera;
    if (cam0 && cam0.position && Number.isFinite(cam0.fov) && this._spriteBatches.lodCam) {
      const lc = this._spriteBatches.lodCam;
      lc.x = cam0.position.x; lc.y = cam0.position.y; lc.z = cam0.position.z;
      lc.k = 1 / (2 * Math.tan(cam0.fov * Math.PI / 360));
    }
    }
    const st = this._spr, active = this._activeSprites;
    const smokeOrder = this._smokeSpriteOrder;
    let smokeCount = 0;
    let cursor = 0;
    while (cursor < this._liveSpriteCount) {
      const i = active[cursor];
      const s = st[i];
      s.age += dt;
      const t = s.age / s.life;
      if (t >= 1) { this._retireSprite(i); continue; }
      let scale, op;
      if (s.kind === SPR_RING) {
        // A shock front arrives early, then cools in place: it reaches its radius while
        // radiance is still falling, instead of expanding at full brightness to a uniform
        // fade that dies exactly at maximum extent. Per-seed timing desynchronizes
        // simultaneous rings so they never share one terminal beat.
        const e = easeOutCubic(Math.min(1, t * (1.25 + 0.5 * s.seed)));
        scale = s.size0 + (s.size1 - s.size0) * e;
        op = s.op0 * Math.pow(1 - t, 1.15 + 0.5 * s.seed);
      } else if (s.kind === SPR_FRESNEL) {
        // shield ripple: snap out to full radius fast (rim feel), then a short bright pulse fade
        const e = easeOutCubic(Math.min(1, t * 2.2));
        scale = s.size0 + (s.size1 - s.size0) * e;
        // pulse: bright spike near impact then quadratic fade-out
        op = s.op0 * (1 - t) * (0.6 + 0.4 * Math.cos(t * Math.PI * 3));
        if (op < 0) op = 0;
      } else if (s.kind === SPR_PUFF) {
        // Billow then settle: dust reaches most of its dilution early and hangs as a
        // residual volume, instead of expanding at constant rate until the frame it dies.
        scale = s.size0 + (s.size1 - s.size0) * spritePuffGrowth(t, s.seed);
        op = s.op0 + (s.op1 - s.op0) * t;
        s.x += s.vx * dt; s.z += s.vz * dt;
      } else if (s.kind === SPR_COMBUSTION) {
        // The expanding support contains an advected 3D density/temperature film. Age selects
        // the simulation frame; optical energy remains independently accessibility-adjusted.
        const develop = easeOutCubic(Math.min(1, t * 2.4));
        scale = s.size0 + (s.size1 - s.size0) * develop;
        op = s.op0 * Math.max(0, 1 - t * (0.75 + t * 0.25));
        s.x += s.vx * dt; s.z += s.vz * dt;
      } else { // SPR_FLASH — quick punch
        const e = easeOutCubic(Math.min(1, t * 1.2));
        scale = s.size0 + (s.size1 - s.size0) * e;
        op = s.op0 * (1 - t * t);
        s.x += s.vx * dt; s.z += s.vz * dt;
      }
      if (s.kind === SPR_PUFF) {
        smokeOrder[smokeCount++] = i;
        cursor++;
        continue;
      }
      const flip = this._spriteBatches.flip;
      if (flip && (s.kind === SPR_COMBUSTION || s.kind === SPR_RING || s.kind === SPR_FRESNEL)) {
        // Authored flipbooks (LOOK-05C): the painted fireball / shock ring replaces the volume
        // proxy; the square quad faces the camera and the sheet fills ~70% of its cell.
        const fire = s.kind === SPR_COMBUSTION;
        writeInstancedSpriteFields(
          this._spriteBatches, fire ? 'flipFire' : 'flipRing',
          s.x, s.y, s.z, scale * (fire ? 1.35 : 1.2), scale * (fire ? 1.35 : 1.2), scale * (fire ? 1.35 : 1.2),
          s.roll, s.r, s.g, s.b, op, t, s.seed, s.axis,
        );
        cursor++;
        continue;
      }
      if (flip && s.kind === SPR_FLASH && scale >= 6) {
        // Sparks and embers ride the flash glow: an authored burst, not just a soft disc.
        writeInstancedSpriteFields(
          this._spriteBatches, 'flipSpark',
          s.x, s.y, s.z, scale * 1.15, scale * 1.15, scale * 1.15,
          s.roll, s.r, s.g, s.b, op * 0.7, t, s.seed, s.axis,
        );
      }
      const bucketKind = s.kind === SPR_COMBUSTION
        ? 'combustion'
        : (s.kind === SPR_RING || s.kind === SPR_FRESNEL);
      writeInstancedSpriteFields(
        this._spriteBatches,
        bucketKind,
        s.x,
        s.y,
        s.z,
        scale,
        scale * s.aspect,
        scale / Math.sqrt(s.aspect),
        s.roll,
        s.r,
        s.g,
        s.b,
        op,
        t,
        s.seed,
        s.axis,
      );
      cursor++;
    }

    // Three.js cannot sort the instances inside one transparent InstancedMesh. Sort only the
    // normal-blended smoke instances by camera distance before writing them; glow and rings stay
    // in their cheaper additive path. Insertion sort is allocation-free and efficient for this
    // bounded, usually small pool whose ordering changes gradually between adjacent frames.
    const camera = this.state && this.state.render && this.state.render.camera;
    // VFX-02: the protected-hull census is built once here for the whole smoke pass.
    this._smokeProtectedFrame = false;
    const camX = camera && camera.position ? camera.position.x : 0;
    const camY = camera && camera.position ? camera.position.y : 0;
    const camZ = camera && camera.position ? camera.position.z : 0;
    for (let a = 1; a < smokeCount; a++) {
      const index = smokeOrder[a];
      const sprite = st[index];
      const dx = sprite.x - camX;
      const dy = sprite.y - camY;
      const dz = sprite.z - camZ;
      const distanceSq = dx * dx + dy * dy + dz * dz;
      let b = a - 1;
      while (b >= 0) {
        const previous = st[smokeOrder[b]];
        const pdx = previous.x - camX;
        const pdy = previous.y - camY;
        const pdz = previous.z - camZ;
        const previousDistanceSq = pdx * pdx + pdy * pdy + pdz * pdz;
        if (previousDistanceSq >= distanceSq) break;
        smokeOrder[b + 1] = smokeOrder[b];
        b--;
      }
      smokeOrder[b + 1] = index;
    }
    for (let orderIndex = 0; orderIndex < smokeCount; orderIndex++) {
      const s = st[smokeOrder[orderIndex]];
      const t = s.age / s.life;
      const scale = s.size0 + (s.size1 - s.size0) * spritePuffGrowth(t, s.seed);
      // VFX-02: a smoke body may not bury a boss or the player. The cap is measured where the
      // sprite is actually written, so every emitter (residue billows, pressure shears, dust
      // vents) obeys the same rule instead of each one re-deriving it.
      const cap = this._smokeOpacityCapNear(s.x, s.z, scale);
      const smokeOpacity = (s.op0 + (s.op1 - s.op0) * t) * cap;
      if (this._spriteBatches.flip) {
        writeInstancedSpriteFields(
          this._spriteBatches, 'flipSmoke',
          s.x, s.y, s.z, scale * 1.3, scale * 1.3, scale * 1.3,
          s.roll, s.r, s.g, s.b, smokeOpacity, t, s.seed, s.axis,
        );
        continue;
      }
      writeInstancedSpriteFields(
        this._spriteBatches,
        'smoke',
        s.x,
        s.y,
        s.z,
        scale,
        scale * s.aspect,
        scale / Math.sqrt(s.aspect),
        s.roll,
        s.r,
        s.g,
        s.b,
        smokeOpacity,
        t,
        s.seed,
        s.axis,
      );
    }
    // Line energy (LOOK-05C): one authored plasma-arc flipbook stretched along the live cable,
    // looping its crackle at ~14 fps; the cable shader keeps owning the rope itself.
    const wisp = this._tetherWisp;
    if (this._tetherWispLive && wisp && this._spriteBatches.flip && camera && camera.matrixWorldInverse) {
      this._tetherWispLive = false;
      const e = camera.matrixWorldInverse.elements;
      const dx = wisp.bx - wisp.ax, dz = wisp.bz - wisp.az;
      // Chord projected onto the camera's screen axes gives the in-plane roll.
      const roll = Math.atan2(e[1] * dx + e[9] * dz, e[0] * dx + e[8] * dz);
      const len = Math.hypot(dx, dz);
      const crackle = (this._t * 14) % 1;
      // Keep the plasma-arc crackle strictly inside the bow-to-hitch span and tight to the core
      // filament so it never overshoots onto the player ship or blankets the target hull.
      const spanLen = Math.max(8, len * 0.88);
      const spanWidth = Math.min(11, 4.2 + len * 0.025);
      writeInstancedSpriteFields(
        this._spriteBatches, 'flipWisp',
        (wisp.ax + wisp.bx) * 0.5, 1.75, (wisp.az + wisp.bz) * 0.5,
        spanLen, spanLen, spanWidth,
        roll, wisp.r, wisp.g, wisp.b, wisp.opacity, crackle, 0, roll,
      );
      this._tetherWispPublished = true;
    }
    commitInstancedSpriteBuckets(this._spriteBatches);
  },
};

function _makeProjectileTrailSelfCheckHarness(projectiles, video = {}) {
  const scene = new THREE.Scene();
  const player = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 12 };
  const entities = new Map([[player.id, player]]);
  const entityList = [player, ...projectiles];
  for (const p of projectiles) entities.set(p.id, p);
  const state = {
    playerId: player.id,
    entities,
    entityList,
    settings: {
      video: {
        particleQuality: 'high',
        motionReduce: false,
        engineTrails: false,
        bloom: true,
        ...video,
      },
    },
    render: { scene },
    content: {},
  };
  const system = Object.create(vfx);
  // The minimal bus the presentation lane really touches: subscriptions for init and
  // emit for prompt-deck adapters (SWITCHBACK interactions fail fast without an
  // emitting bus), so a full update pass runs headless without owning the UI deck.
  system.init({ state, bus: { on() {}, emit() {} }, helpers: {} });
  return system;
}

function _selfCheckProjectile(id, weaponId, extraData = {}, position = null) {
  const spawn = position || { x: 100 + id * 20, z: 50 };
  return {
    id,
    type: 'projectile',
    alive: true,
    pos: { x: spawn.x, z: spawn.z },
    vel: { x: 280, z: 40 },
    rot: 0,
    radius: 1.2,
    data: { weaponId, kind: 'bullet', ...extraData },
  };
}

export function runProjectileTrailEmissionSelfCheck() {
  const errors = [];
  const fail = (msg) => errors.push(msg);

  const projectiles = [
    _selfCheckProjectile(10, 'wpn_autocannon_m', { damageType: 'kinetic' }),
    _selfCheckProjectile(11, 'wpn_missile_rack_m', { kind: 'missile', damageType: 'explosive' }),
    _selfCheckProjectile(12, 'wpn_plasma_cannon_m', { damageType: 'thermal' }),
    _selfCheckProjectile(13, 'wpn_railgun_m', { damageType: 'kinetic' }, { x: 280, z: 50 }),
    _selfCheckProjectile(14, 'wpn_pulse_laser_m', { damageType: 'energy' }, { x: 320, z: 50 }),
  ];
  const system = _makeProjectileTrailSelfCheckHarness(projectiles);
  system._markProjectileCacheDirty();
  for (let f = 0; f < 8; f++) system.update(1 / 60);

  const pt = system.inspect().projectileTrails;
  const presenter = system._weaponPresenter;
  if (!presenter) fail('weapon presenter must own energy-card and ribbon flight');
  if (pt.candidates < 5) fail(`expected 5 projectile candidates, got ${pt.candidates}`);
  if (pt.byClass.kinetic && pt.byClass.kinetic.particles > 0) {
    fail('kinetic class must not emit a glowing particle body');
  }
  if (pt.byClass.plasma && pt.byClass.plasma.particles > 0) {
    fail('plasma class must not emit detached heat particles');
  }
  if (pt.byClass.pulse && pt.byClass.pulse.particles > 0) {
    fail('pulse class must not emit heat particles');
  }
  const ribbons = presenter.ribbons && presenter.ribbons.byEntity;
  const bolts = presenter.bolts;
  if (!bolts || bolts.live < 4) {
    fail(`energy families must write stretched cards, got ${bolts && bolts.live} live bolts`);
  }
  for (const id of [10, 12, 13, 14]) {
    if (!ribbons || !ribbons.has(id)) fail(`projectile ${id} must keep a ribbon wake, not TRAIL_STREAK beads`);
  }
  if (!ribbons || !ribbons.has(11)) fail('missile exhaust must be a ribbon wake on the mesh body');
  const missileRecipe = resolveWeaponRecipe('wpn_missile_rack_m', { kind: 'missile' });
  if (missileRecipe.flight.mode !== FLIGHT_MODE.MESH) {
    fail('missile must keep its mesh body rather than an energy card');
  }
  if (bolts.byEntity && bolts.byEntity.has(11)) {
    const boltIdx = bolts.byEntity.get(11);
    const variant = bolts.size.getW(boltIdx);
    if (variant !== BOLT_VARIANT.MOTOR && variant !== BOLT_VARIANT.HEAVY_MOTOR) {
      fail('missile must keep its mesh body rather than an energy card');
    }
  }

  const offTableId = 15;
  const offTableX = tableVfxDrawWuFromState({}) + PROJECTILE_DRAW_PAD_WU + 24;
  const offTableSystem = _makeProjectileTrailSelfCheckHarness([
    _selfCheckProjectile(offTableId, 'wpn_railgun_m', { damageType: 'kinetic' }, { x: offTableX, z: 0 }),
  ]);
  offTableSystem._markProjectileCacheDirty();
  for (let f = 0; f < 3; f++) offTableSystem.update(1 / 60);
  const offTableRibbons = offTableSystem._weaponPresenter
    && offTableSystem._weaponPresenter.ribbons
    && offTableSystem._weaponPresenter.ribbons.byEntity;
  if (offTableRibbons && offTableRibbons.has(offTableId)) {
    fail('off-table ribbon wake must be culled by the live tabletop envelope');
  }

  const railSystem = _makeProjectileTrailSelfCheckHarness([
    // On-table only: off-table non-priority bolts are culled by the live envelope.
    _selfCheckProjectile(20, 'wpn_railgun_m', { damageType: 'kinetic' }, { x: 280, z: 50 }),
  ]);
  railSystem._markProjectileCacheDirty();
  for (let f = 0; f < 3; f++) railSystem.update(1 / 60);
  const railBolts = railSystem._weaponPresenter && railSystem._weaponPresenter.bolts;
  let railScale = null;
  if (!railBolts || railBolts.live < 1) fail('rail energy card should be live');
  else {
    const width = railBolts.size.getY(0);
    const length = Math.hypot(
      railBolts.pos.getX(0) - railBolts.prev.getX(0),
      railBolts.pos.getZ(0) - railBolts.prev.getZ(0),
    );
    railScale = { x: width, z: length };
    if (width >= 1.2) fail(`rail needle width must stay thin, got ${width}`);
    if (length <= 12) fail(`rail needle length must stay long, got ${length}`);
  }

  if (errors.length) throw new Error(`projectile trail emission self-check failed:\n${errors.join('\n')}`);
  return {
    ok: true,
    projectileTrails: pt,
    rail: railScale
      ? { width: railScale.x, length: railScale.z, mode: 'energy-card' }
      : null,
    subsystem: system.inspect().subsystems.lastFrame.projectileTrails,
  };
}

export function assertProjectileTrailSleepContracts() {
  const errors = [];
  const fail = (msg) => errors.push(msg);

  const idle = _makeProjectileTrailSelfCheckHarness([]);
  idle.update(1 / 60);
  const idleFrame = idle.inspect().subsystems.lastFrame;
  if (idleFrame.projectileTrails !== 0) {
    fail(`idle harness should sleep projectile trails, got ${idleFrame.projectileTrails}`);
  }

  const wake = _makeProjectileTrailSelfCheckHarness([
    // On-table only: this contract checks wake→dash wiring, not envelope reach. Off-table
    // non-priority bolts are culled by the live tabletop envelope (contracted below the
    // emission self-check with the off-table harness).
    _selfCheckProjectile(42, 'wpn_railgun_m', { damageType: 'kinetic' }, { x: 280, z: 50 }),
  ]);
  wake._markProjectileCacheDirty();
  for (let i = 0; i < 4; i++) wake.update(1 / 60);
  const wakeFrame = wake.inspect().subsystems.lastFrame;
  if (wakeFrame.projectileTrails !== 1) {
    fail(`alive projectile should wake projectile trail subsystem, got ${wakeFrame.projectileTrails}`);
  }
  const wakePresenter = wake._weaponPresenter;
  if (!wakePresenter || wakePresenter.bolts.live <= 0) {
    fail('woken rail projectile should write an energy-card dash');
  }

  if (errors.length) throw new Error(`projectile trail sleep contracts failed:\n${errors.join('\n')}`);
  return {
    ok: true,
    idle: { projectileTrails: idleFrame.projectileTrails },
    wakeup: { projectileTrails: wakeFrame.projectileTrails, bolts: wakePresenter && wakePresenter.bolts.live },
  };
}

function _isProjectileTrailGateImport() {
  if (typeof process === 'undefined' || !Array.isArray(process.argv) || !process.argv[1]) return false;
  const entry = String(process.argv[1]).replace(/\\/g, '/');
  return entry.endsWith('check-sg08-render-vfx.mjs') || entry.endsWith('check-vfx-frame-sleep.mjs');
}

function _assertProjectileTrailWiringGuards() {
  if (typeof vfx._projectileTrailsRelevant !== 'function') {
    throw new Error('vfx must gate projectile trails with _projectileTrailsRelevant()');
  }
  if (typeof vfx._emitProjectileTrails !== 'function') {
    throw new Error('vfx must emit projectile trails from _emitProjectileTrails()');
  }
  console.log('ok    projectile trail wiring guards');
}

export function runProjectileTrailGateEvidenceSync() {
  const profiles = assertProjectileTrailProfileContracts();
  console.log('PASS profile contracts', JSON.stringify(profiles));

  const sleep = assertProjectileTrailSleepContracts();
  console.log('ok    projectile trail sleep', JSON.stringify(sleep.idle));
  console.log('ok    projectile trail wakeup', JSON.stringify(sleep.wakeup));

  const emission = runProjectileTrailEmissionSelfCheck();
  console.log('PASS emission self-check', JSON.stringify(emission));

  _assertProjectileTrailWiringGuards();
  return { ok: true, profiles, sleep, emission };
}

export async function runProjectileTrailGoalEvidence() {
  return runProjectileTrailGateEvidenceSync();
}

if (_isProjectileTrailGateImport()) {
  try {
    runProjectileTrailGateEvidenceSync();
  } catch (err) {
    console.error('FAIL projectile trail gate evidence', err);
    process.exitCode = 1;
    throw err;
  }
}

// The warm-up salvo is an ordered list of labelled sections so the incremental warm can yield to the main
// thread between them. Both drivers below loop over this one list; child order is identical either way.
const VFX_SALVO_SECTIONS = [
  {
    label: 'force-power-shards',
    build(group, ctx) {
      group.add(createForceSurfacePrecompileMesh());
      group.add(createPowerFxPrecompileGroup());

      const shardPrecompile = createShardStreakCloud(group, 12);
      const points = shardPrecompile.mesh;
      points.name = 'SF_Precompile_PooledParticleBurst';
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        shardPrecompile.position.setXYZ(i, Math.cos(a) * 4, 1 + (i % 3) * 0.5, Math.sin(a) * 4);
        shardPrecompile.color.setXYZ(i, i % 2 ? 1 : 0.35, 0.78, i % 2 ? 0.28 : 1);
        shardPrecompile.size.setX(i, 2 + (i % 3));
        shardPrecompile.alpha.setX(i, 0.85);
        shardPrecompile.trailAxis.setX(i, a + Math.PI * 0.5);
        shardPrecompile.trailStretch.setX(i, 3 + (i % 4));
      }
      for (const key of ['aShardPos', 'aColor', 'aSize', 'aAlpha', 'aTrailAxis', 'aTrailStretch']) {
        shardPrecompile.geometry.getAttribute(key).needsUpdate = true;
      }
      points.count = 6;
      shardPrecompile.material.uniforms.uTrailTime.value = 0.8;
      points.frustumCulled = false;
      group.add(points);
    },
  },
  {
    label: 'trails-streaks',
    build(group, ctx) {
      const precompileTrail = createPrecompileTrailSurfaces();
      precompileTrail.ribbon.position.set(-8, 1, -4);
      precompileTrail.streak.position.set(10, 1, -6);
      precompileTrail.streak.scale.set(0.8, 1, 4);
      group.add(precompileTrail.ribbon);
      group.add(precompileTrail.streak);
      // Batched fleet-ribbon program (per-vertex tint/shade attributes — a distinct program key
      // from the solo ribbon). Without a staged exemplar the first live NPC cohort mint links
      // inside the bloom pass.
      if (precompileTrail.ribbonBatch) {
        precompileTrail.ribbonBatch.position.set(16, 1, -4);
        group.add(precompileTrail.ribbonBatch);
      }
    },
  },
  {
    label: 'seam-sprites',
    build(group, ctx) {
      // Seam markers are instanced, vertex-coloured, additive, double-sided circles. None of the
      // generic sprite or trail probes has that exact program key, so an inactive seam pool can leave
      // its shader unlinked until a nearby asteroid wakes it during a measured flight window.
      const seamMarkers = createSeamMarkerPipelineMesh({ visibleInstances: 1 });
      seamMarkers.mesh.name = 'SF_Precompile_SeamMarkers';
      seamMarkers.mesh.position.set(0, 0.1, -7);
      group.add(seamMarkers.mesh);

      const spriteBatches = ctx.spriteBatches = createInstancedSpriteBuckets(
        group, 6, undefined, undefined, undefined, undefined, ctx.vfxTextures?.flipbookTextures,
      );
      resetInstancedSpriteBuckets(spriteBatches);
      writeInstancedSprite(spriteBatches, false, {
        x: -3, y: 1.5, z: -6, scale: 5, opacity: 0.8, roll: 0, r: 1, g: 0.85, b: 0.5,
      });
      writeInstancedSprite(spriteBatches, false, {
        x: 0, y: 1.5, z: -6, scale: 7, opacity: 0.6, roll: 0.4, r: 1, g: 0.5, b: 0.25,
      });
      writeInstancedSprite(spriteBatches, true, {
        x: 3, y: 1.5, z: -6, scale: 8, opacity: 0.8, roll: 0, r: 0.4, g: 0.8, b: 1,
      });
      writeInstancedSprite(spriteBatches, true, {
        x: 6, y: 1.5, z: -6, scale: 9, opacity: 0.65, roll: 0.2, r: 0.55, g: 0.96, b: 1,
      });
      writeInstancedSprite(spriteBatches, 'smoke', {
        x: 0, y: 1.2, z: -9, scale: 6, opacity: 0.5, roll: 0.7, r: 0.24, g: 0.21, b: 0.19,
      });
      writeInstancedSprite(spriteBatches, 'combustion', {
        x: 6, y: 1.2, z: -9, scale: 5, scaleX: 8, scaleY: 4, opacity: 0.65,
        roll: 0.35, r: 1, g: 0.34, b: 0.08,
      });
      commitInstancedSpriteBuckets(spriteBatches);
    },
  },
  {
    label: 'lean-gpu-particles',
    build(group, ctx) {
      // Lean effects (SF_RENDER_PATH): the GPU-aged shard / streak / smoke families are their own
      // program keys. One record each, drawn mid-life, links them behind the loading veil.
      if (effectsLeanEnabled()) {
        const smokeSheet = flipbookSheetTexture(ctx.spriteBatches, 'smoke');
        const leanWarm = createGpuParticlePool(group, {
          shardCapacity: 4, streakCapacity: 2, puffCapacity: smokeSheet ? 2 : 0, smokeSheet,
        });
        leanWarm.spawnShard(-4, 1.2, -12, 6, 0, 2, 1, 2.5, 0.6, 1, 0.8, 0.3, 0.6, 0.2, 0.1,
          1.4, 0.3, 4, 0.37, 0);
        leanWarm.spawnStreak(0, 1, -12, 0, 0, 1, 1.2, 4, 0.5, 1, 0.9, 0.6, 0.7, 0);
        if (leanWarm.hasPuffFamily()) {
          leanWarm.spawnPuff(4, 1, -12, 0, 0, 1, 3, 6, 0.4, 0, 0.3, 0.3, 0.32, 0.2, 0.61, 1, 0);
        }
        leanWarm.advance(0.25);
        leanWarm.commit();
        for (const mesh of leanWarm.meshes()) mesh.name = `SF_Precompile_${mesh.name}`;
      }
    },
  },
  {
    label: 'gas',
    build(group, ctx) {
      // A GL program links on first DRAW, and the gas pool is empty until something explodes - so
      // without a staged draw here the first burst in flight would link a raymarch program mid-frame.
      // One body per family, because the family index selects different uniform-array branches.
      // The gas textures are refcounted and shared, so this warm-up costs no extra GPU memory.
      const gasWarm = createGasSystem(group);
      gasWarm.emitCombustion({ x: -6, y: 1.2, z: -11, scale: 3, severity: 1, heading: 0.2 });
      gasWarm.emitFractureDust({ x: -2, y: 1.2, z: -11, scale: 2.4, severity: 0.8, heading: 1.0 });
      gasWarm.emitVent({
        x: 2, y: 1.2, z: -11, scale: 2, severity: 0.7, heading: 2.0,
        occluderX: 1, occluderY: 1.2, occluderZ: -11, occluderRadius: 1.2,
      });
      gasWarm.emitAmbient({ x: 6, y: 1.2, z: -11, scale: 5, severity: 1 });
      gasWarm.update(0, null);
      gasWarm.update(0.016, null);
    },
  },
  {
    label: 'rupture',
    build(group, ctx) {
      // Admit the same program key during startup, so the first real rupture does not compile it
      // inside a combat frame. All four material constructions share this single instanced shader —
      // family is attribute-encoded (aShape.x), so one emit already links the program — but the
      // combat variant matrix is enumerated anyway: it proves each family's admission path in the
      // warm and stays correct if a family ever splits into its own material or define.
      const ruptureWarm = new ExplosionRupture(group, { capacity: 32 });
      const ruptureFamilyEntries = [
        { materialId: 'fuel' },                                       // fuel
        { sourceType: 'asteroid' },                                   // mineral
        { sourceType: 'ship', cause: 'ship_collision' },              // armor
        { sourceType: 'ship', cause: 'generic' },                     // reactor
      ];
      for (const probe of ruptureFamilyEntries) {
        ruptureWarm.emitPhase('rupture', {
          serial: 7, classId: 'ordinary', x: 0, z: -8, radius: 3, dirX: 1, dirZ: 0,
          ...probe,
        });
      }
      ruptureWarm.update(0.16);
    },
  },
  {
    label: 'tether-cables-beams',
    build(group, ctx) {
      // Combat-only pools mint lazily on their first event — the snarl cable's lit flat-shading
      // instanced program, the NPC service-cable massline ribbon program, and the sustained-beam
      // core/sheath onBeforeCompile variants all used to link inside a presented combat frame.
      // A specimen in the salvo resolves each exact program key; the pool itself stays lazy.
      const tetherWarm = new TetherWebFx(group, (x, z, out) => { out.x = x; out.z = z; return out; });
      tetherWarm.mesh.setMatrixAt(0, new THREE.Matrix4());
      tetherWarm.mesh.count = 1;
      tetherWarm.mesh.instanceMatrix.needsUpdate = true;
      tetherWarm.mesh.visible = true;
      const npcCableWarm = new NpcCableFx(group, (x, z, out) => { out.x = x; out.z = z; return out; }, null);
      if (npcCableWarm.cables && npcCableWarm.cables[0] && npcCableWarm.cables[0].group) {
        npcCableWarm.cables[0].group.visible = true;
      }
      group.add(createPersistentBeamPrecompileMeshes(THREE));
    },
  },
  {
    label: 'weapon-surfaces',
    build(group, ctx) {
      const weaponBolts = createEnergyBoltPrecompileMesh();
      weaponBolts.name = 'SF_Precompile_WeaponEnergyBolts';
      weaponBolts.position.set(0, 2, -8);
      group.add(weaponBolts);
      const weaponSurfaces = new WeaponDischargePool(group, { capacity: 2 });
      const warmPose = { x: 2, y: 1.2, z: -8, ax: 1, ay: 0, az: 0, targetId: null, attached: false, slant: 0 };
      const warmFlash = { life: 1, size0: 2, size1: 2.4, opacity0: 1, r: 0.2, g: 0.8, b: 1 };
      weaponSurfaces.spawn({ variant: 'pulse-bolt' }, warmPose, 'warmup', warmFlash);
      warmPose.ax = 0; warmPose.az = 1;
      weaponSurfaces.spawnImpact(warmPose, IMPACT_KIND.SHIELD, 'pulse-bolt', warmFlash);
      weaponSurfaces.update(0);
      const weaponRibbons = new WeaponRibbonPool(group, { capacity: 1, segments: 8 });
      weaponRibbons.spawn({
        entityId: 1, x: -2, y: 1.2, z: -8, width: 0.5,
        colorHead: '#34cfff', colorTail: '#5f80ff', linger: 0.1,
      });
      weaponRibbons.pushHead(1, 0, 1.2, -8);
      weaponRibbons.update(0);
      const weaponDistortion = new DistortionField({ capacity: 1 });
      weaponDistortion.spawn({ x: 4, y: 1.2, z: -8, radius: 4, strength: 1, life: 1 });
      weaponDistortion.update(0);
      group.add(weaponDistortion.mesh);
      const weaponScorch = new HullScorchPool(group, { capacity: 1 });
      weaponScorch.spawn({
        localX: -4, localY: 0.2, localZ: -8, nx: 0, ny: 1, nz: 0, life: 1,
      });
      weaponScorch.update(0);
    },
  },
  {
    label: 'thruster-plumes',
    build(group, ctx) {
      // Warm the exact production thruster shader/material path during startup for every live
      // engine family (VP-220). Without this staging draw the player ship suppresses its legacy
      // trail immediately, then compiles plume layers on the first real burn — and a late compile
      // can leave the pilot with no propulsion feedback. Recipe-driven so startup and live draw
      // cannot silently drift apart.
      const thrusterTextures = ctx.vfxTextures?.thrusterTextures ?? loadKestrelThrusterTextures();
      const packs = listThrusterRecipePacks();
      for (let i = 0; i < packs.length; i++) {
        const pack = packs[i];
        const plume = new ContinuousPlumeSystem(THREE, pack.main, {
          textures: thrusterTextures,
          maxSockets: 1,
          distortionEnabled: false,
        });
        plume.update(1 / 60, 1, [{ x: -18 + i * 2.5, y: 1, z: -12, ax: 1, ay: 0, az: 0 }], {
          boost: i === 0 ? 0.65 : 0.2,
          a11y: { reducedMotion: false, reducedFlash: false, lowQuality: false, qualityTier: 'high' },
        });
        plume.group.name = i === 0
          ? 'SF_Precompile_Hitch_Main_Plume'
          : `SF_Precompile_Family_${pack.profileId}`;
        plume.group.userData.precompileStaging = true;
        plume.group.userData.engineProfileId = pack.profileId;
        group.add(plume.group);
      }
    },
  },
  {
    label: 'plasma-volume',
    build(group, ctx) {
      // Warm the raymarch program too. It is by far the most expensive shader in the thruster path, it
      // is what draws the player's own exhaust, and it would otherwise compile on the first tap of the
      // throttle. The main drive and the retro jets share one program, so a single staging draw covers
      // both; only uniform values differ between them.
      const stagingVolume = new VolumetricPlumeSystem(THREE, {
        name: 'SF_Precompile_Plasma_Volume',
        maxNozzles: 1,
        ...PLAYER_PLASMA_STREAM_RECIPE.volume,
      });
      stagingVolume.attach(group);
      stagingVolume.setCameraPosition(0, 6, 12);
      stagingVolume.update(1 / 60, [{ x: -22, y: 1, z: -12, ax: 1, ay: 0, az: 0 }], {
        ...PLAYER_PLASMA_STREAM_RECIPE.volume,
        drive: 1,
        boost: 0.5,
        lengthWU: PLAYER_PLASMA_STREAM_RECIPE.jet.lengthWU,
        exitRadiusWU: PLAYER_PLASMA_STREAM_RECIPE.jet.exitRadiusWU,
        tailRadiusWU: PLAYER_PLASMA_STREAM_RECIPE.jet.exitRadiusWU
          * PLAYER_PLASMA_STREAM_RECIPE.volume.tailFlare,
      });
      stagingVolume.group.userData.precompileStaging = true;
    },
  },
  {
    label: 'emergent-arcade',
    build(group, ctx) {
      // Emergent combat structures (energy arcs, pressure rings, deposits, splinters) live in a
      // lazily-created pool — the first real event used to link 4 bespoke programs plus the
      // force-particle transport inside a presented combat frame. One packet per family drives
      // every instanced mesh visible here so the link lands inside the salvo.
      const emergentWarm = createEmergentPrimitivePools();
      group.add(emergentWarm.group);
      emergentWarm.update({
        simTime: 0.016,
        emergent: {
          presentation: [
            { kind: 'arc', x: -12, z: -14, x2: -9, z2: -14, scale: 1, yaw: 0 },
            { kind: 'ring', x: -4, z: -14, x2: -4, z2: -14, scale: 3, yaw: 0 },
            { kind: 'gel', x: 4, z: -14, x2: 4, z2: -14, scale: 8, yaw: 0 },
            { kind: 'prism', x: 12, z: -14, x2: 12, z2: -14, scale: 2, yaw: 0.6 },
          ],
          presentationCount: 4,
          flashes: [
            { kind: 'arc', x: -12, z: -14, x2: -9, z2: -14, scale: 1, yaw: 0, ttl: 0.1 },
            { kind: 'ring', x: -4, z: -14, x2: -4, z2: -14, scale: 3, yaw: 0, ttl: 0.15 },
          ],
          fields: [{ x: 4, z: -14, radius: 8, life: 1.5 }],
          prisms: [{ x: 12, z: -14, radius: 2, yaw: 0.6, life: 2 }],
        },
      }, null);

      // Retained payloads use a lit instanced alpha shader. Stage the same material and instance
      // attributes so a player's first sticky dart does not introduce a new combat-frame program.
      const payloadWarm = new EmergentPayloadPresentation(group, {
        toLocal: (x, z, out) => { out.x = x; out.z = z; return out; },
      });
      for (const mesh of payloadWarm.meshes.values()) {
        mesh.count = 1;
        mesh.visible = true;
        mesh.geometry.getAttribute('iAlpha').setX(0, 1);
      }

      // Arcade structural pools (blades, broken arcs, physical shards, plates) are created lazily on
      // the first structural impact — 2 additive surface programs + 2 lit standard variants used to
      // link inside the same combat frame the wreck announced. A spawn plus one update flips each
      // pool's instanced mesh visible here so the link lands in the salvo instead.
      const arcadeWarm = new ArcadeStructuralFx(group);
      arcadeWarm.spawnBlade({ life: 0.4, x: -14, z: -14, length0: 3, width0: 1.2, color: 0xffb060 });
      arcadeWarm.spawnArc({ life: 0.4, x: -10, z: -14, length0: 2, width0: 1, color: 0xffd090 });
      arcadeWarm.spawnShard({ life: 0.4, x: 14, z: -14, length0: 1.5, width0: 1 });
      arcadeWarm.spawnPlate({ life: 0.4, x: 18, z: -14, length0: 2.5, width0: 1.6 });
      arcadeWarm.update(0.016);
    },
  },
  {
    label: 'fracture-vein',
    build(group, ctx) {
      // Fracture-vein strips (asteroidMotionPresentation ensureVeinRig) mount nested under an
      // already-presented asteroid root the first time a rock cracks past 2% — outside the scene
      // mount watch — with a program key nothing else pins: mapless MeshBasicMaterial, additive,
      // double-sided, forceSinglePass, toneMapped:false. One strip with the byte-matched recipe
      // stages the link at startup instead of inside a mining frame.
      const veinSpecimenGeo = new THREE.BufferGeometry();
      veinSpecimenGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([
        -0.5, 0, -14, 0.5, 0, -14, 0, 0.5, -14,
      ]), 3));
      const veinSpecimen = new THREE.Mesh(veinSpecimenGeo, new THREE.MeshBasicMaterial({
        color: 0xff9a3c, transparent: true, opacity: 0.85,
        blending: THREE.AdditiveBlending, depthWrite: false, depthTest: true,
        side: THREE.DoubleSide, forceSinglePass: true, toneMapped: false,
      }));
      veinSpecimen.name = 'SF_Precompile_FractureVein';
      group.add(veinSpecimen);
    },
  },
];

export const VFX_SALVO_SECTION_LABELS = Object.freeze(VFX_SALVO_SECTIONS.map((s) => s.label));

function beginVfxPrecompileSalvo({ vfxTextures } = {}) {
  const group = new THREE.Group();
  group.name = 'SF_Precompile_VFX_Salvo';
  return { group, ctx: { vfxTextures, spriteBatches: null } };
}

export function createVfxPrecompileSalvo(opts = {}) {
  const { group, ctx } = beginVfxPrecompileSalvo(opts);
  for (const section of VFX_SALVO_SECTIONS) section.build(group, ctx);
  // Deliberately NO light here: precompile.js tops the scene up to the exact runtime event-light
  // pool count. An extra salvo light would warm shaders against count+1 — every warmed program
  // would then miss the cache in real gameplay and recompile mid-combat.
  return group;
}

// `slice.sliceMs` > 0 (the title dwell lane) yields only once that much measured time has been
// spent since the last yield, so a tick's budget is filled with sections instead of one per tick.
export async function buildVfxPrecompileSalvoSliced(opts, yieldToMain, slice = {}) {
  const { group, ctx } = beginVfxPrecompileSalvo(opts || {});
  const sliceMs = Number(slice?.sliceMs) > 0 ? Number(slice.sliceMs) : 0;
  const clock = typeof slice?.now === 'function' ? slice.now : () => performance.now();
  let sliceStart = sliceMs > 0 ? clock() : 0;
  for (let i = 0; i < VFX_SALVO_SECTIONS.length; i++) {
    VFX_SALVO_SECTIONS[i].build(group, ctx);
    if (typeof yieldToMain !== 'function' || i >= VFX_SALVO_SECTIONS.length - 1) continue;
    if (sliceMs > 0 && clock() - sliceStart < sliceMs) continue;
    await yieldToMain();
    if (sliceMs > 0) sliceStart = clock();
  }
  return group;
}







export function createSeamMarkerPipelineMesh({ visibleInstances = 0 } = {}) {
  const capacity = 96;
  const geometry = new THREE.CircleGeometry(1.5, 10);
  geometry.rotateX(-Math.PI / 2);
  const material = new THREE.MeshBasicMaterial({
    color: 0xffffff, transparent: true, opacity: 0.9,
    depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    forceSinglePass: true,
  });
  const mesh = new THREE.InstancedMesh(geometry, material, capacity);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
  mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.renderOrder = 8;
  mesh.count = Math.max(0, Math.min(capacity, Math.floor(Number(visibleInstances) || 0)));
  if (mesh.count > 0) {
    mesh.setMatrixAt(0, new THREE.Matrix4());
    mesh.instanceColor.setXYZ(0, 1, 0.7, 0.36);
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor.needsUpdate = true;
  }
  return { mesh, capacity };
}

// ---------------------------------------------------------------------------
// pure helpers (module scope)
// ---------------------------------------------------------------------------
// Load a socket's world pose into ctx._socketWorldPos / _socketWorldQuat. `socket` is an authored
// Object3D (memoised matrixWorld decompose) or a body-query pose record (bodySockets.js).
function loadSocketWorldPose(ctx, socket, view) {
  if (!socket) return false;
  if (socket.isBodySocketPose === true) {
    ctx._socketWorldPos.set(socket.x, socket.y, socket.z);
    ctx._socketWorldQuat.set(socket.qx, socket.qy, socket.qz, socket.qw);
    return true;
  }
  if (typeof ctx._socketWorldPoseCached === 'function') return !!ctx._socketWorldPoseCached(socket, view);
  // Probe seam: stub hosts that carry only the decompose scratch keep the pre-cache walk.
  socket.updateWorldMatrix(true, false);
  socket.matrixWorld.decompose(ctx._socketWorldPos, ctx._socketWorldQuat, ctx._socketWorldScale);
  return true;
}

// The authored rcs / retro socket for `role` (a THRUSTER_ROLES value): the body query's answer
// when it has one, else the view's named socket objects (_rcsSocketObjects). null: no socket, the
// caller uses the allocator pose.
function thrusterSocketFor(ctx, e, role) {
  if (typeof ctx._queryBodySockets === 'function') {
    const list = ctx._queryBodySockets(e, role);
    if (list) return list.length ? list[0] : null;
  }
  const key = LEGACY_RCS_SOCKET_KEY[role];
  if (!key || typeof ctx._rcsSocketObjects !== 'function') return null;
  const cache = ctx._rcsSocketObjects(e);
  return (cache && cache[key]) || null;
}

// The view whose pose memo a socket object uses; a body-query pose record needs none (and a lean
// body has no view to read).
function socketViewFor(socket, e) {
  if (!socket || socket.isBodySocketPose === true) return null;
  return e && e.view;
}

// Census-name socket pose for hulls whose live view carries no socket objects. Module scope so
// the .call probe seam in test/model-truth-mounts.test.mjs keeps working with just helpers and
// _writeTrailSocketPose on `this`.
function namedTrailSocketPose(ctx, e, socketName) {
  if (!socketName) return null;
  if (ctx.helpers && ctx.helpers.socketWorldPose) {
    const pose = ctx.helpers.socketWorldPose(e.id, socketName);
    if (pose) {
      return ctx._writeTrailSocketPose(
        pose.x, pose.y || 0, pose.z,
        pose.forwardX, pose.forwardY, pose.forwardZ,
      );
    }
  }
  if (ctx.helpers && ctx.helpers.socketWorldPos) {
    const pos = ctx.helpers.socketWorldPos(e.id, socketName);
    if (pos) {
      const cf = Math.cos(e && e.rot || 0);
      const sf = Math.sin(e && e.rot || 0);
      return ctx._writeTrailSocketPose(pos.x, pos.y || 0, pos.z, -cf, 0, -sf);
    }
  }
  return null;
}

function isNozzleSocketObject(object) {
  if (!object || !object.userData || !object.userData.spacefaceSocket) return false;
  return /^SOCKET_Engine_/i.test(String(object.name || ''));
}

function isTrailSocketObject(object) {
  if (!object || !object.userData || !object.userData.spacefaceSocket) return false;
  const name = String(object.name || '');
  return name === 'SOCKET_Trail_Main' || /^SOCKET_Trail_/i.test(name);
}

function sortNozzleAnchors(a, b) {
  return String(a && a.name || '').localeCompare(String(b && b.name || ''));
}

function isDrivePlumeAnchor(object) {
  if (!object || !object.userData || object.userData.spacefaceEnergyPlume) return false;
  const tags = object.userData.spacefaceTags || {};
  if (tags.drive === 'plume') return true;
  if (object.userData.damageRole === 'plume') return true;
  return /(?:^|_)Plume(?:_|$)/i.test(String(object.name || ''));
}

function sortTrailAnchors(a, b) {
  const an = String(a && a.name || '');
  const bn = String(b && b.name || '');
  if (an === 'SOCKET_Trail_Main') return -1;
  if (bn === 'SOCKET_Trail_Main') return 1;
  return an.localeCompare(bn);
}

function disposeEnergyVolumeMaterials(group) {
  if (!group || typeof group.traverse !== 'function') return;
  group.traverse((object) => {
    const material = object && object.material;
    if (!material) return;
    const materials = Array.isArray(material) ? material : [material];
    for (const entry of materials) {
      if (entry && typeof entry.dispose === 'function') entry.dispose();
    }
  });
}

function spriteBucketValues(buckets) {
  if (!buckets) return [];
  const flip = buckets.flip;
  const out = [buckets.glow, buckets.ring, buckets.smoke, buckets.combustion];
  if (buckets.lo) out.push(buckets.lo.glow, buckets.lo.ring);
  if (flip) out.push(flip.fire, flip.smoke, flip.ring, flip.spark, flip.wisp);
  return out;
}

function releaseVfxDynamicBufferOwner(owner) {
  if (!owner) return false;
  try {
    return unregisterDynamicBufferOwner(owner);
  } catch (error) {
    // A renderer may be in the middle of a publication epoch when host shutdown arrives. The
    // renderer's own coordinator remains the fallback owner of that callback; VFX still clears
    // its references below, and one failed release cannot strand the rest of the presentation.
    dedupError('vfx.buffer-owner-release', '[vfx] dynamic buffer owner release failed', error);
    return false;
  }
}

function invokeVfxDisposer(owner, label) {
  if (!owner || typeof owner.dispose !== 'function') return false;
  try {
    owner.dispose();
    return true;
  } catch (error) {
    dedupError('vfx.disposer', '[vfx] ' + label + ' disposal failed', error);
    return false;
  }
}

function invokeVfxCall(fn, receiver, label) {
  if (typeof fn !== 'function') return false;
  try {
    fn.call(receiver);
    return true;
  } catch (error) {
    dedupError('vfx.invoke', '[vfx] ' + label + ' failed', error);
    return false;
  }
}

function createVfxDisposeState(vfxTextures) {
  return {
    roots: new Set(),
    geometries: new Set(),
    materials: new Set(),
    textures: new Set(),
    vfxTextures,
  };
}

function disposeVfxRoot(root, state) {
  if (!root || state.roots.has(root)) return false;
  state.roots.add(root);
  const disposeNode = (object) => {
    if (!object) return;
    const geometry = object.geometry;
    if (geometry && !state.geometries.has(geometry)) {
      state.geometries.add(geometry);
      invokeVfxDisposer(geometry, 'geometry');
    }
    const material = object.material;
    const materials = Array.isArray(material) ? material : [material];
    for (const entry of materials) {
      if (!entry || state.materials.has(entry)) continue;
      state.materials.add(entry);
      for (const uniform of Object.values(entry.uniforms || {})) {
        const value = uniform && uniform.value;
        if (value && value.isTexture === true && !state.textures.has(value)) {
          state.textures.add(value);
          if (!state.vfxTextures?.owns(value) && !isCachedFlipbookTexture(value)) {
            invokeVfxDisposer(value, 'texture');
          }
        }
      }
      invokeVfxDisposer(entry, 'material');
    }
  };
  try {
    if (typeof root.traverse === 'function') root.traverse(disposeNode);
    else disposeNode(root);
  } catch (error) {
    // Keep teardown best-effort even for a malformed/stale Object3D tree. The root is still
    // detached below, and registry-level isolation continues with the next system.
    dedupError('vfx.root-walk', '[vfx] root resource walk failed', error);
  }
  try {
    if (typeof root.removeFromParent === 'function') root.removeFromParent();
    else if (root.parent && typeof root.parent.remove === 'function') root.parent.remove(root);
  } catch (error) {
    dedupError('vfx.root-detach', '[vfx] root detach failed', error);
  }
  return true;
}

function dirOf(rot) { return { x: Math.cos(rot), z: Math.sin(rot) }; }
function easeOutCubic(x) { return 1 - Math.pow(1 - x, 3); }
function smoothstep01(x) {
  const t = x < 0 ? 0 : x > 1 ? 1 : x;
  return t * t * (3 - 2 * t);
}

// particleLifeAlpha / particleLifeSize / spritePuffGrowth live in ./vfx/gpuParticlePool.js: the
// CPU integrators here and the GPU-aged pool's vertex stages share that one definition.

function budgetInt(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.max(0, Math.floor(n));
}

function presentationStyle(color0, color1, spriteKind, overrides = {}) {
  return {
    color0,
    color1,
    lightColor: overrides.lightColor || color1,
    spriteKind,
    spriteLife: overrides.spriteLife || 0.34,
    spriteSize0: overrides.spriteSize0 || 0.5,
    spriteSize1: overrides.spriteSize1 || 3.6,
    spriteOpacity: overrides.spriteOpacity || 0.82,
    echoRing: !!overrides.echoRing,
    radial: !!overrides.radial,
    spread: overrides.spread || 0.85,
    speed0: overrides.speed0 || 24,
    speedJitter: overrides.speedJitter || 30,
    life0: overrides.life0 || 0.32,
    lifeJitter: overrides.lifeJitter || 0.22,
    size0: overrides.size0 || 1.8,
    size1: overrides.size1 ?? 0.0,
    drag: overrides.drag || 2.2,
    y: overrides.y || 0,
    vy: overrides.vy || 0,
    lightPeak: overrides.lightPeak || 0,
    lightDecay: overrides.lightDecay || 9,
    lightDistance: overrides.lightDistance || 140,
    // Optional UVP force-neon diagnostics (ignored by spawn path; used by tests / probes).
    forceNeonKind: overrides.forceNeonKind || null,
    forceNeonEnergy: overrides.forceNeonEnergy ?? null,
    forceNeonLightPeak: overrides.forceNeonLightPeak ?? null,
  };
}

function setTetherCableVisible(cable, visible) {
  if (!cable) return;
  if (cable.mesh) cable.mesh.visible = visible;
  if (cable.glow) cable.glow.visible = visible;
  if (cable.band) cable.band.visible = visible;
  if (cable.anchorCore) cable.anchorCore.visible = visible;
}

function sameTetherIdentity(a, b) {
  return a === b || (a != null && b != null && String(a) === String(b));
}

function collisionVisualEntity(owner, id, generation) {
  if (generation == null) return owner._ent(id);
  const actor = representativeActorForId(owner.state, id);
  if (actor) return actor.occupantGeneration === generation ? actor : null;
  const entity = owner._ent(id);
  return entity?.occupantGeneration === generation && entity.alive !== false
    && !structuralActorIsSuperseded(owner.state, entity) ? entity : null;
}

function exactLineEntity(owner, id, generation) {
  const actor = representativeActorForId(owner.state, id);
  if (actor && (generation == null || actor.occupantGeneration === generation)) return actor;
  const legacy = owner._ent(id);
  return legacy && (generation == null || legacy.occupantGeneration === generation) ? legacy : null;
}

function committedLineEntity(state, endpoint) {
  const actor = representativeActorForId(state, endpoint.id);
  return actor?.worldEpoch === endpoint.worldEpoch && actor.occupantGeneration === endpoint.occupantGeneration
    ? actor : endpoint;
}

// Writes the exact galactic-global cable endpoints used by both the live mesh and break VFX.
// The caller owns `out`; the frame update therefore stays allocation-free.
const TETHER_SOURCE_ANCHOR = { x: 0, z: 0 };
const TETHER_TARGET_ANCHOR = { x: 0, z: 0 };

/**
 * Chord math stays galactic-global; mesh buffer writes are frame-local. `alpha` is the render
 * interpolation alpha: with it, both endpoints are presented at the drawn hulls' moment instead of
 * the live sim tick — a raw-sim ship end sits up to one tick of travel ahead of the fence-blended
 * hull and sawtooths against it every tick (the visible detach-and-stab on a taut line). Statics
 * and teleports fall through to the live pose; see presentedAnchor.js.
 */
export function writeTetherVisualEndpoints(source, target, remote, out, alpha = 1, state = null) {
  if (!source || !target || !out || !source.pos || !target.pos) return false;
  presentedAnchorXZ(source, alpha, TETHER_SOURCE_ANCHOR, -1, state);
  presentedAnchorXZ(target, alpha, TETHER_TARGET_ANCHOR, -1, state);
  const sourceX = TETHER_SOURCE_ANCHOR.x;
  const sourceZ = TETHER_SOURCE_ANCHOR.z;
  const targetX = TETHER_TARGET_ANCHOR.x;
  const targetZ = TETHER_TARGET_ANCHOR.z;
  if (!Number.isFinite(sourceX) || !Number.isFinite(sourceZ)
    || !Number.isFinite(targetX) || !Number.isFinite(targetZ)) return false;

  let ax;
  let az;
  if (remote) {
    const sourceDx = targetX - sourceX;
    const sourceDz = targetZ - sourceZ;
    const sourceDistance = Math.hypot(sourceDx, sourceDz);
    if (!(sourceDistance > 1e-6)) return false;
    const sourceRadius = tetherVisualRadius(source);
    ax = sourceX + (sourceDx / sourceDistance) * sourceRadius * 0.88;
    az = sourceZ + (sourceDz / sourceDistance) * sourceRadius * 0.88;
  } else {
    const rot = presentedAnchorRot(source, alpha, -1, state);
    const noseRadius = Number.isFinite(source.radius) && source.radius > 0 ? source.radius : 6;
    ax = sourceX + Math.cos(rot) * noseRadius;
    az = sourceZ + Math.sin(rot) * noseRadius;
  }

  const targetDx = targetX - ax;
  const targetDz = targetZ - az;
  const targetDistance = Math.hypot(targetDx, targetDz);
  if (!(targetDistance > 1e-6)) return false;
  const dirX = targetDx / targetDistance;
  const dirZ = targetDz / targetDistance;
  const targetRadius = tetherVisualRadius(target);
  const bx = targetX - dirX * targetRadius * 0.88;
  const bz = targetZ - dirZ * targetRadius * 0.88;
  const chordX = bx - ax;
  const chordZ = bz - az;
  const chord = Math.hypot(chordX, chordZ);
  // Overlapping visual radii can reverse the surface chord even though its magnitude is non-zero.
  // Treat that as degenerate so the break cannot emit two stacked or inverted endpoint bursts.
  if (!(chord > 1e-6) || chordX * dirX + chordZ * dirZ <= 1e-6) return false;

  out.ax = ax;
  out.az = az;
  out.bx = bx;
  out.bz = bz;
  out.dirX = dirX;
  out.dirZ = dirZ;
  out.chord = chord;
  out.targetRadius = targetRadius;
  return true;
}

// ore/commodity -> tint (cosmetic; falls back to a warm amber)
export function oreColor(id) {
  if (!id) return '#d8a050';
  // The beam and the shatter pass asteroid ids. "icy" is not "ice", and a grey rock is not amber.
  if (id === 'ast_common_rock') return '#c8c0a8';
  if (id === 'ast_icy') return '#9fd8e8';
  if (id.indexOf('ice') >= 0 || id.indexOf('water') >= 0) return '#9fd8e8';
  if (id.indexOf('volatile') >= 0 || id.indexOf('gas') >= 0) return '#40d090';
  if (id.indexOf('crystal') >= 0 || id.indexOf('lumin') >= 0) return '#b060ff';
  if (id.indexOf('silica') >= 0 || id.indexOf('silicate') >= 0) return '#c8c0a8';
  if (id.indexOf('titanium') >= 0 || id.indexOf('platin') >= 0 || id.indexOf('alloy') >= 0) return '#c0c8d0';
  if (id.indexOf('copper') >= 0) return '#d08050';
  if (id.indexOf('exotic') >= 0 || id.indexOf('xenium') >= 0) return '#ff60c0';
  if (id.indexOf('iron') >= 0 || id.indexOf('ore') >= 0 || id.indexOf('metal') >= 0) return '#c08040';
  return '#d8a050';
}

/**
 * Loot-magnet wake tint for a trailed drop — the trail is the drop's identity at a glance,
 * so the kind keys it: payloads share the pod green, chips pull gold, and a swarm repair
 * cell pulls the repair verb's mint so the one drop that buys hull back reads before the
 * toast does. Pure; the live call site is _updateLootMagnet.
 */
export function lootTrailColorFor(e) {
  const data = (e && e.data) || {};
  if (e && e.type === 'payload') return '#4fbf8f';
  if (data.kind === 'swarm_repair' || data.swarmRepair === true) return LOOT_TRAIL_SWARM_REPAIR;
  if (data.kind === 'swarm_drop' || data.swarmDrop === true) return '#ffd24a';
  if (data.kind === 'credits' || data.kind === 'credit_chip') return '#ffcc44';
  return oreColor(data.commodityId);
}

function clamp01Finite(value) {
  if (!Number.isFinite(value)) return 0;
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

function exceptionalTrailOpacity(opacity, multiplier) {
  if (multiplier === 1) return opacity;
  return Math.min(1, opacity * multiplier);
}

function releaseClassification(value) {
  return value === 'razor' || value === 'clean' || value === 'good' ? value : 'messy';
}

function releaseClassificationColor(classification) {
  if (classification === 'razor') return '#ffffff';
  if (classification === 'clean') return '#d7f7ff';
  if (classification === 'good') return '#7ce4ff';
  return '#6f91a0';
}

function masslineReleaseMotionReduced(settings) {
  const video = settings && settings.video;
  const accessibility = settings && settings.accessibility;
  return !!((video && video.motionReduce)
    || (accessibility && accessibility.motionPreference === 'reduce'));
}

function masslineReleaseFlashReduced(settings) {
  const video = settings && settings.video;
  const accessibility = settings && settings.accessibility;
  return !!((video && video.flashReduce)
    || (accessibility && (accessibility.flashReduce || accessibility.reducedFlash)));
}

function clearMasslineReleaseTarget(target) {
  if (!target) return;
  target.kind = 'point';
  target.source = 'release-target';
  target.targetId = null;
  target.pos.x = NaN;
  target.pos.z = NaN;
  target.radius = 0;
}

// Authored burst card for energy flashes: a compact white-hot core with anisotropic plasma rays
// over a faint irregular sheath. Not one radial gradient — the silhouette has structure, and the
// bucket shader's radiance keeps headroom above 1.0 for the bloom bright-pass (VFX standard B8).
