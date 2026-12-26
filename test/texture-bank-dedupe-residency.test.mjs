import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import * as THREE from 'three';

import { EmbeddedKtx2TexturePlugin } from '../src/render/embeddedKtx2Textures.js';
import { imageSourceDedupeStats, resetImageSourceDedupeForTests, verifiedImageSourceKey } from '../src/render/imageSourceDedupe.js';
import {
  createPackageDetachManifest,
  detachPackageTexture,
  detachedTextureUploadPending,
  isPackageTextureDetached,
  resetPackageDetachManifestsForTests,
} from '../src/render/packageCpuDetach.js';
import { invalidateResidencyContextGeneration } from '../src/render/residencyManager.js';
import {
  releaseSharedBankImageSource as releaseSharedImageSource,
  adoptTextureImageSource, sharedImageSourceEntry, sharedImageTextureFor, registerBankTexture,
  bankTextureEntryFor,
  bankTextureRefCount,
  isBankTextureDetached,
  isBankTextureGpuResident,
  pinTextureBankForSector,
  refillBankTextures,
  resetTextureBankForTests,
  textureBankStats,
  unpinTextureBankSector,
} from '../src/render/textureBank.js';

function fixtureBytes(seed = 1) {
  const bytes = new Uint8Array(64);
  for (let i = 0; i < bytes.length; i++) bytes[i] = (seed * 37 + i * 11) & 0xff;
  return bytes;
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

function makeVerifiedParser(bytes, loader, options = {}) {
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const uri = `../_shared/images/${sha256}.ktx2`;
  const verified = new Map([[uri, bytes]]);
  verified.sourceKeys = new Map([[uri, verifiedImageSourceKey(sha256, bytes.byteLength, 'image/ktx2')]]);
  const parser = makeParser(bytes, loader, options);
  parser.json.images = [{ uri, mimeType: 'image/ktx2', name: 'shared_atlas' }];
  parser.verifiedExternalKtx2Resources = verified;
  parser.verifiedExternalKtx2SourceKeys = verified.sourceKeys;
  return parser;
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
  const bytes = fixtureBytes(7);
  const loader = fakeKtx2Loader();

  // Package A decodes, uploads to GPU, and detaches CPU mipmaps[].
  const texA = await new EmbeddedKtx2TexturePlugin(makeParser(bytes, loader)).loadTexture(0);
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
  const texB = await new EmbeddedKtx2TexturePlugin(makeParser(bytes, loader)).loadTexture(0);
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
  const bytes = fixtureBytes(11);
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
  const bytes = fixtureBytes(13);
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

test('alternate sampler and colour views stay distinct bank entries and refill once per source', async () => {
  const bytes = fixtureBytes(17);
  const loader = fakeKtx2Loader();
  const srgbClamp = await new EmbeddedKtx2TexturePlugin(makeParser(bytes, loader, {
    sampler: { wrapS: 33071, wrapT: 33071 }, srgb: true,
  })).loadTexture(0);
  const linearRepeat = await new EmbeddedKtx2TexturePlugin(makeParser(bytes, loader, {
    sampler: { wrapS: 10497, wrapT: 10497 }, srgb: false,
  })).loadTexture(0);

  assert.equal(loader.calls, 1, 'one shared transcode supplies both views');
  assert.notEqual(srgbClamp, linearRepeat, 'distinct sampler/colour views are not the same texture object');
  assert.equal(srgbClamp.colorSpace, THREE.SRGBColorSpace);
  assert.equal(linearRepeat.colorSpace, THREE.NoColorSpace);
  assert.equal(srgbClamp.wrapS, THREE.ClampToEdgeWrapping);
  assert.equal(linearRepeat.wrapS, THREE.RepeatWrapping);

  const entryA = bankTextureEntryFor(srgbClamp);
  const entryB = bankTextureEntryFor(linearRepeat);
  assert.ok(entryA && entryB);
  assert.notEqual(entryA, entryB);
  assert.notEqual(entryA.bankKey, entryB.bankKey);
  assert.equal(entryA.source, entryB.source, 'alternate views share one immutable image source');

  // Release both views through the bank (all live users resident and covered).
  assert.equal(releaseSharedImageSource(srgbClamp, () => true, () => true), true);
  assert.equal(isBankTextureDetached(srgbClamp), true);
  assert.equal(isBankTextureDetached(linearRepeat), true);
  assert.equal(srgbClamp.mipmaps.length, 0);
  assert.equal(linearRepeat.mipmaps.length, 0);

  // One manifest provider restores both views from a single source decode.
  let refillDecodes = 0;
  createPackageDetachManifest({
    contentHash: 'pkg-views',
    assetId: 'views',
    resources: [srgbClamp],
  }, {
    redecode: async () => {
      refillDecodes += 1;
      const fresh = new THREE.CompressedTexture(
        [{ data: new Uint8Array(64).fill(23), width: 4, height: 4 }], 4, 4, THREE.RGBA_BPTC_Format);
      fresh.name = srgbClamp.name;
      return { resources: [fresh] };
    },
    collectResources: template => template.resources,
  });

  const receipt = await refillBankTextures([srgbClamp, linearRepeat]);
  assert.equal(refillDecodes, 1, 'one refill for the shared source');
  assert.equal(receipt.textures, 2, 'both alternate views receive the donor payload');
  assert.equal(srgbClamp.mipmaps.length, 1);
  assert.equal(linearRepeat.mipmaps.length, 1);
  assert.equal(isBankTextureDetached(srgbClamp), false);
  assert.equal(isBankTextureDetached(linearRepeat), false);
  assert.equal(srgbClamp.colorSpace, THREE.SRGBColorSpace, 'colour view preserved');
  assert.equal(linearRepeat.colorSpace, THREE.NoColorSpace, 'alternate colour view preserved');
  assert.equal(srgbClamp.wrapS, THREE.ClampToEdgeWrapping, 'sampler view preserved');
  assert.equal(linearRepeat.wrapS, THREE.RepeatWrapping, 'alternate sampler view preserved');
  assert.equal(bankTextureEntryFor(srgbClamp), entryA);
  assert.equal(bankTextureEntryFor(linearRepeat), entryB);
  srgbClamp.dispose();
  linearRepeat.dispose();
});

test('verified shared map refills from retained source bytes after CPU release and device loss', async () => {
  const bytes = fixtureBytes(19);
  const loader = fakeKtx2Loader();

  const texA = await new EmbeddedKtx2TexturePlugin(makeVerifiedParser(bytes, loader)).loadTexture(0);
  assert.equal(loader.calls, 1);
  assert.equal(imageSourceDedupeStats().digests, 0, 'verified identity is carried in, never rehashed');
  assert.deepEqual(bytes, fixtureBytes(19), 'the retained verified bytes survive the transcoder handoff');

  createPackageDetachManifest({
    contentHash: 'pkg-verified',
    assetId: 'verified',
    resources: [texA],
  }, {
    redecode: async () => { throw new Error('manifest redecode must not run'); },
    collectResources: () => [texA],
  });
  assert.equal(detachPackageTexture(texA), true, 'Package A frees CPU mips after upload');
  assert.equal(texA.mipmaps.length, 0);
  assert.equal(isBankTextureDetached(texA), true);

  // Device loss makes the detached GPU payload unusable; recovery must come from the
  // retained verified source bytes, not from reparsing the package manifest.
  invalidateResidencyContextGeneration();
  const receipt = await refillBankTextures([texA]);
  assert.equal(loader.calls, 2, 'retained verified bytes re-decode exactly once');
  assert.equal(receipt.textures, 1);
  assert.equal(texA.mipmaps.length, 1);
  assert.equal(isBankTextureDetached(texA), false);
  assert.equal(texA.colorSpace, THREE.SRGBColorSpace, 'colour view preserved across refill');
  texA.dispose();
});

test('disposing the last shared view retires both the decode and the source record', () => {
  resetImageSourceDedupeForTests();
  for (let i = 0; i < 32; i++) {
    const key = 'atlas-' + i;
    const native = new THREE.Texture({ width: 16, height: 16 });
    const owner = adoptTextureImageSource(key, native);
    const view = sharedImageTextureFor(key);
    const restore = i % 2 ? { key: 'atlas', run: async () => null } : null;
    registerBankTexture(owner, { detachable: true, restore });
    registerBankTexture(view, { detachable: true });
    assert.equal(textureBankStats().sources, 1);
    owner.dispose();
    assert.equal(sharedImageSourceEntry(view).owner, view);
    assert.equal(imageSourceDedupeStats().users, 1);
    assert.equal(textureBankStats().sources, 1);
    releaseSharedImageSource(view, () => true);
    view.dispose();
    assert.equal(textureBankStats().sources, 0);
    assert.equal(textureBankStats().entries, 0);
    assert.equal(sharedImageTextureFor(key), null);
  }
});
