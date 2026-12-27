import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';
import { buildPlacePropRootSteps } from '../src/render/partsLibrary.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { createRenderPackageLoader } from '../src/render/renderPackageLoader.js';
import { prepareRenderPackageBlueprint, assembleRenderPackageRecord } from '../src/render/assetLoader.js';
import { lookupAsset } from '../src/render/assetIndex.js';
import { clearStaticBatchGeometryCacheForTests, releaseStaticBatchGeometryTree } from '../src/render/staticBatchGeometryCache.js';
import { syncShadowCasterPolicy } from '../src/render/shadowCasterPolicy.js';
import { collectPotentialShadowCastSubjects, collectPotentialShadowCastSubjectsSteps,
  withheldDepthCasterProvablyDead } from '../src/render/residencyManager.js';

test('Helios batches matching flight-static depth lanes per LOD without changing color geometry', async t => {
  const dir = new URL('../assets/ships/release/render-packages/helios-trade-hub/', import.meta.url);
  const metadata = JSON.parse(readFileSync(new URL('render-package.json', dir)));
  const binding = lookupAsset(metadata.assetId);
  const bytes = readFileSync(new URL(metadata.render.uri, dir));
  const parser = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  // Use the shipped triangles and transforms. Omit texture fetches on the headless depth path.
  parser.register(({ json }) => ({
    name: 'headless-depth',
    loadMaterial(index) {
      const surface = json.materials[index];
      return Promise.resolve(new THREE.MeshStandardMaterial({
        transparent: surface.alphaMode === 'BLEND',
        alphaTest: surface.alphaMode === 'MASK' ? surface.alphaCutoff ?? 0.5 : 0,
        side: surface.doubleSided ? THREE.DoubleSide : THREE.FrontSide,
      }));
    },
  }));
  const loader = createRenderPackageLoader({
    loadGlb: () => parser.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), ''),
    prepareDecoded: (decoded, meta, _, plan) => prepareRenderPackageBlueprint(binding, decoded, meta, { plan }),
  });
  t.after(() => loader.dispose());
  await assert.rejects(loader.load(metadata, { expectedContentHash: binding.hash, expectedRuntimeHash: '0'.repeat(64) }),
    /runtime trust-anchor mismatch/);
  const decodeAt = performance.now();
  const pkg = await loader.load(metadata, { expectedContentHash: binding.hash, expectedRuntimeHash: binding.runtimeHash });
  const record = assembleRenderPackageRecord(pkg, binding.sourceUrl, metadata.assetId, binding);
  const entity = { id: 4, type: 'station', radius: 80,
    data: { stationId: 'station_helios', placeId: 'place_station_trade_hub', placeScale: 1 } };
  const decodedAt = performance.now();
  const build = () => {
    const boundary = new THREE.Group();
    boundary.userData.kind = 'station';
    const steps = buildPlacePropRootSteps(entity, record, new THREE.Scene(), boundary);
    let result;
    do { result = steps.next(); } while (!result.done);
    const { root } = result.value;
    t.after(() => releaseStaticBatchGeometryTree(root));
    return root;
  };
  t.after(() => clearStaticBatchGeometryCacheForTests());
  const root = build();
  const boundAt = performance.now();
  const { sources, drawables } = root.userData.stationOpaqueDepthPrepass;
  assert.ok(drawables < sources, `expected fewer draws than ${sources} large surfaces, got ${drawables}`);
  const depth = [], surfaces = [];
  root.traverse(node => {
    if (node.userData.spacefaceDepthPrepass) depth.push(node);
    else if (node.isMesh && node.userData.spacefaceTags?.lod) surfaces.push(node);
  });
  assert.equal(surfaces.length, metadata.runtime.primitives.length);
  const potential = collectPotentialShadowCastSubjects(root);
  const staged = collectPotentialShadowCastSubjectsSteps(root);
  let step;
  do { step = staged.next(); } while (!step.done);
  assert.deepEqual(new Set(step.value), new Set(potential));
  for (const lod of ['lod0', 'lod1', 'lod2']) {
    root.userData.updateLod(lod);
    syncShadowCasterPolicy(root, lod, { allowCast: true });
    const current = depth.filter(mesh => mesh.visible);
    assert.ok(current.length > 0);
    assert.ok(current.every(mesh => mesh.userData.spacefaceTags.lod === lod && !mesh.material.colorWrite));
    const depthPositions = current.map(mesh => mesh.geometry.attributes.position);
    assert.ok(depthPositions.every(position => position.normalized && position.array instanceof Int16Array));
    assert.ok(current.some(mesh => !pkg.resources.includes(mesh.geometry)), 'a combined buffer serves this LOD');
    root.updateMatrixWorld(true);
    for (const mesh of current) {
      assert.equal(mesh.receiveShadow, false, 'a depth-only pass has no light receiver');
      assert.equal(mesh.castShadow, potential.includes(mesh));
      const targets = surfaces.filter(leaf => leaf.userData.spacefaceTags.lod === lod
        && leaf.matrixWorld.equals(mesh.matrixWorld) && !leaf.material.transparent
        && !!leaf.userData.spacefaceShadowBatched === mesh.castShadow
        && !leaf.material.alphaTest && leaf.material.depthWrite && leaf.material.opacity === 1
        && leaf.geometry.boundingSphere?.radius * leaf.matrixWorld.getMaxScaleOnAxis() >= 40);
      let cursor = 0;
      const geometry = mesh.geometry;
      for (const leaf of targets) {
        assert.equal(leaf.castShadow, !mesh.castShadow);
        assert.equal(leaf.receiveShadow, true, 'the lit surface still receives shadows');
        assert.equal(potential.includes(leaf), !mesh.castShadow);
        assert.equal(withheldDepthCasterProvablyDead(leaf, root), mesh.castShadow);
        const source = leaf.geometry;
        for (const i of [0, source.index.count >> 1, source.index.count - 1]) {
          const original = source.index.getX(i), copied = geometry.index.getX(cursor + i);
          assert.deepEqual(new THREE.Vector3().fromBufferAttribute(geometry.attributes.position, copied),
            new THREE.Vector3().fromBufferAttribute(source.attributes.position, original));
        }
        cursor += source.index.count;
      }
      assert.equal(geometry.index.count, cursor, 'all selected triangles retained');
    }
    const shown = surfaces.filter(mesh => mesh.visible);
    const opaque = shown.filter(mesh => !mesh.material.transparent && mesh.material.depthWrite &&
      mesh.material.opacity >= 1 && mesh.material.blending === THREE.NormalBlending);
    const casters = [...shown, ...current].filter(mesh => mesh.castShadow);
    const triangles = rows => rows.reduce((sum, mesh) => sum + mesh.geometry.index.count / 3, 0);
    assert.equal(triangles(casters), triangles(opaque), 'shadow geometry covers the entire opaque silhouette once');
    assert.ok(casters.length < opaque.length);
    t.diagnostic(`${lod} · ${shown.length} color, ${current.length} depth, ${opaque.length + current.length} → ${casters.length} shadow draws, ${triangles(casters)} caster triangles`);
    syncShadowCasterPolicy(root, lod, { allowCast: false });
    assert.ok(casters.every(mesh => !mesh.castShadow), 'leaving the local shadow box disables all cast lanes');
  }
  // Re-enter after a GPU upload released the package's CPU attribute arrays. A second
  // bind must not rebuild the depth buffer or silently expand back to one draw per source.
  const oldArrays = new Map();
  for (const mesh of surfaces) {
    const { index, attributes: { position } } = mesh.geometry;
    for (const attr of [index, position.data || position]) {
      if (oldArrays.has(attr)) continue;
      oldArrays.set(attr, attr.array);
      attr.array = new attr.array.constructor(0);
    }
  }
  const againAt = performance.now();
  const again = build();
  const reboundAt = performance.now();
  for (const [attr, array] of oldArrays) attr.array = array;
  const nextDepth = [];
  again.traverse(node => { if (node.userData.spacefaceDepthPrepass) nextDepth.push(node); });
  assert.equal(nextDepth.length, depth.length);
  for (const [i, mesh] of nextDepth.entries()) assert.equal(mesh.geometry, depth[i].geometry);
  for (const anchor of metadata.anchors) {
    const marker = metadata.runtime.markers.find(entry => entry.name === anchor.nodeName);
    assert.deepEqual(again.getObjectByName(anchor.nodeName).position.toArray(), marker.matrix.slice(12, 15));
  }
  t.diagnostic(`Helios ${bytes.length} bytes, geometry decode ${(decodedAt - decodeAt).toFixed(2)} ms, bind ${(boundAt - decodedAt).toFixed(2)} ms, rebind ${(reboundAt - againAt).toFixed(2)} ms`);
});

// Compare against an independently rebuilt live fallback, including every index in every sector.
test('the shipped Foundry matches its current room and reuses only immutable vertex data', async t => {
  const { cookFoundryProps } = await import('../scripts/bake-foundry-props.mjs');
  const { decodeFoundryProps } = await import('../src/render/arenaSets/foundryPropBake.js');
  const { bindFoundryStaticGeometry } = await import('../src/render/arenaSets/foundryStaticIndexPrefix.js');
  const { foundryPropJobs, foundryStaticKey, foundryProductKey } = await import('../src/render/arenaSets/foundrySet.js');
  const jobs = foundryPropJobs();
  const { products } = await import('../scripts/fresh.mjs');
  const packed = products.find(row => row.id === 'foundry-props');
  for (const file of new Set(jobs.map(job => job[0]))) {
    const kit = lookupAsset(`assets/ships/release/parts/places/${file}.glb`);
    assert.ok(packed.inputs.includes(kit.releaseGlb) && packed.inputs.includes(kit.metadataUrl), file);
  }
  const key = foundryProductKey(foundryStaticKey(new Set(jobs.map(job => job[0]))), jobs);
  const data = readFileSync(new URL('../assets/background/foundry-props.bin', import.meta.url));
  const start = performance.now();
  const product = await decodeFoundryProps(key, data);
  assert.ok(product);
  const decoded = performance.now();
  const room = bindFoundryStaticGeometry(product);
  const bound = performance.now();
  const { geometry } = await cookFoundryProps();
  const rebuilt = performance.now();
  assert.deepEqual(room.boundingBox, geometry.boundingBox);
  assert.deepEqual(room.boundingSphere, geometry.boundingSphere);
  assert.deepEqual(product.userData.foundrySectors, geometry.userData.foundrySectors);
  // Avoid formatting a million floats on the first differing byte.
  const bytes = a => Buffer.from(a.buffer, a.byteOffset, a.byteLength);
  assert.ok(bytes(room.index.array).equals(bytes(geometry.index.array)), 'sector indices');
  assert.ok(room.index.array !== product.index.array, 'each camera owns its index prefix');
  for (const name of ['position', 'normal', 'color']) {
    const actual = room.attributes[name].array;
    assert.ok(actual === product.attributes[name].array, name + ' should be shared');
    assert.ok(bytes(actual).equals(bytes(geometry.attributes[name].array)), name);
  }
  assert.equal(await decodeFoundryProps(key + 'changed', data), null);
  data[data.length - 1] ^= 1;
  assert.equal(await decodeFoundryProps(key, data), null);
  t.diagnostic(`Foundry ${data.length} bytes, decode ${(decoded - start).toFixed(1)} ms, bind ${(bound - decoded).toFixed(1)} ms, rebuild ${(rebuilt - bound).toFixed(1)} ms`);
});
