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
