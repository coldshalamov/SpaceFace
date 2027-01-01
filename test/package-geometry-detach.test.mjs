import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

import * as THREE from 'three';
import { GLTFLoader } from '../vendor/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder as RuntimeMeshoptDecoder } from '../vendor/addons/libs/meshopt_decoder.module.js';
import { registerEmbeddedKtx2Textures } from '../src/render/embeddedKtx2Textures.js';

import {
  RENDER_PACKAGE_SCHEMA,
  RENDER_PACKAGE_SEMANTIC_EXTRAS_KEY,
  RENDER_PACKAGE_SEMANTIC_EXTRAS_SCHEMA,
  renderPackageContentIdentity,
  stableJsonStringify,
} from '../src/contracts/renderPackage.js';
import { createAssetResidencyRegistry, createDrawableResidencyCheck } from '../src/render/residencyManager.js';
import { geometryGpuResident, stampGeometryGpuResident } from '../src/render/gpuResidency.js';
import { rebindAuthoredDraws } from '../src/render/partsLibrary.js';
import {
  assertRenderResourceBindings,
  createRenderPackageLoader,
  fetchVerifiedRenderResources,
} from '../src/render/renderPackageLoader.js';
import { createUnreadyDrawableGuard } from '../src/render/pipelineReadiness.js';
import { admitOpeningUnitsAcrossSlices, touchSubjectOnExactTarget } from '../src/render/residencyManager.js';
import { hasUnresidentGeometry, prepareStartupGeometryResidency } from '../src/render/residencyManager.js';
import { preparePreviewDetachedPayloads } from '../src/ui/shipPreviewMount.js';
import { resetImageSourceDedupeForTests } from '../src/render/imageSourceDedupe.js';
import { claimSharedImageTexture, restoreBankCompressedMips as restoreSharedCompressedMips, sharedImageTextureFor } from '../src/render/textureBank.js';
import {
  createPackageDetachManifest,
  assertPackageGeometryRefillReady,
  detachPackageGeometry,
  detachPackageTexture,
  detachedGeometryUploadPending,
  dropGeometryGpuResidencyLedger,
  detachedPresentedDrawBlocked,
  isPackageGeometryDetached,
  isPackageTextureDetached,
  noteGeometryGpuResident,
  noteOrientationDetachedHold,
  packageDetachDiagnostics,
  packageGeometryUploadDiagnostics,
  preparePackageGeometryForBinding,
  presentedDetachRehydrateInFlight,
  rehydrateDetachedGeometries,
  retainPackageGeometryCpu,
  resetPackageDetachManifestsForTests,
} from '../src/render/packageCpuDetach.js';

const IDENTITY = Object.freeze([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

function packageMetadata(assetId = 'fixture.detach-geometry') {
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

// A decoded fixture with a GLTF-style interleaved geometry: position(3) + normal(3) + uv(2)
// sharing ONE InterleavedBuffer, plus a standalone index — the package census shape (F2 §2).
function decodedFixture() {
  const stride = 8;
  const interleaved = new Float32Array(3 * stride);
  interleaved.set([0, 0, 0, 0, 0, 1, 0, 0], 0 * stride);
  interleaved.set([1, 0, 0, 0, 0, 1, 1, 0], 1 * stride);
  interleaved.set([0, 1, 0, 0, 0, 1, 0, 1], 2 * stride);
  const sharedBuffer = new THREE.InterleavedBuffer(interleaved, stride);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.InterleavedBufferAttribute(sharedBuffer, 3, 0));
  geometry.setAttribute('normal', new THREE.InterleavedBufferAttribute(sharedBuffer, 3, 3));
  geometry.setAttribute('uv', new THREE.InterleavedBufferAttribute(sharedBuffer, 2, 6));
  geometry.setIndex([0, 1, 2]);

  const material = new THREE.MeshStandardMaterial();
  material.name = 'HullMaterial';
  const root = new THREE.Group();
  const hull = new THREE.Mesh(geometry, material);
  hull.name = 'Hull';
  hull.userData = semanticLocator('Hull', ['fixture.body']);
  root.add(hull);
  return { scene: root, geometry, material, sharedBuffer };
}

function decodedPairFixture({ secondColorLength = 9 } = {}) {
  const first = decodedFixture();
  const second = decodedFixture();
  second.geometry.setAttribute('color', new THREE.Float32BufferAttribute(
    new Float32Array(secondColorLength), 3,
  ));
  second.scene.children[0].name = 'SecondHull';
  second.scene.children[0].userData = {};
  first.scene.add(second.scene.children[0]);
  return {
    scene: first.scene,
    geometry: first.geometry,
    secondGeometry: second.geometry,
    material: first.material,
  };
}

function stubRenderer() {
  return { initTexture() {}, properties: new Map() };
}

function nativeBufferOwners() {
  const vendor = readFileSync(new URL('../vendor/three.module.js', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  const functionSource = name => {
    const start = vendor.indexOf(`function ${name}(`);
    return vendor.slice(start, vendor.indexOf('\n}\n', start) + 2);
  };
  return new Function(
    `${functionSource('WebGLAttributes')}\n${functionSource('WebGLObjects')}\nreturn { WebGLAttributes, WebGLObjects };`,
  )();
}

function freshLoader(loadGlb, residency = createAssetResidencyRegistry()) {
  resetPackageDetachManifestsForTests();
  return createRenderPackageLoader({ residency, loadGlb });
}

test('mark time deinterleaves position, caches bounds, and pairs ordinals by identity', async () => {
  const decoded = decodedFixture();
  const loader = freshLoader(async () => decoded);
  await loader.load(packageMetadata(), { baseUrl: 'https://fixtures.test/' });

  const mark = decoded.geometry.userData.spacefaceCpuDetach;
  assert.equal(mark.schema, 'spaceface.cpuDetach.v1');
  assert.equal(mark.kind, 'geometry');
  assert.equal(mark.ordinal, 0);
  // Position left the shared interleaved buffer as a standalone BufferAttribute with the
  // same stride-copied slice; the sibling attrs still share the original buffer.
  const position = decoded.geometry.getAttribute('position');
  assert.equal(position.isInterleavedBufferAttribute !== true, true, 'position deinterleaved');
  assert.equal(position.count, 3);
  assert.equal(position.itemSize, 3);
  assert.deepEqual([...position.array], [0, 0, 0, 1, 0, 0, 0, 1, 0], 'position slice kept its values');
  assert.equal(decoded.geometry.getAttribute('normal').data, decoded.sharedBuffer);
  assert.ok(decoded.geometry.boundingSphere, 'bounds cached at mark for post-detach culls');
  assert.ok(decoded.geometry.boundingBox, 'bounding box cached at mark');
  loader.dispose();
});

test('detach empties released buffers once, keeps position and index, rejects clones', async () => {
  const decoded = decodedFixture();
  const loader = freshLoader(async () => decoded);
  await loader.load(packageMetadata(), { baseUrl: 'https://fixtures.test/' });
  const geometry = decoded.geometry;
  const renderer = stubRenderer();

  assert.equal(detachPackageGeometry(geometry, renderer), true);
  assert.equal(isPackageGeometryDetached(geometry), true);
  // The shared interleaved array is an empty same-constructor array (never null), released once.
  assert.equal(decoded.sharedBuffer.array.byteLength, 0);
  assert.equal(decoded.sharedBuffer.array.constructor, Float32Array);
  assert.equal(geometry.getAttribute('position').array.byteLength, 36, 'position kept');
  assert.equal(geometry.index.array.byteLength, 6, 'index kept');
  // WeakSet dedupe: normal+uv share the buffer — freedBytes counts the array once, not per attr.
  const diag = packageDetachDiagnostics();
  assert.equal(diag.detachedGeometries, 1);
  assert.equal(diag.detachedGeometryBytes, 3 * 8 * 4, 'one shared interleaved buffer counted once');
  // Clone identity-reject: a copy carrying the copied mark is not the manifest's geometry.
  const clone = geometry.clone();
  assert.equal(isPackageGeometryDetached(clone), false);
  assert.equal(detachPackageGeometry(clone, renderer), false);
  loader.dispose();
});

test('binding another wreck cannot retire or refill shared geometry between retry upload and draw', async () => {
  const decoded = decodedFixture();
  let decodes = 0;
  const loader = freshLoader(async () => ++decodes === 1 ? decoded : decodedFixture());
  await loader.load(packageMetadata(), { baseUrl: 'https://fixtures.test/' });
  const geometry = decoded.geometry, draw = decoded.scene.children[0], renderer = stubRenderer();
  try {
    assert.ok(detachPackageGeometry(geometry, renderer));
    const bind = () => rebindAuthoredDraws(decoded.scene, {}, [draw], async leaves => {
      assert.deepEqual(leaves, [draw]);
      assert.ok(decoded.sharedBuffer.array.byteLength > 0);
      stampGeometryGpuResident(geometry);
      assert.equal(detachPackageGeometry(geometry, renderer), false);
    }, async () => {
      const sibling = await preparePackageGeometryForBinding([geometry]);
      assert.equal(sibling.refilled, false);
      sibling.release();
      assert.equal(geometryGpuResident(geometry), true);
      return { drawnLeafIds: [draw.uuid] };
    });
    assert.equal((await bind()).omitted, undefined);
    assert.ok(detachPackageGeometry(geometry, renderer), 'successful retry released the bytes');
    await assert.rejects(rebindAuthoredDraws(decoded.scene, {}, [draw],
      async () => { throw new Error('link failed'); }, async () => {}), /link failed/);
    assert.ok(detachPackageGeometry(geometry, renderer), 'a failed retry also releases the bytes');
  } finally { loader.dispose(); }
});

test('the pending gate covers version bumps, dead records, and un-uploaded renderers', async () => {
  const decoded = decodedFixture();
  const loader = freshLoader(async () => decoded);
  await loader.load(packageMetadata(), { baseUrl: 'https://fixtures.test/' });
  const geometry = decoded.geometry;
  const resident = stubRenderer();
  const foreign = stubRenderer();

  detachPackageGeometry(geometry, resident);
  const buffer = decoded.sharedBuffer;
  const version = Object.getOwnPropertyDescriptor(buffer, 'version');
  let versionReads = 0;
  Object.defineProperty(buffer, 'version', {
    get() { versionReads++; return version.value; },
  });
  try {
    assert.equal(detachedGeometryUploadPending(geometry, resident), false,
      'the renderer whose upload proved residency stays clear');
    assert.equal(versionReads, 1, 'normal and UV share one native buffer version check');
  } finally {
    Object.defineProperty(buffer, 'version', version);
  }
  assert.equal(detachedGeometryUploadPending(geometry, foreign), true,
    'a context that never uploaded post-detach state pends');
  noteGeometryGpuResident(geometry, foreign);
  assert.equal(detachedGeometryUploadPending(geometry, foreign), false,
    'noted compile/upload clears the ledger');

  // needsUpdate on any attr sharing the released buffer bumps its version → re-upload pending.
  geometry.getAttribute('normal').needsUpdate = true;
  assert.equal(detachedGeometryUploadPending(geometry, resident), true, 'moved version pends');

  // dispose() drops the renderer's attribute records → the next bind re-uploads.
  geometry.dispatchEvent({ type: 'dispose' });
  assert.equal(detachedGeometryUploadPending(geometry, resident), true, 'dead records pend');
  // Unmarked / attached geometry never pends.
  assert.equal(detachedGeometryUploadPending(new THREE.BufferGeometry(), resident), false);
  loader.dispose();
});

test('a preview loader cannot retire a live same-hash package generation', async () => {
  resetPackageDetachManifestsForTests();
  const metadata = packageMetadata('fixture.same-hash-generation');
  const decodedA = decodedFixture();
  const decodedARefill = decodedFixture();
  const decodedB = decodedFixture();
  let decodesA = 0;
  const residencyA = createAssetResidencyRegistry();
  const residencyB = createAssetResidencyRegistry();
  // This test deliberately uses two real loaders and registries. freshLoader() resets the global
  // manifest table, which would hide the cross-loader retirement race this covers.
  const loaderA = createRenderPackageLoader({
    residency: residencyA,
    loadGlb: async () => (decodesA++ === 0 ? decodedA : decodedARefill),
  });
  const loaderB = createRenderPackageLoader({
    residency: residencyB,
    loadGlb: async () => decodedB,
  });

  const loadedA = await loaderA.load(metadata, { baseUrl: 'https://fixtures.test/' });
  const liveInstance = loadedA.createInstance();
  await loaderB.load(metadata, { baseUrl: 'https://fixtures.test/' });
  assert.notEqual(
    decodedA.geometry.userData.spacefaceCpuDetach.manifestId,
    decodedB.geometry.userData.spacefaceCpuDetach.manifestId,
    'same bytes in separate registries receive separate generation marks',
  );

  const renderer = stubRenderer();
  assert.equal(detachPackageGeometry(decodedA.geometry, renderer), true);
  assert.equal(packageDetachDiagnostics().manifests, 2);

  loaderB.dispose('preview-closed');
  assert.equal(packageDetachDiagnostics().manifests, 1,
    'preview retirement drops only its own generation manifest');
  assert.equal(isPackageGeometryDetached(decodedA.geometry), true,
    'the live mounted generation remains detached');
  assert.equal(detachedGeometryUploadPending(decodedA.geometry, renderer), false,
    'the live renderer residency stamp remains valid');

  noteOrientationDetachedHold(renderer);
  assert.equal(detachedPresentedDrawBlocked(renderer, decodedA.geometry, decodedA.material), true,
    'the draw guard still protects the live detached generation');
  const refill = presentedDetachRehydrateInFlight();
  assert.ok(refill, 'the live generation remains refillable after preview disposal');
  await refill;
  assert.equal(isPackageGeometryDetached(decodedA.geometry), false,
    'the live generation refills from its own immutable decode');
  assert.ok(decodedA.geometry.getAttribute('normal').array.byteLength > 0,
    'refill restores the released attribute bytes');
  assert.equal(detachedPresentedDrawBlocked(renderer, decodedA.geometry, decodedA.material), false,
    'the draw guard clears after the live generation refills');

  loaderA.dispose('runtime-retired');
  assert.equal(packageDetachDiagnostics().manifests, 1,
    'disposing the loader keeps the exact manifest while its instance is still live');
  liveInstance.dispose('flight-unmounted');
  assert.equal(packageDetachDiagnostics().manifests, 0,
    'final residency retirement releases the last generation manifest');
});

test('reentrant residency retirement rejects the load without an orphan detach manifest', async () => {
  resetPackageDetachManifestsForTests();
  const decoded = decodedFixture();
  let registry = null;
  let retired = false;
  registry = createAssetResidencyRegistry({
    onEvent(event) {
      if (event.type !== 'asset-retained' || retired) return;
      retired = true;
      registry.disposeAll('reentrant-runtime-retirement');
    },
  });
  const loader = freshLoader(async () => decoded, registry);

  await assert.rejects(
    loader.load(packageMetadata('fixture.reentrant-retirement'), { baseUrl: 'https://fixtures.test/' }),
    'a synchronous registry retirement after commit rejects the dead generation',
  );
  assert.equal(retired, true, 'the regression exercised the real asset-retained event');
  assert.equal(packageDetachDiagnostics().manifests, 0,
    'an evicted decode cannot leave a manifest after its registry entry is gone');

  loader.dispose('post-reentrant-cleanup');
  assert.equal(packageDetachDiagnostics().manifests, 0,
    'loader disposal remains idempotent after the cache entry was evicted');
});

test('rehydrate refills released arrays from an ordinal-paired donor without advancing versions', async () => {
  const decoded = decodedFixture();
  let decodes = 0;
  const loader = freshLoader(async () => {
    decodes += 1;
    // A real re-decode produces a fresh parse with real arrays — mirror that, not the emptied one.
    return decodes === 1 ? decoded : decodedFixture();
  });
  await loader.load(packageMetadata(), { baseUrl: 'https://fixtures.test/' });
  const geometry = decoded.geometry;
  const renderer = stubRenderer();

  detachPackageGeometry(geometry, renderer);
  const bufferVersionAfterDetach = decoded.sharedBuffer.version;
  assert.equal(decoded.sharedBuffer.array.byteLength, 0);

  const receipt = await rehydrateDetachedGeometries([geometry], { yieldToMain: async () => {} });
  assert.equal(receipt.packages, 1);
  assert.equal(receipt.geometries, 1);
  assert.equal(decodes, 2, 'one immutable re-decode refilled the manifest');
  assert.equal(decoded.sharedBuffer.array.byteLength, 3 * 8 * 4, 'interleaved array refilled');
  assert.equal(isPackageGeometryDetached(geometry), false);
  assert.deepEqual(assertPackageGeometryRefillReady([geometry], receipt), {
    ready: true,
    restoredGeometries: 1,
    unrelatedEvidence: { geometryMismatches: [], errors: [] },
  }, 'an exact shape donor clears the admission gate normally');
  assert.equal(decoded.sharedBuffer.version, bufferVersionAfterDetach,
    'refill must not advance the shared buffer version: donor bytes are identical, and advancing strands a live full-size GPU cache behind the next re-emptied array (FIRST_PICTURE_FAILED)');
  loader.dispose();
});

test('a replacement binding restores the immutable package source under an active CPU lease', async () => {
  const decoded = decodedFixture();
  let decodes = 0;
  const loader = freshLoader(async () => {
    decodes += 1;
    return decodes === 1 ? decoded : decodedFixture();
  });
  await loader.load(packageMetadata('fixture.binding-restore'), { baseUrl: 'https://fixtures.test/' });
  const geometry = decoded.geometry;
  const renderer = stubRenderer();

  const attached = await preparePackageGeometryForBinding([geometry]);
  assert.equal(attached.refilled, false, 'an attached package needs no refill');
  assert.equal(detachPackageGeometry(geometry, renderer), false,
    'a binding lease is an outstanding CPU consumer');
  attached.release();
  assert.equal(detachPackageGeometry(geometry, renderer), true);
  assert.equal(decodes, 1);

  const binding = await preparePackageGeometryForBinding([geometry]);
  assert.equal(binding.refilled, true, 'a detached package restores from the immutable source');
  assert.equal(decodes, 2, 'the restore re-decodes the immutable package once');
  assert.equal(isPackageGeometryDetached(geometry), false);
  assert.ok(geometry.getAttribute('normal').array.byteLength > 0, 'restored normals are readable');
  assert.equal(detachPackageGeometry(geometry, stubRenderer()), false,
    'the replacement bind keeps its restored bytes leased until released');
  binding.release();
  assert.equal(detachPackageGeometry(geometry, renderer), true);
  loader.dispose();
});

test('context restore retains an earlier authored package across the next package yield', async () => {
  const visible = decodedFixture();
  const dormant = decodedFixture();
  dormant.scene.visible = false;
  const cached = decodedFixture();
  const packages = new Map([
    ['fixture.restore-visible', visible],
    ['fixture.restore-dormant', dormant],
    ['fixture.restore-cached', cached],
  ]);
  const decoded = new Set();
  const loader = freshLoader(async (_url, metadata) => {
    if (decoded.has(metadata.assetId)) return decodedFixture();
    decoded.add(metadata.assetId);
    return packages.get(metadata.assetId);
  });
  const renderer = stubRenderer();
  const competingRenderer = stubRenderer();
  const scene = new THREE.Scene();
  scene.add(visible.scene, dormant.scene);
  const restoreGeometries = new Set();
  scene.traverse((object) => {
    if (object.geometry) restoreGeometries.add(object.geometry);
  });
  for (const [assetId, { geometry }] of packages) {
    await loader.load(packageMetadata(assetId), { baseUrl: 'https://fixtures.test/' });
    assert.equal(detachPackageGeometry(geometry, renderer), true);
  }

  try {
    let yields = 0;
    const unleased = await rehydrateDetachedGeometries(restoreGeometries, {
      yieldToMain: async () => {
        if (++yields !== 1) return;
        assert.equal(isPackageGeometryDetached(dormant.geometry), true);
        assert.equal(detachPackageGeometry(visible.geometry, competingRenderer), true);
      },
    });
    assert.equal(unleased.packages, 2);
    assert.throws(() => assertPackageGeometryRefillReady([...restoreGeometries], unleased),
      { code: 'SF_PACKAGE_GEOMETRY_REFILL_INCOMPLETE' });
    assert.equal(detachPackageGeometry(dormant.geometry, renderer), true);

    const release = retainPackageGeometryCpu(restoreGeometries);
    try {
      yields = 0;
      const receipt = await rehydrateDetachedGeometries(restoreGeometries, {
        yieldToMain: async () => {
          if (++yields !== 1) return;
          assert.equal(isPackageGeometryDetached(dormant.geometry), true);
          assert.equal(detachPackageGeometry(visible.geometry, competingRenderer), false);
        },
      });
      assert.equal(receipt.packages, 2);
      assert.equal(assertPackageGeometryRefillReady([...restoreGeometries], receipt).ready, true);
      assert.equal(detachPackageGeometry(dormant.geometry, competingRenderer), false);
      assert.equal(isPackageGeometryDetached(cached.geometry), true);
    } finally {
      release();
    }
    assert.equal(detachPackageGeometry(visible.geometry, competingRenderer), true);
    assert.equal(detachPackageGeometry(dormant.geometry, competingRenderer), true);
  } finally {
    loader.dispose();
  }
});

test('preview geometry remains available while a later texture refill waits', async () => {
  const decoded = decodedFixture();
  let decodes = 0;
  const loader = freshLoader(async () => (++decodes === 1 ? decoded : decodedFixture()));
  await loader.load(packageMetadata('fixture.preview-refill-race'), { baseUrl: 'https://fixtures.test/' });
  const mainRenderer = stubRenderer(), previewRenderer = stubRenderer();
  assert.equal(detachPackageGeometry(decoded.geometry, mainRenderer), true);
  assert.equal(detachedGeometryUploadPending(decoded.geometry, previewRenderer), true);
  let resume, started;
  const waiting = new Promise(resolve => { started = resolve; });
  const preparation = preparePreviewDetachedPayloads([decoded.geometry], [], {
    yieldToMain: async () => {},
    refillTextures: () => { started(); return new Promise(resolve => { resume = () => resolve({}); }); },
  });
  await waiting;
  // The actual preview lease spans its later texture-refill wait.
  assert.equal(detachPackageGeometry(decoded.geometry, mainRenderer), false,
    'a pending preview draw must keep the refilled bytes leased');
  assert.ok(decoded.sharedBuffer.array.byteLength > 0);
  resume();
  const release = await preparation;
  assert.equal(detachPackageGeometry(decoded.geometry, mainRenderer), false, 'lease survives until the draw');
  release(); release();
  assert.equal(detachPackageGeometry(decoded.geometry, mainRenderer), true, 'draw releases the lease exactly once');
  await assert.rejects(preparePreviewDetachedPayloads([decoded.geometry], [], {
    yieldToMain: async () => {}, refillTextures: async () => { throw new Error('texture refill failed'); },
  }), /texture refill failed/);
  assert.equal(detachPackageGeometry(decoded.geometry, mainRenderer), true, 'failed refill releases its lease');
  loader.dispose();
});

test('exact-target refill keeps package geometry leased through its awaited touch', async () => {
  const decoded = decodedFixture();
  let decodes = 0;
  const loader = freshLoader(async () => (++decodes === 1 ? decoded : decodedFixture()));
  await loader.load(packageMetadata('fixture.exact-target-geometry-lease'), { baseUrl: 'https://fixtures.test/' });
  const geometry = decoded.geometry;
  const residencyRenderer = stubRenderer();
  const competingRenderer = stubRenderer();
  assert.equal(detachPackageGeometry(geometry, residencyRenderer), true);
  assert.equal(geometry.getAttribute('normal').array.byteLength, 0);

  // Establish the race the lease is meant to close: the old gap after refill but before the
  // awaited draw lets another renderer detach the just-restored source a second time.
  const unleasedReceipt = await rehydrateDetachedGeometries([geometry], { yieldToMain: async () => {} });
  assert.equal(assertPackageGeometryRefillReady([geometry], unleasedReceipt).ready, true);
  let finishUnleasedTouch;
  let unleasedTouchStarted;
  const unleasedGate = new Promise((resolve) => { finishUnleasedTouch = resolve; });
  const unleasedStarted = new Promise((resolve) => { unleasedTouchStarted = resolve; });
  const unleasedTouch = (async () => {
    unleasedTouchStarted();
    await unleasedGate;
    return geometry.getAttribute('normal').array.byteLength > 0;
  })();
  await unleasedStarted;
  assert.equal(detachPackageGeometry(geometry, competingRenderer), true,
    'without a lease, another admission can remove the bytes before this touch resumes');
  finishUnleasedTouch();
  assert.equal(await unleasedTouch, false, 'the resumed upload would observe the emptied attribute');

  // Exact-target admission refills this package, then can await texture restoration/paced draw.
  // Keep the shared CPU source leased over that whole continuation so another renderer cannot
  // detach it again between rehydrate and the eventual GPU touch.
  const releaseCpu = retainPackageGeometryCpu([geometry]);
  let finishTouch;
  let touchStarted;
  const touchGate = new Promise((resolve) => { finishTouch = resolve; });
  const started = new Promise((resolve) => { touchStarted = resolve; });
  const exactTouch = (async () => {
    try {
      const receipt = await rehydrateDetachedGeometries([geometry], { yieldToMain: async () => {} });
      assert.equal(assertPackageGeometryRefillReady([geometry], receipt).ready, true);
      touchStarted();
      await touchGate;
      assert.ok(geometry.getAttribute('normal').array.byteLength > 0,
        'the exact-target upload still has its restored attribute bytes');
      return 'touched';
    } finally {
      releaseCpu();
    }
  })();

  await started;
  assert.equal(detachPackageGeometry(geometry, competingRenderer), false,
    'a second admission cannot detach the geometry while the first touch is awaiting');
  assert.ok(geometry.getAttribute('normal').array.byteLength > 0);
  finishTouch();
  assert.equal(await exactTouch, 'touched');
  assert.equal(detachPackageGeometry(geometry, competingRenderer), true,
    'the competing admission may retire the CPU bytes after the exact touch releases its lease');
  loader.dispose();
});

test('startup residency refills a detached package before another renderer uploads its proxy', async () => {
  const decoded = decodedFixture();
  let decodes = 0;
  const loader = freshLoader(async () => (++decodes === 1 ? decoded : decodedFixture()));
  await loader.load(packageMetadata('fixture.residency-refill'), { baseUrl: 'https://fixtures.test/' });
  let target = null, draws = 0;
  const renderer = { getRenderTarget: () => target, setRenderTarget: value => { target = value; },
    render(scene) { scene.traverse(object => {
      if (!object.geometry) return;
      draws++;
      assert.equal(detachPackageGeometry(decoded.geometry, stubRenderer()), false,
        'another renderer cannot retire the refilled bytes while this upload is in progress');
      assert.ok(object.geometry.getAttribute('uv').data.array.byteLength > 0, 'proxy must upload actual UV bytes');
    }); } };
  assert.equal(detachPackageGeometry(decoded.geometry, renderer), true);
  await rehydrateDetachedGeometries([decoded.geometry], { yieldToMain: async () => {} });
  assert.equal(detachPackageGeometry(decoded.geometry, stubRenderer()), true,
    'a different context retires refilled CPU data before the original renderer returns');
  assert.equal(detachedGeometryUploadPending(decoded.geometry, renderer), true);
  const result = await prepareStartupGeometryResidency(renderer, decoded.scene, {
    yieldToMain: async () => {}, paceQueue: async () => {},
  });
  assert.ok(draws > 0);
  assert.equal(result.skipped, false);
  loader.dispose();
});

test('a crowd refill can reuse only complete static buffers on the same live renderer', async () => {
  const decoded = decodedFixture();
  let decodes = 0;
  const loader = freshLoader(async () => (++decodes === 1 ? decoded : decodedFixture()));
  await loader.load(packageMetadata('fixture.crowd-refill'), { baseUrl: 'https://fixtures.test/' });
  try {
    const { WebGLAttributes, WebGLObjects } = nativeBufferOwners();
    let writes = 0;
    const gl = { ARRAY_BUFFER: 0x8892, ELEMENT_ARRAY_BUFFER: 0x8893, STATIC_DRAW: THREE.StaticDrawUsage,
      createBuffer: () => ({}), deleteBuffer() {}, bindBuffer() {}, bufferData() { writes++; },
      bufferSubData() { writes++; } };
    const info = { render: { frame: 0 }, spacefaceSubmission() {} };
    const attributes = WebGLAttributes(gl, info);
    const objects = WebGLObjects(gl, {}, attributes, {}, info, { instancedMeshes: new Set() });
    const renderer = { ...stubRenderer(), hasCurrentGeometryBuffers: objects.hasCurrentGeometryBuffers };
    const { geometry, sharedBuffer } = decoded;
    const mesh = decoded.scene.children[0];
    for (const a of Object.values(geometry.attributes)) attributes.update(a, gl.ARRAY_BUFFER);
    assert.equal(renderer.hasCurrentGeometryBuffers(geometry), false, 'index still missing');
    attributes.update(geometry.index, gl.ELEMENT_ARRAY_BUFFER);
    assert.equal(renderer.hasCurrentGeometryBuffers(geometry), true);
    stampGeometryGpuResident(geometry);
    assert.equal(detachPackageGeometry(geometry, renderer), true);
    assert.equal(renderer.hasCurrentGeometryBuffers(geometry), false, 'empty arrays do not give size proof');
    await rehydrateDetachedGeometries([geometry]);
    assert.equal(geometryGpuResident(geometry), false);
    const before = writes;
    const ready = () => createDrawableResidencyCheck(renderer, true)(mesh);
    assert.equal(createDrawableResidencyCheck(renderer)(mesh), false, 'unrelated preview checks cannot stamp a body');
    const epoch = geometry.userData.sfGpuResidentGeneration;
    geometry.userData.sfGpuResidentGeneration = epoch - 1;
    assert.equal(ready(), false, 'an earlier context cannot validate the new one');
    geometry.userData.sfGpuResidentGeneration = epoch;
    sharedBuffer.setUsage(THREE.DynamicDrawUsage);
    assert.equal(ready(), false, 'never borrow a mutable buffer');
    sharedBuffer.setUsage(THREE.StaticDrawUsage);
    const stored = attributes.get(sharedBuffer);
    stored.size = 0;
    assert.equal(ready(), false, 'stale zero allocation');
    stored.size = sharedBuffer.array.byteLength;
    sharedBuffer.needsUpdate = true;
    assert.equal(ready(), false, 'modified interleaved lanes');
    assert.equal(geometryGpuResident(geometry), false);
    assert.equal(writes, before, 'refusals never upload');
    attributes.update(sharedBuffer, gl.ARRAY_BUFFER);
    const repaired = writes;
    assert.equal(ready(), true);
    assert.equal(writes, repaired, 'a fresh proof does no driver work');
    assert.equal(isPackageGeometryDetached(geometry), true, 'release the unneeded CPU mirror');
    assert.equal(detachedGeometryUploadPending(geometry, renderer), false);
    assert.equal(detachedGeometryUploadPending(geometry, stubRenderer()), true);
    await rehydrateDetachedGeometries([geometry]);
    attributes.remove(geometry.index);
    assert.equal(ready(), false, 'disposed index cannot be borrowed');
    assert.equal(geometryGpuResident(geometry), false);
  } finally {
    loader.dispose();
  }
});

test('residency uploads refilled bytes when a shadow pass already visited the same geometry', async () => {
  const decoded = decodedFixture();
  let decodes = 0;
  const loader = freshLoader(async () => (++decodes === 1 ? decoded : decodedFixture()));
  await loader.load(packageMetadata('fixture.shadow-refill'), { baseUrl: 'https://fixtures.test/' });
  try {
    const { WebGLAttributes, WebGLObjects } = nativeBufferOwners();
    const gl = { ARRAY_BUFFER: 0x8892, FLOAT: 0x1406, createBuffer: () => ({}), bindBuffer() {},
      bufferData() {}, bufferSubData(_target, _offset, source) { assert.ok(source.byteLength > 0); } };
    const info = { render: { frame: 0 }, spacefaceSubmission() {} };
    const attributes = WebGLAttributes(gl, info);
    const objects = WebGLObjects(gl, { get: (_object, geometry) => geometry,
      update(geometry) { for (const attr of Object.values(geometry.attributes)) attributes.update(attr, gl.ARRAY_BUFFER); },
    }, attributes, { reset() {} }, info, { instancedMeshes: new Set() });
    const mesh = decoded.scene.children[0];
    objects.update(mesh);
    info.render.frame++;
    objects.update(mesh); // The shadow pass owns the frame id that residency will see next.
    let target = null;
    const renderer = { getRenderTarget: () => target, setRenderTarget: value => { target = value; },
      initGeometryBuffers: objects.initBuffers,
      render() { assert.fail('refill must not render a proxy'); } };
    assert.equal(detachPackageGeometry(decoded.geometry, renderer), true);
    await rehydrateDetachedGeometries([decoded.geometry], { yieldToMain: async () => {} });
    const normal = decoded.geometry.getAttribute('normal');
    assert.equal(attributes.get(normal).version, normal.data.version,
      'the live cache already holds the identical bytes at the current version; refill must not strand it');
    const result = await prepareStartupGeometryResidency(renderer, mesh, { yieldToMain: async () => {}, paceQueue: async () => {} });
    assert.equal(result.skipped, false);
    assert.equal(normal.data.array.byteLength, 0, 'the CPU mirror is retired again');
    assert.equal(attributes.get(normal).version, normal.data.version, 'the direct upload covered the refilled version');
    assert.doesNotThrow(() => objects.update(mesh));
  } finally {
    loader.dispose();
  }
});

test('startup residency proxy uses the geometry captured before a live LOD swap', async () => {
  const decoded = decodedFixture();
  const loader = freshLoader(async () => decoded);
  await loader.load(packageMetadata('fixture.residency-lod-swap'), { baseUrl: 'https://fixtures.test/' });
  assert.equal(detachPackageGeometry(decoded.geometry, stubRenderer()), true);
  const original = new THREE.BoxGeometry();
  const mesh = new THREE.Mesh(original, new THREE.MeshBasicMaterial());
  let target = null, yields = 0, draws = 0;
  const renderer = { getRenderTarget: () => target, setRenderTarget: value => { target = value; },
    render(scene) { scene.traverse(object => {
      if (!object.geometry) return;
      draws++;
      assert.equal(object.geometry, original, 'proxy draws the captured, leased geometry');
      assert.ok(object.geometry.getAttribute('uv').array.byteLength > 0);
    }); } };
  await prepareStartupGeometryResidency(renderer, mesh, {
    yieldToMain: async () => { if (++yields === 2) mesh.geometry = decoded.geometry; },
    paceQueue: async () => {},
  });
  assert.ok(draws > 0);
  assert.equal(mesh.geometry, decoded.geometry, 'the live LOD owner retains its replacement');
  assert.equal(decoded.geometry.userData.spacefaceGpuResident, undefined, 'the replacement is not falsely stamped');
  assert.equal(hasUnresidentGeometry(mesh), true, 'the live replacement remains eligible for its own admission');
  loader.dispose();
});

test('dormant instanced residency uploads a refilled attribute before sealing it', async () => {
  const decoded = decodedFixture();
  let decodes = 0;
  const loader = freshLoader(async () => (++decodes === 1 ? decoded : decodedFixture()));
  await loader.load(packageMetadata('fixture.dormant-residency'), { baseUrl: 'https://fixtures.test/' });
  let target = null, gpuVersion = 0, uploaded = 0;
  const renderer = { getRenderTarget: () => target, setRenderTarget: value => { target = value; },
    render(scene) { scene.traverse(object => {
      if (!object.geometry || (object.isInstancedMesh && object.count <= 0)) return;
      const uv = object.geometry.getAttribute('uv');
      const record = uv.isInterleavedBufferAttribute ? uv.data : uv;
      assert.ok(record.array.byteLength > 0, 'the actual proxy upload has CPU bytes');
      gpuVersion = record.version; uploaded++;
    }); } };
  assert.equal(detachPackageGeometry(decoded.geometry, renderer), true);
  await rehydrateDetachedGeometries([decoded.geometry], { yieldToMain: async () => {} });
  const buffer = decoded.geometry.getAttribute('uv').data;
  assert.equal(buffer.version, 0, 'refill restores identical bytes without advancing the record version (advancing strands live GPU caches behind a re-emptied array: FIRST_PICTURE_FAILED)');
  const pool = new THREE.InstancedMesh(decoded.geometry, decoded.material, 4); pool.count = 0;
  await prepareStartupGeometryResidency(renderer, pool, { includeEmpty: true,
    yieldToMain: async () => {}, paceQueue: async () => {} });
  assert.ok(uploaded > 0, 'the proxy reaches Three’s nonempty project branch');
  assert.equal(gpuVersion, buffer.version, 'GPU records contain the refilled version before CPU retirement');
  assert.equal(pool.count, 0, 'the live pool remains dormant');
  loader.dispose();
});

async function releaseGeometryFixture(t, packageName) {
  resetPackageDetachManifestsForTests();
  t.after(() => resetPackageDetachManifestsForTests());
  const renderUrl = new URL(`../assets/ships/release/render-packages/${packageName}/render.glb`, import.meta.url);
  const bytes = readFileSync(renderUrl);
  const metadata = JSON.parse(readFileSync(new URL('render-package.json', renderUrl), 'utf8'));
  assert.equal(assertRenderResourceBindings(bytes, metadata), true);
  // Production fetches and hash-verifies the package's external KTX2 resources before parsing.
  // Reproduce that boundary locally; Node has no browser `self` or image URL loader.
  const verifiedResources = await fetchVerifiedRenderResources(async (url) => {
    const file = readFileSync(new URL(url));
    return { ok: true, arrayBuffer: async () => file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) };
  }, renderUrl.href, metadata);
  const decode = async () => {
    const loader = new GLTFLoader().setMeshoptDecoder(RuntimeMeshoptDecoder);
    loader.setKTX2Loader({ parse(_bytes, onLoad) { onLoad(new THREE.CompressedTexture([], 4, 4)); } });
    loader.register(registerEmbeddedKtx2Textures);
    loader.register((parser) => {
      parser.verifiedExternalKtx2Resources = verifiedResources;
      return { name: 'FixtureVerifiedExternalKtx2Resources' };
    });
    return loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  };
  const resources = scene => {
    const seen = new Set(), geometries = [];
    scene.traverse(object => { if (object.geometry && !seen.has(object.geometry)) {
      seen.add(object.geometry); geometries.push(object.geometry);
    } });
    return geometries;
  };
  const decoded = await decode(), geometries = resources(decoded.scene);
  createPackageDetachManifest({ assetId: metadata.assetId, contentHash: metadata.contentHash, resources: geometries },
    { redecode: decode, collectResources: resources });
  return { decoded, geometries };
}

// The cabin refit leaves two sibling trims on the pod. The passenger
// platform still exercises three owners of the same normal buffer.
for (const [name, ordinals] of [['habitat-pod', [4, 5]], ['passenger-platform', [4, 5, 6]]]) {
  test(`the shipped ${name} retains shared normal buffers while sibling primitives retire and refill`, async t => {
    const { geometries } = await releaseGeometryFixture(t, name);
    const [active, sibling, ...others] = ordinals.map(i => geometries[i]);
    const normal = active.getAttribute('normal');
    assert.ok(normal.isInterleavedBufferAttribute);
    for (const owner of [sibling, ...others]) assert.equal(normal.data, owner.getAttribute('normal').data);
    const before = normal.data.array;
    const { WebGLAttributes } = nativeBufferOwners();
    const gl = { ARRAY_BUFFER: 0x8892, BYTE: 0x1400, FLOAT: 0x1406, createBuffer: () => ({}), bindBuffer() {},
      bufferData() {}, bufferSubData(_target, _offset, source) { assert.ok(source.byteLength > 0); } };
    const info = { spacefaceSubmission() {} };
    const live = stubRenderer(), preview = stubRenderer();
    const liveBuffers = WebGLAttributes(gl, info, live);
    const previewBuffers = WebGLAttributes(gl, info, preview);
    const submit = (buffers, geometry) => {
      for (const attribute of Object.values(geometry.attributes)) buffers.update(attribute, gl.ARRAY_BUFFER);
    };
    submit(liveBuffers, active);
    assert.equal(detachPackageGeometry(active, live), true);
    assert.equal(active.getAttribute('uv').array.byteLength, 0, 'the private UVs still retire');
    await rehydrateDetachedGeometries([active]);
    const release = retainPackageGeometryCpu([active]);
    try {
      submit(previewBuffers, sibling);
      assert.equal(detachPackageGeometry(sibling, preview), true);
      assert.equal(sibling.getAttribute('uv').array.byteLength, 0);
      assert.equal(isPackageGeometryDetached(active), false);
      // A real update under the previous context must never see a resized VBO here.
      submit(liveBuffers, active);
      assert.equal(normal.data.array, before);
      assert.equal(liveBuffers.get(normal).size, before.byteLength);
      assert.equal(packageGeometryUploadDiagnostics([active]).rows[0].manifestShapeMatches, true,
        'the pre-upload position split is expected, while the raw donor keeps its stride');
    } finally { release(); }
  });
}

test('real Wasp LOD0 armor flap survives a dormant pool refill and activation on the same renderer', async (t) => {
  const { decoded, geometries } = await releaseGeometryFixture(t, 'wasp-scn-patrol');
  const flap = decoded.scene.getObjectByName('LOD0_HOOK_ARMOR_FLAP_Armor');
  assert.ok(flap, 'the authored LOD0 animator hook exists');
  const armorMeshes = flap.children.filter(node => node.isMesh);
  assert.equal(armorMeshes.length, 1, 'the LOD0 hook owns one live armor mesh');
  const [armor] = armorMeshes;
  const ordinal = geometries.indexOf(armor.geometry);
  assert.ok(ordinal > 0, 'the live leaf exercises a non-first geometry donor');
  const originalUv = armor.geometry.getAttribute('uv');
  assert.ok(originalUv?.count > 0);
  const uvBytes = originalUv.array.byteLength;
  assert.ok(uvBytes > 0);
  assert.equal(armor.geometry.userData.spacefaceCpuDetach.ordinal, ordinal);
  let target = null, gpuVersion = 0, uploaded = 0;
  const renderer = { getRenderTarget: () => target, setRenderTarget: value => { target = value; },
    render(scene) { scene.traverse(object => {
      if (!object.geometry || (object.isInstancedMesh && object.count <= 0)) return;
      const uv = object.geometry.getAttribute('uv');
      assert.equal(uv.array.byteLength, uvBytes);
      gpuVersion = uv.version; uploaded++;
    }); } };
  assert.equal(detachPackageGeometry(armor.geometry, renderer), true);
  await rehydrateDetachedGeometries([armor.geometry], { yieldToMain: async () => {} });
  const uv = armor.geometry.getAttribute('uv');
  assert.equal(uv.version, 0, 'refill does not advance the version (see dormant-residency test)');
  const pool = new THREE.InstancedMesh(armor.geometry, armor.material, 4); pool.count = 0;
  await prepareStartupGeometryResidency(renderer, pool, { includeEmpty: true, yieldToMain: async () => {}, paceQueue: async () => {} });
  assert.equal(uploaded, 1);
  assert.equal(gpuVersion, uv.version);
  assert.equal(detachedGeometryUploadPending(armor.geometry, renderer), false);
  assert.equal(pool.count, 0);
  assert.equal(uv.array.byteLength, 0, 'the normal post-upload CPU retirement occurred');
  pool.count = 1;
  assert.equal(gpuVersion, uv.version, 'activation reuses the uploaded version rather than re-uploading empty bytes');
});

test('an unrelated LOD donor mismatch remains evidence without blocking the requested geometry', async () => {
  const original = decodedPairFixture();
  const changedDonor = decodedPairFixture({ secondColorLength: 12 });
  let decodes = 0;
  const loader = freshLoader(async () => (++decodes === 1 ? original : changedDonor));
  await loader.load(packageMetadata('fixture.unrelated-lod-mismatch'), { baseUrl: 'https://fixtures.test/' });
  const requested = original.geometry;
  const unrelated = original.secondGeometry;
  const renderer = stubRenderer();

  assert.equal(detachPackageGeometry(requested, renderer), true);
  assert.equal(detachPackageGeometry(unrelated, renderer), true);
  const receipt = await rehydrateDetachedGeometries([requested], { yieldToMain: async () => {} });
  assert.equal(receipt.geometries, 1, 'the requested source geometry refilled');
  assert.equal(isPackageGeometryDetached(requested), false);
  assert.equal(isPackageGeometryDetached(unrelated), true, 'the unrelated incompatible LOD stays detached');
  assert.equal(receipt.geometryMismatches.length, 1);
  assert.equal(receipt.geometryMismatches[0].geometryOrdinal, unrelated.userData.spacefaceCpuDetach.ordinal);

  const readiness = assertPackageGeometryRefillReady([requested], receipt);
  assert.equal(readiness.ready, true, 'a mismatch in another LOD does not refuse valid requested buffers');
  assert.equal(readiness.unrelatedEvidence.geometryMismatches.length, 1,
    'unrelated package mismatch evidence remains available to diagnostics');
  assert.equal(readiness.unrelatedEvidence.geometryMismatches[0].assetId, 'fixture.unrelated-lod-mismatch');
  loader.dispose();
});

test('rehydrate rejects an ordinal donor with a resized non-position attribute', async () => {
  const original = decodedFixture();
  original.geometry.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(3 * 3), 3));
  const changedDonor = decodedFixture();
  changedDonor.geometry.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(4 * 3), 3));
  let decodes = 0;
  const loader = freshLoader(async () => (++decodes === 1 ? original : changedDonor));
  await loader.load(packageMetadata('fixture.resized-donor'), { baseUrl: 'https://fixtures.test/' });
  const geometry = original.geometry;
  const color = geometry.getAttribute('color');
  const renderer = stubRenderer();

  detachPackageGeometry(geometry, renderer);
  assert.equal(color.array.length, 0, 'the non-position CPU array was released');
  const mismatchesBefore = packageDetachDiagnostics().mismatches;
  const receipt = await rehydrateDetachedGeometries([geometry], { yieldToMain: async () => {} });

  assert.equal(receipt.geometries, 0, 'a donor with incompatible attribute length is not installed');
  assert.equal(packageDetachDiagnostics().mismatches, mismatchesBefore + 1);
  assert.equal(receipt.geometryMismatches.length, 1);
  assert.equal(receipt.geometryMismatches[0].assetId, 'fixture.resized-donor');
  assert.equal(receipt.geometryMismatches[0].geometryOrdinal, 0);
  assert.equal(receipt.geometryMismatches[0].expected.bufferShapes.color.length, 9);
  assert.equal(receipt.geometryMismatches[0].actual.bufferShapes.color.length, 12);
  assert.equal(receipt.geometryMismatches[0].assetId, 'fixture.resized-donor');
  assert.equal(color.array.length, 0, 'the released BufferAttribute identity is not resized under its old GPU record');
  assert.equal(isPackageGeometryDetached(geometry), true, 'the geometry remains draw-gated for a safe retry');
  assert.throws(() => assertPackageGeometryRefillReady([geometry], receipt), (error) => {
    assert.equal(error.code, 'SF_PACKAGE_GEOMETRY_REFILL_INCOMPLETE');
    assert.equal(error.geometryRefill.geometryMismatches[0].geometryOrdinal, 0);
    assert.equal(error.geometryRefill.geometryMismatches[0].expected.bufferShapes.color.byteLength, 36);
    assert.equal(error.geometryRefill.geometryMismatches[0].actual.bufferShapes.color.byteLength, 48);
    assert.equal(error.geometryRefill.unresolved[0].contentHash,
      geometry.userData.spacefaceCpuDetach.contentHash);
    assert.equal(error.geometryRefill.unresolved[0].current.bufferShapes.color.length, 0);
    return true;
  }, 'exact-target admission must not render or admit a geometry whose CPU refill did not complete');
  loader.dispose();
});

test('exact-target geometry diagnostics name a live resized attribute even after detach clears', async () => {
  const decoded = decodedFixture();
  decoded.geometry.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(9), 3));
  const loader = freshLoader(async () => decoded);
  await loader.load(packageMetadata('fixture.live-buffer-diagnostic'), { baseUrl: 'https://fixtures.test/' });
  const color = decoded.geometry.getAttribute('color');
  color.array = new Float32Array(12);
  color.needsUpdate = true;

  assert.equal(isPackageGeometryDetached(decoded.geometry), false,
    'the captured resize is outside the CPU-detached state');
  const diagnostic = packageGeometryUploadDiagnostics([decoded.geometry]);
  assert.equal(diagnostic.total, 1);
  assert.equal(diagnostic.rows[0].manifestShapeMatches, false);
  assert.equal(diagnostic.rows[0].mark.assetId, 'fixture.live-buffer-diagnostic');
  assert.equal(diagnostic.rows[0].expected.bufferShapes.color.byteLength, 36);
  assert.equal(diagnostic.rows[0].current.bufferShapes.color.byteLength, 48);
  assert.equal(diagnostic.rows[0].currentAttributes.color.version, color.version);
  loader.dispose();
});

test('rehydrate rejects a same-count ordinal donor with a different index type', async () => {
  const original = decodedFixture();
  const changedDonor = decodedFixture();
  changedDonor.geometry.setIndex(new THREE.Uint32BufferAttribute(new Uint32Array([0, 1, 2]), 1));
  let decodes = 0;
  const loader = freshLoader(async () => (++decodes === 1 ? original : changedDonor));
  await loader.load(packageMetadata('fixture.index-type-drift'), { baseUrl: 'https://fixtures.test/' });
  const geometry = original.geometry;

  detachPackageGeometry(geometry, stubRenderer());
  const receipt = await rehydrateDetachedGeometries([geometry], { yieldToMain: async () => {} });

  assert.equal(receipt.geometries, 0, 'same index count does not make a differently typed donor compatible');
  assert.equal(receipt.geometryMismatches.length, 1);
  assert.equal(receipt.geometryMismatches[0].assetId, 'fixture.index-type-drift');
  assert.equal(receipt.geometryMismatches[0].geometryOrdinal, 0);
  assert.equal(receipt.geometryMismatches[0].expected.indexShape.arrayType, 'Uint16Array');
  assert.equal(receipt.geometryMismatches[0].actual.indexShape.arrayType, 'Uint32Array');
  assert.equal(isPackageGeometryDetached(geometry), true, 'an incompatible source remains draw-gated');
  loader.dispose();
});

test('Mesh.raycast still intersects detached marked geometry (position+index kept)', async () => {
  const decoded = decodedFixture();
  const loader = freshLoader(async () => decoded);
  const loaded = await loader.load(packageMetadata(), { baseUrl: 'https://fixtures.test/' });
  detachPackageGeometry(decoded.geometry, stubRenderer());
  assert.equal(isPackageGeometryDetached(decoded.geometry), true);

  const mesh = loaded.createInstance().root.children.find((node) => node.isMesh);
  const raycaster = new THREE.Raycaster(new THREE.Vector3(0.25, 0.25, 1), new THREE.Vector3(0, 0, -1));
  const hits = [];
  mesh.raycast(raycaster, hits);
  assert.ok(hits.length > 0, 'raycast computes intersections on kept position/index');
  loader.dispose();
});

test('vendored-three contract: empty same-ctor arrays and shared-buffer version semantics hold', () => {
  const ib = new THREE.InterleavedBuffer(new Float32Array(24), 8);
  const a = new THREE.InterleavedBufferAttribute(ib, 3, 0);
  const b = new THREE.InterleavedBufferAttribute(ib, 2, 6);
  assert.equal(a.data, b.data, 'sibling interleaved attrs share the version-bearing buffer');
  const v = ib.version;
  a.needsUpdate = true;
  assert.equal(ib.version, v + 1, 'attr needsUpdate bumps the shared buffer version');
  ib.array = new ib.array.constructor(0);
  assert.equal(ib.array.byteLength, 0);
  assert.equal(ib.array.constructor, Float32Array);
  assert.equal(typeof ib.array.BYTES_PER_ELEMENT, 'number', 'itemSize reads stay intact');
});

for (const retire of [false, true]) test(`opening resource refill honors texture-phase ${retire ? 'retirement' : 'replacement and context renewal'}`, async t => {
  resetPackageDetachManifestsForTests();
  t.after(() => resetPackageDetachManifestsForTests());
  const freshTexture = () => {
    const texture = new THREE.CompressedTexture(
      [{ data: new Uint8Array(64), width: 4, height: 4 }], 4, 4, THREE.RGBAFormat,
    );
    texture.name = 'opening-refill';
    texture.needsUpdate = true;
    return texture;
  };
  const texture = freshTexture();
  const geometry = new THREE.BoxGeometry();
  const material = new THREE.MeshStandardMaterial({ map: texture });
  const first = new THREE.Mesh(new THREE.BoxGeometry(), material);
  const root = new THREE.Group();
  root.add(first);
  const renderer = stubRenderer();
  const receipts = [];
  let active = true;
  const manifest = (resource, hash, decode) => createPackageDetachManifest({
    assetId: `fixture.opening-refill-${hash}`, contentHash: hash.repeat(64),
    renderUrl: 'https://fixtures.test/render.glb', resources: [resource],
  }, {
    redecode: async () => {
      const donor = new THREE.Group();
      donor.resource = decode();
      return { scene: donor };
    },
    collectResources: scene => [scene.resource],
  });
  manifest(geometry, 'a', () => {
    receipts.push('geometry');
    assert.equal(texture.mipmaps.length, 1);
    return new THREE.BoxGeometry();
  });
  manifest(texture, 'b', () => {
    receipts.push('texture');
    root.add(new THREE.Mesh(geometry, material));
    dropGeometryGpuResidencyLedger(renderer);
    if (retire) active = false;
    return freshTexture();
  });
  assert.equal(detachPackageTexture(texture), true);
  assert.equal(detachPackageGeometry(geometry, renderer), true);
  assert.equal(detachedGeometryUploadPending(geometry, renderer), false);
  const result = await admitOpeningUnitsAcrossSlices({
    units: { programSubjects: [root] }, renderer,
    isActive: () => active,
    beginReadinessBatch: () => ({ drain: () => ({ programs: 0 }), close() {} }),
    compileOne: async () => ({}),
    touchOne: () => {
      receipts.push('touch');
      assert.equal(detachedGeometryUploadPending(geometry, renderer), false);
      assert.ok(geometry.getAttribute('normal').array.byteLength > 0);
      return { skipped: false };
    },
  });
  assert.deepEqual(receipts, retire ? ['texture'] : ['texture', 'geometry', 'touch']);
  assert.equal(result.incomplete, retire);
});

test('source pins: every remaining F2 gate/detach/ledger call site exists verbatim', () => {
  const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
  const preview = read('src/ui/shipPreviewMount.js');
  // The preview owns no context (FX-7-MOUNT), so it no longer clears the stamps itself: the game's
  // own loss handler does, for the one context everything draws in.
  assert.doesNotMatch(preview, /dropGeometryGpuResidencyLedger\(renderer\);/,
    'the mount must not clear the shared renderer\'s residency ledger');
});

test('presented draw skips a detached upload and refills before the next one', async () => {
  const decoded = decodedFixture();
  const compressed = new THREE.CompressedTexture(
    [{ data: new Uint8Array(64), width: 4, height: 4 }],
    4, 4, THREE.RGBAFormat,
  );
  compressed.name = 'HullKtx2';
  decoded.material.map = compressed;
  let decodes = 0;
  const loader = freshLoader(async () => {
    decodes += 1;
    if (decodes === 1) return decoded;
    const fresh = decodedFixture();
    const freshMap = new THREE.CompressedTexture(
      [{ data: new Uint8Array(64), width: 4, height: 4 }],
      4, 4, THREE.RGBAFormat,
    );
    freshMap.name = 'HullKtx2';
    fresh.material.map = freshMap;
    return fresh;
  });
  await loader.load(packageMetadata('fixture.presented-draw'), { baseUrl: 'https://fixtures.test/' });
  const geometry = decoded.geometry;
  const material = decoded.material;
  let draws = 0;
  const renderer = {
    properties: new Map(),
    info: { programs: [] },
    renderBufferDirect() { draws += 1; },
  };
  renderer.properties.set(compressed, { __version: compressed.version });
  createUnreadyDrawableGuard(renderer);
  detachPackageGeometry(geometry, renderer);
  assert.equal(detachPackageTexture(compressed), true);
  assert.equal(geometry.getAttribute('normal').array.byteLength, 0);
  assert.equal(compressed.mipmaps.length, 0);
  assert.equal(detachedPresentedDrawBlocked(renderer, geometry, material), false,
    'a resident upload whose version still matches keeps drawing');
  renderer.renderBufferDirect(null, null, geometry, material, null, null);
  assert.equal(draws, 1);

  compressed.needsUpdate = true;
  renderer.renderBufferDirect(null, null, geometry, material, null, null);
  assert.equal(draws, 1, 'a changed texture version refuses the draw before it can upload empty mips');
  const staleRefill = presentedDetachRehydrateInFlight();
  assert.ok(staleRefill, 'the refused draw queues a refill for its actual geometry and material');
  await staleRefill;
  assert.ok(compressed.mipmaps.length > 0);

  // Re-establish a matching upload stamp and release both payloads to test the orientation path.
  renderer.properties.set(compressed, { __version: compressed.version });
  assert.equal(detachPackageGeometry(geometry, renderer), true);
  assert.equal(detachPackageTexture(compressed), true);
  noteOrientationDetachedHold(renderer);
  assert.equal(detachedPresentedDrawBlocked(renderer, geometry, material), true);
  renderer.renderBufferDirect(null, null, geometry, material, null, null);
  assert.equal(draws, 1, 'aspect-flip hold skips the draw that would upload the empty mirror');
  const flight = presentedDetachRehydrateInFlight();
  assert.ok(flight, 'the skipped draw shares one refill');
  await flight;
  assert.equal(isPackageGeometryDetached(geometry), false);
  assert.equal(isPackageTextureDetached(compressed), false);
  assert.ok(geometry.getAttribute('normal').array.byteLength > 0, 'normal bytes restored');
  assert.ok(compressed.mipmaps.length > 0, 'compressed mip chain restored');
  assert.equal(detachedPresentedDrawBlocked(renderer, geometry, material), false);
  renderer.renderBufferDirect(null, null, geometry, material, null, null);
  assert.equal(draws, 2, 'the following frame draws the restored payload');
  loader.dispose();
});

test('a stale detached geometry is excluded from the active camera until refill completes', async () => {
  const decoded = decodedFixture();
  let decodes = 0;
  const loader = freshLoader(async () => ++decodes === 1 ? decoded : decodedFixture());
  await loader.load(packageMetadata('fixture.stale-before-projection'), { baseUrl: 'https://fixtures.test/' });
  const geometry = decoded.geometry;
  const hull = decoded.scene.children[0];
  const camera = new THREE.PerspectiveCamera();
  const readyProgram = { isReady() { return true; }, program: { id: 1 } };
  const renderer = {
    properties: { get() { return { currentProgram: readyProgram }; } },
    info: { programs: [readyProgram] },
    getContext() { return null; },
  };
  const guard = createUnreadyDrawableGuard(renderer, { disarmOnSettle: true });
  assert.equal(detachPackageGeometry(geometry, renderer), true);
  guard.hide(decoded.scene); guard.restore();
  assert.equal(hull.visible, true, 'valid GPU copy remains visible');
  assert.equal(dropGeometryGpuResidencyLedger(renderer), 1, 'context loss invalidates its GPU record');
  assert.equal(detachedGeometryUploadPending(geometry, renderer), true);
  guard.hide(decoded.scene);
  assert.equal(hull.visible, true, 'the guard preserves authored visibility state');
  assert.equal(hull.layers.test(camera.layers), false,
    'the stale released attribute is excluded from the active camera before projectObject');
  guard.restore();
  const refill = presentedDetachRehydrateInFlight();
  assert.ok(refill, 'pre-projection guard requests the existing refill owner');
  await refill;
  assert.equal(isPackageGeometryDetached(geometry), false);
  guard.hide(decoded.scene); guard.restore();
  assert.equal(hull.visible, true, 'refilled geometry remains available');
  loader.dispose();
});

test('orientation hold excludes a detached mesh from the active camera after readiness settles', async () => {
  const decoded = decodedFixture();
  let decodes = 0;
  const loader = freshLoader(async () => {
    decodes += 1;
    return decodes === 1 ? decoded : decodedFixture();
  });
  await loader.load(packageMetadata('fixture.orientation-hide'), { baseUrl: 'https://fixtures.test/' });
  const geometry = decoded.geometry;
  const hull = decoded.scene.children[0];
  const camera = new THREE.PerspectiveCamera();
  const prop = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  prop.name = 'LooseProp';
  decoded.scene.add(prop);
  const readyProgram = { isReady() { return true; }, program: { id: 1 } };
  const renderer = {
    properties: { get() { return { currentProgram: readyProgram }; } },
    info: { programs: [readyProgram] },
    getContext() { return null; },
  };
  const guard = createUnreadyDrawableGuard(renderer);
  assert.equal(detachPackageGeometry(geometry, renderer), true);
  assert.equal(geometry.getAttribute('normal').array.byteLength, 0);

  guard.hide(decoded.scene);
  guard.restore();
  assert.equal(hull.visible, true, 'a ready program does not hide the ship');
  guard.hide(decoded.scene);
  guard.restore();
  assert.equal(hull.visible, true, 'steady-state detached draws keep the live GPU copy');
  assert.equal(hull.layers.test(camera.layers), true, 'steady-state copy remains drawable to the camera');

  noteOrientationDetachedHold(renderer);
  guard.hide(decoded.scene);
  assert.equal(hull.layers.test(camera.layers), false,
    'the first aspect flip excludes the ship from the active camera before projectObject uploads');
  assert.equal(hull.visible, true, 'the draw guard leaves the authored visibility state intact');
  assert.equal(prop.visible, true, 'an ordinary mesh stays on screen through the hold');
  assert.equal(prop.layers.test(camera.layers), true, 'the unrelated ordinary mesh remains drawable');
  guard.restore();
  assert.equal(hull.layers.test(camera.layers), true, 'the layer exclusion lasts one pass');

  const flight = presentedDetachRehydrateInFlight();
  assert.ok(flight, 'the hold starts one refill');
  await flight;
  assert.equal(isPackageGeometryDetached(geometry), false);
  assert.ok(geometry.getAttribute('normal').array.byteLength > 0, 'normal bytes restored');
  guard.hide(decoded.scene);
  guard.restore();
  assert.equal(hull.visible, true, 'the refill drops the hold and the ship draws again');
  prop.geometry.dispose();
  loader.dispose();
});

test('orientation hold journals and restores every detached mesh beyond the ordinary cap', async () => {
  const decoded = decodedFixture();
  const loader = freshLoader(async () => decoded);
  await loader.load(packageMetadata('fixture.orientation-cap'), { baseUrl: 'https://fixtures.test/' });
  const geometry = decoded.geometry;
  const camera = new THREE.PerspectiveCamera();
  const meshes = [decoded.scene.children[0]];
  for (let i = 1; i < 513; i++) {
    const mesh = new THREE.Mesh(geometry, decoded.material);
    mesh.name = `DetachedMesh${i}`;
    decoded.scene.add(mesh);
    meshes.push(mesh);
  }
  const readyProgram = { isReady() { return true; }, program: { id: 1 } };
  const renderer = {
    properties: { get() { return { currentProgram: readyProgram }; } },
    info: { programs: [readyProgram] },
    getContext() { return null; },
  };
  const guard = createUnreadyDrawableGuard(renderer);
  assert.equal(detachPackageGeometry(geometry, renderer), true);
  noteOrientationDetachedHold(renderer);

  guard.hide(decoded.scene);
  assert.equal(meshes.length, 513);
  assert.equal(meshes.filter((mesh) => mesh.layers.test(camera.layers)).length, 0,
    'the orientation hold excludes every detached mesh from the active camera, including the 513th');
  assert.equal(meshes.filter((mesh) => mesh.visible).length, 513,
    'the pass-local guard preserves authored visibility state');
  guard.restore();
  assert.equal(meshes.filter((mesh) => mesh.layers.test(camera.layers)).length, 513,
    'restoration restores drawability for every journaled detached mesh');

  loader.dispose();
});

test('exact-target touch skips a detached mesh while the orientation hold is set', async () => {
  const decoded = decodedFixture();
  let decodes = 0;
  const loader = freshLoader(async () => {
    decodes += 1;
    return decodes === 1 ? decoded : decodedFixture();
  });
  await loader.load(packageMetadata('fixture.orientation-touch'), { baseUrl: 'https://fixtures.test/' });
  const geometry = decoded.geometry;
  const hull = decoded.scene.children[0];
  const prop = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  decoded.scene.add(prop);
  const scene = new THREE.Scene();
  scene.add(decoded.scene);
  assert.equal(detachPackageGeometry(geometry, {}), true);
  const seen = [];
  const renderer = {
    autoClear: true,
    setRenderTarget() {},
    getRenderTarget() { return null; },
    render() {
      seen.push({ hull: hull.visible, prop: prop.visible });
    },
  };
  const camera = new THREE.PerspectiveCamera();
  noteOrientationDetachedHold(renderer);
  touchSubjectOnExactTarget(renderer, null, hull, camera, scene);
  assert.deepEqual(seen, [{ hull: false, prop: false }],
    'the touch hides the released hull and leaves the rest of the scene undrawn');
  const flight = presentedDetachRehydrateInFlight();
  assert.ok(flight);
  await flight;
  assert.equal(hull.visible, true, 'the touch restores the hull after the draw');
  prop.geometry.dispose();
  loader.dispose();
});

test('exact-target touch does not draw a released mesh before the phone turns', async () => {
  const decoded = decodedFixture();
  const loader = freshLoader(async () => decoded);
  await loader.load(packageMetadata('fixture.touch-detached'), { baseUrl: 'https://fixtures.test/' });
  const hull = decoded.scene.children[0];
  const scene = new THREE.Scene();
  scene.add(decoded.scene);
  assert.equal(detachPackageGeometry(decoded.geometry, {}), true);
  const seen = [];
  const renderer = {
    autoClear: true,
    setRenderTarget() {},
    getRenderTarget() { return null; },
    render() { seen.push(hull.visible); },
  };
  touchSubjectOnExactTarget(renderer, null, hull, new THREE.PerspectiveCamera(), scene);
  assert.deepEqual(seen, [false], 'a released hull is hidden for the admission draw');
  assert.equal(hull.visible, true, 'the hull is visible again for the presented frame');
  assert.equal(presentedDetachRehydrateInFlight(), null, 'a steady released hull does not decode the fleet');
  loader.dispose();
});

test('an emptied shared atlas borrows the sibling mip chain before upload', () => {
  resetImageSourceDedupeForTests();
  const owner = new THREE.CompressedTexture([{ data: new Uint8Array(16), width: 4, height: 4 }], 4, 4);
  owner.name = 'forge_panel_albedo';
  claimSharedImageTexture('fixture-panel-albedo', owner);
  const sibling = sharedImageTextureFor('fixture-panel-albedo');
  assert.ok(sibling);
  assert.ok(sibling.mipmaps.length > 0);
  owner.mipmaps = [];
  assert.equal(restoreSharedCompressedMips(owner), true);
  assert.ok(owner.mipmaps.length > 0);
  assert.equal(owner.mipmaps[0].width, 4);
  sibling.dispose();
  owner.dispose();
});
