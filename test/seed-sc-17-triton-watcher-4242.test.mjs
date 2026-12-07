// SEED-SC-17 — the Tide-Locked Watcher is an aperture monolith facing the wake, not a shared blister.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { Matrix4, Vector3 } from 'three';

import {
  EVERYDAY_SPACE_KIT_LEGAL_IDS,
  POSTCARD_LANDMARK_PLACE_FILE_BY_ID,
  POSTCARD_LANDMARK_RELEASE_URL_BY_ID,
} from '../src/data/everydaySpaceKitDressing.js';
import { EAST_SECTORS } from '../src/data/frontierRegions/east.js';
import { applySectorAnchors } from '../src/data/sectorAnchors.js';
import { resolvePlaceFileForEntity } from '../src/render/partsLibrary.js';
import { lookupAsset } from '../src/render/assetIndex.js';
import { world } from '../src/systems/world.js';

const ROOT = resolve(fileURLToPath(new URL('../', import.meta.url)));
const WATCHER = 'place_triton_aperture_monolith';
const SHARED = 'place_observation_blister';
const PIN = { x: -1700, z: 1500 };

function materialize(sector) {
  const spawned = [];
  let nextId = 1;
  const host = {
    state: {},
    helpers: {
      spawnEntity(spec) {
        const ent = {
          id: nextId++,
          type: spec.type,
          pos: { x: spec.pos.x, z: spec.pos.z },
          rot: spec.rot || 0,
          data: spec.data,
          alive: true,
        };
        spawned.push(ent);
        return ent;
      },
    },
    _toGlobal(local, sectorId, out) {
      return world._toGlobal(local, sectorId, out);
    },
    _stampHomeSector(ent, sectorId) {
      return world._stampHomeSector.call(this, ent, sectorId);
    },
  };
  world._spawnPOIs.call(host, sector, { pois: [] }, { pois: {} }, () => 0);
  return spawned;
}

async function readGlb(releaseUrl) {
  const buf = readFileSync(resolve(ROOT, releaseUrl));
  assert.equal(buf.readUInt32LE(0), 0x46546c67, `${releaseUrl} is a glTF binary`);
  const jsonLength = buf.readUInt32LE(12);
  const json = JSON.parse(buf.subarray(20, 20 + jsonLength).toString('utf8'));
  const byMaterial = new Map();
  await MeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  const document = await io.readBinary(new Uint8Array(buf));
  for (const node of document.getRoot().listNodes()) {
    const matrix = new Matrix4().fromArray(node.getWorldMatrix());
    for (const primitive of node.getMesh()?.listPrimitives() || []) {
      const materialName = primitive.getMaterial()?.getName();
      const accessor = primitive.getAttribute('POSITION');
      const positions = byMaterial.get(materialName) || [];
      for (let i = 0; i < accessor.getCount(); i += 1) {
        const point = new Vector3().fromArray(accessor.getElement(i, [])).applyMatrix4(matrix);
        positions.push(point.toArray());
      }
      byMaterial.set(materialName, positions);
    }
  }
  return { json, byMaterial, sha: createHash('sha256').update(buf).digest('hex') };
}

test('Triton watcher is an aperture monolith facing the wake, seed 4242', async () => {
  const card = EAST_SECTORS.find((row) => row.id === 'sector_triton_wake');
  const sector = applySectorAnchors(card);
  const poi = sector.pois.find((row) => row.id === 'poi_triton_watcher');
  assert.ok(poi, 'the watcher is on the merged sector');
  assert.equal(poi.pos.x, PIN.x);
  assert.equal(poi.pos.z, PIN.z);
  assert.equal(poi.landmarkGlb, WATCHER);
  assert.notEqual(poi.landmarkGlb, SHARED);
  assert.notEqual(poi.landmarkGlb, 'place_asteroid_seamed');
  assert.notEqual(poi.landmarkGlb, 'place_sensor_mast');
  assert.equal(poi.landmark, true);
  assert.ok(!EVERYDAY_SPACE_KIT_LEGAL_IDS.includes(WATCHER));

  const anomaly = sector.pois.find((row) => row.id === 'poi_triton_anomaly');
  assert.equal(anomaly.pos.x, 40);
  assert.equal(anomaly.pos.z, 120);
  assert.equal(anomaly.landmarkGlb, 'place_asteroid_seamed');
  const lab = sector.pois.find((row) => row.id === 'poi_triton_field_lab');
  assert.equal(lab.landmarkGlb, 'place_sensor_mast');
  const facing = Math.atan2(anomaly.pos.z - poi.pos.z, anomaly.pos.x - poi.pos.x);
  assert.ok(Math.abs(poi.rot - facing) < 1e-9, 'the monolith rot faces the anomaly');

  const spawned = materialize(sector);
  const body = spawned.find((ent) => ent.data && ent.data.poiId === 'poi_triton_watcher');
  assert.ok(body, 'world._spawnPOIs places the watcher');
  assert.equal(body.data.placeId, WATCHER);
  assert.ok(Math.abs(body.rot - facing) < 1e-9, 'the spawned monolith keeps the facing');
  assert.equal(resolvePlaceFileForEntity(body), POSTCARD_LANDMARK_PLACE_FILE_BY_ID[WATCHER]);
  assert.equal(resolvePlaceFileForEntity({ type: 'fx', data: { placeId: WATCHER } }), null);
  const labBody = spawned.find((ent) => ent.data && ent.data.poiId === 'poi_triton_field_lab');
  if (labBody) assert.notEqual(resolvePlaceFileForEntity(labBody), POSTCARD_LANDMARK_PLACE_FILE_BY_ID[WATCHER]);

  const releaseUrl = POSTCARD_LANDMARK_RELEASE_URL_BY_ID[WATCHER];
  assert.ok(existsSync(resolve(ROOT, releaseUrl)));
  const pilot = lookupAsset(releaseUrl);
  assert.ok(pilot, 'the monolith has a render-package pilot');
  assert.equal(pilot.sourceUrl, releaseUrl);

  const { json, byMaterial, sha } = await readGlb(releaseUrl);
  const sharedSha = createHash('sha256').update(readFileSync(resolve(ROOT, `assets/ships/release/parts/places/${SHARED}.glb`))).digest('hex');
  assert.notEqual(sha, sharedSha, 'the monolith is not the shared observation blister');
  assert.deepEqual(json.materials.map((material) => material.name).sort(), ['ApertureLamp', 'MonolithStone']);
  const positions = [...byMaterial.values()].flat();
  let minX = Infinity; let minY = Infinity; let minZ = Infinity;
  let maxX = -Infinity; let maxY = -Infinity; let maxZ = -Infinity;
  for (const [x, y, z] of positions) {
    minX = Math.min(minX, x); minY = Math.min(minY, y); minZ = Math.min(minZ, z);
    maxX = Math.max(maxX, x); maxY = Math.max(maxY, y); maxZ = Math.max(maxZ, z);
  }
  const spanX = maxX - minX; const spanY = maxY - minY; const spanZ = maxZ - minZ;
  assert.ok(spanY > spanX && spanY > spanZ, 'the monolith is a tall slab');
  const hole = positions.filter(([, y, z]) => Math.abs(z) < 0.28 && y > 0.28 && y < 1.55);
  assert.equal(hole.length, 0, 'the aperture is an open window');
  const lamp = byMaterial.get('ApertureLamp');
  const stone = byMaterial.get('MonolithStone');
  // The lamp is a thin lens set into the +X face (rebuilt by the December asset bank, 3cb987de46f: it
  // used to stand wholly proud, now it straddles the face). It must sit on the +X side and break the surface.
  assert.ok(Math.min(...lamp.map(([x]) => x)) > 0, 'the lamp sits wholly on local +X');
  assert.ok(Math.max(...lamp.map(([x]) => x)) > Math.max(...stone.map(([x]) => x)), 'the lamp lens stands proud of the +X face');
});
