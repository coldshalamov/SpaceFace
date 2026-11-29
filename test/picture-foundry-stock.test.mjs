import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import {
  BoxGeometry, CompressedTexture, DepthTexture, Group, HalfFloatType, Mesh, MeshBasicMaterial,
  PerspectiveCamera, Scene, UnsignedByteType, WebGLRenderTarget,
} from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { FOUNDRY_ARENA_ID } from '../src/data/survivalArenas.js';
import { assembleRenderPackageRecord, prepareRenderPackageBlueprint } from '../src/render/assetLoader.js';
import { getAssetResidency } from '../src/render/assetResidency.js';
import { registerEmbeddedKtx2Textures } from '../src/render/embeddedKtx2Textures.js';
import { bindAuthoredPartsRuntime, buildAuthoredPlaceProp, describeFoundryFlightStock, disposeDetachedObject, mayComposeAuthoredShipLive,
  hasReadyFoundryFlightGeologyTemplate, preloadAuthoredPartLibrary, wholeShipVisualForEntity,
  wrapShipWithAuthoredParts } from '../src/render/partsLibrary.js';
import { createRenderPackageLoader } from '../src/render/renderPackageLoader.js';
import { renderPackagePilotForAssetId } from '../src/render/renderPackageManifest.js';
import { createPictureFoundryStock } from '../src/render/worker/pictureFoundryStock.js';
import { buildPictureShipBoundary, createPictureAuthoredActors } from '../src/render/worker/pictureAuthoredActors.js';
import { createPictureGpuAdmission } from '../src/render/worker/pictureGpuAdmission.js';
import { stampGeometryGpuResident } from '../src/render/residencyManager.js';
import { adventureTrafficVisualReserveRows } from '../src/runtime/adventureTrafficRecipes.js';
import { adventureSpectrumRecipe } from '../src/runtime/adventureSpectrumRecipes.js';
import { planFoundryGeologyReserve, planFoundryVisualReserve } from '../src/runtime/foundryVisualReservePlan.js';
import { representativeCombatActorRecipe } from '../src/runtime/representativeCombatActors.js';
import { planSwarmTerrainStock, SWARM_DEBRIS_MAX } from '../src/systems/swarmArena.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';

test('worker shader admission waits on a timer between pending link reads', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const scene = new Scene();
  const camera = new PerspectiveCamera();
  const root = new Group();
  const graph = { sceneTarget: new WebGLRenderTarget(32, 32) };
  const material = {};
  let target = null;
  let queries = 0;
  let linked = false;
  const program = { program: {}, isReady() { queries++; return linked; }, getUniforms() {} };
  const gl = { isContextLost: () => false };
  const renderer = {
    getContext: () => gl, extensions: { get: () => ({}) },
    info: { programs: [program] }, properties: { get: () => ({ currentProgram: program }) },
    compile: () => [material], getRenderTarget: () => target, setRenderTarget: value => { target = value; },
  };
  const admission = createPictureGpuAdmission({ renderer, scene, camera, graph, signal: new AbortController().signal });
  const preparation = admission.compileObjectPipelines(root);
  await Promise.resolve();
  assert.equal(queries, 1);
  t.mock.timers.tick(7);
  assert.equal(queries, 1);
  linked = true;
  t.mock.timers.tick(1);
  assert.equal((await preparation).skipped, false);
  assert.equal(queries, 2);
  assert.equal(target, null);
});

test('deferred stock color uses the current compatible HDR target at paced submission', async (t) => {
  const cases = [
    { name: 'resize after compile', beforeResidency: true, accepts: true },
    { name: 'resize before paced submission', accepts: true },
    { name: 'format changes after compile', beforeResidency: true, type: UnsignedByteType },
    { name: 'format changes before paced submission', type: UnsignedByteType },
    { name: 'renderer properties changed', invalidate: ({ renderer }) => { renderer.properties = {}; } },
    { name: 'GL context changed', invalidate: ({ renderer }) => {
      renderer.getContext = () => ({ isContextLost: () => false });
    } },
    { name: 'owner epoch changed', invalidate: ({ boundary }) => { boundary.userData.admissionEpoch++; } },
    { name: 'lifecycle ended', invalidate: ({ controller }) => { controller.abort(); } },
  ];
  for (const scenario of cases) {
    await t.test(scenario.name, async () => {
      const makeTarget = (size, type = HalfFloatType) => new WebGLRenderTarget(size, size, {
        type, samples: 4, depthTexture: new DepthTexture(size, size),
      });
      const graph = { sceneTarget: makeTarget(32) };
      const replacement = makeTarget(64, scenario.type);
      const controller = new AbortController();
      const scene = new Scene();
      const camera = new PerspectiveCamera();
      const boundary = new Group();
      boundary.visible = false;
      boundary.userData.admissionEpoch = 1;
      scene.add(boundary);
      const root = new Mesh(new BoxGeometry(), new MeshBasicMaterial());
      stampGeometryGpuResident(root.geometry);
      const gl = { isContextLost: () => false, finish() {} };
      const program = { program: {}, isReady: () => true, getUniforms() {} };
      const drawTargets = [];
      let target = null;
      const renderer = {
        getContext: () => gl,
        properties: { get: () => ({ currentProgram: program }) },
        info: { programs: [program], render: { calls: 0 } },
        getRenderTarget: () => target,
        setRenderTarget(value) { target = value; },
        initTexture() {},
        compile: () => [root.material],
        render() { this.renderBufferDirect(camera, scene, root.geometry, root.material, root, null); },
        renderBufferDirect() {
          drawTargets.push(target);
          this.info.render.calls++;
        },
      };
      const admission = createPictureGpuAdmission({ renderer, scene, camera, graph, signal: controller.signal });
      assert.equal((await admission.compileObjectPipelines(root)).skipped, false);
      if (scenario.beforeResidency) graph.sceneTarget = replacement;
      const prepared = await admission.prepareAuthoredGpuResidency(root, { deferredFoundryColorBoundary: boundary });
      assert.deepEqual(drawTargets, [], 'residency does not submit a detached color pass');
      if (scenario.beforeResidency && !scenario.accepts) {
        assert.equal(prepared.skipped, true);
        return;
      }
      boundary.add(root);
      const touched = prepared.touchDeferredFoundryColor(() => true);
      if (scenario.invalidate) scenario.invalidate({ renderer, boundary, controller });
      else graph.sceneTarget = replacement;
      const result = await touched;
      assert.equal(result.skipped, !scenario.accepts);
      assert.deepEqual(drawTargets, scenario.accepts ? [replacement] : []);
      if (scenario.accepts) assert.equal(result.nativeDrawObserved, true);
      assert.equal(root.userData.sfAdmittedOnce, undefined, 'the stock publisher owns the stamp');
      assert.equal(boundary.visible, false);
    });
  }
});

async function packageFixture(renderer, key) {
  const directory = new URL(`../assets/ships/release/render-packages/${key}/`, import.meta.url);
  const [metadataText, bytes] = await Promise.all([
    readFile(new URL('render-package.json', directory), 'utf8'),
    readFile(new URL('render.glb', directory)),
  ]);
  const metadata = JSON.parse(metadataText);
  const pilot = renderPackagePilotForAssetId(metadata.assetId);
  const gltf = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const texture = () => new CompressedTexture([], 4, 4);
  gltf.setKTX2Loader({
    parse(_bytes, onLoad) { onLoad(texture()); },
    load(uri, onLoad, _onProgress, onError) {
      void readFile(new URL(uri, directory)).then(() => onLoad(texture()), onError);
    },
  });
  gltf.register(registerEmbeddedKtx2Textures);
  const packages = createRenderPackageLoader({
    renderer,
    loadGlb: () => gltf.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), ''),
    prepareDecoded: (decoded, pkg, _url, plan) => prepareRenderPackageBlueprint(pilot, decoded, pkg, { plan }),
  });
  const pkg = await packages.load(metadata, { baseUrl: directory.href });
  const record = assembleRenderPackageRecord(pkg, pilot.sourceUrl, pilot.assetId, { flightStaticV3: pilot.flightStaticV3 });
  return { pkg, record };
}

test('held Helios Spectrum reserve becomes the first active buoy without another authored load', async (t) => {
  const priorGlobals = Object.getOwnPropertyDescriptors(globalThis);
  for (const [name, value] of Object.entries({ self: globalThis,
    createImageBitmap: async () => ({ width: 4, height: 4, close() {} }),
  })) {
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
    t.after(() => {
      if (priorGlobals[name]) Object.defineProperty(globalThis, name, priorGlobals[name]);
      else delete globalThis[name];
    });
  }
  const scene = new Scene();
  const camera = new PerspectiveCamera();
  const controller = new AbortController();
  const graph = { sceneTarget: {} };
  const renderer = { getContext: () => ({ isContextLost: () => false }),
    getRenderTarget: () => graph.sceneTarget, info: { render: { calls: 0 } } };
  const recipe = adventureSpectrumRecipe(1166041527);
  const { record } = await packageFixture(renderer, 'lane-beacon');
  const loads = [];
  const failures = [];
  let preparedBoundary;
  let current = true;
  const createActors = (signal, rejectGpu = false) => createPictureAuthoredActors({
    scene, camera, renderer, graph, signal, admissionGeneration: 1, lifecycleGeneration: 2,
    origin: { x: 0, z: 0 }, settings: {}, mode: 'adventure',
    loadAuthoredPart: async url => {
      loads.push(url);
      return url.endsWith('/places/place_lane_beacon.glb') ? record : undefined;
    },
    admission: {
      async compileObjectPipelines() { return { skipped: false }; },
      async prepareAuthoredGpuResidency(root) {
        if (root.parent?.userData.presentationEntityId?.toString().includes('spectrum:')) {
          if (rejectGpu) return { skipped: true, reason: 'fixture-context-refused-residency' };
          preparedBoundary = root.parent;
        }
        return { skipped: false };
      },
    },
    onRejected: failure => failures.push(failure),
  });
  const descriptor = { epoch: 1, revision: 1, playerId: 1, admissionGeneration: 1, lifecycleGeneration: 2,
    sectorId: recipe.data.sectorId, enterSerial: 2, seed: 8008, pendingSpectrumRecipeKeys: [recipe.key],
    placePicture: { status: 'ready', places: [] }, fieldPicture: { status: 'ready', rocks: [] },
    farPicture: { status: 'ready', actors: [] } };
  const buoy = { ...recipe, alive: true, id: 593, worldEpoch: 1, occupantGeneration: 84,
    appearanceRevision: 0, birthTick: 121, visualRecipe: recipe,
    pos: { x: 26, y: 0, z: 9 }, vel: { x: 0, z: 0 }, rot: 0 };
  const snapshot = (tick, entities, adventureScene) => ({
    observation: { epoch: 1, sequence: tick, coverageTick: tick, simTime: tick / 60, playerId: 1,
      admissionGeneration: 1, lifecycleGeneration: 2, adventureSceneRevision: adventureScene.revision },
    actors: { active: true, epoch: 1, coverageTick: tick, entities,
      byId: new Map(entities.map(actor => [actor.id, actor])) },
    adventureScene,
  });
  const actors = createActors(controller.signal);
  try {
    const superseded = actors.prepareAdventureVisualReserves(descriptor, () => current);
    current = false;
    assert.equal(await superseded, false);
    assert.equal(await actors.prepareAdventureVisualReserves(descriptor), true);
    assert.ok(preparedBoundary, JSON.stringify(failures));
    assert.equal(preparedBoundary.userData.authoredAssetState, 'authored');
    assert.equal(preparedBoundary.parent, null);
    assert.equal(actors.select(snapshot(120, [], descriptor)), true);
    assert.equal(actors.rootFor(buoy.id, buoy.occupantGeneration), null);
    assert.equal(actors.select(snapshot(121, [buoy], {
      ...descriptor, enterSerial: 3, revision: 2, pendingSpectrumRecipeKeys: [],
    })), false);
    assert.equal(preparedBoundary.parent, null);
    assert.equal(actors.select(snapshot(121, [buoy], {
      ...descriptor, revision: 2, pendingSpectrumRecipeKeys: [],
    })), true);
    assert.equal(actors.rootFor(593, 84), preparedBoundary);
    assert.equal(preparedBoundary.parent, scene);
    assert.equal(preparedBoundary.visible, true);
    assert.deepEqual(preparedBoundary.position.toArray(), [26, 0, 9]);
    assert.equal(loads.filter(url => url.endsWith('/places/place_lane_beacon.glb')).length, 1);
    assert.equal(actors.syncPools(buoy, 150), true);
    scene.traverseVisible(mesh => {
      if (!mesh.isMesh) return;
      mesh.frustumCulled = false;
      for (const material of [mesh.material].flat()) {
        mesh.onBeforeRender(renderer, scene, camera, mesh.geometry, material);
        renderer.info.render.calls++;
        mesh.onAfterRender(renderer, scene, camera, mesh.geometry, material);
      }
    });
    assert.equal(actors.confirm(), true, JSON.stringify(failures));
  } finally {
    controller.abort();
  }
  assert.equal(scene.children.length, 0);
  const failedController = new AbortController();
  const denied = createActors(failedController.signal, true);
  try {
    assert.equal(await denied.prepareAdventureVisualReserves(descriptor), false);
    assert.match(failures.at(-1).reason, /fixture-context-refused-residency/);
    const loadCount = loads.length;
    assert.equal(await denied.prepareAdventureVisualReserves(descriptor), false);
    assert.equal(loads.length, loadCount);
    assert.equal(denied.rootFor(593, 84), null);
  } finally {
    failedController.abort();
  }
});

test('worker Adventure traffic reserve proves and reclaims only exact authored hulls', async (t) => {
  const priorGlobals = Object.getOwnPropertyDescriptors(globalThis);
  for (const [name, value] of Object.entries({ self: globalThis,
    createImageBitmap: async () => ({ width: 4, height: 4, close() {} }),
  })) {
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => {
      if (priorGlobals[name]) Object.defineProperty(globalThis, name, priorGlobals[name]);
      else delete globalThis[name];
    });
  }
  const scene = new Scene();
  let context = { isContextLost: () => false };
  const renderer = { getContext: () => context, domElement: { width: 128, height: 96 } };
  const sectorId = 'sector_helios_prime';
  const rows = adventureTrafficVisualReserveRows(sectorId, representativeCombatActorRecipe);
  const visuals = rows.map(({ exemplar }) => wholeShipVisualForEntity(exemplar));
  const records = new Map(await Promise.all([...new Set(visuals.map(({ file }) => file))].map(async file => {
    const { record } = await packageFixture(renderer, file.slice('wholeships/'.length, -'.glb'.length).replaceAll('_', '-'));
    return [file, record];
  })));
  const proof = [];
  const failures = [];
  const built = [];
  const claimed = [];
  const state = { mode: 'loading', world: { currentSectorId: sectorId, enterSerial: 1 }, entities: new Map(),
    run: { kind: 'adventure' }, render: { renderer, scene, worldSubmittedFrames: 0,
      compileObjectPipelines: async () => ({ skipped: false }),
      prepareAuthoredGpuResidency: async (root, options) => {
        const boundary = options.deferredFoundryColorBoundary;
        if (!boundary) return { skipped: false };
        return { skipped: false, touchDeferredFoundryColor: async isActive => {
          assert.equal(isActive(), true);
          assert.equal(root.parent, boundary);
          assert.equal(boundary.userData.authoredAssetState, 'authored');
          assert.equal(boundary.visible, false);
          proof.push(boundary);
          return { skipped: false, nativeDrawObserved: true };
        } };
      },
      touchSubjectExactTarget: async () => assert.fail('use the boundary color proof'),
    } };
  const controller = new AbortController();
  const unbind = bindAuthoredPartsRuntime(renderer, scene, () => state);
  const options = { releaseMode: true, requiredWholeShip: true, bootstrapPlan: {}, libraryScope: 'worker-adventure-stock-test',
    loadAuthoredPart: async url => {
      const file = [...records.keys()].find(path => url.endsWith(path));
      return file && records.get(file);
    } };
  await preloadAuthoredPartLibrary(renderer, options);
  const stock = createPictureFoundryStock({ renderer, scene, state, signal: controller.signal,
    build(spec) {
      const boundary = wrapShipWithAuthoredParts(spec, new Group(), options);
      built.push(boundary);
      return boundary;
    },
    onRejected: failure => failures.push(failure),
  });
  try {
    const actor = ({ exemplar, key }, index) => {
      const visualRecipe = representativeCombatActorRecipe(key);
      return { ...exemplar, id: 10 + index, occupantGeneration: 7, visualRecipe, data: { ...visualRecipe.data } };
    };
    const first = actor(rows[0], 0);
    const opening = stock.prepareAdventure(rows);
    assert.equal(stock.take(first), null);
    assert.equal(await opening, true, JSON.stringify(failures));
    assert.deepEqual(proof, built);
    assert.equal(built.length, 7);
    assert.equal(await stock.prepareAdventure(rows), true);
    assert.equal(stock.take({ ...first, data: { ...first.data, assetRef: 'different-ship' } }), null);
    for (const [index, row] of rows.entries()) {
      const spec = actor(row, index);
      const root = stock.take(spec);
      assert.equal(root, built[index], row.slotId);
      claimed.push(root);
      scene.add(root);
      assert.equal(root.userData.foundryPreparedRecipeKey, row.key);
      assert.equal(stock.take({ ...spec, id: spec.id + 100 }), null, 'one prepared hull per exact layout');
    }
    const root = claimed[0];
    root.userData.presentationOccupantGeneration = first.occupantGeneration;
    assert.equal(stock.park(root), true);
    const newLife = { ...first, occupantGeneration: first.occupantGeneration + 1 };
    assert.equal(stock.take(newLife), null, 'a submitted frame fences the retiring occupant');
    state.render.worldSubmittedFrames++;
    assert.equal(stock.take(newLife), root);
    assert.deepEqual(proof, built, 'claim and reuse do no extra color preparation');
    scene.add(root);

    renderer.domElement.width = 256;
    const superseded = stock.prepareAdventure(rows);
    renderer.domElement.width = 384;
    const resized = stock.prepareAdventure(rows);
    const sameViewport = stock.prepareAdventure(rows);
    assert.equal(stock.take(newLife), null, 'the old viewport cannot supply a stock hull');
    assert.equal(stock.park(root), false, 'park cannot carry an old viewport stamp into the new reserve');
    assert.equal(await superseded, false);
    assert.equal(await resized, true, JSON.stringify(failures));
    assert.equal(await sameViewport, true);
    assert.equal(built.length, rows.length * 2, 'one replacement layout per row for the final viewport');
    const resizedRoot = stock.take(newLife);
    assert.equal(resizedRoot, built[rows.length]);
    claimed.push(resizedRoot);
    scene.add(resizedRoot);
    resizedRoot.userData.presentationOccupantGeneration = newLife.occupantGeneration;
    assert.equal(stock.park(resizedRoot), true);
    state.render.worldSubmittedFrames++;
    assert.equal(stock.take({ ...newLife, occupantGeneration: newLife.occupantGeneration + 1 }), resizedRoot);
    scene.add(resizedRoot);

    context = { isContextLost: () => false };
    assert.equal(stock.park(resizedRoot), false, 'an old-context root cannot return to stock');
    assert.equal(stock.take(newLife), null);
    assert.equal(await stock.prepareAdventure(rows), true, JSON.stringify(failures));
    const recovered = stock.take(newLife);
    assert.equal(recovered, built[rows.length * 2]);
    assert.notEqual(recovered, resizedRoot);
    claimed.push(recovered);
    scene.add(recovered);
    controller.abort();
    assert.equal(stock.park(recovered), false);
    assert.equal(await stock.prepareAdventure(rows), false);
    assert.equal(recovered.parent, scene, 'the claimed root remains with the actor owner');
  } finally {
    controller.abort();
    for (const root of claimed) {
      root.removeFromParent();
      disposeDetachedObject(root, state);
    }
    unbind();
  }
});

test('a fresh Reaver worker boundary can request its exact Ashline Rig during live flight', () => {
  const arenaId = FOUNDRY_ARENA_ID, wave = 32, seed = 73311;
  const plan = planWave({ arenaId, wave, seed, mode: 'swarm', swarmStake: 'contender' });
  const { exemplar, key } = planFoundryVisualReserve(plan, { arenaId, seed }).rows.find(row => row.enemyId === 'reaver_pirate');
  const actor = { ...exemplar, id: 87, worldEpoch: 1, occupantGeneration: 182, birthTick: 171,
    appearanceRevision: 0, visualRecipe: representativeCombatActorRecipe(key) };
  const flight = { mode: 'flight', render: { worldSubmittedFrames: 1 } };
  const boundary = buildPictureShipBoundary(actor, { releaseMode: true, requiredWholeShip: true });
  try {
    assert.equal(wholeShipVisualForEntity(actor).file, 'wholeships/ashline_rig.glb');
    const [substrate] = boundary.children;
    assert.equal(substrate.userData.admissionEntity, actor);
    assert.equal(substrate.visible, false);
    assert.equal(mayComposeAuthoredShipLive({ fallbackRoot: new Group() }, flight), false);
    assert.equal(mayComposeAuthoredShipLive({ fallbackRoot: substrate }, flight), true);
    const before = [];
    boundary.traverse(object => { if (object.isMesh || object.isLine || object.isPoints) before.push(object); });
    assert.deepEqual(before, []);
    assert.equal(boundary.userData.authoredAssetState, 'awaiting-authored-admission');
    assert.equal(typeof boundary.userData.requestAuthoredUpgrade, 'function');
  } finally {
    disposeDetachedObject(boundary, flight);
  }
});

test('R32 keeps one exact Choir grant ready after scheduled claims while geology is blocked', { timeout: 12_000 }, async () => {
  const scene = new Scene();
  const context = { isContextLost: () => false };
  const renderer = { getContext: () => context };
  const arenaId = FOUNDRY_ARENA_ID, wave = 32, seed = 73311;
  const wavePlan = planWave({ arenaId, wave, seed, mode: 'swarm', swarmStake: 'contender' });
  const rows = planFoundryVisualReserve(wavePlan, { arenaId, seed }).rows.filter(row => row.scheduled > 0);
  const choir = rows.find(row => row.enemyId === 'choir_zealot');
  const files = new Set(rows.map(({ exemplar }) => wholeShipVisualForEntity(exemplar).file));
  const records = new Map(await Promise.all([...files].map(async file => {
    const { record } = await packageFixture(renderer, file.slice('wholeships/'.length, -'.glb'.length).replaceAll('_', '-'));
    return [file, record];
  })));
  const geology = Promise.withResolvers();
  const release = Promise.withResolvers();
  const touched = new Set(), built = [], claimed = [], rejected = [];
  const state = { mode: 'loading', world: {}, entities: new Map(), run: { kind: 'survival', arenaId, wave },
    render: { renderer, scene, worldSubmittedFrames: 0,
      compileObjectPipelines: async () => ({ skipped: false }),
      touchSubjectExactTarget: async () => assert.fail('use the boundary color proof'),
      prepareAuthoredGpuResidency: async (_root, { deferredFoundryColorBoundary: boundary }) => ({
        skipped: false,
        touchDeferredFoundryColor: async isActive => {
          assert.equal(isActive(), true);
          touched.add(boundary);
          return { skipped: false, nativeDrawObserved: true };
        },
      }),
    } };
  const controller = new AbortController();
  const unbind = bindAuthoredPartsRuntime(renderer, scene, () => state);
  const options = { releaseMode: true, requiredWholeShip: true, bootstrapPlan: {}, libraryScope: 'worker-refill-floor' };
  await preloadAuthoredPartLibrary(renderer, options);
  const stock = createPictureFoundryStock({ renderer, scene, state, signal: controller.signal,
    build(spec) {
      if (spec.type === 'asteroid') {
        const boundary = new Group();
        boundary.userData.requestAuthoredUpgrade = async () => { geology.resolve(); await release.promise; };
        return boundary;
      }
      const record = records.get(wholeShipVisualForEntity(spec)?.file);
      if (!record) return null;
      const root = wrapShipWithAuthoredParts(spec, new Group(), { ...options, loadAuthoredPart: async () => record });
      if (spec.data.lootTableId === choir.enemyId) built.push(root);
      return root;
    }, onRejected: reason => rejected.push(reason) });
  const preparation = stock.plan(wavePlan, { seed });
  try {
    assert.equal(await Promise.race([geology.promise.then(() => true), preparation.then(() => false)]), true,
      JSON.stringify(rejected));
    assert.equal(stock.openingStatus(wavePlan), 'ready', JSON.stringify(rejected));
    assert.equal(built.length, choir.scheduled + choir.openingRefillCount);
    const take = index => stock.take({ ...choir.exemplar, id: 200 + index, occupantGeneration: 500 + index });
    for (let index = 0; index < choir.scheduled; index++) claimed.push(take(index));
    state.mode = 'flight';
    for (let index = 0; index < choir.openingRefillCount; index++) claimed.push(take(choir.scheduled + index));
    assert.ok(claimed.every(root => touched.has(root)));
    assert.equal(new Set(claimed).size, built.length);
    assert.equal(take(built.length), null);
  } finally {
    controller.abort();
    release.resolve();
    await preparation;
    for (const root of claimed.filter(Boolean)) {
      root.removeFromParent();
      disposeDetachedObject(root, state);
    }
    unbind();
  }
});

test('a current fourth-stream hint prepares both exact Quiet Ghost roots without repeating a settled hint', async () => {
  const scene = new Scene();
  const context = { isContextLost: () => false };
  const renderer = { getContext: () => context };
  const { record } = await packageFixture(renderer, 'wasp-quiet-ghost');
  const arenaId = FOUNDRY_ARENA_ID, wave = 32, seed = 73311, runToken = 9;
  const wavePlan = planWave({ arenaId, wave, seed, mode: 'swarm', swarmStake: 'contender' });
  const { exemplar } = planFoundryVisualReserve(wavePlan, { arenaId, seed }).rows.find(row => row.enemyId === 'quiet_ghost');
  const state = { mode: 'flight', world: {}, entities: new Map(), run: { kind: 'survival', arenaId, wave, retireToken: runToken },
    render: { renderer, scene, worldSubmittedFrames: 3,
      compileObjectPipelines: async () => ({ skipped: false }),
      prepareAuthoredGpuResidency: async () => ({ skipped: false,
        touchDeferredFoundryColor: async isActive => ({ skipped: false, nativeDrawObserved: isActive() }) }),
      touchSubjectExactTarget: async () => assert.fail('use the exact deferred color proof'),
    } };
  const options = { releaseMode: true, requiredWholeShip: true, bootstrapPlan: {}, libraryScope: 'worker-stream-hint-test',
    loadAuthoredPart: async () => record };
  const controller = new AbortController();
  const unbind = bindAuthoredPartsRuntime(renderer, scene, () => state);
  await preloadAuthoredPartLibrary(renderer, options);
  const built = [], claimed = [], rejected = [];
  const stock = createPictureFoundryStock({ renderer, scene, state, signal: controller.signal,
    build(spec) {
      if (spec.data.lootTableId !== 'quiet_ghost') return null;
      const boundary = wrapShipWithAuthoredParts(spec, new Group(), options);
      built.push(boundary);
      return boundary;
    }, onRejected: failure => rejected.push(failure) });
  try {
    const preparation = stock.plan(wavePlan, { seed });
    const hint = { runToken, wave, coverageTick: 48, revision: 1, nextStreamIndex: 3, enemyId: 'quiet_ghost', batchLimit: 2 };
    assert.equal(stock.prepareStreamHint({ ...hint, runToken: runToken + 1 }), false);
    assert.equal(stock.prepareStreamHint({ ...hint, batchLimit: 8 }), false);
    assert.equal(stock.prepareStreamHint(hint), true);
    assert.equal(stock.prepareStreamHint({ ...hint, nextStreamIndex: 2, coverageTick: 49, revision: 2 }), false);
    await preparation;
    assert.equal(built.length, 2, JSON.stringify(rejected.filter(failure => failure.kind === 'ship' && failure.reason !== 'No authored stock publisher')));
    const actor = { ...exemplar, id: 601, occupantGeneration: 1 };
    for (let index = 0; index < 2; index++) {
      const root = stock.take({ ...actor, id: actor.id + index });
      assert.equal(root, built[index]);
      claimed.push(root);
    }
    assert.equal(stock.prepareStreamHint({ ...hint, coverageTick: 49, revision: 2 }), true);
    assert.equal(stock.take({ ...actor, id: actor.id + 2 }), null);
    assert.equal(built.length, 2);
  } finally {
    controller.abort();
    for (const root of claimed) disposeDetachedObject(root, state);
    unbind();
  }
});

test('new stream families reclaim obsolete idle depth and withdrawal fences a pending touch across Again', { timeout: 10000 }, async () => {
  const scene = new Scene();
  const context = { isContextLost: () => false };
  const renderer = { getContext: () => context };
  const [{ record: ghostRecord }, { record: anchorRecord }] = await Promise.all([
    packageFixture(renderer, 'wasp-quiet-ghost'), packageFixture(renderer, 'swarm-anchor'),
  ]);
  const arenaId = FOUNDRY_ARENA_ID, wave = 32, seed = 73311, runToken = 9;
  const wavePlan = planWave({ arenaId, wave, seed, mode: 'swarm', swarmStake: 'contender' });
  const rows = planFoundryVisualReserve(wavePlan, { arenaId, seed }).rows;
  const ghost = rows.find(row => row.enemyId === 'quiet_ghost').exemplar;
  const anchor = rows.find(row => row.enemyId === 'field_anchor_controller').exemplar;
  const state = { mode: 'flight', world: {}, entities: new Map(), run: { kind: 'survival', arenaId, wave, retireToken: runToken },
    render: { renderer, scene, worldSubmittedFrames: 3 } };
  const entered = Promise.withResolvers(), release = Promise.withResolvers();
  let holdGhostTouch = false;
  let staleTouchWasActive;
  Object.assign(state.render, {
    compileObjectPipelines: async () => ({ skipped: false }),
    prepareAuthoredGpuResidency: async (_root, { deferredFoundryColorBoundary: boundary }) => ({ skipped: false,
      touchDeferredFoundryColor: async isActive => {
        if (holdGhostTouch && boundary?.userData.fixtureEnemy === 'quiet_ghost') {
          entered.resolve();
          await release.promise;
          staleTouchWasActive = isActive();
        }
        return { skipped: false, nativeDrawObserved: isActive() };
      } }),
    touchSubjectExactTarget: async () => assert.fail('use the exact deferred color proof'),
  });
  const options = { releaseMode: true, requiredWholeShip: true, bootstrapPlan: {}, libraryScope: 'worker-stream-reclaim-test',
    loadAuthoredPart: async url => url.endsWith('/swarm_anchor.glb') ? anchorRecord : ghostRecord };
  const controller = new AbortController();
  const unbind = bindAuthoredPartsRuntime(renderer, scene, () => state);
  await preloadAuthoredPartLibrary(renderer, options);
  const rejections = [];
  const stock = createPictureFoundryStock({ renderer, scene, state, signal: controller.signal,
    build(spec) {
      const family = spec.data.lootTableId;
      if (family !== 'quiet_ghost' && family !== 'field_anchor_controller') return null;
      const boundary = wrapShipWithAuthoredParts(spec, new Group(), options);
      boundary.userData.fixtureEnemy = family;
      return boundary;
    }, onRejected: failure => rejections.push(failure) });
  const claimed = [];
  const inventory = spec => describeFoundryFlightStock(spec, renderer, scene, state);
  async function drain() {
    await new Promise(resolve => setImmediate(resolve));
    while (scene.children.some(child => child.name === 'Foundry flight reserve')) {
      await new Promise(resolve => setImmediate(resolve));
    }
  }
  try {
    const preparation = stock.plan(wavePlan, { seed });
    const hint = { runToken, wave, coverageTick: 48, revision: 1, nextStreamIndex: 3, enemyId: 'quiet_ghost', batchLimit: 7 };
    assert.equal(stock.prepareStreamHint(hint), true);
    await preparation;
    assert.equal(inventory(ghost).reusable, 7);
    for (let index = 0; index < 2; index++) {
      const root = stock.take({ ...ghost, id: 700 + index, occupantGeneration: 1 });
      assert(root);
      scene.add(root);
      claimed.push(root);
    }
    assert.equal(stock.prepareStreamHint({ ...hint, coverageTick: 288, revision: 2, nextStreamIndex: 4,
      enemyId: 'field_anchor_controller', batchLimit: 5 }), true);
    await drain();
    assert.equal(inventory(anchor).reusable, 5, JSON.stringify({ anchor: inventory(anchor), ghost: inventory(ghost),
      rejections: rejections.filter(failure => failure.reason !== 'No authored stock publisher') }));
    assert.equal(inventory(ghost).reusable, 2);
    assert.equal(inventory(ghost).claimed, 2);
    assert(claimed.every(root => root.parent === scene));

    holdGhostTouch = true;
    const third = { ...hint, coverageTick: 300, revision: 3, nextStreamIndex: 5, batchLimit: 4 };
    assert.equal(stock.prepareStreamHint(third), true);
    await entered.promise;
    const withdrawal = { ...third, revision: 4, enemyId: null, batchLimit: 0 };
    assert.equal(stock.prepareStreamHint(withdrawal), true);
    assert.equal(stock.prepareStreamHint(third), false);
    release.resolve();
    await drain();
    assert.equal(staleTouchWasActive, false);
    assert.equal(inventory(ghost).reusable, 2);
    assert.equal(inventory(ghost).claimed, 2);

    holdGhostTouch = false;
    state.run = { ...state.run, retireToken: runToken + 1 };
    state.world = {};
    const again = stock.plan(wavePlan, { seed });
    assert.equal(stock.prepareStreamHint(withdrawal), false);
    assert.equal(stock.prepareStreamHint({ ...hint, runToken: runToken + 1, batchLimit: 2 }), true);
    await again;
    assert.equal(inventory(ghost).reusable, 2,
      'exact idle stock carries across Again when its GPU and sector context are unchanged');
    assert.equal(inventory(ghost).claimed, 2,
      'carrying idle stock does not detach lives that are still claimed by their presentation owner');
    assert(claimed.every(root => root.parent === scene));
  } finally {
    release.resolve();
    controller.abort();
    for (const root of claimed) disposeDetachedObject(root, state);
    unbind();
  }
});

test('worker Foundry stock reuses exact bodies after a submitted frame without retaining geology templates', async (t) => {
  const scene = new Scene();
  const context = { isContextLost: () => false };
  const renderer = { getContext: () => context };
  const { pkg, record } = await packageFixture(renderer, 'rock-silicate-boulder');
  const retain = t.mock.method(pkg, 'retain');
  const arenaId = FOUNDRY_ARENA_ID;
  const run = { kind: 'survival', arenaId };
  const state = { mode: 'flight', entities: new Map(), world: {}, run, render: { renderer, scene, worldSubmittedFrames: 3 } };
  const published = [];
  const rejected = [];
  const built = [];
  Object.assign(state.render, {
    compileObjectPipelines: async root => {
      root.userData.sfAdmittedOnce = true;
      return { skipped: false };
    },
    prepareAuthoredGpuResidency: async () => ({ skipped: false }),
    touchSubjectExactTarget: async root => {
      if (root.parent?.userData.authoredAssetState === 'authored') {
        assert.equal(root.parent.parent.parent, scene);
        published.push(root.parent);
      }
      return { skipped: false };
    },
  });
  const unbind = bindAuthoredPartsRuntime(renderer, scene, () => state);
  const controller = new AbortController();
  const row = planFoundryGeologyReserve().find(row => row.exemplar.data.placeId === 'place_rock_silicate_boulder');
  const stock = createPictureFoundryStock({ renderer, scene, state, signal: controller.signal,
    build(spec) {
      if (spec.data.placeId !== row.exemplar.data.placeId) return null;
      const boundary = buildAuthoredPlaceProp(spec, { releaseMode: true, loadAuthoredPart: async () => record });
      built.push(boundary);
      return boundary;
    },
    onRejected(result) { rejected.push(result); },
  });
  const claimed = [];
  try {
    const wavePlan = planWave({ arenaId, seed: 73311, wave: 1, mode: 'swarm', swarmStake: 'ironbound' });
    const birth = { ...row.exemplar, id: 71, occupantGeneration: 7 };
    const preparation = stock.plan(wavePlan, { seed: 73311 });
    assert.equal(stock.take(birth), null);
    await preparation;
    assert.equal(built.length, row.warmCount);
    assert.deepEqual(rejected.filter(item => item.key === row.key), []);
    assert.deepEqual(published, built);
    assert.ok(retain.mock.calls.every(({ arguments: [, options] }) => options?.role !== 'ready-packaged-template'));
    assert.ok(built.every(boundary => boundary.parent === null));
    const root = stock.take(birth);
    assert.equal(root, built[0]);
    claimed.push(root);
    assert.equal(root.userData.foundryPreparedRecipeKey, row.key);
    assert.equal(published.length, row.warmCount, 'claim performs no graphics work');
    scene.add(root);
    for (let index = 1; index < row.warmCount; index++) {
      const sibling = stock.take({ ...birth, id: birth.id + index });
      assert.equal(sibling, built[index]);
      claimed.push(sibling);
      scene.add(sibling);
    }
    const nextLife = { ...birth, occupantGeneration: 8 };
    root.userData.presentationOccupantGeneration = nextLife.occupantGeneration;
    assert.equal(stock.park(root), false, 'the boundary must still identify the retiring occupant');
    root.userData.presentationOccupantGeneration = birth.occupantGeneration;
    assert.equal(stock.park(root), true);
    assert.equal(root.parent, null);
    assert.equal(root.visible, false);
    assert.equal(stock.take(nextLife), null, 'the retiring frame still fences the parked body');
    state.render.worldSubmittedFrames++;
    assert.equal(stock.take(nextLife), root);
    assert.equal(root.userData.flightStockReused, true);
    assert.equal(root.userData.authoredAssetState, 'authored');
    assert.equal(root.userData.foundryPreparedRecipeKey, row.key);
    assert.equal(built.length, row.warmCount, 'the next life allocates no new body');
    assert.equal(published.length, row.warmCount, 'reuse needs no additional graphics work');
    scene.add(root);
    controller.abort();
    assert.equal(stock.park(root), false);
    assert.equal(stock.take({ ...birth, id: 72 }), null);
    assert.equal(root.parent, scene, 'stock disposal leaves the claimed root with the actor owner');
  } finally {
    controller.abort();
    for (const root of claimed) {
      root.removeFromParent();
      disposeDetachedObject(root, state);
    }
    unbind();
  }
});

test('worker gates on scheduled ships and one legal terrain entry before optional refill and fracture copies', { timeout: 10000 }, async (t) => {
  const scene = new Scene();
  const context = { isContextLost: () => false };
  const renderer = { getContext: () => context };
  const latePlace = 'place_rock_silicate_pebble';
  const geology = planFoundryGeologyReserve().filter(row => row.burstCount > 0 || row.exemplar.data.placeId === latePlace);
  const records = new Map(await Promise.all(geology.map(async ({ exemplar: { data: { placeId } } }) => {
    const { pkg, record } = await packageFixture(renderer, placeId.slice('place_'.length).replaceAll('_', '-'));
    t.mock.method(pkg, 'retain');
    return [placeId, record];
  })));
  const silicate = geology.find(row => row.exemplar.data.placeId === 'place_rock_silicate_monolith');
  const { record } = await packageFixture(renderer, 'ashline-dart');
  const arenaId = FOUNDRY_ARENA_ID;
  const mandatory = Promise.withResolvers();
  const releaseMandatory = Promise.withResolvers();
  const terrainTouch = Promise.withResolvers();
  const releaseTerrain = Promise.withResolvers();
  const terrainReprime = Promise.withResolvers();
  const releaseReprime = Promise.withResolvers();
  const optional = Promise.withResolvers();
  const releaseOptional = Promise.withResolvers();
  let shipsTouched = 0;
  let gpuWork = 0;
  const state = { mode: 'loading', world: {}, entities: new Map(), run: { kind: 'survival', arenaId }, render: {
    renderer, scene,
    compileObjectPipelines: async () => {
      gpuWork++;
      return { skipped: false };
    },
    prepareAuthoredGpuResidency: async (root, options) => {
      gpuWork++;
      const boundary = options.deferredFoundryColorBoundary;
      if (!boundary) {
        assert.equal(root.isInstancedMesh, true, 'pool siblings keep their independent residency path');
        return { skipped: false };
      }
      assert.equal(root.parent, null);
      return { skipped: false, touchDeferredFoundryColor: async (isActive) => {
        assert.equal(isActive(), true);
        assert.equal(root.parent, boundary);
        assert.equal(boundary.userData.authoredAssetState, 'authored');
        assert.equal(boundary.visible, false);
        assert.equal(root.userData.sfAdmittedOnce, undefined);
        assert.equal(boundary.userData.sfAdmittedOnce, undefined);
        gpuWork++;
        if (boundary.userData.kind === 'ship' && ++shipsTouched === 10) {
          mandatory.resolve();
          await releaseMandatory.promise;
        }
        if (boundary === lateRoots[0]) {
          terrainTouch.resolve();
          await releaseTerrain.promise;
        }
        if (boundary === iceRoots[1]) {
          terrainReprime.resolve();
          await releaseReprime.promise;
        }
        return { skipped: false, nativeDrawObserved: true };
      } };
    },
    touchSubjectExactTarget: async () => {
      assert.fail('a deferred witness must use only its bound final color touch');
    },
  } };
  const controller = new AbortController();
  const unbind = bindAuthoredPartsRuntime(renderer, scene, () => state);
  const options = { releaseMode: true, requiredWholeShip: true, bootstrapPlan: {}, libraryScope: 'worker-opening-test',
    loadAuthoredPart: async url => ({ ...record, url, assetId: 'SF_WHOLESHIP_ASHLINE_DART' }) };
  await preloadAuthoredPartLibrary(renderer, options);
  const silicateRoots = [];
  const lateRoots = [];
  const iceRoots = [];
  const claimed = [];
  const stock = createPictureFoundryStock({ renderer, scene, state, signal: controller.signal,
    build(spec) {
      if (spec.type === 'ship') return wrapShipWithAuthoredParts(spec, new Group(), options);
      const rockRecord = records.get(spec.data.placeId);
      if (rockRecord) {
        const boundary = buildAuthoredPlaceProp(spec, { releaseMode: true, loadAuthoredPart: async () => rockRecord });
        if (spec.data.placeId === silicate.exemplar.data.placeId) {
          silicateRoots.push(boundary);
        }
        if (spec.data.placeId === latePlace) lateRoots.push(boundary);
        if (spec.data.placeId === 'place_rock_ice_pebble') iceRoots.push(boundary);
        return boundary;
      }
      const boundary = new Group();
      boundary.userData.requestAuthoredUpgrade = async () => {
        optional.resolve();
        await releaseOptional.promise;
      };
      return boundary;
    },
  });
  const wavePlan = planWave({ arenaId, seed: 73311, wave: 1, mode: 'swarm', swarmStake: 'ironbound' });
  const lateRow = geology.find(row => row.exemplar.data.placeId === latePlace);
  const ice = geology.find(row => row.exemplar.data.placeId === 'place_rock_ice_pebble');
  assert.equal(lateRow.key, 1000000006);
  const lateTerrain = planSwarmTerrainStock({ arenaId, wave: 32 }).find(row => row.placeId === latePlace);
  assert.ok(lateTerrain.refillLimit > 1, 'Deep refill forecasts the recipe and extra capacity');
  const terrainStock = [{ placeId: 'place_rock_ice_pebble', refillLimit: 2 }, lateTerrain];
  const preparation = stock.plan(wavePlan, { seed: 73311, terrainStock });
  try {
    await Promise.race([mandatory.promise, preparation]);
    assert.equal(shipsTouched, 10);
    assert.equal(stock.openingStatus(wavePlan), 'pending');
    assert.equal(silicateRoots.length, 0, 'scheduled ships precede fracture stock');
    assert.equal(lateRoots.length, 0, 'scheduled ships precede terrain stock');
    releaseMandatory.resolve();
    await Promise.race([terrainTouch.promise, preparation]);
    assert.equal(stock.openingStatus(wavePlan), 'pending', 'composed geometry without an exact touch cannot open flight');
    assert.equal(lateRoots.length, 1, 'opening prepares one entry from the forecast refill row');
    const heldIce = stock.take({ ...ice.exemplar, id: 20, occupantGeneration: 1 });
    assert.equal(heldIce, iceRoots[0], 'the held roster claims an earlier recipe while the next cook is gated');
    claimed.push(heldIce);
    releaseTerrain.resolve();
    await Promise.race([terrainReprime.promise, preparation]);
    assert.equal(stock.openingStatus(wavePlan), 'pending');
    assert.equal(iceRoots.length, 2, 'one actual held claim authorizes one replacement before first draw');
    releaseReprime.resolve();
    assert.equal(await Promise.race([optional.promise.then(() => true), preparation.then(() => false)]), true);
    assert.equal(stock.openingStatus(wavePlan), 'ready');
    state.mode = 'flight';
    const lateActor = { ...lateRow.exemplar, id: 69, occupantGeneration: 70, birthTick: 91 };
    const lateRoot = stock.take(lateActor);
    assert.equal(lateRoot, lateRoots[0], 'the first legal Deep pebble claims the admitted root');
    assert.equal(lateRoot.userData.foundryPreparedRecipeKey, lateRow.key);
    assert.equal(lateRoots.length, 1, 'surplus refill entries were not part of opening');
    claimed.push(lateRoot);
    assert.equal(silicateRoots.length, 1);
    const ordinary = { ...silicate.exemplar, id: 41, occupantGeneration: 2 };
    const ordinaryRoot = stock.take(ordinary);
    assert.equal(ordinaryRoot, silicateRoots[0]);
    assert.equal(ordinaryRoot.userData.sfAdmittedOnce, true);
    claimed.push(ordinaryRoot);
    const fragmentRadius = 29;
    const siblings = Array.from({ length: 5 }, (_, index) =>
      ({ ...ordinary, id: 42 + index, occupantGeneration: 3 + index, radius: fragmentRadius,
        data: { ...ordinary.data, size: fragmentRadius, placeTargetRadius: fragmentRadius } }));
    const priorGpuWork = gpuWork;
    for (const [placeId, candidate] of records) {
      const captures = candidate.renderPackage.retain.mock.calls.filter(({ arguments: [, options] }) =>
        options?.role === 'ready-packaged-template');
      assert.equal(captures.length, placeId === 'place_rock_ice_pebble' ? 0 : 1, placeId);
    }
    const iceActor = { ...ice.exemplar, id: 100, occupantGeneration: 12 };
    const iceRoot = stock.take(iceActor);
    assert.equal(iceRoot, iceRoots[1], 'the first live ice arrival claims the exact re-prime');
    claimed.push(iceRoot);
    let hasTransparentCanopy = false;
    iceRoot.userData.hull.traverse(obj => {
      if (obj.isMesh && obj.material?.transparent && obj.material.depthWrite === false) hasTransparentCanopy = true;
    });
    assert.ok(hasTransparentCanopy, 'the direct-draw template excludes this transparent package');
    assert.equal(stock.take({ ...siblings[0], data: { ...siblings[0].data, tint: 0xff00ff } }), null,
      'a different authored appearance cannot borrow this blueprint');
    for (const actor of siblings.slice(0, 4)) {
      const root = stock.take(actor);
      assert.ok(root, `actor ${actor.id} can claim a ready exact root`);
      claimed.push(root);
      assert.equal(root.userData.flightStockTemplateCopy, true);
      assert.equal(root.userData.foundryPreparedRecipeKey, silicate.key);
      assert.equal(root.userData.placeTargetRadius, fragmentRadius);
    }
    assert.equal(new Set(claimed).size, 8);
    assert.equal(stock.take(siblings[4]), null, 'the fifth copy exceeds the simultaneous burst budget');
    const retired = claimed.pop();
    assert.equal(stock.park(retired), false, 'copies retire through normal lease disposal');
    assert.equal(stock.take(siblings[4]), null, 'a still-live copy keeps its budget');
    disposeDetachedObject(retired, state);
    const replacement = stock.take(siblings[4]);
    assert.ok(replacement?.userData.flightStockTemplateCopy);
    claimed.push(replacement);
    assert.equal(gpuWork, priorGpuWork, 'requesting a copy performs no GPU preparation');
    releaseOptional.resolve();
    await preparation;
    assert.equal(silicateRoots.length, 1, 'a ready blueprint replaces silicate burst stock');
    for (let index = 0; index < 3; index++) {
      const iceSibling = stock.take({ ...iceActor, id: 101 + index, occupantGeneration: 13 + index });
      assert.ok(iceSibling, 'an incompatible blueprint keeps the authored ice reserve');
      assert.equal(iceSibling.userData.flightStockTemplateCopy, undefined);
      claimed.push(iceSibling);
    }

    const residency = getAssetResidency(renderer);
    const silicatePackage = records.get(silicate.exemplar.data.placeId).renderPackage;
    const templates = () => silicatePackage.retain.mock.calls
      .filter(({ arguments: [, options] }) => options?.role === 'ready-packaged-template')
      .map(({ arguments: [owner] }) => owner);
    const [stale] = templates();
    let mesh;
    stale.traverse(node => { if (node.isMesh && !mesh) mesh = node; });
    assert.ok(mesh);
    assert.ok(residency.visibilityKeysForOwners([replacement]).length > 0);
    mesh.material.needsUpdate = true;
    assert.equal(hasReadyFoundryFlightGeologyTemplate(renderer, scene, state, silicate.key), false);
    assert.equal(hasReadyFoundryFlightGeologyTemplate(renderer, scene, state, silicate.key), false);
    assert.equal(residency.isOwnerReleased(stale), true);
    assert.equal(residency.isOwnerReleased(replacement), false);
    assert.ok(residency.visibilityKeysForOwners([replacement]).length > 0);
    assert.equal(silicatePackage.evicted, false);

    await stock.plan(wavePlan, { seed: 73311, terrainStock,
      carriedGeology: new Map([[silicate.key, 1]]), residentCandidates: [ordinary] });
    const [, refreshed] = templates();
    assert.ok(refreshed);
    assert.notEqual(refreshed, stale);
    assert.equal(residency.isOwnerReleased(refreshed), false);
    assert.equal(hasReadyFoundryFlightGeologyTemplate(renderer, scene, state, silicate.key), true);
  } finally {
    controller.abort();
    releaseMandatory.resolve();
    releaseTerrain.resolve();
    releaseReprime.resolve();
    releaseOptional.resolve();
    await preparation;
    for (const root of claimed) disposeDetachedObject(root, state);
    unbind();
  }
});

test('claimed terrain roots keep their physical refill slots across a resident replan', async () => {
  const scene = new Scene();
  const context = { isContextLost: () => false };
  const renderer = { getContext: () => context };
  const { record } = await packageFixture(renderer, 'rock-ice-pebble');
  const arenaId = FOUNDRY_ARENA_ID;
  const state = { mode: 'flight', world: {}, entities: new Map(), run: { kind: 'survival', arenaId }, render: {
    renderer, scene, worldSubmittedFrames: 3,
    compileObjectPipelines: async root => {
      root.userData.sfAdmittedOnce = true;
      return { skipped: false };
    },
    prepareAuthoredGpuResidency: async () => ({ skipped: false }),
    touchSubjectExactTarget: async () => ({ skipped: false }),
  } };
  const controller = new AbortController();
  const unbind = bindAuthoredPartsRuntime(renderer, scene, () => state);
  const row = planFoundryGeologyReserve().find(row => row.exemplar.data.placeId === 'place_rock_ice_pebble');
  const terrainStock = [{ placeId: row.exemplar.data.placeId, refillLimit: SWARM_DEBRIS_MAX }];
  const built = [];
  const claimed = [];
  const rejections = [];
  let rejectedExtra = false;
  const stock = createPictureFoundryStock({ renderer, scene, state, signal: controller.signal,
    build(spec) {
      if (spec.data.placeId !== row.exemplar.data.placeId) return null;
      const boundary = buildAuthoredPlaceProp(spec, { releaseMode: true, loadAuthoredPart: async () => record });
      if (built.length === row.warmCount && !rejectedExtra) {
        rejectedExtra = true;
        boundary.userData.requestAuthoredUpgrade = async () => ({ status: 'test-refused' });
      } else {
        built.push(boundary);
      }
      return boundary;
    },
    onRejected(result) { rejections.push(result); },
  });
  const seed = 73311;
  const wavePlan = wave => planWave({ arenaId, seed, wave, mode: 'swarm', swarmStake: 'ironbound' });
  const actor = index => ({ ...row.exemplar, id: index + 100, occupantGeneration: index + 1 });
  try {
    const firstWave = wavePlan(1);
    await stock.plan(firstWave, { seed, terrainStock });
    const physicalLimit = row.warmCount + SWARM_DEBRIS_MAX;
    assert.equal(built.length, physicalLimit, 'a rejected extra can retry without losing its budget');
    assert.equal(rejections.filter(result => result.key === row.key).length, 1);
    assert.ok(rejections.filter(result => result.key !== row.key).every((result, _, rows) =>
      rows.filter(other => other.key === result.key).length <= 2), 'optional retries are bounded per recipe');
    for (let index = 0; index < row.warmCount + 2; index++) {
      const life = actor(index);
      const root = stock.take(life);
      assert.equal(root, built[index]);
      claimed.push(root);
      scene.add(root);
      root.userData.presentationOccupantGeneration = life.occupantGeneration;
    }
    const parkedExtra = claimed.pop();
    assert.equal(stock.park(parkedExtra), true);
    const carriedGeology = new Map([[row.key, claimed.length]]);
    await stock.plan(firstWave, { seed, terrainStock, carriedGeology, residentCandidates: [actor(80)] });
    assert.equal(built.length, physicalLimit, 'claimed and parked extras still count during a resident replan');
    const extra = claimed.pop();
    extra.removeFromParent();
    disposeDetachedObject(extra, state);
    carriedGeology.set(row.key, claimed.length);
    await stock.plan(wavePlan(2), { seed, terrainStock, carriedGeology });
    assert.equal(built.length, physicalLimit + 1, 'disposing an extra returns exactly one slot');
  } finally {
    controller.abort();
    for (const root of claimed) {
      root.removeFromParent();
      disposeDetachedObject(root, state);
    }
    unbind();
  }
});

test('worker reports mandatory opening stock refusal separately from pending', async () => {
  const scene = new Scene();
  const context = { isContextLost: () => false };
  const renderer = { getContext: () => context };
  const arenaId = FOUNDRY_ARENA_ID;
  const state = { mode: 'loading', world: {}, run: { kind: 'survival', arenaId }, render: {} };
  const controller = new AbortController();
  const rejected = [];
  const stock = createPictureFoundryStock({ renderer, scene, state, signal: controller.signal,
    build: () => null, onRejected: result => rejected.push(result) });
  const wavePlan = planWave({ arenaId, seed: 73311, wave: 1, mode: 'swarm', swarmStake: 'ironbound' });
  try {
    const preparation = stock.plan(wavePlan, { seed: 73311 });
    assert.equal(stock.openingStatus(wavePlan), 'pending');
    await preparation;
    assert.equal(stock.openingStatus(wavePlan), 'failed');
    assert.equal(rejected.filter(result => result.mandatory && result.kind === 'ship').length, 1);
    assert.equal(rejected.filter(result => result.mandatory && result.kind === 'asteroid').length, 0);

    const deepPlan = { ...planWave({ arenaId, seed: 73311, wave: 32, mode: 'swarm', swarmStake: 'ironbound' }),
      schedule: [] };
    const terrain = planSwarmTerrainStock({ arenaId, wave: 32 }).find(row => row.placeId === 'place_rock_silicate_pebble');
    const terrainPreparation = stock.plan(deepPlan, { seed: 73311, terrainStock: [terrain] });
    assert.equal(stock.openingStatus(deepPlan), 'pending');
    const prior = rejected.length;
    await terrainPreparation;
    assert.equal(stock.openingStatus(deepPlan), 'failed');
    assert.deepEqual(rejected.slice(prior).map(({ mandatory, kind, key }) => ({ mandatory, kind, key })),
      [{ mandatory: true, kind: 'asteroid', key: 1000000006 }]);
  } finally {
    controller.abort();
  }
});
