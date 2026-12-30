// Lean effects (Track E step E2, SF_RENDER_PATH): updaters sleep until something wakes them.
//
// The legacy vfx.update calls ~35 sub-updaters every drawn frame, and each one first asks "is
// there anything for me to do?" by reading state, scanning an entity lane or resolving the
// accessibility profile. Most answers are "no" for most of a run: a Swarm round has no stations,
// beacons, freight lanes or docking rows; open flight has no tether, storm or power held.
//
// Under the lean path every such updater is registered here once, in legacy call order, with:
//   wakeOn     bus event types whose vfx handlers can arm it (vfx's own subscription wrapper calls
//              noteEvent after the handler ran, so the wake lands exactly when the armed state does;
//              arming methods also call wake(id) directly for non-bus callers)
//   wakeWhile  presence sources that keep it awake while present: an entity-index lane
//              ('lane:stations' — membership kept by every spawn / despawn) or a shared state
//              probe ('line', 'power', 'hazards', ...). Presence is read ONCE per frame for all
//              updaters together, replacing one relevance read per updater.
//   wakeOnChange  change sources: a value whose change wakes it (a latch epoch, a revision).
//   active     optional gate: the updater's old cheap relevance predicate. False writes the
//              updater's idle diagnostics and counts as idle.
//   idle       after a run, true when the owner has nothing live left (meshes hidden, slots retired,
//              diagnostics written 0). A false return value alone is NOT idle: several updaters
//              return false between cadence steps while still live.
//   draws      the host fields (or a function returning the owners) hidden while a failing updater
//              rests (frameFaults.js)
// vfx.update then runs only awake updaters, from a dense array in legacy order. An updater whose
// run reports idle while none of its presence sources holds goes to sleep and costs nothing until
// its next wake. Boundaries (sector / run / save / settings) and pool attach wake everything.
//
// Correctness contract (test/lean-effects-wake.test.mjs): an updater runs on every frame on which
// its legacy relevance check would have been true. A missed wake is a visible loss; an extra wake
// is one cheap run. Where no reliable wake source exists the entry is `alwaysAwake` and keeps the
// owner's own quiet latch (overlay quartet, environment material).
//
// Pure: no THREE, no DOM, no clock reads. Probes read only the state they are handed.

import { dedupError } from '../../core/warnDedup.js';
import { entityIndexReady } from '../../core/entityIndexRead.js';
import { noteWorldLayer } from '../worldFrame.js';
import { createFrameFaults } from './frameFaults.js';

export const VFX_WAKE_PHASE_FRAME = 'frame';
export const VFX_WAKE_PHASE_AFTER = 'after';

/** Events that end a world, run, save or settings epoch: every updater re-checks once. */
export const VFX_WAKE_ALL_EVENTS = Object.freeze([
  'sector:enter', 'sector:exit', 'game:new', 'game:newGame', 'game:exitToMenu',
  'save:restoring', 'save:loaded', 'settings:changed', 'world:playerRelocated',
]);
const WAKE_ALL_SET = new Set(VFX_WAKE_ALL_EVENTS);

// Same literal as ceresJobActionVfx.js / systems/traffic.js CERES_JOB_ACTION_RECEIPT_EVENT (kept
// local so this module imports nothing that pulls THREE).
const CERES_RECEIPT_EVENT = 'traffic:jobActionReceipt';

const LANE_PREFIX = 'lane:';

// ---- presence reads (entity-index lanes) ---------------------------------------------------------

function readyIndex(state) {
  const index = state && state.entityIndex;
  return entityIndexReady(state) ? index : null;
}

/**
 * Lane presence: true when the lane has members, or when the index cannot answer (not built, not
 * ready, lane missing) — an unknown presence never lets an updater sleep.
 */
export function laneHasMembers(state, lane) {
  const index = readyIndex(state);
  if (!index) return true;
  const list = index[lane];
  if (!Array.isArray(list)) return true;
  return list.length > 0;
}

/** Non-projectile membership epoch of the whole index; null (wake every frame) when unknown. */
export function indexMembershipEpoch(state) {
  const index = readyIndex(state);
  if (!index) return null;
  const v = Number.isFinite(index.classifiableVersion) ? index.classifiableVersion : index.version;
  if (!Number.isFinite(v)) return null;
  const epoch = Number.isFinite(index.laneEpoch) ? index.laneEpoch : 0;
  return v + epoch * 1e9;
}

// ---- shared state probes -------------------------------------------------------------------------

function playerOf(state) {
  return state && state.player || null;
}

/** Any live Line: the player's tether, a remote Massline or the committed combat line. */
export function lineProbe(state) {
  const player = playerOf(state);
  const pt = player && player.tether;
  if (pt && pt.active) return true;
  const rt = player && player.remoteMassline;
  if (rt && rt.active) return true;
  const committed = state && state.render && state.render.combatLine;
  const ct = committed && committed.managed === true ? committed.tether : null;
  return !!(ct && ct.active);
}

/** Docking rows or a docking readout exist for the current sector source. */
export function dockingProbe(state) {
  if (!state) return false;
  const hasProjection = Object.prototype.hasOwnProperty.call(state, 'dockingPresentation');
  const projection = hasProjection ? state.dockingPresentation : null;
  const rows = hasProjection
    ? projection && projection.rows
    : state.physicsRuntime && state.physicsRuntime.collisionProxies;
  if (Array.isArray(rows) && rows.length > 0) return true;
  if (rows && !Array.isArray(rows)) return true; // unknown row shape: stay awake
  const readout = hasProjection ? projection && projection.readout : state.dockingCorridor;
  return !!readout;
}

export function hazardsProbe(state) {
  const hazards = state && state.world && state.world.activeSector
    && state.world.activeSector.hazards;
  return Array.isArray(hazards) && hazards.length > 0;
}

export function statusSeqProbe(state) {
  const combat = state && state.combat;
  return combat && Number.isInteger(combat.statusNextPendingSeq) ? combat.statusNextPendingSeq : 0;
}

export function npcJobsRevisionProbe(state) {
  const bag = state && state.npcJobs;
  // A bag without a trustworthy revision never latched on the legacy path: wake every frame.
  return bag && Number.isInteger(bag.revision) ? bag.revision : null;
}

export function modeProbe(state) {
  return state ? state.mode : undefined;
}

// ---- host readers used by idle predicates --------------------------------------------------------

function anyAliveSlot(slots) {
  if (!slots) return false;
  for (let i = 0; i < slots.length; i++) if (slots[i] && slots[i].alive) return true;
  return false;
}

function hasKeys(obj) {
  if (!obj) return false;
  for (const _ in obj) return true; // eslint-disable-line no-unused-vars
  return false;
}

function sub(host) {
  return host._vfxSubsystemLast;
}

// ---- the table ----------------------------------------------------------------------------------

/**
 * The registered updaters, in legacy vfx.update order. `deps` injects the two module functions
 * the probes need ({ powerHeld, pitchPresentationEpoch }) so this module stays free of THREE.
 * Each run() is the exact legacy call site, diagnostics included.
 */
export function buildVfxWakeTable(deps = {}) {
  const powerHeld = typeof deps.powerHeld === 'function' ? deps.powerHeld : () => null;
  const pitchEpoch = typeof deps.pitchPresentationEpoch === 'function'
    ? deps.pitchPresentationEpoch
    : () => null;
  const probes = {
    line: { kind: 'while', read: lineProbe },
    docking: { kind: 'while', read: dockingProbe },
    hazards: { kind: 'while', read: hazardsProbe },
    thrown: { kind: 'while', read: (state) => state?.thrownCarryBodies?.size > 0 },
    power: { kind: 'while', read: (state) => !!(state && powerHeld(state)) },
    tumbleEpoch: { kind: 'change', read: () => pitchEpoch() },
    statusSeq: { kind: 'change', read: statusSeqProbe },
    npcJobsRevision: { kind: 'change', read: npcJobsRevisionProbe },
    mode: { kind: 'change', read: modeProbe },
    membership: { kind: 'change', read: indexMembershipEpoch },
    // Table-membership wakes (FND:FX-8): the presented socket table and projectile sample are
    // built for the current presented frame before the registry runs.
    shipDrive: { kind: 'while', read: (_state, host) => !!(host && typeof host._energyWakeActive === 'function' && host._energyWakeActive()) },
    energyLine: { kind: 'while', read: (_state, host) => !!(host && typeof host._energyLineRelevant === 'function' && host._energyLineRelevant()) },
    presentedTrailWork: { kind: 'while', read: (_state, host) => !!(host && host._presentedSockets && host._presentedSockets.anyTrailWork) },
    presentedPlayerShip: { kind: 'while', read: (_state, host) => !!(host && host._presentedSockets && host._presentedSockets.anyPlayerShip) },
    projectileSample: { kind: 'while', read: (_state, host) => !!(host && typeof host._projectileSampleCount === 'function' && host._projectileSampleCount() > 0) },
  };
  const tetherReleaseEvents = ['tether:releaseRated', 'tether:released', 'tether:attached', 'tether:broken'];
  const updaters = [
    {
      // Frame emitters that previously ran behind quiet latches are now wake-registry entries
      // woken by presented table membership (FND:FX-8).
      id: 'trails',
      wakeWhile: ['presentedTrailWork'],
      run: (host, dt) => {
        const live = host._emitTrails(dt) ? 1 : 0;
        sub(host).trails = live;
        return live;
      },
      idle: (host) => !(host._presentedSockets && host._presentedSockets.anyTrailWork),
    },
    {
      id: 'engineFeelPuffs',
      wakeWhile: ['presentedPlayerShip'],
      run: (host, dt) => { host._updateEngineFeelPuffs(dt); return true; },
      idle: (host) => !(host._presentedSockets && host._presentedSockets.anyPlayerShip),
    },
    {
      id: 'ribbons',
      draws: (host) => [host._ribbonBatch, ...[...(host._ribbonTrails?.values() || [])].map((trail) => trail.getMesh?.())],
      wakeWhile: ['presentedTrailWork'],
      run: (host, dt) => {
        const live = host._updateRibbonTrails(dt) ? 1 : 0;
        sub(host).ribbons = live;
        return live;
      },
      idle: (host) => !(host._ribbonTrails && host._ribbonTrails.size > 0),
    },
    {
      id: 'projectileTrails',
      wakeWhile: ['projectileSample'],
      run: (host, dt) => {
        const active = typeof host._projectileSampleCount === 'function' && host._projectileSampleCount() > 0;
        if (active) {
          // Every frame, by the frame's own delta. The old 45 Hz whole-step cadence advanced the
          // wakes 22/44/67 ms against 33/50/67 ms frames: the trails pumped while the bolts moved smoothly.
          host._emitProjectileTrails(dt);
          noteWorldLayer('projectile-trails', dt);
          sub(host).projectileTrails = 1;
          return 1;
        }
        sub(host).projectileTrails = 0;
        return 0;
      },
      idle: (host) => !(typeof host._projectileSampleCount === 'function' && host._projectileSampleCount() > 0),
    },
    {
      id: 'seekerTells',
      wakeWhile: ['projectileSample'],
      run: (host, dt) => {
        const live = host._emitSeekerTells(dt) ? 1 : 0;
        sub(host).seekerTell = live;
        return live;
      },
      idle: (host) => !(typeof host._projectileSampleCount === 'function' && host._projectileSampleCount() > 0),
    },
    {
      id: 'miningBeam',
      draws: ['_miningBeam'],
      wakeOn: ['mining:start', 'mining:stop', 'mining:tick'],
      active: (host) => host._miningBeamActive(),
      inactive: (host) => { sub(host).miningBeam = 0; },
      run: (host, dt) => { host._updateMiningBeam(dt); sub(host).miningBeam = 1; return true; },
      idle: () => false,
    },
    {
      id: 'tetherCable',
      draws: ['_tetherCable'],
      wakeOn: tetherReleaseEvents,
      wakeWhile: ['line'],
      active: (host) => host._tetherCableActive(),
      inactive: (host) => { sub(host).tetherCable = 0; },
      run: (host, dt) => { host._updateTetherCable(dt); sub(host).tetherCable = 1; return true; },
      idle: () => false,
    },
    {
      id: 'swingTrace',
      draws: ['_masslineSwingTrace'],
      wakeOn: tetherReleaseEvents,
      wakeWhile: ['line'],
      run: (host, dt) => {
        const live = host._updateMasslineSwingTrace(dt) ? 1 : 0;
        sub(host).swingTrace = live;
        return live;
      },
      idle: (host, live) => !live && (!host._masslineSwingTrace || host._swingTraceQuietIdle === true),
    },
    {
      id: 'masslineChainReadout',
      draws: ['_masslineChainReadout'],
      wakeOn: [
        'tether:releaseRated', 'physics:impact', 'entity:killed', 'entity:spawned',
        'tether:whipImpact', 'massline:sweepImpact', 'aftermathWreck:recorded',
      ],
      run: (host, dt) => {
        const live = host._updateMasslineChainReadout(dt) ? 1 : 0;
        sub(host).masslineChainReadout = live;
        return live;
      },
      idle: (host, live) => {
        if (live) return false;
        const chain = host._masslineChainReadout;
        return !chain || (!chain.record.active && !chain.mesh.visible);
      },
    },
    {
      id: 'monofilamentBlade',
      draws: ['_monofilamentBlade'],
      wakeOn: tetherReleaseEvents,
      wakeWhile: ['line'],
      run: (host) => {
        const live = host._updateMonofilamentBlade() ? 1 : 0;
        sub(host).monofilamentBlade = live;
        return live;
      },
      idle: (_host, live) => !live,
    },
    {
      id: 'dockingCradle',
      draws: ['_dockingCradle'],
      wakeOn: ['dock:undocked', 'dock:docked'],
      wakeWhile: ['docking'],
      run: (host, dt) => {
        const live = host._updateDockingCradle(dt) ? 1 : 0;
        sub(host).dockingCradle = live;
        return live;
      },
      idle: (host, live) => !live && (!host._dockingCradle || host._dockingCradleQuietHidden === true),
    },
    {
      id: 'freightLane',
      draws: ['_freightLane'],
      wakeOn: ['freight:warning', 'freight:clear'],
      run: (host) => {
        const live = host._updateFreightLane() ? 1 : 0;
        sub(host).freightLane = live;
        return live;
      },
      idle: (host, live) => !live && !host._freightLaneState,
    },
    {
      id: 'stormRead',
      wakeOn: ['hazard:enter', 'hazard:exit'],
      run: (host, dt) => {
        const live = host._updateStormRead(dt) ? 1 : 0;
        sub(host).stormRead = live;
        return live;
      },
      idle: (host, live) => !live && !hasKeys(host._stormPresence),
    },
    {
      id: 'stormZones',
      draws: ['_stormZones'],
      wakeOn: ['hazard:enter', 'hazard:exit'],
      wakeWhile: ['hazards'],
      run: (host) => {
        const live = host._updateStormZones() ? 1 : 0;
        sub(host).stormZones = live;
        return live;
      },
      idle: (host, live) => !live && !(host._stormZones && host._stormZones.mesh.visible),
    },
    {
      id: 'berthLights',
      // Model fixtures also exist on station roots without a corridor row.
      wakeWhile: ['docking', 'lane:stations'],
      run: (host) => {
        const live = host._updateBerthLights() ? 1 : 0;
        sub(host).berthLights = live;
        return live;
      },
      idle: (_host, live) => !live,
    },
    {
      id: 'haulRims',
      wakeOn: ['haul:grew'],
      wakeWhile: ['lane:wrecks'],
      run: (host) => {
        const live = host._updateHaulRims();
        sub(host).haulRims = live;
        return live;
      },
      idle: (_host, live) => !live,
    },
    {
      id: 'salvageLamp',
      draws: ['_salvageLamp'],
      wakeOn: ['salvage:cutComplete', 'salvage:completed'],
      wakeWhile: ['lane:wrecks'],
      // Asleep, the lamp's slow idle re-check accumulator does not advance; the first awake run
      // re-checks at once (never later than the legacy 0.5 s watch would have).
      onWake: (host) => { host._salvageLampIdleCadence = Infinity; },
      run: (host, dt) => {
        const live = host._updateSalvageLamp(dt) ? 1 : 0;
        sub(host).salvageLamp = live;
        return live;
      },
      idle: (host, live) => !live && (!host._salvageLamp || !host._salvageLamp.mesh.visible),
    },
    {
      id: 'engineWash',
      wakeWhile: ['lane:shipLike'],
      run: (host) => {
        const live = host._updateEngineWash() ? 1 : 0;
        sub(host).engineWash = live;
        return live;
      },
      idle: (_host, live) => !live,
    },
    {
      id: 'hullDustWake',
      wakeWhile: ['lane:shipLike'],
      run: (host) => {
        const live = host._updateHullDustWake() ? 1 : 0;
        sub(host).hullDustWake = live;
        return live;
      },
      idle: (_host, live) => !live,
    },
    {
      id: 'gateEmergence',
      draws: ['_gateAperture'],
      wakeOn: ['gate:range', 'jump:arrive'],
      run: (host) => {
        const live = host._updateGateEmergence() ? 1 : 0;
        sub(host).gateEmergence = live;
        return live;
      },
      idle: (host, live) => !live && !host._gateEmergence,
    },
    {
      id: 'apexFlare',
      draws: ['_apexFlare'],
      wakeOn: ['tether:releaseRated'],
      run: (host, dt) => {
        const live = host._updateApexFlare(dt) ? 1 : 0;
        sub(host).apexFlare = live;
        return live;
      },
      idle: (host, live) => !live && !(host._apexFlare && host._apexFlare.active),
    },
    {
      id: 'tumbleBodyLanguage',
      wakeOn: ['combat:tumbled', 'massline:recovering', 'massline:recovered'],
      wakeOnChange: ['tumbleEpoch', 'mode'],
      run: (host, dt) => { host._updateTumbleBodyLanguageVfx(dt); return true; },
      idle: (host) => host._tumbleBodyQuietEmpty === true
        && !(host._tumbleVfxCd && host._tumbleVfxCd.size > 0),
    },
    {
      id: 'thrownTails',
      wakeWhile: ['thrown'],
      run: (host, dt) => host._updateThrownBodyTails(dt),
      // One more frame after the last throw stops counting: that is the frame its tail snaps off.
      idle: (host) => !(host._thrownTails?.rows.size > 0 || host._thrownTails?.flying.size > 0),
    },
    {
      // Heated-matter sampling has no event or index source (heat lands on live bodies through the
      // mirror); the owner keeps its own 0.12 s sample cadence.
      id: 'environmentMaterial',
      alwaysAwake: true,
      run: (host, dt) => { host._updateEnvironmentMaterialVfx(dt); return true; },
    },
    {
      id: 'statusAttached',
      wakeOn: ['combat:statusApplied'],
      wakeOnChange: ['statusSeq', 'mode'],
      run: (host, dt) => { host._updateStatusAttachedVfx(dt); return true; },
      idle: (host) => host._statusAttachedQuietEmpty === true,
    },
    {
      id: 'doctrineTells',
      wakeOn: ['ai:telegraph', 'ai:doctrinePhase'],
      active: (host) => host._doctrineTellActive > 0,
      run: (host, dt) => { host._updateDoctrineTells(dt); return true; },
      idle: () => false,
    },
    {
      // Four truth readers behind the owner's identity latch (heat zone, customs weir, nav,
      // autopilot, tether phase, release ghost): mirrored state with no event of its own.
      id: 'overlayQuartet',
      alwaysAwake: true,
      run: (host) => { host._runOverlayQuartet(); return true; },
    },
    {
      id: 'masslineReleaseArc',
      draws: ['_masslineReleaseArc'],
      wakeOn: tetherReleaseEvents,
      wakeWhile: ['line'],
      active: (host) => host._masslineReleaseArcActive(),
      inactive: (host) => { sub(host).masslineReleaseArc = 0; },
      run: (host, dt) => {
        sub(host).masslineReleaseArc = host._updateMasslineReleaseArc(dt) ? 1 : 0;
        return true;
      },
      idle: () => false,
    },
    {
      id: 'masslineLatchRim',
      wakeOn: tetherReleaseEvents,
      wakeWhile: ['line'],
      run: (host, dt) => {
        const live = host._updateMasslineLatchRim(dt) ? 1 : 0;
        sub(host).masslineLatchRim = live;
        return live;
      },
      idle: (_host, live) => !live,
    },
    {
      id: 'powerPreview',
      draws: ['_powerPreview'],
      wakeWhile: ['power'],
      run: (host, dt) => (host._updatePowerPreview(dt) ? 1 : 0),
      idle: (host, live) => !live && !host._powerPreviewPlan
        && !(host._powerPreview && host._powerPreview.group && host._powerPreview.group.visible),
    },
    {
      id: 'stationSideEvents',
      wakeOn: ['station:sideEvent', 'station:broadcastTic'],
      active: (host) => host._stationSideEventsRelevant(),
      inactive: (host) => { sub(host).stationSideEvents = 0; },
      run: (host, dt) => {
        // Movers are posed every frame (the old 12 Hz pose writes stepped them along their paths).
        sub(host).stationSideEvents = host._updateStationSideEvents(dt) > 0 ? 1 : 0;
        return true;
      },
      idle: () => false,
    },
    {
      id: 'ceresJobActions',
      wakeOn: [CERES_RECEIPT_EVENT],
      run: (host, dt) => {
        const live = host._updateCeresJobActionVfx(dt) > 0 ? 1 : 0;
        sub(host).ceresJobActions = live;
        return live;
      },
      idle: (host, live) => !live
        && !anyAliveSlot(host._ceresJobActionVfx && host._ceresJobActionVfx.slots),
    },
    {
      id: 'stationOperation',
      draws: ['_stationOperationVfx'],
      wakeOn: ['station:sideEvent', 'station:broadcastTic', CERES_RECEIPT_EVENT],
      run: (host) => host._updateStationOperationVfx() || 0,
      // An empty owner returns before touching its particle flow, so the clock it carries across a
      // sleep only ever steps an empty pool (ForceParticleFlow.update returns on !live).
      idle: (host, live) => {
        if (live) return false;
        const owner = host._stationOperationVfx;
        return !owner || (!owner.live && !(owner.particles && owner.particles.live));
      },
    },
    {
      id: 'stationNightLights',
      wakeWhile: ['lane:stations'],
      run: (host) => host._updateStationNightLights() || 0,
      idle: (host, live) => !live
        && !(host._stationNightLights && host._stationNightLights.slots.size > 0),
    },
    {
      // Beacons ride radarContacts and have no lane of their own: any non-projectile membership
      // change wakes the lamp, which sleeps again on a scan that admits no beacon.
      id: 'beaconLamps',
      wakeOnChange: ['membership'],
      run: (host) => host._updateBeaconLampLife() || 0,
      idle: (host, live) => !live
        && !(host._beaconLampLife && host._beaconLampLife.slots.size > 0),
    },
    {
      id: 'lawHeatTelegraph',
      wakeOn: ['player:scannedByPatrol', 'heat:changed'],
      run: (host, dt) => {
        const live = host._updateLawHeatTelegraph(dt) > 0 ? 1 : 0;
        sub(host).lawHeatTelegraph = live;
        return live;
      },
      idle: (host, live) => !live
        && (!host._lawHeatTelegraph
          || (host._lawHeatQuietEmpty === true && (host._lawHeatWakeSeq | 0) === host._lawHeatQuietSeq)),
    },
    {
      id: 'npcJobSignatures',
      wakeOnChange: ['npcJobsRevision'],
      run: (host, dt) => {
        const live = host._syncNpcJobSignatures(dt) ? 1 : 0;
        sub(host).npcJobSignatures = live;
        return live;
      },
      idle: (host, live) => !live && host._npcJobSignaturesQuietAsleep === true,
    },
    {
      id: 'seamMarkers',
      draws: ['_seamMarkers'],
      wakeOn: ['mining:tick', 'mining:start'],
      wakeWhile: ['lane:asteroids'],
      run: (host, dt) => { host._runSeamMarkers(dt); return sub(host).seamMarkers; },
      idle: (host, live) => !live && host._seamMarkersQuietHidden === true,
    },
    {
      // Production/legacy energy presentation, woken by the socket table (any thrusting hull)
      // or a live energy Massline attachment; sleeps again once the plume and jets are cold.
      id: 'energy',
      draws: (host) => host._energyRoots(),
      wakeWhile: ['shipDrive', 'energyLine'],
      run: (host, dt) => {
        const live = host._updateEnergy(dt) ? 1 : 0;
        sub(host).energy = live;
        return live;
      },
      idle: (host) => !(typeof host._energyLiveForWake === 'function' && host._energyLiveForWake()),
    },
    {
      // The npc-job live cue owner (npcJobSignatureVfx.js): a queued ore intake whose signature
      // cadence did not run this frame is delivered once after the frame — held frames included.
      id: 'npcJobLiveIntakes',
      phase: VFX_WAKE_PHASE_AFTER,
      wakeOn: ['traffic:oreCollected'],
      active: (host) => !!(host._npcIntakePending && host._npcIntakePending.size > 0)
        && typeof host._drawNpcJobPendingIntakes === 'function',
      run: (host) => {
        if (host._npcJobSignatureGen !== host._npcJobGenAtFrameStart) return 0;
        return host._drawNpcJobPendingIntakes() || 0;
      },
      idle: (host) => !(host._npcIntakePending && host._npcIntakePending.size > 0),
    },
  ];
  return { updaters, probes };
}

// ---- the registry engine -------------------------------------------------------------------------

/**
 * Build a registry from a { updaters, probes } table. Order of `updaters` is run order.
 * `faults` isolates each updater; vfx.js shares the gate its other frame steps run behind.
 * Returns { wake, wakeAll, noteEvent, run, isAwake, has, ids, awakeIds, stats, wakeEventTypes }.
 */
export function createVfxWakeRegistry(table, faults = createFrameFaults()) {
  const probeDefs = (table && table.probes) || {};
  const list = (table && table.updaters) || [];
  const entries = [];
  const byId = new Map();
  const byEvent = new Map();
  const phases = new Map(); // name -> { name, awake: entry[] (dense, ordered), members, probes, running, cursor }
  const probeState = new Map(); // source name -> { kind, read, last, seen, dependents }
  const stats = { frames: 0, runs: 0, gated: 0, sleeps: 0, wakes: 0 };

  function phaseOf(name) {
    let p = phases.get(name);
    if (!p) {
      p = { name, awake: [], members: [], probes: [], running: false, cursor: -1 };
      phases.set(name, p);
    }
    return p;
  }

  function probeOf(name) {
    let p = probeState.get(name);
    if (p) return p;
    if (name.startsWith(LANE_PREFIX)) {
      const lane = name.slice(LANE_PREFIX.length);
      p = { kind: 'while', read: (state) => laneHasMembers(state, lane) };
    } else {
      const def = probeDefs[name];
      if (!def || typeof def.read !== 'function') {
        throw new Error(`vfxWakeRegistry: unknown wake source '${name}'`);
      }
      p = { kind: def.kind === 'change' ? 'change' : 'while', read: def.read };
    }
    p.name = name;
    p.last = undefined;
    p.seen = false;
    p.dependents = [];
    probeState.set(name, p);
    return p;
  }

  for (let i = 0; i < list.length; i++) {
    const def = list[i];
    if (!def || typeof def.id !== 'string' || typeof def.run !== 'function') {
      throw new Error('vfxWakeRegistry: every updater needs an id and a run()');
    }
    if (byId.has(def.id)) throw new Error(`vfxWakeRegistry: duplicate updater '${def.id}'`);
    const entry = {
      id: def.id,
      order: i,
      phase: def.phase || VFX_WAKE_PHASE_FRAME,
      def,
      awake: true, // everything runs on its first frame
      fresh: false, // asleep -> awake since its last run (onWake pending)
      kicked: true, // any wake since its last run: it may not fall asleep this frame
      dying: false, // went idle this frame; leaves the dense array when the run ends
      held: false, // a presence source holds it awake this frame
      alwaysAwake: def.alwaysAwake === true,
      runs: 0,
    };
    entries.push(entry);
    byId.set(entry.id, entry);
    const phase = phaseOf(entry.phase);
    phase.awake.push(entry);
    phase.members.push(entry);
    for (const type of def.wakeOn || []) {
      let bucket = byEvent.get(type);
      if (!bucket) byEvent.set(type, (bucket = []));
      bucket.push(entry);
    }
    const whileNames = def.wakeWhile || [];
    const changeNames = def.wakeOnChange || [];
    for (const name of whileNames) {
      const probe = probeOf(name);
      if (probe.kind !== 'while') {
        throw new Error(`vfxWakeRegistry: '${name}' is a change source, listed under wakeWhile of '${def.id}'`);
      }
      probe.dependents.push(entry);
      if (!phase.probes.includes(probe)) phase.probes.push(probe);
    }
    for (const name of changeNames) {
      const probe = probeOf(name);
      if (probe.kind !== 'change') {
        throw new Error(`vfxWakeRegistry: '${name}' is a presence source, listed under wakeOnChange of '${def.id}'`);
      }
      probe.dependents.push(entry);
      if (!phase.probes.includes(probe)) phase.probes.push(probe);
    }
  }

  function insertAwake(entry) {
    const phase = phaseOf(entry.phase);
    const awake = phase.awake;
    let at = awake.length;
    for (let k = 0; k < awake.length; k++) {
      if (awake[k].order > entry.order) { at = k; break; }
    }
    awake.splice(at, 0, entry);
    // Mid-run: an insert at or before the cursor shifts the cursor (that entry runs next frame,
    // as its legacy call already happened this frame); one after the cursor runs this frame.
    if (phase.running && at <= phase.cursor) phase.cursor++;
  }

  function wakeEntry(entry) {
    entry.kicked = true;
    entry.dying = false; // woken again in the frame it went idle: it stays awake
    if (entry.awake) return;
    entry.awake = true;
    entry.fresh = true;
    stats.wakes++;
    insertAwake(entry);
  }

  function wake(id) {
    const entry = byId.get(id);
    if (!entry) return false;
    wakeEntry(entry);
    return true;
  }

  function wakeAll() {
    for (let i = 0; i < entries.length; i++) wakeEntry(entries[i]);
  }

  function noteEvent(type) {
    const bucket = byEvent.get(type);
    if (bucket) for (let i = 0; i < bucket.length; i++) wakeEntry(bucket[i]);
    if (WAKE_ALL_SET.has(type)) wakeAll();
  }

  // Presence and change sources are read once per frame for every updater that names them.
  function evaluateSources(phase, state, host) {
    const members = phase.members;
    for (let i = 0; i < members.length; i++) members[i].held = false;
    const probes = phase.probes;
    for (let i = 0; i < probes.length; i++) {
      const probe = probes[i];
      let value;
      try { value = probe.read(state, host); } catch (error) {
        // An unreadable source keeps its updaters awake, as an unknown presence does.
        dedupError(`vfx/source/${probe.name}`, `[vfx] wake source ${probe.name} failed:`, error);
        value = probe.kind === 'while' ? true : null;
      }
      const dependents = probe.dependents;
      if (probe.kind === 'while') {
        if (!value) continue;
        for (let k = 0; k < dependents.length; k++) {
          const entry = dependents[k];
          entry.held = true;
          if (!entry.awake) wakeEntry(entry);
        }
      } else {
        const changed = value === null || !probe.seen || !Object.is(value, probe.last);
        probe.last = value;
        probe.seen = true;
        if (changed) for (let k = 0; k < dependents.length; k++) wakeEntry(dependents[k]);
      }
    }
  }

  /** Run every awake updater of a phase, in registration order. Returns how many ran. */
  function run(host, dt, phaseName = VFX_WAKE_PHASE_FRAME) {
    const phase = phaseOf(phaseName);
    if (phaseName === VFX_WAKE_PHASE_FRAME) stats.frames++;
    evaluateSources(phase, host && host.state, host);
    const awake = phase.awake;
    let ran = 0;
    phase.running = true;
    try {
      for (phase.cursor = 0; phase.cursor < awake.length; phase.cursor++) {
        const entry = awake[phase.cursor];
        if (!entry.awake || entry.dying) continue;
        if (faults.resting(entry.id)) continue; // stays awake, so it is retried when the rest ends
        const def = entry.def;
        const fresh = entry.fresh;
        entry.fresh = false;
        entry.kicked = false;
        let idle;
        try {
          if (fresh && typeof def.onWake === 'function') def.onWake(host);
          if (typeof def.active === 'function' && !def.active(host)) {
            if (typeof def.inactive === 'function') def.inactive(host);
            stats.gated++;
            idle = true;
          } else {
            const result = def.run(host, dt);
            entry.runs++;
            ran++;
            idle = typeof def.idle === 'function' ? def.idle(host, result) === true : false;
          }
          faults.passed(entry.id);
        } catch (error) {
          entry.fresh = fresh;
          faults.failed(entry.id, error, host, def.draws);
          continue;
        }
        // A wake raised during its own run (kicked) keeps it awake for the next frame.
        if (idle && !entry.held && !entry.alwaysAwake && !entry.kicked) entry.dying = true;
      }
    } finally {
      phase.running = false;
      phase.cursor = -1;
      let w = 0;
      for (let r = 0; r < awake.length; r++) {
        const entry = awake[r];
        if (entry.dying) {
          entry.dying = false;
          entry.awake = false;
          stats.sleeps++;
          continue;
        }
        awake[w++] = entry;
      }
      awake.length = w;
    }
    stats.runs += ran;
    return ran;
  }

  return {
    wake,
    wakeAll,
    noteEvent,
    run,
    has: (id) => byId.has(id),
    isAwake: (id) => !!(byId.get(id) && byId.get(id).awake),
    ids: () => entries.map((e) => e.id),
    awakeIds: (phaseName = VFX_WAKE_PHASE_FRAME) => phaseOf(phaseName).awake.map((e) => e.id),
    runsOf: (id) => (byId.get(id) ? byId.get(id).runs : 0),
    wakeEventTypes: () => [...byEvent.keys(), ...VFX_WAKE_ALL_EVENTS],
    stats: () => {
      let awakeCount = 0;
      for (let i = 0; i < entries.length; i++) if (entries[i].awake) awakeCount++;
      return { ...stats, awake: awakeCount, registered: entries.length };
    },
  };
}
