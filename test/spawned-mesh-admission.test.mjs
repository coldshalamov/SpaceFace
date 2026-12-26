import { core } from '../src/core/coreSystem.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { getLoadSession, stageLoadSession } from '../src/core/loadSession.js';
import { setBackgroundIntake } from '../src/render/compilePresentSlice.js';
import { createPresentationWorld } from '../src/render/presentationWorld.js';
import { spawnBatchNeedsMeshReconcile } from '../src/render/spawnReconcileGate.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import {
  enqueueSpawnedEntityMesh,
  render,
  spawnedEntityNeedsImmediateMesh,
} from '../src/render/renderer.js';

function stateFor(player = null) {
  const pilot = player || {
    id: 1,
    type: 'ship',
    alive: true,
    pos: { x: 0, z: 0 },
    vel: { x: 0, z: 0 },
  };
  return {
    mode: 'flight',
    playerId: pilot.id,
    player: { targetId: null },
    entities: new Map([[pilot.id, pilot]]),
    camera: { zoom: 144, fov: 50, aspect: 16 / 9, tilt: 60 },
    settings: { video: {} },
    render: {},
  };
}

test('flight batches admit resolved cargo once, then discover an inbound rock before the next poll', async t => {
  const state = createGameState(47);
  const bus = createBus();
  const helpers = {};
  state.mode = 'flight';
  state.world = { currentSectorId: 'helios', sectors: {} };
  state.camera = stateFor().camera;
  core.init({ state, bus, helpers, registry: null });
  t.after(() => core.destroy());
  const spawn = (type, x) => helpers.spawnEntity({
    type, pos: { x, z: 0 }, vel: { x: 0, z: 0 }, radius: 8, hull: 1, hullMax: 1, data: {},
  });
  state.playerId = spawn('ship', 0).id;
  const load = getLoadSession(state);
  load.paint.firstPlayableFrameAt = 1;
  const world = createPresentationWorld();
  const owner = Object.assign(Object.create(render), {
    state, scene: new THREE.Scene(), _presentationWorld: world, _loadSession: load,
    _meshes: new Map(), _meshBuildQueue: [], _meshBuildQueuedIds: new Set(),
  });
  const batches = [];
  bus.on('entity:spawnedBatch', payload => batches.push(spawnBatchNeedsMeshReconcile(
    state, payload, undefined, entity => owner._admitSpawnedBody(entity),
  )));
  bus.beginSpawnedBatchWindow();
  const pod = spawn('pickup', 12);
  const rock = spawn('asteroid', 12000);
  bus.endSpawnedBatchWindow();
  assert.deepEqual(batches, [false]);
  assert.equal(owner._admitSpawnedBody(pod), true);
  assert.deepEqual(owner._meshBuildQueue, [pod.id]);
  assert.equal(owner._admitSpawnedBody({ ...rock, id: -1, pos: pod.pos }), false,
    'a receipt without a live row still requests repair');
  owner._meshes.set(rock.id, new THREE.Group());
  assert.equal(owner._admitSpawnedBody(rock), false, 'a different mounted occupant needs repair');
  owner._meshes.clear();

  // ff51d26491 (TIME-17): flight maintenance no longer posts through the background
  // intake; _maintainPresentedWorld arms the after-present dispatcher, whose queue
  // wakes on a timer when no frame pump is running. Flush real turns instead of
  // capturing intake tasks.
  load.holds.deferMeshStreaming = true;
  const { slot } = world.allocateEntity(rock);
  const draw = () => owner._maintainPresentedWorld(1 / 60);
  const flush = async () => {
    for (let i = 0; i < 10; i++) await new Promise(resolve => setImmediate(resolve));
    await new Promise(resolve => setTimeout(resolve, 60));
    for (let i = 0; i < 10; i++) await new Promise(resolve => setImmediate(resolve));
  };
  draw();
  await flush();
  assert.deepEqual(owner._meshBuildQueue, [pod.id]);
  rock.pos.x = 90;
  world.refreshVisibleEntity(slot, rock);
  draw();
  draw();
  await flush();
  assert.deepEqual(owner._meshBuildQueue, [pod.id, rock.id]);
  assert.deepEqual(Object.keys(owner._presentedFaults ?? {}), []);
});

test('a wreck that gets the number of a coin just collected takes its place in the picture at once', () => {
  const state = stateFor();
  const scene = new THREE.Scene();
  const world = createPresentationWorld();
  const owner = Object.assign(Object.create(render), {
    state, scene, _presentationWorld: world, _presentationHandleScratch: {},
    _meshes: new Map(), _meshesVersion: 0, _meshBuildQueue: [], _meshBuildQueuedIds: new Set(),
    _despawnDisposeQueue: [], _despawnDisposeHead: 0, _queueAssetResidencyDiagnosticsPublish() {},
  });
  getLoadSession(state).paint.firstPlayableFrameAt = 1;
  const collect = life => {
    const coin = new THREE.Group();
    Object.assign(coin.userData, { presentationEntityId: 8, presentationEntityType: 'pickup', presentationOccupantGeneration: life });
    scene.add(coin);
    owner._meshes.set(8, coin);
    return coin;
  };
  const wreckOf = life => {
    const wreck = { id: 8, type: 'wreck', alive: true, occupantGeneration: life, pos: { x: 20, y: 0, z: 0 },
      vel: { x: 90, z: 0 }, radius: 8, data: {}, flags: {} };
    state.entities.set(8, wreck);
    return wreck;
  };

  const coin = collect(396);
  const wreck = wreckOf(416);
  assert.equal(owner._admitSpawnedBody(wreck), true);
  assert.equal(coin.parent, null, 'the coin no longer hangs where it was');
  assert.equal(owner._meshes.has(8), false);
  assert.deepEqual(owner._meshBuildQueue, [8], 'the wreck is next to get a body');

  // Its birth can be told before its row is here. Then the first picture that has the row does the same.
  owner._meshBuildQueue.length = 0;
  owner._meshBuildQueuedIds.clear();
  const late = collect(420);
  assert.equal(owner._admitSpawnedBody({ ...wreck, occupantGeneration: 430 }), false);
  assert.equal(late.parent, scene, 'nobody loses its body to a row that is not here');
  const next = wreckOf(430);
  world.allocateEntity(next);
  setBackgroundIntake(() => true);
  try { owner._maintainPresentedWorld(1 / 60); } finally { setBackgroundIntake(null); }
  assert.equal(late.parent, null);
  assert.deepEqual(owner._meshBuildQueue, [8]);
});

test('spawned mesh admission accelerates only picture-owed contacts', () => {
  const state = stateFor();
  const runway = {
    id: 8,
    type: 'ship',
    alive: true,
    pos: { x: 60, z: 0 },
    radius: 18,
    data: {},
  };
  const ambient = {
    id: 9,
    type: 'ship',
    alive: true,
    pos: { x: 5000, z: 0 },
    radius: 18,
    data: {},
  };

  assert.equal(spawnedEntityNeedsImmediateMesh(runway, state), true,
    'a contact spawned into the readable runway cannot wait for the residency poll');
  assert.equal(spawnedEntityNeedsImmediateMesh(ambient, state), false,
    'an ambient spawn keeps the paced residency cadence');

  const owner = {
    state,
    _meshes: new Map(),
    _meshBuildQueue: [],
    _meshBuildQueuedIds: new Set(),
  };
  assert.equal(enqueueSpawnedEntityMesh(owner, runway), true,
    'the event fast path reserves the normal bounded mesh-build drain');
  assert.deepEqual(owner._meshBuildQueue, [runway.id]);
  assert.equal(enqueueSpawnedEntityMesh(owner, runway), false,
    'duplicate spawn notifications do not duplicate a queued build');
  assert.deepEqual(owner._meshBuildQueue, [runway.id]);
  assert.equal(enqueueSpawnedEntityMesh(owner, ambient), false,
    'ambient spawns stay out of the event fast path');
});

test('protected and focused spawns get the same immediate mesh path even outside the glass', () => {
  const state = stateFor();
  const rescue = {
    id: 12,
    type: 'asteroid',
    alive: true,
    pos: { x: 5000, z: 0 },
    radius: 20,
    data: { rescue: true },
  };
  assert.equal(spawnedEntityNeedsImmediateMesh(rescue, state), true,
    'the opening rescue set piece is owed before the normal poll');

  const focused = {
    id: 13,
    type: 'ship',
    alive: true,
    pos: { x: 5000, z: 0 },
    radius: 18,
    data: {},
  };
  state.player.targetId = focused.id;
  assert.equal(spawnedEntityNeedsImmediateMesh(focused, state), true,
    'an explicit render focus is owed even when it is outside the geometric glass');
});

test('a newly built runway asteroid uses the urgent pipeline lane', async () => {
  const frames = [];
  const previousRaf = globalThis.requestAnimationFrame;
  const previousScheduler = globalThis.scheduler;
  globalThis.requestAnimationFrame = (callback) => {
    frames.push(callback);
    return frames.length;
  };
  globalThis.scheduler = { postTask: (callback) => Promise.resolve().then(callback) };

  try {
    const calls = [];
    const player = {
      id: 'player', type: 'ship', alive: true,
      pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    };
    const asteroid = {
      id: 'runway-asteroid', type: 'asteroid', alive: true,
      pos: { x: 0, z: 130 }, radius: 13, rot: 0, data: {},
    };
    const state = {
      mode: 'flight', simTime: 10, playerId: player.id,
      entities: new Map([[player.id, player], [asteroid.id, asteroid]]),
      entityList: [player, asteroid],
      camera: { zoom: 144, fov: 50, aspect: 16 / 9, tilt: 60 },
      settings: { video: {} },
      render: stageLoadSession({
        'paint.firstPlayableFrameAt': 1, lastPresentDtMs: 0,
        compileObjectPipelines: (root, options) => calls.push({ root, options }),
      }),
    };
    const owner = {
      state,
      scene: new THREE.Scene(),
      _initialMeshReconcileComplete: true,
      _meshBuildLateSkips: 0,
      _bodyFamilyEpoch: () => 0,
      _meshBuildQueue: [asteroid.id],
      _meshBuildQueueHead: 0,
      _meshBuildQueuedIds: new Set([asteroid.id]),
      _meshes: new Map(),
      _meshesVersion: 0,
      vf: { build: () => new THREE.Group() },
      _bindPresentationMesh() {},
      _frameMembrane: { toLocal: (pos, out) => Object.assign(out, pos) },
    };

    assert.equal(render._drainMeshBuildQueue.call(owner, 1), 1,
      'the runway asteroid is admitted by the mesh-build drain');
    assert.equal(calls.length, 0,
      'the runway pipeline link remains post-present work');
    // The post-present yield now resumes on a promise turn (yieldAfterPresent),
    // not a registered RAF callback; drain queued frames if any, then flush turns.
    while (frames.length) frames.shift()(0);
    for (let i = 0; i < 10 && calls.length === 0; i++) {
      await new Promise((resolve) => setImmediate(resolve));
      while (frames.length) frames.shift()(0);
    }
    assert.equal(calls.length, 1);
    assert.equal(calls[0].options?.urgent, true,
      'a readable runway asteroid must not wait behind ambient pipeline admissions');
  } finally {
    if (previousRaf === undefined) delete globalThis.requestAnimationFrame;
    else globalThis.requestAnimationFrame = previousRaf;
    if (previousScheduler === undefined) delete globalThis.scheduler;
    else globalThis.scheduler = previousScheduler;
  }
});
