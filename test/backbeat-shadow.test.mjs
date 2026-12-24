import { FOUNDRY_SHOP_PRESS_IDS } from '../src/data/foundryArenaPlan.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { decodeShippedFoundryLightBake } from '../src/render/arenaSets/foundryLightBakeClient.js';
import {
  bakeFoundryLight, buildFoundryLightBakeSpec, hashFoundryLightBakeSpec,
} from '../src/render/arenaSets/foundryLightBake.js';
import { createFoundryStoredLight } from '../src/render/arenaSets/foundryStoredLightMaterial.js';

function texel(bake, x, z) {
  const ix = Math.floor((x - bake.minX) * bake.width / (bake.maxX - bake.minX));
  const iz = Math.floor((z - bake.minZ) * bake.height / (bake.maxZ - bake.minZ));
  const index = (iz * bake.width + ix) * 4;
  return bake.layers.subarray(index, index + 4);
}

const bounds = { minX: -240, minZ: -240, maxX: 240, maxZ: 240, texelWu: 10, directionTexelWu: 20 };
const lamps = [{ layer: 0, x: 0, z: 0, radius: 200, strength: 1 }];
const feet = [{ x: 0, z: 0, halfX: 20, halfZ: 10 }];

test('the bake anchors a foot in world XZ: alpha ramps up from the footprint, RGB and direction unchanged', () => {
  const baked = bakeFoundryLight({ ...bounds, lamps, occluders: [], feet });
  const plain = bakeFoundryLight({ ...bounds, lamps, occluders: [] });
  const alpha = (bake, x, z) => texel(bake, x, z)[3];

  assert.ok(alpha(baked, 0, 0) < 128, 'inside the footprint the close-in occlusion is strong');
  assert.ok(alpha(baked, 0, 0) < alpha(baked, 25, 0), 'occlusion eases just outside the edge');
  assert.ok(alpha(baked, 25, 0) < alpha(baked, 35, 0), 'and keeps easing outward');
  assert.equal(alpha(baked, 100, 100), 255, 'away from the foot there is no term');
  assert.equal(alpha(plain, 0, 0), 255, 'a spec without feet keeps the old constant alpha');

  for (let i = 0; i < baked.layers.length; i += 4) {
    assert.deepEqual(
      Array.from(baked.layers.subarray(i, i + 3)),
      Array.from(plain.layers.subarray(i, i + 3)),
      'feet change no stored light anywhere else',
    );
  }
  assert.deepEqual(baked.direction, plain.direction, 'the direction field the floor marks read is untouched');
});

test('the real hall spec carries both presses\u2019 feet and they are part of the bake identity', () => {
  const spec = buildFoundryLightBakeSpec();
  assert.equal(spec.feet.length, 2 * (2 + FOUNDRY_SHOP_PRESS_IDS.length), 'two columns per press: the start press, the crusher and the press shop');
  const at = (x, z) => spec.feet.find(foot => foot.x === x && foot.z === z);
  assert.deepEqual(at(-54, 430), { x: -54, z: 430, halfX: 8, halfZ: 38 });
  assert.deepEqual(at(54, 430), { x: 54, z: 430, halfX: 8, halfZ: 38 });
  assert.deepEqual(at(348, -54), { x: 348, z: -54, halfX: 38, halfZ: 8 });
  assert.deepEqual(at(348, 54), { x: 348, z: 54, halfX: 38, halfZ: 8 });

  const without = structuredClone(spec);
  delete without.feet;
  assert.notEqual(hashFoundryLightBakeSpec(without), hashFoundryLightBakeSpec(spec),
    'a bake without the feet hashes differently, so the shipped hall bake is regenerated, not silently reused');
});

test('the shipped floor texture anchors the four columns and keeps both playing lanes clear', async t => {
  const spec = buildFoundryLightBakeSpec();
  const manifest = JSON.parse(readFileSync(new URL('../assets/background/foundry-light-bake.json', import.meta.url)));
  const bytes = readFileSync(new URL('../assets/background/foundry-light-bake.bin', import.meta.url));
  const bake = await decodeShippedFoundryLightBake(manifest, bytes, hashFoundryLightBakeSpec(spec), spec);
  const lighting = createFoundryStoredLight(bake, texture => {
    t.after(() => texture.dispose());
    return texture;
  });
  const layers = lighting.uniforms.foundryLayers.value.image.data;
  const alpha = (x, z) => texel({ ...bake, layers }, x, z)[3];
  for (const { x, z, halfX, halfZ } of spec.feet) {
    assert.ok(alpha(x, z) < 128);
    const lip = halfX < halfZ ? alpha(x + halfX + 5, z) : alpha(x, z + halfZ + 5);
    assert.ok(lip > 128 && lip < 200);
  }
  assert.equal(alpha(0, 430), 255);
  assert.equal(alpha(348, 0), 255);
});
