import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { enterTare, tickTare } from '../src/features/tare/runtime.js';
import { followDrawer } from '../src/render/opening/well/camera.js';
import { loadKit } from '../src/render/opening/well/kit.js';
import { hallLod } from '../src/render/opening/cabinet/hallLod.js';
import { box612 } from '../src/render/opening/thing/box612.js';
import { climbView } from '../src/render/opening/climb/view.js';

test('the yard is built before flight, with constant lights and finite batches', async t => {
  t.mock.method(T.TextureLoader.prototype,'loadAsync', async () => new T.Texture());
  t.mock.method(globalThis,'fetch', async path => new Response(await readFile(path)));
  // Use the real hulls, without a DOM image decoder.
  t.mock.method(GLTFLoader.prototype,'loadAsync', async function(path) {
    const b=await readFile(path);
    const len=b.readUInt32LE(12);
    const json=JSON.parse(b.subarray(20,20+len));
    json.materials=json.materials.map(({name}) => ({name}));
    delete json.images;
    delete json.textures;
    b.fill(32,20,20+len);
    b.write(JSON.stringify(json),20,len);
    return this.parseAsync(b.buffer.slice(b.byteOffset,b.byteOffset+b.length),'');
  });
  const kit=await loadKit();
  const scene=new T.Scene(), camera=new T.PerspectiveCamera(50,16/9,2,780);
  const site=enterTare('climb'), chase=followDrawer(camera,site);
  const cans=Object.entries(await hallLod()).filter(([name])=>name.startsWith('LOD2_'))
    .map(([,geometry])=>({geometry,material:kit.iron}));
  const drawer=await box612();
  t.after(()=>drawer.dispose());
  const yard=await climbView(scene,kit,site,{room:new T.Group(),cans,space:new T.Texture()},drawer);
  const initial=new Set();
  scene.traverse(o=>initial.add(o));
  let peak=0, batches=0, leaders=0, towTris=0, towCalls=0;
  const input={moveX:0,moveZ:-1,aimWorld:{x:0,z:-1850}};
  for(let i=0; i<14500 && !site.climb.tow?.stand?.title; i++) {
    input.rope=i===1300;
    tickTare(site,input);
    if(i%10 && site.climb.tow?.start!==site.state.simTime) continue;
    chase.follow(1/60,site.state.simTime);
    yard(site.state.simTime,camera);
    scene.updateMatrixWorld();
    scene.traverse(o=>{if(o.isLOD) o.update(camera);});
    let calls=0, tris=0, lights=0;
    scene.traverseVisible(o=>{
      assert.ok(initial.has(o));
      if(o.isLight) lights++;
      if(!o.isMesh) return;
      assert.ok(o.matrixWorld.elements.every(Number.isFinite));
      const count=o.isInstancedMesh ? o.count : 1;
      if(!count) return;
      if(o.isInstancedMesh) assert.ok(o.instanceMatrix.array.subarray(0,count*16).every(Number.isFinite), [i,o.instanceMatrix.count,count,o.geometry.type,o.material.name].join(" "));
      if(o.parent.name==='First forty') leaders=Math.max(leaders,count);
      calls++;
      tris+=count*(o.geometry.index?.count ?? o.geometry.attributes.position.count)/3;
    });
    assert.equal(lights,6);
    if(site.climb.tow && !site.climb.tow.stand) {
      towTris=Math.max(towTris,tris);
      towCalls=Math.max(towCalls,calls);
    }
    peak=Math.max(peak,tris);
    if(calls>batches && calls>54) console.log('peak at',i/60,calls,site.climb.tow?.stand?.travel);
    batches=Math.max(batches,calls);
  }
  assert.ok(leaders>0);
  console.log('tow with the first forty, excluding actor and post',towTris,towCalls);
  console.log('yard including fleet, excluding actor and post',peak,batches);
  assert.ok(site.climb.tow?.stand?.title);
  const { cutters, barges } = site.climb;
  assert.ok(cutters.some(b=>b.at>20 && b.at<30));
  assert.ok(cutters.some(b=>b.at>35 && barges.some(h=>h.at===b.at)));
  assert.ok(barges.filter(b=>b.at!==null).length>=2);
  assert.ok(peak<=300000 && batches<=60);
});
