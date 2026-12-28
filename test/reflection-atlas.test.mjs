import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { checkAtlas } from '../scripts/bake-reflection-atlas.mjs';
import { admitReflectionTexture, textureGpuResident } from '../src/render/residencyManager.js';
import { loadReflectionAtlas, reflectionTarget } from '../src/render/reflectionAtlas.js';
import { sameEnvironmentProgramShape } from '../src/render/partsLibrary.js';
import { IBL_PMREM_CUBE_SIZE } from '../src/render/foundryEnvironment.js';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const read = suffix => readFileSync(new URL('../assets/background/env/deep_space_2k.cube.' + suffix, import.meta.url));
const manifest = JSON.parse(read('json'));

test('the shipping atlas samples the same CubeUV lattice as the live reflection generator', async () => {
  assert.deepEqual(checkAtlas(), manifest);
  const paths = [];
  const source = await loadReflectionAtlas(T, async url => {
    paths.push(url.slice(url.indexOf('/assets/')));
    return new Response(read(paths.length === 1 ? 'json' : 'bin'));
  });
  assert.deepEqual(paths, [
    '/assets/background/env/deep_space_2k.cube.json',
    '/assets/background/env/deep_space_2k.cube.bin?v=' + manifest.sha256,
  ]);
  assert.ok(source?.isDataTexture);
  const { data, width, height } = source.image;
  assert.ok(data instanceof Uint32Array);
  assert.equal(sha(data), manifest.rawSha256);
  assert.equal(width, IBL_PMREM_CUBE_SIZE * 3);
  assert.equal(height, IBL_PMREM_CUBE_SIZE * 4);
  assert.equal(data.byteLength, width * height * 4);
  assert.equal(source.type, T.UnsignedInt5999Type);
  assert.equal(source.format, T.RGBFormat);
  assert.equal(source.flipY, false);
  assert.equal(source.generateMipmaps, false);
  assert.equal(source.minFilter, T.LinearFilter);
  assert.equal(source.magFilter, T.LinearFilter);
  const pmrem = new T.WebGLRenderTarget(width, height, {
    type: T.HalfFloatType, mapping: T.CubeUVReflectionMapping, colorSpace: T.LinearSRGBColorSpace,
  });
  assert.ok(sameEnvironmentProgramShape(pmrem.texture, source));
  const uploads = [], retired = [];
  const upload = map => {
    uploads.push(map);
    map.addEventListener('dispose', () => retired.push(map));
  };
  assert.equal(reflectionTarget(T, pmrem.texture, upload), null);
  const first = reflectionTarget(T, source, upload);
  const restored = reflectionTarget(T, source, upload);
  assert.deepEqual(uploads, [first.texture, restored.texture]);
  assert.notEqual(first.texture.source, restored.texture.source);
  assert.equal(first.texture.image.data, data);
  assert.equal(restored.texture.image.data, data);
  assert.equal(restored.texture.userData.sfFoundryIbl, true);
  first.dispose();
  assert.deepEqual(retired, [first.texture]);
  restored.dispose();
  pmrem.dispose();
  source.dispose();
});

test('an incomplete or stale upload cannot be published as the environment', () => {
  let epoch = { isContextLost: () => false };
  const texture = new T.DataTexture(new Uint32Array(1), 1, 1, T.RGBFormat, T.UnsignedInt5999Type);
  texture.needsUpdate = true;
  const renderer = { getContext: () => epoch, properties: new WeakMap(), initTexture() {} };
  const upload = () => admitReflectionTexture(renderer, texture);
  assert.throws(upload, /upload missing/);
  renderer.properties.set(texture, { __webglTexture: {}, __version: texture.version - 1 });
  assert.throws(upload, /upload missing/);
  assert.equal(textureGpuResident(texture, renderer), false);
  renderer.properties.get(texture).__version = texture.version;
  upload();
  assert.equal(textureGpuResident(texture, renderer), true);
  renderer.properties = new WeakMap();
  assert.equal(textureGpuResident(texture, renderer), false);
  renderer.initTexture = () => { epoch = { isContextLost: () => false }; };
  assert.throws(upload, /context changed/);
  assert.equal(textureGpuResident(texture, renderer), false);
  texture.dispose();
});

test('stale revisions and invalid layouts stop before downloading any pixels', async () => {
  for (const change of [{ revision: '0' }, { height: 512 }, { pixelFormat: 'rgba8' },
    { rawBytes: 64 }, { payloadBytes: 0 }, { payloadBytes: 20000000 }, { sha256: '123' }]) {
    let reads = 0;
    const atlas = await loadReflectionAtlas(T, async () => {
      reads++;
      return Response.json({ ...manifest, ...change });
    });
    assert.equal(atlas, null);
    assert.equal(reads, 1);
  }
});

test('unavailable, corrupt, short or oversized maps select the live bake', async () => {
  assert.equal(await loadReflectionAtlas(T, async () => { throw new Error('offline'); }), null);
  const tiny = gzipSync(Buffer.alloc(64));
  for (const [bytes, hash] of [
    [tiny, '0'.repeat(64)], [Buffer.from('not gzip')], [tiny],
    [gzipSync(Buffer.alloc(manifest.rawBytes + 4))],
  ]) {
    let reads = 0;
    const atlas = await loadReflectionAtlas(T, async url => {
      reads++;
      return url.includes('.cube.json')
        ? Response.json({ ...manifest, sha256: hash || sha(bytes), payloadBytes: bytes.length })
        : new Response(bytes);
    });
    assert.equal(atlas, null);
    assert.equal(reads, 2);
  }
});
