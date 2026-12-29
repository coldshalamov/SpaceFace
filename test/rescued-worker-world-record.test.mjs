import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, SECTOR } from './helpers/rescued-worker-flight.mjs';

// H2 control: the unrelated authored yard tender (a looping round, so its job is
// not scheduled to complete mid-journey) must stay one living, unstamped body
// with its original route and a non-terminal world record through every arm.
function controlSnapshot(t){
 const e=[...t.state.entities.values()].find(x=>x.alive!==false&&x.data?.activityActorSlotId==='rhea_yard_tender');
 assert.ok(e,'control authored tender exists at boot');
 const job=t.sim.helpers.npcJobs.get(e.data.jobId)?.job;
 return {worldRecordId:e.data.worldRecordId,defId:e.data.defId,routeIds:job?.route?.map(w=>w.id)};
}
function assertControl(t,snap,label){
 const bodies=[...t.state.entities.values()].filter(x=>x.alive!==false&&x.data?.worldRecordId===snap.worldRecordId);
 assert.equal(bodies.length,1,`${label}: exactly one control body`);
 assert.equal(bodies[0].data.defId,snap.defId,`${label}: control defId`);
 assert.equal(bodies[0].data.rescuedWorkerPerson,undefined,`${label}: control carries no person stamp`);
 assert.equal(bodies[0].data.ai?.rescuedWorkerPerson,undefined,`${label}: control ai carries no person stamp`);
 if(snap.routeIds)assert.deepEqual(t.sim.helpers.npcJobs.get(bodies[0].data.jobId)?.job?.route?.map(w=>w.id),snap.routeIds,`${label}: control route`);
 const wr=t.state.world.records.byId[snap.worldRecordId];
 if(wr){assert.notEqual(wr.alive,false,`${label}: control record not tombstoned`);assert.notEqual(wr.outcome,'destroyed',`${label}: control record outcome`);}
 assert.equal(Object.keys(t.state.player.uniqueWrecks.rescuedWorkers.people).length,1,`${label}: no extra person minted for control`);
}


test('full-world casualty preserves original tombstone while rescued person returns in one durable body',async ctx=>{
 const t=boot(ctx);try{
  const original=structuredClone(t.state.world.records.byId[t.recordId]);
  assert.equal(original.outcome,'destroyed');assert.equal(original.alive,false);
  const person=t.rec().personKey;t.rescue();await t.reload();t.due();
  assert.equal(t.rec().outcome,'returned');assert.notEqual(t.rec().worldRecordId,t.recordId);
  assert.deepEqual(structuredClone(t.state.world.records.byId[t.recordId]),original,'original casualty tombstone is untouched');
  assert.equal(t.rec().worldRecordId,`${person}:return`);assert.equal(t.rec().sourceWorldRecordId,t.recordId);
  assert.equal(t.hulls().length,1);assert.equal(t.hulls()[0].data.rescuedWorkerPerson,person);
  assert.deepEqual(t.sim.helpers.npcJobs.get(t.hulls()[0].data.jobId).job.route,t.route);
  assert.equal(t.state.world.records.byId[t.recordId].outcome,'destroyed');assert.equal(t.state.world.records.byId[t.recordId].alive,false);
  const returned=t.rec().worldRecordId;await t.reload();t.due();t.rescue();t.due();
  assert.equal(t.rec().worldRecordId,returned);assert.equal(t.hulls().length,1);
  const hull=t.hulls()[0];t.state.simTime=125;t.bus.emit('entity:killed',{id:hull.id});hull.alive=false;t.state.entities.delete(hull.id);
  assert.equal(t.rec().outcome,'lost');assert.equal(t.state.world.records.byId[returned].outcome,'destroyed');
  await t.reload();t.state.simTime=250;t.due();assert.equal(t.hulls().length,0);assert.equal(t.rec().outcome,'lost');assert.equal(t.state.world.records.byId[t.recordId].alive,false);
 }finally{t.close();}
});
test('world capture and rematerialization preserve the replacement body, never summon an absent resident',ctx=>{
 const t=boot(ctx);try{
  t.rescue();t.due();assert.equal(t.rec().outcome,'returned');const first=t.hulls()[0],id=t.rec().worldRecordId;
  const w=t.sim.registry.get('world');
  w._commitSectorDurableRecords(SECTOR,{reason:'test_return_body'});
  assert.equal(t.state.world.records.byId[id].ai.rescuedWorkerPerson,t.rec().personKey);
  w._despawnEntityIds(new Set([first.id]));assert.equal(t.hulls().length,0);
  t.host._clearRuntime();t.due();assert.equal(t.hulls().length,0,'absent resident belongs to world, not a new spawn');
  w._rematerializeSectorRecords(SECTOR,{},'FULL');assert.equal(t.hulls().length,1);const restored=t.hulls()[0];
  assert.equal(restored.data.ai.rescuedWorkerPerson,t.rec().personKey);t.due();assert.equal(restored.data.rescuedWorkerPerson,t.rec().personKey);
  assert.ok(t.sim.helpers.npcJobs.get(restored.data.jobId));assert.equal(t.rec().worldRecordId,id);
 }finally{t.close();}
});
test('a deterministic return-id collision cannot relabel or seize another body',ctx=>{
 const t=boot(ctx);try{
  t.rescue();const id=`${t.rec().personKey}:return`;
  const foreign=t.sim.spawn({type:'ship',team:2,pos:{x:0,z:0},hull:100,data:{worldRecordId:id,sectorId:SECTOR,defId:'ship_wasp'}});
  const before=JSON.stringify(foreign.data);t.due();assert.equal(t.rec().outcome,'rescued');assert.equal(t.rec().worldRecordId,t.recordId);assert.equal(JSON.stringify(foreign.data),before);
 }finally{t.close();}
});
test('an existing terminal return body never receives another identity or body',ctx=>{
 const t=boot(ctx);try{
  t.rescue();t.due();const id=t.rec().worldRecordId,hull=t.hulls()[0];
  t.state.simTime=120;t.bus.emit('entity:killed',{id:hull.id});hull.alive=false;t.state.entities.delete(hull.id);
  // Older pending data may precede the final-loss owner event; the world tombstone is still final.
  t.rec().outcome='rescued';t.rec().returnedAtS=null;t.rec().lostAtS=null;t.due();
  assert.equal(t.rec().outcome,'lost');assert.equal(t.rec().worldRecordId,id);assert.equal(t.hulls().length,0);
 }finally{t.close();}
});
test('death immediately after world rematerialization cannot create a recursive rescued person',ctx=>{
 const t=boot(ctx);try{
  t.rescue();t.due();const w=t.sim.registry.get('world'),id=t.rec().worldRecordId,person=t.rec().personKey;
  w._commitSectorDurableRecords(SECTOR,{reason:'test_return_body'});w._despawnEntityIds(new Set([t.hulls()[0].id]));
  t.host._clearRuntime();w._rematerializeSectorRecords(SECTOR,{},'FULL');const body=t.hulls()[0];
  assert.equal(body.data.ai.rescuedWorkerPerson,person);
  t.bus.emit('entity:killed',{id:body.id});body.alive=false;t.state.entities.delete(body.id);
  t.bus.emit('survivorPod:ejected',{victimId:body.id});t.bus.emit('survivorPod:resolved',{id:'return-rescue',victimId:body.id,outcome:'rescued',t:110});t.due();
  assert.equal(Object.keys(t.state.player.uniqueWrecks.rescuedWorkers.people).length,1);assert.equal(t.rec().outcome,'lost');assert.equal(t.rec().worldRecordId,id);assert.equal(t.hulls().length,0);
 }finally{t.close();}
});
test('job refusal retains exactly one replacement body across Save and later admission',async ctx=>{
 const t=boot(ctx);try{
  t.rescue();const assign=t.sim.helpers.npcJobs.assign;t.sim.helpers.npcJobs.assign=()=>null;t.due();
  assert.equal(t.rec().outcome,'rescued');assert.equal(t.hulls().length,1);const id=t.rec().worldRecordId;
  await t.reload();t.due();assert.equal(t.hulls().length,1);assert.equal(t.rec().worldRecordId,id);assert.equal(t.rec().outcome,'rescued');
  t.sim.helpers.npcJobs.assign=assign;t.due();assert.equal(t.rec().outcome,'returned');assert.equal(t.hulls().length,1);assert.equal(t.rec().worldRecordId,id);
 }finally{t.close();}
});
test('legitimate already-returned legacy body keeps its existing identity and workplace',async ctx=>{
 const t=boot(ctx);try{
  t.rescue();const record=t.rec();record.worldRecordId='legacy:already-returned:rhea';record.outcome='returned';record.returnedAtS=75;
  const body=t.sim.spawn({type:'ship',team:2,pos:{...t.route[0].pos},hull:100,flags:{persistent:true},data:{defId:'ship_pelican',worldRecordId:record.worldRecordId,sectorId:SECTOR,rescuedWorkerPerson:record.personKey,persistenceOwner:'uniqueWrecks:rescuedWorkers'}});
  record.returnedEntityId=body.id;t.due();assert.equal(t.rec().worldRecordId,'legacy:already-returned:rhea');assert.equal(t.rec().sourceWorldRecordId,undefined);
  assert.equal(t.hulls().length,1);assert.ok(t.sim.helpers.npcJobs.get(body.data.jobId));
  await t.reload();t.due();assert.equal(t.rec().worldRecordId,'legacy:already-returned:rhea');assert.equal(t.hulls().length,1);assert.equal(t.rec().returnedAtS,75);assert.equal(t.state.world.records.byId[t.recordId].outcome,'destroyed');
 }finally{t.close();}
});
test('a foreign durable record at the return identity blocks migration without mutation',ctx=>{
 const t=boot(ctx);try{
  t.rescue();const id=`${t.rec().personKey}:return`;
  const body=t.sim.spawn({type:'ship',team:2,pos:{...t.route[0].pos},hull:100,homeSectorId:SECTOR,data:{worldRecordId:id,sectorId:SECTOR,defId:'ship_wasp'}});
  const w=t.sim.registry.get('world');w._commitSectorDurableRecords(SECTOR,{reason:'foreign_fixture'});w._despawnEntityIds(new Set([body.id]));
  const before=JSON.stringify(t.state.world.records.byId[id]);t.due();assert.equal(t.rec().worldRecordId,t.recordId);assert.equal(t.rec().outcome,'rescued');assert.equal(JSON.stringify(t.state.world.records.byId[id]),before);
 }finally{t.close();}
});

test('foreign live holder after migration cannot create duplicate body',ctx=>{const t=boot(ctx);try{t.rescue();t.sim.helpers.npcJobs.assign=()=>null;t.due();const id=t.rec().worldRecordId;const w=t.sim.registry.get('world');w._despawnEntityIds(new Set([t.hulls()[0].id]));t.host._clearRuntime();const foreign=t.sim.spawn({type:'ship',team:2,pos:{x:0,z:0},hull:100,data:{worldRecordId:id,sectorId:SECTOR,defId:'ship_wasp'}});t.due();assert.equal(t.hulls().length,1,'foreign live holder must block duplicate own hull');assert.equal(foreign.data.rescuedWorkerPerson,undefined);}finally{t.close();}});test('an owned terminal replacement closes pending legacy rescue even without a remembered entity id',ctx=>{
 const t=boot(ctx);try{
  t.rescue();const person=t.rec().personKey,id=`${person}:return`;
  const body=t.sim.spawn({type:'ship',team:2,pos:{...t.route[0].pos},hull:100,homeSectorId:SECTOR,data:{worldRecordId:id,sectorId:SECTOR,defId:'ship_pelican',ai:{rescuedWorkerPerson:person}}});
  // The world records death before the stale person record learns this body's numeric id.
  t.bus.emit('entity:killed',{id:body.id});body.alive=false;t.state.entities.delete(body.id);
  assert.equal(t.rec().returnedEntityId,null);t.due();
  assert.equal(t.rec().worldRecordId,id);assert.equal(t.rec().outcome,'lost');assert.equal(t.hulls().length,0);
 }finally{t.close();}
});
test('H2 pre-return body death closes the person and the delayed due return cannot revive them',async ctx=>{
 const t=boot(ctx);try{
  const control=controlSnapshot(t);
  const original=structuredClone(t.state.world.records.byId[t.recordId]);
  assert.equal(original.outcome,'destroyed');assert.equal(original.alive,false);
  t.state.simTime=20;t.rescue();assert.equal(t.rec().outcome,'rescued');
  const due=t.rec().returnDueAtS;assert.ok(due>=65&&due<=95,`returnDueAtS=${due}`);
  const routeIds=t.route.map(w=>w.id);
  // Admission is refused after the replacement body spawns: the person is still
  // 'rescued' (never 'returned') when that body dies. The delayed due sync and a
  // replayed rescue receipt afterwards must not spend a second body.
  const assign=t.sim.helpers.npcJobs.assign;t.sim.helpers.npcJobs.assign=()=>null;
  t.state.simTime=due;t.host._rescuedWorkers.sync();
  assert.equal(t.rec().outcome,'rescued','job refusal leaves the person pre-return');
  assert.equal(t.rec().returnedAtS,null);assert.equal(t.hulls().length,1);
  const returnRecordId=t.rec().worldRecordId;
  assert.equal(returnRecordId,`${t.rec().personKey}:return`);
  assert.equal(t.rec().sourceWorldRecordId,t.recordId);
  assert.equal(t.hulls()[0].data.rescuedWorkerPerson,t.rec().personKey);
  assertControl(t,control,'pre-return admission refused');
  await t.reload();t.state.simTime=Math.max(t.state.simTime,due);t.host._rescuedWorkers.sync();
  assert.equal(t.rec().outcome,'rescued');assert.equal(t.rec().returnedAtS,null);
  assert.equal(t.rec().worldRecordId,returnRecordId);assert.equal(t.hulls().length,1);
  assertControl(t,control,'pre-return reload');
  const hull=t.hulls()[0],deadId=hull.id,lossAt=Math.max(150,t.state.simTime+1);
  t.state.simTime=lossAt;t.bus.emit('entity:killed',{id:deadId});hull.alive=false;t.state.entities.delete(deadId);
  assert.equal(t.rec().outcome,'lost','pre-return body death is final for the person');
  assert.equal(t.rec().lostAtS,lossAt);assert.equal(t.rec().returnedAtS,null);
  t.sim.helpers.npcJobs.assign=assign;
  t.state.simTime=lossAt+100;t.host._rescuedWorkers.sync();
  t.bus.emit('survivorPod:resolved',{id:'rescue:rhea:one',victimId:t.rec().victimId,outcome:'rescued',t:20});
  t.bus.emit('survivorPod:ejected',{victimId:deadId});
  t.state.simTime=lossAt+200;t.due();
  assert.equal(t.rec().outcome,'lost');assert.equal(t.rec().lostAtS,lossAt);assert.equal(t.rec().returnedAtS,null);
  assert.equal(t.hulls().length,0,'delayed due return cannot revive a pre-return death');
  assert.equal(Object.keys(t.state.player.uniqueWrecks.rescuedWorkers.people).length,1,'no second person minted');
  assert.deepEqual(t.rec().workplace.route.map(w=>w.id),routeIds,'workplace route survives the loss verbatim');
  assert.equal(t.state.world.records.byId[returnRecordId].outcome,'destroyed','return body tombstone stays terminal');
  assert.equal(t.state.world.records.byId[returnRecordId].alive,false);
  assert.deepEqual(structuredClone(t.state.world.records.byId[t.recordId]),original,'original casualty tombstone untouched');
  assertControl(t,control,'after delayed replay');
  await t.reload();t.state.simTime=lossAt+500;t.host._rescuedWorkers.sync();
  assert.equal(t.rec().outcome,'lost');assert.equal(t.rec().lostAtS,lossAt);assert.equal(t.hulls().length,0);
  assertControl(t,control,'post-loss reload');
 }finally{t.close();}
});
