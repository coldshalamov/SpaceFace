import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import * as T from 'three';
import { teague } from '../../../src/render/opening/cabinet/teague.js';

globalThis.fetch = async url => new Response(await readFile(url));
const steel = new T.MeshStandardMaterial();
const bus = await teague(steel);
const { levels } = bus.root;
const count = group => {
  let total = 0;
  group.traverse(o => { if (o.isMesh) total += o.geometry.drawRange.count / 3; });
  return total;
};
for (const [i, { object, distance }] of levels.entries()) {
  const total = count(object);
  console.log(distance, total);
  assert(total <= [45000, 9000, 1200][i]);
  const indices = [];
  object.traverse(o => {
    if (!o.isMesh) return;
    const { attributes, index } = o.geometry;
    for (const n of index.array) {
      const a = attributes.position;
      assert(Number.isFinite(a.getY(n)) && Math.abs(a.getX(n)) <= 5.51 && Math.abs(a.getZ(n)) < 8.51);
      assert(Math.abs(new T.Vector3().fromBufferAttribute(attributes.normal, n).length() - 1) < .001);
      indices.push(n);
    }
  });
  assert.equal(new Set(indices).size, total * 3);
}
bus.point(.2, .32, true);
const near = levels[0].object;
let expected = count(near);
for (let i = 0; i < 41; i++) {
  const name = 'stitch' + String(i).padStart(2, '0');
  const splice = bus.detach(name);
  assert(splice, name);
  assert(!bus.detach(name));
  expected -= splice.geometry.attributes.position.count / 3;
  assert(splice.geometry.boundingBox.getSize(new T.Vector3()).length() < 1.3);
  assert(splice.geometry.boundingBox.containsPoint(new T.Vector3()));
  assert.equal(count(near), expected);
}
for (const key of ['upper','lower','portBulb','starboardBulb','door','port','starboard','search','light','arm','skirtL','skirtR','hook']) {
  assert(bus.detach(key), key);
}
bus.dispose();
console.log('41 independent cables and both lips release');
