import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { prepareStartupGpuResidency } from '../src/render/residencyManager.js';

function replace(t, key, value) {
  const before = Object.getOwnPropertyDescriptor(globalThis, key);
  Object.defineProperty(globalThis, key, { configurable: true, value });
  t.after(() => {
    if (before) Object.defineProperty(globalThis, key, before);
    else delete globalThis[key];
  });
}

test('the opening rock set starts raster decodes together and survives a context restore without duplicate uploads', async t => {
  const rock = await import('../src/render/rockSurfaceLibrary.js?opening-bitmaps');
  const pending = [], closed = [], uploaded = [];
  let tick = 0;
  replace(t, 'scheduler', { async yield() { ++tick; } });
  replace(t, 'fetch', async url => ({ ok: true, blob: async () => new Blob([url]) }));
  replace(t, 'OffscreenCanvas', class Canvas {
    getContext(type) {
      if (type === 'bitmaprenderer') return {
        transferFromImageBitmap: image => { this.pixels = image.source; },
      };
      return null;
    }
  });
  replace(t, 'createImageBitmap', (blob, options) => new Promise(resolve => {
    pending.push({ blob, options, resolve });
  }));
  const gl = { isContextLost: () => false };
  const renderer = {
    getContext: () => gl, properties: new WeakMap(),
    initTexture(texture) {
      uploaded.push({ texture, tick });
      this.properties.set(texture, { __webglTexture: {}, __version: texture.version });
    },
  };
  const request = rock.preloadRockSurfaceLibrary(renderer, { ktx2: false });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(pending.length, 3);
  assert.equal(rock.getReadyRockSurfaceTextures(), null);
  assert.equal(uploaded.length, 0);
  for (const { blob, options, resolve } of pending.reverse()) {
    assert.deepEqual(options, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    const source = await blob.text();
    resolve({ width: 16, height: 16, source, close: () => closed.push(source) });
  }
  const textures = Object.values(await request);
  assert.deepEqual(uploaded.map(u => u.texture), textures);
  assert.equal(new Set(uploaded.map(u => u.tick)).size, 3, 'each map yields before upload');
  assert.deepEqual(closed.sort(), Object.values(rock.ROCK_SURFACE_ASSETS).sort());
  assert.deepEqual(textures.map(t => t.image.pixels), Object.values(rock.ROCK_SURFACE_ASSETS));
  assert.ok(textures.every(t => t.flipY), 'the canvas, like the ordinary raster, gets the WebGL flip');
  await prepareStartupGpuResidency(renderer, [], { textures, includeGeometry: false });
  assert.equal(uploaded.length, 3, 'the scene census reuses the opening upload');
  renderer.properties = new WeakMap();
  await prepareStartupGpuResidency(renderer, [], { textures, includeGeometry: false, adoptCurrentTextureUploads: true });
  assert.equal(uploaded.length, 6);
  assert.deepEqual(textures.map(t => t.image.pixels), Object.values(rock.ROCK_SURFACE_ASSETS));
});

test('a compressed surface does not decode twice and unavailable bitmap contexts use the ordinary image loader', async t => {
  const rock = await import('../src/render/rockSurfaceLibrary.js?opening-webkit');
  const compressed = new THREE.CompressedTexture();
  const raster = [];
  replace(t, 'createImageBitmap', () => assert.fail('unsupported bitmap sink'));
  replace(t, 'OffscreenCanvas', class { getContext() { return null; } });
  t.mock.method(THREE.TextureLoader.prototype, 'loadAsync', async url => {
    raster.push(url);
    return new THREE.Texture();
  });
  const maps = await rock.preloadRockSurfaceLibrary(null, {
    loadCompressedTexture: async url => url.endsWith('basecolor.png.ktx2') ? compressed : null,
  });
  assert.equal(maps.baseColor, compressed);
  assert.deepEqual(raster, [rock.ROCK_SURFACE_ASSETS.normal, rock.ROCK_SURFACE_ASSETS.orm]);
});
