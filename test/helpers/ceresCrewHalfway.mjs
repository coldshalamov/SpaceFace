// The Ceres crew's whole job is about 55,000 steps, more than GitHub's ten minutes a file allow. It is proved in
// two files that meet where the plate is between the carrier's rails and the winch takes over ('seat').
// The first file plays there from a new world. The second starts from the save the first one made there.
// To make that save again, or one of another seed, run the first file with CERES_KEEP_HALFWAY=<folder> and copy the result to
// test/fixtures/ceres-crew-halfway.
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {gunzipSync,gzipSync} from 'node:zlib';
import {CERES_WORKFLEET_CONTRACT as C} from '../../src/data/ceresWorkfleet.js';
import {wrapAngleAtan2} from '../../src/core/math.js';
import {createAuthoritativeRuntime} from '../../src/runtime/createAuthoritativeRuntime.js';
import {makeShipEntitySpec} from '../../src/systems/ships.js';

const DT=1/60,LABEL='Ceres observation route';
const fixture=seed=>new URL(`../fixtures/ceres-crew-halfway/seed${seed}.json.gz`,import.meta.url);
const keepFolder=process.env.CERES_KEEP_HALFWAY;
export const plates=state=>state.entityList.filter(e=>e.alive&&e.data?.worldRecordId===C.identities.payload);
export const crewBodies=state=>state.entityList.filter(e=>e.alive&&e.data?.ceresWorkfleetRole);

/** Flies the watching pilot round and round its course once the tow has started. */
export function watchingPilot(runtime,course,leg=-1){
  const {state}=runtime,site=C.sitePlacement.pos;
  return {get leg(){return leg;},fly(){
    if(leg<0&&state.npcJobs?.ceresWorkfleet?.phase==='extract')leg=0;
    if(leg<0||(state.nav.autopilot?.active&&state.nav.autopilot?.label===LABEL))return;
    runtime.bus.emit('ui:setCourse',{pos:{x:course[leg][0]+site.x,z:course[leg][1]+site.z},label:LABEL,arrivalRadius:36,autopilot:true});
    leg=leg===course.length-1?2:leg+1;
  }};
}

/** The one plate, loose on the crew's line, lying straight between the open rails. */
export function assertPlateBetweenRails(state){
  const job=state.npcJobs.ceresWorkfleet,found=plates(state);assert.equal(found.length,1);
  const plate=found[0],carrier=crewBodies(state).find(e=>e.data.ceresWorkfleetRole==='breaker');
  const c=Math.cos(carrier.rot),s=Math.sin(carrier.rot),dx=plate.pos.x-carrier.pos.x,dz=plate.pos.z-carrier.pos.z;
  const along=dx*c+dz*s,across=-dx*s+dz*c,turn=wrapAngleAtan2(plate.rot-carrier.rot+Math.PI/2);
  const at=JSON.stringify({tick:state.tick,phase:job.phase,reason:job.reason,along,across,turn,vel:plate.vel});
  assert.equal(job.phase,'seat',at);assert.equal(plate.mass,1800);
  assert.ok(along>40&&along<230&&Math.abs(across)<=4&&Math.abs(turn)<=.06,at);
  assert.ok(Math.hypot(plate.vel.x,plate.vel.z)<=2,at);
  assert.equal(state.combat.attachments.byId[job.towId]?.state,'active',at);
  return {plate,carrier,job};
}

/** Saves here, loads that save and lets the crew carry on, so the second file starts where a player could. */
export async function provePlateSurvivesContinue(runtime,seed,pilot){
  const {state}=runtime,save=runtime.getSystem('save'),before=assertPlateBetweenRails(state),pos={...before.plate.pos};
  const envelope=JSON.parse(JSON.stringify(save.serialize('ceres-halfway')));
  if(keepFolder){mkdirSync(keepFolder,{recursive:true});writeFileSync(`${keepFolder}/seed${seed}.json.gz`,gzipSync(JSON.stringify({leg:pilot.leg,envelope}),{level:9}));}
  await resume(runtime,envelope);
  const {plate}=assertPlateBetweenRails(state);
  assert.ok(Math.hypot(plate.pos.x-pos.x,plate.pos.z-pos.z)<1e-6,'the plate is where the save left it');
  for(let i=0;i<120;i++)runtime.step(DT);
  assertPlateBetweenRails(state);
}
async function resume(runtime,envelope){
  assert.equal(runtime.getSystem('save').loadEnvelope(envelope,'ceres-halfway'),true);
  runtime.state.mode='flight';runtime.state.ui.screenStack=[];
  assert.equal(await runtime.getSystem('physics').prepareBackend(runtime.state),true);
}
/** Opens the save the first file made, and returns the watching pilot's place on its course. */
async function continueFromHalfway(runtime,seed){
  const kept=JSON.parse(gunzipSync(readFileSync(fixture(seed))).toString());
  runtime.getSystem('world').enterSector(C.sectorId);runtime.step(DT);
  assert.equal(await runtime.getSystem('physics').prepareBackend(runtime.state),true);
  await resume(runtime,kept.envelope);assertPlateBetweenRails(runtime.state);
  return kept.leg;
}

const STOPPED=['secured','recovery-interrupted','section-destroyed','player-retained','worker-disabled','head-disabled'];
// GitHub stops a slow test file at 600 s and says only that it timed out. Stop just before, and name the tick.
const outOfTime=()=>!!process.env.GITHUB_ACTIONS&&process.uptime()>585;

/** The second half: from the save to the receiver, then Continue there. */
export async function proveDelivery(seed,course){
  const runtime=createAuthoritativeRuntime({profileId:'production',nodeSafeOnly:true,seed}),{state}=runtime;
  try{
    state.mode='flight';state.ui.screenStack=[];
    state.playerId=runtime.spawn(makeShipEntitySpec('ship_kestrel',{isPlayer:true,player:state.player,pos:{x:0,z:0}})).id;
    const pilot=watchingPilot(runtime,course,await continueFromHalfway(runtime,seed));
    const physics=runtime.getSystem('physics'),combat=()=>runtime.getSystem('combat').kernel.attachments;
    const payload=()=>runtime.getSystem('asteroidSites').getWorldSite(C.siteId).payloads.long_plate;
    const original=plates(state)[0],life=original.occupantGeneration;
    const crew=crewBodies(state).map(e=>({e,life:e.occupantGeneration,record:e.data.worldRecordId}));assert.equal(crew.length,3);
    // The plate and the crew's three machines keep their own bodies, masses and shapes all the way.
    const sameBodies=()=>{for(const {e,life:l,record} of [{e:original,life,record:C.identities.payload},...crew]){
      const body=physics._sg02.records.get(e.id),role=e.data.ceresWorkfleetRole,at=`tick ${state.tick} ${role||'plate'}`;
      assert.ok(state.entities.get(e.id)===e&&e.occupantGeneration===l&&e.data.worldRecordId===record&&body?.entity===e,at);
      const mass=role?C.assets[role].mass:1800,boxes=role?(C.assets[role].states?.open.boxes||C.assets[role].boxes).length:C.existing.section.boxes.length;
      assert.ok(e.mass===mass&&body.spec.mass===mass&&body.colliders.length===boxes&&body.body.isEnabled()!==false,at);
    }};
    const phases=[];let last=null,job;
    for(let i=0;i<60000;i++){
      runtime.step(DT);job=state.npcJobs.ceresWorkfleet;sameBodies();pilot.fly();
      if(job.phase!==last){last=job.phase;phases.push([state.tick,last]);console.log('CERES_DELIVERY_PHASE',state.tick,last,job.blockedReason||'');}
      if(STOPPED.includes(last)||state.mode!=='flight'||outOfTime())break;
    }
    assert.equal(job.phase,'secured',`${outOfTime()?'out of time ':''}at tick ${state.tick}: ${JSON.stringify({phases,job})}`);
    assert.equal(physics._sg02.records.get(original.id).body.mass(),1800);
    assert.equal(payload().retained.receiverWorldRecordId,C.identities.cradle);assert.equal(payload().status,'released');
    assert.deepEqual(original.data.salvagePool,{});assert.equal(original.data.salvageAction,undefined);

    const pos={...original.pos};
    await resume(runtime,JSON.parse(JSON.stringify(runtime.getSystem('save').serialize('ceres-secured'))));
    assert.equal(plates(state).length,1);const kept=plates(state)[0];assert.notEqual(kept.occupantGeneration,life);
    assert.ok(Math.hypot(kept.pos.x-pos.x,kept.pos.z-pos.z)<1e-6,'Continue begins at the measured retained pose');
    const after=state.npcJobs.ceresWorkfleet,clamp=combat().get(after.receiverId);
    assert.equal(after.phase,'secured');assert.equal(clamp.state,'active');assert.equal(clamp.targetId,kept.id);
    for(let i=0;i<240;i++)runtime.step(DT);
    assert.ok(Math.hypot(kept.pos.x-C.sitePlacement.pos.x-C.route.receiverPose.x,kept.pos.z-C.sitePlacement.pos.z-C.route.receiverPose.z)<=2);
    assert.equal(kept.mass,1800);assert.equal(payload().retained.receiverWorldRecordId,C.identities.cradle);
    assert.equal(plates(state).length,1);assert.equal(physics._sg02.records.get(kept.id)?.colliders.length,5);
  }finally{runtime.dispose();}
}
