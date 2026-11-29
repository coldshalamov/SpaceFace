import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { runtimeAssetUrl } from '../../core/runtimeAssetUrl.js';
import {
  FOUNDRY_IBL_BAKED_MANIFEST_URL, FOUNDRY_IBL_BAKED_URL, FOUNDRY_IBL_TARGET_MEAN_RADIANCE, FOUNDRY_IBL_URL, IBL_PMREM_CUBE_SIZE,
  loadBakedFoundryIblTexture, neutralizeHdrGreenCast, normalizeHdrMeanRadiance, reuseVerifiedFoundryIblTexture,
} from '../foundryEnvironment.js';

export async function loadPictureFoundryIbl(signal, fetchImpl) {
  signal.throwIfAborted();
  const assetUrl = path => runtimeAssetUrl(path.replace(/^\//, ''), import.meta.url);
  const reused = fetchImpl === undefined
    ? reuseVerifiedFoundryIblTexture(THREE, assetUrl(FOUNDRY_IBL_BAKED_URL), assetUrl(FOUNDRY_IBL_BAKED_MANIFEST_URL))
    : null;
  if (reused) return reused;
  const fetcher = fetchImpl ?? globalThis.fetch;
  const fetchAsset = path => fetcher(assetUrl(path), { signal });
  const baked = await loadBakedFoundryIblTexture(THREE, {
    fetchImpl: fetchAsset,
  });
  if (signal.aborted) {
    baked?.dispose();
    signal.throwIfAborted();
  }
  if (baked) return baked;

  // Fetch directly so both formats can be cancelled. Use the same Radiance decoder,
  // texture flags and luminance transforms as the production loader.
  const response = await fetchAsset(FOUNDRY_IBL_URL);
  if (!response.ok) throw new Error(`Foundry picture environment could not load (${response.status})`);
  const bytes = await response.arrayBuffer();
  signal.throwIfAborted();
  const texture = new HDRLoader().setDataType(THREE.FloatType).createDataTexture(bytes);
  texture.mapping = THREE.EquirectangularReflectionMapping;
  normalizeHdrMeanRadiance(texture, FOUNDRY_IBL_TARGET_MEAN_RADIANCE);
  neutralizeHdrGreenCast(texture);
  texture.needsUpdate = true;
  return texture;
}

export async function preparePictureFoundryEnvironment(renderer, scene, signal) {
  const source = await loadPictureFoundryIbl(signal);
  const bakeScene = new THREE.Scene();
  let generator;
  let target;
  try {
    signal.throwIfAborted();
    if (renderer.getContext().isContextLost()) throw new Error('Foundry picture context lost before environment bake');
    generator = new THREE.PMREMGenerator(renderer);
    bakeScene.background = source;
    // The private capture contains only the background. Keep the authored size and orientation.
    target = generator.fromScene(bakeScene, 0, 0.1, 1000, { size: IBL_PMREM_CUBE_SIZE, depthBuffer: false });
    if (renderer.getContext().isContextLost()) throw new Error('Foundry picture context lost during environment bake');
  } catch (error) {
    target?.dispose();
    throw error;
  } finally {
    bakeScene.background = null;
    try { generator?.dispose(); }
    finally { source.dispose(); }
  }

  const map = target.texture;
  scene.environment = map;
  return {
    source: source.userData.foundryIblBaked?.verified ? 'verified-f32' : 'radiance-hdr',
    dispose() {
      if (!target) return;
      if (scene.environment === map) scene.environment = null;
      target.dispose();
      target = null;
    },
  };
}
