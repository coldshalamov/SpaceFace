import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  createAsteroidInstancePool, disposeAsteroidInstancePool, registerAsteroidBaseLeaf, syncAsteroidInstancePool,
} from '../src/render/instanceLayer/instanceLayer.js';
import { createUnreadyDrawableGuard } from '../src/render/pipelineReadiness.js';
import { render } from '../src/render/renderer.js';
import { createDisplaySample } from '../src/render/snapshotFence.js';
import { displayFixture } from './helpers/displaySample.mjs';
import { createRenderTable, createRenderTableWriter } from '../src/core/renderTable.js';
import { createBus } from '../src/core/eventBus.js';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import { buildSimInitParts } from '../src/runtime/simWorkerChannel.js';
import { beginFrameRecord } from '../src/render/presentedFrameRecord.js';
import { createPresentationWorld } from '../src/render/presentationWorld.js';
import { createPresentationPublisher } from '../src/render/presentationPublisher.js';
import { createPresentationJournal } from '../src/core/presentationJournal.js';
import { createSimLaneJournal } from '../src/core/simLaneJournal.js';
import { notePacedFrameSpend } from '../src/render/decodeTasks.js';
import { applyEntityMeshVisibility, shouldSubmitEntityMesh } from '../src/render/entityMeshVisibility.js';
import { createRenderEntityFrame } from '../src/render/renderEntityFrame.js';
import { currentResidencyContextGeneration, stampGeometryGpuResident } from '../src/render/residencyManager.js';

const DT = 1 / 60;

test('a drawn field rock keeps its pose and body while promotion reaches the delayed fence', () => {
  const player = { id: 1, type: 'ship', alive: true, pos: { x: 0, y: 0, z: 0 }, rot: 0 };
  const rock = { id: 299, type: 'asteroid', alive: true, occupantGeneration: 41, pos: { x: 11, y: 0, z: 0 }, rot: 0 };
  const state = { mode: 'flight', world: { currentSectorId: 'ceres' }, entities: new Map([[1, player]]) };
  const world = createPresentationWorld();
  const source = createPresentationJournal(1024);
  const publisher = createPresentationPublisher(world, state, { journal: source });
  const fence = createDisplaySample();
  const scene = new THREE.Scene();
  const owner = Object.assign(Object.create(render), {
    state, scene, _presentationWorld: world, _snapshotFence: fence, _posePackLifecycleGeneration: 5,
    _frameMembrane: { origin: { x: 0, z: 0 } },
  });
  const root = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  root.position.x = 10;
  root.userData.asteroidInstanceBody = body;
  root.userData.geometryPending = true;
  root.add(body);
  scene.add(root);
  stampGeometryGpuResident(body.geometry);
  const nativeRenderer = { renderBufferDirect: () => true };
  createUnreadyDrawableGuard(nativeRenderer);
  const drawBody = () => nativeRenderer.renderBufferDirect(null, scene, body.geometry, body.material, body, null);
  drawBody();
  assert.equal(owner._rememberFieldPromotionPose(root, rock.id, rock.occupantGeneration, 5), false);
  body.visible = false;
  root.userData.sfAdmittedOnce = true;
  const pool = createAsteroidInstancePool(scene);
  owner._asteroidInstancePool = pool;
  const sibling = new THREE.Group();
  const siblingBody = new THREE.Mesh(body.geometry, body.material);
  sibling.userData.asteroidInstanceBody = siblingBody;
  sibling.add(siblingBody);
  scene.add(sibling);
  assert.equal(registerAsteroidBaseLeaf(pool, { id: 300, type: 'asteroid' }, sibling), true);
  syncAsteroidInstancePool(pool);
  assert.equal(registerAsteroidBaseLeaf(pool, rock, root), true);
  assert.equal(owner._rememberFieldPromotionPose(root, rock.id, rock.occupantGeneration, 5), false,
    'a ready bucket drawing a sibling does not cover this rock before submission');
  syncAsteroidInstancePool(pool);
  assert.equal(owner._rememberFieldPromotionPose(root, rock.id, rock.occupantGeneration, 5), true,
    'the exact rock is allowed once the real pool submits its record');
  disposeAsteroidInstancePool(pool);
  scene.remove(sibling);
  delete root.userData.fieldPromotionPose;
  delete root.userData.sfAdmittedOnce;
  body.visible = true;
  nativeRenderer.__sfPresentedPass = true;
  drawBody();
  assert.equal(body.__sfPresentedMaterialContext, currentResidencyContextGeneration());
  body.__sfPresentedMaterialContext = currentResidencyContextGeneration() - 1;
  assert.equal(owner._rememberFieldPromotionPose(root, rock.id, rock.occupantGeneration, 5), false);
  drawBody();
  assert.equal(owner._rememberFieldPromotionPose(root, rock.id, rock.occupantGeneration, 5), true);
  root.userData.presentationOccupantGeneration = rock.occupantGeneration;
  function publish(tick, spawn = null) {
    if (spawn) source.recordSpawn(tick, spawn);
    else source.recordTransform(tick, player);
    publisher.consume(null, { atomic: true });
    fence.publish(world, tick * DT, 7);
    return fence.sample(tick * DT);
  }
  publish(1, player);
  for (let tick = 2; tick <= 60; tick++) publish(tick);
  state.entities.set(rock.id, rock);
  // The first published live slot replaces the dormant promotion on that draw.
  let firstApplied = null;
  for (let tick = 61; tick <= 63; tick++) {
    const alpha = publish(tick, tick === 61 ? rock : null);
    const slot = world.getSlotForEntityId(rock.id);
    const applied = owner._applyPresentationPose(slot, root, alpha);
    if (applied && firstApplied === null) firstApplied = tick;
    if (firstApplied !== null) assert.equal(applied, true, `tick ${tick}: once reached, the spawn stays posed`);
    const posed = owner._keepFieldPromotionPose(slot, root, rock, applied) || applied;
    applyEntityMeshVisibility(root, shouldSubmitEntityMesh({
      onLiveGlass: true, snapshotMissing: !posed, alreadyDrawn: true, geometryPending: root.userData.geometryPending,
    }));
    assert.equal(root.visible, true);
    assert.equal(root.position.x, applied ? 11 : 10);
    if (tick === 61) {
      const retained = root.userData.fieldPromotionPose;
      assert.equal(owner._keepFieldPromotionPose(slot, root, { ...rock, occupantGeneration: 42 }, false), false);
      assert.equal(root.userData.fieldPromotionPose, undefined);
      root.userData.fieldPromotionPose = retained;
      root.remove(body);
      assert.equal(owner._keepFieldPromotionPose(slot, root, rock, false), false);
      assert.equal(root.userData.fieldPromotionPose, undefined);
      root.add(body);
      root.userData.fieldPromotionPose = retained;
    }
  }
  assert.ok(firstApplied !== null && firstApplied <= 63,
    `the delayed fence reaches the live spawn within two ticks of it landing (tick ${firstApplied})`);
  assert.equal(root.userData.fieldPromotionPose, undefined);
});

function fixture(count = 2, mode = 'flight') {
  const world = createPresentationWorld({ capacity: count });
  for (let id = 1; id <= count; id++) {
    world.allocateEntity({ id, type: 'asteroid', alive: true, pos: { x: 10, y: 0, z: 0 }, occupantGeneration: id }, id);
  }
  const owner = Object.assign(Object.create(render), {
    state: { mode, simTime: DT, tick: 1, timeScale: 1, render: {}, world: { currentSectorId: 'test' } },
    _contextLost: true,
    _presentationWorld: world,
    _snapshotFence: createDisplaySample(),
    _presentationPublisher: { consume: (_frame, options) => {
      owner._lastPublicationAtomic = options?.atomic === true;
      return { applied: 1, rebuilt: false, appliedDelta: 0, spawnedCount: 0 };
    } },
    _notePicturePresent() {},
  });
  const present = sequence => owner.prepareFrame(0, DT, { completedTick: { sequence, tick: sequence, simTime: sequence * DT } });
  return { owner, world, present };
}

test('live completed poses publish even after background admission spends its frame budget', t => {
  t.mock.method(performance, 'now', () => 100);
  const { owner, present } = fixture();
  notePacedFrameSpend(100);
  present(1);
  const snapshot = owner._snapshotFence.latestSnapshot();
  assert.ok(snapshot, 'background work must not hold the live world pose');
  assert.equal(owner._lastPublicationAtomic, true, 'the source mirror must finish before packing a live tick');
  assert.equal(snapshot.simTime, DT);
  assert.equal(owner._snapshotSourceTick, 1);
  assert.equal(snapshot.presentedPose(1, {}).x, 10);
  assert.equal(snapshot.presentedPose(2, {}).x, 10);
  assert.equal(snapshot.lastBytesPacked, 0);
});

function productionPoseLane(t, { transfer = false } = {}) {
  const posts = [];
  let receive = null;
  const state = {
    entities: new Map(), entityList: [], settings: { controls: { mouse: {} } }, mode: 'flight',
    render: {}, meta: { seed: 1 }, input: {}, ui: { screenStack: [] }, tick: 0, simTime: 0, accumulator: 0,
    timeScale: 1, world: { currentSectorId: 'test' }, playerId: 0,
  };
  let parts;
  if (transfer) {
    const isolation = Object.getOwnPropertyDescriptor(globalThis, 'crossOriginIsolated');
    Object.defineProperty(globalThis, 'crossOriginIsolated', { configurable: true, value: false });
    try { parts = buildSimInitParts(); } finally {
      if (isolation) Object.defineProperty(globalThis, 'crossOriginIsolated', isolation);
      else delete globalThis.crossOriginIsolated;
    }
  } else {
    parts = buildSimInitParts();
  }
  const lane = createSimLaneRuntime({
    state, registry: {}, bus: createBus(),
    flags: { lane: 'worker', warnings: [], sab: false, sabEnvelope: false },
    clockMode: 'worker-local',
    channelFactory: () => ({
      simInitParts: parts,
      post(msg) { posts.push(msg); },
      onMessage(handler) { receive = handler; },
      terminate() {},
    }),
  });
  t.after(() => lane.close());
  receive({
    kind: 'ready', seq: posts[0].seq,
    leanTransport: {
      enabled: true, ringMode: transfer ? 'spill' : 'ring',
      renderTable: true, renderRoster: true, transferRoster: transfer,
    },
  });
  return { lane, parts, receive };
}

for (const transfer of [false, true]) {
  test(`live ${transfer ? 'posted' : 'shared'} hull, root and anchor sample the same commit without repacking`, t => {
    const { owner, world, present } = fixture(1);
    const rock = world.entityRefs[0];
    const { lane, parts, receive } = productionPoseLane(t, { transfer });
    const table = transfer ? createRenderTable({ capacity: 16, transfer: true }) : parts.renderTableDescriptor;
    const writer = createRenderTableWriter(table);
    const rows = owner.state.entities = new Map([[rock.id, rock]]);
    owner._frameMembrane = { origin: { x: 1, y: 1, z: 2 } };
    const mesh = new THREE.Group();
    mesh.userData.hull = new THREE.Group();
    const display = owner._snapshotFence;
    const commit = (tick, n) => {
      rock.pos = { x: n, y: n * 0.5, z: 10 };
      rock.bank = n / 100;
      rock.rot = n / 20;
      writer.writeTick({ entities: rows }, tick, tick * DT, tick);
      if (transfer) {
        const buffer = writer.takeTransfer();
        assert.ok(buffer);
        receive({ kind: 'poseTable', sequence: tick, buffer });
      }
      lane.runner.prepareWithoutAdvance();
      present(tick);
    };
    const draw = time => {
      const a = display.sample(time);
      const record = beginFrameRecord(owner.state, a, display, DT, DT);
      owner._snapshotPresentationAlpha = a;
      owner._snapshotPresentationSequence = display.sequence;
      assert.equal(owner._applyPresentationPose(0, mesh, a), true);
      const anchor = record.presented(rock.id, {});
      assert.ok(Math.abs(anchor.x - (mesh.position.x + 1)) < 1e-8);
      return anchor;
    };
    commit(1, 2);
    commit(2, 10);
    const sample = draw(1.5 * DT);
    assert.ok(Math.abs(sample.x - 6) < 1e-8);
    assert.ok(Math.abs(mesh.rotation.y + sample.rot) < 1e-8);
    assert.ok(Math.abs(mesh.position.y - 2) < 1e-8);
    assert.ok(Math.abs(mesh.userData.hull.rotation.x - 0.06) < 1e-8);
    assert.equal(draw(4 * DT).x, 10, 'stall holds newest');
    rock.flags = { noInterp: true };
    rock.quat = { x: 0.6, y: 0, z: 0, w: 0.8 };
    commit(3, 20);
    assert.equal(draw(2.5 * DT).x, 20);
    assert.ok(Math.abs(mesh.quaternion.x - 0.6) < 1e-8, 'free attitude uses the world quaternion sign');
    delete rock.flags.noInterp;
    rock.quat = { x: -0.6, y: 0, z: 0, w: -0.8 };
    commit(4, 28);
    draw(3.5 * DT);
    assert.ok(Math.abs(Math.abs(mesh.quaternion.x) - 0.6) < 1e-8, 'opposite quaternion signs cannot collapse the tumble');
    assert.equal(display.lastBytesPacked, 0);
  });
}

test('a repeated RTB2 roster reapplies only after journal writes or a new world', t => {
  const world = createPresentationWorld();
  const row = { entityId: 1, generation: 1, x: 0, y: 0, z: 0, rot: 0 };
  world.allocateRecord(row, { id: 1 });
  const { lane, parts } = productionPoseLane(t);
  const writer = createRenderTableWriter(parts.renderTableDescriptor);
  const entity = { id: 1, alive: true, occupantGeneration: 1, pos: { x: 10, y: 0, z: 0 }, rot: 0 };
  writer.writeTick({ entities: new Map([[1, entity]]) }, 1, DT, 0);
  lane.runner.prepareWithoutAdvance();
  const owner = Object.assign(Object.create(render), { _presentationWorld: world });
  const apply = t.mock.method(world, 'applySharedPoseTable');
  const slot = world.getSlotForEntityId(1);

  owner._applySharedPoseFeed({ applied: 0 });
  assert.equal(world.x[slot], 10);
  owner._applySharedPoseFeed({ applied: 0 });
  assert.equal(apply.mock.callCount(), 1);
  world.applyTransform({ ...row, x: 2 });
  assert.equal(world.x[slot], 2);
  owner._applySharedPoseFeed({ applied: 1 });
  assert.equal(world.x[slot], 10, 'a late transform cannot restore the older pose');

  const next = owner._presentationWorld = createPresentationWorld();
  next.allocateRecord(row, { id: 1 });
  owner._applySharedPoseFeed({ applied: 0 });
  assert.equal(next.x[next.getSlotForEntityId(1)], 10);
});

test('loading and first flight publish without walking a packed world', () => {
  const { owner, world, present } = fixture(2048, 'loading');
  present(1);
  assert.equal(owner._snapshotFence.presentedPose(2048, {}).x, 10);
  world.x.fill(20);
  owner.state.mode = 'flight'; owner.state.simTime = 2 * DT; owner.state.tick = 2;
  present(2);
  const snapshot = owner._snapshotFence.latestSnapshot();
  assert.ok(snapshot, 'the first live present must finish its pose pack');
  assert.equal(snapshot.simTime, 2 * DT);
  assert.equal(owner._snapshotSourceTick, 2);
  assert.equal(snapshot.presentedPose(2048, {}).x, 20);
  assert.equal(snapshot.lastBytesPacked, 0);
});

test('entering flight repacks a repaired loading fallback at the same completed sequence', t => {
  let clock = 1000;
  t.mock.method(performance, 'now', () => (clock += 5));
  const { owner, present } = fixture(600, 'loading');
  const rows = Array.from({ length: 600 }, (_, index) => ({
    id: index + 1, type: 'ship', alive: true,
    pos: { x: 10, y: 0, z: 0 }, prevPos: { x: 10, y: 0, z: 0 }, rot: 0,
  }));
  const world = createPresentationWorld();
  world.rebuildFromEntities(rows);
  owner._presentationWorld = world;
  owner.state.entityList = rows;
  owner.state.entities = new Map(rows.map(row => [row.id, row]));
  const journal = createSimLaneJournal();
  journal.requestRebuild();
  const publisher = createPresentationPublisher(world, owner.state, { journal });
  owner._presentationPublisher = publisher;
  owner._snapshotFence.publish(world, DT, 0, null);
  owner._snapshotSourceTick = 1;
  for (const row of rows) row.pos.x = 20;
  publisher.consume({ journal, journalValid: false, completedTickCount: 1 });
  owner.state.mode = 'flight';
  present(1);
  const snapshot = owner._snapshotFence.latestSnapshot();
  assert.equal(snapshot.world.activeCount, rows.length);
  for (const row of rows) assert.equal(snapshot.presentedPose(row.id, {}).x, 20);
});

function rebuildFlightFixture() {
  const { owner } = fixture();
  const player = {
    id: 1, type: 'ship', isPlayer: true, alive: true, occupantGeneration: 9,
    pos: { x: 0, y: 0, z: 0 }, prevPos: { x: 0, y: 0, z: 0 }, rot: 0,
  };
  const npc = { ...player, id: 2, isPlayer: false, occupantGeneration: 10,
    pos: { x: 30, y: 0, z: 0 }, prevPos: { x: 30, y: 0, z: 0 } };
  const state = owner.state;
  state.playerId = player.id;
  state.entities = new Map([[player.id, player], [npc.id, npc]]);
  state.entityList = [player, npc];
  owner._frameMembrane = { origin: { x: 0, z: 0 } };
  owner._presentationFrameDt = DT;
  const world = owner._presentationWorld = createPresentationWorld();
  const fence = owner._snapshotFence;
  const journal = createSimLaneJournal();
  const source = createPresentationJournal(1024);
  const publisher = createPresentationPublisher(world, state, { journal });
  let publication;
  owner._presentationPublisher = {
    ...publisher,
    consume(frame, options) {
      publication = publisher.consume(frame, options);
      return publication;
    },
  };
  const mesh = { position: { x: 0, y: 0, z: 0 }, rotation: { y: 0 }, userData: {} };
  function draw() {
    const alpha = fence.sample();
    owner._snapshotPresentationAlpha = alpha;
    owner._snapshotPresentationSequence = fence.sequence;
    assert.equal(owner._applyPresentationPose(world.getSlotForEntityId(1), mesh, alpha), true);
    return { time: fence.presentedTimeS, raw: fence.presentedPose(1).x, drawn: mesh.position.x };
  }
  function publish(tick, { rebuild = false, lifecycleGeneration = 0 } = {}) {
    state.tick = tick;
    state.simTime = tick * DT;
    const completedTick = { sequence: tick, tick, simTime: state.simTime };
    const start = source.getWriteSequence();
    if (rebuild) source.rebuildFrom(state.entityList, tick);
    else source.recordTransform(tick, player);
    const end = source.getWriteSequence();
    source.markTransferredThrough(end);
    const scalars = new Float64Array((end - start) * 18);
    let index = 0;
    source.visitRange(start, end, {}, record => {
      scalars.set([
        record.tick, record.sequence, record.entityId, record.generation, record.revision,
        record.x, record.y, record.z, record.prevX, record.prevY, record.prevZ,
        record.rot, record.bank, record.pitch, record.prevRot, record.prevBank, record.prevPitch,
        record.visualRevision,
      ], index++ * 18);
    });
    const pack = { start, end, count: end - start, scalars, typeTable: ['ship'],
      kinds: new Uint8Array(end - start).fill(rebuild ? 1 : 3), typeIndex: new Uint16Array(end - start) };
    if (rebuild) assert.equal(journal.applyRebuildPack({ start, end, pack }), true);
    else assert.equal(journal.applyPack(pack), true);
    owner.prepareFrame(0, DT, {
      journal, journalStart: start, journalEnd: end, journalValid: true,
      journalFullRebuild: rebuild, journalRebuildGeneration: journal.getRebuildGeneration(),
      completedTick, lifecycleGeneration,
    });
    return publication;
  }

  for (let tick = 1; tick <= 120; tick++) {
    player.prevPos.x = player.pos.x;
    player.pos.x = tick * DT * 390;
    publish(tick, { rebuild: tick === 1 });
    draw();
  }
  let before;
  for (let frame = 0; frame < 60; frame++) before = draw();
  assert.equal(before.drawn, player.pos.x, 'a worker silence holds the last committed position');
  assert.equal(before.time, state.simTime);
  return { owner, state, player, npc, world, fence, publish, draw, before, mesh };
}

test('a stalled same-life worker rebuild retains the player and takes the recovered tick', () => {
  const { state, player, npc, world, fence, publish, draw, before } = rebuildFlightFixture();
  const playerHandle = world.handleForEntityId(player.id);
  const npcHandle = world.handleForEntityId(npc.id);
  const epoch = fence.newestSnapshot().poseEpoch;
  const replacement = { ...npc, occupantGeneration: 11, pos: { x: -220, y: 0, z: 0 } };
  state.entityList[1] = replacement;
  state.entities.set(npc.id, replacement);
  player.prevPos.x = player.pos.x;
  player.pos.x += 390 * DT;
  const publication = publish(121, { rebuild: true });
  const after = draw();
  assert.equal(publication.retainedPlayerPose, true);
  assert.equal(fence.newestSnapshot().poseEpoch, epoch);
  assert.equal(world.handleForEntityId(player.id).generation, playerHandle.generation);
  assert.notEqual(world.handleForEntityId(player.id).sourceGeneration, playerHandle.sourceGeneration);
  assert.equal(fence.presentedPose(player.id).x, player.pos.x, 'the rebuilt SPAWN supplies the new pose');
  assert.ok(after.time >= before.time);
  assert.ok(after.raw >= before.raw);
  assert.ok(after.drawn >= before.drawn);
  assert.notEqual(world.handleForEntityId(npc.id).generation, npcHandle.generation);
  assert.equal(fence.presentedPose(npc.id).x, -220, 'the recycled NPC never blends against its old life');
});

test('a reused player ID or hard lifecycle boundary reseats after a stall', () => {
  for (const boundary of ['player life', 'sector', 'restore', 'explicit relocation']) {
    const { owner, state, player, world, fence, publish, draw } = rebuildFlightFixture();
    const epoch = fence.newestSnapshot().poseEpoch;
    const playerHandle = world.handleForEntityId(player.id);
    if (boundary === 'player life') player.occupantGeneration++;
    if (boundary === 'sector') state.world.currentSectorId = 'another-sector';
    if (boundary === 'explicit relocation') owner._resetRelocatedPlayerPose();
    player.pos.x = 806;
    const publication = publish(121, { rebuild: true, lifecycleGeneration: boundary === 'restore' ? 1 : 0 });
    assert.equal(publication.retainedPlayerPose, false, boundary);
    assert.ok(fence.newestSnapshot().poseEpoch > epoch, boundary);
    assert.notEqual(world.handleForEntityId(player.id).generation, playerHandle.generation, boundary);
    const after = draw();
    assert.deepEqual([after.raw, after.drawn], [806, 806], boundary);
  }
});

test('the player pose has one writer and no separate lead', () => {
  const { fence, draw, mesh } = rebuildFlightFixture();
  const pose = draw();
  assert.equal(mesh.position.x, pose.raw);
  assert.equal(mesh.position.z, fence.presentedPose(1).z);
  assert.equal(mesh.rotation.y, -fence.presentedPose(1).rot);
  assert.equal(fence.leadTimeS, fence.presentedTimeS, 'player and world share one presented moment');
});

test('a live view sweep shares the selected pose pair while paced views read newly published packs', t => {
  const world = createPresentationWorld();
  const { display: fence, publish } = displayFixture(world);
  const origin = { x: 100, z: 0 };
  const scene = new THREE.Scene();
  const entities = new Map();
  const meshes = new Map();
  function bind(id, x, life = 1) {
    const entity = { id, type: 'ship', alive: true, occupantGeneration: life, pos: { x, y: 0, z: 0 }, rot: 0 };
    const handle = world.allocateRecord({ type: 'ship', entityId: id, generation: life, x, y: 0, z: 0, rot: 0 }, entity);
    const mesh = new THREE.Group();
    mesh.position.x = x - origin.x;
    mesh.userData = { authoredAssetState: 'authored', sfAdmittedOnce: true };
    scene.add(mesh);
    world.bindMesh(handle, mesh, entity);
    entities.set(id, entity);
    meshes.set(id, mesh);
    return { mesh, handle };
  }
  const moving = bind(11, 104);
  const hiding = bind(12, 105);
  const steady = bind(13, 115);
  const old = bind(14, 118);
  publish([...entities.values()], DT);

  function move(id, x) {
    const entity = entities.get(id);
    entity.pos.x = x;
    world.refreshVisibleEntity(world.getSlotForEntityId(id), entity);
  }
  move(11, 112);
  move(12, 110);
  publish([...entities.values()], 2 * DT);
  world.retire(14, 1);
  const recycled = bind(14, 120, 2);
  assert.notEqual(recycled.handle.generation, old.handle.generation);
  world.clearDirty(steady.handle.slot);
  world.clearDirty(recycled.handle.slot);

  const visible = [moving.handle, steady.handle, recycled.handle];
  const query = {
    visibleCount: visible.length,
    visibleSlots: visible.map(handle => handle.slot),
    visibleGenerations: visible.map(handle => handle.generation),
    hiddenCount: 1, hiddenSlots: [hiding.handle.slot], hiddenGenerations: [hiding.handle.generation],
    candidateCount: 4, culledCount: 1,
  };
  const owner = Object.assign(Object.create(render), {
    state: { mode: 'flight', fly: {}, world: {}, render: {}, entities, accumulator: 0.5 * DT },
    scene, _meshes: meshes,
    _frameMembrane: { origin, toLocal: pose => pose },
    _snapshotFence: fence,
    _snapshotPresentationSequence: fence.sequence,
    _snapshotPresentationAlpha: 0.25,
    _presentationWorld: world,
    _presentationQueryOptions: {},
    _presentationQueries: { query: () => query },
    _entityViewCullBounds: () => ({ x: 0, z: 0, halfX: 100, halfZ: 100, glassHalfX: 100, glassHalfZ: 100 }),
    _entityFrame: createRenderEntityFrame(),
    _entityViewDiagnostics: {},
    _hlodDiagnostics: {},
    _syncShadowCasterPolicyChecked: () => null,
  });
  const latestRead = t.mock.method(fence, 'latestSnapshot');
  const previousRead = t.mock.method(fence, 'previousSnapshot');
  owner.syncEntityViews(0);
  assert.equal(latestRead.mock.callCount(), 1);
  assert.equal(previousRead.mock.callCount(), 0, 'the selected pair already contains the previous commit');
  assert.equal(moving.mesh.position.x, 6, 'visible motion follows the selected interpolation alpha');
  assert.equal(hiding.mesh.position.x, 10, 'the exiting root takes the current pose');
  assert.equal(hiding.mesh.userData.sfRowFaultedEpoch, undefined, 'leaving view must not quarantine the mesh');
  assert.equal(steady.mesh.visible, true, 'a clean row accepts its matching completed life');
  assert.equal(recycled.mesh.visible, false, 'a clean row rejects the prior occupant’s completed pose');

  const steps = owner.syncEntityViewsSteps(0);
  assert.equal(steps.next().done, false);
  move(11, 116);
  publish([...entities.values()], 3 * DT);
  fence.sample(2.5 * DT);
  while (!steps.next().done) {}
  assert.equal(moving.mesh.position.x, 14, 'the paced sweep sees the next pair and recomputes its alpha');
  assert.equal(recycled.mesh.visible, true, 'the paced sweep sees the recycled life once it is packed');
});
