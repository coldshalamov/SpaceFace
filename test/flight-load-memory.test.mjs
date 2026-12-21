import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from '../vendor/three.module.js';
import {
  collectAsteroidInstancePoolRoots, createAsteroidInstancePool,
  disposeAsteroidInstancePool, warmAsteroidInstanceVariants, warmAsteroidInstanceKeys,
} from '../src/render/instanceLayer/instanceLayer.js';
import {
  flightTextureBudgetFactory, prepareStartupGeometryResidency,
} from '../src/render/residencyManager.js';

test('the field and reserve use the same physical rock buffers across admissions', async t => {
  const scene = new THREE.Scene();
  const pool = createAsteroidInstancePool(scene);
  t.after(() => disposeAsteroidInstancePool(pool));
  const geometry = new THREE.IcosahedronGeometry();
  const stock = { variant: 0, geometry, material: new THREE.MeshStandardMaterial() };
  const key = { key: 'ore', geometry, material: new THREE.MeshStandardMaterial() };
  warmAsteroidInstanceVariants(pool, [stock], [800]);
  warmAsteroidInstanceKeys(pool, [key], new Map([['ore', 768]]));
  const roots = collectAsteroidInstancePoolRoots(pool);
  assert.equal(roots.length, 2);
  const buffers = [], instances = [];
  const renderer = {
    render() { assert.fail('direct upload cannot draw a placeholder'); },
    setRenderTarget() {}, getRenderTarget() { return null; },
    initGeometryBuffers(shared, work) {
      buffers.push(...shared);
      instances.push(...work.map(item => item.object));
    },
  };
  const cook = () => prepareStartupGeometryResidency(renderer, [scene, ...roots], {
    includeEmpty: true, geometryBatchDrawables: 1, yieldToMain() {},
  });
  await cook();
  await cook();
  assert.deepEqual(buffers, [geometry]);
  assert.equal(instances.length, 2);
  assert.ok(roots.every(mesh => instances.includes(mesh)));
  roots[0].instanceMatrix.needsUpdate = true;
  await cook();
  assert.equal(instances.length, 3);
  assert.equal(instances.at(-1), roots[0]);
  assert.equal(buffers.length, 1);
  roots[1].setColorAt(0, new THREE.Color(0xff0000));
  roots[1].instanceColor.needsUpdate = true;
  await cook();
  assert.equal(instances.length, 4);
  assert.equal(instances.at(-1), roots[1]);
});

test('preset reservations share physical slots, include targets and start fresh after restore', () => {
  assert.equal(flightTextureBudgetFactory({ tier: 'discrete' }, 'high'), null);
  const factory = flightTextureBudgetFactory({ tier: 'integrated' }, 'low');
  const budget = factory();
  const map = new THREE.DataTexture(new Uint8Array(16), 2, 2);
  const slot = {};
  budget.reserve(slot, map);
  budget.reserve(slot, map.clone());
  assert.equal(budget.used, 16);
  const target = new THREE.WebGLRenderTarget(64, 64, { depthBuffer: false });
  budget.reserve(target, target);
  assert.equal(budget.used, 16 + 64 * 64 * 4);
  budget.release(slot);
  budget.release(slot);
  assert.equal(budget.used, 64 * 64 * 4);
  budget.release(target);
  assert.equal(budget.used, 0);
  assert.ok(budget.peak > 0);
  assert.equal(factory().peak, 0);
});

test('pressure reclaims unused stock and refuses excess before changing the live ledger', () => {
  const stock = {};
  let attempts = 0;
  const budget = flightTextureBudgetFactory({ tier: 'integrated' }, 'low', () => {
    attempts++;
    budget.release(stock);
  })();
  const big = () => {
    const map = new THREE.Texture({ width: 8192, height: 8192 });
    map.generateMipmaps = false;
    return map;
  };
  const first = big();
  budget.reserve(stock, first);
  assert.equal(budget.used, 256 * 1024 * 1024);
  // The same texture under a second sampler-variant slot is the same allocation: charged once,
  // and freed only when its last slot releases.
  const variant = {};
  budget.reserve(variant, first);
  assert.equal(budget.used, 256 * 1024 * 1024);
  budget.release(variant);
  assert.equal(budget.used, 256 * 1024 * 1024);
  // A distinct texture would exceed the low limit, so reclaim frees the stock slot first.
  budget.reserve({}, big());
  assert.equal(attempts, 1);
  assert.equal(budget.used, 256 * 1024 * 1024);
  assert.throws(() => budget.reserve({}, big()), { code: 'SF_TEXTURE_BUDGET' });
  assert.equal(budget.used, budget.peak);
  assert.ok(budget.peak <= budget.limit);
});

test('unrecognised formats charge at RGBA8 cost, not the old x16/x32 bound', () => {
  const budget = flightTextureBudgetFactory({ tier: 'integrated' }, 'low')();
  const plain = new THREE.Texture({ width: 1024, height: 1024 });
  plain.format = 0xdead;
  plain.generateMipmaps = false;
  budget.reserve({}, plain);
  assert.equal(budget.used, 1024 * 1024 * 4);
  const mipmapped = new THREE.Texture({ width: 1024, height: 1024 });
  mipmapped.format = 0xdead;
  mipmapped.generateMipmaps = true;
  budget.reserve({}, mipmapped);
  assert.equal(budget.used, 1024 * 1024 * 4 + Math.ceil(1024 * 1024 * 16 / 3));
});
