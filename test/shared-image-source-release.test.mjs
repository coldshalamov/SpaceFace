import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

import * as THREE from 'three';

import {
  RENDER_PACKAGE_SCHEMA,
  RENDER_PACKAGE_SEMANTIC_EXTRAS_KEY,
  RENDER_PACKAGE_SEMANTIC_EXTRAS_SCHEMA,
  renderPackageContentIdentity,
  stableJsonStringify,
} from '../src/contracts/renderPackage.js';
import { createAssetResidencyRegistry } from '../src/render/residencyManager.js';
import { createRenderPackageLoader } from '../src/render/renderPackageLoader.js';
import {
  claimSharedImageTexture,
  imageSourceKeyAsync,
  resetImageSourceDedupeForTests,
  sharedImageSourceEntry,
  sharedImageTextureFor,
  releaseSharedImageSource,
} from '../src/render/imageSourceDedupe.js';
import {
  detachPackageTexture,
  detachedTextureUploadPending,
  isPackageTextureDetached,
  resetPackageDetachManifestsForTests,
} from '../src/render/packageCpuDetach.js';
import { textureGpuResident } from '../src/render/residencyManager.js';
import {
  bankTextureEntryFor,
  clearBankTextureGpuResident,
  detachBankTexture,
  isBankTextureDetached,
  isBankTextureGpuResident,
  markBankTextureGpuResident,
  pinTextureBankForSector,
  refillBankTextures,
  resetTextureBankForTests,
  unpinTextureBankSector,
} from '../src/render/textureBank.js';
import { invalidateResidencyContextGeneration } from '../src/render/residencyManager.js';

const IDENTITY = Object.freeze([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

function packageMetadata(assetId = 'fixture.shared-release') {
  const metadata = {
    schema: RENDER_PACKAGE_SCHEMA,
    assetId,
    kind: 'ship',
    compiler: { name: 'spaceface-render-package-compiler', version: '1.0.0' },
    contentHash: '0'.repeat(64),
    render: { uri: 'render.glb', sha256: '2'.repeat(64), bytes: 256 },
    provenance: {
      sourceGlb: { uri: 'fixture.glb', sha256: '3'.repeat(64), bytes: 512 },
      sourceManifest: null,
      semantics: { sha256: '4'.repeat(64) },
    },
    nodes: [{
      id: 'fixture.body', nodeName: 'Hull', nodePath: [0], role: 'immutable',
      parentId: null, localTransform: [...IDENTITY], worldTransform: [...IDENTITY],
      materialPipelineKey: 'opaque:front', spatialClusterId: 'body', mergeBoundary: 'body',
    }],
    anchors: [], dynamicGroups: [], geometry: [], materials: [], lods: [], hlods: [],
    collisions: [],
    spatialClusters: [{ id: 'body', nodeIds: ['fixture.body'], bounds: null }],
  };
  metadata.contentHash = createHash('sha256')
    .update(stableJsonStringify(renderPackageContentIdentity(metadata)))
    .digest('hex');
  return metadata;
}

function semanticLocator(rawNodeName, recordIds) {
  return {
    [RENDER_PACKAGE_SEMANTIC_EXTRAS_KEY]: {
      schema: RENDER_PACKAGE_SEMANTIC_EXTRAS_SCHEMA, recordIds, rawNodeName,
    },
  };
}

// Two marked package textures adopted onto one canonical dedupe source — the F3 shape.
function sharedFixture() {
  const canonical = new THREE.Source(new ImageBitmapShim(4, 4));
  const a = new THREE.Texture(); a.name = 'SharedA'; a.source = canonical;
  const b = new THREE.Texture(); b.name = 'SharedB'; b.source = canonical;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
  geometry.setIndex([0, 1, 2]);
  const material = new THREE.MeshStandardMaterial({ map: a });
  const root = new THREE.Group();
  const hull = new THREE.Mesh(geometry, material);
  hull.userData = semanticLocator('Hull', ['fixture.body']);
  root.add(hull);
  const aUser = claimSharedImageTexture('fixture.shared.key', a); // owner — a itself
  const bUser = claimSharedImageTexture('fixture.shared.key', b); // adopted clone (b is retired)
  return { scene: root, a, aUser, bUser, canonical, geometry };
}

// DataTexture.source.data only needs {width,height} semantics for these tests.
function ImageBitmapShim(width, height) {
  return { width, height, close() { this.closed = true; } };
}

function freshLoader(loadGlb, residency = createAssetResidencyRegistry()) {
  return createRenderPackageLoader({ residency, loadGlb });
}

function stampedRenderer() {
  const renderer = { initTexture() {}, properties: new Map(), _versions: new Map() };
  return renderer;
}

test('shared canonical source releases only once every live user is GPU-resident', async () => {
  resetPackageDetachManifestsForTests();
  resetImageSourceDedupeForTests();
  const fixture = sharedFixture();
  const loader = freshLoader(async () => fixture);
  await loader.load(packageMetadata(), { baseUrl: 'https://fixtures.test/' });
  const renderer = stampedRenderer();

  // Neither user stamped → no release, and the solo detach still defers.
  assert.equal(detachPackageTexture(fixture.a), false, 'shared-user detach defers');
  const resident = (u) => textureGpuResident(u, renderer);
  assert.equal(releaseSharedImageSource(fixture.a, resident), false);
  assert.ok(fixture.canonical.data, 'canonical payload retained while a user is unstamped');

  const stamps = new Set();
  const residentStub = (u) => stamps.has(u);
  assert.equal(releaseSharedImageSource(fixture.a, residentStub), false);
  stamps.add(fixture.aUser);
  assert.equal(releaseSharedImageSource(fixture.a, residentStub), false);
  stamps.add(fixture.bUser);
  assert.equal(releaseSharedImageSource(fixture.a, residentStub), true, 'all users resident → release');
  assert.equal(fixture.canonical.data, null, 'canonical source.data released once');
  assert.equal(sharedImageSourceEntry(fixture.a).sourceReleased, true);
  // The marked texture now reads as released through its shared-entry flag.
  assert.equal(isPackageTextureDetached(fixture.a), true);
  fixture.a.version = 7; // simulate a proven upload (version>0 arms the gate)
  const props = new Map([[fixture.a, { __version: fixture.a.version }]]);
  assert.equal(detachedTextureUploadPending(fixture.a, props), false,
    'released but version-matched bind stays live');
  assert.equal(detachedTextureUploadPending(fixture.a, new Map()), true,
    'a renderer with no upload record pends the gate');
  fixture.a.needsUpdate = true;
  assert.equal(detachedTextureUploadPending(fixture.a, props), true,
    'a moved version on a released shared source pends the gate');
  loader.dispose();
});

test('resident KTX2-clone users release their mip array eagerly, not the canonical check', async () => {
  resetImageSourceDedupeForTests();
  resetPackageDetachManifestsForTests();
  const mips = [{ data: new Uint8Array(128), width: 4, height: 4 }];
  const owner = new THREE.CompressedTexture(mips, 4, 4, THREE.RGBAFormat);
  resetImageSourceDedupeForTests();
  claimSharedImageTexture('ktx2.key', owner);
  const clone = owner.clone(); // shares the mip records, slices the array
  const entry = sharedImageSourceEntry(owner);
  entry.users.add(clone);

  const stamps = new Set([owner]);
  const resident = (u) => stamps.has(u);
  assert.equal(releaseSharedImageSource(owner, resident), false,
    'clone not resident → canonical stays, but owner mips release eagerly');
  assert.equal(owner.mipmaps.length, 0, 'resident user mips cleared');
  assert.equal(clone.mipmaps.length, 1, 'non-resident clone keeps the shared records');
  assert.equal(entry.releasedUsers.has(owner), true);
});

test('a resident user without detach-manifest coverage keeps its payload (W140-D2)', () => {
  resetImageSourceDedupeForTests();
  resetPackageDetachManifestsForTests();
  const mips = [{ data: new Uint8Array(128), width: 4, height: 4 }];
  const owner = new THREE.CompressedTexture(mips, 4, 4, THREE.RGBAFormat);
  claimSharedImageTexture('d2.key', owner);
  const clone = owner.clone(); // carries a COPIED mark-shape but no manifest entry
  const entry = sharedImageSourceEntry(owner);
  entry.users.add(clone);

  // Both users stamped resident, but only `owner` is manifest-covered: its mips release
  // eagerly while the gate-blind clone keeps the shared records it can never rehydrate.
  const stamps = new Set([owner, clone]);
  const resident = (u) => stamps.has(u);
  const covered = (u) => u === owner;
  assert.equal(releaseSharedImageSource(owner, resident, covered), false,
    'canonical release held while an uncovered user shares the source');
  assert.equal(owner.mipmaps.length, 0, 'covered resident user mips cleared');
  assert.equal(clone.mipmaps.length, 1, 'uncovered resident user keeps its payload');
  assert.equal(entry.releasedUsers.has(owner), true);
  assert.equal(entry.releasedUsers.has(clone), false);
});

function compressedHullScene(texture, paint, fill) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
  geometry.setIndex([0, 1, 2]);
  const material = new THREE.MeshStandardMaterial({ map: texture, color: paint });
  material.name = 'HullMaterial';
  const root = new THREE.Group();
  const hull = new THREE.Mesh(geometry, material);
  hull.name = 'Hull';
  hull.userData = semanticLocator('Hull', ['fixture.body']);
  root.add(hull);
  if (fill !== undefined) {
    texture.mipmaps[0].data.fill(fill);
  }
  return { scene: root, texture, material, geometry };
}

function deviceFixture() {
  const state = { lost: false };
  const records = new Map();
  const gl = { isContextLost: () => state.lost };
  const properties = {
    get: (texture) => records.get(texture),
    has: (texture) => records.has(texture),
    set: (texture, record) => records.set(texture, record),
  };
  const renderer = { getContext: () => gl, properties, initTexture() {} };
  return { state, gl, properties, records, renderer };
}

test('differently painted hulls sharing one image: release one, lose the device, survivor refills once and stale work cannot clear it', async () => {
  resetImageSourceDedupeForTests();
  resetTextureBankForTests();
  resetPackageDetachManifestsForTests();

  const imageBytes = new Uint8Array([9, 8, 7, 6, 5, 4, 3, 2]);
  const key = await imageSourceKeyAsync(imageBytes, imageBytes.length, 'image/ktx2');
  const redTexture = new THREE.CompressedTexture(
    [{ data: new Uint8Array(128).fill(1), width: 4, height: 4 }], 4, 4, THREE.RGBAFormat);
  redTexture.name = 'shared_hull_atlas';
  redTexture.colorSpace = THREE.SRGBColorSpace;
  redTexture.wrapS = THREE.ClampToEdgeWrapping;
  redTexture.needsUpdate = true;
  claimSharedImageTexture(key, redTexture);
  const blueTexture = sharedImageTextureFor(key);
  assert.ok(blueTexture && blueTexture !== redTexture);
  blueTexture.name = 'shared_hull_atlas';
  blueTexture.colorSpace = THREE.NoColorSpace;
  blueTexture.wrapS = THREE.RepeatWrapping;
  blueTexture.wrapT = THREE.RepeatWrapping;
  blueTexture.needsUpdate = true;

  const redScene = compressedHullScene(redTexture, 0xcc3333);
  const blueScene = compressedHullScene(blueTexture, 0x3355cc);
  const redLoader = freshLoader(async () => redScene);
  const residency = createAssetResidencyRegistry();
  let blueDecodeCalls = 0;
  let resolveOldRefill = null;
  const freshBlueScene = (fill) => {
    const fresh = new THREE.CompressedTexture(
      [{ data: new Uint8Array(128).fill(fill), width: 4, height: 4 }], 4, 4, THREE.RGBAFormat);
    fresh.name = 'shared_hull_atlas';
    return compressedHullScene(fresh, 0x3355cc);
  };
  const blueLoader = createRenderPackageLoader({
    residency,
    loadGlb: async () => {
      blueDecodeCalls += 1;
      if (blueDecodeCalls === 1) return blueScene;
      if (blueDecodeCalls === 2) {
        return await new Promise((resolve) => { resolveOldRefill = resolve; });
      }
      return freshBlueScene(3 + blueDecodeCalls);
    },
  });
  const redLoaded = await redLoader.load(packageMetadata('hull.red'), { baseUrl: 'https://fixtures.test/red/' });
  const blueLoaded = await blueLoader.load(packageMetadata('hull.blue'), { baseUrl: 'https://fixtures.test/blue/' });
  assert.ok(redLoaded && blueLoaded);

  const redEntry = bankTextureEntryFor(redTexture);
  const blueEntry = bankTextureEntryFor(blueTexture);
  assert.ok(redEntry && blueEntry);
  assert.notEqual(redEntry, blueEntry, 'alternate colour/sampler views are distinct entries');
  assert.notEqual(redEntry.bankKey, blueEntry.bankKey);
  assert.equal(redEntry.source, blueEntry.source, 'both hulls share one immutable image source');
  assert.equal(redEntry.contentKey, blueEntry.contentKey);

  // Release one hull's payload while the survivor still holds the shared records.
  assert.equal(releaseSharedImageSource(redTexture, (u) => u === redTexture, (u) => u === redTexture), false,
    'canonical source data waits while the blue survivor is not resident');
  assert.equal(isBankTextureDetached(redTexture), true, 'the released hull is detached');
  assert.equal(redTexture.mipmaps.length, 0);
  assert.equal(isBankTextureDetached(blueTexture), false, 'the survivor still holds its mip chain');
  assert.ok(blueTexture.mipmaps.length > 0);

  // Retire the released hull package/user; the survivor remains the sole live user.
  redLoader.dispose('hull-red-released');
  redTexture.dispose();
  assert.equal(redEntry.evicted || redEntry.disposed, true);

  // Upload proof on the old device, then detach the survivor's CPU payload.
  const oldDevice = deviceFixture();
  oldDevice.records.set(blueTexture, { __version: blueTexture.version, __webglTexture: { id: 'old-gpu' } });
  assert.equal(markBankTextureGpuResident(blueTexture, oldDevice.renderer), true);
  assert.equal(detachBankTexture(blueTexture, oldDevice.renderer), true, 'the survivor releases after upload');
  assert.equal(blueTexture.mipmaps.length, 0);
  const oldProofEpoch = bankTextureEntryFor(blueTexture).proofEpoch;
  pinTextureBankForSector('sector_shared', [blueTexture]);

  // Begin a refill on the old device; its immutable decode is still in flight when the device is lost.
  const staleRefill = refillBankTextures([blueTexture]);
  for (let i = 0; i < 100 && !resolveOldRefill; i++) await Promise.resolve();
  assert.ok(resolveOldRefill, 'the old-generation refill started its decode');

  oldDevice.state.lost = true;
  invalidateResidencyContextGeneration();

  // The restored device asks twice concurrently: one valid refill, one source decode.
  const newRestoreA = refillBankTextures([blueTexture]);
  const newRestoreB = refillBankTextures([blueTexture]);
  const [restoredA, restoredB] = await Promise.all([newRestoreA, newRestoreB]);
  assert.equal(blueDecodeCalls, 3, 'one fresh decode for the restored device, joined by the second asker');
  assert.equal(restoredA.textures, 1);
  assert.equal(restoredB.textures, 1);
  assert.equal(isBankTextureDetached(blueTexture), false, 'survivor received one valid refill');
  assert.equal(blueTexture.mipmaps.length, 1);
  assert.equal(blueTexture.mipmaps[0].data[0], 6,
    'the restored payload is the current-device donor');
  assert.equal(blueTexture.colorSpace, THREE.NoColorSpace, 'alternate colour view preserved');
  assert.equal(blueTexture.wrapS, THREE.RepeatWrapping, 'alternate sampler view preserved');
  assert.equal(bankTextureEntryFor(blueTexture), blueEntry);
  assert.equal(blueEntry.sectorPinCount, 1, 'pinned survivor survives refill');

  // The obsolete old-generation decode arrives late and must not clear/overwrite the survivor.
  resolveOldRefill(freshBlueScene(1));
  const staleReceipt = await staleRefill;
  assert.equal(staleReceipt.stale, true, 'obsolete refill rejected');
  assert.equal(isBankTextureDetached(blueTexture), false);
  assert.equal(blueTexture.mipmaps.length, 1);
  assert.notEqual(blueTexture.mipmaps[0].data[0], 1, 'stale donor did not replace the valid refill');
  assert.equal(blueEntry.sectorPinCount, 1);

  // Stale device upload/detach work cannot clear the restored upload proof either.
  const newDevice = deviceFixture();
  newDevice.records.set(blueTexture, { __version: blueTexture.version, __webglTexture: { id: 'new-gpu' } });
  assert.equal(markBankTextureGpuResident(blueTexture, newDevice.renderer), true);
  assert.equal(isBankTextureGpuResident(blueTexture), true);
  assert.equal(clearBankTextureGpuResident(blueTexture, { proofEpoch: oldProofEpoch }), false,
    'stale token cannot clear newer upload proof');
  assert.equal(isBankTextureGpuResident(blueTexture), true);
  assert.equal(markBankTextureGpuResident(blueTexture, oldDevice.renderer), false,
    'obsolete device upload rejected');
  assert.equal(isBankTextureGpuResident(blueTexture), true);
  assert.equal(detachBankTexture(blueTexture, oldDevice.renderer), false,
    'obsolete device detach cannot clear the survivor');
  assert.equal(blueTexture.mipmaps.length, 1);
  assert.equal(isBankTextureDetached(blueTexture), false);
  assert.equal(bankTextureEntryFor(blueTexture), blueEntry);

  unpinTextureBankSector('sector_shared');
  assert.equal(bankTextureEntryFor(blueTexture), blueEntry, 'unpinned live view stays owned by the bank');
  blueLoader.dispose();
  blueTexture.dispose();
});

test('source pins: detach and release decisions live in the bank, not manifests or dedupe', () => {
  const residency = readFileSync(new URL('../src/render/residencyManager.js', import.meta.url), 'utf8');
  assert.doesNotMatch(residency, /releaseSharedImageSource/,
    'residency routes release decisions through the bank');
  assert.match(residency, /releaseSharedBankImageSource\(texture/);
  const detach = readFileSync(new URL('../src/render/packageCpuDetach.js', import.meta.url), 'utf8');
  assert.match(detach, /registerBankTexture\(texture/);
  assert.match(detach, /applyBankManifestTextureDonors\(/);
  const dedupe = readFileSync(new URL('../src/render/imageSourceDedupe.js', import.meta.url), 'utf8');
  assert.match(dedupe, /imageBankApi\?\.releaseSharedImageSource/);
  assert.doesNotMatch(dedupe, /if \(!allResident \|\| uncoveredSharesSource/,
    'payload release decision was moved out of image deduplication');
});
