// Short wakes behind light bodies, and the 500-row frame they have to fit in.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createLightSwarm, LIGHT_TRAIL_SECONDS, LIGHT_TRAIL_MIN_SPEED } from '../src/render/lightSwarm.js';
import { ensureLightHullBytes } from '../src/render/lightHulls.js';
import { RENDER_LIGHT_STRIDE as S, RENDER_LIGHT_SHOT_STRIDE as SS } from '../src/core/renderTable.js';

const bytes = await ensureLightHullBytes();
const row = (slot, x, z, { thrust = 1, gen = 0, kind = 1, flags = 0, pattern = 0, phase = 0 } = {}) =>
  [slot, gen, x, z, 1, 0, 1, kind + 8 * phase + 64 * pattern + flags, 1, 0, 0, 0, 0, 0, 0, 10, thrust, 0, 0, 0];
const tickOf = (simTime, rows) => ({ simTime, epoch: 1, lifecycleGeneration: 1, lightOriginX: 0, lightOriginZ: 0,
  lightCount: rows.length, lightShotCount: 0, light: new Float32Array(rows.flat()), lightShots: new Float32Array(SS) });
const ORIGIN = { x: 0, z: 0 };
const DT = 1 / 60;
/** Frames enough for the engine glow to ease up, each body moving at `speed` along +X. */
function fly(swarm, speed, options) {
  for (let f = 1; f < 40; f++) {
    swarm.update({ slotA: tickOf(f * DT, [row(0, speed * (f - 1) * DT, 0, options)]),
      slotB: tickOf((f + 1) * DT, [row(0, speed * f * DT, 0, options)]), alpha: 1 }, ORIGIN);
  }
  return swarm.batches.trails;
}

test('a driven body wears a short wake behind it; slow, tumbling and unpowered ones wear none', () => {
  const swarm = createLightSwarm(new THREE.Scene(), { hullBytes: bytes });
  const trails = fly(swarm, 200);
  assert.equal(trails.count, 1);
  const length = Math.hypot(trails.matrices[0], trails.matrices[2]);
  assert.ok(Math.abs(length - Math.min(200 * LIGHT_TRAIL_SECONDS, 50)) < 0.01, `length ${length}`);
  const head = trails.matrices[12] + length / 2, body = 200 * 39 * DT;
  assert.ok(head < body - 7, 'the wake starts astern');
  assert.ok(trails.mesh.visible && trails.mesh.material.blending === THREE.NormalBlending, 'drawn over, never added');
  swarm.dispose();
  for (const [speed, options] of [[LIGHT_TRAIL_MIN_SPEED - 5, {}], [200, { flags: 1024 }], [200, { thrust: 0, kind: 3 }]]) {
    const other = createLightSwarm(new THREE.Scene(), { hullBytes: bytes });
    assert.equal(fly(other, speed, options).count, 0, `${speed} ${JSON.stringify(options)}`);
    other.dispose();
  }
});

test('after a renderer reset the rebuilt swarm draws the same wake into a fresh scene', () => {
  const first = createLightSwarm(new THREE.Scene(), { hullBytes: bytes });
  const before = Array.from(fly(first, 200).matrices.subarray(0, 16));
  first.dispose();
  const scene = new THREE.Scene();
  const second = createLightSwarm(scene, { hullBytes: bytes });
  const after = fly(second, 200);
  assert.deepEqual(Array.from(after.matrices.subarray(0, 16)), before);
  assert.equal(after.mesh.parent, scene);
  assert.ok(after.mesh.instanceMatrix.version > 0);
  second.dispose();
});

test('500 rows: no drops, one upload range an attribute, and a measured frame', () => {
  const swarm = createLightSwarm(new THREE.Scene(), { hullBytes: bytes });
  const ticks = Array.from({ length: 240 }, (_, f) => tickOf((f + 1) * DT, Array.from({ length: 500 }, (_, i) =>
    row(i, (i % 25) * 30 + f * (2 + (i % 3)), Math.floor(i / 25) * 30, { gen: Math.floor((f + i) / 500) }))));
  const times = [];
  let grown = 0;
  for (let f = 1; f < ticks.length; f++) {
    const pair = { slotA: ticks[f - 1], slotB: ticks[f], alpha: 0.5 };
    const heap = process.memoryUsage().heapUsed;
    const at = performance.now();
    swarm.update(pair, ORIGIN, true);
    times.push(performance.now() - at);
    if (f > 120) grown += Math.max(0, process.memoryUsage().heapUsed - heap);
  }
  times.sort((a, b) => a - b);
  console.log(`# 500 rows: p50 ${times[times.length >> 1].toFixed(3)} ms p95 ${times[Math.floor(times.length * 0.95)].toFixed(3)} ms; heap growth per frame after warm-up ${(grown / 119 / 1024).toFixed(1)} KB; trails ${swarm.stats.trails}, glows ${swarm.stats.glows}`);
  assert.equal(swarm.stats.droppedBodies + swarm.stats.droppedMarks, 0);
  assert.ok(swarm.stats.trails > 400);
  for (const mesh of swarm.meshes()) assert.ok(mesh.instanceMatrix.updateRanges.length <= 1);
  swarm.dispose();
});
