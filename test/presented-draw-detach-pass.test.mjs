import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { createUnreadyDrawableGuard } from '../src/render/pipelineReadiness.js';
import { resetImageSourceDedupeForTests } from '../src/render/imageSourceDedupe.js';
import { claimSharedImageTexture, sharedImageTextureFor } from '../src/render/textureBank.js';
import {
  createPackageDetachManifest,
  createStaticImageDetachManifest,
  detachPackageGeometry,
  detachPackageTexture,
  noteOrientationDetachedHold,
  preparePresentedDraw,
  presentedDetachRehydrateInFlight,
  rehydrateDetachedTextures,
  resetPackageDetachManifestsForTests,
} from '../src/render/packageCpuDetach.js';

const textureSlots = [
  'map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap',
  'lightMap', 'bumpMap', 'displacementMap', 'alphaMap',
];

test('ordinary presented draws inspect each bound texture slot once', () => {
  let slotReads = 0;
  const material = { userData: {} };
  for (const slot of textureSlots) {
    Object.defineProperty(material, slot, {
      get() { slotReads += 1; return null; },
    });
  }
  let draws = 0;
  const renderer = {
    properties: new Map(),
    info: { programs: [] },
    renderBufferDirect() { draws += 1; return 'drawn'; },
  };
  createUnreadyDrawableGuard(renderer);
  assert.equal(renderer.renderBufferDirect(null, null, null, material, null, null), 'drawn');
  assert.equal(draws, 1);
  assert.equal(slotReads, textureSlots.length, 'one safety pass per presented draw');
});

function compressedTexture() {
  const texture = new THREE.CompressedTexture(
    [{ data: new Uint8Array(16), width: 4, height: 4 }], 4, 4,
  );
  texture.needsUpdate = true;
  return texture;
}

function compressedArrayTexture() {
  const texture = new THREE.CompressedArrayTexture(
    [{ data: new Uint8Array(32), width: 4, height: 4 }], 4, 4, 2,
  );
  texture.needsUpdate = true;
  return texture;
}

function markResources(resources, freshResources = () => resources) {
  resetPackageDetachManifestsForTests();
  return createPackageDetachManifest({
    contentHash: 'fixture-presented-pass', assetId: 'fixture-presented-pass', resources,
  }, {
    redecode: async () => ({ resources: freshResources() }),
    collectResources: template => template.resources,
  });
}

test('material arrays retain every slot check, including donors after a blocked slot', () => {
  resetImageSourceDedupeForTests();
  const owner = compressedTexture();
  claimSharedImageTexture('fixture-presented-donor', owner);
  const sibling = sharedImageTextureFor('fixture-presented-donor');
  owner.mipmaps = [];
  const missing = compressedTexture();
  missing.mipmaps = [];
  const materials = [null, { map: missing }, { normalMap: owner }];
  assert.equal(preparePresentedDraw({ properties: new Map() }, null, materials), true);
  assert.equal(owner.mipmaps[0].width, 4, 'a later donor recovery still runs when the draw is blocked');
  sibling.dispose();
  owner.dispose();
  missing.dispose();
});


function staticHtmlImage(url, width = 4, height = 4) {
  return {
    [Symbol.toStringTag]: 'HTMLImageElement',
    src: url,
    width,
    height,
    naturalWidth: width,
    naturalHeight: height,
  };
}

test('a presented static-image uniform releases its DOM decode after the proven upload and refills on demand', async () => {
  resetPackageDetachManifestsForTests();
  const url = 'https://game.invalid/assets/fx/sprites/fire_burst_sheet.png';
  const image = staticHtmlImage(url);
  const texture = new THREE.Texture(image);
  texture.name = 'sf-flipbook:fire';
  texture.needsUpdate = true;
  createStaticImageDetachManifest(texture, { loadImage: async () => staticHtmlImage(url) });

  const record = { __webglTexture: {}, __version: texture.version };
  const renderer = { properties: new Map([[texture, record]]) };
  const material = { uniforms: { uSheet: { value: texture } } };
  assert.equal(preparePresentedDraw(renderer, null, material), false);
  assert.equal(texture.source.data, null, 'the upload stamp retires the HTMLImageElement CPU copy');

  const emptyRenderer = { properties: new Map() };
  assert.equal(preparePresentedDraw(emptyRenderer, null, material), true,
    'a lost GPU record cannot bind the empty uniform texture');
  const receipt = await rehydrateDetachedTextures([texture]);
  assert.equal(receipt.errors.length, 0);
  assert.equal(texture.source.data.width, 4, 'the static URL reload restores the exact image payload');
  assert.equal(preparePresentedDraw(emptyRenderer, null, material), false,
    'a refilled payload may upload normally instead of waiting on another decode');
});

test('a zero-count instanced flipbook pool still releases an already uploaded static sheet', () => {
  resetPackageDetachManifestsForTests();
  const url = 'https://game.invalid/assets/fx/sprites/shock_ring_sheet.png';
  const texture = new THREE.Texture(staticHtmlImage(url));
  texture.needsUpdate = true;
  const renderer = {
    properties: new Map([[texture, { __webglTexture: {}, __version: texture.version }]]),
    info: { programs: [] },
    renderBufferDirect() { return 'drawn'; },
  };
  createUnreadyDrawableGuard(renderer);
  const material = { uniforms: { uSheet: { value: texture } } };
  const mesh = { isInstancedMesh: true, count: 0 };
  assert.equal(renderer.renderBufferDirect(null, null, {}, material, mesh, null), undefined,
    'the empty instanced draw is still skipped');
  assert.equal(texture.source.data, null, 'its pre-uploaded sheet does not wait for a visible burst');
});

test('non-static and mutable image textures are not detached by the loose-image path', () => {
  resetPackageDetachManifestsForTests();
  const texture = new THREE.Texture(staticHtmlImage('blob:generated-texture'));
  texture.needsUpdate = true;
  const renderer = { properties: new Map([[texture, { __webglTexture: {}, __version: texture.version }]]) };
  assert.equal(preparePresentedDraw(renderer, null, { uniforms: { uSheet: { value: texture } } }), false);
  assert.equal(texture.source.data.src, 'blob:generated-texture');
});

test('detached texture checks observe version, properties disposal, and slot replacements each draw', () => {
  resetImageSourceDedupeForTests();
  const texture = compressedTexture();
  markResources([texture]);
  assert.equal(detachPackageTexture(texture), true);
  let propertyReads = 0;
  const stamps = new Map([[texture, { __version: texture.version }]]);
  const renderer = { properties: { get(value) { propertyReads += 1; return stamps.get(value); } } };
  const material = { map: texture };
  assert.equal(preparePresentedDraw(renderer, null, material), false);
  assert.equal(propertyReads, 1, 'detached and missing-chain checks share one properties lookup');
  texture.needsUpdate = true;
  assert.equal(preparePresentedDraw(renderer, null, material), true, 'a moved version must refill');
  stamps.set(texture, { __version: texture.version });
  assert.equal(preparePresentedDraw(renderer, null, material), false);
  stamps.delete(texture);
  assert.equal(preparePresentedDraw(renderer, null, material), true, 'disposed records must refill');
  const intact = compressedTexture();
  material.map = intact;
  assert.equal(preparePresentedDraw(renderer, null, material), false, 'a new intact slot is immediately drawable');
  material.map = texture;
  assert.equal(preparePresentedDraw(renderer, null, material), true, 'replacing a slot does not bypass safety');
  // Every refused draw is named by cause, so a capture says what re-versioned or disposed the texture.
  const { presentedBlocks, presentedBlocksByCause } = globalThis.__sfPackageDetachDiagnostics();
  assert.equal(presentedBlocks, 3);
  assert.deepEqual(presentedBlocksByCause.map(({ kind, cause, draws }) => [kind, cause, draws]).sort(),
    [['texture', 'no-gpu-record', 2], ['texture', 'version-ahead', 1]]);
});

test('a copied manifest mark recovers donor levels before an otherwise unsafe upload', () => {
  resetImageSourceDedupeForTests();
  const donor = compressedTexture();
  markResources([donor]);
  const clone = donor.clone();
  clone.mipmaps = [];
  clone.needsUpdate = true;
  assert.equal(preparePresentedDraw({ properties: new Map() }, null, { map: clone }), false);
  assert.notEqual(clone.mipmaps, donor.mipmaps, 'the array remains owned by this user');
  assert.equal(clone.mipmaps[0], donor.mipmaps[0], 'real mip records remain shared');
});

test('untracked missing compressed chains wait only when the next bind would upload', () => {
  resetPackageDetachManifestsForTests();
  for (const make of [compressedTexture, compressedArrayTexture]) {
    const texture = make();
    texture.mipmaps = [];
    const renderer = { properties: new Map([[texture, { __version: texture.version }]]) };
    assert.equal(preparePresentedDraw(renderer, null, { alphaMap: texture }), false);
    renderer.properties.delete(texture);
    assert.equal(preparePresentedDraw(renderer, null, { alphaMap: texture }), true,
      'an emptied compressed chain must not reach three\'s uploader');
    texture.version = 0;
    assert.equal(preparePresentedDraw(renderer, null, { alphaMap: texture }), false,
      'three does not upload a texture that has never requested an update');
  }
});

test('compressed array textures use the same detach and donor-chain recovery as 2D textures', () => {
  resetPackageDetachManifestsForTests();
  resetImageSourceDedupeForTests();
  const texture = compressedArrayTexture();
  markResources([texture]);
  assert.equal(detachPackageTexture(texture), true);
  assert.equal(texture.mipmaps.length, 0);
  const renderer = { properties: new Map([[texture, { __version: texture.version }]]) };
  assert.equal(preparePresentedDraw(renderer, null, { map: texture }), false,
    'a stamp-matched resident copy binds without reading the empty CPU chain');
  renderer.properties.delete(texture);
  assert.equal(preparePresentedDraw(renderer, null, { map: texture }), true,
    'a disposed GPU record makes the missing array chain block the draw');

  const clone = texture.clone();
  clone.mipmaps = [];
  clone.needsUpdate = true;
  texture.mipmaps = [{ data: new Uint8Array(32), width: 4, height: 4 }];
  assert.equal(preparePresentedDraw({ properties: new Map() }, null, { map: clone }), false,
    'the donor chain makes the clone drawable instead of re-uploading empty levels');
  assert.equal(clone.mipmaps[0], texture.mipmaps[0], 'array mip records stay shared like Texture.clone does');
});

test('released geometry detects live attribute versions, disposal, and foreign renderers', () => {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
  markResources([geometry]);
  const renderer = { properties: new Map() };
  assert.equal(detachPackageGeometry(geometry, renderer), true);
  assert.equal(preparePresentedDraw(renderer, geometry, null), false);
  assert.equal(preparePresentedDraw({ properties: new Map() }, geometry, null), true);
  assert.equal(preparePresentedDraw(renderer, geometry.clone(), null), false,
    'a copied geometry mark does not claim the manifest entry');
  const normal = geometry.getAttribute('normal');
  normal.needsUpdate = true;
  assert.equal(preparePresentedDraw(renderer, geometry, null), true);
  normal.version -= 1;
  assert.equal(preparePresentedDraw(renderer, geometry, null), false);
  geometry.dispose();
  assert.equal(preparePresentedDraw(renderer, geometry, null), true);
});

test('an orientation hold overrides a matching texture stamp until real levels return', async () => {
  resetImageSourceDedupeForTests();
  const texture = compressedTexture();
  markResources([texture], () => [compressedTexture()]);
  detachPackageTexture(texture);
  const renderer = { properties: new Map([[texture, { __version: texture.version }]]) };
  assert.equal(preparePresentedDraw(renderer, null, { map: texture }), false);
  noteOrientationDetachedHold(renderer);
  assert.equal(preparePresentedDraw(renderer, null, { map: texture }), true);
  await presentedDetachRehydrateInFlight();
  assert.ok(texture.mipmaps[0].data.byteLength > 0);
  assert.equal(preparePresentedDraw(renderer, null, { map: texture }), false);
});

function detachedGeometryPackage(id, renderer, wait = null) {
  const geometry = new THREE.BoxGeometry(), fresh = geometry.clone();
  let decodes = 0;
  createPackageDetachManifest({ contentHash: id, assetId: id, resources: [geometry] }, {
    redecode: async () => { decodes++; if (wait) await wait; return { resources: [fresh] }; },
    collectResources: value => value.resources,
  });
  assert.equal(detachPackageGeometry(geometry, renderer), true);
  return { geometry, decodes: () => decodes };
}

for (const route of ['direct', 'prescan']) {
  test(`the actual ${route} draw guard cannot widen an orientation cohort to unrelated packages`, async () => {
    resetPackageDetachManifestsForTests();
    const renderer = { properties: new Map(), info: { programs: [] }, renderBufferDirect() { return 'drawn'; } };
    let release;
    const wait = new Promise(resolve => { release = resolve; });
    const unrelated = detachedGeometryPackage(`unrelated-${route}`, renderer, wait);
    const current = detachedGeometryPackage(`visible-${route}`, renderer);
    const mesh = new THREE.Mesh(current.geometry, new THREE.MeshBasicMaterial());
    const scene = new THREE.Scene(); scene.add(mesh);
    const guard = createUnreadyDrawableGuard(renderer);
    try {
      noteOrientationDetachedHold(renderer, { geometries: [current.geometry], textures: [] });
      if (route === 'direct') {
        assert.equal(renderer.renderBufferDirect(null, scene, mesh.geometry, mesh.material, mesh), undefined);
      } else {
        current.geometry.attributes.normal.needsUpdate = true;
        guard.hide(scene);
        assert.equal(mesh.layers.mask, 0);
      }
      await new Promise(setImmediate);
      assert.equal(unrelated.decodes(), 0, 'guard recovery may request only the blocked drawable');
      await presentedDetachRehydrateInFlight();
      assert.equal(current.decodes(), 1);
      guard.restore();
      assert.equal(renderer.renderBufferDirect(null, scene, mesh.geometry, mesh.material, mesh), 'drawn');
    } finally {
      release(); guard.restore();
      await presentedDetachRehydrateInFlight();
      resetPackageDetachManifestsForTests();
    }
  });
}

test('the actual direct guard joins a cloned material texture package without refilling the fleet', async () => {
  resetPackageDetachManifestsForTests();
  const renderer = { properties: new Map(), info: { programs: [] }, renderBufferDirect() { return 'drawn'; } };
  let release, textureDecodes = 0;
  const wait = new Promise(resolve => { release = resolve; });
  const unrelated = detachedGeometryPackage('unrelated-texture-guard', renderer, wait);
  const current = detachedGeometryPackage('initial-orientation-cohort', renderer);
  const texture = compressedTexture();
  createPackageDetachManifest({ contentHash: 'guard-map', resources: [texture] }, {
    redecode: async () => { textureDecodes++; return { resources: [compressedTexture()] }; },
    collectResources: value => value.resources,
  });
  assert.equal(detachPackageTexture(texture), true);
  const clone = texture.clone();
  const material = new THREE.MeshBasicMaterial({ map: clone });
  const geometry = new THREE.BoxGeometry();
  const mesh = new THREE.Mesh(geometry, material);
  createUnreadyDrawableGuard(renderer);
  try {
    noteOrientationDetachedHold(renderer, { geometries: [current.geometry], textures: [] });
    assert.equal(renderer.renderBufferDirect(null, null, geometry, [null, material], mesh), undefined);
    await new Promise(setImmediate);
    assert.equal(unrelated.decodes(), 0);
    await presentedDetachRehydrateInFlight();
    assert.equal(textureDecodes, 1, 'the actually blocked material array joins its texture package');
    assert.equal(renderer.renderBufferDirect(null, null, geometry, [null, material], mesh), 'drawn');
    assert.ok(clone.mipmaps[0].data.byteLength > 0, 'the cloned map binds real immutable donor levels');
  } finally {
    release(); await presentedDetachRehydrateInFlight();
    resetPackageDetachManifestsForTests();
  }
});

test('a cold program without detached drawable data never starts a CPU fleet refill', async () => {
  resetPackageDetachManifestsForTests();
  const renderer = { properties: new Map(), info: { programs: [] }, userData: {
    spacefaceQueuePipelineAdmission() { return Promise.resolve(); },
  }, renderBufferDirect() {} };
  const unrelated = detachedGeometryPackage('cached-program-neighbor', renderer);
  const material = new THREE.MeshBasicMaterial();
  material.userData.spacefaceProgramCanon = 'pending-program-only';
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), material);
  const scene = new THREE.Scene(); scene.add(mesh);
  const guard = createUnreadyDrawableGuard(renderer);
  try {
    guard.hide(scene);
    renderer.renderBufferDirect(null, scene, mesh.geometry, material, mesh);
    await Promise.resolve();
    assert.equal(unrelated.decodes(), 0);
    assert.equal(presentedDetachRehydrateInFlight(), null);
  } finally { guard.restore(); resetPackageDetachManifestsForTests(); }
});
