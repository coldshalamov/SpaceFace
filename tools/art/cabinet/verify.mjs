// Node-only admission check. Exercise the real loader and shader edits with decoded images stubbed.
import sharp from 'sharp';
import { readFile, readdir } from 'node:fs/promises';
import assert from 'node:assert/strict';
import * as T from 'three';
import * as parts from '../../../src/render/opening/cabinet/rackParts.js';

const nativeFetch = globalThis.fetch;
globalThis.fetch = async url => new Response(await readFile(url));
T.TextureLoader.prototype.loadAsync = async () => new T.Texture();
T.TextureLoader.prototype.load = () => new T.Texture();
const steel = await parts.rackSteel(m => m);
const shader = { uniforms: {}, vertexShader: T.ShaderLib.standard.vertexShader,
  fragmentShader: T.ShaderLib.standard.fragmentShader };
const counts = {};
async function count(key, promise, n) {
  const { geometry, material } = await promise;
  const { position, uv } = geometry.attributes;
  assert.equal(position.count % 3, 0);
  assert(position.array.every(Number.isFinite));
  for (let i = 0; i < uv.count; i++) assert(uv.getX(i) >= 0 && uv.getX(i) < 1280);
  if (shader.fragmentShader === T.ShaderLib.standard.fragmentShader) material.onBeforeCompile(shader);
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
assert.notEqual(shader.fragmentShader, T.ShaderLib.standard.fragmentShader);
assert(Object.values(shader.uniforms).some(u => u.value?.isTexture));
const registers = await parts.berthMeter(steel);
await count('meter',registers.meter,2);
await count('units',registers.units,2);
await count('meterFar',registers.meterFar,53);
await count('gate',parts.gateLeaf(steel),6);
for (const key of ['cell','cell1','cell2','scrap','shards','rail','rack','jawL','jawR','hose','tube','cage',
                   'crossing','cabin','drawer','gate']) {
  const cuts = await parts.brokenSteel(steel,key);
  if (key === 'scrap') assert(cuts.frame && cuts.door && cuts.grating && cuts.rail && cuts.pipe);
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
// Load the real three-tier GLB. Only image decoding and the canvas are stubbed.
const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
const { machines, bus } = await import('../../../src/render/opening/cabinet/machines.js');
const { fitDrawer } = await import('../../../src/render/opening/thing/drone.js');
const { place } = await import('../../../src/features/tare/cabinet.js');
globalThis.self = globalThis;
globalThis.ProgressEvent = class {};
globalThis.createImageBitmap = async () => ({ width: 1, height: 1 });
globalThis.document = { createElement: () => ({ getContext: () => ({
  fillRect() {}, fillText() {}, createRadialGradient: () => ({ addColorStop() {} }),
}) }) };
const glb = await readFile('assets/ships/parts/places/place_mining_drone.glb');
// RGBA8 including full mip chains for the new maps, six embedded drone images
// and the owner's docket. The director's environment and post passes are separate.
function bytes(w,h) {
  let total=0;
  while (w>1 || h>1) {
    total+=4*w*h;
    w=Math.max(1,w>>1);
    h=Math.max(1,h>>1);
  }
  return total+4;
}
let mapBytes=bytes(512,256);
for(const name of ['oxide','mill','hammer']){
  const {width,height}=await sharp('assets/opening/612/'+name+'.webp').metadata();
  mapBytes+=bytes(width,height);
}
const end = 20 + glb.readUInt32LE(12);
const manifest=JSON.parse(glb.subarray(20,end));
for (const { bufferView } of manifest.images) {
  const { byteOffset,byteLength } = manifest.bufferViews[bufferView];
  const start = end + 8 + byteOffset;
  const {width,height}=await sharp(glb.subarray(start,start+byteLength)).metadata();
  mapBytes+=bytes(width,height);
}
const mapDir = process.argv[2] || 'assets/opening/cabinet';
for (const file of await readdir('assets/opening/cabinet')) {
  if (!file.endsWith('.webp')) continue;
  const {width,height}=await sharp(mapDir+'/'+file).metadata();
  mapBytes+=bytes(width,height);
}
console.log(mapDir,mapBytes,'map bytes including drone and docket');
const fetchFile = globalThis.fetch;
globalThis.fetch = nativeFetch;
const { scene } = await new GLTFLoader().parseAsync(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength), '');
globalThis.fetch = fetchFile;
const people = new Map();
for (let id=559; id<=612; id++) {
  const { x, y } = place(id);
  people.set(id, { id, drone: { pos: new T.Vector3(x, 0, -y), rot: 0 } });
}
const kit = Object.fromEntries(['white','dark','iron','yellow','wall'].map(k => [k,new T.MeshStandardMaterial()]));
const site = { beat: { id:'cabinet' }, cabinet: { phase:'roll', people, at: 0 } };
const room = new T.Group();
const {box612}=await import('../../../src/render/opening/thing/box612.js');
GLTFLoader.prototype.loadAsync=async function(path){
  return this.parseAsync(Uint8Array.from(await readFile(path)).buffer,'');
};
const owner=await box612();
const draw = machines(room,kit,site,fitDrawer(scene),owner);
const tug = bus(room, { pool: () => ({ material: {} }) });
const { hallCells } = await import('../../../src/features/tare/hallLayout.js');
const { fittings } = await import('../../../src/render/opening/cabinet/fittings.js');
const { underTubes } = await import('../../../src/render/opening/cabinet/rack.js');
const camera = new T.PerspectiveCamera(48,16/9,.1,1000);
const root = new T.Group();
room.add(root);
const rig = await fittings(root,camera,hallCells(),null,underTubes);
tug({ pos: new T.Vector3(), vel: new T.Vector3(0,0,1), low:true, bumps:[606], backs:40 });
let busLod;
room.traverseVisible(o => { if (o.isLOD && o.levels.length === 3) busLod = o; });
assert(busLod?.levels[0].object.children.some(o => o.material?.defines?.CABINET_TRIMS));
tug(null);
assert.equal(busLod.parent.visible, false);
const combined = { uniforms:{}, vertexShader:T.ShaderLib.standard.vertexShader,
  fragmentShader:T.ShaderLib.standard.fragmentShader };
rig.leaf.material.onBeforeCompile(combined);
assert(combined.uniforms.tube && rig.leaf.material.map);
assert(!combined.fragmentShader.includes('textureGrad(grime'));
camera.position.set(118,7.2,-1115.5);
camera.lookAt(82,-3.6,-1136);
camera.updateMatrixWorld();
draw(5);
assert.equal(draw.lens.size,54);
const wheels = room.children.find(m => m.geometry?.attributes.position.count === registers.units.geometry.attributes.position.count);
assert.equal(wheels.count,2);
const before = wheels.instanceMatrix.array.slice();
draw(7);
assert.notDeepEqual(wheels.instanceMatrix.array.slice(0,16),before.slice(0,16));
assert.notDeepEqual(wheels.instanceMatrix.array.slice(16),before.slice(16));
let drones = 0;
for (const m of room.children) {
  if (m.isInstancedMesh && draw.materials.includes(m.material)) {
    drones += m.count*(m.geometry.index || m.geometry.attributes.position).count/3;
  }
}
assert(drones < 300000);
console.log(drones, 'submitted drone triangles at roll call');
for (const [x,y,z,u,v,w,fov] of [[118,7.2,-1115.5,82,-3.6,-1136,48],
  [108.5,3.4,-1113.5,118.5,.4,-1126,46],[118,1.9,-1113,54,2.4,-1190,46],
  [117,3.1,-1137.5,92,-1.2,-1096,52]]) {
  camera.position.set(x,y,z);
  camera.lookAt(u,v,w);
  camera.fov = fov;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  draw(7);
  rig.draw(7);
  const visible = root.children.filter(m=>m.visible);
  const hero = visible.find(m => m.geometry.attributes.position.count === door.geometry.attributes.position.count);
  if (fov !== 52) assert.equal(hero?.count,1);
  let tris=rig.leaf.geometry.attributes.position.count * 2, calls=2;
  room.traverseVisible(m => {
    if (!m.isMesh || m.isInstancedMesh && m.count === 0) return;
    calls++;
    tris += (m.isInstancedMesh ? m.count : 1)*(m.geometry.index || m.geometry.attributes.position).count/3;
  });
  console.log('Camera',x,z,'steel and drones',tris,calls);
  assert(tris < 300000 && calls <= 52);
  site.cabinet.phase = 'lamps';
  draw(7);
  rig.draw(7);
  const withTrays = room.children.filter(m => draw.trays.includes(m) && m.count);
  assert.equal(withTrays.length,2);
  const trayCost = withTrays.reduce((n,m)=>n+m.count*m.geometry.attributes.position.count/3,0);
  console.log('With trays',tris + trayCost,calls + withTrays.length);
  assert(calls + withTrays.length <= 52 && tris + trayCost < 300000);
  site.cabinet.phase = 'roll';
  draw(7);
}
camera.position.set(118,7.2,-1115.5);
camera.lookAt(82,-3.6,-1136);
camera.updateMatrixWorld();
site.cabinet.phase='file';
draw(9);
const still = wheels.instanceMatrix.array.slice();
draw(11);
assert.notDeepEqual(wheels.instanceMatrix.array.slice(0,16),still.slice(0,16));
assert.deepEqual(wheels.instanceMatrix.array.slice(16),still.slice(16));
owner.dispose();
await rig.dispose();
await steel.dispose();
assert(mapBytes < 48000000, 'Decoded maps exceed 48 MB with drone and docket');
