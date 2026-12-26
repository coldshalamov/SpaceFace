import test from 'node:test';
import assert from 'node:assert/strict';
import { statSync } from 'node:fs';
import {
  baseColorImageIndex, imageHash, normalImageIndex, primitiveCount, readRenderPackage,
} from './fixtures/render-package-surface.mjs';

test('ore container gives its mapped surfaces UVs and keeps its five packed primitives', () => {
  const container = readRenderPackage('ore-bulk-container');
  const { gltf } = container;
  const hull = gltf.materials.find((material) => material.name === 'Material_Hull');
  assert.ok(hull?.pbrMetallicRoughness.baseColorTexture);
  assert.equal(hull.extras.spacefaceUseScalarPbr, true);
  // The review replaced constant 1-px normal maps with real relief: a 1x1 KTX2 is a few dozen
  // bytes, so the authored normal must carry real image data.
  const normalIndex = normalImageIndex(gltf, 'Material_Hull');
  assert.notEqual(normalIndex, null, 'the hull carries the authored steel relief');
  // 3cb987de46 (December asset bank): maps ship as external _shared/images KTX2, not GLB
  // bufferViews — measure the carrier the package actually uses.
  const normalImage = gltf.images[normalIndex];
  const normalBytes = normalImage.bufferView != null
    ? gltf.bufferViews[normalImage.bufferView].byteLength
    : statSync(new URL(normalImage.uri,
      new URL('../assets/ships/release/render-packages/ore-bulk-container/', import.meta.url))).size;
  assert.ok(normalBytes > 1000, 'the hull normal is a real relief map, not a constant 1-pixel map');
  const baseIndex = baseColorImageIndex(gltf, 'Material_Hull');
  assert.ok(imageHash(container, baseIndex));
  let count = 0;
  const primitives = gltf.meshes.flatMap((mesh) => mesh.primitives.map((primitive) => ({ mesh, primitive })));
  for (const { primitive } of primitives) {
    if (primitive.material === undefined) continue; // COLLISION_HULL: geometry, not a rendered surface
    count++;
    const material = gltf.materials[primitive.material];
    if (material.pbrMetallicRoughness?.baseColorTexture) assert.notEqual(primitive.attributes.TEXCOORD_0, undefined, material.name);
  }
  assert.equal(count, 5);
  assert.deepEqual(primitives.filter(({ primitive }) => primitive.material === undefined).map(({ mesh }) => mesh.name),
    ['COLLISION_HULL'], 'only the collision proxy ships without a surface material');
});
