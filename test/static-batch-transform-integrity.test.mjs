import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { GLTFLoader } from '../vendor/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from '../vendor/addons/libs/meshopt_decoder.module.js';
import { buildStaticBatchGeometrySteps, buildPlacePropRootSteps, disposeDetachedObject } from '../src/render/partsLibrary.js';
import { clearStaticBatchGeometryCacheForTests } from '../src/render/staticBatchGeometryCache.js';
import { collectUnresidentInstancedDrawables, createAssetResidencyRegistry } from '../src/render/residencyManager.js';
import {
  createPackageDetachManifest, detachPackageGeometry, rehydrateDetachedGeometries,
  isPackageGeometryDetached, resetPackageDetachManifestsForTests, retainPackageGeometryCpu,
  assertPackageGeometryRefillReady,
} from '../src/render/packageCpuDetach.js';
import { createRenderPackageLoader } from '../src/render/renderPackageLoader.js';
import { assembleRenderPackageRecord, prepareRenderPackageBlueprint } from '../src/render/assetLoader.js';
import { lookupAsset } from '../src/render/assetIndex.js';
import { instantiatePackagedPrimitives, optimizeStaticBatchesForRoot } from '../src/render/visualFactory.js';
import { batchPackagedPropOpaqueMeshes } from '../src/render/scenarioPropBatching.js';

function fixture() {
  resetPackageDetachManifestsForTests();
  clearStaticBatchGeometryCacheForTests();
  const geometry = new THREE.BoxGeometry(2, 4, 6);
  // Runtime preparation can install the illustrated alias before the detach manifest is built.
  // The raw verified donor decoder does not install that runtime-only shader alias.
  geometry.setAttribute('sfHullPosition', geometry.getAttribute('position'));
  createPackageDetachManifest({ contentHash: 'fixture.lane-beacon', resources: [geometry] }, {
    redecode: async () => new THREE.BoxGeometry(2, 4, 6), collectResources: donor => [donor],
  });
  return geometry;
}

test('GPU retirement preserves the position keep-set through a shader attribute alias', () => {
  const geometry = fixture();
  const position = geometry.attributes.position;
  const positions = [...position.array], index = [...geometry.index.array];
  assert.equal(detachPackageGeometry(geometry, {}), true);
  assert.equal(geometry.attributes.normal.array.length, 0, 'ordinary CPU retirement still works');
  assert.equal(geometry.attributes.sfHullPosition, position);
  assert.deepEqual([...position.array], positions, 'the alias cannot empty the kept position record');
  assert.deepEqual([...geometry.index.array], index);
});

test('registration moves an interleaved hull alias with its kept position record', () => {
  resetPackageDetachManifestsForTests();
  const geometry = new THREE.BufferGeometry();
  const data = new THREE.InterleavedBuffer(new Float32Array([
    0, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 1,
  ]), 6);
  geometry.setAttribute('position', new THREE.InterleavedBufferAttribute(data, 3, 0));
  geometry.setAttribute('normal', new THREE.InterleavedBufferAttribute(data, 3, 3));
  geometry.setAttribute('sfHullPosition', geometry.attributes.position);
  createPackageDetachManifest({ contentHash: 'fixture.interleaved-layout', resources: [geometry] }, {
    redecode: async () => geometry, collectResources: donor => [donor],
  });
  detachPackageGeometry(geometry, {});
  assert.equal(data.array.length, 0, 'the obsolete shared buffer still retires');
  assert.equal(geometry.attributes.sfHullPosition, geometry.attributes.position);
  assert.deepEqual([...geometry.attributes.sfHullPosition.array], [0, 0, 0, 1, 0, 0, 0, 1, 0]);
});

test('a later stepped batch refills exact authored attributes under a bounded CPU read lease', async () => {
  const geometry = fixture();
  const positions = [...geometry.attributes.position.array];
  const normals = [...geometry.attributes.normal.array], uv = [...geometry.attributes.uv.array];
  detachPackageGeometry(geometry, {});
  const release = retainPackageGeometryCpu([geometry, geometry]);
  try {
    const refill = await rehydrateDetachedGeometries([geometry]);
    assert.deepEqual(refill.errors, []);
    assert.equal(refill.geometries, 1);
    assert.equal(detachPackageGeometry(geometry, {}), false, 'a residency pass cannot retire an active CPU read');
    const iterator = buildStaticBatchGeometrySteps({ tags: {}, urls: new Set(['lane-beacon.glb']), entries: [{
      record: { url: 'lane-beacon.glb' }, primitive: { name: 'LOD0_Warning', geometry, matrix: new THREE.Matrix4() },
      partMatrix: new THREE.Matrix4().makeTranslation(7, 3, -4),
    }] }, { preserveIndexedGeometry: true });
    let step = iterator.next(); while (!step.done) { await Promise.resolve(); step = iterator.next(); }
    const batch = step.value;
    assert.ok(batch.attributes.position.array.every(Number.isFinite));
    assert.deepEqual([...batch.attributes.position.array], positions.map((value, i) => value + [7, 3, -4][i % 3]));
    assert.deepEqual([...batch.attributes.normal.array], normals, 'authored normals survive the CPU handoff');
    assert.deepEqual([...batch.attributes.uv.array], uv, 'authored texture coordinates survive the CPU handoff');
    assert.deepEqual([...geometry.attributes.position.array], positions, 'source placement remains immutable');
    batch.dispose();
  } finally { release(); release(); }
  assert.equal(detachPackageGeometry(geometry, {}), true, 'retirement resumes when composition releases its lease');
});

test('refill invalidates the old upload stamp before a shared instance admission retries retirement', async () => {
  const geometry = fixture();
  geometry.userData.spacefaceGpuResident = true;
  detachPackageGeometry(geometry, {});
  await rehydrateDetachedGeometries([geometry]);
  const source = new THREE.InstancedMesh(geometry, new THREE.MeshStandardMaterial(), 1);
  const pending = collectUnresidentInstancedDrawables([source]);
  assert.deepEqual(pending, [source], 'the new attribute versions require a real upload');
  assert.ok(geometry.attributes.normal.array.length > 0, 'stamp skip cannot empty refilled normals');
  assert.ok(geometry.attributes.uv.array.length > 0, 'stamp skip cannot empty refilled texture coordinates');
  source.material.dispose();
});

async function loadShippedFlightPackage(key) {
  const binding = lookupAsset(key);
  assert.ok(binding, `shipping asset index has a row for ${key}`);
  const metadata = JSON.parse(await readFile(binding.metadataUrl, 'utf8'));
  const bytes = await readFile(binding.releaseGlb);
  await MeshoptDecoder.ready;
  const loadGlb = () => {
    const parser = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    parser.register(({ json }) => ({
      name: 'static-batch-test-materials',
      loadMaterial(index) {
        const surface = (json.materials || [])[index] || {};
        const material = new THREE.MeshStandardMaterial({
          transparent: surface.alphaMode === 'BLEND',
          alphaTest: surface.alphaMode === 'MASK' ? surface.alphaCutoff ?? 0.5 : 0,
          side: surface.doubleSided ? THREE.DoubleSide : THREE.FrontSide,
        });
        material.name = surface.name || '';
        return Promise.resolve(material);
      },
    }));
    return parser.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  };
  const loader = createRenderPackageLoader({
    residency: createAssetResidencyRegistry(),
    loadGlb,
    prepareDecoded: (decoded, pkg, _url, plan) => prepareRenderPackageBlueprint(binding, decoded, pkg, { plan }),
  });
  const loaded = await loader.load(metadata, {
    baseUrl: 'file:///packages/',
    expectedContentHash: binding.hash,
    expectedRuntimeHash: binding.runtimeHash || metadata.runtimeHash || null,
  });
  return { loader, loaded, binding, metadata };
}

function placeEntity(id, radius) {
  return {
    id, type: 'fx', alive: true, radius,
    data: { placeId: 'place_wasp_frag_bow', placeScale: 1, placeTargetRadius: radius },
  };
}

test('two flat static placements reuse package geometry, retire independently and skip duplicate merges', async () => {
  resetPackageDetachManifestsForTests();
  clearStaticBatchGeometryCacheForTests();
  const { loader, loaded, binding, metadata } = await loadShippedFlightPackage('wasp-frag-bow');
  try {
    const record = assembleRenderPackageRecord(loaded, binding.sourceUrl, binding.assetId, {
      flightStaticV3: binding.flightStaticV3,
    });
    assert.equal(record.flightStaticV3, true);
    const scene = new THREE.Scene();
    const ownerA = new THREE.Group(); ownerA.name = 'placement-owner-a'; ownerA.userData.kind = 'place';
    const ownerB = new THREE.Group(); ownerB.name = 'placement-owner-b'; ownerB.userData.kind = 'place';
    scene.add(ownerA, ownerB);
    const build = (entity, owner) => {
      const steps = buildPlacePropRootSteps(entity, record, scene, owner);
      let step = steps.next();
      while (!step.done) step = steps.next();
      return step.value.root;
    };
    const rootA = build(placeEntity('placement-a', 24), ownerA);
    const rootB = build(placeEntity('placement-b', 36), ownerB);
    const meshes = (root) => { const out = []; root.traverse(o => { if (o.isMesh) out.push(o); }); return out; };
    const meshA = meshes(rootA), meshB = meshes(rootB);
    assert.equal(meshA.length, loaded.prepared.primitives.length);
    assert.equal(meshB.length, loaded.prepared.primitives.length);
    assert.equal(rootA.userData.spacefaceFlightStaticV3, true);
    assert.equal(rootB.userData.spacefaceFlightStaticV3, true);
    assert.equal(rootA.userData.flightRenderPackage.route, 'flight-static-v3');
    const prepared = new Set(loaded.prepared.primitives.map(p => p.geometry));
    assert.ok(meshA.every(m => prepared.has(m.geometry)), 'placement A uses package geometry directly');
    assert.ok(meshB.every(m => prepared.has(m.geometry)), 'placement B uses package geometry directly');
    for (let i = 0; i < meshA.length; i++) {
      assert.strictEqual(meshA[i].geometry, meshB[i].geometry, 'placements share package geometry');
      assert.notStrictEqual(meshA[i].position, meshB[i].position, 'each placement owns its transform');
      assert.strictEqual(meshA[i].userData.spacefaceTags, loaded.prepared.primitives[i].tags,
        'authored tags propagate to the placement mesh');
      assert.strictEqual(meshB[i].userData.spacefaceTags, loaded.prepared.primitives[i].tags,
        'each placement keeps the authored tags');
    }
    assert.ok(Object.keys(meshA[0].userData).length > 0 && meshA[0].userData.spacefacePartUrl === record.url);
    // Placement scale is kept on the composed root and matches the authored runtime bounds.
    const scaleA = rootA.userData.authoredWorldScale;
    const boxA = new THREE.Box3().setFromObject(rootA);
    const expectedA = metadata.runtime.bounds.size.map(value => value * scaleA);
    const actualA = boxA.getSize(new THREE.Vector3()).toArray();
    assert.ok(actualA.every((value, i) => Math.abs(value - expectedA[i]) <= Math.max(0.05, expectedA[i] * 0.02)),
      'placement scale keeps the authored envelope');
    // Independent transforms: moving one placement's package root cannot move its sibling.
    rootA.updateMatrixWorld(true);
    rootB.updateMatrixWorld(true);
    const packageRootA = meshA[0].parent;
    const packageRootB = meshB[0].parent;
    assert.notStrictEqual(packageRootA, packageRootB, 'each placement owns its package root');
    const beforeB = meshB[0].matrixWorld.elements[12];
    const beforeA = meshA[0].matrixWorld.elements[12];
    packageRootB.position.x += 12;
    packageRootB.updateMatrixWorld(true);
    rootA.updateMatrixWorld(true);
    assert.equal(meshA[0].matrixWorld.elements[12], beforeA, 'sibling placement keeps its transform');
    assert.notEqual(meshB[0].matrixWorld.elements[12], beforeB, 'moved placement updates its own mesh');
    packageRootB.position.x -= 12;
    // Selectable LOD parts and attachments survive the flat route intact.
    const lodTags = new Set(meshB.map(mesh => mesh.userData.spacefaceTags?.lod).filter(Boolean));
    assert.deepEqual([...lodTags].sort(), ['lod0', 'lod1', 'lod2']);
    const markersByTag = new Map(loaded.prepared.markers.map(marker => [marker.name, marker.tags]));
    for (const anchor of metadata.anchors) {
      const object = rootB.getObjectByName(anchor.nodeName);
      assert.ok(object, `${anchor.nodeName} attachment exists`);
      assert.equal(object.userData.spacefaceSocket, true);
      const socketTags = markersByTag.get(anchor.nodeName);
      assert.equal(object.userData.role, socketTags?.socketRole || 'attachment');
      assert.deepEqual(object.userData.forward, socketTags?.socketForward || [1, 0, 0]);
    }
    const socketFeed = rootB.getObjectByName('SOCKET_Weapon_Front');
    assert.equal(socketFeed.userData.role, 'weapon');
    // Retire one placement: the shared package geometry and the other placement stay intact.
    const sample = meshB[0].geometry;
    const normalValues = [...sample.getAttribute('normal').array];
    const uvValues = [...sample.getAttribute('uv').array];
    disposeDetachedObject(rootA);
    assert.ok(meshB.every(m => prepared.has(m.geometry) && m.geometry.getAttribute('normal').array.length > 0),
      'retiring one placement leaves the shared package geometry intact');
    // Retire the CPU mirror (a proven context upload) and restore it from the immutable source.
    const renderer = { initTexture() {}, properties: new Map() };
    const detached = [];
    for (const geometry of prepared) {
      if (detachPackageGeometry(geometry, renderer)) detached.push(geometry);
    }
    assert.ok(detached.length > 0);
    const release = retainPackageGeometryCpu(detached);
    assert.equal(detachPackageGeometry(detached[0], renderer), false,
      'an outstanding CPU consumer blocks retirement');
    release();
    const refill = await rehydrateDetachedGeometries(detached);
    assert.deepEqual(refill.errors, []);
    assert.equal(refill.packages, 1, 'two placements refill through one package source');
    assert.equal(refill.geometries, detached.length, 'one valid refill restores every retired geometry');
    assert.equal(assertPackageGeometryRefillReady(detached, refill).ready, true);
    assert.ok(detached.every(g => !isPackageGeometryDetached(g)));
    assert.deepEqual([...sample.getAttribute('normal').array], normalValues, 'authored normals restored');
    assert.deepEqual([...sample.getAttribute('uv').array], uvValues, 'authored coordinates restored');
    const secondRefill = await rehydrateDetachedGeometries(detached);
    assert.equal(secondRefill.skipped, true, 'an attached package does not refill twice');
    assert.equal(secondRefill.geometries, 0);
    // Repeat collection and runtime merging must never touch the already-flat package range.
    const beforeMeshes = meshes(rootB).length;
    const beforeGeometries = new Set(meshes(rootB).map(mesh => mesh.geometry));
    optimizeStaticBatchesForRoot(rootB);
    batchPackagedPropOpaqueMeshes(rootB);
    assert.equal(meshes(rootB).length, beforeMeshes, 'flat package meshes are not re-merged');
    for (const mesh of meshes(rootB)) {
      assert.ok(beforeGeometries.has(mesh.geometry), 'flat package geometry stays on the package buffer');
      assert.notEqual(mesh.userData.staticMerge, true);
      assert.notEqual(mesh.userData.scenarioStaticBatch, true);
    }
    // The flat packaged-primitive producer shares the same route for props/rooms and skips merges.
    const prop = new THREE.Group();
    instantiatePackagedPrimitives(record, prop);
    const propMeshes = meshes(prop);
    assert.ok(propMeshes.length > 0);
    assert.equal(prop.userData.spacefaceFlightStaticV3, true);
    assert.ok(propMeshes.every(mesh => prepared.has(mesh.geometry)
      && mesh.userData.spacefaceFlightStaticLane === true));
    const propCount = propMeshes.length;
    batchPackagedPropOpaqueMeshes(prop);
    optimizeStaticBatchesForRoot(prop);
    assert.equal(meshes(prop).length, propCount, 'flat prop package avoids duplicate merges');
    // A room can request a cheaper LOD and mount it as its sole visible level.
    const lower = record.primitives.filter(p => p.tags.lod === 'lod1');
    const room = new THREE.Group();
    instantiatePackagedPrimitives({ ...record, primitives: lower.map(p => ({
      ...p, name: 'Chosen_' + p.name, tags: { ...p.tags, lod: 'lod0' },
    })) }, room);
    assert.deepEqual(meshes(room).map(mesh => mesh.name), lower.map(p => 'Chosen_' + p.name));
    assert.ok(meshes(room).every(mesh => mesh.userData.spacefaceTags.lod === 'lod0'));
    disposeDetachedObject(rootB);
  } finally {
    loader.dispose();
  }
});
