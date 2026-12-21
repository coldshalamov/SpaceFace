import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

import {
  RENDER_PACKAGE_SCHEMA,
  renderPackageContentIdentity,
  stableJsonStringify,
} from '../src/contracts/renderPackage.js';
import { createRenderPackageLoader } from '../src/render/renderPackageLoader.js';

// The production default decoder (createRenderPackageLoader without loadGlb) owns these reads.
// Each fixture stops inside configureGltfLoader, after the decoder has handed over the verified
// external KTX2 bytes, so no texture transcoder is needed and every byte comes from fetchImpl.

const IDENTITY = Object.freeze([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
const STOP = 'stop after observing verified resources';

function glbJson(json) {
  const jsonBytes = Buffer.from(JSON.stringify(json));
  const padded = Buffer.concat([jsonBytes, Buffer.alloc((4 - jsonBytes.length % 4) % 4, 0x20)]);
  const bytes = Buffer.alloc(20 + padded.length);
  bytes.writeUInt32LE(0x46546c67, 0); bytes.writeUInt32LE(2, 4); bytes.writeUInt32LE(bytes.length, 8);
  bytes.writeUInt32LE(padded.length, 12); bytes.writeUInt32LE(0x4e4f534a, 16); padded.copy(bytes, 20);
  return bytes;
}

function sharedResource(payload) {
  const sha256 = createHash('sha256').update(payload).digest('hex');
  return { uri: `../_shared/images/${sha256}.ktx2`, mimeType: 'image/ktx2', sha256, bytes: payload.length };
}

function packageFixture(assetId, resource) {
  const glb = glbJson({ asset: { version: '2.0' }, images: [{ uri: resource.uri, mimeType: resource.mimeType }] });
  const metadata = {
    schema: RENDER_PACKAGE_SCHEMA,
    assetId,
    kind: 'ship',
    compiler: { name: 'spaceface-render-package-compiler', version: '1.0.0' },
    contentHash: '1'.repeat(64),
    render: { uri: 'render.glb', sha256: createHash('sha256').update(glb).digest('hex'), bytes: glb.length, resources: [resource] },
    provenance: {
      sourceGlb: { uri: `${assetId}.glb`, sha256: '3'.repeat(64), bytes: 512 },
      sourceManifest: null,
      semantics: { sha256: '4'.repeat(64) },
    },
    nodes: [{
      id: `${assetId}.body`, nodeName: 'Hull', nodePath: [0], role: 'immutable', parentId: null,
      localTransform: [...IDENTITY], worldTransform: [...IDENTITY], materialPipelineKey: 'opaque:front',
      spatialClusterId: 'body', mergeBoundary: 'body',
    }],
    anchors: [],
    dynamicGroups: [],
    geometry: [],
    materials: [],
    lods: [],
    hlods: [],
    collisions: [],
    spatialClusters: [{ id: 'body', nodeIds: [`${assetId}.body`], bounds: null }],
  };
  metadata.contentHash = createHash('sha256')
    .update(stableJsonStringify(renderPackageContentIdentity(metadata)))
    .digest('hex');
  return { glb, metadata };
}

function gate() {
  let open;
  const promise = new Promise(resolve => { open = resolve; });
  return { promise, open };
}

async function turns(n = 8) {
  for (let i = 0; i < n; i++) await new Promise(resolve => setImmediate(resolve));
}

function harness(packages, { glbGate = null, imageGate = null, imageStatus = 200 } = {}) {
  const reads = [];
  const seen = new Map();
  const byGlbUrl = new Map(packages.map(({ glb, metadata }) => [`https://assets.test/packages/${metadata.assetId}/render.glb`, glb]));
  const loader = createRenderPackageLoader({
    async fetchImpl(url) {
      if (url.endsWith('.ktx2')) {
        reads.push({ kind: 'ktx2', url });
        if (imageGate) await imageGate.promise;
        const resource = packages.flatMap(p => p.metadata.render.resources).find(r => url.endsWith(`${r.sha256}.ktx2`));
        return new Response(imageStatus === 200 ? packages.payloads.get(resource.sha256) : null, { status: imageStatus });
      }
      reads.push({ kind: 'glb', url });
      if (glbGate) await glbGate.promise;
      return new Response(byGlbUrl.get(url));
    },
    configureGltfLoader(_loader, metadata, { resources }) {
      seen.set(metadata.assetId, resources);
      throw new Error(STOP);
    },
  });
  const load = (pkg, options = {}) => loader.load(pkg.metadata, {
    baseUrl: `https://assets.test/packages/${pkg.metadata.assetId}/`, ...options,
  });
  return { loader, reads, seen, load };
}

test('a cold package starts its external KTX2 read while render.glb is still in flight', async () => {
  const payload = Uint8Array.of(0xab, 0x4b, 0x54, 0x58, 1, 2, 3);
  const resource = sharedResource(payload);
  const pkg = packageFixture('fixture.overlap', resource);
  const packages = [pkg];
  packages.payloads = new Map([[resource.sha256, payload]]);
  const glbGate = gate();
  const h = harness(packages, { glbGate });
  try {
    const pending = h.load(pkg);
    await turns();
    assert.deepEqual(h.reads.map(r => r.kind).sort(), ['glb', 'ktx2'],
      'the declared KTX2 read is already on the wire before the GLB transfer settles');
    glbGate.open();
    await assert.rejects(pending, new RegExp(STOP));
    assert.deepEqual(h.seen.get('fixture.overlap').get(resource.uri), payload, 'the decoder still receives the exact verified bytes');
    assert.equal(h.reads.filter(r => r.kind === 'ktx2').length, 1);
  } finally { h.loader.dispose(); }
});

test('parallel cold packages sharing one KTX2 join one read and receive the same verified bytes', async () => {
  const payload = Uint8Array.of(7, 7, 7, 7);
  const resource = sharedResource(payload);
  const a = packageFixture('fixture.a', resource);
  const b = packageFixture('fixture.b', resource);
  assert.notEqual(a.metadata.contentHash, b.metadata.contentHash);
  const packages = [a, b];
  packages.payloads = new Map([[resource.sha256, payload]]);
  const glbGate = gate();
  const h = harness(packages, { glbGate });
  try {
    const first = h.load(a);
    const second = h.load(b);
    await turns();
    assert.equal(h.reads.filter(r => r.kind === 'ktx2').length, 1, 'both packages joined one in-flight shared read');
    glbGate.open();
    await Promise.all([assert.rejects(first, new RegExp(STOP)), assert.rejects(second, new RegExp(STOP))]);
    assert.deepEqual(h.seen.get('fixture.a').get(resource.uri), payload);
    assert.deepEqual(h.seen.get('fixture.b').get(resource.uri), payload);
    // A later cold decode of either package is served from the same bounded verified cache.
    await assert.rejects(h.load(a), new RegExp(STOP));
    assert.equal(h.reads.filter(r => r.kind === 'ktx2').length, 1);
  } finally { h.loader.dispose(); }
});

test('cancelling during the GLB transfer settles cleanly even when the overlapped KTX2 read later fails', async () => {
  const payload = Uint8Array.of(1, 2, 3);
  const resource = sharedResource(payload);
  const pkg = packageFixture('fixture.cancel', resource);
  const packages = [pkg];
  packages.payloads = new Map([[resource.sha256, payload]]);
  const glbGate = gate();
  const imageGate = gate();
  const h = harness(packages, { glbGate, imageGate, imageStatus: 404 });
  const unhandled = [];
  const onUnhandled = reason => unhandled.push(reason);
  process.on('unhandledRejection', onUnhandled);
  try {
    const controller = new AbortController();
    const pending = h.load(pkg, { signal: controller.signal });
    await turns();
    assert.equal(h.reads.filter(r => r.kind === 'ktx2').length, 1);
    controller.abort();
    await assert.rejects(pending, { name: 'AbortError' });
    assert.equal(h.seen.size, 0, 'no decode configuration ran for the cancelled package');
    imageGate.open();
    glbGate.open();
    await turns(16);
    assert.deepEqual(unhandled, [], 'the abandoned resource failure is observed, never unhandled');
    assert.equal(h.loader.diagnostics().cacheEntries, 0, 'the cancelled generation left no package entry');
  } finally {
    process.off('unhandledRejection', onUnhandled);
    h.loader.dispose();
  }
});

test('a stale render.glb still reports its own byte-length error ahead of a failing resource read', async () => {
  const payload = Uint8Array.of(4, 5, 6);
  const resource = sharedResource(payload);
  const pkg = packageFixture('fixture.stale', resource);
  const stale = { glb: pkg.glb.subarray(0, pkg.glb.length - 4), metadata: pkg.metadata };
  const packages = [stale];
  packages.payloads = new Map([[resource.sha256, payload]]);
  const h = harness(packages, { imageStatus: 404 });
  try {
    await assert.rejects(h.load(pkg), /Render package byte length mismatch/);
    assert.equal(h.seen.size, 0);
  } finally { h.loader.dispose(); }
});
