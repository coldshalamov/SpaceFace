// Harness for lanes that ride the shared GPU particle pool (F4-VFX): publish a pool the way
// the vfx owner does at boot, so kit-lane tests emit into a real family. Pair every publish
// with unpublish in a finally (or use withSparkPool) so suites never leak the singleton.
import * as THREE from 'three';
import { createGpuParticlePool, setSharedGpuParticlePool } from '../src/render/vfx/gpuParticlePool.js';

export function publishSparkPool({ sparkCapacity = 4096, scene = null } = {}) {
  const sc = scene || new THREE.Scene();
  const pool = createGpuParticlePool(sc, {
    shardCapacity: 8,
    streakCapacity: 8,
    sparkCapacity,
  });
  setSharedGpuParticlePool(pool);
  return pool;
}

export function unpublishSparkPool() {
  setSharedGpuParticlePool(null);
}
