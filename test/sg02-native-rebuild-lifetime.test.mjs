import test from 'node:test';
import assert from 'node:assert/strict';
import {createSg02DynamicBodyOwner} from '../src/core/sg02DynamicBodyOwner.js';
import {physicsBodyNativeReady,markPhysicsBodyNativeFailure,clearPhysicsBodyNativeFailure} from '../src/core/physicsAuthority.js';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
const body=(id=1)=>({id,occupantGeneration:1,type:'wreck',alive:true,hull:100,hullMax:100,collides:true,radius:6,mass:24,pos:{x:0,z:0},vel:{x:0,z:0},rot:0,angVel:0,data:{},physicsBody:{schemaVersion:1,dynamic:true,ccd:true,shape:'ball',radius:6,mass:24,inertiaY:48,revision:0}});

test('recycled id starts a fresh layered native body at the successor pose and velocity', async () => {
  const sim = createSimulation({ seed: 4242, systems: [] });
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false });
  const { id, occupantGeneration, ...spec } = body();
  try {
    const first = sim.spawn({ ...spec, vel: { x: 83, z: 0 } });
    owner.syncFromEntityLayers([], [first], 1);
    owner.step(SIM_DT);
    const previousRecord = owner.records.get(first.id);
    assert.equal(previousRecord.body.linvel().x, 83);

    assert.equal(sim.helpers.removeEntity(first.id, { immediate: true }), true);
    const second = sim.spawn({ ...spec, pos: { x: first.pos.x, z: first.pos.z } });
    assert.equal(second.id, first.id);
    assert.notEqual(second.occupantGeneration, first.occupantGeneration);
    const startX = second.pos.x;
    owner.syncFromEntityLayers([], [second], 1);
    const currentRecord = owner.records.get(second.id);
    assert.equal(currentRecord.body.linvel().x, 0, 'the new body cannot borrow its predecessor velocity');
    assert.notEqual(currentRecord, previousRecord);
    assert.equal(owner.world.bodies.len(), 1);

    owner.step(SIM_DT);
    assert.equal(second.pos.x, startX);
    owner.syncFromEntityLayers([], [second], 1);
    assert.equal(owner.records.get(second.id), currentRecord, 'an ordinary resync keeps this life');
  } finally {
    owner.dispose();
    sim.dispose();
  }
});

test('recycled id cannot reuse a static native record through the layer shortcut', async () => {
  const sim = createSimulation({ seed: 4242, systems: [] });
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false });
  const { id, occupantGeneration, ...spec } = body();
  spec.physicsBody.dynamic = false;
  try {
    const first = sim.spawn(spec);
    owner.syncFromEntityLayers([first], [], 1);
    const previousRecord = owner.records.get(first.id);

    assert.equal(sim.helpers.removeEntity(first.id, { immediate: true }), true);
    const second = sim.spawn(spec);
    assert.equal(second.id, first.id);
    assert.notEqual(second.occupantGeneration, first.occupantGeneration);
    owner.syncFromEntityLayers([second], [], 2);
    assert.notEqual(owner.records.get(second.id), previousRecord);
    assert.equal(owner.world.bodies.len(), 1);
  } finally {
    owner.dispose();
    sim.dispose();
  }
});

function failConstruction(owner,entity) {
 const create=owner.world.createCollider.bind(owner.world);
 owner.world.createCollider=()=>{throw new Error('injected construction failure');};
 owner.syncFromEntities([entity]);
 owner.world.createCollider=create;
 assert.equal(owner.records.size,0);assert.equal(physicsBodyNativeReady(entity),false);
}
test('successful scalar native reconstruction clears the old failure receipt for the same body life',async()=>{
 const owner=await createSg02DynamicBodyOwner(),e=body();try{
  failConstruction(owner,e);
  owner.rebuildWorldFromEntities([e]);
  assert.equal(owner.records.get(e.id)?.entity,e);
  assert.equal(owner._pendingNativeRebuilds.size,0);
  assert.equal(physicsBodyNativeReady(e),true,'reconstructed live native body must re-enter query/presentation eligibility');
 }finally{owner.dispose();}
});
test('a failed body removed from the next full entity sync does not regain a native collider',async()=>{
 const owner=await createSg02DynamicBodyOwner(),e=body();try{
  failConstruction(owner,e);
  owner.syncFromEntities([]);
  assert.equal(owner.records.size,0,'native retry must not resurrect a body outside the current authoritative set');
  assert.equal(owner.world.bodies.len(),0);
  assert.equal(owner._pendingNativeRebuilds.size,0);
  assert.equal(physicsBodyNativeReady(e),true);
 }finally{owner.dispose();}
});
test('a body-record reload clears a replaced owner failure receipt',async()=>{
 const owner=await createSg02DynamicBodyOwner(),donor=await createSg02DynamicBodyOwner(),e=body();try{
  donor.syncFromEntities([structuredClone(e)]);const cache=JSON.parse(JSON.stringify(donor.exportBodyRecords()));assert.ok(cache);
  failConstruction(owner,e);
  owner.rebuildWorldFromEntities([e],{bodyRecords:cache,bodyRecordsTick:0,entityIdRemap:new Map([[String(e.id),e.id]])});
  assert.equal(owner.records.get(e.id)?.entity,e);assert.equal(physicsBodyNativeReady(e),true);
 }finally{owner.dispose();donor.dispose();}
});
test('failed scalar staging retains the current owner failure receipt',async()=>{
 const owner=await createSg02DynamicBodyOwner(),e=body();try{
  failConstruction(owner,e);const world=owner.world;
  Object.defineProperty(e,'physicsSleeping',{value:'invalid',writable:false,configurable:true});
  assert.throws(()=>owner.rebuildWorldFromEntities([e]),/entity_mirror_not_writable/);
  assert.equal(owner.world,world);assert.equal(physicsBodyNativeReady(e),false);assert.equal(owner._pendingNativeRebuilds.size,1);
 }finally{owner.dispose();}
});
for(const dynamic of [true,false])test(`removed ${dynamic?'dynamic':'static'} layered failed body does not resurrect`,async()=>{
 const owner=await createSg02DynamicBodyOwner(),e=body();e.physicsBody.dynamic=dynamic;try{
  const create=owner.world.createCollider.bind(owner.world);owner.world.createCollider=()=>{throw new Error('injected');};
  owner.syncFromEntityLayers(dynamic?[]:[e],dynamic?[e]:[],1);
  assert.equal(physicsBodyNativeReady(e),false);owner.world.createCollider=create;
  owner.syncFromEntityLayers([],[],2);
  assert.equal(owner.records.size,0);assert.equal(owner.world.bodies.len(),0);assert.equal(owner._pendingNativeRebuilds.size,0);assert.equal(physicsBodyNativeReady(e),true);
 }finally{owner.dispose();}
});
test('unchanged static layer keeps its pending real body eligible for bounded retry',async()=>{
 const owner=await createSg02DynamicBodyOwner(),e=body();e.physicsBody.dynamic=false;try{
  const create=owner.world.createCollider.bind(owner.world);owner.world.createCollider=()=>{throw new Error('injected');};
  owner.syncFromEntityLayers([e],[],1);owner.world.createCollider=create;
  owner.syncFromEntityLayers([e],[],1);
  assert.equal(owner.records.get(e.id)?.entity,e);assert.equal(physicsBodyNativeReady(e),true);assert.equal(owner._pendingNativeRebuilds.size,0);
 }finally{owner.dispose();}
});
test('a replacement object using a failed id retires only the old object failure',async()=>{
 const owner=await createSg02DynamicBodyOwner(),old=body(),next=body();try{
  failConstruction(owner,old);const create=owner.world.createCollider.bind(owner.world);owner.world.createCollider=()=>{throw new Error('replacement injected');};
  owner.syncFromEntities([next]);owner.world.createCollider=create;
  assert.equal(physicsBodyNativeReady(old),true);assert.equal(physicsBodyNativeReady(next),false);
  assert.equal(owner._pendingNativeRebuilds.get(next.id).entity,next);
 }finally{owner.dispose();}
});
test('native replacement cannot clear a newer failure receipt issued by another owner',async()=>{
 const owner=await createSg02DynamicBodyOwner(),e=body(),other={};let latest;try{
  failConstruction(owner,e);latest=markPhysicsBodyNativeFailure(e,other);
  owner.rebuildWorldFromEntities([e]);
  assert.equal(owner.records.get(e.id)?.entity,e);assert.equal(physicsBodyNativeReady(e),false);
  clearPhysicsBodyNativeFailure(e,other,latest);assert.equal(physicsBodyNativeReady(e),true);
 }finally{if(latest)clearPhysicsBodyNativeFailure(e,other,latest);owner.dispose();}
});
test('explicit withdrawal retires the pending failure without retrying its absent body',async()=>{
 const owner=await createSg02DynamicBodyOwner(),e=body();try{
  failConstruction(owner,e);e.physicsBody=false;owner.syncFromEntities([e]);
  assert.equal(owner.records.size,0);assert.equal(owner.world.bodies.len(),0);assert.equal(owner._pendingNativeRebuilds.size,0);assert.equal(physicsBodyNativeReady(e),true);
 }finally{owner.dispose();}
});
