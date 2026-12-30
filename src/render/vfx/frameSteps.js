// The drawn effects frame, as ordered lists of named steps. vfx.js picks the list; this module runs
// it so that a step which throws costs only itself (frameFaults.js).
//
// ORDER MATTERS and is the list's order: sockets are read after the weapon presenter has recorded
// the frame's projectiles, and particles integrate after everything that spawns them.
//
//   id     unique across these lists and the wake table (vfxWakeRegistry.js); a shared id is the same effect
//   run    (vfx, frame), where frame = { dt, sub, profile, camera, viewportHeight }
//   draws  the vfx fields (or a function returning the owners) hidden while the step is resting

import { emergentPicture } from '../../data/emergentPrimitives.js';
import { beamViewDistance } from '../combat/persistentBeams.js';
import { EmergentPayloadPresentation } from '../forceLanguage/emergentPayloadPresentation.js';
import { createEmergentPrimitivePools } from '../forceLanguage/emergentPrimitivePools.js';
import { MOMENTUM_SINK_VFX_HZ } from '../momentumSinkVfx.js';
import { presentedAlpha } from '../presentedFrameRecord.js';
import { motionReducedFromSettings } from '../vfxAccessibility.js';
import { worldSizeForPixels } from '../weapons/index.js';
import { worldNowFor } from '../worldFrame.js';
import { createFrameFaults } from './frameFaults.js';
import { publishMaterialFields } from './materialEnvironment.js';

// Wreck cryo-coolant wisps: dead hulks slowly vent split coolant lines. A cadence-gated scan of
// the indexed wrecks bucket; per-wreck vent slots are deterministic (id-hashed phase against sim
// time), so a hulk sighs every couple of seconds instead of shimmering every frame.
const VFX_WRECK_WISP_HZ = 4;

export function activeWeaponRenderGraph(state) {
  const graph = state && state.render && state.render.renderGraph;
  return graph || null;
}

export function weaponPresenterDepthTexture(_activeGraph) {
  // SpaceRenderGraph currently exposes only sceneTarget.depthTexture. That texture is attached to
  // the framebuffer while presenter bolts draw, so sampling it would be undefined feedback. Keep
  // soft-depth fade disabled until the graph exposes a separate resolved depth texture.
  return null;
}

/** The world seconds this frame draws, or the effects clock when no world frame has begun. */
function presentedNow(vfx) {
  const now = worldNowFor(vfx.state);
  return Number.isFinite(now) ? now : vfx._t || 0;
}

const materialLocalizer = (vfx) => (vfx._materialFieldLocalizer ||= ((x, z, out) => vfx._toLocalXZ(x, z, out)));

function updateWeaponPresenter(vfx, { dt }) {
  if (!vfx._weaponPresenter) return;
  const render = vfx.state && vfx.state.render;
  const activeGraph = activeWeaponRenderGraph(vfx.state);
  vfx._weaponPresenter.attachGraph(activeGraph);
  const context = vfx._weaponPresenterContext;
  context.state = vfx.state;
  context.helpers = vfx.helpers;
  context.camera = render && render.camera;
  context.interpolationAlpha = presentedAlpha(vfx.state);
  context.viewportHeight = render && render.viewport && render.viewport.height;
  // The graph's depth texture is attached to the same sceneTarget that draws these bolts.
  // Sampling it during that draw is framebuffer feedback, so keep ordinary depth testing and
  // disable the optional soft-depth fade until a separately resolved depth source exists.
  context.depthTexture = weaponPresenterDepthTexture(activeGraph);
  context.depthWidth = 0;
  context.depthHeight = 0;
  context.exceptionalSpeed = vfx._exceptionalSpeed;
  context.heldShots = vfx._heldShots;
  context.tableDrawWu = vfx._tableVfxDrawWu;
  vfx._weaponPresenter.update(dt, context);
}

// Wreck cryo-coolant wisps — dead hulks sigh split coolant vapor on a slow per-wreck beat.
function updateWreckWisps(vfx, { dt, sub }) {
  if (vfx._wreckWispsRelevant()) {
    const wispStep = vfx._consumeCadence('_cadenceWreckWisps', dt, VFX_WRECK_WISP_HZ);
    if (wispStep > 0) sub.wreckWisps = vfx._updateWreckWisps() > 0 ? 1 : (sub.wreckWisps || 0);
    else sub.wreckWisps = sub.wreckWisps || 0;
  } else {
    // Cadence/slots cleared inside `_wreckWispsRelevant` on first empty observe (quiet latch).
    vfx._cadenceWreckWisps = 0;
    sub.wreckWisps = 0;
  }
}

function updateEmergentPools(vfx) {
  if (emergentPicture(vfx.state)?.hot) {
    if (!vfx._emergentPayloads && vfx._scene) {
      vfx._emergentPayloads = new EmergentPayloadPresentation(vfx._scene, {
        toLocal: vfx._combatBeamLocalizer || ((x, z, out) => vfx._toLocalXZ(x, z, out)),
      });
    }
    if (!vfx._emergentPools && vfx._scene) {
      vfx._emergentPools = createEmergentPrimitivePools();
      vfx._scene.add(vfx._emergentPools.group);
    }
  }
  vfx._emergentPools?.update(vfx.state, materialLocalizer(vfx));
}

// PQ-013 planetary skim — band scroll + reentry sheath pool; slept when no site is registered
// (dormant sectors cost one boolean read; the sheath slots exist only after first relevance).
function updatePlanetSkim(vfx, { dt, sub }) {
  if (vfx._planetSkimRelevant()) {
    vfx._initPlanetSkim();
    sub.planetSkim = vfx._updatePlanetSkim(dt) ? 1 : 0;
  } else {
    if (vfx._planetSkim) vfx._sleepPlanetSkim();
    sub.planetSkim = 0;
  }
}

function updateCombatBeams(vfx, { sub, camera, viewportHeight, profile }) {
  const beams = vfx._combatBeams;
  sub.combatBeams = 0;
  if (!beams) return;
  beams.applyCombatFrame(vfx.state.render?.combatBeams, vfx._t, vfx._packetBeamProfile);
  // upsert/_release keep activeCount truthful, so the next live beam wakes an empty pool.
  if (!(beams.activeCount > 0)) return;
  const player = vfx.helpers.player && vfx.helpers.player();
  const source = player?.pos ? vfx._toLocalXZ(player.pos.x, player.pos.z, vfx._spawnLocalXZ) : null;
  const camDist = beamViewDistance(camera, source, vfx.state.camera?.liveZoom || 144);
  sub.combatBeams = beams.update(
    vfx._t,
    vfx._combatBeamLocalizer,
    profile,
    worldSizeForPixels(camDist, 8, camera && camera.fov, viewportHeight),
    vfx._beamOriginResolver,
    camera?.position,
    vfx.state.camera?.viewMix || 0,
  ) > 0 ? 1 : 0;
}

// Emit after shared streak integration. Momentum residue is intentionally <= one 12 Hz period;
// placing it earlier would let a clamped 100 ms frame create and retire the same cue before its
// first draw. Status clear is still pull-validated and drains by the following cadence.
function updateMomentumSink(vfx, { dt, sub }) {
  const step = vfx._consumeCadence('_cadenceMomentumSink', dt, MOMENTUM_SINK_VFX_HZ);
  sub.momentumSink = step > 0 && vfx._updateMomentumSinkPresentation() > 0 ? 1 : 0;
  if (sub.momentumSink) sub.trails = 1;
}

const particleOwners = (vfx) => {
  const buckets = vfx._spriteBatches || {};
  return [vfx._leanEffects, buckets.glow, buckets.ring, buckets.smoke, buckets.combustion,
    buckets.lo?.glow, buckets.lo?.ring, ...(buckets.films || [])];
};

// The pointer, selection circle and telekinesis overlay are UI: they run in every list.
const VERB_MARKS = { id: 'verbMarks', run: (vfx) => vfx._updateVerbMarks() };
const LINE_HELD = {
  id: 'tetherCable',
  run: (vfx, { dt }) => { if (vfx._tetherCableActive()) vfx._updateTetherCable(dt); },
  draws: ['_tetherCable'],
};
const NPC_CABLES = { id: 'npcCables', run: (vfx) => { vfx._npcCableFx?.update(vfx.state); }, draws: ['_npcCableFx'] };

/** Performance isolation hides every other effect root. */
export const ISOLATED_STEPS = [VERB_MARKS];

/** The opening hold: the taut Line is already part of the first picture and must stay drawn. */
export const OPENING_HOLD_STEPS = [LINE_HELD, VERB_MARKS];
export const OPENING_HOLD_LIVE_STEPS = [NPC_CABLES];

/** Before the world clock is read, so a held world still shows the wreck where it lies. */
export const BEFORE_CLOCK_STEPS = [{
  id: 'ironKrakenDebris',
  run: (vfx) => { vfx._ironKrakenDebris?.update(presentedNow(vfx), vfx._krakenDebrisOptions()); },
  draws: ['_ironKrakenDebris'],
}];

/** The world is held: refresh the pilot's pose and Line without ticking the fleet. */
export const WORLD_HELD_STEPS = [
  { id: 'heldPlayerBells', run: (vfx) => vfx._presentPlayerBells(true) },
  LINE_HELD,
  VERB_MARKS,
];

export const LIVE_STEPS = [
  { id: 'materialFields', run: (vfx) => publishMaterialFields(vfx._scene, vfx.state, materialLocalizer(vfx)) },
  { id: 'causeMarks', run: (vfx, { dt }) => vfx._updateCauseMarks(dt), draws: ['_causeMarks'] },
  { id: 'pendingDetonations', run: (vfx) => vfx._updatePendingDetonations() },
  {
    id: 'looseHardware',
    run: (vfx) => {
      if (!vfx._looseHardware?.live) return;
      if (motionReducedFromSettings(vfx.state?.settings)) vfx._looseHardware.clear();
      else vfx._looseHardware.update(vfx._t);
    },
  },
  { id: 'weaponPresenter', run: updateWeaponPresenter, draws: ['_weaponPresenter'] },
  // One shared socket table per presented frame, built after the renderer posed the hulls and
  // after the weapon presenter recorded the frame's projectile sample.
  { id: 'presentedSockets', run: (vfx, { dt }) => vfx._buildPresentedSockets(dt) },
  { id: 'damageVenting', run: (vfx, { dt }) => vfx._updateDamageVenting(dt) },
  {
    id: 'lineHardware',
    run: (vfx) => vfx._playerLineHardware().update(vfx.helpers?.player?.() || vfx._ent(vfx.state.playerId)),
  },
  // Only awake updaters run, in registration order, each behind this same gate. Trails, ribbons,
  // projectile trails, seeker tells and energy are entries woken by the presented tables above.
  { id: 'wakeRegistry', run: (vfx, { dt }) => vfx._wakeRegistry.run(vfx, dt) },
  { id: 'playerBells', run: (vfx) => vfx._presentPlayerBells() },
  VERB_MARKS,
  { id: 'lootMagnet', run: (vfx, { dt, sub }) => { sub.lootMagnet = vfx._updateLootMagnet(dt); } },
  { id: 'wreckWisps', run: updateWreckWisps },
  {
    // Continuous, family-specific swept surfaces replace sparse particle fallthrough. Update
    // an initialized owner even when empty so the full release lifecycle retires, then buffers sleep.
    id: 'fieldFlow',
    run: (vfx, { dt, sub }) => {
      const fields = vfx._fieldFlowRelevant() || vfx._fieldGeomInitialized ? vfx._updateFieldGeometry(dt) : null;
      sub.fieldFlow = fields ? fields.surfaces : 0;
    },
    draws: ['_fieldGeom'],
  },
  { id: 'fieldPowerLights', run: (vfx) => vfx._syncFieldPowerLights() },
  { id: 'cryoPlumeLight', run: (vfx) => vfx._syncCryoPlumeLight() },
  {
    // Telekinesis presentation: one property read while idle; outside the wake registry because it
    // owns its own idle latch and must also zero the slow-time grey when the mode changes.
    id: 'powerFx',
    run: (vfx, { dt }) => vfx._updatePowerFx(dt),
    draws: (vfx) => [vfx._powerFx?.sparks.mesh, vfx._powerFx?.sheets?.root],
  },
  { id: 'shipMarkers', run: (vfx) => vfx._updateShipMarkers(), draws: ['_shipMarkers'] },
  {
    id: 'gyreSnare',
    run: (vfx, { dt }) => { if (vfx._gyreRelevant() || vfx._gyreSnareFx) vfx._updateGyreSnare(dt); },
    draws: ['_gyreSnareFx'],
  },
  { id: 'proBuild', run: (vfx) => vfx._updateProBuildPresentations() },
  { id: 'actionVfx', run: (vfx) => { vfx._actionVfx?.update(vfx.state); }, draws: ['_actionVfx'] },
  { id: 'bombDetonation', run: (vfx) => { vfx._bombDetonationVfx?.update(vfx.state); }, draws: ['_bombDetonationVfx'] },
  { id: 'statusMatter', run: (vfx) => { vfx._statusMatterVfx?.update(vfx.state); }, draws: ['_statusMatterVfx'] },
  { id: 'combatContact', run: (vfx) => { vfx._combatContactVfx?.update(vfx.state); }, draws: ['_combatContactVfx'] },
  { id: 'emergentPools', run: updateEmergentPools, draws: ['_emergentPools'] },
  {
    // The sim ledger owns travel, attachments and expiry. Keep the presenter awake through its
    // short retirement even after the final mechanism has left the ledger.
    id: 'emergentPayloads',
    run: (vfx, { dt }) => { vfx._emergentPayloads?.update(dt, vfx.state); },
    draws: (vfx) => [vfx._emergentPayloads?.group],
  },
  { id: 'overflowJets', run: (vfx, { dt }) => vfx._presentOverflowJets(dt), draws: ['_overflowJets'] },
  {
    id: 'planetSkim',
    run: updatePlanetSkim,
    draws: (vfx) => (vfx._planetSkim?.slots || []).flatMap((slot) => [slot.thin, slot.plasma]),
  },
  { id: 'dyingHulls', run: (vfx, { dt }) => vfx._updateDyingHulls(dt) },
  { id: 'transitSweep', run: (vfx, { dt }) => vfx._updateTransitSweep(dt) },
  {
    id: 'explosions',
    run: (vfx, { dt, sub }) => { sub.explosions = vfx._explosions.update(dt, vfx._explosionEmitter) > 0 ? 1 : 0; },
  },
  {
    id: 'explosionRupture',
    run: (vfx) => { vfx._explosionRupture?.update(presentedNow(vfx), vfx.state?.settings); },
    draws: ['_explosionRupture'],
  },
  {
    id: 'arcadeStructural',
    run: (vfx, { dt, camera, viewportHeight }) => {
      vfx._initArcadeStructural();
      vfx._arcadeStructural?.update(dt, camera, viewportHeight);
    },
    draws: ['_arcadeStructural'],
  },
  { id: 'tetherWeb', run: (vfx) => { vfx._tetherWebFx?.update(vfx.state); }, draws: ['_tetherWebFx'] },
  NPC_CABLES,
  { id: 'rockCue', run: (vfx) => { vfx._rockCue?.update(vfx.state); }, draws: ['_rockCue'] },
  { id: 'rewardFlight', run: (vfx, { dt }) => { vfx._rewardFlight?.update(dt, vfx.state); }, draws: ['_rewardFlight'] },
  { id: 'combatBeams', run: updateCombatBeams, draws: ['_combatBeams'] },
  { id: 'gas', run: (vfx, { camera, profile }) => vfx._updateGas(camera, profile), draws: ['_gas'] },
  {
    id: 'particles',
    run: (vfx, { dt, sub, camera, profile }) => vfx._updateTransientMatter(dt, sub, camera, profile),
    draws: particleOwners,
  },
  { id: 'momentumSink', run: updateMomentumSink },
  { id: 'materialContactLight', run: (vfx) => vfx._syncMaterialContactLight() },
  { id: 'ambientFixtures', run: (vfx, { dt }) => vfx._syncAmbientFixtures(dt) },
  {
    // Live prepare already advanced the registry. Runtime flush publishes after VFX.
    id: 'diagnostics',
    run: (vfx, { sub }) => { sub.eventLights = vfx.activeEffectLights(); vfx._publishVfxSubsystemDiag(); },
  },
];

/** Run every step of a list in order. A step that throws is reported and the next one still runs. */
export function runFrameSteps(vfx, steps, frame) {
  const faults = vfx._frameFaults ||= createFrameFaults();
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    if (faults.resting(step.id)) continue;
    try {
      step.run(vfx, frame);
      faults.passed(step.id);
    } catch (error) {
      faults.failed(step.id, error, vfx, step.draws);
    }
  }
}
