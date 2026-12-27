// SHIFT-33 · Worked stone: a mined/broken chunk (data.isChunk, stamped by the mining
// split in systems/mining.js and rupture fragments in systems/environmentMaterials.js)
// wears a lighter fresh-broken mineral face, while intact rock keeps its HEAD hash-picked
// variant (hashId(id) % 5) untouched. The five intact instance-pool buckets stay
// separate from the shared geometry and material of the corresponding cuts.

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  preloadRockSurfaceLibrary,
  rockSurfaceSpecForEntity,
  ROCK_SURFACE_FRESH_BROKEN_SPEC,
  ROCK_SURFACE_VARIANTS,
} from '../src/render/rockSurfaceLibrary.js';
import { createVisualFactory } from '../src/render/visualFactory.js';

function stubTexture() {
  return { userData: {}, repeat: { set() {} }, wrapS: 0, wrapT: 0 };
}

await preloadRockSurfaceLibrary(null, { loadTexture: async () => stubTexture() });

// HEAD hashId (visualFactory.js pre-change): FNV-1a over String(id).
function headVariant(id) {
  let h = 2166136261;
  const s = String(id);
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0) % 5;
}

const luminance = (tint) => 0.2126 * tint[0] + 0.7152 * tint[1] + 0.0722 * tint[2];

test('SHIFT-33: the fresh-broken spec is a lighter, smoother face than every intact variant', () => {
  const fresh = ROCK_SURFACE_FRESH_BROKEN_SPEC;
  assert.ok(fresh, 'fresh-broken spec exists');
  assert.equal(fresh.name, 'fresh-broken');
  assert.equal(ROCK_SURFACE_VARIANTS.length, 5, 'intact geometry-coupled table stays five');
  const freshLuma = luminance(fresh.tint);
  for (const variant of ROCK_SURFACE_VARIANTS) {
    assert.ok(freshLuma > luminance(variant.tint), `fresh tint ${fresh.tint} lighter than intact ${variant.tint}`);
    assert.ok(fresh.roughness < variant.roughness, 'fresh face is smoother than intact rock');
    assert.ok(fresh.aoIntensity < variant.aoIntensity, 'fresh face carries less recess AO than intact rock');
  }
  // Same material roles as the intact specs — no new response dimensions.
  assert.deepEqual(Object.keys(fresh).sort(), ['aoIntensity', 'name', 'normalScale', 'roughness', 'tint']);
});

test('SHIFT-33: entity selector keeps the HEAD hash path for intact rock and branches chunks', () => {
  for (const id of ['shift33-rock-a', 'shift33-rock-b', 'ast_9001', 42, 7]) {
    const intact = { id, type: 'asteroid', data: { typeId: 'ast_common_rock' } };
    const chunk = { id, type: 'asteroid', data: { typeId: 'ast_common_rock', isChunk: true } };
    assert.equal(rockSurfaceSpecForEntity(intact, headVariant(id)), ROCK_SURFACE_VARIANTS[headVariant(id)],
      `intact ${id} keeps HEAD variant ${headVariant(id)}`);
    assert.equal(rockSurfaceSpecForEntity(chunk, headVariant(id)), ROCK_SURFACE_FRESH_BROKEN_SPEC,
      `chunk ${id} selects the fresh-broken spec`);
    assert.equal(rockSurfaceSpecForEntity({ id, data: {} }, headVariant(id)), ROCK_SURFACE_VARIANTS[headVariant(id)]);
    assert.equal(rockSurfaceSpecForEntity({ id }, headVariant(id)), ROCK_SURFACE_VARIANTS[headVariant(id)]);
  }
});

test('SHIFT-33: factory-built chunks share a cut face without changing the intact variant', () => {
  const originalDocument = globalThis.document;
  globalThis.document = { createElement: () => ({ getContext: () => ({
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    putImageData() {},
  }) }) };
  try {
    const factory = createVisualFactory();
    const id = 'shift33-rock-a';
    const rock = (data) => ({ id, type: 'asteroid', radius: 16, pos: { x: 0, y: 0, z: 0 }, data });
    const intactRoot = factory.build(rock({ typeId: 'ast_common_rock' }));
    const chunkRoot = factory.build(rock({ typeId: 'ast_common_rock', isChunk: true }));
    const intactBody = intactRoot.userData.asteroidBody;
    const chunkBody = chunkRoot.userData.asteroidBody;
    const intactSpec = ROCK_SURFACE_VARIANTS[headVariant(id)];

    const otherId = 'shift33-rock-d';
    assert.equal(headVariant(otherId), headVariant(id));
    const another = factory.build({
      ...rock({ typeId: 'ast_common_rock', isChunk: true }), id: otherId, radius: 5,
    }).userData.asteroidBody;
    assert.equal(chunkBody.geometry.userData.spacefaceGeology.variantIndex, headVariant(id));
    assert.equal(intactBody.geometry.userData.spacefaceGeology.variantIndex, headVariant(id));
    assert.notEqual(chunkBody.geometry, intactBody.geometry, 'fresh cleavage is physical');
    assert.equal(another.geometry, chunkBody.geometry, 'same cut at a different radius reuses the shared mesh');
    assert.equal(another.material, chunkBody.material);
    assert.equal(another.scale.x, 5);
    assert.notEqual(chunkBody.material, intactBody.material, 'chunk binds its own fresh-broken material');

    assert.ok(Math.abs(intactBody.material.roughness - intactSpec.roughness) < 1e-6);
    assert.ok(Math.abs(intactBody.material.aoMapIntensity - intactSpec.aoIntensity) < 1e-6);
    assert.ok(Math.abs(chunkBody.material.roughness - ROCK_SURFACE_FRESH_BROKEN_SPEC.roughness) < 1e-6,
      'chunk material roughness is the fresh-broken spec');
    assert.ok(Math.abs(chunkBody.material.aoMapIntensity - ROCK_SURFACE_FRESH_BROKEN_SPEC.aoIntensity) < 1e-6,
      'chunk material AO is the fresh-broken spec');
    assert.ok(chunkBody.material.color.r > intactBody.material.color.r, 'mined face reads lighter (r)');
    assert.ok(chunkBody.material.color.g > intactBody.material.color.g, 'mined face reads lighter (g)');
    assert.ok(chunkBody.material.color.b > intactBody.material.color.b, 'mined face reads lighter (b)');
    assert.ok(chunkBody.material.normalScale.x > intactBody.material.normalScale.x,
      'fresh face answers with a crisper normal than the intact variant');

    // Pool safety: intact rock claims its variant bucket; chunk material must not, so the
    // instance pool keys it by geometry+material instead of poisoning a five-variant bucket.
    assert.equal(intactBody.userData.asteroidInstanceTypeId, 'ast_common_rock');
    assert.equal(intactBody.userData.asteroidInstanceVariant, headVariant(id));
    assert.equal(chunkBody.userData.asteroidInstanceTypeId, undefined);
    assert.equal(chunkBody.userData.freshBrokenRock, true);

    // A triplanar material is shared by whole and split bodies. Breaking that
    // geometry key would increase the number of draws in substance fields.
    for (const extra of [{ tint: 0x657384 }, { substance: 'ice' }]) {
      const data = { typeId: 'ast_common_rock', ...extra };
      const whole = factory.build(rock(data)).userData.asteroidBody;
      const shard = factory.build(rock({ ...data, isChunk: true })).userData.asteroidBody;
      assert.equal(shard.geometry, whole.geometry);
      assert.equal(shard.material, whole.material);
    }
  } finally {
    globalThis.document = originalDocument;
  }
});
