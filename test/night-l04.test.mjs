// L04 (LOAD-22): one enumeration per unchanged attached root builds both the
// opening submission view (leaves / producer census / submission plan) and the
// admission view (entity-root census, shadow casters included via its frame), each view applying
// its own pass predicate to the shared enumeration. Attach, detach and
// reparent of the same leaf between calls must be reflected exactly
// (identities, order, coverage), instanced leaves stay present in both views,
// and no manifest is hashed per visit: repeat calls on an unchanged root do
// not re-walk (leafWalks stays at 1 via the existing repeat-work counter).
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import {
  collectOpeningSubmissionLeaves,
  combineOpeningProducerCensuses,
  createOpeningProducerCensus,
  createOpeningSubmissionPlan,
  openingSubmissionLeafExists,
  readOpeningSubmissionRepeatWork,
  resetOpeningSubmissionRepeatWork,
} from '../src/render/openingSubmissionPlan.js';
import {
  collectOpeningEntityRootCandidates,
} from '../src/render/runtime/openingAdmissionPlanning.js';

const CONTENT_HASH = 'a'.repeat(64);

function productionMetadata(root, hash = CONTENT_HASH) {
  root.userData.flightRenderPackage = {
    schema: 'spaceface.flightRenderPackage.v1',
    assetId: 'test-l04-package',
    contentHash: hash,
    contentHashVerified: true,
  };
  return root;
}

function mesh(name, material = new THREE.MeshBasicMaterial()) {
  const value = new THREE.Mesh(new THREE.BoxGeometry(), material);
  value.name = name;
  return value;
}

const allVisibleCamera = {
  frustum: { intersectsObject: () => true },
  layers: { test: () => true },
};

function censusBundle(root, extra = {}) {
  const census = createOpeningProducerCensus(root, { includeOffscreen: true, ...extra });
  return combineOpeningProducerCensuses([census]);
}

function planFor(root, bundle, overrides = {}) {
  return createOpeningSubmissionPlan({
    candidates: [{ root, role: 'player', includeOffscreen: true }],
    globalProgramKeys: bundle.globalProgramKeys,
    openingProgramKeys: bundle.openingProgramKeys,
    requiredContentHashes: bundle.requiredContentHashes,
    producerCensus: bundle,
    producerResourceIdentitySets: bundle.resourceIdentitySets,
    ...overrides,
  });
}

function assertSameLeaves(actual, expected, message) {
  assert.equal(actual.length, expected.length, `${message}: length`);
  for (let i = 0; i < expected.length; i += 1) {
    assert.equal(actual[i], expected[i], `${message}: leaf ${i} identity`);
  }
}

function entityMaps(scene, rootsById, playerId = 'player') {
  const entities = new Map();
  const meshes = new Map();
  for (const [id, root] of Object.entries(rootsById)) {
    entities.set(id, { id, alive: true, type: 'ship' });
    meshes.set(id, root);
    if (root.parent !== scene) scene.add(root);
  }
  return { entities, meshes, playerId };
}

test('admission census, producer census and submission plan share one enumeration per unchanged root', () => {
  const scene = new THREE.Scene();
  const root = productionMetadata(new THREE.Group());
  root.name = 'l04-root';
  const first = mesh('first');
  const second = mesh('second');
  second.castShadow = true;
  root.add(first, second);
  const bundle = censusBundle(root);
  const { entities, meshes, playerId } = entityMaps(scene, {
    player: mesh('player-root'),
    root,
  });

  resetOpeningSubmissionRepeatWork();
  const candidates = collectOpeningEntityRootCandidates(meshes, entities, {
    playerId, scene, camera: allVisibleCamera,
  });
  assert.deepEqual(candidates.map((candidate) => candidate.root), [root],
    'admission view includes the attached root');
  const census = createOpeningProducerCensus(root, {
    camera: allVisibleCamera, includeOffscreen: false,
  });
  assert.equal(census.drawLeafIds.length, 2);
  const plan = createOpeningSubmissionPlan({
    candidates,
    camera: allVisibleCamera,
    scene,
    globalProgramKeys: bundle.globalProgramKeys,
    openingProgramKeys: bundle.openingProgramKeys,
    requiredContentHashes: bundle.requiredContentHashes,
    producerCensus: bundle,
    producerResourceIdentitySets: bundle.resourceIdentitySets,
  });
  assert.deepEqual(plan.compileSubjects, [first, second]);
  assert.deepEqual(plan.drawLeaves.map((leaf) => leaf.name), ['first', 'second']);
  assert.equal(readOpeningSubmissionRepeatWork().leafWalks, 1,
    'entity census + producer census + submission plan enumerate the unchanged root once');

  // A second unchanged round reuses the same enumeration; nothing re-walks.
  assertSameLeaves(
    collectOpeningSubmissionLeaves(root, { camera: allVisibleCamera }),
    [first, second],
    'repeat collect',
  );
  assert.equal(openingSubmissionLeafExists(root, { camera: allVisibleCamera }), true);
  assert.equal(readOpeningSubmissionRepeatWork().leafWalks, 1);
});

test('cached views deep-equal a fresh uncached enumeration (live oracle)', () => {
  const root = productionMetadata(new THREE.Group());
  const groupA = new THREE.Group();
  const groupB = new THREE.Group();
  const hiddenGroup = new THREE.Group();
  hiddenGroup.visible = false;
  const l1 = mesh('l1');
  const l2 = mesh('l2');
  const l3 = mesh('l3');
  const buried = mesh('buried');
  groupA.add(l1, l2);
  groupB.add(l3);
  hiddenGroup.add(buried);
  root.add(groupA, hiddenGroup, groupB);
  const bundle = censusBundle(root);

  resetOpeningSubmissionRepeatWork();
  const cached = collectOpeningSubmissionLeaves(root, { includeOffscreen: true });
  assertSameLeaves(cached, [l1, l2, l3], 'cached collect excludes the hidden subtree');
  const census = createOpeningProducerCensus(root, { includeOffscreen: true });
  assert.equal(census.drawLeafIds.length, 3);
  const plan = planFor(root, bundle);
  assertSameLeaves(plan.compileSubjects, [l1, l2, l3], 'plan subjects match enumeration order');
  assert.deepEqual(plan.drawLeaves.map((leaf) => leaf.name), ['l1', 'l2', 'l3']);
  assert.equal(readOpeningSubmissionRepeatWork().leafWalks, 1,
    'all three views came from the one enumeration');

  const oracle = collectOpeningSubmissionLeaves(root, { includeOffscreen: true, live: true });
  assertSameLeaves(cached, oracle, 'cached collect deep-equals the uncached oracle');
  assertSameLeaves(plan.compileSubjects, oracle, 'plan subjects deep-equal the uncached oracle');
  assert.equal(readOpeningSubmissionRepeatWork().leafWalks, 2,
    'the live oracle forced exactly one fresh enumeration');
});

test('attach, detach and reparent of the same leaf between calls are reflected exactly', () => {
  const scene = new THREE.Scene();
  const root = productionMetadata(new THREE.Group());
  const groupOne = new THREE.Group();
  const groupTwo = new THREE.Group();
  const leaf = mesh('moving-leaf');
  const sibling = mesh('sibling');
  groupOne.add(leaf);
  groupTwo.add(sibling);
  root.add(groupOne, groupTwo);
  const { entities, meshes, playerId } = entityMaps(scene, {
    player: mesh('player-root'),
    root,
  });
  const oracle = () => collectOpeningSubmissionLeaves(root, { includeOffscreen: true, live: true });
  const cached = () => collectOpeningSubmissionLeaves(root, { includeOffscreen: true });

  assertSameLeaves(cached(), [leaf, sibling], 'initial topology');
  assertSameLeaves(cached(), oracle(), 'initial topology matches oracle');

  // Reparent the same leaf from groupOne to the end of the root: order flips.
  groupOne.remove(leaf);
  root.add(leaf);
  assertSameLeaves(cached(), [sibling, leaf], 'reparented leaf moves to its new position');
  assertSameLeaves(cached(), oracle(), 'reparented topology matches oracle');

  // Detach the leaf, then the sibling: coverage shrinks to empty and the
  // admission census stops offering the root.
  root.remove(leaf);
  assertSameLeaves(cached(), [sibling], 'detached leaf leaves the views');
  assert.equal(openingSubmissionLeafExists(root, {}), true);
  groupTwo.remove(sibling);
  assertSameLeaves(cached(), [], 'both leaves detached');
  assert.equal(openingSubmissionLeafExists(root, {}), false);
  assert.deepEqual(
    collectOpeningEntityRootCandidates(meshes, entities, {
      playerId, scene, camera: allVisibleCamera,
    }).map((candidate) => candidate.root),
    [],
    'admission view excludes the now-empty root',
  );

  // Reattach both leaves under their original groups.
  groupOne.add(leaf);
  groupTwo.add(sibling);
  assertSameLeaves(cached(), [leaf, sibling], 'reattached leaves return in traversal order');
  assertSameLeaves(cached(), oracle(), 'reattached topology matches oracle');

  // Visibility flips are topology for the census: a hidden leaf drops out and
  // returns; a revealed hidden subtree joins in its traversal position.
  leaf.visible = false;
  assertSameLeaves(cached(), [sibling], 'hidden leaf excluded');
  leaf.visible = true;
  assertSameLeaves(cached(), [leaf, sibling], 'revealed leaf included again');
  groupOne.visible = false;
  assertSameLeaves(cached(), [sibling], 'hidden subtree pruned with its leaf');
  groupOne.visible = true;
  assertSameLeaves(cached(), [leaf, sibling], 'revealed subtree restored');

  // Detach the root itself, mutate it while detached, reattach it: the same
  // root identity with the same parent must not resurrect the stale view.
  scene.remove(root);
  assert.deepEqual(
    collectOpeningEntityRootCandidates(meshes, entities, {
      playerId, scene, camera: allVisibleCamera,
    }).map((candidate) => candidate.root),
    [],
    'detached root is not an admission candidate',
  );
  const lateLeaf = mesh('late-leaf');
  root.add(lateLeaf);
  scene.add(root);
  assertSameLeaves(cached(), [leaf, sibling, lateLeaf],
    'leaf attached while detached is present after reattach');
  assertSameLeaves(cached(), oracle(), 'reattached root matches oracle');
});

test('every instanced leaf is preserved in both views, exactly once', () => {
  const scene = new THREE.Scene();
  const root = productionMetadata(new THREE.Group());
  const sharedGeometry = new THREE.BoxGeometry();
  const sharedMaterial = new THREE.MeshBasicMaterial();
  const instanced = new THREE.InstancedMesh(sharedGeometry, sharedMaterial, 5);
  instanced.name = 'instanced';
  const plain = mesh('plain');
  const instancedTwin = new THREE.InstancedMesh(sharedGeometry, sharedMaterial, 2);
  instancedTwin.name = 'instanced-twin';
  root.add(instanced, plain, instancedTwin);
  const { entities, meshes, playerId } = entityMaps(scene, {
    player: mesh('player-root'),
    root,
  });
  const bundle = censusBundle(root);

  resetOpeningSubmissionRepeatWork();
  assertSameLeaves(
    collectOpeningSubmissionLeaves(root, { includeOffscreen: true }),
    [instanced, plain, instancedTwin],
    'both instanced leaves enumerate once each, twin not deduped by shared geometry/material',
  );
  const plan = planFor(root, bundle);
  assertSameLeaves(plan.compileSubjects, [instanced, plain, instancedTwin],
    'submission view keeps every instanced leaf');
  assert.deepEqual(plan.drawLeaves.map((leaf) => leaf.name),
    ['instanced', 'plain', 'instanced-twin']);
  assert.equal(createOpeningProducerCensus(root, { includeOffscreen: true }).drawLeafIds.length, 3);
  assert.equal(
    collectOpeningEntityRootCandidates(meshes, entities, {
      playerId, scene, camera: allVisibleCamera,
    }).length,
    1,
  );
  assert.equal(readOpeningSubmissionRepeatWork().leafWalks, 1,
    'instanced leaves came from the shared enumeration');

  // A drained instance pool drops out by its live count and returns when the
  // count grows, without any topology change or re-enumeration.
  instanced.count = 0;
  assertSameLeaves(
    collectOpeningSubmissionLeaves(root, { includeOffscreen: true }),
    [plain, instancedTwin],
    'count-0 instanced leaf excluded by live predicate',
  );
  instanced.count = 3;
  assertSameLeaves(
    collectOpeningSubmissionLeaves(root, { includeOffscreen: true }),
    [instanced, plain, instancedTwin],
    'grown instanced leaf included again by live predicate',
  );
  assert.equal(readOpeningSubmissionRepeatWork().leafWalks, 1,
    'instance-count changes are predicate inputs, not re-enumerations');
});

test('separate pass requirements filter the one enumeration per view', () => {
  const scene = new THREE.Scene();
  const root = productionMetadata(new THREE.Group());
  const shadowLeaf = mesh('shadow-leaf');
  shadowLeaf.castShadow = true;
  root.add(shadowLeaf);
  const { entities, meshes, playerId } = entityMaps(scene, {
    player: mesh('player-root'),
    root,
  });
  const mainCamera = {
    frustum: { intersectsObject: () => false },
    layers: { test: () => true },
  };
  const shadowCamera = {
    frustum: { intersectsObject: () => true },
    layers: { test: () => true },
  };
  // Live frame shape (openingRoster): leaves visible per camera. The root is
  // off the main camera but its cast-shadow leaf is visible to the shadow camera.
  const frame = { visible: (_mesh, camera) => camera === shadowCamera ? [shadowLeaf] : [] };
  const bundle = censusBundle(root);

  resetOpeningSubmissionRepeatWork();
  assert.deepEqual(
    collectOpeningEntityRootCandidates(meshes, entities, {
      playerId, scene, camera: mainCamera,
    }).map((candidate) => candidate.root),
    [],
    'main-camera view excludes the off-camera root',
  );
  const shadowCandidates = collectOpeningEntityRootCandidates(meshes, entities, {
    playerId, scene, camera: mainCamera, frame, shadowCamera,
  }).filter((candidate) => candidate.role === 'firstFrameShadowCaster');
  assert.deepEqual(shadowCandidates.map((candidate) => candidate.root), [root],
    'shadow view admits the same root for its cast-shadow leaf');
  assert.equal(shadowCandidates[0].role, 'firstFrameShadowCaster');
  assert.equal(openingSubmissionLeafExists(root, { camera: mainCamera }), false);
  assert.equal(
    openingSubmissionLeafExists(root, { camera: shadowCamera }, (leaf) => leaf.castShadow === true),
    true,
  );
  assert.equal(
    openingSubmissionLeafExists(root, { camera: shadowCamera }, () => false),
    false,
    'the admission predicate still applies on top of the shared enumeration',
  );
  assertSameLeaves(collectOpeningSubmissionLeaves(root, { camera: mainCamera }), [],
    'submission collect through the main camera is empty');
  assertSameLeaves(collectOpeningSubmissionLeaves(root, { camera: shadowCamera }), [shadowLeaf],
    'submission collect through the shadow camera sees the leaf');

  const plan = createOpeningSubmissionPlan({
    candidates: [{
      root,
      role: 'firstFrameShadowCaster',
      startupRole: 'first-shadow-pass-caster',
      blocking: true,
      reason: 'first-shadow-pass-caster-outside-main-camera',
      includeOffscreen: true,
    }],
    camera: mainCamera,
    scene,
    globalProgramKeys: bundle.globalProgramKeys,
    openingProgramKeys: bundle.openingProgramKeys,
    requiredContentHashes: bundle.requiredContentHashes,
    producerCensus: bundle,
    producerResourceIdentitySets: bundle.resourceIdentitySets,
  });
  assert.deepEqual(plan.drawLeaves.map((leaf) => leaf.name), ['shadow-leaf'],
    'offscreen submission candidate keeps its leaf through the main camera');
  assert.equal(readOpeningSubmissionRepeatWork().leafWalks, 1,
    'entity census, collects and plan shared one enumeration');
});
