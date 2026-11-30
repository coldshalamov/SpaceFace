import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  exactTargetSkipBackedByInstancePool,
  residencyOptionsForBoundary,
} from '../src/render/partsLibrary.js';

function harness(t, touchImpl) {
  const previousWindow = globalThis.window;
  t.after(() => {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  });
  const entity = {
    id: 'player-test', isPlayer: true, alive: true, type: 'ship', radius: 10, team: 2,
    pos: { x: 0, y: 0, z: 0 }, data: { defId: 'ship_kestrel' },
  };
  const nativeRenderer = { userData: {} };
  const render = {
    renderer: nativeRenderer,
    admissionRunGeneration: 1,
    touchSubjectExactTarget: touchImpl,
    isRequiredOpeningEntity: (candidate) => candidate === entity,
    trackOpeningLoadingWork: (_candidate, promise) => promise,
  };
  const state = {
    mode: 'loading', run: {}, playerId: entity.id,
    entities: new Map([[entity.id, entity]]), entityList: [entity],
    world: { currentSectorId: 'sector_helios_prime' }, render,
  };
  globalThis.window = { SF: { state } };
  const boundary = { userData: {} };
  return { entity, boundary, options: residencyOptionsForBoundary(entity, boundary, nativeRenderer, null) };
}

test('required publish touch tolerates the deterministic direct-to-instance-pool promotion race', async (t) => {
  const root = new THREE.Group();
  const leaf = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  leaf.name = 'hull-panel-before-pool-claim';
  root.add(leaf);
  let settleTouch;
  const touchResult = new Promise((resolve) => { settleTouch = resolve; });
  const { entity, boundary, options } = harness(t, () => {
    // The race: the leaf was still a direct Mesh when the exact-target touch began.
    // Before that touch settles, a repeated same-key body claims it into the instance pool.
    leaf.isMesh = false;
    leaf.userData.spacefaceInstanceProxy = true;
    leaf.userData.spacefaceInstancePoolKey = 'geometry+material';
    leaf.userData.spacefaceInstancePoolChunk = 0;
    leaf.userData.spacefaceInstancePoolSlot = 3;
    settleTouch({ skipped: true, excluded: true, reason: 'no-selected-color-draw' });
    return touchResult;
  });
  const work = options.touchAuthoredExactTarget(root);
  await assert.doesNotReject(work);
});

test('required publish touch still fails closed when no pool-backed proxy explains the empty draw', async (t) => {
  const root = new THREE.Group();
  root.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()));
  harness(t, () => Promise.resolve({ skipped: true, excluded: true, reason: 'no-selected-color-draw' }));
  const { options } = harness(t, () => Promise.resolve({ skipped: true, excluded: true, reason: 'no-selected-color-draw' }));
  await assert.rejects(
    options.touchAuthoredExactTarget(root),
    /Required authored publish touch failed: no-selected-color-draw/,
  );
});

test('instance-pool coverage requires a backed proxy and no remaining direct colour drawable', () => {
  const root = new THREE.Group();
  const proxy = new THREE.Object3D();
  proxy.userData.spacefaceInstanceProxy = true;
  proxy.userData.spacefaceInstancePoolKey = 'geometry+material';
  proxy.userData.spacefaceInstancePoolChunk = 0;
  proxy.userData.spacefaceInstancePoolSlot = 0;
  root.add(proxy);
  assert.equal(exactTargetSkipBackedByInstancePool(root), true);
  delete proxy.userData.spacefaceInstancePoolSlot;
  assert.equal(exactTargetSkipBackedByInstancePool(root), false);
  proxy.userData.spacefaceInstancePoolSlot = 0;
  root.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()));
  assert.equal(exactTargetSkipBackedByInstancePool(root), false);
});
