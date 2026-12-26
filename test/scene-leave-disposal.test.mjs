import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as THREE from 'three';
import { createFoundrySet } from '../src/render/arenaSets/foundrySet.js';
import { createArenaStageSet } from '../src/render/arenaSets/arenaStageSet.js';
import { disposeSubtree, disposeDetachedObject, disposeCharacterVisual } from '../src/render/disposeSubtree.js';
import { getAssetResidency } from '../src/render/residencyManager.js';
import { disposeObjectNode } from '../src/render/renderer.js';

const isShared = (r) => !!(r && r.userData && r.userData.spacefaceSharedAsset);
const isSharedObject = (o) => !!o?.userData && ['spacefaceSharedAsset', 'sharedContactShadow',
  'sharedShieldGeo', 'borrowedGeometryMaterial'].some((k) => o.userData[k]);

// Independent collection (the contract): every non-shared geometry, material
// and texture reachable under the root, plus instanced draws whose instance
// buffers the room also owns. Shared resources are collected separately so
// the test can prove they were left alone.
function collectUnderRoot(root) {
  const live = new Set();
  const shared = new Set();
  const addTexture = (tex) => { if (tex?.isTexture) (isShared(tex) ? shared : live).add(tex); };
  root.traverse((object) => {
    if ((object.isInstancedMesh || object.isBatchedMesh) && !object.userData?.borrowedGeometryMaterial) {
      live.add(object);
    }
    if (isSharedObject(object)) {
      if (object.geometry) shared.add(object.geometry);
      const ms = object.material ? (Array.isArray(object.material) ? object.material : [object.material]) : [];
      for (const m of ms) if (m) shared.add(m);
      return;
    }
    if (object.geometry) (isShared(object.geometry) ? shared : live).add(object.geometry);
    const materials = object.material
      ? (Array.isArray(object.material) ? object.material : [object.material]) : [];
    for (const material of materials) {
      if (!material) continue;
      if (isShared(material)) { shared.add(material); continue; }
      live.add(material);
      for (const value of Object.values(material)) {
        if (value?.isTexture) addTexture(value);
        else if (Array.isArray(value)) for (const item of value) addTexture(item);
      }
      if (material.uniforms) {
        for (const uniform of Object.values(material.uniforms)) {
          const value = uniform?.value;
          if (value?.isTexture) addTexture(value);
          else if (Array.isArray(value)) for (const item of value) addTexture(item);
        }
      }
    }
  });
  return { live, shared };
}

function spyDispose(resources) {
  const counts = new Map();
  for (const resource of resources) {
    const original = resource.dispose;
    counts.set(resource, 0);
    resource.dispose = function (...args) {
      counts.set(resource, counts.get(resource) + 1);
      return original.call(this, ...args);
    };
  }
  return counts;
}

function assertDisposedExactlyOnce(counts, label) {
  for (const [resource, count] of counts) {
    assert.equal(count, 1, `${label}: ${resource.type || resource.name || 'resource'} disposed ${count} times`);
  }
}

function freshPropRecord() {
  const geometry = new THREE.BoxGeometry(1, 0.6, 0.5);
  const material = new THREE.MeshStandardMaterial();
  return { primitives: [{ name: 'LOD0_Hull', tags: { lod: 'lod0' }, geometry, material }] };
}

test('disposeSubtree disposes each non-shared resource once, spares shared and kept ones', () => {
  const root = new THREE.Group();
  const geo = new THREE.BoxGeometry();
  const geoKept = new THREE.BoxGeometry();
  const geoShared = new THREE.BoxGeometry();
  geoShared.userData = { spacefaceSharedAsset: true };
  const texPlain = new THREE.Texture();
  const texShared = new THREE.Texture();
  texShared.userData = { spacefaceSharedAsset: true };
  const texUniform = new THREE.Texture();
  const mat = new THREE.MeshStandardMaterial({ map: texPlain, normalMap: texShared });
  const matSecond = new THREE.MeshStandardMaterial();
  const matShared = new THREE.MeshStandardMaterial();
  matShared.userData = { spacefaceSharedAsset: true };
  const matShader = new THREE.ShaderMaterial({ uniforms: { uTex: { value: texUniform } } });
  const orphanMat = new THREE.MeshBasicMaterial({ map: new THREE.Texture() });

  root.add(new THREE.Mesh(geo, mat));
  root.add(new THREE.Mesh(geo, matSecond)); // reused geometry: still one dispose
  root.add(new THREE.Mesh(geoShared, matShared));
  root.add(new THREE.Mesh(geoKept, matShader));
  root.add(new THREE.Mesh(geo, [mat, matSecond])); // material array: deduped too
  const instanced = new THREE.InstancedMesh(new THREE.BoxGeometry(), mat, 2);
  root.add(instanced);

  const spied = spyDispose([geo, geoKept, geoShared, texPlain, texShared, texUniform,
    mat, matSecond, matShared, matShader, orphanMat, orphanMat.map, instanced]);

  const disposed = disposeSubtree(root, {
    keep: new Set([geoKept]),
    extra: [mat, orphanMat], // mat already in tree: deduped; orphan only reachable via extra
  });

  assert.equal(spied.get(geo), 1, 'reused geometry disposed exactly once');
  assert.equal(spied.get(mat), 1, 'material in tree and extra disposed exactly once');
  assert.equal(spied.get(matSecond), 1);
  assert.equal(spied.get(texPlain), 1, 'material map texture disposed');
  assert.equal(spied.get(texUniform), 1, 'shader-uniform texture disposed');
  assert.equal(spied.get(instanced), 1, 'instanced draw buffers disposed');
  assert.equal(spied.get(orphanMat), 1, 'extra-only material disposed');
  assert.equal(spied.get(orphanMat.map), 1, 'extra-only material texture disposed');
  assert.equal(spied.get(geoKept), 0, 'kept geometry spared');
  assert.equal(spied.get(geoShared), 0, 'shared geometry spared');
  assert.equal(spied.get(matShared), 0, 'shared material spared');
  assert.equal(spied.get(texShared), 0, 'shared texture spared');
  assert.ok(disposed >= 8, `sanity: ${disposed} resources disposed`);
});

test('leaving the Foundry five times frees every non-shared resource each round', async (t) => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const file = { '/assets/background/foundry-light-bake.json': 'foundry-light-bake.json',
      '/assets/background/foundry-light-bake.bin': 'foundry-light-bake.bin' }[url];
    if (!file) return new Response('', { status: 404 });
    return new Response(readFileSync(new URL(`../assets/background/${file}`, import.meta.url)));
  };
  t.after(() => { globalThis.fetch = originalFetch; });

  const renderer = { initTexture() {} };
  const residency = getAssetResidency(renderer);
  const ownerBaseline = residency.canonicalDiagnostics().ownerCount;
  let firstCycleLive = null;

  for (let cycle = 0; cycle < 5; cycle++) {
    const scene = new THREE.Scene();
    const childrenAtStart = scene.children.length;
    const set = createFoundrySet(scene, {
      renderer,
      loadPart: async () => freshPropRecord(),
      loadDeckTexture: async () => new THREE.Texture(),
    });
    await set.ready;
    const { live, shared } = collectUnderRoot(set.root);
    assert.ok(live.size > 20, `cycle ${cycle}: collected the hall's resources (${live.size})`);
    if (firstCycleLive === null) firstCycleLive = live.size;
    assert.equal(live.size, firstCycleLive,
      `cycle ${cycle}: same live-resource count as the first round (no creep)`);
    const liveCounts = spyDispose(live);
    const sharedCounts = spyDispose(shared);
    set.dispose();
    assertDisposedExactlyOnce(liveCounts, `foundry cycle ${cycle}`);
    for (const count of sharedCounts.values()) assert.equal(count, 0, 'shared resource spared on leave');
    assert.equal(scene.children.length, childrenAtStart, `cycle ${cycle}: scene back to its start`);
    assert.equal(residency.canonicalDiagnostics().ownerCount, ownerBaseline,
      `cycle ${cycle}: residency owners back to baseline`);
  }
});

test('leaving an arena stage five times frees every non-shared resource each round', async () => {
  const renderer = {};
  const residency = getAssetResidency(renderer);
  const ownerBaseline = residency.canonicalDiagnostics().ownerCount;
  let firstCycleLive = null;

  for (let cycle = 0; cycle < 5; cycle++) {
    const scene = new THREE.Scene();
    const childrenAtStart = scene.children.length;
    const set = createArenaStageSet(scene, 'lagrange_crucible', {
      spaceRun: false, // the practice deck still owns these resources
      renderer,
      loadPart: async () => freshPropRecord(),
      loadDeckTexture: async () => new THREE.Texture(),
    });
    await set.ready;
    const { live, shared } = collectUnderRoot(set.root);
    assert.ok(live.size > 10, `cycle ${cycle}: collected the stage's resources (${live.size})`);
    if (firstCycleLive === null) firstCycleLive = live.size;
    assert.equal(live.size, firstCycleLive,
      `cycle ${cycle}: same live-resource count as the first round (no creep)`);
    const liveCounts = spyDispose(live);
    const sharedCounts = spyDispose(shared);
    set.dispose();
    assertDisposedExactlyOnce(liveCounts, `arena stage cycle ${cycle}`);
    for (const count of sharedCounts.values()) assert.equal(count, 0, 'shared resource spared on leave');
    assert.equal(scene.children.length, childrenAtStart, `cycle ${cycle}: scene back to its start`);
    assert.equal(residency.canonicalDiagnostics().ownerCount, ownerBaseline,
      `cycle ${cycle}: residency owners back to baseline`);
  }
});

test('detached packages return their lease after the last shared leaf and spare borrowed resources', () => {
  const calls = [];
  const root = new THREE.Group();
  const owned = { dispose() { calls.push('material'); } };
  const borrowed = { userData: { spacefaceSharedAsset: true }, dispose() { calls.push('borrowed'); } };
  const geometry = { dispose() { calls.push('geometry'); throw new Error('driver'); } };
  const lease = { dispose() { calls.push('lease'); root.clear(); } };
  for (let i = 0; i < 2; i++) {
    const child = new THREE.Object3D();
    child.userData.renderPackageInstance = lease;
    child.geometry = geometry;
    child.material = [borrowed, owned];
    root.add(child);
  }
  disposeDetachedObject(root, null, { place: true });
  assert.deepEqual(calls, ['geometry', 'material', 'lease']);
  assert.equal(root.children.length, 0);
});

test('a character drops its own skins once without freeing a borrowed texture or shared geometry', () => {
  const calls = [];
  const root = new THREE.Group();
  new THREE.Group().add(root);
  root.userData.disposeSkins = () => calls.push('skin');
  const texture = { isTexture: true, dispose() { calls.push('borrowed'); } };
  const material = { map: texture, dispose() { calls.push('material'); } };
  root.geometry = { userData: { spacefaceSharedAsset: true }, dispose() { calls.push('shared'); } };
  root.material = [material, material];
  const live = new THREE.Group();
  live.userData.disposeSkins = () => calls.push('live skin');
  disposeObjectNode(live);
  disposeObjectNode(live);
  disposeCharacterVisual(root, 'rubricDisposed');
  disposeCharacterVisual(root, 'rubricDisposed');
  assert.deepEqual(calls, ['live skin', 'skin', 'material']);
  assert.ok(!root.parent);
});
