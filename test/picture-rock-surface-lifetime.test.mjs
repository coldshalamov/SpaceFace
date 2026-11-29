import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { WorkerPool } from 'three/addons/utils/WorkerPool.js';
import {
  createOwnedRockSurfaceLibrary, getReadyRockSurfaceTextures, ROCK_SURFACE_ASSETS,
} from '../src/render/rockSurfaceLibrary.js';
import { createVisualFactory } from '../src/render/visualFactory.js';
import { loadPictureImageTexture } from '../src/render/worker/pictureImageTexture.js';

test('worker rock surfaces use the authored KTX2 siblings with independent texture lifetimes', async t => {
  const workerProperty = Object.getOwnPropertyDescriptor(globalThis, 'Worker');
  Object.defineProperty(globalThis, 'Worker', { configurable: true, value: class {} });
  t.after(() => {
    if (workerProperty) Object.defineProperty(globalThis, 'Worker', workerProperty);
    else delete globalThis.Worker;
  });
  const seen = [];
  const compressedBytes = new WeakMap();
  const rasterUrls = [];
  let compressedFetchStarted;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(options.signal.aborted, false);
    seen.push(url);
    if (compressedFetchStarted) {
      return new Promise((_resolve, reject) => {
        options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true });
        compressedFetchStarted.resolve();
      });
    }
    return {
      ok: url !== `${ROCK_SURFACE_ASSETS.normal}.ktx2`,
      async arrayBuffer() {
        const bytes = new ArrayBuffer(4);
        compressedBytes.set(bytes, url);
        return bytes;
      },
    };
  });
  const texturesByBytes = new WeakMap();
  t.mock.method(KTX2Loader.prototype, 'parse', (bytes, resolve) => {
    assert.ok(compressedBytes.has(bytes));
    let texture = texturesByBytes.get(bytes);
    if (!texture) {
      texture = new THREE.CompressedTexture([], 1024, 1024);
      texturesByBytes.set(bytes, texture);
    }
    resolve(texture);
  });
  const release = t.mock.method(WorkerPool.prototype, 'dispose');
  const uploads = [];
  const renderer = { extensions: { has: extension => extension === 'WEBGL_compressed_texture_s3tc' },
    initTexture: texture => uploads.push(texture) };
  const raster = async url => {
    rasterUrls.push(url);
    return new THREE.Texture();
  };
  const previous = createOwnedRockSurfaceLibrary(renderer, raster);
  const replacement = createOwnedRockSurfaceLibrary(renderer, raster);
  try {
    const [first, second] = await Promise.all([previous.preload(), replacement.preload()]);
    assert.deepEqual(seen.sort(), Object.values(ROCK_SURFACE_ASSETS).flatMap(url => [`${url}.ktx2`, `${url}.ktx2`]).sort());
    assert.deepEqual(rasterUrls, [ROCK_SURFACE_ASSETS.normal, ROCK_SURFACE_ASSETS.normal]);
    assert.equal(release.mock.callCount(), 1, 'the scene releases its temporary loader lease');
    assert.equal(uploads.length, 6);
    for (const maps of [first, second]) {
      assert.equal(maps.baseColor.colorSpace, THREE.SRGBColorSpace);
      assert.equal(maps.baseColor.isCompressedTexture, true);
      assert.equal(maps.baseColor.generateMipmaps, false);
      assert.equal(maps.normal.generateMipmaps, true);
      assert.equal(maps.orm.isCompressedTexture, true);
      assert.equal(maps.orm.channel, 0);
    }
    for (const key of Object.keys(first)) assert.notEqual(first[key], second[key]);
    let sharedDisposals = 0;
    second.baseColor.addEventListener('dispose', () => sharedDisposals++);
    previous.dispose();
    assert.equal(sharedDisposals, 0);
    replacement.dispose();
    assert.equal(sharedDisposals, 1);

    compressedFetchStarted = Promise.withResolvers();
    const retiring = createOwnedRockSurfaceLibrary(renderer, raster);
    const preload = retiring.preload();
    await compressedFetchStarted.promise;
    retiring.dispose();
    await assert.rejects(preload, { name: 'AbortError' });
    assert.equal(retiring.textures, null);
    assert.equal(rasterUrls.length, 2, 'abort cannot start raster fallback');
    assert.equal(release.mock.callCount(), 2);
  } finally {
    previous.dispose();
    replacement.dispose();
  }
});

test('a replacement scene owns fresh rock maps and materials while the retired decode unwinds', async () => {
  const closed = new Map();
  let finishOld;
  const oldDecode = new Promise(resolve => { finishOld = resolve; });
  const oldStarted = Promise.withResolvers();
  let oldLoads = 0;
  const renderer = { initTexture() {} };
  const fakeLoad = async (url, isOld) => {
    const texture = new THREE.Texture();
    texture.addEventListener('dispose', () => {
      const key = `${isOld}:${url}`;
      closed.set(key, (closed.get(key) ?? 0) + 1);
    });
    if (isOld) {
      if (++oldLoads === Object.keys(ROCK_SURFACE_ASSETS).length) oldStarted.resolve();
      await oldDecode;
    }
    return texture;
  };
  const previous = createOwnedRockSurfaceLibrary(renderer, url => fakeLoad(url, true));
  const replacement = createOwnedRockSurfaceLibrary(renderer, url => fakeLoad(url, false));
  const retiring = previous.preload();
  await oldStarted.promise;
  previous.dispose();
  const maps = await replacement.preload();
  const factory = createVisualFactory({ rockSurfaceLibrary: replacement });
  const rock = factory.build({ id: 7, type: 'asteroid', radius: 10, data: { typeId: 'ast_common_rock' } });
  const material = rock.userData.asteroidBody.material;
  assert.equal(material.map, maps.baseColor);
  assert.equal(material.normalMap, maps.normal);
  assert.equal(material.aoMap, maps.orm);
  assert.equal(material.name, 'SF_CommonRock_GeologicalPBR_v5');
  assert.equal(getReadyRockSurfaceTextures(), null);
  finishOld();
  await assert.rejects(retiring, { name: 'AbortError' });
  assert.equal(previous.textures, null);
  assert.equal(replacement.textures, maps);
  for (const url of Object.values(ROCK_SURFACE_ASSETS)) {
    assert.equal(closed.get(`true:${url}`), 1);
    assert.equal(closed.get(`false:${url}`), undefined);
  }
  let materialDisposals = 0;
  material.addEventListener('dispose', () => materialDisposals++);
  factory.disposeOwnedRockMaterials();
  factory.disposeOwnedRockMaterials();
  replacement.dispose();
  replacement.dispose();
  assert.equal(materialDisposals, 1);
  for (const url of Object.values(ROCK_SURFACE_ASSETS)) assert.equal(closed.get(`false:${url}`), 1);
});

test('a failed raster map closes both successful decode bitmaps without publishing or uploading', async t => {
  const closed = [];
  let uploads = 0;
  t.mock.method(globalThis, 'fetch', async url => ({
    ok: url !== ROCK_SURFACE_ASSETS.normal, status: 404,
    blob: async () => url,
  }));
  const existingCreateImageBitmap = globalThis.createImageBitmap;
  globalThis.createImageBitmap = async url => ({ close() { closed.push(url); } });
  t.after(() => {
    if (existingCreateImageBitmap === undefined) delete globalThis.createImageBitmap;
    else globalThis.createImageBitmap = existingCreateImageBitmap;
  });
  const library = createOwnedRockSurfaceLibrary({ initTexture() { uploads++; } }, loadPictureImageTexture);
  await assert.rejects(library.preload(), /404/);
  library.dispose();
  assert.equal(library.textures, null);
  assert.equal(uploads, 0);
  assert.deepEqual(closed.sort(), [ROCK_SURFACE_ASSETS.baseColor, ROCK_SURFACE_ASSETS.orm].sort());
});
