import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { ReceiptBounds } from '../src/render/vfx/receiptBounds.js';

test('receipt boxes resolve ancestors and manual child matrices once against the original two-pass bounds', () => {
  const parent = new THREE.Group(), root = new THREE.Group(), child = new THREE.Group();
  const mesh = new THREE.Mesh(new THREE.ConeGeometry(3, 4, 7), new THREE.MeshBasicMaterial());
  parent.add(root); root.add(child); child.add(mesh);
  child.matrixAutoUpdate = false;
  mesh.rotation.set(.3, .5, .4);
  const box = new ReceiptBounds(), reference = new THREE.Box3();
  let reads = 0;
  mesh.updateWorldMatrix = function(...args) {
    reads++;
    return THREE.Mesh.prototype.updateWorldMatrix.apply(this, args);
  };
  try {
    for (const precise of [true, false]) {
      parent.position.y += 15;
      root.rotation.z += .24;
      child.matrix.makeTranslation(1, 8, precise ? 2 : 7);
      reads = 0;
      box.setFromObject(root, precise);
      assert.equal(reads, 1);
      root.updateWorldMatrix(true, true);
      assert.ok(box.equals(reference.setFromObject(root, precise)));
    }
  } finally {
    mesh.geometry.dispose(); mesh.material.dispose();
  }
});

test('a bone visited after its mesh still moves precise receipt bounds on this same read', () => {
  const root = new THREE.Group(), bone = new THREE.Bone();
  const geometry = new THREE.BoxGeometry();
  const n = geometry.attributes.position.count;
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(n * 4), 4));
  const weights = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) weights[4*i] = 1;
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
  const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshBasicMaterial());
  root.add(mesh, bone);
  mesh.bind(new THREE.Skeleton([bone]));
  const box = new ReceiptBounds();
  try {
    for (const y of [8, -4]) {
      bone.position.y = y;
      box.setFromObject(root, true);
      assert.equal(box.max.y, y + .5);
      root.updateWorldMatrix(true, true);
      assert.ok(box.equals(new THREE.Box3().setFromObject(root, true)));
    }
  } finally {
    mesh.skeleton.dispose(); mesh.material.dispose(); geometry.dispose();
  }
});
