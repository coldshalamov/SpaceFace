import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import {
  bindEnvironmentToStandardMaterials,
  collectFirstFlightEffectRoots,
} from '../src/render/residencyManager.js';
import { shouldSubmitEntityMesh } from '../src/render/entityMeshVisibility.js';
import { isEntityRenderRelevant } from '../src/render/renderer.js';
import { isInitialAuthoredCompositionEntity } from '../src/render/partsLibrary.js';
import { openingAdmissionSubjects, resolveTouchDrawableSession } from '../src/render/runtime/openingAdmissionPlanning.js';
import { touchSubjectOnExactTarget } from '../src/render/residencyManager.js';

test('standard materials pick up the live PMREM so compile and first bloom share the env key', () => {
  const envMap = { isTexture: true, mapping: 306 };
  const painted = { isMeshStandardMaterial: true, envMap: null, needsUpdate: false };
  const shader = { isShaderMaterial: true, envMap: null, needsUpdate: false };
  const already = { isMeshStandardMaterial: true, envMap, needsUpdate: false };
  const scene = {
    material: painted,
    traverse(fn) {
      fn({ material: [painted, shader] });
      fn({ material: already });
    },
  };
  assert.equal(bindEnvironmentToStandardMaterials(scene, envMap), 1);
  assert.equal(painted.envMap, envMap);
  assert.equal(painted.needsUpdate, true);
  assert.equal(shader.envMap, null);
  assert.equal(already.needsUpdate, false);
});

test('first-flight effect roots are the live plume, plasma, combat pools, and 47-A spindle', () => {
  const scene = {
    traverse(fn) {
      fn({ name: 'plume-system:family_industrial_main_plume', userData: { continuousPlume: true } });
      fn({ name: 'rcs-system:hitch_kestrel_rcs_impulse', userData: {} });
      fn({ name: 'sf-liquid-plasma-root', userData: {} });
      fn({ name: 'sf-retro-volume-root', userData: {} });
      fn({ name: 'sf-retro-jets-root', userData: {} });
      fn({ name: 'sf-side-jets-root', userData: {} });
      fn({ name: 'SF_RibbonTrail', userData: {} });
      fn({ name: 'Evidence_Spindle_47A', userData: {} });
      fn({ name: 'SF_VFX_glow_sprite_instances', userData: {} });
      fn({ name: 'ShipNavLight_Pool', userData: { shipAuxPool: 'navLight' } });
      fn({ name: 'SF_WeaponEnergyBolts', userData: {} });
      fn({ name: 'SF_ArcadeBladePool', userData: {} });
      fn({ name: 'sf-combat-beam-core-pool', userData: {} });
      fn({ name: 'SF_VFX_gpu_metal_sprite_instances', userData: {} });
      fn({ name: 'SF_FieldPipInstances', userData: {} });
      fn({ name: 'SF_ActionAnswers', userData: {} });
      fn({ name: 'sf-energy-massline', userData: {} });
      fn({ name: 'sf-massline-swing-trace', userData: {} });
      fn({ name: 'sf-massline-latch-rim', userData: {} });
      fn({ name: 'sf-massline-chain-readout', userData: {} });
      fn({ name: 'SF_Precompile_Hitch_Main_Plume', userData: { precompileStaging: true } });
      fn({ name: 'SF_Precompile_TrailStreak', userData: { precompileStaging: true } });
      fn({ name: 'SF_Precompile_WeaponEnergyBolts', userData: { precompileStaging: true } });
    },
  };
  const roots = collectFirstFlightEffectRoots(scene);
  assert.deepEqual(roots.map((root) => root.name), [
    'plume-system:family_industrial_main_plume',
    'rcs-system:hitch_kestrel_rcs_impulse',
    'sf-liquid-plasma-root',
    'sf-retro-volume-root',
    'sf-retro-jets-root',
    'sf-side-jets-root',
    'SF_RibbonTrail',
    'Evidence_Spindle_47A',
    'SF_VFX_glow_sprite_instances',
    'ShipNavLight_Pool',
    'SF_WeaponEnergyBolts',
    'SF_ArcadeBladePool',
    'sf-combat-beam-core-pool',
    'SF_VFX_gpu_metal_sprite_instances',
    'SF_FieldPipInstances',
    'SF_ActionAnswers',
    'sf-energy-massline',
    'sf-massline-swing-trace',
    'sf-massline-latch-rim',
    'sf-massline-chain-readout',
  ]);
});

test('opening admission keeps count-0 and drawRange-0 pooled meshes', () => {
  const scene = new THREE.Scene();
  const hiddenStrip = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  hiddenStrip.name = 'snake';
  hiddenStrip.geometry.drawRange.count = 0;
  const emptyPlume = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 1);
  emptyPlume.name = 'plume-layer:core';
  emptyPlume.count = 0;
  scene.add(hiddenStrip, emptyPlume);
  assert.deepEqual(
    openingAdmissionSubjects([], [hiddenStrip, emptyPlume], scene).map((object) => object.name),
    ['snake', 'plume-layer:core'],
  );
});

test('GPU-stage loading builds the on-table 47-A spindle, not the far wreck', () => {
  const player = { id: 1, type: 'ship', alive: true, isPlayer: true, pos: { x: 0, z: 0 } };
  const spindle = {
    id: 2, type: 'payload', alive: true, pos: { x: 92, z: 0 },
    data: { scenarioActorId: 'evidence_spindle_47a', assetRef: 'asset.slice.47a_spindle' },
  };
  const nearbyWreck = {
    // Beyond the opening runway: a packaged wreck within the table + prefetch radius is part of the initial
    // authored composition and is relevant on purpose.
    id: 3, type: 'wreck', alive: true, pos: { x: 3400, z: 2200 },
    data: { assetRef: 'asset.slice.bourse_carrier_wreck' },
  };
  const loading = {
    mode: 'loading',
    playerId: 1,
    entities: new Map([[1, player], [2, spindle], [3, nearbyWreck]]),
    camera: { zoom: 144 },
    render: {},
  };
  // Today's rule (VISIBLE-1, renderer.js entityInsideNearSolidDeadlineBand): a collision body inside
  // the 600 WU contact band of the player is relevant in every mode, loading included, because the
  // player can hit it. The on-table spindle collides, so it is relevant before and after GPU admission.
  assert.equal(isInitialAuthoredCompositionEntity(spindle, loading), false,
    'the on-table spindle still stays out of the opening composition; its dedicated cook lane builds it');
  assert.equal(isEntityRenderRelevant(spindle, loading), true,
    'a solid inside the contact band is relevant even while loading');
  assert.equal(isEntityRenderRelevant(nearbyWreck, loading), false);
  // Without the contact-solid rule (a non-colliding spindle), the original gate still holds: the
  // cook lane admits it only once live-sector GPU admission opens.
  const ghostSpindle = { ...spindle, collides: false };
  loading.entities.set(2, ghostSpindle);
  assert.equal(isEntityRenderRelevant(ghostSpindle, loading), false);
  loading.render.liveSectorGpuAdmission = true;
  assert.equal(isEntityRenderRelevant(ghostSpindle, loading), true);
  assert.equal(isEntityRenderRelevant(spindle, loading), true);
  assert.equal(isEntityRenderRelevant(nearbyWreck, loading), false);
});

test('pending ordinary roots are held off the live glass; protected roots still submit', () => {
  // The pending latch no longer hides a root in this helper (entity-mesh-visibility's live
  // contract: pending work does not hide an on-glass root); the camera glass owns the hold.
  assert.equal(shouldSubmitEntityMesh({ pipelinesPending: true, onLiveGlass: true }), true);
  assert.equal(shouldSubmitEntityMesh({ pipelinesPending: true, onLiveGlass: false }), false);
  assert.equal(shouldSubmitEntityMesh({ isPlayer: true, pipelinesPending: true }), true);
  assert.equal(shouldSubmitEntityMesh({ isPlayer: true, hidden: true }), true);
});

test('individual exact-target touches reuse only the current cook drawable census on both routes', () => {
  const scene = {}, otherScene = {}, census = { scene, generation: 7, drawables: [] };
  assert.strictEqual(resolveTouchDrawableSession(census, scene, 7), census);
  assert.equal(resolveTouchDrawableSession(census, otherScene, 7), null);
  assert.equal(resolveTouchDrawableSession(census, scene, 8), null);
  assert.equal(resolveTouchDrawableSession(null, scene, 7), null);
});

test('exact-target touch restores the cached-session visibility state after a draw failure', () => {
  const scene = new THREE.Scene();
  const subject = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  const sibling = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  scene.add(subject, sibling);
  const drawableSession = { scene, generation: 7, drawables: [subject, sibling] };
  const failure = new Error('injected-touch-failure');
  const renderer = {
    autoClear: true,
    getRenderTarget: () => null,
    setRenderTarget() {},
    render() {
      assert.equal(sibling.visible, false, 'the cached census hides non-subject drawables for the touch');
      throw failure;
    },
  };
  try {
    assert.throws(
      () => touchSubjectOnExactTarget(renderer, null, subject, {}, scene, { drawableSession }),
      (error) => error === failure,
    );
    assert.equal(subject.visible, true);
    assert.equal(sibling.visible, true, 'the per-call census hide restores after a throwing draw');
    assert.equal(subject.frustumCulled, true);
    assert.equal(sibling.frustumCulled, true);
    assert.equal(renderer.autoClear, true);
  } finally {
    subject.geometry.dispose();
    sibling.geometry.dispose();
    subject.material.dispose();
    sibling.material.dispose();
  }
});

test('grouped opening touches use the renderer’s live filter even with a cached census', () => {
  const scene = new THREE.Scene();
  const selected = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  const other = new THREE.Mesh(selected.geometry, selected.material);
  const latePeer = new THREE.Mesh(selected.geometry, selected.material);
  scene.add(selected, other);
  const drawableSession = { scene, drawables: [selected, other] };
  scene.add(latePeer);
  const camera = new THREE.PerspectiveCamera();
  let nativeCalls = 0;
  const renderer = {
    autoClear: true,
    getRenderTarget: () => null,
    setRenderTarget() {},
    canFilterExactTargetDrawables: (world, eye) => world === scene && eye === camera,
    render() { assert.fail('the cached whole-scene visibility path is unnecessary'); },
    renderExactTargetDrawables(world, eye, keep, admission) {
      nativeCalls++;
      assert.equal(admission, true);
      assert.equal(world, scene);
      assert.equal(eye, camera);
      assert.ok(keep.has(selected));
      assert.ok(!keep.has(other));
      assert.ok(!keep.has(latePeer), 'a late arrival cannot leak from a stale census into the draw');
      assert.equal(other.visible, true, 'native filtering does not mutate sibling visibility');
    },
  };
  try {
    const report = touchSubjectOnExactTarget(renderer, null, [selected], camera, scene, { drawableSession });
    assert.equal(nativeCalls, 1);
    assert.equal(report.drawn, 1);
    assert.ok(!report.incomplete);
  } finally {
    selected.geometry.dispose();
    selected.material.dispose();
  }
});
