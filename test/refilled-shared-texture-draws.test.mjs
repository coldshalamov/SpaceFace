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
import {
  claimSharedImageTexture,
  resetImageSourceDedupeForTests,
  sharedImageSourceEntry,
  releaseSharedImageSource,
} from '../src/render/imageSourceDedupe.js';
import {
  detachedTextureUploadPending,
  isPackageTextureDetached,
  packageDetachDiagnostics,
  preparePresentedDraw,
  resetPackageDetachManifestsForTests,
} from '../src/render/packageCpuDetach.js';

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

const chain = () => [{ data: new Uint8Array(128), width: 4, height: 4 }];

// Two packages (a beacon and a rock) whose panel texture is one deduplicated image.
function packageScene(name, key) {
  const decoded = new THREE.CompressedTexture(chain(), 4, 4, THREE.RGBAFormat);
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

test('a shared package texture that holds its bytes again draws, while its still-empty sibling waits', async () => {
  resetPackageDetachManifestsForTests();
  resetImageSourceDedupeForTests();
  const beacon = packageScene('forge_panel_albedo', 'forge.panel.albedo');
  const rock = packageScene('forge_panel_albedo', 'forge.panel.albedo');
  const residency = createAssetResidencyRegistry();
  const beaconLoader = createRenderPackageLoader({ residency, loadGlb: async () => beacon });
  const rockLoader = createRenderPackageLoader({ residency, loadGlb: async () => rock });
  await beaconLoader.load(packageMetadata('fixture.lane-beacon'), { baseUrl: 'https://fixtures.test/a/' });
  await rockLoader.load(packageMetadata('fixture.rock'), { baseUrl: 'https://fixtures.test/b/' });
  const entry = sharedImageSourceEntry(beacon.texture);
  assert.ok(entry && entry.users.has(beacon.texture) && entry.users.has(rock.texture), 'one dedupe entry, two users');

  // Both uploaded at version 1; every user resident, so the shared release takes both chains.
  beacon.texture.version = 1; rock.texture.version = 1;
  const renderer = { properties: new Map([
    [beacon.texture, { __version: 1, __webglTexture: {} }],
    [rock.texture, { __version: 1, __webglTexture: {} }],
  ]) };
  assert.equal(releaseSharedImageSource(beacon.texture, () => true), true);
  assert.equal(entry.sourceReleased, true);
  assert.equal(beacon.texture.mipmaps.length, 0);
  assert.equal(isPackageTextureDetached(beacon.texture), true);
  assert.equal(preparePresentedDraw(renderer, null, beacon.material), false, 'released and current on the GPU: draws');

  // A package re-decode hands the beacon its chain back and re-versions it. Its siblings were not
  // part of that package, so the entry-wide flag is raised again as soon as they are all resident.
  beacon.texture.mipmaps = chain();
  entry.releasedUsers.delete(beacon.texture);
  beacon.texture.needsUpdate = true;
  entry.sourceReleased = true;

  assert.equal(isPackageTextureDetached(beacon.texture), false, 'a texture holding its chain is not released');
  assert.equal(detachedTextureUploadPending(beacon.texture, renderer.properties), false);
  const before = packageDetachDiagnostics().presentedBlocks;
  assert.equal(preparePresentedDraw(renderer, null, beacon.material), false,
    'the beacon uploads its new version from real bytes on this bind; the draw is not refused');
  assert.equal(packageDetachDiagnostics().presentedBlocks, before, 'no version-ahead row is recorded');

  // The sibling has no bytes of its own. Re-versioned, it borrows the beacon's chain and draws.
  rock.texture.needsUpdate = true;
  assert.equal(isPackageTextureDetached(rock.texture), true);
  assert.equal(preparePresentedDraw(renderer, null, rock.material), false, 'a sibling chain is a real donor');
  assert.ok(rock.texture.mipmaps.length > 0);

  // With no chain anywhere, a re-versioned texture still waits for a refill: an empty chain is
  // never handed to the uploader.
  rock.texture.mipmaps = []; beacon.texture.mipmaps = [];
  assert.equal(preparePresentedDraw(renderer, null, rock.material), true, 'an empty chain is never uploaded');
  assert.equal(preparePresentedDraw(renderer, null, beacon.material), true);
  beaconLoader.dispose(); rockLoader.dispose();
});
