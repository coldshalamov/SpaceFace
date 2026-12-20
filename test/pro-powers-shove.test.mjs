import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { PowerFx } from '../src/render/vfx/kit/powerFx.js';
import { SHOVE_LOOK, shoveFrontRadius } from '../src/render/vfx/kit/powerShove.js';
import { DistortionField } from '../src/render/weapons/distortionField.js';
import { applyPowerLight } from '../src/render/vfx/kit/powerVisualShared.js';
import { SHEET_KIND } from '../src/render/vfx/kit/forceSheets.js';

function fixture(count=1,foundry=true){
  const scene=new THREE.Scene(),lights=new Map(),distortion=new DistortionField();
  const bodies=Array.from({length:count},(_,i)=>({id:i+2,type:'ship',alive:true,radius:6,
    pos:{x:Math.cos(i*2.399963)*75,z:Math.sin(i*2.399963)*75},vel:{x:0,z:0}}));
  const field={id:'shove-a',kind:'repulsor',center:{x:0,z:0},radius:170,strength:900};
  const state={tick:0,simTime:0,playerId:1,entityList:bodies,entities:new Map(bodies.map(b=>[b.id,b])),
    fields:{active:[]},settings:{},render:{}};
  const fx=new PowerFx(scene,{foundryDeck:foundry,distortion:spec=>distortion.spawn(spec),setPowerLight(key,spec){
    let light=lights.get(key);if(!light){light=new THREE.PointLight();lights.set(key,light);scene.add(light);}
    applyPowerLight(light,spec);return true;
  },releasePowerLight(key){lights.get(key)?.removeFromParent();lights.delete(key);}});
  fx.update(0,state);fx.onFieldDeployed({...field,fieldId:field.id},state);state.fields.active.push(field);
  function step(tick){state.tick=tick;state.simTime=tick/60;fx.update(1/60,state);distortion.update(1/60,state.simTime);}
  return{scene,lights,distortion,bodies,field,state,fx,step,dispose(){fx.dispose();distortion.dispose();}};
}

test('P5: Shove builds without a GPU, preserves radial geometry, and has one source',()=>{
  const f=fixture(),before=JSON.stringify(f.state.entityList);
  const mockRenderer={compile(scene){let draws=0;scene.traverse(node=>{
    if(!node.isMesh)return;assert.ok(node.geometry);assert.ok(node.material);draws++;
  });return draws;}};
  f.step(1);assert.ok(mockRenderer.compile(f.scene)>=3);
  assert.equal(JSON.stringify(f.state.entityList),before);assert.equal(f.lights.size,1);
  assert.equal([...f.lights.values()][0].color.getHex(),0xffd9a0);
  assert.equal(f.distortion.material.side,THREE.DoubleSide,'the world-XZ front faces the elevated camera');
  assert.equal(f.distortion.material.forceSinglePass,true,'two-sided refraction still submits one draw');
  const slots=f.distortion.slots.filter(s=>s.alive);
  assert.equal(slots.length,3);
  for(const s of slots){assert.equal(s.mode,2);assert.equal(s.radius,170);assert.ok(s.arcSpan<Math.PI);}
  assert.ok(slots.some(s=>s.arcStart>Math.PI),'radial fronts also appear behind the source');
  f.dispose();
});

test('P5: one warm lamp travels with the leading crest after its .12 s ignition',()=>{
  const f=fixture();
  assert.equal(shoveFrontRadius(170,0),0);assert.equal(shoveFrontRadius(170,.175),85);
  assert.equal(shoveFrontRadius(170,.35),170);assert.equal(SHOVE_LOOK.pulseS,.12);
  f.step(1);const peak=[...f.lights.values()][0].intensity;assert.ok(peak>0);
  for(let tick=2;tick<=8;tick++)f.step(tick);
  const lamp = [...f.lights.values()][0];
  assert.ok(lamp.intensity > 0 && lamp.intensity < peak);
  const heading = f.fx.echoes.get(f.field.id).heading;
  const radius = shoveFrontRadius(170, 8/60);
  assert.ok(Math.abs(lamp.position.x - Math.cos(heading) * radius) < 1e-5);
  assert.ok(Math.abs(lamp.position.z - Math.sin(heading) * radius) < 1e-5);
  assert.equal(f.lights.size,1);
  assert.ok(Math.abs(f.distortion.slots[0].speed-170/.35)<1e-9);
  for(let tick=9;tick<=22;tick++)f.step(tick);
  assert.equal(lamp.intensity,0);
  f.state.fields.active=[];f.step(23);assert.equal(f.lights.size,0);f.dispose();
});

test('P5: an empty cast over plating and unrelated movement shed no matter',()=>{
  const f=fixture(50),initial=f.fx.sparks.emitted;
  for(const body of f.bodies){body.vel.x=body.pos.x*2;body.vel.z=body.pos.z*2;}
  f.step(1);assert.equal(f.fx.sparks.emitted-initial,0);
  assert.equal(initial,0,'no speculative deck births at deploy');
  f.step(25);
  assert.equal(f.fx.sparks.emitted,0);
  assert.equal(f.fx.sheets.sustainedCursor,SHOVE_LOOK.frontPieces);
  assert.equal(f.fx.sheets.arrays[3][3],SHEET_KIND.BOW_WALL);
  assert.equal(f.fx.sheets.arrays[1][1],f.field.radius);
  f.state.fields.active.length=0;f.step(26);
  assert.equal(f.fx.sheets.sustainedCursor,0);
  assert.equal(f.fx.sparks.mesh.isInstancedMesh,undefined,'one instanced geometry pool, not a mesh per particle');
  assert.equal(f.fx.sparks.geometry.isInstancedBufferGeometry,true);
  assert.equal(f.fx.sparks.material.depthTest,true);
  f.dispose();
});

test('P5: empty space sheds no deck dust, and pause does not advance the effect',()=>{
  const f=fixture(1,false),before=f.fx.sparks.emitted;
  assert.equal(before,0);f.step(1);const time=f.fx.time;
  f.fx.update(1,f.state);assert.equal(f.fx.time,time);f.dispose();
});

test('a missed render frame retires the spent Shove lamp before the next cast', () => {
  const f = fixture();
  f.step(1);
  assert.equal(f.lights.size, 1);
  f.state.fields.active.length = 0;
  f.step(61);
  assert.equal(f.lights.size, 0);
  assert.equal(f.fx.echoes.size, 0);
  f.dispose();
});
