import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { flightBindings } from '../src/render/programTable.js';

test('the opening material view leaves the live player and its children on their original mounts', () => {
  const scene = new THREE.Scene(), player = new THREE.Group(), other = new THREE.Group();
  const hull = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  const child = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshPhysicalMaterial());
  scene.add(other, player);
  player.add(hull);
  hull.add(child);
  child.visible = false;
  const first = scene.children.slice();
  for (const root of [player, other, hull, child]) {
    root.addEventListener('removed', () => assert.fail('compilation must not detach a live body'));
  }
  const view = flightBindings([player, child, other]);
  const leaves = new Set();
  view.traverse(leaf => leaves.add(leaf));
  assert.deepEqual(leaves, new Set([hull, child]));
  assert.deepEqual(scene.children, first);
  assert.equal(child.visible, false);
});
