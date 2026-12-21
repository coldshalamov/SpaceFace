import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createGameState} from '../src/core/gameState.js';
import {createBus} from '../src/core/eventBus.js';
import {queryEntities,CORE_FLAGS as FLAGS} from '../src/core/coreQuery.js';
import {primeCoreRows} from './helpers/primeCoreRows.js';
import {flushStepSpatialCounters,queryCollidableCenters} from '../src/core/spatialQuery.js';
import {consumePhysicsCommand} from '../src/core/physicsAuthority.js';
import {createSg02DynamicBodyOwner} from '../src/core/sg02DynamicBodyOwner.js';
import {fields} from '../src/systems/fields.js';
import {weapons} from '../src/systems/weapons.js';
const DT=1/60;
function fixture(count=64){
 const state=createGameState(17),ships=Array.from({length:count},(_,i)=>({id:i+1,occupantGeneration:i+1,type:'ship',alive:true,collides:true,
  pos:{x:8*(i%8)+8,z:8*Math.floor(i/8)},vel:{x:0,z:0},rot:0,angVel:0,radius:1,mass:100,hull:100,team:1,data:{},
  physicsBody:{schemaVersion:1,dynamic:true,mass:100,radius:1,inertiaY:40,shape:'ball',useMeasuredSkin:false,material:'ship',ccd:true}}));
 state.tick=1;state.simTime=DT;state.entities=new Map(ships.map(e=>[e.id,e]));state.entityList=ships;
 state.entityIndex={shipLike:ships,ships,projectiles:[],wrecks:[]};primeCoreRows(state);
 return {state,ships};
}
const ids=items=>items.map(e=>e.id);
test('step queries reuse output and return current bodies in ascending id order',()=>{
 const {state,ships}=fixture(),out=[];
 assert.equal(queryEntities(state,0,0,100,out,FLAGS.SHIP),out);
 assert.deepEqual(ids(out),ships.map(e=>e.id));
 const old=ships[0],fresh={...old,occupantGeneration:999,pos:{...old.pos}};
 old.alive=false;ships[0]=fresh;state.entities.set(fresh.id,fresh);
 state.tick++;primeCoreRows(state);
 assert.deepEqual(queryEntities(state,8,0,1,out,FLAGS.SHIP),[fresh]);
 assert.deepEqual(queryEntities(state,0,0,100,out,FLAGS.PROJECTILE),[]);
});
for(const warmups of [0,2,100])test(`ordinary vector mine issues exactly one authored impulse per target after ${warmups} earlier queries`,()=>{
 const {state}=fixture(),calls=[];
 for(let i=0;i<warmups;i++)queryEntities(state,0,0,100,[],FLAGS.SHIP);
 // weapons._detonateVectorMine -> schedulePhysicalBlast -> gatherPhysicalCandidates
 // gathers live candidates once through queryStepCandidates on the published step grid.
 let stepQueries = 0;
 const readStepQueries = () => { flushStepSpatialCounters(state,{recordSpatialQuery(counts){stepQueries=counts.queries;}}); };
 readStepQueries();
 weapons._detonateVectorMine.call({helpers:{}},
  {id:1000,alive:true,pos:{x:0,z:0}},{blastRadius:100,impulse:10,ownerId:1,weaponId:'test-vector-mine'},state);
 readStepQueries();
 // Blast impulses route through the physics-authority queue (deliverPhysicalImpulse ->
 // queuePhysicsImpulse), not a helpers port — read each target's authored command.
 for(const e of state.entityList){
  const command=consumePhysicsCommand(e);
  for(const impulse of command?.impulses||[])calls.push({entityId:e.id,impulse});
 }
 assert.equal(stepQueries, 1, 'one step-grid radius query serves both live and combat candidates');
 assert.equal(calls.length,64);assert.equal(new Set(calls.map(c=>c.entityId)).size,64);
 for(const call of calls){const e=state.entities.get(call.entityId),expected=10*(1-Math.max(0,Math.hypot(e.pos.x,e.pos.z)-(e.radius||0))/100);assert.ok(Math.abs(Math.hypot(call.impulse.x,call.impulse.z)-expected)<1e-12);}
});
async function nativeMine(warmups,freshScratch){
 const {state,ships}=fixture(),native=await createSg02DynamicBodyOwner({publishTelemetry:false,fixedDt:DT}),calls=[];
 try{
  native.syncFromEntities(ships);for(let i=0;i<warmups;i++)queryEntities(state,0,0,100,[],FLAGS.SHIP);
  if(freshScratch)primeCoreRows(state);
  weapons._detonateVectorMine.call({helpers:{combatPhysics:{applyImpulse:r=>{calls.push(r);return native.applyImpulse(r);}}}},
   {id:1000,alive:true,pos:{x:0,z:0}},{blastRadius:100,impulse:10,ownerId:1,weaponId:'test-vector-mine'},state);
  const result=[];for(let i=0;i<30;i++){native.step(DT);result.push({poses:ships.map(e=>[e.pos.x,e.pos.z,e.vel.x,e.vel.z,e.rot,e.angVel]),native:createHash('sha256').update(JSON.stringify(native.exportBodyRecords())).digest('hex')});}
  return {calls: calls.map(c=>({entityId:c.entityId,impulse:c.impulse})),trace:result};
 }finally{native.dispose();}
}
test('ordinary mine native impulses and every scalar/native frame equal the nonaccumulating baseline',async()=>{
 assert.deepEqual(await nativeMine(100,false),await nativeMine(100,true));
});
async function fieldTrace(freshScratch){
 const {state,ships}=fixture(),native=await createSg02DynamicBodyOwner({publishTelemetry:false,fixedDt:DT}),owner=Object.create(fields),bus=createBus();
 const helpers={queryRadius(pos,r,out){return queryCollidableCenters(state,pos,r,out);},getEntity:id=>state.entities.get(id)};
 owner.init({state,bus,helpers});owner.registerEnvironmental({id:'test-repulsor',kind:'repulsor',center:{x:0,z:0},radius:100,strength:2,falloff:1,maxAffected:16});
 try{
  native.syncFromEntities(ships);const trace=[];
  for(let i=0;i<120;i++){
   state.tick++;state.simTime+=DT;primeCoreRows(state);
   if(freshScratch)primeCoreRows(state);
   const result=owner._applyForces(DT,state,state.fields);native.step(DT);
   trace.push({result,poses:ships.map(e=>[e.pos.x,e.pos.z,e.vel.x,e.vel.z]),native:createHash('sha256').update(JSON.stringify(native.exportBodyRecords())).digest('hex')});
  }
  return trace;
 }finally{owner.destroy?.();native.dispose();bus.clear?.();}
}
test('ordinary bounded field consumer keeps force/order/maxAffected and native scalar trace equal to fresh scratch',async()=>{
 assert.deepEqual(await fieldTrace(false),await fieldTrace(true));
});
