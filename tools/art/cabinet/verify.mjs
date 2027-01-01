// Node-only admission check. Exercise the real loader and shader edits with decoded images stubbed.
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import * as T from 'three';
import * as parts from '../../../src/render/opening/cabinet/rackParts.js';

globalThis.fetch = async url => new Response(await readFile(url));
T.TextureLoader.prototype.loadAsync = async () => new T.Texture();
const steel = await parts.rackSteel(m => m);
const shader = { uniforms: {}, fragmentShader: T.ShaderLib.standard.fragmentShader };
const counts = {};
async function count(key, promise, n) {
  const { geometry, material } = await promise;
  const { position, uv } = geometry.attributes;
  assert.equal(position.count % 3, 0);
  assert(position.array.every(Number.isFinite));
  for (let i = 0; i < uv.count; i++) assert(uv.getX(i) >= 0 && uv.getX(i) < 1024);
  if (!shader.uniforms.millScale) material.onBeforeCompile(shader);
  counts[key] = position.count / 3 * n;
}
for (const i of [0,1,2]) {
  await count('cell' + i, parts.cellFront(steel,i,false),2);
  await count('wall' + i, parts.cellFront(steel,i,true),i ? 314 : 315);
}
for (const [name, part] of Object.entries(await parts.suspension(steel))) {
  await count(name, part, name === 'cage' ? 48 : 54);
}
for (const [name, x, y, z] of [['jawL',-1,4.54,0],['jawR',1,4.54,0],['hose',.33,4.58,-.31]]) {
  for (const t of [0,.5,1]) {
    const m = parts.releaseMatrix(new T.Matrix4(),name,t);
    const pin = new T.Vector3(x,y,z);
    assert(pin.clone().applyMatrix4(m).distanceTo(pin)<1e-6);
  }
}
const bridge = await parts.crossingGirder(steel);
await count('crossing',bridge.crossing,4);
await count('cabin',bridge.cabin,1);
await count('drawer',parts.drawer613(steel),1);
await count('wallOf',parts.drawer613(steel,true),191);
const door = new T.Mesh(...Object.values(await parts.drawer613(steel)));
assert.equal(new T.Raycaster(new T.Vector3(-4,.5,0),new T.Vector3(1,0,0)).intersectObject(door).length,0);
assert.match(shader.fragmentShader,/cabinetRoll\( normalMap/);
assert.match(shader.fragmentShader,/mapN.xy \+= tooth/);
await count('gate',parts.gateLeaf(steel),6);
for (const key of ['cell','cell1','cell2','shards','rail','rack','jawL','jawR','hose','tube','cage',
                   'crossing','cabin','drawer','gate']) {
  const cuts = await parts.brokenSteel(steel,key);
  let total = 0;
  for (const { geometry, pivot, stockCount } of Object.values(cuts)) {
    geometry.computeBoundingBox();
    assert(geometry.boundingBox.containsPoint(new T.Vector3()), key);
    assert(pivot.toArray().every(Number.isFinite));
    total += stockCount;
    geometry.dispose();
  }
  assert.equal(total, (await steel.part(key)).geometry.attributes.position.count,key);
}
const triangles = Object.values(counts).reduce((a,b) => a+b);
console.log(counts, triangles, 'triangles');
assert(triangles < 650000);
await steel.dispose();
