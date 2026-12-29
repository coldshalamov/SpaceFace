import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { ships, makeShipEntitySpec } from '../src/systems/ships.js';
import { cargo } from '../src/systems/cargo.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { world } from '../src/systems/world.js';
import { save } from '../src/save/saveSystem.js';
import { fnv1a } from '../src/save/checksum.js';
import { consumePhysicsCommand } from '../src/core/physicsAuthority.js';
import { ensureWorldRecords, normalizeRecord, recordShouldRematerialize } from '../src/world/worldRecords.js';

function boot(t){
  const sim=createSimulation({seed:4242,systems:[ships,cargo,flightV3,save],updateOrder:[]});
  t.after(()=>sim.dispose());const state=sim.state,get=name=>sim.registry.get(name);
  state.mode='flight';state.world.currentSectorId='sector_helios_prime';state.meta.createdAt='rendezvous-save-4242';
  get('ships').newGame();
  const player=sim.spawn(makeShipEntitySpec('ship_kestrel',{isPlayer:true,player:state.player,fittings:state.player.ownedShips[0].fittings}));state.playerId=player.id;
  const target=sim.spawn(makeShipEntitySpec('ship_mule',{pos:{x:1473,z:-258},fittings:[]}));
  const navigation=Object.create(world);navigation.state=state;navigation.bus=sim.bus;
  const messages=[];sim.bus.on('toast',row=>messages.push(row.text));
  const roundTrip=()=>{const env=JSON.parse(JSON.stringify(get('save').serialize('rendezvous')));assert.equal(get('save').loadEnvelope(env,'rendezvous'),true);return env;};
  return {sim,state,get,player,target,navigation,messages,roundTrip};
}

test('actual moving rendezvous save/load disengages instead of becoming a boosted fixed-point course',t=>{
  const h=boot(t);
  h.navigation._onSetCourse({pos:{x:1473,z:-258},targetEntityId:h.target.id,label:'Empty Seat',rendezvous:true});
  assert.equal(h.state.nav.autopilot.active,true);assert.equal(h.state.nav.autopilot.rendezvous,true);
  const env=JSON.parse(JSON.stringify(h.get('save').serialize('moving-recovery')));
  assert.equal(h.state.nav.autopilot.active,true,'capturing a save does not seize the live helm');
  assert.equal(env.data.nav.autopilot.active,false);
  assert.equal(env.data.nav.autopilot.rendezvous,true);
  assert.equal(env.data.nav.autopilot.target,null);assert.equal(env.data.nav.waypoint,null);
  assert.equal(h.get('save').loadEnvelope(env,'moving-recovery'),true);
  assert.equal(h.state.nav.autopilot.active,false);assert.equal(h.state.nav.autopilot.status,'rendezvous-replot');
  assert.equal(h.state.nav.autopilot.targetEntityId,null);assert.equal(h.state.nav.autoTravel,false);
  assert.equal(h.state.nav.waypoint,null,'stale numeric-body position is not shown as a live recovery marker');
  assert.ok(h.messages.some(text=>/Replot the recovery course/.test(text)));
  h.state.mode='flight';const restored=h.state.entities.get(h.state.playerId);
  h.get('flight')._stepCraft(restored,h.state.input,1/60,h.state,true);
  const command=consumePhysicsCommand(restored);
  assert.equal(command.control.force.x,0);assert.equal(command.control.force.z,0);
  assert.equal(restored.flags.boosting,false,'the production controller does not resume the old burn');
});

test('legacy already-sanitized rendezvous status cannot reactivate a stale fix after checksum-valid restore',t=>{
  const h=boot(t),env=JSON.parse(JSON.stringify(h.get('save').serialize('legacy-moving')));
  env.data.nav={route:{legs:[{from:'sector_helios_prime',to:'sector_ceres_belt'}]},autoTravel:true,
    waypoint:{kind:'local',label:'Empty Seat',pos:{x:1473,z:-258}},
    autopilot:{active:true,status:'rendezvous-holding',targetEntityId:null,target:{x:1473,z:-258},label:'Empty Seat',arrivalRadius:36}};
  env.checksum=fnv1a(JSON.stringify(env.data));
  assert.equal(h.get('save').loadEnvelope(env,'legacy-moving'),true);
  assert.equal(h.state.nav.autopilot.active,false);assert.equal(h.state.nav.autopilot.target,null);
  assert.equal(h.state.nav.route,null);assert.equal(h.state.nav.autoTravel,false);assert.equal(h.state.nav.waypoint,null);
});

test('ordinary static and durable-body navigation keep their existing save/restore semantics',t=>{
  for(const durable of [false,true]){
    const h=boot(t);
    if(durable){h.target.data.worldRecordId='traffic:durable-courier';h.target.flags.persistent=true;}
    h.navigation._onSetCourse({pos:{x:1473,z:-258},targetEntityId:durable?h.target.id:null,label:durable?'Working courier':'Station fix'});
    h.state.nav.route={legs:[{from:'sector_helios_prime',to:'sector_ceres_belt'}]};h.state.nav.autoTravel=true;
    const env=h.roundTrip();
    assert.equal(h.state.nav.autopilot.active,true);assert.deepEqual(h.state.nav.autopilot.target,{x:1473,z:-258});
    assert.equal(h.state.nav.autopilot.rendezvous,undefined);assert.equal(h.state.nav.autoTravel,true);
    assert.deepEqual(h.state.nav.route,env.data.nav.route);assert.deepEqual(h.state.nav.waypoint.pos,{x:1473,z:-258});
    if(durable){
      assert.equal(h.state.nav.autopilot.targetWorldRecordId,'traffic:durable-courier');
      assert.equal(h.state.nav.autopilot.stable.key,'record:traffic:durable-courier');
      assert.equal(h.state.nav.waypoint.stable.durable,true);
    }
    assert.equal(h.messages.some(text=>/Replot the recovery course/.test(text)),false);
  }
});

// H3 Arm A+B (world custody): when shipjack takes custody, the living-world
// slot must end exactly once — traffic record tombstoned as custody-lost (not
// destroyed hull), its npc job released, the physical body kept as the single
// shipjack-owned hull — and the tombstone must survive a save round-trip
// without rematerializing a twin or re-releasing the job.
test('H3: world custody transfer tombstones the traffic record, releases its job once, and survives save without a twin hull',t=>{
  const h=boot(t),target=h.target;
  const recordId='traffic:h3-courier',jobId=`job:${recordId}`,vesselId='vessel:h3-prize';
  const bag=ensureWorldRecords(h.state.world);
  bag.byId[recordId]=normalizeRecord({recordId,kind:'npc',sectorId:'sector_helios_prime',pos:{x:1473,z:-258},type:'ship',outcome:'active',alive:true,jobId},recordId);
  assert.ok(bag.byId[recordId],'seeded traffic record normalizes');
  target.data.worldRecordId=recordId;target.data.vesselId=vesselId;target.data.jobId=jobId;
  h.state.npcJobs={byId:{[jobId]:{job:{id:jobId},entityId:target.id,entityRef:target}}};
  const releases=[];
  h.navigation.helpers={npcJobs:{release:id=>{
    releases.push(id);const entry=h.state.npcJobs.byId[id];if(!entry)return false;
    const ent=h.state.entities.get(entry.entityId);
    if(ent&&ent.data?.jobId===id)delete ent.data.jobId;
    delete h.state.npcJobs.byId[id];return true;
  }}};
  const bodiesFor=()=>h.state.entityList.filter(e=>e.alive&&e.type==='ship'&&(e.data?.vesselId===vesselId||e.data?.worldRecordId===recordId));
  assert.equal(bodiesFor().length,1);
  assert.equal(recordShouldRematerialize(bag.byId[recordId],'FULL'),true,'live traffic record could rematerialize before custody');
  assert.equal(h.navigation.transferRecordToVesselCustody(target.id,vesselId),true);
  const rec=h.state.world.records.byId[recordId];
  assert.equal(rec.outcome,'destroyed');assert.equal(rec.alive,false);
  assert.equal(rec.extra?.custodyOutcome,'custody_transferred','slot ended by custody, hull itself unharmed');
  assert.equal(recordShouldRematerialize(rec,'FULL'),false,'custody slot can never rematerialize a twin');
  assert.deepEqual(releases,[jobId],'npc job released exactly once');
  assert.equal(h.state.npcJobs.byId[jobId],undefined,'no orphan job remains by id');
  assert.equal(target.data.jobId,undefined);
  assert.equal(target.data.persistenceOwner,'shipjack');
  assert.equal(target.alive,true);assert.ok(target.hull>0,'physical hull stays alive through custody transfer');
  assert.equal(bodiesFor().length,1,'one living body for the vessel/record after transfer');
  const tombstone=JSON.parse(JSON.stringify(rec));
  assert.equal(h.navigation.transferRecordToVesselCustody(target.id,vesselId),true,'stale second custody call stays harmless');
  assert.deepEqual(releases,[jobId],'second call does not re-release the job');
  assert.deepEqual(JSON.parse(JSON.stringify(h.state.world.records.byId[recordId])),tombstone);
  h.roundTrip();
  const restored=h.state.world.records.byId[recordId];
  assert.ok(restored,'tombstone survives the save envelope');
  assert.equal(restored.outcome,'destroyed');assert.equal(restored.alive,false);
  assert.equal(restored.extra?.custodyOutcome,'custody_transferred');
  assert.equal(recordShouldRematerialize(restored,'FULL'),false);
  assert.equal(bodiesFor().length,1,'no twin body after reload');
  const restoredBody=bodiesFor()[0];
  assert.equal(restoredBody.data.vesselId,vesselId);
  assert.equal(restoredBody.data.persistenceOwner,'shipjack');
  assert.equal(h.state.npcJobs?.byId?.[jobId],undefined,'released job does not resurrect on load');
  assert.equal(h.navigation.transferRecordToVesselCustody(restoredBody.id,vesselId),true);
  assert.deepEqual(releases,[jobId],'post-reload stale custody repeat releases nothing again');
  assert.equal(h.state.world.records.byId[recordId].outcome,'destroyed');
  assert.equal(bodiesFor().length,1);
  t.diagnostic(`H3 WORLD CUSTODY: record ${recordId} active+rematerializable → transferRecordToVesselCustody tombstones it (destroyed/custody_transferred, rematerialize=false), releases ${jobId} once, body ${vesselId} alive shipjack-owned → repeat + save/reload + repeat: releases=${releases.length}, bodies=1, tombstone intact.`);
});
