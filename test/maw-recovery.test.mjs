import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { economy } from '../src/systems/economy.js';
import { missions } from '../src/systems/missions.js';
import * as maw from '../src/missions/mawWorksite.js';
import { sectorLocalToGlobalForSector as globalPos } from '../src/data/sectorCoordinates.js';
test('the third lot puts a working repo line on the Maw without taking the pilot socket', async () => {
  const { bootRealPath } = await import('../scripts/lib/bench/realPath.mjs');
  const { combat } = await import('../src/systems/combat.js');
  const { npcCableAdmits } = await import('../src/render/combat/npcCableFx.js');
  const center = globalPos({ x: 1880, z: 2140 }, 'sector_ceres_belt');
  const h = await bootRealPath({ seed: 23, systems: [missions, combat, 'physics'],
    hulls: [{ hullId: 'ship_kestrel', isPlayer: true, pos: { x: center.x + 120, z: center.z + 75 } }] });
  try {
    const state = h.state, owner = h.runtime.getSystem('missions');
    const service = h.runtime.getSystem('combat').kernel.attachments;
    const m = { id: 'tow-maw', type: 'tow_recovery', storyTag: 'campaign47a:b3:maw', status: 'active',
      destSectorId: 'sector_ceres_belt', destStationId: 'station_ceres', targetEntityIds: [], needsTargets: true,
      params: { mawWorksiteVersion: 1, mawRecoveryVersion: 1, mawStunsNeeded: 3 } };
    state.mode = 'flight';
    state.run.kind = 'adventure';
    state.world.currentSectorId = m.destSectorId;
    state.missions.active = [m];
    maw.syncMawWorksite(owner, m, globalPos);
    h.step(1);
    const lot = state.entities.get(m.params.mawBodies[0].entityId);
    const tugs = () => state.entityList.filter(e => e.alive && e.data?.mawSlot === 'collector');
    for (const row of m.params.mawBodies.slice(1)) {
      assert.equal(tugs().length, 0);
      assert.ok(maw.acceptMawImpact(owner, m, { victimId: lot.id, targetId: row.entityId, rating: 'solid' }));
    }
    assert.equal(tugs().length, 1);
    h.step(40);
    const line = Object.values(state.combat.attachments.byId).find(a => a.ownerId === tugs()[0].id);
    assert.ok(npcCableAdmits(line, state.playerId));
    assert.match(maw.mawWorksiteFocus(m, state, globalPos).reason, /repo tug/);
    h.step(45);
    assert.ok(lot.pos.x < center.x - 1, 'the rival physically moves the catch west');
    const pilot = service.create({ defId: 'tether_standard', ownerId: state.playerId, targetId: lot.id });
    assert.ok(pilot.ok, pilot.reason);
    assert.equal(line.state, 'active');
    assert.equal(maw.mawAtReceiver(owner, m, lot), false);
    maw.parkMawWorksite(owner, m);
    assert.notEqual(line.state, 'active');
    maw.syncMawWorksite(owner, m, globalPos);
    assert.equal(tugs().length, 0);
    assert.equal(m.params.mawStuns, 3);
  } finally { h.dispose(); }
});

function boot(recovery=true) {
 const sim=createSimulation({seed:819,systems:[economy,missions]}); const s=sim.state;
 s.mode='flight';s.world.currentSectorId='sector_ceres_belt';s.player.credits=10000;
 const m={id:'review-maw',type:'tow_recovery',status:'active',storyTag:'campaign47a:b3:maw',destSectorId:s.world.currentSectorId,destStationId:'station_ceres',reward_cr:900,collateral_cr:0,objectiveTarget:1,objectiveProgress:0,needsTargets:true,targetEntityIds:[],params:{mawWorksiteVersion:1,mawStunsNeeded:3,...(recovery?{mawRecoveryVersion:1}:{})}};
 s.missions.active.push(m); const owner=sim.registry.get('missions');maw.syncMawWorksite(owner,m,globalPos);
 const body=slot=>s.entities.get(m.params.mawBodies[slot].entityId);
 const stun=()=>{for(let slot=1;slot<=3;slot++)assert.equal(maw.acceptMawImpact(owner,m,{victimId:body(0).id,targetId:body(slot).id,rating:'solid'}),true)};
 const latch=sourceId=>owner._onPhysicalTetherLatched({sourceId,targetId:body(0).id});
 const ready=()=>{stun();latch(s.playerId);body(0).pos={...maw.mawReceivingLayout().receiver};body(0).vel={x:0,z:0}};
 return {sim,s,m,owner,body,stun,latch,ready};
}
test('receiver requires three finite spent lots and player handling after third impact',()=>{const f=boot();f.latch(f.s.playerId);assert.notEqual(f.m.params.mawHandledAfterStun,true);f.stun();f.latch(999999);assert.notEqual(f.m.params.mawHandledAfterStun,true);f.latch(f.s.playerId);assert.equal(f.m.params.mawHandledAfterStun,true);f.body(0).pos={...maw.mawReceivingLayout().receiver};assert.equal(maw.mawAtReceiver(f.owner,f.m,f.body(0)),true);assert.equal(f.s.entityList.filter(e=>e.alive&&Number.isInteger(e.data?.mawSlot)).length,1)});
test('receiver excludes foreign identity, fragments, speed and distance',()=>{for(const change of [e=>e.data.mawMissionId='foreign',e=>e.data.materialFragment=true,e=>e.vel.x=18.01,e=>e.vel.x=NaN,e=>e.pos.x+=80.01,e=>e.hull=0,e=>e.id=999999]){const f=boot();f.ready();change(f.body(0));assert.equal(maw.mawAtReceiver(f.owner,f.m,f.body(0)),false)}});
test('receiver accepts exact boundary, rejects forged mass',()=>{const f=boot();f.ready();f.body(0).pos.x+=80;f.body(0).vel.x=18;assert.equal(maw.mawAtReceiver(f.owner,f.m,f.body(0)),true);f.body(0).mass=1;f.body(0).physicsBody.mass=1;assert.equal(maw.mawAtReceiver(f.owner,f.m,f.body(0)),false,'1t original must not earn a 120t receipt')});
test('canonical completion pays once, retains drifting original, and survives save',()=>{const f=boot();f.ready();const e=f.body(0);e.vel.x=4;const before=f.s.player.credits;maw.syncMawWorksite(f.owner,f.m,globalPos);assert.equal(f.m.status,'completed');f.sim.bus.flush();assert.equal(f.s.player.credits-before,900);assert.equal(e.alive,true);assert.equal(e.vel.x,4);maw.syncMawWorksite(f.owner,f.m,globalPos);assert.equal(f.s.player.credits-before,900);assert.equal(f.owner._completePhysical(f.m,0,'tow_in'),false);assert.equal(maw.validMawAftermath(f.s.missions.mawWorksiteAftermath),true);const data=f.owner.serialize();f.owner.deserialize(data);assert.equal(maw.validMawAftermath(f.s.missions.mawWorksiteAftermath),true)});
test('saved missing/invalid ledger and terminal lost original cannot regenerate',()=>{for(const corrupt of [m=>{delete m.params.mawBodies;m.params.mawStuns=1},m=>m.params.mawBodies=[],m=>m.params.mawBodies[0].lost=true,m=>m.params.mawBodies[1].hull=0]){const f=boot();const saved=JSON.parse(JSON.stringify(f.m));corrupt(saved);maw.restoreMawWorksite(saved);f.s.missions.active=[saved];f.s.entities.clear();f.s.entityList=[];maw.syncMawWorksite(f.owner,saved,globalPos);assert.equal(saved.status,'failed');assert.equal(f.s.entityList.length,0)}});
test('duplicate live lineage does not replace lost issued body',()=>{const f=boot();const original=f.body(0);const duplicate=f.sim.spawn({...original,id:undefined,pos:{...original.pos},data:{...original.data}});original.alive=false;maw.syncMawWorksite(f.owner,f.m,globalPos);assert.equal(f.m.status,'failed');assert.equal(f.m.params.mawBodies[0].entityId,original.id);assert.notEqual(f.m.params.mawBodies[0].entityId,duplicate.id);assert.equal(duplicate.alive,false,'active lost original must retire intact stale duplicate')});
test('active old v1 job is never migrated or accepted at exterior receiver',()=>{const f=boot(false);f.stun();f.latch(f.s.playerId);f.body(0).pos={...maw.mawReceivingLayout().receiver};maw.syncMawWorksite(f.owner,f.m,globalPos);assert.equal(f.m.status,'active');assert.equal(f.m.params.mawRecoveryVersion,undefined);assert.equal(f.s.entityList.some(e=>e.data?.mawSlot==='receiver'),false)});
import { initCampaignSidecar, buildMissionBoardContract } from '../src/story/campaign47a/index.js';
test('frozen old pending offer refreshes by replacement without mutating old contract',()=>{const f=boot();f.s.missions.active=[];f.s.story.beatIndex=3;const own=initCampaignSidecar(f.s).own;own.stepProgress['3']={completed:['delivery']};const offer=buildMissionBoardContract(3,{state:f.s});assert.equal(offer.storyTag,'campaign47a:b3:maw');const params={...offer.params};delete params.mawRecoveryVersion;const old=Object.freeze({...offer,brief:'legacy',params:Object.freeze(params)});const board={slots:Object.freeze([old])};let accepted;f.owner.ensureBoard=()=>board;f.owner.acceptMission=id=>{accepted=board.slots.find(row=>row.id===id);return true};assert.equal(f.owner._activateBookContractOnDeparture(3),true);assert.equal(accepted.params.mawRecoveryVersion,1);assert.notEqual(accepted,old);assert.equal(old.brief,'legacy');assert.equal(old.params.mawRecoveryVersion,undefined)});
import { masslineImpacts } from '../src/systems/masslineImpacts.js';
function shellCase({distance=39.84,fragment=false,ordinary=false,tangent=false}={}) {
 const f=boot();const victim=f.body(0),mass=f.body(1);if(fragment)victim.data.materialFragment=true;if(ordinary)victim.data={};
 mass.pos={x:victim.pos.x-distance,z:victim.pos.z};mass.vel=tangent?{x:0,z:60}:{x:60,z:0};
 const state={...f.s,entities:new Map([[mass.id,mass],[victim.id,victim]]),entityList:[mass,victim],player:{tether:{active:true,targetId:mass.id}}};
 // Use the observer's public update with its normal candidate-list fallback, not a private contact function.
 delete state.spatial; delete state.spatialIndex;const events=[];const detector=Object.create(masslineImpacts);detector.init({state,bus:{emit(n,p){if(n==='tether:whipImpact')events.push(p)}}});detector.update(1/60,state);return {events,victim,mass};
}
test('actual Maw collider shell registers a solid impact and receipt on its shell',()=>{const {events,victim}=shellCase();assert.equal(events.length,1);assert.equal(events[0].rating,'solid');assert.equal(events[0].victimId,victim.id);assert.ok(Math.abs(Math.hypot(events[0].pos.x-victim.pos.x,events[0].pos.z-victim.pos.z)-27.84)<1e-8)});
test('beyond-shell tangential near miss earns no impact',()=>assert.equal(shellCase({distance:40.5,tangent:true}).events.length,0));
test('ordinary asteroids and fragments do not inherit enlarged Maw contact radius',()=>{assert.equal(shellCase({ordinary:true}).events.length,0);assert.equal(shellCase({fragment:true}).events.length,0)});
function completed(){const f=boot();f.ready();maw.syncMawWorksite(f.owner,f.m,globalPos);f.sim.bus.flush();return f}
test('completed aftermath missing ledger is discarded during owner deserialize',()=>{const f=completed();const data=f.owner.serialize();delete data.mawWorksiteAftermath.params.mawBodies;f.owner.deserialize(data);assert.equal(f.s.missions.mawWorksiteAftermath,undefined)});
test('completed dead original and stale duplicate never resurrect or replace lost body',()=>{const f=completed();const original=f.body(0),aftermath=f.s.missions.mawWorksiteAftermath;const duplicate=f.sim.spawn({...original,id:undefined,pos:{...original.pos},data:{...original.data}});const fragment=f.sim.spawn({...original,id:undefined,pos:{...original.pos},data:{...original.data,materialFragment:true}});original.alive=false;maw.materializeMawAftermath(f.owner);assert.equal(fragment.alive,true,'terminal cleanup must preserve material fragments');assert.equal(aftermath.params.mawBodies[0].lost,true);assert.equal(aftermath.params.mawBodies[0].entityId,original.id);assert.notEqual(aftermath.params.mawBodies[0].entityId,duplicate.id);assert.equal(duplicate.alive,false,'lost completed original must retire intact stale duplicate');const data=f.owner.serialize();f.owner.deserialize(data);f.s.entities.clear();f.s.entityList=[];maw.materializeMawAftermath(f.owner);assert.equal(f.s.entityList.length,0)});
test('completed sector park, reenter, and save restore preserve one moving original without new slag',()=>{const f=completed();const a=f.s.missions.mawWorksiteAftermath;const original=f.body(0);original.pos.x+=19;original.vel={x:3,z:4};maw.parkMawWorksite(f.owner,a);f.s.entities.clear();f.s.entityList=[];maw.materializeMawAftermath(f.owner);let e=f.s.entities.get(a.params.mawBodies[0].entityId);assert.equal(e.pos.x,original.pos.x);assert.deepEqual({x:e.vel.x,z:e.vel.z},{x:3,z:4});assert.equal(f.s.entityList.filter(x=>x.alive&&Number.isInteger(x.data?.mawSlot)).length,1);const data=f.owner.serialize();f.owner.deserialize(data);f.s.entities.clear();f.s.entityList=[];maw.materializeMawAftermath(f.owner);e=f.s.entities.get(f.s.missions.mawWorksiteAftermath.params.mawBodies[0].entityId);assert.equal(e.pos.x,original.pos.x);assert.deepEqual({x:e.vel.x,z:e.vel.z},{x:3,z:4});assert.equal(f.s.entityList.filter(x=>x.alive&&Number.isInteger(x.data?.mawSlot)).length,1)});
test('New Game clears completed Maw aftermath from owner lifecycle',()=>{const f=completed();assert.ok(f.s.missions.mawWorksiteAftermath);f.owner.newGame();assert.equal(f.s.missions.mawWorksiteAftermath,undefined)});
