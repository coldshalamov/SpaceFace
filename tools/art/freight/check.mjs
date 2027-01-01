// Offline asset checks only. No game, scene renderer or browser.
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import * as T from 'three';
import {trainParts} from '../../../src/render/opening/cabinet/trainParts.js';

globalThis.fetch=async path=>new Response(await readFile(path));
const steel=new T.MeshStandardMaterial();
const kit=await trainParts(steel);
const names=new Set(), materials=new Set();
const cars=Array.from({length:6},(_,i)=>kit.car(i));
for(const car of cars){
  names.add(car.name);
  const costs=[];
  for(const [i,{object}] of car.levels.entries()){
    const g=object.geometry;
    materials.add(object.material);
    g.computeBoundingBox();
    const {min,max}=g.boundingBox;
    assert(min.x>=-4.05 && max.x<=4.05 && min.z===-12 && max.z===12);
    assert(Math.abs(min.y+2.44)<.001 && max.y<=6);
    const {position,uv,normal}=g.attributes;
    const cost=position.count/3;
    costs.push(cost);
    assert(Number.isInteger(cost) && cost<=[12000,3000,600][i]);
    for(let j=0;j<position.count;j++){
      assert(uv.getX(j)>=0 && uv.getX(j)<1280);
      assert(Math.abs(Math.hypot(normal.getX(j),normal.getY(j),normal.getZ(j))-1)<.001);
    }
  }
  assert.equal(car.clone().levels.length,3);
  console.log(car.name,...costs);
}
assert.equal(names.size,4);
assert.equal(materials.size,1);
kit.dispose();
