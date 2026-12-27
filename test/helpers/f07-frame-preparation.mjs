import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { createPresentationJournal } from '../../src/core/presentationJournal.js';
import { createRenderTable, createRenderTableReader, createRenderTableWriter } from '../../src/core/renderTable.js';
import { runRenderUpdatePhase } from '../../src/core/renderUpdatePhase.js';
import { setActivePoseFeed } from '../../src/core/simPoseTable.js';
import { createPresentationPublisher } from '../../src/render/presentationPublisher.js';
import { createPresentationWorld, PRESENTATION_DIRTY } from '../../src/render/presentationWorld.js';
import { createDisplaySample } from '../../src/render/snapshotFence.js';
import { render } from '../../src/render/renderer.js';
import { beginWorldFrame, resetWorldFrame } from '../../src/render/worldFrame.js';

const DT = 1 / 60;

function entity(id, { type = 'ship', x = 0, z = 0, occupantGeneration = 1, flags = {} } = {}) {
  return {
    id, type, alive: true, occupantGeneration,
    pos: { x, y: 0, z }, prevPos: { x, y: 0, z },
    rot: 0, prevRot: 0, bank: 0, prevBank: 0, pitch: 0, prevPitch: 0,
    radius: 4, flags, presentationVisualRevision: 0, data: {},
  };
}

function disableDevPoseAge(t) {
  const hadDevFlag = Object.hasOwn(globalThis, '__SPACEFACE_DEV__');
  const previous = globalThis.__SPACEFACE_DEV__;
  globalThis.__SPACEFACE_DEV__ = false;
  t.after(() => {
    if (hadDevFlag) globalThis.__SPACEFACE_DEV__ = previous;
    else delete globalThis.__SPACEFACE_DEV__;
  });
}

function countedSnapshot(raw) {
  const counter = { reads: 0 };
  const rows = new Proxy(raw.rows, {
    get(target, property) {
      if (typeof property === 'string' && /^\d+$/.test(property)) counter.reads++;
      return target[property];
    },
  });
  return { snapshot: { ...raw, rows }, counter };
}

function trackIndexWrites(world, key) {
  const counts = new Map();
  world[key] = new Proxy(world[key], {
    set(target, property, value) {
      if (typeof property === 'string' && /^\d+$/.test(property)) {
        const index = Number(property);
        counts.set(index, (counts.get(index) || 0) + 1);
      }
      target[property] = value;
      return true;
    },
  });
  return counts;
}

function frameOwner({ state, world, publisher, fence, meshes, scene }) {
  return Object.assign(Object.create(render), {
    state, scene, renderer: {},
    _presentationWorld: world,
    _presentationPublisher: publisher,
    _presentationHandleScratch: {},
    _meshesVersion: 0,
    _meshes: meshes,
    _snapshotFence: fence,
    _frameMembrane: {
      origin: { x: 0, y: 0, z: 0 },
      toLocal: (pose, out = {}) => Object.assign(out, pose),
      sync: () => ({ changed: false }),
    },
    _shadowPolicyOptions: () => ({}),
    _queueHiddenSubtreeFreeze() {},
    _prepareFrameExtent() { return true; },
    _maintainPresentedWorld() {},
    _posePresentedCamera(alpha, clock) { return clock; },
    _prepareInstanceFeed() { return 0; },
    _prepareWorldLighting() {},
    _preparePresentedShadows() { return null; },
    _syncAuthoredInstanceSubmission() {},
    _syncAsteroidInstanceSubmission() {},
  });
}

function presentationFrame(journal, tick, start, end, sequence = tick) {
  return {
    journal,
    journalStart: start,
    journalEnd: end,
    journalFullRebuild: false,
    journalRebuildGeneration: 0,
    journalValid: true,
    worldFrame: beginWorldFrame({ wallDt: DT, presentedS: tick * DT }),
    completedTick: { sequence, tick: sequence, simTime: sequence * DT },
  };
}

function poseTable() {
  const table = createRenderTable({ capacity: 8, shared: false });
  const writer = createRenderTableWriter(table, { generationOf: e => e.occupantGeneration });
  const reader = createRenderTableReader(table);
  return { writer, reader };
}

function stateFor(entities) {
  const list = Array.isArray(entities) ? entities : [entities];
  return {
    mode: 'flight', tick: 1, simTime: DT, playerId: 0,
    world: { currentSectorId: 'test-sector', enterSerial: 0 },
    settings: { video: {} },
    ui: { screenStack: [], docked: false },
    entities: new Map(list.map(value => [value.id, value])),
    entityList: list,
    render: {},
  };
}

test('repeated flight frames reuse publication, table poses, bindings and the fence pack', (t) => {
  disableDevPoseAge(t);
  t.after(() => { setActivePoseFeed(null); resetWorldFrame(); });
  const ship = entity(7, { occupantGeneration: 3 });
  const state = stateFor(ship);
  const journal = createPresentationJournal(16);
  journal.recordSpawn(1, ship);
  journal.markTransferredThrough(journal.getWriteSequence());
  const tableState = { entities: new Map([[ship.id, ship]]), playerId: 0 };
  const { writer, reader } = poseTable();
  ship.pos.x = 12;
  writer.writeTick(tableState, 1, DT, 0);
  const feed = countedSnapshot(reader.read(1).snapshot);
  const world = createPresentationWorld({ capacity: 8 });
  const bind = t.mock.method(world, 'bindMesh');
  const apply = t.mock.method(world, 'applySharedPoseTable');
  const visit = t.mock.method(journal, 'visitRange');
  const xWrites = trackIndexWrites(world, 'x');
  const publisher = createPresentationPublisher(world, state, { journal });
  const fence = createDisplaySample();
  const mesh = new THREE.Group();
  mesh.userData.presentationOccupantGeneration = ship.occupantGeneration;
  const scene = new THREE.Scene();
  scene.add(mesh);
  const owner = frameOwner({
    state, world, publisher, fence, meshes: new Map([[ship.id, mesh]]), scene,
  });
  const order = [];
  const prepare = owner.prepareFrame;
  owner.prepareFrame = function (...args) {
    order.push('prepare');
    return prepare.apply(this, args);
  };
  owner.drawPreparedFrame = () => { order.push('draw'); return true; };
  const vfx = { update() { order.push('vfx'); } };
  const feel = { frame() { order.push('feel'); } };
  const ui = { frame() { order.push('ui'); } };
  const present = frame => runRenderUpdatePhase({
    state, render: owner, vfx, feel, ui, presentationFrame: frame,
  });

  setActivePoseFeed({ active: true, tableReader: reader, snapshot: feed.snapshot });
  const firstFrame = presentationFrame(journal, 1, 0, 1);
  assert.equal(present(firstFrame), true);
  assert.equal(firstFrame.worldSubmitted, true);
  assert.deepEqual(order, ['prepare', 'vfx', 'draw', 'feel', 'ui']);
  const slot = world.getSlotForEntityId(ship.id);
  assert.equal(slot, 0);
  assert.equal(world.x[slot], 12);
  assert.ok(world.poseOffsets[slot] > 0);
  assert.strictEqual(world.meshRefs[slot], mesh);
  assert.equal(world.pendingMeshBindings.size, 0);
  assert.equal(bind.mock.callCount(), 1);
  assert.equal(apply.mock.callCount(), 1);
  assert.equal(visit.mock.callCount(), 1);
  assert.equal(feed.counter.reads, 13, 'first table bind visits row identity and pose fields');
  assert.equal(xWrites.get(slot), 1);
  assert.equal(fence.sequence, 1);
  assert.equal(publisher.getDiagnostics().appliedRecords, 1);

  const baseline = {
    binds: bind.mock.callCount(), applies: apply.mock.callCount(), visits: visit.mock.callCount(),
    reads: feed.counter.reads, writes: xWrites.get(slot), fence: fence.sequence,
  };
  world.clearDirty(slot);
  order.length = 0;
  const repeated = presentationFrame(journal, 1, 1, 1);
  assert.equal(present(repeated), true);
  assert.deepEqual(order, ['prepare', 'vfx', 'draw', 'feel', 'ui']);
  assert.equal(bind.mock.callCount(), baseline.binds);
  assert.equal(apply.mock.callCount(), baseline.applies);
  assert.equal(visit.mock.callCount(), baseline.visits);
  assert.equal(feed.counter.reads, baseline.reads, 'a repeated frame does not revisit table rows');
  assert.equal(xWrites.get(slot), baseline.writes, 'a repeated frame writes no pose bytes');
  assert.equal(fence.sequence, baseline.fence, 'a repeated frame reuses the fence pack');
  assert.equal(world.dirtyMasks[slot], 0);
  assert.equal(world.revisions[slot], 1);
  assert.equal(world.visualRevisions[slot], 0);
  assert.equal(publisher.getDiagnostics().idempotentFrames, 1);

  ship.prevPos.x = ship.pos.x;
  ship.pos.x = 20;
  writer.writeTick(tableState, 2, 2 * DT, 16);
  const movedFeed = countedSnapshot(reader.read(2).snapshot);
  setActivePoseFeed({ active: true, tableReader: reader, snapshot: movedFeed.snapshot });
  order.length = 0;
  assert.equal(present(presentationFrame(journal, 2, 1, 1, 2)), true);
  assert.deepEqual(order, ['prepare', 'vfx', 'draw', 'feel', 'ui']);
  assert.equal(world.x[slot], 20);
  assert.equal(xWrites.get(slot), baseline.writes + 1);
  assert.equal(movedFeed.counter.reads, 10, 'an unchanged roster walks only pose slots');
  assert.equal(bind.mock.callCount(), baseline.binds);
  assert.equal(apply.mock.callCount(), baseline.applies + 1);
  assert.equal(visit.mock.callCount(), baseline.visits);
  assert.equal(fence.sequence, baseline.fence + 1);
  assert.strictEqual(world.poseBinding.latest, movedFeed.snapshot);
});

test('pose feed owner, epoch and snapshot replacement reapply while clearing the feed hands pose back', (t) => {
  disableDevPoseAge(t);
  t.after(() => { setActivePoseFeed(null); resetWorldFrame(); });
  const ship = entity(7, { occupantGeneration: 3 });
  const state = stateFor(ship);
  const journal = createPresentationJournal(32);
  journal.recordSpawn(1, ship);
  journal.markTransferredThrough(journal.getWriteSequence());
  const tableState = { entities: new Map([[ship.id, ship]]), playerId: 0 };
  const first = poseTable();
  ship.pos.x = 12;
  first.writer.writeTick(tableState, 1, DT, 0);
  const feedA = countedSnapshot(first.reader.read(1).snapshot);
  const second = poseTable();
  ship.pos.x = 22;
  second.writer.writeTick(tableState, 1, DT, 0);
  const feedB = countedSnapshot(second.reader.read(1).snapshot);
  const world = createPresentationWorld({ capacity: 8 });
  const apply = t.mock.method(world, 'applySharedPoseTable');
  const xWrites = trackIndexWrites(world, 'x');
  const publisher = createPresentationPublisher(world, state, { journal });
  const fence = createDisplaySample();
  const mesh = new THREE.Group();
  mesh.userData.presentationOccupantGeneration = ship.occupantGeneration;
  const scene = new THREE.Scene();
  scene.add(mesh);
  const owner = frameOwner({
    state, world, publisher, fence, meshes: new Map([[ship.id, mesh]]), scene,
  });
  owner.drawPreparedFrame = () => true;
  const present = frame => runRenderUpdatePhase({
    state, render: owner, vfx: { update() {} }, feel: { frame() {} }, ui: { frame() {} },
    presentationFrame: frame,
  });

  setActivePoseFeed({ active: true, tableReader: first.reader, snapshot: feedA.snapshot });
  assert.equal(present(presentationFrame(journal, 1, 0, 1)), true);
  const slot = world.getSlotForEntityId(ship.id);
  assert.equal(world.x[slot], 12);
  assert.equal(feedA.counter.reads, 13);
  assert.equal(apply.mock.callCount(), 1);
  assert.strictEqual(world.poseBinding.owner, first.reader);

  setActivePoseFeed({ active: true, tableReader: second.reader, snapshot: feedB.snapshot });
  assert.equal(present(presentationFrame(journal, 2, 1, 1, 2)), true);
  assert.equal(world.x[slot], 22, 'a new table owner replaces the old owner pose');
  assert.equal(feedB.counter.reads, 13, 'an owner change rebinds the roster');
  assert.equal(apply.mock.callCount(), 2);
  assert.strictEqual(world.poseBinding.owner, second.reader);
  assert.equal(world.poseBinding.epoch, feedB.snapshot.epoch);

  second.writer.reset();
  ship.pos.x = 32;
  second.writer.writeTick(tableState, 3, 3 * DT, 0);
  const feedC = countedSnapshot(second.reader.read(3).snapshot);
  assert.notEqual(feedC.snapshot.epoch, feedB.snapshot.epoch);
  setActivePoseFeed({ active: true, tableReader: second.reader, snapshot: feedC.snapshot });
  assert.equal(present(presentationFrame(journal, 3, 1, 1, 3)), true);
  assert.equal(world.x[slot], 32, 'a new table epoch re-reads the roster');
  assert.equal(feedC.counter.reads, 13);
  assert.equal(apply.mock.callCount(), 3);
  assert.equal(world.poseBinding.epoch, feedC.snapshot.epoch);

  ship.pos.x = 42;
  second.writer.writeTick(tableState, 4, 4 * DT, 0);
  const feedD = countedSnapshot(second.reader.read(4).snapshot);
  assert.equal(feedD.snapshot.epoch, feedC.snapshot.epoch);
  assert.equal(feedD.snapshot.membership, feedC.snapshot.membership);
  setActivePoseFeed({ active: true, tableReader: second.reader, snapshot: feedD.snapshot });
  assert.equal(present(presentationFrame(journal, 4, 1, 1, 4)), true);
  assert.equal(world.x[slot], 42);
  assert.equal(feedD.counter.reads, 10, 'a same-member snapshot walks only pose slots');
  assert.equal(apply.mock.callCount(), 4);

  const repeatedWrites = xWrites.get(slot);
  assert.equal(present(presentationFrame(journal, 4, 1, 1, 4)), true);
  assert.equal(world.x[slot], 42);
  assert.equal(feedD.counter.reads, 10);
  assert.equal(apply.mock.callCount(), 4);
  assert.equal(xWrites.get(slot), repeatedWrites);

  ship.pos.x = 99;
  journal.recordTransform(5, ship);
  const beforeTableOwned = xWrites.get(slot);
  const tableOwnedFrame = presentationFrame(journal, 5, 1, journal.getWriteSequence(), 5);
  assert.equal(present(tableOwnedFrame), true);
  assert.equal(world.x[slot], 42, 'the active table still owns the pose over the journal transform');
  assert.equal(xWrites.get(slot), beforeTableOwned, 'the table-owned journal record writes no pose');
  assert.equal(feedD.counter.reads, 10);
  assert.strictEqual(world.poseBinding.latest, feedD.snapshot);
  journal.markTransferredThrough(journal.getWriteSequence());

  setActivePoseFeed(null);
  ship.pos.x = 77;
  journal.recordTransform(6, ship);
  const beforeHandback = xWrites.get(slot);
  const handbackFrame = presentationFrame(journal, 6, 2, journal.getWriteSequence(), 6);
  assert.equal(present(handbackFrame), true);
  assert.equal(world.x[slot], 77, 'clearing the feed returns the pose to the journal');
  assert.equal(xWrites.get(slot), beforeHandback + 1, 'handback writes the journal pose once');
  assert.equal(apply.mock.callCount(), 4, 'no table application after handback');
  assert.strictEqual(world.poseBinding.latest, null);
  assert.ok(world.poseOffsets[slot] > 0);
});

test('a late mesh binds a published row once and clears its pending binding', (t) => {
  disableDevPoseAge(t);
  const ship = entity(7, { x: 3, occupantGeneration: 3 });
  const state = stateFor(ship);
  const journal = createPresentationJournal(16);
  journal.recordSpawn(1, ship);
  const world = createPresentationWorld({ capacity: 8 });
  const publisher = createPresentationPublisher(world, state, { journal });
  const scene = new THREE.Scene();
  const owner = frameOwner({
    state, world, publisher, fence: createDisplaySample(), meshes: new Map(), scene,
  });
  publisher.consume(null, { atomic: true });
  const slot = world.getSlotForEntityId(ship.id);
  assert.equal(world.pendingMeshBindings.has(slot), true);
  assert.equal(world.meshRefs[slot], null);
  const bind = t.mock.method(world, 'bindMesh');

  const mesh = new THREE.Group();
  mesh.userData.presentationOccupantGeneration = ship.occupantGeneration;
  scene.add(mesh);
  owner._meshes.set(ship.id, mesh);
  world.clearDirty(slot);
  owner._bindPresentedRows();
  assert.equal(world.pendingMeshBindings.size, 0);
  assert.strictEqual(world.meshRefs[slot], mesh);
  assert.strictEqual(world.boundEntityRefs[slot], ship);
  assert.equal(bind.mock.callCount(), 1);
  assert.equal(ship.mesh, mesh);
  const required = PRESENTATION_DIRTY.BINDING | PRESENTATION_DIRTY.TRANSFORM | PRESENTATION_DIRTY.VISIBILITY;
  assert.equal(world.dirtyMasks[slot] & required, required);

  owner._bindPresentedRows();
  assert.equal(bind.mock.callCount(), 1, 'a repeated bind pass leaves the late mesh bound once');
  assert.equal(owner._bindPublishedPresentationMeshes(), false);
  assert.equal(bind.mock.callCount(), 1);

  const replacement = { ...ship, pos: { x: 5, y: 0, z: 3 } };
  state.entities.set(ship.id, replacement);
  world.refreshVisibleEntity(slot, replacement);
  assert.equal(world.pendingMeshBindings.has(slot), true);
  owner._bindPresentedRows();
  assert.equal(bind.mock.callCount(), 2, 'a same-life facade replacement rebinds the retained mesh once');
  assert.strictEqual(world.boundEntityRefs[slot], replacement);
  assert.strictEqual(world.meshRefs[slot], mesh);
});

test('a missing table row keeps the journal pose fallback and survives while its birth awaits roster coverage', (t) => {
  disableDevPoseAge(t);
  t.after(() => { setActivePoseFeed(null); resetWorldFrame(); });
  const covered = entity(7, { occupantGeneration: 3 });
  const fresh = entity(9, { occupantGeneration: 4 });
  const state = stateFor([covered, fresh]);
  const journal = createPresentationJournal(32);
  journal.recordSpawn(1, covered);
  journal.recordSpawn(1, fresh);
  journal.markTransferredThrough(journal.getWriteSequence());
  const tableState = { entities: new Map([[covered.id, covered]]), playerId: 0 };
  const { writer, reader } = poseTable();
  covered.pos.x = 12;
  writer.writeTick(tableState, 1, DT, 0);
  const feedA = countedSnapshot(reader.read(1).snapshot);
  const world = createPresentationWorld({ capacity: 8 });
  const apply = t.mock.method(world, 'applySharedPoseTable');
  const xWrites = trackIndexWrites(world, 'x');
  const publisher = createPresentationPublisher(world, state, { journal });
  const fence = createDisplaySample();
  const meshA = new THREE.Group();
  meshA.userData.presentationOccupantGeneration = covered.occupantGeneration;
  const meshB = new THREE.Group();
  meshB.userData.presentationOccupantGeneration = fresh.occupantGeneration;
  const scene = new THREE.Scene();
  scene.add(meshA, meshB);
  const owner = frameOwner({
    state, world, publisher, fence,
    meshes: new Map([[covered.id, meshA], [fresh.id, meshB]]),
    scene,
  });
  owner.drawPreparedFrame = () => true;
  const present = frame => runRenderUpdatePhase({
    state, render: owner, vfx: { update() {} }, feel: { frame() {} }, ui: { frame() {} },
    presentationFrame: frame,
  });

  setActivePoseFeed({ active: true, tableReader: reader, snapshot: feedA.snapshot });
  assert.equal(present(presentationFrame(journal, 1, 0, 2, 1)), true);
  const coveredSlot = world.getSlotForEntityId(covered.id);
  const freshSlot = world.getSlotForEntityId(fresh.id);
  assert.equal(world.x[coveredSlot], 12);
  assert.equal(world.x[freshSlot], 0);
  assert.ok(world.poseOffsets[coveredSlot] > 0);
  assert.equal(world.poseOffsets[freshSlot], 0);
  assert.equal(world.spawnSequences[freshSlot], 2);
  assert.equal(world.doomed[freshSlot], 0, 'a fresh birth beyond the table journalEnd is not retired yet');
  assert.equal(feedA.counter.reads, 13);
  assert.equal(apply.mock.callCount(), 1);
  assert.equal(xWrites.get(coveredSlot), 1);
  world.clearDirty(coveredSlot);
  world.clearDirty(freshSlot);
  xWrites.clear();

  covered.pos.x = 13;
  writer.writeTick(tableState, 2, 2 * DT, 0);
  const feedB = countedSnapshot(reader.read(2).snapshot);
  covered.prevPos.x = covered.pos.x;
  covered.pos.x = 99;
  journal.recordTransform(2, covered);
  fresh.prevPos.x = fresh.pos.x;
  fresh.pos.x = 77;
  journal.recordTransform(2, fresh);
  journal.markTransferredThrough(journal.getWriteSequence());
  setActivePoseFeed({ active: true, tableReader: reader, snapshot: feedB.snapshot });
  assert.equal(present(presentationFrame(journal, 2, 2, journal.getWriteSequence(), 2)), true);
  assert.equal(world.x[coveredSlot], 13, 'the table-owned row keeps its table pose over the journal transform');
  assert.equal(world.x[freshSlot], 77, 'the missing table row takes the journal pose fallback');
  assert.ok(world.poseOffsets[coveredSlot] > 0);
  assert.equal(world.poseOffsets[freshSlot], 0);
  assert.equal(world.doomed[coveredSlot], 0);
  assert.equal(world.doomed[freshSlot], 0);
  assert.ok(world.dirtyMasks[freshSlot] & PRESENTATION_DIRTY.TRANSFORM);
  assert.equal(feedB.counter.reads, 10);
  assert.equal(apply.mock.callCount(), 2);
  assert.equal(xWrites.get(coveredSlot), 1, 'only the covered table row rewrote its table pose');
  assert.equal(xWrites.get(freshSlot), 1, 'only the uncovered fallback row wrote its journal pose');
  assert.equal(publisher.getDiagnostics().transformRecords, 2);

  xWrites.clear();
  assert.equal(present(presentationFrame(journal, 2, journal.getWriteSequence(), journal.getWriteSequence(), 2)), true);
  assert.equal(world.x[coveredSlot], 13);
  assert.equal(world.x[freshSlot], 77);
  assert.equal(world.doomed[freshSlot], 0);
  assert.equal(world.poseOffsets[freshSlot], 0);
  assert.equal(feedB.counter.reads, 10);
  assert.equal(apply.mock.callCount(), 2);
  assert.equal(xWrites.size, 0);
});
