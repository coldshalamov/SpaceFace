import { EVENT_LIGHT_GAIN } from '../src/render/vfxColorLightDirector.js';
import { DynamicLightPool } from '../src/render/dynamicLightPool.js';
import { bindNocturneScene } from '../src/render/nocturne/bridge.js';
// Station berth floodlights — the modelled Light_Berth_<n> masts light the apron.
//
// Named logical fixtures ramp independently and ease under event pressure.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'meshoptimizer';

import { STATION_BY_ID } from '../src/data/sectors.js';
import { makeCatalogStationSpawnSpec } from '../src/systems/catalogStationSpawnSpec.js';
import { pathPoints, stationSideEventDirector } from '../src/systems/stationSideEventDirector.js';
import { createInfrastructureMotionTracker } from '../src/render/infrastructureMotion.js';
import { yardLoaderFor } from '../src/render/machineVisuals.js';
import { createFloorMarksSystem, FLOOR_MARK_KIND, FLOOR_MARK_SCORCH_FILL } from '../src/render/floorMarks.js';
import { render } from '../src/render/renderer.js';
import { beginWorldFrame, resetWorldFrame } from '../src/render/worldFrame.js';
import {
  BERTH_FLOOD_MAX_LIVE,
  BERTH_SPLAT_INDICES_PER_QUAD,
  BERTH_SPLAT_VERTICES_PER_QUAD,
  StationBerthLightLayer,
  berthEvictionCandidate,
  berthFixtureKey,
  berthFixtureNumber,
  berthFloodEnvelope,
  berthFloodPreset,
  createBerthSplatGeometry,
  selectBerthFixtures,
  writeBerthSplatGeometry,
} from '../src/render/stationBerthLights.js';
import { presetFor } from '../src/render/vfxColorLightDirector.js';
import { createRenderFrameMembrane } from '../src/render/frameCoordinates.js';
import { vfx } from '../src/render/vfx.js';

import { createBus } from '../src/core/eventBus.js';
import { SIDE_EVENTS } from '../src/data/stationSideEvents.js';
import { StationNightLightLayer } from '../src/render/vfx/stationNightLights.js';
import { createStationBayTraffic } from '../src/render/stationBayTraffic.js';

const RELEASE_GLB = new URL(
  '../assets/ships/release/render-packages/helios-trade-hub/render.glb', import.meta.url);

function readReleaseGlbNodeNames() {
  const buf = readFileSync(RELEASE_GLB);
  const jsonLen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  return new Set((json.nodes || []).map((n) => n.name));
}

function fixture(key, x, z) {
  return { key, stationId: 'st_helios', berth: 1, x, z };
}

test('the release Helios GLB publishes the Light_Berth and Beacon_Lane fixture nodes', () => {
  const names = readReleaseGlbNodeNames();
  for (let n = 1; n <= 4; n += 1) {
    assert.ok([...names].some((x) => x.startsWith(`LOD0_Light_Berth_${n}_`)),
      `Light_Berth_${n} missing from the release GLB — a dark berth, not a silent pass`);
    assert.ok([...names].some((x) => x.startsWith(`LOD0_Beacon_Lane_${n}_`)),
      `Beacon_Lane_${n} missing from the release GLB`);
  }
});

test('Helios lights the four actual fused lens locations, including after a frame shift', async () => {
  const bytes = readFileSync(RELEASE_GLB);
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  // Keep the shipped GLB hierarchy and meshopt data, skip GPU transcoding.
  loader.register(() => ({ name: 'KHR_texture_basisu', loadTexture: () => Promise.resolve(new THREE.Texture()) }));
  const { scene: root } = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  const station = { id: 'station_helios', type: 'station', view: { root } };
  const layer = new StationBerthLightLayer();
  layer.census([station], 0);
  const night = new StationNightLightLayer();
  night.update([station], {});
  const levels = night.slots.get(station).levels;
  assert.ok(levels && new Set(levels).size >= 3);
  assert.ok(levels.every(level => level > 0 && level < 0.8));
  const tracker = createInfrastructureMotionTracker(), bus = createBus();
  tracker.bindEvents(bus);
  const work = { ...SIDE_EVENTS.hauler_dock, kind: 'hauler_dock', bearing: -Math.PI / 4 };
  tracker.updateStationMotion(station, root, 0, 0);
  stationSideEventDirector._emitSeam.call({ bus }, work, station, pathPoints(station, work), []);
  tracker.updateStationMotion(station, root, work.durationS / 2, 1 / 60);
  night.update([station], {});
  assert.equal(levels[0], 1);
  assert.ok(levels.slice(1).every(level => level < 0.8));
  tracker.unbindEvents();
  night.update([], {});
  assert.equal(night.slots.size, 0);
  night.update([station], {});
  assert.ok(night.slots.get(station).levels.every(level => level < 0.8));
  const seats = layer.readFixtures();
  assert.equal(seats.length, 4);
  assert.equal(new Set(seats.map(f => Math.sign(f.x) + ',' + Math.sign(f.z))).size, 4);
  assert.ok(seats.every(f => Math.hypot(f.x, f.z) > 20 && f.y > 17 && f.y < 20));
  const berth = seats[1];
  const dock = { phase:'capture', stationId:station.id, berth };
  layer.currentFixtures();
  layer.guideApproach(dock, seats[0], seats[0], .2);
  assert.equal(layer.approachFor(station)[berth.berth-1], .5);
  root.position.x += 90;
  const shifted = layer.currentFixtures();
  assert.ok(shifted.every((f, i) => Math.abs(f.x - seats[i].x - 90) < 1e-5));
  layer.guideApproach(dock, seats[0], shifted[0], .2);
  night.update([station], {}, layer);
  const live = night.slots.get(station).levels;
  assert.equal(live[berth.berth-1], 1, 'the assigned lens stays bright through a world shift');
  assert.ok(live[seats[0].berth-1] < .8, 'the lens closest to the pilot stays idle');
  layer.guideApproach(null, seats[0], shifted[0], .4);
  night.update([station], {}, layer);
  assert.ok(live.every(level => level < .8));
  night.dispose();
  layer.dispose();
});

test('the berthFlood preset carries the authored row and sits below combat cues', () => {
  const preset = berthFloodPreset();
  assert.ok(preset, 'presetFor(berth, flood) must resolve');
  assert.deepEqual({ ...preset }, {
    color: '#ffc890', peak: 3.2, decay: 0, distance: 140, priority: 0.5,
  });
  for (const [kind, severity] of [['explosion', 'capital'], ['impact', null], ['collision', null], ['law', null]]) {
    const row = presetFor(kind, severity);
    assert.ok(row.priority > preset.priority, `${kind} (${row.priority}) must outrank berth light (0.5)`);
  }
});

test('node names bind one fixture per berth, floodlamp lens first', () => {
  assert.equal(berthFixtureNumber('LOD0_Light_Berth_3_Beacon_Amber_floodlamp'), 3);
  assert.equal(berthFixtureNumber('LOD1_Light_Berth_4_Hull_graphite'), 4);
  assert.equal(berthFixtureNumber('LOD0_Beacon_Lane_2_HOOK_NAV_STARBOARD_lens'), 0);
  assert.equal(berthFixtureNumber('SOCKET_Dock_Approach'), 0);
  assert.equal(berthFixtureKey('st_helios', 2), 'berth-flood:st_helios:2');
});

test('selection is nearest-first, capped at four live, and ranged', () => {
  const fixtures = [
    fixture('far', 500, 0), fixture('in-range-far', 590, 0), fixture('near', 10, 0),
    fixture('mid', 100, 0), fixture('nearer', 3, 4), fixture('out-of-range', 900, 0),
    fixture('also-near', 20, 0),
  ];
  const picked = selectBerthFixtures(fixtures, 0, 0);
  assert.equal(picked.length, BERTH_FLOOD_MAX_LIVE, 'at most four live berth lights');
  assert.deepEqual(picked.map((f) => f.key), ['nearer', 'near', 'also-near', 'mid']);
  assert.ok(!picked.some((f) => f.key === 'out-of-range'), 'nothing lights from beyond range');
  assert.deepEqual(selectBerthFixtures([], 0, 0), []);
  assert.deepEqual(selectBerthFixtures(fixtures, NaN, 0), []);
});

test('the envelope ramps in over 0.4 s and out over 0.25 s, steady in between', () => {
  assert.equal(berthFloodEnvelope(0, true, 0.2), 0.5);
  assert.equal(berthFloodEnvelope(0.5, true, 0.2), 1);
  assert.equal(berthFloodEnvelope(1, true, 5), 1, 'steady light holds at peak');
  assert.equal(berthFloodEnvelope(1, false, 0.125), 0.5);
  assert.equal(berthFloodEnvelope(0.5, false, 0.2), 0);
  assert.equal(berthFloodEnvelope(0.4, true, 0), 0.4, 'zero dt holds the level');
});

test('combat priority evicts the farthest berth light; lesser cues do not', () => {
  const live = [fixture('near', 10, 0), fixture('mid', 100, 0), fixture('far', 400, 0)];
  assert.equal(berthEvictionCandidate(live, 0.9), 'far', 'an explosion-tier cue evicts the farthest berth light');
  assert.equal(berthEvictionCandidate(live, 0.8), 'far');
  assert.equal(berthEvictionCandidate(live, 0.5), null, 'a cue at the berth row itself does not evict');
  assert.equal(berthEvictionCandidate(live, 0.3), null);
  assert.equal(berthEvictionCandidate([], 0.9), null);
});

// A fake station view root shaped like the released GLB hierarchy: mast parts share the
// Light_Berth_<n> prefix, the floodlamp lens is the lamp head the census must keep.
function fakeStation(stationId, berthPositions) {
  const nodes = [];
  for (const [berth, pos] of Object.entries(berthPositions)) {
    for (const suffix of ['Hull_graphite', 'Mechanical', 'Beacon_Amber_floodlamp']) {
      nodes.push({
        name: `LOD0_Light_Berth_${berth}_${suffix}`,
        isMesh: true,
        getWorldPosition(v) { v.set(pos.x, pos.y, pos.z); return v; },
      });
    }
    nodes.push({ name: `LOD0_Beacon_Lane_${berth}_HOOK_NAV_STARBOARD_lens`, isMesh: true });
  }
  const root = { traverse(cb) { for (const n of nodes) cb(n); } };
  return {
    id: `entity_${stationId}`,
    type: 'station',
    alive: true,
    data: { stationId },
    view: { root },
  };
}

test('the census binds floodlamp lenses per berth and reports frame-local reads', () => {
  const layer = new StationBerthLightLayer();
  const station = fakeStation('st_helios', {
    1: { x: 40, y: 18, z: -30 }, 2: { x: -50, y: 18, z: 20 }, 3: { x: 10, y: 18, z: 80 },
  });
  const plain = {
    id: 'entity_plain', type: 'station', alive: true, data: { stationId: 'st_plain' },
    view: { root: { traverse(cb) { cb({ name: 'Hull', isMesh: true }); } } },
  };
  layer.census([station, plain], 10);
  const reads = layer.readFixtures([]);
  assert.equal(reads.length, 3, 'one fixture read per berth, not per mast part');
  assert.deepEqual(reads.map((r) => r.berth).sort(), [1, 2, 3]);
  const berth1 = reads.find((r) => r.berth === 1);
  assert.equal(berth1.key, 'berth-flood:st_helios:1');
  assert.deepEqual([berth1.x, berth1.y, berth1.z], [40, 18, -30]);
  // Second census inside the cadence holds the same nodes; after it, a fresh traverse.
  layer.census([station, plain], 10.2);
  assert.equal(layer.readFixtures([]).length, 3);
  layer.census([station, plain], 11.5);
  assert.equal(layer.readFixtures([]).length, 3);
  // Station gone from the sector: fixtures leave with it.
  layer.census([plain], 12);
  assert.deepEqual(layer.readFixtures([]), []);
});

test('berth placements ignore plain roots and follow rebases and authored replacements', () => {
  const layer = new StationBerthLightLayer();
  const plain = new THREE.Group(), root = new THREE.Group();
  const lamp = new THREE.Mesh();
  lamp.name = 'LOD0_Light_Berth_1_Beacon_Amber_floodlamp';
  lamp.position.set(1, 2, 3);
  root.add(lamp);
  const stations = [plain, root].map((group, id) => {
    group.userData.authoredParts = [];
    group.userData.authoredAssetState = 'authored';
    return { id, type: 'station', view: { root: group } };
  });
  plain.updateWorldMatrix = () => assert.fail('no berth placement work on a bare hull');
  layer.census(stations, 0);
  const first = layer.currentFixtures()[0];
  assert.equal(first.x, 1);
  layer.census(stations, .01);
  assert.ok(layer.currentFixtures()[0] === first);
  root.position.x = 80;
  assert.equal(layer.currentFixtures()[0].x, 81);
  root.remove(lamp);
  root.userData.authoredParts = [];
  layer.census(stations, .01);
  assert.equal(layer.currentFixtures().length, 0);
  layer.dispose();
});

test('the deck splat pool gives every lit fixture a complete mask and uniform tint', () => {
  const out = createBerthSplatGeometry();
  writeBerthSplatGeometry(out, [
    { x: 100, z: 50, level: 1 }, { x: -40, z: 20, level: 0.5 }, { x: 0, z: 0, level: 0 },
  ], { gain: 1 });
  assert.equal(out.indexCount, 2 * BERTH_SPLAT_INDICES_PER_QUAD, 'level-0 fixtures lay no pool');
  const c = out.colors;
  assert.ok(c[0] > 0.7 && c[0] > c[1] && c[1] > c[2], 'the peak retains the warm berth tint');
  for (let i = 1; i < BERTH_SPLAT_VERTICES_PER_QUAD; i++) {
    assert.deepEqual(c.slice(i * 3, i * 3 + 3), c.slice(0, 3), 'no planar wedge in the tint');
  }
  for (const offset of [0, 8]) {
    assert.deepEqual([...out.uvs.slice(offset, offset + 8)], [0, 0, 1, 0, 1, 1, 0, 1]);
  }
  const p = out.positions;
  assert.deepEqual([(p[0] + p[6]) / 2, (p[2] + p[8]) / 2], [100, 50], 'the pool centres under the mast');
  const silent = createBerthSplatGeometry();
  writeBerthSplatGeometry(silent, [{ x: 0, z: 0, level: 1 }], { gain: 0 });
  assert.equal(silent.indexCount, 0, 'accessibility gain zero lays no pools');
});

function berthLightHost(station) {
  const host = Object.create(vfx);
  host._frameMembrane = null;
  host._scene = new THREE.Scene();
  bindNocturneScene(host._scene, new DynamicLightPool(host._scene));
  const player = { id: 'p1', type: 'ship', alive: true, pos: { x: 0, z: 0 } };
  const entities = new Map([['p1', player], [station.id, station]]);
  host.state = {
    playerId: 'p1', entities, entityList: [station, player],
    settings: { video: {}, accessibility: {} }, render: {},
  };
  return { host, player };
}

// Through the real pooled-light owner with the release GLB's fixture node names.
test('the live owner lights the nearest berths through the pooled claim and retires them far away', () => {
  const station = fakeStation('station_helios', {
    1: { x: 40, y: 18, z: -30 }, 2: { x: -50, y: 18, z: 20 },
    3: { x: 10, y: 18, z: 80 }, 4: { x: 0, y: 18, z: -120 },
  });
  const { host, player } = berthLightHost(station);

  assert.equal(host._syncStationBerthLights(100, 1), true);
  const { geometry, material } = host._berthSplat.mesh;
  const mask = material.map;
  assert.ok(material.transparent && material.blending === THREE.AdditiveBlending);
  assert.equal(geometry.attributes.uv.array, host._berthSplat.scratch.uvs);
  const { data, width } = mask.image;
  const alpha = (x, y) => data[4 * (y * width + x) + 3];
  const mid = width / 2;
  assert.equal(alpha(mid, mid), 255, 'the lamp keeps its peak');
  assert.equal(alpha(0, mid), 0, 'no hard edge at the sides');
  assert.equal(alpha(0, 0), 0, 'no light in the square corners');
  const midway = alpha(mid + 15, mid);
  assert.ok(midway > 0 && midway < 255);
  assert.ok(Math.abs(midway - alpha(mid + 11, mid + 10)) <= 2, 'same radius along the axis and diagonal');
  for (let t = 100.1; t <= 100.41; t += 0.1) host._syncStationBerthLights(t, 1); // past the 0.4 s ramp-in
  assert.equal(host._berthSplat.mesh.material.map, mask, 'all fixtures and frames share one mask');
  const held = [...host._fixtureLights.values()];
  assert.equal(held.length, 4, 'four nearest berths hold pooled lights');
  for (const slot of held) {
    assert.equal(slot.distance, 140);
    assert.equal('#' + slot.color.getHexString(), '#ffc890');
    const gain = Number(slot.name.at(-1)) % 2 ? 0.84 : 0.48;
    assert.ok(Math.abs(slot.intensity / EVENT_LIGHT_GAIN - 3.2 * gain) < 1e-9, 'the fixed key and fill settle after ramp-in');
    assert.equal(slot._nocturneSource.importance - 1, 0.5);
  }
  const berth1 = held.find((s) => s.name === 'berth-flood:station_helios:1');
  assert.deepEqual([berth1.position.x, berth1.position.z], [40, -30]);
  assert.equal(host._berthSplat.scratch.indexCount, 0, 'no deck under the approach lights');
  assert.equal(host.state.render.stationApron, null, 'civil docks get no apron wear');

  // Fly away: fixtures leave range, envelopes ramp out, slots retire.
  player.pos.x = 5000;
  host._syncStationBerthLights(100.6, 1);
  host._syncStationBerthLights(100.7, 1);
  host._syncStationBerthLights(100.8, 1);
  assert.equal(held.some(lamp => lamp._nocturneSource.registered), false,
    'berth lights retire once out of range');
  assert.equal(host._berthSplat.mesh.visible, false);
  let released = false;
  mask.addEventListener('dispose', () => { released = true; });
  material.dispose();
  assert.ok(released, 'the mask retires with the shared splat material');
  geometry.dispose();
});

test('the pier opens its existing flood for capture and eases it back after departure', () => {
  const station = fakeStation('station_helios', {
    1: { x: 5, y: 18, z: 0 }, 2: { x: -40, y: 18, z: 20 },
  });
  const { host } = berthLightHost(station);
  for (let i = 0; i < 6; ++i) host._syncStationBerthLights(1 + i*.1, 1);
  const lamp = host._fixtureLights.get('berth-flood:station_helios:2');
  const idle = lamp.intensity;
  const readout = { stationId:'station_helios', phase:'corridor', berth:{x:-55, z:23} };
  host.state.world = { currentSectorId:'sector_helios_prime' };
  host.state.dockingPresentation = { readout, sectorId:host.state.world.currentSectorId,
    rows:[{ stationId:readout.stationId, entityId:station.id }] };
  for (let i = 0; i < 4; ++i) host._syncStationBerthLights(2 + i*.1, 1);
  const lane = lamp.intensity;
  readout.phase = 'capture';
  for (let i = 0; i < 4; ++i) host._syncStationBerthLights(3 + i*.1, 1);
  assert.ok(lamp.intensity > lane && lane > idle);
  assert.equal(lamp.intensity, EVENT_LIGHT_GAIN * berthFloodPreset().peak);
  host.state.dockingCorridor = readout;
  host.state.dockingPresentation = null;
  for (let i = 0; i < 6; ++i) host._syncStationBerthLights(4 + i*.1, 1);
  assert.equal(lamp.intensity, idle);
  assert.equal(host._fixtureLights.size, 2);
});

test('berth fixtures ease to 0.44 under event pressure and recover without eviction', () => {
  const station = fakeStation('st_pressure', { 1: { x: 10, y: 12, z: 10 } });
  const { host } = berthLightHost(station);
  for (let i = 0; i < 6; i++) assert.ok(host._flashLight({x: i, z: 0}, 0xffffff, 3, 8, 90, 0.9));
  for (let step = 0; step < 6; step++) host._syncStationBerthLights(1 + step * 0.10, 1);
  const key = 'berth-flood:st_pressure:1';
  const lamp = host._fixtureLights.get(key);
  assert.equal(host.activeEffectLights(), 6);
  assert.equal(host._berthEnvelopes.get(key), 0.44);
  const dim = lamp.intensity;
  host._decayEventLights(2);
  host._syncStationBerthLights(1.6, 1);
  assert.ok(lamp.intensity > dim && lamp.intensity < dim / 0.44);
});

function mountCatalogApron(stationId) {
  const stationRow = STATION_BY_ID.get(stationId);
  const station = makeCatalogStationSpawnSpec(stationRow, { id: 'test-sector' },
    { x: 0, z: 0 }, { x: 100, z: 0 });
  station.id = stationId;
  const root = new THREE.Group();
  const deck = new THREE.Mesh(new THREE.BoxGeometry(150, 2, 150), new THREE.MeshBasicMaterial());
  root.add(deck);
  station.view = { root };
  return { station, deck };
}

test('a Ceres cargo call drives one retained elbow through its dwell, release and remount', () => {
  const { station } = mountCatalogApron('station_ceres');
  const root = station.view.root;
  const { host } = berthLightHost(station);
  host._syncStationBerthLights(10, 1);
  const loader = yardLoaderFor(root);
  assert.ok(loader?.elbow.parent === loader.shoulder);
  const rest = loader.elbow.rotation.y;
  const tip = () => loader.elbow.localToWorld(new THREE.Vector3(4.16, -0.96, 0));
  const home = tip();
  const tracker = createInfrastructureMotionTracker();
  const handlers = new Map();
  const bus = { on(name, handler) { handlers.set(name, handler); }, emit(name, payload) { handlers.get(name)?.(payload); } };
  tracker.bindEvents(bus);
  const step = (t, reducedMotion = false) => tracker.updateStationMotion(station, root, t, 0.016, { reducedMotion });
  step(10);
  stationSideEventDirector._emitSeam.call({ bus }, { kind: 'hauler_dock', durationS: 10, bearing: 0.25 }, station,
    { from: { x: 48, z: 20 }, to: { x: 12, z: 10 } }, []);
  step(13);
  const held = tip();
  const swing = loader.elbow.rotation.y - rest;
  assert.ok(held.distanceTo(home) > 3);
  step(16);
  assert.ok(tip().distanceTo(held) < 1e-6, 'both pins hold the cargo still');
  step(16, true);
  assert.ok(Math.abs(loader.elbow.rotation.y - rest - swing / 2) < 1e-6);
  step(20);
  assert.ok(tip().distanceTo(home) < 1e-6);
  host._berthLayer.census([], 21);
  assert.equal(yardLoaderFor(root), undefined);
  assert.equal(loader.shoulder.parent.parent, null);
  host._syncStationBerthLights(22, 1);
  const next = yardLoaderFor(root);
  assert.notEqual(next, loader);
  assert.equal(next.elbow.rotation.y, rest);
  assert.equal(next.elbow.geometry, loader.elbow.geometry);
  tracker.unbindEvents();
  host._berthLayer.dispose();
});

test('yard and outlaw docks light sodium masts and pools while the sim pose is held', (t) => {
  resetWorldFrame();
  t.after(resetWorldFrame);
  for (const stationId of ['station_ceres', 'station_sker']) {
    const { station, deck } = mountCatalogApron(stationId);
    const { host, player } = berthLightHost(station);
    for (let frame = 0; frame <= 6; frame++) {
      beginWorldFrame({ wallDt: 0.1, presentedS: 1 });
      host._updateBerthLights();
    }
    const slots = [...host._fixtureLights.values()];
    assert.equal(slots.length, 2);
    for (const slot of slots) {
      assert.equal('#' + slot.color.getHexString(), '#ff9a3c');
      assert.equal(slot.distance, 120);
      assert.equal(slot.intensity / EVENT_LIGHT_GAIN, 2.6 * (slot.name.endsWith(':1') ? 0.84 : 0.48));
      assert.equal(slot._nocturneSource.importance - 1, 0.5);
      assert.ok(slot.position.y > host.state.render.stationApron.y);
    }
    const { scratch } = host._berthSplat;
    assert.equal(scratch.indexCount, 2 * BERTH_SPLAT_INDICES_PER_QUAD);
    assert.ok(Math.abs(scratch.colors[1] / scratch.colors[0] - 0x9a / 255) < 1e-6);
    assert.ok(scratch.positions[1] > 1, 'the orange pool sits above the apron plate');
    player.pos.x = 5000;
    beginWorldFrame({ wallDt: 0.1, presentedS: 1 });
    host._updateBerthLights();
    const key = slots.find(slot => slot.name?.endsWith(':1'));
    assert.ok(Math.abs(key.intensity / EVENT_LIGHT_GAIN - 2.6 * 0.84 * 0.6) < 1e-8, 'sodium retains its key ratio during ramp-out');
    assert.equal(host.state.render.stationApron, null);
    host._berthLayer.dispose();
    deck.geometry.dispose();
    deck.material.dispose();
  }
});

test('the live apron mounts ten deterministic soot marks and six scrapes once in the floor ring', () => {
  const capture = () => {
    const { station, deck } = mountCatalogApron('station_ceres');
    const { host, player } = berthLightHost(station);
    const floor = createFloorMarksSystem(new THREE.Scene());
    const renderer = { state: host.state, _floorMarks: floor };
    host._syncStationBerthLights(1, 1);
    render._syncFloorMarks.call(renderer, 0);
    const { ring } = floor;
    assert.equal(ring.activeCount, 16);
    assert.equal(ring.kind.slice(0, 10).every((kind) => kind === FLOOR_MARK_KIND.scorch), true);
    assert.equal(ring.kind.slice(10, 16).every((kind) => kind === FLOOR_MARK_KIND.scrape), true);
    assert.ok(ring.sizeX.slice(0, 10).every((size) => size * FLOOR_MARK_SCORCH_FILL >= 6
      && size * FLOOR_MARK_SCORCH_FILL <= 14));
    host._syncStationBerthLights(2.2, 1);
    render._syncFloorMarks.call(renderer, 0);
    assert.equal(ring.serial, 16, 'another fixture census leaves the mounted marks alone');
    const layout = () => [ring.worldX, ring.worldZ, ring.sizeX, ring.angle, ring.shape]
      .map((values) => Array.from(values.slice(0, 16)));
    const firstVisit = layout();
    player.pos.x = 5000;
    host._syncStationBerthLights(2.3, 1);
    render._syncFloorMarks.call(renderer, 0);
    assert.equal(ring.activeCount, 0, 'the apron ring clears when the player leaves');
    player.pos.x = 0;
    host._syncStationBerthLights(2.4, 1);
    render._syncFloorMarks.call(renderer, 0);
    assert.deepEqual(layout(), firstVisit, 'returning to the yard restores the same layout and shapes');
    floor.dispose();
    host._berthLayer.dispose();
    deck.geometry.dispose();
    deck.material.dispose();
    return firstVisit;
  };
  assert.deepEqual(capture(), capture());
});

test('retained mast pools ride the shifted station root through gain changes and retire with it', () => {
  const { station, deck } = mountCatalogApron('station_ceres');
  const { host } = berthLightHost(station);
  const world = host.state.world = {};
  host._frameMembrane = createRenderFrameMembrane().reset(host.state);
  host._syncStationBerthLights(1, 1);
  host._syncStationBerthLights(1.1, 1);
  const { mesh } = host._berthSplat;
  const { position, color } = mesh.geometry.attributes;
  const bytes = position.array.slice(), version = position.version, start = mesh.position.clone();
  const tint = color.array.slice(), tintVersion = color.version;
  host._syncStationBerthLights(1.1, 1);
  assert.equal(color.version, tintVersion, 'unchanged lamp levels leave the GPU tint alone');
  assert.equal(mesh.geometry.drawRange.count, 2 * BERTH_SPLAT_INDICES_PER_QUAD);
  world.frameOrigin = { x: 512, z: -256 };
  world.frameOriginSeq = 1;
  station.view.root.position.set(-512, 0, 256);
  host._syncFrameMembrane();
  host._syncStationBerthLights(1.2, .8);
  assert.ok(mesh.position.distanceTo(start.add(station.view.root.position)) < 1e-7, JSON.stringify([start, mesh.position, host._berthSplat.key]));
  assert.equal(position.version, version);
  assert.deepEqual(position.array, bytes);
  assert.notDeepEqual(color.array, tint);
  host.state.entityList = [];
  host._syncStationBerthLights(2.5, 1);
  assert.equal(mesh.visible, false);
  assert.equal(host._berthSplat.tint, null);
  host._berthLayer.dispose();
  deck.geometry.dispose();
  deck.material.dispose();
});

test('FX-46 Helios uses numbered berth order regardless of lens traversal order',()=>{
  const fixtures=[4,2,3,1].map(berth=>({stationId:'station_helios',berth,x:10,z:0}));
  const selected=selectBerthFixtures(fixtures,0,0);
  assert.deepEqual(selected.map(f=>f.berth),[1,2,3,4]);
  assert.deepEqual(selected.map(f=>berthFloodEnvelope(0,true,1,.7,f.berth)).map(x=>Math.round(x*10)),[10,5,0,0]);
});

test('apron traffic holds the actual approach during pause and sleeps away', () => {
  const source = new THREE.MeshStandardMaterial({ emissive: 0x66aaff, emissiveIntensity: 6 });
  source.name = 'Material_Thruster';
  const traffic = createStationBayTraffic({}, () => new THREE.Mesh(undefined, source), () => {});
  const clock = { elapsedS: 0, running: true, updatedAt: 0 };
  const [craft] = traffic.roots;
  traffic.update(clock, 13000);
  assert.ok(craft.visible);
  const arrival = craft.position.clone();
  const drive = craft.children[0].material;
  const braking = drive.emissiveIntensity;
  assert.ok(braking > 0 && braking <= 1.2);
  assert.equal(source.emissiveIntensity, 6);
  traffic.update({ elapsedS: 13, running: false }, 90000);
  assert.ok(craft.position.equals(arrival));
  traffic.update({ elapsedS: 13, running: true, updatedAt: 90000 }, 90016);
  assert.ok(craft.position.distanceTo(arrival) < 0.2);
  traffic.update(clock, 26000);
  assert.ok(drive.emissiveIntensity < braking);
  const last = craft.position.clone();
  traffic.update(clock, 55000);
  assert.equal(craft.visible, false);
  assert.ok(craft.position.equals(last));
});

test('an occupied berth keeps its lights across an origin shift and none remain after scene replacement', () => {
  const berthOne = { x: 5, y: 18, z: 0 };
  const berthTwo = { x: -40, y: 18, z: 20 };
  const station = fakeStation('station_helios', { 1: berthOne, 2: berthTwo });
  const { host } = berthLightHost(station);
  const world = host.state.world = {};
  host._frameMembrane = createRenderFrameMembrane().reset(host.state);
  const readout = { stationId: 'station_helios', phase: 'capture', berth: { x: -55, z: 23 } };
  host.state.dockingPresentation = { readout, sectorId: 'sector_helios_prime',
    rows: [{ stationId: readout.stationId, entityId: station.id }] };
  for (let i = 0; i < 6; ++i) host._syncStationBerthLights(1 + i * .1, 1);
  const lampKey = 'berth-flood:station_helios:2';
  const lamp = host._fixtureLights.get(lampKey);
  assert.ok(lamp, 'the occupied berth holds a pooled lamp');
  assert.ok(lamp.intensity > 0, 'the occupied berth lamp is lit');

  // Origin shift: the frame origin moves and the station root rides with it, so the
  // occupied berth's lamp must stay held (same pooled slot, still lit) afterwards.
  world.frameOrigin = { x: 512, z: -256 };
  world.frameOriginSeq = 1;
  berthOne.x -= 512; berthOne.z += 256;
  berthTwo.x -= 512; berthTwo.z += 256;
  if (station.view.root.position) station.view.root.position.set(-512, 0, 256);
  host._syncFrameMembrane();
  for (let i = 0; i < 3; ++i) host._syncStationBerthLights(1.6 + i * .1, 1);
  assert.equal(host._fixtureLights.get(lampKey), lamp, 'the same pooled lamp survives the origin shift');
  assert.ok(lamp.intensity > 0, 'the occupied berth stays lit across the origin shift');

  // Scene replacement: a fresh scene with no station in it retires every berth light.
  host._scene = new THREE.Scene();
  bindNocturneScene(host._scene, new DynamicLightPool(host._scene));
  host.state.entityList = [host.state.entities.get('p1')];
  host.state.dockingPresentation = null;
  host._syncStationBerthLights(2, 1);
  host._syncStationBerthLights(2.1, 1);
  assert.equal(host._syncStationBerthLights(2.2, 1), false);
  assert.equal(host._fixtureLights.size, 0, 'no berth lights remain after scene replacement');
  assert.equal(lamp._nocturneSource.registered, false, 'the retired lamp leaves the new scene pool');
  assert.equal(host._berthSplat.mesh.visible, false, 'the splat hides on the replaced scene');
  host._berthLayer?.dispose();
});
