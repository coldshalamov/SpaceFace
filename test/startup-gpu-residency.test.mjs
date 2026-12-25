import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';

import { vfx } from '../src/render/vfx.js';
import { createDynamicBufferCoordinator } from '../src/render/dynamicBufferRanges.js';
import {
  collectOpeningResidencySubjects,
  collectStartupTextures,
  prepareStartupGpuResidency,
} from '../src/render/residencyManager.js';

const RENDERER_SOURCE = readFileSync(new URL('../src/render/renderer.js', import.meta.url), 'utf8');
// The required opening owner moved out of renderer.js into openingGpuResources.js
// when opening/sector GPU captures were shared (c3bf02118d); pin it there now.
const OPENING_GPU_SOURCE = readFileSync(new URL('../src/render/openingGpuResources.js', import.meta.url), 'utf8');

test('startup GPU residency uploads shared textures once and yields between each upload', async () => {
  const shared = new THREE.Texture();
  const normal = new THREE.Texture();
  const root = new THREE.Group();
  const visible = new THREE.Mesh(
    new THREE.BoxGeometry(),
    new THREE.MeshStandardMaterial({ map: shared, normalMap: normal }),
  );
  const hiddenLod = new THREE.Mesh(
    new THREE.BoxGeometry(),
    new THREE.MeshStandardMaterial({ map: shared }),
  );
  hiddenLod.visible = false;
  hiddenLod.userData.spacefaceTags = { lod: 'lod2' };
  root.add(visible, hiddenLod);
  assert.deepEqual(new Set(collectStartupTextures(root)), new Set([shared, normal]));

  const timeline = [];
  const result = await prepareStartupGpuResidency({
    initTexture(texture) { timeline.push(texture === shared ? 'shared' : 'normal'); },
  }, root, {
    yieldToMain: async () => { timeline.push('yield'); },
  });

  assert.equal(result.skipped, false);
  assert.equal(result.textures, 2);
  assert.equal(result.uploads.length, 2);
  // The work-mint boundary yield lands between the texture leg and the
  // geometry leg's early-out; the post leg keeps its own yield.
  assert.deepEqual(timeline, ['yield', 'shared', 'yield', 'normal', 'yield', 'yield']);
});

test('startup GPU residency fails open when explicit uploads are unsupported', async () => {
  assert.deepEqual(
    await prepareStartupGpuResidency({}, new THREE.Group()),
    { skipped: true, reason: 'initTexture unavailable', textures: 0 },
  );
});

test('opening residency seal contains required leaves, declared empty pools, and plan textures only', async () => {
  const requiredTexture = new THREE.Texture();
  const poolTexture = new THREE.Texture();
  const futureTexture = new THREE.Texture();
  const requiredLeaf = new THREE.Mesh(
    new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ map: requiredTexture }),
  );
  const emptyPool = new THREE.InstancedMesh(
    new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ map: poolTexture }), 4,
  );
  emptyPool.count = 0;
  const hiddenFuture = new THREE.Mesh(
    new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ map: futureTexture }),
  );
  hiddenFuture.visible = false;
  const fullScene = new THREE.Scene();
  fullScene.add(requiredLeaf, emptyPool, hiddenFuture);

  const subjects = collectOpeningResidencySubjects({
    residencySubjects: [requiredLeaf],
    pooledResourceSubjects: [emptyPool],
    textureRefs: [requiredTexture],
  });
  assert.deepEqual(subjects, [requiredLeaf, emptyPool, requiredTexture]);
  assert.ok(!subjects.includes(hiddenFuture));
  assert.ok(!subjects.includes(futureTexture));
  assert.deepEqual(collectOpeningResidencySubjects(null), [],
    'a not-yet-captured plan delegates residency to the later exact opening/cook owners');

  const uploaded = [];
  const renderer = {
    initTexture(texture) { uploaded.push(texture); },
  };
  const fullSceneWork = await prepareStartupGpuResidency(renderer, fullScene, {
    includeGeometry: false, ignoreResidentStamps: true, yieldToMain: async () => {},
  });
  const openingWork = await prepareStartupGpuResidency(renderer, subjects, {
    includeGeometry: false, ignoreResidentStamps: true, yieldToMain: async () => {},
  });
  assert.equal(fullSceneWork.textures, 3);
  assert.equal(openingWork.textures, 2);
  assert.equal(fullSceneWork.uploads.length, 3);
  assert.equal(openingWork.uploads.length, 2);
  assert.deepEqual(new Set(uploaded), new Set([requiredTexture, poolTexture, futureTexture]));
  assert.equal(uploaded.length, 5, 'the same renderer exercised both full-scene and scoped work');

  const openingOwnerStart = OPENING_GPU_SOURCE.indexOf(
    'const openingResidencyLeaves = openingAdmissionSubjects(',
  );
  const openingOwnerEnd = OPENING_GPU_SOURCE.indexOf(
    'const residency = prepareStartupGpuResidency(renderer, openingResidencySubjects,', openingOwnerStart,
  );
  assert.ok(openingOwnerStart >= 0 && openingOwnerEnd > openingOwnerStart,
    'the required opening owner must create a residency set before uploading');
  const openingOwner = OPENING_GPU_SOURCE.slice(
    Math.max(0, OPENING_GPU_SOURCE.indexOf('plan.pooledResourceSubjects', openingOwnerStart - 400)),
    openingOwnerEnd);
  assert.match(openingOwner, /plan\.pooledResourceSubjects/,
    'declared zero-count pools must reach the required opening residency set');
  assert.match(openingOwner, /mobileFirstPicture:\s*isMobileRenderContext\(\)\s*&&\s*!survivalRunHoldsArena\(state\)/,
    'mobile startup retains the authored immediate-first-use filter');
  assert.match(openingOwner, /collectOpeningResidencySubjects\(\{[\s\S]*?residencySubjects:\s*openingResidencyLeaves/,
    'the exact opening leaves and admitted pools are passed through the shared collector');
});

test('live VFX roots join the loading-stage texture upload instead of waiting for first combat use', async () => {
  const state = {
    playerId: 1,
    entities: new Map(),
    entityList: [],
    settings: { video: { particleQuality: 'high', engineTrails: true, bloom: true } },
    render: { scene: new THREE.Scene() },
    content: {},
  };
  const system = Object.create(vfx);
  system.init({ state, bus: { on() {} }, helpers: {} });

  assert.equal(typeof state.render.collectVfxGpuResidencyRoots, 'function');
  const roots = state.render.collectVfxGpuResidencyRoots();
  const textures = collectStartupTextures(roots);
  assert.ok(roots.length > 0, 'the live pooled VFX owner must publish its startup roots');
  assert.ok(textures.length > 0, 'the live VFX roots must expose first-use textures');
  assert.ok(
    roots.some((root) => root.name === 'SF_WeaponDischargeSurfaces'),
    'the live weapon presenter must publish its swept surface pool',
  );
  assert.ok(
    !textures.some((texture) => texture.name === 'SF_WeaponFlipbookAtlas'),
    'the procedural weapon atlas is deleted, not merely unused',
  );

  const uploaded = [];
  const result = await prepareStartupGpuResidency({
    initTexture(texture) { uploaded.push(texture); },
  }, roots, { yieldToMain: async () => {} });
  assert.equal(result.textures, textures.length);
  assert.deepEqual(new Set(uploaded), new Set(textures));
  // The two anchors sit in the same startup function; the window is a proximity pin, not a line count
  // (renderer.js growth had pushed them past the old 1800-character window).
  assert.match(OPENING_GPU_SOURCE,
    /plan\.pooledResourceSubjects[\s\S]*?openingAdmissionSubjects\([\s\S]*?collectOpeningResidencySubjects\(\{[\s\S]*?residencySubjects:\s*openingResidencyLeaves[\s\S]*?prepareStartupGpuResidency\(renderer, openingResidencySubjects/,
    'the required opening owner must upload exact plan leaves and eligible declared pools');
  system.destroy();
  assert.equal(state.render.collectVfxGpuResidencyRoots, undefined);
});

test('VFX teardown unsubscribes and disposes the weapon presenter roots', () => {
  const state = {
    playerId: 1,
    entities: new Map(),
    entityList: [],
    settings: { video: { particleQuality: 'high', engineTrails: true, bloom: true } },
    render: { scene: new THREE.Scene() },
    content: {},
  };
  let subscriptions = 0;
  let unsubscriptions = 0;
  const bus = {
    on() {
      subscriptions += 1;
      return () => { unsubscriptions += 1; };
    },
  };
  const dynamicBuffers = createDynamicBufferCoordinator(state.render.scene);
  const system = Object.create(vfx);
  system.init({ state, bus, helpers: {} });
  const presenter = system._weaponPresenter;
  assert.ok(presenter, 'the live renderer route must construct the weapon presenter');
  assert.equal(typeof presenter.dispose, 'function');
  assert.equal(typeof presenter.getOwnerRoots, 'function');
  const presenterRoots = presenter.getOwnerRoots();
  const sceneAttachedRoots = presenterRoots.filter((root) => (
    root !== presenter.distortion.scene && root !== presenter.wellDistortion.scene
  ));
  const presenterOwnerIds = ['weapon-energy-bolts', 'SF_WeaponDischargeSurfaces', 'weapon-hull-scorch'];
  assert.ok(presenterRoots.length > 0);
  assert.ok(sceneAttachedRoots.every((root) => root.parent), 'presenter scene roots start attached');
  for (const id of presenterOwnerIds) {
    assert.ok(dynamicBuffers.getDiagnostics().owners.some((owner) => owner.id === id),
      `live VFX must register ${id}`);
  }

  system.destroy();

  assert.equal(unsubscriptions, subscriptions, 'every VFX event subscription must be released');
  for (const id of presenterOwnerIds) {
    assert.ok(!dynamicBuffers.getDiagnostics().owners.some((owner) => owner.id === id),
      `teardown must unregister ${id}`);
  }
  assert.ok(sceneAttachedRoots.every((root) => !root.parent), 'presenter scene roots must detach on teardown');
  assert.equal(system._weaponPresenter, null);
  assert.equal(state.render.collectVfxGpuResidencyRoots, undefined);
  assert.equal(state.render.perfVfxIsolation, undefined);
  assert.equal(state.render.vfxReprojectFrame, undefined);
});

test('startup GPU residency reports one blocking slice per attempted upload with preserved order and yields', async () => {
  const shared = new THREE.Texture();
  shared.name = 'shared-map';
  shared.image = { width: 64, height: 32 };
  const normal = new THREE.Texture();
  normal.name = 'normal-map';
  normal.image = { width: 128, height: 64 };
  const root = new THREE.Group();
  root.add(new THREE.Mesh(
    new THREE.BoxGeometry(),
    new THREE.MeshStandardMaterial({ map: shared, normalMap: normal }),
  ));
  root.add(new THREE.Mesh(
    new THREE.BoxGeometry(),
    new THREE.MeshStandardMaterial({ map: shared }),
  ));

  const timeline = [];
  const slices = [];
  let clock = 100;
  const result = await prepareStartupGpuResidency({
    initTexture(texture) {
      clock += texture === shared ? 3 : 5;
      timeline.push(texture === shared ? 'shared' : 'normal');
    },
  }, root, {
    yieldToMain: async () => { timeline.push('yield'); },
    now: () => clock,
    onBlockingSlice: (slice) => { slices.push({ ...slice }); },
  });

  assert.equal(result.skipped, false);
  assert.equal(result.textures, 2);
  assert.equal(result.uploads.length, 2);
  assert.deepEqual(timeline, ['yield', 'shared', 'yield', 'normal', 'yield', 'yield']);
  assert.equal(slices.length, 2, 'deduped textures still report one slice per attempted upload');
  assert.equal(slices[0].kind, 'gpuResidencyUpload');
  assert.equal(slices[0].durationMs, 3);
  assert.equal(slices[0].name, 'shared-map');
  assert.equal(slices[0].width, 64);
  assert.equal(slices[0].height, 32);
  assert.equal(slices[0].index, 0);
  assert.equal(slices[0].count, 2);
  assert.equal(slices[0].success, true);
  assert.equal(slices[1].durationMs, 5);
  assert.equal(slices[1].name, 'normal-map');
  assert.equal(slices[1].width, 128);
  assert.equal(slices[1].height, 64);
  assert.equal(slices[1].index, 1);
  assert.equal(slices[1].count, 2);
  assert.equal(slices[1].success, true);
  assert.equal(result.uploads[0].durationMs, 3);
  assert.equal(result.uploads[1].durationMs, 5);
});

test('startup GPU residency observes a throwing initTexture once as failed and still rejects', async () => {
  const map = new THREE.Texture();
  map.name = 'failing-map';
  map.image = { width: 16, height: 8 };
  const root = new THREE.Mesh(
    new THREE.BoxGeometry(),
    new THREE.MeshBasicMaterial({ map }),
  );
  const slices = [];
  let clock = 0;
  await assert.rejects(
    prepareStartupGpuResidency({
      initTexture() {
        clock += 4;
        throw new Error('upload failed');
      },
    }, root, {
      yieldToMain: async () => {},
      now: () => clock,
      onBlockingSlice: (slice) => { slices.push({ ...slice }); },
    }),
    /upload failed/,
  );
  assert.equal(slices.length, 1);
  assert.equal(slices[0].kind, 'gpuResidencyUpload');
  assert.equal(slices[0].durationMs, 4);
  assert.equal(slices[0].name, 'failing-map');
  assert.equal(slices[0].width, 16);
  assert.equal(slices[0].height, 8);
  assert.equal(slices[0].index, 0);
  assert.equal(slices[0].count, 1);
  assert.equal(slices[0].success, false);
});

test('startup GPU residency ignores invalid observer/clock options without changing uploads', async () => {
  const map = new THREE.Texture();
  map.name = 'safe-map';
  const root = new THREE.Mesh(
    new THREE.BoxGeometry(),
    new THREE.MeshBasicMaterial({ map }),
  );
  const uploaded = [];
  const result = await prepareStartupGpuResidency({
    initTexture(texture) { uploaded.push(texture); },
  }, root, {
    yieldToMain: async () => {},
    onBlockingSlice: null,
    now: 'not-a-function',
  });
  assert.equal(result.textures, 1);
  assert.deepEqual(uploaded, [map]);
});

test('startup GPU residency observer throw does not change upload success or failure', async () => {
  const map = new THREE.Texture();
  map.name = 'ok-map';
  const root = new THREE.Mesh(
    new THREE.BoxGeometry(),
    new THREE.MeshBasicMaterial({ map }),
  );
  const uploaded = [];
  const result = await prepareStartupGpuResidency({
    initTexture(texture) { uploaded.push(texture); },
  }, root, {
    yieldToMain: async () => {},
    onBlockingSlice: () => { throw new Error('observer boom'); },
  });
  assert.equal(result.textures, 1);
  assert.deepEqual(uploaded, [map]);

  const failMap = new THREE.Texture();
  failMap.name = 'fail-map';
  const failRoot = new THREE.Mesh(
    new THREE.BoxGeometry(),
    new THREE.MeshBasicMaterial({ map: failMap }),
  );
  await assert.rejects(
    prepareStartupGpuResidency({
      initTexture() { throw new Error('upload failed'); },
    }, failRoot, {
      yieldToMain: async () => {},
      onBlockingSlice: () => { throw new Error('observer boom'); },
    }),
    /upload failed/,
  );
});
