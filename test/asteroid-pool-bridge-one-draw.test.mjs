import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createAsteroidInstancePool, registerAsteroidBaseLeaf, syncAsteroidInstancePool } from '../src/render/instanceLayer/instanceLayer.js';

function makeCommonRock(id, variant, geometry, material) {
  const root = new THREE.Group();
  const leaf = new THREE.Mesh(geometry, material);
  leaf.userData.asteroidInstanceTypeId = 'ast_common_rock';
  leaf.userData.asteroidInstanceVariant = variant;
  root.userData.asteroidInstanceBody = leaf;
  root.add(leaf);
  return { entity: { id, type: 'asteroid' }, root };
}
// Draws a rock receives: its leaf, the live batch (bloom hides a still-latched batch), the bridge.
function draws(pool, bucket, rock, retiringMesh) {
  const leaf = rock.root.userData.asteroidInstanceBody;
  const own = pool.byEntity.get(rock.entity.id).record;
  let n = leaf.visible ? 1 : 0;
  const m = bucket.mesh;
  if (m.visible && m.userData.pipelinesPending !== true && bucket.submittedRecords.includes(own)) n++;
  const r = bucket.retiring;
  if (r && r.mesh.parent && r.mesh.visible && r.submittedRecords.has(own)) n++;
  return n;
}

test('an unaccepted replacement never double-draws or blanks a bridged rock', () => {
  const scene = new THREE.Scene();
  const created = [];
  const pool = createAsteroidInstancePool(scene, {
    onMeshCreated: (mesh) => { mesh.userData.pipelinesPending = true; created.push(mesh); },
  });
  const geometry = new THREE.IcosahedronGeometry(1, 2);
  const material = new THREE.MeshStandardMaterial();
  const first = makeCommonRock(1, 0, geometry, material);
  scene.add(first.root);
  registerAsteroidBaseLeaf(pool, first.entity, first.root);
  created[0].userData.pipelinesPending = false; created[0].userData.sfAdmittedOnce = true;
  syncAsteroidInstancePool(pool);
  const bucket = pool.variants[0];
  bucket.capacity = 1;
  const second = makeCommonRock(2, 0, geometry, material);
  scene.add(second.root);
  registerAsteroidBaseLeaf(pool, second.entity, second.root);
  const replacement = created[1];
  const check = (label) => {
    for (const rock of [first, second]) assert.equal(draws(pool, bucket, rock), 1, `${label}: rock ${rock.entity.id}`);
  };
  syncAsteroidInstancePool(pool); check('latched');
  replacement.userData.pipelinesPending = false; // cleared, not accepted
  syncAsteroidInstancePool(pool); check('first unaccepted clear');
  assert.ok(bucket.retiring, 'one re-kick holds the bridge');
  assert.equal(replacement.userData.pipelinesPending, true, 're-kicked at once');
  for (let i = 0; i < 5; i++) { syncAsteroidInstancePool(pool); check('re-kicked'); }
  replacement.userData.pipelinesPending = false; // second unaccepted clear
  syncAsteroidInstancePool(pool); check('second unaccepted clear');
  assert.equal(bucket.retiring, null);
  assert.equal(replacement.visible, false);
  for (let i = 0; i < 5; i++) { syncAsteroidInstancePool(pool); check('leaves'); }
  replacement.userData.sfAdmittedOnce = true; // a later accepted admission
  replacement.userData.pipelinesPending = true; replacement.userData.pipelinesPending = false;
  pool.dirty = true;
  syncAsteroidInstancePool(pool); check('accepted');
  assert.equal(replacement.visible, true);
  assert.equal(replacement.count, 2);
});
