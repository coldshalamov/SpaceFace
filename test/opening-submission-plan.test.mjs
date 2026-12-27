import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { freezeStaticChildMatrices } from '../src/render/staticChildMatrices.js';
import { joinStandInBatch, syncStandInBatches } from '../src/render/standInBatch.js';
import { buildScenePlan, stampOpeningReceipt } from '../src/render/openingScenePlan.js';
import { getLoadSession } from '../src/core/loadSession.js';
import test from 'node:test';
import * as THREE from 'three';

import {
  OPENING_SUBMISSION_PLAN_SCHEMA,
  FIRST_PLAYABLE_PIPELINE_SET_SCHEMA,
  collectOpeningSubmissionLeaves,
  combineOpeningProducerCensuses,
  contentHashForProducerManifest,
  createOpeningProducerCensus,
  createFirstPlayablePipelineSet,
  createOpeningSubmissionPlan,
  createOpeningSubmissionReceipt,
  openingPlanIsCurrent,
  readOpeningSubmissionRepeatWork,
  resetOpeningSubmissionRepeatWork,
  openingProgramSubjectKey,
  stampOpeningSubmissionPackage,
  validateOpeningSubmissionReceipt,
} from '../src/render/openingSubmissionPlan.js';
import { collectOpeningEntityRootCandidates } from '../src/render/runtime/openingAdmissionPlanning.js';
import { ensureOpeningGeneratedScenarioPropPackage } from '../src/render/precompile.js';
import { build47aScenarioProp } from '../src/render/scenarioProps47a.js';
import { openingResourceRosterFor } from '../src/render/openingAdmission.js';
import { createOpeningGpuPreparation } from '../src/render/openingGpuResources.js';
import { createOpeningLoadingAdmission } from '../src/render/pipelineReadiness.js';
import { bindOpeningEnvironment, collectPotentialShadowCastSubjectsSteps } from '../src/render/residencyManager.js';

const CONTENT_HASH = 'a'.repeat(64);

function productionMetadata(root, hash = CONTENT_HASH) {
  root.userData.flightRenderPackage = {
    schema: 'spaceface.flightRenderPackage.v1',
    assetId: 'test-opening-package',
    contentHash: hash,
    contentHashVerified: true,
  };
  return root;
}

function planOptions(root, key = 'opening', overrides = {}) {
  const census = createOpeningProducerCensus(root, {
    includeOffscreen: true,
    route: {
      shadow: overrides.shadows === true,
      target: overrides.route === 'bloom' || overrides.route === 'graph'
        ? 'hdr-scene-target' : 'screen',
    },
    textures: overrides.textures || [],
  });
  const combined = combineOpeningProducerCensuses([census]);
  return {
    ...overrides,
    candidates: [{ root, role: 'player' }],
    globalProgramKeys: combined.globalProgramKeys,
    openingProgramKeys: combined.openingProgramKeys,
    requiredContentHashes: combined.requiredContentHashes,
    producerCensus: combined,
    producerResourceIdentitySets: combined.resourceIdentitySets,
    // Keep the argument exercised in the test helper without treating a synthetic key as a
    // driver cache identity; producer census keys are the admission subjects.
    _testKey: key,
  };
}

function mesh(name, material = new THREE.MeshBasicMaterial()) {
  const value = new THREE.Mesh(new THREE.BoxGeometry(), material);
  value.name = name;
  return value;
}

function drain(steps) {
  let step;
  do { step = steps.next(); } while (!step.done);
  return step.value;
}

test('the opening cook, accepted cast, pools, shadow and first submit share each attached owner', () => {
  const scene = new THREE.Scene();
  const station = productionMetadata(new THREE.Group());
  const actor = productionMetadata(new THREE.Group());
  const gun = mesh('mounted gun', new THREE.MeshStandardMaterial());
  const hull = mesh('hull');
  const wing = mesh('shadow wing');
  const pin = mesh('off-camera pin');
  wing.castShadow = pin.castShadow = true;
  pin.customDepthMaterial = new THREE.MeshDepthMaterial({ map: new THREE.Texture() });
  actor.add(hull, gun, wing);
  station.add(pin);
  const pool = mesh('sf-tether-core');
  pool.geometry.setDrawRange(0, 0);
  pool.visible = false;
  station.add(pool);
  scene.add(actor, station);
  const detached = mesh('detached stock');
  const pilot = { id: 1, type: 'ship', alive: true, occupantGeneration: 3 };
  const place = { id: 2, type: 'station', alive: true };
  const state = { render: {}, run: { kind: 'adventure' }, entities: new Map([[2, place]]) };
  const meshes = new Map([[1, actor], [2, station]]);
  const owner = { _meshes: meshes, _renderGraph: { sceneTarget: {} } };
  const admission = createOpeningLoadingAdmission({ entities: [place], isRequired: () => true });
  admission.bindFirstFlightActors([pilot], () => pilot);
  const camera = { frustum: { intersectsObject: leaf => leaf !== pin && leaf !== wing } };
  const shadowCamera = { frustum: { intersectsObject: leaf => leaf.castShadow } };
  const renderer = {
    info: { programs: [{ cacheKey: 'linked' }] },
    properties: { get: () => ({ currentProgram: { cacheKey: 'linked' } }) },
  };
  resetOpeningSubmissionRepeatWork();
  const roster = openingResourceRosterFor(owner, state, scene);
  const cook = drain(roster.refreshSteps([actor, station, detached, pool]));
  const draws = cook.select([scene, station, detached, pool]);
  assert.equal(draws.length, 6);
  assert.ok(draws.includes(detached) && !cook.drawables.includes(detached));
  const env = new THREE.Texture();
  assert.equal(draws.reduce((n, draw) => n + bindOpeningEnvironment(draw, env), 0), 1);
  const planForFrame = () => {
    const frame = drain(roster.refreshSteps());
    const candidates = collectOpeningEntityRootCandidates(meshes, state.entities,
      { scene, camera, shadowCamera, frame, admission });
    return createOpeningSubmissionPlan({ candidates, scene, camera, shadowCamera, frame,
      pooledResourceSubjects: frame.select(frame.effects), route: 'graph', shadows: true });
  };
  const plan = planForFrame();
  assert.equal(plan.complete, true);
  assert.deepEqual(plan.roots.map(root => root.role), ['opening-entity-root', 'firstFrameShadowCaster']);
  assert.deepEqual(plan.drawLeaves.map(draw => draw.name), ['hull', 'mounted gun', 'shadow wing', 'off-camera pin']);
  assert.ok(plan.pooledResourceSubjects.includes(pool));
  assert.ok(plan.textureRefs.includes(pin.customDepthMaterial.map) && plan.textureRefs.includes(env));
  const casting = drain(collectPotentialShadowCastSubjectsSteps(plan.compileSubjects, null, 512, true));
  assert.ok(casting.includes(pin) && casting.includes(wing));
  const receipt = createOpeningSubmissionReceipt(renderer, plan);
  assert.equal(validateOpeningSubmissionReceipt(receipt, renderer).ok, true);
  assert.equal(readOpeningSubmissionRepeatWork().leafWalks, 3, 'two owners plus detached stock');
  // Same IDs and linked program. The old mount no longer owns the required draw.
  const replacement = gun.clone();
  actor.remove(gun);
  actor.add(replacement);
  assert.equal(validateOpeningSubmissionReceipt(receipt, renderer).reason, 'stale-opening-attachment');
  const fresh = planForFrame();
  assert.ok(fresh.compileSubjects.includes(replacement) && !fresh.compileSubjects.includes(gun));
  assert.equal(validateOpeningSubmissionReceipt(createOpeningSubmissionReceipt(renderer, fresh), renderer).ok, true);
  assert.equal(readOpeningSubmissionRepeatWork().leafWalks, 4, 'the place and its effect stayed indexed');
  pin.customDepthMaterial = pin.customDepthMaterial.clone();
  assert.equal(openingPlanIsCurrent(fresh), false, 'depth binding changed in place');
  const refitted = planForFrame();
  assert.equal(openingPlanIsCurrent(refitted), true);
  assert.equal(readOpeningSubmissionRepeatWork().leafWalks, 4, 'a material change needs no graph walk');
  roster.invalidate();
  assert.equal(openingPlanIsCurrent(refitted), false);
  assert.equal(openingPlanIsCurrent(planForFrame()), true);
  assert.equal(readOpeningSubmissionRepeatWork().leafWalks, 6, 'explicit invalidation rebuilds both live roots');
});

test('opening submission plan freezes production boundary metadata and real leaf references', () => {
  const root = new THREE.Group();
  root.name = 'KestrelRoot';
  root.userData.assetId = 'GLTFKIT_KESTREL';
  productionMetadata(root);
  const leaf = mesh('KestrelHull');
  root.add(leaf);

  const plan = createOpeningSubmissionPlan({
    ...planOptions(root),
    candidates: [{
      root,
      role: 'player',
      startupRole: 'player-flight-package',
      reason: 'player-control-and-first-picture-identity',
    }],
  });

  assert.equal(plan.schema, OPENING_SUBMISSION_PLAN_SCHEMA);
  assert.equal(plan.complete, true);
  assert.equal(plan.roots[0].productionBoundary.packageIdentity, CONTENT_HASH);
  assert.equal(plan.drawLeaves[0].name, 'KestrelHull');
  assert.equal(plan.compileSubjects[0], leaf);
  assert.ok(Object.isFrozen(plan));
  assert.ok(Object.isFrozen(plan.roots));
  assert.ok(Object.isFrozen(plan.roots[0]));
  assert.equal(Object.isFrozen(leaf), false, 'live scene ownership must never be frozen by metadata admission');
  assert.throws(() => plan.roots.push({}), TypeError);
});

test('producer package hashes and censuses are sourced from real leaves, not counts', () => {
  assert.equal(
    contentHashForProducerManifest('abc'),
    '6cc43f858fbb763301637b5af970e2a46b46f461f27e5a0f41e009c59b827b25',
  );
  const root = new THREE.Group();
  const material = new THREE.MeshBasicMaterial({ color: 0x334455 });
  const leaf = mesh('producer-leaf', material);
  root.add(leaf);
  stampOpeningSubmissionPackage(root, {
    producer: 'test-producer',
    recipe: { seed: 7, tier: 'mid' },
  }, { assetId: 'test-producer-root' });
  const census = createOpeningProducerCensus(root, { includeOffscreen: true });
  assert.equal(census.contentHashVerified, true);
  assert.match(census.contentHash, /^[a-f0-9]{64}$/);
  assert.deepEqual(census.geometryBufferIds, [`uuid:${leaf.geometry.uuid}`]);
  assert.equal(census.blockingTextureIds.length, 0);
  assert.equal(census.programKeys.length, 1);
  assert.ok(census.programKeys[0].key.length > 0);
  const combined = combineOpeningProducerCensuses([census]);
  assert.equal(combined.contentHashesVerified, true);
  assert.deepEqual(combined.resourceIdentitySets.geometryBufferIds, [`uuid:${leaf.geometry.uuid}`]);
  assert.equal(combined.globalProgramKeys[0].contentHash, census.contentHash);
  const plan = createOpeningSubmissionPlan({
    candidates: [{ root, role: 'player', includeOffscreen: true }],
    globalProgramKeys: combined.globalProgramKeys,
    openingProgramKeys: combined.openingProgramKeys,
    requiredContentHashes: combined.requiredContentHashes,
    producerCensus: combined,
    producerResourceIdentitySets: combined.resourceIdentitySets,
  });
  assert.equal(plan.complete, true);
  assert.equal(plan.resourceIdentityCensusMatches, true);
});

test('opening submission plan filters hidden and empty pooled leaves', () => {
  const root = new THREE.Group();
  productionMetadata(root);
  const visible = mesh('visible');
  const hidden = mesh('hidden');
  hidden.visible = false;
  const emptyPool = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 4);
  emptyPool.name = 'empty-pool';
  emptyPool.count = 0;
  const emptyPoints = new THREE.Points(
    new THREE.BufferGeometry(),
    new THREE.PointsMaterial(),
  );
  emptyPoints.name = 'empty-points';
  emptyPoints.geometry.setDrawRange(0, 0);
  root.add(visible, hidden, emptyPool, emptyPoints);

  const leaves = collectOpeningSubmissionLeaves(root);
  assert.deepEqual(leaves, [visible]);
  const plan = createOpeningSubmissionPlan({
    ...planOptions(root),
    candidates: [{ root, role: 'firstFrameBackground' }],
  });
  assert.deepEqual(plan.drawLeaves.map((entry) => entry.name), ['visible']);
  assert.equal(plan.complete, true);
});

test('opening admission includes visible ordinary entity roots but defers hidden, offscreen, and unmounted roots', () => {
  const scene = new THREE.Scene();
  const makeRoot = (name, options = {}) => {
    const root = new THREE.Group();
    root.name = name;
    root.visible = options.visible !== false;
    const leaf = mesh(`${name}-leaf`);
    root.add(leaf);
    if (options.layer != null) leaf.layers.set(options.layer);
    if (options.mounted !== false) scene.add(root);
    return { root, leaf };
  };
  const visible = makeRoot('ordinary-visible');
  const hidden = makeRoot('ordinary-hidden', { visible: false });
  const offscreen = makeRoot('ordinary-offscreen');
  const deferred = makeRoot('ordinary-deferred', { mounted: false });
  productionMetadata(visible.root, CONTENT_HASH);
  const entities = new Map([
    ['player', { id: 'player', alive: true, type: 'ship' }],
    ['visible', { id: 'visible', alive: true, type: 'ship' }],
    ['hidden', { id: 'hidden', alive: true, type: 'ship' }],
    ['offscreen', { id: 'offscreen', alive: true, type: 'ship' }],
    ['deferred', { id: 'deferred', alive: true, type: 'ship' }],
  ]);
  const meshes = new Map([
    ['player', makeRoot('player').root],
    ['visible', visible.root],
    ['hidden', hidden.root],
    ['offscreen', offscreen.root],
    ['deferred', deferred.root],
  ]);
  const camera = {
    frustum: {
      intersectsObject(object) { return object !== offscreen.leaf; },
    },
    layers: { test(objectLayers) { return objectLayers && objectLayers.mask === 1; } },
  };
  visible.root.visible = false;
  assert.deepEqual(
    collectOpeningEntityRootCandidates(meshes, entities, {
      playerId: 'player',
      scene,
      camera,
    }),
    [],
    'a root hidden during loading stays deferred before the final picture boundary',
  );
  visible.root.visible = true;
  const candidates = collectOpeningEntityRootCandidates(meshes, entities, {
    playerId: 'player',
    scene,
    camera,
  });
  assert.deepEqual(candidates.map((candidate) => candidate.root.name), ['ordinary-visible']);
  assert.equal(candidates[0].role, 'opening-entity-root');

  const census = createOpeningProducerCensus(visible.root, { camera, includeOffscreen: true });
  const combined = combineOpeningProducerCensuses([census]);
  const plan = createOpeningSubmissionPlan({
    candidates,
    camera,
    globalProgramKeys: combined.globalProgramKeys,
    openingProgramKeys: combined.openingProgramKeys,
    requiredContentHashes: combined.requiredContentHashes,
    producerCensus: combined,
    producerResourceIdentitySets: combined.resourceIdentitySets,
  });
  assert.equal(plan.complete, true);
  assert.deepEqual(plan.roots.map((root) => root.name), ['ordinary-visible']);
  assert.deepEqual(plan.drawLeaves.map((leaf) => leaf.name), ['ordinary-visible-leaf']);
});

test('opening admission excludes entity leaves masked by the live camera layer contract', () => {
  const scene = new THREE.Scene();
  const visible = new THREE.Group();
  visible.name = 'layer-visible';
  visible.add(mesh('layer-visible-leaf'));
  const masked = new THREE.Group();
  masked.name = 'layer-masked';
  const maskedLeaf = mesh('layer-masked-leaf');
  maskedLeaf.layers.set(1);
  masked.add(maskedLeaf);
  scene.add(visible, masked);
  const entities = new Map([
    ['visible', { id: 'visible', alive: true, type: 'ship' }],
    ['masked', { id: 'masked', alive: true, type: 'ship' }],
  ]);
  const candidates = collectOpeningEntityRootCandidates(
    new Map([['visible', visible], ['masked', masked]]),
    entities,
    {
      scene,
      camera: {
        frustum: { intersectsObject: () => true },
        layers: { test(objectLayers) { return objectLayers && objectLayers.mask === 1; } },
      },
    },
  );
  assert.deepEqual(candidates.map((candidate) => candidate.root.name), ['layer-visible']);
});

test('opening admission adds off-camera roots that the first shadow pass will submit', () => {
  const scene = new THREE.Scene();
  const makeRoot = (name, { castShadow = true } = {}) => {
    const root = new THREE.Group();
    root.name = name;
    const leaf = mesh(`${name}-leaf`);
    leaf.castShadow = castShadow;
    root.add(leaf);
    scene.add(root);
    return { root, leaf };
  };
  const player = makeRoot('player');
  const cameraVisible = makeRoot('camera-visible');
  const corridorPin = makeRoot('helios-corridor-pin');
  const civilianPod = makeRoot('civilian-pod');
  const receiveOnly = makeRoot('receive-only', { castShadow: false });
  const outsideShadow = makeRoot('outside-shadow');
  const entities = new Map([
    ['player', { id: 'player', alive: true, type: 'ship' }],
    ['visible', { id: 'visible', alive: true, type: 'ship' }],
    ['pin', { id: 'pin', alive: true, type: 'fx' }],
    ['pod', { id: 'pod', alive: true, type: 'payload' }],
    ['receive', { id: 'receive', alive: true, type: 'fx' }],
    ['outside', { id: 'outside', alive: true, type: 'ship' }],
  ]);
  const meshes = new Map([
    ['player', player.root],
    ['visible', cameraVisible.root],
    ['pin', corridorPin.root],
    ['pod', civilianPod.root],
    ['receive', receiveOnly.root],
    ['outside', outsideShadow.root],
  ]);
  const mainCamera = {
    frustum: { intersectsObject: (object) => object === cameraVisible.leaf },
    layers: { test: () => true },
  };
  const shadowCamera = {
    frustum: {
      intersectsObject: (object) => object === corridorPin.leaf || object === civilianPod.leaf,
    },
    layers: { test: () => true },
  };
  const mainCandidates = collectOpeningEntityRootCandidates(meshes, entities, {
    playerId: 'player', scene, camera: mainCamera,
  });
  assert.deepEqual(mainCandidates.map((candidate) => candidate.root.name), ['camera-visible']);

  const frame = { visible: (root, camera) => {
    const leaves = [];
    if (camera?.frustum?.intersectsObject) {
      root.traverseVisible((object) => {
        if (object.isMesh && camera.frustum.intersectsObject(object)) leaves.push(object);
      });
    }
    return leaves;
  } };
  const shadowCandidates = collectOpeningEntityRootCandidates(meshes, entities, {
    playerId: 'player', scene, camera: mainCamera, frame, shadowCamera,
  }).filter((candidate) => candidate.role === 'firstFrameShadowCaster');
  assert.deepEqual(
    shadowCandidates.map((candidate) => candidate.root.name),
    ['helios-corridor-pin', 'civilian-pod'],
  );
  assert.ok(shadowCandidates.every((candidate) => (
    candidate.role === 'firstFrameShadowCaster'
      && candidate.includeOffscreen === true
      && candidate.reason === 'first-shadow-pass-caster-outside-main-camera'
  )));
});

test('the generated 47-A pod enters the shadow cohort with a verified producer recipe', () => {
  const pod = build47aScenarioProp({
    id: 'civilian-pod',
    type: 'payload',
    radius: 8,
    data: { assetRef: 'asset.slice.civilian_pod' },
  });
  const packageInfo = ensureOpeningGeneratedScenarioPropPackage(pod);
  assert.equal(packageInfo?.contentHashVerified, true);
  assert.match(packageInfo?.contentHash || '', /^[a-f0-9]{64}$/);
  assert.equal(packageInfo?.producer, 'scenario-47a-generated-prop');

  const census = createOpeningProducerCensus(pod, {
    includeOffscreen: true,
    route: { shadow: true, target: 'screen' },
  });
  const combined = combineOpeningProducerCensuses([census]);
  const plan = createOpeningSubmissionPlan({
    candidates: [{
      root: pod,
      role: 'firstFrameShadowCaster',
      startupRole: 'first-shadow-pass-caster',
      blocking: true,
      reason: 'first-shadow-pass-caster-outside-main-camera',
      includeOffscreen: true,
    }],
    shadows: true,
    globalProgramKeys: combined.globalProgramKeys,
    openingProgramKeys: combined.openingProgramKeys,
    requiredContentHashes: combined.requiredContentHashes,
    producerCensus: combined,
    producerResourceIdentitySets: combined.resourceIdentitySets,
  });
  assert.equal(plan.complete, true);
  assert.equal(plan.roots[0].productionBoundary.contentHashVerified, true);
  assert.equal(plan.drawLeaves.length, 6);
  assert.equal(plan.geometryBuffers.length, 6);
});

test('opening submission plan admits only camera-contributing production leaves', () => {
  const root = new THREE.Group();
  const near = mesh('near');
  const far = mesh('far');
  root.add(near, far);
  const camera = {
    frustum: {
      intersectsObject(object) { return object.name === 'near'; },
    },
  };
  assert.deepEqual(collectOpeningSubmissionLeaves(root, { camera }), [near]);
});

test('opening program subject keys keep family shaders distinct when maps differ', () => {
  const family = () => 'spaceface-common-rock-pbr';
  const mapA = new THREE.Texture();
  mapA.name = 'albedo-a';
  const mapB = new THREE.Texture();
  mapB.name = 'albedo-b';
  const a = new THREE.MeshStandardMaterial({ map: mapA });
  const b = new THREE.MeshStandardMaterial({ map: mapB });
  a.customProgramCacheKey = family;
  b.customProgramCacheKey = family;
  assert.notEqual(openingProgramSubjectKey(a), openingProgramSubjectKey(b));
});

test('first playable pipeline set is content-hash bound and defers global misses', () => {
  const set = createFirstPlayablePipelineSet({
    contentHash: CONTENT_HASH,
    contentHashVerified: true,
    globalProgramKeys: [
      { key: 'shared', contentHash: CONTENT_HASH },
      { key: 'late-global', contentHash: CONTENT_HASH },
      { key: 'stale', contentHash: 'old-package' },
    ],
    openingProgramKeys: [
      { key: 'shared', contentHash: CONTENT_HASH },
      { key: 'opening-only', contentHash: CONTENT_HASH },
    ],
  });
  assert.equal(set.schema, FIRST_PLAYABLE_PIPELINE_SET_SCHEMA);
  assert.equal(set.complete, true);
  assert.deepEqual(set.admittedProgramKeys.map((entry) => entry.key), ['shared']);
  assert.deepEqual(set.deferredGlobalProgramKeys.map((entry) => entry.key), ['late-global']);
  assert.ok(Object.isFrozen(set));
  assert.ok(Object.isFrozen(set.admittedProgramKeys));
});

test('opening submission plan remains incomplete when a blocking production root has no draw leaf', () => {
  const plan = createOpeningSubmissionPlan({
    candidates: [{ root: new THREE.Group(), role: 'player', blocking: true }],
  });
  assert.equal(plan.complete, false);
  assert.equal(plan.blockingReasons[0].reason, 'no-currently-instantiated-first-picture-draw-leaf');
});

test('a retired pool stops blocking the picture but an absent player cannot be replaced by the sky', () => {
  const scene = new THREE.Scene();
  const player = productionMetadata(mesh('pilot'));
  const sky = productionMetadata(mesh('sky'));
  const marks = productionMetadata(mesh('marks'));
  const sparks = productionMetadata(mesh('sparks'));
  scene.add(player, sky, marks, sparks);
  const candidates = [
    { root: player, role: 'player' }, { root: sky, role: 'firstFrameBackground' },
    { root: marks, role: 'firstFrameDerivedPool' }, { root: sparks, role: 'vfx' },
  ];
  const producerCensus = combineOpeningProducerCensuses(candidates.map(({ root }) => createOpeningProducerCensus(root)));
  const capture = () => createOpeningSubmissionPlan({
    scene, candidates, pooledResourceSubjects: [marks, sparks], producerCensus,
    globalProgramKeys: producerCensus.globalProgramKeys, openingProgramKeys: producerCensus.openingProgramKeys,
    requiredContentHashes: producerCensus.requiredContentHashes,
  });
  marks.visible = false;
  sparks.geometry.setDrawRange(0, 0);
  const plan = capture();
  assert.equal(plan.complete, true);
  assert.deepEqual(plan.compileSubjects, [player, sky]);
  assert.deepEqual(plan.pooledResourceSubjects, [marks, sparks]);
  assert.deepEqual(plan.producerCensus.resourceIdentitySets, plan.resourceIdentitySets);
  player.removeFromParent();
  assert.equal(capture().complete, false);
});

test('a missing hash is diagnostic, but the live program must still bind before reveal', () => {
  const root = new THREE.Group();
  root.add(mesh('background'));
  const plan = createOpeningSubmissionPlan({
    candidates: [{ root, role: 'firstFrameBackground' }],
    globalProgramKeys: [{ key: 'opening', contentHash: CONTENT_HASH }],
    openingProgramKeys: [{ key: 'opening', contentHash: CONTENT_HASH }],
  });
  assert.equal(plan.complete, true);
  assert.equal(plan.firstPlayablePipelineSet.complete, true);
  assert.equal(plan.firstPlayablePipelineSet.contentHashesVerified, false);
  assert.ok(plan.diagnostics.some(row => row.reason === 'missing-content-hash'));
  const leaf = root.children[0];
  assert.deepEqual(plan.firstPlayablePipelineSet.openingProgramKeys, [
    { key: openingProgramSubjectKey(leaf.material), contentHash: null },
  ]);
  const bindings = new Map();
  const renderer = { info: { programs: [], memory: {} }, properties: bindings };
  const receipt = createOpeningSubmissionReceipt(renderer, plan);
  assert.equal(validateOpeningSubmissionReceipt(receipt, renderer).ok, false);
  const currentProgram = { cacheKey: 'background' };
  renderer.info.programs.push(currentProgram);
  bindings.set(leaf.material, { currentProgram });
  assert.equal(validateOpeningSubmissionReceipt(receipt, renderer).ok, true);
});

test('one missing boundary hash does not borrow the verified sibling’s hash or skip a draw', () => {
  const verified = new THREE.Group();
  productionMetadata(verified, 'b'.repeat(64));
  verified.add(mesh('verified-background'));
  const missing = new THREE.Group();
  missing.add(mesh('missing-background', new THREE.ShaderMaterial()));
  const verifiedCensus = createOpeningProducerCensus(verified, { includeOffscreen: true });
  const combined = combineOpeningProducerCensuses([verifiedCensus, createOpeningProducerCensus(missing)]);
  const plan = createOpeningSubmissionPlan({
    candidates: [
      { root: verified, role: 'background' },
      { root: missing, role: 'parallax' },
    ],
    requiredContentHashes: combined.requiredContentHashes,
    globalProgramKeys: combined.globalProgramKeys,
    openingProgramKeys: combined.openingProgramKeys,
    producerCensus: combined,
    producerResourceIdentitySets: combined.resourceIdentitySets,
  });
  assert.equal(plan.complete, true);
  assert.equal(plan.firstPlayablePipelineSet.contentHashesVerified, false);
  assert.equal(plan.producerCensus.contentHashesVerified, false);
  assert.ok(plan.diagnostics.some((entry) => (
    entry.reason === 'missing-or-unverified-blocking-content-hash'
  )));
  assert.deepEqual(plan.compileSubjects, [verified.children[0], missing.children[0]]);
  const key = openingProgramSubjectKey(missing.children[0].material);
  assert.equal(plan.firstPlayablePipelineSet.openingProgramKeys.find(row => row.key === key).contentHash, null);
});

test('the plan rechecks a mismatched resource census and admits the current geometry', () => {
  const root = new THREE.Group();
  productionMetadata(root);
  const leaf = mesh('census-leaf');
  root.add(leaf);
  const census = createOpeningProducerCensus(root, { includeOffscreen: true });
  const combined = combineOpeningProducerCensuses([census]);
  const wrongGeometry = [`uuid:${new THREE.BoxGeometry().uuid}`];
  const plan = createOpeningSubmissionPlan({
    candidates: [{ root, role: 'player', includeOffscreen: true }],
    requiredContentHashes: combined.requiredContentHashes,
    globalProgramKeys: combined.globalProgramKeys,
    openingProgramKeys: combined.openingProgramKeys,
    producerCensus: combined,
    producerResourceIdentitySets: {
      ...combined.resourceIdentitySets,
      geometryBufferIds: wrongGeometry,
    },
  });
  assert.equal(plan.resourceIdentityCensusMatches, true);
  assert.equal(plan.complete, true);
  assert.deepEqual(plan.producerResourceIdentitySets.geometryBufferIds, [`uuid:${leaf.geometry.uuid}`]);
  assert.deepEqual(plan.residencySubjects, [leaf]);
  assert.deepEqual(plan.diagnostics, []);
});

test('producer package stamping cannot overwrite an existing producer boundary', () => {
  const root = new THREE.Group();
  const leaf = mesh('tamper-leaf');
  root.add(leaf);
  const original = stampOpeningSubmissionPackage(root, {
    producer: 'real-producer',
    recipe: { seed: 11 },
  }, { assetId: 'real-root', producer: 'real-producer' });
  const attempted = stampOpeningSubmissionPackage(root, {
    producer: 'renderer-bookkeeping',
    recipe: { seed: 99 },
  }, { assetId: 'tampered-root', producer: 'renderer-bookkeeping' });
  assert.equal(attempted, original);
  assert.equal(root.userData.openingSubmissionPackage.producer, 'real-producer');
  assert.equal(root.userData.openingSubmissionPackage.assetId, 'real-root');
});

test('opening submission receipt fails closed on an uncaptured first-draw resource', () => {
  const root = new THREE.Group();
  productionMetadata(root);
  const material = new THREE.MeshBasicMaterial({ color: 0xffffff });
  material.customProgramCacheKey = () => 'opening';
  const leaf = mesh('background', material);
  leaf.castShadow = true;
  const postMaterial = new THREE.ShaderMaterial();
  const originalGeometry = leaf.geometry;
  root.add(leaf);
  const plan = createOpeningSubmissionPlan({
    ...planOptions(root, 'opening', { route: 'bloom', shadows: true }),
    route: 'bloom',
    candidates: [{ root, role: 'firstFrameBackground' }],
    shadows: true,
  });
  const bindings = new WeakMap([
    [material, {
      programs: new Map([['opening', {}]]),
      currentProgram: { cacheKey: 'opening' },
    }],
    [postMaterial, {
      programs: new Map([['opening-post', {}]]),
      currentProgram: { cacheKey: 'opening-post' },
    }],
  ]);
  const renderer = {
    info: {
      programs: [
        { cacheKey: 'opening' },
        { cacheKey: 'opening-depth' },
        { cacheKey: 'opening-post' },
        { cacheKey: 'retired-warmup-program' },
      ],
      memory: { geometries: 5, textures: 7 },
    },
    properties: { get: (value) => bindings.get(value) || {} },
  };
  const receipt = createOpeningSubmissionReceipt(renderer, plan, {
    programMaterials: [postMaterial],
    shadowProgramKeys: ['opening-depth'],
  });
  assert.deepEqual(receipt.required.programCacheKeys, [
    'opening',
    'opening-depth',
    'opening-post',
  ]);

  const accepted = validateOpeningSubmissionReceipt(receipt, renderer);
  assert.equal(accepted.ok, true);
  assert.deepEqual(accepted.uncaptured, []);

  renderer.info.programs = [
    { cacheKey: 'opening' },
    { cacheKey: 'opening-depth' },
    { cacheKey: 'opening-post' },
  ];
  const retiredWarmup = validateOpeningSubmissionReceipt(receipt, renderer);
  assert.equal(retiredWarmup.ok, true, 'a non-plan warmup program may retire before first paint');

  renderer.info.programs = [{ cacheKey: 'opening-depth' }, { cacheKey: 'opening-post' }];
  const missingRequired = validateOpeningSubmissionReceipt(receipt, renderer);
  assert.equal(missingRequired.ok, false);
  assert.deepEqual(missingRequired.missingProgramKeys, ['opening']);

  // A finish that arrives late swaps the hull's material. The old one frees its program for good.
  const finished = new THREE.MeshStandardMaterial();
  finished.customProgramCacheKey = material.customProgramCacheKey;
  bindings.set(finished, {
    programs: new Map([['opening-finished', {}]]),
    currentProgram: { cacheKey: 'opening-finished' },
  });
  leaf.material = finished;
  renderer.info.programs = [
    { cacheKey: 'opening-finished' }, { cacheKey: 'opening-depth' }, { cacheKey: 'opening-post' },
  ];
  const replaced = validateOpeningSubmissionReceipt(receipt, renderer);
  assert.deepEqual(replaced.missingProgramKeys, [], 'a program no live material names cannot hold the first picture');
  renderer.info.programs = [{ cacheKey: 'opening-finished' }, { cacheKey: 'opening-post' }];
  assert.deepEqual(validateOpeningSubmissionReceipt(receipt, renderer).missingProgramKeys, ['opening-depth'],
    'a lost shadow program still holds it');
  leaf.material = material;

  renderer.info.programs = [
    { cacheKey: 'opening', cacheKeys: new Set(['opening', 'opening:instanced-shape']) },
    { cacheKey: 'opening-depth' },
    { cacheKey: 'opening-post' },
  ];
  const aliased = validateOpeningSubmissionReceipt(receipt, renderer);
  assert.equal(aliased.ok, true, 'a deduplicated program answers every cache-key spelling it serves');

  renderer.info.programs = [
    { cacheKey: 'opening' },
    { cacheKey: 'opening-depth' },
    { cacheKey: 'opening-post' },
    { cacheKey: 'uncaptured-key' },
  ];
  const failed = validateOpeningSubmissionReceipt(receipt, renderer);
  assert.equal(failed.ok, false);
  assert.deepEqual(failed.uncaptured, ['programs']);
  assert.deepEqual(failed.uncapturedProgramKeys, ['uncaptured-key']);

  renderer.info.programs = [
    { cacheKey: 'opening' },
    { cacheKey: 'opening-depth' },
    { cacheKey: 'opening-post' },
  ];
  leaf.geometry = new THREE.BoxGeometry();
  const geometryFailure = validateOpeningSubmissionReceipt(receipt, renderer);
  assert.equal(geometryFailure.ok, false, 'a replacement geometry must fail at unchanged count');
  assert.ok(geometryFailure.uncapturedGeometryBufferIds.length > 0);

  leaf.geometry = originalGeometry;
  leaf.material.map = new THREE.Texture();
  const textureFailure = validateOpeningSubmissionReceipt(receipt, renderer);
  assert.equal(textureFailure.ok, false, 'a replacement blocking texture must fail at unchanged count');
  assert.ok(textureFailure.uncapturedTextureIds.length > 0);

  leaf.material.map = null;
  leaf.geometry = new THREE.BoxGeometry();
  const shadowFailure = validateOpeningSubmissionReceipt(receipt, renderer);
  assert.equal(shadowFailure.ok, false, 'shadow resources have no arbitrary first-draw allowance');
  assert.ok(shadowFailure.uncapturedShadowResourceIds.length > 0);
});

test('declared pooled resources cover a 0-to-N first-draw growth but stay fail-closed', () => {
  const scene = new THREE.Scene();
  const root = new THREE.Group();
  productionMetadata(root);
  const material = new THREE.MeshBasicMaterial({ color: 0xffffff });
  material.customProgramCacheKey = () => 'opening';
  const leaf = mesh('background', material);
  root.add(leaf);
  scene.add(root);

  // A pooled batch holds a full-capacity buffer while its draw range is still empty, so the
  // contributing-leaf census cannot observe it — the same gap an empty fragment pool hits.
  const pooled = mesh('VFXBatch', new THREE.MeshBasicMaterial());
  pooled.geometry.setDrawRange(0, 0);
  const poolRoot = new THREE.Group();
  poolRoot.name = 'SF_VFX_gpu_metal_sprite_instances';
  poolRoot.add(pooled);
  scene.add(poolRoot);

  const plan = createOpeningSubmissionPlan({
    ...planOptions(root, 'opening', { route: 'bloom' }),
    route: 'bloom',
    scene,
    candidates: [{ root, role: 'firstFrameBackground' }],
    pooledResourceSubjects: [pooled],
  });
  const pooledGeometryId = `uuid:${pooled.geometry.uuid}`;
  assert.equal(plan.complete, true);
  assert.ok(plan.pooledResourceIdentitySets.geometryBufferIds.includes(pooledGeometryId));
  assert.ok(!plan.resourceIdentitySets.geometryBufferIds.includes(pooledGeometryId),
    'a pooled buffer is declared, not required — it may legitimately still be empty at first draw');

  const bindings = new WeakMap([[material, {
    programs: new Map([['opening', {}]]),
    currentProgram: { cacheKey: 'opening' },
  }]]);
  const renderer = {
    info: {
      programs: [{ cacheKey: 'opening' }],
      memory: { geometries: 4, textures: 3 },
    },
    properties: { get: (value) => bindings.get(value) || {} },
  };
  const receipt = createOpeningSubmissionReceipt(renderer, plan, {});
  assert.ok(receipt.before.geometryBufferIds.includes(pooledGeometryId));
  assert.ok(!receipt.required.geometryBufferIds.includes(pooledGeometryId));
  assert.equal(validateOpeningSubmissionReceipt(receipt, renderer).ok, true);

  // First emission grows the draw range inside the measured frame: the same buffer is now a
  // submitted leaf, and the declaration keeps the receipt captured.
  pooled.geometry.setDrawRange(0, Infinity);
  const grown = validateOpeningSubmissionReceipt(receipt, renderer);
  assert.equal(grown.ok, true, 'a declared pooled buffer may start drawing inside the first frame');
  assert.deepEqual(grown.uncaptured, []);

  // An object the pools did not already own still fails the gate.
  const surprise = mesh('late-arrival', new THREE.MeshBasicMaterial());
  scene.add(surprise);
  const failed = validateOpeningSubmissionReceipt(receipt, renderer);
  assert.equal(failed.ok, false);
  assert.deepEqual(failed.uncaptured, ['geometries']);
  assert.deepEqual(failed.uncapturedGeometryBufferIds, [`uuid:${surprise.geometry.uuid}`]);
  scene.remove(surprise);
});

test('a first-draw census explains queued admissions but stays fail-closed on rogue resources', () => {
  const scene = new THREE.Scene();
  const root = new THREE.Group();
  productionMetadata(root);
  const material = new THREE.MeshBasicMaterial({ color: 0xffffff });
  material.customProgramCacheKey = () => 'opening';
  const leaf = mesh('background', material);
  root.add(leaf);
  scene.add(root);
  const plan = createOpeningSubmissionPlan({
    ...planOptions(root, 'opening', { route: 'bloom' }),
    route: 'bloom',
    scene,
    candidates: [{ root, role: 'firstFrameBackground' }],
  });
  const bindings = new WeakMap([[material, {
    programs: new Map([['opening', {}]]),
    currentProgram: { cacheKey: 'opening' },
  }]]);
  const renderer = {
    info: {
      programs: [{ cacheKey: 'opening' }],
      memory: { geometries: 1, textures: 0 },
    },
    properties: { get: (value) => bindings.get(value) || {} },
  };
  const receipt = createOpeningSubmissionReceipt(renderer, plan, {});
  assert.equal(validateOpeningSubmissionReceipt(receipt, renderer).ok, true);

  // Between receipt capture and the first draw the admission queue delivers a sibling: a new
  // program compiles and a new leaf submits geometry. Without a census both read uncaptured —
  // the warning D25 fired on every launch.
  const queuedMaterial = new THREE.MeshBasicMaterial({ color: 0x223344 });
  queuedMaterial.customProgramCacheKey = () => 'queued-late';
  const queued = mesh('queued-admission', queuedMaterial);
  scene.add(queued);
  bindings.set(queuedMaterial, {
    programs: new Map([['queued-late', {}]]),
    currentProgram: { cacheKey: 'queued-late' },
  });
  renderer.info.programs = [
    { cacheKey: 'opening' },
    { cacheKey: 'queued-late' },
  ];
  renderer.info.memory.geometries = 2;
  const uncensused = validateOpeningSubmissionReceipt(receipt, renderer);
  assert.equal(uncensused.ok, false);
  assert.ok(uncensused.uncaptured.includes('programs'));
  assert.ok(uncensused.uncaptured.includes('geometries'));

  // The pre-draw identity census names everything the queue settled before first paint — the
  // same resources now validate as captured work.
  const census = {
    objects: new Map([[leaf, {}], [queued, {}]]),
    programKeys: ['opening', 'queued-late'],
  };
  const explained = validateOpeningSubmissionReceipt(receipt, renderer, census);
  assert.equal(explained.ok, true);
  assert.deepEqual(explained.uncaptured, []);

  // A program no recorded path explains still fails closed.
  renderer.info.programs.push({ cacheKey: 'rogue-program' });
  const rogue = validateOpeningSubmissionReceipt(receipt, renderer, census);
  assert.equal(rogue.ok, false);
  assert.deepEqual(rogue.uncaptured, ['programs']);
  assert.deepEqual(rogue.uncapturedProgramKeys, ['rogue-program']);
});

test('opening submission receipt fails closed when an exact material has no live Three program binding', () => {
  const root = new THREE.Group();
  productionMetadata(root);
  const leaf = mesh('unprepared-opening-leaf');
  root.add(leaf);
  const plan = createOpeningSubmissionPlan(planOptions(root));
  const renderer = {
    info: { programs: [{ cacheKey: 'unrelated-warmup' }], memory: {} },
    properties: { get: () => ({}) },
  };

  const receipt = createOpeningSubmissionReceipt(renderer, plan);
  const validation = validateOpeningSubmissionReceipt(receipt, renderer);
  assert.equal(validation.ok, false);
  assert.equal(validation.reason, 'unprepared-opening-program-binding');
  assert.deepEqual(validation.missingProgramBindings, ['plan:0:material:0:unprepared-material']);
});

for (const inactive of ['unreferenced', 'hidden']) {
  test(`opening bindings ignore ${inactive} materials but recheck them when the draw activates them`, () => {
    const root = new THREE.Group();
    productionMetadata(root);
    const unprepared = new THREE.MeshBasicMaterial();
    const prepared = new THREE.MeshBasicMaterial();
    const leaf = mesh('grouped-opening-leaf', [unprepared, prepared]);
    leaf.geometry.clearGroups();
    leaf.geometry.addGroup(0, leaf.geometry.index.count, 1);
    if (inactive === 'hidden') {
      leaf.geometry.addGroup(0, leaf.geometry.index.count, 0);
      unprepared.visible = false;
    }
    root.add(leaf);
    const plan = createOpeningSubmissionPlan(planOptions(root));
    const bindings = new Map([[prepared, { programs: new Map([['prepared', {}]]) }]]);
    const renderer = {
      info: { programs: [{ cacheKey: 'prepared' }], memory: {} },
      properties: { get: material => bindings.get(material) || {} },
    };
    const receipt = createOpeningSubmissionReceipt(renderer, plan);
    assert.equal(plan.complete, true);
    assert.deepEqual(receipt.required.programBindingFailures, []);
    assert.equal(validateOpeningSubmissionReceipt(receipt, renderer).ok, true);

    // The same receipt must notice live visibility/group changes before the first submission.
    if (inactive === 'hidden') unprepared.visible = true;
    else leaf.geometry.addGroup(0, leaf.geometry.index.count, 0);
    const activated = validateOpeningSubmissionReceipt(receipt, renderer);
    assert.equal(activated.ok, false);
    assert.equal(activated.reason, 'unprepared-opening-program-binding');
    assert.deepEqual(activated.missingProgramBindings, ['plan:0:material:0:unprepared-material']);

    bindings.set(unprepared, { programs: new Map([['newly-prepared', {}]]) });
    renderer.info.programs.push({ cacheKey: 'newly-prepared' });
    assert.equal(validateOpeningSubmissionReceipt(receipt, renderer).ok, true);
  });
}

test('opening bindings keep the original index of a visible referenced sparse-array material', () => {
  const root = new THREE.Group();
  productionMetadata(root);
  const leaf = mesh('sparse-opening-leaf', [null, new THREE.MeshBasicMaterial()]);
  leaf.geometry.clearGroups();
  leaf.geometry.addGroup(0, leaf.geometry.index.count, 1);
  root.add(leaf);
  const plan = createOpeningSubmissionPlan(planOptions(root));
  const renderer = { info: { programs: [], memory: {} }, properties: { get: () => ({}) } };
  const receipt = createOpeningSubmissionReceipt(renderer, plan);
  assert.deepEqual(receipt.required.programBindingFailures, ['plan:0:material:1:unprepared-material']);
  assert.deepEqual(validateOpeningSubmissionReceipt(receipt, renderer).missingProgramBindings,
    ['plan:0:material:1:unprepared-material']);
});

test('production startup no longer invokes a hidden opening discovery render or global loading compile', async () => {
  const renderer = await readFile(new URL('../src/render/renderer.js', import.meta.url), 'utf8');
  const readiness = await readFile(new URL('../src/render/pipelineReadiness.js', import.meta.url), 'utf8');
  const [partsLibrary, spaceBackground, parallaxLayers, vfx] = await Promise.all([
    readFile(new URL('../src/render/partsLibrary.js', import.meta.url), 'utf8'),
    readFile(new URL('../src/render/spaceBackground.js', import.meta.url), 'utf8'),
    readFile(new URL('../src/render/parallaxLayers.js', import.meta.url), 'utf8'),
    readFile(new URL('../src/render/vfx.js', import.meta.url), 'utf8'),
  ]);
  const prepareStart = renderer.indexOf('state.render.prepareOpeningGpuResources =');
  const prepareEnd = renderer.indexOf('// Collision/socket/landing debug toggle', prepareStart);
  assert.ok(prepareStart >= 0 && prepareEnd > prepareStart);
  const prepare = renderer.slice(prepareStart, prepareEnd);
  assert.doesNotMatch(prepare, /_renderOpeningPostFrame\(/);
  // The renderer only wires the preparation; run its owner to see what it really does.
  assert.match(prepare, /createOpeningGpuPreparation\(this, \{/);
  const hull = productionMetadata(new THREE.Group());
  hull.add(mesh('opening-hull'));
  // No GPU subjects: residency has its own tests, and this case watches for frames and compiles.
  const plan = {
    ...createOpeningSubmissionPlan(planOptions(hull)),
    residencySubjects: [], textureRefs: [], pooledResourceSubjects: [],
  };
  const drawn = [];
  const spy = name => () => { drawn.push(name); };
  const gl = { isContextLost: () => false };
  const gpu = {
    info: { programs: [], memory: {} }, properties: { get: () => ({}) },
    getContext: () => gl, initTexture() {},
    render: spy('render'), compile: spy('compile'), compileAsync: spy('compileAsync'),
  };
  const owner = {
    _renderPostRoute: spy('_renderPostRoute'), _renderOpeningPostFrame: spy('_renderOpeningPostFrame'),
    renderFrame: spy('renderFrame'),
    _renderGraph: { prepareResources: async () => ({}), openingProgramMaterials: () => [], render: spy('graph') },
  };
  const loading = { mode: 'loading', render: {} };
  const prepareOpening = createOpeningGpuPreparation(owner, {
    state: loading, scene: new THREE.Scene(), renderer: gpu, cam: { obj: new THREE.PerspectiveCamera() },
    captureLiveSectorCookStale: () => () => false,
    buildOpeningSubmissionPlanSteps: function* buildPlan() { return plan; },
    stampProducerReceipt() {}, recordAuthoredAdmissionBlockingSlice() {},
    flightPrograms: async () => new Map(), postRoute: 'graph',
  });
  const prepared = await prepareOpening();
  assert.equal(prepared.openingSubmissionPlan, plan);
  assert.ok(getLoadSession(loading).picture.receipt, 'the preparation ran through to its receipt');
  assert.deepEqual(drawn, [], 'no hidden discovery frame and no global compile while loading');
  assert.match(readiness, /captureOpeningSubmissionPlan/);
  assert.match(renderer, /opening-submission-plan-owns-first-picture/);
  const state = { render: {} };
  const producerCensus = { requiredContentHashes: ['content'], resourceIdentitySets: {} };
  stampOpeningReceipt(state, { producerCensus });
  const picture = getLoadSession(state).picture;
  assert.equal(picture.hashes, producerCensus.requiredContentHashes);
  assert.equal(picture.resourceIdentitySets, producerCensus.resourceIdentitySets);
  assert.doesNotMatch(renderer, /stampOpeningSubmissionPackage/);
  assert.match(partsLibrary, /stampOpeningSubmissionPackage\(root/);
  assert.match(spaceBackground, /_publishOpeningSubmissionPackage/);
  assert.match(parallaxLayers, /_publishOpeningSubmissionPackages/);
  assert.match(vfx, /_publishOpeningVfxPackage/);
  const drawStart = renderer.indexOf('drawPreparedFrame()');
  const gate = renderer.indexOf('picture.preSubmitValidation', drawStart);
  const submit = renderer.indexOf('this._renderPostRoute(', gate);
  assert.ok(drawStart >= 0 && gate > drawStart && submit > gate);
  assert.match(renderer, /missing-opening-submission-receipt/);
  const firstDrawGuard = renderer.slice(drawStart, submit);
  assert.match(firstDrawGuard, /getLoadSession\(this\.state\)\.picture\.receipt/,
    'the first-draw guard reads the receipt from the LoadSession picture group of its own instance state');
  assert.doesNotMatch(firstDrawGuard, /(?<!\.)\bstate\.render\.openingSubmission/,
    'drawPreparedFrame must use its renderer instance state after Continue');
});

test('opening seats a waiting ship batch without counting a marker as an authored hull', () => {
  const scene = new THREE.Scene();
  const pilot = productionMetadata(new THREE.Group());
  pilot.add(mesh('pilot hull'));
  const marker = new THREE.Group(), parts = new THREE.Group();
  const silhouette = mesh('temporary surface');
  silhouette.userData.authoredResolvingMarker = true;
  parts.add(silhouette);
  marker.userData.standInMergedGroup = parts;
  marker.add(parts);
  scene.add(pilot, marker);
  const stray = mesh('StandIn_Batch');
  stray.userData.authoredResolvingMarker = true;
  scene.add(stray);
  assert.ok(joinStandInBatch(scene, marker, marker));
  assert.equal(syncStandInBatches(scene), 1);
  const state = { render: {}, playerId: 1, entities: new Map(), run: { kind: 'adventure' } };
  const owner = { _meshes: new Map([[1, pilot]]), _collectOpeningDerivedPoolRoots: () => [], _shadowDepthEnabled: () => false };
  const plan = drain(buildScenePlan(owner, { state, scene, cam: {}, route: 'graph',
    openingSubmissionCamera: () => null, openingRoster: () => openingResourceRosterFor(owner, state, scene) }));
  assert.deepEqual(plan.drawLeaves.map(row => row.name), ['pilot hull']);
  assert.deepEqual(plan.pooledResourceIdentitySets.geometryBufferIds, ['uuid:' + silhouette.geometry.uuid]);
  assert.ok(plan.pooledResourceSubjects.some(draw => draw.isInstancedMesh && draw.geometry === silhouette.geometry));
});

test('a pool proxy returned to direct drawing without a graft rejoins the opening census', () => {
  const scene = new THREE.Scene();
  const root = productionMetadata(new THREE.Group());
  const lamp = mesh('nav lamp');
  root.add(lamp);
  scene.add(root);
  const state = { render: {} };
  const roster = openingResourceRosterFor({ _meshes: new Map() }, state, scene);
  lamp.isMesh = false;
  lamp.userData.spacefaceInstanceProxy = true;
  const hull = mesh('body');
  root.add(hull);
  const initial = drain(roster.refreshSteps());
  const plan = createOpeningSubmissionPlan({ frame: initial, scene, candidates: [{ root, role: 'player' }] });
  assert.deepEqual(initial.visible(scene).map(row => row.name), ['body']);
  assert.ok(!initial.select([root]).includes(lamp));
  lamp.isMesh = true;
  lamp.userData = { spacefacePackagePoolCandidate: true };
  const fresh = drain(roster.refreshSteps());
  assert.ok(fresh.visible(scene).includes(lamp));
  assert.ok(openingPlanIsCurrent(plan), 'restoring a sibling draw did not replace the prepared hull');
  lamp.isMesh = false;
  lamp.userData = { spacefaceInstanceProxy: true };
  assert.deepEqual(drain(roster.refreshSteps()).visible(scene).map(row => row.name), ['body']);
  assert.ok(openingPlanIsCurrent(plan));
  hull.geometry = hull.geometry.clone();
  assert.equal(openingPlanIsCurrent(plan), false, 'changing the prepared geometry must still refuse publication');
});

test('portrait opening includes the whole rigid hull group that Three submits at the screen edge', () => {
  const scene = new THREE.Scene();
  const ship = productionMetadata(new THREE.Group());
  const hull = mesh('hull'), lamp = mesh('starboard lamp'), hidden = mesh('dark'), masked = mesh('other layer');
  lamp.position.x = 4;
  hidden.visible = false;
  masked.layers.set(1);
  const off = new THREE.MeshBasicMaterial();
  off.visible = false;
  const dark = mesh('material off', off);
  const grouped = mesh('group off', [off, new THREE.MeshBasicMaterial()]);
  grouped.geometry.clearGroups();
  grouped.geometry.addGroup(0, 3, 0);
  dark.position.x = grouped.position.x = 4;
  ship.add(hull, lamp, hidden, masked, dark, grouped);
  ship.position.set(0, 0, -10);
  scene.add(ship);
  freezeStaticChildMatrices(ship);
  scene.updateMatrixWorld(true);
  const camera = new THREE.PerspectiveCamera(50, 390 / 844, 0.1, 1000);
  const frustum = new THREE.Frustum().setFromProjectionMatrix(camera.projectionMatrix);
  const view = { frustum, layers: camera.layers };
  assert.ok(ship.sfRigidGroup);
  assert.ok(!frustum.intersectsObject(lamp));
  assert.ok(frustum.intersectsSphere(ship.sfRigidGroup.sphere.clone().applyMatrix4(ship.matrixWorld)));
  const roster = openingResourceRosterFor({ _meshes: new Map() }, { render: {} }, scene);
  const frame = drain(roster.refreshSteps());
  const plan = createOpeningSubmissionPlan({ frame, scene, camera: view, candidates: [{ root: ship, role: 'player' }] });
  assert.deepEqual(plan.drawLeaves.map(row => row.name), ['hull', 'starboard lamp']);
  assert.ok(plan.resourceIdentitySets.geometryBufferIds.includes('uuid:' + lamp.geometry.uuid));
  grouped.geometry.addGroup(3, 3, 1);
  assert.deepEqual(frame.visible(scene, view).map(row => row.name), ['hull', 'starboard lamp', 'group off']);
  ship.position.x = 40;
  scene.updateMatrixWorld(true);
  assert.equal(frame.visible(scene, view).length, 0);
});
