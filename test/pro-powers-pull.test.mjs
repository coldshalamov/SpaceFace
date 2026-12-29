import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { PowerFx, createPowerFxPrecompileGroup } from '../src/render/vfx/kit/powerFx.js';
import { PULL_LOOK, pullLensOffsetPx } from '../src/render/vfx/kit/powerPull.js';
import { DistortionField } from '../src/render/weapons/distortionField.js';
import { WeaponVfxPresenter } from '../src/render/weapons/presenter.js';
import { applyPowerLight } from '../src/render/vfx/kit/powerVisualShared.js';
import { PACKED_HDR_MODE, packedHdrTargetOptions } from '../src/render/post/postPresentation.js';

function fixture(count = 1) {
  const scene = new THREE.Scene(), lights = new Map();
  const bodies = Array.from({length: count}, (_,i) => ({id:i+2, type:'ship', alive:true, radius:6,
    pos:{x:Math.cos(i*2.399963)*120,z:Math.sin(i*2.399963)*120},vel:{x:0,z:0}}));
  const field = {id:'pull-a',kind:'well',center:{x:0,z:0},radius:190,strength:240};
  const state = {tick:0,simTime:0,playerId:1,entityList:bodies,entities:new Map(bodies.map(b=>[b.id,b])),
    fields:{active:[]}, settings:{}, render:{}};
  const fx = new PowerFx(scene, {setPowerLight(key,spec){
    let light=lights.get(key);if(!light){light=new THREE.PointLight();lights.set(key,light);scene.add(light);}
    applyPowerLight(light,spec);return true;
  },releasePowerLight(key){const light=lights.get(key);light?.removeFromParent();lights.delete(key);}});
  fx.update(0,state);fx.onFieldDeployed({...field,fieldId:field.id},state);state.fields.active.push(field);
  function step(tick){state.tick=tick;state.simTime=tick/60;fx.update(1/60,state);}
  return {scene,lights,bodies,field,state,fx,step};
}

test('P4: Pull builds on the real pooled owner without a GPU or simulation writes',()=>{
  const f=fixture(50),before=JSON.stringify(f.state.entityList);
  f.step(1);
  const mockRenderer={compile(scene){let count=0;scene.traverse(node=>{
    if(!node.isMesh)return;assert.ok(node.geometry);assert.ok(node.material);count++;
  });return count;}};
  assert.ok(mockRenderer.compile(f.scene)>=3);
  assert.equal(JSON.stringify(f.state.entityList),before);
  assert.equal(f.lights.size,1);assert.equal([...f.lights.values()][0].color.getHex(),0xd9c8ff);
  assert.equal([...f.lights.values()][0].distance,190);
  f.fx.dispose();assert.equal(f.lights.size,0);
});

test('P4: lens takes the live field radius and peaks smoothly inside the throat with zero outer cliff',()=>{
  const field=new DistortionField({capacity:1});
  const owner=Object.create(WeaponVfxPresenter.prototype);
  owner.wellDistortion=field;owner.state={simTime:.5,fields:{active:[{id:1,kind:'well',radius:213,
    distortionRadius:70,distortionStrength:240,center:{x:12,z:34}}]}};
  owner._wellLocal={x:0,z:0};owner.toLocalXZ=(x,z,out)=>Object.assign(out,{x,z});owner._a11y=()=>({});
  owner._syncWellDistortion();
  assert.equal(field.mesh.count,1);assert.equal(field.radius.getX(0),213);assert.equal(field.shape.getX(0),1);
  assert.equal(field.shape.getY(0),PULL_LOOK.maxOffsetPx);
  assert.equal(pullLensOffsetPx(0),0);
  assert.ok(pullLensOffsetPx(.33)>PULL_LOOK.maxOffsetPx*0.95,'throat bends strongly in the interior');
  assert.ok(pullLensOffsetPx(.5)>pullLensOffsetPx(.85),'bend tapers smoothly toward the rim');
  assert.equal(pullLensOffsetPx(1),0,'zero hard edge cliff at r=1');
  assert.equal(pullLensOffsetPx(2),0);
  const before=field.material.uniforms.uResolution.value.clone();
  field.mesh.onBeforeRender({getDrawingBufferSize(out){out.set(2560,1440);}});
  assert.notDeepEqual(field.material.uniforms.uResolution.value,before);
  assert.deepEqual(field.material.uniforms.uResolution.value.toArray(),[2560,1440]);
  field.dispose();
});

test('P4: unrelated acceleration stays dark and a well has no more than 64 live debris motes',()=>{
  const f=fixture(50);
  for(const body of f.bodies){body.vel.x=-body.pos.x;body.vel.z=-body.pos.z;}
  f.step(1);
  const [A,V,,C]=f.fx.sparks.attrs;
  let streaks=0;for(let i=0;i<f.fx.sparks.highWater;i++)if(C.getW(i)===0)streaks++;
  assert.equal(streaks,0,'velocity alone is not a contact');
  for(let tick=2;tick<=72;tick++){
    f.step(tick);let motes=0;
    for(let i=0;i<f.fx.sparks.highWater;i++)if(C.getW(i)===4&&A.getW(i)<=f.fx.time&&A.getW(i)+V.getW(i)>f.fx.time)motes++;
    assert.ok(motes<=64,`live debris=${motes} at tick ${tick}`);
  }
  assert.equal(f.lights.size,1);f.fx.dispose();
});

test('P4: empty Pull drains the existing current and light over .2 s without spawning debris',()=>{
  const f=fixture();f.step(3);
  const initial=[...f.lights.values()][0].intensity;f.step(9);
  assert.ok([...f.lights.values()][0].intensity>initial);assert.equal(PULL_LOOK.rampS,.15);
  const particles=f.fx.stats.particles,sheets=f.fx.stats.sheets;
  f.state.fields.active=[];f.step(10);assert.equal(f.lights.size,1);
  assert.ok(f.fx.stats.sheets > sheets, 'the streams drain with the light');
  const outer = f.fx.sheets.arrays[1][1];
  const start = [...f.lights.values()][0].intensity;
  for(let t=11;t<=16;t++)f.step(t);
  assert.ok([...f.lights.values()][0].intensity < start);
  assert.ok(f.fx.sheets.arrays[1][1] < outer, 'last arc contracts toward the iris');
  for(let t=17;t<=23;t++)f.step(t);
  assert.equal(f.fx.stats.particles,particles);
  assert.equal(f.fx.wells.size,0);
  assert.equal(f.lights.size,0);f.fx.dispose();
});

test('P4: existing post hook samples scene colour and existing cook warms the refraction program',()=>{
  const bloom=readFileSync(new URL('../src/render/post/spaceRenderGraph.js',import.meta.url),'utf8');
  const graph=readFileSync(new URL('../src/render/post/spaceRenderGraph.js',import.meta.url),'utf8');
  assert.match(bloom,/attachDistortionProducers/);
  assert.match(bloom,/uv = clamp\(uv \+ distortion\.xy \* step\(1e-5, distortion\.z\)/,'signed distortion envelope bends the composite sample');
  assert.match(bloom,/sampleSpaceIllustratedSceneBounded\(tScene, uv,/,'the bent uv samples the scene colour');
  assert.equal(packedHdrTargetOptions(PACKED_HDR_MODE.OFF, false).type,THREE.HalfFloatType,
    'the distortion target is RGBA16F through the shared HDR target options');
  assert.match(graph,/distortionTarget = hdrTarget/);
  const salvo=readFileSync(new URL('../src/render/vfx/salvoSections.js',import.meta.url),'utf8');
  assert.match(salvo,/const weaponDistortion = new DistortionField/);
  assert.match(salvo,/group.add\(weaponDistortion.mesh\)/);
  const group=createPowerFxPrecompileGroup();
  assert.ok(group.children.some(child=>child.name.includes('Spark')));
  for(const child of group.children){child.geometry?.dispose();child.material?.dispose();}
});
