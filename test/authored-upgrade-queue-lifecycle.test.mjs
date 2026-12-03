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
  inspectAuthoredBoundaryRegistrations,
} from '../src/render/partsLibrary.js';

function deferred() {
  let resolve;
  const promise = new Promise((res) => { resolve = res; });
  return { promise, resolve };
}

async function flush() {
  // The admission chain crosses macrotask drains (paced resume, GPU settlement
  // hops): a microtask-only loop can never let those fire, so each hop yields a
  // real turn of the event loop as well.
  for (let i = 0; i < 30; i++) {
    await Promise.resolve();
    await new Promise((resolve) => { setTimeout(resolve, 0); });
  }
}

function stationFixture(loadPart) {
  const entity = {
    id: 'queue_station', type: 'station', alive: true, radius: 34,
    pos: { x: 0, z: 0 },
    data: { stationId: 'station_helios', placeId: 'place_station_trade_hub', dockRadius: 72 },
  };
  const record = {
    url: 'assets/ships/release/parts/places/place_station_trade_hub.glb',
    assetId: 'place_station_trade_hub', slot: 'place',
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
  return {
    frame() { for (const fn of frames.splice(0)) fn(); },
    restore() {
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
      assert.equal((await fresh).result, true);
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
  const { scene, boundary, entity, renderer, unbind } = shipbreakFixture();
  try {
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
    assert.equal((await next).result, true);
    assert.equal(entity.presentationAdmission, 'ready');
  } finally {
    cancelAuthoredUpgradeQueue(scene);
    pump.restore();
    unbind();
  }
});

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
    const fresh = await freshCompletion;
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
  const render = { admissionRunGeneration: 1, openingGraphPublicationFrozen: true,
    waitForOpeningGraphPublicationRelease: () => publication.promise };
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

    render.openingGraphPublicationFrozen = false;
    const freshCompletion = fixture.boundary.userData.requestAuthoredUpgrade(fixture.renderer, fixture.scene);
    pump.frame();
    assert.equal((await freshCompletion).result, true);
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
