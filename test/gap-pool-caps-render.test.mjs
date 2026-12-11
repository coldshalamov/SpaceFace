import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { POOL_CAPS, checkPoolCaps } from '../src/core/poolCaps.js';
import { createFloorMarksSystem } from '../src/render/floorMarks.js';
import { createGpuParticlePool } from '../src/render/vfx/gpuParticlePool.js';
import { QuarksVfxSystem } from '../src/render/vfx/quarksSystem.js';

test('live render producers register and bound their pools while retiring old matter', () => {
  const scene = new THREE.Scene();
  const marks = createFloorMarksSystem(scene);
  marks.update(0, { active: true, state: { entities: new Map() } });
  const particles = createGpuParticlePool(scene);
  const debris = new QuarksVfxSystem({ scene });
  for (let i = 0; i < 200; i++) marks.addStrikeScorch(i * 20, 0);
  for (let i = 0; i < 1000; i++) particles.spawnSpark(0, 0, 0, 0, 0, 0, i);
  for (let i = 0; i < 30; i++) debris.spawnCollisionSpall(0, 0, 0, 1, 0, 0, 20);
  let caps = checkPoolCaps(scene);
  assert.deepEqual(Object.keys(caps).sort(), ['debris', 'decals', 'particles']);
  for (const pool of Object.values(caps)) assert.equal(pool.over, 0);
  assert.ok(caps.decals.count > 0);
  assert.ok(caps.particles.count > 0);
  assert.ok(caps.debris.count > 0);
  assert.equal(caps.decals.cap, 120);
  assert.equal(caps.particles.cap, 600);
  assert.equal(caps.debris.cap, 300);
  assert.ok(debris.collisionSpall.particles.some((p) => p.sfRetireAge >= 0));
  assert.ok(particles.families.spark.data.some((v, i) => i % 32 === 28 && v > -9999));
  const particleSpawns = particles.stats.spawns;
  for (let i = 0; i < 50; i++) { marks.ring.step(0.05); particles.advance(0.05); debris.update(0.05); }
  caps = checkPoolCaps(scene);
  assert.ok(particles.stats.spawns > particleSpawns, 'waiting particles use faded slots');
  assert.ok(debris._solidSerial > POOL_CAPS.debris.cap, 'waiting fragments use faded slots');
  assert.ok(caps.debris.count < POOL_CAPS.debris.cap);
  assert.ok(caps.particles.count < POOL_CAPS.particles.cap);
  marks.dispose(); particles.dispose(); debris.dispose();
  assert.deepEqual(checkPoolCaps(scene), {});
});

test('a floor mark fades to retirement at the table lifetime', () => {
  const scene = new THREE.Scene();
  const marks = createFloorMarksSystem(scene);
  marks.update(0, { active: true, state: { entities: new Map() } });
  const slot = marks.addStrikeScorch(10, 10);
  marks.ring.step(59);
  assert.equal(marks.ring.active[slot], 1);
  assert.equal(marks.ring.retiring[slot], 1);
  marks.ring.step(1);
  assert.equal(marks.ring.active[slot], 0);
  marks.dispose();
});
