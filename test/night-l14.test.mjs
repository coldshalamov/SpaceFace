// L14 (LOAD-26) round 2: per-loader in-flight transcode collapse with a borrower-abort
// publication guard at the claim stage. Production has one process-shared KTX2Loader
// (assetLoader's shared owner), so the per-loader map collapses exactly the concurrent
// window prod can reach; cross-loader in-flight sharing bought nothing prod-reachable
// (settled differing-device decodes already merge at the dedupe claim). An aborted
// embedded borrower settles when the shared decode settles — package borrowers still
// settle promptly at the package admission (decodeAdmission.wait) above this layer.
// Locks below: (ii) one/all/bank borrower outcomes, (iii) serial replacement behind an
// abandoned decode, (vi) distinct content keys, and the package-loader leg. Round 3
// adds the (ii-x) aborted-borrower + genuine-failure classification cells (silent
// null for the aborted joiner/producer, genuine record for live borrowers). The
// cross-loader/device, fail-retry, and disposal re-locks were removed in round 2.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import * as THREE from 'three';
import { EmbeddedKtx2TexturePlugin } from '../src/render/embeddedKtx2Textures.js';
import { createRenderPackageLoader } from '../src/render/renderPackageLoader.js';
import {
  RENDER_PACKAGE_SCHEMA,
  renderPackageContentIdentity,
  stableJsonStringify,
} from '../src/contracts/renderPackage.js';
import { imageSourceDedupeStats, resetImageSourceDedupeForTests, verifiedImageSourceKey } from '../src/render/imageSourceDedupe.js';
import { sharedImageTextureFor } from '../src/render/textureBank.js';

const tick = (ms = 10) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(predicate, label) {
  for (let i = 0; i < 500; i++) {
    if (predicate()) return;
    await tick(10);
  }
  assert.fail(`timed out waiting for ${label}`);
}

// Resolves {settled:true,v} / {settled:true,error} once the promise settles, or a
// pending symbol if it has not settled within ms. Embedded-layer borrower aborts
// settle only when the shared transcode settles, so the (ii)/(iii) locks assert the
// borrower is still pending after its abort, before the deferred parse is released.
async function promptlySettled(promise, ms = 1000) {
  const pending = Symbol('pending');
  return Promise.race([
    promise.then(
      (v) => ({ settled: true, v }),
      (error) => ({ settled: true, error }),
    ),
    tick(ms).then(() => pending),
  ]);
}

// Captures console.error (the dedupError sink in decodeEmbeddedSource's genuine-
// failure catch) so the (ii-x) cells can assert the aborted borrower logged
// nothing while a live borrower still logged its genuine failure exactly once.
function captureConsoleErrors() {
  const logs = [];
  const original = console.error;
  console.error = (...args) => { logs.push(args); };
  return { logs, restore: () => { console.error = original; } };
}

function fakeTexture() {
  const texture = new THREE.CompressedTexture(
    [{ data: new Uint8Array(16), width: 4, height: 4 }], 4, 4);
  let disposals = 0;
  texture.addEventListener('dispose', () => { disposals++; });
  return { texture, disposals: () => disposals };
}

// Deferred transcode control: every parse is captured so the test decides when it
// settles and can count exactly how many real transcodes are launched.
function deferredLoader(workerConfig) {
  const calls = [];
  return {
    calls,
    loader: {
      workerConfig,
      parse(_bytes, onLoad, onError) {
        calls.push({ onLoad, onError });
      },
    },
  };
}

function makeVerified(label) {
  const bytes = new Uint8Array(16).fill(7);
  const sha256 = createHash('sha256').update(label).digest('hex');
  const uri = `../_shared/images/${sha256}.ktx2`;
  const verified = new Map([[uri, bytes]]);
  const key = verifiedImageSourceKey(sha256, bytes.length, 'image/ktx2');
  verified.sourceKeys = new Map([[uri, key]]);
  return { uri, bytes, verified, key };
}

// Clone-transform slots bypass the canonical bank, so the only coalescing under test
// is the in-flight transcode collapse itself.
function parserFor(fixture, loader, { signal = null, cloneTransform = true } = {}) {
  return {
    json: {
      images: [{ uri: fixture.uri, mimeType: 'image/ktx2' }],
      textures: [{ sampler: 0, extensions: { KHR_texture_basisu: { source: 0 } } }],
      samplers: [{}],
      materials: cloneTransform
        ? [{ pbrMetallicRoughness: { baseColorTexture: { index: 0, texCoord: 1 } } }]
        : [],
    },
    options: { ktx2Loader: loader },
    sourceCache: {},
    textureCache: {},
    associations: new Map(),
    verifiedExternalKtx2Resources: fixture.verified,
    verifiedExternalKtx2SourceKeys: fixture.verified.sourceKeys,
    spacefaceDecodeSignal: signal,
    getDependency: () => Promise.resolve(new ArrayBuffer(0)),
  };
}

test('(ii) aborting one embedded borrower settles only that borrower; the other completes the shared decode', async () => {
  resetImageSourceDedupeForTests();
  const fixture = makeVerified('night-l14-ii-one');
  const { calls, loader } = deferredLoader({ astcSupported: true });
  const ctrlA = new AbortController();
  const pluginA = new EmbeddedKtx2TexturePlugin(
    parserFor(fixture, loader, { signal: ctrlA.signal }));
  const pluginB = new EmbeddedKtx2TexturePlugin(parserFor(fixture, loader));
  const pA = pluginA.loadTexture(0);
  const pB = pluginB.loadTexture(0);
  await waitFor(() => calls.length === 1, 'shared transcode to start');
  await tick(30);
  assert.equal(calls.length, 1, 'both borrowers wait on the one transcode');
  ctrlA.abort();
  const stillPending = await promptlySettled(pA, 80);
  assert.notEqual(stillPending && stillPending.settled, true,
    'aborted embedded borrower does not settle until the shared transcode settles');
  calls[0].onLoad(fakeTexture().texture);
  assert.equal(await pA, null, 'aborted borrower receives no texture once the decode settles');
  assert.equal(pluginA.textureFailures.length, 0, 'intentional abort is not recorded as a texture failure');
  const tB = await pB;
  assert.ok(tB, 'surviving borrower completes the shared decode');
  assert.equal(calls.length, 1, 'still exactly one real decode');
  tB.dispose();
});

test('(ii) aborting every embedded borrower publishes nothing and disposes the late decode', async () => {
  resetImageSourceDedupeForTests();
  const fixture = makeVerified('night-l14-ii-all');
  const { calls, loader } = deferredLoader({ astcSupported: true });
  const ctrlA = new AbortController();
  const ctrlB = new AbortController();
  const pluginA = new EmbeddedKtx2TexturePlugin(
    parserFor(fixture, loader, { signal: ctrlA.signal }));
  const pluginB = new EmbeddedKtx2TexturePlugin(
    parserFor(fixture, loader, { signal: ctrlB.signal }));
  const pA = pluginA.loadTexture(0);
  const pB = pluginB.loadTexture(0);
  await waitFor(() => calls.length === 1, 'shared transcode to start');
  await tick(30);
  ctrlA.abort();
  ctrlB.abort();
  const [stillA, stillB] = await Promise.all([promptlySettled(pA, 80), promptlySettled(pB, 80)]);
  assert.notEqual(stillA && stillA.settled, true, 'first aborted borrower waits for the shared transcode');
  assert.notEqual(stillB && stillB.settled, true, 'second aborted borrower waits for the shared transcode');
  assert.equal(sharedImageTextureFor(fixture.key), null, 'no shared publication for an ownerless decode');
  assert.equal(imageSourceDedupeStats().entries, 0, 'dedupe holds no ownerless entry');
  const late = fakeTexture();
  calls[0].onLoad(late.texture);
  assert.equal(await pA, null, 'first aborted borrower settles null when the decode settles');
  assert.equal(await pB, null, 'second aborted borrower settles null when the decode settles');
  assert.equal(late.disposals(), 1, 'late decode result is disposed at settle, never claimed');
  assert.equal(sharedImageTextureFor(fixture.key), null, 'late settle still publishes nothing');
  assert.equal(imageSourceDedupeStats().entries, 0);
});

test('(ii) a bank-path borrower abort leaves the surviving compatible borrower to complete the decode', async () => {
  resetImageSourceDedupeForTests();
  const fixture = makeVerified('night-l14-ii-bank');
  const { calls, loader } = deferredLoader({ astcSupported: true });
  const ctrlA = new AbortController();
  const pluginA = new EmbeddedKtx2TexturePlugin(
    parserFor(fixture, loader, { signal: ctrlA.signal, cloneTransform: false }));
  const pluginB = new EmbeddedKtx2TexturePlugin(
    parserFor(fixture, loader, { cloneTransform: false }));
  const pA = pluginA.loadTexture(0);
  const pB = pluginB.loadTexture(0);
  await waitFor(() => calls.length === 1, 'shared transcode to start');
  await tick(30);
  ctrlA.abort();
  const stillPending = await promptlySettled(pA, 80);
  assert.notEqual(stillPending && stillPending.settled, true,
    'aborted bank borrower waits for the shared transcode at this layer');
  calls[0].onLoad(fakeTexture().texture);
  assert.equal(await pA, null, 'aborted bank borrower settles null when the decode settles');
  assert.equal(pluginA.textureFailures.length, 0);
  const tB = await pB;
  assert.ok(tB, 'surviving compatible borrower completes and registers the canonical texture');
  assert.equal(calls.length, 1, 'one real decode served both bank borrowers');
  tB.dispose();
});

test('(ii-x) aborted joiner + leader genuine failure settles silent null; live leader records the failure', async () => {
  resetImageSourceDedupeForTests();
  const fixture = makeVerified('night-l14-ii-x-joiner');
  const { calls, loader } = deferredLoader({ astcSupported: true });
  const ctrlJoiner = new AbortController();
  const pluginLeader = new EmbeddedKtx2TexturePlugin(parserFor(fixture, loader));
  const pluginJoiner = new EmbeddedKtx2TexturePlugin(
    parserFor(fixture, loader, { signal: ctrlJoiner.signal }));
  const pLeader = pluginLeader.loadTexture(0);
  const pJoiner = pluginJoiner.loadTexture(0);
  await waitFor(() => calls.length === 1, 'shared transcode to start');
  await tick(30);
  assert.equal(calls.length, 1, 'leader and joiner share the one transcode');
  ctrlJoiner.abort();
  const stillPending = await promptlySettled(pJoiner, 80);
  assert.notEqual(stillPending && stillPending.settled, true,
    'aborted joiner does not settle until the shared transcode settles');
  const captured = captureConsoleErrors();
  try {
    calls[0].onError(new Error('genuine leader transcode boom'));
    assert.equal(await pJoiner, null, 'aborted joiner settles null on leader genuine failure');
    assert.equal(await pLeader, null, 'live leader settles null on its genuine failure');
  } finally {
    captured.restore();
  }
  assert.equal(pluginJoiner.textureFailures.length, 0,
    'aborted joiner records no texture failure for the leader boom');
  assert.equal(pluginLeader.textureFailures.length, 1,
    'live leader still records its genuine failure');
  assert.match(pluginLeader.textureFailures[0].message, /genuine leader transcode boom/);
  assert.equal(captured.logs.length, 1,
    'only the live leader logs the genuine failure; the aborted joiner logs nothing');
  assert.equal(calls.length, 1, 'aborted joiner never takes over with a second transcode');
});

test('(ii-x) aborted producer + genuine failure settles silent null with no failure record or log', async () => {
  resetImageSourceDedupeForTests();
  const fixture = makeVerified('night-l14-ii-x-producer');
  const { calls, loader } = deferredLoader({ astcSupported: true });
  const ctrlProducer = new AbortController();
  const pluginProducer = new EmbeddedKtx2TexturePlugin(
    parserFor(fixture, loader, { signal: ctrlProducer.signal }));
  const pProducer = pluginProducer.loadTexture(0);
  await waitFor(() => calls.length === 1, 'shared transcode to start');
  ctrlProducer.abort();
  const stillPending = await promptlySettled(pProducer, 80);
  assert.notEqual(stillPending && stillPending.settled, true,
    'aborted producer does not settle until the shared transcode settles');
  const captured = captureConsoleErrors();
  try {
    calls[0].onError(new Error('genuine producer transcode boom'));
    assert.equal(await pProducer, null, 'aborted producer settles null on its genuine failure');
  } finally {
    captured.restore();
  }
  assert.equal(pluginProducer.textureFailures.length, 0,
    'aborted producer records no texture failure for the shared boom');
  assert.equal(captured.logs.length, 0, 'aborted producer logs no genuine-failure error');
  assert.equal(calls.length, 1, 'aborted producer starts no second transcode');
});

test('(ii-x) live producer genuine failure still records and logs (control)', async () => {
  resetImageSourceDedupeForTests();
  const fixture = makeVerified('night-l14-ii-x-live-producer');
  const { calls, loader } = deferredLoader({ astcSupported: true });
  const pluginProducer = new EmbeddedKtx2TexturePlugin(parserFor(fixture, loader));
  const pProducer = pluginProducer.loadTexture(0);
  await waitFor(() => calls.length === 1, 'shared transcode to start');
  const captured = captureConsoleErrors();
  try {
    calls[0].onError(new Error('genuine live producer boom'));
    assert.equal(await pProducer, null, 'live producer settles null on its genuine failure');
  } finally {
    captured.restore();
  }
  assert.equal(pluginProducer.textureFailures.length, 1,
    'live producer still records its genuine failure');
  assert.match(pluginProducer.textureFailures[0].message, /genuine live producer boom/);
  assert.equal(captured.logs.length, 1, 'live producer still logs its genuine failure once');
  assert.equal(calls.length, 1, 'live producer makes exactly its one owned attempt');
});

test('(iii) a replacement borrower serializes behind the abandoned in-flight decode on the same loader', async () => {
  resetImageSourceDedupeForTests();
  const fixture = makeVerified('night-l14-iii');
  const { calls, loader } = deferredLoader({ astcSupported: true });
  const ctrlA = new AbortController();
  const pluginA = new EmbeddedKtx2TexturePlugin(
    parserFor(fixture, loader, { signal: ctrlA.signal }));
  const pA = pluginA.loadTexture(0);
  await waitFor(() => calls.length === 1, 'first transcode to start');
  ctrlA.abort();
  // Replacement borrower on the same loader (the only loader in prod): with no
  // supersede eviction it joins the abandoned decode instead of transcoding in
  // parallel, and the claim publishes for it as the one live borrower.
  const pluginB = new EmbeddedKtx2TexturePlugin(parserFor(fixture, loader));
  const pB = pluginB.loadTexture(0);
  await tick(50);
  assert.equal(calls.length, 1, 'replacement serializes behind the abandoned transcode');
  const fake = fakeTexture();
  calls[0].onLoad(fake.texture);
  assert.equal(await pA, null, 'abandoned borrower settles null when the decode settles');
  const tB = await pB;
  assert.ok(tB, 'replacement borrower receives the settled decode');
  assert.equal(calls.length, 1, 'still exactly one real decode');
  assert.equal(fake.disposals(), 0, 'decode published for the live replacement is not disposed');
  const shared = sharedImageTextureFor(fixture.key);
  assert.ok(shared, 'settled decode is the published shared source');
  assert.equal(shared.source, tB.source);
  shared.dispose();
  tB.dispose();
});

test('(vi) distinct content keys decode separately', async () => {
  resetImageSourceDedupeForTests();
  const fxA = makeVerified('night-l14-vi-a');
  const fxB = makeVerified('night-l14-vi-b');
  const shared = deferredLoader({ astcSupported: true });
  const pA = new EmbeddedKtx2TexturePlugin(parserFor(fxA, shared.loader)).loadTexture(0);
  const pB = new EmbeddedKtx2TexturePlugin(parserFor(fxB, shared.loader)).loadTexture(0);
  await waitFor(() => shared.calls.length === 2, 'one transcode per content key');
  shared.calls[0].onLoad(fakeTexture().texture);
  shared.calls[1].onLoad(fakeTexture().texture);
  const [tA, tB] = await Promise.all([pA, pB]);
  assert.ok(tA && tB);
  assert.notEqual(tA.source, tB.source, 'distinct bytes never share a source');
  tA.dispose();
  tB.dispose();
});

// Package-loader leg: a joiner whose own consumer has departed must resolve null
// when the creator's abort retires the shared decode, not reject with the
// creator's abort reason (per-borrower abort at the package cache seam).
const IDENTITY = Object.freeze([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

function packageMetadata() {
  const metadata = {
    schema: RENDER_PACKAGE_SCHEMA,
    assetId: 'fixture.ship',
    kind: 'ship',
    compiler: { name: 'spaceface-render-package-compiler', version: '1.0.0' },
    contentHash: '1'.repeat(64),
    render: { uri: 'render.glb', sha256: '2'.repeat(64), bytes: 256 },
    provenance: {
      sourceGlb: { uri: 'fixture.glb', sha256: '3'.repeat(64), bytes: 512 },
      sourceManifest: null,
      semantics: { sha256: '4'.repeat(64) },
    },
    nodes: [
      {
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
      },
      {
        id: 'fixture.turret',
        nodeName: 'Turret',
        nodePath: [1],
        role: 'dynamic',
        parentId: null,
        localTransform: [...IDENTITY],
        worldTransform: [...IDENTITY],
        materialPipelineKey: 'opaque:front',
        spatialClusterId: 'body',
        mergeBoundary: 'turret',
      },
    ],
    anchors: [{
      id: 'fixture.trail.left',
      nodeName: 'FX_Trail_Left',
      nodePath: [0, 0],
      kind: 'trail',
      parentNodeId: 'fixture.body',
      localTransform: [...IDENTITY],
      worldTransform: [...IDENTITY],
    }],
    dynamicGroups: [{
      id: 'fixture.turret.group',
      nodeId: 'fixture.turret',
      kind: 'moving-part',
    }],
    geometry: [],
    materials: [],
    lods: [],
    hlods: [],
    collisions: [],
    spatialClusters: [{ id: 'body', nodeIds: ['fixture.body', 'fixture.turret'], bounds: null }],
  };
  metadata.contentHash = createHash('sha256')
    .update(stableJsonStringify(renderPackageContentIdentity(metadata)))
    .digest('hex');
  return metadata;
}

test('(ii-pkg) a departed package joiner resolves null when the creator abort retires the shared decode', async () => {
  const metadata = packageMetadata();
  let calls = 0;
  const loader = createRenderPackageLoader({
    loadGlb: () => {
      calls++;
      return new Promise(() => {});
    },
  });
  try {
    const ctrl = new AbortController();
    const creator = loader.load(metadata, { signal: ctrl.signal });
    await waitFor(() => calls === 1, 'package decode to start');
    const joiner = loader.load(metadata, { isResidencyOwnerActive: () => false });
    await tick(50);
    ctrl.abort();
    await assert.rejects(creator, (error) => error && error.name === 'AbortError');
    assert.equal(await joiner, null,
      'departed joiner resolves null instead of inheriting the creator abort reason');
    assert.equal(calls, 1, 'one shared package decode for both borrowers');
  } finally {
    loader.dispose();
  }
});
