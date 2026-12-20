import { DynamicLightPool } from '../src/render/dynamicLightPool.js';
import { bindNocturneScene } from '../src/render/nocturne/bridge.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { heliosArrivalFraming, HELIOS_SECTOR_ID, HELIOS_STATION_ID } from '../src/runtime/adventureArrival.js';
import { createAuthoritativeRuntime } from '../src/runtime/createAuthoritativeRuntime.js';
import { createChaseCamera } from '../src/render/camera.js';
import { berthFixtureKey } from '../src/render/stationBerthLights.js';
import { vfx } from '../src/render/vfx.js';
import { input } from '../src/systems/input.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { world } from '../src/systems/world.js';

const DT = 1 / 60;
const moving = { gameDt: DT, wallDt: DT, steerDt: DT, lifecycleGeneration: 1 };

function opening(t) {
  const runtime = createAuthoritativeRuntime({ seed: 73311, systems: [input, world] });
  t.after(() => runtime.dispose());
  const inputHost = runtime.getSystem('input');
  const worldOwner = runtime.getSystem('world');
  const { state, bus } = runtime;
  state.mode = 'loading';
  const player = runtime.spawn(makeShipEntitySpec('ship_hawser', { isPlayer: true, player: state.player }));
  state.playerId = player.id;
  const camera = createChaseCamera(state, { innerWidth: 1280, innerHeight: 720 });
  const requests = [];
  bus.on('sector:enter', payload => {
    camera.snapToPlayer();
    if (heliosArrivalFraming(state, payload, camera)) requests.push(payload.enterEpoch);
  });
  worldOwner.enterSector(HELIOS_SECTOR_ID, { opening: true });
  return { state, camera, worldOwner, inputHost, requests };
}

test('the first Helios entry composes and holds one look, then later loads keep chase', (t) => {
  const { state, camera, worldOwner, requests } = opening(t);
  camera.follow({ gameDt: 0, steerDt: 0, wallDt: 0 });
  const firstLook = camera.lookState().active;
  assert.equal(firstLook?.kind, 'framing');
  assert.equal(firstLook.priority, 0);
  assert.equal(firstLook.holdS, 4);
  const distance = state.camera.displayedZoom;
  camera.follow({ gameDt: 0, steerDt: 0, wallDt: DT, lifecycleGeneration: 1 });
  assert.equal(camera.lookState().active?.kind, 'framing', 'a held page restore keeps the authored opening');
  assert.equal(state.camera.displayedZoom, distance);
  const station = state.entityList.find(entity => entity.data?.stationId === HELIOS_STATION_ID && entity.type === 'station');
  const stationOnScreen = new THREE.Vector3(station.pos.x, 0, station.pos.z).project(camera.obj);
  assert.ok(Math.abs((stationOnScreen.x + 1) / 2 - 0.35) < 0.01);

  state.mode = 'flight';
  for (let frame = 0; frame < 239; frame++) camera.follow(moving);
  assert.equal(camera.lookState().active?.phase, 'hold');
  for (let frame = 0; frame < 24; frame++) camera.follow(moving);
  assert.equal(camera.lookState().active, null);

  worldOwner.enterSector('sector_ceres_belt');
  worldOwner.enterSector(HELIOS_SECTOR_ID);
  camera.follow(moving);
  assert.equal(requests.length, 1);
  assert.deepEqual(camera.lookState(), { active: null, waiting: 0 });
});

test('a real flight key cancels the look on the next presented frame', (t) => {
  const { state, camera, inputHost } = opening(t);
  state.mode = 'flight';
  camera.follow(moving);
  assert.equal(camera.lookState().active?.kind, 'framing');
  inputHost.ingestLaneDomEvent({ type: 'keydown', code: 'KeyW', pressed: true });
  inputHost.update(DT, state);
  camera.follow(moving);
  assert.deepEqual(camera.lookState(), { active: null, waiting: 0 });
});

test('the live berth floods start each numbered lamp half a second after the previous one', (t) => {
  const { state } = opening(t);
  const station = state.entityList.find(entity => entity.type === 'station' && entity.data?.stationId === HELIOS_STATION_ID);
  const root = new THREE.Group();
  root.position.set(station.pos.x, 0, station.pos.z);
  const firstLitFrames = new Map();
  // The live census ignores named transform-only parents and lights the lens mesh.
  const lens = new THREE.BoxGeometry(1, 1, 1);
  const amber = new THREE.MeshBasicMaterial({ color: 0xffb750 });
  amber.name = 'Material_Emissive_Amber_floodlamp';
  t.after(() => { lens.dispose(); amber.dispose(); });
  for (let berth = 1; berth <= 4; berth++) {
    const fixture = new THREE.Mesh(lens, amber);
    fixture.name = `LOD0_Light_Berth_${berth}_Beacon_Amber_floodlamp`;
    fixture.position.set(berth * 4, 18, 0);
    root.add(fixture);
  }
  station.view = { root };
  const lights = Object.assign(Object.create(vfx), { state, _scene: new THREE.Scene() });
  bindNocturneScene(lights._scene, new DynamicLightPool(lights._scene));
  state.mode = 'flight';

  for (let frame = 0; frame <= 120; frame++) {
    lights._syncStationBerthLights(20 + frame * DT, 1);
    for (const key of lights._berthEnvelopes.keys()) {
      if (!firstLitFrames.has(key)) firstLitFrames.set(key, frame);
    }
  }
  for (let berth = 1; berth <= 4; berth++) {
    assert.equal(firstLitFrames.get(berthFixtureKey(HELIOS_STATION_ID, berth)), 1 + (berth - 1) * 30);
  }
});
