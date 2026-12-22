import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { buildAtlasIndex } from '../src/core/atlasIndex.js';
import { sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';
import { SECTORS } from '../src/data/sectors.js';
import { world } from '../src/systems/world.js';
import { lookupAsset } from '../src/render/assetIndex.js';
import { prepareRenderPackageBlueprint, assembleRenderPackageRecord } from '../src/render/assetLoader.js';
import { createRenderPackageLoader } from '../src/render/renderPackageLoader.js';
import { buildPlacePropRootSteps, resolvePlaceFileForEntity } from '../src/render/partsLibrary.js';

const vesta = SECTORS.find(s => s.id === 'sector_vesta_forge');
const id = 'poi_vesta_furnace_crown';

function spawn(pois) {
  const entities = [];
  let draws = 0;
  const system = Object.assign({}, world, {
    state: { world: {}, entities: new Map(), nextEntityId: 1 },
    helpers: {
      spawnEntity(spec) {
        const entity = { ...spec, id: entities.length + 1, alive: true };
        entities.push(entity);
        return entity;
      },
    },
  });
  system._spawnPOIs({ ...vesta, pois }, { id: vesta.id, pois: [] }, { pois: {} },
    () => (++draws % 17) / 17);
  return { draws, crown: entities.find(e => e.data.poiId === id) };
}

test('Vesta charts the scan beacon at the ring centre without adding a solid or shifting scatter', () => {
  const { draws, crown } = spawn(vesta.pois);
  assert.equal(draws, spawn(vesta.pois.filter(p => p.id !== id)).draws);
  const node = buildAtlasIndex().getNode(id);
  assert.equal(node.name, 'Furnace Crown');
  assert.equal(node.placeType, 'beacon');
  assert.deepEqual(node.globalPos, sectorLocalToGlobalForSector({ x: 1640, z: -500 }, vesta.id));
  assert.deepEqual(crown.pos, node.globalPos);
  assert.equal(crown.collides, false);
  assert.ok(!crown.physicsBody);
  assert.equal(crown.data.landmark, true);
  assert.equal(crown.data.visualRadius, 220);
  assert.equal(crown.data.placeTargetRadius, 220);
  assert.equal(crown.data.requiresActiveScan, true);
  assert.equal(crown.data.scannerSignalKind, 'ore');
  assert.equal(crown.data.manualInvestigation, true);
});

test('Adventure composes the Crown and Pour together at the authored origin and world scale', async t => {
  const { crown } = spawn(vesta.pois);
  const file = resolvePlaceFileForEntity(crown);
  assert.equal(file, 'places/place_vesta_furnace_crown.glb');
  const binding = lookupAsset('assets/ships/release/parts/' + file);
  assert.ok(binding, 'default place admission needs a package');
  const metadata = JSON.parse(readFileSync(binding.metadataUrl));
  const bytes = readFileSync(binding.releaseGlb);
  const parser = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const loader = createRenderPackageLoader({
    loadGlb: () => parser.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), ''),
    prepareDecoded: (decoded, meta, _, plan) => prepareRenderPackageBlueprint(binding, decoded, meta, { plan }),
  });
  t.after(() => loader.dispose());
  const pkg = await loader.load(metadata, { expectedContentHash: binding.hash });
  const record = assembleRenderPackageRecord(pkg, binding.sourceUrl, metadata.assetId, binding);
  const steps = buildPlacePropRootSteps(crown, record, new THREE.Scene(), new THREE.Group());
  let step;
  do { step = steps.next(); } while (!step.done);
  const { root } = step.value;
  assert.equal(root.userData.authoredWorldScale, 1);
  assert.equal(root.position.length(), 0);
  root.updateMatrixWorld(true);
  const point = new THREE.Vector3();
  const lip = new THREE.Box3();
  const mouths = new Set();
  let falls = false;
  root.traverseVisible(mesh => {
    if (!mesh.isMesh) return;
    const positions = mesh.geometry.getAttribute('position');
    for (let i = 0; i < positions.count; i++) {
      point.fromBufferAttribute(positions, i).applyMatrix4(mesh.matrixWorld);
      // Allow sub-unit mesh compression error at the centre of each hot disc.
      if (Math.abs(point.y - 58) < 0.5 && Math.abs(Math.hypot(point.x, point.z) - 200) < 0.5) {
        mouths.add(Math.floor((Math.atan2(point.z, point.x) + Math.PI) * 4 / Math.PI));
      }
      if (Math.abs(point.x - 260) < 0.5 && Math.abs(point.y - 6.5) < 0.5) lip.expandByPoint(point);
      if (point.x > 260 && point.y < -120) falls = true;
    }
  });
  assert.equal(mouths.size, 8);
  assert.ok(Math.abs(lip.min.z + 200) < 0.5 && Math.abs(lip.max.z - 200) < 0.5, '400 wu spillway');
  assert.ok(falls, 'the Pour falls beyond the east lip');
});
