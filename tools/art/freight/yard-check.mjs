// Batch real castings without a game, renderer, browser or light.
import * as T from 'three';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {yard} from '../../../src/render/opening/yard.js';
import {moving} from '../../../src/render/opening/well/moving.js';
import {rackSteel} from '../../../src/render/opening/cabinet/rackParts.js';

globalThis.fetch=async path=>new Response(await readFile(path));
T.TextureLoader.prototype.loadAsync=async()=>new T.Texture();
const steel=await rackSteel(()=>{});
const parts=await yard({steel});
const lane=new T.Group();
const extents={};
for(const name of ['mast','boom','jib','bow','stern']){
  const piece=parts[name];
  const {min,max}=new T.Box3().setFromObject(piece);
  console.log(name,min.toArray(),max.toArray());
  extents[name]={min,max};
  piece.clone().traverse(o=>{
    assert(!o.isLight);
    if(!o.isMesh)return;
    const g=o.geometry;
    const {normal,uv}=g.attributes;
    assert(g.attributes.position.array.every(Number.isFinite));
    for(let i=0;i<normal.count;i++){
      assert(Math.abs(Math.hypot(normal.getX(i),normal.getY(i),normal.getZ(i))-1)<.001);
      assert(uv.getX(i)>=0 && uv.getX(i)<1280);
    }
  });
  if(name==='bow'||name==='stern'){
    assert(piece.children[1].geometry.index.count>0);
    const batch=moving(lane,piece,5);
    for(let i=0;i<5;i++)batch.put(new T.Matrix4().makeTranslation(i*41,0,0));
    batch.publish();
  }
}
assert(extents.mast.min.y>=0 && extents.mast.max.y>=42);
assert(Math.abs(extents.boom.min.x+12)<.05 && Math.abs(extents.boom.max.x-44)<.25);
assert(Math.abs(extents.jib.max.x-21)<.01 && Math.abs(extents.jib.min.x+21)<.01);
assert(extents.bow.min.z===-42 && extents.bow.max.z<.05);
assert(extents.stern.max.z===42 && extents.stern.min.z>-.05);
assert(lane.children.length<=6);
for(const mesh of lane.children)assert.equal(mesh.count,5);
console.log(lane.children.length,'batches for five barges');
parts.dispose();
await steel.dispose();
