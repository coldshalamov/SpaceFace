import {readFile} from 'node:fs/promises';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import * as T from 'three';
import assert from 'node:assert/strict';
import * as gate from '../../../src/render/opening/gateParts.js';
GLTFLoader.prototype.loadAsync=async function(path){
  return this.parseAsync(Uint8Array.from(await readFile(path)).buffer,'');
};
const wheel=new T.Group(),pose=await gate.keeperBooth(wheel);
for(const age of [0,10,14,16])pose(age,age===16?1:0);
function check(group,max){
  let triangles=0;
  group.updateMatrixWorld();
  group.traverse(o=>{
    assert(o.matrixWorld.elements.every(Number.isFinite));
    if(o.isMesh)triangles+=o.geometry.attributes.position.count/3;
  });
  console.log(triangles,max);
  assert(triangles>0&&triangles<=max);
}
check(wheel.children[0],14000);
const light=await gate.gateLamps(wheel);
check(wheel.children[1],3000);
light(2,1);
light(2,1.08);
const heat=name=>wheel.getObjectByName(name).geometry.attributes.finishData;
assert(heat('wicks').getZ(0)>1&&heat('lens').getZ(0)===0);
light(2,2);
assert(heat('lens').getZ(0)>0&&heat('lens').getZ(heat('lens').count-1)===0);
await gate.tollPlate(wheel);
check(wheel.children[2],3000);
assert.equal(wheel.getObjectByName('tariff').material,wheel.getObjectByName('lens').material);

const {gateBarges}=await import('../../../src/render/opening/gateBarges.js');
const barges=await gateBarges();
assert.equal(barges.length,3);
for(const type of barges)for(const level of ['near','far']){
  const {bow,stern}=type[level];
  for(const part of [bow,stern]){
    const g=part.children[0].geometry;
    assert.equal(g.index.count,g.attributes.position.count);
    const z=g.attributes.position;
    const values=Array.from(g.index.array,i=>z.getZ(i));
    assert(part===bow?Math.max(...values)<=0:Math.min(...values)>=0);
    assert(values.filter(v=>v===0).length>=6);
  }
  check(new T.Group().add(bow,stern),level==='near'?2500:200);
}
