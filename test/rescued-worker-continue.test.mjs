import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeRescuedWorkers} from '../src/systems/rescuedWorkerReturn.js';
import {rescuedWorkerMemoryFor,createContactHailOffer,contactHailAvailability} from '../src/data/contactHail.js';
import { boot, SECTOR } from './helpers/rescued-worker-flight.mjs';
import { campaignStore } from './helpers/campaignStore.mjs';

function offer(t,hull){t.state.player.targetId=hull.id;t.state.mode='flight';t.state.ui.docked=false;Object.assign(t.state.entities.get(t.state.playerId).pos,hull.pos);const availability=contactHailAvailability(t.state);assert.equal(availability.enabled,true);return createContactHailOffer(t.state,availability,'rhea-hail',t.state.simTime+10);}
// H2 helpers: durable identity snapshot (excludes lifecycle stamps, the migrated
// worldRecordId/sourceWorldRecordId pair and the remapped numeric returnedEntityId)
// and an unrelated living authored worker used as a never-touched control.
const IDENTITY_FIELDS=['personKey','memoryId','victimId','role','defId','factionId','team','sectorId','persona','ejectedAtS','workplace'];
const identityOf=(rec)=>Object.fromEntries(IDENTITY_FIELDS.map(k=>[k,structuredClone(rec[k])]));
const routeIdsOf=(rec)=>rec.workplace.route.map(w=>w.id);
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
const timeFields=['rescuedAtS','returnDueAtS','returnedAtS','lostAtS','closedAtS','hailAcknowledgedAtS'];
for(const [label,value,expected] of [['null',null,null],['absent',undefined,null],['zero',0,0],['legacy numeric string','12.5',12.5],['legacy false',false,0],['legacy empty string','',0]]){
 test(`nullable worker event normalization preserves ${label}`,ctx=>{
  const raw=Object.fromEntries(timeFields.map(k=>[k,value]));
  const normalized=normalizeRescuedWorkers({people:{person:raw}}).people.person;
  for(const key of timeFields)assert.equal(normalized[key],expected,key);
 });
}
test('actual Rhea pending return survives repeated Save/Continue and preserves its one workplace',async ctx=>{
 const t=boot(ctx);try{
  const returns=[];t.bus.on('rescuedWorker:returned',p=>returns.push(p));t.rescue();const key=t.rec().personKey,due=t.rec().returnDueAtS;
  await t.reload();await t.reload();assert.equal(t.rec().returnedAtS,null);assert.equal(t.rec().returnDueAtS,due);
  t.state.world.currentSectorId='sector_io_reach';t.due();assert.equal(t.hulls().length,0,'no return in a foreign sector');
  t.state.world.currentSectorId=SECTOR;t.due();assert.equal(t.hulls().length,1);assert.equal(t.rec().outcome,'returned');assert.equal(t.rec().personKey,key);
  assert.deepEqual(t.sim.helpers.npcJobs.get(t.hulls()[0].data.jobId).job.route,t.route);
  t.rescue();t.due();assert.equal(t.hulls().length,1,'no duplicate after repeated receipt/sync');assert.equal(returns.length,1,'one return announcement after repeated loads/receipts/sync');
 }finally{t.close();}
});
test('save while adrift still schedules the later rescue instead of fabricating epoch-zero return',async ctx=>{
 const t=boot(ctx);try{await t.reload();assert.equal(t.rec().returnDueAtS,null);t.state.simTime=25;t.rescue();assert.ok(t.rec().returnDueAtS>=70);t.due();assert.equal(t.rec().outcome,'returned');assert.equal(t.hulls().length,1);}finally{t.close();}
});
test('returned worker keeps first remembered hail through Save, then acknowledgement survives another Continue',async ctx=>{
 const t=boot(ctx);try{
  t.rescue();t.due();assert.ok(rescuedWorkerMemoryFor(t.state,t.hulls()[0]));
  await t.reload();t.due();assert.equal(t.hulls().length,1);const hull=t.hulls()[0];assert.equal(t.rec().hailAcknowledgedAtS,null);assert.ok(rescuedWorkerMemoryFor(t.state,hull));
  const first=offer(t,hull);assert.match(first.lines.join(' '),/YOU PULLED MY POD/);
  // Continue remaps entity ids; use the actual rematerialized same-record hull.
  t.bus.emit('contactHail:offer',first);const ack=t.rec().hailAcknowledgedAtS;assert.equal(ack,t.state.simTime);
  await t.reload();t.due();assert.equal(t.rec().hailAcknowledgedAtS,ack);assert.equal(rescuedWorkerMemoryFor(t.state,t.hulls()[0]),null);
  assert.doesNotMatch(offer(t,t.hulls()[0]).lines.join(' '),/YOU PULLED MY POD/);
 }finally{t.close();}
});
test('a returned worker saved before final death records one loss and cannot resurrect',async ctx=>{
 const t=boot(ctx);try{
  t.rescue();t.due();await t.reload();assert.equal(t.rec().lostAtS,null);assert.equal(t.hulls().length,1);const hull=t.hulls()[0];
  t.state.simTime=120;t.bus.emit('entity:killed',{id:hull.id});hull.alive=false;t.state.entities.delete(hull.id);
  assert.equal(t.rec().outcome,'lost');assert.equal(t.rec().lostAtS,120);
  await t.reload();t.state.simTime=200;t.due();assert.equal(t.rec().outcome,'lost');assert.equal(t.rec().lostAtS,120);assert.equal(t.hulls().length,0);
  t.bus.emit('survivorPod:ejected',{victimId:hull.id});t.bus.emit('survivorPod:resolved',{id:'second-rescue',victimId:hull.id,outcome:'rescued',t:200});t.due();assert.equal(t.rec().outcome,'lost');assert.equal(t.hulls().length,0);
 }finally{t.close();}
});
for(const outcome of ['ransomed','abandoned','captured'])test(`${outcome} remains closed across Continue`,async ctx=>{const t=boot(ctx);try{t.rescue(outcome);await t.reload();t.due();assert.equal(t.hulls().length,0);assert.equal(t.rec().outcome,outcome==='captured'?'ransomed':outcome);}finally{t.close();}});

for(const value of [null,undefined,0,'3',false,''])test(`workplace optional phases retain intended defaults/legacy value ${String(value)}`,ctx=>{
 const phases=['commissionS','departS','approachS','workS','loadS','unloadS','dwellS'];
 const work={kind:'miner',route:[{id:'a'},{id:'b'}],speed:value,...Object.fromEntries(phases.map(k=>[k,value]))};
 const n=normalizeRescuedWorkers({people:{person:{workplace:work}}}).people.person.workplace;
 assert.equal(n.speed,value==null?60:Number(value));
 for(const phase of phases)assert.equal(n[phase],value==null?null:Number(value),phase);
});
for(const [label,timestamp,expected] of [['null',null,25],['zero',0,0],['numeric string','7',7]])test(`rescue receipt ${label} timestamp retains intended meaning`,ctx=>{
 const t=boot(ctx);try{t.state.simTime=25;t.bus.emit('survivorPod:resolved',{id:'rescue:rhea:timestamp',victimId:t.rec().victimId,outcome:'rescued',t:timestamp});assert.equal(t.rec().rescuedAtS,expected);assert.ok(t.rec().returnDueAtS>=70);}finally{t.close();}
});
test('H2 journey: one workplace and one person across adrift, pending return, first hail, acknowledged return and later loss',async ctx=>{
 const t=boot(ctx);try{
  const control=controlSnapshot(t);
  const originalTombstone=structuredClone(t.state.world.records.byId[t.recordId]);
  assert.equal(originalTombstone.outcome,'destroyed');assert.equal(originalTombstone.alive,false);
  // Stage adrift: workplace captured at casualty, no return activity yet.
  let rec=t.rec();const adriftIdentity=identityOf(rec);
  assert.equal(rec.outcome,'adrift');assert.equal(rec.returnDueAtS,null);assert.equal(rec.returnedAtS,null);
  assert.equal(rec.lostAtS,null);assert.equal(rec.hailAcknowledgedAtS,null);
  assert.deepEqual(routeIdsOf(rec),['rhea_miner_yard_face','rhea_miner_slag_face']);
  assert.deepEqual(routeIdsOf(rec),t.route.map(w=>w.id));
  assert.equal(rec.workplace.sectorId,SECTOR);assert.equal(t.hulls().length,0);
  assertControl(t,control,'adrift boot');
  // A1: save while adrift + reload. No epoch-zero return, identity/workplace verbatim.
  await t.reload();rec=t.rec();
  assert.deepEqual(identityOf(rec),adriftIdentity,'adrift reload preserves original identity and workplace');
  assert.equal(rec.outcome,'adrift');assert.equal(rec.returnDueAtS,null);assert.equal(rec.returnedAtS,null);
  t.host._rescuedWorkers.sync();assert.equal(t.hulls().length,0,'adrift reload cannot return at epoch zero');
  assertControl(t,control,'adrift reload');
  // Stage pending return: rescue receipt at t=25 schedules exactly one due time.
  t.state.simTime=25;t.rescue();rec=t.rec();
  assert.equal(rec.outcome,'rescued');assert.equal(rec.rescuedAtS,25);assert.equal(rec.memoryId,'rescue:rhea:one');
  const due=rec.returnDueAtS;assert.ok(due>=70&&due<=25+45+30,`returnDueAtS=${due}`);
  const pendingIdentity=identityOf(rec);
  assert.deepEqual(routeIdsOf(rec),t.route.map(w=>w.id));
  // A2: save while pending + reload (twice). Due verbatim, still no body before due.
  await t.reload();await t.reload();rec=t.rec();
  assert.deepEqual(identityOf(rec),pendingIdentity,'pending reloads preserve identity and workplace');
  assert.equal(rec.outcome,'rescued');assert.equal(rec.rescuedAtS,25);assert.equal(rec.returnDueAtS,due);
  assert.equal(rec.returnedAtS,null);assert.equal(rec.lostAtS,null);assert.equal(rec.hailAcknowledgedAtS,null);
  t.state.simTime=due-1;t.host._rescuedWorkers.sync();
  assert.equal(t.hulls().length,0,'no body before the due tick');assert.equal(t.rec().outcome,'rescued');
  assertControl(t,control,'pending reloads');
  // Stage return at the exact due tick: a new body, never a new person.
  t.state.simTime=due;t.host._rescuedWorkers.sync();rec=t.rec();
  assert.equal(rec.outcome,'returned');assert.equal(rec.returnedAtS,due);
  const personKey=rec.personKey,returnRecordId=rec.worldRecordId;
  assert.equal(returnRecordId,`${personKey}:return`);assert.equal(rec.sourceWorldRecordId,t.recordId);
  assert.equal(t.hulls().length,1);assert.equal(t.hulls()[0].data.rescuedWorkerPerson,personKey);
  assert.deepEqual(t.sim.helpers.npcJobs.get(t.hulls()[0].data.jobId).job.route.map(w=>w.id),routeIdsOf(rec),'return job is the captured workplace');
  assert.deepEqual(identityOf(rec),pendingIdentity,'return migrates the body record, not the person');
  assert.equal(rec.hailAcknowledgedAtS,null);assert.ok(rescuedWorkerMemoryFor(t.state,t.hulls()[0]),'first remembered hail is earned at return');
  assertControl(t,control,'returned');
  // A3: save after return, before any hail + reload. Memory survives Continue.
  await t.reload();t.state.simTime=Math.max(t.state.simTime,due);t.host._rescuedWorkers.sync();rec=t.rec();
  assert.deepEqual(identityOf(rec),pendingIdentity,'pre-hail reload preserves identity and workplace');
  assert.equal(rec.personKey,personKey);assert.equal(rec.worldRecordId,returnRecordId);
  assert.equal(rec.outcome,'returned');assert.equal(rec.returnedAtS,due);assert.equal(rec.hailAcknowledgedAtS,null);
  assert.equal(t.hulls().length,1);assert.ok(rescuedWorkerMemoryFor(t.state,t.hulls()[0]),'remembered hail survives the pre-hail Continue');
  assertControl(t,control,'pre-hail reload');
  // Stage first hail: offer creation alone latches nothing; the received offer latches once.
  const hull=t.hulls()[0];const first=offer(t,hull);
  assert.match(first.lines.join(' '),/YOU PULLED MY POD/);
  assert.equal(t.rec().hailAcknowledgedAtS,null,'creating an offer does not acknowledge it');
  const ackAt=t.state.simTime;t.bus.emit('contactHail:offer',first);
  assert.equal(t.rec().hailAcknowledgedAtS,ackAt);assert.equal(rescuedWorkerMemoryFor(t.state,t.hulls()[0]),null);
  assertControl(t,control,'first hail');
  // A4: save after acknowledgement + reload. Ack and return ticks verbatim, hail never replays.
  await t.reload();t.state.simTime=Math.max(t.state.simTime,due);t.host._rescuedWorkers.sync();rec=t.rec();
  assert.deepEqual(identityOf(rec),pendingIdentity,'acknowledged reload preserves identity and workplace');
  assert.equal(rec.outcome,'returned');assert.equal(rec.returnedAtS,due);assert.equal(rec.hailAcknowledgedAtS,ackAt);
  assert.equal(t.hulls().length,1);assert.equal(rescuedWorkerMemoryFor(t.state,t.hulls()[0]),null);
  assert.doesNotMatch(offer(t,t.hulls()[0]).lines.join(' '),/YOU PULLED MY POD/,'acknowledged hail never replays');
  assertControl(t,control,'acknowledged reload');
  // Stage later loss: the returned body's death is final and charged once.
  const dead=t.hulls()[0];const lossAt=Math.max(120,t.state.simTime+1);
  t.state.simTime=lossAt;t.bus.emit('entity:killed',{id:dead.id});dead.alive=false;t.state.entities.delete(dead.id);
  rec=t.rec();assert.equal(rec.outcome,'lost');assert.equal(rec.lostAtS,lossAt);
  assert.equal(rec.returnedAtS,due);assert.equal(rec.hailAcknowledgedAtS,ackAt);
  assert.deepEqual(identityOf(rec),pendingIdentity,'loss preserves the original memory');
  assert.equal(t.hulls().length,0);assert.equal(Object.keys(t.state.player.uniqueWrecks.rescuedWorkers.people).length,1);
  assert.equal(t.state.world.records.byId[returnRecordId].outcome,'destroyed','return body tombstone is terminal');
  assert.equal(t.state.world.records.byId[returnRecordId].alive,false);
  assert.deepEqual(structuredClone(t.state.world.records.byId[t.recordId]),originalTombstone,'original casualty tombstone untouched through the whole journey');
  assertControl(t,control,'after loss');
  // A5: save after loss + reload, then a far-future sync. Nothing revives.
  await t.reload();rec=t.rec();
  assert.equal(rec.outcome,'lost');assert.equal(rec.lostAtS,lossAt);assert.equal(rec.returnedAtS,due);assert.equal(rec.hailAcknowledgedAtS,ackAt);
  assert.deepEqual(identityOf(rec),pendingIdentity,'post-loss reload preserves identity and workplace');
  t.state.simTime=lossAt+500;t.host._rescuedWorkers.sync();
  assert.equal(t.hulls().length,0);assert.equal(t.rec().outcome,'lost');assert.equal(t.rec().lostAtS,lossAt);
  assertControl(t,control,'post-loss reload');
 }finally{t.close();}
});
test('H2 pre-return save: a late load fabricates no epoch-zero return and invents no workplace',async ctx=>{
 const t=boot(ctx);try{
  const control=controlSnapshot(t);const adriftIdentity=identityOf(t.rec());
  await t.reload();let rec=t.rec();
  assert.deepEqual(identityOf(rec),adriftIdentity,'pre-return reload preserves the captured workplace verbatim');
  assert.equal(rec.outcome,'adrift');assert.equal(rec.rescuedAtS,null);assert.equal(rec.returnDueAtS,null);assert.equal(rec.returnedAtS,null);
  t.state.simTime=10000;t.host._rescuedWorkers.sync();rec=t.rec();
  assert.equal(rec.outcome,'adrift');assert.equal(rec.returnDueAtS,null,'no return stamped at epoch zero after a late load');
  assert.equal(rec.returnedAtS,null);assert.equal(t.hulls().length,0,'no workplace body invented by the late load');
  assertControl(t,control,'epoch-zero probe');
  t.state.simTime=20000;t.rescue();rec=t.rec();
  assert.equal(rec.rescuedAtS,20000);assert.ok(rec.returnDueAtS>=20045&&rec.returnDueAtS<=20075,`returnDueAtS=${rec.returnDueAtS}`);
  assert.notEqual(rec.returnDueAtS,0);
  const due=rec.returnDueAtS;t.state.simTime=due;t.host._rescuedWorkers.sync();rec=t.rec();
  assert.equal(rec.outcome,'returned');assert.equal(rec.returnedAtS,due);assert.equal(t.hulls().length,1);
  assert.deepEqual(routeIdsOf(rec),t.route.map(w=>w.id));
  assertControl(t,control,'late return');
 }finally{t.close();}
});
test('H2 delayed rescue replay after acknowledged worker loss cannot revive them',async ctx=>{
 const t=boot(ctx);try{
  const control=controlSnapshot(t);
  t.state.simTime=10;t.rescue();t.due();assert.equal(t.rec().outcome,'returned');
  const returnedAt=t.rec().returnedAtS;const pendingIdentity=identityOf(t.rec());
  await t.reload();t.due();assert.equal(t.hulls().length,1);
  const hull=t.hulls()[0];const first=offer(t,hull);t.bus.emit('contactHail:offer',first);
  const ackAt=t.rec().hailAcknowledgedAtS;assert.ok(ackAt!=null);
  const deadId=hull.id;const lossAt=Math.max(150,t.state.simTime+1);
  t.state.simTime=lossAt;t.bus.emit('entity:killed',{id:deadId});hull.alive=false;t.state.entities.delete(deadId);
  assert.equal(t.rec().outcome,'lost');assert.equal(t.rec().lostAtS,lossAt);
  const returnRecordId=t.rec().worldRecordId;
  // Replay both receipts a delayed owner could re-deliver, then fire the due sync late.
  t.bus.emit('survivorPod:resolved',{id:'rescue:rhea:one',victimId:t.rec().victimId,outcome:'rescued',t:t.rec().rescuedAtS});
  t.bus.emit('survivorPod:ejected',{victimId:t.rec().victimId});
  t.bus.emit('survivorPod:resolved',{id:'second-rescue',victimId:deadId,outcome:'rescued',t:lossAt});
  t.bus.emit('survivorPod:ejected',{victimId:deadId});
  t.state.simTime=lossAt+500;t.host._rescuedWorkers.sync();t.due();
  const rec=t.rec();assert.equal(rec.outcome,'lost');assert.equal(rec.lostAtS,lossAt);
  assert.equal(rec.returnedAtS,returnedAt);assert.equal(rec.hailAcknowledgedAtS,ackAt);
  assert.deepEqual(identityOf(rec),pendingIdentity,'replayed receipts rewrite no identity');
  assert.equal(t.hulls().length,0,'delayed return cannot revive a lost worker');
  assert.equal(Object.keys(t.state.player.uniqueWrecks.rescuedWorkers.people).length,1,'no second person minted by replay');
  assert.equal(t.state.world.records.byId[returnRecordId].outcome,'destroyed');assert.equal(t.state.world.records.byId[returnRecordId].alive,false);
  assertControl(t,control,'after replay');
  await t.reload();t.state.simTime=lossAt+900;t.host._rescuedWorkers.sync();
  assert.equal(t.rec().outcome,'lost');assert.equal(t.rec().lostAtS,lossAt);assert.equal(t.hulls().length,0);
  assertControl(t,control,'post-replay reload');
 }finally{t.close();}
});

// D4 save-boundary sweep: public-envelope cuts at every stage this fixture reaches
// (adrift = before accepting, pending = after accepting, transit = in transit at
// due-1, handover = returned body, receipt = acknowledged hail, cleanup = loss).
// Each cut is compared against uninterrupted play and against a second
// independent restore into a fresh boot, on explicit durable keys only.
const D4_MISSING='«missing»';
const d4Field=(obj,key)=>(key in obj?obj[key]:D4_MISSING);
function d4WorkerDurable(t){
 const rec=t.rec();
 return {
  outcome:d4Field(rec,'outcome'),rescuedAtS:d4Field(rec,'rescuedAtS'),returnDueAtS:d4Field(rec,'returnDueAtS'),
  returnedAtS:d4Field(rec,'returnedAtS'),lostAtS:d4Field(rec,'lostAtS'),hailAcknowledgedAtS:d4Field(rec,'hailAcknowledgedAtS'),
  personKey:d4Field(rec,'personKey'),memoryId:d4Field(rec,'memoryId'),victimId:d4Field(rec,'victimId'),
  routeIds:rec.workplace?rec.workplace.route.map(w=>w.id):D4_MISSING,
  people:Object.keys(t.state.player.uniqueWrecks.rescuedWorkers.people).length,
  hulls:t.hulls().length,simTime:t.state.simTime,credits:d4Field(t.state.player,'credits'),
 };
}
function d4AssertDurableEqual(actual,expected,label){
 for(const key of Object.keys(expected)){
  const a=JSON.stringify(actual[key]),e=JSON.stringify(expected[key]);
  assert.equal(a,e,`D4 ${label}: first disagreement field=${key} expected=${e} actual=${a} (full expected=${JSON.stringify(expected)} actual=${JSON.stringify(actual)})`);
 }
}
function d4WorkerPrefix(t,cut){
 if(cut==='adrift')return;
 t.state.simTime=25;t.rescue();const due=t.rec().returnDueAtS;
 if(cut==='pending')return;
 t.state.simTime=due-1;t.host._rescuedWorkers.sync();
 if(cut==='transit')return;
 t.state.simTime=due;t.host._rescuedWorkers.sync();
 if(cut==='handover')return;
 // Production ticks stamp hail capability on the returned hull; step so this
 // fixture reaches the same acknowledged stage uninterrupted play reaches.
 for(let i=0;i<120;i++)t.sim.step();
 t.state.simTime=130;t.bus.emit('contactHail:offer',offer(t,t.hulls()[0]));
 if(cut==='receipt')return;
 const dead=t.hulls()[0];t.state.simTime=150;
 t.bus.emit('entity:killed',{id:dead.id});dead.alive=false;t.state.entities.delete(dead.id);
}
function d4WorkerSuffix(t){
 let rec=t.rec();
 if(rec.outcome==='adrift'){t.state.simTime=25;t.rescue();rec=t.rec();}
 if(rec.outcome==='rescued'){t.state.simTime=rec.returnDueAtS;t.host._rescuedWorkers.sync();rec=t.rec();}
 if(rec.outcome==='returned'&&rec.hailAcknowledgedAtS==null){
  for(let i=0;i<120;i++)t.sim.step();
  t.state.simTime=130;
  const first=offer(t,t.hulls()[0]);
  assert.match(first.lines.join(' '),/YOU PULLED MY POD/);
  t.bus.emit('contactHail:offer',first);
  rec=t.rec();
 }
 if(rec.outcome==='returned'){
  const dead=t.hulls()[0];t.state.simTime=150;
  t.bus.emit('entity:killed',{id:dead.id});dead.alive=false;t.state.entities.delete(dead.id);
 }
 t.state.simTime=650;t.host._rescuedWorkers.sync();
}
const D4_WORKER_AT_CUT={
 adrift:{outcome:'adrift',rescuedAtS:null,returnDueAtS:null,returnedAtS:null,lostAtS:null,hailAcknowledgedAtS:null,hulls:0},
 pending:{outcome:'rescued',rescuedAtS:25,returnedAtS:null,lostAtS:null,hailAcknowledgedAtS:null,hulls:0},
 transit:{outcome:'rescued',rescuedAtS:25,returnedAtS:null,hulls:0},
 handover:{outcome:'returned',returnedAtS:'__due__',lostAtS:null,hailAcknowledgedAtS:null,hulls:1},
 receipt:{outcome:'returned',hailAcknowledgedAtS:130,hulls:1},
 cleanup:{outcome:'lost',lostAtS:150,hulls:0},
};
for(const cut of Object.keys(D4_WORKER_AT_CUT)){
 test(`D4 rescued-worker save-boundary sweep: ${cut} cut resumes to the uninterrupted durable result`,async ctx=>{
  let t=null,t2=null;
  try{
   t=boot(ctx);const saver=t.sim.registry.get('save');
   d4WorkerPrefix(t,cut);
   const atCut=d4WorkerDurable(t);
   for(const [k,v] of Object.entries(D4_WORKER_AT_CUT[cut])){
    const expected=v==='__due__'?atCut.returnDueAtS:v;
    assert.deepEqual(atCut[k],expected,`${cut} at-cut durable field=${k}`);
   }
   if(cut==='transit')assert.equal(atCut.simTime,atCut.returnDueAtS-1,'transit cut sits one tick before due');
   const env=JSON.parse(JSON.stringify(saver.serialize('quick')));
   d4WorkerSuffix(t);const control=d4WorkerDurable(t);
   assert.equal(saver.loadEnvelope(JSON.parse(JSON.stringify(env)),'quick'),true,`${cut}: same-sim envelope restore`);
   d4WorkerSuffix(t);
   d4AssertDurableEqual(d4WorkerDurable(t),control,`${cut} resumed`);
   t2=boot(ctx);
   assert.equal(t2.sim.registry.get('save').loadEnvelope(JSON.parse(JSON.stringify(env)),'quick'),true,`${cut}: fresh-sim envelope restore`);
   d4WorkerSuffix(t2);
   d4AssertDurableEqual(d4WorkerDurable(t2),control,`${cut} second-restore`);
  }finally{t2?.close();t?.close();}
 });
}
test('D4 rescued worker: handover cut through actual temporary disk resumes to the uninterrupted durable result',async ctx=>{
 let t=null,t2=null;
 try{
  const {store}=await campaignStore(ctx);
  t=boot(ctx);const saver=t.sim.registry.get('save');saver.helpers.saveFileStore=store;
  t.state.simTime=25;t.rescue();const due=t.rec().returnDueAtS;
  t.state.simTime=due;t.host._rescuedWorkers.sync();
  assert.equal(t.hulls().length,1);
  assert.equal(await saver.saveAsync('quick'),true,'handover saves to temporary disk');
  d4WorkerSuffix(t);const control=d4WorkerDurable(t);
  t.close();t=null;
  t2=boot(ctx);const saver2=t2.sim.registry.get('save');saver2.helpers.saveFileStore=store;
  assert.equal(await saver2.load('latest'),true,'handover reloads from temporary disk into a fresh boot');
  d4WorkerSuffix(t2);
  d4AssertDurableEqual(d4WorkerDurable(t2),control,'handover disk resumed');
 }finally{t2?.close();t?.close();}
});
