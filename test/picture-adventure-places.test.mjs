import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { BoxGeometry, Mesh, MeshBasicMaterial, PerspectiveCamera, Scene } from 'three';
import { LANTERN_WARD_ID } from '../src/data/lanternWardLayout.js';
import { createPictureAuthoredActors } from '../src/render/worker/pictureAuthoredActors.js';
import { createPictureAdventureRoster } from '../src/render/worker/pictureAdventurePlaces.js';

test('neighboring station and gate packets do not claim roots in the active sector', () => {
  const combine = createPictureAdventureRoster();
  const localStation = { id: 12, type: 'station', occupantGeneration: 9,
    data: { stationId: 'station_helios', homeSectorId: 'sector_helios_prime' } };
  const incomingStation = { id: 13, type: 'station', occupantGeneration: 10,
    data: { stationId: 'station_tethys', homeSectorId: 'sector_tethys_junction' } };
  const incomingGate = { id: 14, type: 'station', occupantGeneration: 11,
    data: { isGate: true, gateTo: 'sector_helios_prime', homeSectorId: 'sector_tethys_junction' } };
  const incomingShip = { id: 15, type: 'ship', occupantGeneration: 12,
    data: { homeSectorId: 'sector_tethys_junction' } };
  const entities = [localStation, incomingStation, incomingGate, incomingShip];
  const packet = { active: true, epoch: 1, coverageTick: 8, entities,
    byId: new Map(entities.map(actor => [actor.id, actor])) };
  const scene = { sectorId: 'sector_helios_prime', requiredPlaces: [localStation],
    placePicture: { status: 'ready', places: [] }, fieldPicture: { status: 'ready', rocks: [] },
    farPicture: { status: 'ready', actors: [] } };
  assert.deepEqual(combine(packet, scene).entities, [localStation, incomingShip]);
  assert.equal(packet.byId.size, 4);
  assert.equal(combine(packet, { ...scene, requiredPlaces: [incomingStation] }), null);
  assert.deepEqual(combine(packet, {
    ...scene, sectorId: 'sector_tethys_junction', requiredPlaces: [incomingStation, incomingGate],
  }).entities, [incomingStation, incomingGate, incomingShip]);
});

test('Adventure place admission holds the picture until its full roster is ready and preserves roots through rebase', async () => {
  const scene = new Scene();
  const camera = new PerspectiveCamera();
  const cancellation = new AbortController();
  const origin = { x: 100, z: -30 };
  const failures = [];
  const graph = { sceneTarget: {} };
  let target = graph.sceneTarget;
  const renderer = { getContext: () => ({ isContextLost: () => false }),
    getRenderTarget: () => target, info: { render: { calls: 0 } } };
  const depthOnly = new Mesh(new BoxGeometry(), new MeshBasicMaterial({ colorWrite: false }));
  depthOnly.name = 'OpaqueDepthPrepass';
  const actors = createPictureAuthoredActors({
    scene, camera, renderer, graph,
    signal: cancellation.signal, admissionGeneration: 1, lifecycleGeneration: 2, origin,
    mode: 'adventure', settings: {}, onRejected: failure => failures.push(failure),
    admission: { async prepareAuthoredGpuResidency(root) {
      if (root.userData.presentationEntityId === 7) root.add(depthOnly);
      return { skipped: false };
    } },
  });
  const place = (id, x, source = 'dressing') => ({
    source, id, ...(source === 'entity' ? { occupantGeneration: 4 } : {}),
    type: 'fx', alive: true, radius: 6, pos: { x, z: 40 }, rot: 0.5,
    data: { placeId: 'alien_growth_root_filament', homeSectorId: 'sector_helios_prime' },
  });
  const snapshot = (sequence, placePicture) => ({
    observation: { epoch: 1, sequence, coverageTick: sequence, simTime: 40 + sequence / 60, adventureSceneRevision: sequence,
      playerId: 2, admissionGeneration: 1, lifecycleGeneration: 2 },
    actors: { active: true, epoch: 1, coverageTick: sequence, byId: new Map(), entities: [] },
    adventureScene: { epoch: 1, revision: sequence, playerId: 2, admissionGeneration: 1,
      lifecycleGeneration: 2, sectorId: 'sector_helios_prime', enterSerial: 1, seed: 19, placePicture,
      fieldPicture: { status: 'ready', rocks: [] }, farPicture: { status: 'ready', actors: [] } },
  });
  const one = place(7, 112);
  const site = one.data.worldSitePresentation = { schemaVersion: 1, stageId: 'occupied', revision: 1,
    fixtures: [], animations: [], componentStatuses: { light: 'active' } };
  const two = place(8, 120, 'entity');
  const serviceArch = { ...place(9, 124), radius: 17.4, data: { placeId: 'place_lw_service_cheek',
    lanternWardId: LANTERN_WARD_ID, lanternWardRole: 'service_cheek', lanternWardWhiteSide: false,
    worldRecordId: 'lantern-ward:scenery:service_cut_north:v1' } };
  const opening = snapshot(1, { status: 'ready', places: [one, two, serviceArch] });
  try {
    assert.equal(actors.select(opening), false);
    assert.equal(actors.waitingForAssets, true);
    await setImmediate();
    assert.ok(scene.children.every(root => !root.visible));
    assert.equal(actors.select(opening), true, JSON.stringify(failures));
    const first = actors.rootFor(7, 1);
    const second = actors.rootFor(8, 4);
    assert.ok(first?.visible && second?.visible);
    assert.equal(actors.rootFor(9, 1)?.userData.lanternWardAssetId, serviceArch.data.placeId);
    assert.deepEqual(first.position.toArray(), [12, 0, 70]);
    assert.equal(first.rotation.y, -0.5);
    assert.equal(actors.syncPools({ pos: { x: 112, z: 40 } }, 150), true);
    function submitDrawable(mesh, material) {
      mesh.frustumCulled = false;
      mesh.onBeforeRender(renderer, scene, camera, mesh.geometry, material);
      renderer.info.render.calls++;
      mesh.onAfterRender(renderer, scene, camera, mesh.geometry, material);
    }
    target = {};
    submitDrawable(depthOnly, depthOnly.material);
    target = graph.sceneTarget;
    scene.traverseVisible(object => {
      if (object.isMesh && object !== depthOnly) {
        for (const material of [object.material].flat()) submitDrawable(object, material);
      }
    });
    assert.equal(actors.confirm(), false);
    assert.equal(failures.at(-1).name, 'OpaqueDepthPrepass');
    submitDrawable(depthOnly, depthOnly.material);
    assert.equal(actors.confirm(), true);

    origin.x = 110;
    let displayedStatus;
    first.userData.updateWorldSitePresentation = actor => {
      displayedStatus = actor.data.worldSitePresentation.componentStatuses.light;
    };
    const revisedSite = { ...site, revision: 2, componentStatuses: { light: 'damaged' } };
    const moved = { ...one, pos: { x: 114, z: 40 }, data: { ...one.data, worldSitePresentation: revisedSite } };
    const rebased = snapshot(2, { status: 'ready', places: [moved, two] });
    assert.equal(actors.select(rebased), true);
    assert.equal(actors.rootFor(7, 1), first);
    assert.equal(actors.rootFor(8, 4), second);
    assert.deepEqual(first.position.toArray(), [4, 0, 70]);
    assert.equal(displayedStatus, 'damaged');

    const unavailable = snapshot(3, { status: 'unavailable', reason: 'Missing committed place' });
    assert.equal(actors.select(unavailable), false);
    assert.equal(actors.waitingForAssets, false);
    assert.equal(failures.at(-1).reason, 'Missing committed place');
    assert.equal(first.parent, scene);
    assert.equal(second.parent, scene);

    const replacement = { ...two, occupantGeneration: 5 };
    const next = snapshot(4, { status: 'ready', places: [replacement] });
    assert.equal(actors.select(next), false);
    assert.equal(actors.waitingForAssets, true);
    await setImmediate();
    assert.equal(actors.select(next), true, JSON.stringify(failures));
    assert.equal(first.parent, null);
    assert.equal(second.parent, null);
    const current = actors.rootFor(8, 5);
    assert.ok(current?.visible);

    const missing = { ...one, data: { ...one.data, placeId: 'place_missing_test_asset' } };
    const bad = snapshot(5, { status: 'ready', places: [replacement, missing] });
    assert.equal(actors.select(bad), false);
    assert.equal(actors.waitingForAssets, true);
    await setImmediate();
    assert.equal(actors.select(bad), false);
    assert.equal(actors.waitingForAssets, false);
    assert.match(failures.at(-1).reason, /No exact Adventure place root/);
    assert.equal(current.parent, scene);
  } finally {
    cancellation.abort();
  }
  assert.equal(scene.children.length, 0);
});

test('a stalled optional Adventure place cannot strand a ready held opening', async () => {
  const scene = new Scene();
  const camera = new PerspectiveCamera();
  const controller = new AbortController();
  const graph = { sceneTarget: {} };
  const context = { isContextLost: () => false };
  const renderer = { getContext: () => context, getRenderTarget: () => graph.sceneTarget,
    info: { render: { calls: 0 } } };
  const stall = Promise.withResolvers();
  let now = 0;
  let optionalRoot;
  const seatEvents = [];
  const generation = 2;
  const player = { id: 2, type: 'beacon', alive: true, isPlayer: true, radius: 3, data: {},
    occupantGeneration: generation, worldEpoch: 1, birthTick: 0, appearanceRevision: 0,
    visualRecipe: { key: 1 }, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 } };
  const place = (id, x) => ({ id, type: 'fx', source: 'entity', alive: true, collides: true, radius: 6,
    occupantGeneration: generation, pos: { x, z: 0 }, rot: 0,
    data: { placeId: 'alien_growth_root_filament', homeSectorId: 'sector_helios_prime' } });
  const observation = { epoch: 1, sequence: 1, coverageTick: 1, simTime: 0, adventureSceneRevision: 1,
    playerId: player.id, admissionGeneration: 1, lifecycleGeneration: 2 };
  const snapshot = { observation,
    actors: { active: true, epoch: 1, coverageTick: 1, entities: [player], byId: new Map([[player.id, player]]) },
    adventureScene: { epoch: 1, revision: 1, playerId: player.id, playerGeneration: generation,
      admissionGeneration: 1, lifecycleGeneration: 2, sectorId: 'sector_helios_prime', enterSerial: 1, seed: 19,
      placePicture: { status: 'ready', places: [place(7, 10), place(8, 700)] },
      fieldPicture: { status: 'ready', rocks: [] }, farPicture: { status: 'ready', actors: [] } } };
  const cameraFrame = { focusX: 0, focusZ: 0, frameOriginX: 0, frameOriginZ: 0,
    zoom: 144, liveZoom: 144, composedZoom: 144, fov: 50, aspect: 16 / 9, tilt: 60 };
  const actors = createPictureAuthoredActors({
    scene, camera, renderer, graph, signal: controller.signal, admissionGeneration: 1, lifecycleGeneration: 2,
    origin: { x: 0, z: 0 }, settings: {}, mode: 'adventure', streamAdventurePlaces: true, now: () => now,
    adventurePrefetchLimit: 3, onAdventureResidency: event => seatEvents.push(event),
    admission: { async prepareAuthoredGpuResidency(root) {
      if (root.userData.presentationEntityId === 8) {
        optionalRoot = root;
        await stall.promise;
      }
      return { skipped: false };
    } },
  });
  try {
    assert.equal(actors.select(snapshot, cameraFrame), false, 'the required roots still owe preparation');
    await setImmediate();
    assert.equal(actors.select(snapshot, cameraFrame), false, 'the optional runway starts after the required roots');
    await setImmediate();
    assert.ok(optionalRoot);
    assert.equal(optionalRoot.visible, false);
    now = 1999;
    assert.equal(actors.select(snapshot, cameraFrame), false, 'the optional runway still has time');
    now = 2001;
    assert.equal(actors.select(snapshot, cameraFrame), true, 'the required picture can submit when its optional budget expires');
    assert.ok(actors.rootFor(7, generation)?.visible);
    assert.equal(actors.rootFor(8, generation), null);
    assert.equal(optionalRoot.visible, false);
    assert.equal(actors.syncPools(player, 150), true);
    scene.traverseVisible(mesh => {
      if (!mesh.isMesh) return;
      mesh.frustumCulled = false;
      for (const material of [mesh.material].flat()) {
        mesh.onBeforeRender(renderer, scene, camera, mesh.geometry, material);
        renderer.info.render.calls++;
        mesh.onAfterRender(renderer, scene, camera, mesh.geometry, material);
      }
    });
    assert.equal(actors.confirm(), true);
    const retiredOptional = { ...snapshot, adventureScene: { ...snapshot.adventureScene,
      placePicture: { status: 'ready', places: [place(7, 10)] } } };
    assert.equal(actors.select(retiredOptional, cameraFrame), true, 'a vanished optional life releases its seat');
    assert.equal(seatEvents.at(-1).reason, 'life-changed');
  } finally {
    controller.abort();
    stall.resolve();
    await setImmediate();
  }
  assert.equal(scene.children.length, 0);
  assert.deepEqual(seatEvents.map(({ action, id, generation, asset }) => [action, id, generation, asset]), [
    ['started', 8, generation, 'alien_growth_root_filament'],
    ['released', 8, generation, 'alien_growth_root_filament'],
  ]);
  assert.ok(seatEvents.every(({ atMs }) => Number.isFinite(atMs) && atMs >= performance.timeOrigin));
});
