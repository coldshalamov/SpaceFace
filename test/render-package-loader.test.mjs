import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createGlbPrepasser, glbDecodePeakBytes } from '../src/render/glbPrepass.js';
import { replyToGlbPrepass } from '../src/render/glbPrepassWorker.js';
import { createDecodeTaskBudget } from '../src/render/decodeTasks.js';
import { createResourceGovernor } from '../src/render/resourceGovernor.js';

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { Object3D as VendoredObject3D, spacefaceShadowCastersIn } from '../vendor/three.module.js';

import {
  RENDER_PACKAGE_SCHEMA,
  RENDER_PACKAGE_SEMANTIC_EXTRAS_KEY,
  RENDER_PACKAGE_SEMANTIC_EXTRAS_SCHEMA,
  computeRenderPackageRuntimeHash,
  renderPackageContentIdentity,
  stableJsonStringify,
} from '../src/contracts/renderPackage.js';
import { createAssetResidencyRegistry, getAssetResidency, disposeAssetResidency } from '../src/render/residencyManager.js';
import { loadAuthoredRenderPackagePilot, prepareRenderPackageBlueprint } from '../src/render/assetLoader.js';
import {
  assertRenderResourceBindings,
  createRenderPackageLoader,
  createVerifiedRenderResourceCache,
  fetchVerifiedRenderResources,
} from '../src/render/renderPackageLoader.js';
import { bindAuthoredMotion } from '../src/contracts/motionBank.js';
import { lookupAsset } from '../src/render/assetIndex.js';
import { installVisualOverrides } from '../src/render/visualOverrides.js';
import {
  detachPackageGeometry, isPackageGeometryDetached, noteOrientationDetachedHold, retainPackageGeometryCpu,
  presentedDetachRehydrateInFlight,
} from '../src/render/packageCpuDetach.js';

Object.defineProperty(THREE.Object3D.prototype, 'castShadow',
  Object.getOwnPropertyDescriptor(VendoredObject3D.prototype, 'castShadow'));

const HASH = '1'.repeat(64);

function glbJson(json) {
  const jsonBytes = Buffer.from(JSON.stringify(json));
  const padded = Buffer.concat([jsonBytes, Buffer.alloc((4 - jsonBytes.length % 4) % 4, 0x20)]);
  const bytes = Buffer.alloc(20 + padded.length);
  bytes.writeUInt32LE(0x46546c67, 0); bytes.writeUInt32LE(2, 4); bytes.writeUInt32LE(bytes.length, 8);
  bytes.writeUInt32LE(padded.length, 12); bytes.writeUInt32LE(0x4e4f534a, 16); padded.copy(bytes, 20);
  return bytes;
}

test('shared KTX2 fetch resolves package-relative URLs and fails closed on missing or stale bytes', async () => {
  const payload = Buffer.from([0xab, 0x4b, 0x54, 0x58, 4, 5, 6]);
  const sha = createHash('sha256').update(payload).digest('hex');
  const resource = { uri: `../_shared/images/${sha}.ktx2`, mimeType: 'image/ktx2', sha256: sha, bytes: payload.length };
  const metadata = { assetId: 'fixture.ship', render: { resources: [resource] } };
  const urls = [];
  const fetchGood = async (url, options) => {
    urls.push([url, options.cache]);
    return { ok: true, arrayBuffer: async () => payload.buffer.slice(payload.byteOffset, payload.byteOffset + payload.byteLength) };
  };
  const verified = await fetchVerifiedRenderResources(
    fetchGood,
    'file:///app/assets/ships/release/render-packages/fixture/render.glb',
    metadata,
  );
  assert.deepEqual([...verified.get(resource.uri)], [...payload]);
  assert.equal(urls[0][0], `file:///app/assets/ships/release/render-packages/_shared/images/${sha}.ktx2`);
  assert.equal(urls[0][1], 'force-cache');
  await fetchVerifiedRenderResources(fetchGood, 'https://assets.example/packages/fixture/render.glb', metadata);
  assert.equal(urls[1][0], `https://assets.example/packages/_shared/images/${sha}.ktx2`);
  await assert.rejects(fetchVerifiedRenderResources(async () => ({ ok: false, status: 404 }), 'https://game.test/packages/fixture/render.glb', metadata), /HTTP 404/);
  await assert.rejects(fetchVerifiedRenderResources(async () => ({
    ok: true, arrayBuffer: async () => Buffer.from('stale').buffer,
  }), 'https://game.test/packages/fixture/render.glb', metadata), /byte length mismatch/);
});

function sharedResource(payload, uri = null) {
  const sha256 = createHash('sha256').update(payload).digest('hex');
  return { uri: uri ?? `../_shared/images/${sha256}.ktx2`, mimeType: 'image/ktx2', sha256, bytes: payload.length };
}

test('distinct shared KTX2 reads overlap and a joined package hears the same streaming progress', async () => {
  const common = Uint8Array.of(1, 2, 3);
  const other = Uint8Array.of(8, 9);
  const commonResource = sharedResource(common);
  const otherResource = sharedResource(other);
  const reads = [];
  let release;
  const barrier = new Promise(resolve => { release = resolve; });
  const cache = createVerifiedRenderResourceCache();
  const fetchImpl = async url => {
    reads.push(url);
    await barrier;
    return new Response(url.endsWith(commonResource.sha256 + '.ktx2') ? common : other);
  };
  const firstProgress = [], secondProgress = [];
  const first = fetchVerifiedRenderResources(fetchImpl, 'https://assets.test/packages/a/render.glb',
    { assetId: 'a', render: { resources: [commonResource, otherResource] } }, n => firstProgress.push(n), cache);
  const second = fetchVerifiedRenderResources(fetchImpl, 'https://assets.test/packages/b/render.glb',
    { assetId: 'b', render: { resources: [commonResource] } }, n => secondProgress.push(n), cache);
  const startedBeforeRelease = reads.length;
  release();
  const [a, b] = await Promise.all([first, second]);
  assert.equal(startedBeforeRelease, 2, 'both distinct requests start before either resolves');
  assert.deepEqual(firstProgress.sort(), [2, 3]);
  assert.deepEqual(secondProgress, [3], 'the independent decoder hears progress on its joined fetch');
  assert.equal(a.get(commonResource.uri), b.get(commonResource.uri), 'joins reuse the exact verified byte view');
  const c = await fetchVerifiedRenderResources(fetchImpl, 'https://assets.test/packages/c/render.glb',
    { assetId: 'c', render: { resources: [commonResource] } }, null, cache);
  assert.equal(c.get(commonResource.uri), a.get(commonResource.uri));
  assert.equal(reads.length, 2);
  cache.dispose();
});

test('failed shared resource verification can retry and only successful bytes survive eviction rules', async () => {
  const common = Uint8Array.of(1, 2, 3);
  const other = Uint8Array.of(4, 5, 6);
  const request = sharedResource(common);
  const replacement = sharedResource(other, request.uri);
  const cache = createVerifiedRenderResourceCache({ maxEntries: 2, maxBytes: 4 });
  const modes = [];
  // The runtime check is the declared byte length (first-party bytes verify at build time), so
  // the corrupt payload must carry the wrong length to be refused here.
  let payload = Uint8Array.of(9, 9);
  let status = 200;
  const fetchImpl = async (_url, { cache: mode }) => {
    modes.push(mode);
    return new Response(payload, { status });
  };
  const fetchResource = (resource = request, origin = 'https://assets.test') => fetchVerifiedRenderResources(
    fetchImpl, origin + '/packages/a/render.glb', { assetId: 'a', render: { resources: [resource] } }, null, cache);

  const bad = await Promise.allSettled([fetchResource(), fetchResource()]);
  assert.ok(bad.every(result => result.status === 'rejected' && /byte length mismatch/.test(result.reason.message)));
  assert.deepEqual(modes, ['force-cache', 'reload'], 'joined corrupt payload gets one retry');

  status = 404;
  await assert.rejects(fetchResource(), /HTTP 404/);
  status = 200;
  payload = common;
  const good = (await fetchResource()).get(request.uri);
  assert.deepEqual(good, common, 'the next load is allowed to verify after the errors');
  assert.equal((await fetchResource()).get(request.uri), good);
  payload = other;
  assert.deepEqual((await fetchResource(replacement)).get(request.uri), other, 'same URL with a different digest is not a hit');
  payload = common;
  assert.notEqual((await fetchResource()).get(request.uri), good, 'the four-byte budget evicted the older three-byte entry');
  const beforeOtherOrigin = modes.length;
  await fetchResource(request, 'https://other.test');
  assert.equal(modes.length, beforeOtherOrigin + 1, 'equal checked bytes at another URL have a separate receipt');
  cache.dispose();
});

test('a default GLTF configuration hook cannot mutate retained shared resource bytes', async () => {
  const payload = Uint8Array.of(21, 22, 23);
  const resource = sharedResource(payload);
  const glb = glbJson({ asset: { version: '2.0' }, images: [{ uri: resource.uri, mimeType: resource.mimeType }] });
  const metadata = packageMetadata();
  metadata.render = {
    uri: 'render.glb', sha256: createHash('sha256').update(glb).digest('hex'), bytes: glb.length, resources: [resource],
  };
  metadata.contentHash = createHash('sha256').update(stableJsonStringify(renderPackageContentIdentity(metadata))).digest('hex');
  let imageReads = 0;
  const loader = createRenderPackageLoader({
    async fetchImpl(url) {
      if (url.endsWith('.ktx2')) { imageReads++; return new Response(payload); }
      return new Response(glb);
    },
    configureGltfLoader(_loader, _metadata, { resources }) {
      assert.deepEqual(resources.get(resource.uri), payload);
      resources.get(resource.uri)[0] = 0;
      resources.clear();
      throw new Error('stop after observing configured resource copies');
    },
  });
  try {
    for (let i = 0; i < 2; i++) {
      await assert.rejects(loader.load(metadata, { baseUrl: 'https://assets.test/packages/fixture/' }),
        /stop after observing configured resource copies/);
    }
    assert.equal(imageReads, 1, 'the second decode reused verified bytes despite the first hook mutating its view');
  } finally { loader.dispose(); }
});

test('render GLB external KTX2 URI set must match the hash-bound resource descriptors', () => {
  const sha = 'a'.repeat(64), uri = `../_shared/images/${sha}.ktx2`;
  const bytes = glbJson({ asset: { version: '2.0' }, images: [{ uri, mimeType: 'image/ktx2' }] });
  const resource = { uri, mimeType: 'image/ktx2', sha256: sha, bytes: 12 };
  assert.equal(assertRenderResourceBindings(bytes, { assetId: 'fixture.ship', render: { resources: [resource] } }), true);
  assert.throws(() => assertRenderResourceBindings(bytes, { assetId: 'fixture.ship', render: {} }), /undeclared external/);
  assert.throws(() => assertRenderResourceBindings(glbJson({ asset: { version: '2.0' }, images: [] }), {
    assetId: 'fixture.ship', render: { resources: [resource] },
  }), /unreferenced external/);
  assert.equal(assertRenderResourceBindings(glbJson({ asset: { version: '2.0' }, images: [{ bufferView: 0, mimeType: 'image/ktx2' }] }), {
    assetId: 'legacy.ship', render: {},
  }), true, 'legacy embedded packages remain readable');
  assert.equal(assertRenderResourceBindings(glbJson({ asset: { version: '2.0' }, images: [{ uri: 'data:image/png;base64,AA==', mimeType: 'image/png' }] }), {
    assetId: 'legacy.data-uri.ship', render: {},
  }), true, 'legacy self-contained data URIs remain readable');
  assert.throws(() => assertRenderResourceBindings(glbJson({ asset: { version: '2.0' }, images: [{ uri: 'textures/escape.png' }] }), {
    assetId: 'untyped.external.ship', render: {},
  }), /unsupported external URI/);
  assert.throws(() => assertRenderResourceBindings(glbJson({ asset: { version: '2.0' }, images: [{ uri, mimeType: 'image/png' }] }), {
    assetId: 'wrong-mime.external.ship', render: { resources: [resource] },
  }), /unsupported external URI/);
});

test('verified URL cache rejects changed metadata that reuses declared trust anchors', async () => {
  // First-party content verifies at build time, so the runtime guard is the declared content
  // hash: the cache keys on it, and a different content identity arriving under the same
  // declared hash is a collision, not a stale cache to reload around.
  let current = packageMetadata();
  const decoded = decodedFixture();
  let decodes = 0;
  const loader = createRenderPackageLoader({ fetchImpl: async () => ({ ok: true, json: async () => current }),
    loadGlb: async () => { decodes += 1; return { scene: decoded.scene }; } });
  const url = 'https://assets.example/fixture/render-package.json';
  try {
    await loader.load(url);
    current = structuredClone(current); await loader.load(url);
    assert.equal(decodes, 1, 'identical verified metadata keeps the fast reload path');
    current = structuredClone(current);
    current.nodes[0].localTransform[12] = 47;
    await assert.rejects(loader.load(url), /content hash collision/);
  } finally { loader.dispose(); }
});
test('a known content hash joins the resident package without a metadata request', async () => {
  let fetches = 0;
  const decoded = decodedFixture();
  const loader = createRenderPackageLoader({
    fetchImpl: async () => { fetches += 1; return { ok: true, json: async () => packageMetadata() }; },
    loadGlb: async () => ({ scene: decoded.scene }),
  });
  const url = 'https://assets.example/fixture/render-package.json';
  try {
    const first = await loader.load(url);
    assert.ok(first);
    assert.equal(fetches, 1);
    const second = await loader.load(url, { expectedContentHash: packageMetadata().contentHash });
    assert.equal(second, first, 'the resident trusted package is returned, not a second decode');
    assert.equal(fetches, 1, 'a content-hash hit never fetches or re-serializes metadata');
    assert.equal(loader.diagnostics().cacheEntries, 1);
  } finally { loader.dispose(); }
});

const IDENTITY = Object.freeze([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

function packageMetadata() {
  const metadata = {
    schema: RENDER_PACKAGE_SCHEMA,
    assetId: 'fixture.ship',
    kind: 'ship',
    compiler: { name: 'spaceface-render-package-compiler', version: '1.0.0' },
    contentHash: HASH,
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

function semanticLocator(rawNodeName, recordIds) {
  return {
    [RENDER_PACKAGE_SEMANTIC_EXTRAS_KEY]: {
      schema: RENDER_PACKAGE_SEMANTIC_EXTRAS_SCHEMA,
      recordIds,
      rawNodeName,
    },
  };
}

function decodedFixture(disposals = null) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([
    0, 0, 0,
    1, 0, 0,
    0, 1, 0,
  ], 3));
  geometry.setIndex([0, 1, 2]);
  const texture = new THREE.Texture();
  texture.name = 'HullBaseColor';
  const material = new THREE.MeshStandardMaterial({ map: texture });
  material.name = 'HullMaterial';
  if (disposals) {
    geometry.dispose = () => { disposals.geometry++; };
    material.dispose = () => { disposals.material++; };
    texture.dispose = () => { disposals.texture++; };
  }

  const root = new THREE.Group();
  root.name = 'FixtureScene';
  const hull = new THREE.Mesh(geometry, material);
  hull.name = 'Hull';
  hull.userData = semanticLocator('Hull', ['fixture.body']);
  const anchor = new THREE.Object3D();
  anchor.name = 'FX_Trail_Left';
  anchor.userData = semanticLocator('FX_Trail_Left', ['fixture.trail.left']);
  hull.add(anchor);
  const turret = new THREE.Mesh(geometry, material);
  turret.name = 'Turret';
  turret.userData = semanticLocator('Turret', ['fixture.turret']);
  root.add(hull, turret);

  return { scene: root, geometry, material, texture };
}

function trianglePackage({ interleaved = false, unsupported = false, quantized = false } = {}) {
  // An actual binary GLTF triangle, with the same semantic owners as packageMetadata().
  // No GPU or texture decoder is stubbed; this exercises the production decoder's CPU path.
  const bin = Buffer.alloc(80);
  [0, 0, 0, 1, 0, 0, 0, 1, 0].forEach((value, i) => bin.writeFloatLE(value, i * 4));
  [0, 0, 1, 0, 0, 1, 0, 0, 1].forEach((value, i) => bin.writeFloatLE(value, 36 + i * 4));
  [0, 1, 2].forEach((value, i) => bin.writeUInt16LE(value, 72 + i * 2));
  const json = {
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0, 1] }],
    nodes: [
      { name: 'Hull', mesh: 0, children: [2], extras: semanticLocator('Hull', ['fixture.body']) },
      { name: 'Turret', mesh: 0, extras: semanticLocator('Turret', ['fixture.turret']) },
      { name: 'FX_Trail_Left', extras: semanticLocator('FX_Trail_Left', ['fixture.trail.left']) },
    ],
    materials: [{ name: 'HullMaterial' }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1 }, indices: 2, material: 0 }] }],
    buffers: [{ byteLength: bin.length }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: 36 },
      { buffer: 0, byteOffset: 36, byteLength: 36 },
      { buffer: 0, byteOffset: 72, byteLength: 6 },
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] },
      { bufferView: 1, componentType: 5126, count: 3, type: 'VEC3' },
      { bufferView: 2, componentType: 5123, count: 3, type: 'SCALAR' },
    ],
  };
  if (interleaved) {
    const planar = Buffer.from(bin);
    for (let i = 0; i < 3; i++) {
      planar.copy(bin, 24 * i, 12 * i, 12 * i + 12);
      planar.copy(bin, 24 * i + 12, 36 + 12 * i, 48 + 12 * i);
    }
    json.bufferViews = [
      { buffer: 0, byteLength: 72, byteStride: 24 },
      { buffer: 0, byteOffset: 72, byteLength: 8 },
    ];
    Object.assign(json.accessors[1], { bufferView: 0, byteOffset: 12 });
    Object.assign(json.accessors[2], { bufferView: 1, byteOffset: 2 });
    bin.copy(bin, 74, 72, 78);
  }
  if (quantized) {
    json.extensionsUsed = ['KHR_mesh_quantization'];
    Object.assign(json.bufferViews[0], { byteStride: 8, byteLength: 24 });
    Object.assign(json.accessors[0], { componentType: 5122, normalized: true,
      min: [-32768, -57, 0], max: [32767, 101, 0] });
    [-32768, 101, 0, 0, 32767, 91, 0, 0, -1, -57, 0, 0].forEach((v, i) => bin.writeInt16LE(v, i * 2));
  }
  if (unsupported) json.meshes[0].primitives[0].mode = 1; // authored lines
  const jsonChunk = glbJson(json);
  const bytes = Buffer.concat([jsonChunk, Buffer.alloc(8), bin]);
  bytes.writeUInt32LE(bytes.length, 8);
  bytes.writeUInt32LE(bin.length, jsonChunk.length);
  bytes.writeUInt32LE(0x004e4942, jsonChunk.length + 4);
  const metadata = packageMetadata();
  metadata.render.sha256 = createHash('sha256').update(bytes).digest('hex');
  metadata.render.bytes = bytes.length;
  metadata.contentHash = createHash('sha256').update(stableJsonStringify(renderPackageContentIdentity(metadata))).digest('hex');
  return { bytes, metadata };
}

// Exercise the production worker handler and both structured-clone transfers.
// A gate between the post and reply makes cancellation deterministic.
function workerPackage(t, options = {}) {
  const { bytes, metadata } = trianglePackage(options);
  const governor = createResourceGovernor();
  const releases = [], posts = [], replies = [], parsed = [];
  const reserve = governor.reserveDecode.bind(governor);
  governor.reserveDecode = size => {
    const free = reserve(size);
    return () => { releases.push(size); free(); };
  };
  const budget = createDecodeTaskBudget(2, governor);
  const posted = Promise.withResolvers();
  class Worker {
    handlers = {};
    addEventListener(name, fn) { this.handlers[name] = fn; }
    postMessage(message, transfer) {
      const data = structuredClone(message, { transfer });
      const deliver = () => replyToGlbPrepass(data, (reply, buffers) => {
        const result = structuredClone(reply, { transfer: buffers });
        replies.push(result);
        this.handlers.message({ data: result });
      });
      posts.push({ worker: this, deliver, detached: message.glb.byteLength === 0 });
      posted.resolve();
      if (!options.manual) void deliver();
    }
    terminate() { this.terminated = true; }
  }
  const prepasser = createGlbPrepasser({ WorkerImpl: Worker, workerUrl: 'fixture', budget });
  let reads = 0;
  const loader = createRenderPackageLoader({
    prepasser,
    prepareDecoded: options.prepareDecoded,
    fetchImpl: async () => {
      reads++;
      return { ok: true, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) };
    },
    configureGltfLoader(loader) {
      loader.register(parser => {
        const original = parser.loadAccessor.bind(parser);
        parser.loadAccessor = index => { parsed.push(index); return original(index); };
        return { name: 'ObserveAccessorFallback' };
      });
      options.configure?.(governor);
    },
  });
  t.after(() => { loader.dispose(); prepasser.dispose(); });
  const peak = glbDecodePeakBytes(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  return { loader, metadata, posted: posted.promise, posts, replies, releases, governor, peak, parsed, budget,
    get reads() { return reads; } };
}

test('two consumers share one transfer and instances adopt the exact worker views and bindings', async t => {
  const f = workerPackage(t, { manual: true, interleaved: true });
  const controller = new AbortController();
  const first = f.loader.load(f.metadata, { signal: controller.signal });
  const second = f.loader.load('ship.json', { expectedContentHash: f.metadata.contentHash });
  await f.posted;
  assert.equal(f.posts[0].detached, true);
  controller.abort();
  await assert.rejects(first, { name: 'AbortError' });
  assert.equal(f.governor.reservedDecodeBytes, f.peak);
  assert.equal(f.posts[0].worker.terminated, undefined);
  await f.posts[0].deliver();
  const loaded = await second;
  assert.strictEqual(await f.loader.load(f.metadata), loaded);
  assert.equal(f.reads, 1);
  assert.equal(f.posts.length, 1);
  assert.deepEqual(f.parsed, [], 'no accessor reached the general decoder');
  const instance = loaded.createInstance();
  const hull = instance.nodes.get('fixture.body');
  const turret = instance.dynamicGroups.get('fixture.turret.group');
  assert.equal(hull.material.name, 'HullMaterial');
  assert.strictEqual(turret.material, hull.material);
  assert.strictEqual(turret.geometry, hull.geometry);
  assert.strictEqual(instance.anchors.get('fixture.trail.left').parent, hull);
  const { position, normal } = hull.geometry.attributes;
  const index = hull.geometry.index;
  const arrays = new Map(f.replies[0].attributes.map(a => [a.index, a.array]));
  assert.strictEqual(arrays.get(0), arrays.get(1), 'worker preserves the interleaved alias');
  assert.strictEqual(position.array, f.replies[0].attributes.find(a => a.index === 0).keptPosition,
    'the detach owner adopts the worker-packed position without a second copy');
  assert.strictEqual(normal.array, arrays.get(1));
  assert.strictEqual(index.array, arrays.get(2));
  assert.equal(normal.data.stride, 6);
  assert.equal(normal.offset, 3);
  assert.equal(position.getX(1), 1);
  assert.equal(normal.getZ(2), 1);
  assert.ok(index.array instanceof Uint16Array);
  assert.equal(index.array.byteOffset, 2);
  assert.deepEqual([...index.array], [0, 1, 2]);
  assert.deepEqual(f.releases, [f.peak]);
  instance.dispose();
  loaded.release();
  loaded.release();
  assert.equal(loaded.released, true, 'the canceled creator left no extra package lease');
});

test('packed worker bounds follow the original local accessor and yield to geometry edits', async t => {
  for (const edit of [false, true]) {
    const f = workerPackage(t, { quantized: true, prepareDecoded({ scene }) {
      const hull = scene.getObjectByName('Hull');
      const g = hull.geometry;
      hull.position.set(13, -7, 9);
      hull.scale.set(2, 5, 0.25);
      g.setAttribute('sfHullPosition', g.attributes.position);
      if (edit) {
        g.attributes.position.setX(0, 0.5);
        g.attributes.position.needsUpdate = true;
      }
    } });
    const loaded = await f.loader.load(f.metadata);
    const instance = loaded.createInstance();
    const geometry = instance.nodes.get('fixture.body').geometry;
    const cooked = f.replies[0].attributes.find(a => a.index === 0);
    assert.equal(cooked.bounds.length, 7);
    assert.equal(geometry.attributes.position.array === cooked.keptPosition, !edit);
    assert.strictEqual(geometry.attributes.sfHullPosition, geometry.attributes.position);
    assert.equal(geometry.boundingBox.min.x, edit ? -1 / 32767 : -1);
    const ref = geometry.clone();
    ref.computeBoundingBox();
    ref.computeBoundingSphere();
    assert.deepEqual(geometry.boundingBox, ref.boundingBox);
    assert.deepEqual(geometry.boundingSphere, ref.boundingSphere);
    instance.dispose();
    loaded.release();
  }
});

test('last cancellation in transfer retires only that generation and ignores a late reply', async t => {
  const f = workerPackage(t, { manual: true });
  const a = new AbortController(), b = new AbortController();
  const first = f.loader.load(f.metadata, { signal: a.signal });
  await f.posted;
  const second = f.loader.load(f.metadata, { signal: b.signal });
  b.abort();
  await assert.rejects(second, { name: 'AbortError' });
  assert.equal(f.releases.length, 0);
  a.abort();
  await assert.rejects(first, { name: 'AbortError' });
  assert.equal(f.posts[0].worker.terminated, true);
  assert.equal(f.budget.inFlight, 0);
  assert.equal(f.governor.reservedDecodeBytes, 0);
  assert.equal(f.loader.diagnostics().cacheEntries, 0);
  const retry = f.loader.load(f.metadata);
  await new Promise(resolve => setImmediate(resolve));
  await f.posts[0].deliver();
  assert.deepEqual(f.releases, [f.peak]);
  assert.equal(f.governor.reservedDecodeBytes, f.peak);
  await f.posts[1].deliver();
  assert.ok(await retry);
  assert.equal(f.reads, 2, 'cancellation did not cause a fallback fetch');
  assert.deepEqual(f.releases, [f.peak, f.peak]);
});

test('a fitting superseded during transfer skips construction and cannot replace its successor', async t => {
  const mounted = [];
  const f = workerPackage(t, { manual: true, prepareDecoded(_, metadata) {
    mounted.push(metadata.contentHash);
    return { url: PILOT_SOURCE_URL };
  } });
  const runtime = pilotRuntimeFixture(f.loader);
  const load = metadata => loadAuthoredRenderPackagePilot(runtime, {
    metadataUrl: metadata, hash: metadata.contentHash, assetId: metadata.assetId,
  }, PILOT_SOURCE_URL, { optional: true, slot: 'fitting', residencyOwner: {} });
  const old = load(f.metadata);
  await f.posted;
  let retired = false;
  old.then(() => { retired = true; });
  const replacement = structuredClone(f.metadata);
  replacement.render.sha256 = '9'.repeat(64);
  replacement.contentHash = createHash('sha256')
    .update(stableJsonStringify(renderPackageContentIdentity(replacement))).digest('hex');
  const current = load(replacement);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(retired, true, 'the old slot releases its wait without needing the departed worker');
  await f.posts[1].deliver();
  const record = await current;
  await f.posts[0].deliver();
  assert.equal(await old, null);
  assert.strictEqual(await load(replacement), record);
  assert.deepEqual(mounted, [replacement.contentHash]);
  assert.equal(f.loader.diagnostics().cacheEntries, 1);
  assert.equal(runtime.failures.size, 0);
  assert.deepEqual(f.releases, [f.peak, f.peak]);
});

test('failed construction returns one byte reservation and authored lines keep general accessors', async t => {
  const failure = workerPackage(t, {
    configure(governor) {
      assert.equal(governor.reservedDecodeBytes, failure.peak);
      throw new Error('configuration failed');
    },
  });
  await assert.rejects(failure.loader.load(failure.metadata), /configuration failed/);
  assert.deepEqual(failure.releases, [failure.peak]);
  assert.equal(failure.governor.reservedDecodeBytes, 0);
  const lines = workerPackage(t, { unsupported: true });
  const loaded = await lines.loader.load(lines.metadata);
  assert.ok(loaded.resources.some(r => r.isBufferGeometry));
  assert.deepEqual(lines.parsed.sort(), [0, 1, 2]);
  assert.deepEqual(lines.releases, [lines.peak]);
});

test('a creator whose owner went idle but still receives the package keeps its own lease', async t => {
  // Source tasks release a package they were handed (source-package-replaced). That
  // release must not drop a live joiner's lease on the same generation.
  const f = workerPackage(t, { manual: true });
  let creatorActive = true;
  const first = f.loader.load(f.metadata, { isResidencyOwnerActive: () => creatorActive });
  await f.posted;
  const second = f.loader.load(f.metadata);
  creatorActive = false;
  await f.posts[0].deliver();
  const a = await first, b = await second;
  assert.ok(a);
  assert.strictEqual(a, b);
  a.release();
  assert.equal(b.released, false, 'the live joiner still holds its package lease');
  b.release();
  assert.equal(b.released, true);
});

test('a live joiner arriving after an idle decode bailed gets a fresh package, not null', async t => {
  // Paced lanes (rAF) leave frames between the decoder's liveness bail and the compile tail.
  const frames = [];
  const priorRaf = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = cb => { frames.push(cb); return frames.length; };
  t.after(() => {
    if (priorRaf) globalThis.requestAnimationFrame = priorRaf;
    else delete globalThis.requestAnimationFrame;
  });
  const f = workerPackage(t, { manual: true });
  let creatorActive = true;
  const first = f.loader.load(f.metadata, { isResidencyOwnerActive: () => creatorActive });
  await f.posted;
  creatorActive = false;
  f.posts[0].sent = true;
  await f.posts[0].deliver();
  for (let i = 0; i < 5; i++) await new Promise(resolve => setImmediate(resolve));
  const second = f.loader.load(f.metadata);
  let settled = false;
  second.then(() => { settled = true; }, () => { settled = true; });
  for (let i = 0; i < 200 && !settled; i++) {
    for (const post of f.posts) if (!post.sent) { post.sent = true; await post.deliver(); }
    for (const cb of frames.splice(0)) cb(performance.now());
    await new Promise(resolve => setImmediate(resolve));
  }
  assert.equal(await first, null);
  const loaded = await second;
  assert.ok(loaded?.createInstance, 'the live joiner received a package');
  assert.equal(f.reads, 2);
  assert.equal(f.governor.reservedDecodeBytes, 0);
  loaded.release();
});

test('private orientation trace follows the real verified GLTF decoder through refill and rebind', async t => {
  const f = workerPackage(t);
  const { loader, metadata } = f;
  const priorDiagnostic = globalThis.__SF_BUFFER_RESIZE_DIAG__;
  const originalInfo = console.info;
  const rows = [];
  try {
    const loaded = await loader.load(metadata);
    const geometry = [...loaded.resources].find(resource => resource.isBufferGeometry);
    assert.ok(geometry, 'the real GLTF scene publishes geometry');
    const releaseCpu = retainPackageGeometryCpu([geometry]);
    assert.equal(detachPackageGeometry(geometry), false, 'an active CPU reader keeps its source');
    releaseCpu();
    const source = geometry.attributes.position.array;
    assert.equal(detachPackageGeometry(geometry), true);
    globalThis.__SF_BUFFER_RESIZE_DIAG__ = true;
    console.info = (label, value) => {
      if (label === '[render:package-refill]') rows.push(JSON.parse(value));
      else originalInfo(label, value);
    };
    noteOrientationDetachedHold({}, { geometries: [geometry], textures: [] });
    await presentedDetachRehydrateInFlight();
    assert.equal(isPackageGeometryDetached(geometry), false);
    assert.equal(f.reads, 2, 'the refill uses the real verified package decoder again');
    assert.strictEqual(geometry.attributes.position.array, source);
    assert.strictEqual(geometry.attributes.normal.array, f.replies[1].attributes.find(a => a.index === 1).array);
    assert.deepEqual(f.releases, [f.peak, f.peak]);
    assert.deepEqual(rows.map(row => row.stage), [
      'decode:start', 'fetch-verify-glb:start', 'fetch-verify-glb:complete',
      'prepass:start', 'prepass:complete', 'fetch-verify-images:start', 'fetch-verify-images:complete',
      'parse:queued', 'parse:start', 'parse:complete',
      'rebind:start', 'rebind:complete', // No images in this fixture, so no extra decode turn.
    ]);
    assert.ok(rows.every(row => row.assetId === metadata.assetId && Number.isFinite(row.elapsedMs)));
    assert.ok(geometry.attributes.position.array.length > 0);
    assert.equal(geometry.attributes.normal.array.length, 9, 'the detached native GLTF attribute is refilled');
  } finally {
    console.info = originalInfo;
    if (priorDiagnostic === undefined) delete globalThis.__SF_BUFFER_RESIZE_DIAG__;
    else globalThis.__SF_BUFFER_RESIZE_DIAG__ = priorDiagnostic;
    loader.dispose();
  }
});

function flightPackageMetadata() {
  const metadata = packageMetadata();
  // The flight-static route is only eligible for a package with no dynamic-group ownership. The
  // decoded fixture still contains a turret node so the generic plan has meaningful parity work;
  // for this focused static fixture it is authored as an immutable primitive instead.
  metadata.nodes = metadata.nodes.map((node) => ({ ...node, role: 'immutable' }));
  metadata.dynamicGroups = [];
  metadata.contentHash = createHash('sha256')
    .update(stableJsonStringify(renderPackageContentIdentity(metadata)))
    .digest('hex');
  return metadata;
}

function preparedFlightFixture(decoded) {
  return Object.freeze({
    url: 'render.glb',
    assetId: 'fixture.ship',
    slot: 'ship',
    primitives: Object.freeze([Object.freeze({
      key: 'render.glb#Hull',
      name: 'Hull',
      geometry: decoded.geometry,
      material: decoded.material,
      matrix: new THREE.Matrix4(),
      tags: Object.freeze({ lod: 'lod0', instance: true }),
    })]),
    markers: Object.freeze([Object.freeze({
      name: 'FX_Trail_Left',
      matrix: new THREE.Matrix4().makeTranslation(1, 2, 3),
      tags: Object.freeze({ socket: true }),
      userData: Object.freeze({ name: 'FX_Trail_Left' }),
    })]),
  });
}

function objectCount(root) {
  let count = 0;
  root.traverse(() => { count++; });
  return count;
}

test('loader decodes once per content hash and creates lightweight instances sharing immutable resources', async () => {
  const decoded = decodedFixture();
  let decodeCount = 0;
  const loader = createRenderPackageLoader({
    loadGlb: async (url, metadata) => {
      decodeCount++;
      assert.equal(url, 'https://assets.example/render/fixture/render.glb');
      assert.equal(metadata.assetId, 'fixture.ship');
      return { scene: decoded.scene };
    },
  });
  const metadata = packageMetadata();

  const firstLoad = await loader.load(metadata, { baseUrl: 'https://assets.example/render/fixture/' });
  const secondLoad = await loader.load(structuredClone(metadata), { baseUrl: 'https://assets.example/render/fixture/' });
  assert.strictEqual(firstLoad, secondLoad);
  assert.equal(decodeCount, 1);

  const first = firstLoad.createInstance();
  const second = firstLoad.createInstance();
  assert.notStrictEqual(first.root, second.root);
  assert.notStrictEqual(first.nodes.get('fixture.body'), second.nodes.get('fixture.body'));
  assert.strictEqual(first.nodes.get('fixture.body').geometry, second.nodes.get('fixture.body').geometry);
  assert.strictEqual(first.nodes.get('fixture.body').material, second.nodes.get('fixture.body').material);
  assert.strictEqual(first.nodes.get('fixture.body').material.map, second.nodes.get('fixture.body').material.map);
  assert.strictEqual(first.nodes.get('fixture.body').geometry, decoded.geometry);
  assert.strictEqual(first.nodes.get('fixture.body').material, decoded.material);
  assert.strictEqual(first.nodes.get('fixture.body').material.map, decoded.texture);

  assert.equal(first.anchors.get('fixture.trail.left').name, 'FX_Trail_Left');
  assert.strictEqual(first.dynamicGroups.get('fixture.turret.group'), first.nodes.get('fixture.turret'));
  first.dynamicGroups.get('fixture.turret.group').rotation.y = 1.25;
  assert.equal(second.dynamicGroups.get('fixture.turret.group').rotation.y, 0);

  for (const resource of [decoded.geometry, decoded.material, decoded.texture]) {
    assert.equal(resource.userData.spacefaceRenderPackageImmutable, true);
    assert.equal(resource.userData.spacefaceSharedAsset, true);
  }
});

test('disposing a loader retires every repeated package lease without disposing a live instance', async () => {
  const disposals = { geometry: 0, material: 0, texture: 0 };
  const decoded = decodedFixture(disposals);
  const residency = createAssetResidencyRegistry();
  const loader = createRenderPackageLoader({ residency, loadGlb: async () => ({ scene: decoded.scene }) });
  const first = await loader.load(packageMetadata());
  const second = await loader.load(packageMetadata());
  assert.strictEqual(first, second, 'cache hits share the same decoded package');
  const instance = first.createInstance();

  assert.equal(loader.dispose(), true);
  assert.equal(first.released, true, 'no lease survives the disposed loader');
  assert.throws(() => first.createInstance(), /must be retained/);
  assert.deepEqual(disposals, { geometry: 0, material: 0, texture: 0 },
    'the separate live instance still owns its resources');
  assert.equal(residency.canonicalDiagnostics().assets.length, 1);

  assert.equal(instance.dispose(), true);
  assert.deepEqual(disposals, { geometry: 1, material: 1, texture: 1 });
  assert.equal(residency.canonicalDiagnostics().assets.length, 0);
  assert.equal(loader.dispose(), false);
});

test('loader records encoded package bytes as CPU residency, never as decoded GPU fallback', async () => {
  const decoded = decodedFixture();
  const residency = createAssetResidencyRegistry({ maxGpuBytes: 1 });
  const loader = createRenderPackageLoader({
    residency,
    loadGlb: async (_url, _metadata, _progress, stage) => {
      stage('parse:queued');
      assert.equal(residency.oldestPendingRequest().stage, 'parse:queued');
      stage('parse:start');
      assert.equal(residency.oldestPendingRequest().stage, 'parse:start');
      return { scene: decoded.scene };
    },
  });

  await loader.load(packageMetadata());
  const snapshot = residency.canonicalDiagnostics();
  assert.equal(snapshot.cpuPackageBytes, 256);
  assert.equal(snapshot.gpuResidentBytes, 42,
    'position and index backing buffers are measured; package bytes are not spread over resources');
  assert.equal(snapshot.residentBytes, snapshot.gpuResidentBytes);
  assert.equal(snapshot.unaccountedResources, 1,
    'the fixture texture has no image allocation and is reported instead of guessed');
  const gpuReceipt = residency.enforceBudget();
  assert.equal(gpuReceipt.budgetSatisfied, true,
    'the measured GPU bytes can be reclaimed without treating the encoded package as GPU memory');
  assert.equal(gpuReceipt.evictedBytes, 42);
  assert.equal(residency.enforceBudget('cpu').budgetSatisfied, true,
    'CPU package budget is planned independently from GPU bytes');
  loader.dispose();
});

test('flight-static instances materialise one root per prepared primitive and marker while sharing resources', async () => {
  const decoded = decodedFixture();
  const prepared = preparedFlightFixture(decoded);
  const loader = createRenderPackageLoader({
    residency: createAssetResidencyRegistry(),
    loadGlb: async () => decoded,
    prepareDecoded: async () => prepared,
  });
  const loaded = await loader.load(flightPackageMetadata(), { baseUrl: 'https://fixtures.test/' });

  assert.equal(typeof loaded.createFlightInstance, 'function');
  const first = loaded.createFlightInstance();
  const second = loaded.createFlightInstance();
  assert.equal(objectCount(first.root), 1 + prepared.primitives.length + prepared.markers.length);
  assert.equal(objectCount(second.root), 1 + prepared.primitives.length + prepared.markers.length);
  assert.notStrictEqual(first.root, second.root);

  const firstObjects = [];
  first.root.traverse((object) => firstObjects.push(object));
  const firstMesh = firstObjects.find((object) => object.isMesh === true);
  const firstMarker = firstObjects.find((object) => object.name === 'FX_Trail_Left');
  assert.equal(
    firstObjects.filter((object) => object.isMesh === true).length,
    prepared.primitives.length,
    'flight instance has one Mesh per prepared primitive',
  );
  assert.equal(
    firstObjects.filter((object) => object !== first.root && object.isMesh !== true).length,
    prepared.markers.length,
    'flight instance has one Object3D per prepared marker',
  );
  assert.ok(firstMesh?.isMesh, 'prepared primitive becomes a Mesh');
  assert.ok(firstMarker?.isObject3D && !firstMarker.isMesh, 'prepared marker becomes an Object3D');

  const secondObjects = [];
  second.root.traverse((object) => secondObjects.push(object));
  const secondMesh = secondObjects.find((object) => object.isMesh === true);
  assert.ok(secondMesh?.isMesh);
  assert.notStrictEqual(firstMesh, secondMesh, 'flight instances have independent Mesh objects');
  assert.strictEqual(firstMesh.geometry, secondMesh.geometry, 'flight instances share geometry');
  assert.strictEqual(firstMesh.material, secondMesh.material, 'flight instances share material');
  const scene = new THREE.Scene();
  scene.add(first.root, second.root);
  firstMesh.castShadow = secondMesh.castShadow = true;

  // The generic route remains the full load-time plan, including the anchor and turret nodes.
  const generic = loaded.createInstance();
  assert.equal(generic.planNodes.length, loaded.planNodeCount);
  assert.equal(objectCount(generic.root), loaded.planNodeCount);
  assert.ok(objectCount(first.root) < generic.planNodes.length,
    'flight-static route is smaller than generic plan cloning');

  assert.equal(first.dispose(), true);
  assert.equal(first.dispose(), false);
  assert.deepEqual(spacefaceShadowCastersIn(scene), [secondMesh],
    'retiring one flat flight plan preserves the sharing live instance');
  second.dispose();
  assert.deepEqual(spacefaceShadowCastersIn(scene), []);
  generic.dispose();
  loader.dispose();
});

test('flight-static instances keep source shadow, depth order, layers and culling flags', async () => {
  const decoded = decodedFixture();
  const sourceMesh = decoded.scene.children.find((object) => object.name === 'Hull');
  sourceMesh.castShadow = true;
  sourceMesh.receiveShadow = true;
  sourceMesh.renderOrder = 5;
  sourceMesh.layers.set(3);
  sourceMesh.frustumCulled = false;
  const base = preparedFlightFixture(decoded);
  const prepared = Object.freeze({
    ...base,
    primitives: Object.freeze([Object.freeze({ ...base.primitives[0], planIndex: 1 })]),
    markers: Object.freeze([Object.freeze({ ...base.markers[0], planIndex: 2 })]),
  });
  const loader = createRenderPackageLoader({
    residency: createAssetResidencyRegistry(),
    loadGlb: async () => decoded,
    prepareDecoded: async () => prepared,
  });
  const loaded = await loader.load(flightPackageMetadata(), { baseUrl: 'https://fixtures.test/' });
  const flight = loaded.createFlightInstance();
  try {
    const mesh = flight.planNodes.find((node) => node.isMesh === true);
    assert.equal(mesh.castShadow, true);
    assert.equal(mesh.receiveShadow, true);
    assert.equal(mesh.renderOrder, 5);
    assert.equal(mesh.layers.mask, sourceMesh.layers.mask);
    assert.equal(mesh.frustumCulled, false);
    const marker = flight.planNodes.find((node) => node.name === 'FX_Trail_Left');
    assert.ok(marker);
    assert.equal(marker.userData.spacefaceTags.socket, true);
  } finally {
    flight.dispose();
    loader.dispose();
  }
});

test('flight-static instance creation rejects missing preparation and dynamic-group packages', async () => {
  const decoded = decodedFixture();
  const unpreparedLoader = createRenderPackageLoader({
    residency: createAssetResidencyRegistry(),
    loadGlb: async () => decoded,
  });
  const unprepared = await unpreparedLoader.load(flightPackageMetadata(), { baseUrl: 'https://fixtures.test/' });
  assert.throws(
    () => unprepared.createFlightInstance(),
    /no prepared flight records|prepared flight/i,
  );
  unpreparedLoader.dispose();

  const prepared = preparedFlightFixture(decoded);
  const dynamicLoader = createRenderPackageLoader({
    residency: createAssetResidencyRegistry(),
    loadGlb: async () => decoded,
    prepareDecoded: async () => prepared,
  });
  const dynamic = await dynamicLoader.load(packageMetadata(), { baseUrl: 'https://fixtures.test/' });
  assert.throws(
    () => dynamic.createFlightInstance(),
    /dynamic groups/i,
  );
  dynamicLoader.dispose();
});

async function loadShippedPackage(key) {
  const binding = lookupAsset(key);
  assert.ok(binding, `shipping asset index has a row for ${key}`);
  const metadata = JSON.parse(await readFile(binding.metadataUrl, 'utf8'));
  const bytes = await readFile(binding.releaseGlb);
  await MeshoptDecoder.ready;
  const parser = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  parser.register(({ json }) => ({
    name: 'flat-plan-test-materials',
    loadMaterial(index) {
      const surface = (json.materials || [])[index] || {};
      const material = new THREE.MeshStandardMaterial({
        transparent: surface.alphaMode === 'BLEND',
        alphaTest: surface.alphaMode === 'MASK' ? surface.alphaCutoff ?? 0.5 : 0,
        side: surface.doubleSided ? THREE.DoubleSide : THREE.FrontSide,
      });
      material.name = surface.name || '';
      return Promise.resolve(material);
    },
  }));
  const loader = createRenderPackageLoader({
    residency: createAssetResidencyRegistry(),
    loadGlb: () => parser.parseAsync(
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '',
    ),
    prepareDecoded: (decoded, pkg, _url, plan) => prepareRenderPackageBlueprint(binding, decoded, pkg, { plan }),
  });
  const loaded = await loader.load(metadata, {
    baseUrl: 'file:///packages/',
    expectedContentHash: binding.hash,
    expectedRuntimeHash: binding.runtimeHash || metadata.runtimeHash || null,
  });
  return { loader, loaded, binding, metadata };
}

function assertBoundsMatch(runtimeBounds, box, tolerance, label) {
  for (const [index, actual] of box.min.toArray().entries()) {
    assert.ok(Math.abs(actual - runtimeBounds.min[index]) <= tolerance,
      `${label} min[${index}] ${actual} != ${runtimeBounds.min[index]}`);
  }
  for (const [index, actual] of box.max.toArray().entries()) {
    assert.ok(Math.abs(actual - runtimeBounds.max[index]) <= tolerance,
      `${label} max[${index}] ${actual} != ${runtimeBounds.max[index]}`);
  }
}

test('flight-static flat plan keeps driven pivots, moving parts, sockets, tags and bounds for a compatible place', async () => {
  const { loader, loaded, metadata } = await loadShippedPackage('wasp-frag-bow');
  const generic = loaded.createInstance();
  const flight = loaded.createFlightInstance();
  try {
    assert.equal(flight.route, 'flight-static-v3');
    assert.equal(flight.anchors.size, metadata.anchors.length);
    assert.equal(flight.planNodes.length, 1 + loaded.prepared.primitives.length + loaded.prepared.markers.length);
    const meshes = flight.planNodes.filter((node) => node.isMesh === true);
    assert.equal(meshes.length, loaded.prepared.primitives.length,
      'the flat plan materialises every prepared primitive and omits none');
    flight.root.updateMatrixWorld(true);
    generic.root.updateMatrixWorld(true);
    for (const [index, mesh] of meshes.entries()) {
      const primitive = loaded.prepared.primitives[index];
      assert.equal(mesh.geometry, primitive.geometry);
      assert.equal(mesh.material, primitive.material);
      assert.strictEqual(mesh.userData.spacefaceTags, primitive.tags);
      const original = generic.planNodes[primitive.planIndex].matrixWorld.elements;
      assert.ok(mesh.matrixWorld.elements.every((value, i) => Math.abs(value - original[i]) < 1e-5),
        mesh.name + ' keeps its authored transform under the flat parent');
    }
    const tags = meshes.map((mesh) => mesh.userData.spacefaceTags);
    assert.ok(tags.some((entry) => entry?.motionGroup === true && entry.lod === 'lod0'), 'moving parts keep their authored tag');
    assert.ok(tags.some((entry) => entry?.canopy === true), 'the canopy keeps its authored tag');
    assert.deepEqual(new Set(tags.map((entry) => entry?.lod).filter(Boolean)),
      new Set(['lod0', 'lod1', 'lod2']), 'all selectable LOD levels survive the flat plan');

    const bank = JSON.parse(await readFile('assets/ships/motions/wasp-frag-bow.motion.json', 'utf8'));
    const pivot = flight.root.getObjectByName('MOTION_FRAG_FLAP_A');
    const panel = flight.root.getObjectByName('LOD0_MOTION_FRAG_FLAP_A_Armor_torn');
    assert.ok(pivot && panel?.isMesh, 'the pivot and welded moving mesh both exist');
    assert.equal(panel.parent, pivot, 'moving geometry stays parented to its driven pivot');
    assert.equal(flight.root.getObjectByName('MOTION_FRAG_FLAP_B')?.children.length, 3);
    const controller = bindAuthoredMotion(flight.root, bank);
    try {
      const beforePose = pivot.quaternion.clone();
      flight.root.updateMatrixWorld(true);
      const beforePanel = panel.matrixWorld.clone();
      controller.handleEvent('wreck:rupture', { pieceId: 'flat-plan-test' }, 100);
      controller.update(100.14);
      flight.root.updateMatrixWorld(true);
      assert.ok(!pivot.quaternion.equals(beforePose), 'the authored rupture clip moves the flat pivot');
      assert.ok(!panel.matrixWorld.equals(beforePanel), 'the welded flat mesh follows its pivot');
    } finally {
      controller.dispose();
    }

    for (const anchor of metadata.anchors) {
      const flatAnchor = flight.anchors.get(anchor.id);
      const genericAnchor = generic.anchors.get(anchor.id);
      assert.ok(flatAnchor && genericAnchor, `${anchor.nodeName} resolves on both routes`);
      assert.equal(flatAnchor.name, anchor.nodeName);
      assert.equal(flatAnchor.userData.spacefaceTags.socket, true);
      assert.equal(flatAnchor.userData.spacefaceTags.socketRole,
        genericAnchor.userData.spacefaceTags.socketRole);
      assert.deepEqual(flatAnchor.matrixWorld.toArray(), genericAnchor.matrixWorld.toArray(),
        `${anchor.nodeName} keeps its neutral transform`);
    }

    flight.root.updateMatrixWorld(true);
    const flatBox = new THREE.Box3().setFromObject(flight.root);
    generic.root.updateMatrixWorld(true);
    const genericBox = new THREE.Box3().setFromObject(generic.root);
    assertBoundsMatch(metadata.runtime.bounds, flatBox, 0.02, 'flat bounds');
    assertBoundsMatch(metadata.runtime.bounds, genericBox, 0.02, 'generic bounds');
  } finally {
    generic.dispose();
    flight.dispose();
    loader.dispose();
  }
});

test('flight-static flat plan keeps driven cores and reclassified wreck sockets intact', async () => {
  const aft = await loadShippedPackage('wasp-frag-aft');
  const aftFlight = aft.loaded.createFlightInstance();
  try {
    const driveCores = aftFlight.planNodes.filter((node) => node.isMesh === true
      && node.userData.spacefaceTags?.drive === 'core');
    assert.equal(driveCores.length, 3, 'one independent driven core per LOD remains on the tagged route');
    for (const core of driveCores) assert.equal(core.parent, aftFlight.root);
    assert.ok(aft.metadata.runtime.primitives.some((primitive) => primitive.tags?.drive === 'core'));
    aftFlight.root.updateMatrixWorld(true);
    assertBoundsMatch(aft.metadata.runtime.bounds,
      new THREE.Box3().setFromObject(aftFlight.root), 0.02, 'aft bounds');
  } finally {
    aftFlight.dispose();
    aft.loader.dispose();
  }

  const wreck = await loadShippedPackage('aftermath-wreck-corvette-forward');
  const wreckGeneric = wreck.loaded.createInstance();
  const wreckFlight = wreck.loaded.createFlightInstance();
  try {
    assert.equal(wreck.binding.flightStaticV3, true);
    assert.equal(wreck.metadata.anchors.length, 4);
    assert.equal(wreckFlight.planNodes.filter((node) => node.isMesh === true).length,
      wreck.loaded.prepared.primitives.length);
    for (const anchor of wreck.metadata.anchors) {
      const flat = wreckFlight.anchors.get(anchor.id);
      const generic = wreckGeneric.anchors.get(anchor.id);
      assert.ok(flat && generic, `${anchor.nodeName} survives the reclassified scene-root package`);
      assert.equal(flat.userData.spacefaceTags.socket, true);
      wreckFlight.root.updateMatrixWorld(true);
      wreckGeneric.root.updateMatrixWorld(true);
      assert.deepEqual(flat.matrixWorld.toArray(), generic.matrixWorld.toArray());
    }
    wreckFlight.root.updateMatrixWorld(true);
    assertBoundsMatch(wreck.metadata.runtime.bounds,
      new THREE.Box3().setFromObject(wreckFlight.root), 0.02, 'reclassified wreck bounds');
  } finally {
    wreckGeneric.dispose();
    wreckFlight.dispose();
    wreck.loader.dispose();
  }
});

test('ineligible dynamic place stays on the generic route with every selectable and moving part', async () => {
  const { loader, loaded, metadata } = await loadShippedPackage('dead-hulk');
  const first = loaded.createInstance();
  const second = loaded.createInstance();
  try {
    assert.ok(metadata.dynamicGroups.length > 0, 'the selected place carries moving dynamic groups');
    assert.throws(() => loaded.createFlightInstance(), /dynamic groups/i,
      'the flat flight route refuses a package with dynamic owners');
    assert.equal(first.planNodes.length, loaded.planNodeCount);
    for (const node of metadata.nodes) assert.ok(first.nodes.get(node.id), `${node.nodeName} resolves`);
    for (const anchor of metadata.anchors) assert.ok(first.anchors.get(anchor.id), `${anchor.id} resolves`);
    for (const group of metadata.dynamicGroups) {
      const moving = first.dynamicGroups.get(group.id);
      assert.ok(moving && moving.isObject3D, `${group.id} resolves to its moving owner`);
      assert.notStrictEqual(moving, second.dynamicGroups.get(group.id));
      second.dynamicGroups.get(group.id).rotation.y = 0.75;
      assert.equal(moving.rotation.y, 0, 'independent instances keep their own moving-part pose');
    }
    for (const geometry of metadata.geometry) {
      const owner = first.nodes.get(geometry.nodeId);
      assert.ok(owner, `geometry owner ${geometry.nodeId} resolves`);
      let drawn = false;
      owner.traverse((object) => { if (object.isMesh === true) drawn = true; });
      assert.equal(drawn, true, `geometry for ${geometry.nodeId} is instantiated on the ordinary route`);
    }
    first.root.updateMatrixWorld(true);
    assertBoundsMatch(metadata.runtime.bounds,
      new THREE.Box3().setFromObject(first.root), 0.05, 'dynamic place bounds');
  } finally {
    first.dispose();
    second.dispose();
    loader.dispose();
  }
});

test('declared runtime hash binding fails closed while legacy packages remain valid', async () => {
  // The runtime hash is a build-time pin now: the loader never re-derives it from the served
  // table, it binds the metadata's declared runtimeHash against the caller's index-row anchor.
  const runtimeMetadata = packageMetadata();
  runtimeMetadata.runtime = {
    schema: 'spaceface.runtime.fixture.v3',
    primitives: [{ name: 'Hull', planIndex: 1 }],
    markers: [{ name: 'FX_Trail_Left', planIndex: 2 }],
  };
  runtimeMetadata.runtimeHash = await computeRenderPackageRuntimeHash(runtimeMetadata);

  const trustedLoader = createRenderPackageLoader({
    residency: createAssetResidencyRegistry(),
    loadGlb: async () => decodedFixture(),
  });
  const trusted = await trustedLoader.load(runtimeMetadata, {
    baseUrl: 'https://fixtures.test/',
    expectedRuntimeHash: runtimeMetadata.runtimeHash,
  });
  assert.equal(trusted.assetId, 'fixture.ship');
  trustedLoader.dispose();

  const mutated = structuredClone(runtimeMetadata);
  mutated.runtime.primitives[0].name = 'TamperedHull';
  mutated.runtimeHash = await computeRenderPackageRuntimeHash(mutated);
  const expectedBindingLoader = createRenderPackageLoader({
    residency: createAssetResidencyRegistry(),
    loadGlb: async () => decodedFixture(),
  });
  await assert.rejects(
    expectedBindingLoader.load(mutated, { expectedRuntimeHash: runtimeMetadata.runtimeHash }),
    /runtime trust-anchor mismatch/i,
  );
  expectedBindingLoader.dispose();

  const unhashedLoader = createRenderPackageLoader({
    residency: createAssetResidencyRegistry(),
    loadGlb: async () => decodedFixture(),
  });
  const unhashed = structuredClone(runtimeMetadata);
  delete unhashed.runtimeHash;
  await assert.rejects(
    unhashedLoader.load(unhashed, { expectedRuntimeHash: runtimeMetadata.runtimeHash }),
    /runtime trust-anchor mismatch/i,
  );
  unhashedLoader.dispose();

  const legacyLoader = createRenderPackageLoader({
    residency: createAssetResidencyRegistry(),
    loadGlb: async () => decodedFixture(),
  });
  const legacy = await legacyLoader.load(packageMetadata(), { baseUrl: 'https://fixtures.test/' });
  assert.equal(legacy.assetId, 'fixture.ship', 'v2 packages without a runtime hash remain loadable');
  legacyLoader.dispose();
});

test('loader exposes one prepared blueprint and lets a render boundary own instance residency', async () => {
  const decoded = decodedFixture();
  const residency = createAssetResidencyRegistry();
  const prepared = Object.freeze({ route: 'prepared-blueprint' });
  let prepareCount = 0;
  const loader = createRenderPackageLoader({
    residency,
    loadGlb: async () => ({ scene: decoded.scene }),
    prepareDecoded(value, metadata, renderUrl) {
      prepareCount++;
      assert.strictEqual(value.scene, decoded.scene);
      assert.equal(metadata.assetId, 'fixture.ship');
      assert.equal(renderUrl, 'render.glb');
      return prepared;
    },
  });

  const loaded = await loader.load(packageMetadata());
  assert.equal(prepareCount, 1);
  assert.strictEqual(loaded.prepared, prepared);
  assert.match(loaded.residencyKey, /^render-package:/);

  const boundary = new THREE.Group();
  assert.equal(loaded.retain(boundary, { role: 'live-boundary' }), true);
  assert.equal(residency.canonicalDiagnostics().assets[0].refCount, 2);
  const instance = loaded.createInstance({
    residencyOwner: boundary,
    residencyRole: 'live-boundary',
  });
  assert.equal(residency.canonicalDiagnostics().assets[0].refCount, 2,
    'an already-retained external owner is shared instead of creating an untracked instance owner');
  assert.equal(instance.dispose(), true);
  assert.equal(residency.canonicalDiagnostics().assets[0].refCount, 2,
    'disposing one hierarchy cannot release the boundary-wide asset hold');
  assert.equal(residency.releaseOwner(boundary, 'fixture-boundary-removed'), 1);
  assert.equal(residency.canonicalDiagnostics().assets[0].refCount, 1);
});

test('released external owners cannot create an instance or leave a live package untracked', async () => {
  const disposals = { geometry: 0, material: 0, texture: 0 };
  const decoded = decodedFixture(disposals);
  const residency = createAssetResidencyRegistry();
  const loader = createRenderPackageLoader({
    residency,
    loadGlb: async () => ({ scene: decoded.scene }),
    prepareDecoded: async () => preparedFlightFixture(decoded),
  });
  const loaded = await loader.load(flightPackageMetadata());
  const owner = new THREE.Group();
  assert.equal(loaded.retain(owner, { role: 'live-boundary' }), true);
  assert.equal(residency.releaseOwner(owner, 'fixture-boundary-removed'), 1);
  assert.equal(residency.isOwnerReleased(owner), true);

  assert.throws(
    () => loaded.createInstance({ residencyOwner: owner }),
    /residency owner has been released/i,
  );
  assert.throws(
    () => loaded.createFlightInstance({ residencyOwner: owner }),
    /residency owner has been released/i,
  );
  assert.equal(residency.canonicalDiagnostics().assets[0].refCount, 1,
    'the rejected external owner does not mint a hidden instance hold');
  assert.deepEqual(disposals, { geometry: 0, material: 0, texture: 0 });

  assert.equal(loaded.release('fixture-package-released'), true);
  assert.deepEqual(disposals, { geometry: 1, material: 1, texture: 1 },
    'the package retires cleanly after the rejected instance attempts');
  loader.dispose();
});

test('stepped instance creation rejects an external owner released during a yield', async () => {
  const disposals = { geometry: 0, material: 0, texture: 0 };
  const decoded = decodedFixture(disposals);
  for (let i = 0; i < 510; i++) decoded.scene.add(new THREE.Object3D());
  const residency = createAssetResidencyRegistry();
  const loader = createRenderPackageLoader({
    residency,
    loadGlb: async () => ({ scene: decoded.scene }),
  });
  const loaded = await loader.load(packageMetadata());
  const owner = new THREE.Group();
  assert.equal(loaded.retain(owner, { role: 'live-boundary' }), true);

  const steps = loaded.createInstanceSteps({ residencyOwner: owner });
  const yielded = steps.next();
  assert.equal(yielded.done, false, 'the expanded fixture reaches the paced clone boundary');
  assert.equal(residency.releaseOwner(owner, 'fixture-boundary-removed'), 1);
  assert.throws(
    () => steps.next(),
    /residency owner has been released/i,
    'a released owner cannot publish the partially cloned instance after yielding',
  );
  assert.equal(residency.canonicalDiagnostics().assets[0].refCount, 1,
    'the failed stepped creation leaves only the package owner');
  assert.equal(loaded.release('fixture-package-released'), true);
  assert.deepEqual(disposals, { geometry: 1, material: 1, texture: 1 });
  loader.dispose();
});

test('live external owners still share generic and flight-static instances', async () => {
  const decoded = decodedFixture();
  const prepared = preparedFlightFixture(decoded);
  const residency = createAssetResidencyRegistry();
  const loader = createRenderPackageLoader({
    residency,
    loadGlb: async () => ({ scene: decoded.scene }),
    prepareDecoded: async () => prepared,
  });
  const loaded = await loader.load(flightPackageMetadata());
  const owner = new THREE.Group();
  assert.equal(loaded.retain(owner, { role: 'live-boundary' }), true);
  const generic = loaded.createInstance({ residencyOwner: owner });
  const flight = loaded.createFlightInstance({ residencyOwner: owner });
  assert.equal(generic.disposed, false);
  assert.equal(flight.disposed, false);
  assert.equal(residency.canonicalDiagnostics().assets[0].refCount, 2,
    'duplicate retains share the existing live external owner');
  assert.equal(generic.dispose(), true);
  assert.equal(flight.dispose(), true);
  assert.equal(residency.releaseOwner(owner, 'fixture-boundary-removed'), 1);
  loader.dispose();
});

test('loader validates metadata and declared content identity before decoding', async () => {
  let decodeCount = 0;
  const decoded = decodedFixture();
  const loader = createRenderPackageLoader({
    loadGlb: async () => {
      decodeCount++;
      return { scene: decoded.scene };
    },
  });

  const invalid = packageMetadata();
  invalid.dynamicGroups[0].nodeId = 'missing.node';
  await assert.rejects(loader.load(invalid), /render package validation failed.*reference/i);
  assert.equal(decodeCount, 0);

  const accepted = packageMetadata();
  await assert.rejects(
    loader.load(accepted, {
      baseUrl: 'https://assets.example/render/fixture/',
      expectedContentHash: '',
    }),
    /expectedContentHash must be lowercase SHA-256/i,
  );
  await assert.rejects(
    loader.load(accepted, {
      baseUrl: 'https://assets.example/render/fixture/',
      expectedContentHash: '5'.repeat(64),
    }),
    /trust-anchor mismatch/i,
  );
  assert.equal(decodeCount, 0);

  const acceptedLoad = await loader.load(accepted, {
    baseUrl: 'https://assets.example/render/fixture/',
    expectedContentHash: accepted.contentHash,
  });
  assert.equal(Object.isFrozen(acceptedLoad.metadata), true);
  assert.equal(Object.isFrozen(acceptedLoad.metadata.nodes[0]), true);
  assert.throws(() => { acceptedLoad.metadata = packageMetadata(); }, TypeError);
  assert.throws(() => { acceptedLoad.metadata.nodes[0].nodeName = 'Turret'; }, TypeError);
  const acceptedInstance = acceptedLoad.createInstance();
  assert.equal(acceptedInstance.nodes.get('fixture.body').name, 'Hull');
  acceptedInstance.dispose();

  const relocated = packageMetadata();
  relocated.render.uri = 'relocated.glb';
  relocated.provenance.sourceGlb.uri = 'sources/relocated-fixture.glb';
  assert.strictEqual(
    await loader.load(relocated, { baseUrl: 'https://cdn.example/render/fixture/' }),
    acceptedLoad,
    'relocatable provenance and transport URIs do not create another decoded generation',
  );
  const tampered = packageMetadata();
  tampered.render.sha256 = '9'.repeat(64);
  await assert.rejects(
    loader.load(tampered, { baseUrl: 'https://assets.example/render/fixture/' }),
    /content hash collision/,
  );
  assert.equal(decodeCount, 1);
});

test('loader disposes decoded resources when semantic template validation fails before registration', async () => {
  const disposals = { geometry: 0, material: 0, texture: 0 };
  const decoded = decodedFixture(disposals);
  decoded.scene.children[0].userData[RENDER_PACKAGE_SEMANTIC_EXTRAS_KEY].rawNodeName = 'WrongHull';
  const loader = createRenderPackageLoader({
    loadGlb: async () => ({ scene: decoded.scene }),
  });

  await assert.rejects(loader.load(packageMetadata()), /names WrongHull instead of Hull/i);
  assert.deepEqual(disposals, { geometry: 1, material: 1, texture: 1 });
  assert.equal(loader.diagnostics().residency.residentAssets, 0);
  assert.equal(loader.diagnostics().cacheEntries, 0);
});

test('loader rejects missing and duplicate compiler-owned semantic IDs', async () => {
  const missing = decodedFixture();
  delete missing.scene.children[0].children[0].userData[RENDER_PACKAGE_SEMANTIC_EXTRAS_KEY];
  const missingLoader = createRenderPackageLoader({
    loadGlb: async () => ({ scene: missing.scene }),
  });
  await assert.rejects(missingLoader.load(packageMetadata()), /fixture\.trail\.left is missing/i);

  const duplicate = decodedFixture();
  duplicate.scene.children[1].userData[RENDER_PACKAGE_SEMANTIC_EXTRAS_KEY].recordIds.push('fixture.body');
  const duplicateLoader = createRenderPackageLoader({
    loadGlb: async () => ({ scene: duplicate.scene }),
  });
  await assert.rejects(duplicateLoader.load(packageMetadata()), /fixture\.body is duplicated/i);
});

test('package and instance owners dispose shared resources only at the final residency release', async () => {
  const disposals = { geometry: 0, material: 0, texture: 0 };
  const decoded = decodedFixture(disposals);
  decoded.scene.traverse((object) => { if (object.isMesh) object.castShadow = true; });
  const residency = createAssetResidencyRegistry();
  const loader = createRenderPackageLoader({
    residency,
    loadGlb: async () => ({ scene: decoded.scene }),
  });
  const metadata = packageMetadata();
  const loaded = await loader.load(metadata);
  const first = loaded.createInstance();
  const second = loaded.createInstance();
  const scene = new THREE.Scene();
  scene.add(decoded.scene, first.root, second.root);
  const sourceCasters = spacefaceShadowCastersIn(decoded.scene);
  const secondCasters = spacefaceShadowCastersIn(second.root);
  assert.equal(spacefaceShadowCastersIn(scene).length, sourceCasters.length * 3);

  assert.equal(residency.canonicalDiagnostics().assets[0].refCount, 3);
  assert.equal(loaded.release('fixture-package-released'), true);
  assert.equal(residency.canonicalDiagnostics().assets[0].refCount, 2);
  assert.deepEqual(disposals, { geometry: 0, material: 0, texture: 0 });
  assert.throws(() => loaded.createInstance(), /must be retained/i);

  assert.strictEqual(await loader.load(structuredClone(metadata)), loaded);
  assert.equal(residency.canonicalDiagnostics().assets[0].refCount, 3);
  assert.equal(loaded.release('fixture-package-released-again'), true);
  assert.equal(first.dispose(), true);
  assert.equal(first.dispose(), false);
  assert.deepEqual(new Set(spacefaceShadowCastersIn(scene)), new Set([...sourceCasters, ...secondCasters]),
    'instance retirement only unregisters its own flat plan nodes');
  assert.deepEqual(disposals, { geometry: 0, material: 0, texture: 0 });
  assert.equal(second.dispose(), true);
  assert.deepEqual(spacefaceShadowCastersIn(scene), [],
    'final eviction also unregisters the retired decoded template');
  assert.deepEqual(disposals, { geometry: 1, material: 1, texture: 1 });
  assert.equal(residency.canonicalDiagnostics().residentAssets, 0);
  assert.equal(loader.diagnostics().cacheEntries, 0);
  assert.throws(() => loaded.createInstance(), /must be retained/i);
});

test('loader disposal cancels an in-flight package generation and releases decoded resources', async () => {
  const disposals = { geometry: 0, material: 0, texture: 0 };
  const decoded = decodedFixture(disposals);
  decoded.scene.traverse((object) => { if (object.isMesh) object.castShadow = true; });
  assert.equal(spacefaceShadowCastersIn(decoded.scene).length, 2);
  let resolveDecode;
  let markDecodeStarted;
  const decodeStarted = new Promise((resolve) => { markDecodeStarted = resolve; });
  const loader = createRenderPackageLoader({
    loadGlb: async () => {
      markDecodeStarted();
      return new Promise((resolve) => { resolveDecode = resolve; });
    },
  });

  const pending = loader.load(packageMetadata());
  await decodeStarted;
  assert.equal(loader.dispose('fixture-loader-disposed'), true);
  resolveDecode({ scene: decoded.scene });
  await assert.rejects(pending, { name: 'AbortError' });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(disposals, { geometry: 1, material: 1, texture: 1 });
  assert.deepEqual(spacefaceShadowCastersIn(decoded.scene), [],
    'a decode finishing after cancellation releases source Mesh shadow membership');
  assert.equal(loader.diagnostics().residency.residentAssets, 0);
  await assert.rejects(loader.load(packageMetadata()), /loader has been disposed/i);
});

test('late package progress and decode completion retain cancellation safety after admission settles', async () => {
  const disposals = { geometry: 0, material: 0, texture: 0 };
  const decoded = decodedFixture(disposals);
  let resolveDecode;
  let markDecodeStarted;
  let reportProgress;
  let ownerProgressCalls = 0;
  const decodeStarted = new Promise((resolve) => { markDecodeStarted = resolve; });
  const loader = createRenderPackageLoader({
    loadGlb: async (_url, _metadata, onProgress) => {
      reportProgress = onProgress;
      markDecodeStarted();
      return new Promise((resolve) => { resolveDecode = resolve; });
    },
  });

  const pending = loader.load(packageMetadata(), { onFetchProgress: () => { ownerProgressCalls++; } });
  await decodeStarted;
  assert.equal(loader.dispose('fixture-late-decode-cancel'), true);
  await assert.rejects(pending, { name: 'AbortError' },
    'the caller retains the original cancellation verdict');
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(typeof reportProgress, 'function');
  assert.doesNotThrow(() => reportProgress(),
    'a late decoder progress callback must remain cancellation-safe after the cache entry detaches admission');
  assert.equal(ownerProgressCalls, 0, 'late progress does not call back into a completed/canceled owner scope');

  resolveDecode({ scene: decoded.scene });
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
  assert.doesNotThrow(() => reportProgress(),
    'progress arriving after the underlying decode settles is ignored safely');
  assert.deepEqual(disposals, { geometry: 1, material: 1, texture: 1 },
    'a late decoded payload is disposed instead of being published');
  assert.equal(loader.diagnostics().cacheEntries, 0, 'the canceled generation is not cached');
  assert.equal(loader.diagnostics().residency.residentAssets, 0,
    'the late decode does not publish residency');
});

test('loader disposal during an in-flight metadata fetch cannot admit a later decode', async () => {
  const metadata = packageMetadata();
  let decodeCount = 0;
  let resolveFetch;
  let markFetchStarted;
  const fetchStarted = new Promise((resolve) => { markFetchStarted = resolve; });
  const loader = createRenderPackageLoader({
    fetchImpl: async () => {
      markFetchStarted();
      return new Promise((resolve) => { resolveFetch = resolve; });
    },
    loadGlb: async () => {
      decodeCount++;
      return decodedFixture();
    },
  });

  const pending = loader.load('https://assets.example/fixture/render-package.json');
  await fetchStarted;
  assert.equal(loader.dispose('fixture-loader-disposed-during-fetch'), true);
  resolveFetch({ ok: true, json: async () => metadata });
  await assert.rejects(pending, /loader has been disposed/i);
  assert.equal(decodeCount, 0);
  assert.equal(loader.diagnostics().cacheEntries, 0);
});

test('source fallback is explicit, diagnostic, and never changes the ordinary package route silently', async () => {
  const decoded = decodedFixture();
  let decodeCount = 0;
  let fallbackCount = 0;
  const sourceValue = Object.freeze({ source: 'fixture.glb' });
  const loader = createRenderPackageLoader({
    loadGlb: async () => {
      decodeCount++;
      return { scene: decoded.scene };
    },
    loadSourceFallback: async ({ packageError }) => {
      fallbackCount++;
      assert.match(packageError.message, /content hash collision/i);
      return sourceValue;
    },
  });
  const tampered = packageMetadata();
  tampered.nodes[0].mergeBoundary = 'forged-boundary';

  // The runtime guard is the declared content hash keyed against the resident generation, so
  // the tampered metadata collides with the honest package already resident under that hash.
  await loader.load(packageMetadata());
  assert.equal(decodeCount, 1);
  await assert.rejects(loader.load(tampered), /content hash collision/i);
  assert.equal(fallbackCount, 0, 'ordinary loading must remain fail-closed');
  const fallback = await loader.loadWithSourceFallback(tampered);
  assert.equal(fallback.route, 'source-fallback');
  assert.strictEqual(fallback.value, sourceValue);
  assert.strictEqual(fallback.source, sourceValue);
  assert.equal(fallback.renderPackage, null);
  assert.match(fallback.packageError.message, /content hash collision/i);
  assert.equal(decodeCount, 1);
  assert.equal(fallbackCount, 1);

  const packageRoute = await loader.loadWithSourceFallback(packageMetadata());
  assert.equal(packageRoute.route, 'render-package');
  assert.strictEqual(packageRoute.value, packageRoute.renderPackage);
  assert.equal(packageRoute.source, null);
  assert.equal(fallbackCount, 1);
  assert.equal(decodeCount, 1);
});

test('disposing a package load cannot start a replacement source fallback', async () => {
  let started;
  const decodeStarted = new Promise((resolve) => { started = resolve; });
  let fallbackCount = 0;
  const loader = createRenderPackageLoader({
    loadGlb: () => { started(); return new Promise(() => {}); },
    loadSourceFallback: () => { fallbackCount++; return {}; },
  });
  const pending = loader.loadWithSourceFallback(packageMetadata());
  const outcome = assert.rejects(pending, { name: 'AbortError' });
  await decodeStarted;
  loader.dispose();
  await outcome;
  assert.equal(fallbackCount, 0);
});

test('loader preserves absolute, rooted, protocol-relative, and parent-relative render URLs', async () => {
  const cases = [
    {
      baseUrl: 'packages/fixture/',
      uri: 'render.glb',
      expected: 'packages/fixture/render.glb',
    },
    {
      baseUrl: '../packages/fixture/',
      uri: 'render.glb',
      expected: '../packages/fixture/render.glb',
    },
    {
      baseUrl: 'packages/fixture/',
      uri: 'https://cdn.example/fixture/render.glb',
      expected: 'https://cdn.example/fixture/render.glb',
    },
    {
      baseUrl: 'packages/fixture/',
      uri: '//cdn.example/fixture/render.glb',
      expected: '//cdn.example/fixture/render.glb',
    },
    {
      baseUrl: 'packages/fixture/',
      uri: '/fixture/render.glb',
      expected: '/fixture/render.glb',
    },
    {
      baseUrl: 'https://assets.example/packages/fixture/',
      uri: '//cdn.example/fixture/render.glb',
      expected: 'https://cdn.example/fixture/render.glb',
    },
    {
      baseUrl: 'https://assets.example/packages/fixture/',
      uri: '/fixture/render.glb',
      expected: 'https://assets.example/fixture/render.glb',
    },
  ];

  for (const fixture of cases) {
    const decoded = decodedFixture();
    const metadata = packageMetadata();
    metadata.render.uri = fixture.uri;
    const loader = createRenderPackageLoader({
      loadGlb: async (url) => {
        assert.equal(url, fixture.expected);
        return { scene: decoded.scene };
      },
    });
    const loaded = await loader.load(metadata, { baseUrl: fixture.baseUrl });
    assert.equal(loaded.assetId, 'fixture.ship');
    loader.dispose('url-fixture-complete');
  }
});

test('loader revalidates package URLs so a stale Electron cache cannot pin Hitch', async () => {
  const decoded = decodedFixture();
  const current = packageMetadata();
  const stale = packageMetadata();
  stale.render.sha256 = '9'.repeat(64);
  stale.contentHash = createHash('sha256')
    .update(stableJsonStringify(renderPackageContentIdentity(stale)))
    .digest('hex');

  const fetches = [];
  const loader = createRenderPackageLoader({
    fetchImpl: async (url, options) => {
      fetches.push({ url, cache: options && options.cache });
      assert.equal(url, 'assets/ships/release/render-packages/kestrel/render-package.json');
      return {
        ok: true,
        json: async () => (options && options.cache === 'reload' ? current : stale),
      };
    },
    loadGlb: async () => ({ scene: decoded.scene }),
  });

  const loaded = await loader.load(
    'assets/ships/release/render-packages/kestrel/render-package.json',
    { expectedContentHash: current.contentHash },
  );
  assert.equal(loaded.metadata.contentHash, current.contentHash);
  assert.deepEqual(fetches.map((entry) => entry.cache), ['no-cache', 'reload']);
});

test('loader preserves parent traversal when metadata itself is loaded by relative URL', async () => {
  const decoded = decodedFixture();
  const metadata = packageMetadata();
  const loader = createRenderPackageLoader({
    fetchImpl: async (url) => {
      assert.equal(url, '../packages/fixture/render-package.json');
      return { ok: true, json: async () => metadata };
    },
    loadGlb: async (url) => {
      assert.equal(url, '../packages/fixture/render.glb');
      return { scene: decoded.scene };
    },
  });

  const loaded = await loader.load('../packages/fixture/render-package.json');
  assert.equal(loaded.assetId, 'fixture.ship');
});

test('loader resolves relative render URLs from the final redirected metadata response URL', async () => {
  const decoded = decodedFixture();
  const metadata = packageMetadata();
  const loader = createRenderPackageLoader({
    fetchImpl: async (url) => {
      assert.equal(url, 'https://assets.example/releases/latest/render-package.json');
      return {
        ok: true,
        url: 'https://cdn.example/packages/fixture/render-package.json',
        json: async () => metadata,
      };
    },
    loadGlb: async (url) => {
      assert.equal(url, 'https://cdn.example/packages/fixture/render.glb');
      return { scene: decoded.scene };
    },
  });

  const loaded = await loader.load('https://assets.example/releases/latest/render-package.json');
  assert.equal(loaded.assetId, 'fixture.ship');
});

test('flat-plan instances are structurally identical to a recursive SkeletonUtils clone', async () => {
  // The flat instance plan replaced `SkeletonUtils.clone()` + a semantic re-traversal. The bar for
  // that swap is not "it runs" but "the resulting graph is indistinguishable". Build one instance
  // through the loader and one through the old recursive route from the SAME template, walk both
  // depth-first, and compare every property an instance is allowed to differ in.
  const { clone: cloneObjectGraph } = await import('three/addons/utils/SkeletonUtils.js');
  const decoded = decodedFixture();
  const loader = createRenderPackageLoader({
    loadGlb: async () => decoded,
    residency: createAssetResidencyRegistry(),
  });
  const loaded = await loader.load(packageMetadata(), { baseUrl: 'https://fixtures.test/' });
  const instance = loaded.createInstance();

  const legacyRoot = cloneObjectGraph(decoded.scene);

  const walk = (object, out, parentName) => {
    out.push({
      name: object.name,
      ctor: object.constructor.name,
      parentName,
      isMesh: object.isMesh === true,
      matrix: [...object.matrix.elements],
      position: object.position.toArray(),
      quaternion: object.quaternion.toArray(),
      scale: object.scale.toArray(),
      visible: object.visible,
      castShadow: object.castShadow,
      receiveShadow: object.receiveShadow,
      frustumCulled: object.frustumCulled,
      renderOrder: object.renderOrder,
      layers: object.layers.mask,
      geometry: object.geometry || null,
      material: object.material || null,
      userData: JSON.stringify(object.userData),
    });
    for (const child of object.children) walk(child, out, object.name);
    return out;
  };

  const fromPlan = walk(instance.root, [], null);
  const fromClone = walk(legacyRoot, [], null);

  assert.equal(fromPlan.length, fromClone.length, 'same node count');
  for (let i = 0; i < fromPlan.length; i++) {
    const a = fromPlan[i];
    const b = fromClone[i];
    // The root's name and userData are deliberately rewritten by createInstance (instance name and
    // the spacefaceRenderPackage stamp), so those two fields are compared for every node but the
    // root. Everything else must match exactly, including traversal ORDER.
    assert.equal(a.ctor, b.ctor, `node ${i} constructor`);
    assert.equal(a.parentName, b.parentName, `node ${i} parent`);
    assert.equal(a.isMesh, b.isMesh, `node ${i} isMesh`);
    assert.deepEqual(a.matrix, b.matrix, `node ${i} matrix`);
    assert.deepEqual(a.position, b.position, `node ${i} position`);
    assert.deepEqual(a.quaternion, b.quaternion, `node ${i} quaternion`);
    assert.deepEqual(a.scale, b.scale, `node ${i} scale`);
    assert.equal(a.visible, b.visible, `node ${i} visible`);
    assert.equal(a.castShadow, b.castShadow, `node ${i} castShadow`);
    assert.equal(a.receiveShadow, b.receiveShadow, `node ${i} receiveShadow`);
    assert.equal(a.frustumCulled, b.frustumCulled, `node ${i} frustumCulled`);
    assert.equal(a.renderOrder, b.renderOrder, `node ${i} renderOrder`);
    assert.equal(a.layers, b.layers, `node ${i} layers`);
    if (i > 0) {
      assert.equal(a.name, b.name, `node ${i} name`);
      assert.equal(a.userData, b.userData, `node ${i} userData`);
    }
    // Immutable resources must be SHARED with the template, not copied, on both routes.
    assert.equal(a.geometry, b.geometry, `node ${i} shares geometry`);
    assert.equal(a.material, b.material, `node ${i} shares material`);
  }

  // planNodes is the same set, in the same depth-first pre-order, as walking the graph.
  assert.deepEqual(
    instance.planNodes.map((object) => object.name),
    fromPlan.map((entry) => entry.name),
    'planNodes matches depth-first pre-order',
  );

  // Semantic maps resolve to the same objects the graph walk found.
  assert.equal(instance.nodes.get('fixture.body').name, 'Hull');
  assert.equal(instance.nodes.get('fixture.turret').name, 'Turret');
  assert.equal(instance.anchors.get('fixture.trail.left').name, 'FX_Trail_Left');
  assert.equal(instance.dynamicGroups.get('fixture.turret.group'), instance.nodes.get('fixture.turret'));
  // …and they are this instance's objects, never the shared template's.
  assert.notEqual(instance.nodes.get('fixture.body'), decoded.scene.children[0]);

  instance.dispose();
  loader.dispose();
});

test('createNode hook substitutes plan objects without changing plan or semantic-map identity', async () => {
  const decoded = decodedFixture();
  const loader = createRenderPackageLoader({
    loadGlb: async () => decoded,
    residency: createAssetResidencyRegistry(),
  });
  const loaded = await loader.load(packageMetadata(), { baseUrl: 'https://fixtures.test/' });
  const calls = [];
  let bodyProxy = null;
  const instance = loaded.createInstance({
    createNode({ source, planIndex, parentIndex }) {
      calls.push({ name: source.name, planIndex, parentIndex });
      if (source.name !== 'Hull') return null;
      bodyProxy = new THREE.Object3D().copy(source, false);
      bodyProxy.geometry = source.geometry;
      bodyProxy.material = source.material;
      bodyProxy.userData.spacefaceInstanceProxy = true;
      return bodyProxy;
    },
  });

  assert.deepEqual(calls, [
    { name: 'FixtureScene', planIndex: 0, parentIndex: -1 },
    { name: 'Hull', planIndex: 1, parentIndex: 0 },
    { name: 'FX_Trail_Left', planIndex: 2, parentIndex: 1 },
    { name: 'Turret', planIndex: 3, parentIndex: 0 },
  ]);
  assert.strictEqual(instance.planNodes[1], bodyProxy);
  assert.strictEqual(instance.nodes.get('fixture.body'), bodyProxy,
    'semantic nodes map retains the exact hook-created object');
  assert.strictEqual(instance.anchors.get('fixture.trail.left').parent, bodyProxy,
    'recorded parent index attaches later plan nodes to the substitute');
  assert.strictEqual(instance.dynamicGroups.get('fixture.turret.group'), instance.planNodes[3]);
  assert.strictEqual(bodyProxy.geometry, decoded.geometry);
  assert.strictEqual(bodyProxy.material, decoded.material);
  assert.deepEqual(instance.planNodes.map((object) => object.name), [
    'FixtureScene', 'Hull', 'FX_Trail_Left', 'Turret',
  ]);

  instance.dispose();
  loader.dispose();
});

test('createNode hook rejects non-objects, template nodes, aliases, descendants, and attached objects', async () => {
  const decoded = decodedFixture();
  const loader = createRenderPackageLoader({
    loadGlb: async () => decoded,
    residency: createAssetResidencyRegistry(),
  });
  const loaded = await loader.load(packageMetadata(), { baseUrl: 'https://fixtures.test/' });

  assert.throws(
    () => loaded.createInstance({ createNode: () => ({}) }),
    /must return an Object3D or null/i,
  );
  assert.throws(
    () => loaded.createInstance({ createNode: ({ source }) => source }),
    /cannot return a template node/i,
  );
  const reused = new THREE.Object3D();
  assert.throws(
    () => loaded.createInstance({ createNode: () => reused }),
    /must return a unique Object3D/i,
  );
  const childBearing = new THREE.Object3D();
  childBearing.add(new THREE.Object3D());
  assert.throws(
    () => loaded.createInstance({ createNode: () => childBearing }),
    /must return an Object3D without children/i,
  );
  const parent = new THREE.Group();
  const attached = new THREE.Object3D();
  parent.add(attached);
  assert.throws(
    () => loaded.createInstance({ createNode: () => attached }),
    /must return an unattached Object3D/i,
  );

  assert.equal(decoded.scene.children[0].parent, decoded.scene,
    'rejected hooks never reparent the decoded template graph');
  loader.dispose();
});

test('two instances of one package are independent in transform and shared in resources', async () => {
  const decoded = decodedFixture();
  const loader = createRenderPackageLoader({
    loadGlb: async () => decoded,
    residency: createAssetResidencyRegistry(),
  });
  const loaded = await loader.load(packageMetadata(), { baseUrl: 'https://fixtures.test/' });
  const a = loaded.createInstance();
  const b = loaded.createInstance();

  assert.notEqual(a.root, b.root);
  assert.notEqual(a.nodes.get('fixture.turret'), b.nodes.get('fixture.turret'));

  a.nodes.get('fixture.turret').position.set(5, 6, 7);
  assert.deepEqual(b.nodes.get('fixture.turret').position.toArray(), [0, 0, 0],
    'moving one instance must not move another');
  assert.deepEqual(decoded.scene.children[1].position.toArray(), [0, 0, 0],
    'moving an instance must not move the template');

  assert.equal(a.nodes.get('fixture.body').geometry, b.nodes.get('fixture.body').geometry,
    'geometry stays shared across instances');
  assert.equal(a.nodes.get('fixture.body').material, b.nodes.get('fixture.body').material,
    'material stays shared across instances');

  a.dispose();
  b.dispose();
  loader.dispose();
});

test('a package containing skinned content is rejected rather than silently deep-cloned', async () => {
  // Falling back to a recursive clone for skinned content would reintroduce the exact per-instance
  // cost the flat plan removes, and would do it invisibly. Fail loudly instead.
  const decoded = decodedFixture();
  const skinned = new THREE.SkinnedMesh(decoded.geometry, decoded.material);
  skinned.name = 'SkinnedIntruder';
  decoded.scene.add(skinned);

  const loader = createRenderPackageLoader({
    loadGlb: async () => decoded,
    residency: createAssetResidencyRegistry(),
  });
  await assert.rejects(
    loader.load(packageMetadata(), { baseUrl: 'https://fixtures.test/' }),
    /is a skinned mesh; render packages must contain only rigid/,
  );
  loader.dispose();
});

test('load claims the consumer owner at commit so byte pressure cannot evict a mount in flight', async () => {
  // Regression for the save/load station-shell hang (PQ-033.02): a decoded package used to sit
  // strictly render-package-cache-owned between commit and the caller's async retain
  // continuation, so inline byte-pressure enforcement could reclaim it mid-mount and the loader
  // retried forever while the authored-readiness gate stayed closed. The consumer owner now lands
  // on the entry inside the decode commit, before the promise resolves.
  const decoded = decodedFixture();
  const residency = createAssetResidencyRegistry({ maxPackageCacheOnlyBytes: 1 });
  const loader = createRenderPackageLoader({
    residency,
    loadGlb: async () => ({ scene: decoded.scene }),
  });
  const consumer = { type: 'test-boundary-consumer' };
  const loaded = await loader.load(packageMetadata(), {
    residencyOwner: consumer,
    residencyRole: 'current-sector',
    residencySectorId: 'sector-test',
  });

  assert.equal(loaded.evicted, false,
    'a just-committed package must still be resident for its claiming consumer');
  const row = residency.diagnostics().assets.find((asset) => asset.key.startsWith('render-package:'));
  assert.ok(row, 'decoded package is registered');
  assert.ok(row.roles.includes('current-sector'),
    'the consumer role is pinned synchronously at commit, not after a later continuation');
  assert.ok(row.sectors.includes('sector-test'), 'the consumer sector id is retained');
  loader.dispose();
});

test('a runway-kicked boundary keeps its presentation owner role and cache-only fallback', async () => {
  const renderer = {};
  const residency = getAssetResidency(renderer);
  const decoded = decodedFixture();
  const loader = createRenderPackageLoader({
    residency,
    loadGlb: async () => ({ scene: decoded.scene }),
    prepareDecoded: async () => Object.freeze({ url: PILOT_SOURCE_URL }),
  });
  const runtime = pilotRuntimeFixture(loader);
  runtime.decodeCacheOwner = { type: 'authored-decode-cache' };
  const metadata = packageMetadata();
  const pilot = { metadataUrl: metadata, hash: metadata.contentHash, assetId: metadata.assetId };
  const boundary = new THREE.Group();
  try {
    const record = await loadAuthoredRenderPackagePilot(runtime, pilot, PILOT_SOURCE_URL, {
      renderer, slot: 'hull', optional: true, residencyOwner: boundary,
      residencyRole: 'combat-spawn-decode-runway', residencyOwnerRole: 'current-sector',
      sectorId: 'sector_nyx_march',
    });
    assert.ok(record, 'the runway load resolves');
    const row = residency.diagnostics().assets.find((asset) => asset.key === record.residency.key);
    assert.ok(row.roles.includes('current-sector'), 'the live boundary owns under its presentation role');
    assert.equal(row.roles.includes('combat-spawn-decode-runway'), false,
      'the transient runway role does not become live ownership');
    assert.equal(row.roles.includes('decode-cache'), false,
      'warm packages do not carry a second mixed-soft decode-cache lease');

    residency.releaseOwner(boundary, 'boundary-departed');
    const held = residency.diagnostics().assets.find((asset) => asset.key === record.residency.key);
    assert.ok(held && held.roles.includes('render-package-cache'),
      'the released warm package falls back to a cache-only lease');
    assert.deepEqual(held.roles, ['render-package-cache']);
    residency.releaseUnreferencedCacheOwners('test-warm-package-cache-cleanup', {
      minAgeMs: 0, maxCacheOnlyBytes: 0,
    });
    assert.equal(residency.has(record.residency.key), false, 'cache cleanup reclaims the released package');
  } finally {
    loader.dispose();
    disposeAssetResidency(renderer);
  }
});

test('canceling one consumer leaves a shared decode available without retaining its dead owner', async () => {
  let started;
  let finishDecode;
  const decodeStarted = new Promise((resolve) => { started = resolve; });
  const residency = createAssetResidencyRegistry();
  const loader = createRenderPackageLoader({
    residency,
    loadGlb: () => { started(); return new Promise((resolve) => { finishDecode = resolve; }); },
  });
  const controller = new AbortController();
  const first = loader.load(packageMetadata(), {
    signal: controller.signal, residencyOwner: {}, residencyRole: 'canceled-boundary',
  });
  const rejected = assert.rejects(first, { name: 'AbortError' });
  await decodeStarted;
  const second = loader.load(packageMetadata(), { residencyOwner: {}, residencyRole: 'live-boundary' });
  controller.abort();
  await rejected;
  finishDecode(decodedFixture());
  const loaded = await second;
  assert.equal(loaded.evicted, false);
  const row = residency.diagnostics().assets.find((asset) => asset.key.startsWith('render-package:'));
  assert.ok(row.roles.includes('live-boundary'));
  assert.equal(row.roles.includes('canceled-boundary'), false);
  loader.dispose();
});

test('cache hits claim the consumer owner before the shared package resolves', async () => {
  const decoded = decodedFixture();
  const residency = createAssetResidencyRegistry();
  const loader = createRenderPackageLoader({
    residency,
    loadGlb: async () => ({ scene: decoded.scene }),
  });
  const metadata = packageMetadata();
  const firstConsumer = { type: 'test-boundary-consumer-a' };
  await loader.load(metadata, { residencyOwner: firstConsumer, residencyRole: 'current-sector' });
  residency.releaseOwner(firstConsumer, 'consumer-a-departed');

  const secondConsumer = { type: 'test-boundary-consumer-b' };
  const loaded = await loader.load(structuredClone(metadata), {
    residencyOwner: secondConsumer,
    residencyRole: 'live-boundary',
  });
  assert.equal(loaded.evicted, false);
  const row = residency.diagnostics().assets.find((asset) => asset.key.startsWith('render-package:'));
  assert.ok(row.roles.includes('live-boundary'),
    'a second consumer claims the shared decode on the hit path too');
  loader.dispose();
});

const PILOT_SOURCE_URL = 'assets/ships/release/parts/fixture-hull.glb';

function pilotRuntimeFixture(loader) {
  return {
    assets: new Map(),
    failures: new Map(),
    retiring: false,
    renderPackages: loader,
  };
}

test('a hash join tracks the current owner through a launch change without refetching', async () => {
  const started = Promise.withResolvers(), finish = Promise.withResolvers();
  const metadata = packageMetadata();
  const residency = createAssetResidencyRegistry();
  const loader = createRenderPackageLoader({
    residency, fetchImpl: async () => assert.fail('a trusted resident hit has no metadata fetch'),
    loadGlb() { started.resolve(); return finish.promise; },
  });
  try {
    let alive = true;
    const first = loader.load(metadata, { isResidencyOwnerActive: () => alive });
    await started.promise;
    let claims = [{ residencyOwner: {}, residencyRole: 'old-flight', isResidencyOwnerActive: () => alive }];
    const joined = loader.load('https://assets.example/ship.json', {
      expectedContentHash: metadata.contentHash, getSharedDecodeConsumers: () => claims,
    });
    alive = false;
    claims = [{ residencyOwner: {}, residencyRole: 'next-flight' }];
    finish.resolve(decodedFixture());
    const next = await joined;
    assert.equal(await first, next);
    const row = residency.diagnostics().assets.find(asset => asset.key === next.residencyKey);
    assert.equal(row.roles.includes('old-flight'), false);
    assert.ok(row.roles.includes('next-flight'));
  } finally { loader.dispose(); }
});

test('a relaunch shares the verified hull but replaces a changed package in the same fitting slot', async () => {
  const hull = packageMetadata();
  const fitting = (sha) => {
    const entry = packageMetadata();
    entry.render.sha256 = sha.repeat(64);
    entry.contentHash = createHash('sha256').update(stableJsonStringify(renderPackageContentIdentity(entry))).digest('hex');
    return entry;
  };
  const before = fitting('8'), after = fitting('9');
  const mountUrl = 'assets/ships/release/parts/fitting.glb';
  let decodes = 0;
  const loader = createRenderPackageLoader({
    loadGlb() { decodes++; return decodedFixture(); },
    prepareDecoded: (_, metadata) => ({ url: metadata === hull ? PILOT_SOURCE_URL : mountUrl }),
  });
  const runtime = pilotRuntimeFixture(loader);
  const load = (metadata, extra = {}) => loadAuthoredRenderPackagePilot(runtime, {
    metadataUrl: metadata, hash: metadata.contentHash, assetId: metadata.assetId, ...extra,
  }, metadata === hull ? PILOT_SOURCE_URL : mountUrl, {
    optional: true, residencyOwner: {}, slot: metadata === hull ? 'hull' : 'fitting',
  });
  try {
    const first = await load(hull);
    const mount = await load(before);
    assert.equal(await load(hull), first);
    const next = await load(after);
    assert.equal(mount.renderPackage.released, true);
    assert.equal(next.renderPackage.contentHash, after.contentHash);
    assert.equal(decodes, 3);
    assert.equal(await load(after, { flightStaticV3: true, runtimeHash: '7'.repeat(64) }), null,
      'a changed runtime binding cannot inherit the outer URL cache hit');
    assert.equal(await load(hull), first);
    assert.equal(decodes, 3);
  } finally { loader.dispose(); }
});

async function settledPilotHandoffFixture() {
  let clock = 0, decodes = 0, eventHook = null;
  const renderer = {}, events = [];
  const residency = getAssetResidency(renderer, { now: () => clock, maxEvents: 512,
    onEvent(event) { events.push(event); eventHook?.(event); } });
  residency.rotateSector('sector_ceres_belt');
  const metadata = packageMetadata();
  const loader = createRenderPackageLoader({ residency,
    loadGlb() { decodes++; return { scene: decodedFixture().scene }; },
    prepareDecoded: () => Object.freeze({ url: PILOT_SOURCE_URL }),
  });
  const runtime = pilotRuntimeFixture(loader);
  runtime.defaultResidencyOwner = { type: 'authored-runtime-cache' };
  const pilot = { metadataUrl: metadata, hash: metadata.contentHash, assetId: metadata.assetId };
  const load = options => loadAuthoredRenderPackagePilot(runtime, pilot, PILOT_SOURCE_URL, {
    renderer, slot: 'hull', optional: true, sectorId: 'sector_ceres_belt',
    isResidencyOwnerActive: () => true, ...options,
  });
  const initial = new THREE.Group();
  const first = await load({ residencyOwner: initial, residencyRole: 'current-sector' });
  const key = first.residency.key;
  const bytes = residency.diagnostics().assets.find(asset => asset.key === key).bytes;
  clock = 10;
  residency.releaseOwner(initial, 'initial-boundary-departed');
  clock = 20;
  residency.registerAsset('served-soft-pressure', [{ userData: {},
    byteSize: 256 * 1024 * 1024 - Math.floor(bytes / 2), dispose() {} }]);
  const pressure = () => residency.retain('served-soft-pressure', {}, {
    role: 'runtime-cache', decodeServed: true, sectorId: 'sector_ceres_belt',
  });
  pressure();
  clock = 30;
  return { renderer, residency, runtime, loader, first, key, events, load, pressure,
    decodes: () => decodes,
    onEvent(hook) { eventHook = hook; },
    close() { eventHook = null; loader.dispose(); disposeAssetResidency(renderer); },
  };
}

function assertNoHandoffPin(f, renderPackage = f.first.renderPackage) {
  assert.equal(f.residency.diagnostics().pendingRequests, 0);
  const row = f.residency.diagnostics().assets.find(asset => asset.key === f.key);
  assert.equal(row?.roles.includes('current-sector') || false, false, 'no cancelled or departed boundary retain remains');
  // A legitimate cache residue may outlive the boundary; end those actual leases instead of
  // assuming the budget must choose this particular victim over an older pressure asset.
  f.residency.releaseOwner(f.runtime.defaultResidencyOwner, 'warm-expired');
  renderPackage.release('cache-released');
  assert.equal(f.residency.has(f.key), false, 'only the normal cache/warm leases kept the resources resident');
}

test('settled pilot handoff protects a requested live joiner before a warm cache hit can evict it', async () => {
  const f = await settledPilotHandoffFixture();
  const owner = new THREE.Group();
  try {
    const warm = f.load({ residencyRole: 'decode-runway' });
    const live = f.load({ residencyOwner: owner, residencyRole: 'current-sector' });
    assert.equal(f.residency.diagnostics().pendingRequests, 1, 'handoff is protected synchronously, before await');
    const [warmRecord, record] = await Promise.all([warm, live]);
    assert.strictEqual(record.renderPackage, f.first.renderPackage);
    assert.strictEqual(warmRecord.renderPackage, record.renderPackage);
    assert.equal(f.decodes(), 1, 'warm-first/live-join must not decode a replacement generation');
    const row = f.residency.diagnostics().assets.find(asset => asset.key === f.key);
    assert.equal(row.refCount, 3, 'one cache owner, one warm owner and the normal boundary owner');
    assert.equal(f.residency.diagnostics().pendingRequests, 0);
    f.residency.releaseOwner(owner, 'boundary-departed');
    assertNoHandoffPin(f);
  } finally { f.close(); }
});

test('settled pilot handoff leaves warm-only eviction and live-first generation reuse intact', async () => {
  for (const liveFirst of [false, true]) {
    const f = await settledPilotHandoffFixture();
    const owner = new THREE.Group();
    try {
      if (liveFirst) {
        const live = f.load({ residencyOwner: owner, residencyRole: 'current-sector' });
        const warm = f.load({ residencyRole: 'decode-runway' });
        assert.strictEqual((await live).renderPackage, f.first.renderPackage);
        await warm;
        assert.equal(f.first.renderPackage.evicted, false);
      } else {
        await f.load({ residencyRole: 'decode-runway' });
        assert.equal(f.first.renderPackage.evicted, true, 'an unneeded warm-only package remains a legitimate victim');
        assert.ok(f.events.some(e => e.type === 'asset-evicted' && e.key === f.key && e.reason === 'soft-residency-budget'));
      }
      assert.equal(f.decodes(), 1);
      assert.equal(f.residency.diagnostics().pendingRequests, 0);
    } finally { f.close(); }
  }
});

test('settled pilot handoff cancels aborted or departed live consumers without an extra hard owner', async () => {
  for (const departure of ['abort', 'release', 'inactive']) {
    const f = await settledPilotHandoffFixture();
    const owner = new THREE.Group(), controller = new AbortController();
    let active = true;
    try {
      const warm = f.load({ residencyRole: 'decode-runway' });
      const live = f.load({ residencyOwner: owner, residencyRole: 'current-sector',
        signal: controller.signal, isResidencyOwnerActive: () => active });
      assert.equal(f.residency.diagnostics().pendingRequests, 1);
      if (departure === 'abort') controller.abort();
      else if (departure === 'release') f.residency.releaseOwner(owner, 'boundary-departed');
      else active = false;
      assert.equal(await live, null);
      await warm;
      assert.equal(f.residency.diagnostics().pendingRequests, 0);
      f.pressure();
      assert.equal(f.residency.has(f.key), false, 'cancelled demand cannot leave an eviction-blocking owner');
      assert.equal(f.decodes(), 1, 'a departed consumer cannot request a replacement decode');
    } finally { f.close(); }
  }
});

test('settled pilot handoff cancels failed waits without removing an existing boundary claim', async () => {
  const f = await settledPilotHandoffFixture(), owner = new THREE.Group();
  try {
    f.residency.retain(f.key, owner, { role: 'current-sector', sectorId: 'sector_ceres_belt' });
    const record = await f.load({ residencyOwner: owner, residencyRole: 'current-sector',
      asyncAdmission: { wait: () => Promise.reject(new Error('consumer wait failed')) } });
    assert.equal(record, null);
    assert.equal(f.residency.diagnostics().pendingRequests, 0);
    assert.equal(f.residency.has(f.key), true, 'another existing boundary claim must survive this failed request');
    f.residency.releaseOwner(owner, 'existing-boundary-left');
    assertNoHandoffPin(f);
    assert.equal(f.decodes(), 1);
  } finally { f.close(); }
});

test('settled pilot handoff ends its exact request without cancelling a same-owner sibling', async () => {
  const f = await settledPilotHandoffFixture(), owner = new THREE.Group(), controller = new AbortController();
  try {
    const warm = f.load({ residencyRole: 'decode-runway' });
    const cancelled = f.load({ residencyOwner: owner, residencyRole: 'current-sector', signal: controller.signal });
    const live = f.load({ residencyOwner: owner, residencyRole: 'current-sector' });
    assert.equal(f.residency.diagnostics().pendingRequests, 2);
    controller.abort();
    assert.equal(await cancelled, null);
    assert.strictEqual((await live).renderPackage, f.first.renderPackage);
    await warm;
    assert.equal(f.residency.diagnostics().pendingRequests, 0);
    assert.equal(f.residency.diagnostics().assets.find(a => a.key === f.key).refCount, 3);
    assert.equal(f.decodes(), 1);
    f.residency.releaseOwner(owner, 'sibling-boundary-left');
    assertNoHandoffPin(f);
  } finally { f.close(); }
});

test('settled pilot handoff rolls back only its new claim if cancellation lands during retain', async () => {
  const f = await settledPilotHandoffFixture(), owner = new THREE.Group(), controller = new AbortController();
  try {
    f.onEvent(event => {
      if (event.type === 'asset-retained' && event.key === f.key && event.role === 'current-sector') controller.abort();
    });
    assert.equal(await f.load({ residencyOwner: owner, residencyRole: 'current-sector', signal: controller.signal }), null);
    assert.equal(f.residency.diagnostics().pendingRequests, 0);
    assertNoHandoffPin(f);
    assert.equal(f.decodes(), 1);
  } finally { f.close(); }
});

test('settled pilot handoff rejects retired renderer, sector and generation scopes before committing', async () => {
  for (const departure of ['renderer', 'runtime', 'sector', 'context-loss', 'context-generation']) {
    const f = await settledPilotHandoffFixture(), owner = new THREE.Group();
    const scope = f.residency.diagnostics();
    try {
      const live = f.load({ residencyOwner: owner, residencyRole: 'current-sector',
        isResidencyOwnerActive: () => {
          const now = f.residency.diagnostics();
          return !now.contextLost && now.currentSectorId === scope.currentSectorId && now.contextGeneration === scope.contextGeneration;
        } });
      assert.equal(f.residency.diagnostics().pendingRequests, 1);
      if (departure === 'renderer') disposeAssetResidency(f.renderer, 'renderer-disposed');
      else if (departure === 'runtime') f.runtime.retiring = true;
      else if (departure === 'sector') f.residency.rotateSector('sector_next');
      else {
        f.residency.handleContextLost();
        if (departure === 'context-generation') f.residency.handleContextRestored({ sectorId: 'sector_ceres_belt' });
      }
      assert.equal(await live, null, departure);
      assert.equal(f.residency.diagnostics().pendingRequests, 0, departure);
      assert.equal(f.decodes(), 1, 'an invalid scope must not re-admit its old generation');
      assert.equal(f.residency.diagnostics().assets.some(a => a.roles.includes('current-sector')), false);
    } finally { f.close(); }
  }
});

test('settled pilot handoff closes a stale request before a fresh generation retry', async () => {
  const f = await settledPilotHandoffFixture(), owner = new THREE.Group();
  try {
    const live = f.load({ residencyOwner: owner, residencyRole: 'current-sector' });
    assert.equal(f.residency.diagnostics().pendingRequests, 1);
    f.first.renderPackage.release('old-cache-generation-released');
    const record = await live;
    assert.ok(record && !record.renderPackage.evicted && !record.renderPackage.released);
    assert.notStrictEqual(record.renderPackage, f.first.renderPackage);
    assert.equal(f.decodes(), 2, 'only an explicitly retired generation needs its legitimate replacement');
    assert.equal(f.residency.diagnostics().pendingRequests, 0);
    f.residency.releaseOwner(owner, 'new-boundary-left');
    assertNoHandoffPin(f, record.renderPackage);
  } finally { f.close(); }
});

test('packaged scenario props retain their production package through pressure until boundary release', async () => {
  const renderer = {};
  const residency = getAssetResidency(renderer);
  const decoded = decodedFixture();
  const spindleSourceUrl = 'assets/ships/release/parts/pods/pod_47a_evidence_spindle.glb';
  const loader = createRenderPackageLoader({
    residency,
    loadGlb: async () => ({ scene: decoded.scene }),
    prepareDecoded: async () => Object.freeze({
      url: spindleSourceUrl,
      assetId: 'fixture.ship',
      slot: 'pod',
      primitives: Object.freeze([Object.freeze({
        key: 'render.glb#EvidenceSpindleBody',
        name: 'EvidenceSpindleBody',
        geometry: decoded.geometry,
        material: decoded.material,
        matrix: new THREE.Matrix4(),
        tags: Object.freeze({ lod: 'lod0' }),
      })]),
      markers: Object.freeze([]),
      report: Object.freeze({}),
    }),
  });
  const runtime = pilotRuntimeFixture(loader);
  const metadata = packageMetadata();
  const pilot = {
    metadataUrl: metadata,
    hash: metadata.contentHash,
    assetId: metadata.assetId,
  };
  const factory = installVisualOverrides({
    build() {
      const root = new THREE.Group();
      root.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial()));
      return root;
    },
  }, { releaseMode: true });
  const entity = {
    id: 373,
    type: 'payload',
    alive: true,
    radius: 5,
    data: {
      scenarioActorId: 'evidence_spindle_47a',
      assetRef: 'asset.slice.47a_spindle',
      packagedPropFile: 'pods/pod_47a_evidence_spindle.glb',
      packagedPropSlot: 'pod',
    },
  };
  const root = factory.build(entity);
  const scene = new THREE.Scene();
  scene.add(root);
  let admittedRecord = null;
  let createInstanceCalls = 0;
  try {
    const receipt = await root.userData.requestAuthoredUpgrade(renderer, scene, {
      loadAuthoredPart: async (url, options) => {
        admittedRecord = await loadAuthoredRenderPackagePilot(runtime, pilot, url, options);
        if (admittedRecord?.renderPackage) {
          admittedRecord.renderPackage.createInstance = () => {
            createInstanceCalls++;
            throw new Error('packaged scenario props mount flat primitives, not package instances');
          };
        }
        return admittedRecord;
      },
    });
    assert.equal(receipt, true);
    assert.ok(admittedRecord?.renderPackage, 'the visual override used the production package pilot');
    const body = root.userData.hull;
    const bodyMesh = body && body.children.find((child) => child.isMesh);
    assert.ok(bodyMesh, 'the packaged body publishes a mesh');
    assert.strictEqual(bodyMesh.geometry, decoded.geometry,
      'the mounted scenario prop uses record.primitives geometry directly');
    assert.equal(createInstanceCalls, 0, 'scenario prop mounting must not create a package instance');

    const resident = residency.diagnostics().assets.find((asset) => asset.key.startsWith('render-package:'));
    assert.ok(resident, 'the production package is registered with the renderer residency ledger');
    assert.ok(resident.roles.includes('current-sector'),
      'the mounted boundary owns the package with its live admission role');
    const pressure = residency.releaseUnreferencedCacheOwners('test-mounted-prop-pressure', {
      minAgeMs: 0,
      maxCacheOnlyBytes: 0,
    });
    assert.equal(pressure.evicted.includes(resident.key), false,
      'byte pressure cannot evict a package still owned by the mounted boundary');
    assert.equal(admittedRecord.renderPackage.evicted, false);

    root.userData.releaseAuthoredAssetResidency('test-mounted-prop-boundary-release');
    residency.releaseUnreferencedCacheOwners('test-mounted-prop-after-release', {
      minAgeMs: 0,
      maxCacheOnlyBytes: 0,
    });
    assert.equal(admittedRecord.renderPackage.evicted, true,
      'releasing the boundary returns the package to cache-only cleanup');
    assert.equal(runtime.assets.size, 0, 'the pilot source task drops with its evicted package');
  } finally {
    loader.dispose();
  }
});

test('packaged scenario props bind an eligible flat package through createFlightInstance without runtime merge', async () => {
  const renderer = {};
  const residency = getAssetResidency(renderer);
  const withDetachAttributes = (fixture) => {
    fixture.geometry.setAttribute('normal',
      new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
    fixture.geometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1], 2));
    return fixture;
  };
  const decoded = withDetachAttributes(decodedFixture());
  let decodes = 0;
  const flightMetadata = flightPackageMetadata();
  const spindleUrl = 'assets/ships/release/parts/pods/pod_47a_evidence_spindle.glb';
  const loader = createRenderPackageLoader({
    residency,
    loadGlb: async () => ({
      scene: (++decodes === 1 ? decoded : withDetachAttributes(decodedFixture())).scene,
    }),
    prepareDecoded: async () => Object.freeze({
      ...preparedFlightFixture(decoded),
      url: spindleUrl,
    }),
  });
  const runtime = pilotRuntimeFixture(loader);
  const pilot = {
    metadataUrl: flightMetadata,
    hash: flightMetadata.contentHash,
    assetId: flightMetadata.assetId,
    flightStaticV3: true,
  };
  const factory = installVisualOverrides({
    build() {
      const root = new THREE.Group();
      root.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial()));
      return root;
    },
  }, { releaseMode: true });
  const propEntity = (id) => ({
    id,
    type: 'payload',
    alive: true,
    radius: 5,
    data: {
      scenarioActorId: 'evidence_spindle_47a',
      assetRef: 'asset.slice.47a_spindle',
      packagedPropFile: 'pods/pod_47a_evidence_spindle.glb',
      packagedPropSlot: 'pod',
    },
  });
  const root = factory.build(propEntity(374));
  const scene = new THREE.Scene();
  scene.add(root);
  let admittedRecord = null;
  let flightCalls = 0;
  const wrapped = new WeakSet();
  const loadPart = async (url, options) => {
    admittedRecord = await loadAuthoredRenderPackagePilot(runtime, pilot, url, options);
    if (admittedRecord?.renderPackage && !wrapped.has(admittedRecord.renderPackage)) {
      wrapped.add(admittedRecord.renderPackage);
      admittedRecord.renderPackage.createInstance = () => {
        throw new Error('a flat package prop must not use the generic instance route');
      };
      const createFlight = admittedRecord.renderPackage.createFlightInstance.bind(admittedRecord.renderPackage);
      admittedRecord.renderPackage.createFlightInstance = (options) => {
        flightCalls += 1;
        return createFlight(options);
      };
    }
    return admittedRecord;
  };
  try {
    const receipt = await root.userData.requestAuthoredUpgrade(renderer, scene, {
      loadAuthoredPart: loadPart,
    });
    assert.equal(receipt, true);
    assert.equal(admittedRecord?.flightStaticV3, true);
    assert.equal(flightCalls, 1, 'the eligible flat prop binds through createFlightInstance');
    const body = root.userData.hull;
    const bodyMeshes = [];
    body.traverse((object) => { if (object.isMesh) bodyMeshes.push(object); });
    assert.equal(bodyMeshes.length, 1);
    assert.strictEqual(bodyMeshes[0].geometry, decoded.geometry,
      'the mounted prop shares the immutable package geometry');
    assert.equal(bodyMeshes[0].userData.spacefaceFlightStaticLane, true);
    assert.equal(body.userData.spacefaceFlightStaticV3, true);
    assert.equal(body.userData.scenarioPackagedOpaqueBatchesApplied, true,
      'the flat packaged prop skips repeat scenario merging');

    // A replacement binds only after the immutable package source restores retired CPU arrays.
    const detachRenderer = { initTexture() {}, properties: new Map() };
    assert.equal(detachPackageGeometry(decoded.geometry, detachRenderer), true);
    assert.equal(decoded.geometry.getAttribute('normal').array.byteLength, 0);
    const replacement = factory.build(propEntity(375));
    scene.add(replacement);
    const replaced = await replacement.userData.requestAuthoredUpgrade(renderer, scene, {
      loadAuthoredPart: loadPart,
    });
    assert.equal(replaced, true);
    assert.equal(isPackageGeometryDetached(decoded.geometry), false,
      'the replacement restores from the immutable package source before binding');
    assert.ok(decoded.geometry.getAttribute('normal').array.byteLength > 0);
    assert.ok(decoded.geometry.getAttribute('uv').array.byteLength > 0);
    assert.equal(decodes, 2, 'the restore re-decoded the immutable package once');
    assert.equal(flightCalls, 2, 'the replacement uses the createFlightInstance route');
    const replacementMeshes = [];
    replacement.userData.hull.traverse((object) => { if (object.isMesh) replacementMeshes.push(object); });
    assert.strictEqual(replacementMeshes[0].geometry, decoded.geometry,
      'the replacement shares the restored package geometry');
  } finally {
    loader.dispose();
  }
});

test('D24: sector-exit eviction drops the stale source-url task instead of pinning the dead generation', async () => {
  // Regression for the renderer heap slope: runtime.assets is keyed by source URL while the
  // package loader evicts by content hash. Every sector-exit cache sweep evicted a decoded
  // generation, but the fulfilled task kept record -> LoadedRenderPackage -> the whole decoded
  // graph pinned until the same URL was requested again. Between requests the dead generations
  // accumulated (~39 generations, ~749 MB of buffer payload in the D24 snapshot pair).
  let decodeCount = 0;
  const residency = createAssetResidencyRegistry();
  const loader = createRenderPackageLoader({
    residency,
    loadGlb: async () => {
      decodeCount++;
      return { scene: decodedFixture().scene };
    },
    prepareDecoded: async () => Object.freeze({ url: PILOT_SOURCE_URL }),
  });
  const runtime = pilotRuntimeFixture(loader);
  const metadata = packageMetadata();
  const pilot = {
    metadataUrl: metadata,
    hash: metadata.contentHash,
    assetId: metadata.assetId,
  };
  const options = { slot: 'hull' };
  const cacheKey = `${PILOT_SOURCE_URL}::hull`;

  const first = await loadAuthoredRenderPackagePilot(runtime, pilot, PILOT_SOURCE_URL, options);
  assert.ok(first, 'the pilot load resolves an assembled record');
  assert.equal(runtime.assets.has(cacheKey), true, 'the admitted task is cached under its source url');
  assert.equal(decodeCount, 1);

  // applySectorExitResidency's sweep releases the sole render-package-cache owner; with no live
  // boundary the entry is evicted, mirroring what happens to every cache-only package between
  // save/load and dock/undock boundaries.
  residency.releaseUnreferencedCacheOwners('test-sector-exit', { minAgeMs: 0 });
  assert.equal(first.renderPackage.evicted, true, 'a cache-only package generation is evicted');
  assert.equal(runtime.assets.has(cacheKey), false,
    'the fulfilled task must drop with its dead generation, not wait for a re-request');

  const second = await loadAuthoredRenderPackagePilot(runtime, pilot, PILOT_SOURCE_URL, options);
  assert.ok(second);
  assert.notStrictEqual(second.renderPackage, first.renderPackage,
    'the next request decodes a fresh generation');
  assert.equal(decodeCount, 2);
  assert.equal(runtime.assets.size, 1);

  for (let cycle = 0; cycle < 3; cycle++) {
    residency.releaseUnreferencedCacheOwners(`test-cycle-${cycle}`, { minAgeMs: 0 });
    assert.equal(runtime.assets.has(cacheKey), false,
      `cycle ${cycle}: eviction purges the stale task immediately`);
    const next = await loadAuthoredRenderPackagePilot(runtime, pilot, PILOT_SOURCE_URL, options);
    assert.ok(next.renderPackage && next.renderPackage.evicted !== true);
  }
  assert.equal(decodeCount, 5);
  assert.equal(runtime.assets.size, 1, 'only the live task survives in the source-url cache');
  assert.equal(loader.diagnostics().cacheEntries, 1, 'only the live generation stays cached');
  loader.dispose();
});

test('D24: a released package generation drops its task and reacquires without re-decoding', async () => {
  // The package-cache lease is a separate owner from boundary retains: a consumer
  // LoadedRenderPackage.release() leaves the entry resident under other owners but makes the
  // generation unmountable (retain()/createInstance() refuse while released). The stale task
  // must drop at release; the next request reacquires the still-cached entry instead of
  // decoding again.
  let decodeCount = 0;
  const residency = createAssetResidencyRegistry();
  const decoded = decodedFixture();
  const loader = createRenderPackageLoader({
    residency,
    loadGlb: async () => {
      decodeCount++;
      return { scene: decoded.scene };
    },
    prepareDecoded: async () => Object.freeze({ url: PILOT_SOURCE_URL }),
  });
  const runtime = pilotRuntimeFixture(loader);
  const metadata = packageMetadata();
  const pilot = {
    metadataUrl: metadata,
    hash: metadata.contentHash,
    assetId: metadata.assetId,
  };
  const boundary = new THREE.Group();
  const options = { slot: 'hull', residencyOwner: boundary, residencyRole: 'live-boundary' };
  const cacheKey = `${PILOT_SOURCE_URL}::hull`;

  const first = await loadAuthoredRenderPackagePilot(runtime, pilot, PILOT_SOURCE_URL, options);
  assert.ok(first);
  assert.equal(first.renderPackage.release('test-consumer-departed'), true);
  assert.equal(first.renderPackage.released, true);
  assert.equal(first.renderPackage.evicted, false,
    'the boundary owner keeps the entry resident; only the cache lease dropped');
  assert.equal(runtime.assets.has(cacheKey), false,
    'the stale task drops at lease release, not at the next request');

  const second = await loadAuthoredRenderPackagePilot(runtime, pilot, PILOT_SOURCE_URL, options);
  assert.ok(second);
  assert.notStrictEqual(second, first);
  assert.strictEqual(second.renderPackage, first.renderPackage,
    'the still-cached generation is reacquired rather than decoded again');
  assert.equal(second.renderPackage.released, false);
  assert.equal(decodeCount, 1, 'reacquisition reuses the decoded package');
  residency.releaseOwner(boundary, 'test-boundary-departed');
  loader.dispose();
});

test('source-url dedupe preserves a live package consumer after the first owner departs', async () => {
  const residency = createAssetResidencyRegistry({ maxPackageCacheOnlyBytes: 1 });
  let resolveDecode, notifyStarted, decodeCount = 0;
  const started = new Promise((resolve) => { notifyStarted = resolve; });
  const loader = createRenderPackageLoader({
    residency,
    loadGlb: () => {
      decodeCount++;
      if (decodeCount > 1) throw new Error('live joiner lost its committed package to byte pressure');
      notifyStarted();
      return new Promise((resolve) => { resolveDecode = resolve; });
    },
    prepareDecoded: async () => Object.freeze({ url: PILOT_SOURCE_URL }),
  });
  const runtime = pilotRuntimeFixture(loader);
  const metadata = packageMetadata();
  const pilot = { metadataUrl: metadata, hash: metadata.contentHash, assetId: metadata.assetId };
  const creatorOwner = { id: 'departed-prefetch' }, liveOwner = { id: 'live-ship' };
  let creatorActive = true;
  try {
    const creator = loadAuthoredRenderPackagePilot(runtime, pilot, PILOT_SOURCE_URL, {
      slot: 'hull', optional: true, residencyOwner: creatorOwner,
      residencyRole: 'departed-creator', isResidencyOwnerActive: () => creatorActive,
    });
    await started;
    const live = loadAuthoredRenderPackagePilot(runtime, pilot, PILOT_SOURCE_URL, {
      slot: 'hull', optional: true, residencyOwner: liveOwner,
      residencyRole: 'live-joiner', isResidencyOwnerActive: () => true,
    });
    creatorActive = false;
    resolveDecode({ scene: decodedFixture().scene });
    assert.equal(await creator, null, 'the departed consumer cannot receive or retain the result');
    const record = await live;
    assert.ok(record, 'the live consumer must receive the actual shared package');
    assert.equal(decodeCount, 1, 'the live joiner preserves the original decode');
    const row = residency.diagnostics().assets.find((asset) => asset.key.startsWith('render-package:'));
    assert.ok(row.roles.includes('live-joiner'));
    assert.equal(row.roles.includes('departed-creator'), false, 'decode liveness must not revive a dead owner');
  } finally {
    loader.dispose();
  }
});

function gatedPilotConsumers() {
  const residency = createAssetResidencyRegistry();
  const disposals = { geometry: 0, material: 0, texture: 0 };
  const decodes = [];
  const starts = [];
  const loader = createRenderPackageLoader({
    residency,
    loadGlb: () => new Promise((resolve, reject) => {
      decodes.push({ resolve, reject });
      for (const start of starts.splice(0)) start();
    }),
    prepareDecoded: async () => Object.freeze({ url: PILOT_SOURCE_URL }),
  });
  const runtime = pilotRuntimeFixture(loader);
  const metadata = packageMetadata();
  const pilot = { metadataUrl: metadata, hash: metadata.contentHash, assetId: metadata.assetId };
  const load = (id, active = () => true, signal = undefined) => loadAuthoredRenderPackagePilot(runtime, pilot, PILOT_SOURCE_URL, {
    slot: 'hull', optional: true, residencyOwner: { id }, residencyRole: id,
    isResidencyOwnerActive: active, signal,
  });
  const waitForDecode = async (count) => {
    while (decodes.length < count) await new Promise((resolve) => starts.push(resolve));
    assert.equal(decodes.length, count, 'the expected production decode starts');
  };
  const resolve = (index = 0, trackDisposal = false) => {
    const decoded = decodedFixture(trackDisposal ? disposals : null);
    decodes[index].resolve({ scene: decoded.scene });
  };
  return { residency, disposals, loader, runtime, load, waitForDecode, resolve, decodes };
}

test('all shared pilot consumers departing disposes once and a fresh owner gets a fresh decode', async () => {
  const f = gatedPilotConsumers();
  let aActive = true, bActive = true;
  try {
    const a = f.load('owner-a', () => aActive);
    await f.waitForDecode(1);
    const b = f.load('owner-b', () => bActive);
    aActive = false;
    // A late departure of B removes the last live consumer, not just the first owner.
    await Promise.resolve();
    bActive = false;
    f.resolve(0, true);
    assert.deepEqual(await Promise.all([a, b]), [null, null]);
    assert.deepEqual(f.disposals, { geometry: 1, material: 1, texture: 1 });
    assert.equal(f.runtime.assets.size, 0, 'null cancellation does not poison the outer cache');
    assert.equal(f.runtime.pendingAssetTasks.size, 0);
    assert.equal(f.runtime.failures.size, 0, 'ordinary owner departure is not an asset failure');
    assert.equal(f.residency.diagnostics().assets.length, 0, 'canceled decode never becomes resident');
    const c = f.load('owner-c');
    await f.waitForDecode(2);
    f.resolve(1);
    const record = await c;
    assert.ok(record, 'a fresh live owner is admitted after complete cancellation');
    const row = f.residency.diagnostics().assets.find((asset) => asset.key.startsWith('render-package:'));
    assert.ok(row.roles.includes('owner-c'));
    assert.equal(row.roles.includes('owner-a'), false);
    assert.equal(row.roles.includes('owner-b'), false);
  } finally {
    f.loader.dispose();
  }
});

test('an aborted creator cannot receive a shared package or overwrite a live joiner cache result', async () => {
  const f = gatedPilotConsumers();
  const controller = new AbortController();
  try {
    const a = f.load('owner-a', () => true, controller.signal);
    await f.waitForDecode(1);
    const b = f.load('owner-b');
    controller.abort(new Error('owner-a departed'));
    assert.equal(await a, null);
    f.resolve();
    const record = await b;
    assert.ok(record);
    assert.equal(f.decodes.length, 1);
    const c = await f.load('owner-c');
    assert.strictEqual(c.renderPackage, record.renderPackage, 'late cache hit preserves the live generation');
    assert.equal(f.decodes.length, 1);
    const row = f.residency.diagnostics().assets.find((asset) => asset.key.startsWith('render-package:'));
    assert.equal(row.roles.includes('owner-a'), false);
    assert.ok(row.roles.includes('owner-b'));
    assert.ok(row.roles.includes('owner-c'));
    assert.equal(f.runtime.failures.size, 0);
  } finally {
    f.loader.dispose();
  }
});

test('real shared-package decode errors retain their original diagnostic and a later owner retries', async () => {
  const f = gatedPilotConsumers();
  const original = new Error('shared package decode failed');
  try {
    const a = f.load('owner-a');
    await f.waitForDecode(1);
    const b = f.load('owner-b');
    f.decodes[0].reject(original);
    // Null is the public asset-loader failure contract; the diagnostic must not be erased
    // or reclassified as successful cancellation by the shared-consumer liveness handling.
    assert.deepEqual(await Promise.all([a, b]), [null, null]);
    assert.strictEqual(f.runtime.failures.get(`${PILOT_SOURCE_URL}::hull`), original);
    assert.equal(f.runtime.assets.size, 0);
    const c = f.load('owner-c');
    await f.waitForDecode(2);
    f.resolve(1);
    assert.ok(await c);
    assert.equal(f.runtime.failures.size, 0, 'the successful retry replaces the old failure');
  } finally {
    f.loader.dispose();
  }
});

test('inline metadata cache hits see the complete source-task consumer set before the first loader call', async () => {
  const residency = createAssetResidencyRegistry({ maxPackageCacheOnlyBytes: 1 });
  let decodes = 0;
  const loader = createRenderPackageLoader({
    residency,
    loadGlb: () => { decodes++; return { scene: decodedFixture().scene }; },
    prepareDecoded: () => Object.freeze({ url: PILOT_SOURCE_URL }),
  });
  const metadata = packageMetadata();
  const warmOwner = { id: 'cached-package-owner' };
  let creatorActive = true;
  const firstClaims = [];
  try {
    const cached = await loader.load(metadata, { residencyOwner: warmOwner });
    const runtime = pilotRuntimeFixture({ load(value, options) {
      // This read is deliberately synchronous at the factory boundary. It catches a
      // temporal-dead-zone access or registration that happens only after loader.load.
      firstClaims.push(options.getSharedDecodeConsumers().map((consumer) => ({
        id: consumer.residencyOwner.id, active: consumer.isResidencyOwnerActive(),
      })));
      return loader.load(value, options);
    } });
    const pilot = { metadataUrl: metadata, hash: metadata.contentHash, assetId: metadata.assetId };
    const a = loadAuthoredRenderPackagePilot(runtime, pilot, PILOT_SOURCE_URL, {
      slot: 'hull', residencyOwner: { id: 'owner-a' }, isResidencyOwnerActive: () => creatorActive,
    });
    const b = loadAuthoredRenderPackagePilot(runtime, pilot, PILOT_SOURCE_URL, {
      slot: 'hull', residencyOwner: { id: 'owner-b' }, isResidencyOwnerActive: () => true,
    });
    creatorActive = false;
    assert.equal(await a, null);
    const record = await b;
    assert.strictEqual(record.renderPackage, cached);
    assert.equal(decodes, 1, 'the pilot uses the already-fulfilled inner cache entry');
    assert.deepEqual(firstClaims, [[{ id: 'owner-a', active: false }, { id: 'owner-b', active: true }]]);
    residency.releaseOwner(warmOwner, 'cache-owner-left');
    assert.equal(record.renderPackage.evicted, false, 'live B owns the cached result');
    assert.equal(runtime.failures.size, 0);
  } finally {
    loader.dispose();
  }
});

// ST02: metadata and GLB downloads stop when their actual owner exits. The metadata leg
// rides the per-request admission; the GLB leg rides the shared decode admission, which
// only dies when joinDecode sees the last live consumer leave.
async function sfWaitFor(check) {
  for (let i = 0; i < 200; i++) {
    if (check()) return;
    await new Promise((resolve) => setImmediate(resolve));
  }
  throw new Error('sfWaitFor condition never met');
}

test('ST02 disposing the loader aborts a pending metadata fetch and releases its caller', async () => {
  const calls = [];
  const loader = createRenderPackageLoader({
    fetchImpl: (url, init = {}) => {
      calls.push({ url, signal: init.signal, cache: init.cache });
      return new Promise(() => {});
    },
    loadGlb: async () => { throw new Error('glb must not load'); },
  });
  const pending = loader.load('https://assets.example/pkg/render-package.json');
  await sfWaitFor(() => calls.length === 1);
  const metadataSignal = calls[0].signal;
  assert.ok(metadataSignal, 'the metadata fetch carries the request admission signal');
  assert.equal(calls[0].cache, 'no-cache');
  loader.dispose();
  await assert.rejects(pending, /disposed/);
  assert.equal(metadataSignal.aborted, true, 'disposal aborts the in-flight metadata download');
  assert.equal(calls.length, 1, 'no further requests after disposal');
});

test('ST02 a pre-aborted request starts no metadata fetch', async () => {
  let calls = 0;
  const owner = new AbortController();
  owner.abort();
  const loader = createRenderPackageLoader({
    fetchImpl: async () => { calls++; return { ok: true, json: async () => ({}) }; },
    loadGlb: async () => null,
  });
  try {
    await assert.rejects(
      loader.load('https://assets.example/pkg/render-package.json', { signal: owner.signal }),
      { name: 'AbortError' },
    );
    assert.equal(calls, 0);
  } finally { loader.dispose(); }
});

test('ST02 the stale-cache metadata reload carries the same request admission signal', async () => {
  const metadata = packageMetadata();
  const calls = [];
  const loader = createRenderPackageLoader({
    fetchImpl: async (url, init = {}) => {
      calls.push({ url, signal: init.signal, cache: init.cache });
      return { ok: true, json: async () => metadata };
    },
    loadGlb: async () => { throw new Error('unreachable'); },
  });
  try {
    await assert.rejects(
      loader.load('https://assets.example/pkg/render-package.json', { expectedContentHash: '3'.repeat(64) }),
      /trust-anchor mismatch/,
    );
    assert.equal(calls.length, 2);
    assert.deepEqual(calls.map((call) => call.cache), ['no-cache', 'reload']);
    assert.ok(calls[0].signal, 'initial metadata fetch carries a signal');
    assert.strictEqual(calls[0].signal, calls[1].signal, 'reload reuses the request admission signal');
  } finally { loader.dispose(); }
});

test('ST02 cancelling the first decode consumer leaves the shared transfer and its joiner untouched', async () => {
  const { bytes, metadata } = trianglePackage();
  const fetchCalls = [];
  let releaseBody = null;
  const gate = new Promise((resolve) => { releaseBody = resolve; });
  const stream = new ReadableStream({
    async start(controller) {
      await gate;
      controller.enqueue(bytes);
      controller.close();
    },
  });
  const loader = createRenderPackageLoader({
    prepasser: { prepass: async () => ({}), promote: () => false, dispose() {} },
    fetchImpl: async (url, init = {}) => {
      fetchCalls.push({ url, signal: init.signal });
      return { ok: true, body: stream };
    },
  });
  const first = new AbortController();
  try {
    const a = loader.load(metadata, { signal: first.signal });
    await sfWaitFor(() => fetchCalls.length === 1);
    const transferSignal = fetchCalls[0].signal;
    assert.ok(transferSignal, 'the GLB fetch carries a signal');
    assert.notStrictEqual(
      transferSignal, first.signal,
      'a shared GLB is bound to the decode admission, never to the first requester',
    );
    const b = loader.load(metadata);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(fetchCalls.length, 1, 'the joiner shares the one transfer');
    first.abort();
    await assert.rejects(a, { name: 'AbortError' });
    assert.equal(
      transferSignal.aborted, false,
      'leaving a live joiner does not abort the shared transfer',
    );
    releaseBody();
    const loaded = await b;
    assert.ok(loaded?.createInstance, 'the surviving joiner receives the package');
    assert.equal(fetchCalls.length, 1);
    assert.equal(transferSignal.aborted, false);
    loaded.release();
  } finally { loader.dispose(); }
});

test('the source URL releases a stalled hull transfer when its last consumer leaves, then retries fresh', async () => {
  const { bytes, metadata } = trianglePackage();
  const transfers = [];
  const loader = createRenderPackageLoader({
    prepasser: { prepass: async () => ({}), promote: () => false, dispose() {} },
    prepareDecoded: () => ({ url: PILOT_SOURCE_URL }),
    fetchImpl: async (url, { signal }) => {
      transfers.push(signal);
      if (transfers.length === 1) return new Promise(() => {});
      return { ok: true, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) };
    },
  });
  const runtime = pilotRuntimeFixture(loader);
  const load = signal => loadAuthoredRenderPackagePilot(runtime, {
    metadataUrl: metadata, hash: metadata.contentHash, assetId: metadata.assetId,
  }, PILOT_SOURCE_URL, { signal, slot: 'hull', optional: true, residencyOwner: {} });
  const warm = new AbortController(), visible = new AbortController();
  try {
    const first = load(warm.signal);
    await sfWaitFor(() => transfers.length === 1);
    const second = load(visible.signal);
    warm.abort();
    assert.equal(await first, null);
    assert.equal(transfers[0].aborted, false, 'the visible hull still needs this transfer');
    visible.abort();
    assert.equal(await second, null);
    assert.equal(transfers[0].aborted, true, 'no owner remains in either world');
    assert.equal(runtime.assets.size, 0);
    const replacement = await load();
    const instance = replacement.renderPackage.createInstance();
    const body = instance.nodes.get('fixture.body');
    assert.equal(body.material.name, 'HullMaterial');
    assert.deepEqual([...body.geometry.index.array], [0, 1, 2]);
    instance.dispose();
    assert.equal(transfers.length, 2);
    assert.equal(runtime.failures.size, 0);
  } finally { loader.dispose(); }
});

test('ST02 losing the last decode consumer aborts the transfer, releases the stuck reader and allows a clean retry', async () => {
  const { bytes, metadata } = trianglePackage();
  const fetchCalls = [];
  let serveBytes = false;
  const stuck = {
    reads: 0,
    cancels: 0,
    releases: 0,
    read() { this.reads++; return new Promise(() => {}); },
    cancel() { this.cancels++; return new Promise(() => {}); },
    releaseLock() { this.releases++; },
  };
  const loader = createRenderPackageLoader({
    prepasser: { prepass: async () => ({}), promote: () => false, dispose() {} },
    fetchImpl: async (url, init = {}) => {
      fetchCalls.push({ url, signal: init.signal });
      if (!serveBytes) return { ok: true, body: { getReader: () => stuck } };
      return {
        ok: true,
        body: null,
        arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
      };
    },
  });
  const owner = new AbortController();
  try {
    const pending = loader.load(metadata, { signal: owner.signal });
    await sfWaitFor(() => fetchCalls.length === 1 && stuck.reads >= 1);
    owner.abort();
    await assert.rejects(pending, { name: 'AbortError' });
    assert.equal(fetchCalls.length, 1, 'no reload or fallback fetch after terminal cancellation');
    assert.equal(
      fetchCalls[0].signal.aborted, true,
      'last-consumer loss aborts the decode admission signal handed to fetch',
    );
    assert.ok(stuck.cancels >= 1, 'stuck reader receives a best-effort cancel');
    assert.ok(stuck.releases >= 1, 'stuck reader receives a best-effort releaseLock');
    assert.equal(loader.diagnostics().cacheEntries, 0, 'the dead generation leaves the cache');
    serveBytes = true;
    const loaded = await loader.load(metadata);
    assert.ok(loaded?.createInstance, 'the cancelled key retries cleanly');
    assert.equal(fetchCalls.length, 2, 'the retry issues exactly one fresh fetch');
    assert.equal(fetchCalls[1].signal.aborted, false);
    loaded.release();
  } finally { loader.dispose(); }
});

test('ST02 aborting while the prepass is in flight starts no recovery fetch', async () => {
  const { bytes, metadata } = trianglePackage();
  const fetchCalls = [];
  let enteredPrepass = false;
  let releasePrepass = null;
  const gate = new Promise((resolve) => { releasePrepass = resolve; });
  const loader = createRenderPackageLoader({
    prepasser: {
      async prepass() {
        enteredPrepass = true;
        await gate;
        return null;
      },
      promote: () => false,
      dispose() {},
    },
    fetchImpl: async (url, init = {}) => {
      fetchCalls.push({ url, signal: init.signal });
      return {
        ok: true,
        body: new ReadableStream({
          start(controller) { controller.enqueue(bytes); controller.close(); },
        }),
      };
    },
  });
  const owner = new AbortController();
  try {
    const pending = loader.load(metadata, { signal: owner.signal });
    await sfWaitFor(() => fetchCalls.length === 1 && enteredPrepass);
    owner.abort();
    await assert.rejects(pending, { name: 'AbortError' });
    releasePrepass();
    for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve));
    assert.equal(fetchCalls.length, 1, 'prepass loss after abort must not start the recovery fetch');
    // The captured signal belongs to the FIRST transfer, which had already completed
    // before the prepass began: its stall controller detaches at settlement, so it is
    // never retro-aborted. The aborted decode signal is consumed at the recovery entry
    // (throwIfAborted before the recovery fetch), which is exactly why the count above
    // stays at 1 — the recovery leg never reaches fetchImpl to capture a signal.
    assert.equal(
      fetchCalls[0].signal.aborted, false,
      'a settled transfer is detached, not retro-aborted; abort lands on the recovery entry instead',
    );
    // Sensitivity control: the gate is now open, so the same prepass-null loss DOES
    // start its recovery fetch when nobody aborted. If the aborted attempt above had
    // wrongly started recovery, this count would have been 2 already.
    const loaded = await loader.load(metadata);
    assert.ok(loaded?.createInstance, 'unaborted prepass loss still recovers and decodes');
    assert.equal(fetchCalls.length, 3, 'clean retry = initial fetch + recovery fetch');
    loaded.release();
  } finally { loader.dispose(); }
});
