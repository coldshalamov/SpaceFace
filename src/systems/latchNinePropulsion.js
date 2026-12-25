// Bounded force allocation to actual authored sockets. No position/velocity writes.
import {LATCH_GEOMETRY as G} from '../data/latchNineGeometry.js';
import {readLatchNative,requestLatchPaddles} from '../core/latchNineNative.js';
import {writeOwnedPhysicsControl,cancelOwnedPhysicsControl,physicsBodyNativeReady} from '../core/physicsAuthority.js';
import { clampNumber } from '../core/math.js';
const live=new WeakMap();
const mirroredFrames=new WeakMap();
// The authored sockets and the yaw weighting are fixed for all solver passes.
const YAW_WEIGHT = 0.06;
const columns = G.thrusters.map(({ exhaust, position, maxForce }) => {
  const x = -exhaust[0], z = -exhaust[2];
  const yaw = position[0] * z - position[2] * x;
  return { x, z, yaw, maxForce, denominator: x*x + z*z + yaw*yaw*YAW_WEIGHT };
});
export function stepLatchPropulsion(state,entity,dt){
 const frame=readLatchNative(entity),service=entity?.data?.latchNineService,box=service?.box;
 if(!frame||state.entities?.get(entity.id)!==entity||!physicsBodyNativeReady(entity)||!Number.isFinite(entity.pos?.x)||!Number.isFinite(entity.pos?.z)||state.mode!=='flight'||state.world?.currentSectorId!==service?.sectorId||!Number.isFinite(dt)||dt<=0||!box||!['minX','maxX','minZ','maxZ'].every(k=>Number.isFinite(box[k]))||box.minX>box.maxX||box.minZ>box.maxZ){forgetLatchPropulsion(entity);return false;}
 const yaw=Number.isFinite(entity.rot)?Math.atan2(Math.sin(entity.rot),Math.cos(entity.rot)):0,c=Math.cos(yaw),s=Math.sin(yaw),x=entity.pos.x,z=entity.pos.z;
 const anchor={x:(box.minX+box.maxX)/2,z:(box.minZ+box.maxZ)/2};
 const fx=clampNumber((anchor.x-x)*34-(entity.vel?.x||0)*160,-1600,1600),fz=clampNumber((anchor.z-z)*34-(entity.vel?.z||0)*160,-1600,1600);
 const desire=[c*fx+s*fz,-s*fx+c*fz,clampNumber(-yaw*600-(entity.angVel||0)*650,-1400,1400)];
 const values=new Array(columns.length).fill(0);
 // Fixed bounded coordinate descent, deterministic and nonnegative; yaw is dimensionally
 // weighted so translation is not sacrificed merely to match a long moment arm.
 const residual=[...desire];
 for(let pass=0;pass<12;pass++)for(let i=0;i<columns.length;i++){
  const { x, z, yaw: moment, maxForce, denominator } = columns[i];
  const delta = (x*residual[0] + z*residual[1] + moment*residual[2]*YAW_WEIGHT) / denominator;
  const capacity = x !== 0 && x*desire[0] <= 0 ? 0 : maxForce;
  const next=clampNumber(values[i]+delta,0,capacity),change=next-values[i];values[i]=next;
  residual[0] -= x*change; residual[1] -= z*change; residual[2] -= moment*change;
 }
 const actual=desire.map((v,k)=>v-residual[k]);
 // The membrane takes game-yaw torque; the native owner converts it to physical -Y.
 const receipt=writeOwnedPhysicsControl(entity,{mode:'latch-service',source:'latch-nine',force:{x:c*actual[0]-s*actual[1],y:0,z:s*actual[0]+c*actual[1]},torque:{x:0,y:actual[2],z:0},maxSpeed:7});
 let entry=live.get(entity);
 if(!entry||entry.state!==state||entry.life!==entity.occupantGeneration||entry.bodySpec!==entity.physicsBody)
   entry={state,life:entity.occupantGeneration,bodySpec:entity.physicsBody,nativeScratch:{angles:[0,0,0],blocked:[false,false,false],controlForce:{},controlTorque:{}},pending:null,accepted:null};
 // Capture the last consumed frame before installing the next pending submission.
 acceptWitness(entry,frame);
 entry.pending={receipt,simTime:state.simTime,submittedTick:frame.tick,
   presentation:Object.freeze({force:Object.freeze([...actual]),thrusters:Object.freeze(G.thrusters.map((t,i)=>Object.freeze({id:t.id,node:t.node,position:t.position,exhaust:t.exhaust,fraction:values[i]/t.maxForce})))}),
   worldForce:{x:c*actual[0]-s*actual[1],z:s*actual[0]+c*actual[1]},torqueY:actual[2]};
 live.set(entity,entry);
 // Only the previously consumed submission may light the nozzles.
 const consumed=latchPropulsionFrame(state,entity);
 entity.latchNineMotionFrame=consumed?JSON.stringify({
  v:1,actorId:entity.id,ownerLife:entity.occupantGeneration,tick:state.tick,
  paddles:frame.angles,thrusters:consumed.thrusters.map(t=>t.fraction),
 }):null;
 const phase=state.latchNine?.phase;
 requestLatchPaddles(entity,phase==='GUIDE'?[.55,.55,.55]:phase==='APPROACH'?[0,0,.48]:[0,0,0]);
 return true;
}
function acceptWitness(entry,native){
 const pending=entry.pending;
 if(pending&&native.controlReceipt===pending.receipt&&native.controlReceiptTick===native.tick&&native.tick>pending.submittedTick)entry.accepted=pending;
}
export function latchPropulsionFrame(state,entity){
 const entry=live.get(entity),native=entry&&readLatchNative(entity,entry.nativeScratch);
 if(!entry||entry.state!==state||state.entities?.get(entity.id)!==entity||entry.life!==entity.occupantGeneration||entry.bodySpec!==entity.physicsBody||!native||!physicsBodyNativeReady(entity)||state.mode!=='flight'||state.world?.currentSectorId!==entity.data.latchNineService?.sectorId||!Number.isFinite(state.simTime))return null;
 acceptWitness(entry,native);
 const accepted=entry.accepted;
 if(!accepted||native.controlReceipt!==accepted.receipt||native.controlReceiptTick!==native.tick||state.simTime-accepted.simTime<0||state.simTime-accepted.simTime>.1)return null;
 // Identity proves ownership; this additional numeric check rejects a clamped/altered
 // native control response instead of pretending all requested nozzle thrust was applied.
 if(!['x','z'].every(k=>Math.abs(native.controlForce[k]-accepted.worldForce[k])<1e-5)||Math.abs(native.controlTorque.y-accepted.torqueY)>1e-5)return null;
 return accepted.presentation;
}
export function forgetLatchPropulsion(entity){
 const old=live.get(entity);
 if(old?.pending)cancelOwnedPhysicsControl(entity,old.pending.receipt);
 live.delete(entity);
 if(entity)entity.latchNineMotionFrame=null;
}

// Presentation only. Share one decode between the driver, wake check and plume batch.
export function readLatchNineMotionFrame(entity,state=null){
 const raw=entity?.latchNineMotionFrame;
 if(typeof raw!=='string'||raw.length>4096)return null;
 let cached=mirroredFrames.get(entity);
 if(cached?.raw!==raw){
  let f;
  try{f=JSON.parse(raw);}catch{return null;}
  if(f?.v!==1||!Number.isSafeInteger(f.tick)||!Number.isSafeInteger(f.ownerLife)||f.ownerLife<1
   ||!Array.isArray(f.paddles)||f.paddles.length!==G.paddles.length||!f.paddles.every(Number.isFinite)
   ||!Array.isArray(f.thrusters)||f.thrusters.length!==G.thrusters.length
   ||!f.thrusters.every(value=>Number.isFinite(value)&&value>=0&&value<=1))return null;
  cached={raw,actorId:f.actorId,ownerLife:f.ownerLife,tick:f.tick,
   frame:{angles:f.paddles,thrusters:f.thrusters.map(fraction=>({fraction}))}};
  mirroredFrames.set(entity,cached);
 }
 if(cached.actorId!==entity.id||cached.ownerLife!==entity.occupantGeneration)return null;
 if(state&&(!Number.isSafeInteger(state.tick)||state.tick<cached.tick||state.tick-cached.tick>3))return null;
 return cached.frame;
}

export function latchPropulsionState(entity){return live.get(entity)?.state||null;}
export function latchPropulsionFrameForEntity(entity){const state=latchPropulsionState(entity);return state?latchPropulsionFrame(state,entity):null;}
