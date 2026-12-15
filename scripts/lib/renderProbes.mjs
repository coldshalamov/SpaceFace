// Offline render probes. Microbenches live here, not in shipping render
// modules: nothing in src/render runs a bench harness.
import * as THREE from 'three';
import {
  ASTEROID_INSTANCE_TYPE_ID,
  ASTEROID_INSTANCE_VARIANT_COUNT,
  createAsteroidInstancePool,
  disposeAsteroidInstancePool,
  getAsteroidInstanceCameraCullExactCompare,
  registerAsteroidBaseLeaf,
  setAsteroidInstanceCameraCullExactCompare,
  syncAsteroidInstancePool,
} from '../../src/render/instanceLayer/instanceLayer.js';

/**
 * Portable microbench harness for asteroid-instance camera cull quantize.
 * Soft-GPU fps not claimed. exactCameraDirty=true restores pre-quantize residual.
 */
export function runAsteroidInstanceCameraDirtyMicrobench(options = {}) {
  const rockCount = Math.max(2, Math.floor(Number(options.rockCount) || 80));
  const frames = Math.max(10, Math.floor(Number(options.frames) || 2000));
  const jitterWu = Number.isFinite(Number(options.jitterWu)) ? Number(options.jitterWu) : 0.05;
  const exact = options.exactCameraDirty === true;
  const scene = new THREE.Scene();
  const pool = createAsteroidInstancePool(scene);
  const geometries = new Array(ASTEROID_INSTANCE_VARIANT_COUNT);
  for (let v = 0; v < ASTEROID_INSTANCE_VARIANT_COUNT; v++) {
    geometries[v] = new THREE.IcosahedronGeometry(1, 1);
  }
  const material = new THREE.MeshStandardMaterial({ color: 0x4a4540 });
  const roots = [];
  for (let id = 1; id <= rockCount; id++) {
    const variant = id % ASTEROID_INSTANCE_VARIANT_COUNT;
    const root = new THREE.Group();
    root.position.set((id % 20) * 40, 0, Math.floor(id / 20) * 40);
    const leaf = new THREE.Mesh(geometries[variant], material);
    leaf.scale.setScalar(8);
    leaf.userData.asteroidInstanceTypeId = ASTEROID_INSTANCE_TYPE_ID;
    leaf.userData.asteroidInstanceVariant = variant;
    root.userData.asteroidInstanceBody = leaf;
    root.add(leaf);
    scene.add(root);
    roots.push(root);
    registerAsteroidBaseLeaf(pool, { id, type: 'asteroid' }, root);
  }
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 8000);
  camera.position.set(0, 120, 180);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  camera.updateProjectionMatrix();
  const shadowCamera = new THREE.OrthographicCamera(-400, 400, 400, -400, 0.1, 4000);
  shadowCamera.position.set(80, 200, 80);
  shadowCamera.lookAt(0, 0, 0);
  shadowCamera.updateMatrixWorld(true);
  shadowCamera.updateProjectionMatrix();

  const priorExact = getAsteroidInstanceCameraCullExactCompare();
  setAsteroidInstanceCameraCullExactCompare(exact);
  try {
    pool.cameraState.view.initialized = false;
    pool.cameraState.view.values.fill(0);
    pool.cameraState.shadow.initialized = false;
    pool.cameraState.shadow.values.fill(0);
    pool.dirty = true;
    syncAsteroidInstancePool(pool, { camera, shadowCamera, recordsDirty: false });
    pool.dirty = false;

    let dirtyFrames = 0;
    let matrixEvals = 0;
    let matrixReuses = 0;
    const t0 = performance.now();
    for (let f = 0; f < frames; f++) {
      camera.position.x += jitterWu * Math.sin(f * 0.17);
      camera.position.z += jitterWu * 0.5 * Math.cos(f * 0.13);
      camera.updateMatrixWorld(true);
      // Capture pre-sync dirty via a probe: reset initialized false would cheat. Instead
      // compare cameraState after sync — if reuse path, matrixEvaluations stay 0.
      const stats = syncAsteroidInstancePool(pool, { camera, shadowCamera, recordsDirty: false });
      // stats.matrixEvaluations is absolute counter reset each sync — read directly.
      if ((stats.matrixEvaluations | 0) > 0) dirtyFrames++;
      matrixEvals += stats.matrixEvaluations | 0;
      matrixReuses += stats.matrixReuses | 0;
    }
    const ms = performance.now() - t0;
    return {
      rockCount,
      frames,
      jitterWu,
      exact,
      ms,
      dirtyFrames,
      dirtyRate: dirtyFrames / frames,
      matrixEvals,
      matrixReuses,
    };
  } finally {
    setAsteroidInstanceCameraCullExactCompare(priorExact);
    disposeAsteroidInstancePool(pool);
    for (const g of geometries) g.dispose();
    material.dispose();
  }
}
