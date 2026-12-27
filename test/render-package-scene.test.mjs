import test from 'node:test';
import assert from 'node:assert/strict';
import { Document } from '@gltf-transform/core';
import { resolveRenderPackageScene } from '../tools/art/renderPackageScene.mjs';

function fixture() {
  const doc = new Document();
  const scene = doc.createScene();
  const a = doc.createPrimitive(), b = doc.createPrimitive(), c = doc.createPrimitive();
  const shared = doc.createMesh().addPrimitive(a).addPrimitive(b);
  const left = doc.createNode('MOTION_left').setMesh(shared).setTranslation([-1, 0, 0]);
  const right = doc.createNode('right').setMesh(shared).setTranslation([1, 0, 0]);
  const child = doc.createNode('lens').setMesh(doc.createMesh().addPrimitive(c));
  left.addChild(child);
  scene.addChild(left).addChild(doc.createNode()).addChild(right);
  right.setExtras({ spacefaceRenderPackageSemantic: { recordIds: ['right'], rawNodeName: 'right' } });
  const row = (planIndex, node) => ({ planIndex, matrix: node.getWorldMatrix() });
  const pack = {
    assetId: 'test', nodes: [{ id: 'right', nodeName: 'right' }], anchors: [],
    runtime: { nodeCount: 9, primitives: [row(2, left), row(3, left), row(4, child), row(7, right), row(8, right)] },
  };
  return { scene, pack, left, right, a, b, c };
}

test('shared mesh children precede authored children and preserve each motion parent across roots', () => {
  const { scene, pack, left, right, a, b, c } = fixture();
  const plan = resolveRenderPackageScene(scene, pack);
  assert.equal(plan[2].primitive, a);
  assert.equal(plan[3].primitive, b);
  assert.equal(plan[2].parent, left);
  assert.equal(plan[4].primitive, c);
  assert.equal(plan[4].parent, left);
  assert.equal(plan[5].primitive, null);
  assert.equal(plan[7].primitive, a);
  assert.equal(plan[8].primitive, b);
  assert.equal(plan[8].parent, right);
});

test('the offline resolver rejects missing locators, group indices and wrong placements', () => {
  const { scene, pack, right } = fixture();
  const resolve = () => resolveRenderPackageScene(scene, pack);
  pack.runtime.primitives[0].planIndex = 1;
  assert.throws(resolve, /invalid primitive/);
  pack.runtime.primitives[0].planIndex = 2;
  pack.runtime.primitives[0].matrix = right.getWorldMatrix();
  assert.throws(resolve, /transform mismatch/);
  right.setExtras({});
  assert.throws(resolve, /missing locator/);
});
