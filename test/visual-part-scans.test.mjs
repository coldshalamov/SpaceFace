// A body's drawn size is looked up by the sweep, the pointer and the admission
// rules in one picture. One of them looks at the moving parts, the rest share it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { entityVisualCullRadius, installVisualBounds, resetDrawnCullPassBudget, visualPartScanCount }
  from '../src/render/visualCullRadius.js';

function craft() {
  const root = new THREE.Group();
  const arm = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2));
  arm.position.x = 10;
  root.add(arm);
  installVisualBounds(root, true);
  return { root, arm, entity: { type: 'ship', radius: 1 } };
}
const looks = fn => { const before = visualPartScanCount(); fn(); return visualPartScanCount() - before; };

test('a body is measured once a picture, and a swinging part is seen on the next one', () => {
  const { root, arm, entity } = craft();
  const radius = () => entityVisualCullRadius(entity, root);
  const start = radius();
  arm.position.x = 12;
  assert.ok(radius() > start, 'with no picture under way every question looks');
  resetDrawnCullPassBudget();
  assert.equal(looks(() => { radius(); radius(); radius(); }), 1);
  const held = radius();
  arm.position.x = 20;
  resetDrawnCullPassBudget();
  assert.ok(radius() > held + 7);
});

test('a body whose parts have settled is looked at every fourth picture; events still land at once', () => {
  const { root, arm, entity } = craft();
  const radius = () => entityVisualCullRadius(entity, root);
  for (let i = 0; i < 12; i++) { resetDrawnCullPassBudget(); radius(); }
  assert.equal(looks(() => { for (let i = 0; i < 40; i++) { resetDrawnCullPassBudget(); radius(); } }), 10);
  const settled = radius();
  arm.position.x = 30;
  let waited = 0;
  while (radius() === settled) { resetDrawnCullPassBudget(); waited++; assert.ok(waited <= 4); }
  assert.equal(looks(() => { for (let i = 0; i < 6; i++) { resetDrawnCullPassBudget(); arm.position.x++; radius(); } }), 6,
    'a moving part is followed every picture');

  for (let i = 0; i < 12; i++) { resetDrawnCullPassBudget(); radius(); }
  resetDrawnCullPassBudget(); radius();
  const before = radius();
  const mast = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2));
  mast.position.x = -200;
  root.add(mast);
  assert.ok(radius() > before + 100, 'an added part');
  const small = radius();
  root.scale.setScalar(2);
  assert.ok(radius() > small * 1.9, 'a resized body');
});
