import {readFile} from 'node:fs/promises';
import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import assert from 'node:assert/strict';
import {box612} from '../../../src/render/opening/thing/box612.js';
GLTFLoader.prototype.loadAsync=async function(file){
  return this.parseAsync(Uint8Array.from(await readFile(file)).buffer,'');
};
T.TextureLoader.prototype.loadAsync=async function(file){
  const bytes=await readFile(file);
  assert.equal(bytes.toString('ascii',8,12),'WEBP');
  return new T.Texture();
};
async function measure(options={}){
  const tin=await box612(options),{root,lamp,drum}=tin;
  const meshes=root.children;
  assert.equal(new Set(meshes.map(m=>m.material)).size,3);
  const tris=meshes.reduce((n,m)=>n+m.geometry.attributes.position.count/3,0);
  console.log(options,tris);
  assert(tris>0&&tris<=(options.far?2499:14000));
  assert(lamp.position.distanceTo(new T.Vector3(.635,.861,0))<.001);
  for(const m of meshes){
    assert.equal(m.geometry.attributes.uv.count,m.geometry.attributes.position.count);
    assert(m.geometry.attributes.position.array.every(Number.isFinite));
  }
  tin.update(2,.1,1,true);
  assert.equal(drum.rotation.x,14);
  for(const [ice,cut] of [[0,false],[.5,false],[1,true]]){
    tin.condition(ice,cut);
    assert.equal(lamp.material.uniforms.ice.value,ice);
    assert.equal(lamp.material.uniforms.loose.value,Number(cut));
  }
  tin.dispose();
}
await measure();
await measure({far:true});
for(let mask=1;mask<8;mask++)for(const far of [true,false]){
  await measure({far,nose:!!(mask&1),twin:!!(mask&2),side:!!(mask&4)});
}
