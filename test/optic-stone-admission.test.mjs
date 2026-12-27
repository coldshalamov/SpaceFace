import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { OPTIC_MATERIALS } from '../src/combat/opticField.js';
import { asteroidLeafResources, createVisualFactory, upgradeBareRockMaterials } from '../src/render/visualFactory.js';
import { opticCellBodyMaterial } from '../src/render/opticCellPresentation.js';
import { preloadRockSurfaceLibrary } from '../src/render/rockSurfaceLibrary.js';
import {
  createAsteroidInstancePool, registerAsteroidBaseLeaf, rekeyAsteroidInstanceEntity,
  releaseAsteroidInstancesForEntity, syncAsteroidInstancePool, warmAsteroidInstanceKeys,
} from '../src/render/instanceLayer/instanceLayer.js';

test('late stone maps reach the actual keyed draw even while motion is frozen', async t => {
  const factory = createVisualFactory();
  const scene = new THREE.Scene();
  const pool = createAsteroidInstancePool(scene, {
    onMeshCreated(mesh) { if (mesh.material.map) mesh.userData.pipelinesPending = true; },
  });
  const held = createAsteroidInstancePool(scene);
  t.after(() => { pool.dispose(); held.dispose(); });
  function stone(id, tint = OPTIC_MATERIALS.stone.tint) {
    const body = { id, type: 'asteroid', occupantGeneration: 4, alive: true,
      pos: { x: 0, y: 0, z: 0 }, radius: 34,
      data: { typeId: 'ast_common_rock', tint, opticMaterial: 'stone', opticStructureId: 'kiln' } };
    const root = factory.build(body);
    root.userData.livingMachineAwake = false;
    scene.add(root);
    return { body, root, leaf: root.userData.asteroidInstanceBody };
  }
  const active = stone(318), saved = stone(320, null), removed = stone(321), late = stone(323);
  for (const [owner, row] of [[pool, active], [held, saved], [held, removed]]) {
    assert.ok(registerAsteroidBaseLeaf(owner, row.body, row.root));
    assert.equal(owner.byEntity.get(row.body.id).bucket.variant, -1, 'even an untinted optic is keyed');
  }
  assert.equal(syncAsteroidInstancePool(pool).submitted, 1);
  assert.equal(syncAsteroidInstancePool(held).submitted, 2);
  const bare = pool.byEntity.get(318).bucket;
  const load = { loadTexture: async () => new THREE.Texture(), ktx2: false };
  await assert.rejects(preloadRockSurfaceLibrary({ initTexture() { throw Error('GPU busy'); } }, load), /GPU busy/);
  assert.equal(upgradeBareRockMaterials(active.root), 0);
  assert.equal(active.root.userData.sfOpticFinal, false);
  assert.ok(bare.mesh.material.vertexColors && bare.geometry.attributes.color, 'fracture colours remain visible');
  assert.ok(bare.mesh.material.color.r < 0.25, 'the missing scan never leaves a white shell');
  const plain = [318, 320].map(id => factory.build({ id, type: 'asteroid', radius: 20,
    data: { typeId: 'ast_common_rock' } }));
  for (const root of plain) {
    const material = root.userData.asteroidInstanceBody.material;
    assert.ok(material.vertexColors && material.color.r < 0.25, 'ordinary stone uses the same slate fallback');
  }
  assert.ok(rekeyAsteroidInstanceEntity(held, 320, 4097));
  releaseAsteroidInstancesForEntity(held, 321);
  removed.root.removeFromParent();

  const maps = await preloadRockSurfaceLibrary({ initTexture() {} }, load);
  for (const root of plain) {
    assert.equal(upgradeBareRockMaterials(root), 1);
    const leaf = root.userData.asteroidInstanceBody;
    const expected = asteroidLeafResources('ast_common_rock', leaf.userData.asteroidInstanceVariant);
    assert.ok(leaf.material === expected.material, 'each ordinary variant keeps its own scan response');
  }
  assert.equal(upgradeBareRockMaterials(active.root), 1);
  assert.equal(upgradeBareRockMaterials(active.root), 0, 'a second decode sweep is inert');
  const finish = opticCellBodyMaterial('stone', active.root.userData.sfOpticVariant);
  warmAsteroidInstanceKeys(pool, [{ geometry: active.leaf.geometry, material: finish }]);
  // No motion tick. The second pool missed both the sweep and the warm pass.
  const frozen = { recordsDirty: false };
  assert.equal(syncAsteroidInstancePool(pool, frozen).submitted, 0);
  assert.ok(active.leaf.visible && active.leaf.material.map === maps.baseColor, 'direct draw bridges the shader link');
  const mapped = pool.byEntity.get(318).bucket.mesh;
  mapped.userData.pipelinesPending = false;
  mapped.userData.sfAdmittedOnce = true;
  assert.equal(syncAsteroidInstancePool(pool, frozen).submitted, 1);
  assert.equal(active.leaf.visible, false, 'a single instance takes over after admission');
  assert.equal(syncAsteroidInstancePool(held, frozen).submitted, 1);
  assert.equal(bare.mesh.count, 0, 'the old finish stopped drawing');
  assert.equal(held.byEntity.has(321), false, 'a released life never comes back');
  assert.ok(registerAsteroidBaseLeaf(held, late.body, late.root));
  assert.equal(syncAsteroidInstancePool(held, frozen).submitted, 2);
  for (const [owner, id, row] of [[pool, 318, active], [held, 4097, saved], [held, 323, late]]) {
    const { bucket, record } = owner.byEntity.get(id);
    assert.equal(record.generation, 4);
    assert.ok(bucket.submittedRecords[record.slot] === record);
    assert.equal(row.root.userData.sfOpticFinal, true);
    assert.ok(bucket.mesh.material === row.leaf.material && bucket.mesh.material.map === maps.baseColor);
    assert.ok(bucket.mesh.material.normalMap === maps.normal && bucket.mesh.material.aoMap === maps.orm);
  }
  assert.equal(syncAsteroidInstancePool(held, frozen).matrixEvaluations, 0, 'frozen draws go back to sleep');
});
