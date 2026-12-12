// Cover ledger + preset budgets for the GPU particle pool
// (src/render/vfx/gpuParticlePool.js, src/core/videoSettingsDefaults.js).
//
// Driven through the real spawn path the VFX owner calls (spawnPuff/spawnStreak/
// spawnSpark/spawnEmber), with the owner's once-per-frame camera scale fed through
// setCoverFrame. Scale here: 10 px per world unit over a 100x100 scene, so one
// world-unit^2 of sprite cover charges 0.01 scene-pixel multiples.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { hash32 } from '../src/core/rng.js';
import {
  ADAPTIVE_QUALITY_TIERS,
  poolCoverBudgetForPreset,
} from '../src/core/videoSettingsDefaults.js';
import {
  GPU_PARTICLE_COVER_BUCKETS,
  GPU_PARTICLE_RECORD_STRIDE,
  createGpuParticlePool,
} from '../src/render/vfx/gpuParticlePool.js';

const STRIDE = GPU_PARTICLE_RECORD_STRIDE;

test('a charge filament takes live breakup slots and survives the rest of the burst', async () => {
  const { vfx } = await import('../src/render/vfx.js');
  const scene = new THREE.Group();
  const pool = createGpuParticlePool(scene, { shardCapacity: 32 });
  const shards = pool.families.shard;
  const owner = Object.assign(Object.create(vfx), {
    _leanEffects: pool, _scene: scene, _admissionSerial: 0, _burst: 1,
    _c0: new THREE.Color(), _c1: new THREE.Color(), _spawnSprite() {},
    _toLocalXZ: (x, z) => ({ x, z }),
  });
  const burst = () => {
    for (let i = 0; i < shards.capacity; i++) {
      owner._spawnParticle(0, 0, 1, 2, 1, 2, 1, owner._c0, owner._c1, 0, 0, 0, 0, 0, 0.8);
    }
  };
  burst();
  burst();
  const buffers = scene.children.length;
  owner._spawnDoctrineTellLink({ kind: 'charge' }, { color0: 0xffffff, color1: 0xff5500, linkOp: 1 }, 0, 0, 100, 0, true);
  burst();
  assert.equal(scene.children.length, buffers);
  assert.equal(shards.priority.filter(p => p === 1).length, 9);
  pool.advance(0.21);
  for (let i = 0; i < shards.capacity; i++) {
    if (shards.priority[i] !== 1) continue;
    assert.ok(shards.death[i] > pool.clock);
    assert.equal(shards.data[i * STRIDE + 28], -10000);
  }
  assert.equal(shards.priority.filter(p => p === 1).length, 9);
  pool.dispose();
});

function close(actual, expected, tolerance = 1e-5) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} should be within ${tolerance} of ${expected}`);
}

function makePool(coverBudget) {
  const sheet = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  const pool = createGpuParticlePool(new THREE.Group(), {
    puffCapacity: 256, smokeSheet: sheet, coverBudget,
  });
  pool.setCoverFrame(10, 10000);
  return { pool, sheet };
}

// One puff charges size0 * peak = 4 * 10 = 40 wu^2 -> 0.4 budget units.
function puff(pool, priority = 0) {
  return pool.spawnPuff(0, 0, 0, 0, 0, 1.0, 4, 10, 0.5, 0, 0.3, 0.3, 0.3, 0, 0.5, 1, priority);
}

test('puffs clamp size0 once then drop past budget; sparks and embers never cover-drop', () => {
  const { pool, sheet } = makePool(poolCoverBudgetForPreset('integrated')); // 1.5
  assert.equal(pool.coverBudget, 1.5);
  assert.equal(puff(pool), 0);
  assert.equal(puff(pool), 1);
  assert.equal(puff(pool), 2);
  close(pool.coverTotal(), 1.2);
  // Fourth puff: full cover 0.4 would reach 1.6 > 1.5, clamped size0 (2.4) charges 0.24.
  const clamped = puff(pool);
  assert.equal(clamped, 3);
  close(pool.families.puff.data[clamped * STRIDE + 12], 2.4);
  close(pool.coverTotal(), 1.44);
  assert.equal(pool.stats.coverClamped, 1);
  // Fifth: even clamped (1.44 + 0.24) passes the budget, so it drops without a slot.
  assert.equal(puff(pool), -1);
  assert.equal(pool.stats.coverDropped, 1);
  assert.equal(pool.liveCount('puff'), 4, 'the drop consumed no slot');

  // Sparks and embers charge the ledger but are never dropped by it.
  for (let i = 0; i < 20; i++) assert.notEqual(pool.spawnSpark(0, 1, 0, 5, 2, 1, hash32('cover', i)), -1);
  for (let i = 0; i < 10; i++) assert.notEqual(pool.spawnEmber(0, 1, 0, 5, 2, 1, hash32('cover-ember', i)), -1);
  const coverDropsBefore = pool.stats.coverDropped;
  let spawned = 0;
  for (let round = 0; round < 1 + Math.ceil(4000 / (pool.families.spark.capacity - 1)) && spawned < 4000; round++) {
    pool.advance(0.8); // retire the previous batch (spark life <= 0.7 s)
    let slot;
    do {
      slot = pool.spawnSpark(0, 1, 0, 5, 2, 1, hash32('cover-rain', spawned));
      if (slot >= 0) spawned++;
    } while (slot >= 0);
  }
  assert.ok(spawned >= 4000, `4000 cumulative spark spawns admitted past budget, got ${spawned}`);
  assert.equal(pool.stats.coverDropped, coverDropsBefore, 'no spark was ever dropped by cover');
  pool.dispose();
  sheet.dispose();
});

test('hero priorities may exceed the budget by at most 40%; preset constants match the brief', () => {
  assert.equal(ADAPTIVE_QUALITY_TIERS.high.poolCoverBudget, 6.0);
  assert.equal(ADAPTIVE_QUALITY_TIERS.medium.poolCoverBudget, 3.5);
  assert.equal(ADAPTIVE_QUALITY_TIERS.low.poolCoverBudget, 2.5);
  assert.equal(ADAPTIVE_QUALITY_TIERS.igpu60.poolCoverBudget, 2.5);
  assert.equal(ADAPTIVE_QUALITY_TIERS.phone.poolCoverBudget, 1.5);
  assert.equal(ADAPTIVE_QUALITY_TIERS.integrated.poolCoverBudget, 1.5);
  assert.equal(poolCoverBudgetForPreset('integrated'), 1.5);
  assert.equal(poolCoverBudgetForPreset('not-a-preset'), 3.5, 'unknown ids fall back to Balanced');

  const { pool, sheet } = makePool(1.5);
  puff(pool); puff(pool); puff(pool); puff(pool); // 1.2 + one clamp to 1.44
  close(pool.coverTotal(), 1.44);
  assert.equal(puff(pool), -1, 'ordinary spawns stop at the budget');
  // Above-default admission priority (a player kill / boss hit) may reach 1.5 * 1.4 = 2.1.
  const heroFirst = puff(pool, 1);
  assert.notEqual(heroFirst, -1, 'a hero puff is admitted past the nominal budget');
  assert.equal(pool.families.puff.priority[heroFirst], 1);
  const heroSecond = puff(pool, 1);
  assert.notEqual(heroSecond, -1, 'a second hero puff fits under the 40% slack (clamped)');
  assert.equal(puff(pool, 1), -1, 'past +40% even hero puffs clamp then drop');
  assert.ok(pool.coverTotal() > 1.5, 'hero spawns really did exceed the nominal budget');
  assert.ok(pool.coverTotal() <= 1.5 * 1.4 + 1e-6, `cover never passes +40%, got ${pool.coverTotal()}`);
  pool.dispose();
  sheet.dispose();
});

test('streaks clamp too, the ledger returns to zero, and 600 spawn ticks allocate no buckets', () => {
  const { pool, sheet } = makePool(1.5);
  puff(pool); puff(pool); // 0.8
  const streak = (base) => pool.spawnStreak(0, 0.4, 0, 1, 0, 1.0, base, 4, 0, 1, 1, 1, 0.5, 0);
  assert.notEqual(streak(5), -1); // +0.25 -> 1.05
  assert.notEqual(streak(5), -1); // +0.25 -> 1.30
  const clamped = streak(5); // full +0.25 would pass 1.5; clamped size 3 charges 0.09
  assert.notEqual(clamped, -1, 'the third streak is clamped in, not dropped');
  close(pool.families.streak.data[clamped * STRIDE + 12], 3);
  assert.ok(pool.stats.coverClamped >= 1);

  const buckets = pool._coverBuckets;
  const stats = pool.stats;
  for (let i = 0; i < 600; i++) {
    puff(pool);
    pool.spawnSpark(0, 1, 0, 5, 2, 1, hash32('cover-ticks', i));
    pool.spawnEmber(0, 1, 0, 5, 2, 1, hash32('cover-ticks-ember', i));
    if (i % 10 === 9) pool.advance(1 / 60);
  }
  assert.equal(pool._coverBuckets, buckets, 'the ledger bucket ring is preallocated once');
  assert.equal(buckets.length, GPU_PARTICLE_COVER_BUCKETS);
  assert.equal(pool.stats, stats, 'stats stay one preallocated object');

  pool.advance(2.6);
  close(pool.coverTotal(), 0, 1e-6);
  assert.ok(buckets.every((value) => value === 0), 'every bucket released once the longest ember life has expired');
  pool.dispose();
  sheet.dispose();
});

test('a 3 s puff stays charged for its full life, not freed at the first bucket boundary', () => {
  const { pool, sheet } = makePool(poolCoverBudgetForPreset('high')); // 6.0, admits unclamped
  pool.advance(0.025);
  const slot = pool.spawnPuff(0, 0, 0, 0, 0, 3.0, 4, 10, 0.5, 0, 0.3, 0.3, 0.3, 0, 0.5, 1, 0);
  assert.notEqual(slot, -1);
  close(pool.coverTotal(), 0.4);
  pool.advance(0.11); // clock 0.135: past the 0.1 s boundary the old 16-bucket wheel freed it on
  close(pool.coverTotal(), 0.4);
  pool.advance(2.7); // clock 2.835, puff still drawn
  close(pool.coverTotal(), 0.4);
  pool.advance(0.4); // clock 3.235, past the end of its expiry bucket (3.1)
  close(pool.coverTotal(), 0, 1e-6);
  pool.dispose();
  sheet.dispose();
});
