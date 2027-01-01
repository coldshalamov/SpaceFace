// Offline casting check. No renderer, real baked kit and camera frustum.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as T from 'three';
import { rackSteel } from '../../../src/render/opening/cabinet/rackParts.js';
import { escapeFleet } from '../../../src/render/opening/escapeFleet.js';

T.TextureLoader.prototype.loadAsync = async () => new T.Texture();
globalThis.fetch = async url => new Response(await readFile(url));
const root = new T.Group(), camera = new T.PerspectiveCamera(48,16/9,.1,500);
const steel = await rackSteel(m => m);
const fleet = await escapeFleet(root,{steel});
const batches = root.children[0].children;
assert.equal(batches.length,19);
const point = new T.Vector3(), matrix = new T.Matrix4(), check = new T.Matrix4();
for (const distance of [20,45,100,0,-20]) {
  fleet.begin(camera);
  for (let i=0; i<40; i++) {
    const d = distance || [20,45,100][Math.floor(i/6)%3];
    matrix.makeTranslation((i-20)*.1,0,-d);
    fleet.put(i,matrix);
  }
  fleet.end();
  let hulls=0, triangles=0, calls=0;
  const colors = new Set();
  for (const b of batches) {
    assert(b.count <= b.instanceMatrix.count);
    const { position, uv } = b.geometry.attributes;
    assert(position.array.every(Number.isFinite));
    for (let j=0; j<uv.count; j+=3) {
      const tile = Math.floor(uv.getX(j)/128);
      assert(tile>=0 && tile<=9);
      for (let k=1; k<=2; k++) assert.equal(Math.floor(uv.getX(j+k)/128),tile);
    }
    if (!b.visible) continue;
    calls++;
    triangles+=position.count/3*b.count;
    if (b.name==='flightPack') continue;
    if (distance>0) assert(b.name.endsWith(distance===20?'':distance===45?'Mid':'Far'));
    hulls+=b.count;
    for (let j=0; j<b.count; j++) {
      b.getMatrixAt(j,check);
      point.set(1.9,.68,0).applyMatrix4(check);
      const id=Math.round((point.x-1.9)*10)+20;
      assert(Math.abs(point.y-.68)<1e-5 && Math.abs(point.x-(id-20)*.1-1.9)<1e-5);
      if (id<12) {
        const color=new T.Color();
        b.getColorAt(j,color);
        colors.add(color.getHex());
      }
    }
  }
  assert.equal(hulls,distance<0?0:40);
  assert.equal(colors.size,distance<0?0:12);
  assert(triangles<160000 && calls<=19);
  console.log(distance || 'mixed',hulls,triangles,calls);
}
fleet.dispose();
assert.equal(root.children.length,0);
await steel.dispose();
