import assert from 'node:assert/strict';
import test from 'node:test';

import * as THREE from 'three';
import { render } from '../src/render/renderer.js';
import {
  invalidateShadowCasterPolicy,
  noteRealtimeShadowCasterPose,
  shouldNoteRealtimeShadowCasterPose,
  shadowCasterHasPose,
  setShadowCasterPoseQuietSkipForBench,
  getShadowCasterPoseQuietSkipForBench,
  SHADOW_TEXEL_WORLD_SIZE,
  syncShadowCasterPolicy,
} from '../src/render/shadowCasterPolicy.js';

function countRootTraversals(root) {
  const traverse = root.traverse;
  let calls = 0;
  root.traverse = function countedTraverse(callback) {
    calls++;
    return traverse.call(this, callback);
  };
  return () => calls;
}

function opaqueMesh() {
  return new THREE.Mesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshStandardMaterial({ color: 0x8899aa }),
  );
}

test('the presented station leaves coverage collection once its distant cast band settles', () => {
  const root = new THREE.Group();
  const leaf = opaqueMesh();
  root.add(leaf);
  root.position.x = 1000;
  const entity = { id: 17, type: 'station' };
  const owner = Object.assign(Object.create(render), {
    state: { playerId: 1 }, _framePlayerLocalValid: true, _framePlayerLocalX: 0,
    _framePlayerLocalZ: 0, _frameShadowCastRadius: 280, _viewSyncSeq: 0,
    _shadowSettingOn: true, renderer: null, scene: new THREE.Scene(),
  });
  const present = () => {
    owner._viewSyncSeq++;
    return owner._syncShadowCasterPolicyChecked(root, 'lod0', entity, { framePass: true });
  };
  syncShadowCasterPolicy(root, 'lod0', owner._shadowPolicyOptions(entity, root));
  assert.equal(leaf.castShadow, false);
  const children = root.children;
  let walks = 0;
  Object.defineProperty(root, 'children', { get() { walks++; return children; } });
  for (let i = 0; i < 10; i++) assert.equal(present(), false);
  assert.equal(walks, 0);
  assert.equal(owner._coverageCollectParked?.size ?? 0, 0);
  owner._framePlayerLocalX = 997;
  owner._pendingDepthStageRoots = new Set([root]);
  owner._withheldDepthCasters = new Map([[root, new Set([leaf])]]);
  assert.equal(present(), false);
  assert.equal(owner._depthCollectPassSeq, owner._viewSyncSeq, 'queued work must still reach the depth lane');
  assert.equal(leaf.castShadow, false, 'the pending depth variant cannot enter the live draw');
  owner._pendingDepthStageRoots.delete(root);
  owner._withheldDepthCasters.delete(root);
  assert.equal(present().changed, true);
  assert.equal(leaf.castShadow, true);
  leaf.material.transparent = true;
  invalidateShadowCasterPolicy(root);
  assert.equal(present().changed, true);
  assert.equal(leaf.castShadow, false);
});

test('shadow policy skips unchanged LOD scene-graph traversals without changing visual rules', () => {
  const root = new THREE.Group();
  const opaque = opaqueMesh();
  const transparent = new THREE.Mesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5 }),
  );
  const hidden = opaqueMesh();
  hidden.visible = false;
  const excluded = opaqueMesh();
  excluded.userData.spacefaceNoShadow = true;
  root.add(opaque, transparent, hidden, excluded);
  const traversals = countRootTraversals(root);

  assert.equal(syncShadowCasterPolicy(root, 'lod0'), true);
  assert.equal(opaque.castShadow, true);
  assert.equal(opaque.receiveShadow, true);
  assert.equal(transparent.castShadow, false);
  assert.equal(transparent.receiveShadow, false);
  assert.equal(hidden.castShadow, false);
  assert.equal(hidden.receiveShadow, false);
  assert.equal(excluded.castShadow, false);
  assert.equal(excluded.receiveShadow, false);

  const configuredTraversals = traversals();
  assert.ok(configuredTraversals > 0);
  assert.equal(syncShadowCasterPolicy(root, 'lod0'), false);
  assert.equal(traversals(), configuredTraversals,
    'an unchanged visible root performs no canopy or shadow hierarchy traversal');
});

test('shadow policy refreshes once when an LOD transition changes visible meshes', () => {
  const root = new THREE.Group();
  const lod0 = opaqueMesh();
  const lod1 = opaqueMesh();
  lod1.visible = false;
  root.add(lod0, lod1);
  const traversals = countRootTraversals(root);

  assert.equal(syncShadowCasterPolicy(root, 'lod0'), true);
  const initialTraversals = traversals();
  assert.equal(lod0.castShadow, true);
  assert.equal(lod1.castShadow, false);

  lod0.visible = false;
  lod1.visible = true;
  assert.equal(syncShadowCasterPolicy(root, 'lod1'), true);
  assert.ok(traversals() > initialTraversals);
  assert.equal(lod0.castShadow, false);
  assert.equal(lod0.receiveShadow, false);
  assert.equal(lod1.castShadow, true);
  assert.equal(lod1.receiveShadow, true);

  const transitionedTraversals = traversals();
  assert.equal(syncShadowCasterPolicy(root, 'lod1'), false);
  assert.equal(traversals(), transitionedTraversals);
});

test('hierarchy invalidation configures newly admitted authored meshes at the same LOD', () => {
  const root = new THREE.Group();
  root.add(opaqueMesh());
  assert.equal(syncShadowCasterPolicy(root, 'lod0'), true);

  const admitted = opaqueMesh();
  root.add(admitted);
  assert.equal(admitted.castShadow, false);
  assert.equal(invalidateShadowCasterPolicy(root), true);
  assert.equal(syncShadowCasterPolicy(root, 'lod0'), true);
  assert.equal(admitted.castShadow, true);
  assert.equal(admitted.receiveShadow, true);
});

test('allowCast false drops casters but keeps opaque receivers', () => {
  const root = new THREE.Group();
  const opaque = opaqueMesh();
  root.add(opaque);
  assert.equal(syncShadowCasterPolicy(root, 'lod0', { allowCast: false }), true);
  assert.equal(opaque.castShadow, false);
  assert.equal(opaque.receiveShadow, true);
});

test('realtime caster pose invalidation accumulates one-shadow-texel movement', () => {
  const root = new THREE.Group();
  root.add(opaqueMesh());
  assert.equal(syncShadowCasterPolicy(root, 'lod0', { allowCast: true }), true);
  assert.equal(noteRealtimeShadowCasterPose(root, { visualRadius: 10 }), true,
    'the first casting pose initializes the map');

  root.position.x += SHADOW_TEXEL_WORLD_SIZE * 0.45;
  assert.equal(noteRealtimeShadowCasterPose(root, { visualRadius: 10 }), false);
  root.position.x += SHADOW_TEXEL_WORLD_SIZE * 0.60;
  assert.equal(noteRealtimeShadowCasterPose(root, { visualRadius: 10 }), true,
    'sub-texel motion accumulates against the last rendered pose');
  assert.equal(noteRealtimeShadowCasterPose(root, { visualRadius: 10 }), false);
});

test('realtime caster pose invalidation covers silhouette rotation, scale, visibility, and cast band', () => {
  const root = new THREE.Group();
  root.add(opaqueMesh());
  syncShadowCasterPolicy(root, 'lod0', { allowCast: true });
  assert.equal(noteRealtimeShadowCasterPose(root, { visualRadius: 20 }), true);

  root.rotation.y = (SHADOW_TEXEL_WORLD_SIZE / 20) * 0.5;
  assert.equal(noteRealtimeShadowCasterPose(root, { visualRadius: 20 }), false);
  root.rotation.y = (SHADOW_TEXEL_WORLD_SIZE / 20) * 1.1;
  assert.equal(noteRealtimeShadowCasterPose(root, { visualRadius: 20 }), true);

  root.scale.x += (SHADOW_TEXEL_WORLD_SIZE / 20) * 1.1;
  assert.equal(noteRealtimeShadowCasterPose(root, { visualRadius: 20 }), true);
  root.visible = false;
  assert.equal(noteRealtimeShadowCasterPose(root, { visualRadius: 20 }), true);

  syncShadowCasterPolicy(root, 'lod0', { allowCast: false });
  assert.equal(noteRealtimeShadowCasterPose(root, { visualRadius: 20 }), false,
    'non-casting roots do not keep the shadow map dirty');
  syncShadowCasterPolicy(root, 'lod0', { allowCast: true });
  assert.equal(noteRealtimeShadowCasterPose(root, { visualRadius: 20 }), true,
    're-entering the caster band initializes a fresh rendered pose');
});
test('quiet-skip gate is on by default and restores always-note when bench-off', () => {
  assert.equal(getShadowCasterPoseQuietSkipForBench(), true);
  setShadowCasterPoseQuietSkipForBench(false);
  assert.equal(getShadowCasterPoseQuietSkipForBench(), false);
  assert.equal(
    shouldNoteRealtimeShadowCasterPose(opaqueMesh(), {
      poseApplied: false, visibilityChanged: false, policyRefreshed: false,
    }),
    true,
    'bench-off always notes',
  );
  setShadowCasterPoseQuietSkipForBench(true);
  assert.equal(getShadowCasterPoseQuietSkipForBench(), true);
});

test('quiet skip suppresses note on an unchanged cast-band root with a recorded pose', () => {
  setShadowCasterPoseQuietSkipForBench(true);
  const root = new THREE.Group();
  root.add(opaqueMesh());
  syncShadowCasterPolicy(root, 'lod0', { allowCast: true });
  assert.equal(noteRealtimeShadowCasterPose(root, { visualRadius: 10 }), true, 'seed pose');
  assert.equal(shadowCasterHasPose(root), true);
  assert.equal(
    shouldNoteRealtimeShadowCasterPose(root, {
      poseApplied: false, visibilityChanged: false, policyRefreshed: false,
    }),
    false,
    'unchanged parked root skips',
  );
  assert.equal(
    shouldNoteRealtimeShadowCasterPose(root, {
      poseApplied: true, visibilityChanged: false, policyRefreshed: false,
    }),
    true,
    'pose apply still notes',
  );
  assert.equal(
    shouldNoteRealtimeShadowCasterPose(root, {
      poseApplied: false, visibilityChanged: true, policyRefreshed: false,
    }),
    true,
    'visibility change still notes',
  );
  assert.equal(
    shouldNoteRealtimeShadowCasterPose(root, {
      poseApplied: false, visibilityChanged: false, policyRefreshed: true,
    }),
    true,
    'policy refresh still notes',
  );
});

test('quiet skip still notes before the first pose is recorded', () => {
  setShadowCasterPoseQuietSkipForBench(true);
  const root = new THREE.Group();
  root.add(opaqueMesh());
  syncShadowCasterPolicy(root, 'lod0', { allowCast: true });
  assert.equal(shadowCasterHasPose(root), false);
  assert.equal(
    shouldNoteRealtimeShadowCasterPose(root, {
      poseApplied: false, visibilityChanged: false, policyRefreshed: false,
    }),
    true,
    'first enter must record a pose',
  );
});
