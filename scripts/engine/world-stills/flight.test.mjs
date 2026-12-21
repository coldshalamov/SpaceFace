import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';
import { core } from '../../../src/core/coreSystem.js';
import { createBus } from '../../../src/core/eventBus.js';
import { createGameState } from '../../../src/core/gameState.js';
import { ensureLoadSession } from '../../../src/core/loadSession.js';
import { worldRasterPlan } from '../../../src/core/videoSettingsDefaults.js';
import { STATION_BY_ID } from '../../../src/data/sectors.js';
import { FOUNDRY_ARENA_ID } from '../../../src/data/swarmArenaLayout.js';
import { createFoundrySet } from '../../../src/render/arenaSets/foundrySet.js';
import { createChaseCamera } from '../../../src/render/camera.js';
import { DynamicLightPool } from '../../../src/render/dynamicLightPool.js';
import { bindNocturneScene } from '../../../src/render/nocturne/bridge.js';
import { rendererFoundrySet } from '../../../src/render/rendererFoundrySet.js';
import { DEFAULT_ZOOM, SWARM_CHASE_ZOOM } from '../../../src/render/tabletopPolicy.js';
import { vfx } from '../../../src/render/vfx.js';
import { getWorldFrame, resetWorldFrame } from '../../../src/render/worldFrame.js';
import { heliosArrivalFraming } from '../../../src/runtime/adventureArrival.js';
import { makeCatalogStationSpawnSpec } from '../../../src/systems/catalogStationSpawnSpec.js';
import { world } from '../../../src/systems/world.js';
import { beginStillFrame, configureStillVideo, framePilot, presentStillFrame, recordFlightArrival, settleStillFlight } from './flight.mjs';

const dt = 1 / 60;
const viewport = { innerWidth: 1280, innerHeight: 720 };

for (const swarm of [true, false]) {
  const entry = swarm ? 'swarm:arenaEntered' : 'sector:enter';
  test(entry + ' reaches late presentation once and the held picture uses the flight chase', t => {
    t.after(resetWorldFrame);
    const state = createGameState(73311);
    const bus = createBus();
    const ctx = { state, bus, helpers: {} };
    core.init(ctx);
    const sector = Object.create(world);
    sector.init(ctx);
    state.mode = 'loading';
    const pilot = ctx.helpers.spawnEntity({ type: 'ship', radius: 8, pos: { x: 0, z: 0 }, isPlayer: true });
    state.playerId = pilot.id;
    if (swarm) Object.assign(state.run, {
      kind: 'survival', ruleset: 'swarm', phase: 'loadout', arenaId: FOUNDRY_ARENA_ID, wave: 1, retireToken: 1,
    });
    const arrival = recordFlightArrival(ctx);
    let simulation = 0;
    bus.on(entry, () => simulation++);
    sector.enterSector('sector_helios_prime', { arenaOnly: swarm });
    const received = [];
    arrival.presentationBus.on(entry, event => received.push(event));
    const enteredAtS = state.simTime;
    core.preStep(dt, state);
    assert.equal(arrival.deliver(), enteredAtS);
    assert.equal(simulation, 1);
    assert.equal(received.length, 1);
    assert.equal(received[0].enterEpoch, state.world.enterSerial);
    assert.equal(swarm ? received[0].arenaId : received[0].sector.id, swarm ? FOUNDRY_ARENA_ID : 'sector_helios_prime');

    state.mode = 'flight';
    if (swarm) state.run.phase = 'active';
    const camera = createChaseCamera(state, viewport, null, bus);
    state.render.cameraCtrl = camera;
    framePilot(state);
    const frame = beginStillFrame(state);
    camera.follow(frame, 1, undefined, undefined, pilot.pos);
    const zoom = camera.zoomDiagnostics();
    assert.equal(zoom.requestedZoom, swarm ? SWARM_CHASE_ZOOM : DEFAULT_ZOOM);
    assert.equal(zoom.composedZoom, zoom.dynamicZoom, 'opening shot still overrides chase');
    const hold = beginStillFrame(state);
    assert.equal(hold.gameDt, 0);
    assert.equal(hold.steerDt, dt);
  });
}

function flightAt(t, ticks) {
  t.after(resetWorldFrame);
  const state = createGameState(73311);
  const ctx = { state, bus: createBus(), helpers: {} };
  core.init(ctx);
  state.mode = 'flight';
  const pilot = ctx.helpers.spawnEntity({ type: 'ship', radius: 8, pos: { x: 0, z: 0 }, isPlayer: true });
  state.playerId = pilot.id;
  for (let i = 0; i < ticks; i++) core.preStep(dt, state);
  state.render.scene = new THREE.Scene();
  state.render.camera = new THREE.PerspectiveCamera();
  ensureLoadSession(null, state);
  return ctx;
}

test('foundry-r1-t100 reaches full shipped house light before the frozen capture', async t => {
  const ctx = flightAt(t, 100);
  const { state } = ctx;
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = async path => /^\/assets\/background\/foundry-light-bake\.(json|bin)$/.test(path)
    ? new Response(readFileSync(new URL('../../..' + path, import.meta.url)))
    : new Response('', { status: 404 });
  const set = createFoundrySet(state.render.scene, {
    renderer: { initTexture() {} }, loadPart: async () => null, loadDeckTexture: async () => new THREE.Texture(),
  });
  t.after(() => set.dispose());
  set.anchorHall({ x: 0, z: 0 });
  await set.ready;
  const shader = { ...THREE.ShaderLib.standard, uniforms: {} };
  set.root.getObjectByName('Foundry steel plating').material.onBeforeCompile(shader);
  const dial = shader.uniforms.foundryDials.value;
  const render = {
    ...rendererFoundrySet, state, _foundrySet: set,
    prepareFrame() { this._advanceFoundrySet(getWorldFrame().dt); },
    drawPreparedFrame() {},
  };
  const phase = { ...ctx, render };
  let half;
  settleStillFlight(state, 0, options => {
    presentStillFrame(phase, options);
    if (Math.abs(getWorldFrame().gameT - 0.6) < 1e-9) half = dial.x;
  });
  assert.ok(Math.abs(half - 0.5) < 1e-6, 'the sweep should still be rising at 600 ms');
  assert.equal(dial.x, 1);
  assert.equal(getWorldFrame().gameT, state.simTime);
  assert.equal(getWorldFrame().gameDt, 0);
  assert.equal(state.tick, 100);
});

for (const [stationId, ticks] of [['station_ceres', 60], ['station_helios', 500]]) {
  test(stationId + ' ramps its berth lights through the flight VFX phase', t => {
    const ctx = flightAt(t, ticks);
    const { state, bus, helpers } = ctx;
    const helios = stationId === 'station_helios';
    const sectorId = helios ? 'sector_helios_prime' : 'sector_ceres_belt';
    const station = helpers.spawnEntity(makeCatalogStationSpawnSpec(STATION_BY_ID.get(stationId),
      { id: sectorId }, { x: 0, z: 0 }, { x: 100, z: 0 }));
    const root = new THREE.Group();
    // Helios has a numbered approach lens. Ceres mounts its own work masts on a solid apron.
    const mesh = helios ? new THREE.Mesh() : new THREE.Mesh(new THREE.BoxGeometry(150, 2, 150));
    root.add(mesh);
    station.view = { root };
    bindNocturneScene(state.render.scene, new DynamicLightPool(state.render.scene));
    if (helios) {
      mesh.name = 'LOD0_Light_Berth_4_Beacon_Amber_floodlamp';
      mesh.position.set(20, 15, 0);
      state.run.kind = 'adventure';
      const camera = createChaseCamera(state, viewport, null, bus);
      assert.ok(heliosArrivalFraming(state, { sectorId, enterEpoch: state.world.enterSerial }, camera));
    }
    vfx.init(ctx);
    t.after(() => { vfx.destroy(); mesh.geometry.dispose(); mesh.material.dispose(); });
    const phase = { state, bus, vfx };
    const key = 'berth-flood:' + stationId + (helios ? ':4' : ':1');
    settleStillFlight(state, 0, options => {
      presentStillFrame(phase, options);
      if (helios && options.presentedS < 1.5) assert.ok(!vfx._berthEnvelopes?.has(key));
    });
    assert.equal(vfx._berthEnvelopes?.get(key), 1);
    assert.ok(vfx._fixtureLights?.get(key)?.intensity > 0);
    assert.equal(vfx._berthSplat?.mesh.visible, !helios, 'only the yard has a deck under its floodlights');
    assert.equal(getWorldFrame().gameT, state.simTime);
    assert.equal(beginStillFrame(state).gameDt, 0);
    core.preStep(dt, state);
    assert.ok(Math.abs(beginStillFrame(state).gameDt - dt) < 1e-9, 'a staged frame continues from the captured tick');
  });
}

test('stills use the live Balanced preset and 720p raster unless a comparison asks for another setting', () => {
  const { settings } = createGameState(73311);
  configureStillVideo(settings, { preset: 'high', resolution: '1080' });
  assert.equal(settings.video.shadows, true);
  assert.equal(settings.video.resolution, 1080);
  configureStillVideo(settings);
  const video = settings.video;
  assert.equal(video.qualityPreset, 'medium');
  assert.equal(video.shadows, false);
  assert.equal(video.resolution, 720);
  const plan = worldRasterPlan(viewport.innerWidth, viewport.innerHeight, 1, video.pixelRatioCap, video.resolution);
  assert.deepEqual([plan.contentWidth, plan.contentHeight], [1280, 720]);
});
