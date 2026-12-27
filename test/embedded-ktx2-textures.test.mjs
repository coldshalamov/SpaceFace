import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

import {
  EmbeddedKtx2TexturePlugin,
  registerEmbeddedKtx2Textures,
} from '../src/render/embeddedKtx2Textures.js';
import { imageSourceDedupeStats, resetImageSourceDedupeForTests } from '../src/render/imageSourceDedupe.js';
import { fetchVerifiedRenderResources } from '../src/render/renderPackageLoader.js';

function fakeParser({ images, textures, samplers, ktx2Loader, extensionsRequired } = {}) {
  const bufferViews = new Map();
  const parser = {
    json: { images, textures, samplers, extensionsRequired },
    options: { ktx2Loader },
    textureCache: {},
    sourceCache: {},
    associations: new Map(),
    dependencyCalls: [],
    delegated: [],
    getDependency(type, index) {
      parser.dependencyCalls.push([type, index]);
      if (!bufferViews.has(index)) bufferViews.set(index, new Uint8Array([0xab, 0x4b, 0x54, 0x58, index]).buffer);
      return Promise.resolve(bufferViews.get(index));
    },
    loadTextureImage(textureIndex, sourceIndex, loader) {
      parser.delegated.push({ textureIndex, sourceIndex, loader });
      return Promise.resolve('stock-path');
    },
    cachedBufferView: (index) => bufferViews.get(index),
  };
  return parser;
}

// Released packages externalize KTX2 maps to shared content-addressed files; the ordinary
// route hands the plugin loader-verified bytes (plus their source keys) for each uri.
async function verifiedAshlineResources() {
  const metadata = JSON.parse(readFileSync(
    new URL('../assets/ships/release/render-packages/ashline-dart/render-package.json', import.meta.url), 'utf8'));
  const fetchImpl = async (url) => {
    const bytes = readFileSync(new URL(`../${url}`, import.meta.url));
    return { ok: true, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) };
  };
  return fetchVerifiedRenderResources(
    fetchImpl, 'assets/ships/release/render-packages/ashline-dart/render.glb', metadata);
}

function fakeKtx2Loader() {
  const parsed = [];
  return {
    parsed,
    parse(buffer, onLoad) {
      parsed.push(buffer.byteLength);
      // The real loader transfers the buffer to its worker, which detaches it on this thread.
      structuredClone(buffer, { transfer: [buffer] });
      // A real transcode always resolves with a populated mipmap chain — an empty one would be
      // indistinguishable from a CPU-detached package texture (imageSourceDedupe treats empty
      // payloads as dead and re-decodes), so the fixture carries a real level.
      onLoad(new THREE.CompressedTexture([{ data: new Uint8Array(16), width: 4, height: 4 }], 4, 4));
    },
  };
}

test('an embedded KTX2 image goes straight to KTX2Loader.parse with the stock texture settings', async () => {
  const ktx2Loader = fakeKtx2Loader();
  const parser = fakeParser({
    ktx2Loader,
    images: [{ bufferView: 3, mimeType: 'image/ktx2', extras: { role: 'hull' } }],
    textures: [{ source: 0, sampler: 0, name: 'hull_basecolor', extensions: { KHR_texture_basisu: { source: 0 } } }],
    samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 33071, wrapT: 10497 }],
  });
  const plugin = new EmbeddedKtx2TexturePlugin(parser);

  const texture = await plugin.loadTexture(0);

  assert.ok(texture instanceof THREE.CompressedTexture);
  assert.deepEqual(parser.dependencyCalls, [['bufferView', 3]]);
  assert.deepEqual(ktx2Loader.parsed, [5], 'the transcoder received the bufferView bytes');
  assert.equal(parser.cachedBufferView(3).byteLength, 5, 'the parser-cached bufferView is not detached');
  assert.equal(texture.flipY, false);
  assert.equal(texture.name, 'hull_basecolor');
  assert.equal(texture.magFilter, THREE.LinearFilter);
  assert.equal(texture.minFilter, THREE.LinearMipmapLinearFilter);
  assert.equal(texture.wrapS, THREE.ClampToEdgeWrapping);
  assert.equal(texture.wrapT, THREE.RepeatWrapping);
  assert.equal(texture.generateMipmaps, false, 'compressed textures never generate mipmaps');
  assert.equal(texture.userData.mimeType, 'image/ktx2');
  assert.equal(texture.userData.role, 'hull');
  assert.deepEqual(parser.associations.get(texture), { textures: 0 });
  assert.equal(parser.delegated.length, 0, 'no Blob/object-URL stock path for embedded bytes');
});

test('texture and source caches behave like the stock parser', async () => {
  const ktx2Loader = fakeKtx2Loader();
  const parser = fakeParser({
    ktx2Loader,
    images: [{ bufferView: 1, mimeType: 'image/ktx2' }],
    textures: [
      { source: 0, sampler: 0, extensions: { KHR_texture_basisu: { source: 0 } } },
      { source: 0, sampler: 1, extensions: { KHR_texture_basisu: { source: 0 } } },
    ],
    samplers: [{}, { magFilter: 9728, minFilter: 9728 }],
  });
  const plugin = new EmbeddedKtx2TexturePlugin(parser);

  const first = plugin.loadTexture(0);
  assert.equal(plugin.loadTexture(0), first, 'same image and sampler share one texture promise');
  const [a, b] = await Promise.all([first, plugin.loadTexture(1)]);

  assert.deepEqual(ktx2Loader.parsed, [5], 'one image source is transcoded once');
  assert.notEqual(a, b, 'a second sampler gets a clone of the decoded source');
  assert.equal(b.magFilter, THREE.NearestFilter);
  assert.equal(b.minFilter, THREE.NearestFilter);
  assert.equal(a.minFilter, THREE.LinearMipmapLinearFilter);
});

test('banked hull paint gets a bounded grazing-angle filter without widening linear and nearest views', async () => {
  const parser = fakeParser({
    ktx2Loader: {
      parse(_buffer, onLoad) {
        const levels = [4, 2, 1].map(size => ({ data: new Uint8Array(16), width: size, height: size }));
        onLoad(new THREE.CompressedTexture(levels, 4, 4));
      },
    },
    images: [{ bufferView: 45, mimeType: 'image/ktx2' }],
    textures: [0, 0, 1, 0].map(sampler => ({ sampler, extensions: { KHR_texture_basisu: { source: 0 } } })),
    samplers: [{ magFilter: 9729, minFilter: 9987 }, { magFilter: 9728, minFilter: 9984 }],
  });
  parser.json.materials = [
    { pbrMetallicRoughness: { baseColorTexture: { index: 0 } }, normalTexture: { index: 1 } },
    { emissiveTexture: { index: 2 }, occlusionTexture: { index: 3 } },
    { pbrMetallicRoughness: { baseColorTexture: { index: 3 } } },
  ];
  const plugin = new EmbeddedKtx2TexturePlugin(parser);
  const paint = await plugin.loadTexture(0);
  assert.equal(paint.anisotropy, 2);
  assert.equal(paint.minFilter, THREE.LinearMipmapLinearFilter);
  for (const index of [1, 2, 3]) {
    const view = await plugin.loadTexture(index);
    assert.equal(view.anisotropy, 1);
    assert.equal(view.mipmaps.length, 3);
  }
  assert.equal(paint.anisotropy, 2);
  assert.ok(await plugin.loadTexture(0) === paint);
});

test('non-basisu textures, URI images and a missing loader follow the stock rules', async () => {
  const ktx2Loader = fakeKtx2Loader();
  const parser = fakeParser({
    ktx2Loader,
    images: [{ uri: 'hull.ktx2', mimeType: 'image/ktx2' }],
    textures: [
      { source: 0 },
      { source: 0, extensions: { KHR_texture_basisu: { source: 0 } } },
    ],
  });
  const plugin = new EmbeddedKtx2TexturePlugin(parser);

  assert.equal(plugin.loadTexture(0), null, 'textures without the extension are not ours');
  assert.equal(await plugin.loadTexture(1), 'stock-path', 'URI images keep the stock loader');
  assert.equal(parser.delegated[0].loader, ktx2Loader);

  const noLoader = new EmbeddedKtx2TexturePlugin(fakeParser({
    images: [{ bufferView: 0, mimeType: 'image/ktx2' }],
    textures: [{ source: 0, extensions: { KHR_texture_basisu: { source: 0 } } }],
  }));
  assert.equal(noLoader.loadTexture(0), null, 'optional extension without a loader falls back');
  const required = new EmbeddedKtx2TexturePlugin(fakeParser({
    extensionsRequired: ['KHR_texture_basisu'],
    images: [{ bufferView: 0, mimeType: 'image/ktx2' }],
    textures: [{ source: 0, extensions: { KHR_texture_basisu: { source: 0 } } }],
  }));
  assert.throws(() => required.loadTexture(0), /setKTX2Loader must be called/);
});

test('a failed embedded texture remains visible in the authored asset diagnostics', async () => {
  const { readFileSync } = await import('node:fs');
  const { GLTFLoader: VendoredGLTFLoader } = await import('../vendor/addons/loaders/GLTFLoader.js');
  const { MeshoptDecoder } = await import('three/addons/libs/meshopt_decoder.module.js');
  const { authoredTextureFailureDiagnostics, bindAuthoredRuntimeTable } = await import('../src/render/assetLoader.js');
  await MeshoptDecoder.ready;
  resetImageSourceDedupeForTests();
  const glb = readFileSync(new URL('../assets/ships/release/render-packages/ashline-dart/render.glb', import.meta.url));
  const loader = new VendoredGLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  loader.register(registerEmbeddedKtx2Textures);
  const verified = await verifiedAshlineResources();
  loader.register((parser) => {
    parser.verifiedExternalKtx2Resources = verified;
    parser.verifiedExternalKtx2SourceKeys = verified.sourceKeys;
    return { name: 'verified-probe' };
  });
  loader.setKTX2Loader({ parse(_bytes, _onLoad, onError) { onError(new Error('transcoder refused image')); } });

  // The real loader intentionally keeps the model alive when its image fails. This diagnostic
  // must report that degraded success instead of declaring the model fully textured.
  const gltf = await loader.parseAsync(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength), '');
  assert.ok(gltf.scene);
  const table = {
    bounds: { min: [-1, -1, -1], max: [1, 1, 1], size: [2, 2, 2], center: [0, 0, 0] },
    primitives: [], markers: [], materialProfiles: [], hidden: [],
  };
  const record = bindAuthoredRuntimeTable('ashline-dart.glb', gltf, null, table, { entries: [] });
  assert.ok(record.report.textureFailures.length > 0);
  assert.match(record.report.textureFailures[0].message, /transcoder refused image/);
  assert.match(record.report.textureFailures[0].source, /_shared\/images\/[a-f0-9]{64}\.ktx2/);

  const task = Promise.resolve(record);
  task.sfSettledRecord = record;
  const runtime = { assets: new Map([['ashline-dart.glb::hull', task], ['pending::hull', Promise.resolve()]]) };
  const failures = authoredTextureFailureDiagnostics(runtime);
  assert.equal(failures.length, record.report.textureFailures.length);
  assert.equal(failures[0].key, 'ashline-dart.glb::hull');
  assert.match(failures[0].message, /transcoder refused image/);
  runtime.assets.delete('ashline-dart.glb::hull');
  assert.deepEqual(authoredTextureFailureDiagnostics(runtime), [], 'evicted assets do not leave stale failures');
});

test('preverified external KTX2 bytes use the existing transcoder and texture-source dedupe path', async () => {
  resetImageSourceDedupeForTests();
  const payload = new Uint8Array([0xab, 0x4b, 0x54, 0x58, 4, 5, 6]);
  const ktx2Loader = fakeKtx2Loader();
  let transcodes = 0;
  ktx2Loader.parse = (buffer, onLoad) => {
    transcodes++;
    assert.deepEqual([...new Uint8Array(buffer)], [...payload]);
    structuredClone(buffer, { transfer: [buffer] });
    onLoad(new THREE.CompressedTexture([{ data: new Uint8Array(16), width: 4, height: 4 }], 4, 4));
  };
  const sha256 = createHash('sha256').update(payload).digest('hex');
  const mimeType = 'image/ktx2';
  const uri = `../_shared/images/${sha256}.ktx2`;
  const metadata = { assetId: 'fixture', render: { resources: [{ uri, sha256, bytes: payload.length, mimeType }] } };
  const fetchImpl = async () => ({ ok: true, arrayBuffer: async () => payload.slice().buffer });
  const load = async (packageKey) => {
    const parser = fakeParser({
      ktx2Loader,
      images: [{ uri, mimeType, extras: { shared: true } }],
      textures: [{ name: 'sharedAtlas', sampler: 0, extensions: { KHR_texture_basisu: { source: 0 } } }],
      samplers: [{ magFilter: 9728, minFilter: 9728, wrapS: 33071, wrapT: 33648 }],
    });
    parser.verifiedExternalKtx2Resources = await fetchVerifiedRenderResources(
      fetchImpl, `https://game.test/packages/${packageKey}/render.glb`, metadata,
    );
    const texture = await new EmbeddedKtx2TexturePlugin(parser).loadTexture(0);
    assert.deepEqual([...parser.verifiedExternalKtx2Resources.get(uri)], [...payload]);
    assert.equal(parser.verifiedExternalKtx2Resources.sourceKeys.get(uri),
      `sha256:${sha256}:${payload.length}:${mimeType}`,
      'the loader-verified identity travels with the bytes');
    return texture;
  };
  const texture = await load('first');
  assert.equal((await load('second')).source, texture.source);
  assert.equal(texture.name, 'sharedAtlas');
  assert.equal(texture.magFilter, THREE.NearestFilter);
  assert.equal(texture.wrapS, THREE.ClampToEdgeWrapping);
  assert.equal(texture.wrapT, THREE.MirroredRepeatWrapping);
  assert.equal(texture.userData.shared, true);
  assert.equal(transcodes, 1);
  assert.equal(imageSourceDedupeStats().digests, 0, 'verified payloads keep their SHA-256 source key');
});

test('registered on the vendored GLTFLoader it replaces the built-in KHR_texture_basisu handler', async () => {
  const loader = new GLTFLoader();
  loader.register(registerEmbeddedKtx2Textures);
  loader.register(registerEmbeddedKtx2Textures);
  assert.equal(
    loader.pluginCallbacks.filter((callback) => callback === registerEmbeddedKtx2Textures).length,
    1,
    'repeated registration from each runtime is de-duplicated',
  );
  const gltf = await loader.parseAsync(JSON.stringify({ asset: { version: '2.0' } }), '');
  assert.ok(
    gltf.parser.plugins.KHR_texture_basisu instanceof EmbeddedKtx2TexturePlugin,
    'the parser resolves KHR_texture_basisu to this plugin',
  );
});

test('a plain bufferView is sliced once straight off the GLB body, without touching the bufferView cache', async () => {
  const ktx2Loader = fakeKtx2Loader();
  const body = new Uint8Array(64);
  for (let i = 0; i < body.length; i += 1) body[i] = (i * 7 + 3) & 0xff;
  const parser = fakeParser({
    ktx2Loader,
    images: [{ bufferView: 1, mimeType: 'image/ktx2' }],
    textures: [{ source: 0, extensions: { KHR_texture_basisu: { source: 0 } } }],
  });
  parser.json.bufferViews = [
    { buffer: 0, byteOffset: 0, byteLength: 8 },
    { buffer: 0, byteOffset: 17, byteLength: 21 },
  ];
  const received = [];
  ktx2Loader.parse = (buffer, onLoad) => {
    received.push(new Uint8Array(buffer.slice(0)));
    structuredClone(buffer, { transfer: [buffer] });
    onLoad(new THREE.CompressedTexture([], 4, 4));
  };
  parser.getDependency = (type, index) => {
    parser.dependencyCalls.push([type, index]);
    assert.equal(type, 'buffer', 'only the binary body is requested');
    return Promise.resolve(body.buffer);
  };

  await new EmbeddedKtx2TexturePlugin(parser).loadTexture(0);

  assert.deepEqual(parser.dependencyCalls, [['buffer', 0]]);
  assert.deepEqual(received, [body.slice(17, 38)], 'the transcoder gets exactly body[byteOffset, byteOffset + byteLength)');
  assert.equal(body.buffer.byteLength, 64, 'the parser-cached GLB body is not detached');
});

test('extension-decoded bufferViews keep the parser bufferView path and its copy', async () => {
  const ktx2Loader = fakeKtx2Loader();
  const parser = fakeParser({
    ktx2Loader,
    images: [{ bufferView: 0, mimeType: 'image/ktx2' }],
    textures: [{ source: 0, extensions: { KHR_texture_basisu: { source: 0 } } }],
  });
  parser.json.bufferViews = [
    { buffer: 0, byteLength: 5, extensions: { EXT_meshopt_compression: { buffer: 1, byteLength: 5 } } },
  ];

  await new EmbeddedKtx2TexturePlugin(parser).loadTexture(0);

  assert.deepEqual(parser.dependencyCalls, [['bufferView', 0]]);
  assert.deepEqual(ktx2Loader.parsed, [5]);
  assert.equal(parser.cachedBufferView(0).byteLength, 5, 'the parser-cached bufferView is not detached');
});

test('real render package: loader-verified shared KTX2 bytes go straight to the transcoder', async () => {
  // This real package carries only KTX2 images (now externalized to shared files), so the
  // Node fixture exercises this plugin without a browser image loader for unrelated materials.
  const glbUrl = new URL('../assets/ships/release/render-packages/ashline-dart/render.glb', import.meta.url);
  const glb = readFileSync(glbUrl);
  const { MeshoptDecoder } = await import('three/addons/libs/meshopt_decoder.module.js');
  await MeshoptDecoder.ready;

  resetImageSourceDedupeForTests();
  const seen = [];
  const ktx2Loader = {
    parse(buffer, onLoad) {
      seen.push(new Uint8Array(buffer.slice(0)));
      structuredClone(buffer, { transfer: [buffer] });
      onLoad(new THREE.CompressedTexture([{ data: new Uint8Array(16), width: 4, height: 4 }], 4, 4));
    },
  };
  const verified = await verifiedAshlineResources();
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  loader.register(registerEmbeddedKtx2Textures);
  loader.register((parser) => {
    parser.verifiedExternalKtx2Resources = verified;
    parser.verifiedExternalKtx2SourceKeys = verified.sourceKeys;
    return { name: 'verified-probe' };
  });
  loader.setKTX2Loader(ktx2Loader);
  const ab = glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength);
  await loader.parseAsync(ab, '');
  assert.ok(seen.length > 0, 'the package carries KTX2 images');
  assert.equal(imageSourceDedupeStats().digests, 1,
    'only the one remaining embedded image hashes; verified shared maps use carried identity');
  for (const bytes of seen) {
    assert.deepEqual([...bytes.subarray(0, 12)],
      [0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a],
      'each transcoder input starts with the KTX2 identifier');
  }
});

test('on the vendored loader (#168 in-place GLB body) verified bytes reach the transcoder without materializing the body', async () => {
  const { GLTFLoader: VendoredGLTFLoader } = await import('../vendor/addons/loaders/GLTFLoader.js');
  const glb = readFileSync(new URL('../assets/ships/release/render-packages/ashline-dart/render.glb', import.meta.url));
  const { MeshoptDecoder } = await import('three/addons/libs/meshopt_decoder.module.js');
  await MeshoptDecoder.ready;

  async function collect(Loader) {
    resetImageSourceDedupeForTests();
    const seen = [];
    let parser = null;
    const loader = new Loader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    loader.register(registerEmbeddedKtx2Textures);
    const verified = await verifiedAshlineResources();
    loader.register((p) => {
      parser = p;
      p.verifiedExternalKtx2Resources = verified;
      p.verifiedExternalKtx2SourceKeys = verified.sourceKeys;
      return { name: 'ktx2-168-probe' };
    });
    loader.setKTX2Loader({
      parse(buffer, onLoad) {
        seen.push(Buffer.from(buffer.slice(0)).toString('base64'));
        structuredClone(buffer, { transfer: [buffer] });
        onLoad(new THREE.CompressedTexture([{ data: new Uint8Array(16), width: 4, height: 4 }], 4, 4));
      },
    });
    await loader.parseAsync(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength), '');
    return { seen: seen.sort(), binary: parser.extensions.KHR_binary_glTF };
  }
  // Both loaders must hand identical verified bytes to the transcoder.
  const stock = await collect(GLTFLoader);
  const vendored = await collect(VendoredGLTFLoader);
  assert.ok(stock.seen.length > 0);
  assert.deepEqual(vendored.seen, stock.seen);
  assert.equal(vendored.binary._body, null, 'the GLB body is never copied out');
});
