import { POOL_CAPS } from '../src/core/poolCaps.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { hash32 } from '../src/core/rng.js';
import { createGpuParticlePool, GPU_PARTICLE_RECORD_STRIDE } from '../src/render/vfx/gpuParticlePool.js';

function close(actual, expected, tolerance = 1e-6) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} should be within ${tolerance} of ${expected}`);
}

function colorAt(record, hex, tolerance) {
  const color = new THREE.Color(hex);
  close(record.r, color.r, tolerance);
  close(record.g, color.g, tolerance);
  close(record.b, color.b, tolerance);
}

test('the five families fit exactly 6,000 records and hot spawns reuse the warm buffers', () => {
  const smokeSheet = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  const pool = createGpuParticlePool(new THREE.Group(), {
    shardCapacity: 4000, streakCapacity: 96, puffCapacity: 256, smokeSheet,
  });
  const families = pool.familyList();
  assert.equal(families.reduce((sum, family) => sum + family.capacity, 0), POOL_CAPS.particles.cap);
  assert.deepEqual(families.map((family) => family.capacity), families.map(f => POOL_CAPS.particles.families[f.id]));
  assert.equal(pool.resize('shard', 4000), false, 'a quality raise cannot expand the budget');

  for (const [id, method] of [['spark', 'spawnSpark'], ['ember', 'spawnEmber']]) {
    const family = pool.families[id];
    const { buffer, capacity, data, death, geometry, mesh } = family;
    const spawn = (i) => pool[method](0, 2, 0, 5, 2, 1, hash32('impact', i));
    for (let i = 0; i < capacity; i++) assert.equal(spawn(i), i);
    const first = data.slice(0, GPU_PARTICLE_RECORD_STRIDE);
    assert.equal(spawn(capacity), -1);
    first[28] = 0; // the oldest resident starts its retirement fade in place
    assert.deepEqual(data.slice(0, GPU_PARTICLE_RECORD_STRIDE), first, 'overflow fades the resident before slot reuse');
    pool.advance(0);
    pool.commit();
    assert.equal(mesh.count, capacity);
    assert.equal(family.material.blending, THREE.AdditiveBlending);
    assert.equal(family.material.forceSinglePass, true);

    const uploads = pool.stats.uploadFloats;
    pool.advance(0.1);
    pool.commit();
    assert.equal(pool.stats.uploadFloats, uploads, 'aging needs no record upload');
    pool.advance(3);
    pool.commit();
    assert.equal(mesh.count, 0);
    assert.equal(spawn(0), 0, 'a retired slot can be reused');
    pool.advance(0);
    pool.commit();
    assert.equal(mesh.count, 1);
    assert.equal(family.buffer, buffer);
    assert.equal(family.data, data);
    assert.equal(family.death, death);
    assert.equal(family.geometry, geometry);
    assert.equal(family.mesh, mesh);
  }
  assert.equal(pool.stats.dropped, 2);
  pool.dispose();
  smokeSheet.dispose();
});

test('event seeds reproduce spark and ember records, and embers cool white through orange to red', () => {
  const pool = createGpuParticlePool(new THREE.Group());
  const replay = createGpuParticlePool(new THREE.Group());
  const seed = hash32('kill-24', 0);
  for (const owner of [pool, replay]) {
    for (const key of [seed, hash32('kill-24', 1)]) {
      owner.spawnSpark(1, 2, 3, 4, 5, 6, key);
      owner.spawnEmber(1, 2, 3, 4, 5, 6, key);
    }
    owner.advance(0);
    owner.commit();
  }
  for (const [id, min, max] of [['spark', 0.25, 0.7], ['ember', 0.8, 2.4]]) {
    const stride = GPU_PARTICLE_RECORD_STRIDE;
    const data = pool.families[id].data;
    assert.deepEqual(data.slice(0, 2 * stride), replay.families[id].data.slice(0, 2 * stride));
    assert.notEqual(data[7], data[stride + 7], 'different indices jitter lifetimes');
    for (const life of [data[7], data[stride + 7]]) assert.ok(life >= min && life <= max);
  }
  close(pool.evaluate('spark', 0).r, 4);
  colorAt(pool.evaluate('ember', 0), 0xfff4d0);
  const orangeUniform = pool.families.ember.material.uniforms.uGpEmberOrange.value;
  colorAt(orangeUniform, 0xff8a3d);
  const emberLife = pool.families.ember.data[7];
  pool.advance(emberLife * 0.5);
  colorAt(pool.evaluate('ember', 0), 0xff8a3d);
  pool.advance(emberLife * 0.499999);
  colorAt(pool.evaluate('ember', 0), 0x3a0a00, 3e-6);
  pool.advance(emberLife * 0.000002);
  assert.equal(pool.evaluate('ember', 0), null);
  pool.dispose();
  replay.dispose();
});

test('the floor rebounds sparks and switches embers from buoyancy to gravity', () => {
  const pool = createGpuParticlePool(new THREE.Group());
  const seed = hash32('deck-hit', 0);
  const spark = pool.spawnSpark(0, 0, 0, 10, -20, 0, seed);
  const ember = pool.spawnEmber(0, 2, 0, 0, 0, 0, seed);
  pool.advance(0.0001);
  pool.commit();
  assert.ok(pool.evaluate('spark', spark).y < 0, 'space has no bounce, even through y=0');
  const uniforms = pool.families.spark.material.uniforms;
  assert.equal(uniforms.uGpFloor, pool.families.ember.material.uniforms.uGpFloor);
  pool.setFloorPlane(0);
  assert.deepEqual(uniforms.uGpFloor.value.toArray(), [0, 1], 'zero is a deck height');
  const bounce = pool.evaluate('spark', spark);
  assert.ok(bounce.y > 0);
  close(bounce.vy, 20 * 0.35, 0.03);
  assert.ok(bounce.vx > 0, 'the rebound preserves horizontal drift');

  pool.advance(0.1);
  assert.equal(pool.evaluate('spark', spark).y, 0, 'the rebound settles on the deck');
  const floorEmber = pool.evaluate('ember', ember);
  assert.ok(floorEmber.y < 2 && floorEmber.vy < 0);
  pool.setFloorPlane(null);
  assert.deepEqual(uniforms.uGpFloor.value.toArray(), [0, 0], 'clearing disables the floor');
  const freeEmber = pool.evaluate('ember', ember);
  assert.ok(freeEmber.y > 2 && freeEmber.vy > 0);
  assert.ok(pool.evaluate('spark', spark).vy < 0);
  pool.dispose();
});
