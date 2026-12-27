import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

import * as THREE from 'three';

import {
  RENDER_PACKAGE_SCHEMA,
  RENDER_PACKAGE_SEMANTIC_EXTRAS_KEY,
  RENDER_PACKAGE_SEMANTIC_EXTRAS_SCHEMA,
  renderPackageContentIdentity,
  stableJsonStringify,
} from '../src/contracts/renderPackage.js';
import { createAssetResidencyRegistry } from '../src/render/residencyManager.js';
import { createRenderPackageLoader, fetchVerifiedRenderResources } from '../src/render/renderPackageLoader.js';
import { activeDecodeClass } from '../src/render/decodeTasks.js';
import {
  createPackageDetachManifest,
  assertPackageTextureRefillReady,
  detachPackageGeometry,
  detachPackageTexture,
  detachedTextureUploadPending,
  dropPackageDetachManifest,
  isPackageTextureDetached,
  packageDetachDiagnostics,
  preparePresentedDraw,
  refillPresentedCompressedUploads,
  rehydrateDetachedPackages,
  rehydrateDetachedTextures,
  resetPackageDetachManifestsForTests,
  retainPresentedTextureLeases,
  measureLivePackageCpuPayloads,
} from '../src/render/packageCpuDetach.js';
import { imageSourceKeyAsync, resetImageSourceDedupeForTests } from '../src/render/imageSourceDedupe.js';
import { claimSharedImageTexture, releaseSharedBankImageSource as releaseSharedImageSource, sharedImageTextureFor } from '../src/render/textureBank.js';
import { prepareStartupGpuResidency } from '../src/render/residencyManager.js';

const IDENTITY = Object.freeze([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

test('live CPU accounting separates unique detachable bytes from kept and cloned payloads', () => {
  resetPackageDetachManifestsForTests();
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
  geometry.setIndex(new THREE.Uint16BufferAttribute([0, 1, 2], 1));
  const texture = new THREE.DataTexture(new Uint8Array([20, 40, 60, 255]), 1, 1);
  createPackageDetachManifest({ contentHash: 'live-byte-accounting', resources: [geometry, texture] }, {
    redecode: () => {}, collectResources: value => value.resources,
  });
  try {
    const cohort = { geometries: [geometry], textures: [texture] };
    const one = measureLivePackageCpuPayloads([cohort, cohort]);
    assert.equal(one.liveCpuBufferBytes, 82); // positions36 + normals36 + indices6 + pixels4
    assert.equal(one.incrementalCpuBufferBytes, 40); // normal + map; positions/index already kept
    assert.equal(one.uniqueBuffers, 4);
    assert.deepEqual(one.textureFormats, [{ format: THREE.RGBAFormat, type: THREE.UnsignedByteType,
      compressed: false, textures: 1 }]);
    const clone = texture.clone();
    assert.equal(clone.source, texture.source);
    const shared = measureLivePackageCpuPayloads([cohort, { geometries: [], textures: [clone] }]);
    assert.equal(shared.liveCpuBufferBytes, 82, 'canonical Source pixels count once across clones');
    assert.equal(shared.incrementalCpuBufferBytes, 36,
      'an uncovered clone already requires its shared pixels, so its bytes are not an incremental lease cost');
    assert.equal(shared.opaqueImages, 0);
  } finally { resetPackageDetachManifestsForTests(); }
});

function packageMetadata(assetId = 'fixture.detach') {
  const metadata = {
    schema: RENDER_PACKAGE_SCHEMA,
    assetId,
    kind: 'ship',
    compiler: { name: 'spaceface-render-package-compiler', version: '1.0.0' },
    contentHash: '0'.repeat(64),
    render: { uri: 'render.glb', sha256: '2'.repeat(64), bytes: 256 },
    provenance: {
      sourceGlb: { uri: 'fixture.glb', sha256: '3'.repeat(64), bytes: 512 },
      sourceManifest: null,
      semantics: { sha256: '4'.repeat(64) },
    },
    nodes: [{
      id: 'fixture.body',
      nodeName: 'Hull',
      nodePath: [0],
      role: 'immutable',
      parentId: null,
      localTransform: [...IDENTITY],
      worldTransform: [...IDENTITY],
      materialPipelineKey: 'opaque:front',
      spatialClusterId: 'body',
      mergeBoundary: 'body',
    }],
    anchors: [],
    dynamicGroups: [],
    geometry: [],
    materials: [],
    lods: [],
    hlods: [],
    collisions: [],
    spatialClusters: [{ id: 'body', nodeIds: ['fixture.body'], bounds: null }],
  };
  metadata.contentHash = createHash('sha256')
    .update(stableJsonStringify(renderPackageContentIdentity(metadata)))
    .digest('hex');
  return metadata;
}

function semanticLocator(rawNodeName, recordIds) {
  return {
    [RENDER_PACKAGE_SEMANTIC_EXTRAS_KEY]: {
      schema: RENDER_PACKAGE_SEMANTIC_EXTRAS_SCHEMA,
      recordIds,
      rawNodeName,
    },
  };
}

function compressedBytes(byteLength) {
  return [{ data: new Uint8Array(byteLength), width: 4, height: 4 }];
}

// One decoded fixture = a compressed texture (mipmap payload) + a regular texture (source.data
// payload) on one material, mirroring a decoded render.glb's resource mix.
function decodedFixture() {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
  geometry.setIndex([0, 1, 2]);

  const compressed = new THREE.CompressedTexture(compressedBytes(2048), 4, 4, THREE.RGBAFormat);
  compressed.name = 'HullKtx2';
  const regular = new THREE.DataTexture(new Uint8Array(64), 4, 4, THREE.RGBAFormat);
  regular.name = 'HullData';
  const empty = new THREE.Texture();
  empty.name = 'HullEmpty';

  const material = new THREE.MeshStandardMaterial({
    map: compressed,
    normalMap: regular,
    emissiveMap: empty,
  });
  material.name = 'HullMaterial';

  const root = new THREE.Group();
  root.name = 'FixtureScene';
  const hull = new THREE.Mesh(geometry, material);
  hull.name = 'Hull';
  hull.userData = semanticLocator('Hull', ['fixture.body']);
  root.add(hull);

  return { scene: root, geometry, material, compressed, regular, empty };
}

function stubRenderer() {
  const uploads = [];
  return {
    uploads,
    initTexture(texture) { uploads.push(texture); },
  };
}

function freshLoader(loadGlb, residency = createAssetResidencyRegistry()) {
  resetPackageDetachManifestsForTests();
  return createRenderPackageLoader({ residency, loadGlb });
}

test('startup texture upload retains its compressed payload across the paced yield', async () => {
  let live;
  const loader = freshLoader(async () => { const fresh = decodedFixture(); live ||= fresh; return fresh; });
  const loaded = await loader.load(packageMetadata('fixture.startup-texture-race'), { baseUrl: 'https://fixtures.test/' });
  live.compressed.needsUpdate = true;
  let retired = false;
  const renderer = { initTexture(texture) {
    if (texture === live.compressed) assert.ok(texture.mipmaps.length > 0, 'upload requires its compressed mip chain');
  } };
  try {
    await prepareStartupGpuResidency(renderer, loaded.createInstance().root, {
      includeGeometry: false,
      yieldToMain: async () => {
        if (!retired) { retired = true; detachPackageTexture(live.compressed); }
      },
    });
    assert.equal(retired, true);
    assert.equal(isPackageTextureDetached(live.compressed), true, 'the upload lease releases after the pass');
  } finally { loader.dispose(); }
});

test('cockpit package texture survives competing detach while startup residency is paced', async () => {
  const { readFile } = await import('node:fs/promises');
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
  const { MeshoptDecoder } = await import('three/addons/libs/meshopt_decoder.module.js');
  const { registerEmbeddedKtx2Textures } = await import('../src/render/embeddedKtx2Textures.js');
  await MeshoptDecoder.ready;
  const dir = new URL('../assets/ships/release/render-packages/aftermath-aft-cockpit-section/', import.meta.url);
  const bytes = await readFile(new URL('render.glb', dir));
  const metadata = JSON.parse(await readFile(new URL('render-package.json', dir), 'utf8'));
  const gltfLoader = new GLTFLoader();
  gltfLoader.setMeshoptDecoder(MeshoptDecoder);
  // Match the browser decoder's verified sidecar registration before the KTX2 plugin.
  // Native Node reads the same published bytes locally instead of fetching file: URLs.
  const verifiedResources = await fetchVerifiedRenderResources(
    async (url) => new Response(await readFile(new URL(url))), new URL('render.glb', dir).href, metadata,
  );
  gltfLoader.register((parser) => {
    parser.verifiedExternalKtx2Resources = verifiedResources;
    return { name: 'SpaceFaceVerifiedExternalKtx2Resources' };
  });
  gltfLoader.register(registerEmbeddedKtx2Textures);
  // Node has no GPU transcoder; decode the real package and model the transcoder's mip output.
  let transcodes = 0;
  gltfLoader.setKTX2Loader({ parse(ktxBytes, onLoad) {
    assert.deepEqual([...new Uint8Array(ktxBytes).subarray(0, 12)],
      [0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a]);
    transcodes++;
    const texture = new THREE.CompressedTexture(compressedBytes(2048), 4, 4, THREE.RGBAFormat);
    texture.needsUpdate = true;
    onLoad(texture);
  } });
  const decode = () => gltfLoader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  const loader = freshLoader(decode);
  const loaded = await loader.load(metadata, { baseUrl: 'https://fixtures.test/' });
  assert.ok(transcodes > 0, 'the real verified shared KTX2 bytes reached the transcoder');
  const root = loaded.createInstance().root;
  const texture = root.getObjectByName('aft_cockpit_section_rupture')?.material?.map;
  assert.ok(texture?.isCompressedTexture && loaded.resources.includes(texture),
    'the actual cockpit shell samples the packaged base color');
  let retired = false, uploads = 0;
  const renderer = { initTexture(value) {
    if (value === texture) { uploads++; assert.ok(value.mipmaps.length > 0); }
  } };
  try {
    await prepareStartupGpuResidency(renderer, root, {
      includeGeometry: false,
      yieldToMain: async () => { if (!retired) { retired = true; detachPackageTexture(texture); } },
    });
    assert.equal(uploads, 1);
    assert.equal(isPackageTextureDetached(texture), true, 'the package payload can retire after upload');
  } finally { loader.dispose(); }
});

test('startup residency refills a detached texture for a restored context', async () => {
  let live;
  const loader = freshLoader(async () => { const fresh = decodedFixture(); live ||= fresh; return fresh; });
  const loaded = await loader.load(packageMetadata('fixture.restored-texture'), { baseUrl: 'https://fixtures.test/' });
  live.compressed.needsUpdate = true;
  let records = new Map(), uploads = 0;
  const renderer = {
    properties: { get: texture => records.get(texture) },
    initTexture(texture) {
      if (texture === live.compressed) {
        assert.ok(texture.mipmaps.length, 'restored context upload needs real mips');
        uploads++;
      }
      records.set(texture, { __version: texture.version, __webglTexture: {} });
    },
  };
  try {
    const root = loaded.createInstance().root;
    await prepareStartupGpuResidency(renderer, root, { includeGeometry: false, yieldToMain: async () => {} });
    assert.equal(isPackageTextureDetached(live.compressed), true);
    records = new Map();
    await prepareStartupGpuResidency(renderer, root, { includeGeometry: false, yieldToMain: async () => {} });
    assert.equal(uploads, 2, 'a restored context must get a new upload, not a stale resident receipt');
  } finally { loader.dispose(); }
});

test('an exact-target refill keeps this renderer\'s current live GPU copy without decoding it again', async () => {
  let decodes = 0, live;
  const loader = freshLoader(async () => { decodes++; const fresh = decodedFixture(); live ||= fresh; return fresh; });
  const loaded = await loader.load(packageMetadata('fixture.refill-resident'), { baseUrl: 'https://fixtures.test/' });
  const subject = loaded.createInstance().root;
  live.compressed.needsUpdate = true;
  const records = new Map();
  const gl = { isContextLost: () => false };
  const renderer = { properties: { get: texture => records.get(texture) },
    getContext: () => gl,
    initTexture(texture) { records.set(texture, { __version: texture.version, __webglTexture: {} }); } };
  try {
    await prepareStartupGpuResidency(renderer, subject, { includeGeometry: false, yieldToMain: async () => {} });
    assert.equal(live.compressed.mipmaps.length, 0);
    await refillPresentedCompressedUploads([live.compressed], renderer);
    assert.equal(decodes, 1, 'a proven current GPU copy must not queue another GLB/transcode');
    assert.equal(live.compressed.mipmaps.length, 0, 'already-resident payload stays released');
  } finally { loader.dispose(); }
});

test('refilling a different manifest texture preserves the current compressed sibling upload', async () => {
  let decodes = 0, live;
  const loader = freshLoader(async () => { decodes++; const fresh = decodedFixture(); live ||= fresh; return fresh; });
  const loaded = await loader.load(packageMetadata('fixture.refill-current-sibling'), { baseUrl: 'https://fixtures.test/' });
  const root = loaded.createInstance().root;
  live.compressed.needsUpdate = true;
  live.regular.needsUpdate = true;
  const records = new Map();
  const uploads = [];
  const gl = { isContextLost: () => false };
  const renderer = { properties: { get: texture => records.get(texture) }, getContext: () => gl,
    initTexture(texture) {
      uploads.push(texture);
      records.set(texture, { __version: texture.version, __webglTexture: {} });
    } };
  const options = { includeGeometry: false, yieldToMain: async () => {} };
  try {
    await prepareStartupGpuResidency(renderer, root, options);
    assert.equal(isPackageTextureDetached(live.compressed), true);
    assert.equal(isPackageTextureDetached(live.regular), true);
    const { version } = live.compressed;
    const originalRecord = records.get(live.compressed);

    records.delete(live.regular);
    assert.equal(detachedTextureUploadPending(live.regular, renderer.properties), true);
    const refill = await rehydrateDetachedTextures([live.regular]);
    assert.equal(refill.packages, 1);
    assert.equal(decodes, 2);
    assert.equal(live.compressed.mipmaps[0]?.width, 4, 'the immutable mirror can be restored without touching its native copy');
    assert.equal(live.compressed.version, version, 'the still-bound texture must not invalidate its preparation key');

    await prepareStartupGpuResidency(renderer, root, options);
    assert.equal(uploads.filter(texture => texture === live.compressed).length, 1);
    assert.equal(records.get(live.compressed), originalRecord);
    assert.equal(isPackageTextureDetached(live.compressed), true);
    assert.equal(uploads.filter(texture => texture === live.regular).length, 2, 'the missing native sibling is uploaded');

    records.delete(live.compressed);
    await prepareStartupGpuResidency(renderer, root, options);
    assert.equal(uploads.filter(texture => texture === live.compressed).length, 2, 'a missing native handle still triggers a real upload');
    assert.ok(live.compressed.version > version, 'missing owner proof keeps the conservative version bump');
  } finally { loader.dispose(); }
});

test('cold, restored, changed-version, missing-handle and lost-context refills keep real mip data', async () => {
  for (const scenario of ['other-renderer', 'restored-renderer', 'changed-version', 'missing-handle', 'lost-context']) {
    let decodes = 0, live;
    const loader = freshLoader(async () => { decodes++; const fresh = decodedFixture(); live ||= fresh; return fresh; });
    const loaded = await loader.load(packageMetadata(`fixture.refill-${scenario}`), { baseUrl: 'https://fixtures.test/' });
    const subject = loaded.createInstance().root;
    live.compressed.needsUpdate = true;
    let records = new Map(), lost = false;
    const gl = { isContextLost: () => lost };
    const renderer = { properties: { get: texture => records.get(texture) },
      getContext: () => gl,
      initTexture(texture) { records.set(texture, { __version: texture.version, __webglTexture: {} }); } };
    try {
      await prepareStartupGpuResidency(renderer, subject, { includeGeometry: false, yieldToMain: async () => {} });
      assert.equal(live.compressed.mipmaps.length, 0);
      let target = renderer;
      if (scenario === 'other-renderer') target = { properties: { get: () => undefined }, getContext: renderer.getContext };
      if (scenario === 'restored-renderer') records = new Map(); // Three replaces context-local property records.
      if (scenario === 'changed-version') live.compressed.needsUpdate = true;
      if (scenario === 'missing-handle') delete records.get(live.compressed).__webglTexture;
      if (scenario === 'lost-context') lost = true;
      await refillPresentedCompressedUploads([live.compressed], target);
      assert.equal(decodes, 2, `${scenario}: the cold/stale bind still reloads its immutable package`);
      assert.equal(live.compressed.mipmaps[0]?.width, 4, `${scenario}: real texStorage payload restored`);
    } finally { loader.dispose(); }
  }
});

test('package textures detach their CPU payloads after a proven residency upload', async () => {
  const decoded = decodedFixture();
  const loader = freshLoader(async () => decoded);
  const loaded = await loader.load(packageMetadata(), { baseUrl: 'https://fixtures.test/' });

  for (const texture of [decoded.compressed, decoded.regular, decoded.empty]) {
    assert.equal(texture.userData.spacefaceCpuDetach.schema, 'spaceface.cpuDetach.v1');
  }

  const renderer = stubRenderer();
  const subject = loaded.createInstance().root;
  const receipt = await prepareStartupGpuResidency(renderer, subject, {
    includeGeometry: false,
    yieldToMain: async () => {},
  });

  assert.equal(receipt.textures, 3);
  assert.equal(renderer.uploads.length, 3);
  assert.equal(decoded.compressed.mipmaps.length, 0, 'compressed mips released post-upload');
  assert.equal(decoded.regular.source.data, null, 'source.data released post-upload');
  assert.equal(decoded.compressed.image.width, 4, 'compressed dimension stub survives detach');
  assert.equal(isPackageTextureDetached(decoded.compressed), true);
  assert.equal(isPackageTextureDetached(decoded.regular), true);
  // An empty texture had nothing to release and stays attached (no restore handling needed).
  assert.equal(isPackageTextureDetached(decoded.empty), false);

  const diag = loader.diagnostics().cpuDetach;
  assert.equal(diag.detachedTextures, 2);
  assert.equal(diag.detachedBytes, 2048 + 64);
  assert.equal(diag.packagesWithDetachedTextures, 1);
  loader.dispose();
});

test('a detached texture is refilled before a changed-version or new-context upload', async () => {
  const decoded = decodedFixture();
  let decodeCount = 0;
  const loader = freshLoader(async () => decodeCount++ === 0 ? decoded : decodedFixture());
  const loaded = await loader.load(packageMetadata(), { baseUrl: 'https://fixtures.test/' });
  const subject = loaded.createInstance().root;

  const renderer = stubRenderer();
  await prepareStartupGpuResidency(renderer, subject, { includeGeometry: false, yieldToMain: async () => {} });
  assert.equal(renderer.uploads.length, 3);
  assert.equal(isPackageTextureDetached(decoded.compressed), true);

  // A version bump invalidates the stamp; a new upload must refill before touching the GPU.
  decoded.compressed.needsUpdate = true;
  const receipt = await prepareStartupGpuResidency(renderer, subject, {
    includeGeometry: false,
    yieldToMain: async () => {},
  });
  assert.ok(renderer.uploads.slice(3).includes(decoded.compressed), 'the changed texture is refilled and uploaded');
  assert.equal(receipt.skipped, false);

  // A different renderer has no prior GPU copy and needs real payloads for each upload.
  const foreign = stubRenderer();
  const foreignReceipt = await prepareStartupGpuResidency(foreign, subject, {
    includeGeometry: false,
    yieldToMain: async () => {},
  });
  assert.equal(foreign.uploads.length, 3);
  assert.equal(foreignReceipt.residentTextures, 0);
  loader.dispose();
});

test('rehydrate re-decodes the immutable package and refills payloads in place', async () => {
  const first = decodedFixture();
  const second = decodedFixture();
  let decodeCount = 0;
  const decodeClasses = [];
  const loader = freshLoader(async (_url, _metadata, _onProgress, trace) => {
    decodeCount += 1;
    decodeClasses.push(['fetch', activeDecodeClass()]);
    trace?.('prepass:start');
    decodeClasses.push(['prepass', activeDecodeClass()]);
    trace?.('prepass:complete');
    decodeClasses.push(['verify-images', activeDecodeClass()]);
    trace?.('parse:start');
    decodeClasses.push(['parse', activeDecodeClass()]);
    trace?.('parse:complete');
    return decodeCount === 1 ? first : second;
  });
  const loaded = await loader.load(packageMetadata(), { baseUrl: 'https://fixtures.test/' });
  const subject = loaded.createInstance().root;

  const renderer = stubRenderer();
  await prepareStartupGpuResidency(renderer, subject, { includeGeometry: false, yieldToMain: async () => {} });
  assert.equal(isPackageTextureDetached(first.compressed), true);
  const compressedVersion = first.compressed.version;
  const regularVersion = first.regular.version;

  const receipt = await rehydrateDetachedPackages({ yieldToMain: async () => {} });
  assert.equal(receipt.packages, 1);
  assert.equal(receipt.textures, 2);
  assert.equal(decodeCount, 2, 'exactly one re-decode for the resident package');
  assert.deepEqual(decodeClasses, [
    ['fetch', 'ambient'], ['prepass', 'ambient'], ['verify-images', 'ambient'], ['parse', 'ambient'],
    ['fetch', 'ambient'], ['prepass', 'recovery'], ['verify-images', 'ambient'], ['parse', 'recovery'],
  ]);

  // Same live texture objects are refilled — never swapped — so every instance reference stays valid.
  assert.equal(first.compressed.mipmaps, second.compressed.mipmaps);
  assert.equal(first.regular.source.data, second.regular.source.data);
  assert.ok(first.compressed.version > compressedVersion, 'version bump invalidates the stale stamp');
  assert.ok(first.regular.version > regularVersion);
  assert.equal(isPackageTextureDetached(first.compressed), false);
  assert.equal(packageDetachDiagnostics().packagesWithDetachedTextures, 0);

  // Re-stamping through the residency pass uploads the real bytes and re-detaches them.
  const afterRestore = stubRenderer();
  await prepareStartupGpuResidency(afterRestore, subject, {
    includeGeometry: false,
    yieldToMain: async () => {},
    ignoreResidentStamps: true,
  });
  assert.equal(afterRestore.uploads.length, 3);
  assert.equal(isPackageTextureDetached(first.compressed), true, 'detached again after re-upload');
  loader.dispose();
});

test('rehydrate rejects a zero-byte texture donor without attaching it', async () => {
  const original = decodedFixture();
  const emptyDonor = decodedFixture();
  emptyDonor.regular.source.data.data = new Uint8Array(0);
  let decodeCount = 0;
  const loader = freshLoader(async () => {
    decodeCount += 1;
    if (decodeCount === 1) return original;
    return emptyDonor;
  });
  const loaded = await loader.load(packageMetadata('fixture.zero-byte-texture-donor'), { baseUrl: 'https://fixtures.test/' });
  const subject = loaded.createInstance().root;
  await prepareStartupGpuResidency(stubRenderer(), subject, {
    includeGeometry: false,
    yieldToMain: async () => {},
  });
  assert.equal(isPackageTextureDetached(original.regular), true);
  assert.equal(original.regular.source.data, null);

  const receipt = await rehydrateDetachedPackages({ yieldToMain: async () => {} });
  assert.equal(decodeCount, 2, 'the immutable donor is decoded once per refill attempt');
  assert.equal(receipt.textureMismatches.length, 1);
  assert.equal(receipt.textureMismatches[0].reason, 'ordinal-donor-cpu-payload-missing');
  assert.equal(receipt.textureMismatches[0].actual.payload.sourcePixelsByteLength, 0);
  assert.equal(original.regular.source.data, null, 'zero-byte donor never overwrites the live texture');
  assert.equal(isPackageTextureDetached(original.regular), true);
  loader.dispose();
});

test('rehydrate rejects a zero-byte raw ArrayBuffer texture donor', async () => {
  const original = decodedFixture();
  const emptyDonor = decodedFixture();
  emptyDonor.regular.source.data.data = new ArrayBuffer(0);
  let decodeCount = 0;
  const loader = freshLoader(async () => (++decodeCount === 1 ? original : emptyDonor));
  const assetId = 'fixture.zero-byte-array-buffer-texture-donor';
  const loaded = await loader.load(packageMetadata(assetId), { baseUrl: 'https://fixtures.test/' });
  const subject = loaded.createInstance().root;
  await prepareStartupGpuResidency(stubRenderer(), subject, {
    includeGeometry: false,
    yieldToMain: async () => {},
  });

  const receipt = await rehydrateDetachedPackages({ yieldToMain: async () => {} });
  assert.equal(receipt.textureMismatches.length, 1);
  assert.equal(receipt.textureMismatches[0].assetId, assetId);
  assert.equal(receipt.textureMismatches[0].reason, 'ordinal-donor-cpu-payload-missing');
  assert.equal(receipt.textureMismatches[0].actual.payload.sourcePixelsType, 'ArrayBuffer');
  assert.equal(receipt.textureMismatches[0].actual.payload.sourcePixelsByteLength, 0);
  assert.equal(original.regular.source.data, null, 'empty raw buffer cannot replace the detached source');
  assert.equal(isPackageTextureDetached(original.regular), true);
  loader.dispose();
});

test('rehydrate preserves detached state and asset ordinal evidence when donor data is absent', async () => {
  const original = decodedFixture();
  const emptyDonorA = decodedFixture();
  emptyDonorA.regular.source.data = null;
  let decodeCount = 0;
  const loader = freshLoader(async () => {
    decodeCount += 1;
    return decodeCount === 1 ? original : emptyDonorA;
  });
  const assetId = 'fixture.persistently-empty-texture-donor';
  const loaded = await loader.load(packageMetadata(assetId), { baseUrl: 'https://fixtures.test/' });
  const subject = loaded.createInstance().root;
  await prepareStartupGpuResidency(stubRenderer(), subject, {
    includeGeometry: false,
    yieldToMain: async () => {},
  });

  const receipt = await rehydrateDetachedPackages({ yieldToMain: async () => {} });
  assert.equal(decodeCount, 2, 'the direct immutable-byte re-decode is not repeated');
  assert.equal(receipt.textureMismatches.length, 1);
  assert.deepEqual(
    {
      assetId: receipt.textureMismatches[0].assetId,
      textureOrdinal: receipt.textureMismatches[0].textureOrdinal,
      reason: receipt.textureMismatches[0].reason,
      expectedWidth: receipt.textureMismatches[0].expected.width,
      actualSourceDataPresent: receipt.textureMismatches[0].actual.payload.sourceDataPresent,
    },
    {
      assetId,
      textureOrdinal: 2,
      reason: 'ordinal-donor-cpu-payload-missing',
      expectedWidth: 4,
      actualSourceDataPresent: false,
    },
  );
  assert.equal(original.regular.source.data, null, 'invalid donors never overwrite the live texture');
  assert.equal(isPackageTextureDetached(original.regular), true, 'the missing texture remains gated');
  assert.throws(() => assertPackageTextureRefillReady([original.regular], receipt), (error) => {
    assert.equal(error.code, 'SF_PACKAGE_TEXTURE_REFILL_INCOMPLETE');
    assert.equal(error.textureRefill.unresolved[0].assetId, assetId);
    assert.equal(error.textureRefill.unresolved[0].textureOrdinal, 2);
    return true;
  });
  loader.dispose();
});

test('rehydrate is a no-op with nothing detached and skips evicted packages', async () => {
  const decoded = decodedFixture();
  const residency = createAssetResidencyRegistry({ maxGpuBytes: 1 });
  let decodeCount = 0;
  const loader = freshLoader(async () => { decodeCount += 1; return decoded; }, residency);
  const loaded = await loader.load(packageMetadata(), { baseUrl: 'https://fixtures.test/' });

  const emptyRun = await rehydrateDetachedPackages();
  assert.equal(emptyRun.skipped, true);
  assert.equal(decodeCount, 1);

  // Stamp textures via a synthetic subject so no instance owner pins the package against
  // the budget-eviction path under test.
  const renderer = stubRenderer();
  const subject = new THREE.Mesh(decoded.geometry, decoded.material);
  await prepareStartupGpuResidency(renderer, subject, {
    includeGeometry: false,
    yieldToMain: async () => {},
  });
  assert.ok(packageDetachDiagnostics().detachedTextures > 0);

  residency.enforceBudget();
  const evictedRun = await rehydrateDetachedPackages();
  assert.equal(evictedRun.packages, 0, 'evicted manifests are dropped, not rehydrated');
  assert.equal(decodeCount, 1, 'no decode storm for evicted packages');
  loader.dispose();
});

test('an evicted package cannot receive a late texture or geometry refill', async () => {
  const original = decodedFixture();
  const donor = decodedFixture();
  for (const item of [original, donor]) {
    item.geometry.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
  }
  let releaseRefill;
  let notifyRefillStarted;
  const refillStarted = new Promise((resolve) => { notifyRefillStarted = resolve; });
  let decodes = 0;
  const loader = freshLoader(async () => {
    if (++decodes === 1) return original;
    notifyRefillStarted();
    return new Promise((resolve) => { releaseRefill = () => resolve(donor); });
  });
  let donorDisposals = 0;
  donor.compressed.addEventListener('dispose', () => { donorDisposals++; });
  try {
    await loader.load(packageMetadata('fixture.evict-during-refill'));
    assert.equal(detachPackageTexture(original.compressed), true);
    assert.equal(detachPackageGeometry(original.geometry, stubRenderer()), true);
    const priorVersion = original.compressed.version;
    const priorGeometryVersion = original.geometry.getAttribute('normal').version;
    const refill = rehydrateDetachedTextures([original.compressed]);
    await refillStarted;

    loader.dispose('fixture-evicted-during-refill');
    assert.equal(packageDetachDiagnostics().manifests, 0);
    releaseRefill();
    const receipt = await refill;
    assert.equal(receipt.packages, 0, 'the canceled refill is not counted as a restored package');
    assert.equal(receipt.skipped, true);
    assert.equal(original.compressed.mipmaps.length, 0,
      'late decoding must not reattach CPU bytes to an evicted texture');
    assert.equal(original.compressed.version, priorVersion,
      'a retired texture must not be marked for another upload');
    assert.equal(original.geometry.getAttribute('normal').array.byteLength, 0,
      'late decoding must not reattach CPU bytes to an evicted geometry');
    assert.equal(original.geometry.getAttribute('normal').version, priorGeometryVersion);
    assert.equal(donorDisposals, 1, 'the unused decoded texture releases its dedupe registration');
  } finally {
    loader.dispose();
  }
});

test('a queued refill skips a package evicted while the preceding package decodes', async () => {
  resetPackageDetachManifestsForTests();
  const first = decodedFixture();
  const second = decodedFixture();
  let firstDecodes = 0, secondDecodes = 0, finishFirst, notifyFirst;
  const firstStarted = new Promise((resolve) => { notifyFirst = resolve; });
  const loaderA = createRenderPackageLoader({ loadGlb: async () => {
    if (++firstDecodes === 1) return first;
    notifyFirst();
    return new Promise((resolve) => { finishFirst = () => resolve(decodedFixture()); });
  } });
  const loaderB = createRenderPackageLoader({ loadGlb: async () => { secondDecodes++; return second; } });
  try {
    await loaderA.load(packageMetadata('fixture.queued-refill-a'));
    await loaderB.load(packageMetadata('fixture.queued-refill-b'));
    assert.equal(detachPackageTexture(first.compressed), true);
    assert.equal(detachPackageTexture(second.compressed), true);
    const refill = rehydrateDetachedTextures([first.compressed, second.compressed]);
    await firstStarted;
    loaderB.dispose('fixture-queued-owner-departed');
    finishFirst();

    const receipt = await refill;
    assert.equal(receipt.packages, 1, 'only the still-live first package is refilled');
    assert.equal(firstDecodes, 2);
    assert.equal(secondDecodes, 1, 'the already-evicted second package is not decoded again');
    assert.ok(first.compressed.mipmaps.length > 0);
    assert.equal(second.compressed.mipmaps.length, 0);
  } finally {
    loaderA.dispose();
    loaderB.dispose();
  }
});

test('parser-cloned textures sharing one Source and mipmap buffers detach once, count once', async () => {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
  geometry.setIndex([0, 1, 2]);
  const base = new THREE.CompressedTexture(compressedBytes(4096), 4, 4, THREE.RGBAFormat);
  base.name = 'SharedKtx2';
  const clone = base.clone(); // parser sourceCache path: shared Source, sliced mipmap array
  const material = new THREE.MeshStandardMaterial({ map: base, normalMap: clone });
  const root = new THREE.Group();
  const hull = new THREE.Mesh(geometry, material);
  hull.name = 'Hull';
  hull.userData = semanticLocator('Hull', ['fixture.body']);
  root.add(hull);
  const decoded = { scene: root };

  let decodeCount = 0;
  const loader = freshLoader(async () => {
    decodeCount += 1;
    if (decodeCount === 1) return decoded;
    const freshBase = new THREE.CompressedTexture(compressedBytes(4096), 4, 4, THREE.RGBAFormat);
    freshBase.name = 'SharedKtx2';
    const freshClone = freshBase.clone();
    const freshMaterial = new THREE.MeshStandardMaterial({ map: freshBase, normalMap: freshClone });
    const freshRoot = new THREE.Group();
    const freshHull = new THREE.Mesh(geometry.clone(), freshMaterial);
    freshHull.name = 'Hull';
    freshHull.userData = semanticLocator('Hull', ['fixture.body']);
    freshRoot.add(freshHull);
    return { scene: freshRoot };
  });
  await loader.load(packageMetadata(), { baseUrl: 'https://fixtures.test/' });

  const renderer = stubRenderer();
  await prepareStartupGpuResidency(renderer, root, { includeGeometry: false, yieldToMain: async () => {} });
  assert.equal(isPackageTextureDetached(base), true);
  assert.equal(isPackageTextureDetached(clone), true);
  // The shared mipmap payloads are freed once physically and counted once in diagnostics.
  assert.equal(packageDetachDiagnostics().detachedBytes, 4096);

  const receipt = await rehydrateDetachedPackages({ yieldToMain: async () => {} });
  assert.equal(receipt.textures, 2);
  assert.ok(base.mipmaps.length > 0 && clone.mipmaps.length > 0);
  loader.dispose();
});

test('a dedupe-shared payload is released only once its source has a single live user', async () => {
  resetImageSourceDedupeForTests();
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
  geometry.setIndex([0, 1, 2]);

  // Package A's decode owns the dedupe entry; package B's byte-identical image resolves to a
  // clone sharing the same THREE.Source — its own mipmap array over the same mip records —
  // then carries its own colorSpace: a different WebGLTextures upload-cache key, so it needs
  // its own GPU upload from payload a shared-source detach must not have emptied.
  const owner = new THREE.CompressedTexture(compressedBytes(4096), 4, 4, THREE.RGBAFormat);
  owner.name = 'SharedAtlas';
  const key = await imageSourceKeyAsync(new Uint8Array([7, 7, 7]), 3, 'image/ktx2');
  claimSharedImageTexture(key, owner);
  const sibling = sharedImageTextureFor(key);
  sibling.colorSpace = THREE.SRGBColorSpace;
  assert.ok(sibling.mipmaps.length > 0, 'a live owner hands out a clone with real mips');
  assert.equal(sibling.source, owner.source, 'the clone shares the dedupe Source');

  const material = new THREE.MeshStandardMaterial({ map: owner });
  const root = new THREE.Group();
  const hull = new THREE.Mesh(geometry, material);
  hull.name = 'Hull';
  hull.userData = semanticLocator('Hull', ['fixture.body']);
  root.add(hull);
  const decoded = { scene: root };

  const loader = freshLoader(async () => decoded);
  const loaded = await loader.load(packageMetadata(), { baseUrl: 'https://fixtures.test/' });
  const subject = loaded.createInstance().root;

  const renderer = stubRenderer();
  await prepareStartupGpuResidency(renderer, subject, {
    includeGeometry: false,
    yieldToMain: async () => {},
  });

  assert.equal(renderer.uploads.length, 1, 'the upload was proven');
  // F3: the resident user's own mip array releases eagerly — its GPU copy is proven live, the
  // mip RECORDS stay alive through the sibling's array, and releasedUsers feeds the pending
  // gate so a second-renderer bind rehydrates first. Only the canonical source release waits
  // for every live user to be stamped: the un-stamped sibling keeps the dedupe payload.
  assert.equal(isPackageTextureDetached(owner), true);
  assert.equal(owner.mipmaps.length, 0, 'resident user releases its mip array eagerly');
  assert.ok(sibling.mipmaps.length > 0, 'unstamped sibling retains the shared records');
  assert.ok(owner.source && owner.source.data, 'canonical source retained until all-resident');

  // Once the sibling is gone the texture is the entry's last user — the next residency pass
  // releases the mirror (the bytes could not have left any earlier).
  sibling.dispose();
  await prepareStartupGpuResidency(renderer, subject, {
    includeGeometry: false,
    yieldToMain: async () => {},
  });
  assert.equal(isPackageTextureDetached(owner), true);
  assert.equal(owner.mipmaps.length, 0, 'sole live user releases its payload');
  loader.dispose();
});

test('manifest creation is idempotent and ordinal pairing is identity-checked', async () => {
  const decoded = decodedFixture();
  const loader = freshLoader(async () => decoded);
  const loaded = await loader.load(packageMetadata(), { baseUrl: 'https://fixtures.test/' });

  const manifest = createPackageDetachManifest(loaded, {
    redecode: async () => decoded,
    collectResources: (root) => {
      const resources = new Set();
      root.traverse((object) => {
        if (object.material) {
          for (const value of Object.values(object.material)) {
            if (value && value.isTexture) resources.add(value);
          }
        }
      });
      return resources;
    },
  });
  assert.ok(manifest);
  assert.equal(manifest.entries.length, 3);

  // A clone carries a JSON-copied mark; the identity check keeps it ineligible for detach.
  const clone = decoded.compressed.clone();
  assert.equal(clone.userData.spacefaceCpuDetach.contentHash, manifest.contentHash);
  assert.equal(detachPackageTexture(clone), false);
  assert.equal(clone.mipmaps.length, 1, 'clone keeps its own payload');

  assert.equal(dropPackageDetachManifest(manifest.contentHash), true);
  assert.equal(detachPackageTexture(decoded.compressed), false, 'evicted manifests stop detaching');
  loader.dispose();
});

test('a detached texture only needs rehydrate when its next bind re-enters the uploader', async () => {
  const decoded = decodedFixture();
  const loader = freshLoader(async () => decoded);
  const loaded = await loader.load(packageMetadata(), { baseUrl: 'https://fixtures.test/' });
  const subject = loaded.createInstance().root;

  const renderer = stubRenderer();
  await prepareStartupGpuResidency(renderer, subject, { includeGeometry: false, yieldToMain: async () => {} });
  assert.equal(isPackageTextureDetached(decoded.compressed), true);
  decoded.compressed.needsUpdate = true; // decoded textures reach the uploader with version > 0

  // three stamps textureProperties.__version = texture.version on upload — a stamp-matched
  // detached texture binds its live GPU copy under the next bind and must stay released (the
  // residency pass detaches it again on any re-upload anyway).
  const propsByTexture = new Map([[decoded.compressed, { __version: decoded.compressed.version }]]);
  const properties = { get: (texture) => propsByTexture.get(texture) };
  assert.equal(detachedTextureUploadPending(decoded.compressed, properties), false,
    'still-stamped detached texture binds its resident copy, no rehydrate needed');

  // The D150 triggers: a properties record recreated after dispose (no __version) or a moved
  // version both re-enter uploadTexture on the emptied payload.
  propsByTexture.set(decoded.compressed, {});
  assert.equal(detachedTextureUploadPending(decoded.compressed, properties), true,
    'fresh properties record re-enters the uploader');
  propsByTexture.delete(decoded.compressed);
  assert.equal(detachedTextureUploadPending(decoded.compressed, properties), true,
    'a missing record is a never-uploaded bind');
  propsByTexture.set(decoded.compressed, { __version: decoded.compressed.version });
  decoded.compressed.needsUpdate = true;
  assert.equal(detachedTextureUploadPending(decoded.compressed, properties), true,
    'a version bump on the emptied payload would re-upload');

  // Never-detached and unmarked textures are never pending, whatever the properties say.
  assert.equal(detachedTextureUploadPending(decoded.empty, properties), false);
  assert.equal(detachedTextureUploadPending(new THREE.Texture(), properties), false);
  loader.dispose();
});

test('a draw checks a resident packed surface once and rechecks a replacement map', () => {
  const surface = new THREE.CompressedTexture([], 4, 4, THREE.RGBA_S3TC_DXT1_Format);
  const replacement = new THREE.CompressedTexture([], 4, 4, THREE.RGBA_S3TC_DXT1_Format);
  surface.needsUpdate = true;
  replacement.needsUpdate = true;
  const material = { roughnessMap: surface, metalnessMap: surface, aoMap: surface };
  const touched = [];
  const renderer = { properties: { get(texture) {
    touched.push(texture);
    return texture === surface ? { __version: surface.version } : null;
  } } };

  assert.equal(preparePresentedDraw(renderer, null, material), false);
  assert.deepEqual(touched, [surface], 'three packed surface slots share one resident upload');

  material.aoMap = replacement;
  assert.equal(preparePresentedDraw(renderer, null, material), true);
  assert.ok(touched.includes(replacement), 'a new binding still needs fresh proof');
});

test('rehydrateDetachedTextures refills only the manifests the named textures belong to', async () => {
  // Every decode returns a FRESH fixture — the payload identity check then proves the live
  // texture objects are refilled in place, never swapped.
  const decodes = { 'fixture.detach-a': 0, 'fixture.detach-b': 0 };
  const firsts = {};
  const loader = freshLoader(async (url, metadata) => {
    const key = metadata && metadata.assetId === 'fixture.detach-b'
      ? 'fixture.detach-b' : 'fixture.detach-a';
    decodes[key] += 1;
    const decoded = decodedFixture();
    if (!firsts[key]) firsts[key] = decoded;
    return decoded;
  });
  const loadedA = await loader.load(packageMetadata('fixture.detach-a'), { baseUrl: 'https://fixtures.test/' });
  const loadedB = await loader.load(packageMetadata('fixture.detach-b'), { baseUrl: 'https://fixtures.test/' });
  assert.notEqual(loadedA.contentHash, loadedB.contentHash, 'two manifests, one per package');
  const decodedA = firsts['fixture.detach-a'];
  const decodedB = firsts['fixture.detach-b'];
  const subjectA = loadedA.createInstance().root;
  const subjectB = loadedB.createInstance().root;

  const renderer = stubRenderer();
  await prepareStartupGpuResidency(renderer, subjectA, { includeGeometry: false, yieldToMain: async () => {} });
  await prepareStartupGpuResidency(renderer, subjectB, { includeGeometry: false, yieldToMain: async () => {} });
  assert.equal(isPackageTextureDetached(decodedA.compressed), true);
  assert.equal(isPackageTextureDetached(decodedB.compressed), true);

  const receipt = await rehydrateDetachedTextures([decodedA.compressed], { yieldToMain: async () => {} });
  assert.equal(receipt.packages, 1);
  assert.equal(decodes['fixture.detach-a'], 2, 'package A re-decoded once to refill');
  assert.equal(decodes['fixture.detach-b'], 1, 'package B never touched');
  assert.equal(isPackageTextureDetached(decodedA.compressed), false, 'named texture refilled');
  assert.ok(decodedA.compressed.mipmaps.length > 0, 'real mip bytes restored');
  assert.equal(isPackageTextureDetached(decodedB.compressed), true,
    'the untouched package stays released');

  // An unmarked / still-attached list is a no-op — no decode, no errors.
  const noop = await rehydrateDetachedTextures([decodedA.compressed, new THREE.Texture()], { yieldToMain: async () => {} });
  assert.equal(noop.skipped, true);
  assert.equal(noop.packages, 0);
  loader.dispose();
});

test('a copied detach mark refills from the manifest before texStorage reads mipmaps[0]', async () => {
  const decodes = { n: 0 };
  let live = null;
  const loader = freshLoader(async () => {
    decodes.n += 1;
    const decoded = decodedFixture();
    if (!live) live = decoded;
    return decoded;
  });
  const loaded = await loader.load(packageMetadata('fixture.detach-copy'), { baseUrl: 'https://fixtures.test/' });
  const subject = loaded.createInstance().root;
  const renderer = stubRenderer();
  await prepareStartupGpuResidency(renderer, subject, { includeGeometry: false, yieldToMain: async () => {} });
  assert.equal(live.compressed.mipmaps.length, 0);
  const clone = live.compressed.clone();
  assert.equal(isPackageTextureDetached(clone), false, 'a copied mark is not the manifest texture');
  assert.equal(detachedTextureUploadPending(clone, { get() { return null; } }), false,
    'the old gate skips the clone, which is why the touch uploaded an empty chain');
  assert.equal(clone.mipmaps.length, 0);
  if (!(clone.version > 0)) clone.needsUpdate = true;
  await refillPresentedCompressedUploads([clone]);
  assert.ok(clone.mipmaps[0] && clone.mipmaps[0].width > 0, 'texStorage can read mipmaps[0].width');
  assert.equal(clone.mipmaps[0].width, 4);
  assert.ok(decodes.n >= 2, 'the manifest re-decoded so the clone had a donor chain');
  loader.dispose();
});

test('restored-context residency refills a copied empty mip chain after canonical package rehydrate', async () => {
  let live;
  const loader = freshLoader(async () => { const decoded = decodedFixture(); live ||= decoded; return decoded; });
  const loaded = await loader.load(packageMetadata('fixture.restore-copy'), { baseUrl: 'https://fixtures.test/' });
  try {
    await prepareStartupGpuResidency(stubRenderer(), loaded.createInstance().root, {
      includeGeometry: false, yieldToMain: async () => {},
    });
    const clone = live.compressed.clone();
    clone.needsUpdate = true;
    assert.equal(clone.mipmaps.length, 0);
    const receipt = await rehydrateDetachedPackages();
    assertPackageTextureRefillReady([clone], receipt);
    assert.equal(clone.mipmaps.length, 0, 'canonical refill and identity gate leave the copied chain empty');
    let uploads = 0;
    const renderer = { initTexture(texture) {
      // This is the first native texStorage2D argument read for compressed textures.
      assert.equal(texture.mipmaps[0].width, 4);
      assert.ok(texture.mipmaps[0].data.byteLength > 0);
      uploads++;
    } };
    await prepareStartupGpuResidency(renderer, clone, {
      ignoreResidentStamps: true, includeGeometry: false, yieldToMain: async () => {},
    });
    assert.equal(uploads, 1);
  } finally { loader.dispose(); }
});

test('an upload lease keeps a refilled chain through a later release', async () => {
  const loader = freshLoader(async () => decodedFixture());
  const loaded = await loader.load(packageMetadata('fixture.detach-lease'), { baseUrl: 'https://fixtures.test/' });
  const subject = loaded.createInstance().root;
  let texture = null;
  subject.traverse((object) => {
    if (object.material && object.material.map && object.material.map.isCompressedTexture) texture = object.material.map;
  });
  const renderer = stubRenderer();
  await prepareStartupGpuResidency(renderer, subject, { includeGeometry: false, yieldToMain: async () => {} });
  assert.equal(texture.mipmaps.length, 0);
  if (!(texture.version > 0)) texture.needsUpdate = true;
  await refillPresentedCompressedUploads([texture]);
  assert.ok(texture.mipmaps.length > 0, 'refill restored the manifest texture');
  const release = retainPresentedTextureLeases([texture]);
  assert.equal(detachPackageTexture(texture), false, 'the draw lease blocks the release');
  assert.ok(texture.mipmaps.length > 0);
  release();
  assert.equal(detachPackageTexture(texture), true);
  assert.equal(texture.mipmaps.length, 0);
  loader.dispose();
});

test('a leased shared user keeps its mip chain', () => {
  resetImageSourceDedupeForTests();
  const owner = new THREE.CompressedTexture([{ data: new Uint8Array(16), width: 4, height: 4 }], 4, 4);
  claimSharedImageTexture('lease-key', owner);
  const release = retainPresentedTextureLeases([owner]);
  assert.equal(releaseSharedImageSource(owner, () => true, () => true), false);
  assert.equal(owner.mipmaps.length, 1);
  release();
  releaseSharedImageSource(owner, () => true, () => true);
  assert.equal(owner.mipmaps.length, 0, 'the lease release lets the shared chain go');
  owner.dispose();
});
