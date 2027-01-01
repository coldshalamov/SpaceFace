import { readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import * as T from 'three';
import sharp from 'sharp';
import { people } from '../../../src/render/opening/people.js';

globalThis.fetch=async path=>new Response(await readFile(path));
let bytes=0;
T.TextureLoader.prototype.loadAsync=async path=>{
  const {width,height}=await sharp(path).metadata();
  for (let w=width,h=height;;w=Math.max(1,w>>1),h=Math.max(1,h>>1)) {
    bytes+=4*w*h;
    if (w===1 && h===1) break;
  }
  return new T.Texture();
};
const crew=await people(null);
console.log('mipmapped RGBA8 bytes',bytes);
assert(bytes<6e6);
const camera=new T.PerspectiveCamera(48,16/9,.1,400);
const mesh=crew.root.getObjectByName('pressure-suits');
const matrix=new T.Matrix4();
const shots=process.argv[2];
async function check(distance,poses,save) {
  camera.position.set(0,0,distance);
  crew.begin(camera);
  for(let i=0;i<8;i++){
    matrix.makeTranslation((i-3.5)*1.29,0,0);
    if(save==='rear') matrix.makeRotationY(Math.PI-.32).setPosition((i-3.5)*1.29,0,0);
    crew.put(i,matrix,poses[i],1.25);
  }
  crew.finish();
  const g=mesh.geometry;
  assert.equal(crew.lamps.count,9);
  assert.equal(crew.root.children.length,2);
  const count=g.drawRange.count;
  const all=g.index.array.subarray(0,count);
  let max=0;
  for (const i of all) max=Math.max(max,i);
  const buffers=[all];
  for(const key of ['position','normal','uv']){
    const a=g.attributes[key];
    const values=a.array.subarray(0,(max+1)*a.itemSize);
    assert(values.every(Number.isFinite),key);
    assert(max<a.count);
    if(key==='uv') assert(values.every(t=>t>=0 && t<=1));
    buffers.push(values);
  }
  if (save) {
    console.log(save,'triangles incl lenses',count/3+9*crew.lamps.geometry.index.count/3);
    if (shots) await writeFile(shots+'/'+save+'.bin',Buffer.concat([new Uint32Array([count,max+1]),...buffers]
      .map(a=>Buffer.from(a.buffer,a.byteOffset,a.byteLength))));
  }
  return count;
}
const poses=['bars','point','line','stand','climb','carry','sit','lamp'];
const near=await check(4,poses,'front');
const mid=await check(16,poses,'middle');
const far=await check(40,['drift0','drift1','drift2','drift3','drift4','drift','drift','drift'],'rear');
assert(near>mid && mid>far);
for(const [d,budget] of [[4,9000],[16,1800],[40,250]]) {
  camera.position.z=d;
  for(let i=0;i<8;i++){
    crew.begin(camera);
    crew.put(i,matrix.identity(),'stand',0);
    crew.finish();
    const count=mesh.geometry.drawRange.count/3/crew.lamps.count+crew.lamps.geometry.index.count/3;
    console.log(d,i,count);
    assert(count<=budget);
  }
}
crew.begin();
crew.finish();
assert(!mesh.visible && !crew.lamps.count);
crew.begin(camera,true);
const actions=['drift','carry','rider','line','line','drift','lamp','drift'];
actions.forEach((pose,i)=>crew.put(i,matrix.makeTranslation(i,0,0),pose,1));
crew.finish();
assert.equal(crew.lamps.count,8);
crew.root.position.set(2,1,-7);
crew.root.rotation.y=.33;
for (const x of [3,-9,12]) {
  camera.position.set(x,2,12);
  crew.begin(camera);
  crew.put(6,matrix.makeRotationY(Math.PI),'lamp',2);
  crew.finish();
  crew.lamps.getMatrixAt(0,matrix);
  matrix.premultiply(crew.root.matrixWorld);
  const axis=new T.Vector3(0,0,1).transformDirection(matrix);
  const toCamera=camera.position.clone().sub(new T.Vector3().setFromMatrixPosition(matrix)).normalize();
  assert(axis.dot(toCamera)>.999);
}
crew.dispose();
