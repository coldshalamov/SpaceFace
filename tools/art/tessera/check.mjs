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
