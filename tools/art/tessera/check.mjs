import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {lampShapes,vugLamps} from '../../../src/render/opening/vugLamps.js';
GLTFLoader.prototype.loadAsync=async function(path){
  return (await this.parseAsync(Uint8Array.from(await readFile(path)).buffer,''));
};
const min=a=>Math.min(...Array.from({length:a.count},(_,i)=>a.getX(i)));
const shapes=await lampShapes();
for(const [level,row] of shapes.entries()) for(const {stone,glass} of row){
  assert.equal(min(glass.attributes.bend),1);
  assert.equal(min(stone.attributes.bend),0);
  assert((stone.attributes.position.count+glass.attributes.position.count)/3<=(level?90:900));
}
const root=new T.Group(),lamps=await vugLamps(root);
lamps.begin();
for(let i=0;i<288;i++)lamps.put(i,new T.Matrix4(),i%10,i>=40,1,.31);
lamps.end();
assert.equal(root.children.length,4);
console.log('lamps',root.children.reduce((s,m)=>s+m.count*m.geometry.attributes.position.count/3,0));
lamps.dispose();

const {stallParts}=await import('../../../src/render/opening/stallParts.js');
const stall=await stallParts({hull(parent){parent.add(new T.Group());}});
stall.setReadings(true,2);
assert.equal(stall.needle.rotation.z,-2.25);
assert.equal(stall.flap.rotation.y,Math.PI);
for(const [i,m] of stall.lumps.entries()){
  assert(m.isMesh && m.geometry.attributes.color);
  const p=m.geometry.attributes.position;
  const edges=new Map();
  const key=j=>[p.getX(j),p.getY(j),p.getZ(j)].map(x=>Math.round(1e5*x)).join(',');
  for(let j=0;j<p.count;j+=3)for(let k=0;k<3;k++){
    const a=key(j+k),b=key(j+(k+1)%3);
    assert.notEqual(a,b);
    const id=a<b?a+' '+b:b+' '+a;
    edges.set(id,(edges.get(id)||0)+(a<b?1:-1));
  }
  assert([...edges.values()].every(n=>n===0),'open cut '+i);
}
stall.dispose();

globalThis.self=globalThis;
globalThis.ProgressEvent=class {};
globalThis.createImageBitmap=async()=>({width:1,height:1});
const {tessera}=await import('../../../src/render/opening/tessera.js');
const ship=await tessera();
for(const [i,tier] of ship.tiers.entries()){
  const count=tier.children.reduce((n,m)=>n+(m.geometry.index||m.geometry.attributes.position).count/3,0);
  console.log(tier.name,count,tier.children.length);
  assert(count<=[45000,12000,2000][i]&&count>[40000,10000,1500][i]);
  if(i===2)continue;
  const lamp=tier.children.find(m=>m.name.endsWith('_lamp'));
  const ice=tier.children.find(m=>m.name.endsWith('_frost'));
  ship.pose(false,.3);
  assert(ice.visible&&lamp.visible&&lamp.rotation.z===.3);
  ship.pose(true);
  assert(!ice.visible&&lamp.visible);
}
ship.dispose();
