import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';
import {EmbeddedKtx2TexturePlugin} from '../src/render/embeddedKtx2Textures.js';
import {fetchVerifiedRenderResources} from '../src/render/renderPackageLoader.js';
import {
  imageSourceDedupeStats,
  resetImageSourceDedupeForTests,
  sharedImageSourceUserCount,
} from '../src/render/imageSourceDedupe.js';
import {bankTextureRefCount, resetTextureBankForTests, textureBankStats} from '../src/render/textureBank.js';

// The released ship packages now reference one shared external KTX2 map by content hash.
// Both packages declare the same uri/sha256, so concurrent loads must resolve to one identity.
const SHARED_URI = '../_shared/images/d885628d06409dacfb6baa69d8c90cd130e5215ec40a49da91e4e60bd6e05ab3.ktx2';

async function verifiedFor(packageName) {
  const metadata = JSON.parse(readFileSync(
    new URL(`../assets/ships/release/render-packages/${packageName}/render-package.json`, import.meta.url), 'utf8'));
  const fetchImpl = async (url) => {
    const bytes = readFileSync(new URL(`../${url}`, import.meta.url));
    return { ok: true, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) };
  };
  return fetchVerifiedRenderResources(
    fetchImpl, `assets/ships/release/render-packages/${packageName}/render.glb`, metadata);
}

function parser(verified, loader, sampler, extra = {}) {
  return {
    json: {
      images: [{ uri: SHARED_URI, mimeType: 'image/ktx2' }],
      textures: [{ sampler: 0, extensions: { KHR_texture_basisu: { source: 0 } } }],
      samplers: [sampler],
      ...extra,
    },
    options: { ktx2Loader: loader },
    sourceCache: {},
    textureCache: {},
    associations: new Map(),
    verifiedExternalKtx2Resources: verified,
    verifiedExternalKtx2SourceKeys: verified.sourceKeys,
    getDependency: () => Promise.resolve(new ArrayBuffer(0)),
  };
}

function decodedTexture() {
  return new THREE.CompressedTexture([{ data: new Uint8Array(16), width: 4, height: 4 }], 4, 4);
}

// Deferred transcode control: every parse is captured so the test decides when it settles
// and can count exactly how many transcodes are ever launched.
function deferredLoader() {
  const calls = [];
  return {
    calls,
    loader: {
      parse(_bytes, onLoad, onError) {
        calls.push({ onLoad, onError });
      },
    },
  };
}

const tick = (ms = 100) => new Promise(resolve => setTimeout(resolve, ms));

async function waitForCalls(calls, expected) {
  for (let i = 0; i < 500 && calls.length < expected; i++) await tick(10);
  assert.equal(calls.length, expected, `expected ${expected} transcode(s) to have started`);
}

test('simultaneous released ship textures share a single in-flight transcode and retain independent samplers and lifetimes', async () => {
  resetImageSourceDedupeForTests();
  const verifiedA = await verifiedFor('drifter-production-v1');
  const verifiedB = await verifiedFor('wasp');
  assert.equal(verifiedA.sourceKeys.get(SHARED_URI), verifiedB.sourceKeys.get(SHARED_URI),
    'the two released ships declare the same verified shared map');
  assert.deepEqual(verifiedA.get(SHARED_URI), verifiedB.get(SHARED_URI),
    'the two released ships fetch the same shared map bytes');

  const callbacks = [];
  const loader = { parse(_bytes, onLoad) { callbacks.push(onLoad); } };
  const p1 = new EmbeddedKtx2TexturePlugin(parser(verifiedA, loader, { wrapS: 33071 })).loadTexture(0);
  const p2 = new EmbeddedKtx2TexturePlugin(parser(verifiedB, loader, { wrapS: 10497 })).loadTexture(0);
  for (let i = 0; i < 100 && callbacks.length === 0; i++) await new Promise(resolve => setTimeout(resolve, 50));
  assert.ok(callbacks.length, 'a transcode started');
  await new Promise(resolve => setTimeout(resolve, 100));
  const count = callbacks.length;
  for (const cb of callbacks) cb(decodedTexture());
  const [x, y] = await Promise.all([p1, p2]);
  assert.equal(count, 1, 'identical simultaneous images require only one transcode');
  assert.equal(imageSourceDedupeStats().digests, 0, 'verified identity is carried in, never rehashed');
  assert.notEqual(x, y);
  assert.equal(x.source, y.source);
  assert.equal(x.wrapS, THREE.ClampToEdgeWrapping);
  assert.equal(y.wrapS, THREE.RepeatWrapping);
  assert.equal(sharedImageSourceUserCount(x), 2);
  x.dispose();
  assert.equal(sharedImageSourceUserCount(y), 1);
  y.dispose();
});

test('concurrent compatible acquisitions through two loaders join one canonical bank decode', async () => {
  resetImageSourceDedupeForTests();
  const verifiedA = await verifiedFor('drifter-production-v1');
  const verifiedB = await verifiedFor('wasp');
  const callbacksA = [];
  let callsA = 0;
  let callsB = 0;
  const loaderA = { parse(_bytes, onLoad) { callsA++; callbacksA.push(onLoad); } };
  const loaderB = {
    parse(_bytes, onLoad) {
      callsB++;
      onLoad(decodedTexture());
    },
  };
  const p1 = new EmbeddedKtx2TexturePlugin(parser(verifiedA, loaderA, { wrapS: 33071 })).loadTexture(0);
  const p2 = new EmbeddedKtx2TexturePlugin(parser(verifiedB, loaderB, { wrapS: 33071 })).loadTexture(0);
  for (let i = 0; i < 100 && callbacksA.length === 0; i++) await new Promise(resolve => setTimeout(resolve, 50));
  assert.ok(callbacksA.length, 'the leader transcode started');
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.equal(callsA, 1);
  assert.equal(callsB, 0, 'the compatible follower joins the bank acquisition instead of decoding');
  callbacksA[0](decodedTexture());
  const [x, y] = await Promise.all([p1, p2]);
  assert.equal(x, y, 'both packages bind the one canonical bank texture');
  assert.equal(textureBankStats().joins, 1);
  assert.equal(bankTextureRefCount(x), 2);
  let nativeDisposed = 0;
  x.addEventListener('dispose', () => { nativeDisposed += 1; });
  x.dispose();
  assert.equal(nativeDisposed, 0, 'native dispose waits for the joined owner');
  y.dispose();
  assert.equal(nativeDisposed, 1);
});

test('a failed shared transcode lets a waiting document decode independently', async () => {
  resetImageSourceDedupeForTests();
  const verified = await verifiedFor('wasp');
  let calls = 0;
  let rejectFirst;
  const loader = {
    parse(_bytes, onLoad, onError) {
      calls++;
      if (calls === 1) rejectFirst = onError;
      else onLoad(decodedTexture());
    },
  };
  const first = new EmbeddedKtx2TexturePlugin(parser(verified, loader, {}));
  const second = new EmbeddedKtx2TexturePlugin(parser(verified, loader, {}));
  const a = first.loadTexture(0);
  const b = second.loadTexture(0);
  for (let i = 0; i < 100 && !rejectFirst; i++) await new Promise(resolve => setTimeout(resolve, 50));
  assert.ok(rejectFirst, 'a transcode started');
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.equal(calls, 1, 'both requests wait on the same transcode');
  rejectFirst(new Error('fixture transcode failure'));
  const [failed, result] = await Promise.all([a, b]);
  assert.equal(failed, null);
  assert.ok(result);
  assert.match(first.textureFailures[0].message, /fixture transcode failure/);
  assert.equal(second.textureFailures.length, 0);
  assert.equal(calls, 2, 'the waiting document gets its own bounded retry');
  const later = await new EmbeddedKtx2TexturePlugin(parser(verified, loader, {})).loadTexture(0);
  assert.ok(later);
  assert.equal(calls, 2);
  result.dispose();
  later.dispose();
});

test('one parser: same source and sampler with different colour or transform use are different views', async () => {
  resetImageSourceDedupeForTests();
  const textureDef = () => ({ sampler: 0, extensions: { KHR_texture_basisu: { source: 0 } } });
  const verified = await verifiedFor('wasp');
  let calls = 0;
  const loader = {
    parse(_bytes, onLoad) {
      calls++;
      onLoad(decodedTexture());
    },
  };
  const p = parser(verified, loader, { wrapS: 33071 }, {
    textures: [textureDef(), textureDef(), textureDef()],
    materials: [{
      pbrMetallicRoughness: { baseColorTexture: { index: 0 } },
      normalTexture: { index: 1 },
    }, {
      pbrMetallicRoughness: { baseColorTexture: { index: 2, texCoord: 1 } },
    }],
  });
  const plugin = new EmbeddedKtx2TexturePlugin(p);
  const [srgb, linear, transformed] = await Promise.all([
    plugin.loadTexture(0),
    plugin.loadTexture(1),
    plugin.loadTexture(2),
  ]);
  assert.equal(calls, 1, 'one shared transcode supplies every view of the source');
  assert.notEqual(srgb, linear, 'the colour view is never shared through the parser cache');
  assert.equal(srgb.colorSpace, THREE.SRGBColorSpace);
  assert.equal(linear.colorSpace, THREE.NoColorSpace);
  assert.notEqual(transformed, srgb, 'a clone-transform view never receives the shared handle');
  assert.equal(transformed.mipmaps.length, 1, 'the transformed view carries its own intact mips');
  assert.equal(transformed.source, srgb.source, 'views still share immutable uploaded storage');
  // A repeat request for the same texture index is a true cache hit.
  assert.equal(plugin.loadTexture(0), plugin.loadTexture(0));
  srgb.dispose();
  linear.dispose();
  transformed.dispose();
});

test('four documents on one failed leader share exactly one replacement transcode', async () => {
  resetImageSourceDedupeForTests();
  resetTextureBankForTests();
  const verified = await verifiedFor('wasp');
  const { calls, loader } = deferredLoader();
  // Distinct samplers keep these four documents on independent canonical views, so the only
  // coalescing under test is the per-loader shared decode they all wait on.
  const samplers = [
    { wrapS: 33071 },
    { wrapS: 10497 },
    { wrapS: 33648 },
    { wrapS: 10497, wrapT: 33071 },
  ];
  const docs = samplers.map(sampler => new EmbeddedKtx2TexturePlugin(parser(verified, loader, sampler)));
  const promises = docs.map(doc => doc.loadTexture(0));

  await waitForCalls(calls, 1);
  await tick();
  assert.equal(calls.length, 1, 'all four documents wait on the leader transcode');

  calls[0].onError(new Error('leader transcode failure'));
  await waitForCalls(calls, 2);
  await tick();
  assert.equal(calls.length, 2, 'exactly one waiter becomes the replacement producer');

  calls[1].onLoad(decodedTexture());
  const results = await Promise.all(promises);
  assert.equal(calls.length, 2, 'four documents, one failed leader, one replacement: two transcodes total');
  assert.equal(results[0], null, 'the leader caller sees its own failure');
  assert.match(docs[0].textureFailures[0].message, /leader transcode failure/);
  for (let i = 1; i < docs.length; i++) assert.equal(docs[i].textureFailures.length, 0);

  const views = results.slice(1);
  for (const view of views) assert.ok(view, 'every waiter receives the replacement decode');
  assert.equal(new Set(views).size, views.length, 'each document keeps its own view object');
  for (const view of views) assert.equal(view.source, views[0].source, 'views share the one decoded source');
  assert.deepEqual(
    views.map(view => view.wrapS),
    [THREE.RepeatWrapping, THREE.MirroredRepeatWrapping, THREE.RepeatWrapping],
    'each view keeps its own document sampler');
  for (const view of views) view.dispose();
});

test('four documents with every transcode failing settle one attempt each and stay retryable', async () => {
  resetImageSourceDedupeForTests();
  resetTextureBankForTests();
  const verified = await verifiedFor('wasp');
  const { calls, loader } = deferredLoader();
  const samplers = [
    { wrapS: 33071 },
    { wrapS: 10497 },
    { wrapS: 33648 },
    { wrapS: 10497, wrapT: 33071 },
  ];
  const docs = samplers.map(sampler => new EmbeddedKtx2TexturePlugin(parser(verified, loader, sampler)));
  const promises = docs.map(doc => doc.loadTexture(0));

  for (let i = 0; i < 4; i++) {
    await waitForCalls(calls, i + 1);
    await tick();
    assert.equal(calls.length, i + 1, 'only one transcode is ever in flight for the shared key');
    calls[i].onError(new Error(`transcode failure ${i + 1}`));
  }
  const results = await Promise.all(promises);
  assert.deepEqual(results, [null, null, null, null], 'every document settles with its own failure');
  assert.equal(calls.length, 4, 'at most one owned transcode per document');
  for (let i = 0; i < 4; i++) {
    assert.equal(docs[i].textureFailures.length, 1);
    assert.match(docs[i].textureFailures[0].message, new RegExp(`transcode failure ${i + 1}`));
  }

  // Total failure poisons nothing: a later independent request transcodes once and succeeds.
  let retryCalls = 0;
  const retryLoader = {
    parse(_bytes, onLoad) {
      retryCalls++;
      onLoad(decodedTexture());
    },
  };
  const later = await new EmbeddedKtx2TexturePlugin(parser(verified, retryLoader, { wrapS: 33071 })).loadTexture(0);
  assert.ok(later, 'the shared key is retryable after total failure');
  assert.equal(retryCalls, 1);
  later.dispose();
});
