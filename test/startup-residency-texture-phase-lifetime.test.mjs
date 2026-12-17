import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import {
  createPackageDetachManifest,
  detachPackageTexture,
  isPackageTextureDetached,
  measureLivePackageCpuPayloads,
  rehydrateDetachedTextures,
  resetPackageDetachManifestsForTests,
  retainPresentedTextureLeases,
} from '../src/render/packageCpuDetach.js';
import { prepareStartupGpuResidency } from '../src/render/residencyManager.js';
import { bankTextureEntryFor, isBankTextureDetached } from '../src/render/textureBank.js';

function fixture(count = 1) {
  resetPackageDetachManifestsForTests();
  const textures = Array.from({ length: count }, () => {
    const texture = new THREE.DataTexture(new Uint8Array(4 * 1024 * 1024), 1024, 1024);
    texture.needsUpdate = true;
    return texture;
  });
  const root = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({
    map: textures[0], normalMap: textures[1] || null,
  }));
  createPackageDetachManifest({ contentHash: 'texture-phase-lifetime', resources: textures }, {
    redecode: async () => { throw new Error('unexpected decode'); },
    collectResources: value => value.resources,
  });
  const renderer = {
    initTexture(texture) {
      assert.equal(texture.source.data.data.byteLength, 4 * 1024 * 1024,
        'the queued texture upload must retain its original payload');
    },
    getRenderTarget() { return null; },
    setRenderTarget() {},
    render() {},
  };
  const options = { yieldToMain: async () => {}, paceQueue: async () => {} };
  return { textures, root, renderer, options };
}

function dormantFlipbook() {
  resetPackageDetachManifestsForTests();
  const url = 'https://game.invalid/assets/fx/sprites/shock_ring_sheet.png';
  const image = { [Symbol.toStringTag]: 'HTMLImageElement', src: url, width: 4, height: 4 };
  const texture = new THREE.Texture(image);
  texture.name = 'sf-flipbook:ring';
  texture.userData.spacefaceFlipbook = true;
  texture.needsUpdate = true;
  const geometry = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry());
  geometry.instanceCount = 0;
  const root = new THREE.Mesh(geometry, new THREE.ShaderMaterial({ uniforms: { uSheet: { value: texture } } }));
  root.visible = false;
  const renderer = {
    properties: new WeakMap(),
    initTexture(value) {
      assert.ok(value.source.data, 'startup and restoration submit a valid decoded image');
      this.properties.set(value, { __webglTexture: {}, __version: value.version });
    },
  };
  const options = { includeGeometry: false, yieldToMain: async () => {}, paceQueue: async () => {} };
  return { url, image, texture, root, renderer, options };
}

test('startup releases the uploaded dormant flipbook and context recovery reloads it by URL', async (t) => {
  const { url, image, texture, root, renderer, options } = dormantFlipbook();
  const loads = [];
  const beforeImage = Object.getOwnPropertyDescriptor(globalThis, 'Image');
  class FakeImage {
    get [Symbol.toStringTag]() { return 'HTMLImageElement'; }
    set src(value) {
      this.url = value;
      this.width = this.height = 4;
      loads.push(value);
      this.onload();
    }
    get src() { return this.url; }
  }
  Object.defineProperty(globalThis, 'Image', { value: FakeImage, configurable: true });
  t.after(() => {
    if (beforeImage) Object.defineProperty(globalThis, 'Image', beforeImage);
    else delete globalThis.Image;
  });

  const releaseExternal = retainPresentedTextureLeases([texture]);
  let first;
  try {
    first = await prepareStartupGpuResidency(renderer, root, options);
    assert.equal(texture.source.data, image, 'another upload owner can still read the image');
  } finally { releaseExternal(); }
  assert.equal(first.textures, 1);
  const current = await prepareStartupGpuResidency(renderer, root, options);
  assert.equal(current.uploads.length, 0, 'releasing the decoded image requires no second upload');
  assert.equal(root.visible, false);
  assert.equal(root.geometry.instanceCount, 0);
  assert.equal(texture.source.data, null);
  assert.equal(isPackageTextureDetached(texture), true);
  const bankEntry = bankTextureEntryFor(texture);
  assert.ok(bankEntry, 'the static image source is registered in the texture bank');
  assert.equal(bankEntry.staticUrl, url);
  assert.equal(isBankTextureDetached(texture), true);
  assert.deepEqual(loads, []);

  renderer.properties = new WeakMap();
  const restored = await rehydrateDetachedTextures([texture]);
  assert.equal(restored.textures, 1);
  assert.deepEqual(loads, [url]);
  assert.equal(texture.source.data.src, url);
  assert.equal(isBankTextureDetached(texture), false, 'bank restore clears the released state');
  const reupload = await prepareStartupGpuResidency(renderer, root, { ...options, ignoreResidentStamps: true });
  assert.equal(reupload.textures, 1);
  assert.equal(texture.source.data, null);
});

test('startup keeps a dormant sheet when only another renderer or an old or failed upload can vouch for it', async () => {
  for (const defect of ['different renderer', 'stale version', 'missing handle', 'failed upload']) {
    const { image, texture, root, renderer, options } = dormantFlipbook();
    const otherRenderer = { properties: new WeakMap() };
    const uploadError = new Error('failed flipbook upload');
    renderer.initTexture = value => {
      const target = defect === 'different renderer' ? otherRenderer : renderer;
      target.properties.set(value, {
        __webglTexture: defect === 'missing handle' ? null : {},
        __version: value.version - (defect === 'stale version' ? 1 : 0),
      });
      if (defect === 'failed upload') throw uploadError;
    };
    const completion = prepareStartupGpuResidency(renderer, root, options);
    if (defect === 'failed upload') await assert.rejects(completion, error => error === uploadError);
    else await completion;
    assert.equal(texture.source.data, image, defect);
    assert.equal(isPackageTextureDetached(texture), false, defect);
  }
});

test('completed texture payloads release before the texture-free geometry proxy', async () => {
  const { textures, root, renderer, options } = fixture();
  let geometryDraws = 0;
  let uploadCalls = 0;
  const upload = renderer.initTexture;
  renderer.initTexture = texture => { uploadCalls++; upload(texture); };
  renderer.render = scene => {
    geometryDraws++;
    assert.ok(scene.children.length > 0);
    assert.ok(scene.children.every(object => !object.material.map));
    assert.equal(isPackageTextureDetached(textures[0]), true);
    assert.equal(measureLivePackageCpuPayloads([{ textures, geometries: [] }]).liveCpuBufferBytes, 0);
  };
  options.yieldToMain = async () => {
    if (uploadCalls === 0) {
      assert.equal(detachPackageTexture(textures[0]), false,
        'a competing detach must not empty a queued texture upload');
    }
  };
  const result = await prepareStartupGpuResidency(renderer, root, options);
  assert.equal(uploadCalls, 1);
  assert.equal(geometryDraws, 1);
  assert.equal(result.geometryResidency.drawables, 1);
  assert.equal(result.uploads.length, 1);
});

test('the texture phase releases only its own lease before geometry', async () => {
  const { textures, root, renderer, options } = fixture();
  const releaseExternal = retainPresentedTextureLeases(textures);
  let geometryDraws = 0;
  renderer.render = () => {
    geometryDraws++;
    assert.equal(isPackageTextureDetached(textures[0]), false);
    assert.equal(detachPackageTexture(textures[0]), false);
    assert.equal(textures[0].source.data.data.byteLength, 4 * 1024 * 1024);
  };
  try {
    await prepareStartupGpuResidency(renderer, root, options);
    assert.equal(geometryDraws, 1);
    assert.equal(detachPackageTexture(textures[0]), false, 'the external owner still holds its lease');
  } finally { releaseExternal(); }
  assert.equal(detachPackageTexture(textures[0]), true, 'no phase lease remains after external release');
});

test('a real texture upload failure preserves its error and only detaches completed uploads', async () => {
  const { textures, root, renderer, options } = fixture(2);
  const error = new Error('texture upload failed');
  const upload = renderer.initTexture;
  renderer.initTexture = texture => {
    upload(texture);
    if (texture === textures[1]) throw error;
  };
  renderer.render = () => assert.fail('geometry must not run after a texture failure');
  await assert.rejects(prepareStartupGpuResidency(renderer, root, options), value => value === error);
  assert.equal(isPackageTextureDetached(textures[0]), true);
  assert.equal(isPackageTextureDetached(textures[1]), false, 'a failed upload has no residency proof');
  assert.equal(detachPackageTexture(textures[1]), true, 'the failed pass released its own lease');
});

test('a geometry failure preserves its error after completed texture payloads release', async () => {
  const { textures, root, renderer, options } = fixture();
  const error = new Error('geometry upload failed');
  renderer.render = () => {
    assert.equal(isPackageTextureDetached(textures[0]), true);
    throw error;
  };
  await assert.rejects(prepareStartupGpuResidency(renderer, root, options), value => value === error);
  assert.equal(isPackageTextureDetached(textures[0]), true);
});
