// Track E step E1: the GPU-aged effects pool (src/render/vfx/gpuParticlePool.js).
//
// 1. The vertex-stage age maths (mirrored in JS by evaluateGpuRecord) equals the legacy CPU
//    integrators at 10 ages per recipe: shards (every _spawnParticle recipe), trail streaks and
//    smoke puffs. The legacy steppers below are independent copies of the code the pool replaces.
// 2. The real VFX owner sends each recipe to the GPU pool.
// 3. Clock, rebase, clear, admission and upload contracts.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { createBus } from '../src/core/eventBus.js';
import { FLIPBOOK_SHEETS } from '../src/render/combat/flipbookSprites.js';
import {
  GPU_PARTICLE_FAMILIES,
  GPU_PARTICLE_RECORD_STRIDE,
  createGpuParticlePool,
  evaluateGpuRecord,
} from '../src/render/vfx/gpuParticlePool.js';
import { vfx } from '../src/render/vfx.js';
import { createDynamicBufferCoordinator } from '../src/render/dynamicBufferRanges.js';
import { getLoadSession } from '../src/core/loadSession.js';

const H = 1 / 60;

// ---- independent legacy references (vfx.js before E1) ------------------------------------------
function legacyAlpha(t, seed) {
  const hold = 0.08 + 0.14 * seed;
  if (t <= hold) return 1;
  const u = (t - hold) / (1 - hold);
  return u >= 1 ? 0 : Math.pow(1 - u, 1.5 + 1.4 * seed);
}
function legacySize(size0, size1, t) {
  if (size1 > size0) return size0 + (size1 - size0) * (1 - (1 - t) * (1 - t));
  if (size1 < size0) return size1 + (size0 - size1) * Math.pow(1 - t, 1.8);
  return size0;
}
function legacySmooth(x) { const t = x < 0 ? 0 : x > 1 ? 1 : x; return t * t * (3 - 2 * t); }

/** vfx._integrateParticles for one slot, stepped at `dt` for `steps` frames. */
function legacyShard(r, steps, dt = H) {
  let px = r.x, py = r.y, pz = r.z, vx = r.vx, vy = r.vy, vz = r.vz, age = 0;
  for (let k = 0; k < steps; k++) {
    age += dt;
    if (age >= r.life) return null;
    const damp = 1 - Math.min(1, r.drag * dt);
    vx *= damp; vy *= damp; vz *= damp;
    px += vx * dt; py += vy * dt; pz += vz * dt;
  }
  if (steps === 0) return null; // never drawn before its first step
  const t = age / r.life;
  return {
    x: px, y: py, z: pz,
    size: legacySize(r.size0, r.size1, t),
    alpha: legacyAlpha(t, r.seed),
    r: r.c0[0] + (r.c1[0] - r.c0[0]) * t,
  };
}

/** vfx._integrateTrailStreaks for one streak. */
function legacyStreak(r, steps, dt = H) {
  let x = r.x, z = r.z, age = 0;
  for (let k = 0; k < steps; k++) {
    age += dt;
    if (age / r.life >= 1) return null;
    x += r.vx * dt; z += r.vz * dt;
  }
  const t = age / r.life;
  const erode = t < 0.55 ? 1 : 1 - legacySmooth((t - 0.55) / 0.45);
  return { x, z, opacity: r.op0 * (1 - t * 0.85) * erode };
}

/** vfx._integrateSprites SPR_PUFF path + the flipbook smoke write (scale x1.3, VFX-02 cap). */
function legacyPuff(r, steps, hulls, dt = H) {
  let x = r.x, y = r.y, z = r.z, age = 0;
  for (let k = 0; k < steps; k++) {
    age += dt;
    if (age / r.life >= 1) return null;
    x += r.vx * dt; y += r.vy * dt; z += r.vz * dt;
  }
  if (steps === 0) return null;
  const t = age / r.life;
  const scale = r.size0 + (r.size1 - r.size0) * (1 - Math.pow(1 - t, 1.6 + r.seed));
  let cap = 1;
  for (const hull of hulls) {
    const bodyRadius = Math.max(2, hull.radius || 2);
    const overlap = Math.hypot(hull.pos.x - x, hull.pos.z - z) - (Math.max(0.5, scale) * 0.5 + bodyRadius);
    const k = Math.max(0, Math.min(1, overlap / Math.max(8, bodyRadius * 2.4)));
    cap = Math.min(cap, 0.12 + 0.88 * k);
  }
  return { x, y, z, scale, drawScale: scale * 1.3, opacity: (r.op0 + (r.op1 - r.op0) * t) * cap * (1 - legacySmooth(Math.max(0, Math.min(1, (t - 0.9) / 0.1)))) };
}

// Authored recipes, values copied from the emitters they stand for.
const SHARD_RECIPES = {
  'hull dust wake grain': { x: 12, y: 0.4, z: -7, vx: -18, vy: 0, vz: 6, life: 0.9, size0: 1.4, size1: 0.25, drag: 1.2, seed: 0.31, c0: [0.5, 0.45, 0.4], c1: [0.5, 0.45, 0.4] },
  'wound smoke billow': { x: 3, y: 2.6, z: 4, vx: -2.4, vy: 3.8, vz: 1.1, life: 1.26, size0: 2.95, size1: 8.5, drag: 0.6, seed: 0.72, c0: [0.04, 0.04, 0.05], c1: [0.01, 0.01, 0.012] },
  'wound vent vapor': { x: 3, y: 1.2, z: 4, vx: -1, vy: 4.2, vz: 0.5, life: 0.62, size0: 1.7, size1: 4.2, drag: 1.2, seed: 0.13, c0: [0.5, 0.36, 0.3], c1: [0.04, 0.04, 0.05] },
  'critical ember': { x: 0, y: 1.8, z: 0, vx: 14, vy: 8, vz: -9, life: 0.35, size0: 1, size1: 0.2, drag: 2.5, seed: 0.9, c0: [1, 0.2, 0.03], c1: [0.2, 0.02, 0.005] },
  'projectile trail grain': { x: -40, y: 0, z: 22, vx: 3.6, vy: 0, vz: -1.2, life: 0.22, size0: 0.28, size1: 0, drag: 4, seed: 0.05, c0: [1, 0.9, 0.6], c1: [0.6, 0.2, 0.1] },
  'impact spark': { x: 5, y: 0.16, z: 5, vx: 28, vy: 0, vz: -10, life: 0.215, size0: 0.95, size1: 0.06, drag: 2.8, seed: 0.44, c0: [1, 0.95, 0.83], c1: [0.54, 0.42, 0.24] },
  'debris dust (no drag)': { x: 0, y: 0, z: 0, vx: 6, vy: 0, vz: 2, life: 0.7, size0: 2.1, size1: 0, drag: 0, seed: 0.5, c0: [0.4, 0.4, 0.4], c1: [0.2, 0.2, 0.2] },
  'saturating drag': { x: 0, y: 0, z: 0, vx: 50, vy: 0, vz: 0, life: 0.5, size0: 1, size1: 1, drag: 80, seed: 0.2, c0: [1, 1, 1], c1: [0, 0, 0] },
};

function spawnShardRecord(pool, r) {
  return pool.spawnShard(r.x, r.y, r.z, r.vx, r.vy, r.vz, r.life, r.size0, r.size1,
    r.c0[0], r.c0[1], r.c0[2], r.c1[0], r.c1[1], r.c1[2], r.drag, 0.3, 3, r.seed, 0);
}

function sampleSteps(life) {
  const last = Math.max(1, Math.ceil(life / H) - 1);
  const out = new Set([0, 1]);
  for (let i = 1; out.size < 10; i++) out.add(Math.min(last + 1, Math.round((i / 8) * last)));
  return [...out].sort((a, b) => a - b).slice(0, 10);
}

function close(actual, expected, tol, label) {
  assert.ok(Math.abs(actual - expected) <= tol * Math.max(1, Math.abs(expected)),
    `${label}: ${actual} vs legacy ${expected}`);
}

test('shard age maths equals the legacy CPU integrator at 10 ages per recipe', () => {
  for (const [name, r] of Object.entries(SHARD_RECIPES)) {
    const steps = sampleSteps(r.life);
    assert.equal(steps.length, 10, name);
    for (const n of steps) {
      const pool = createGpuParticlePool(new THREE.Group(), { shardCapacity: 4, streakCapacity: 1 });
      const slot = spawnShardRecord(pool, r);
      for (let k = 0; k < n; k++) pool.advance(H);
      pool.commit();
      const gpu = pool.evaluate('shard', slot);
      const cpu = legacyShard(r, n);
      if (cpu === null) { assert.equal(gpu, null, `${name} @${n}: retired on both paths`); continue; }
      assert.ok(gpu, `${name} @${n}: drawn on both paths`);
      // Float32 record storage: positions to 1e-4 relative, curves exact to 1e-6.
      close(gpu.x, cpu.x, 1e-4, `${name} x @${n}`);
      close(gpu.y, cpu.y, 1e-4, `${name} y @${n}`);
      close(gpu.z, cpu.z, 1e-4, `${name} z @${n}`);
      close(gpu.size, cpu.size, 1e-5, `${name} size @${n}`);
      close(gpu.alpha, cpu.alpha, 1e-5, `${name} alpha @${n}`);
      close(gpu.r, cpu.r, 1e-5, `${name} colour @${n}`);
    }
  }
});

test('trail streak and smoke puff age maths equal the legacy integrators at 10 ages', () => {
  const streak = { x: 4, y: 0.12, z: -3, vx: 0.6, vz: -0.4, life: 0.3, base: 0.8, stretch: 6, op0: 0.7 };
  for (const n of sampleSteps(streak.life)) {
    const pool = createGpuParticlePool(new THREE.Group(), { shardCapacity: 1, streakCapacity: 2 });
    const slot = pool.spawnStreak(streak.x, streak.y, streak.z, streak.vx, streak.vz, streak.life,
      streak.base, streak.stretch, 0.4, 1, 1, 1, streak.op0, 0);
    for (let k = 0; k < n; k++) pool.advance(H);
    const gpu = pool.evaluate('streak', slot);
    const cpu = legacyStreak(streak, n);
    if (cpu === null) { assert.equal(gpu, null); continue; }
    close(gpu.x, cpu.x, 1e-4, `streak x @${n}`);
    close(gpu.z, cpu.z, 1e-4, `streak z @${n}`);
    close(gpu.opacity, cpu.opacity, 1e-5, `streak opacity @${n}`);
  }

  const sheet = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  const puff = { x: 2, y: 45, z: 1, vx: -5, vy: -7, vz: 2, life: 0.45, size0: 0.5, size1: 1.9, op0: 0.45, op1: 0, seed: 0.618 };
  const hulls = [{ pos: { x: 0, z: 0 }, radius: 6 }];
  const hullArray = new Float32Array([0, 0, 6, 0]);
  for (const n of sampleSteps(puff.life)) {
    const pool = createGpuParticlePool(new THREE.Group(), {
      shardCapacity: 1, streakCapacity: 1, puffCapacity: 2, smokeSheet: sheet,
    });
    const slot = pool.spawnPuff(puff.x, puff.y, puff.z, puff.vx, puff.vz, puff.life, puff.size0,
      puff.size1, puff.op0, puff.op1, 0.3, 0.3, 0.3, 0.7, puff.seed, 1.3, 0, puff.vy);
    for (let k = 0; k < n; k++) pool.advance(H);
    const family = pool.families.puff;
    const gpu = evaluateGpuRecord('puff', family.data, slot, pool.clock - pool.epoch, 0, 0, {}, hullArray, 1);
    const cpu = legacyPuff(puff, n, hulls);
    if (cpu === null) { assert.equal(gpu, null); continue; }
    close(gpu.x, cpu.x, 1e-4, `puff x @${n}`);
    close(gpu.y, cpu.y, 1e-4, `puff y @${n}`);
    close(gpu.size, cpu.scale, 1e-5, `puff scale @${n}`);
    close(gpu.drawScale, cpu.drawScale, 1e-5, `puff draw scale @${n}`);
    close(gpu.opacity, cpu.opacity, 1e-5, `puff opacity (hull-capped) @${n}`);
  }
});

test('the vertex stages carry the same expressions the JS mirror evaluates', () => {
  const pool = createGpuParticlePool(new THREE.Group(), {
    shardCapacity: 1, streakCapacity: 1, puffCapacity: 1, smokeSheet: new THREE.DataTexture(new Uint8Array(4), 1, 1),
  });
  const { shard, streak, puff } = pool.families;
  for (const family of [shard, streak, puff]) {
    const v = family.material.vertexShader;
    assert.match(v, /float d = 1\.0 - min\(1\.0, max\(0\.0, aGp2\.w\) \* h\)/, `${family.id} damped step`);
    assert.match(v, /s = d \* \(1\.0 - dn\) \/ \(1\.0 - d\)/, `${family.id} geometric series`);
    assert.match(v, /age >= life/, `${family.id} retires at life`);
    assert.equal(family.material.uniforms.uGpStep.value, H);
  }
  assert.match(shard.material.vertexShader, /pow\(1\.0 - u, 1\.5 \+ 1\.4 \* seed\)/, 'shard alpha curve');
  assert.match(shard.material.vertexShader, /if \(!gpStepped\(age\) \|\| age >= life\)/, 'shards wait for their first step');
  assert.match(shard.material.vertexShader,
    /return age > 0\.0 \|\| \(age == 0\.0 && aGp6\.w < uGpSerialCut\);/, 'a held step draws at rest');
  assert.match(puff.material.vertexShader, /if \(aGp6\.z > 0\.5 \|\| !gpStepped\(age\) \|\| age >= life\)/,
    'puffs wait for their first step and honour the draw budget');
  assert.match(streak.material.vertexShader, /if \(age < 0\.0/, 'streaks draw at spawn');
  assert.match(puff.material.vertexShader, /pow\(1\.0 - t, 1\.6 \+ seed\)/, 'puff billow curve');
  // The look is the legacy fragment stage, verbatim.
  assert.match(shard.material.fragmentShader, /hotTip/);
  assert.match(streak.material.fragmentShader, /trailSampleProcedural/);
  assert.match(puff.material.fragmentShader, /smokeAlpha/);
  assert.equal(shard.material.blending, THREE.AdditiveBlending);
  assert.equal(shard.material.forceSinglePass, true, 'additive single pass');
  assert.equal(streak.material.blending, THREE.AdditiveBlending);
  assert.equal(streak.material.forceSinglePass, true, 'additive single pass');
  assert.equal(puff.material.blending, THREE.NormalBlending);
  assert.deepEqual(GPU_PARTICLE_FAMILIES, ['shard', 'streak', 'puff', 'spark', 'ember']);
  assert.deepEqual(pool.meshes().map((mesh) => mesh.userData.spacefaceGpuParticleFamily),
    GPU_PARTICLE_FAMILIES, 'each family owns one draw');
});

test('round families draw a tight octagon; stretched families keep the quad', () => {
  const pool = createGpuParticlePool(new THREE.Group(), {
    shardCapacity: 1, streakCapacity: 1, puffCapacity: 1, smokeSheet: new THREE.DataTexture(new Uint8Array(4), 1, 1),
  });
  const octagonArea = (geometry) => {
    const p = geometry.getAttribute('position');
    let area = 0;
    for (let k = 0; k < p.count; k++) {
      const q = (k + 1) % p.count;
      area += p.getX(k) * p.getY(q) - p.getX(q) * p.getY(k);
    }
    return Math.abs(area) / 2;
  };
  for (const id of ['puff', 'ember']) {
    const geometry = pool.families[id].geometry;
    const position = geometry.getAttribute('position');
    const uv = geometry.getAttribute('uv');
    assert.equal(position.count, 8, `${id} is an eight-vertex octagon`);
    assert.equal(geometry.index.count, 18, `${id} fans into six triangles`);
    for (let k = 0; k < 8; k++) {
      // Same affine UV map as the quad it replaces, so surviving fragments shade identically.
      close(uv.getX(k), position.getX(k) + 0.5, 1e-6, `${id} uv.x ${k}`);
      close(uv.getY(k), position.getY(k) + 0.5, 1e-6, `${id} uv.y ${k}`);
      // Inscribed circle matches the old quad radius: every edge sits 0.5 from the centre.
      const q = (k + 1) % 8;
      const ex = position.getX(q) - position.getX(k);
      const ey = position.getY(q) - position.getY(k);
      const edgeDist = Math.abs(ex * (0 - position.getY(k)) - ey * (0 - position.getX(k))) / Math.hypot(ex, ey);
      close(edgeDist, 0.5, 1e-6, `${id} edge ${k} apothem`);
    }
    assert.ok(octagonArea(geometry) < 1, `${id} covers less than the unit quad`);
    assert.ok(octagonArea(geometry) > 0.8, `${id} does not shrink the sprite`);
  }
  assert.equal(pool.families.spark.geometry.getAttribute('position').count, 4, 'spark keeps its stretched quad');
  assert.equal(pool.families.shard.geometry.getAttribute('position').count, 12, 'shard keeps its authored sliver stations');
  assert.equal(pool.families.streak.geometry.getAttribute('position').count, 10, 'streak keeps its authored 1x4 plane');
  // A particle-quality resize carries the octagon over instead of rebuilding a quad.
  assert.equal(pool.resize('puff', 2), true);
  assert.equal(pool.families.puff.geometry.getAttribute('position').count, 8, 'resized puff stays an octagon');
  pool.dispose();
});

test('hit-stop holds every record, origin rebase carries them, clear drops them', () => {
  const pool = createGpuParticlePool(new THREE.Group(), { shardCapacity: 8, streakCapacity: 2 });
  const r = SHARD_RECIPES['hull dust wake grain'];
  const slot = spawnShardRecord(pool, r);
  pool.advance(H * 6); pool.commit();
  const before = { ...pool.evaluate('shard', slot) };
  for (let k = 0; k < 30; k++) { pool.advance(0); pool.commit(); }
  const held = pool.evaluate('shard', slot);
  assert.equal(held.x, before.x, 'a held world (dt 0) holds the particle');
  assert.equal(held.alpha, before.alpha);
  pool.reproject(25, -10);
  const shifted = pool.evaluate('shard', slot);
  close(shifted.x, before.x + 25, 1e-6, 'rebased x');
  close(shifted.z, before.z - 10, 1e-6, 'rebased z');
  assert.equal(pool.families.shard.material.uniforms.uGpShift.value.x, 0, 'shift uploads at commit');
  pool.commit();
  assert.equal(pool.families.shard.material.uniforms.uGpShift.value.x, 25);
  const after = spawnShardRecord(pool, r);
  pool.advance(H);
  close(pool.evaluate('shard', after).x, legacyShard(r, 1).x, 1e-4, 'new spawn lands at its own frame-local point');
  pool.clear();
  assert.equal(pool.liveCount('shard'), 0);
  assert.equal(pool.families.shard.mesh.count, 0, 'clear publishes an empty draw');
});

test('a fresh spawn waits for its first step, like the legacy pool', () => {
  const pool = createGpuParticlePool(new THREE.Group(), { shardCapacity: 4, streakCapacity: 2 });
  const slot = spawnShardRecord(pool, SHARD_RECIPES['impact spark']);
  pool.commit();
  assert.equal(pool.evaluate('shard', slot), null, 'age 0 is not drawn');
  pool.advance(H);
  assert.ok(pool.evaluate('shard', slot), 'drawn after one step');
  const streak = pool.spawnStreak(0, 0.4, 0, 1, 0, 0.3, 1, 4, 0, 1, 1, 1, 0.5, 0);
  assert.ok(pool.evaluate('streak', streak), 'streaks publish at spawn');
});

test('one dirty range per family per frame; a quiet frame uploads nothing', () => {
  const pool = createGpuParticlePool(new THREE.Group(), { shardCapacity: 64, streakCapacity: 2 });
  for (let k = 0; k < 5; k++) spawnShardRecord(pool, SHARD_RECIPES['impact spark']);
  pool.advance(H);
  pool.commit();
  assert.equal(pool.stats.uploads, 1);
  assert.equal(pool.stats.uploadFloats, 5 * GPU_PARTICLE_RECORD_STRIDE);
  for (let k = 0; k < 4; k++) { pool.advance(H); pool.commit(); }
  assert.equal(pool.stats.uploads, 1, 'live records age without any upload');
  assert.equal(pool.families.shard.mesh.count, 5);
  for (let k = 0; k < 30; k++) { pool.advance(H); pool.commit(); }
  assert.equal(pool.families.shard.mesh.count, 0, 'an all-dead family rewinds to an empty draw');
  assert.equal(pool.families.shard.material.visible, false);
});

test('saturation fades the oldest resident before admitting a new particle', () => {
  const pool = createGpuParticlePool(new THREE.Group(), { shardCapacity: 4, streakCapacity: 1 });
  const spawn = (x) => pool.spawnShard(x, 0, 0, 1, 0, 0, 10, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 2, 0.5, 0.5);
  for (let k = 0; k < 4; k++) assert.ok(spawn(k) >= 0);
  assert.equal(spawn(9), -1, 'the saturated pool waits for its oldest resident to fade');
  assert.equal(pool.families.shard.data[28], 0, 'the first resident begins retirement');
  pool.advance(0.21);
  assert.equal(pool.families.shard.data[0], 9, 'the waiting particle takes the faded slot');
  pool.dispose();
});

test('particle-quality migration keeps live records', () => {
  const pool = createGpuParticlePool(new THREE.Group(), { shardCapacity: 8, streakCapacity: 1 });
  const r = SHARD_RECIPES['wound smoke billow'];
  const slot = spawnShardRecord(pool, r);
  pool.advance(H * 3); pool.commit();
  const before = pool.evaluate('shard', slot);
  assert.ok(pool.resize('shard', 32));
  pool.commit();
  const after = pool.evaluate('shard', slot);
  assert.equal(after.x, before.x);
  assert.equal(pool.families.shard.capacity, 32);
  assert.equal(pool.families.shard.activeCapacity, 32, 'a quality raise grows the ring it allocates from');
  let admitted = 0;
  for (let k = 0; k < 31; k++) if (spawnShardRecord(pool, { ...r, life: 10 }) >= 0) admitted++;
  assert.equal(admitted, 31, 'every new slot is usable after growth');
  assert.ok(pool.resize('shard', 8));
  assert.equal(pool.families.shard.activeCapacity, 8, 'a quality drop shrinks it');
});

test('a quality drop packs live records down and keeps the strongest, newest first', () => {
  const pool = createGpuParticlePool(new THREE.Group(), { shardCapacity: 16, streakCapacity: 1 });
  const S = GPU_PARTICLE_RECORD_STRIDE;
  const spawn = (marker, life, priority) => pool.spawnShard(0, marker, 0, 0, 0, 0, life, 1, 1,
    1, 1, 1, 1, 1, 1, 0, 0, 0, 0.5, priority);
  for (let k = 0; k < 8; k++) spawn(100 + k, 0.05, 9); // low slots, retired before the drop
  for (let k = 0; k < 8; k++) spawn(8 + k, 10, k % 2 ? 5 : 1);
  pool.advance(0.1); pool.commit();
  const markers = () => {
    const f = pool.families.shard;
    const out = [];
    for (let slot = 0; slot < f.highWater; slot++) if (f.death[slot] > pool.clock) out.push(f.data[slot * S + 1]);
    return out;
  };
  assert.ok(pool.resize('shard', 8));
  assert.deepEqual(markers(), [8, 9, 10, 11, 12, 13, 14, 15], 'live records above the new cap survive, packed in order');
  assert.ok(pool.resize('shard', 4));
  assert.deepEqual(markers(), [9, 11, 13, 15], 'below the live count the strongest residents stay');
  assert.equal(pool.families.shard.highWater, 4);
  pool.commit();
  assert.ok(pool.evaluate('shard', 0), 'the packed records draw');
});

test('a long-lived run at the ring head never costs a live record while free slots remain', () => {
  const pool = createGpuParticlePool(new THREE.Group(), { shardCapacity: 64, streakCapacity: 1 });
  const longLived = { ...SHARD_RECIPES['wound smoke billow'], life: 30 };
  const shortLived = { ...SHARD_RECIPES['impact spark'], life: 0.1 };
  // Fill the ring with short sparks, then 20 long-lived billows, then wrap the ring past them.
  for (let k = 0; k < 44; k++) spawnShardRecord(pool, shortLived);
  for (let k = 0; k < 20; k++) assert.ok(spawnShardRecord(pool, longLived) >= 0);
  for (let k = 0; k < 12; k++) { pool.advance(H); pool.commit(); }
  // The head now sits on the 20 live billows; 44 dead slots lie beyond them.
  for (let k = 0; k < 44; k++) {
    assert.ok(spawnShardRecord(pool, { ...shortLived, life: 5 }) >= 0, `spawn ${k} finds a free slot`);
  }
  assert.equal(pool.stats.dropped, 0);
  assert.equal(pool.liveCount('shard'), 64, 'no billow was evicted while the ring had room');
  assert.equal(pool.spawnShard(0, 0, 0, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 2, 0.5, -1), -1,
    'a truly full ring drops a weaker spawn');
});

test('steady emission draws the live records, not the whole ring', () => {
  // Engine trails emit all through flight: 2 shards a frame at 0.6 s life is ~72 live.
  const capacity = 4000;
  const pool = createGpuParticlePool(new THREE.Group(), { shardCapacity: capacity, streakCapacity: 96 });
  const r = { ...SHARD_RECIPES['impact spark'], life: 0.6 };
  let maxCount = 0;
  for (let frame = 0; frame < 3000; frame++) {
    spawnShardRecord(pool, r);
    spawnShardRecord(pool, r);
    if (frame % 3 === 0) pool.spawnStreak(0, 0.4, 0, 1, 0, 0.3, 1, 4, 0, 1, 1, 1, 0.5, 0);
    pool.advance(H);
    pool.commit();
    if (frame >= 100) {
      const live = pool.liveCount('shard');
      const count = pool.families.shard.mesh.count;
      assert.ok(count >= live, `frame ${frame}: every live record is drawn (${count} < ${live})`);
      assert.ok(count <= live + 4, `frame ${frame}: drawn ${count} for ${live} live`);
      maxCount = Math.max(maxCount, count);
    }
  }
  assert.ok(maxCount <= 80, `the shard draw tracks the ~72 live, not ${capacity} (peak ${maxCount})`);
  assert.ok(pool.families.streak.mesh.count <= 8, 'streak family draws its ~6 live, not 96');
  assert.equal(pool.stats.dropped, 0);
  for (let k = 0; k < 60; k++) { pool.advance(H); pool.commit(); }
  assert.equal(pool.families.shard.mesh.count, 0, 'the draw empties when emission stops');
});

test('a dead low slot is reused before the drawn range grows', () => {
  const pool = createGpuParticlePool(new THREE.Group(), { shardCapacity: 64, streakCapacity: 1 });
  const shortLived = { ...SHARD_RECIPES['impact spark'], life: 0.05 };
  const longLived = { ...SHARD_RECIPES['impact spark'], life: 10 };
  const a = spawnShardRecord(pool, shortLived);
  const b = spawnShardRecord(pool, longLived);
  assert.deepEqual([a, b], [0, 1]);
  for (let k = 0; k < 6; k++) { pool.advance(H); pool.commit(); }
  assert.equal(pool.families.shard.mesh.count, 2, 'a live record above keeps the range');
  assert.equal(spawnShardRecord(pool, longLived), 0, 'first fit reuses the retired slot 0');
  assert.equal(spawnShardRecord(pool, longLived), 2);
});

test('a held frame (dt 0) draws what spawned before its step at rest, like the legacy pool', () => {
  const pool = createGpuParticlePool(new THREE.Group(), {
    shardCapacity: 8, streakCapacity: 1, puffCapacity: 4, smokeSheet: new THREE.DataTexture(new Uint8Array(4), 1, 1),
  });
  const r = SHARD_RECIPES['impact spark'];
  pool.advance(H); pool.commit();
  // Hit-stop: the effects clock holds. Legacy _integrateParticles(0) drew this spawn at age 0.
  const held = spawnShardRecord(pool, r);
  const heldPuff = pool.spawnPuff(1, 0.1, 2, 3, 0, 0.5, 1, 2, 0.4, 0, 0.3, 0.3, 0.3, 0, 0.5, 1, 0);
  pool.advance(0);
  // Legacy wrote a particle spawned after the frame's step on the next frame only.
  const late = spawnShardRecord(pool, r);
  pool.commit();
  const atRest = pool.evaluate('shard', held);
  assert.ok(atRest, 'a spawn before the held step draws during the hold');
  close(atRest.x, r.x, 1e-6, 'at its spawn point');
  assert.equal(atRest.t, 0);
  assert.equal(atRest.alpha, 1);
  assert.ok(pool.evaluate('puff', heldPuff), 'a puff spawned in a hold draws too');
  assert.equal(pool.families.shard.material.uniforms.uGpSerialCut.value, 2, 'serial cut uploads at commit');
  assert.equal(pool.evaluate('shard', late), null, 'a spawn after the held step waits a frame');
  pool.advance(0); pool.commit();
  assert.ok(pool.evaluate('shard', late), 'the next held step draws it at rest');
  pool.advance(H); pool.commit();
  close(pool.evaluate('shard', held).x, legacyShard(r, 1).x, 1e-4, 'time resumes from the spawn pose');
  const fresh = spawnShardRecord(pool, r);
  pool.commit();
  assert.equal(pool.evaluate('shard', fresh), null, 'with a moving clock age 0 still waits');
});

test('the integrated-GPU budget caps which puffs draw, never how long they live', () => {
  const sheet = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  const pool = createGpuParticlePool(new THREE.Group(), {
    shardCapacity: 1, streakCapacity: 1, puffCapacity: 64, smokeSheet: sheet,
  });
  const puffs = [];
  for (let k = 0; k < 30; k++) {
    // Far away (small on screen): only the bucket cap binds.
    puffs.push(pool.spawnPuff(k * 4, 1, 900, 0, 0, 3, 1, 2, 0.4, 0, 0.3, 0.3, 0.3, 0, 0.5, 1, 0));
  }
  pool.advance(H);
  const budget = { cam: { x: 0, y: 200, z: 0, k: 1 }, cap: 14, maxArea: 2.2, maxSmokeScale: 26, index: 0, area: 0 };
  let charged = pool.applyPuffDrawBudget(budget);
  pool.commit();
  const drawn = () => puffs.filter((slot) => pool.evaluate('puff', slot)).length;
  assert.equal(drawn(), 14, 'the flipSmoke bucket cap limits the draw');
  assert.equal(charged.hidden, 16);
  assert.equal(pool.liveCount('puff'), 30, 'hidden puffs stay alive');
  // The farthest puffs are the ones written first (legacy far-to-near smoke order).
  const far = puffs[29];
  assert.ok(pool.evaluate('puff', far), 'the farthest puff is drawn');
  assert.equal(pool.evaluate('puff', puffs[0]), null, 'the nearest past the cap is not');
  // Flashes and rings already spent the area: from the fifth puff on, smoke must fit what is left.
  charged = pool.applyPuffDrawBudget({ ...budget, area: 2.2 });
  pool.commit();
  assert.equal(drawn(), 4, 'the first four always draw, the rest wait for overdraw room');
  assert.equal(charged.index, 4);
  assert.ok(charged.area > 2.2, 'the first four are still charged');
  // Budget off: everything draws again, and only flipped flags upload.
  const uploadsBefore = pool.stats.uploadFloats;
  pool.applyPuffDrawBudget(null);
  pool.commit();
  assert.ok(pool.stats.uploadFloats > uploadsBefore, 'cleared flags upload');
  assert.equal(drawn(), 30);
  const quiet = pool.stats.uploadFloats;
  pool.applyPuffDrawBudget(null);
  pool.advance(H); pool.commit();
  assert.equal(pool.stats.uploadFloats, quiet, 'an unchanged budget uploads nothing');

  // A big puff at the lens is charged its projected area (the legacy writer's rule, scale clamped).
  const lensPool = createGpuParticlePool(new THREE.Group(), {
    shardCapacity: 1, streakCapacity: 1, puffCapacity: 4, smokeSheet: sheet,
  });
  lensPool.spawnPuff(0, 190, 0, 0, 0, 3, 20, 20, 0.4, 0, 0.3, 0.3, 0.3, 0, 0.5, 1, 0);
  lensPool.advance(H);
  charged = lensPool.applyPuffDrawBudget({ ...budget, area: 0 });
  close(charged.area, 1.5 * 1.5, 1e-9, 'a screen-filling puff costs the full capped area');
});

test('a quality resize frees the old GPU buffers', () => {
  const pool = createGpuParticlePool(new THREE.Group(), { shardCapacity: 8, streakCapacity: 1 });
  const family = pool.families.shard;
  const oldGeometry = family.geometry;
  const oldMatrix = family.mesh.instanceMatrix;
  let geometryDisposed = 0;
  let meshDisposed = 0;
  oldGeometry.addEventListener('dispose', () => { geometryDisposed++; });
  family.mesh.addEventListener('dispose', () => { meshDisposed++; });
  assert.ok(pool.resize('shard', 32));
  assert.equal(geometryDisposed, 1, 'the old geometry (and its record buffer) is disposed');
  assert.equal(meshDisposed, 1, 'the old instance matrix buffer is released');
  assert.notEqual(family.mesh.geometry, oldGeometry);
  assert.equal(family.mesh.geometry, family.geometry);
  assert.notEqual(family.mesh.instanceMatrix, oldMatrix);
  assert.equal(family.geometry.getAttribute('aGp0').data, family.buffer);
  assert.ok(family.geometry.getAttribute('position'), 'the base geometry carries over');
});

// ---- the real VFX owner ------------------------------------------------------------------------
function makeOwner() {
  const tex = () => new THREE.DataTexture(new Uint8Array(4), 1, 1);
  const flipbookTextures = Object.fromEntries(Object.keys(FLIPBOOK_SHEETS).map(key => [key, tex()]));
  const scene = new THREE.Scene();
  const player = {
    id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 180, z: 40 }, rot: 0.2,
    radius: 6, maxSpeed: 200, hull: 20, hullMax: 100, flags: {},
  };
  const state = {
    playerId: 1,
    entities: new Map([[1, player]]),
    entityList: [player],
    mode: 'flight',
    simTime: 3.2,
    settings: {
      video: { particleQuality: 'high', motionReduce: false, engineTrails: true },
      accessibility: {},
    },
    render: { scene, sectorPalette: { dust: 0x8a7a66, windDir: 0.3, windSpeed: 4 } },
  };
  const system = Object.create(vfx);
  system.init({
    state, bus: createBus(), helpers: { player: () => player },
    vfxTextures: { flipbookTextures, owns: () => true },
  });
  return { system, state, player };
}

function seededRandom(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

function countSpawns(owner, recipe) {
  // Three.js uses Math.random for UUIDs, so seed after the owner builds its meshes.
  const saved = Math.random;
  Math.random = seededRandom(7);
  try {
    recipe(owner);
    const pool = owner.system._leanEffects;
    return {
      shard: pool.families.shard.spawned,
      puff: pool.families.puff.spawned,
      streak: pool.families.streak.spawned,
    };
  } finally {
    Math.random = saved;
  }
}

const OWNER_RECIPES = [
  ['damage smoke (wound smoke, embers, flame)', ['shard'], ({ system, player }) => {
    for (let k = 0; k < 12; k++) system._emitDamageSmoke(player, 0.04, 0.05);
  }],
  ['hull dust wake', ['shard'], ({ system, state, player }) => {
    // Dust follows measured displacement, so fly the hull between samples.
    for (let k = 0; k < 6; k++) {
      state.simTime += 0.2;
      player.pos.x += player.vel.x * 0.2;
      player.pos.z += player.vel.z * 0.2;
      system._updateHullDustWake();
    }
  }],
  ['projectile trail particles + streak', ['shard', 'puff', 'streak'], ({ system }) => {
    const diag = system._projectileTrailDiag;
    const base = {
      class: 'kinetic', origin: { x: 1, z: 2 }, vel: { x: 300, z: 0 }, backVel: { x: -1, z: 0 },
      trailAxis: 0, life: 0.2, coreColor: '#ffd9a0', tailColor: '#ff6a20', drag: 3,
    };
    system._executeProjectileTrailPlan({ ...base, mode: 'particle', particle: { size0: 0.3, size1: 0, stretch: 2 }, emitCount: 3 }, diag);
    system._executeProjectileTrailPlan({ ...base, mode: 'streak', streak: { width: 0.2, length: 4, opacity: 0.8 } }, diag);
    system._executeProjectileTrailPlan({
      ...base, mode: 'propelled', emitSmoke: true,
      streak: { width: 0.3, length: 3, opacity: 0.7 }, sprite: { size0: 0.6, size1: 2.4, aspect: 2.5 },
    }, diag);
  }],
  ['smoke puffs (engine cough, impact puff, thermal patch)', ['puff'], ({ system }) => {
    system._spawnSprite(2, 4, 0.05, 2, 0.4, 0.9, 2.8, 0.5, 0, '#18181c', 5, 0, 1.4, 0.3);
    system._spawnSprite(2, 0, 0.1, 0, 0.42, 0.8, 2.6, 0.32, 0, '#999999', 0, 0);
    system._drawThermalMark({ position: { x: 5, z: 5 }, radius: 6, life: 0.6 });
  }],
];

test('the VFX owner builds the GPU pool even with a legacy render override', (t) => {
  const prior = globalThis.__sfRfx;
  globalThis.__sfRfx = { ...prior, renderPath: 'legacy' };
  t.after(() => {
    if (prior === undefined) delete globalThis.__sfRfx;
    else globalThis.__sfRfx = prior;
  });
  const { system } = makeOwner();
  try {
    assert.ok(system._leanEffects, 'the VFX owner always builds the GPU pool');
  } finally {
    system.destroy();
  }
});

test('live VFX recipes send particles, puffs and streaks to the GPU pool', () => {
  for (const [name, families, recipe] of OWNER_RECIPES) {
    const owner = makeOwner();
    try {
      const counts = countSpawns(owner, recipe);
      assert.deepEqual(Object.keys(counts).filter((family) => counts[family] > 0), families, name);
    } finally {
      owner.system.destroy();
    }
  }
});

test('the lean owner ages records on the effects clock, and a held frame holds them', () => {
  const { system } = makeOwner();
  const c = new THREE.Color('#ff8040');
  const slot = system._spawnParticle(0, 0, 10, 0, 1, 2, 0.5, c, c, 1.2, 0, 0);
  assert.equal(typeof slot, 'number');
  system.update(H);
  const pool = system._leanEffects;
  const first = pool.evaluate('shard', slot);
  assert.ok(first, 'drawn after its first frame');
  close(first.x, 10 * (1 - 1.2 * H) * H, 1e-4, 'one legacy step');
  assert.equal(system.inspect().liveParticles, pool.liveCount('shard'), 'diagnostics count GPU records');
  assert.ok(pool.liveCount('shard') >= 1);
  system.update(0);
  assert.equal(pool.evaluate('shard', slot).x, first.x, 'a zero-delta frame holds the particle');
  // The owner's held frame (world step 0) returns before any integrator runs, so the legacy
  // pool never wrote a hit-stop spawn until time resumed; the lean pool is not advanced or
  // committed either, and the spawn appears one step in when the world moves again.
  const heldSlot = system._spawnParticle(3, 4, 10, 0, 1, 2, 0.5, c, c, 1.2, 0, 0);
  system.update(0);
  assert.equal(pool.evaluate('shard', heldSlot), null, 'a hold spawn waits for the world, as legacy');
  system.update(H);
  const resumed = pool.evaluate('shard', heldSlot);
  assert.ok(resumed, 'drawn on the first moving frame');
  close(resumed.x, system._toLocalXZ(3, 4, {}).x + 10 * (1 - 1.2 * H) * H, 1e-4, 'one legacy step from its spawn');
  const beforeShift = pool.evaluate('shard', slot).x;
  system.reprojectFrame(7, 0);
  close(pool.evaluate('shard', slot).x, beforeShift + 7, 1e-5, 'origin rebase carries GPU records');
  system._clearWorldTransientMatter();
  assert.equal(pool.liveCount('shard'), 0, 'a new world drops GPU records');
  const roots = system._vfxOwnerRoots();
  for (const mesh of pool.meshes()) {
    assert.ok(roots.includes(mesh), `${mesh.name} is a VFX owner root`);
    assert.match(mesh.name, /^SF_VFX_.*_sprite_instances$/, 'admitted to the first-flight compile');
    assert.equal(mesh.userData.sfLeanProof, true, 'opted in to the lean draw proof');
  }
});

test('on an integrated GPU the lean owner charges smoke to the sprite budget and keeps it alive', () => {
  const { system, state } = makeOwner();
  state.render.gpu = { tier: 'integrated' };
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 1, 4000);
  camera.position.set(0, 300, 0);
  state.render.camera = camera;
  for (let k = 0; k < 20; k++) system._spawnSprite(2, k * 3, 0.1, 40, 4, 1, 2.5, 0.4, 0, '#777777', 0, 0);
  system.update(H);
  const pool = system._leanEffects;
  assert.equal(pool.liveCount('puff'), 20, 'no puff is evicted by the budget');
  let drawn = 0;
  for (let slot = 0; slot < pool.families.puff.highWater; slot++) if (pool.evaluate('puff', slot)) drawn++;
  assert.equal(drawn, 14, 'the flipSmoke bucket cap limits what draws');
  assert.ok(system._spriteBatches.budgetDropped >= 6, 'hidden puffs count as budget drops');
  assert.ok(system._spriteBatches.overdrawArea > 0, 'drawn smoke is charged to the overdraw area');
  // Heavy fight: shock rings already spent the overdraw area, so from the fifth puff on the
  // smoke waits (legacy wrote smoke last, against what flashes and rings left).
  for (let k = 0; k < 2; k++) system._spawnSprite(1, 0, 0.5, 40, 2, 500, 520, 0.8, 0, '#88ccff', 0, 0);
  system.update(H);
  assert.ok(system._liveSpriteCount >= 2, 'the sprite pass runs in full');
  drawn = 0;
  for (let slot = 0; slot < pool.families.puff.highWater; slot++) if (pool.evaluate('puff', slot)) drawn++;
  assert.equal(drawn, 4, 'only the always-admitted first four puffs draw over a spent budget');
  assert.equal(pool.liveCount('puff'), 20, 'and every puff is still alive');
  state.render.gpu = { tier: 'discrete' };
  system.update(H);
  drawn = 0;
  for (let slot = 0; slot < pool.families.puff.highWater; slot++) if (pool.evaluate('puff', slot)) drawn++;
  assert.equal(drawn, 20, 'off budget every puff draws');
});

test('the opening hold keeps lean spawns out, like the legacy pool', () => {
  const { system, state } = makeOwner();
  getLoadSession(state.render).holds.vfxFrozen = true;
  const c = new THREE.Color('#ffffff');
  assert.equal(system._spawnParticle(0, 0, 1, 0, 1, 1, 1, c, c, 1, 0, 0), null);
  assert.equal(system._leanEffects.stats.spawns, 0);
});

test('destroy releases the lean families from the dynamic upload coordinator', () => {
  // makeOwner's scene has no coordinator; build one first so the families register as owners.
  const scene = new THREE.Scene();
  const coordinator = createDynamicBufferCoordinator(scene);
  const { system, state } = makeOwner();
  state.render.scene = scene;
  system._initLeanEffects(scene, 64);
  const poolOwners = () => coordinator.owners.filter((owner) => /^vfx-gpu-pool-/.test(owner.id));
  assert.ok(poolOwners().length >= 2, 'the lean families register as upload owners');
  const pool = system._leanEffects;
  const meshes = pool.meshes();
  system.destroy();
  assert.deepEqual(poolOwners().map((owner) => owner.id), [], 'no vfx-gpu-pool owner outlives destroy');
  assert.equal(system._leanEffects, null);
  for (const mesh of meshes) assert.equal(mesh.parent, null, `${mesh.name} is detached`);
  coordinator.dispose();
});
