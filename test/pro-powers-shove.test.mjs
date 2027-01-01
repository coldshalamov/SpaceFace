import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { PowerFx } from '../src/render/vfx/kit/powerFx.js';
import { SHOVE_LOOK, shoveFrontRadius } from '../src/render/vfx/kit/powerShove.js';
import { DistortionField } from '../src/render/weapons/distortionField.js';
import { applyPowerLight } from '../src/render/vfx/kit/powerVisualShared.js';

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

test('Shove leaves its picture to the swarm: one violet-white lamp, no sheets, no bent air, no sparks',()=>{
  const f=fixture(50),before=JSON.stringify(f.state.entityList);
  f.step(1);
  assert.equal(JSON.stringify(f.state.entityList),before);assert.equal(f.lights.size,1);
  assert.equal([...f.lights.values()][0].color.getHex(),0xcfc0ff);
  for(let tick=2;tick<=25;tick++){
    f.step(tick);
    assert.equal(f.fx.sheets.sustainedCursor,0);
    assert.equal(f.distortion.slots.filter(s=>s.alive).length,0);
  }
  assert.equal(f.fx.sparks.emitted,0);
  f.dispose();
});

test('the lamp flashes at your hull, then reaches out as far as the force has',()=>{
  const f=fixture();
  assert.equal(shoveFrontRadius(170,0),0);assert.equal(shoveFrontRadius(170,.175),85);
  assert.equal(shoveFrontRadius(170,.35),170);assert.equal(SHOVE_LOOK.pulseS,.12);
  f.step(1);
  const lamp=[...f.lights.values()][0],peak=lamp.intensity,near=lamp.distance;assert.ok(peak>10);
  for(let tick=2;tick<=18;tick++)f.step(tick);
  assert.ok(lamp.intensity>0&&lamp.intensity<peak);assert.ok(lamp.distance>near*1.5);
  assert.deepEqual([lamp.position.x,lamp.position.z],[0,0]);
  for(let tick=19;tick<=22;tick++)f.step(tick);
  assert.equal(lamp.intensity,0);
  f.state.fields.active=[];f.step(23);assert.equal(f.lights.size,0);f.dispose();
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
