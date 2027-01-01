// The same crew as ceres-workfleet-rendezvous, through the whole production world: about 58,000 steps.
// It has a file of its own because GitHub allows ten minutes a file. That is still too short: on 1 January it
// reached step 48,071 in that time, so the whole run needs about twelve minutes there.
import test from 'node:test';
import assert from 'node:assert/strict';
import {CERES_WORKFLEET_CONTRACT as C} from '../src/data/ceresWorkfleet.js';
import {createAuthoritativeRuntime} from '../src/runtime/createAuthoritativeRuntime.js';
import {makeShipEntitySpec} from '../src/systems/ships.js';

// GitHub stops a slow test file at 600 s and says only that it timed out. Stop just before, so the failure
// names the tick and phase the run had reached.
const outOfTime=()=>!!process.env.GITHUB_ACTIONS&&process.uptime()>585;

test('seed49 production route secures its finite plate through the ordinary physical receivers', async () => {
  const runtime=createAuthoritativeRuntime({profileId:'production',nodeSafeOnly:true,seed:49});
  const state=runtime.state,phaseTicks=[];
  const external=fn=>{return fn();};
  let deadline=null,sawMovingRecovery=false;
  try {
    state.mode='flight';state.ui.screenStack=[];
    const player=external(()=>runtime.spawn(makeShipEntitySpec('ship_kestrel',{isPlayer:true,player:state.player,pos:{x:0,z:0}})));
    state.playerId=player.id;
    const world=runtime.getSystem('world');external(()=>world.enterSector(C.sectorId));
    external(()=>world.relocatePlayerInSector({x:C.sitePlacement.pos.x-600,z:C.sitePlacement.pos.z-160,heading:-Math.PI/2},{reason:'ceres-rendezvous'}));
    // Site residency is a per-tick reconcile: distant-entered payloads reauthor on the first
    // step after the player arrives inside the site's reservation.
    runtime.step(1/60);
    const sites=runtime.getSystem('asteroidSites'),original=state.entityList.find(e=>e.alive&&e.data?.worldRecordId===C.identities.payload);
    assert.ok(original);const life=original.occupantGeneration;

    assert.equal(await runtime.getSystem('physics').prepareBackend(state),true);
    assert.equal(external(()=>sites.applyWorldSiteBeamOperation({siteId:C.siteId,componentId:'long_plate_clamp',verb:'repair',amount:24,
      requestStreamId:'player-industrial-beam',requestSequence:state.tick})).ok,true);
    const route=[[-600,-950],[1600,-950],[2200,-950],[2200,-100],[1400,-100],[1400,-950]].map(([x,z])=>({x:x+C.sitePlacement.pos.x,z:z+C.sitePlacement.pos.z}));
    let routeIndex=-1,lastPhase=null;
    // Same authored cycle pace as the full-factory proof: extract alone is a ~37k-tick tow
    // and withdraw-to-secured lands past tick 85k. 120k covers the measured physical cycle.
    for(let i=0;i<120000;i++){
      runtime.step(1/60);const job=state.npcJobs?.ceresWorkfleet,phase=job?.phase;
      if(phase!==lastPhase){phaseTicks.push([state.tick,phase]);lastPhase=phase;console.log('CERES_NATURAL_PHASE',state.tick,phase,job?.blockedReason||'');}
      if(job?.recovery?.schemaVersion===2){
        sawMovingRecovery=true;deadline??=job.recovery.deadlineTick;assert.equal(job.recovery.deadlineTick,deadline);
      }
      if(routeIndex<0&&phase==='extract')routeIndex=0;
      if(routeIndex>=0&&(!state.nav.autopilot?.active||state.nav.autopilot?.label!=='Ceres observation route')){
        external(()=>runtime.bus.emit('ui:setCourse',{pos:route[routeIndex],label:'Ceres observation route',arrivalRadius:36,autopilot:true}));
        routeIndex=routeIndex===route.length-1?2:routeIndex+1;
      }
      if(state.tick%12000===0)console.log('CERES_NATURAL_PROGRESS',state.tick,phase);
      if(['secured','recovery-interrupted','section-destroyed','player-retained','worker-disabled','head-disabled'].includes(phase)||state.mode!=='flight'||outOfTime())break;
    }
    const job=state.npcJobs.ceresWorkfleet;
    console.log('CERES_NATURAL_RESULT',JSON.stringify({tick:state.tick,phase:job.phase,reason:job.reason,phaseTicks,sawMovingRecovery,deadline,
      section:{id:original.id,mass:original.mass,pos:original.pos,vel:original.vel,angVel:original.angVel}}));
    assert.equal(job.phase,'secured',`${outOfTime()?'out of time ':''}at tick ${state.tick}: ${JSON.stringify(job)}`);
    // Moving rendezvous is directly proved by the .1WU/s native fixture above. The integrated
    // production route may now capture quietly; keep this result separate from that branch claim.
    assert.equal(state.entities.get(original.id),original);assert.equal(original.occupantGeneration,life);assert.equal(original.mass,1800);
    assert.equal(runtime.getSystem('physics')._sg02.records.get(original.id).body.mass(),1800);
    assert.equal(sites.getWorldSite(C.siteId).payloads.long_plate.retained.receiverWorldRecordId,C.identities.cradle);
  } finally {runtime.dispose();}
});
