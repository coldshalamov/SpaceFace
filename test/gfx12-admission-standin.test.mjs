import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import {
  installVisualOverrides,
  resolvingMarkerFallbackCount,
  upgradeAdmissionStandIn,
} from '../src/render/visualOverrides.js';
import { readFileSync } from 'node:fs';
import { AUTHORED_ADMISSION_RETRY_MAX, authoredCriticalVisualReadiness, disposeDetachedObject, isInitialAuthoredCompositionEntity,
  isAuthoredPartLibraryUsable, markAuthoredBoundaryForReadmission } from '../src/render/partsLibrary.js';
import { ensureLoadSession } from '../src/core/loadSession.js';
import { createDrawMisses, createFlightVisibility } from '../src/render/flightVisibility.js';
import { admitRequiredOpeningShipMeshes, createOpeningLoadingAdmission, openingFirstPictureIsReady,
  raceDeadline, waitForOpeningFirstPictureWithSingleOwnerRetry } from '../src/render/pipelineReadiness.js';
import { consumeTerminalProceduralFallback, render as renderSystem, syncResolvingMarker } from '../src/render/renderer.js';

const ENTITY = {
  id: 501,
  type: 'ship',
  isPlayer: true,
  alive: true,
  radius: 10,
  data: { defId: 'ship_kestrel' },
};

const REQUIRED_ENTITY = {
  id: 601,
  type: 'ship',
  isPlayer: false,
  alive: true,
  radius: 10,
  data: { defId: 'ship_wasp' },
};

function terminalAdmission(boundary) {
  boundary.userData.authoredAssetState = 'unavailable';
  boundary.userData.authoredAdmissionRetryCount = AUTHORED_ADMISSION_RETRY_MAX;
}

function stubRecord() {
  const hullGeo = new THREE.BoxGeometry(2, 1, 1);
  const glowGeo = new THREE.BoxGeometry(0.4, 0.4, 0.4);
  const hullMat = new THREE.MeshStandardMaterial({ color: 0x4a5568, roughness: 0.9 });
  const glowMat = new THREE.MeshStandardMaterial({ color: 0x202830, emissive: 0x22aacc });
  const m = new THREE.Matrix4();
  return {
    url: 'assets/ships/release/parts/wholeships/kestrel_lod2.glb',
    assetId: 'SF_TEST_LOD2',
    bounds: { min: [-1, -0.5, -0.5], max: [1, 0.5, 0.5], size: [2, 1, 1], center: [0, 0, 0] },
    residency: { state: 'resident' },
    primitives: [
      { key: 'a', name: 'LOD2_Hull', geometry: hullGeo, material: hullMat, matrix: m.clone(), tags: Object.freeze({ lod: 'lod2' }) },
      { key: 'b', name: 'LOD2_Beacon', geometry: glowGeo, material: glowMat, matrix: m.clone().setPosition(0, 0.4, 0), tags: Object.freeze({ lod: 'lod2' }) },
    ],
  };
}

function buildFactory(resolver) {
  const factory = { procedural: 0, build() { this.procedural++; return new THREE.Group(); } };
  installVisualOverrides(factory, {
    releaseMode: true,
    directAuthoredMount: true,
    admissionStandInRecord: resolver,
  });
  return factory;
}

function substrateOf(boundary) {
  return boundary.children.find((child) => child.userData && child.userData.authoredAdmissionSubstrate === true);
}

test('Continue waits for a re-armed player hull and draws its resident Kestrel when it stays pending', async () => {
  const player = { ...ENTITY, id: 1, occupantGeneration: 7, pos: { x: 0, z: 0 } };
  const record = stubRecord();
  const root = buildFactory(() => record).build(player);
  const scene = new THREE.Scene();
  scene.add(root);
  player.mesh = root;
  player.view = { root };
  const target = {};
  const renderer = { info: { render: { calls: 0 } }, getRenderTarget: () => target };
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 1, 1000);
  camera.position.z = 100;
  camera.updateMatrixWorld();
  const state = { mode: 'loading', playerId: 1, entities: new Map([[1, player]]), entityList: [player],
    world: { currentSectorId: 'helios', enterSerial: 2 }, render: { renderer, admissionRunGeneration: 2 } };
  const owner = Object.assign(Object.create(renderSystem), { state, renderer, scene, cam: { obj: camera },
    _meshes: new Map([[1, root]]), _shadowDepthEnabled: () => false,
    viewport: { width: 1600, height: 900 }, _renderGraph: { sceneTarget: target },
    _shipAuxPool: { pendingGrowth: null }, _bakeEnv() {}, _admitAdventureFlightStock: async () => {},
    *_publishOpeningFirstPictureSteps() { return true; },
    _entityFrame: { records: [{ entity: player, mesh: root }] } });
  const session = ensureLoadSession(owner, state);
  const retry = Promise.withResolvers();
  const joined = Promise.withResolvers();
  let attempts = 0;
  Object.assign(state.render, {
    isAuthoredPartLibraryUsable,
    authoredVisualReadiness: () => authoredCriticalVisualReadiness(state),
    beginOpeningLoadingAdmission() {
      session.opening.loadingAdmission ??= createOpeningLoadingAdmission({
        entities: state.entityList, isRequired: e => isInitialAuthoredCompositionEntity(e, state),
      });
    },
    prepareRequiredOpeningShipMeshes: ({ isActive }) => admitRequiredOpeningShipMeshes(session.opening.loadingAdmission, {
      isActive, renderer, render: state.render, showResident: mesh => syncResolvingMarker(mesh, state),
      rootFor: e => owner._meshes.get(e.id), isBound: (e, mesh) => e.mesh === mesh && mesh.parent === scene,
      async admit(e, mesh) {
        attempts++;
        if (attempts === 2) {
          joined.resolve();
          await retry.promise;
        }
        markAuthoredBoundaryForReadmission(mesh, 'owner-inactive');
      },
    }),
    prepareOpeningFirstPicture: options => owner.prepareOpeningFirstPicture(options),
    captureOpeningSubmissionPlan: () => ({ complete: true, drawLeaves: [], firstPlayablePipelineSet: { complete: true } }),
    drainOpeningSubmissionPlan: async (plan, opts) => {
      // GATE-3 publication honesty (7db21137d5): the real strict drain feeds leaf and
      // shadow completions into the originating requirement; the fake must too, with
      // explicitly stamped receipts (this fixture's context epoch normalizes to null).
      const requirement = opts && opts.originatingRequirement;
      if (requirement) {
        for (const leaf of plan.drawLeaves || []) requirement.completeUnit(`leaf:${leaf.id}`, { contextEpoch: null });
        requirement.completeUnit('shadow', { contextEpoch: null });
      }
      return { ok: true };
    },
    prepareOpeningGpuResources: async () => ({ skipped: false }),
  });
  // Use the actual pre-GPU wait shared by New Game and Continue, including
  // the readiness producer. It used to poll a re-armed job forever.
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const start = main.indexOf('async function waitForAuthoredPartLibrary(');
  const end = main.indexOf('// Boot-timeline frame witnesses', start);
  const [library, stage] = new Function('authoredCriticalVisualReadiness', 'isAuthoredPartLibraryUsable',
    'raceDeadline', 'nowMs', 'afterPresent',
    main.slice(start, end) + '\nreturn [waitForAuthoredPartLibrary, waitForInitialAuthoredVisualsWithRetry];')(
    authoredCriticalVisualReadiness, isAuthoredPartLibraryUsable, raceDeadline, () => 0,
    () => assert.fail('only the picture gate can restart the queued job'));
  let retries = 0;
  state.render.authoredPartLibraryReady = Promise.resolve(new Map());
  state.render.retryAuthoredPartLibrary = async () => { retries++; return null; };
  assert.equal(await library(state), true);
  assert.equal(retries, 1, 'the stale inventory was retried before using the live roster');
  assert.equal(authoredCriticalVisualReadiness(state).pipelineReady, false);
  assert.equal(await stage(state, () => false), false, 'a stale load cannot hand off');
  assert.equal(await stage(state, () => true), true);
  const opening = waitForOpeningFirstPictureWithSingleOwnerRetry(state, { isTransitionCurrent: () => true });
  await joined.promise;
  assert.equal(openingFirstPictureIsReady(state), false);
  retry.resolve();
  assert.equal(await opening, true);
  assert.equal(attempts, 2);
  assert.equal(state.render.openingAuthoredBoundaryCohort?.source, 'resident-ship');
  assert.equal(session.picture.prepared, true, 'the real seal finished with the resident hull');
  assert.equal(root.userData.authoredAssetState, 'awaiting-authored-admission');
  assert.equal(openingFirstPictureIsReady(state), true);
  assert.ok(session.census.cookLedger.some(row => row.step === 'opening.resident'
    && /ship 1 .*awaiting-authored-admission/.test(row.reason)));
  assert.deepEqual(owner._openingFirstPictureUpgradePromises(), [], 'the seal cannot rejoin the same queued hull');
  state.mode = 'flight';
  const counts = createDrawMisses();
  createFlightVisibility(owner, counts);
  const leaves = [];
  renderer.sfFlightColour.afterOpaque(scene, camera, { opaque: [], transmissive: [], transparent: [] }, leaf => {
    leaves.push(...leaf.userData.standInLeaves);
    renderer.info.render.calls++;
  });
  assert.equal(counts.standInDraws, 1);
  assert.ok(leaves.includes('StandIn_LOD2_Hull'), 'the normal colour pass submitted the resident hull');
});

test('a pending ship uses the coarsest resident tier, not the LOD0 primitive pile', () => {
  const record = stubRecord();
  const extra = [];
  for (const lod of ['lod0', 'lod1']) {
    const geo = new THREE.BoxGeometry(2, 1, 1);
    const mat = new THREE.MeshStandardMaterial({ color: 0x4a5568 });
    for (const name of [`${lod.toUpperCase()}_Hull`, `${lod.toUpperCase()}_Mechanical`]) {
      extra.push({
        key: `${lod}:${name}`, name, geometry: geo, material: mat,
        matrix: new THREE.Matrix4(), tags: Object.freeze({ lod }),
      });
    }
  }
  record.primitives = extra.concat(record.primitives);
  const factory = buildFactory(() => record);
  const boundary = factory.build({ ...ENTITY, id: 502 });
  const standIn = substrateOf(boundary).userData.resolvingMarker;
  const names = [];
  // A ship stand-in merges its leaves per flat material (the only stand-in path); each merged mesh names
  // the leaves it carries.
  standIn.traverse((object) => { if (object.isMesh) names.push(...(object.userData.standInLeaves || [object.name])); });
  assert.deepEqual(names.sort(), ['StandIn_LOD2_Beacon', 'StandIn_LOD2_Hull'].sort(),
    'the temporary stand-in draws only the coarse tier, never the LOD0 primitive pile');
});

test('a resident record substitutes the ship\'s own lod2 silhouette for the octahedron', () => {
  const record = stubRecord();
  const factory = buildFactory(() => record);
  const boundary = factory.build({ ...ENTITY });
  const substrate = substrateOf(boundary);
  assert.ok(substrate, 'boundary still wraps the admission substrate');

  const standIn = substrate.userData.resolvingMarker;
  assert.equal(standIn.name, 'AuthoredResolvingStandIn');

  const meshes = [];
  standIn.traverse((object) => { if (object.isMesh) meshes.push(object); });
  assert.equal(meshes.length, 1, 'painted parts are one draw, hull and glow together');
  // New rule (render frame cost, 2026-11-23): a ship stand-in no longer draws the record's leaves
  // one by one; its leaves are merged once per record, and every stand-in of that record shares
  // the merged buffer (standInBatch.js draws them together).
  assert.equal(meshes[0].geometry.userData.standInMerged, true, 'merged per record and material');
  assert.equal(meshes[0].geometry.userData.spacefaceSharedAsset, true, 'shared: teardown never disposes it');
  for (const mesh of meshes) {
    assert.equal(mesh.material.isMeshStandardMaterial, true, 'plain warm Standard family');
    assert.equal(mesh.material.transparent, false, 'opaque — no blending variant');
    assert.equal(mesh.material.map, null, 'no maps — same program key as the marker family');
    assert.equal(mesh.material.vertexColors, true, 'each part keeps its own paint');
    assert.equal(mesh.userData.authoredResolvingMarker, true);
    assert.equal(mesh.userData.spacefaceSharedAsset, true);
    assert.equal(mesh.material.userData.spacefaceSharedAsset, true);
  }
  // The glow-finished part is painted with its light.
  const paint = meshes[0].geometry.getAttribute('color');
  const glow = new THREE.Color(0x22aacc);
  assert.ok(paint.getZ(paint.count - 1) >= glow.b * 0.9 - 1e-6);
  assert.notEqual(paint.getZ(0), paint.getZ(paint.count - 1));

  // Exact whole-ship normalisation: hull length 1.72 x entity scale (radius), identical to the
  // composed body's targetLength / sourceLength * hull radius scale.
  assert.ok(Math.abs(standIn.scale.x - (1.72 * ENTITY.radius) / record.bounds.size[0]) < 1e-9);

  // Same paint key must hand the same cached material to the next substrate.
  const boundary2 = factory.build({ ...ENTITY, id: 502 });
  const meshes2 = [];
  substrateOf(boundary2).userData.resolvingMarker
    .traverse((object) => { if (object.isMesh) meshes2.push(object); });
  assert.equal(meshes2[0].material, meshes[0].material, 'one painted material serves every kind');
  assert.equal(meshes2[0].geometry, meshes[0].geometry, 'every stand-in of one record shares the merged buffer');
});

test('no resident record keeps the shared octahedron and counts the fallback', () => {
  const before = resolvingMarkerFallbackCount();
  const factory = buildFactory(() => null);
  const boundary = factory.build({ ...ENTITY, id: 503 });
  const marker = substrateOf(boundary).userData.resolvingMarker;
  assert.equal(marker.name, 'AuthoredResolvingMarker');
  assert.equal(marker.geometry.type, 'OctahedronGeometry');
  assert.equal(resolvingMarkerFallbackCount(), before + 1);
});

test('disposing the substrate leaves record geometry and cached materials intact', () => {
  const record = stubRecord();
  const factory = buildFactory(() => record);
  const boundary = factory.build({ ...ENTITY, id: 504 });
  const substrate = substrateOf(boundary);
  const standIn = substrate.userData.resolvingMarker;
  const meshes = [];
  standIn.traverse((object) => { if (object.isMesh) meshes.push(object); });

  let geometryDisposed = 0;
  let materialDisposed = 0;
  for (const mesh of meshes) {
    mesh.geometry.addEventListener('dispose', () => { geometryDisposed++; });
    mesh.material.addEventListener('dispose', () => { materialDisposed++; });
  }

  // The authored-commit path removes the substrate root and runs exactly this disposer.
  boundary.remove(substrate);
  disposeDetachedObject(substrate);

  assert.equal(geometryDisposed, 0, 'shared record geometry is never disposed by teardown');
  assert.equal(materialDisposed, 0, 'cached stand-in materials are never disposed by teardown');
});

test('a substrate built before the record was resident upgrades while still pending', () => {
  const record = stubRecord();
  // First lookup misses (library not yet resolved), then the record lands — the cold-boot case.
  let lookups = 0;
  const factory = buildFactory(() => (++lookups > 1 ? record : null));
  const boundary = factory.build({ ...ENTITY, id: 506 });
  const substrate = substrateOf(boundary);
  const before = resolvingMarkerFallbackCount();
  assert.equal(substrate.userData.resolvingMarker.name, 'AuthoredResolvingMarker');
  assert.equal(boundary.userData.admissionStandInPending, true);

  assert.equal(upgradeAdmissionStandIn(boundary), true, 'the pending retry swaps the marker');
  const standIn = boundary.userData.resolvingMarker;
  assert.equal(standIn.name, 'AuthoredResolvingStandIn');
  assert.equal(standIn.parent, substrate);
  assert.equal(boundary.userData.admissionStandInPending, false);
  const meshes = [];
  standIn.traverse((object) => { if (object.isMesh) meshes.push(object); });
  assert.equal(meshes[0].geometry.userData.standInMerged, true, 'the upgraded stand-in draws the merged record silhouette');
  assert.equal(resolvingMarkerFallbackCount(), before - 1,
    'a landed stand-in releases the outstanding octahedron count');
});

test('the stand-in rides the existing pending-visibility lifecycle', () => {
  const record = stubRecord();
  const factory = buildFactory(() => record);
  const boundary = factory.build({ ...ENTITY, id: 505 });
  const substrate = substrateOf(boundary);
  assert.equal(substrate.userData.authoredResolvingMarker, true);
  const standIn = substrate.userData.resolvingMarker;
  assert.equal(standIn.visible, true,
    'the wrap step unhides a substrate carrying a resolving marker');
  // Commit detaches the substrate wholesale — the stand-in leaves with it.
  boundary.remove(substrate);
  assert.equal(substrate.parent, null);
});

test('release through the copied boundary userData counts the octahedron exactly once', async () => {
  const { releaseAdmissionStandInFallback } = await import('../src/render/visualOverrides.js');
  const factory = buildFactory(() => null);
  const boundary = factory.build({ ...ENTITY, id: 507 });
  const substrate = substrateOf(boundary);
  const before = resolvingMarkerFallbackCount();

  // wrapShipWithAuthoredParts Object.assign()s the substrate userData onto the boundary, so both
  // nodes pass the pending gate — the settle must still decrement the gauge exactly once.
  assert.equal(boundary.userData.admissionStandInPending, true);
  assert.equal(substrate.userData.admissionStandInPending, true);

  releaseAdmissionStandInFallback(substrate);
  releaseAdmissionStandInFallback(boundary);
  substrate.userData.admissionStandInRelease && substrate.userData.admissionStandInRelease();
  boundary.userData.admissionStandInRelease && boundary.userData.admissionStandInRelease();
  assert.equal(resolvingMarkerFallbackCount(), before - 1,
    'every settle path combined decrements the gauge once per octahedron');
});

test('a mission-critical required hull consumes its mission-only procedural body at terminal', () => {
  const factory = buildFactory(() => null); // no resident record — the abstract octahedron
  const entity = { ...REQUIRED_ENTITY, data: { defId: 'ship_wasp', missionTag: 'wanted_warrant' } };
  const boundary = factory.build(entity);
  const substrate = substrateOf(boundary);
  assert.equal(typeof substrate.userData.admissionProceduralFallback, 'function',
    'a required hull arms a procedural thunk');
  assert.equal(substrate.userData.admissionProceduralFallbackMissionOnly, true,
    'the thunk is flagged mission-only');
  assert.equal(substrate.userData.resolvingMarker.geometry.type, 'OctahedronGeometry');

  terminalAdmission(boundary);
  const proceduralBefore = factory.procedural;
  syncResolvingMarker(boundary, { missions: { active: [] }, render: { scene: {} } });

  assert.equal(substrate.userData.admissionProceduralFallback, undefined, 'the thunk is consumed');
  assert.equal(factory.procedural, proceduralBefore + 1, 'the procedural body was built once');
  assert.equal(substrate.userData.authoredReadableFallbackRetained, true);
  assert.equal(entity.presentationFallbackVisible, true,
    'the terminal sync republished the flag from the drawn procedural body');
  assert.equal(substrate.userData.resolvingMarker.visible, false,
    'the octahedron yields to the procedural hull');
});

test('an untagged required hull keeps the mission-only thunk armed at terminal', () => {
  const factory = buildFactory(() => null);
  const entity = { ...REQUIRED_ENTITY, data: { defId: 'ship_wasp' } };
  const boundary = factory.build(entity);
  const substrate = substrateOf(boundary);

  terminalAdmission(boundary);
  const proceduralBefore = factory.procedural;
  const state = { missions: { active: [] }, render: { scene: {} } };
  syncResolvingMarker(boundary, state);

  assert.equal(factory.procedural, proceduralBefore,
    'a plain hostile on a required hull gets no procedural body');
  assert.equal(typeof substrate.userData.admissionProceduralFallback, 'function',
    'the thunk stays armed — mission identity may be stamped later');
  assert.equal(entity.presentationFallbackVisible, false,
    'only the octahedron drew — still empty air for the lock gate');

  // The mission stamp can arrive after the terminal verdict; the retained thunk still answers it.
  entity.data.missionTag = 'wanted_warrant';
  syncResolvingMarker(boundary, state);
  assert.equal(factory.procedural, proceduralBefore + 1,
    'a later mission stamp still unlocks the procedural body');
  assert.equal(entity.presentationFallbackVisible, true);
});

test('mission membership in an active target list consumes the mission-only thunk', () => {
  const factory = buildFactory(() => null);
  const entity = { ...REQUIRED_ENTITY, id: 603, data: { defId: 'ship_wasp' } };
  const boundary = factory.build(entity);
  const substrate = substrateOf(boundary);

  terminalAdmission(boundary);
  const proceduralBefore = factory.procedural;
  syncResolvingMarker(boundary, {
    missions: { active: [{ id: 'm-hunt', targetEntityIds: [603] }] },
    render: { scene: {} },
  });

  assert.equal(factory.procedural, proceduralBefore + 1);
  assert.equal(entity.presentationFallbackVisible, true);
});

test('a throwing terminal fallback thunk stays armed behind a bounded backoff', () => {
  let calls = 0;
  const parentData = {
    admissionProceduralFallback: () => { calls += 1; throw new Error('decode broke'); },
    admissionProceduralFallbackMissionOnly: true,
  };
  // First failure: the thunk survives, the failure count and backoff are stamped.
  assert.equal(consumeTerminalProceduralFallback(parentData, 1000), null);
  assert.equal(typeof parentData.admissionProceduralFallback, 'function',
    'a throwing build does not lose the thunk — the softlock hole');
  assert.equal(parentData.admissionProceduralFallbackFailures, 1);
  assert.equal(parentData.admissionProceduralFallbackRetryAt, 3000);
  // Inside the backoff window the thunk is not re-invoked.
  assert.equal(consumeTerminalProceduralFallback(parentData, 2000), null);
  assert.equal(calls, 1, 'the retry waits out its backoff');
  assert.equal(parentData.admissionProceduralFallbackFailures, 1);
  // Past the window it retries; the third failure consumes the keys (bounded).
  assert.equal(consumeTerminalProceduralFallback(parentData, 3000), null);
  assert.equal(parentData.admissionProceduralFallbackFailures, 2);
  assert.equal(consumeTerminalProceduralFallback(parentData, 6000), null);
  assert.equal(calls, 3);
  assert.equal(parentData.admissionProceduralFallback, undefined,
    'a permanently broken build still settles terminal');
  assert.equal(parentData.admissionProceduralFallbackMissionOnly, undefined);
});

test('a successful terminal fallback consumes the thunk once it returns an Object3D', () => {
  const body = new THREE.Group();
  const parentData = { admissionProceduralFallback: () => body };
  assert.equal(consumeTerminalProceduralFallback(parentData, 0), body);
  assert.equal(parentData.admissionProceduralFallback, undefined, 'the thunk is consumed');
  // A non-Object3D result also counts as a failure, not a consumption.
  const bad = { admissionProceduralFallback: () => null };
  assert.equal(consumeTerminalProceduralFallback(bad, 0), null);
  assert.equal(typeof bad.admissionProceduralFallback, 'function');
  assert.equal(bad.admissionProceduralFallbackFailures, 1);
});

test('a throwing procedural build keeps the terminal marker sync armed', () => {
  let broken = true;
  const factory = {
    procedural: 0,
    build() { this.procedural += 1; if (broken) throw new Error('decode broke'); return new THREE.Group(); },
  };
  installVisualOverrides(factory, {
    releaseMode: true,
    directAuthoredMount: true,
    admissionStandInRecord: () => null,
  });
  const entity = { ...REQUIRED_ENTITY, id: 605, data: { defId: 'ship_wasp', missionTag: 'wanted_warrant' } };
  const boundary = factory.build(entity);
  const substrate = substrateOf(boundary);

  terminalAdmission(boundary);
  const proceduralBefore = factory.procedural;
  const state = { missions: { active: [] }, render: { scene: {} } };
  syncResolvingMarker(boundary, state);

  assert.equal(factory.procedural, proceduralBefore + 1, 'the thunk fired');
  assert.equal(typeof substrate.userData.admissionProceduralFallback, 'function',
    'the throwing thunk stays armed — the entity is not stranded un-lockable');
  assert.equal(substrate.userData.admissionProceduralFallbackFailures, 1);
  assert.ok(Number.isFinite(substrate.userData.admissionProceduralFallbackRetryAt));
  assert.equal(entity.presentationFallbackVisible, false, 'still only the abstract marker');

  // A recovered build on a later sync (backoff elapsed) consumes the thunk.
  broken = false;
  substrate.userData.admissionProceduralFallbackRetryAt = 0;
  syncResolvingMarker(boundary, state);
  assert.equal(factory.procedural, proceduralBefore + 2, 'the retry rebuilt the body');
  assert.equal(substrate.userData.admissionProceduralFallback, undefined);
  assert.equal(entity.presentationFallbackVisible, true);
});

test('a mounted terminal fallback latches geometryPending and compiles through the subject pipeline', () => {
  const factory = {
    procedural: 0,
    build() {
      this.procedural += 1;
      const group = new THREE.Group();
      group.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial()));
      return group;
    },
  };
  installVisualOverrides(factory, {
    releaseMode: true,
    directAuthoredMount: true,
    admissionStandInRecord: () => null,
  });
  const entity = { ...REQUIRED_ENTITY, id: 606, data: { defId: 'ship_wasp', missionTag: 'wanted_warrant' } };
  const boundary = factory.build(entity);
  const substrate = substrateOf(boundary);

  terminalAdmission(boundary);
  const compiled = [];
  const state = {
    mode: 'flight',
    missions: { active: [] },
    render: {
      scene: {},
      compileObjectPipelines: (subject, options) => {
        compiled.push({ subject, options });
        return Promise.resolve();
      },
    },
  };
  syncResolvingMarker(boundary, state);

  assert.equal(boundary.userData.geometryPending, true,
    'un-uploaded fallback buffers hold the boundary behind the residency latch');
  assert.equal(compiled.length, 1, 'the root compiles through the normal subject pipeline');
  assert.equal(compiled[0].subject, boundary,
    'the latch subject is the bound root the visibility gate reads');
  assert.equal(compiled[0].options.debugBy, 'terminal-procedural-fallback');
  assert.equal(substrate.userData.authoredReadableFallbackRetained, true);
});

test('a drawn stand-in hull keeps the mission-only thunk unused and stays lockable', () => {
  const record = stubRecord();
  const factory = buildFactory(() => record);
  const entity = { ...REQUIRED_ENTITY, id: 604, data: { defId: 'ship_wasp', missionTag: 'wanted_warrant' } };
  const boundary = factory.build(entity);
  const substrate = substrateOf(boundary);
  const standIn = substrate.userData.resolvingMarker;
  assert.equal(standIn.userData.admissionStandInHull, true,
    'the stand-in is tagged as a real hull, distinct from the octahedron');

  terminalAdmission(boundary);
  const proceduralBefore = factory.procedural;
  syncResolvingMarker(boundary, { missions: { active: [] }, render: { scene: {} } });

  assert.equal(factory.procedural, proceduralBefore,
    'no procedural body is built over the ship\'s own stand-in');
  assert.equal(typeof substrate.userData.admissionProceduralFallback, 'function',
    'the mission-only thunk stays armed behind the authored stand-in');
  assert.equal(standIn.visible, true, 'the stand-in hull keeps drawing at terminal');
  assert.equal(entity.presentationFallbackVisible, true,
    'the stand-in is a real hull to aim at');
});
