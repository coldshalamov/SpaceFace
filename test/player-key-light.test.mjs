import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { FOUNDRY_ARENA_ID } from '../src/data/swarmArenaLayout.js';
import { eventPass } from './fixtures/foundryEventPass.mjs';
import { FOUNDRY_EVENT_TEXEL_WU } from '../src/render/arenaSets/foundryEventLight.js';
import { createFlightOverheadPresentation } from '../src/render/flightOverheadPresentation.js';
import { NocturneRuntime } from '../src/render/nocturne/runtime.js';
import { createPresentationWorld } from '../src/render/presentationWorld.js';
import { createRenderEntityFrame } from '../src/render/renderEntityFrame.js';
import { HeroRig } from '../src/render/heroRig.js';
import { claimShadeRegion } from '../src/render/nocturne/shadeRegions.js';
import { createSectorPaletteRig, mountSectorLights } from '../src/render/sectorPaletteRig.js';
import { arenaLookProfile } from '../src/render/look.js';
import { SECTOR_PALETTE_CLASSES } from '../src/data/sectors.js';
import { render } from '../src/render/renderer.js';
import { createDisplaySample } from '../src/render/snapshotFence.js';

test('the chase rim follows the presented hull into cover without losing the overhead identification light', t => {
  const rig = new HeroRig(new THREE.Scene());
  const shade = claimShadeRegion({ id: 'pilot-hold', halfExtents: { x: 80, y: 50, z: 80 },
    feather: 30, broadFloor: .18 });
  t.after(() => { shade.release(); rig.dispose(); });
  shade.update({ x: 12, y: -50, z: -24 });
  const player = { id: 1, pos: { x: 2000, y: 0, z: 3000 }, alive: true };
  const state = { mode: 'flight', playerId: 1, entities: new Map([[1, player]]), camera: { viewMix: 1 } };
  const root = new THREE.Group();
  rig.scene.add(root);
  const meshes = new Map([[1,root]]);
  const sample = y => {
    root.position.set(12,y,-24);
    rig.update(state, .5, { toLocal() { assert.fail('use the presented hull'); } }, meshes);
    return rig.light.intensity;
  };
  const full = sample(12), lip = sample(-15), inside = sample(-50);
  assert.ok(inside > full * .25 && inside < full * .55 && inside < lip && lip < full);
  state.camera.viewMix = 0;
  assert.equal(sample(-50), full);
  state.camera.viewMix = 1;
  shade.release();
  assert.equal(sample(-50), full);
});

test('the actual pilot light holds the ice rim after updates, blends on exit and uses the stellar key at distance', () => {
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2();
  const { ambient, key, rim, fill, hemisphere } = mountSectorLights(scene, SECTOR_PALETTE_CLASSES.core);
  const pilot = new HeroRig(scene);
  const player = { id: 1, alive: true, pos: { x: 0, z: 0 }, radius: 6 };
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(0, 0, 600);
  camera.updateMatrixWorld();
  const state = {
    mode: 'flight', camera: { viewMix: 1 }, render: { camera },
    playerId: player.id, entities: new Map([[player.id, player]]),
  };
  const owner = Object.assign(Object.create(render), {
    state, _heroRig: pilot, _sectorPaletteRig: createSectorPaletteRig(scene, ambient, key, rim, fill, hemisphere),
  });
  const frame = dt => {
    pilot.update(state, dt, { toLocal: (p, out) => Object.assign(out, p) }, null);
    return pilot.light.color.getHex();
  };
  const room = id => owner._beginSectorPaletteTransition(null, arenaLookProfile(home, id));
  const home = { lighting: { key: 1.2, rim: 0.3, ambient: 0.7, fill: 0.6 } };
  room('cryo_drift');
  assert.equal(frame(0.5), 0x65dbff);
  state.camera.viewMix = 0;
  assert.equal(frame(0.1), 0xdfeaff);
  state.camera.viewMix = 1;
  room('lagrange_crucible');
  const middle = frame(0.75);
  assert.notEqual(middle, 0x65dbff);
  assert.notEqual(middle, 0x7cc4ff);
  room('lagrange_crucible');
  assert.equal(frame(0.75), 0x7cc4ff, 'a duplicate arrival does not restart the blend');
  room(null);
  assert.equal(frame(0), 0x7cc4ff);
  assert.equal(frame(1.5), pilot.look.colorHex);
  pilot.dispose();
});

function setup(t) {
  const scene = new THREE.Scene();
  const state = { settings: {}, render: {} };
  const runtime = new NocturneRuntime({ scene, state, renderer: { shadowMap: {} } });
  const cues = createFlightOverheadPresentation(scene);
  const player = { id: 1 };
  const mesh = new THREE.Object3D();
  t.after(() => { cues.dispose(); runtime.dispose(); });
  return { scene, runtime, cues, state, player, mesh };
}

test('the Hitch shares the existing point-light pool and follows the rendered ship', (t) => {
  const { scene, runtime, cues, state, player, mesh } = setup(t);
  const source = runtime.registry.get('player:key');
  assert.ok(source);
  assert.equal(source.type, 'point');
  assert.equal(source.color.getHex(), 0xffd9a0);
  assert.equal(source.range, 60);
  assert.equal(source.priority, 1);
  assert.equal(source.intensity, 0);
  const pointCount = scene.children.filter((object) => object.isPointLight).length;
  assert.equal(pointCount, runtime.pointLights.length);

  mesh.position.set(24, 3, -16);
  cues.sync(player, mesh, 1 / 60, state);
  const full = source.intensity;
  assert.ok(full > 0);
  assert.deepEqual(source.position.toArray(), [24, 4.35, -16]);

  Object.assign(player, { type: 'ship', pos: { x: 24, z: -16 }, rot: 0 });
  const ships = [player, { id: 2, type: 'ship', pos: { x: -170, z: -8 }, rot: 0 },
    { id: 3, type: 'ship', pos: { x: 180, z: -8 }, rot: Math.PI }];
  Object.assign(state, { playerId: player.id, entityList: ships, entities: new Map(ships.map((ship) => [ship.id, ship])) });
  scene.add(mesh);
  runtime.headlights.update(state, 0.25, { toLocal: (p, out) => Object.assign(out, p) }, { meshes: new Map([[player.id, mesh]]) });
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 1, 1500);
  camera.position.set(24, 110, 60);
  camera.lookAt(24, 0, -16);
  camera.updateMatrixWorld();
  runtime.lightPool.setFocus(24, 0, -16);
  runtime.lightPool.update(0.25, camera);
  assert.ok(runtime.pointLights.some((light) => light.intensity > 0 && light.position.equals(source.position)),
    'nearby player light can seat alongside wider NPC beams');

  const flashes = [-16, 16].map((x) => runtime.requestLight({ x: x + 24, y: 3, z: -16,
    intensity: 2400, range: 90, ttl: 0.2, priority: 0.82 }));
  runtime.lightPool.update(0.05, camera);
  assert.ok(flashes.every((flash) => runtime.director.slots.some((slot) => slot.source === flash)),
    'two close event flashes can take both seats from the key and NPC lamps');

  mesh.position.set(-32, 4, 40);
  cues.sync(player, mesh, 1 / 60, state, { reducedFlash: true });
  assert.equal(runtime.registry.sources.filter(({ id }) => id === 'player:key').length, 1);
  assert.equal(runtime.registry.get('player:key'), source);
  assert.deepEqual(source.position.toArray(), [-32, 5.35, 40]);
  assert.equal(source.intensity, full * 0.5);

  cues.sync(null, null, 1 / 60, state);
  assert.equal(source.intensity, 0);
  runtime.lightPool.update(1 / 60, camera);
  assert.ok(runtime.director.slots.every((slot) => slot.source !== source));
  cues.dispose();
  assert.equal(runtime.registry.get('player:key'), null);
});

test('the renderer keeps the key through hitstop and clears it when the player mesh leaves', (t) => {
  const { scene, runtime, state, player, mesh } = setup(t);
  Object.assign(player, { type: 'ship', alive: true, pos: { x: 10, y: 0, z: 0 }, rot: 0, radius: 6 });
  Object.assign(state, { mode: 'flight', world: {}, playerId: player.id, entities: new Map([[player.id, player]]) });
  const world = createPresentationWorld();
  const handle = world.allocateRecord({ type: 'ship', entityId: player.id, generation: 1, ...player.pos, rot: 0 }, player);
  scene.add(mesh);
  world.bindMesh(handle, mesh, player);
  const fence = createDisplaySample();
  fence.publish(world, 1 / 60, 1);
  const query = { visibleCount: 1, visibleSlots: [handle.slot], visibleGenerations: [handle.generation], hiddenCount: 0 };
  const owner = Object.assign(Object.create(render), {
    state, scene, _meshes: new Map([[player.id, mesh]]),
    _frameMembrane: { origin: { x: 0, z: 0 }, toLocal: (pose) => pose },
    _snapshotFence: fence, _presentationWorld: world, _presentationFrameDt: 0,
    _presentationQueryOptions: {}, _presentationQueries: { query: () => query },
    _entityViewCullBounds: () => ({ x: 0, z: 0, halfX: 100, halfZ: 100, glassHalfX: 100, glassHalfZ: 100 }),
    _entityFrame: createRenderEntityFrame(),
    _entityViewDiagnostics: {}, _hlodDiagnostics: {}, _syncShadowCasterPolicyChecked: () => null,
  });
  const source = runtime.registry.get('player:key');
  owner.syncEntityViews(1);
  assert.ok(source.intensity > 0);
  assert.deepEqual(source.position.toArray(), [10, 1.35, 0]);

  scene.remove(mesh);
  owner._meshes.delete(player.id);
  world.retire(player.id, 1);
  query.visibleCount = 0;
  owner.syncEntityViews(1);
  assert.equal(source.intensity, 0);
});

function deckRgb(field, x, z) {
  const column = Math.floor((x - field.rect.x) / FOUNDRY_EVENT_TEXEL_WU);
  const row = Math.floor((z - field.rect.y) / FOUNDRY_EVENT_TEXEL_WU);
  return field.sample(field.rect.x + (column + .5) * FOUNDRY_EVENT_TEXEL_WU, field.rect.y + (row + .5) * FOUNDRY_EVENT_TEXEL_WU);
}

test('the battery lights nearby Foundry texels and the pool moves and dims with it', (t) => {
  const { runtime, cues, state, player, mesh } = setup(t);
  state.run = { kind: 'survival', arenaId: FOUNDRY_ARENA_ID };
  const field = eventPass();
  t.after(() => field.dispose());
  const camera = { position: new THREE.Vector3() };
  const update = () => field.update(1 / 60, runtime.registry, camera, null);
  const source = runtime.registry.get('player:key');

  cues.sync(player, mesh, 1 / 60, state);
  runtime.lightPool.update(0.25);
  assert.ok(runtime.pointLights.every((light) => light.intensity === 0));
  const full = source.ground;
  assert.equal(full.radius, 38);
  assert.equal(full.ttl, Infinity);
  assert.equal(update().active, 1);
  const [red, green, blue] = deckRgb(field, 0, 0);
  assert.ok(Math.abs(blue - 1.65) < 1e-6 && blue > green && green > red && red > 0);
  assert.ok(deckRgb(field, 32, 0)[0] > 0);
  assert.deepEqual(deckRgb(field, 48, 0), [0, 0, 0]);

  mesh.position.x = 64;
  cues.sync(player, mesh, 1 / 60, state, { reducedFlash: true });
  const reduced = source.ground;
  assert.notEqual(reduced, full);
  assert.equal(reduced.intensity, full.intensity * 0.5);
  update();
  assert.deepEqual(deckRgb(field, 0, 0), [0, 0, 0]);
  assert.equal(deckRgb(field, 64, 0)[0], red * 0.5);

  // The mesh is already climbing in the rendered frame. The source follows
  // that pose even if the worker still reports the pilot on the plane.
  mesh.position.y = 16;
  cues.sync(player, mesh, 1 / 60, state);
  update();
  const lifted = deckRgb(field, 64, 0)[2];
  assert.ok(lifted > 0 && lifted < blue * .45);
  assert.ok(deckRgb(field, 112, 0)[2] > 0, 'the light spreads on the way up');
  mesh.position.y = 45;
  cues.sync(player, mesh, 1 / 60, state);
  assert.equal(update().active, 0);
  mesh.position.y = -15;
  cues.sync(player, mesh, 1 / 60, state);
  update();
  assert.ok(deckRgb(field, 64, 0)[2] > blue);
  assert.equal(deckRgb(field, 96, 0)[2], 0);
  mesh.position.y = 0;

  cues.sync(player, mesh, 1 / 60, state);
  assert.equal(source.ground, full);
  cues.sync(player, mesh, 1 / 60, state, { reducedFlash: true });
  assert.equal(source.ground, reduced);
  cues.sync(null, null, 1 / 60, state);
  assert.equal(update().active, 0);
  assert.deepEqual(deckRgb(field, 64, 0), [0, 0, 0]);
});
