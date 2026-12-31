import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createGpuParticlePool } from '../src/render/vfx/gpuParticlePool.js';
import { createSpindleGeometry } from '../src/render/weapons/projectileGeometries.js';
import { BOLT_VARIANT } from '../src/render/weapons/recipes.js';
import { EnergyBoltPool } from '../src/render/weapons/energyBoltPool.js';
import { createDynamicBufferCoordinator, disposeDynamicBufferCoordinator } from '../src/render/dynamicBufferRanges.js';

test('all solid batches share one lit shader and release the shared atlas and buffers on a fresh mount', () => {
  const scene = new THREE.Scene();
  const coordinator = createDynamicBufferCoordinator(scene);
  const pool = createGpuParticlePool(scene, { fragments: true });
  const { atlas, families } = pool.fragments;
  const owners = families.map(f => f.owner);
  let disposed = 0;
  for (const page of [atlas.albedo, atlas.surface]) page.addEventListener('dispose', () => { disposed++; });
  const keys = new Set();
  for (const f of families) {
    const shader = { ...THREE.ShaderLib.standard, uniforms: {} };
    f.material.onBeforeCompile(shader);
    assert.ok(shader.vertexShader.includes('tumble * objectNormal'));
    assert.ok(shader.vertexShader.includes('tumble * position'));
    assert.ok(shader.fragmentShader.includes('diffuseColor.rgb *= vGpPaint'));
    assert.equal(shader.uniforms.uGpTime, f.material.uniforms.uGpTime);
    keys.add(f.material.customProgramCacheKey());
  }
  assert.equal(keys.size, 1);
  pool.dispose();
  assert.equal(disposed, 2);
  assert.ok(owners.every(o => o.disposed));
  assert.equal(scene.children.length, 0);
  const next = createGpuParticlePool(scene, { fragments: true });
  assert.notEqual(next.fragments.atlas, atlas);
  next.fragments.spawnMuzzle(1, 2, 3, 1, 0, 0, 2, false);
  next.advance(0.04);
  assert.ok(next.liveCount('shard') > 0);
  next.advance(0.07);
  assert.equal(next.liveCount('shard'), 0, 'muzzle sparks are gone a tenth of a second after the shot');
  assert.equal(next.liveCount('casing'), 1);
  next.dispose();
  disposeDynamicBufferCoordinator(coordinator);
});

test('destruction carries the velocity of the broken body into stone, ice and hull GPU records', () => {
  for (const materialId of ['rock','ice','hull','industrial']) {
    const run = (speed, angVel = 0) => {
      const pool = createGpuParticlePool(new THREE.Scene(), { fragments: true });
      pool.fragments.budget = true;
      const source = { materialId, angVel, hasNormal: true, normalX: 0, normalZ: 1, serial: 7, dirX: 1, dirZ: 0, radius: 15, targetVelocityX: speed, targetVelocityZ: -speed };
      if (materialId === 'hull' || materialId === 'industrial') pool.fragments.spawnExplosion(0,0,0,14,{source, seed: 7});
      else pool.fragments.spawnFracture(0,0,0,source);
      const family = materialId === 'rock' ? 'stone' : materialId === 'ice' ? 'ice' : materialId === 'industrial' ? 'cargo' : 'metal';
      const data = pool.families[family].data.slice(0,32);
      assert.ok(pool.liveCount(family) >= 2);
      assert.ok(Math.abs(Math.sin(data[14])) < 0.001, 'long axis follows the surface tangent');
      assert.ok(data[2] > 0 && data[15] !== 0, 'contact side and analytic spin');
      if (family === 'cargo') assert.equal(Math.floor(pool.families.cargo.data[56]), 2);
      if (family === 'ice' || family === 'stone') {
        assert.ok(pool.families[family].data[3 * 32 + 7] < data[7], 'grit retires first');
      }
      pool.clear();
      assert.equal(pool.liveCount(family), 0);
      if (family === 'stone' || family === 'ice') assert.ok(data[12] > 7, 'large fragments carry the silhouette');
      pool.dispose();
      return data;
    };
    const moving = run(63), stationary = run(0), turning = run(63, 0.7);
    assert.ok(Math.abs(turning[4] - moving[4] + moving[2] * 0.7) < 0.001);
    assert.ok(Math.abs(turning[6] - moving[6] - moving[0] * 0.7) < 0.001);
    assert.ok(Math.abs(turning[15] - moving[15] + 0.7) < 0.001);
    assert.ok(Math.abs(moving[4]-stationary[4]-63) < 0.001);
    assert.ok(Math.abs(moving[6]-stationary[6]+63) < 0.001);
  }
});

test('a mineral opening from within clears its centre instead of using a fictitious incoming strike', t => {
  const pool = createGpuParticlePool(new THREE.Scene(), { fragments: true });
  t.after(() => pool.dispose());
  for (const [materialId, family] of [['rock', 'stone'], ['ice', 'ice']]) {
    pool.fragments.spawnFracture(0, 0, 0, { materialId, serial: 12, radius: 17, hasDirection: false });
    const data = pool.families[family].data;
    for (const i of [0, 32, 64]) {
      const j = (i + 32) % 96;
      assert.ok(data[i] * data[j] + data[i+2] * data[j+2] < 0, 'three separate faces');
      assert.ok(data[i] * data[i+4] + data[i+2] * data[i+6] > 0, 'outward motion');
    }
  }
});

test('createSpindleGeometry produces 3D multi-planar vertices and indices', () => {
  const geo = createSpindleGeometry(3);
  const positions = geo.attributes.position;
  assert.equal(geo.type, 'BufferGeometry');
  assert.equal(geo.attributes.uv.count, positions.count);
  assert.ok(geo.index.count / 3 <= 1024, 'shared legacy plus curved-volume topology stays within its immutable volley geometry budget');
  assert.equal(geo.attributes.aBoltTopology.count, positions.count);
  assert.equal(Array.from(geo.attributes.aBoltTopology.array).filter((v,i)=>i%2===0&&v===0).length,135,
    'starter and ballistic families retain all original folded-fin vertices');
  assert.ok(positions.array.every(Number.isFinite));
  assert.ok(geo.index.array.every((index) => index < positions.count));
  geo.computeBoundingBox();
  assert.equal(geo.boundingBox.min.x, -0.5);
  assert.equal(geo.boundingBox.max.x, 0.5);
  assert.ok(geo.boundingBox.max.y - geo.boundingBox.min.y > 0.5);
  assert.ok(geo.boundingBox.max.z - geo.boundingBox.min.z > 0.5, 'cross-section occupies both transverse axes');
  geo.dispose();
});

test('EnergyBoltPool integrates 3D spindle geometry and non-billboard shader', () => {
  const pool = new EnergyBoltPool(null, { capacity: 4 });
  assert.ok(pool.geometry.attributes.position.count > 12, 'folds have actual cross-section geometry');
  assert.ok(pool.material.vertexShader.includes('r1 * shaped.y + r2 * shaped.z'));
  assert.ok(!pool.material.vertexShader.includes('cross(axis, toCam)'), 'billboard cross-product must be removed');
  pool.dispose();
});

test('one volley only submits the folded fins or volume patches that can actually draw', t => {
  const pool = new EnergyBoltPool(null, { capacity: 2 });
  t.after(() => pool.dispose());
  const { index, attributes, drawRange } = pool.geometry;
  const fins = new Set([BOLT_VARIANT.PULSE, BOLT_VARIANT.KINETIC, BOLT_VARIANT.RAIL, BOLT_VARIANT.FLAK]);
  function volley(...kinds) {
    pool.beginFrame();
    for (const variant of kinds) pool.writeBolt({ variant, x: 0, y: 0, z: 0 });
    pool.commit();
    assert.equal(pool.mesh.count, Math.min(kinds.length, 2));
    if (!pool.live) return;
    const submitted = new Set();
    for (let i = drawRange.start; i < drawRange.start + drawRange.count; i++) {
      submitted.add(attributes.aBoltTopology.getX(index.getX(i)));
    }
    const wanted = new Set(kinds.slice(0, 2).map(kind => fins.has(kind) ? 0 : 1));
    assert.deepEqual(submitted, wanted);
    assert.equal(drawRange.count / 3, (wanted.has(0) ? 192 : 0) + (wanted.has(1) ? 768 : 0));
  }
  for (const variant of Object.values(BOLT_VARIANT)) volley(variant);
  volley(BOLT_VARIANT.PLASMA, BOLT_VARIANT.PULSE);
  volley();
  volley();
  volley(BOLT_VARIANT.KINETIC, BOLT_VARIANT.RAIL, BOLT_VARIANT.PLASMA);
  volley(BOLT_VARIANT.PULSE, BOLT_VARIANT.DISC);
});

test('EnergyBoltPool loss retirement releases JS owners without dispatching GPU disposal', () => {
  const scene = new THREE.Scene();
  const coordinator = createDynamicBufferCoordinator(scene);
  const pool = new EnergyBoltPool(scene, { capacity: 2 });
  const owner = pool.dynamicBufferOwner;
  const resources = [pool.geometry, pool.material, pool.mesh];
  let disposeEvents = 0;
  for (const resource of resources) resource.addEventListener('dispose', () => { disposeEvents++; });

  pool.dispose({ disposeGpu: false });

  assert.equal(owner.disposed, true, 'dynamic-buffer callbacks are unregistered');
  assert.equal(pool.dynamicBufferOwner, null);
  assert.equal(pool.mesh.parent, null, 'the old pool is detached from its scene');
  assert.equal(disposeEvents, 0, 'lost-context retirement does not dispatch Three GPU dispose events');
  disposeDynamicBufferCoordinator(coordinator);
});
