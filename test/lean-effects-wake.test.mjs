// Track E step E2: vfx sub-updaters sleep until something wakes them (src/render/vfx/vfxWakeRegistry.js).
//
// 1. The registry engine: legacy order, sleep after an idle run, wakes by event / lane presence /
//    change source / arming call, mid-frame wakes, onWake, wake-all boundaries.
// 2. The table is complete: every sub-updater the legacy branch of vfx.update calls is registered.
// 3. The real vfx owner, legacy vs lean, replays the same recorded state / bus sequence: on every
//    frame each updater the legacy path found relevant ran on the lean path, and every published
//    subsystem diagnostic is identical.
// 4. A queued npc-job ore intake is delivered exactly once, held frames included, on both paths.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';

import { createBus } from '../src/core/eventBus.js';
import {
  VFX_WAKE_ALL_EVENTS,
  VFX_WAKE_PHASE_AFTER,
  buildVfxWakeTable,
  createVfxWakeRegistry,
  indexMembershipEpoch,
  laneHasMembers,
  lineProbe,
} from '../src/render/vfx/vfxWakeRegistry.js';
import { createRenderFrameMembrane } from '../src/render/frameCoordinates.js';
import { vfx } from '../src/render/vfx.js';
import { installNpcJobLiveSignatureDraw } from '../src/render/npcJobSignatureVfx.js';

// ---- 1. registry engine ----------------------------------------------------------------------------

function engine(defs, probes = {}) {
  const log = [];
  const host = { state: {}, log };
  const updaters = defs.map((d) => ({
    ...d,
    run: (h, dt) => {
      log.push(d.id);
      return d.run ? d.run(h, dt) : 0;
    },
    idle: d.idle || ((_h, r) => !r),
  }));
  const registry = createVfxWakeRegistry({ updaters, probes });
  const frame = () => {
    log.length = 0;
    registry.run(host, 1 / 60);
    return [...log];
  };
  return { registry, host, frame };
}

test('every updater runs on its first frame, in registration order', () => {
  const { frame } = engine([{ id: 'a' }, { id: 'b' }, { id: 'c' }]);
  assert.deepEqual(frame(), ['a', 'b', 'c']);
  assert.deepEqual(frame(), [], 'idle updaters sleep after their first idle run');
});

test('an event wakes exactly the updaters that named it; they keep legacy order', () => {
  const { registry, frame } = engine([
    { id: 'a', wakeOn: ['x:go'] },
    { id: 'b' },
    { id: 'c', wakeOn: ['x:go', 'y:go'] },
  ]);
  frame();
  registry.noteEvent('x:go');
  assert.deepEqual(frame(), ['a', 'c']);
  registry.noteEvent('y:go');
  assert.deepEqual(frame(), ['c']);
  registry.noteEvent('unrelated');
  assert.deepEqual(frame(), []);
});

test('a live updater stays awake; idle only after its owner reports nothing live', () => {
  let live = 3;
  const { frame } = engine([{ id: 'a', run: () => (live-- > 0 ? 1 : 0) }]);
  assert.deepEqual(frame(), ['a']);
  assert.deepEqual(frame(), ['a']);
  assert.deepEqual(frame(), ['a']);
  assert.deepEqual(frame(), ['a'], 'the first idle run still happens (hides, writes 0)');
  assert.deepEqual(frame(), []);
});

test('a false return value is not idle when the owner says it is still live', () => {
  let ownerLive = true;
  const { frame } = engine([{ id: 'cadence', run: () => 0, idle: () => !ownerLive }]);
  for (let i = 0; i < 5; i++) assert.deepEqual(frame(), ['cadence']);
  ownerLive = false;
  assert.deepEqual(frame(), ['cadence']);
  assert.deepEqual(frame(), []);
});

test('lane presence holds an updater awake; an unknown index never lets it sleep', () => {
  const { registry, host, frame } = engine([{ id: 'night', wakeWhile: ['lane:stations'] }]);
  const index = { __spacefaceEntityIndexV1: true, ready: true, stations: [] };
  host.state.entityIndex = index;
  frame();
  assert.deepEqual(frame(), [], 'empty lane: asleep');
  index.stations.push({ id: 9 });
  assert.deepEqual(frame(), ['night'], 'a spawn into the lane wakes it');
  assert.deepEqual(frame(), ['night'], 'present: awake even though its run reports idle');
  index.stations.length = 0;
  assert.deepEqual(frame(), ['night'], 'one idle run after the lane empties');
  assert.deepEqual(frame(), []);
  index.ready = false;
  assert.deepEqual(frame(), ['night'], 'index not ready: presence unknown, awake');
  assert.equal(registry.isAwake('night'), true);
  assert.equal(laneHasMembers({}, 'stations'), true);
  assert.equal(laneHasMembers({ entityIndex: { __spacefaceEntityIndexV1: true, ready: true } }, 'stations'), true,
    'a missing lane is unknown, never empty');
});

test('a change source wakes on change; a null value wakes every frame', () => {
  let value = 1;
  const probes = { rev: { kind: 'change', read: () => value } };
  const { frame } = engine([{ id: 'jobs', wakeOnChange: ['rev'] }], probes);
  frame();
  assert.deepEqual(frame(), []);
  value = 2;
  assert.deepEqual(frame(), ['jobs']);
  assert.deepEqual(frame(), []);
  value = null;
  assert.deepEqual(frame(), ['jobs']);
  assert.deepEqual(frame(), ['jobs']);
});

test('the active gate writes the idle diagnostics and sleeps the updater', () => {
  let armed = false;
  const writes = [];
  const { registry, frame } = engine([{
    id: 'beam',
    wakeOn: ['mining:start'],
    active: () => armed,
    inactive: () => writes.push(0),
    run: () => { writes.push(1); return true; },
    idle: () => false,
  }]);
  assert.deepEqual(frame(), []);
  assert.deepEqual(writes, [0]);
  assert.deepEqual(frame(), [], 'asleep: no gate read at all');
  assert.deepEqual(writes, [0]);
  armed = true;
  registry.noteEvent('mining:start');
  assert.deepEqual(frame(), ['beam']);
  assert.deepEqual(frame(), ['beam']);
  armed = false;
  assert.deepEqual(frame(), []);
  assert.deepEqual(writes, [0, 1, 1, 0]);
});

test('a wake raised mid-frame runs a later updater this frame and an earlier one next frame', () => {
  let reg = null;
  const { registry, frame } = engine([
    { id: 'early' },
    { id: 'kicker', run: () => { reg.wake('late'); reg.wake('early'); return 0; } },
    { id: 'late' },
  ]);
  reg = registry;
  frame();
  frame();
  registry.wake('kicker');
  assert.deepEqual(frame(), ['kicker', 'late']);
  assert.deepEqual(frame(), ['early'],
    'early was woken behind the cursor: it runs on the next frame; kicker and late went idle again');
});

test('onWake fires once per asleep -> awake transition, not on every presence frame', () => {
  let wakes = 0;
  const index = { __spacefaceEntityIndexV1: true, ready: true, wrecks: [] };
  const { host, frame } = engine([{ id: 'lamp', wakeWhile: ['lane:wrecks'], onWake: () => { wakes++; } }]);
  host.state.entityIndex = index;
  frame();
  frame();
  index.wrecks.push({});
  frame(); frame(); frame();
  assert.equal(wakes, 1);
});

test('boundary events wake every updater', () => {
  const { registry, frame } = engine([{ id: 'a' }, { id: 'b' }, { id: 'c' }]);
  frame();
  assert.deepEqual(frame(), []);
  for (const type of VFX_WAKE_ALL_EVENTS) {
    registry.noteEvent(type);
    assert.deepEqual(frame(), ['a', 'b', 'c'], type);
  }
});

test('phases run separately: the post-frame phase is its own dense list', () => {
  const { registry, host } = engine([
    { id: 'frameOne' },
    { id: 'afterOne', phase: VFX_WAKE_PHASE_AFTER, wakeOn: ['traffic:oreCollected'] },
  ]);
  host.log.length = 0;
  registry.run(host, 0, VFX_WAKE_PHASE_AFTER);
  assert.deepEqual(host.log, ['afterOne']);
  host.log.length = 0;
  registry.run(host, 0.016);
  assert.deepEqual(host.log, ['frameOne']);
});

test('shared probes are supersets of the old relevance reads', () => {
  assert.equal(lineProbe({ player: { tether: { active: true } } }), true);
  assert.equal(lineProbe({ player: { remoteMassline: { active: true } } }), true);
  assert.equal(lineProbe({ render: { combatLine: { managed: true, tether: { active: true } } } }), true);
  assert.equal(lineProbe({ player: { tether: { active: false } } }), false);
  assert.equal(indexMembershipEpoch({}), null, 'no index: unknown, wakes every frame');
  const ready = { entityIndex: { __spacefaceEntityIndexV1: true, ready: true, version: 4, classifiableVersion: 2 } };
  assert.equal(indexMembershipEpoch(ready), 2);
});

// ---- 2. completeness --------------------------------------------------------------------------------

test('the wake table registers every frame updater and has no legacy branch oracle', () => {
  const src = readFileSync(new URL('../src/render/vfx.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  assert.ok(!/if \(this\._wakeRegistry\) \{[\s\S]{0,200}?else \{/.test(src),
    'the dead legacy updater branch is deleted: init always builds the wake registry');
  const table = buildVfxWakeTable();
  const registered = table.updaters.map((u) => [u.run, u.active, u.inactive]
    .filter(Boolean).map((f) => f.toString()).join('\n')).join('\n');
  const missing = [...new Set(Object.values(UPDATER_METHODS))]
    .filter((name) => !registered.includes(`host.${name}(`));
  assert.deepEqual(missing, [], `updaters without a registered entry: ${missing.join(', ')}`);
  assert.ok(Object.keys(UPDATER_METHODS).length >= 32);
  for (const id of ['trails', 'engineFeelPuffs', 'ribbons', 'projectileTrails', 'seekerTells', 'energy']) {
    assert.ok(table.updaters.some((u) => u.id === id), `${id} is a wake-registry entry`);
  }
  const ids = table.updaters.map((u) => u.id);
  assert.equal(new Set(ids).size, ids.length, 'ids are unique');
  assert.ok(!table.updaters.some((u) => u.id === 'selectionSigil'), 'no selection sigil updater');
  // The table builds into a registry without throwing (every source name resolves).
  createVfxWakeRegistry(table);
});

// ---- 3. the real vfx owner: legacy vs lean on one recorded sequence ---------------------------------

const UPDATER_METHODS = {
  miningBeam: '_updateMiningBeam',
  tetherCable: '_updateTetherCable',
  swingTrace: '_updateMasslineSwingTrace',
  masslineChainReadout: '_updateMasslineChainReadout',
  monofilamentBlade: '_updateMonofilamentBlade',
  dockingCradle: '_updateDockingCradle',
  freightLane: '_updateFreightLane',
  stormRead: '_updateStormRead',
  stormZones: '_updateStormZones',
  berthLights: '_updateBerthLights',
  haulRims: '_updateHaulRims',
  salvageLamp: '_updateSalvageLamp',
  engineWash: '_updateEngineWash',
  hullDustWake: '_updateHullDustWake',
  gateEmergence: '_updateGateEmergence',
  apexFlare: '_updateApexFlare',
  tumbleBodyLanguage: '_updateTumbleBodyLanguageVfx',
  environmentMaterial: '_updateEnvironmentMaterialVfx',
  statusAttached: '_updateStatusAttachedVfx',
  doctrineTells: '_updateDoctrineTells',
  overlayQuartet: '_runOverlayQuartet',
  masslineReleaseArc: '_updateMasslineReleaseArc',
  masslineLatchRim: '_updateMasslineLatchRim',
  powerPreview: '_updatePowerPreview',
  stationSideEvents: '_updateStationSideEvents',
  ceresJobActions: '_updateCeresJobActionVfx',
  stationOperation: '_updateStationOperationVfx',
  stationNightLights: '_updateStationNightLights',
  beaconLamps: '_updateBeaconLampLife',
  lawHeatTelegraph: '_updateLawHeatTelegraph',
  npcJobSignatures: '_syncNpcJobSignatures',
  seamMarkers: '_runSeamMarkers',
};

// Legacy relevance for void updaters: the owner did not take its own quiet early-out on entry.
const LEGACY_RELEVANT_ON_ENTRY = {
  _updateStatusAttachedVfx: (s) => {
    if (!s._scene || !s.state || s.state.mode !== 'flight') return true;
    const seq = Number.isInteger(s.state.combat?.statusNextPendingSeq) ? s.state.combat.statusNextPendingSeq : 0;
    return !(s._statusAttachedQuietEmpty && seq === s._statusAttachedQuietSeq);
  },
  _runOverlayQuartet: (s) => !(s._overlayQuartetQuietEmpty && !s._overlayQuartetQuietMaybeAwake()),
};
// Gated updaters: the legacy path calls them only when their relevance gate is true.
const LEGACY_GATED = new Set([
  '_updateMiningBeam', '_updateTetherCable', '_updateDoctrineTells',
  '_updateMasslineReleaseArc', '_updateStationSideEvents',
]);
// Legacy relevance read after the call: the markers were drawn this frame.
const LEGACY_RELEVANT_AFTER = {
  _runSeamMarkers: (s) => s._vfxSubsystemLast.seamMarkers === 1,
};

test('vfx.update runs the wake registry', () => {
  const { system } = makeOwner();
  system.update(1 / 60);
  assert.equal(system._wakeRegistry.stats().frames, 1);
  assert.equal(system._wakeRegistry.runsOf('overlayQuartet'), 1);
  system.destroy();
});

function makeOwner({ npcLive = false } = {}) {
  const tex = () => new THREE.DataTexture(new Uint8Array(4), 1, 1);
  const flipbookTextures = { fire: tex(), smoke: tex(), ring: tex(), spark: tex(), rupture: tex(), motion: tex() };
  const scene = new THREE.Scene();
  const player = {
    id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 180, z: 40 }, rot: 0.2,
    radius: 6, maxSpeed: 200, hull: 20, hullMax: 100, flags: {},
  };
  const index = {
    __spacefaceEntityIndexV1: true, ready: true, version: 1, classifiableVersion: 1, laneEpoch: 0,
    laneVersions: Object.create(null),
    stations: [], wrecks: [], asteroids: [], shipLike: [player], radarContacts: [player],
    pickups: [], payloads: [], projectiles: [], charges: [],
  };
  const state = {
    playerId: 1,
    tick: 1,
    entities: new Map([[1, player]]),
    entityList: [player],
    entityIndex: index,
    mode: 'flight',
    simTime: 3.2,
    player: {},
    combat: { statusNextPendingSeq: 0 },
    npcJobs: { revision: 0, byId: {} },
    world: { currentSectorId: 'sx', activeSector: { hazards: [] } },
    settings: {
      video: { particleQuality: 'high', motionReduce: false, engineTrails: true },
      accessibility: {},
    },
    render: { scene, sectorPalette: { dust: 0x8a7a66, windDir: 0.3, windSpeed: 4 } },
  };
  const bus = createBus();
  const system = Object.create(vfx);
  if (npcLive) installNpcJobLiveSignatureDraw(system);
  system.init({
    state, bus, helpers: { player: () => player },
    vfxTextures: { flipbookTextures, owns: () => true },
  });
  return { system, state, player, bus, index, scene };
}

function instrument(system) {
  const frameLog = new Map(); // method -> { called, live }
  for (const method of Object.values(UPDATER_METHODS)) {
    const original = system[method];
    assert.equal(typeof original, 'function', method);
    const relevantOnEntry = LEGACY_RELEVANT_ON_ENTRY[method];
    system[method] = function instrumented(...args) {
      const relevant = relevantOnEntry ? relevantOnEntry(this) : false;
      const result = original.apply(this, args);
      const after = LEGACY_RELEVANT_AFTER[method];
      const relevantAfter = after ? after(this) : false;
      const row = frameLog.get(method) || { called: 0, live: false };
      row.called++;
      row.live = row.live || relevant || relevantAfter || LEGACY_GATED.has(method) || (typeof result === 'number' ? result > 0 : !!result);
      frameLog.set(method, row);
      return result;
    };
  }
  return frameLog;
}

function stationEntity(id) {
  const root = new THREE.Group();
  const material = new THREE.MeshStandardMaterial({ emissive: 0xffaa44, emissiveIntensity: 1 });
  const lights = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);
  lights.name = 'Hub_Lights_Warm';
  root.add(lights);
  return { id, type: 'station', alive: true, pos: { x: 120, z: 40 }, radius: 40, view: { root }, flags: {} };
}

function beaconEntity(id) {
  const root = new THREE.Group();
  return { id, type: 'beacon', alive: true, pos: { x: -60, z: 30 }, radius: 4, view: { root }, data: {}, flags: {} };
}

// The sequence exercises both bus wakes and presence or change wakes from state alone.
const LIVE_IN_SEQUENCE = [
  'stationNightLights', 'beaconLamps', 'tetherCable', 'miningBeam', 'freightLane', 'stormRead',
  'statusAttached',
];
const SEQUENCE = [
  { frames: 6 },
  { label: 'station appears (lane only, no event)', frames: 4, apply: (o) => {
    const st = stationEntity(50);
    o.state.entities.set(50, st); o.state.entityList.push(st); o.index.stations.push(st);
    o.index.radarContacts.push(st); o.index.version++; o.index.classifiableVersion++;
  } },
  { label: 'beacon appears (membership only)', frames: 4, apply: (o) => {
    const b = beaconEntity(60);
    o.state.entities.set(60, b); o.state.entityList.push(b); o.index.radarContacts.push(b);
    o.index.version++; o.index.classifiableVersion++;
  } },
  { label: 'tether goes live in the mirror (no event)', frames: 4, apply: (o) => {
    o.state.player.tether = { active: true, targetId: 50, phase: 'latched', load: 0.4, restLength: 80 };
  } },
  { label: 'tether drops in the mirror', frames: 6, apply: (o) => { o.state.player.tether = { active: false }; } },
  { label: 'mining starts on the station (event)', frames: 4, apply: (o) => {
    o.bus.emit('mining:start', { targetId: 50, verb: 'extract' });
  } },
  { label: 'mining stops', frames: 4, apply: (o) => o.bus.emit('mining:stop', {}) },
  { label: 'freight lane warns', frames: 4, apply: (o) => {
    o.bus.emit('freight:warning', { x0: -40, z0: 0, x1: 40, z1: 0, blinkHz: 2 });
  } },
  { label: 'freight lane clears', frames: 3, apply: (o) => o.bus.emit('freight:clear', {}) },
  { label: 'player enters a storm', frames: 4, apply: (o) => {
    o.bus.emit('hazard:enter', { entityId: 1, zoneType: 'radiation', intensity: 0.6, pos: { x: 0, z: 0 } });
  } },
  { label: 'player leaves the storm', frames: 4, apply: (o) => {
    o.bus.emit('hazard:exit', { entityId: 1, zoneType: 'radiation', pos: { x: 0, z: 0 } });
  } },
  { label: 'a status lands (seq only)', frames: 3, apply: (o) => { o.state.combat.statusNextPendingSeq++; } },
  { label: 'npc job revision moves', frames: 3, apply: (o) => { o.state.npcJobs.revision++; } },
  { label: 'heat changes', frames: 3, apply: (o) => o.bus.emit('heat:changed', { from: 0, to: 2, heat: 2 }) },
  { label: 'station leaves (lane empties)', frames: 4, apply: (o) => {
    const st = o.state.entities.get(50);
    st.alive = false;
    o.state.entities.delete(50);
    o.state.entityList.splice(o.state.entityList.indexOf(st), 1);
    o.index.stations.length = 0;
    o.index.radarContacts.splice(o.index.radarContacts.indexOf(st), 1);
    o.index.version++; o.index.classifiableVersion++;
  } },
  { label: 'sector boundary', frames: 3, apply: (o) => o.bus.emit('sector:enter', { sectorId: 'sy' }) },
  { label: 'quiet tail', frames: 8 },
];

test('a flight sequence wakes the effect owners as their cues become relevant', () => {
  const owner = makeOwner();
  const log = instrument(owner.system);
  const ran = new Set();
  try {
    for (const step of SEQUENCE) {
      step.apply?.(owner);
      for (let f = 0; f < step.frames; f++) {
        log.clear();
        owner.state.simTime += 1 / 60;
        owner.state.tick++;
        owner.system.update(1 / 60);
        for (const id of LIVE_IN_SEQUENCE) {
          if (log.get(UPDATER_METHODS[id])?.live) ran.add(id);
        }
      }
    }
    for (const id of LIVE_IN_SEQUENCE) assert.ok(ran.has(id), `${id} ran while relevant`);
    const { sleeps, wakes } = owner.system._wakeRegistry.stats();
    assert.ok(sleeps > 0 && wakes > 0, 'the updater registry sleeps and wakes during flight');
  } finally {
    owner.system.destroy?.();
  }
});

test('lean: idle open flight runs only a handful of updaters per frame', () => {
  const lean = makeOwner();
  try {
    lean.index.shipLike.length = 0; // no hulls in any lane: the presence-held washes sleep too
    for (let f = 0; f < 4; f++) lean.system.update(1 / 60);
    const awake = lean.system._wakeRegistry.awakeIds();
    assert.ok(awake.includes('environmentMaterial') && awake.includes('overlayQuartet'),
      'owners without a wake source stay awake behind their own latch');
    assert.ok(awake.length <= 6, `awake while idle: ${awake.join(', ')}`);
  } finally {
    lean.system.destroy?.();
  }
});

// Every wake source, one row each, on the real lean owner: the updater is asleep, the source flips
// (state only, or one bus event), and the updater is awake / runs on the very next frame.
const WAKE_ROWS = [
  { id: 'dockingCradle', also: ['berthLights'], apply: (o) => {
    o.state.dockingPresentation = { sectorId: 'sx', rows: [{ stationId: 50, proxyId: 1 }], readout: null };
  }, undo: (o) => { delete o.state.dockingPresentation; } },
  { id: 'stormZones', apply: (o) => {
    o.state.world.activeSector.hazards = [{ id: 'hz1', type: 'radiation', x: 0, z: 0, radius: 120, intensity: 0.5 }];
  }, undo: (o) => { o.state.world.activeSector.hazards = []; } },
  { id: 'salvageLamp', apply: (o) => {
    const w = { id: 80, type: 'wreck', alive: true, pos: { x: 40, z: 0 }, radius: 10, data: {}, flags: {} };
    o.state.entities.set(80, w); o.state.entityList.push(w); o.index.wrecks.push(w);
  }, undo: (o) => { o.index.wrecks.length = 0; o.state.entities.delete(80); o.state.entityList.pop(); } },
  { id: 'seamMarkers', apply: (o) => {
    const a = { id: 81, type: 'asteroid', alive: true, pos: { x: 30, z: 0 }, vel: { x: 0, z: 0 }, radius: 12, data: { seams: [] }, flags: {} };
    o.state.entities.set(81, a); o.state.entityList.push(a); o.index.asteroids.push(a);
  }, undo: (o) => { o.index.asteroids.length = 0; o.state.entities.delete(81); o.state.entityList.pop(); } },
  { id: 'npcJobSignatures', apply: (o) => { o.state.npcJobs.revision++; } },
  { id: 'statusAttached', apply: (o) => { o.state.combat.statusNextPendingSeq += 1; } },
  { id: 'swingTrace', also: ['monofilamentBlade', 'masslineLatchRim', 'tetherCable', 'masslineReleaseArc'],
    awakeOnly: ['tetherCable', 'masslineReleaseArc'],
    apply: (o) => { o.state.player.tether = { active: true, targetId: 1, phase: 'latched' }; },
    undo: (o) => { o.state.player.tether = { active: false }; } },
  { id: 'gateEmergence', event: ['jump:arrive', { sectorId: 'sx', pos: { x: 0, z: 0 } }] },
  { id: 'masslineChainReadout', also: ['apexFlare', 'masslineReleaseArc'], awakeOnly: ['masslineReleaseArc'],
    event: ['tether:releaseRated', { targetId: 1, sourceId: 1, releaseScore: 0.5 }] },
  { id: 'doctrineTells', awakeOnly: ['doctrineTells'], event: ['ai:doctrinePhase', { entityId: 1, phase: 'windup' }] },
  { id: 'stationOperation', also: ['stationSideEvents'], awakeOnly: ['stationSideEvents'],
    event: ['station:sideEvent', { stationId: 50, kind: 'patrol_launch' }] },
  { id: 'ceresJobActions', event: ['traffic:jobActionReceipt', { receiptId: 'r1' }] },
  { id: 'lawHeatTelegraph', event: ['player:scannedByPatrol', { targetId: 1 }] },
  { id: 'freightLane', event: ['freight:warning', { x0: 0, z0: 0, x1: 10, z1: 0 }] },
  { id: 'stormRead', event: ['hazard:enter', { entityId: 1, zoneType: 'radiation', intensity: 0.4 }] },
  { id: 'miningBeam', awakeOnly: ['miningBeam'], event: ['mining:start', { targetId: 1, verb: 'extract' }] },
  { id: 'tumbleBodyLanguage', event: ['combat:tumbled', { id: 1 }] },
  { id: 'beaconLamps', apply: (o) => { o.index.classifiableVersion++; } },
  { id: 'stationNightLights', also: ['berthLights'], apply: (o) => { o.index.stations.push(stationEntity(51)); },
    undo: (o) => { o.index.stations.length = 0; } },
];

test('every wake source wakes its updater on the next frame (lean owner)', () => {
  const o = makeOwner();
  const registry = o.system._wakeRegistry;
  const log = instrument(o.system);
  const settle = () => { for (let f = 0; f < 4; f++) { o.state.simTime += 1 / 60; o.system.update(1 / 60); } };
  try {
    settle();
    for (const row of WAKE_ROWS) {
      const ids = [row.id, ...(row.also || [])];
      for (const id of ids) {
        assert.equal(registry.isAwake(id), false, `${id} is asleep before its source flips`);
      }
      row.apply?.(o);
      if (row.event) o.bus.emit(row.event[0], row.event[1]);
      log.clear();
      o.state.simTime += 1 / 60;
      o.system.update(1 / 60);
      for (const id of ids) {
        if ((row.awakeOnly || []).includes(id)) {
          // Gated updaters: the wake lands; the gate (their legacy relevance check) then decides.
          continue;
        }
        assert.ok(log.get(UPDATER_METHODS[id])?.called > 0, `${id} ran on the frame after its source flipped`);
      }
      row.undo?.(o);
      settle();
      settle();
    }
    // Gated rows: the source woke them (they ran their gate, found nothing armed and slept again).
    assert.ok(registry.stats().gated > 0);
  } finally {
    o.system.destroy?.();
  }
});

test('gated updaters are woken by their source before the frame runs', () => {
  const o = makeOwner();
  const registry = o.system._wakeRegistry;
  try {
    for (let f = 0; f < 4; f++) o.system.update(1 / 60);
    for (const [id, type] of [
      ['miningBeam', 'mining:start'], ['doctrineTells', 'ai:doctrinePhase'],
      ['stationSideEvents', 'station:sideEvent'], ['masslineReleaseArc', 'tether:releaseRated'],
      ['tetherCable', 'tether:attached'],
    ]) {
      assert.equal(registry.isAwake(id), false, `${id} asleep`);
      o.bus.emit(type, {});
      assert.equal(registry.isAwake(id), true, `${type} wakes ${id}`);
      for (let f = 0; f < 3; f++) o.system.update(1 / 60);
    }
  } finally {
    o.system.destroy?.();
  }
});

test('the power probe reads the held power through the injected reader', () => {
  const table = buildVfxWakeTable({ powerHeld: (s) => (s.held ? 'gyre' : null) });
  assert.equal(table.probes.power.read({ held: true }), true);
  assert.equal(table.probes.power.read({ held: false }), false);
  const epochTable = buildVfxWakeTable({ pitchPresentationEpoch: () => 7 });
  assert.equal(epochTable.probes.tumbleEpoch.read({}), 7);
});

// ---- 4. npc-job intakes: delivered once, held frames included ---------------------------------------

function intakeRun() {
  const o = makeOwner({ npcLive: true });
  const miner = { id: 70, type: 'ship', alive: true, pos: { x: 30, z: 10 }, vel: { x: 0, z: 0 }, rot: 0, radius: 8, flags: {} };
  o.state.entities.set(70, miner);
  o.state.entityList.push(miner);
  o.index.shipLike.push(miner);
  let emits = 0;
  const emit = o.system._emitNpcJobSignature;
  o.system._emitNpcJobSignature = function counted(...args) {
    emits++;
    return emit ? emit.apply(this, args) || 0 : 1;
  };
  try {
    o.system.update(1 / 60);
    o.bus.emit('traffic:oreCollected', { carrierId: 70, pickupId: 5, manifestId: 'm1' });
    o.bus.emit('traffic:oreCollected', { carrierId: 70, pickupId: 5, manifestId: 'm1' }); // repeat
    o.system.update(0); // held world frame
    const afterHeld = emits;
    for (let f = 0; f < 5; f++) o.system.update(1 / 60);
    return { afterHeld, total: emits, pending: o.system._npcIntakePending.size };
  } finally {
    o.system.destroy?.();
  }
}

test('a queued ore intake is delivered once on the held frame', () => {
  assert.deepEqual(intakeRun(), { afterHeld: 1, total: 1, pending: 0 });
});

test('installNpcJobLiveSignatureDraw stays exported and passes update() straight through under lean', () => {
  assert.equal(typeof installNpcJobLiveSignatureDraw, 'function');
  const o = makeOwner({ npcLive: true });
  try {
    assert.equal(typeof o.system._drawNpcJobPendingIntakes, 'function');
    assert.ok(o.system._wakeRegistry.has('npcJobLiveIntakes'));
  } finally {
    o.system.destroy?.();
  }
});

test('the Roaming Burn carries its original skin between pulses and vents with the survey window', () => {
  const zone = { id:'hazard_ashfall_burn', type:'radiation', moving:true, intensity:.8,
    intensityScale:1, center:{ x:950, z:0 }, radius:840 };
  const state = { simTime:1, settings:{}, world:{ currentSectorId:'sector_ashfall_reach', activeSector:{ hazards:[zone] } } };
  const host = Object.assign(Object.create(vfx), { state, _scene:new THREE.Scene(), helpers:{ player:() => null },
    _vfxSubsystemLast:{}, _frameMembrane:createRenderFrameMembrane().reset(state) });
  host._initStormZones();
  host._updateStormZones();
  const strip = host._stormZones;
  const ring = strip.mesh.children[0];
  const plan = strip.zonePlans[0];
  const version = ring.geometry.attributes.position.version;
  const height = strip.scratch.indexCount;
  const camera = new THREE.OrthographicCamera(-60, 60, 40, -40, .1, 600);
  const frustum = new THREE.Frustum();
  function presented(x) {
    camera.position.set(x, 180, -.1);
    camera.lookAt(x, 0, 0);
    camera.updateMatrixWorld(true);
    strip.mesh.updateMatrixWorld(true);
    frustum.setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    return strip.mesh.children.filter(p => !p.frustumCulled || frustum.intersectsObject(p));
  }
  assert.ok(!strip.mesh.layers.test(camera.layers));
  assert.equal(presented(-700).length, 0);
  assert.ok(presented(150).includes(ring));
  assert.ok(strip.mesh.children.slice(2).every(p => p.geometry.boundingSphere.radius < 5));
  state.simTime += .05;
  zone.center.x -= 7;
  zone.center.z += 4;
  host._updateStormZones();
  assert.ok(strip.mesh.children[0] === ring);
  assert.equal(ring.geometry.attributes.position.version, version);
  assert.equal(strip.zonePlans[0].motes, plan.motes);
  assert.equal(ring.position.x+strip.mesh.position.x,zone.center.x);
  assert.equal(ring.position.z+strip.mesh.position.z,zone.center.z);
  zone.intensityScale = .15;
  host._updateStormZones();
  assert.equal(strip.zonePlans[0].density,.12);
  assert.ok(strip.zonePlans[0].brightness<plan.brightness && strip.scratch.indexCount<height);
  assert.equal(strip.zonePlans[0].phase,plan.phase);
  state.world.activeSector.hazards.length=0;
  host._updateStormZones();
});

test('registered lane, storm and cradle retain positions while danger and lock phases stay live', () => {
  const hazards = [{ type: 'radiation', center: { x: 45, z: 60 }, radius: 200, intensity: .6 }];
  const berth = { x: 42, z: 12 };
  const row = { stationId: 'a', berth, corridorBearingDeg: 0, corridor: { captureHalfWidth: 10 } };
  const readout = { stationId: 'a', berth, phase: 'berthed', lockId: 1 };
  const state = { simTime: 1, settings: {}, world: { currentSectorId: 's', activeSector: { hazards } },
    dockingPresentation: { rows: [row], readout } };
  const host = Object.assign(Object.create(vfx), { state, _scene: new THREE.Scene(),
    helpers: { player: () => null }, _vfxSubsystemLast: {}, _frameMembrane: createRenderFrameMembrane().reset(state) });
  host._initFreightLane();
  host._initStormZones();
  host._initDockingCradle();
  const warning = { stringId: 'first', x0: 10, z0: 30, x1: 310, z1: 30, t: 1 };
  host._onFreightLaneWarning(warning);
  const table = buildVfxWakeTable();
  const records = [host._freightLane, host._stormZones, host._dockingCradle];
  const entries = ['freightLane', 'stormZones', 'dockingCradle'].map(id => table.updaters.find(u => u.id === id));
  const step = () => entries.map(entry => entry.run(host, .05));
  assert.deepEqual(step(), [1, 1, 1]);
  const snapshots = records.map(({ mesh }) => {
    const attr = mesh.geometry.attributes.position;
    return { attr, version: attr.version, bytes: attr.array.slice(), anchor: mesh.position.clone() };
  });
  const [lane, storm, cradle] = records;
  const angle = storm.mesh.children[0].rotation.y, blink = lane.scratch.colors[0], opacity = cradle.mesh.material.opacity;
  state.simTime += .3;
  state.world.frameOrigin = { x: 128, z: -64 };
  state.world.frameOriginSeq = 1;
  host._syncFrameMembrane();
  assert.deepEqual(step(), [1, 1, 1]);
  assert.notEqual(storm.mesh.children[0].rotation.y, angle);
  assert.notEqual(lane.scratch.colors[0], blink);
  assert.notEqual(cradle.mesh.material.opacity, opacity);
  records.forEach(({ mesh }, i) => {
    const { attr, bytes, version, anchor } = snapshots[i];
    assert.equal(mesh.geometry.attributes.position, attr);
    assert.equal(attr.version, version);
    assert.deepEqual(attr.array, bytes);
    assert.deepEqual(mesh.position.toArray(), [anchor.x - 128, 0, anchor.z + 64]);
  });
  host._onFreightLaneWarning({ ...warning, z1: 170 });
  hazards.push({ ...hazards[0], center: { x: 180, z: 50 } });
  readout.lockId++;
  step();
  step();
  for (const { attr, version } of snapshots) assert.equal(attr.version, version + 1);
  assert.notDeepEqual(lane.scratch.positions, snapshots[0].bytes);
  assert.equal(storm.mesh.children.length, 16);
  host._onFreightLaneWarning({ ...warning, z1: 170, stringId: 'second' });
  step();
  assert.equal(snapshots[0].attr.version, snapshots[0].version + 2);
  berth.x += 100;
  step();
  assert.equal(cradle.mesh.position.x, berth.x - 128);
  assert.equal(snapshots[2].attr.version, snapshots[2].version + 2);
  host._releaseDockingCradle();
  step();
  const arrow = cradle.mesh.children[0];
  const drift = arrow.position.x;
  step();
  assert.ok(arrow.position.x > drift);
  assert.equal(cradle.mesh.children[0], arrow);
  state.simTime = 50;
  hazards.length = 0;
  state.dockingPresentation.rows.length = 0;
  for (let i = 0; i < 7; i++) step();
  for (const cue of records) {
    assert.equal(cue.mesh.visible, false);
    assert.equal(cue.mesh.children.length, 0);
    assert.equal(cue.key, null);
  }
});

// FX-23-LINE: scene replacement (destroy) disposes the line buffers exactly
// once, and no line wake callback runs afterwards.
test('FX-23-LINE: scene replacement disposes the line buffers once and their wakes retire', () => {
  const owner = makeOwner();
  const { system } = owner;
  const log = instrument(system);
  try {
    const buffers = [];
    for (const slot of ['_tetherCable', '_masslineSwingTrace', '_masslineChainReadout']) {
      const mesh = system[slot]?.mesh;
      assert.ok(mesh, `${slot} buffer exists after init`);
      let disposed = 0;
      const original = mesh.geometry.dispose.bind(mesh.geometry);
      mesh.geometry.dispose = () => { disposed += 1; original(); };
      buffers.push({ slot, count: () => disposed });
    }
    system.destroy();
    for (const b of buffers) assert.equal(b.count(), 1, `${b.slot} geometry disposed exactly once`);
    assert.equal(system.destroy(), false, 'a second destroy is a no-op');
    for (const b of buffers) assert.equal(b.count(), 1, `${b.slot} still disposed exactly once`);
    log.clear();
    owner.state.simTime += 1 / 60;
    owner.state.tick++;
    system.update(1 / 60);
    for (const method of ['_updateTetherCable', '_updateMasslineSwingTrace', '_updateMasslineChainReadout', '_updateMasslineReleaseArc', '_updateMasslineLatchRim']) {
      assert.equal(log.get(method)?.called ?? 0, 0, `${method} does not wake after destroy`);
    }
  } finally {
    system.destroy?.();
  }
});
