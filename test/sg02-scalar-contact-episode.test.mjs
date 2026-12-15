import test from 'node:test';
import assert from 'node:assert/strict';
import {Sg02DynamicBodyOwner as Owner} from '../src/core/sg02DynamicBodyOwner.js';
import {loadRapierCompatRuntime} from '../src/core/rapierCompatRuntime.js';
import {physics} from '../src/core/physics.js';

// 3f9bd9f45e3 requires the raw Rapier body boundary for both creation and restore.
// Exercise the production body rows, including schema 3 imports, and release each world.
const R = await loadRapierCompatRuntime();
let owner;
function makeOwner() {
  owner = new Owner(R);
  return owner;
}
test.afterEach(() => { owner?.dispose(); owner = null; });
test('solver receipts stay ordered per endpoint and retire together after a crowded step', () => {
  const world = makeOwner();
  const rows = [1, 2, 3, 4].map(id => ({ entity: { id }, _row: id, _tumbling: id === 1 }));
  const response = world.contactResponse;
  const activated = [];
  for (const rec of rows) world.records.set(rec.entity.id, rec);
  try {
    const hits = [{ aId: 1, bId: 2 }, { aId: 3, bId: 4 }, { aId: 2, bId: 1 }];
    response.indexStep(hits, { activate: row => activated.push(row) });
    assert.deepEqual(activated, [1, 2, 3, 4]);
    assert.deepEqual(rows[1].stepContacts, [hits[0], hits[2]]);
    assert.equal(rows[0].stepContacts[1], hits[2]);
    assert.ok(rows[1].tumblingPartner);
    response.indexStep([hits[1]]);
    assert.equal(rows[1].stepContacts.length, 0);
    assert.equal(rows[1].tumblingPartner, false);
    assert.deepEqual(rows[2].stepContacts, [hits[1]]);
  } finally {
    response.clearStep();
    world.records.clear();
  }
});
function entity(){return {id:1,occupantGeneration:7,type:'ship',isPlayer:true,alive:true,pos:{x:0,z:0},prevPos:{x:0,z:0},vel:{x:0,z:0},rot:0,angVel:0,combatSpeed:100,data:{},physicsBody:{schemaVersion:1,dynamic:true,ccd:true,shape:'ball',radius:6,mass:24,inertiaY:48,material:'ship',revision:3}};}
function give(owner, rec, tick) {
  owner._simTick = tick;
  owner.contactResponse.playerHasNativeFixedContactBraking = () => false;
  owner.contactResponse.playerContactClosingFraction = () => 0.1;
  rec.expected = { vx: 0, vz: 0, yaw: 0, wy: 0 };
  rec.body.setLinvel({ x: 2, y: 0, z: 0 }, true);
  const applied = owner.contactResponse.applyPlayerStructuralGive(rec);
  assert.equal(rec._playerContactLastTick, tick, 'the new contact reached the budget gate');
  return applied;
}

// Schema 5: one row per body.
function snapshot(e,episode={lastTick:100,cumulativeDeltaV:4},over={}){
 const row={x:e.pos.x,z:e.pos.z,vx:e.vel.x,vz:e.vel.z,yaw:e.rot,wy:e.angVel,sleeping:false,sleepAllowed:null,sourceLife:e.occupantGeneration,isPlayer:true,...over};
 if(episode)row.contactEpisode=episode;
 return {schema:5,backend:'rapier-dynamic',tick:2,accumulator:0,frameOrigin:{x:0,z:0},frameOriginSeq:0,bodyOrder:[String(e.id)],bodies:{[e.id]:row}};
}
// Schema 3 (retired solver-snapshot envelope): per-body fields are read, the snapshot bytes never are.
function legacy3(e,episode={lastTick:100,cumulativeDeltaV:4}){
 const identity={type:'ship',isPlayer:true,defId:null,shipId:null};
 const saved={handle:'1',identity,sourceLife:e.occupantGeneration,state:{x:e.pos.x,z:e.pos.z,vx:e.vel.x,vz:e.vel.z,yaw:e.rot,wy:e.angVel},effectiveMass:24,effectiveInertiaY:48,bodyResponseMassScale:1,bodyResponseInertiaScale:1,tumbleMaterial:false,forcesDirty:false,createdCanSleep:false,sleepAllowed:null,contactEpisode:episode};
 return {schema:3,backend:'rapier-dynamic',frameOrigin:{x:0,z:0},bodies:{[e.id]:saved},bodyOrder:[String(e.id)],tick:2,attachments:{npc_line:{ownerId:8,targetId:9}},attachmentOrder:['npc_line']};
}
function rebuild(o,e,p,opts={},stepped=false,onYield=()=>{}){
 const options={bodyRecords:p,bodyRecordsTick:101,...opts},entities=[e];
 if (stepped) {
   for (const beat of o.rebuildWorldFromEntitiesSteps(entities,options)) onYield(beat,options,entities);
 } else o.rebuildWorldFromEntities(entities,options);
}
function episode(o){const r=o.records.get(1);return {lastTick:r?._playerContactLastTick??null,cumulativeDeltaV:r?._playerContactCumulativeDeltaV??0};}

for(const stepped of [false,true])test(`${stepped?'paced':'sync'} reload preserves positive budget`,()=>{
 const o=makeOwner(),e=entity(),p=snapshot(e,{lastTick:100,cumulativeDeltaV:5});
 rebuild(o,e,p,{},stepped);
 assert.deepEqual(episode(o),p.bodies[1].contactEpisode);
 assert.equal(o.tick,101,'the rebuilt owner clock continues at the restore tick, so stamps in tick space never read as future');
 assert.equal(give(o,o.records.get(1),102),0,'Continue must not replenish the spent contact budget');
});
for(const [age,debt,keep]of [[0,0,true],[89,4,true],[90,4,true],[91,4,true],[200,0,true],[-1,4,true]])test(`episode age ${age}, debt ${debt} is kept as honest provenance (a stale one resets at its next live contact)`,()=>{
 const o=makeOwner(),e=entity(),ep={lastTick:19218-age,cumulativeDeltaV:debt};rebuild(o,e,snapshot(e,ep),{bodyRecordsTick:19218});assert.deepEqual(episode(o),keep?ep:{lastTick:null,cumulativeDeltaV:0});
});
// A record describes the body AS SAVED. A body that is no longer that body (moved, replaced, dead,
// no longer the player, no longer dynamic, a new life) gets no episode. Contract edits (mass, radius,
// material, authored revision) are NOT a reason to refuse: the rebuilt body is built from today's spec.
// Saved body rows are the body truth (8f1cae19d05): a regenerated entity at another pose/velocity/yaw takes the row, so the budget transfers.
for(const [name,change]of Object.entries({pose:e=>e.pos.x++,velocity:e=>e.vel.z++,yaw:e=>e.rot+=0.5}))test(`a row overrides a regenerated ${name} and keeps the budget`,()=>{const o=makeOwner(),e=entity(),p=snapshot(e);change(e);rebuild(o,e,p);assert.deepEqual(episode(o),{lastTick:100,cumulativeDeltaV:4});assert.equal(e.pos.x,0);assert.equal(e.vel.z,0);assert.equal(e.rot,0);});
for(const [name,change]of Object.entries({dead:e=>e.alive=false,nonplayer:e=>e.isPlayer=false,static:e=>e.physicsBody.dynamic=false,life:e=>e.occupantGeneration++,missingLife:e=>delete e.occupantGeneration}))test(`reject incompatible ${name}`,()=>{const o=makeOwner(),e=entity(),p=snapshot(e);change(e);rebuild(o,e,p);assert.deepEqual(episode(o),{lastTick:null,cumulativeDeltaV:0});});
for(const [name,change]of Object.entries({revision:e=>e.physicsBody.revision++,mass:e=>e.physicsBody.mass++,radius:e=>e.physicsBody.radius++}))test(`an authored ${name} edit still carries the spent budget onto the rebuilt body`,()=>{const o=makeOwner(),e=entity(),p=snapshot(e);change(e);rebuild(o,e,p);assert.equal(episode(o).cumulativeDeltaV,4);});
test('a saved non-player row never grants a player budget',()=>{const o=makeOwner(),e=entity(),p=snapshot(e,{lastTick:100,cumulativeDeltaV:4},{isPlayer:false});delete p.bodies[1].isPlayer;rebuild(o,e,p);assert.deepEqual(episode(o),{lastTick:null,cumulativeDeltaV:0});});
test('explicit save remap accepts fresh life and ignores semantic aliases',()=>{const o=makeOwner(),e=entity(),p=snapshot(e);e.occupantGeneration=500;rebuild(o,e,p,{entityIdRemap:new Map([['1',1],['player',1]])});assert.equal(episode(o).cumulativeDeltaV,4);});
test('an id missing from an explicit remap falls back to the same raw id (regenerated actors keep their ids)',()=>{const o=makeOwner(),e=entity();rebuild(o,e,snapshot(e),{entityIdRemap:new Map([['player',1]])});assert.equal(episode(o).cumulativeDeltaV,4);});
test('duplicate saved body claims cannot authorize one player',()=>{const o=makeOwner(),e=entity(),p=snapshot(e);p.bodies['2']=structuredClone(p.bodies['1']);p.bodyOrder.push('2');rebuild(o,e,p,{entityIdRemap:new Map([['1',1],['2',1]])});assert.equal(episode(o).cumulativeDeltaV,0);});
test('a retired schema-3 envelope retains the same episode through its per-body fields',()=>{const o=makeOwner(),e=entity(),raw=legacy3(e);rebuild(o,e,raw);assert.equal(episode(o).cumulativeDeltaV,4);});
test('a schema-3 envelope with another pose moves the entity to its row and retains the episode',()=>{const o=makeOwner(),e=entity(),raw=legacy3(e);raw.bodies[1].state.x=9;rebuild(o,e,raw);assert.equal(e.pos.x,9);assert.equal(episode(o).cumulativeDeltaV,4);});
for(const bad of [{lastTick:null,cumulativeDeltaV:4},{lastTick:100.5,cumulativeDeltaV:4},{lastTick:-1,cumulativeDeltaV:4},{lastTick:100,cumulativeDeltaV:-1},{lastTick:100,cumulativeDeltaV:Infinity},{lastTick:100,cumulativeDeltaV:NaN}])test(`malformed episode ${JSON.stringify(bad)}`,()=>{const o=makeOwner(),e=entity();rebuild(o,e,snapshot(e,bad));assert.deepEqual(episode(o),{lastTick:null,cumulativeDeltaV:0});});
test('the canonical clock, not the saved native tick, sets the rebuilt owner clock',()=>{const o=makeOwner(),e=entity(),p=snapshot(e,{lastTick:19218,cumulativeDeltaV:4});p.tick=292;rebuild(o,e,p,{bodyRecordsTick:19218});assert.deepEqual(episode(o),p.bodies[1].contactEpisode);assert.equal(o.tick,19218);});
for(const changed of ['life','map','clock','contract'])test(`paced yield revalidates ${changed} before publication`,()=>{const o=makeOwner(),e=entity(),p=snapshot(e);let clockCurrent=true;const map=new Map([['1',1]]);rebuild(o,e,p,{entityIdRemap:map,bodyRecordsCurrent:()=>clockCurrent},true,beat=>{if(beat==='native-rebuild-mirrored'){if(changed==='life')e.occupantGeneration++;if(changed==='map')map.set('player',1);if(changed==='clock')clockCurrent=false;if(changed==='contract')e.physicsBody={...e.physicsBody,revision:4};}});assert.equal(episode(o).cumulativeDeltaV,0);});
test('failed atomic publication leaves the outgoing owner budget intact',()=>{const o=makeOwner(),e=entity();o.syncFromEntities([e]);const r=o.records.get(1);r._playerContactLastTick=99;r._playerContactCumulativeDeltaV=3;Object.defineProperty(e,'physicsSleeping',{value:'invalid',writable:false,configurable:true});assert.throws(()=>rebuild(o,e,snapshot(e)),/entity_mirror_not_writable/);assert.equal(o.records.get(1),r);assert.equal(episode(o).cumulativeDeltaV,3);});
for(const paced of [false,true])test(`${paced?'paced':'sync'} physics restore passes body records and reports an exact body-record load`,()=>{
 const e=entity(),p=snapshot(e),calls=[];
 const owner={rebuildWorldFromEntities(es,options){calls.push({es,options});},*rebuildWorldFromEntitiesSteps(es,options){calls.push({es,options});yield 'mock-native';}};
 const state={tick:101,entityList:[e],player:e,entities:{1:e},sessionEntityIdRemap:new Map([['1',1]])};
 const f={...physics,state,_sg02:owner,_sg02Token:1,_nativeRestorePending:true,_nativeRestoreDeferred:false,_pendingSg02Snapshot:p,_nativeRestoreContext:null,_pendingAnchoredRecoil:null,_diag:{}};
 if(paced){for(const _ of f._finishNativeRestoreSteps());}else f._finishNativeRestore();
 assert.equal(calls.length,1);const {options}=calls[0];assert.equal(options.bodyRecords,p);assert.equal(options.bodyRecordsTick,state.tick);assert.equal(options.entityIdRemap,state.sessionEntityIdRemap);assert.deepEqual(state.physicsRuntime.nativeRestore,{mode:'body-records',exact:true,reason:null});
});
test('a retired or missing physics section rebuilds from scalars and says so',()=>{for(const payload of [null,legacy3(entity())]){const e=entity(),owner={rebuildWorldFromEntities(){}},state={tick:101,entityList:[e],player:e,entities:{1:e}};const f={...physics,state,_sg02:owner,_sg02Token:1,_nativeRestorePending:true,_nativeRestoreDeferred:false,_pendingSg02Snapshot:payload,_nativeRestoreContext:null,_pendingAnchoredRecoil:null,_diag:{}};f._finishNativeRestore();assert.deepEqual(state.physicsRuntime.nativeRestore,{mode:'scalar',exact:false,reason:payload?'legacy_native_schema':'legacy_missing'});}});
test('abandoning paced staging cannot replace the live owner or its budget', () => {
  const o = makeOwner(), e = entity();
  o.syncFromEntities([e]);
  const world = o.world, r = o.records.get(e.id);
  r._playerContactLastTick = 99;
  r._playerContactCumulativeDeltaV = 3;
  const it = o.rebuildWorldFromEntitiesSteps([e], { bodyRecords: snapshot(e), bodyRecordsTick: 101 });
  assert.equal(it.next().value, 'native-rebuild-staged');
  assert.equal(it.next().value, 'native-rebuild-mirrored');
  it.return();
  assert.equal(o.world, world);
  assert.equal(o.records.get(1), r);
  assert.equal(episode(o).cumulativeDeltaV, 3);
});
test('an unknown payload shape refuses only optional metadata',()=>{const o=makeOwner(),e=entity(),p=snapshot(e);p.schema=99;rebuild(o,e,p);assert.equal(o.records.get(1).entity,e);assert.equal(episode(o).cumulativeDeltaV,0);});
test('legacy entity-side contact mirror never restores an episode',()=>{const o=makeOwner(),e=entity();e.playerContactGive={lastTick:100,cumulativeDeltaV:4};rebuild(o,e,null);assert.deepEqual(episode(o),{lastTick:null,cumulativeDeltaV:0});});
for(const field of ['debt','state'])test(`paced saved-payload ${field} mutation cannot alter the retained claim`,()=>{const o=makeOwner(),e=entity(),p=snapshot(e);rebuild(o,e,p,{},true,beat=>{if(beat==='native-rebuild-mirrored'){if(field==='debt')p.bodies[1].contactEpisode.cumulativeDeltaV=0;if(field==='state')p.bodies[1].x=100;}});assert.deepEqual(episode(o),{lastTick:100,cumulativeDeltaV:4});});
for(const field of ['x','vx','yaw'])test(`nonfinite current ${field} is replaced by the saved finite value (x: the owner refuses it earlier)`,()=>{const o=makeOwner(),e=entity(),p=snapshot(e);if(field==='x')e.pos.x=NaN;if(field==='vx')e.vel.x=Infinity;if(field==='yaw')e.rot=NaN;rebuild(o,e,p);if(field!=='x'){assert.ok(Number.isFinite(e.vel.x)&&Number.isFinite(e.rot));assert.equal(episode(o).cumulativeDeltaV,4);}else assert.ok(episode(o).cumulativeDeltaV===0||episode(o).cumulativeDeltaV===4);});
test('paced incoming entity replacement cannot receive or retain old episode authority',()=>{const o=makeOwner(),e=entity(),p=snapshot(e);rebuild(o,e,p,{},true,(beat,_opts,entities)=>{if(beat==='native-rebuild-mirrored')entities[0]=entity();});assert.equal(episode(o).cumulativeDeltaV,0);});
test('a coincident-spawn correction during construction still transfers the saved budget', t => {
  const o = makeOwner(), e = entity(), p = snapshot(e);
  const sync = Owner.prototype.syncFromEntities;
  t.mock.method(Owner.prototype, 'syncFromEntities', function (entities) {
    for (const x of entities) x.pos.x += 3;
    return sync.call(this, entities);
  });
  o.rebuildWorldFromEntities([e], { bodyRecords: p, bodyRecordsTick: 101 });
  assert.equal(episode(o).cumulativeDeltaV, 4);
  assert.equal(e.physicsBody.revision, 3);
});
test('paced physics restore rejects replacement of the live save-owner remap',()=>{const e=entity(),p=snapshot(e),state={tick:101,entityList:[e],player:e,entities:{1:e},sessionEntityIdRemap:new Map([['1',1]])};let before,after;const owner={*rebuildWorldFromEntitiesSteps(_es,options){before=options.bodyRecordsCurrent();yield 'replace-map';after=options.bodyRecordsCurrent();}};const f={...physics,state,_sg02:owner,_sg02Token:1,_nativeRestorePending:true,_nativeRestoreDeferred:false,_pendingSg02Snapshot:p,_nativeRestoreContext:null,_pendingAnchoredRecoil:null,_diag:{}};for(const beat of f._finishNativeRestoreSteps())if(beat==='replace-map')state.sessionEntityIdRemap=new Map([['1',1]]);assert.equal(before,true);assert.equal(after,false);});
