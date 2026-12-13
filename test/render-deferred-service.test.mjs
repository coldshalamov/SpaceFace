import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { getLoadSession } from '../src/core/loadSession.js';
import { setBackgroundIntake } from '../src/render/compilePresentSlice.js';
import { createPresentationWorld } from '../src/render/presentationWorld.js';
import { render } from '../src/render/renderer.js';

function fixture(t) {
  const tasks = [];
  setBackgroundIntake(run => { tasks.push(run); return true; });
  t.after(() => setBackgroundIntake(null));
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
  const request = () => owner._maintainPresentedWorld(1 / 60);
  return { owner, state, tasks, request };
}

test('current draws coalesce admission work and classify the latest state between pictures', t => {
  const { owner, state, tasks, request } = fixture(t);
  request();
  request();
  assert.equal(tasks.length, 1);
  assert.equal(state.render.activityFrame, undefined);
  state.tick += 1;
  tasks.shift()();
  assert.equal(owner._activityFrameTick, state.tick);
  assert.ok(state.render.activityFrame.renderGlassIds.has(state.playerId));
  assert.deepEqual(Object.keys(owner._presentedFaults ?? {}), []);
  owner._meshReconcileDirty = true;
  request();
  request();
  assert.equal(tasks.length, 1, 'urgent work requests the next gap without a duplicate job');
});

test('settled flight sleeps between discovery polls but a mount or camera jump wakes it', t => {
  const { owner, state, request, tasks } = fixture(t);
  owner._meshesVersion = 1;
  request();
  tasks.shift()();
  request();
  assert.equal(tasks.length, 0);
  owner._meshesVersion++;
  request();
  assert.equal(tasks.length, 1);
  tasks.shift()();
  owner._residencyPollZoom = 250;
  owner._residencyPollFocusX = owner._residencyPollFocusZ = 0;
  state.camera.focus.x = 400;
  request();
  assert.equal(tasks.length, 1);
  state.world.enterSerial = 2;
  request();
  assert.equal(tasks.length, 2);
  state.tick++;
  tasks.shift()();
  assert.notEqual(owner._activityFrameTick, state.tick, 'same-sector reload invalidated the old job');
  tasks.shift()();
  assert.equal(owner._activityFrameTick, state.tick);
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
  const pose = () => owner._posePresentedCamera(1, 1 / 60, 1 / 60, 1, false);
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

test('a queued pass cannot enter a new sector, replacement table or newer admission', t => {
  const { owner, state, tasks, request } = fixture(t);
  request();
  state.world.currentSectorId = 'ceres';
  request();
  owner._presentationWorld = createPresentationWorld();
  request();
  state.render.admissionRunGeneration++;
  request();
  assert.equal(tasks.length, 4);
  for (let i = 0; i < 3; i++) tasks.shift()();
  assert.equal(state.render.activityFrame, undefined);
  tasks.shift()();
  assert.equal(owner._activityFrameTick, state.tick);
  assert.ok(state.render.activityFrame.complete);
  state.mode = 'loading';
  request();
  assert.equal(state.render.activityFrame, null, 'loading drops the previous classification immediately');
  assert.equal(tasks.length, 0);
});
