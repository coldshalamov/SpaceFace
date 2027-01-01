import {NodeIO} from '@gltf-transform/core';
import assert from 'node:assert/strict';
const doc=await new NodeIO().read('assets/opening/spoil/river.glb');
for(const node of doc.getRoot().listNodes()){
  const name=node.getName();
  if(!/^(near|far)/.test(name))continue;
  const p=node.getMesh().listPrimitives()[0].getAttribute('POSITION');
  const edges=new Map(),key=i=>p.getElement(i,[]).map(x=>Math.round(x*100000)).join();
  let degenerate=0;
  for(let i=0;i<p.getCount();i+=3)for(let j=0;j<3;j++){
    const a=key(i+j),b=key(i+(j+1)%3);
    if(a===b)degenerate++;
    const k=a<b?a+' '+b:b+' '+a;
    edges.set(k,(edges.get(k)||0)+(a<b?1:-1));
  }
  const bad=[...edges.values()].filter(x=>x!==0).length;
  const tris=p.getCount()/3;
  console.log(name,tris,bad,degenerate);
  if(bad||degenerate)process.exitCode=1;
  assert(name.startsWith('near')?tris>=400&&tris<=1200:tris>=40&&tris<=80);
}

import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {readFile} from 'node:fs/promises';
import {spoil,river} from '../../../src/render/opening/spoil.js';
import {spoilField} from '../../../src/features/tare/spoil.js';
GLTFLoader.prototype.loadAsync=async function(path){
  return this.parseAsync(Uint8Array.from(await readFile(path)).buffer,'');
};
const root=new T.Group(),camera=new T.PerspectiveCamera(54,16/9,.1,800);
const draw=await spoil(root,{}),contacts=spoilField();
assert.deepEqual(river({seed:42}),river({seed:42}));
assert(draw.cost<=60000);
let peak=0;
for(let d=0;d<4100;d+=37){
  camera.position.set(0,8,-d+20);camera.lookAt(0,0,-d-18);camera.updateMatrixWorld();
  draw({caught:true,origin:0,bus:{pos:{z:-d-14}},spoil:contacts},d/60,camera);
  let submitted=0;
  for(const b of draw.group.children){
    assert(b.instanceMatrix.array.every(Number.isFinite));
    submitted+=b.count*b.geometry.attributes.position.count/3;
  }
  peak=Math.max(peak,submitted);
}
console.log('peak',peak,'bound',draw.cost,'draws',draw.group.children.length);
assert(peak>20000&&draw.group.children.length<=8);
draw.dispose();

const {seamRock}=await import('../../../src/render/opening/seamRock.js');
const ore=await seamRock();
const size=new T.Box3().setFromObject(ore.group,true).getSize(new T.Vector3());
console.log('stand rock',size.toArray());
assert(Math.abs(Math.max(...size.toArray())-14)<1e-4);
assert.equal(ore.pieces.length,3);
const initial=ore.pieces.map(piece=>piece.position.clone());
for(const piece of ore.pieces){
  const edges=new Set();
  for(const mesh of piece.children){
    const p=mesh.geometry.attributes.position;
    const key=i=>new T.Vector3().fromBufferAttribute(p,i).toArray().join();
    for(let i=0;i<p.count;i+=3)for(let j=0;j<3;j++){
      const a=key(i+j),b=key(i+(j+1)%3);
      assert.notEqual(a,b);
      assert(!edges.has(a+' '+b));
      edges.add(a+' '+b);
    }
  }
  for(const edge of edges)assert(edges.has(edge.split(' ').reverse().join(' ')),edge);
}
ore.split(1);
ore.pieces.forEach((p,i)=>assert(Math.abs(p.position.distanceTo(initial[i])-5)<1e-5));
ore.split(0);
ore.pieces.forEach((p,i)=>assert(p.position.equals(initial[i])));
ore.dispose();
