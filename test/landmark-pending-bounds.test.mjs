import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { modelTruthRow } from '../src/data/modelTruth.js';
import { buildAuthoredPlaceProp, upgradeAuthoredPlaceBoundaryForProbe } from '../src/render/partsLibrary.js';

test('measured landmark without a catalog row keeps its loading stand-in at the intended scale', async () => {
  const id = 'place_sedna_ringworld_arc';
  assert.equal(modelTruthRow(id), null);
  const entity = { id: 98761, type: 'fx', alive: true, radius: 420,
    data: { poi: true, landmark: true, placeId: id, landmarkGlb: id, placeTargetRadius: 420 } };
  const record = { url: `assets/ships/release/parts/places/${id}.glb`, assetId: id, slot: 'place',
    bounds: { center: [0, 0, 0], size: [1.6, .13, 2] },
    primitives: [{ key: 'arc:0', name: 'Arc', geometry: new THREE.BoxGeometry(1.6, .13, 2),
      material: new THREE.MeshStandardMaterial(), matrix: new THREE.Matrix4(), tags: {} }], markers: [] };
  const scene = new THREE.Scene();
  const first = buildAuthoredPlaceProp(entity, { releaseMode: true });
  scene.add(first);
  assert.equal(await upgradeAuthoredPlaceBoundaryForProbe(first, first.children[0], entity,
    `places/${id}.glb`, {}, scene, { releaseMode: true, loadAuthoredPart: async () => record }), true);
  const pending = buildAuthoredPlaceProp({ ...entity, id: entity.id + 1 }, { releaseMode: true });
  assert.ok(pending.userData.boundaryResolvingStandInFit <= 850,
    `pending stand-in must fit its 840-unit diameter, got ${pending.userData.boundaryResolvingStandInFit}`);
  assert.ok(pending.userData.visualBounds.size.every(n => n <= 850), 'pending visual bounds remain finite and near the landmark');
});
