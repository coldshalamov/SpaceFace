import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { addCrystalClusters } from '../src/render/asteroidGeometry.js';
import { mulberry32 } from '../src/core/rng.js';

test('exotic cleavage fans share the rock facet, resources and seeded placement at every size', () => {
  const host = new THREE.SphereGeometry(1, 16, 10);
  const gem = new THREE.OctahedronGeometry(.18);
  const material = new THREE.MeshStandardMaterial();
  function grow(radius, exotic) {
    const g = new THREE.Group();
    const random = mulberry32(817);
    let calls = 0;
    addCrystalClusters(g, host, radius, () => { calls++; return random(); }, gem, material, exotic);
    // Keep the seeded sequence that follows the selection of three anchors.
    assert.equal(calls, 85 + 3 * (exotic ? 14 : 19));
    for (const leaf of g.children) {
      assert.equal(leaf.geometry, gem);
      assert.equal(leaf.material, material);
      assert.ok(leaf.userData.asteroidInstanceDetail);
      assert.ok(Math.abs(leaf.quaternion.lengthSq() - 1) < 1e-8);
      assert.ok(leaf.position.length() < radius, 'the shard roots inside the host');
    }
    return g.children;
  }
  const up = shard => new THREE.Vector3(0, 1, 0).applyQuaternion(shard.quaternion);
  const blades = grow(10, true), large = grow(20, true);
  assert.equal(blades.length, 9);
  for (const [i, shard] of blades.entries()) {
    assert.ok(shard.scale.x > 2 * shard.scale.z);
    assert.ok(large[i].position.equals(shard.position.clone().multiplyScalar(2)));
    assert.ok(large[i].quaternion.equals(shard.quaternion));
    if (i % 3) continue;
    const lead = up(shard), left = up(blades[i+1]), right = up(blades[i+2]);
    assert.ok(lead.dot(left) > .8 && lead.dot(right) > .8);
    assert.ok(left.dot(right) < .77, 'outer blades part clearly');
    assert.ok(lead.dot(shard.position) > 0);
  }
  const quartz = grow(10, false);
  assert.equal(quartz.length, 12);
  for (const shard of quartz) assert.equal(shard.scale.x, shard.scale.z);
});
