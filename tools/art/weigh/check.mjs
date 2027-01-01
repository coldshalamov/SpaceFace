// Node geometry test. Borrow a Cabinet material and keep its lifetime independent.
import { strict as assert } from 'node:assert';
import { readFile } from 'node:fs/promises';
import * as T from 'three';
import sharp from 'sharp';
import { scaleParts } from '../../../src/render/opening/cabinet/scaleParts.js';
import './count.mjs';

globalThis.fetch = async path => new Response(await readFile(path));
T.TextureLoader.prototype.loadAsync = async path => {
  const { width, height } = await sharp(path).metadata();
  assert.equal(width, 3 * height);
  return new T.Texture({ width, height });
};

const steel = new T.MeshStandardMaterial();
steel.addEventListener('dispose', () => assert.fail('disposed borrowed material'));
for (const far of [false, true]) {
  const kit = await scaleParts(steel, far);
  const names = 'beam saddle weight chain dial glass needle plate linkage shim booth fan bar ballast guide clerk0 clerk1 clerk2'.split(' ');
  let triangles = 0, released = 0;
  for (const name of names) {
    const { geometry: g, material } = kit.part(name);
    g.addEventListener('dispose', () => released++);
    g.computeBoundingBox();
    const { min, max } = g.boundingBox;
    const { position, normal, uv } = g.attributes;
    if (name.startsWith('clerk')) {
      const i = Number(name.at(-1));
      for (let j = 0; j < uv.count; j++) assert.equal(Math.floor(uv.getX(j) * 3), i);
      if (!i) triangles += 2;
      continue;
    }
    triangles += position.count / 3;
    assert.equal(normal.count, position.count);
    if (name === 'glass') assert.equal(material.depthWrite, false);
    else if (name === 'needle' || name === 'dial') {
      assert(material.vertexColors && !steel.vertexColors);
      assert.equal(material.onBeforeCompile, steel.onBeforeCompile);
      assert(g.attributes.color.getX(0) < (name === 'needle' ? .02 : 1.01));
    } else assert.equal(material, steel);
    if (name === 'beam') assert(min.x <= -9 && max.x >= 17);
    if (name === 'plate') {
      assert(min.x === -6 && max.x === 6 && max.y < .1);
      assert(min.z === -4 && max.z === 4);
    }
    if (name === 'shim') assert(max.x < -4 && min.z > 2.9 && max.y < -.5);
    if (name === 'needle') assert(max.y > 3 && min.z > 0);
    // Rounding the lip takes just over 1 mm off the projected radius.
    if (name === 'dial') assert(Math.abs(max.x - 4.5) < .002 && Math.abs(min.x + 4.5) < .002);
    for (let j = 0; j < uv.count; j++) {
      const tile = Math.floor(uv.getX(j) / 128);
      assert(tile >= 0 && tile <= 9 && tile === Math.floor(uv.getX(j - j % 3) / 128));
      if (name === 'linkage' && position.getY(j) < 10.45) assert(Math.abs(position.getX(j)) >= 5.7);
    }
  }
  kit.dispose();
  assert.equal(released, names.length);
  assert(triangles < (far ? 8000 : 60000));
  console.log(far ? 'far' : 'near', triangles, 'with one pose, all pivots passed');
}
