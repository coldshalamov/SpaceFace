// A full particle family gives up its least important, oldest record, and never delays what matters more.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createGpuParticlePool } from '../src/render/vfx/gpuParticlePool.js';
import { POOL_CAPS } from '../src/core/poolCaps.js';

const shard = (pool, x, priority) => pool.spawnShard(x, 0, 0, 0, 0, 0, 5, 1, 0.5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, priority);

test('the fight limits hold what the old ones dropped', () => {
  assert.deepEqual({ ...POOL_CAPS.particles.families }, { shard: 800, streak: 240, puff: 320, spark: 520, ember: 520 });
  assert.equal(POOL_CAPS.particles.cap, Object.values(POOL_CAPS.particles.families).reduce((a, b) => a + b));
  assert.equal(POOL_CAPS.debris.cap, 900);
});

test('a full family: a newcomer that matters more is born at once over the oldest lesser record', () => {
  const pool = createGpuParticlePool(new THREE.Scene(), { shardCapacity: 8 });
  pool.advance(1);
  const family = pool.families.shard;
  for (let i = 0; i < 4; i++) shard(pool, i, 0.6);   // older, more important
  for (let i = 4; i < 8; i++) shard(pool, i, 0.2);   // newer, lesser
  pool.advance(0.1);
  assert.equal(shard(pool, 100, 0.6), 4, 'takes the oldest of the lesser, not the older but more important');
  assert.equal(shard(pool, 101, 0.8), 5, 'the next one too, in the same step');
  assert.equal(family.data[4 * 32], 100);
});

test('a full family never retires what matters more for what matters less', () => {
  const pool = createGpuParticlePool(new THREE.Scene(), { shardCapacity: 4 });
  pool.advance(1);
  for (let i = 0; i < 4; i++) shard(pool, i, 0.6);
  pool.advance(0.1);
  assert.equal(shard(pool, 100, 0.1), -1);
  for (let i = 0; i < 4; i++) {
    assert.equal(pool.families.shard.data[i * 32], i);
    assert.ok(pool.families.shard.data[i * 32 + 28] < -9999, 'not fading');
  }
});

test('a later, stronger birth in the same step does not overwrite the one just born', () => {
  const pool = createGpuParticlePool(new THREE.Scene(), { shardCapacity: 4 });
  pool.advance(1);
  for (let i = 0; i < 4; i++) shard(pool, i, 0.2);
  pool.advance(0.1);
  assert.equal(shard(pool, 100, 0.8), 0);
  assert.equal(shard(pool, 101, 1), 1, 'takes the next lesser record, not slot 0');
  assert.equal(pool.families.shard.data[0], 100);
});

test('something that matters more takes a slot even when every lesser record is fading', () => {
  const pool = createGpuParticlePool(new THREE.Scene(), { shardCapacity: 2 });
  pool.advance(1);
  shard(pool, 0, 0.2); shard(pool, 1, 0.2);
  pool.advance(0.05);
  shard(pool, 10, 0.2); shard(pool, 11, 0.2); // both residents now fade
  pool.advance(0.01);
  assert.notEqual(shard(pool, 100, 0.6), -1);
});

test('after clear and after a rebuild the pool and the sheets still draw', async () => {
  const { ForceSheetField, sheetSpec, SHEET_KIND } = await import('../src/render/vfx/kit/forceSheets.js');
  for (let build = 0; build < 2; build++) {
    const scene = new THREE.Scene();
    const pool = createGpuParticlePool(scene);
    const sheets = new ForceSheetField(scene);
    for (let pass = 0; pass < 2; pass++) {
      pool.advance(0.1);
      assert.notEqual(shard(pool, 1, 0.5), -1);
      pool.commit();
      assert.equal(pool.families.shard.mesh.count, 1);
      sheets.beginSustained();
      sheets.emitSustained(Object.assign(sheetSpec(), { kind: SHEET_KIND.BOUNDARY_ARC, p2: 28, p3: 0.5 }));
      sheets.update(1 + pass);
      assert.equal(sheets.geometry.instanceCount, 1);
      pool.clear(); sheets.clear();
    }
    pool.dispose(); sheets.dispose();
  }
});
