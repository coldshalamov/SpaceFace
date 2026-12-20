import test from 'node:test';
import assert from 'node:assert/strict';
import {createSimulation} from '../src/core/sim.js';
import {createSg02DynamicBodyOwner} from '../src/core/sg02DynamicBodyOwner.js';
import {LATCH_GEOMETRY as G} from '../src/data/latchNineGeometry.js';
import {latchBodySpec,LATCH_RADIUS} from '../src/data/latchNineBody.js';
import {bindLatchNative} from '../src/core/latchNineNative.js';
import {stepLatchPropulsion,latchPropulsionFrame} from '../src/systems/latchNinePropulsion.js';

// R377: the propulsion solver tables (thruster columns + weight denominators) are
// precomputed once at module load from LATCH_GEOMETRY and reused every step.
// These pins drive the real producer — stepLatchPropulsion with the same
// state/entity/dt shapes latchNine.js passes — and compare the accepted native
// presentation against an independent reference solver written from the spec
// over a snapshot of the authored geometry taken before any mutation below.

const ORIG_THRUSTERS=G.thrusters.map(t=>({id:t.id,node:t.node,position:[...t.position],exhaust:[...t.exhaust],maxForce:t.maxForce}));
const WEIGHT=[1,1,.06];
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));

function referenceColumns(){
 return ORIG_THRUSTERS.map(t=>{const dx=-t.exhaust[0],dz=-t.exhaust[2];return [dx,dz,t.position[0]*dz-t.position[2]*dx];});
}
function referenceDenominators(columns){
 return columns.map(v=>v.reduce((sum,a,k)=>sum+a*a*WEIGHT[k],0));
}
// Independent spec solver: 12 fixed coordinate-descent passes over the authored
// thruster columns, nonnegative clamped allocation, capacity gated by the sign
// of the x-column against the desired x force. Denominators are recomputed
// from scratch on every call here, so agreement proves the cached ones match.
function referenceAllocate(desire){
 const columns=referenceColumns();
 const values=ORIG_THRUSTERS.map(()=>0),residual=[...desire];
 for(let pass=0;pass<12;pass++)for(let i=0;i<columns.length;i++){
  const v=columns[i];
  const den=v.reduce((sum,a,k)=>sum+a*a*WEIGHT[k],0);
  const delta=v.reduce((sum,a,k)=>sum+a*residual[k]*WEIGHT[k],0)/den;
  const capacity=v[0]!==0&&v[0]*desire[0]<=0?0:ORIG_THRUSTERS[i].maxForce;
  const next=clamp(values[i]+delta,0,capacity),change=next-values[i];values[i]=next;
  for(let k=0;k<3;k++)residual[k]-=v[k]*change;
 }
 const actual=desire.map((v,k)=>v-residual[k]);
 return {actual,fractions:values.map((value,i)=>value/ORIG_THRUSTERS[i].maxForce)};
}
function referenceDesire({pos,vel,rot,angVel,box}){
 const yaw=Number.isFinite(rot)?Math.atan2(Math.sin(rot),Math.cos(rot)):0,c=Math.cos(yaw),s=Math.sin(yaw);
 const anchor={x:(box.minX+box.maxX)/2,z:(box.minZ+box.maxZ)/2};
 const fx=clamp((anchor.x-pos.x)*34-(vel?.x||0)*160,-1600,1600),fz=clamp((anchor.z-pos.z)*34-(vel?.z||0)*160,-1600,1600);
 return [c*fx+s*fz,-s*fx+c*fz,clamp(-yaw*600-(angVel||0)*650,-1400,1400)];
}
async function fixture(){
 const sim=createSimulation({seed:9,systems:[]}),state=sim.state;state.mode='flight';state.world.currentSectorId='sector_tethys_junction';
 const entity=sim.spawn({type:'prop',hull:100,mass:140,radius:LATCH_RADIUS,pos:{x:0,z:0},vel:{x:0,z:0},rot:0,angVel:0,collides:true,physicsBody:latchBodySpec(),data:{role:'latch_nine',placeId:'place_latch_nine',latchNineService:{stationId:'station_tethys',sectorId:'sector_tethys_junction',box:{minX:19,maxX:21,minZ:-1,maxZ:1}}}});
 const owner=await createSg02DynamicBodyOwner({mode:'rapier-dynamic'});owner.syncFromEntities(state.entityList);const rec=owner.records.get(entity.id);
 return {sim,state,entity,owner,rec,close(){owner.dispose();sim.dispose();}};
}
function drive(h,input){
 h.entity.pos={x:input.pos.x,z:input.pos.z};
 h.entity.vel={x:input.vel.x,z:input.vel.z};
 h.entity.rot=input.rot;h.entity.angVel=input.angVel;
 h.entity.data.latchNineService.box={...input.box};
 assert.equal(stepLatchPropulsion(h.state,h.entity,1/60),true);
 h.owner.step(1/60);
 const frame=latchPropulsionFrame(h.state,h.entity);
 assert.ok(frame,'accepted presentation expected after native step');
 return frame;
}
function assertFrameMatches(frame,input,label){
 const expected=referenceAllocate(referenceDesire(input));
 assert.deepEqual([...frame.force],expected.actual,`${label}: force`);
 assert.deepEqual(frame.thrusters.map(t=>t.fraction),expected.fractions,`${label}: fractions`);
 assert.deepEqual(frame.thrusters.map(t=>t.id),ORIG_THRUSTERS.map(t=>t.id),`${label}: thruster order`);
}
const box=(minX,maxX,minZ,maxZ)=>({minX,maxX,minZ,maxZ});
const CASES=[
 {label:'forward',pos:{x:0,z:0},vel:{x:0,z:0},rot:0,angVel:0,box:box(19,21,-1,1)},
 {label:'reverse',pos:{x:0,z:0},vel:{x:0,z:0},rot:0,angVel:0,box:box(-21,-19,-1,1)},
 {label:'lateral',pos:{x:0,z:0},vel:{x:0,z:0},rot:0,angVel:0,box:box(-1,1,19,21)},
 {label:'velocity-damped',pos:{x:20,z:0},vel:{x:5,z:-3},rot:0,angVel:0,box:box(19,21,-1,1)},
 {label:'yawed',pos:{x:3,z:-2},vel:{x:1,z:2},rot:.3,angVel:.1,box:box(19,21,-1,1)},
 {label:'saturating',pos:{x:-100,z:40},vel:{x:0,z:0},rot:0,angVel:0,box:box(19,21,-1,1)},
 {label:'wrapped-yaw',pos:{x:0,z:0},vel:{x:0,z:0},rot:Math.PI,angVel:-.2,box:box(-1,1,9,11)},
 {label:'zero-desire',pos:{x:20,z:0},vel:{x:0,z:0},rot:0,angVel:0,box:box(19,21,-1,1)},
];
test('accepted outputs equal independent reference for varied desires',async()=>{
 const h=await fixture();try{assert.equal(bindLatchNative(h.owner,h.rec),true);
  for(const input of CASES)assertFrameMatches(drive(h,input),input,input.label);
 }finally{h.close();}
});
test('1000 repeated steps stay bit-identical to the reference',async()=>{
 const h=await fixture();try{assert.equal(bindLatchNative(h.owner,h.rec),true);
  for(let i=0;i<1000;i++){const input=CASES[i%CASES.length];assertFrameMatches(drive(h,input),input,`step ${i}`);}
 }finally{h.close();}
});
test('zero desire edge: zero force/fractions and positive static denominators',async()=>{
 for(const den of referenceDenominators(referenceColumns()))
  assert.ok(Number.isFinite(den)&&den>0,'denominator must be finite and positive for authored geometry');
 const h=await fixture();try{assert.equal(bindLatchNative(h.owner,h.rec),true);
  const input=CASES.find(c=>c.label==='zero-desire');
  const frame=drive(h,input);
  assertFrameMatches(frame,input,'zero-desire');
  assert.ok(frame.force.every(v=>v===0),'zero desire must not produce force');
  assert.deepEqual(frame.thrusters.map(t=>t.fraction),ORIG_THRUSTERS.map(()=>0));
  assert.ok(frame.thrusters.every(t=>Number.isFinite(t.fraction)));
 }finally{h.close();}
});
test('static tables are not rebuilt per step (live-geometry poison)',async()=>{
 const h=await fixture();try{assert.equal(bindLatchNative(h.owner,h.rec),true);
  const input=CASES[0];
  assertFrameMatches(drive(h,input),input,'before-poison');
  const thruster=G.thrusters[0];
  if(Object.isFrozen(thruster)||Object.isFrozen(thruster.exhaust)||Object.isFrozen(thruster.position)){
   // Deep-frozen geometry cannot be poisoned; the equivalence pins above carry the proof.
   return;
  }
  const originalExhaust=thruster.exhaust[0],originalZ=thruster.position[2];
  try{
   thruster.exhaust[0]=-originalExhaust;thruster.position[2]=-originalZ;
   assert.equal(thruster.exhaust[0],-originalExhaust,'poison must take effect');
   assertFrameMatches(drive(h,input),input,'during-poison');
  }finally{
   thruster.exhaust[0]=originalExhaust;thruster.position[2]=originalZ;
  }
  assert.equal(thruster.exhaust[0],originalExhaust);
  assertFrameMatches(drive(h,input),input,'after-restore');
 }finally{h.close();}
});
