import { getWorldFrame } from '../src/render/worldFrame.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { getLoadSession } from '../src/core/loadSession.js';
import { afterPresent, beginPacedFrame, idlePacedFrames, notePacedFrameSpend } from '../src/core/pacedSlice.js';
import { createPresentationWorld } from '../src/render/presentationWorld.js';
import { render } from '../src/render/renderer.js';

// Stale-test update (a): ff51d26491 ("Share each frame's spare time across
// startup, Continue and model loading [FND:TIME-17]") moved deferred flight
// maintenance from compilePresentSlice's background intake onto the shared
// paced frame (createAfterPresentDispatcher in pacedSlice.js). The fixture
// therefore drains paced frames instead of collecting intake callbacks;
// every behaviour assertion below is the original test's, on final state.
function fixture(t) {
  const player = { id: 1, type: 'ship', alive: true, isPlayer: true, pos: { x: 0, z: 0 }, data: {} };
  const state = {
    tick: 1, simTime: 6, mode: 'flight', render: { admissionRunGeneration: 1 },
    world: { currentSectorId: 'helios' }, playerId: 1, camera: { focus: player.pos, zoom: 200 },
    entities: new Map([[player.id, player]]), entityList: [player],
  };
  const load = getLoadSession(state);
  load.paint.firstPlayableFrameAt = 1;
  load.holds.deferMeshStreaming = true;
  const owner = Object.assign(Object.create(render), {
    state, scene: new THREE.Scene(), _loadSession: load, _presentationWorld: createPresentationWorld(),
    _meshes: new Map(), _streamCensusS: 5,
  });
  t.after(() => idlePacedFrames());
  const request = () => owner._maintainPresentedWorld(1 / 60);
  const drain = async () => {
    beginPacedFrame(1000);
    await new Promise(resolve => setTimeout(resolve, 25));
    await new Promise(resolve => setImmediate(resolve));
  };
  return { owner, state, request, drain };
}

test('current draws coalesce admission work and classify the latest state between pictures', async t => {
  const { owner, state, request, drain } = fixture(t);
  request();
  request();
  assert.equal(owner._activityFrameTick, undefined, 'no pass runs before the paced frame');
  assert.equal(state.render.activityFrame, undefined);
  state.tick += 1;
  await drain();
  assert.equal(owner._activityFrameTick, state.tick);
  assert.ok(state.render.activityFrame.renderGlassIds.has(state.playerId));
  assert.deepEqual(Object.keys(owner._presentedFaults ?? {}), []);
  const checkedAt = owner._flightMaintenance.checkedAt;
  owner._meshReconcileDirty = true;
  request();
  request();
  await drain();
  assert.notEqual(owner._flightMaintenance.checkedAt, checkedAt, 'urgent work requests the next gap without a duplicate job');
});

for (const queued of ['late', 'early, behind a line of older decodes'])
test(`a ship waiting for its model keeps getting a turn when every frame is slow and decodes never stop: asked for ${queued}`, async t => {
  const { owner, state, request } = fixture(t);
  let now = 1000;
  t.mock.method(performance, 'now', () => now);
  const stop = new AbortController();
  t.after(() => stop.abort());
  const recur = options => afterPresent({ ...options, signal: stop.signal, run: () => { now += 60; } })
    .then(() => { if (!stop.signal.aborted) recur(options); });
  for (let i = 0; i < 3; i++) recur({ reserved: true, priority: 2, maxWaitMs: 48, estimateMs: 2 });
  recur({ required: true, estimateMs: 2 });
  if (queued !== 'late') {
    for (let i = 0; i < 16; i++) afterPresent({ reserved: true, estimateMs: 2, signal: stop.signal, run: () => { now += 60; } });
    request(); // an ordinary poll, with no ship waiting yet
  }
  const turns = [];
  let checkedAt = null;
  for (let frame = 0; frame < 28; frame++) {
    now += 2300;
    beginPacedFrame();
    notePacedFrameSpend(20);
    state.tick += 138;
    // The service drops this unknown id, so queue it again: a crowded view always has more waiting.
    owner._meshBuildQueue = [2];
    owner._meshBuildQueueHead = 0;
    owner._meshBuildQueuedIds = new Set([2]);
    request();
    await new Promise(resolve => setTimeout(resolve, 2));
    await new Promise(resolve => setImmediate(resolve));
    const at = owner._flightMaintenance.checkedAt;
    if (at !== checkedAt) turns.push(frame);
    checkedAt = at;
  }
  const longest = Math.max(28 - turns.at(-1), ...turns.map((frame, i) => frame - (turns[i - 1] ?? -1)));
  assert.ok(longest <= 4, `the build service waited ${longest} frames; it ran on ${turns}`);
});

test('settled flight sleeps until a mount, camera cell crossing or new sector wakes it', async t => {
  const { owner, state, request, drain } = fixture(t);
  owner._meshesVersion = 1;
  request();
  await drain();
  owner._flightMaintenance.checkedAt -= 5000;
  const settledAt = owner._flightMaintenance.checkedAt;
  request();
  await drain();
  assert.equal(owner._flightMaintenance.checkedAt, settledAt, 'settled flight does not dispatch');
  owner._meshesVersion++;
  request();
  await drain();
  assert.notEqual(owner._flightMaintenance.checkedAt, settledAt, 'a mount wakes admission');
  owner._residencyPollZoom = 250;
  owner._residencyPollFocusX = owner._residencyPollFocusZ = 0;
  state.camera.focus.x = 65;
  const mountedAt = owner._flightMaintenance.checkedAt;
  request();
  await drain();
  assert.notEqual(owner._flightMaintenance.checkedAt, mountedAt, 'a camera cell crossing wakes admission');
  state.world.enterSerial = 2;
  state.tick++;
  request();
  await drain();
  assert.equal(owner._activityFrameTick, state.tick, 'the new-sector pass classifies; the stale pass is a no-op');
});

test('a contact approaching a stationary camera wakes admission on its own cell crossing', async t => {
  const { owner, state, request, drain } = fixture(t);
  const contact = { id: 2, alive: true, type: 'asteroid', pos: { x: 12000, z: 1 }, radius: 8 };
  state.entities.set(contact.id, contact);
  state.entityList.push(contact);
  owner._meshBuildQueue = [];
  owner._meshBuildQueuedIds = new Set();
  const world = owner._presentationWorld;
  const { slot } = world.allocateEntity(contact);
  request();
  await drain();
  const checkedAt = owner._flightMaintenance.checkedAt;
  request();
  await drain();
  assert.equal(owner._flightMaintenance.checkedAt, checkedAt, 'a distant unbound slot does not poll');
  contact.pos.x = 90;
  world.refreshVisibleEntity(slot, contact);
  request();
  assert.deepEqual(owner._meshBuildQueue, [contact.id]);
  await drain();
  assert.notEqual(owner._flightMaintenance.checkedAt, checkedAt, 'the crossing contact wakes admission');
});

test('a view change waits for streaming to resume, without dispatching while paused', async t => {
  const { owner, request, drain } = fixture(t);
  request();
  await drain();
  const checkedAt = owner._flightMaintenance.checkedAt;
  request();
  await drain();
  assert.equal(owner._flightMaintenance.checkedAt, checkedAt, 'paused streaming does not dispatch');
  owner._loadSession.holds.deferMeshStreaming = false;
  request();
  await drain();
  assert.notEqual(owner._flightMaintenance.checkedAt, checkedAt, 'resuming streaming dispatches');
});

test('a repeated settled pose keeps its camera until the zoom or the worker picture changes', t => {
  const { owner, state } = fixture(t);
  let follows = 0;
  owner.cam = { obj: new THREE.PerspectiveCamera(), follow() { follows++; } };
  owner._snapshotFence = {
    sequence: 3, packCount: 2, presentedTimeS: 6, leadTimeS: 6, sample() { return 1; },
  };
  owner.syncEntityViews = () => {};
  owner._presentationWorld.allocateEntity({
    id: 2, alive: true, type: 'asteroid', radius: 7, pos: { x: 18000, z: 0 },
  }, 1);
  assert.ok(owner._presentationWorld.dirtyCount > 0, 'an unbound rock still awaits its mesh');
  const pose = () => owner._posePresentedCamera(1, getWorldFrame(), false);
  pose();
  pose(); // let the lens settle
  const settled = follows;
  assert.ok(settled > 0);
  pose();
  assert.equal(follows, settled);
  assert.equal(state.render.frameRecord.cameraSolved, true);
  state.camera.zoom++;
  pose();
  assert.equal(follows, settled + 1);
  owner._snapshotFence.presentedTimeS += 1 / 60;
  owner._snapshotFence.sequence++;
  pose();
  assert.equal(follows, settled + 2);
  assert.deepEqual(Object.keys(owner._presentedFaults ?? {}), []);
});

test('a queued pass cannot enter a new sector, replacement table or newer admission', async t => {
  const { owner, state, request, drain } = fixture(t);
  request();
  state.world.currentSectorId = 'ceres';
  request();
  owner._presentationWorld = createPresentationWorld();
  request();
  state.render.admissionRunGeneration++;
  request();
  await drain();
  assert.equal(owner._activityFrameTick, state.tick, 'only the latest pass classifies');
  assert.ok(state.render.activityFrame.complete);
  state.mode = 'loading';
  request();
  assert.equal(state.render.activityFrame, null, 'loading drops the previous classification immediately');
});

test('camera follows the selected pilot before visibility and checks obstructions after posing', t => {
  const { owner, state } = fixture(t);
  const order = [];
  const oldMesh = new THREE.Object3D();
  oldMesh.position.set(200, 0, -500);
  owner._meshes.set(state.playerId, oldMesh);
  owner._frameMembrane = { origin: { x: 1000, z: -100 } };
  owner._snapshotFence = {
    sequence: 5, presentedTimeS: 6, sample: () => 0.25,
    presentedPose(id, out) {
      assert.equal(id, state.playerId);
      return Object.assign(out, { valid: true, x: 1020, z: -70, rot: 0 });
    },
  };
  owner.cam = {
    obj: new THREE.PerspectiveCamera(),
    follow(dt, alpha, anchor) {
      order.push(['follow', alpha, anchor.x, anchor.z]);
      this.obj.position.set(anchor.x, 45, anchor.z + 5);
    },
  };
  owner.syncEntityViews = alpha => {
    const rec = state.render.frameRecord;
    order.push(['visibility', alpha, rec.cameraSolved, rec.camX, rec.camZ]);
  };
  owner._updateCameraOccluders = () => order.push(['occlusion']);
  owner._posePresentedCamera(1, getWorldFrame(), false);
  assert.deepEqual(order, [
    ['follow', 0.25, 20, 30], ['visibility', 0.25, true, 20, 35], ['occlusion'],
  ]);
  owner._posePresentedCamera(1, getWorldFrame(), true);
  assert.equal(order.length, 3, 'hold keeps the admitted view intact');
});
