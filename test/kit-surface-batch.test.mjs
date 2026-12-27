import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createKitSurfaceBatch } from '../src/render/kitSurfaceBatch.js';

test('kit stock keeps hard outward faces, per-corner paint, named spans and exact packed bounds', () => {
  const batch = createKitSurfaceBatch();
  batch.part('housing');
  batch.box([.4, -.2, .1], [.8, .34, .6], 0xffffff, [1, .5, .25, 0]);
  batch.part('cover');
  batch.face([[0, 0, 0], [1, 0, 0], [1, .5, 0], [0, .5, 0]], 0xff0000);
  const g = batch.finish(), { position, normal, color } = g.attributes;
  assert.deepEqual(g.userData.parts, [
    { name: 'housing', start: 0, count: 36 }, { name: 'cover', start: 36, count: 6 },
  ]);
  assert.deepEqual([...color.array.slice(0, 12)], [255, 255, 255, 128, 128, 128, 64, 64, 64, 0, 0, 0]);
  const a = new THREE.Vector3(), b = a.clone(), c = a.clone(), n = a.clone();
  for (let i = 0; i < g.index.count; i += 3) {
    a.fromBufferAttribute(position, g.index.getX(i));
    b.fromBufferAttribute(position, g.index.getX(i + 1));
    c.fromBufferAttribute(position, g.index.getX(i + 2));
    n.fromBufferAttribute(normal, g.index.getX(i));
    assert.ok(b.sub(a).cross(c.sub(a)).normalize().dot(n) > .999999);
    if (i < 36) assert.ok(a.multiplyScalar(1 / g.userData.units).sub(c.set(.4, -.2, .1)).dot(n) > 0);
  }
  const expected = g.boundingSphere.clone();
  g.computeBoundingSphere();
  assert.ok(g.boundingSphere.equals(expected));
});

test('a lamp keeps its local mounting transform and needs no paint stream', () => {
  const batch = createKitSurfaceBatch({ painted: false, units: 1 });
  const plate = new THREE.PlaneGeometry(2, 2);
  const matrix = new THREE.Matrix4().makeRotationX(-Math.PI / 2).setPosition(2, 3, 4);
  batch.part('lens');
  batch.copy({ geometry: plate, matrix }, 0xffffff);
  const g = batch.finish();
  assert.equal(g.attributes.color, undefined);
  assert.equal(g.attributes.normal.getY(0), 1);
  assert.deepEqual(g.boundingBox.min.toArray(), [1, 3, 3]);
  assert.deepEqual(g.boundingBox.max.toArray(), [3, 3, 5]);
  assert.equal(g.index.count, plate.index.count);
});
