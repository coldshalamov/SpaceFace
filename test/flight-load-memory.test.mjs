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

const MB = 1024 * 1024;

// An RGBA8 picture without mips: width * height * 4 bytes, each call a distinct allocation.
function picture(width, height) {
  const map = new THREE.Texture({ width, height });
  map.generateMipmaps = false;
  return map;
}

test('pressure reclaims unused stock first, then admits and counts excess instead of refusing', t => {
  const warn = t.mock.method(console, 'warn', () => {});
  const stock = {};
  let attempts = 0;
  const budget = flightTextureBudgetFactory({ tier: 'integrated' }, 'low', () => {
    attempts++;
    budget.release(stock);
  })();
  const big = () => picture(8192, 8192);
  const first = big();
  budget.reserve(stock, first);
  assert.equal(budget.used, 256 * MB);
  // The same texture under a second sampler-variant slot is the same allocation: charged once,
  // and freed only when its last slot releases.
  const variant = {};
  budget.reserve(variant, first);
  assert.equal(budget.used, 256 * MB);
  budget.release(variant);
  assert.equal(budget.used, 256 * MB);
  // A distinct texture would exceed the low limit, so reclaim frees the stock slot first.
  budget.reserve({}, big());
  assert.equal(attempts, 1);
  assert.equal(budget.used, 256 * MB);
  assert.equal(budget.overBudget, 0);
  assert.equal(warn.mock.callCount(), 0);
  // Nothing is left to free: the next two go past the limit and are admitted all the same.
  budget.reserve({}, big());
  const last = big();
  budget.reserve({}, last);
  assert.equal(budget.used, 768 * MB);
  assert.equal(budget.used, budget.peak);
  assert.equal(budget.overBudget, 2);
  assert.equal(attempts, 3, 'each of those is more than 64 MB on its own, so each walks first');
  assert.equal(warn.mock.callCount(), 1);
  assert.match(warn.mock.calls[0].arguments[0], /256\.0 MB used, 256\.0 MB asked, 384\.0 MB allowed/);
  // A second slot on an admitted picture adds nothing, so it is not another pass of the limit.
  budget.reserve({}, last);
  assert.equal(budget.overBudget, 2);
});

test('a reclaim that was not enough waits for 64 MB of growth before it walks again', t => {
  const warn = t.mock.method(console, 'warn', () => {});
  let attempts = 0;
  const budget = flightTextureBudgetFactory({ tier: 'integrated' }, 'low', () => { attempts++; })();
  const first = {};
  budget.reserve(first, picture(8192, 8192));
  budget.reserve({}, picture(8192, 4096));
  assert.equal(budget.used, budget.limit);
  assert.equal(attempts, 0);
  // A hundred small pictures over the limit, 25 MB together.
  for (let i = 0; i < 100; i++) budget.reserve({}, picture(256, 256));
  assert.equal(attempts, 1);
  assert.equal(budget.overBudget, 100);
  assert.equal(warn.mock.callCount(), 1);
  budget.reserve({}, picture(4096, 2048));
  assert.equal(attempts, 1);
  budget.reserve({}, picture(2048, 2048));
  assert.equal(attempts, 2, 'the picture that makes 64 MB of growth walks again, before it goes in');
  // A large release lowers the mark: growth counts from the low point, not the old high one.
  budget.release(first);
  budget.reserve({}, picture(8192, 4096));
  assert.equal(attempts, 2);
  budget.reserve({}, picture(8192, 4096));
  assert.equal(attempts, 3);
});

test('a dip and refill, or one big picture, does not put off the next walk', t => {
  t.mock.method(console, 'warn', () => {});
  let attempts = 0;
  const budget = flightTextureBudgetFactory({ tier: 'integrated' }, 'low', () => { attempts++; })();
  const dips = {};
  const slack = {};
  budget.reserve({}, picture(8192, 8192));
  budget.reserve({}, picture(8192, 2048));
  budget.reserve(dips, picture(4096, 4096));
  budget.reserve(slack, picture(2048, 2048));
  assert.equal(budget.used, 400 * MB);
  assert.equal(attempts, 1);
  // 64 MB leaves and 64 MB comes back: that is 64 MB of growth from the low point.
  budget.release(dips);
  budget.reserve({}, picture(4096, 4096));
  assert.equal(attempts, 2);
  // A later dip must not hide the next big picture from the walk either.
  budget.release(slack);
  budget.reserve({}, picture(8192, 8192));
  assert.equal(attempts, 3);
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
