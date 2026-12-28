import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createPresentationJournal } from '../src/core/presentationJournal.js';
import { createPresentationPublisher } from '../src/render/presentationPublisher.js';
import { createPresentationWorld } from '../src/render/presentationWorld.js';
import { createCrowdDraw } from '../src/render/instanceLayer/bodyArchetypes.js';
import { createBodyFamilyLedger, bodyAdmissionFamilyKey } from '../src/render/bodyAdmissionFamilies.js';
import { afterPresent } from '../src/core/pacedSlice.js';
import { combatSpawnableExemplarSpecs, createVisualFactory } from '../src/render/visualFactory.js';
import { stampOccupantGeneration } from '../src/core/entity.js';
import { POINTER_FIND } from '../src/data/pointerFind.js';
import { stageLoadSession } from '../src/core/loadSession.js';
import { ensureHitchRecorder } from '../src/core/hitchRecorder.js';
import { ensureFrameTruth } from '../src/core/frameTruth.js';
import {
  createAssetResidencyRegistry, createLiveGeometryAdmissionQueue, createResidencyManager,
  geometryGpuResident, prepareStartupGpuResidency,
} from '../src/render/residencyManager.js';
import { collectContactHorizonIds, render, syncResolvingMarker } from '../src/render/renderer.js';
import { createDrawMisses, createFlightVisibility } from '../src/render/flightVisibility.js';
import { installFlightGpuCounters } from '../src/render/pipelineReadiness.js';
import {
  createRenderEntityFrame, beginRenderEntityFrame, classifyRenderEntity, endRenderEntityFrame,
} from '../src/render/renderEntityFrame.js';
import { attachLodState } from '../src/render/lod.js';

function flight() {
  const player = { id: 1, type: 'ship', alive: true, isPlayer: true, radius: 8,
    pos: { x: 0, z: 0 }, vel: { x: 420, z: 0 }, data: {} };
  const body = { id: 2, type: 'place', alive: true, radius: 7, pos: { x: 800, z: 0 },
    vel: { x: 0, z: 0 }, data: {}, occupantGeneration: 3 };
  const state = {
    mode: 'flight', simTime: 1, playerId: 1, player: {}, world: {},
    entities: new Map([[1, player], [2, body]]), entityList: [player, body],
    camera: { zoom: 144, fov: 50, aspect: 16 / 9, tilt: 60 },
    render: stageLoadSession({ 'paint.firstPlayableFrameAt': 1, drawMisses: createDrawMisses(),
      activityFrame: { complete: true, renderGlassIds: new Set([1]), renderRunwayIds: new Set() } }),
  };
  const scene = new THREE.Scene();
  const owner = stageLoadSession({
    state, scene, renderer: {}, _meshes: new Map([[1, new THREE.Group()]]), _meshesVersion: 0,
    _meshBuildQueue: [], _meshBuildQueueHead: 0, _meshBuildQueuedIds: new Set(),
    _meshResidencyShipCandidates: [], _meshResidencyOtherCandidates: [], _meshResidencySweep: {},
    _initialMeshReconcileComplete: true, _bindPresentationMesh: render._bindPresentationMesh,
    _unbindPresentationMesh() {}, _drainMeshBuildQueue() { return 0; },
    _publishAssetResidencyDiagnostics() {}, _frameMembrane: { toLocal: (pos, out) => Object.assign(out, pos) },
  });
  return { owner, state, body, player };
}

test('a fast approach builds, compiles and uploads a prop before its first visible frame despite stale activity', async () => {
  const { owner, body, player } = flight();
  const geometry = new THREE.BoxGeometry();
  const texture = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  texture.needsUpdate = true;
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ map: texture }));
  const work = [];
  owner.vf = { build: () => mesh };
  const gpu = {
    render() { assert.fail('geometry should use direct buffer admission'); },
    getRenderTarget() { return null; }, setRenderTarget() {},
    initTexture(map) { work.push(map); },
    initGeometryBuffers(geometries) { work.push(...geometries); },
  };
  const ready = Promise.withResolvers();
  owner._liveGeometryAdmissions = createLiveGeometryAdmissionQueue({
    compile: async root => { work.push(root); },
    prepare: (root, options) => prepareStartupGpuResidency(gpu, root, {
      ...options, includeGeometry: true, yieldToMain: async () => {},
    }),
    yieldToMain: async () => {},
    isActive: (entity, root) => owner._meshes.get(entity.id) === root,
    onReady: (entity, root) => ready.resolve(root),
    onError: ready.reject,
  });
  render.reconcileMeshResidency.call(owner);
  assert.ok(owner._meshBuildQueuedIds.has(body.id));
  assert.equal(render._drainMeshBuildQueue.call(owner, Infinity), 1);
  assert.equal(owner._liveGeometryAdmissions.stats().enqueuedTotal, 1);
  assert.equal(await ready.promise, mesh);
  assert.ok(work.includes(mesh) && work.includes(texture) && work.includes(geometry));
  player.pos.x = 790;
  assert.equal(geometryGpuResident(geometry), true);
});

test('a published wreck gets its first boundary before the pose query without draining the ambient queue', () => {
  const { owner, state, body } = flight();
  body.type = 'wreck';
  body.pos.x = 10;
  const approach = { ...body, id: 3, type: 'payload', pos: { x: 800, z: 0 }, occupantGeneration: 4 };
  state.entities.set(approach.id, approach);
  state.entityList.push(approach);
  const world = owner._presentationWorld = createPresentationWorld();
  const journal = createPresentationJournal(64);
  const publisher = createPresentationPublisher(world, state, { journal });
  const built = [];
  owner.vf = { build(entity) {
    built.push(entity.id);
    return new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  } };
  owner._drainMeshBuildQueue = render._drainMeshBuildQueue;
  owner._queueHiddenSubtreeFreeze = render._queueHiddenSubtreeFreeze;
  owner._meshBuildQueue.push(99);
  owner._meshBuildQueuedIds.add(99);
  journal.recordSpawn(1, approach);
  journal.recordSpawn(1, body);
  publisher.consume(null, { atomic: true });
  render._bindPublishedPresentationMeshes.call(owner);
  assert.deepEqual(built, [body.id]);
  assert.equal(body.mesh?.parent, owner.scene);
  assert.equal(world.meshRefs[world.getSlotForEntityId(body.id)], body.mesh);
  assert.equal(owner._meshBuildQueueHead, 0);
  assert.equal(owner._meshBuildQueuedIds.has(approach.id), true);
  assert.equal(render._drainMeshBuildQueue.call(owner, Infinity), 1);
  assert.deepEqual(built, [body.id, approach.id], 'the retry queue does not rebuild the mounted body');
});

test('a fixed wreck and a towable at boost distance beat the backlog without claiming other effects', () => {
  const { owner, state, body } = flight();
  const { hull, coil } = POINTER_FIND;
  const [bow, stern] = hull.map((half, i) => ({
    id: 10 + i, type: 'fx', alive: true, dressingResident: true, fixedBody: true,
    pos: { x: 735, z: i ? 65 : -65 }, radius: half.radius,
    data: { placeId: half.placeId, worldDressing: true },
  }));
  const cargo = { ...body, type: 'payload', radius: coil.radius, data: {
    physicalCustodyOnly: true, packagedPropFile: coil.file, packagedPropSlot: 'place',
  } };
  const paint = { ...bow, id: 12, pos: { x: 1, z: 10 }, fixedBody: false };
  const mist = { ...bow, id: 13, collides: false, pos: { x: 13, z: 0 } };
  const recycled = { ...bow, id: 14 };
  const far = { ...stern, id: 15, pos: { x: 20000, z: 10000 } };
  const world = owner._presentationWorld = createPresentationWorld();
  const built = [];
  owner.vf = { build(entity) {
    built.push(entity.id);
    return new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  } };
  owner._drainMeshBuildQueue = render._drainMeshBuildQueue;
  owner._tryMountPreparedFlightStock = render._tryMountPreparedFlightStock;
  owner._queueHiddenSubtreeFreeze = render._queueHiddenSubtreeFreeze;
  owner._meshBuildQueue.push(99);
  owner._meshBuildQueuedIds.add(99);
  for (const entity of [paint, mist, recycled, far, bow, stern, cargo]) {
    state.entities.set(entity.id, entity === recycled ? { ...entity } : entity);
    world.allocateEntity(entity);
  }
  const before = world.handleForEntityId(stern.id);
  assert.equal(render._bindPublishedPresentationMeshes.call(owner), false);
  assert.deepEqual(built, [bow.id], 'nearest hull first, at most one unseen root per picture');
  for (const id of [stern.id, cargo.id]) {
    const pending = collectContactHorizonIds(owner, world);
    assert.ok(pending.has(id));
    render._bindPublishedPresentationMeshes.call(owner);
    assert.equal(built.at(-1), id);
  }
  assert.deepEqual(built, [bow.id, stern.id, cargo.id]);
  assert.equal(owner._meshBuildQueueHead, 0);
  assert.deepEqual(world.handleForEntityId(stern.id), before);
  for (const part of [bow, stern, cargo]) {
    assert.equal(part.mesh?.parent, owner.scene);
    assert.equal(world.meshRefs[world.getSlotForEntityId(part.id)], part.mesh);
  }
  // The distant contact did not move or earn another publication. The pilot
  // reached it while a previous ambient poll still had it buried in the queue.
  owner._meshBuildQueue.push(far.id);
  owner._meshBuildQueuedIds.add(far.id);
  Object.assign(state.entities.get(state.playerId).pos, { x: 19400, z: 10000 });
  assert.equal(world.pendingMeshBindings.size, 0);
  collectContactHorizonIds(owner, world);
  assert.deepEqual([...world.pendingMeshBindings], [world.getSlotForEntityId(far.id)]);
  render._bindPublishedPresentationMeshes.call(owner);
  assert.equal(far.mesh?.parent, owner.scene);
  assert.equal(owner._meshBuildQueueHead, 0);
});

test('a wreck that inherits a retired actor ID replaces its old mesh before the first draw', () => {
  const { owner, state } = flight();
  const world = owner._presentationWorld = createPresentationWorld();
  const old = new THREE.Mesh(new THREE.OctahedronGeometry(), new THREE.MeshBasicMaterial());
  const part = POINTER_FIND.hull[0];
  const bow = { id: 317, type: 'fx', alive: true, dressingResident: true, fixedBody: true,
    pos: { x: 32, z: 5 }, radius: part.radius,
    data: { placeId: part.placeId, worldDressing: true, worldOneOff: true } };
  const slot = world.allocateEntity(bow).slot;
  state.entities.set(bow.id, bow);
  old.position.set(-763, 0, -115);
  Object.assign(old.userData, { presentationEntityId: bow.id, presentationEntityType: 'pickup',
    presentationOccupantGeneration: 74, sfStableEntityKey: null });
  owner.scene.add(old);
  owner._meshes.set(bow.id, old);
  Object.assign(owner, {
    _releasePastLife: render._releasePastLife,
    _detachDestroyedEntityMesh: render._detachDestroyedEntityMesh,
    _unbindPresentationMesh: render._unbindPresentationMesh,
    _queueAssetResidencyDiagnosticsPublish() {}, _despawnDisposeQueue: [],
    _drainMeshBuildQueue: render._drainMeshBuildQueue,
    _queueHiddenSubtreeFreeze: render._queueHiddenSubtreeFreeze,
    vf: { build: () => new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()) },
  });
  assert.equal(owner._releasePastLife({ ...bow }, old), false, 'a stale copy cannot claim a live slot');
  render._bindPublishedPresentationMeshes.call(owner);
  assert.equal(old.parent, null);
  assert.deepEqual(owner._despawnDisposeQueue, [old]);
  assert.equal(bow.mesh?.parent, owner.scene);
  assert.equal(world.meshRefs[slot], bow.mesh);
  assert.equal(owner._meshes.get(317), bow.mesh);
  assert.equal(owner._releasePastLife(bow, old), false, 'a delayed receipt cannot evict the successor');
  world.pendingMeshBindings.add(slot);
  render._bindPublishedPresentationMeshes.call(owner);
  assert.deepEqual(owner._despawnDisposeQueue, [old], 'redelivery retains the same scenery');
  assert.equal(world.meshRefs[slot], bow.mesh);
});

test('a stationary pilot sees solid one-offs and cargo beyond contact when turning toward them in chase', () => {
  const { owner, state, player, body } = flight();
  player.vel.x = 0;
  const origin = state.world.frameOrigin = { x: 8400, z: -1300 };
  player.pos = { ...origin };
  const camera = state.render.camera = new THREE.PerspectiveCamera(50, 16 / 9, .1, 14000);
  camera.position.set(0, 12, 0);
  camera.lookAt(0, 0, -780);
  const world = owner._presentationWorld = createPresentationWorld();
  const { hull, coil } = POINTER_FIND;
  const bow = { id: 20, type: 'fx', alive: true, dressingResident: true, fixedBody: true,
    radius: hull[0].radius, pos: { x: origin.x + 740, z: origin.z - 51 },
    data: { worldDressing: true, worldOneOff: true, placeId: hull[0].placeId } };
  const cargo = { ...body, type: 'payload', radius: coil.radius, pos: { x: origin.x + 770, z: origin.z },
    data: { physicalCustodyOnly: true, packagedPropFile: coil.file, packagedPropSlot: 'place' } };
  const fake = { ...bow, id: 21, collides: false };
  const ambient = { ...bow, id: 22, data: { worldDressing: true } };
  const distant = { ...bow, id: 23, pos: { x: origin.x + 6500, z: origin.z } };
  owner.vf = { build: () => new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()) };
  owner._drainMeshBuildQueue = render._drainMeshBuildQueue;
  owner._queueHiddenSubtreeFreeze = render._queueHiddenSubtreeFreeze;
  for (const entity of [cargo, bow, fake, ambient, distant]) {
    state.entities.set(entity.id, entity);
    world.allocateEntity(entity);
  }
  render._bindPublishedPresentationMeshes.call(owner);
  assert.deepEqual(collectContactHorizonIds(owner, world).ids, []);
  assert.equal(world.pendingMeshBindings.size, 0);
  assert.equal(owner._meshes.size, 1);
  camera.lookAt(760, 0, 0);
  assert.deepEqual(collectContactHorizonIds(owner, world).ids.sort((a, b) => a - b), [cargo.id, bow.id]);
  render._bindPublishedPresentationMeshes.call(owner);
  assert.equal(bow.mesh?.parent, owner.scene);
  assert.equal(cargo.mesh?.parent, owner.scene);
  assert.equal(owner._meshes.size, 3);
  camera.lookAt(-760, 0, 0);
  assert.deepEqual(collectContactHorizonIds(owner, world).ids, []);
});

test('the widened follow view admits published rocks and drops without exposing the off-camera queue', () => {
  for (const kind of ['adventure', 'survival']) {
    const { owner, state, player, body } = flight();
    state.run = { kind, phase: 'active' };
    const origin = state.world.frameOrigin = { x: 1000, z: -800 };
    player.pos = { ...origin };
    owner._frameMembrane.toLocal = (p, out) => {
      out.x = p.x - origin.x; out.z = p.z - origin.z; return out;
    };
    // The follow shot has widened since the 144 WU scalar view was recorded.
    const camera = state.render.camera = new THREE.PerspectiveCamera(50, 16 / 9, .1, 14000);
    camera.position.set(0, 310 * Math.sqrt(3) / 2, -155);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    body.type = 'asteroid';
    body.pos = { x: origin.x + 260, z: origin.z + 96 };
    const drop = { ...body, id: 3, occupantGeneration: 4, type: 'pickup', data: { kind: 'credit_chip' },
      pos: { x: origin.x - 260, z: origin.z + 96 } };
    const outside = { ...body, id: 4, occupantGeneration: 5, pos: { x: origin.x + 260, z: origin.z - 96 } };
    const world = owner._presentationWorld = createPresentationWorld();
    const journal = createPresentationJournal(64);
    const publisher = createPresentationPublisher(world, state, { journal });
    owner.vf = { build: () => new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()) };
    owner._drainMeshBuildQueue = render._drainMeshBuildQueue;
    owner._queueHiddenSubtreeFreeze = render._queueHiddenSubtreeFreeze;
    for (const entity of [outside, body, drop]) {
      if (entity !== body) {
        state.entities.set(entity.id, entity);
        state.entityList.push(entity);
      }
      journal.recordSpawn(1, entity);
    }
    publisher.consume(null, { atomic: true });
    render._bindPublishedPresentationMeshes.call(owner);
    for (const entity of [body, drop]) {
      assert.equal(entity.mesh?.parent, owner.scene, kind);
      assert.equal(world.meshRefs[world.getSlotForEntityId(entity.id)], entity.mesh);
      assert.notEqual(entity.mesh.userData.geometryPending, true, 'a visible body is not inserted hidden');
    }
    assert.equal(owner._meshes.has(outside.id), false);
    assert.equal(owner._meshBuildQueueHead, 0);
  }
});

test('published pickups reach their warm draws on the birth picture before the ambient queue drains', () => {
  const { owner, state, body } = flight();
  const world = owner._presentationWorld = createPresentationWorld();
  const journal = createPresentationJournal(64);
  const publisher = createPresentationPublisher(world, state, { journal });
  const pool = owner._crowdDraw = createCrowdDraw(owner.scene);
  const vf = owner.vf = createVisualFactory();
  owner._drainMeshBuildQueue = render._drainMeshBuildQueue;
  owner._queueHiddenSubtreeFreeze = render._queueHiddenSubtreeFreeze;
  const drops = [];
  try {
    for (const spec of combatSpawnableExemplarSpecs()) {
      if (spec.type !== 'pickup' || !['credit_chip', 'scrap'].includes(spec.data.kind)) continue;
      assert.ok(pool.warm(vf.build(spec)));
      const drop = { ...spec, id: 10 + drops.length, occupantGeneration: 10 + drops.length,
        alive: true, pos: { x: 12 + drops.length, z: 4 } };
      drops.push(drop);
      state.entities.set(drop.id, drop);
      state.entityList.push(drop);
      journal.recordSpawn(1, drop);
    }
    // A pending spawn receipt and a stale slot must neither delay nor duplicate a birth.
    owner._meshBuildQueue.push(body.id, drops[0].id);
    owner._meshBuildQueuedIds.add(body.id).add(drops[0].id);
    publisher.consume(null, { atomic: true });
    const stale = { ...drops[0], id: 20, occupantGeneration: 20 };
    world.allocateEntity(stale);
    state.entities.set(stale.id, { ...stale, occupantGeneration: 21 });
    render._bindPublishedPresentationMeshes.call(owner);
    assert.equal(owner._meshBuildQueueHead, 0);
    assert.equal(owner._meshes.has(body.id), false);
    assert.equal(owner._meshes.has(stale.id), false);
    const frame = createRenderEntityFrame();
    beginRenderEntityFrame(frame);
    for (const drop of drops) {
      assert.equal(drop.mesh?.parent, owner.scene);
      assert.equal(world.meshRefs[world.getSlotForEntityId(drop.id)], drop.mesh);
      classifyRenderEntity(frame, drop, drop.mesh);
    }
    endRenderEntityFrame(frame);
    const stats = pool.sync(frame.records, null, null, state);
    assert.equal(stats.instances, 5, 'all four chip parts and the scrap draw in the first view');
  } finally {
    pool.dispose();
  }
});

test('published chips reuse admitted carriers without scheduling a second native compile per birth', async () => {
  const { owner, state } = flight();
  const world = owner._presentationWorld = createPresentationWorld();
  const journal = createPresentationJournal(64);
  const publisher = createPresentationPublisher(world, state, { journal });
  owner.vf = createVisualFactory();
  owner._drainMeshBuildQueue = render._drainMeshBuildQueue;
  owner._queueHiddenSubtreeFreeze = render._queueHiddenSubtreeFreeze;
  owner._bodyFamilyEpoch = render._bodyFamilyEpoch;
  owner._bodyFamilies = createBodyFamilyLedger();
  owner._shadowDepthEnabled = () => false;
  const spec = combatSpawnableExemplarSpecs().find(s => s.data?.kind === 'credit_chip');
  const admitted = [], compiled = [];
  const pool = owner._crowdDraw = render._createCrowdDraw.call(owner, owner.scene, mesh => {
    admitted.push(mesh);
    mesh.userData.sfAdmittedOnce = true;
  });
  try {
    state.mode = 'loading';
    pool.warm(owner.vf.build(spec));
    assert.equal(admitted.length, 4);
    owner._bodyFamilies.noteAdmitted(bodyAdmissionFamilyKey(spec), owner._bodyFamilyEpoch());
    state.mode = 'flight';
    state.render.compileObjectPipelines = async root => { compiled.push(root); };
    function publish(id) {
      const drop = { ...spec, id, occupantGeneration: id, pos: { x: 8, z: 4 } };
      state.entities.set(id, drop);
      state.entityList.push(drop);
      journal.recordSpawn(id, drop);
      publisher.consume(null, { atomic: true });
      render._bindPublishedPresentationMeshes.call(owner);
      assert.equal(drop.mesh?.parent, owner.scene);
      return drop.mesh;
    }
    const chip = publish(20);
    assert.equal(chip.userData.sfFamilyAdmitted, true);
    assert.ok(pool.hasAdmittedChip(chip));
    admitted[0].userData.pipelinesPending = true;
    const fallback = publish(21);
    assert.equal(pool.hasAdmittedChip(fallback), false);
    // Join the mesh-build queue behind this fallback. A separate paint
    // timer can fire while the shared queue is still paying off its budget.
    await afterPresent();
    assert.equal(compiled.length, 1);
    assert.strictEqual(compiled[0], fallback);
  } finally {
    pool.dispose();
  }
});

test('both poll paths retain an on-screen body and a brief reversal restarts the eviction grace period', () => {
  const { owner, body, player, state } = flight();
  const root = new THREE.Group();
  body.mesh = root;
  owner.scene.add(root);
  owner._meshes.set(body.id, root);
  player.vel.x = 0;
  const visit = (x, t, method = 'reconcileMeshResidency') => {
    body.pos.x = x;
    state.simTime = t;
    render[method].call(owner);
    return owner._meshes.get(body.id);
  };
  assert.equal(visit(20, 1), root);
  assert.equal(visit(8000, 3), root);
  assert.equal(visit(20, 5, 'reconcileMeshes'), root);
  assert.equal(visit(8000, 6), root);
  assert.equal(visit(8000, 8), root);
  assert.equal(visit(8000, 11), undefined);
});

test('shared maps and geometry survive a release and a soft-budget sweep while the live owner remains', () => {
  const assets = createAssetResidencyRegistry();
  const texture = new THREE.Texture(), geometry = new THREE.BoxGeometry();
  const disposed = [];
  for (const asset of [texture, geometry]) asset.addEventListener('dispose', () => disposed.push(asset));
  const first = {}, second = {};
  for (const [key, owner] of [['one', first], ['two', second]]) {
    assets.registerAsset(key, [texture, geometry]);
    assets.retain(key, owner, { role: 'boundary' });
  }
  assets.releaseOwner(first);
  assets.releaseUnreferencedCacheOwners('pressure', { maxCacheOnlyBytes: 0 });
  assert.equal(disposed.length, 0);
  assets.releaseOwner(second);
  assert.deepEqual(disposed, [texture, geometry]);
});

test('the last resident stand-in stays through the upload latch and gives way in place', () => {
  const { state } = flight();
  const root = new THREE.Group(), marker = new THREE.Mesh(), hull = new THREE.Mesh();
  root.add(marker, hull);
  Object.assign(root.userData, { resolvingMarker: marker, geometryPending: true, authoredAssetState: 'authored' });
  syncResolvingMarker(root, state);
  assert.equal(marker.visible, true);
  root.userData.geometryPending = false;
  syncResolvingMarker(root, state);
  assert.equal(marker.visible, false);
});

for (const diagnostics of [false, true]) test(`submitted lives bridge missing poses and restore plume buffers with diagnostics ${diagnostics ? 'on' : 'off'}`, () => {
  const { state, owner, body } = flight();
  const counts = state.render.drawMisses = diagnostics ? createDrawMisses() : null;
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 1, 1000);
  camera.position.z = 100;
  camera.updateMatrixWorld();
  owner.cam = { obj: camera };
  owner.viewport = { width: 1600, height: 900 };
  const frame = owner._entityFrame = createRenderEntityFrame();
  const target = {};
  owner._renderGraph = { sceneTarget: target };
  const { renderer, scene } = owner;
  renderer.getRenderTarget = () => target;
  renderer.info = { render: { calls: 0 } };
  renderer.renderLists = { get() { assert.fail('colour submission already captured this frame'); } };
  const released = [];
  owner._assetResidency = { releaseOwner(mesh) { released.push(mesh); } };
  body.pos.x = 0;
  body.type = 'ship';
  const mount = () => {
    const root = new THREE.Group();
    root.add(new THREE.Mesh(new THREE.BoxGeometry()));
    root.userData.presentationOccupantGeneration = body.occupantGeneration;
    scene.add(root);
    body.mesh = root;
    owner._meshes.set(body.id, root);
    return root;
  };
  const original = mount();
  const layer = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 2);
  const data = new Float32Array([1, 2, 3, 4, 5, 6]);
  const stream = new THREE.InstancedInterleavedBuffer(data, 3);
  layer.geometry.setAttribute('instanceOffset', new THREE.InterleavedBufferAttribute(stream, 3, 0));
  layer.__sfDriveSlots = [{ hullId: 99, hullLife: 1 }, { hullId: body.id, hullLife: body.occupantGeneration }];
  const present = createFlightVisibility(owner, counts);
  const { afterOpaque, afterTransparent } = renderer.sfFlightColour;
  function picture(published, refused = false) {
    beginRenderEntityFrame(frame);
    if (published) classifyRenderEntity(frame, body, body.mesh);
    endRenderEntityFrame(frame);
    const leaf = body.mesh.children[0];
    const list = {
      opaque: published ? [{ object: leaf }] : [], transmissive: [], transparent: [{ object: layer }],
      refused: new Set(refused ? [leaf] : []),
    };
    const submitted = [];
    const items = afterOpaque(scene, camera, list, object => {
      if (list.refused.has(object)) return;
      renderer.info.render.calls++;
      submitted.push(object);
    }, { update(attribute) { assert.deepEqual([...attribute.array.slice(0, 3)], [4, 5, 6]); } });
    const plumes = items.length ? layer.count : 0;
    afterTransparent(items, list.refused);
    assert.equal(layer.count, 2, 'transparent pass always restores the original prefix');
    assert.equal(stream.array, data);
    present();
    return { submitted, plumes };
  }

  assert.deepEqual(picture(true), { submitted: [], plumes: 1 });
  original.removeFromParent();
  const replacement = mount();
  const current = replacement.children[0];
  assert.deepEqual(picture(false), { submitted: [current], plumes: 1 });
  assert.deepEqual(picture(false), { submitted: [current], plumes: 1 }, 'the carried hull is a real submitted life');
  replacement.__sfResidentLoan = original;
  assert.deepEqual(picture(true, true), { submitted: [original.children[0]], plumes: 1 });
  assert.equal(released.length, 0);
  assert.deepEqual(picture(true), { submitted: [], plumes: 1 });
  assert.deepEqual(released, [original]);
  assert.deepEqual(picture(true, true), { submitted: [], plumes: 0 }, 'refused geometry cannot light a plume');
  assert.deepEqual(picture(false), { submitted: [], plumes: 0 }, 'a failed picture cannot authorize the next carry');
  assert.deepEqual(picture(true), { submitted: [], plumes: 1 });
  state.entities.set(body.id, { ...body, occupantGeneration: body.occupantGeneration + 1 });
  assert.deepEqual(picture(false), { submitted: [], plumes: 0 }, 'old worker facades cannot cover a new occupant');
  if (diagnostics) {
    assert.equal(counts.retainedDraws, 2);
    assert.equal(counts.standInDraws, 1);
    assert.equal(counts.plumeFrames, 6);
    assert.equal(counts.plumeWithoutHull, 0);
    assert.equal(counts.disappeared, 1);
  } else {
    assert.equal(state.render.drawEvents, null);
    assert.equal(renderer.sfRecordFlightLink, null);
    assert.equal(current.__sfRejectedFrame, undefined);
  }
});

test('colour submission, including a refused draw, drives both the player ring and the frame trace', () => {
  const { state, owner, body } = flight();
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 1, 1000);
  camera.position.z = 100;
  camera.updateMatrixWorld();
  owner.cam = { obj: camera };
  owner.viewport = { width: 1600, height: 900 };
  const frame = owner._entityFrame = createRenderEntityFrame();
  const manager = owner._residencyManager = createResidencyManager();
  const root = new THREE.Group(), leaf = new THREE.Mesh(new THREE.BoxGeometry());
  root.add(leaf);
  owner.scene.add(root);
  body.mesh = root;
  const list = { opaque: [{ object: leaf }], transparent: [], transmissive: [] };
  owner.renderer.renderLists = { get: () => list };
  const present = createFlightVisibility(owner, state.render.drawMisses);
  const trace = ensureFrameTruth(state);
  const ring = ensureHitchRecorder(state, { frameTruth: trace, devTooling: true });
  const draw = (x, refused = false) => {
    root.position.x = x;
    body.pos.x = x;
    beginRenderEntityFrame(frame);
    classifyRenderEntity(frame, body, root);
    endRenderEntityFrame(frame);
    manager.beginFrame();
    if (refused) manager.noteRefusedDraw(leaf, 'program-not-linked');
    else manager.noteDrawn(leaf, leaf.geometry, leaf.material);
    present();
    ring.observeFrame({ frameDtMs: 16, rawFrameDtMs: 16 }, frame.frameId * 16);
  };
  draw(130);
  draw(5, true);
  draw(4);
  draw(4);
  draw(3, true);
  draw(2);
  attachLodState(root);
  root.userData.lod.resolve(180);
  draw(1);
  root.userData.lod.resolve(5);
  root.userData.lod.resolve(5);
  draw(0);
  draw(120);
  // A worker can publish a new body without mirroring the allocator cursor.
  const world = owner._presentationWorld = createPresentationWorld();
  world.allocateEntity(body);
  const worker = { nextOccupantGeneration: body.occupantGeneration + 1 };
  draw(120);
  body.id = 5;
  stampOccupantGeneration(worker, body);
  world.allocateEntity(body);
  draw(1);
  body.id = 6;
  body.type = 'fx';
  draw(1);
  const crowd = createCrowdDraw(owner.scene);
  const mate = root.clone();
  owner.scene.add(mate);
  body.type = 'wreck';
  body.id = 7;
  draw(120);
  draw(80);
  root.position.x = 0;
  crowd.sync([root, mate]);
  assert.equal(leaf.visible, false);
  list.opaque[0].object = owner.scene.children.find(child => child.isInstancedMesh && child.count);
  present.capture(crowd);
  crowd.end();
  present();
  crowd.dispose();
  installFlightGpuCounters(owner.renderer, state.render, () => true);
  owner.renderer.onFlightGpuSubmission('programLinks', 'composite', 'dust');
  const { drawMisses, drawEvents } = ring.ringReport().proof;
  assert.deepEqual(drawEvents.map(r => [r.event, r.id, r.kind, r.cause]), [
    ['lateFirstDraw', 2, 'prop', 'late compile'],
    ['disappeared', 2, 'prop', 'late compile'],
    ['lodJump', 2, 'prop', 'handoff'],
    ['lateCompile', 'effect:composite', 'effect', 'late compile'],
  ]);
  assert.equal(drawEvents[0].asset, 'place');
  assert.equal(drawEvents[0].y, 450);
  assert.ok(drawEvents[0].distance >= 100 && drawEvents[0].x > 800);
  assert.deepEqual(trace.exportJSON({ download: false }).drawEvents, drawEvents);
  assert.equal(drawMisses.lateFirstDraw, 1);
  assert.equal(drawMisses.disappeared, 1);
  assert.equal(drawMisses.lodJump, 1);
  assert.equal(drawMisses.popIn, 3);
  assert.equal(trace.exportJSON({ download: false }).columns.popIn.at(-1), 3);
  ring.destroy();
  manager.dispose();
});
