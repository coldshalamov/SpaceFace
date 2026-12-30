import { stageLoadSession } from '../src/core/loadSession.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {
  bindAuthoredPartsRuntime,
  buildAuthoredPlaceProp,
  buildAuthoredStationArchetype,
  cancelAuthoredUpgradeQueue,
  describeAuthoredUpgradeQueue,
  enqueueBoundaryUpgrade,
  holdAuthoredUpgradeQueueForFirstFlight,
  inspectAuthoredBoundaryRegistrations,
  waitForOpeningGraphPublicationRelease,
} from '../src/render/partsLibrary.js';
import { getLoadSession } from '../src/core/loadSession.js';
import { idlePacedFrames } from '../src/core/pacedSlice.js';

function deferred() {
  let resolve;
  const promise = new Promise((res) => { resolve = res; });
  return { promise, resolve };
}

// A timer turn drains the promise continuations queued by the previous
// display callback. Let timers they scheduled run before checking results.
async function flush() {
  await new Promise(resolve => setImmediate(resolve));
  await new Promise(resolve => setTimeout(resolve, 0));
}

function stationFixture(loadPart, { stationId = 'station_helios', placeId = 'place_station_trade_hub' } = {}) {
  const entity = {
    id: 'queue_station', type: 'station', alive: true, radius: 34,
    pos: { x: 0, z: 0 },
    data: { stationId, placeId, dockRadius: 72 },
  };
  const record = {
    url: `assets/ships/release/parts/places/${placeId}.glb`,
    assetId: placeId, slot: 'place',
    bounds: { size: [28, 18, 28], center: [0, 0, 0] },
    primitives: [{ key: 'lod0:station', name: 'LOD0_Station',
      geometry: new THREE.BoxGeometry(28, 18, 28), material: new THREE.MeshStandardMaterial(),
      matrix: new THREE.Matrix4(), tags: { lod: 'lod0' } }], markers: [],
  };
  const boundary = buildAuthoredStationArchetype(entity, {
    releaseMode: true, loadAuthoredPart: (...args) => loadPart(record, ...args),
  });
  const scene = new THREE.Scene();
  scene.add(boundary);
  return { scene, boundary, entity, renderer: {} };
}

function framePump() {
  const oldRaf = globalThis.requestAnimationFrame;
  const frames = [];
  globalThis.requestAnimationFrame = (fn) => { frames.push(fn); return frames.length; };
  idlePacedFrames();
  return {
    frame() { idlePacedFrames(); for (const fn of frames.splice(0)) fn(); },
    // A slow decode can yield back to the display before publication.
    // Keep cancellation and admission checks on their exact single frames.
    async finish(job) {
      let timeout;
      const frame = setInterval(() => this.frame(), 1);
      try {
        return await Promise.race([job, new Promise((_, reject) => {
          timeout = setTimeout(() => reject(new Error('model publication stalled')), 5000);
        })]);
      } finally {
        clearInterval(frame);
        clearTimeout(timeout);
      }
    },
    restore() {
      idlePacedFrames();
      if (oldRaf === undefined) delete globalThis.requestAnimationFrame;
      else globalThis.requestAnimationFrame = oldRaf;
    },
  };
}

function shipbreakFixture(withDrawableFallback = false) {
  const placeId = 'place_ceres_second_measure_crossbeam';
  const entity = {
    id: 17, type: 'wreck', alive: true, occupantGeneration: 4, radius: 65, pos: { x: 0, z: 0 },
    data: { placeId, placeScale: 2, worldSiteStructural: true, role: 'world_site_payload' },
  };
  const record = {
    url: `assets/ships/release/parts/places/${placeId}.glb`, assetId: placeId, slot: 'place',
    bounds: { size: [34, 6, 55], center: [0, 0, 0] }, markers: [],
    primitives: [{ key: 'lod0:section', name: 'LOD0_Section',
      geometry: new THREE.BoxGeometry(34, 6, 55), material: new THREE.MeshStandardMaterial(),
      matrix: new THREE.Matrix4(), tags: { lod: 'lod0' } }],
  };
  const trigger = withDrawableFallback ? new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()) : null;
  const boundary = buildAuthoredPlaceProp(entity, {
    releaseMode: true, ...(trigger ? { fallbackRoot: new THREE.Group().add(trigger) } : {}),
    loadAuthoredPart: async () => record,
  });
  Object.assign(boundary.userData, { presentationEntityId: entity.id, presentationOccupantGeneration: 4,
    presentationEntityType: entity.type });
  entity.mesh = boundary;
  const scene = new THREE.Scene();
  scene.add(boundary);
  const renderer = {};
  const state = { mode: 'flight', render: { scene, renderer }, player: { targetId: entity.id },
    entities: new Map([[entity.id, entity]]), world: {}, camera: {} };
  const unbind = bindAuthoredPartsRuntime(renderer, scene, () => state);
  return { scene, boundary, entity, renderer, trigger, unbind };
}

for (const withDrawableFallback of [false, true]) {
  test(`a cancelled same-life place can request its body again via ${withDrawableFallback ? 'its on-glass trigger' : 'the runway gate'}`, async () => {
    const pump = framePump();
    const { scene, boundary, entity, renderer, trigger, unbind } = shipbreakFixture(withDrawableFallback);
    try {
      const data = boundary.userData;
      const request = () => data.requestAuthoredUpgrade(renderer, scene, { admissionVisible: true });
      if (trigger) trigger.onBeforeRender(renderer, scene);
      const first = trigger ? data.authoredUpgradePromise : request();
      assert.ok(first, 'the production place wrapper owns a queued request');
      scene.remove(boundary);
      pump.frame();
      assert.equal((await first).status, 'cancelled-before-load');
      scene.add(boundary);
      assert.equal(entity.occupantGeneration, data.presentationOccupantGeneration);
      if (trigger) trigger.onBeforeRender(renderer, scene);
      else {
        assert.equal(data.authoredAssetState, 'awaiting-authored-admission', 'the runway gate can see the remounted empty place');
        assert.equal(data.authoredUpgradePromise, undefined, 'the runway can select a boundary whose previous job settled');
        request();
      }
      const fresh = data.authoredUpgradePromise;
      assert.ok(fresh && fresh !== first, 'the next eligible kick owns a new admission');
      pump.frame();
      assert.equal((await pump.finish(fresh)).result, true);
      assert.equal(data.authoredAssetState, 'authored');
      assert.equal(entity.presentationAdmission, 'ready');
    } finally {
      cancelAuthoredUpgradeQueue(scene);
      pump.restore();
      unbind();
    }
  });
}

test('a settled place cancellation preserves a newer queued admission', async () => {
  const pump = framePump();
  const { scene, boundary, entity, renderer, trigger, unbind } = shipbreakFixture(true);
  try {
    // The queue commits before this fallback ever reaches the frustum.
    assert.notEqual(trigger.onBeforeRender, THREE.Object3D.prototype.onBeforeRender);
    const data = boundary.userData;
    const first = data.requestAuthoredUpgrade(renderer, scene, { admissionVisible: true });
    const initialEpoch = data.admissionEpoch;
    scene.remove(boundary);
    pump.frame();
    scene.add(boundary);
    const next = data.requestAuthoredUpgrade(renderer, scene, { admissionVisible: true });
    assert.ok(data.admissionEpoch > initialEpoch);
    assert.equal((await first).status, 'cancelled-before-load');
    assert.equal(data.authoredUpgradePromise, next);
    assert.equal(data.authoredAssetState, 'loading');
    pump.frame();
    assert.equal((await pump.finish(next)).result, true);
    assert.equal(entity.presentationAdmission, 'ready');
    assert.equal(trigger.onBeforeRender, THREE.Object3D.prototype.onBeforeRender);
  } finally {
    cancelAuthoredUpgradeQueue(scene);
    pump.restore();
    unbind();
  }
});

for (const replacementQueued of [false, true]) {
  test(`a cancelled Ceres Refinery station ${replacementQueued ? 'preserves a newer request' : 're-enters the runway'}`, async () => {
    const pump = framePump();
    const { scene, renderer, entity, boundary } = stationFixture(record => Promise.resolve(record), {
      stationId: 'station_ceres', placeId: 'place_station_refinery',
    });
    const data = boundary.userData;
    entity.mesh = boundary;
    entity.occupantGeneration = 4;
    Object.assign(data, { presentationEntityId: entity.id, presentationEntityType: entity.type,
      presentationOccupantGeneration: entity.occupantGeneration });
    const state = { mode: 'flight', render: { scene, renderer }, entities: new Map([[entity.id, entity]]),
      world: {}, camera: {} };
    const unbind = bindAuthoredPartsRuntime(renderer, scene, () => state);
    const request = () => data.requestAuthoredUpgrade(renderer, scene, { admissionVisible: true });
    try {
      const original = request();
      const initialEpoch = data.admissionEpoch;
      scene.remove(boundary);
      pump.frame();
      scene.add(boundary);
      let fresh = replacementQueued ? request() : null;
      assert.equal((await original).status, 'cancelled-before-load');
      if (replacementQueued) {
        assert.equal(data.authoredUpgradePromise, fresh);
        assert.equal(data.authoredAssetState, 'loading');
      } else {
        assert.equal(data.authoredAssetState, 'awaiting-authored-admission');
        assert.equal(data.authoredUpgradePromise, undefined);
        fresh = request();
      }
      assert.ok(data.admissionEpoch > initialEpoch);
      pump.frame();
      assert.equal((await pump.finish(fresh)).status, 'authored');
      assert.equal(entity.presentationAdmission, 'ready');
    } finally {
      cancelAuthoredUpgradeQueue(scene);
      pump.restore();
      unbind();
    }
  });
}

test('the live station request cancels its decode continuation before a fresh body publishes', async () => {
  const pump = framePump();
  const oldDecode = deferred();
  let calls = 0;
  let oldOptions;
  const fixture = stationFixture((record, _url, options) => {
    if (++calls === 1) {
      oldOptions = options;
      return oldDecode.promise.then(() => record);
    }
    return Promise.resolve(record);
  });
  try {
    const oldCompletion = fixture.boundary.userData.requestAuthoredUpgrade(fixture.renderer, fixture.scene);
    pump.frame();
    await flush();
    assert.equal(calls, 1);
    assert.equal(cancelAuthoredUpgradeQueue(fixture.scene), true);
    assert.equal((await oldCompletion).status, 'awaiting-authored-admission');
    assert.equal(oldOptions.signal.aborted, true, 'the actual loader consumer receives the job lifetime');

    const freshCompletion = fixture.boundary.userData.requestAuthoredUpgrade(fixture.renderer, fixture.scene);
    pump.frame();
    const fresh = await pump.finish(freshCompletion);
    assert.equal(fresh.result, true);
    const freshRoot = fixture.boundary.userData.hull;
    oldDecode.resolve();
    await flush();
    assert.equal(fixture.boundary.userData.hull, freshRoot);
    assert.equal(fixture.boundary.userData.authoredAssetState, 'authored');
    assert.equal(fixture.entity.presentationAdmission, 'ready');
  } finally {
    cancelAuthoredUpgradeQueue(fixture.scene);
    pump.restore();
  }
});

test('a station parked at opening publication cancels and releases its detached prepared root', async () => {
  const pump = framePump();
  const previousWindow = globalThis.window;
  const publication = deferred();
  const render = stageLoadSession({ admissionRunGeneration: 1, 'holds.graphPublicationFrozen': true,
    'holds.waitForGraphPublicationRelease': () => publication.promise });
  globalThis.window = { SF: { state: { render, entities: new Map(), world: {}, camera: {} } } };
  const fixture = stationFixture((record) => Promise.resolve(record));
  try {
    const completion = fixture.boundary.userData.requestAuthoredUpgrade(fixture.renderer, fixture.scene);
    pump.frame();
    await flush();
    assert.equal(fixture.boundary.userData.authoredPreparePhase, 'awaiting-publication');
    assert.ok(inspectAuthoredBoundaryRegistrations(fixture.scene, fixture.boundary).preparedRoots > 0);
    cancelAuthoredUpgradeQueue(fixture.scene);
    assert.equal((await completion).status, 'awaiting-authored-admission');
    await flush();
    assert.equal(inspectAuthoredBoundaryRegistrations(fixture.scene, fixture.boundary).preparedRoots, 0);

    getLoadSession(render).holds.graphPublicationFrozen = false;
    const freshCompletion = fixture.boundary.userData.requestAuthoredUpgrade(fixture.renderer, fixture.scene);
    pump.frame();
    assert.equal((await pump.finish(freshCompletion)).result, true);
    const freshRoot = fixture.boundary.userData.hull;
    publication.resolve();
    await flush();
    assert.equal(fixture.boundary.userData.hull, freshRoot);
    assert.equal(fixture.boundary.userData.authoredAssetState, 'authored');
  } finally {
    cancelAuthoredUpgradeQueue(fixture.scene);
    pump.restore();
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});

for (const visible of [true, false]) {
  test(`an urgent station ${visible ? 'publishes on camera after first paint' : 'stays fenced after leaving the camera'}`, async () => {
    const pump = framePump();
    const publication = deferred();
    const load = deferred();
    const { scene, renderer, boundary, entity } = stationFixture(record => load.promise.then(() => record));
    const player = { id: 'pilot', alive: true, pos: { x: 0, z: 0 } };
    const camera = new THREE.PerspectiveCamera(90, 16 / 9, 1, 14_000);
    camera.position.set(0, 144, -83);
    camera.lookAt(0, 0, 0);
    const render = stageLoadSession({ scene, renderer, camera, admissionRunGeneration: 1, 'paint.firstPlayableFrameAt': 1,
      'holds.graphPublicationFrozen': true, 'holds.waitForGraphPublicationRelease': () => publication.promise });
    const state = { mode: 'flight', playerId: player.id, entities: new Map([[player.id, player], [entity.id, entity]]),
      world: {}, camera: { zoom: 144 }, render };
    entity.mesh = boundary;
    entity.activity = { presentationTier: 'R0_GLASS' };
    entity.occupantGeneration = 1;
    Object.assign(boundary.userData, { presentationEntityId: entity.id, presentationEntityType: entity.type,
      presentationOccupantGeneration: entity.occupantGeneration });
    const unbind = bindAuthoredPartsRuntime(renderer, scene, () => state);
    try {
      const completion = boundary.userData.requestAuthoredUpgrade(renderer, scene, { admissionVisible: true });
      assert.equal(holdAuthoredUpgradeQueueForFirstFlight(scene), true);
      pump.frame();
      await flush();
      assert.equal(inspectAuthoredBoundaryRegistrations(scene, boundary).queuedLifecycle, 'in-flight');
      if (!visible) {
        entity.pos.x = 700;
        boundary.position.x = 700;
        boundary.updateMatrix();
      }
      load.resolve();
      await flush();
      assert.equal(getLoadSession(render).holds.graphPublicationFrozen, true);
      assert.equal(boundary.userData.authoredAssetState, visible ? 'authored' : 'compiling-pipelines');
      if (visible) assert.equal((await completion).status, 'authored');
      else assert.equal(boundary.userData.authoredPreparePhase, 'awaiting-publication');
    } finally {
      load.resolve();
      getLoadSession(render).holds.graphPublicationFrozen = false;
      publication.resolve();
      cancelAuthoredUpgradeQueue(scene);
      await flush();
      pump.restore();
      unbind();
    }
  });
}

test('steady flight ranks current Everyday dressing ahead of its previous visible cohort', async () => {
  const pump = framePump();
  const scene = new THREE.Scene();
  const renderer = {};
  const player = { id: 'pilot', type: 'ship', alive: true, pos: { x: 0, z: 0 } };
  const state = {
    mode: 'flight', playerId: player.id, entities: new Map([[player.id, player]]), world: {},
    camera: { zoom: 144 }, render: stageLoadSession({ scene, renderer, 'paint.firstPlayableFrameAt': 1 }),
  };
  const unbind = bindAuthoredPartsRuntime(renderer, scene, () => state);
  const started = [];
  const queue = (id, x) => {
    const boundary = new THREE.Group();
    scene.add(boundary);
    const entity = {
      id, type: 'fx', alive: true, mesh: boundary, pos: { x, z: 0 }, radius: 8,
      data: { everydaySpaceKit: true, placeId: 'place_customs_pylon' },
    };
    state.entities.set(id, entity);
    return enqueueBoundaryUpgrade(scene, {
      boundary, entity, renderer, options: { admissionVisible: true, loadAuthoredPart: async () => null },
      run({ options }) {
        assert.equal(options.admissionVisible, true);
        started.push(id);
        return true;
      },
    });
  };
  try {
    const previous = queue('previous-camera', 30);
    const current = queue('current-camera', 700);
    player.pos.x = 670;
    pump.frame();
    await flush();
    assert.deepEqual(started, ['current-camera']);
    player.pos.x = 0;
    pump.frame();
    await Promise.all([previous, current]);
    assert.deepEqual(started, ['current-camera', 'previous-camera']);
  } finally {
    cancelAuthoredUpgradeQueue(scene);
    pump.restore();
    unbind();
  }
});

test('first-flight glass admits one in-frame contact while prepared publication holds the lifetime cap', async () => {
  const pump = framePump();
  const scene = new THREE.Scene();
  const renderer = {};
  const publication = deferred();
  const activeGpu = deferred();
  const firstContact = deferred();
  const state = {
    mode: 'loading', entities: new Map(), world: {}, camera: { zoom: 144 },
    render: stageLoadSession({ scene, renderer, 'holds.graphPublicationFrozen': true,
      'holds.waitForGraphPublicationRelease': () => publication.promise }),
  };
  const unbind = bindAuthoredPartsRuntime(renderer, scene, () => state);
  const started = [];
  const queue = (id, type, onGlass, run, x = onGlass ? 42 : 8000, withMesh = true) => {
    const boundary = new THREE.Group();
    boundary.position.x = x;
    scene.add(boundary);
    const entity = { id, type, alive: true, mesh: withMesh ? boundary : undefined, pos: { x, z: 0 },
      activity: { presentationTier: onGlass ? 'R0_GLASS' : 'R3_UNLOADED' } };
    state.entities.set(id, entity);
    return enqueueBoundaryUpgrade(scene, {
      key: `first-flight-publication:${id}`, boundary, entity, renderer,
      options: { overlapAuthoredPipelineCompile: true },
      run({ options }) {
        started.push(id);
        return run(options);
      },
    });
  };
  try {
    for (let id = 1; id <= 4; id++) {
      queue(id, 'station', false, (options) => {
        options.onAuthoredPipelineStaged();
        return id === 4 ? activeGpu.promise : waitForOpeningGraphPublicationRelease({
          ...options, getAuthoredRuntimeState: () => state,
        });
      });
      pump.frame();
      await flush();
    }
    assert.deepEqual(started, [1, 2, 3, 4]);
    assert.equal(describeAuthoredUpgradeQueue(scene).inFlight, 0);
    state.mode = 'flight';
    state.playerId = 90;
    state.entities.set(90, { id: 90, type: 'ship', alive: true, isPlayer: true, pos: { x: 0, z: 0 } });
    getLoadSession(state.render).paint.firstPlayableFrameAt = performance.now();
    const camera = new THREE.PerspectiveCamera(90, 16 / 9, 1, 14_000);
    camera.position.set(0, 144, -83);
    camera.lookAt(0, 0, 0);
    state.render.camera = camera;
    holdAuthoredUpgradeQueueForFirstFlight(scene);

    queue(5, 'payload', false, () => true);
    // The activity rectangle names this contact even though its mounted extent misses the camera.
    queue(8, 'payload', true, () => true, 700);
    const contact = queue(6, 'payload', true, () => firstContact.promise);
    queue(7, 'payload', true, () => true, 42, false);
    pump.frame();
    await flush();
    pump.frame();
    await flush();
    assert.deepEqual(started, [1, 2, 3, 4, 6], 'a coarse on-glass contact outside the camera stays queued');
    assert.equal(scene.userData.authoredUpgradeDiagnostics.activeJobs, 5,
      'the four existing lifetimes remain tracked while one on-camera contact composes');
    firstContact.resolve(true);
    await contact;
    pump.frame();
    await flush();
    assert.deepEqual(started, [1, 2, 3, 4, 6, 7], 'the next contact can still qualify before its mesh is mounted');
  } finally {
    getLoadSession(state.render).holds.graphPublicationFrozen = false;
    publication.resolve();
    activeGpu.resolve();
    firstContact.resolve();
    cancelAuthoredUpgradeQueue(scene);
    await flush();
    pump.restore();
    unbind();
  }
});

for (const cancel of [false, true]) {
  test(`the loading queue bounds overlapping GPU tails through ${cancel ? 'cancellation' : 'completion'}`, async () => {
    const pump = framePump();
    const scene = new THREE.Scene();
    const renderer = {};
    const state = { mode: 'loading', render: { scene, renderer }, entities: new Map(), world: {}, camera: {} };
    const unbind = bindAuthoredPartsRuntime(renderer, scene, () => state);
    const pipelineLimit = 4;
    const stages = [], gates = [], completions = [];
    try {
      for (let index = 0; index < 8; index++) {
        const boundary = new THREE.Group();
        scene.add(boundary);
        const entity = { id: index + 1, type: 'ship', alive: true, mesh: boundary };
        state.entities.set(entity.id, entity);
        const gate = deferred();
        gates.push(gate);
        completions.push(enqueueBoundaryUpgrade(scene, {
          key: `phase-slot:${index}`, boundary, entity, renderer,
          options: { overlapAuthoredPipelineCompile: true },
          run({ options }) {
            stages.push(options.onAuthoredPipelineStaged);
            return gate.promise.then(() => true);
          },
        }));
      }
      for (let index = 0; index < pipelineLimit; index++) {
        pump.frame();
        await flush();
      }
      const diagnostics = scene.userData.authoredUpgradeDiagnostics;
      assert.equal(stages.length, pipelineLimit);
      assert.equal(diagnostics.activeAdmissionSlots, pipelineLimit);
      assert.equal(stages[0](), true);
      assert.equal(stages[0](), false, 'staging releases its semaphore slot only once');
      pump.frame();
      await flush();
      assert.equal(diagnostics.activeAdmissionSlots, pipelineLimit - 1);
      assert.equal(diagnostics.activeAdmissionSlots, describeAuthoredUpgradeQueue(scene).inFlight);
      assert.equal(stages.length, pipelineLimit, 'a staged GPU tail still owns its lifetime slot');
      gates[0].resolve();
      await completions[0];
      for (let index = 0; index < pipelineLimit; index++) {
        pump.frame();
        await flush();
      }
      assert.equal(stages.length, pipelineLimit + 1, 'a finished GPU tail lets the next job start');
      assert.equal(diagnostics.activeJobs, pipelineLimit);
      assert.equal(diagnostics.maxConcurrentJobs, pipelineLimit);
      if (cancel) {
        assert.equal(cancelAuthoredUpgradeQueue(scene), true);
        assert.equal(cancelAuthoredUpgradeQueue(scene), false);
      } else {
        for (const gate of gates) gate.resolve();
        for (let index = 0; index < gates.length; index++) {
          pump.frame();
          await flush();
        }
      }
      await Promise.all(completions);
      await flush();
      assert.equal(diagnostics.activeJobs, 0);
      assert.equal(diagnostics.activeAdmissionSlots, 0);
      assert.equal(diagnostics.maxConcurrentAdmissionSlots, pipelineLimit);
      for (const release of stages) assert.equal(release(), false, 'late callbacks cannot decrement settled slots');
      for (const gate of gates) gate.resolve();
      await flush();
      assert.equal(diagnostics.activeJobs, 0, 'late GPU settlement cannot close the lifetime twice');
      assert.equal(diagnostics.activeAdmissionSlots, 0, 'late GPU settlement cannot make slots negative');
    } finally {
      for (const gate of gates) gate.resolve();
      cancelAuthoredUpgradeQueue(scene);
      await flush();
      pump.restore();
      unbind();
    }
  });
}
