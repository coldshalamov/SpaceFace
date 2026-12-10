import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { FOUNDRY_ARENA_ID } from '../src/data/swarmArenaLayout.js';
import { createFoundryEventLight, FOUNDRY_EVENT_TEXEL_WU } from '../src/render/arenaSets/foundryEventLight.js';
import { createFlightOverheadPresentation } from '../src/render/flightOverheadPresentation.js';
import { NocturneRuntime } from '../src/render/nocturne/runtime.js';
import { createPersistentSubmitLanes } from '../src/render/persistentSubmitLanes.js';
import { createPresentationWorld } from '../src/render/presentationWorld.js';
import { createRenderEntityFrame } from '../src/render/renderEntityFrame.js';
import { render } from '../src/render/renderer.js';
import { createSnapshotFence, packPresentationWorldToFence } from '../src/render/snapshotFence.js';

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
  assert.deepEqual(source.position.toArray(), [24, 1.35, -16]);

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
  assert.deepEqual(source.position.toArray(), [-32, 1.35, 40]);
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
  const fence = createSnapshotFence({ capacity: 8 });
  packPresentationWorldToFence(world, fence, 1 / 60, 1);
  const query = { visibleCount: 1, visibleSlots: [handle.slot], visibleGenerations: [handle.generation], hiddenCount: 0 };
  const owner = Object.assign(Object.create(render), {
    state, scene, _meshes: new Map([[player.id, mesh]]),
    _frameMembrane: { origin: { x: 0, z: 0 }, toLocal: (pose) => pose },
    _snapshotFence: fence, _presentationWorld: world, _presentationFrameDt: 0,
    _presentationQueryOptions: {}, _presentationQueries: { query: () => query },
    _entityViewCullBounds: () => ({ x: 0, z: 0, halfX: 100, halfZ: 100, glassHalfX: 100, glassHalfZ: 100 }),
    _entityFrame: createRenderEntityFrame(), _persistentSubmitLanes: createPersistentSubmitLanes(),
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
  const { width, data } = field.texture.image;
  const column = Math.round((x - field.rect.x) / FOUNDRY_EVENT_TEXEL_WU);
  const row = Math.round((z - field.rect.y) / FOUNDRY_EVENT_TEXEL_WU);
  const offset = (row * width + column) * 4;
  return Array.from(data.subarray(offset, offset + 3), THREE.DataUtils.fromHalfFloat);
}

test('the player source warms nearby Foundry texels and the pool moves and dims with it', (t) => {
  const { runtime, cues, state, player, mesh } = setup(t);
  state.run = { kind: 'survival', arenaId: FOUNDRY_ARENA_ID };
  const field = createFoundryEventLight();
  t.after(() => field.dispose());
  const camera = { position: new THREE.Vector3() };
  const update = () => field.update(1 / 60, runtime.registry, camera, null);
  const source = runtime.registry.get('player:key');

  cues.sync(player, mesh, 1 / 60, state);
  runtime.lightPool.update(0.25);
  assert.ok(runtime.pointLights.every((light) => light.intensity === 0));
  const full = source.ground;
  assert.equal(full.radius, 44);
  assert.equal(full.ttl, Infinity);
  assert.equal(update().active, 1);
  const [red, green, blue] = deckRgb(field, 0, 0);
  assert.ok(red === 0.5 && red > green && green > blue && blue > 0);
  assert.ok(deckRgb(field, 32, 0)[0] > 0);
  assert.deepEqual(deckRgb(field, 48, 0), [0, 0, 0]);

  mesh.position.x = 64;
  cues.sync(player, mesh, 1 / 60, state, { reducedFlash: true });
  const reduced = source.ground;
  assert.notEqual(reduced, full);
  assert.equal(reduced.intensity, 0.25);
  update();
  assert.deepEqual(deckRgb(field, 0, 0), [0, 0, 0]);
  assert.equal(deckRgb(field, 64, 0)[0], red * 0.5);

  cues.sync(player, mesh, 1 / 60, state);
  assert.equal(source.ground, full);
  cues.sync(player, mesh, 1 / 60, state, { reducedFlash: true });
  assert.equal(source.ground, reduced);
  cues.sync(null, null, 1 / 60, state);
  assert.equal(update().active, 0);
  assert.deepEqual(deckRgb(field, 64, 0), [0, 0, 0]);
});
