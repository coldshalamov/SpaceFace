import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { updatePresentedSceneMatrices } from '../src/render/presentedSceneMatrices.js';

function makeScene() {
  const scene = new THREE.Scene();
  scene.matrixAutoUpdate = false;
  scene.matrixWorldAutoUpdate = false;
  return scene;
}

function worldPos(object) {
  return new THREE.Vector3().setFromMatrixPosition(object.matrixWorld).toArray();
}

function countCalls(object, method) {
  const spy = { calls: 0 };
  const base = object[method].bind(object);
  object[method] = (...args) => { spy.calls++; return base(...args); };
  return spy;
}

// A scene-child branch: root -> mid -> target, with the light mounted on the
// scene aiming at target. Returns the pieces a test can move/flip/reparent.
function aimedFixture(scene, { rootPosition, midPosition, targetPosition, rootVisible = true }) {
  const root = new THREE.Group();
  root.position.set(...rootPosition);
  root.visible = rootVisible;
  const mid = new THREE.Group();
  mid.position.set(...midPosition);
  const target = new THREE.Object3D();
  target.position.set(...targetPosition);
  mid.add(target);
  root.add(mid);
  const light = new THREE.DirectionalLight();
  light.target = target;
  scene.add(root, light);
  return { root, mid, target, light };
}

test('eight aimed lights under hidden roots refresh each target exactly once per frame', () => {
  const scene = makeScene();
  const fixtures = [];
  for (let i = 0; i < 8; i++) {
    const fixture = aimedFixture(scene, {
      rootPosition: [i * 10, 0, 0],
      midPosition: [0, 1, 0],
      targetPosition: [0, 0, 2],
      rootVisible: false,
    });
    const sibling = new THREE.Object3D();
    fixture.mid.add(sibling);
    fixtures.push({
      ...fixture,
      siblingVisits: countCalls(sibling, 'updateMatrixWorld'),
      targetUpdates: countCalls(fixture.target, 'updateWorldMatrix'),
    });
  }

  updatePresentedSceneMatrices(scene);
  for (let i = 0; i < 8; i++) {
    assert.deepEqual(worldPos(fixtures[i].target), [i * 10, 1, 2]);
    assert.equal(fixtures[i].targetUpdates.calls, 1, 'hidden target refreshed exactly once on first frame');
    assert.equal(fixtures[i].siblingVisits.calls, 0, 'hidden sibling geometry is not walked');
  }

  // Pose changes under the hidden roots must land every frame.
  for (const fixture of fixtures) fixture.root.position.x += 1000;
  for (const fixture of fixtures) fixture.targetUpdates.calls = 0;
  updatePresentedSceneMatrices(scene);
  for (let i = 0; i < 8; i++) {
    assert.deepEqual(worldPos(fixtures[i].target), [i * 10 + 1000, 1, 2]);
    assert.equal(fixtures[i].targetUpdates.calls, 1, 'hidden target refreshed exactly once in steady frame');
    assert.equal(fixtures[i].siblingVisits.calls, 0);
  }

  for (const fixture of fixtures) fixture.targetUpdates.calls = 0;
  updatePresentedSceneMatrices(scene);
  for (const fixture of fixtures) assert.equal(fixture.targetUpdates.calls, 1);
});

test('static aimed lights perform zero ancestor resolution walks after first resolution', () => {
  const scene = makeScene();
  const fixtures = [];
  for (let i = 0; i < 8; i++) {
    const fixture = aimedFixture(scene, {
      rootPosition: [i * 10, 0, 0],
      midPosition: [0, 1, 0],
      targetPosition: [0, 0, 2],
    });
    for (const node of [fixture.root, fixture.mid, fixture.target]) {
      node.matrixAutoUpdate = false;
      node.updateMatrix();
    }
    fixtures.push(fixture);
  }

  updatePresentedSceneMatrices(scene);
  for (let i = 0; i < 8; i++) assert.deepEqual(worldPos(fixtures[i].target), [i * 10, 1, 2]);

  // Count reads of the intermediate ancestor's parent pointer: the presenter
  // resolution walk reads it once per light; a memoized frame must not.
  const counters = fixtures.map((fixture) => {
    const counter = { reads: 0 };
    let backing = fixture.mid.parent;
    Object.defineProperty(fixture.mid, 'parent', {
      configurable: true,
      enumerable: true,
      get() { counter.reads++; return backing; },
      set(value) { backing = value; },
    });
    return counter;
  });

  updatePresentedSceneMatrices(scene);
  for (const counter of counters) assert.equal(counter.reads, 0, 'no ancestor walk in steady frame');
  updatePresentedSceneMatrices(scene);
  for (const counter of counters) assert.equal(counter.reads, 0, 'no ancestor walk in steady frame');

  // Scene churn outside a target path should not cost a new walk.
  const dummy = new THREE.Object3D();
  scene.add(dummy);
  updatePresentedSceneMatrices(scene);
  scene.remove(dummy);
  updatePresentedSceneMatrices(scene);
  for (const counter of counters) assert.equal(counter.reads, 0, 'unrelated scene changes leave roots intact');
});

test('reparenting an intermediate ancestor between visible and hidden roots is respected', () => {
  const scene = makeScene();
  const { root: visibleRoot, mid, target, light } = aimedFixture(scene, {
    rootPosition: [100, 0, 0],
    midPosition: [0, 0, 3],
    targetPosition: [4, 0, 0],
  });
  const hiddenRoot = new THREE.Group();
  hiddenRoot.position.set(0, 20, 0);
  hiddenRoot.visible = false;
  scene.add(hiddenRoot);
  const targetUpdates = countCalls(target, 'updateWorldMatrix');

  targetUpdates.calls = 0;
  updatePresentedSceneMatrices(scene);
  assert.deepEqual(worldPos(target), [104, 0, 3]);
  assert.equal(targetUpdates.calls, 0, 'visible branch is served by the normal presented walk');

  // The dangerous case: same depth, same immediate parent, new hidden root.
  hiddenRoot.add(mid);
  hiddenRoot.position.set(0, 30, 0);
  targetUpdates.calls = 0;
  updatePresentedSceneMatrices(scene);
  assert.equal(targetUpdates.calls, 1, 'light loop must refresh the now-hidden target path');
  assert.deepEqual(worldPos(target), [4, 30, 3]);

  targetUpdates.calls = 0;
  updatePresentedSceneMatrices(scene);
  assert.equal(targetUpdates.calls, 1, 'steady hidden frames keep exactly one refresh');

  visibleRoot.add(mid);
  visibleRoot.position.set(200, 0, 0);
  targetUpdates.calls = 0;
  updatePresentedSceneMatrices(scene);
  assert.equal(targetUpdates.calls, 0, 'back under a visible root the light loop stands down');
  assert.deepEqual(worldPos(target), [204, 0, 3]);

  // Visibility flips of the resolved root are read live, no stale decision.
  hiddenRoot.add(mid);
  hiddenRoot.visible = true;
  targetUpdates.calls = 0;
  updatePresentedSceneMatrices(scene);
  assert.equal(targetUpdates.calls, 0);
  assert.deepEqual(worldPos(target), [4, 30, 3]);

  hiddenRoot.visible = false;
  hiddenRoot.position.set(0, 40, 0);
  targetUpdates.calls = 0;
  updatePresentedSceneMatrices(scene);
  assert.equal(targetUpdates.calls, 1);
  assert.deepEqual(worldPos(target), [4, 40, 3]);
  assert.ok(light.target === target);
});

test('changes to the light and its target are respected', () => {
  const scene = makeScene();
  const first = aimedFixture(scene, {
    rootPosition: [1, 0, 0],
    midPosition: [10, 0, 0],
    targetPosition: [0, 0, 0],
    rootVisible: false,
  });
  const secondRoot = new THREE.Group();
  secondRoot.position.set(2, 0, 0);
  secondRoot.visible = false;
  const secondTarget = new THREE.Object3D();
  secondTarget.position.set(20, 0, 0);
  secondRoot.add(secondTarget);
  scene.add(secondRoot);
  const light = first.light;
  const firstUpdates = countCalls(first.target, 'updateWorldMatrix');
  const secondUpdates = countCalls(secondTarget, 'updateWorldMatrix');

  updatePresentedSceneMatrices(scene);
  assert.deepEqual(worldPos(first.target), [11, 0, 0]);
  assert.equal(firstUpdates.calls, 1);
  assert.equal(secondUpdates.calls, 0);

  light.target = secondTarget;
  firstUpdates.calls = 0;
  secondUpdates.calls = 0;
  updatePresentedSceneMatrices(scene);
  assert.equal(secondUpdates.calls, 1, 'new target gets the hidden-path refresh');
  assert.equal(firstUpdates.calls, 0, 'old target is no longer refreshed for this light');
  assert.deepEqual(worldPos(secondTarget), [22, 0, 0]);

  light.visible = false;
  secondRoot.position.set(5, 0, 0);
  secondUpdates.calls = 0;
  updatePresentedSceneMatrices(scene);
  assert.equal(secondUpdates.calls, 0, 'a hidden light does not refresh its target');

  light.visible = true;
  secondUpdates.calls = 0;
  updatePresentedSceneMatrices(scene);
  assert.equal(secondUpdates.calls, 1);
  assert.deepEqual(worldPos(secondTarget), [25, 0, 0], 'target catches up on the frame the light returns');

  // Reparenting the target itself out of the hidden branch.
  const visibleRoot = new THREE.Group();
  visibleRoot.position.set(100, 0, 0);
  scene.add(visibleRoot);
  visibleRoot.add(secondTarget);
  secondUpdates.calls = 0;
  updatePresentedSceneMatrices(scene);
  assert.equal(secondUpdates.calls, 0, 'target under a visible root is left to the normal walk');
  assert.deepEqual(worldPos(secondTarget), [120, 0, 0]);

  first.mid.add(secondTarget);
  secondUpdates.calls = 0;
  updatePresentedSceneMatrices(scene);
  assert.equal(secondUpdates.calls, 1, 'target reparented back under a hidden root is refreshed again');
  assert.deepEqual(worldPos(secondTarget), [31, 0, 0]);
});

test('removing the resolved root from the scene stops hidden-path refresh until it returns', () => {
  const scene = makeScene();
  const { root, target } = aimedFixture(scene, {
    rootPosition: [3, 0, 0],
    midPosition: [0, 7, 0],
    targetPosition: [0, 0, 9],
    rootVisible: false,
  });
  const targetUpdates = countCalls(target, 'updateWorldMatrix');

  targetUpdates.calls = 0;
  updatePresentedSceneMatrices(scene);
  assert.equal(targetUpdates.calls, 1);
  assert.deepEqual(worldPos(target), [3, 7, 9]);

  scene.remove(root);
  targetUpdates.calls = 0;
  updatePresentedSceneMatrices(scene);
  assert.equal(targetUpdates.calls, 0, 'detached root is outside this scene: no refresh');
  targetUpdates.calls = 0;
  updatePresentedSceneMatrices(scene);
  assert.equal(targetUpdates.calls, 0, 'detached resolution stays memoized');

  scene.add(root);
  root.position.set(30, 0, 0);
  targetUpdates.calls = 0;
  updatePresentedSceneMatrices(scene);
  assert.equal(targetUpdates.calls, 1, 'root back in the scene resumes hidden-path refresh');
  assert.deepEqual(worldPos(target), [30, 7, 9]);
});
