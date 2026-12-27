import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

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
import { resetImageSourceDedupeForTests } from '../src/render/imageSourceDedupe.js';
import {
  detachedTextureUploadPending,
  isPackageTextureDetached,
  packageDetachDiagnostics,
  preparePresentedDraw,
  rehydrateDetachedTextures,
  resetPackageDetachManifestsForTests,
} from '../src/render/packageCpuDetach.js';
import { claimSharedImageTexture, sharedImageSourceEntry, releaseSharedBankImageSource as releaseSharedImageSource, bankTextureEntryFor } from '../src/render/textureBank.js';

const IDENTITY = Object.freeze([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

function packageMetadata(assetId) {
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

const chain = (fill = 0) => [{ data: new Uint8Array(128).fill(fill), width: 4, height: 4 }];

// Two packages (a beacon and a rock) whose panel texture is one deduplicated image.
function packageScene(name, key, fill = 0) {
  const decoded = new THREE.CompressedTexture(chain(fill), 4, 4, THREE.RGBAFormat);
  decoded.name = name;
  // The loader's dedupe hands back the live user for this image: the first claim owns the
  // entry, later claims adopt onto it.
  const texture = claimSharedImageTexture(key, decoded);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
  geometry.setIndex([0, 1, 2]);
  const material = new THREE.MeshStandardMaterial({ map: texture });
  const root = new THREE.Group();
  const hull = new THREE.Mesh(geometry, material);
  hull.userData = {
    [RENDER_PACKAGE_SEMANTIC_EXTRAS_KEY]: {
      schema: RENDER_PACKAGE_SEMANTIC_EXTRAS_SCHEMA, recordIds: ['fixture.body'], rawNodeName: 'Hull',
    },
  };
  root.add(hull);
  return { scene: root, texture, material };
}

test('one shared-source refill restores every view from real bytes and an empty chain never uploads', async () => {
  resetPackageDetachManifestsForTests();
  resetImageSourceDedupeForTests();
  const beacon = packageScene('forge_panel_albedo', 'forge.panel.albedo', 1);
  const rock = packageScene('forge_panel_albedo', 'forge.panel.albedo', 2);
  beacon.texture.colorSpace = THREE.SRGBColorSpace;
  rock.texture.colorSpace = THREE.NoColorSpace;
  const residency = createAssetResidencyRegistry();
  let beaconDecodes = 0;
  const beaconLoader = createRenderPackageLoader({
    residency,
    loadGlb: async () => {
      beaconDecodes += 1;
      return beaconDecodes === 1 ? beacon : packageScene('forge_panel_albedo', 'beacon.fresh', 7);
    },
  });
  let rockDecodes = 0;
  const rockLoader = createRenderPackageLoader({
    residency,
    loadGlb: async () => { rockDecodes += 1; return rock; },
  });
  await beaconLoader.load(packageMetadata('fixture.lane-beacon'), { baseUrl: 'https://fixtures.test/a/' });
  await rockLoader.load(packageMetadata('fixture.rock'), { baseUrl: 'https://fixtures.test/b/' });
  const entry = sharedImageSourceEntry(beacon.texture);
  assert.ok(entry && entry.users.has(beacon.texture) && entry.users.has(rock.texture), 'one dedupe entry, two users');
  const beaconEntry = bankTextureEntryFor(beacon.texture);
  const rockEntry = bankTextureEntryFor(rock.texture);
  assert.notEqual(beaconEntry, rockEntry, 'alternate colour views are distinct bank entries');
  assert.notEqual(beaconEntry.bankKey, rockEntry.bankKey);
  assert.equal(beaconEntry.source, rockEntry.source, 'both views share one immutable image source');

  // Both uploaded at version 1; every user resident, so the shared release takes both chains.
  beacon.texture.version = 1; rock.texture.version = 1;
  const renderer = { properties: new Map([
    [beacon.texture, { __version: 1, __webglTexture: {} }],
    [rock.texture, { __version: 1, __webglTexture: {} }],
  ]) };
  assert.equal(releaseSharedImageSource(beacon.texture, () => true), true);
  assert.equal(entry.sourceReleased, true);
  assert.equal(beacon.texture.mipmaps.length, 0);
  assert.equal(rock.texture.mipmaps.length, 0);
  assert.equal(isPackageTextureDetached(beacon.texture), true);
  assert.equal(isPackageTextureDetached(rock.texture), true);
  assert.equal(preparePresentedDraw(renderer, null, beacon.material), false, 'released and current on the GPU: draws');

  // One refill for the shared source restores both views from the beacon's immutable package
  // decode; the rock package is never decoded a second time. Real bytes land before the next bind.
  const refill = await rehydrateDetachedTextures([beacon.texture]);
  assert.equal(refill.textures, 2, 'one refill restored both views of the shared source');
  assert.equal(beaconDecodes, 2, 'one provider decode for the shared source');
  assert.equal(rockDecodes, 1, 'the sibling package is not re-decoded');
  assert.equal(beacon.texture.mipmaps.length, 1);
  assert.equal(rock.texture.mipmaps.length, 1);
  assert.equal(beacon.texture.mipmaps[0].data[0], 7, 'restored from the fresh immutable donor');
  assert.equal(isPackageTextureDetached(beacon.texture), false);
  assert.equal(isPackageTextureDetached(rock.texture), false);
  assert.equal(beacon.texture.colorSpace, THREE.SRGBColorSpace, 'colour view preserved');
  assert.equal(rock.texture.colorSpace, THREE.NoColorSpace, 'alternate colour view preserved');
  assert.equal(detachedTextureUploadPending(beacon.texture, renderer.properties), false);

  const before = packageDetachDiagnostics().presentedBlocks;
  assert.equal(preparePresentedDraw(renderer, null, beacon.material), false,
    'the beacon uploads its new version from real bytes on this bind; the draw is not refused');
  assert.equal(packageDetachDiagnostics().presentedBlocks, before, 'no version-ahead row is recorded');

  // With no chain anywhere, a released re-versioned texture still waits for a refill: an empty
  // chain is never handed to the uploader.
  assert.equal(releaseSharedImageSource(beacon.texture, () => true, () => true), true);
  beacon.texture.needsUpdate = true;
  rock.texture.needsUpdate = true;
  renderer.properties.clear();
  assert.equal(preparePresentedDraw(renderer, null, rock.material), true, 'an empty chain is never uploaded');
  assert.equal(preparePresentedDraw(renderer, null, beacon.material), true);
  beaconLoader.dispose(); rockLoader.dispose();
});
