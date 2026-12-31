import test from 'node:test';
import './crowd-archetype-freshness.mjs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { syncHullHitFlash, hullHitFlashBook } from '../src/render/hullHitFlash.js';
import { instanceLampPhase } from '../src/render/lampBus.js';
import { createFoundrySet } from '../src/render/arenaSets/foundrySet.js';
import { FOUNDRY_BODY_LIGHT_PROGRAM } from '../src/render/arenaSets/foundryStoredLightMaterial.js';
import { createProjectileMotionTracker } from '../src/render/projectileMotionPresentation.js';
import { canonicalProgramSpecimenSignature } from '../src/render/programCanon.js';
import { SURFACE_STRIDE } from '../src/render/instanceLayer/instanceAppearance.js';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

import { stageLoadSession, getLoadSession } from '../src/core/loadSession.js';
import { createSimulation } from '../src/core/sim.js';
import { createPickupMotionTracker } from './helpers/pickupMotionHarness.mjs';
import { createRunState } from '../src/core/runState.js';
import { mining } from '../src/systems/mining.js';
import { survivalRewards } from '../src/systems/survivalRewards.js';
import { swarmDrops } from '../src/systems/swarmDrops.js';
import { adventureTrafficVisualReserveRows } from '../src/runtime/adventureTrafficRecipes.js';
import {
  createRepresentativeCombatActorView, representativeCombatActorRecipe,
} from '../src/runtime/representativeCombatActors.js';
import { createScrapClearFlight, SCRAP_FLIGHT_CAP } from '../src/render/scrapClearFlight.js';
import { createCombatTable } from './helpers/combatTableFeed.mjs';
import { render, POST_PROCESS_ROUTE } from '../src/render/renderer.js';
import { createPresentationWorld } from '../src/render/presentationWorld.js';
import { createRenderEntityFrame, classifyRenderEntity, beginRenderEntityFrame } from '../src/render/renderEntityFrame.js';
import { createCrowdDraw, crowdProgramLayouts, crowdProgramLayoutSteps } from '../src/render/instanceLayer/bodyArchetypes.js';
import { detachPackageGeometry, isPackageGeometryDetached } from '../src/render/packageCpuDetach.js';
import { prepareAdventureSector, prepareSectorHulls } from '../src/render/instanceLayer/sectorResidency.js';
import { lookupAsset } from '../src/render/assetIndex.js';
import { prepareRenderPackageBlueprint, assembleRenderPackageRecord } from '../src/render/assetLoader.js';
import { createRenderPackageLoader } from '../src/render/renderPackageLoader.js';
import { registerEmbeddedKtx2Textures } from '../src/render/embeddedKtx2Textures.js';
import { invalidateShadowCasterPolicy, syncShadowCasterPolicy } from '../src/render/shadowCasterPolicy.js';
import { CRYO_BOSS_ROLE } from '../src/systems/cryoDriftArena.js';
import { makeSwarmStockVisualSpec } from '../src/runtime/representativeCombatActors.js';
import { buildComposedShip, wholeShipVisualForEntity } from '../src/render/partsLibrary.js';
import { createVisualFactory, setFactoryPresentationNow } from '../src/render/visualFactory.js';
import { collectPresentedBodyLeaves, createWorldObjectPicker } from '../src/render/worldObjectPicking.js';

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
function partShape(geometry, span) {
  const hash = createHash('sha256');
  const start = span?.vertexStart || 0;
  const count = span?.vertexCount ?? geometry.attributes.position.count;
  for (const name of Object.keys(geometry.attributes).sort()) {
    const attr = geometry.attributes[name];
    if (attr.isInstancedBufferAttribute || attr.data?.isInstancedInterleavedBuffer) continue;
    const a = attr.isInterleavedBufferAttribute ? attr.data : attr;
    const stride = a.stride || attr.itemSize;
    const offset = attr.offset || 0;
    const values = new a.array.constructor(count * attr.itemSize);
    for (let i = 0; i < count; ++i) for (let j = 0; j < attr.itemSize; ++j) {
      values[i * attr.itemSize + j] = a.array[(start + i) * stride + offset + j];
    }
    hash.update(name).update(values);
  }
  if (geometry.index) {
    const indices = new Uint32Array(span?.indexCount ?? Math.min(geometry.index.count, geometry.drawRange.count));
    for (let i = 0; i < indices.length; i++) indices[i] = geometry.index.array[(span?.indexStart ?? geometry.drawRange.start) + i] - start;
    hash.update(indices);
  }
  return hash.digest('hex');
}

// Compare direct submissions with the phase each shared trim gets on this hull.
function fittedLampPhase(node, material) {
  if (!material.userData.spacefaceSharedAsset) return instanceLampPhase(material);
  let root = node;
  while (root && root.userData.presentationEntityId == null) root = root.parent;
  return instanceLampPhase(material, root?.userData.presentationEntityId);
}

// The row carries its accent in one lane, eight bits a channel, and two lanes of seam place after it.
function accentLane(accent) {
  const [r, g, b] = new THREE.Color(accent).toArray().map(v => Math.round(v * 255));
  return r * 65536 + g * 256 + b;
}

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
    const batched = node.isBatchedMesh;
    const slots = batched ? node.maxInstanceCount : node.isInstancedMesh ? node.count : 1;
    const values = batched ? node._finishTexture.image.data : geometry.attributes.sfBodyPaint?.data.array;
    const shapes = new Map();
    for (let i = 0; i < slots; i++) {
      if (batched && !node.getVisibleAt(i)) continue;
      if (node.isInstancedMesh || batched) node.getMatrixAt(i, matrix);
      else matrix.copy(node.matrixWorld);
      const shape = batched ? node.getGeometryIdAt(i) : 0;
      if (!shapes.has(shape)) shapes.set(shape, partShape(geometry, batched ? node.getGeometryRangeAt(shape, {}) : null));
      const ids = [shapes.get(shape), node.castShadow, node.receiveShadow, node.renderOrder];
      if (material.isMeshStandardMaterial) {
        const layout = material.userData.spacefaceHullLayout;
        const finish = values ? values.slice(i * SURFACE_STRIDE, (i + 1) * SURFACE_STRIDE) : [
          ...material.color.toArray(), material.roughness,
          ...material.emissive.toArray().map(x => x * material.emissiveIntensity), material.metalness,
          node.userData.powerPlowRim || 0, 0, material.envMapIntensity, fittedLampPhase(node, material) ?? layout?.strength ?? 0,
          accentLane(layout?.accent || '#ffffff'), 0, 0, layout?.kind || 0,
          material.userData.spacefaceHullWear?.strength || 0, 0, 0, 0,
        ];
        // Compare effective reflection gain. Three applies explicit maps at material level.
        if (values && material.envMap) finish[10] *= material.envMapIntensity;
        ids.push(material.map?.id, material.aoMap?.id, material.normalMap?.id, material.emissiveMap?.id, ...finish.map(Math.fround));
      } else ids.push(material.id);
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
  function draw(contactOnlyId = null) {
    beginRenderEntityFrame(owner._entityFrame);
    for (const [id, mesh] of owner._meshes) {
      classifyRenderEntity(owner._entityFrame, state.entities.get(id), mesh, id === contactOnlyId ? { contactOnly: true } : false);
    }
    owner._foundrySet?.tintBodies(owner._entityFrame.shipAux);
    return owner._renderPostRoute(POST_PROCESS_ROUTE.GRAPH, scene, camera);
  }
  return { owner, state, scene, bind, draw };
}

function transferTraffic(entityList) {
  const source = { tick: 10, entityList, entities: new Map(entityList.map(e => [e.id, e])) };
  const actors = createRepresentativeCombatActorView();
  assert.ok(actors.applyAccepted(createCombatTable().publish(source).combat));
  assert.equal(actors.byId.size, entityList.length);
  return { active: actors.active, epoch: actors.epoch, entities: actors.byId, owns: actors.owns };
}

test('busy Adventure traffic keeps every fitted draw and socket through the real renderer', async t => {
  const record = await loadHull(t, 'helios-cradle');
  const library = new Map([['hull', [record]]]);
  const templates = adventureTrafficVisualReserveRows(sector, representativeCombatActorRecipe)
    .map(row => row.exemplar).filter(e => wholeShipVisualForEntity(e).file === 'wholeships/helios_cradle.glb');
  assert.ok(templates.length);
  const carriers = [];
  const { owner, state, scene, bind, draw } = liveScene(t, m => carriers.push(m));
  state.run = { kind: 'adventure' };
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
  let released = false;
  const sectorReady = await prepareAdventureSector(owner, sector, {
    lease: { release() { released = true; }, isActive: () => !released, load: async () => null },
    prepare: async () => {}, yieldToMain: async () => {},
  });
  assert.equal(sectorReady.superseded, false);
  const staged = carriers.length;
  assert.ok(staged > 0, 'sector admission sees the fitted traffic before submission');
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
  assert.equal(carriers.length, staged);
  owner._adventureSector.lease.release('departed');
  assert.deepEqual(draw().parts, before.parts, 'the bound owners outlive the sector lease');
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

test('a paid sweep survives interrupted admission while a collected drop gives up its seat', t => {
  const sim = createSimulation({ seed: 42, systems: [mining, survivalRewards, swarmDrops], updateOrder: [] });
  t.after(() => { sim.dispose(); setFactoryPresentationNow(null); });
  const { bus } = sim;
  sim.state.mode = 'flight';
  sim.state.run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: 42 });
  sim.state.run.phase = 'active';
  const pilot = sim.spawn({ type: 'ship', team: 1, pos: { x: 0, z: 0 }, radius: 8 });
  sim.state.playerId = pilot.id;
  const factory = createVisualFactory();
  const flight = createScrapClearFlight();
  const waiting = [];
  let rebuilding = false;
  const { owner, state, scene, bind, draw } = liveScene(t, mesh => {
    mesh.userData.sfPoolAdmissionLatched = true;
    if (rebuilding && mesh.userData.creditChipInstances) waiting.push(mesh);
    else mesh.userData.sfAdmittedOnce = true;
  });
  const crowd = owner._crowdDraw;
  state.run = sim.state.run;
  // Use flight's matrix pass. The vendored scene walk defers invisible leaves,
  // including the direct meshes hidden behind a live instance.
  scene.matrixAutoUpdate = scene.matrixWorldAutoUpdate = false;
  setFactoryPresentationNow(3);
  function retire(id) {
    const root = owner._meshes.get(id);
    owner._unbindPresentationMesh(id, root, true);
    owner._presentationWorld.retire(id);
    owner._meshes.delete(id);
    state.entities.delete(id);
    root.removeFromParent();
  }
  const collected = [];
  bus.on('swarm:dropCollected', p => collected.push(p.id));
  bus.on('swarm:scrapSwept', p => {
    flight.beginWaveClearSweep(p.wave, p.chips, pilot.pos, { paidReason: p.reason });
    for (const chip of p.chips) retire(chip.entityId);
  });
  bus.on('entity:spawned', ({ entity }) => {
    if (entity.type !== 'pickup') return;
    const root = factory.build(entity);
    root.position.set(entity.pos.x, 0, entity.pos.z);
    bind(entity, root);
    crowd.warm(root);
  });
  const magnet = x => bus.emit('swarm:dropRequested', { dropId: 'magnet', pos: { x, z: -5 } });
  magnet(10);
  magnet(20);
  const [first, second] = state.entities.values();
  const firstRoot = owner._meshes.get(first.id);
  const tracker = createPickupMotionTracker();
  tracker.updatePickupMotion(first, firstRoot, 3, 1 / 60, null, { reducedMotion: true });
  // Restore the two outstanding chips of a legacy run for this admission handoff.
  for (const x of [40, 80]) {
    const entitlementId = 'old:' + x;
    sim.state.stunts.rewards.entitlements[entitlementId] = { credits: 10, settled: false, wave: sim.state.run.wave };
    bus.emit('loot:drop', { source: 'kill_burst', pos: { x, z: 8 },
      items: [{ kind: 'credit_chip', credits: 10, wallet: 'run', entitlementId }] });
  }
  assert.equal(draw().parts.length, 10, 'two cartridges and two four-part chips');
  const chip = [...owner._meshes.values()].find(root => root.userData.pickupVisual === 'credit_chip');
  assert.ok(crowd.hasAdmittedChip(chip));
  firstRoot.position.x += 3;
  chip.position.x += 3;
  draw();
  const cartridge = scene.children.find(node => node.isInstancedMesh && Array.isArray(node.material));
  assert.equal(cartridge.instanceMatrix.array[12], Math.fround(firstRoot.position.x), 'reduced motion still follows the moving drop');
  for (const range of crowd.buckets) {
    assert.equal(range.mesh.instanceMatrix.array[12], Math.fround(chip.position.x), 'every minted part follows the chip');
  }
  const rewards = sim.registry.get('survivalRewards');
  assert.equal(rewards.sweepChips(), 20);
  assert.equal(rewards.sweepChips(), 0);
  assert.equal(flight.step(0.1, pilot.pos), 2);
  owner._scrapGhosts = flight.ghosts();
  const sweeping = draw();
  assert.equal(sweeping.parts.length, 10);

  rebuilding = true;
  crowd.contextLost();
  assert.deepEqual(draw().parts, sweeping.parts);
  const spares = scene.children.filter(node => node.isMesh && !node.isInstancedMesh);
  assert.equal(spares.length, 8, 'finish keeps both complete ghosts attached');
  let detached = 0;
  for (const part of spares) part.addEventListener('removed', () => detached++);
  const pose = spares[0].matrixWorld.clone();
  const drops = scene.children.find(node => node.isInstancedMesh && Array.isArray(node.material));
  const gain = drops.instanceColor.getZ(1);
  const receipt = sim.registry.get('mining')._collectPickupViaEvent(first, pilot);
  assert.equal(receipt.accepted, 1);
  bus.emit('pickup:collected', { pickupId: first.id, collectorId: pilot.id, amount: 1 });
  assert.deepEqual(collected, [first.id]);
  assert.equal(first.alive, false);
  retire(first.id);
  magnet(30);
  flight.step(0.1, pilot.pos);
  assert.equal(draw().parts.length, 10, 'no stale reward joins the replacement');
  assert.equal(firstRoot.parent, null);
  assert.equal(drops.count, 2);
  assert.equal(drops.instanceMatrix.array[12], second.pos.x);
  assert.equal(drops.instanceColor.getZ(0), gain, 'the surviving drop keeps its own pulse at seat zero');
  assert.equal(drops.instanceMatrix.array[16 + 12], 30);
  assert.ok(!pose.equals(spares[0].matrixWorld), 'the retained part follows the moving ghost');
  assert.equal(waiting.length, 4);
  for (const mesh of waiting.slice(0, 3)) mesh.userData.sfAdmittedOnce = true;
  assert.equal(flight.step(0.3, pilot.pos), 1);
  const last = draw();
  assert.equal(last.parts.length, 6);
  assert.equal(spares.filter(part => part.visible).length, 4, 'the old tail hides when the sweep compacts');
  assert.equal(detached, 0, 'no scene churn during the gap, even with three parts admitted');
  waiting[3].userData.sfAdmittedOnce = true;
  assert.deepEqual(draw().parts, last.parts, 'handoff preserves the remaining reward exactly once');
  assert.equal(detached, 8);
  assert.ok(spares.every(part => !part.parent));

  crowd.contextLost();
  assert.equal(draw().parts.length, 6);
  crowd.dispose();
  assert.deepEqual(scene.children, [...owner._meshes.values()], 'teardown releases pending draws and borrowed parts');
});

test('two hull batches and a repeated fitting share materials by carrier kind while keeping their own paint', t => {
  const { state, scene, owner, bind, draw } = liveScene(t);
  const map = new THREE.Texture(), normalMap = new THREE.Texture();
  const fitting = new THREE.BoxGeometry(1, 2, 1);
  const ships = [];
  for (const [i, color] of [0xfa3040, 0x3388dd].entries()) {
    const root = new THREE.Group();
    root.userData.kind = 'ship';
    root.position.x = i * 20;
    const paint = new THREE.MeshStandardMaterial({ map, normalMap, color,
      roughness: 0.2 + i * 0.5, metalness: 0.8 - i * 0.3, emissive: color, emissiveIntensity: 0.1 + i });
    root.add(new THREE.Mesh(new THREE.BoxGeometry(5 + i, 2, 4), paint),
      new THREE.Mesh(new THREE.BoxGeometry(2, 1, 4 + i), paint));
    const lamp = new THREE.Mesh(fitting, paint);
    lamp.renderOrder = 1;
    root.add(lamp);
    bind({ id: i + 10, type: 'ship', occupantGeneration: 1, pos: root.position, data: {} }, root);
    ships.push(root);
  }
  const warm = crowdProgramLayouts(ships);
  t.after(() => warm.dispose());
  const signature = mesh => canonicalProgramSpecimenSignature(mesh.material, mesh);
  const warmed = new Set(warm.draws.map(signature));
  assert.equal(warmed.size, 2, 'both paints use one instanced and one multi-draw program');
  const holds = getLoadSession(state).holds;
  holds.graphPublicationFrozen = true;
  const direct = draw();
  holds.graphPublicationFrozen = false;
  const live = draw();
  assert.equal(direct.calls, 6);
  assert.equal(live.calls, 3);
  assert.deepEqual(live.parts, direct.parts);
  const [a, b] = scene.children.filter(m => m.isBatchedMesh);
  const single = scene.children.find(m => m.isInstancedMesh);
  assert.equal(a.material, b.material);
  assert.notEqual(a.material, single.material);
  assert.notEqual(a._finishTexture, b._finishTexture);
  for (const carrier of [a, b, single]) {
    assert.ok(warmed.has(signature(carrier)), 'the exact live carrier program was warm before the first draw');
  }
  for (const [slot, ship] of ships.entries()) {
    const paint = ship.children[0].material;
    const expected = [...paint.color.toArray(), paint.roughness,
      ...paint.emissive.toArray().map(x => x * paint.emissiveIntensity), paint.metalness].map(Math.fround);
    const packed = single.geometry.attributes.sfBodyPaint.data.array;
    assert.deepEqual([...packed.slice(slot * SURFACE_STRIDE, slot * SURFACE_STRIDE + 8)], expected);
    const batch = slot === 0 ? a : b;
    assert.deepEqual([...batch._finishTexture.image.data.slice(0, 8)], expected);
  }
  let materials = 0, palettes = 0;
  a.material.addEventListener('dispose', () => materials++);
  single.material.addEventListener('dispose', () => materials++);
  for (const mesh of [a, b]) mesh._finishTexture.addEventListener('dispose', () => palettes++);
  owner._unbindPresentationMesh(10, ships[0]);
  owner._meshes.delete(10);
  scene.remove(ships[0]);
  // Retired fittings age out on the crowd owner's periodic sweep.
  for (let i = 0; i < 128; i++) owner._crowdDraw.sync([]);
  assert.equal(a.parent, null);
  assert.equal(palettes, 1);
  assert.equal(materials, 0);
  ships[1].children[0].material.color.setHex(0x44ffa0);
  holds.graphPublicationFrozen = true;
  const survivor = draw();
  holds.graphPublicationFrozen = false;
  const retained = draw();
  assert.equal(retained.calls, 2);
  assert.deepEqual(retained.parts, survivor.parts);
  assert.equal(b.parent, scene);
  owner._crowdDraw.contextLost();
  assert.equal(palettes, 2);
  assert.equal(materials, 2);
  assert.deepEqual(draw().parts, survivor.parts);
  assert.notEqual(scene.children.find(m => m.isBatchedMesh).material, b.material);
});

test('off-camera contacts retain a culled native mesh and rejoin the ship batch on the first visible frame', t => {
  const { scene, bind, draw } = liveScene(t);
  const geometry = new THREE.BoxGeometry(), material = new THREE.MeshStandardMaterial();
  const ships = [];
  for (const id of [10, 11, 12]) {
    const root = new THREE.Group();
    root.position.x = id === 12 ? 580 : id;
    root.add(new THREE.Mesh(geometry, material));
    bind({ id, type: 'ship', occupantGeneration: 1, pos: root.position, data: {} }, root);
    ships.push(root);
  }
  const before = draw();
  const range = scene.children.find(m => m.isInstancedMesh);
  const leaf = ships[2].children[0];
  assert.equal(range.count, 3);
  assert.deepEqual(draw(12).parts, before.parts, 'the same exact drawable remains available');
  assert.equal(range.count, 2, 'the GPU does not process the contact in the uncullable batch');
  assert.equal(leaf.layers.mask, 1);
  assert.ok(leaf.frustumCulled);
  assert.deepEqual(draw().parts, before.parts);
  assert.equal(range.count, 3);
  assert.equal(leaf.layers.mask, 0);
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
  const carrier = scene.children.find(mesh => mesh.isInstancedMesh && mesh.geometry.attributes.position === plate.attributes.position);
  carrier.instanceMatrix.onUploadCallback();
  const version = carrier.instanceMatrix.version;
  assert.equal(draw().calls, 5);
  assert.equal(carrier.instanceMatrix.version, version, 'stationary crowd poses stay resident');
  const { root, body, joint } = salvage[0];
  const projected = () => root.sfBody.draws.map(i => root.sfBody.nodes[i]);
  assert.equal(projected().includes(body), false, 'the carrier removes the borrowed source from projection');
  assert.ok(projected().includes(joint.children[1]), 'sorted glass remains direct');
  body.layers.mask = 1;
  assert.ok(projected()[0] === body && root.sfBody.orders[0] === joint, 'a cover restores original order and group');
  body.layers.mask = 0;
  assert.equal(projected().includes(body), false);
  salvage[0].joint.rotation.y = 0.85;
  salvage[1].body.material = steel.clone();
  salvage[1].body.material.color.setHex(0x702020);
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
  assert.equal(live.calls, 6, 'same geometry and paint across material clones share a range');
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
    // The one-piece drive gear is the only colour-only range. Interrupt
    // one of the two casters so the gear can still lead the staged reveal.
    if (!cancelled && mesh.userData.sfPoolCastAuthored) {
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
  assert.ok(admitted.some(mesh => shadows.includes(mesh)), 'an admitted caster is waiting for depth');
  assert.ok(admitted.some(mesh => !shadows.includes(mesh)), 'one colour-only range is ready');
  const staged = draw();
  assert.deepEqual(staged.parts, first.parts);
  for (const mesh of shadows) if (mesh !== cancelled) mesh.castShadow = true;
  assert.equal(cancelled.parent, null);
  const partial = draw();
  assert.ok(partial.calls < staged.calls && staged.calls < first.calls);
  assert.deepEqual(partial.parts, first.parts);
  for (let i = 0; i < 60; i++) draw();
  await new Promise(resolve => setImmediate(resolve));
  const retry = admitted.find(mesh => shadows.includes(mesh) && !mesh.castShadow);
  assert.ok(retry && retry !== cancelled, 'the cancelled caster has a fresh depth request');
  const pendingDepth = draw();
  assert.equal(pendingDepth.calls, partial.calls, 'the replacement also waits for its own shadow');
  assert.deepEqual(pendingDepth.parts, first.parts);
  retry.castShadow = true;
  const ready = draw();
  assert.ok(ready.calls < partial.calls, 'renewed demand retries the interrupted range');
  assert.deepEqual(ready.parts, first.parts);
  for (const [id, root] of owner._meshes) root.userData.updateRuntimeState(state.entities.get(id), 5 + id);
  const next = draw();
  assert.notDeepEqual(next.parts, first.parts);
  getLoadSession(state).holds.graphPublicationFrozen = true;
  assert.deepEqual(next.parts, draw().parts);
});

test('Swarm Kestrel and Wasps keep the released parts, paint, private joints and a single struck hull', async t => {
  const { owner, state, scene, bind, draw } = liveScene(t);
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async path => /^\/assets\/background\/foundry-light-bake\.(bin|json)$/.test(path)
    ? new Response(readFileSync(new URL('..' + path, import.meta.url))) : new Response('', { status: 404 });
  t.after(() => { globalThis.fetch = previousFetch; });
  const hall = owner._foundrySet = createFoundrySet(new THREE.Scene(), {
    renderer: { initTexture() {} }, loadPart: async () => null, loadDeckTexture: async () => new THREE.Texture(),
  });
  t.after(() => hall.dispose());
  await hall.ready;
  const kits = new Map([['hull', [await loadHull(t, 'kestrel'), await loadHull(t, 'ashline-dart')]]]);
  const ships = [];
  for (let id = 1; id <= 5; id++) {
    const player = id === 1;
    const ship = { id, type: 'ship', team: player ? 0 : 1, isPlayer: player, alive: true, hullMax: 100, hull: 100,
      radius: 12, occupantGeneration: 10 + id, pos: { x: 40 * id, y: 0, z: id }, vel: { x: 0, y: 0, z: 0 },
      data: player ? { defId: 'ship_kestrel' } : { defId: 'ship_wasp', lootTableId: 'wasp_swarmer' } };
    const boundary = new THREE.Group();
    boundary.userData.kind = 'ship';
    const { root } = buildComposedShip(ship, kits, scene, boundary, { requiredWholeShip: true });
    boundary.add(root);
    boundary.position.copy(ship.pos);
    bind(ship, boundary);
    ships.push(boundary);
  }
  const load = getLoadSession(state);
  load.holds.graphPublicationFrozen = true;
  const ticket = owner._crowdDraw.prepareHulls([{ root: ships[0] }, { root: ships[1], count: 4 }], { foundry: hall });
  await ticket.ready;
  const staged = new Set(scene.children.filter(m => m.isInstancedMesh || m.isBatchedMesh));
  const warm = crowdProgramLayouts(ships, { foundry: hall });
  t.after(() => warm.dispose());
  const recipe = mesh => {
    const shader = { ...THREE.ShaderLib.standard, uniforms: {} };
    mesh.material.onBeforeCompile(shader);
    return [!!mesh.isBatchedMesh, mesh.material.customProgramCacheKey(), shader.vertexShader, shader.fragmentShader].join('|');
  };
  const warmed = new Set(warm.draws.map(recipe));
  draw(); // the round tints the bound ships before submission
  load.holds.graphPublicationFrozen = false;
  const joint = ships[0].getObjectByName('MOTION_KESTREL_IRIS_2');
  const hull = ships[1].getObjectByName('LOD0_MOTION_HULL_CORE_Hull');
  const wing = ships[2].getObjectByName(hull.name);
  const original = hull.material;
  assert.ok(joint && hull && wing);
  assert.ok(original.customProgramCacheKey().includes(FOUNDRY_BODY_LIGHT_PROGRAM));
  const compare = () => {
    load.holds.graphPublicationFrozen = true;
    const direct = draw();
    load.holds.graphPublicationFrozen = false;
    const submitted = draw();
    assert.deepEqual(submitted.parts, direct.parts);
    assert.ok(submitted.calls < direct.calls / 2);
    return [direct.calls, submitted.calls];
  };
  const [before, after] = compare();
  t.diagnostic('Kestrel and four Wasps, colour submissions ' + before + ' -> ' + after);
  const oldPose = joint.matrixWorld.clone();
  joint.rotation.y += 0.43;
  compare();
  assert.ok(!oldPose.equals(joint.matrixWorld));
  const carrier = scene.children.find(m => m.isInstancedMesh
    && m.geometry.attributes.position === hull.geometry.attributes.position);
  const playerBatch = scene.children.find(m => m.isBatchedMesh && m.name.startsWith('SF_Crowd_LOD0_'));
  assert.ok(staged.has(playerBatch) && staged.has(carrier), 'stored-light admission matches the tinted live fitting');
  const shader = { ...THREE.ShaderLib.standard, uniforms: {} };
  playerBatch.material.onBeforeCompile(shader);
  assert.ok(shader.uniforms.foundryLayers && playerBatch._finishTexture.isDataTexture);
  assert.ok(shader.vertexShader.includes('texelFetch(batchingFinishTexture'));
  assert.equal(shader.uniforms.batchingFinishTexture, undefined, 'the finish sampler belongs to the batch');
  assert.ok(warmed.has(recipe(playerBatch)), 'the opening roster warms the Foundry multi-draw finish');
  assert.ok(warmed.has(recipe(carrier)), 'the opening roster warms the instanced Wasp finish');
  // A private part changing material can move a dense slot. Identify each
  // Wasp by the pose actually submitted, independent of carrier order.
  const lightAt = (leaf, batch = carrier) => {
    const paint = batch.geometry.attributes.sfBodyLight;
    const pose = leaf.matrixWorld.elements.map(Math.fround);
    const matrix = new THREE.Matrix4();
    for (let i = 0; i < batch.count; ++i) {
      batch.getMatrixAt(i, matrix);
      if (matrix.elements.every((v, j) => v === pose[j])) return paint.getX(i);
    }
    assert.fail('the fitted Wasp hull must have a submitted pose');
  };
  const initial = lightAt(hull);
  const unstruck = lightAt(wing);
  hullHitFlashBook.noteHit(2, 3, 1, 12);
  assert.ok(syncHullHitFlash(2, ships[1], 3) > 0);
  draw();
  assert.equal(hull.material, original, 'no per-ship flash clone on a resident part');
  assert.ok(lightAt(hull) > initial);
  assert.equal(lightAt(wing), unstruck, 'the other Wasp keeps its resting finish');
  syncHullHitFlash(2, ships[1], 4);
  draw();
  assert.equal(lightAt(hull), initial);

  const plate = ships[0].getObjectByName('LOD0_MOTION_KESTREL_IRIS_2_MechanicalDark');
  const pilot = state.entities.get(1);
  const fitted = ships[0].children[0];
  const privateFinish = plate.material;
  const privateShader = { ...THREE.ShaderLib.standard, uniforms: {} };
  privateFinish.onBeforeCompile(privateShader);
  assert.ok(privateShader.uniforms.foundryLayers && privateShader.uniforms.sfBreakFrame);
  assert.equal(plate.layers.mask, 0, 'the unbroken moving plate is in the shared fitting');
  pilot.hullMax = 100;
  pilot.hull = 55;
  fitted.userData.updateDamageState(pilot, 5);
  draw();
  assert.equal(plate.layers.mask, 1, 'the first scarred frame returns to its own draw');
  assert.ok(plate.material === privateFinish, 'the prepared private finish stays installed');
  assert.equal(privateShader.uniforms.sfBreakTier.value, 1);
  pilot.hull = 100;
  fitted.userData.updateDamageState(pilot, 6);
  draw();
  assert.equal(plate.layers.mask, 0, 'repair returns the moving plate to its shared fitting');
  assert.equal(privateShader.uniforms.sfBreakTier.value, 0);

  const wasp = ships[1].children[0];
  const weapon = wasp.getObjectByName('AttackCarriage_wasp_swarmer');
  const sibling = ships[2].getObjectByName(weapon.name);
  const intact = sibling.geometry;
  assert.equal(weapon.geometry, intact);
  const home = weapon.matrixWorld.clone();
  assert.ok(owner._crowdDraw.shares(weapon) && owner._crowdDraw.shares(sibling));
  wasp.userData.hull.userData.setAttackStroke(1);
  compare();
  assert.ok(!home.equals(weapon.matrixWorld));
  assert.ok(owner._crowdDraw.shares(weapon), 'a windup can move without leaving the shared draw');
  const enemy = state.entities.get(2);
  enemy.hullMax = 100;
  enemy.hull = 7;
  wasp.userData.updateDamageState(enemy, 7);
  compare();
  // Each tier now has a batchable index prefix. A change on one hull
  // must draw only the survivors without shortening its intact siblings.
  const broken = weapon.geometry;
  assert.ok(owner._crowdDraw.shares(weapon));
  assert.ok(broken.index.count > 0 && broken.index.count < intact.index.count);
  assert.equal(broken.attributes.position, intact.attributes.position);
  assert.deepEqual(broken.index.array, intact.index.array.subarray(0, broken.index.count));
  assert.equal(sibling.geometry, intact);
  assert.ok(owner._crowdDraw.shares(sibling));
  enemy.hull = 100;
  wasp.userData.updateDamageState(enemy, 8);
  compare();
  assert.equal(weapon.geometry, intact);
  assert.ok(owner._crowdDraw.shares(weapon));

  // Move a full group across every carriage threshold without dropping
  // its other seats. An actor refit always replaces the root's body table.
  const group = ships.slice(1);
  const levels = [55, 25, 7, 100];
  let refits = 0;
  for (const level of levels) {
    const tables = group.map(root => root.sfBody);
    for (const [i, root] of group.entries()) {
      const entity = state.entities.get(i + 2);
      entity.hull = level;
      root.children[0].userData.updateDamageState(entity, 9);
      root.position.z += 0.5;
    }
    const submitted = draw();
    for (const [i, root] of group.entries()) {
      assert.ok(tables[i] && root.sfBody);
      if (root.sfBody !== tables[i]) refits++;
      assert.equal(root.getObjectByName(weapon.name).layers.mask, 0);
    }
    load.holds.graphPublicationFrozen = true;
    assert.deepEqual(submitted.parts, draw().parts);
    load.holds.graphPublicationFrozen = false;
    draw();
  }
  t.diagnostic('Wasp damage and repair, ' + (levels.length * group.length) + ' tier changes, ' + refits + ' whole-ship refits');
  assert.equal(refits, 0);

  // A strike stays with its weapon when two siblings share a new tier.
  const table = ships[1].sfBody;
  hullHitFlashBook.noteHit(2, 10, 1, 12);
  assert.ok(syncHullHitFlash(2, ships[1], 10) > 0);
  for (const id of [2, 3]) {
    const target = state.entities.get(id);
    target.hull = 25;
    ships[id - 1].children[0].userData.updateDamageState(target, 10);
  }
  draw();
  const hitBatch = scene.children.find(m => m.visible && m.isInstancedMesh && m.geometry.index === weapon.geometry.index);
  assert.ok(hitBatch && lightAt(weapon, hitBatch) > lightAt(sibling, hitBatch));
  syncHullHitFlash(2, ships[1], 11);
  weapon.visible = false;
  draw();
  enemy.hull = 7;
  wasp.userData.updateDamageState(enemy, 11);
  draw();
  weapon.visible = true;
  compare();
  assert.ok(ships[1].sfBody === table, 'a hidden tier change rejoins without refitting');

  // A changed shadow policy still requires a full rebind, even on repair.
  weapon.castShadow = !weapon.castShadow;
  enemy.hull = 100;
  wasp.userData.updateDamageState(enemy, 12);
  draw();
  assert.ok(ships[1].sfBody !== table);
  compare();
  const rebound = ships[1].sfBody;
  weapon.geometry = intact.clone();
  draw();
  assert.ok(ships[1].sfBody !== rebound, 'a replacement outside the certified views still refits');
});

test('a planned Wasp cohort and a dressed boss reuse their actual admitted fittings through retirement', async t => {
  const kits = new Map([['hull', [await loadHull(t, 'ashline-dart'), await loadHull(t, 'manifold-warden')]]]);
  const linked = new Map();
  const { owner, scene, state, bind, draw } = liveScene(t, null, async mesh => {
    linked.set(mesh, mesh.geometry);
    mesh.userData.sfAdmittedOnce = true;
  });
  owner._shadowDepthEnabled = () => false;
  state.run = { kind: 'survival', ruleset: 'swarm', arenaId: CRYO_BOSS_ROLE.law, seed: 42, wave: 1,
    telemetry: {}, modifiers: [], arenaMutators: [] };
  const boss = CRYO_BOSS_ROLE.hullId;
  const wasp = 'wasp_swarmer';
  function fit(spec) {
    const boundary = new THREE.Group();
    boundary.userData.kind = 'ship';
    boundary.add(buildComposedShip(spec, kits, scene, boundary, { requiredWholeShip: true }).root);
    return boundary;
  }
  // Use the production wave listener, recipe selection and roster drain.
  // The fixture supplies the decoded kits instead of network and GPU work.
  const witnesses = [];
  owner.vf = { build(spec) {
    if (spec.type !== 'ship' || ![boss, wasp].includes(spec.data.lootTableId)) return null;
    const root = fit(spec);
    witnesses.push(spec);
    return root;
  } };
  owner._rosterPrewarmIds = new Set();
  owner._rosterPrewarmWeaponIds = new Set();
  owner._rosterPrewarmPending = new Set();
  owner._rosterPrewarmRoots = [];
  owner._advanceFoundryRoster({ wave: 1, plan: {
    mode: 'swarm', swarm: { concurrent: 20, roster: [] },
    schedule: [{ enemyId: wasp, count: 11 }, { enemyId: boss, count: 1, role: 'elite' },
      { enemyId: wasp, count: 8 }],
  } });
  await Promise.all([...owner._rosterPrewarmPending]);
  assert.ok(witnesses.some(s => s.data.bossDressing?.kind === CRYO_BOSS_ROLE.id));
  assert.ok([...linked.keys()].some(m => m.isBatchedMesh), 'the actual multi-part fitting was packed');
  assert.ok([...linked.keys()].some(m => m.isInstancedMesh && m.instanceMatrix.count >= 19));
  const staged = linked.size;
  for (let i = 0; i < 128; i++) draw();
  const spawn = (id, enemy) => {
    const ship = { ...makeSwarmStockVisualSpec(enemy), id, occupantGeneration: id, alive: true };
    if (enemy === boss) ship.data.bossDressing = { kind: CRYO_BOSS_ROLE.id, law: CRYO_BOSS_ROLE.law };
    const root = fit(ship);
    syncShadowCasterPolicy(root, 'lod0', { allowCast: id % 2 === 0 });
    root.position.x = id;
    bind(ship, root);
  };
  for (let i = 10; i < 29; i++) spawn(i, wasp);
  spawn(30, boss);
  // After upload the batch alone owns its packed copy. No CPU refill may
  // be needed at first display even when package attributes have retired.
  const sources = new Set();
  for (const root of owner._meshes.values()) root.traverse(node => {
    if (node.isMesh) sources.add(node.geometry);
  });
  const detached = [...sources].find(g => detachPackageGeometry(g, owner.renderer));
  assert.ok(detached);
  function check() {
    getLoadSession(state).holds.graphPublicationFrozen = true;
    const direct = draw();
    getLoadSession(state).holds.graphPublicationFrozen = false;
    const submitted = draw();
    assert.deepEqual(submitted.parts, direct.parts);
    assert.ok(submitted.calls < direct.calls);
    assert.equal(linked.size, staged, 'no new admission on display');
    owner._crowdDraw.visitSubmitted((_, mesh) => assert.equal(linked.get(mesh), mesh.geometry));
  }
  check();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(linked.size, staged, 'no deferred first-frame links');
  assert.ok(isPackageGeometryDetached(detached), 'the draw never requested a refill');
  for (let id = 10; id < 20; id++) {
    const root = owner._meshes.get(id);
    owner._crowdDraw.release(root, id);
    root.removeFromParent();
    owner._meshes.delete(id);
  }
  check();
  owner._releaseHullRoster();
  check();
});

test('only admitted rows borrow layers and a failed resize hands an unavailable draw back once', async t => {
  let reject;
  const carriers = [];
  const { bind, draw, scene } = liveScene(t, mesh => {
    carriers.push(mesh);
    if (carriers.length === 2) return new Promise((_, fail) => { reject = fail; });
  });
  const geometry = new THREE.BoxGeometry(), material = new THREE.MeshStandardMaterial();
  function spawn(id) {
    const root = new THREE.Group();
    const leaf = new THREE.Mesh(geometry, material);
    leaf.layers.enable(3);
    leaf.castShadow = true;
    root.position.x = id;
    root.add(leaf);
    bind({ id, type: 'wreck', occupantGeneration: 1, pos: root.position, data: {} }, root);
    return leaf;
  }
  const first = spawn(200);
  const writes = [];
  let mask = first.layers.mask;
  Object.defineProperty(first.layers, 'mask', {
    get() { return mask; }, set(value) { writes.push(value); mask = value; },
  });
  assert.equal(draw().calls, 1);
  assert.equal(draw().calls, 1);
  assert.deepEqual(writes, [], 'a lone direct row never lends its layers');
  spawn(201);
  assert.equal(draw().calls, 1);
  const [resident] = carriers;
  assert.equal(resident.layers.mask, 9);
  assert.equal(resident.count, 2);
  draw();
  assert.deepEqual(writes, [0]);
  let overflow;
  for (let id = 202; id <= 216; ++id) overflow = spawn(id);
  const pending = draw();
  assert.equal(pending.calls, 2);
  assert.equal(pending.parts.length, 17);
  assert.equal(resident.count, 16);
  assert.equal(overflow.layers.mask, 9);
  assert.deepEqual(writes, [0], 'the resident keeps ownership during growth');
  reject(new Error('replacement admission cancelled'));
  await Promise.resolve();
  assert.equal(carriers[1].parent, null);
  assert.deepEqual(draw(), pending, 'the failed replacement never takes a slot');
  resident.castShadow = false;
  const direct = draw();
  assert.equal(direct.calls, 17);
  assert.equal(first.parent.sfBody.draws.length, 1, 'loss of admission restores the direct submission list');
  assert.deepEqual(direct.parts, pending.parts);
  assert.deepEqual(draw(), direct);
  assert.deepEqual(writes, [0, 9], 'loss of the shadow gate returns the original mask once');
  resident.castShadow = true;
  assert.deepEqual(draw(), pending);
  const fragment = new THREE.Group();
  scene.add(fragment);
  fragment.add(first);
  assert.equal(first.layers.mask, 9, 'a new parent immediately inherits the authored layers');
  draw();
  assert.deepEqual(writes, [0, 9, 0, 9]);
});

test('cancel, overflow and a shadow refit leave exactly one owner per fitted draw', async t => {
  const carriers = [];
  let settle;
  const { owner, draw, bind, state } = liveScene(t, mesh => {
    carriers.push(mesh);
    if (carriers.length === 1) return new Promise(resolve => { settle = resolve; });
  });
  const crowd = owner._crowdDraw;
  const part = new THREE.BoxGeometry();
  const paint = new THREE.MeshStandardMaterial();
  const model = new THREE.Group();
  model.add(new THREE.Mesh(part, paint), new THREE.Mesh(part, paint));
  model.children[1].position.x = 1;
  const aborted = crowd.prepareHulls([{ root: model, count: 4 }]);
  aborted.release();
  assert.equal(carriers[0].parent, null);
  const ticket = crowd.prepareHulls([{ root: model, count: 2 }, { root: model.clone(), count: 1 }]);
  await ticket.ready;
  settle();
  await aborted.ready;
  const resident = carriers[1];
  assert.equal(resident.instanceMatrix.count, 6);
  assert.equal(resident.geometry.attributes.position, part.attributes.position);
  for (let id = 1; id <= 4; id++) {
    const root = model.clone();
    root.position.x = id * 4;
    bind({ id, type: 'ship', occupantGeneration: id, pos: root.position, data: {} }, root);
  }
  const compare = () => {
    getLoadSession(state).holds.graphPublicationFrozen = true;
    const direct = draw();
    getLoadSession(state).holds.graphPublicationFrozen = false;
    const actual = draw();
    assert.equal(actual.parts.length, 8);
    assert.deepEqual(actual.parts, direct.parts);
    return actual;
  };
  assert.equal(compare().calls, 3, 'the last pair stays direct');
  assert.equal(resident.count, 6);
  assert.equal(carriers.length, 2, 'a pinned cohort does not resize inside the draw');
  const refit = owner._meshes.get(2);
  refit.children[0].castShadow = true;
  refit.children[1].castShadow = true;
  const updated = crowd.prepareHulls([{ root: refit }]);
  await updated.ready;
  assert.equal(carriers[2].castShadow, true);
  assert.equal(compare().calls, 2);
  assert.equal(resident.count, 6);
  assert.equal(carriers[2].count, 2);
  crowd.contextLost();
  assert.ok(carriers.every(m => !m.parent));
  ticket.release();
  updated.release();
});

// A Swarm hull step whose roster family is still decoding when its window
// closes. The settled families reserve; the late one grows live as before.
function rosterStep(t) {
  const carriers = [];
  const { owner, state } = liveScene(t, mesh => { carriers.push(mesh); });
  const paint = new THREE.MeshStandardMaterial();
  const ship = geometry => {
    const root = new THREE.Group();
    root.add(new THREE.Mesh(geometry, paint));
    return root;
  };
  const settledPart = new THREE.BoxGeometry();
  const decodingPart = new THREE.SphereGeometry();
  const settled = ship(settledPart);
  const decoding = ship(decodingPart);
  state.run = { kind: 'survival', ruleset: 'swarm', arenaId: CRYO_BOSS_ROLE.law, seed: 42, wave: 1,
    telemetry: {}, modifiers: [], arenaMutators: [] };
  owner._rosterPrewarmRoots = [settled, decoding];
  owner._plannedHulls = { wave: 1, plan: { mode: 'swarm', swarm: { concurrent: 9, roster: [] },
    schedule: [{ enemyId: 'wasp_swarmer', count: 6 }, { enemyId: 'late_family', count: 3 }] } };
  // The production witness note, as the roster cook and the bounded warm call it.
  owner._noteHullWitness(settled, settled, { type: 'ship', data: { lootTableId: 'wasp_swarmer' } }, Promise.resolve());
  owner._noteHullWitness(decoding, decoding, { type: 'ship', data: { lootTableId: 'late_family' } }, new Promise(() => {}));
  const reserved = part => carriers.some(m => m.geometry.attributes.position === part.attributes.position);
  return { owner, carriers, reserved, settledPart, decodingPart };
}

test('the hull step reserves the settled families and ends at its deadline', { timeout: 10000 }, async t => {
  const { owner, reserved, settledPart, decodingPart } = rosterStep(t);
  const started = performance.now();
  await owner._prepareHullRoster(() => true, async () => {}, { waitMs: 100 });
  assert.ok(performance.now() - started < 2000, 'a roster chain past the cook settle cap cannot hold loading');
  assert.ok(owner._hullRoster, 'the families that finished keep their reservation');
  assert.ok(reserved(settledPart));
  assert.equal(reserved(decodingPart), false, 'a family still decoding is left to live growth');
  owner._releaseHullRoster();
});

test('Back ends the hull step wait at once', { timeout: 10000 }, async t => {
  const { owner, carriers } = rosterStep(t);
  let active = true;
  const step = owner._prepareHullRoster(() => active, async () => {}, { waitMs: 60000 });
  await new Promise(resolve => setTimeout(resolve, 20));
  active = false;
  const cancelled = performance.now();
  await step;
  assert.ok(performance.now() - cancelled < 1000, 'the cook wait sees the cancel within one slice');
  assert.ok(!owner._hullRoster);
  assert.equal(carriers.length, 0);
});

test('prepareHulls keeps the seats it got, counts the refused ones and hands those back', async t => {
  let refuse = false;
  const { owner } = liveScene(t, () => {
    if (refuse) return Promise.reject(new Error('seat refused'));
  });
  const crowd = owner._crowdDraw;
  const paint = new THREE.MeshStandardMaterial();
  const model = new THREE.Group();
  model.add(new THREE.Mesh(new THREE.BoxGeometry(), paint));

  refuse = true;
  const refused = crowd.prepareHulls([{ root: model, count: 2 }]);
  assert.equal(await refused.ready, false, 'a refused admission is not ready');
  assert.deepEqual([refused.required, refused.drawable, refused.refused], [1, 0, 1]);
  refused.release();

  refuse = false;
  const seated = crowd.prepareHulls([{ root: model, count: 2 }]);
  assert.equal(await seated.ready, true, 'an admitted seat is ready');
  assert.deepEqual([seated.required, seated.drawable, seated.refused], [1, 1, 0]);

  // One refused ship type does not throw away the seats that did arrive.
  refuse = true;
  const other = new THREE.Group();
  other.add(new THREE.Mesh(new THREE.SphereGeometry(), paint));
  const mixed = crowd.prepareHulls([{ root: model, count: 2 }, { root: other, count: 2 }]);
  assert.equal(await mixed.ready, true, 'the admitted seats are kept');
  assert.deepEqual([mixed.required, mixed.drawable, mixed.refused], [2, 1, 1]);
  mixed.release();
  seated.release();
});

test('the hull window holds a full surge of a streamed ship type on top of its scheduled ships', async t => {
  const { owner, carriers, settledPart } = rosterStep(t);
  // The schedule fills every seat, so only the surge can ask for more than the 12 scheduled Wasps.
  owner._plannedHulls.plan = { mode: 'swarm', swarm: { concurrent: 40, roster: [{ enemyId: 'wasp_swarmer', weight: 1 }] },
    schedule: [{ enemyId: 'wasp_swarmer', count: 12 }, { enemyId: 'late_family', count: 28 }] };
  await owner._prepareHullRoster(() => true, async () => {}, { waitMs: 100 });
  assert.ok(owner._hullRoster, 'the settled families keep their reservation');
  const carrier = carriers.find(m => m.geometry.attributes.position === settledPart.attributes.position);
  assert.ok(carrier, 'the wasp carrier staged');
  const capacity = carrier.maxInstanceCount ?? carrier.instanceMatrix.count;
  assert.ok(capacity >= 19, `the carrier holds the schedule and a surge, holds ${capacity}`);
  owner._releaseHullRoster();
});

test('a hung carrier admission returns its sector reservation to live growth', { timeout: 10000 }, async t => {
  const carriers = [];
  let hang = false;
  const { owner, state, scene, bind, draw } = liveScene(t, mesh => {
    carriers.push(mesh);
    if (hang) return new Promise(() => {});
  });
  const part = new THREE.BoxGeometry();
  const paint = new THREE.MeshStandardMaterial();
  const model = new THREE.Group();
  model.add(new THREE.Mesh(part, paint), new THREE.Mesh(part, paint));
  model.children[1].position.x = 1;
  const stock = new Map([['a', new WeakRef(model)], ['b', new WeakRef(model.clone())]]);
  const sector = { lease: { isActive: () => true }, hulls: {
    stock, ticket: null, pending: null,
    release() { this.pending?.release(); this.ticket?.release(); this.pending = this.ticket = null; },
  } };
  owner._adventureSector = sector;
  state.run = { kind: 'adventure' };
  // Approach reserves the first two; arrival stages more and its link hangs.
  await prepareSectorHulls(owner, sector, () => true, async () => {});
  assert.ok(sector.hulls.ticket, 'the approach reservation holds');
  const approach = carriers.length;
  hang = true;
  stock.set('c', new WeakRef(model.clone()));
  stock.set('d', new WeakRef(model.clone()));
  const started = performance.now();
  await prepareSectorHulls(owner, sector, () => true, async () => {}, { budgetMs: 100 });
  hang = false;
  assert.ok(performance.now() - started < 2000, 'a hung link cannot hold the sector arrival');
  assert.ok(carriers.length > approach, 'the arrival staged the larger carriers');
  assert.equal(sector.hulls.ticket, null, 'a window that ran out of time pins nothing');
  assert.equal(sector.hulls.pending, null);
  assert.ok(carriers.every(m => !m.parent), 'the hung reservation retires with its pins');
  const staged = carriers.length;
  for (let id = 1; id <= 6; id++) {
    const root = model.clone();
    root.position.x = id * 4;
    bind({ id, type: 'ship', occupantGeneration: id, pos: root.position, data: {} }, root);
  }
  for (let i = 0; i < 8; i++) draw();
  assert.ok(carriers.length > staged && carriers.at(-1).parent === scene, 'the claimed traffic grows its own carrier');
});

test('DRAW11 cold, submitted and overflow hull hits survive admission, refit and dense slot reuse', async t => {
  const scene = new THREE.Scene(), camera = new THREE.Camera();
  const geometry = new THREE.BoxGeometry();
  const steel = new THREE.MeshStandardMaterial({ emissive: 0x241508, emissiveIntensity: .4 });
  const pending = [];
  const crowd = createCrowdDraw(scene, {
    onMeshCreated: () => new Promise(resolve => pending.push(resolve)),
  });
  t.after(() => { crowd.dispose(); geometry.dispose(); steel.dispose(); });
  const roots = [];
  function add(id) {
    const root = new THREE.Group();
    root.userData.presentationOccupantGeneration = id;
    root.position.x = id;
    root.add(new THREE.Mesh(geometry, steel));
    roots.push(root);
    scene.add(root);
    crowd.bind(root, null, id, id, 'ship');
    return root;
  }
  function draw(count) {
    assert.equal(crowd.sync(roots).instances, count);
    try { return submissions(scene, camera).parts; }
    finally { crowd.finish(); }
  }
  for (let i = 0; i < 16; i++) add(600 + i);
  const first = roots[0], base = draw(0);
  const coldFinish = first.children[0].material;
  assert.notEqual(coldFinish, steel);
  for (const strength of [.3, .5, .8]) hullHitFlashBook.noteHit(600, 9, strength, 600);
  assert.ok(syncHullHitFlash(600, first, 9, true) > 0);
  assert.equal(first.children[0].material, coldFinish, 'cold handoff needs no second private material');
  const cold = draw(0);
  assert.equal(cold.filter(part => !base.includes(part)).length, 1);
  pending.shift()();
  await Promise.resolve();
  assert.deepEqual(draw(16), cold);
  assert.equal(first.children[0].material, steel);
  const last = add(616);
  const before = draw(16);
  for (const id of [600, 616]) {
    hullHitFlashBook.noteHit(id, 10, .5, id);
    hullHitFlashBook.noteHit(id, 10, 1, id);
    syncHullHitFlash(id, roots[id - 600], 10, true);
  }
  const peak = draw(16);
  assert.equal(peak.filter(part => !before.includes(part)).length, 2, 'only the two burst targets change');
  assert.equal(first.children[0].material, steel);
  assert.notEqual(last.children[0].material, steel);
  for (const id of [600, 616]) syncHullHitFlash(id, roots[id - 600], 10.06, true);
  const fading = draw(16);
  assert.equal(fading.filter(part => !peak.includes(part)).length, 2);
  pending.shift()();
  await Promise.resolve();
  assert.deepEqual(draw(17), fading);
  assert.equal(last.children[0].material, steel);
  const replacement = new THREE.Mesh(geometry, steel);
  last.remove(last.children[0]);
  last.add(replacement);
  assert.deepEqual(draw(17), fading, 'refit keeps the current sample without a second hit');
  // Retire the damaged first slot while the tail is clean. Keep the
  // same root and numeric ID for the next generation.
  assert.equal(syncHullHitFlash(616, last, 10.13, true), 0);
  hullHitFlashBook.noteHit(600, 10.13, .5, 600);
  syncHullHitFlash(600, first, 10.13, true);
  const justFirst = draw(17);
  assert.equal(justFirst.filter(part => !base.includes(part)).length, 2);
  crowd.release(first);
  scene.remove(first);
  roots.shift();
  const survivors = draw(16);
  assert.equal(survivors.filter(part => !justFirst.includes(part)).length, 0, 'tail inherits no light');
  first.userData.presentationOccupantGeneration = 800;
  scene.add(first);
  roots.push(first);
  crowd.bind(first, null, 600, 800, 'ship');
  assert.equal(syncHullHitFlash(600, first, 10.14, true), 0);
  const resting = draw(17);
  assert.equal(resting.filter(part => !base.includes(part)).length, 1, 'only the added hull differs');
  assert.equal(steel.emissive.getHex(), 0x241508);
});

test('a hit stays on the last arrival while the resident carrier grows', async t => {
  let admit;
  const { bind, draw } = liveScene(t, mesh => {
    if (mesh.instanceMatrix.count > 16) return new Promise(resolve => { admit = resolve; });
  });
  const plate = new THREE.BoxGeometry();
  const steel = new THREE.MeshStandardMaterial();
  let last;
  for (let id = 101; id <= 117; id++) {
    last = new THREE.Group();
    last.position.x = id;
    last.add(new THREE.Mesh(plate, steel));
    bind({ id, type: 'wreck', occupantGeneration: id, pos: { x: id, y: 0, z: 0 },
      data: { salvageId: 'scrap-' + id } }, last);
    if (id === 116) assert.equal(draw().calls, 1);
  }
  const resting = draw();
  assert.equal(resting.calls, 2);
  hullHitFlashBook.noteHit(117, 7, 1, 117);
  assert.ok(syncHullHitFlash(117, last, 7) > 0);
  const growing = draw();
  assert.notDeepEqual(growing.parts, resting.parts);
  assert.equal(last.children[0].material, steel, 'restore the source after the pass');
  admit();
  await Promise.resolve();
  const ready = draw();
  assert.equal(ready.calls, 1);
  assert.deepEqual(ready.parts, growing.parts, 'admission preserves the exact hit colour and pose');
  syncHullHitFlash(117, last, 8);
  assert.deepEqual(draw().parts, resting.parts);
});

test('live torpedo bodies batch with independent arming light and attached transparent exhausts', t => {
  const { state, bind, draw } = liveScene(t);
  const factory = createVisualFactory();
  const tracker = createProjectileMotionTracker();
  const tips = [];
  for (let i = 0; i < 3; i++) {
    const entity = { id: i + 2, type: 'projectile', team: 2, radius: 1.2, spawnTime: i * .05,
      pos: { x: 40 + i * 14, y: 0, z: i }, data: { kind: 'missile', weaponId: 'wpn_torpedo_l' } };
    const root = factory.build(entity);
    root.position.copy(entity.pos);
    bind(entity, root);
    tracker.updateProjectileMotion(entity, root, 0.11, 1 / 60);
    tips.push(root.userData.warhead);
  }
  assert.notEqual(tips[0].material.emissiveIntensity, tips[2].material.emissiveIntensity);
  const load = getLoadSession(state);
  load.holds.graphPublicationFrozen = true;
  const originals = draw();
  load.holds.graphPublicationFrozen = false;
  const submitted = draw();
  assert.ok(submitted.calls < originals.calls);
  assert.deepEqual(submitted.parts, originals.parts);
});

test('DRAW-8 keeps stationary wreck poses resident and rewrites only a translated row or changed finish', t => {
  const plate = new THREE.BoxGeometry(4, 2, 6);
  const steel = new THREE.MeshStandardMaterial({ color: 0x8899aa, emissive: 0x112233,
    emissiveIntensity: 0.25, roughness: 0.6, metalness: 0.3 });
  let carrier = null;
  const { state, bind, draw } = liveScene(t, mesh => {
    if (mesh.isInstancedMesh && mesh.geometry.attributes.position === plate.attributes.position) {
      mesh.userData.sfAdmittedOnce = true;
      carrier = mesh;
    }
  });
  const wrecks = [];
  for (let i = 0; i < 3; i++) {
    const root = new THREE.Group();
    root.userData.kind = 'wreck';
    root.position.x = (i - 1) * 24;
    const leaf = new THREE.Mesh(plate, steel);
    leaf.castShadow = true;
    leaf.receiveShadow = true;
    root.add(leaf);
    bind({ id: 20 + i, type: 'wreck', occupantGeneration: 5 + i, radius: 5,
      pos: { x: root.position.x, y: 0, z: 0 }, data: { salvageId: 'scrap-' + i } }, root);
    wrecks.push({ root, leaf });
  }
  const initial = draw();
  assert.ok(carrier);
  assert.equal(carrier.count, 3);
  let poseWrites = 0;
  const writeMatrix = carrier.setMatrixAt.bind(carrier);
  carrier.setMatrixAt = function (...args) { poseWrites++; return writeMatrix(...args); };
  const finish = carrier.geometry.attributes.sfBodyPaint.data;
  const versions = [carrier.instanceMatrix.version, finish.version];
  const repeated = draw();
  assert.deepEqual(repeated.parts, initial.parts);
  assert.deepEqual([carrier.instanceMatrix.version, finish.version], versions, 'no pose or finish upload on a clean frame');
  assert.equal(poseWrites, 0, 'an unchanged repeat draw rewrites no crowd pose');
  wrecks[1].root.position.x += 9;
  poseWrites = 0;
  const moved = draw();
  assert.equal(poseWrites, 1, 'translating only the middle body writes one pose');
  assert.notDeepEqual(moved.parts, repeated.parts);
  assert.equal(moved.parts.length, repeated.parts.length);
  poseWrites = 0;
  steel.emissive.setHex(0xdd4411);
  steel.emissiveIntensity = 1.25;
  const relit = draw();
  assert.equal(poseWrites, 0, 'a shared material change writes no pose');
  assert.notDeepEqual(relit.parts, moved.parts);
  const holds = getLoadSession(state).holds;
  holds.graphPublicationFrozen = true;
  const direct = draw();
  holds.graphPublicationFrozen = false;
  assert.deepEqual(relit.parts, direct.parts, 'the shared finish change reaches the submitted finish');
  draw();
  const detached = wrecks[0].leaf;
  detached.removeFromParent();
  assert.equal(detached.layers.mask, 1, 'the fractured plate is immediately available to a new owner');
  wrecks[1].root.add(detached);
  wrecks[2].leaf.geometry = new THREE.BoxGeometry(8, 2, 4);
  const changed = draw();
  holds.graphPublicationFrozen = true;
  const changedDirect = draw();
  holds.graphPublicationFrozen = false;
  assert.deepEqual(changed.parts, changedDirect.parts, 'fracture and replacement LOD keep their poses and shadows');
});

test('renderer retains per-life memberships through steady frames, rebase and same-ID birth', t => {
  const { owner, state, scene, bind, draw } = liveScene(t);
  owner.cam = null;
  const frame = owner._entityFrame;
  const plate = new THREE.BoxGeometry(4, 2, 6);
  const steel = new THREE.MeshStandardMaterial();
  const ship = { id: 30, type: 'ship', occupantGeneration: 1, alive: true, radius: 20,
    pos: { x: 3, y: 0, z: -2 }, data: {} };
  const shipRoot = new THREE.Group();
  shipRoot.userData.kind = 'ship';
  shipRoot.userData.hasContactShadow = true;
  shipRoot.add(new THREE.Mesh(plate, steel));
  shipRoot.position.set(3, 0, -2);
  bind(ship, shipRoot);
  const rock = { id: 31, type: 'asteroid', occupantGeneration: 1, alive: true, radius: 8,
    pos: { x: 10, y: 0, z: 0 }, data: {} };
  const rockRoot = new THREE.Group();
  const rockLeaf = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 0), steel);
  rockRoot.userData.asteroidInstanceBody = rockLeaf;
  rockRoot.add(rockLeaf);
  rockRoot.position.set(10, 0, 0);
  bind(rock, rockRoot);
  assert.deepEqual([...frame.byId.keys()], [30, 31], 'bind attaches one record per life');
  const shipRecord = frame.byId.get(30);
  const rockRecord = frame.byId.get(31);
  assert.deepEqual(frame.asteroids, [rockRecord], 'an asteroid caster is eligible at bind');

  const first = draw();
  const recordsList = frame.records;
  const steady = draw();
  assert.deepEqual(steady.parts, first.parts);
  assert.equal(frame.records, recordsList, 'steady frames keep the retained record list');
  assert.equal(frame.byId.get(30), shipRecord);
  assert.ok(frame.shipAux.includes(shipRecord));
  assert.ok(frame.asteroids.includes(rockRecord));
  assert.ok(shipRecord.contactShadow);
  assert.equal(shipRecord.renderDirty, false);

  // Camera cull: both records stay retained; only the colour-only memberships drop.
  beginRenderEntityFrame(frame);
  classifyRenderEntity(frame, ship, shipRoot, { viewCulled: true });
  classifyRenderEntity(frame, rock, rockRoot, { viewCulled: true });
  assert.equal(shipRecord.viewCulled, true);
  assert.ok(frame.asteroids.includes(rockRecord), 'offscreen caster stays eligible for shadows');
  assert.equal(frame.records.length, 0, 'culled actors leave the crowd input');
  assert.equal(frame.byId.get(ship.id), shipRecord);
  assert.equal(frame.byId.get(rock.id), rockRecord);
  assert.equal(frame.shipAux.length, 0);
  assert.deepEqual(frame.contactShadows, [shipRecord]);

  // Origin rebase shifts mesh-local roots and cached membership poses together.
  const shipX = shipRecord.x;
  const rockX = rockRecord.x;
  owner._applyFrameOriginRebase(60, -20);
  assert.equal(shipRoot.position.x, 3 + 60);
  assert.equal(rockRoot.position.x, 10 + 60);
  assert.equal(shipRecord.x, shipX + 60);
  assert.equal(rockRecord.x, rockX + 60);

  const rebased = draw();
  assert.ok(rebased.parts.length > 0);
  assert.equal(shipRecord.viewCulled, false);
  assert.deepEqual(frame.records.map((record) => record.id), [30, 31]);

  // Same-ID birth: release the old occupant, bind a new generation under the same ID.
  owner._unbindPresentationMesh(30, shipRoot, true);
  assert.equal(frame.byId.has(30), false, 'release detaches the old life');
  scene.remove(shipRoot);
  owner._meshes.delete(30);
  owner._presentationWorld.retire(30);
  const reborn = { id: 30, type: 'wreck', occupantGeneration: 2, alive: true, radius: 5,
    pos: { x: 5, y: 0, z: 0 }, data: { salvageId: 'new' } };
  const rebornRoot = new THREE.Group();
  rebornRoot.userData.kind = 'wreck';
  rebornRoot.position.set(5, 0, 0);
  rebornRoot.add(new THREE.Mesh(plate, steel));
  bind(reborn, rebornRoot);
  const rebornRecord = frame.byId.get(30);
  assert.notEqual(rebornRecord, shipRecord);
  assert.equal(frame.records.includes(shipRecord), false);
  assert.equal(frame.shipAux.includes(shipRecord), false);
  assert.equal(rebornRecord.shipAuxiliary, false);
  assert.equal(rebornRecord.authored, false);
  assert.equal(rebornRecord.visible, false, 'the new occupant starts unclassified');
  const born = draw();
  assert.ok(born.parts.length > 0);
  assert.deepEqual(frame.records.map((record) => record.id), [31, 30],
    'the replacement life appends after surviving lives without disturbing them');
  assert.ok(frame.asteroids.includes(rockRecord));
});

test('sliced crowd prewarming keeps distinct UV layouts and releases only temporary meshes', () => {
  const material = new THREE.MeshStandardMaterial({ color: 0x557799 });
  const geometry = new THREE.BoxGeometry(1, 2, 3);
  const altGeometry = geometry.clone();
  altGeometry.setAttribute('uv1', new THREE.BufferAttribute(new Float32Array(altGeometry.attributes.uv.count * 2), 2));
  const roots = [];
  for (let i = 0; i < 2; i++) {
    const inner = new THREE.Group();
    inner.add(new THREE.Mesh(geometry, material));
    const outer = new THREE.Group();
    outer.add(inner);
    roots.push(outer);
  }
  const alt = new THREE.Group();
  alt.add(new THREE.Mesh(altGeometry, material));
  roots.push(alt);
  const disposed = [];
  geometry.addEventListener('dispose', () => disposed.push('geometry'));
  altGeometry.addEventListener('dispose', () => disposed.push('altGeometry'));
  material.addEventListener('dispose', () => disposed.push('material'));
  const iterator = crowdProgramLayoutSteps(roots, { nodesPerSlice: 1 });
  let yields = 0, step;
  while (!(step = iterator.next()).done) yields++;
  assert.ok(yields > 0, 'planning yields at least one slice');
  const planned = step.value;
  const singles = planned.draws.filter(draw => draw.isInstancedMesh);
  const batches = planned.draws.filter(draw => draw.isBatchedMesh);
  const layout = draw => draw.geometry.attributes.uv1 ? 'uv1' : 'uv';
  assert.equal(singles.length, 2, 'duplicate compatible roots collapse to one InstancedMesh per layout');
  assert.equal(batches.length, 2, 'duplicate compatible roots collapse to one BatchedMesh per layout');
  assert.deepEqual(singles.map(layout).sort(), ['uv', 'uv1']);
  assert.deepEqual(batches.map(layout).sort(), ['uv', 'uv1']);
  planned.dispose();
  assert.deepEqual(disposed, [], 'disposal keeps original geometries and material');
  assert.equal(roots[0].children[0].children[0].geometry, geometry);
  assert.equal(roots[2].children[0].geometry, altGeometry);
  assert.equal(roots[0].children[0].children[0].material, material);
  let releases = 0;
  const clone = material.clone;
  material.clone = function () {
    const copy = clone.call(this);
    copy.addEventListener('dispose', () => ++releases);
    return copy;
  };
  const interrupted = crowdProgramLayoutSteps([roots[0].children[0].children[0], alt], { nodesPerSlice: 1 });
  assert.equal(interrupted.next().done, false);
  interrupted.return();
  assert.equal(releases, 2, 'a superseded pass releases the instanced and batched carrier materials of its first pair');
  assert.deepEqual(disposed, [], 'a superseded pass never disposes a borrowed source');
  material.dispose();
  geometry.dispose();
  altGeometry.dispose();
});

test('fitted player beside three different traffic hulls seats count-one surfaces through recoil, refit, fracture and culling', async t => {
  const kits = new Map([['hull', await Promise.all([
    loadHull(t, 'kestrel'),
    loadHull(t, 'ashline-dart'),
    loadHull(t, 'ashline-rig'),
    loadHull(t, 'helios-cradle'),
  ])]]);
  const trafficRows = adventureTrafficVisualReserveRows(sector, representativeCombatActorRecipe);
  const heliosTemplate = trafficRows
    .map(row => row.exemplar)
    .find(e => wholeShipVisualForEntity(e).file === 'wholeships/helios_cradle.glb');
  assert.ok(heliosTemplate);

  const admitted = [];
  const shadows = [];
  const { owner, state, scene, bind, draw } = liveScene(t, null, (mesh, options) => {
    assert.ok(options.isActive());
    mesh.userData.sfAdmittedOnce = true;
    admitted.push(mesh);
  });
  owner._keyLight = new THREE.DirectionalLight();
  owner._shadowDepthEnabled = () => true;
  owner._queueShadowDepthStage = mesh => shadows.push(mesh);
  state.run = { kind: 'adventure' };

  const specs = [
    {
      label: 'player',
      allowCast: true,
      entity: {
        id: 1, type: 'ship', team: 0, isPlayer: true, alive: true, radius: 12, occupantGeneration: 11,
        pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 },
        data: { defId: 'ship_kestrel', decalId: 'reach_tag' },
      },
    },
    {
      label: 'ashline-dart',
      allowCast: true,
      entity: {
        id: 2, type: 'ship', team: 2, alive: true, radius: 12, occupantGeneration: 12,
        pos: { x: 60, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 },
        data: { defId: 'ship_wasp', lootTableId: 'wasp_swarmer' },
      },
    },
    {
      label: 'ashline-rig',
      allowCast: false,
      entity: {
        id: 3, type: 'ship', team: 2, alive: true, radius: 12, occupantGeneration: 13,
        pos: { x: 120, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 },
        data: { defId: 'ship_lancet', lootTableId: 'reaver_pirate' },
      },
    },
    {
      label: 'helios-cradle',
      allowCast: true,
      entity: {
        ...heliosTemplate, id: 4, alive: true, occupantGeneration: 14,
        pos: { x: 180, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 },
      },
    },
  ];

  const roots = new Map();
  const extraDirect = [];
  const extraGeo = new THREE.BoxGeometry(1, 1, 1);
  const extraMat = new THREE.MeshStandardMaterial({ color: 0x667788, roughness: 0.5 });
  const customMat = new THREE.MeshStandardMaterial({ color: 0x995533 });
  customMat.onBeforeCompile = () => {};
  t.after(() => {
    extraGeo.dispose();
    extraMat.dispose();
    customMat.dispose();
  });

  for (const { label, allowCast, entity } of specs) {
    const boundary = new THREE.Group();
    boundary.userData.kind = 'ship';
    const { root } = buildComposedShip(entity, kits, scene, boundary, { requiredWholeShip: true });
    boundary.add(root);
    boundary.position.copy(entity.pos);
    if (label === 'player') {
      const animated = new THREE.Mesh(extraGeo, extraMat);
      animated.name = 'ANIMATED_GIMBAL';
      animated.userData.spacefaceTags = { animated: true };
      const unowned = new THREE.Mesh(extraGeo, extraMat);
      unowned.name = 'UNATTESTED_PIVOT';
      unowned.userData.animated = true;
      const decal = new THREE.Mesh(extraGeo, extraMat);
      decal.name = 'DECAL_OVERLAY';
      decal.userData.spacefaceTags = { decal: true };
      const fan = new THREE.Mesh(extraGeo, extraMat);
      fan.name = 'DRIVE_FAN';
      fan.userData.spacefaceTags = { drive: 'fan' };
      const turret = new THREE.Mesh(extraGeo, extraMat);
      turret.name = 'TURRET_HEAD';
      turret.userData.isTurret = true;
      const custom = new THREE.Mesh(extraGeo, customMat);
      custom.name = 'CUSTOM_SHADER_PLATE';
      root.add(animated, unowned, decal, fan, turret, custom);
      extraDirect.push(animated, unowned, decal, fan, turret, custom);
    }
    syncShadowCasterPolicy(boundary, 'lod0', { allowCast });
    bind(entity, boundary);
    roots.set(label, { entity, boundary, hull: root });
  }

  const player = roots.get('player');
  const dart = roots.get('ashline-dart');
  const rig = roots.get('ashline-rig');
  const helios = roots.get('helios-cradle');

  const kestrelBeacon = player.boundary.getObjectByName('LOD0_Beacon_Amber_beacon');
  const dartHull = dart.boundary.getObjectByName('LOD0_MOTION_HULL_CORE_Hull');
  const rigHull = rig.boundary.getObjectByName('LOD0_MOTION_HULL_CORE_Hull');
  const heliosHull = helios.boundary.getObjectByName('LOD0_MOTION_HULL_CORE_Hull');
  const kestrelIris = player.boundary.getObjectByName('MOTION_KESTREL_IRIS_2');
  const socket = helios.boundary.getObjectByName('SOCKET_Utility_Dorsal');
  assert.ok(kestrelBeacon && dartHull && rigHull && heliosHull && kestrelIris && socket);

  const ticket = owner._crowdDraw.prepareHulls([], { world: state.world, run: state.run });
  await ticket.ready;
  t.after(() => ticket.release());
  assert.ok(admitted.length > 0 && shadows.length > 0, 'admission stages carriers and queues depth staging');

  const compare = () => {
    const holds = getLoadSession(state).holds;
    holds.graphPublicationFrozen = true;
    const direct = draw();
    holds.graphPublicationFrozen = false;
    const native = draw();
    assert.deepEqual(native.parts, direct.parts);
    return { direct, native };
  };

  // Before shadow depth staging completes, casting count-one sources stay direct (never suppressed early).
  const preShadow = compare();
  assert.equal(kestrelBeacon.layers.mask, 1, 'casting count-one player leaf waits for shadow gate');
  assert.equal(dartHull.layers.mask, 1, 'casting count-one traffic leaf waits for shadow gate');
  assert.equal(rigHull.layers.mask, 0, 'non-casting traffic leaf seats as soon as color admission finishes');
  assert.equal(preShadow.native.parts.length, preShadow.direct.parts.length);

  // Complete depth staging for all cast-shadow carriers.
  for (const mesh of shadows) mesh.castShadow = true;
  const staged = admitted.length;
  const settled = compare();
  assert.ok(settled.native.calls < settled.direct.calls,
    `expected fewer native calls (${settled.native.calls} < ${settled.direct.calls})`);
  for (const leaf of [kestrelBeacon, dartHull, rigHull, heliosHull]) {
    assert.equal(leaf.layers.mask, 0, `${leaf.name} seats in its admitted count-one carrier`);
    assert.equal(owner._crowdDraw.shares(leaf), true, `${leaf.name} is owned by crowdDraw`);
  }
  for (const leaf of extraDirect) {
    assert.equal(leaf.layers.mask, 1, `${leaf.name} stays direct`);
  }
  const canopy = player.boundary.getObjectByName('LOD0_MOTION_KESTREL_CANOPY_CANOPY');
  assert.equal(canopy.layers.mask, 1, 'glass canopy stays direct');

  // Picking returns the canonical live traffic ship and authored leaf, never a carrier.
  const pickPoint = dartHull.getWorldPosition(new THREE.Vector3());
  const pickCam = new THREE.PerspectiveCamera(60, 4 / 3, 0.1, 500);
  pickCam.position.copy(pickPoint).add(new THREE.Vector3(0, 0, 40));
  pickCam.lookAt(pickPoint);
  pickCam.updateMatrixWorld(true);
  const picker = createWorldObjectPicker({
    state, getCamera: () => pickCam, getMeshes: () => owner._meshes,
    getScene: () => scene, getViewport: () => ({ width: 800, height: 600 }),
  });
  const picked = picker.pick(400, 300);
  assert.equal(picked?.entity.id, dart.entity.id);
  assert.ok(dart.boundary.getObjectById(picked.leaf.id));

  // Hit flash updates only the struck traffic hull without cloning its material.
  const dartOriginalMat = dartHull.material;
  hullHitFlashBook.noteHit(dart.entity.id, 10, 1, dart.entity.occupantGeneration);
  assert.ok(syncHullHitFlash(dart.entity.id, dart.boundary, 10) > 0);
  const flashed = draw();
  assert.equal(dartHull.material, dartOriginalMat, 'no private flash clone on a seated traffic hull');
  assert.notDeepEqual(flashed.parts, settled.native.parts);
  syncHullHitFlash(dart.entity.id, dart.boundary, 12);
  assert.deepEqual(draw().parts, settled.native.parts);

  // Recoil, banking and authored motion joints follow the canonical transforms while sockets stay exact.
  const socketBefore = socket.matrixWorld.clone();
  player.hull.position.x -= 0.48;
  player.hull.rotation.x += 0.22;
  player.hull.rotation.z += 0.05;
  kestrelIris.rotation.y += 0.37;
  const recoiled = compare();
  assert.notDeepEqual(recoiled.native.parts, settled.native.parts);
  assert.ok(socketBefore.equals(socket.matrixWorld));

  // Shadow-band crossing: rig enters shadow box (cast=true), helios leaves (cast=false), reusing staged carriers.
  syncShadowCasterPolicy(rig.boundary, 'lod0', { allowCast: true });
  syncShadowCasterPolicy(helios.boundary, 'lod0', { allowCast: false });
  assert.equal(rigHull.castShadow, true);
  assert.equal(heliosHull.castShadow, false);
  const crossed = compare();
  assert.notDeepEqual(crossed.native.parts, recoiled.native.parts);
  assert.equal(admitted.length, staged, 'crossing shadow bands reuses pre-staged carriers without new links');
  assert.equal(rigHull.layers.mask, 0);
  assert.equal(heliosHull.layers.mask, 0);

  // Refit: recolor player paint and fit a new count-one shadow-casting refit plate.
  const refitGeo = new THREE.BoxGeometry(2, 1, 3);
  const refitMat = new THREE.MeshStandardMaterial({ color: 0x33dd88, roughness: 0.4, metalness: 0.6 });
  t.after(() => { refitGeo.dispose(); refitMat.dispose(); });
  const refitPlate = new THREE.Mesh(refitGeo, refitMat);
  refitPlate.name = 'LOD0_REFIT_PLATE';
  refitPlate.position.set(0, 2, 0);
  player.hull.add(refitPlate);
  invalidateShadowCasterPolicy(player.boundary);
  syncShadowCasterPolicy(player.boundary, 'lod0', { allowCast: true });
  kestrelBeacon.material.color.setHex(0x22ee99);
  const refitTicket = owner._crowdDraw.prepareHulls([{
    root: player.boundary, type: 'ship', count: 1, player: true, allowCast: true,
  }]);
  await refitTicket.ready;
  t.after(() => refitTicket.release());
  for (const mesh of shadows) mesh.castShadow = true;
  const refitted = compare();
  assert.equal(refitPlate.layers.mask, 0, 'the refitted count-one plate seats in its admitted carrier');
  assert.equal(refitted.native.parts.length, crossed.native.parts.length + 1);

  // Fracture: detaching a seated plate restores its mask at once and moves cleanly to a debris owner.
  const fractured = heliosHull;
  fractured.removeFromParent();
  assert.equal(fractured.layers.mask, 1, 'fractured leaf restores its original layer mask immediately');
  const debrisRoot = new THREE.Group();
  debrisRoot.userData.kind = 'debris';
  debrisRoot.position.set(220, 0, 30);
  debrisRoot.add(fractured);
  bind({ id: 99, type: 'debris', alive: true, occupantGeneration: 1, pos: { x: 220, y: 0, z: 30 }, data: {} }, debrisRoot);
  const afterFracture = compare();
  assert.equal(afterFracture.native.parts.length, refitted.native.parts.length, 'exactly one copy after fracture');

  // Culling and return from culling: unseats cleanly and reseats into existing carriers without new links.
  const beforeCullCount = admitted.length;
  const culledDraw = (cullSet) => {
    beginRenderEntityFrame(owner._entityFrame);
    for (const [id, mesh] of owner._meshes) {
      const viewCulled = cullSet.has(id);
      mesh.visible = !viewCulled;
      classifyRenderEntity(owner._entityFrame, state.entities.get(id), mesh, { viewCulled });
    }
    return owner._renderPostRoute(POST_PROCESS_ROUTE.GRAPH, scene, new THREE.OrthographicCamera(-500, 500, 500, -500, 1, 2000));
  };
  const culled = culledDraw(new Set([player.entity.id, dart.entity.id]));
  assert.equal(kestrelBeacon.layers.mask, 1, 'culled player restores source mask');
  assert.equal(dartHull.layers.mask, 1, 'culled traffic restores source mask');
  assert.equal(rigHull.layers.mask, 0, 'visible traffic stays seated while peers are culled');
  assert.ok(culled.parts.length < afterFracture.native.parts.length);

  player.boundary.visible = true;
  dart.boundary.visible = true;
  const returned = compare();
  assert.deepEqual(returned.native.parts, afterFracture.native.parts, 'return from culling restores exact submission');
  assert.equal(admitted.length, beforeCullCount, 'return from culling reuses existing carriers');
  assert.equal(kestrelBeacon.layers.mask, 0);
  assert.equal(dartHull.layers.mask, 0);
});

test('Swarm hull roster prepares a player witness with only the active shadow variant', async t => {
  for (const shadowsOn of [true, false]) {
    const carriers = [];
    const { owner, state } = liveScene(t, mesh => { carriers.push(mesh); });
    owner._shadowDepthEnabled = () => shadowsOn;
    const part = new THREE.BoxGeometry(2, 1, 3);
    const paint = new THREE.MeshStandardMaterial({ color: 0x5588aa });
    t.after(() => { part.dispose(); paint.dispose(); });
    const playerWitness = new THREE.Group();
    const mesh = new THREE.Mesh(part, paint);
    mesh.name = 'LOD0_PLAYER_HULL';
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    playerWitness.add(mesh);
    state.run = { kind: 'survival', ruleset: 'swarm', arenaId: CRYO_BOSS_ROLE.law, seed: 42, wave: 1,
      telemetry: {}, modifiers: [], arenaMutators: [] };
    owner._rosterPrewarmRoots = [playerWitness];
    owner._plannedHulls = { wave: 1, plan: { mode: 'swarm', swarm: { concurrent: 0, roster: [] }, schedule: [] } };
    owner._noteHullWitness(playerWitness, playerWitness, { type: 'ship', isPlayer: true, data: { defId: 'ship_kestrel' } }, Promise.resolve());
    await owner._prepareHullRoster(() => true, async () => {}, { waitMs: 100 });
    assert.equal(carriers.length, 1, `player witness stages one carrier when shadowsOn=${shadowsOn}`);
    assert.equal(carriers[0].castShadow, shadowsOn, `staged carrier matches active shadow setting (${shadowsOn})`);
    assert.equal(carriers[0].receiveShadow, true);
    owner._releaseHullRoster();
  }
});

test('DRAW13 D fallback owns a private finish until release and rebind', t => {
  const scene = new THREE.Scene(), crowd = createCrowdDraw(scene, { byteCeiling: 0 });
  const geometry = new THREE.BoxGeometry(), root = new THREE.Group();
  const paints = [0xff0000, 0x0000ff, 0x00ff00].map(color =>
    new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: .5 }));
  t.after(() => { crowd.dispose(); scene.clear(); geometry.dispose(); paints.forEach(m => m.dispose()); });
  const leaf = new THREE.Mesh(geometry, paints[1]);
  root.add(new THREE.Mesh(geometry, paints[0]), leaf);
  scene.add(root);
  crowd.bind(root, null, 91, 1, 'ship');
  assert.equal(crowd.sync([root]).instances, 0);
  const copy = leaf.material;
  assert.ok(copy !== paints[1]);
  assert.equal(copy.color.getHex(), 0x0000ff);
  assert.equal(copy.emissive.getHex(), 0x0000ff);
  assert.equal(copy.emissiveIntensity, .5);
  let released = 0;
  copy.addEventListener('dispose', () => released++);
  crowd.sync([root]);
  assert.equal(leaf.material, copy);
  crowd.release(root);
  crowd.release(root);
  assert.equal(released, 1);
  assert.equal(leaf.material, paints[1]);
  leaf.material = paints[2];
  crowd.bind(root, null, 92, 2, 'ship');
  crowd.sync([root]);
  assert.equal(leaf.material.color.getHex(), 0x00ff00);
});
