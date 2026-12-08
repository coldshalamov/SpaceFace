// rc.fx-pool-families: the chip debris families on the GPU-aged pool.
//
// Chip covers the six quarks material families (spall, shards, casings, ejecta, shrapnel, cargo
// debris) as lit instanced meshes: authored fragment geometry, the authored MeshStandardMaterial
// fragment stage verbatim, and a GPU-aged vertex stage injected through onBeforeCompile. These
// tests pin the CPU-side contract: burst count and lifetime ranges against the quarks twins,
// deterministic hash(eventId, j) placement, cone spread, heat colour endpoints, retirement, and
// the material injection itself.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import {
  GPU_CHIP_FAMILIES,
  createGpuParticlePool,
  hash01,
} from '../src/render/vfx/gpuParticlePool.js';

const STRIDE = 28;

function makePool(chipCapacities = { 'chip-metal': 64 }) {
  return createGpuParticlePool(new THREE.Scene(), {
    shardCapacity: 2,
    streakCapacity: 2,
    chipCapacities,
  });
}

test('chip families build one instanced mesh each, absent without capacity', () => {
  const pool = makePool({ 'chip-metal': 8, 'chip-ice': 8 });
  const ids = pool.familyList().map((f) => f.id);
  assert.ok(ids.includes('chip-metal'));
  assert.ok(ids.includes('chip-ice'));
  assert.ok(!ids.includes('chip-stone'));
  assert.ok(!ids.includes('chip-cargo'));
  const mesh = pool.families['chip-metal'].mesh;
  assert.ok(mesh.geometry.isInstancedBufferGeometry);
  assert.ok(mesh.geometry.getAttribute('normal'), 'lit meshes need their normals');
  assert.ok(mesh.geometry.getAttribute('uv'), 'atlas-mapped meshes need their uvs');
});

test('the four chip family ids cover the authored fragment families', () => {
  assert.deepEqual(GPU_CHIP_FAMILIES, ['chip-metal', 'chip-stone', 'chip-ice', 'chip-cargo']);
});

test('burst count and lifetimes match the quarks casing twin ranges', () => {
  // quarks casingEjection: startLife IntervalValue(0.9, 1.5), cone angle 0.4, speed 4..9.
  const pool = makePool();
  const written = pool.spawnChipBurst('chip-metal', 0, 1, 0, 0, 0.4, 1, {
    count: 12, coneAngle: 0.4, speedMin: 4, speedMax: 9, lifeMin: 0.9, lifeMax: 1.5, seed: 11,
  });
  assert.equal(written, 12);
  const d = pool.families['chip-metal'].data;
  for (let i = 0; i < 12; i++) {
    const life = d[i * STRIDE + 7];
    assert.ok(life >= 0.9 && life <= 1.5, `life ${life} in the casing range`);
    const speed = Math.hypot(d[i * STRIDE + 4], d[i * STRIDE + 5], d[i * STRIDE + 6]);
    assert.ok(speed >= 4 && speed <= 9, `speed ${speed} in the casing range`);
  }
});

test('burst directions stay inside the cone around the axis', () => {
  const pool = makePool();
  pool.spawnChipBurst('chip-metal', 0, 1, 0, 0, 1, 0, { count: 24, coneAngle: 0.4, seed: 3 });
  const d = pool.families['chip-metal'].data;
  for (let i = 0; i < 24; i++) {
    const vx = d[i * STRIDE + 4]; const vy = d[i * STRIDE + 5]; const vz = d[i * STRIDE + 6];
    const speed = Math.hypot(vx, vy, vz);
    const cosAngle = vy / speed; // axis is +y
    assert.ok(cosAngle >= Math.cos(0.4) - 1e-4, `particle ${i} leaves the cone: cos ${cosAngle}`);
  }
});

test('hash(seed, j) placement is deterministic and seed-sensitive', () => {
  const write = (seed) => {
    const pool = makePool();
    pool.spawnChipBurst('chip-metal', 0, 1, 0, 0, 0.4, 1, { count: 6, seed });
    return Array.from(pool.families['chip-metal'].data.slice(0, 6 * STRIDE));
  };
  assert.deepEqual(write(42), write(42));
  assert.notDeepEqual(write(42), write(43));
});

test('heat colour endpoints land in the record for the vertex-stage multiply', () => {
  const pool = makePool();
  pool.spawnChip('chip-metal', 0, 1, 0, 1, 0, 0, 1, 1, 0.2,
    1.25, 1.05, 0.55, 0.3, 0.24, 0.14, 0, 0.5);
  const d = pool.families['chip-metal'].data;
  assert.ok(Math.abs(d[16] - 1.25) < 1e-6);
  assert.ok(Math.abs(d[17] - 1.05) < 1e-6);
  assert.ok(Math.abs(d[20] - 0.3) < 1e-6);
  assert.ok(Math.abs(d[22] - 0.14) < 1e-6);
});

test('chip records retire with the pool clock like every other family', () => {
  const pool = makePool();
  pool.spawnChipBurst('chip-metal', 0, 1, 0, 0, 0.4, 1, { count: 5, lifeMin: 0.2, lifeMax: 0.3, seed: 5 });
  pool.advance(1 / 60);
  assert.equal(pool.liveCount('chip-metal'), 5);
  for (let i = 0; i < 30; i++) pool.advance(1 / 60);
  assert.equal(pool.liveCount('chip-metal'), 0);
});

test('the chip material carries the GPU-aging injection and stays a lit standard material', () => {
  const pool = makePool();
  const material = pool.families['chip-metal'].material;
  assert.equal(material.type, 'MeshStandardMaterial');
  assert.equal(material.emissiveIntensity, 0, 'solids never self-illuminate (rule M1)');
  assert.equal(typeof material.onBeforeCompile, 'function');
  // The injection is what makes the family GPU-aged: verify it patches both stages.
  const shader = { uniforms: {}, vertexShader: '#include <beginnormal_vertex>\n#include <begin_vertex>', fragmentShader: '#include <color_fragment>' };
  material.onBeforeCompile(shader);
  assert.ok(shader.vertexShader.includes('gpChipPosition'), 'closed-form position injected');
  assert.ok(shader.vertexShader.includes('gpChipRotate'), 'analytic tumble injected');
  assert.ok(shader.fragmentShader.includes('vGpHeat'), 'heat multiply injected into the fragment stage');
  assert.ok(shader.uniforms.uGpTime, 'pool clock shared into the program');
});

test('hash01 stays inside [0, 1) and is stable', () => {
  for (const [seed, j, ch] of [[0, 0, 1], [7, 13, 4], [999983, 255, 6]]) {
    const v = hash01(seed, j, ch);
    assert.ok(v >= 0 && v < 1);
    assert.equal(v, hash01(seed, j, ch));
  }
  assert.notEqual(hash01(7, 0, 1), hash01(7, 0, 2), 'channels decorrelate');
  assert.notEqual(hash01(7, 0, 1), hash01(7, 1, 1), 'indices decorrelate');
});
