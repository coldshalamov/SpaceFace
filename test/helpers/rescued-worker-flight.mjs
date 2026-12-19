// Actual Rhea traffic placement, job owner and Save/Continue; casualty/pod receipts are
// explicit scalar inputs. No native combat, recovery flight or full production boot claimed.
import assert from 'node:assert/strict';
import {createSimulation} from '../../src/core/sim.js';
import {uniqueWrecks} from '../../src/systems/uniqueWrecks.js';
import {npcJobsRuntime} from '../../src/systems/npcJobsRuntime.js';
import {traffic} from '../../src/systems/traffic.js';
import {save} from '../../src/save/saveSystem.js';
import {SECTORS} from '../../src/data/sectors.js';
import {activityPocketsForSector} from '../../src/data/sectorActivityPockets.js';
import {world} from '../../src/systems/world.js';
import { campaignStore } from './campaignStore.mjs';

export const SECTOR='sector_rhea_cinder';
export function boot(ctx){
 const sim=createSimulation({seed:4242,systems:[world,uniqueWrecks,traffic,npcJobsRuntime,save]});
 const {state,bus}=sim;state.mode='flight';state.world.currentSectorId=SECTOR;state.onboarding={active:false,finished:true};
 const player=sim.spawn({type:'ship',team:0,isPlayer:true,pos:{x:0,z:0},hull:100,hullMax:100,data:{defId:'ship_kestrel'}});state.playerId=player.id;
 const sector=SECTORS.find(s=>s.id===SECTOR);
 assert.equal(sim.registry.get('traffic')._materializeAuthoredActivityCast(sector,activityPocketsForSector(SECTOR)),4);
 const worker=[...state.entities.values()].find(e=>e.data?.activityActorSlotId==='rhea_seam_miner');
 assert.equal(worker.data.defId,'ship_pelican');
 const route=structuredClone(sim.helpers.npcJobs.get(worker.data.jobId).job.route);
 assert.deepEqual(route.map(w=>w.id),['rhea_miner_yard_face','rhea_miner_slag_face']);
 const recordId=worker.data.worldRecordId;
 bus.emit('entity:killed',{id:worker.id});worker.alive=false;state.entities.delete(worker.id);
 bus.emit('survivorPod:ejected',{victimId:worker.id});
 const host=sim.registry.get('uniqueWrecks'), saver=sim.registry.get('save');
 const rec=()=>Object.values(state.player.uniqueWrecks.rescuedWorkers.people)[0];
 const hulls=()=>[...state.entities.values()].filter(e=>e.alive!==false&&e.data?.worldRecordId===rec().worldRecordId);
 const rescue=(outcome='rescued')=>bus.emit('survivorPod:resolved',{id:'rescue:rhea:one',victimId:worker.id,outcome,t:state.simTime});
 const reload = async () => {
   if (!saver.helpers.saveFileStore) saver.helpers.saveFileStore = (await campaignStore(ctx)).store;
   assert.equal(await saver.saveAsync('quick'), true);
   assert.equal(await saver.load('latest'), true);
 };
 const due=()=>{state.simTime=Math.max(state.simTime,100);host._rescuedWorkers.sync();};
 return {sim,state,bus,host,rec,hulls,rescue,reload,due,route,recordId,close(){sim.dispose();}};
}
