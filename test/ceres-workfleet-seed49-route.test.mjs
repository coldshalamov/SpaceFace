// The same crew as ceres-workfleet-rendezvous, through the whole production world: about 54,000 steps.
// That is still a little more than GitHub's ten minutes a file. Seed 48 is proved in two files for that reason
// (helpers/ceresCrewHalfway.mjs); this one can be too once a halfway save of it has been made.
import test from 'node:test';
import assert from 'node:assert/strict';
import {CERES_WORKFLEET_CONTRACT as C} from '../src/data/ceresWorkfleet.js';
import {createAuthoritativeRuntime} from '../src/runtime/createAuthoritativeRuntime.js';
import {makeShipEntitySpec} from '../src/systems/ships.js';
import {watchingPilot} from './helpers/ceresCrewHalfway.mjs';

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
    // The Ninth Mouth (53194ad2f4) was built beside the old way home at z -100. A pirate chasing this pilot cut
    // through it and threw one of its loose rocks 1300 WU into the tow, so the pilot now turns back further off.
    const pilot=watchingPilot(runtime,[[-600,-950],[1600,-950],[2200,-950],[2200,-700],[1400,-700],[1400,-950]]);
    let lastPhase=null;
    for(let i=0;i<120000;i++){
      runtime.step(1/60);const job=state.npcJobs?.ceresWorkfleet,phase=job?.phase;
      if(phase!==lastPhase){phaseTicks.push([state.tick,phase]);lastPhase=phase;console.log('CERES_NATURAL_PHASE',state.tick,phase,job?.blockedReason||'');}
      if(job?.recovery?.schemaVersion===2){
        sawMovingRecovery=true;deadline??=job.recovery.deadlineTick;assert.equal(job.recovery.deadlineTick,deadline);
      }
      pilot.fly();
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
