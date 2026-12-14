import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

import { stageLoadSession, getLoadSession } from '../src/core/loadSession.js';
import { adventureTrafficVisualReserveRows } from '../src/runtime/adventureTrafficRecipes.js';
import {
  COMBAT_DRAW_PACKET_SCHEMA, createCombatDrawPacketReader, createCombatDrawPacketWriter,
} from '../src/runtime/combatDrawPacket.js';
import {
  createRepresentativeCombatActorView, createRepresentativeCombatActorWriter,
  REPRESENTATIVE_COMBAT_SCOPE, representativeCombatActorRecipe,
} from '../src/runtime/representativeCombatActors.js';
import { createScrapClearFlight, SCRAP_FLIGHT_CAP } from '../src/render/scrapClearFlight.js';
import { render, POST_PROCESS_ROUTE } from '../src/render/renderer.js';
import { createPresentationWorld } from '../src/render/presentationWorld.js';
import { createRenderEntityFrame, classifyRenderEntity, beginRenderEntityFrame } from '../src/render/renderEntityFrame.js';
import { createCrowdDraw } from '../src/render/instanceLayer/bodyArchetypes.js';
import { lookupAsset } from '../src/render/assetIndex.js';
import { prepareRenderPackageBlueprint, assembleRenderPackageRecord } from '../src/render/assetLoader.js';
import { createRenderPackageLoader } from '../src/render/renderPackageLoader.js';
import { registerEmbeddedKtx2Textures } from '../src/render/embeddedKtx2Textures.js';
import { buildComposedShip, wholeShipVisualForEntity } from '../src/render/partsLibrary.js';
import { createVisualFactory } from '../src/render/visualFactory.js';
import { collectPresentedBodyLeaves } from '../src/render/worldObjectPicking.js';

const sector = 'sector_helios_prime';

async function loadHull(t, name) {
  const dir = new URL('../assets/ships/release/render-packages/' + name + '/', import.meta.url);
  const metadata = JSON.parse(readFileSync(new URL('render-package.json', dir)));
  const binding = lookupAsset(metadata.assetId);
  const bytes = readFileSync(new URL(metadata.render.uri, dir));
  const parser = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  // Real release geometry, node bindings and material roles. Node has no GPU texture decoder.
  const texture = () => new THREE.CompressedTexture([], 4, 4);
  globalThis.self ||= globalThis;
  parser.setKTX2Loader({
    parse(_bytes, done) { done(texture()); },
    load(_url, done) { done(texture()); },
  });
  parser.register(registerEmbeddedKtx2Textures);
  const loader = createRenderPackageLoader({
    loadGlb: () => parser.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), ''),
    prepareDecoded: (decoded, meta, _, plan) => prepareRenderPackageBlueprint(binding, decoded, meta, { plan }),
  });
  t.after(() => loader.dispose());
  const pkg = await loader.load(metadata, { baseUrl: dir.href });
  return assembleRenderPackageRecord(pkg, binding.sourceUrl, binding.assetId, binding);
}

// Inspect what the live post route actually hands the graph. Count each material
// group, then expand instance slots to compare every source pose and finish.
function submissions(scene, camera) {
  let calls = 0;
  const parts = [];
  scene.traverseVisible(node => {
    if (!node.isMesh || !node.layers.test(camera.layers)) return;
    const { material, geometry } = node;
    if (!geometry.attributes.position?.count) return;
    const groups = Array.isArray(material)
      ? geometry.groups.filter(g => material[g.materialIndex].visible).length : Number(material.visible);
    if (!groups || (node.isInstancedMesh && !node.count)) return;
    calls += groups;
    const matrix = new THREE.Matrix4();
    for (let i = 0; i < (node.isInstancedMesh ? node.count : 1); i++) {
      if (node.isInstancedMesh) node.getMatrixAt(i, matrix);
      else matrix.copy(node.matrixWorld);
      const ids = [geometry.id, material.id, node.castShadow, node.receiveShadow, node.renderOrder];
      parts.push(ids.concat(matrix.elements.map(Math.fround)).join('/'));
    }
  });
  return { calls, parts: parts.sort() };
}

function liveScene(t, onMeshCreated, admit) {
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-500, 500, 500, -500, 1, 2000);
  camera.position.y = 700;
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  const state = { mode: 'flight', world: { currentSectorId: sector, enterSerial: 1 }, entities: new Map(),
    render: stageLoadSession({ 'paint.firstPlayableFrameAt': 1 }), playerId: 1 };
  const owner = Object.assign(Object.create(render), {
    scene, state, renderer: { getContext: () => ({ isContextLost: () => false }) },
    _frameMembrane: { origin: { x: 0, z: 0 } }, _meshes: new Map(),
    _presentationWorld: createPresentationWorld(), _presentationHandleScratch: {},
    _entityFrame: createRenderEntityFrame(),
    _unreadyDrawableGuard: {}, _renderGraph: { render: submissions },
  });
  owner._crowdDraw = admit ? owner._createCrowdDraw(scene, admit) : createCrowdDraw(scene, { onMeshCreated });
  t.after(() => owner._crowdDraw.dispose());
  function bind(entity, mesh) {
    state.entities.set(entity.id, entity);
    owner._meshes.set(entity.id, mesh);
    owner._presentationWorld.allocateEntity(entity);
    scene.add(mesh);
    assert.equal(owner._bindPresentationMesh(entity, mesh), true);
  }
  function draw() {
    beginRenderEntityFrame(owner._entityFrame);
    for (const [id, mesh] of owner._meshes) classifyRenderEntity(owner._entityFrame, state.entities.get(id), mesh);
    return owner._renderPostRoute(POST_PROCESS_ROUTE.GRAPH, scene, camera);
  }
  return { owner, state, scene, bind, draw };
}

function transferTraffic(entityList) {
  const source = { tick: 10, entityList, entities: new Map(entityList.map(e => [e.id, e])) };
  const append = createRepresentativeCombatActorWriter();
  const writer = createCombatDrawPacketWriter(null, { capacity: 32, attachmentCapacity: 0, cueCapacity: 0 });
  const reader = createCombatDrawPacketReader();
  assert.ok(writer.write({
    epoch: 1, schema: COMBAT_DRAW_PACKET_SCHEMA, contentVersion: 1, scope: REPRESENTATIVE_COMBAT_SCOPE,
    coverageTick: 10, gameplayCommit: 10, physicsCommit: 10, simTime: 10 / 60,
    timeOrigin: 10000, monotonicMs: 1000 / 6, resolvedInputSequence: 0, outcomeSequence: 0, playerId: 1,
  }, columns => ({ rowCount: append(source, columns) })));
  append.confirmPublication();
  writer.returnCredit(reader.acceptTransfer(writer.takeTransfer()));
  const actors = createRepresentativeCombatActorView();
  assert.ok(actors.apply(reader.read()));
  assert.equal(actors.byId.size, entityList.length);
  return { active: actors.active, epoch: actors.epoch, entities: actors.byId, owns: actors.owns };
}

test('busy Adventure traffic keeps every fitted draw and socket through the real renderer', async t => {
  const record = await loadHull(t, 'helios-cradle');
  const library = new Map([['hull', [record]]]);
  const templates = adventureTrafficVisualReserveRows(sector, representativeCombatActorRecipe)
    .map(row => row.exemplar).filter(e => wholeShipVisualForEntity(e).file === 'wholeships/helios_cradle.glb');
  assert.ok(templates.length);
  const { owner, state, scene, bind, draw } = liveScene(t);
  state.render.combatActors = transferTraffic(Array.from({ length: 24 }, (_, i) => ({
    ...templates[i % templates.length], id: i + 10, occupantGeneration: i + 50, alive: true,
    pos: { x: i % 6 * 70 - 180, y: 0, z: Math.floor(i / 6) * 90 - 140 }, vel: { x: 0, y: 0, z: 0 },
  })));
  for (const entity of state.render.combatActors.entities.values()) {
    const { pos } = entity;
    const boundary = new THREE.Group();
    boundary.userData.kind = 'ship';
    const { root } = buildComposedShip(entity, library, scene, boundary, { requiredWholeShip: true });
    boundary.add(root);
    boundary.position.set(pos.x, pos.y, pos.z);
    boundary.rotation.y = entity.id * 0.17;
    bind(entity, boundary);
  }
  const load = getLoadSession(state);
  load.holds.graphPublicationFrozen = true;
  const before = draw();
  const socket = owner._meshes.get(10).getObjectByName('SOCKET_Utility_Dorsal');
  const socketPose = socket.matrixWorld.clone();
  load.holds.graphPublicationFrozen = false;
  const after = draw();
  t.diagnostic('24 Helios traffic ships, color submissions ' + before.calls + ' -> ' + after.calls);
  assert.ok(before.calls >= 24);
  assert.ok(after.calls < before.calls);
  assert.deepEqual(after.parts, before.parts);
  assert.ok(socketPose.equals(socket.matrixWorld));
  assert.equal(state.render.crowdInstances.instances > 0, true);
  assert.ok(collectPresentedBodyLeaves(owner._meshes.get(10)).length > 0);
});

test('structural chip bursts keep the old range, then fly every claimed chip over the wave panel', t => {
  const waiting = [];
  const { state, scene, bind, owner, draw } = liveScene(t, mesh => {
    if (mesh.instanceMatrix.count > 64) {
      mesh.userData.sfPoolAdmissionLatched = true;
      waiting.push(mesh);
    }
  });
  const factory = createVisualFactory();
  const live = [];
  for (let i = 0; i < 72; i++) {
    const pos = { x: i * 4, y: 0, z: i * -2 };
    const chip = { id: 40 + i, occupantGeneration: 7, type: 'pickup', radius: 2.2, pos,
      data: { kind: 'credit_chip', credits: 100, wallet: 'run' } };
    const root = factory.build(chip);
    root.position.copy(pos);
    bind(chip, root);
    live.push({ ...pos, entityId: chip.id, occupantGeneration: 7 });
    if (i === 2) assert.equal(draw().calls, 4);
  }
  const load = getLoadSession(state);
  load.holds.graphPublicationFrozen = true;
  const original = draw();
  load.holds.graphPublicationFrozen = false;
  const bridge = draw();
  assert.equal(waiting.length, 4);
  assert.equal(bridge.calls, 4 + 8 * 4);
  assert.deepEqual(bridge.parts, original.parts);
  for (const mesh of waiting) mesh.userData.sfAdmittedOnce = true;
  const ready = draw();
  assert.equal(ready.calls, 4);
  assert.deepEqual(ready.parts, original.parts);
  const flight = createScrapClearFlight();
  const target = { x: -500, z: -100 };
  assert.equal(flight.beginWaveClearSweep(2, live, target), SCRAP_FLIGHT_CAP);
  for (const { entityId, occupantGeneration } of live) {
    if (!flight.isClaimed(entityId, occupantGeneration)) continue;
    const mesh = owner._meshes.get(entityId);
    owner._unbindPresentationMesh(entityId, mesh);
    scene.remove(mesh);
    owner._meshes.delete(entityId);
  }
  state.ui = { screenStack: ['waveClear'] };
  flight.step(0.15, target);
  owner._scrapGhosts = flight.ghosts();
  const sweeping = draw();
  assert.equal(sweeping.calls, 4);
  assert.equal(sweeping.parts.length, original.parts.length);
  assert.notDeepEqual(sweeping.parts, ready.parts);
  owner._crowdDraw.contextLost();
  assert.equal(scene.children.some(node => node.isInstancedMesh), false);
  const recovery = draw();
  assert.equal(recovery.calls, original.calls);
  assert.deepEqual(recovery.parts, sweeping.parts);
  for (const mesh of waiting) mesh.userData.sfAdmittedOnce = true;
  assert.deepEqual(draw(), sweeping);
});

test('wreck fractures, private paint, glass and occupant reuse follow the bound graph', t => {
  const { state, scene, bind, owner, draw } = liveScene(t);
  const plate = new THREE.BoxGeometry();
  const steel = new THREE.MeshStandardMaterial();
  const glass = new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.4 });
  const salvage = [];
  function spawn(id, generation) {
    const root = new THREE.Group();
    const joint = new THREE.Group();
    const body = new THREE.Mesh(plate, steel);
    body.castShadow = true;
    body.receiveShadow = true;
    joint.add(body, new THREE.Mesh(plate, glass));
    root.add(joint);
    root.position.x = id * 5;
    root.userData.kind = 'wreck';
    const entity = { id, type: 'wreck', occupantGeneration: generation, radius: 5,
      pos: { x: id * 5, y: 0, z: 0 }, data: { salvageId: 'scrap-' + generation } };
    bind(entity, root);
    return { root, joint, body, entity };
  }
  for (let i = 0; i < 4; i++) salvage.push(spawn(i + 10, 10 + i));
  assert.equal(draw().calls, 5);
  const carrier = scene.children.find(mesh => mesh.isInstancedMesh && mesh.geometry === plate);
  carrier.instanceMatrix.onUploadCallback();
  const version = carrier.instanceMatrix.version;
  assert.equal(draw().calls, 5);
  assert.equal(carrier.instanceMatrix.version, version, 'stationary crowd poses stay resident');
  salvage[0].joint.rotation.y = 0.85;
  salvage[1].body.material = steel.clone();
  salvage[2].joint.add(new THREE.Mesh(plate, steel));
  const prior = salvage[3];
  owner._unbindPresentationMesh(13, prior.root, true);
  owner._presentationWorld.retire(13);
  scene.remove(prior.root);
  const replacement = spawn(13, 77);
  replacement.root.position.z = 145;
  assert.equal(replacement.entity.data.salvageId, 'scrap-77');
  const load = getLoadSession(state);
  load.holds.graphPublicationFrozen = true;
  const original = draw();
  load.holds.graphPublicationFrozen = false;
  const live = draw();
  assert.equal(live.calls, 7);
  assert.deepEqual(live.parts, original.parts);
  state.world.enterSerial++;
  state.run = {};
  assert.deepEqual(draw(), original, 'Again cannot suppress the previous world');
  for (const [id, mesh] of owner._meshes) owner._bindPresentationMesh(state.entities.get(id), mesh);
  assert.deepEqual(draw(), live);
});

test('digging drones retain native poses until color and shadow staging both finish', async t => {
  const gradient = () => ({ addColorStop() {} });
  const ctx = {
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    putImageData() {}, fillRect() {}, strokeRect() {}, beginPath() {}, moveTo() {}, lineTo() {},
    stroke() {}, arc() {}, fill() {}, createLinearGradient: gradient, createRadialGradient: gradient,
  };
  const prior = globalThis.document;
  globalThis.document = { createElement: () => ({ getContext: () => ctx }) };
  t.after(() => { globalThis.document = prior; });
  const shadows = [];
  const admitted = [];
  let cancelled = null;
  const { owner, bind, draw, state } = liveScene(t, null, (mesh, options) => {
    assert.ok(options.isActive());
    assert.equal(mesh.count, 1);
    assert.equal(mesh.visible, false);
    if (!cancelled && !mesh.userData.sfPoolCastAuthored) {
      cancelled = mesh;
      return; // transition during admission, no successful touch receipt
    }
    mesh.userData.sfAdmittedOnce = true;
    admitted.push(mesh);
  });
  owner._keyLight = new THREE.DirectionalLight();
  owner._shadowDepthEnabled = () => true;
  owner._queueShadowDepthStage = mesh => shadows.push(mesh);
  const factory = createVisualFactory();
  for (let i = 0; i < 5; i++) {
    const drone = { id: i + 2, type: 'drone', team: 1, radius: 8, occupantGeneration: i + 5,
      pos: { x: 3 * i, y: 0, z: -i }, data: { kind: 'excavation_robot', digging: i !== 3 } };
    const root = factory.build(drone);
    root.position.copy(drone.pos);
    root.userData.updateRuntimeState(drone, 3 + i * 0.2);
    bind(drone, root);
  }
  const first = draw();
  assert.equal(admitted.length, 0, 'no admission waits inside a world pass');
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(shadows.length && admitted.length > shadows.length);
  const staged = draw();
  assert.deepEqual(staged.parts, first.parts);
  for (const mesh of shadows) mesh.castShadow = true;
  assert.equal(cancelled.parent, null);
  const partial = draw();
  assert.ok(partial.calls < staged.calls && staged.calls < first.calls);
  assert.deepEqual(partial.parts, first.parts);
  for (let i = 0; i < 60; i++) draw();
  await new Promise(resolve => setImmediate(resolve));
  const ready = draw();
  assert.ok(ready.calls < partial.calls, 'renewed demand retries the interrupted range');
  assert.deepEqual(ready.parts, first.parts);
  for (const [id, root] of owner._meshes) root.userData.updateRuntimeState(state.entities.get(id), 5 + id);
  const next = draw();
  assert.notDeepEqual(next.parts, first.parts);
  getLoadSession(state).holds.graphPublicationFrozen = true;
  assert.deepEqual(next.parts, draw().parts);
});
