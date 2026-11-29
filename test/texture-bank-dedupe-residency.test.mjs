import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';

import { EmbeddedKtx2TexturePlugin } from '../src/render/embeddedKtx2Textures.js';
import { resetImageSourceDedupeForTests } from '../src/render/imageSourceDedupe.js';
import {
  createPackageDetachManifest,
  detachPackageTexture,
  detachedTextureUploadPending,
  isPackageTextureDetached,
  resetPackageDetachManifestsForTests,
} from '../src/render/packageCpuDetach.js';
import { invalidateResidencyContextGeneration } from '../src/render/residencyManager.js';
import {
  bankTextureRefCount,
  isBankTextureGpuResident,
  pinTextureBankForSector,
  resetTextureBankForTests,
  textureBankStats,
  unpinTextureBankSector,
} from '../src/render/textureBank.js';

function firstImageBytes(file) {
  const b = readFileSync(file);
  const n = b.readUInt32LE(12);
  const json = JSON.parse(b.subarray(20, 20 + n).toString('utf8'));
  const image = json.images.find((i) => i.mimeType === 'image/ktx2');
  const view = json.bufferViews[image.bufferView];
  const start = 20 + n + 8 + (view.byteOffset || 0);
  return b.subarray(start, start + view.byteLength);
}

function makeParser(bytes, loader, { sampler = {}, srgb = true, texCoord = 0 } = {}) {
  return {
    json: {
      images: [{ bufferView: 0, mimeType: 'image/ktx2', name: 'shared_atlas' }],
      textures: [{ sampler: 0, extensions: { KHR_texture_basisu: { source: 0 } } }],
      samplers: [sampler],
      materials: [
        srgb
          ? { pbrMetallicRoughness: { baseColorTexture: { index: 0, ...(texCoord ? { texCoord } : {}) } } }
          : { normalTexture: { index: 0, ...(texCoord ? { texCoord } : {}) } },
      ],
    },
    options: { ktx2Loader: loader },
    sourceCache: {},
    textureCache: {},
    associations: new Map(),
    getDependency: () => Promise.resolve(Uint8Array.from(bytes).buffer),
  };
}

function fakeKtx2Loader() {
  let calls = 0;
  return {
    get calls() { return calls; },
    parse(_bytes, onLoad) {
      calls += 1;
      const tex = new THREE.CompressedTexture(
        [{ data: new Uint8Array(64), width: 4, height: 4 }],
        4,
        4,
        THREE.RGBA_BPTC_Format,
      );
      tex.needsUpdate = true;
      onLoad(tex);
    },
  };
}

test.beforeEach(() => {
  resetImageSourceDedupeForTests();
  resetTextureBankForTests();
  resetPackageDetachManifestsForTests();
});

test('a second GLB reuses a canonical GPU-resident KTX2 texture after Package A detaches CPU mips (zero re-transcode, zero upload stall)', async () => {
  const bytesA = firstImageBytes('assets/ships/release/render-packages/drifter-production-v1/render.glb');
  const bytesB = firstImageBytes('assets/ships/release/render-packages/wasp/render.glb');
  assert.deepEqual(bytesA, bytesB, 'both released ships share the exact same KTX2 bytes');

  const loader = fakeKtx2Loader();

  // Package A decodes, uploads to GPU, and detaches CPU mipmaps[].
  const texA = await new EmbeddedKtx2TexturePlugin(makeParser(bytesA, loader)).loadTexture(0);
  assert.equal(loader.calls, 1);
  assert.equal(texA.mipmaps.length, 1);
  assert.equal(texA.colorSpace, THREE.SRGBColorSpace);

  createPackageDetachManifest({
    contentHash: 'pkg-a',
    assetId: 'drifter',
    resources: [texA],
  }, { redecode: async () => ({}), collectResources: () => [texA] });

  // Simulate proven WebGL upload on renderer.properties.
  const gpuProps = new WeakMap();
  gpuProps.set(texA, { __version: texA.version, __webglTexture: { id: 'gpu-1' } });
  const fakeProperties = { get: (t) => gpuProps.get(t) };

  assert.equal(detachPackageTexture(texA), true, 'Package A frees CPU mips after upload');
  assert.equal(texA.mipmaps.length, 0, 'CPU mips are empty');
  assert.equal(isPackageTextureDetached(texA), true);
  assert.equal(isBankTextureGpuResident(texA), true);

  // Package B loads the same KTX2 texture AFTER Package A freed CPU mipmaps.
  const texB = await new EmbeddedKtx2TexturePlugin(makeParser(bytesB, loader)).loadTexture(0);
  assert.equal(loader.calls, 1, 'ZERO duplicate Basis WASM transcodes on detached GPU-resident hit');
  assert.equal(texB, texA, 'Package B binds the exact canonical GPU-resident THREE.CompressedTexture');
  assert.equal(detachedTextureUploadPending(texB, fakeProperties), false,
    'Package B draws immediately without triggering unreadyDrawGuard or rehydrate');
  assert.equal(bankTextureRefCount(texA), 2);
  assert.equal(textureBankStats().detachedGpuHits, 1);

  // Disposing Package A must NOT destroy the shared GPU handle while Package B still uses it.
  let nativeDisposed = 0;
  texA.addEventListener('dispose', () => { nativeDisposed += 1; });
  texA.dispose();
  assert.equal(nativeDisposed, 0, 'dispose deferred while Package B still holds ref');
  assert.equal(bankTextureRefCount(texB), 1);

  // Pinning for the active sector also keeps the canonical texture alive after Package B disposes.
  pinTextureBankForSector('sector_helios_prime', [texB]);
  texB.dispose();
  assert.equal(nativeDisposed, 0, 'dispose deferred while active sector pin holds texture');

  unpinTextureBankSector('sector_helios_prime');
  assert.equal(nativeDisposed, 1, 'native dispose fires once both refs and sector pins drop');
});

test('WebGL context loss invalidates detached GPU-reuse so the next load decodes fresh mips', async () => {
  const bytes = firstImageBytes('assets/ships/release/render-packages/wasp/render.glb');
  const loader = fakeKtx2Loader();

  const texA = await new EmbeddedKtx2TexturePlugin(makeParser(bytes, loader)).loadTexture(0);
  createPackageDetachManifest({
    contentHash: 'pkg-ctx',
    assetId: 'wasp',
    resources: [texA],
  }, { redecode: async () => ({}), collectResources: () => [texA] });
  detachPackageTexture(texA);
  assert.equal(isBankTextureGpuResident(texA), true);

  // Context loss bumps residency context generation.
  invalidateResidencyContextGeneration();
  assert.equal(isBankTextureGpuResident(texA), false, 'stale context generation is no longer reusable');

  const texAfterLoss = await new EmbeddedKtx2TexturePlugin(makeParser(bytes, loader)).loadTexture(0);
  assert.equal(loader.calls, 2, 'must re-transcode fresh mips after context loss');
  assert.notEqual(texAfterLoss, texA);
  assert.equal(texAfterLoss.mipmaps.length, 1, 'restored context receives intact mip chain');
  texA.dispose();
  texAfterLoss.dispose();
});

test('texCoord > 0 clone-transform slots never reuse a CPU-detached canonical texture', async () => {
  const bytes = firstImageBytes('assets/ships/release/render-packages/wasp/render.glb');
  const loader = fakeKtx2Loader();

  const texA = await new EmbeddedKtx2TexturePlugin(makeParser(bytes, loader)).loadTexture(0);
  createPackageDetachManifest({
    contentHash: 'pkg-uv',
    assetId: 'wasp',
    resources: [texA],
  }, { redecode: async () => ({}), collectResources: () => [texA] });
  detachPackageTexture(texA);

  // Slot using texCoord: 1 causes GLTFLoader.assignTexture to call texture.clone(), which
  // requires intact CPU mipmaps; it must bypass detached GPU reuse and decode real mips.
  const texUv1 = await new EmbeddedKtx2TexturePlugin(makeParser(bytes, loader, { texCoord: 1 })).loadTexture(0);
  assert.equal(loader.calls, 2);
  assert.notEqual(texUv1, texA);
  assert.equal(texUv1.mipmaps.length, 1);
  texA.dispose();
  texUv1.dispose();
});
