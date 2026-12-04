import test from 'node:test';
import assert from 'node:assert/strict';
import {loadRapierCompatRuntime,orchardRapierBaseline} from '../src/core/rapierCompatRuntime.js';
import {createOrchardNativeLane,installOrchardMutationObservation,quiesceOrchardMutationObservation,
 observeOrchardNativeObjects,observeOrchardWorld,ORCHARD_PUBLIC_MUTATORS} from '../src/core/anvilOrchardCollarQuery.js';
const R=await loadRapierCompatRuntime();
const baseline=orchardRapierBaseline(R);
assert.equal(baseline?.observationEnabled,true,'the actual default loader installs observation before exposing its runtime');
function fixture(){const world=new R.World({x:0,y:0,z:0}),body=world.createRigidBody(R.RigidBodyDesc.fixed()),collider=world.createCollider(R.ColliderDesc.ball(2),body);
 const lane=createOrchardNativeLane(R,world,baseline),watch=observeOrchardNativeObjects(lane,[body,collider]);return {world,body,collider,lane,watch};}
test('default loader proves all 66 mutators then leaves ordinary dispatch native until a lease',()=>{
 const rows=Object.entries(ORCHARD_PUBLIC_MUTATORS).flatMap(([className,names])=>names.map(name=>[className,name,R[className].prototype[name]]));
 assert.equal(rows.length,66);assert.ok(rows.every(([,name,fn])=>typeof fn==='function'&&fn.name===name));
 assert.equal(installOrchardMutationObservation(R),true);
 const installed=rows.map(([className,name])=>R[className].prototype[name]);
 assert.ok(installed.every((fn,index)=>fn!==rows[index][2]&&fn.name===rows[index][2].name));
 assert.equal(installOrchardMutationObservation(R),true);
 assert.ok(installed.every((fn,index)=>R[rows[index][0]].prototype[rows[index][1]]===fn));
 assert.equal(quiesceOrchardMutationObservation(R),true);
 assert.ok(rows.every(([className,name,fn])=>R[className].prototype[name]===fn));
 assert.ok(ORCHARD_PUBLIC_MUTATORS.RigidBody.includes('enableCcd'));assert.ok(ORCHARD_PUBLIC_MUTATORS.Collider.includes('setVoxel'));
});
for(const [name,call] of [
 ['local translation',f=>f.collider.setTranslationWrtParent({x:1,y:0,z:2})],
 ['prototype local translation',f=>R.Collider.prototype.setTranslationWrtParent.call(f.collider,{x:1,y:0,z:2})],
 ['shape',f=>f.collider.setShape(new R.Cuboid(1,2,3))],
 ['radius',f=>f.collider.setRadius(3)],
 ['contact skin',f=>f.collider.setContactSkin(.1)],
 ['filter',f=>f.collider.setCollisionGroups(0)],
 ['material',f=>f.collider.setFriction(.5)],
 ['body type',f=>f.body.setBodyType(R.RigidBodyType.KinematicPositionBased,false)],
 ['CCD',f=>f.body.enableCcd(true)],
 ['root',f=>f.body.setTranslation({x:4,y:0,z:7},false)],
 ['mass',f=>f.body.setAdditionalMass(12,false)],
 ['enable',f=>f.collider.setEnabled(false)],
])test(`observes public ${name} mutation before and after native dispatch`,()=>{
 const f=fixture();try{assert.equal(f.watch.serial(),0);call(f);assert.ok(f.watch.serial()>=2);assert.equal(f.lane.verify(),true);}finally{f.watch.retire();f.world.free();}
});
test('invalid input dirties before an original setter exception and preserves thrown identity',()=>{
 const f=fixture(),error=Error('read-input');let seen;
 try {const shape={intoRaw(){seen=f.watch.serial();throw error;}};assert.throws(()=>f.collider.setShape(shape),e=>e===error);assert.ok(seen>=1);assert.ok(f.watch.serial()>=2);}
 finally{f.watch.retire();f.world.free();}
});
test('an existing subscription cannot be replaced, retrieved or retired by a second caller',()=>{
 const f=fixture();try {assert.equal(observeOrchardNativeObjects(f.lane,[f.collider]),null);f.collider.setRadius(4);assert.ok(f.watch.serial()>0);assert.equal(f.watch.retire(),true);assert.equal(f.watch.serial(),null);assert.equal(f.watch.retire(),false);}
 finally{f.world.free();}
});
test('unregistered bodies retain setter return, receiver and native values',()=>{
 const world=new R.World({x:0,y:0,z:0}),body=world.createRigidBody(R.RigidBodyDesc.dynamic()),c=world.createCollider(R.ColliderDesc.ball(1),body);
 const vectorPrototype=Object.getPrototypeOf(body.translation());
 try{assert.equal(body.setTranslation({x:3,y:0,z:4},false),undefined);const t=body.translation();assert.equal(Object.getPrototypeOf(t),vectorPrototype);assert.deepEqual([t.x,t.y,t.z],[3,0,4]);assert.equal(c.setRadius(2),undefined);assert.equal(c.radius(),2);}
 finally{world.free();}
});
test('unregistered worlds retain ordinary solves and exact dispatch exceptions',()=>{
 const world=new R.World({x:0,y:0,z:0}),body=world.createRigidBody(R.RigidBodyDesc.dynamic());
 const error=Error('unregistered pipeline failure'),original=world.physicsPipeline.step;let receiver;
 try{
  world.createCollider(R.ColliderDesc.ball(1),body);body.setLinvel({x:3,y:0,z:0},true);
  assert.equal(world.step(),undefined);assert.ok(body.translation().x>0);
  world.physicsPipeline.step=function(){receiver=this;throw error;};
  assert.throws(()=>R.World.prototype.step.call(world),e=>e===error);assert.equal(receiver,world.physicsPipeline);
 }finally{world.physicsPipeline.step=original;world.free();}
});
test('a lease installs observation on shared dispatch and retirement restores native dispatch',()=>{
 const world=new R.World({x:0,y:0,z:0}),ordinary=new R.World({x:0,y:0,z:0});
 const body=world.createRigidBody(R.RigidBodyDesc.dynamic()),peer=ordinary.createRigidBody(R.RigidBodyDesc.dynamic());
 const nativeStep=world.step,nativeTranslate=body.setTranslation;
 let watch,gate;
 try{
  world.createCollider(R.ColliderDesc.ball(1),body);ordinary.createCollider(R.ColliderDesc.ball(1),peer);
  assert.equal(body.setTranslation,nativeTranslate);assert.equal(world.step,nativeStep);
  assert.equal(nativeTranslate.call(body,{x:2,y:0,z:0},false),undefined);assert.equal(body.translation().x,2);
  const lane=createOrchardNativeLane(R,world,baseline);
  watch=observeOrchardNativeObjects(lane,[body]);gate=observeOrchardWorld(lane);
  assert.ok(watch);assert.ok(gate);gate.enable();
  const observedTranslate=body.setTranslation,observedStep=world.step;
  assert.notEqual(observedTranslate,nativeTranslate);assert.notEqual(observedStep,nativeStep);
  observedTranslate.call(body,{x:4,y:0,z:0},false);
  assert.equal(body.translation().x,4);assert.equal(watch.serial(),2);
  body.setLinvel({x:6,y:0,z:0},true);peer.setLinvel({x:6,y:0,z:0},true);
  gate.phase('contacts');observedStep.call(world);observedStep.call(ordinary);
  assert.equal(body.translation().x,4);assert.ok(peer.translation().x>0);assert.equal(gate.serial(),1);
  gate.phase('solve');assert.equal(gate.permit(),true);observedStep.call(world);
  const advanced=body.translation().x;assert.ok(advanced>4);
  observedStep.call(world);
  assert.equal(body.translation().x,advanced);assert.equal(gate.serial(),2);
  assert.equal(lane.verify(),true);
  watch.retire();watch=null;gate.retire();gate=null;
  assert.equal(R.RigidBody.prototype.setTranslation,nativeTranslate);assert.equal(R.World.prototype.step,nativeStep);
  // A dispatch cached while the lease was active forwards natively after restoration.
  assert.equal(observedTranslate.call(body,{x:5,y:0,z:0},false),undefined);assert.equal(body.translation().x,5);
 }finally{watch?.retire();gate?.retire();ordinary.free();world.free();}
});
test('overlapping leases keep the shared observer installed until the final retirement',()=>{
 const nativeRadius=R.Collider.prototype.setRadius,f=fixture();
 const peer=f.world.createRigidBody(R.RigidBodyDesc.fixed()),peerCollider=f.world.createCollider(R.ColliderDesc.ball(1),peer);
 let peerWatch;
 try{
  peerWatch=observeOrchardNativeObjects(f.lane,[peer,peerCollider]);assert.ok(peerWatch);
  const observedRadius=R.Collider.prototype.setRadius;assert.notEqual(observedRadius,nativeRadius);
  f.watch.retire();
  assert.equal(R.Collider.prototype.setRadius,observedRadius,'the remaining lease still owns observation');
  f.collider.setRadius(5);assert.equal(peerWatch.serial(),0);
  peerCollider.setRadius(4);assert.equal(peerWatch.serial(),2);
  peerWatch.retire();peerWatch=null;
  assert.equal(R.Collider.prototype.setRadius,nativeRadius);
 }finally{peerWatch?.retire();f.watch.retire();f.world.free();}
});
test('later foreign prototype wrappers are preserved and refuse a repeated installation',()=>{
 const prototype=R.Collider.prototype,original=prototype.setShape,foreign=function(...args){return original.apply(this,args);};prototype.setShape=foreign;
 try{assert.equal(installOrchardMutationObservation(R),false);assert.equal(prototype.setShape,foreign);}finally{prototype.setShape=original;}
});
