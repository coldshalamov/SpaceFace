// Exercise the production mission, damage, wreck and sale owners on a small in-memory world.
// Attachments use the game service with an in-memory physics handle.
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { core } from '../src/core/coreSystem.js';
import { createAttachmentService } from '../src/combat/attachments.js';
import { createCombatCatalog, ensureCombatState } from '../src/combat/runtime.js';
import { createDamageRouter } from '../src/combat/damage.js';
import * as route from '../src/missions/cinderRoute.js';
import * as builder from '../src/story/campaign47a/embodiedMissions.js';
import * as trans from '../src/story/campaign47a/campaignTransitions.js';
import * as rules from '../src/characters/rookRules.js';
import * as rook from '../src/systems/rookBooth.js';
import { missions } from '../src/systems/missions.js';
import { combat } from '../src/systems/combat.js';
import { mining } from '../src/systems/mining.js';
import { aftermathWrecks } from '../src/systems/aftermathWrecks.js';
import { hash32, mulberry32 } from '../src/core/rng.js';

const noop = () => {}, plain = value => JSON.parse(JSON.stringify(value));
let checks = 0;
function test(name, run) {
  try { run(); }
  catch (error) { console.error(name); throw error; }
  ++checks;
}

if (process.argv.length > 2) throw new Error("Run this check in the checkout you want to test.");

function harness({ beat = 2, sector = 'sector_tethys_junction', missionFirst = false } = {}) {
  const state = createGameState(4242), bus = createBus(), events = [];
  Object.assign(state, { mode: 'flight', tick: 1, simTime: 10, run: { kind: 'adventure' },
    onboarding: { active: false, finished: true } });
  state.world.currentSectorId = sector;
  state.story.beatIndex = beat;
  state.player.credits = 1000;
  trans.initCampaignSidecar(state, 0);
  for (const event of ['toast', 'mission:completed', 'economy:grantCredits', 'rookWreck:delivered', 'comms:popup',
    'nav:waypoint', 'aftermathWreck:recorded', 'mission:failed', 'entity:killed']) {
    bus.on(event, payload => events.push([event, payload]));
  }
  const helpers = { hash32, mulberry32, voice: { say: () => true },
    combatPhysics: { createAttachment: () => ({ id: 1 }), cutAttachment: () => true } };
  Object.create(core).init({ state, bus, helpers });
  const player = helpers.spawnEntity({ type:'ship', isPlayer:true, team:1, pos:{x:12000,z:8000},
    vel:{x:0,z:0}, mass:18, radius:12, hull:100, data:{} });
  state.playerId = player.id;
  const owner = Object.create(missions), aft = Object.create(aftermathWrecks), booth = rook.createRookBooth();
  const registry = { get: name => ({ missions: owner, aftermathWrecks: aft, rookBooth: booth }[name] || null) };
  for (const system of missionFirst ? [owner, aft, booth] : [aft, owner, booth]) {
    system.init({ state, bus, helpers, registry });
  }
  const fighter = Object.assign(Object.create(combat), { state, bus, helpers, registry });
  const hit = createDamageRouter({ state, bus, helpers, catalog: createCombatCatalog() },
    { schedule: noop }, { onKill: fighter.kill.bind(fighter) });
  function kill(e, killer = state.playerId) {
    state.tick++;
    const result = hit({ attackerId: killer, targetId: e.id,
      packet: { channels: { kinetic: 1000000 }, flags: { allowAnyTarget: true, ignoreFriendlyFire: true } },
      origin: { kind: 'bomb', id: 'bomb_frag' } });
    assert.equal(result.ok, true);
    assert.equal(e.alive, false);
    helpers.drainEntitySpawnJobs();
  }
  const miner = Object.assign(Object.create(mining), { state, bus, helpers, registry });
  bus.on('entity:killed',p=>miner._onShipDestroyed(p));
  const stripHull=e=>miner._drainWreck(player,e,18,30);
  const offer=()=>builder.buildMissionBoardContract(state.story.beatIndex,{state,seed:4242});
  function accept() {
    const job = offer();
    assert.ok(job);
    state.missions.boards[job.stationId] = { slots: [job] };
    assert.equal(owner.acceptMission(job.id), true);
    return state.missions.active.at(-1);
  }
  const arrive=m=>{state.world.currentSectorId=m.destSectorId;booth._sync();owner._ensureMissionTargets(m);};
  const hull=(m,slot=0)=>{const ref=m.params.cinderMarkedWrecks.find(r=>r.slot===slot);return ref&&aft._resolveBoundWreck(ref.markerId);};
  function sale(e) {
    Object.assign(e.pos, rules.rookPadPosition());
    e.vel.set(0, 0, 0);
    booth.update();
  }
  return {state,bus,events,helpers,owner,aft,booth,kill,stripHull,offer,accept,arrive,hull,sale};
}

test('Ceres story-handoff projection directs to Tethys; departure cannot accept Cinder at Ceres',()=>{
  const h=harness({beat:1,sector:'sector_ceres_belt'});
  trans.recordBeatStep(h.state,'mission:completed',{storyTag:'campaign47a:b1:alloy_run'},1);
  trans.recordBeatStep(h.state,'kesslerPod:weighed',{variance:true},2);
  const offer=h.offer();assert.equal(offer.storyTag,'campaign47a:b1:infested');
  assert.equal(h.owner._advanceEmbodiedStoryMission({...offer,id:'ceres-done',status:'completed'}),true);
  assert.equal(h.state.story.beatIndex,2);assert.equal(h.state.nav.waypoint.stationId,'station_tethys');
  assert.equal(h.state.nav.waypoint.sectorId,'sector_tethys_junction');assert.match(h.state.nav.waypoint.reason,/take the Cinder job at Tethys/i);
  assert.equal(h.owner._activateBookContractOnDeparture(2,'station_ceres'),false);
  h.state.world.currentSectorId='sector_tethys_junction';assert.equal(h.owner._activateBookContractOnDeparture(2,'station_tethys'),true);
  const m=h.state.missions.active[0];assert.equal(m.objectiveTarget,3);assert.equal(m.targetEntityIds.length,0);
  h.arrive(m);assert.equal(m.targetEntityIds.length,3);assert.deepEqual(plain(h.owner._missionTargetArchetypes(m)),['wasp_swarmer']);
  const targets=m.targetEntityIds.map(id=>h.state.entities.get(id));
  assert.deepEqual(plain(targets.map(e=>e.data.name)),plain(route.CINDER_WASPS.map(n=>n+' · marked Wasp')));
  for(let i=0;i<3;i++){assert.equal(targets[i].data.lootTableId,'wasp_swarmer');assert.equal(targets[i].data.defId,'ship_wasp');assert.deepEqual(plain(targets[i].pos),{...route.cinderWaspPosition(i),y:0});}
  h.owner._ensureMissionTargets(m);assert.equal(m.targetEntityIds.length,3);
});

for(const deliveredSlot of [0,1,2])for(const early of [false,true])for(const missionFirst of [false,true])test(`real kills and Rook sale settle once (hull ${deliveredSlot+1}; ${early?'tow under fire':'clear then tow'}; ${missionFirst?'mission':'aftermath'} listener first)`,()=>{
  const h=harness({missionFirst}),m=h.accept();h.arrive(m);const targets=m.targetEntityIds.map(id=>h.state.entities.get(id));
  h.kill(targets[deliveredSlot]);assert.equal(m.objectiveProgress,1);assert.ok(h.hull(m,deliveredSlot));
  if(early){h.sale(h.hull(m,deliveredSlot));assert.equal(m.status,'active');assert.equal(m.params.rookDeliveries,1);}
  targets.filter((_e,i)=>i!==deliveredSlot).forEach(e=>h.kill(e));assert.equal(m.objectiveProgress,3);
  if(!early){assert.equal(m.status,'active');assert.equal(h.events.filter(([k])=>k==='mission:completed').length,0);h.sale(h.hull(m,deliveredSlot));}
  assert.equal(m.status,'completed');assert.equal(h.state.missions.active.length,0);
  assert.equal(h.events.filter(([k])=>k==='mission:completed').length,1);
  assert.equal(h.events.filter(([k,p])=>k==='economy:grantCredits'&&p.reason===`mission:${m.id}`).length,1);
  assert.equal(h.events.find(([k,p])=>k==='economy:grantCredits'&&p.reason===`mission:${m.id}`)[1].amount,700);
  assert.equal(h.state.missions.receipts.length,1);assert.equal(h.state.missions.receipts[0].rewardCr,700);
  assert.equal(m.params.completionMethod,early?'tow_under_fire':'clear_and_tow');
  const receipt=h.events.find(([k])=>k==='rookWreck:delivered')[1];
  const spoken=h.events.find(([k,p])=>k==='comms:popup'&&p.id===`rook_receipt_${receipt.entityId}`)[1];
  assert.ok(spoken.text.startsWith(route.CINDER_WASPS[deliveredSlot]+' · marked Wasp: '));assert.ok(spoken.text.includes(String(receipt.payoutCr)));
  assert.equal(receipt.payoutCr,rules.rookPayoutCr(receipt.mass));
  h.bus.emit('rookWreck:delivered',receipt);h.owner._completeMission(m,0);
  assert.equal(h.events.filter(([k])=>k==='mission:completed').length,1);
  assert.equal(h.offer(),null,'Compost is world work; no premature Nest/Elroy offer');
  assert.equal(trans.getBeatStepStatus(h.state,2).completed.includes('cinder_board'),true);
  assert.equal(trans.getBeatStepStatus(h.state,2).completed.includes('compost'),false);
  assert.match(h.state.nav.waypoint.label,/Compost Run/);assert.equal(h.state.story.flags.elroy_outcome,undefined);
});

test('wrong/foreign/fast/raw-local/replayed receipts fail while correct physical material remains',()=>{
  const h=harness(),m=h.accept();h.arrive(m);const targets=m.targetEntityIds.map(id=>h.state.entities.get(id));targets.forEach(e=>h.kill(e));
  const correct=h.hull(m,0),markerId=correct.data.markerId;
  const fake={source:'rook:booth',markerId,entityId:correct.id,sectorId:'sector_charon_expanse',pos:rules.rookPadPosition()};
  h.bus.emit('rookWreck:delivered',fake);assert.equal(m.params.rookDeliveries||0,0);
  Object.assign(correct.pos, rules.rookPadPosition());correct.data.rookClaimed=true;
  for(const changed of [{source:'foreign:booth'},{markerId:'wrong_marker'},{entityId:'wrong_body'},
    {sectorId:'sector_tethys_junction'},{pos:{x:1040,z:-540}}]){
    h.bus.emit('rookWreck:delivered',{...fake,...changed});assert.equal(m.params.rookDeliveries||0,0);
  }
  correct.data.missionId='foreign_contract';h.bus.emit('rookWreck:delivered',fake);assert.equal(m.params.rookDeliveries||0,0);delete correct.data.missionId;
  Object.assign(correct.vel, {x:9,z:0});h.bus.emit('rookWreck:delivered',fake);assert.equal(m.params.rookDeliveries||0,0);correct.data.rookClaimed=false;
  Object.assign(correct.pos, rules.rookPadPosition());Object.assign(correct.vel, {x:9,z:0});h.booth.update();assert.equal(m.params.rookDeliveries||0,0);
  Object.assign(correct.pos, {x:1040,z:-540});Object.assign(correct.vel, {x:0,z:0});h.booth.update();assert.equal(m.params.rookDeliveries||0,0);
  const foreign=h.helpers.spawnEntity({type:'wreck',pos:rules.rookPadPosition(),vel:{x:0,z:0},mass:16,data:{missionId:'other'}});
  h.booth.update();assert.equal(foreign.alive,true);assert.equal(m.params.rookDeliveries||0,0);
  const wrong=h.helpers.spawnEntity({type:'ship',pos:rules.rookPadPosition(),vel:{x:0,z:0},hull:1,mass:16,radius:12,data:{defId:'ship_wasp'}});
  h.kill(wrong,99);const unrelated=Object.values(h.state.aftermathWrecks.bySector).flat().find(row=>row.victimId===wrong.id);
  h.sale(h.aft._resolveBoundWreck(unrelated.markerId));assert.equal(m.params.rookDeliveries||0,0);assert.equal(m.status,'active');
  h.sale(correct);assert.equal(m.status,'completed');h.bus.emit('rookWreck:delivered',fake);assert.equal(h.events.filter(([k])=>k==='mission:completed').length,1);
});

test('missing markers are unknown, not all-lost completion; real destruction/strip receipts settle zero once',()=>{
  const h=harness(),m=h.accept();h.arrive(m);const targets=m.targetEntityIds.map(id=>h.state.entities.get(id));targets.forEach(e=>h.kill(e));
  const saved=h.state.aftermathWrecks.bySector;h.state.aftermathWrecks.bySector={};route.driveCinderRoute(h.owner,m);
  assert.equal(m.status,'active');h.state.aftermathWrecks.bySector=saved;
  const hulls=[0,1,2].map(i=>h.hull(m,i));
  h.kill(hulls[0]);assert.equal(m.status,'active');assert.equal(h.aft._markerById(hulls[0].data.markerId),null);
  h.stripHull(hulls[1]);
  assert.equal(m.status,'active');h.kill(hulls[2]);
  assert.equal(m.status,'completed');assert.equal(m.params.rookDeliveries||0,0);assert.equal(m.params.cinderOutcome,'clearance_only_hulls_lost');
  assert.equal(h.state.missions.receipts[0].rewardCr,0);assert.match(h.state.missions.receipts[0].title,/lost/i);
  assert.equal(h.events.filter(([k,p])=>k==='economy:grantCredits'&&p.reason===`mission:${m.id}`).length,0);
  h.aft._spawnForSector(m.destSectorId);h.aft._spawnForSector(m.destSectorId);assert.equal(h.hull(m,0),null);assert.equal(h.hull(m,2),null);
  assert.match(h.state.nav.waypoint.label,/Compost Run/);
});

test('public story contract cannot be abandoned; hard jump preserves finite squad for return',()=>{
  const h=harness(),m=h.accept();h.arrive(m);const targets=m.targetEntityIds.map(id=>h.state.entities.get(id));h.kill(targets[0]);
  const before=plain(h.owner.serialize()),survivors=targets.slice(1).map(e=>e.id);
  assert.equal(h.owner.abandonMission(m.id),false);assert.deepEqual(plain(h.owner.serialize()),before);
  assert.match(h.events.at(-1)[1].text,/stays on your log/i);
  h.owner._onSectorExit({sectorId:m.destSectorId,reason:'jump'});h.state.world.currentSectorId='sector_tethys_junction';h.booth._sync();
  assert.equal(m.status,'active');for(const id of survivors)assert.equal(h.state.entities.get(id).alive,true);
  // The booth is a market now (cc96d0cdc9c): one pad per stand returns with the sector, and
  // nothing else — no respawned Wasp, no replacement marker.
  const before2=new Set(h.state.entityList);h.arrive(m);assert.deepEqual(m.targetEntityIds,survivors);
  const fresh=h.state.entityList.filter(e=>!before2.has(e));
  assert.equal(fresh.length,rook.ROOK_MARKET_STANDS.length,'only the returning booth pads may materialize');
  for(const e of fresh)assert.notEqual(e.type,'ship','no mission hull respawns on return');
});

test('internal-failure retry preserves the living squad owner, cleared slot and existing real marker',()=>{
  const h=harness(),m=h.accept();h.arrive(m);const targets=m.targetEntityIds.map(id=>h.state.entities.get(id));h.kill(targets[0]);
  const markerId=m.params.cinderMarkedWrecks[0].markerId,survivorIds=targets.slice(1).map(e=>e.id),records=targets.slice(1).map(e=>e.data.worldRecordId);
  m.status='failed';h.owner._cleanupTargets(m);h.state.missions.active=[];
  const saved=plain(h.owner.serialize());assert.ok(saved.cinderRetry);assert.equal(saved.cinderRetry.params.cinderMarkedWrecks[0].markerId,markerId);
  const retry=h.accept();h.arrive(retry);
  assert.equal(retry.params.cinderTargetOwnerId,m.id);assert.deepEqual(retry.targetEntityIds,survivorIds);
  assert.deepEqual(retry.targetEntityIds.map(id=>h.state.entities.get(id).data.worldRecordId),records);
  assert.deepEqual(plain(retry.completedTargetSlots),[0]);assert.deepEqual(plain(retry.params.cinderIssuedSlots),[0,1,2]);
  assert.equal(retry.objectiveProgress,1);assert.equal(retry.params.cinderMarkedWrecks[0].markerId,markerId);
  h.owner._ensureMissionTargets(retry);assert.equal(retry.targetEntityIds.length,2);
});

test('save snapshot and Continue adoption preserve marked pose/damage and do not respawn cleared targets',()=>{
  const h=harness(),m=h.accept();h.arrive(m);const targets=m.targetEntityIds.map(id=>h.state.entities.get(id));h.kill(targets[0]);
  const wreck=h.hull(m,0);Object.assign(wreck.pos, {x:9411,z:28205});Object.assign(wreck.vel, {x:2,z:-1});wreck.hull=0.4;
  const save=plain(h.owner.serialize()),wreckSave=plain(h.aft.serialize());
  assert.deepEqual(save.active[0].targetEntityIds,[]);assert.equal(save.active[0].params.cinderMarkedWrecks[0].markerId,wreck.data.markerId);
  assert.equal(Object.keys(save.active[0].params).some(k=>/pose|hull|maxHull|velocity/i.test(k)),false,'missions must not become a wreck-body ledger');
  h.helpers.removeEntity(wreck.id);h.aft.deserialize(wreckSave);h.aft._spawnForSector(m.destSectorId);
  h.owner.deserialize(save);const restored=h.state.missions.active[0];h.owner._ensureMissionTargets(restored);
  assert.deepEqual(restored.targetEntityIds,targets.slice(1).map(e=>e.id));
  const restoredHull=h.hull(restored,0);assert.ok(restoredHull);assert.deepEqual(plain(restoredHull.pos),{x:9411,y:0,z:28205});assert.equal(restoredHull.hull,0.4);
  h.aft._spawnForSector(m.destSectorId);assert.equal(h.state.entityList.filter(e=>e.alive&&e.data?.markerId===restoredHull.data.markerId).length,1);
  ensureCombatState(h.state);
  const service = createAttachmentService({state:h.state, bus:h.bus, helpers:h.helpers, catalog:createCombatCatalog()});
  const tow = service.create({defId:'tether_standard',ownerId:h.state.playerId,targetId:restoredHull.id});
  assert.equal(tow.ok,true); h.state.player.tether={active:true,targetId:restoredHull.id,attachmentId:tow.attachment?.id ?? tow.attachmentId};
  h.state.ui.trackedMissionId=restored.id;
  assert.equal(route.cinderPlayerTow(restored,h.state)?.id,restoredHull.id); h.owner._refreshTrackedMissionNav(restored);
  assert.deepEqual(plain(h.state.nav.waypoint.pos),rules.rookPadPosition());assert.equal(h.state.nav.waypoint.targetEntityId,null);
  targets.slice(1).forEach(e=>h.kill(e));h.sale(restoredHull);assert.equal(restored.status,'completed');
  const terminal=plain(h.owner.serialize());h.owner.deserialize(terminal);h.owner._ensureMissionTargets(restored);
  assert.equal(h.state.missions.active.length,0);assert.equal(h.events.filter(([k])=>k==='mission:completed').length,1);
  assert.equal(h.events.filter(([k,p])=>k==='economy:grantCredits'&&p.reason===`mission:${m.id}`).length,1);
});

for(const [sector,pos] of [['sector_vesta_forge',{x:300,z:16504}],['sector_io_reach',{x:20480,z:20480}]])
test(`real marked hull tow/Continue follows physical ${sector}, not incident bucket`,()=>{
  const h=harness(),m=h.accept();h.arrive(m);m.targetEntityIds.map(id=>h.state.entities.get(id)).forEach(e=>h.kill(e));
  const wreck=h.hull(m,0),markerId=wreck.data.markerId;Object.assign(wreck.pos, {...pos});h.state.world.currentSectorId=sector;
  const missions=plain(h.owner.serialize()),aftermath=plain(h.aft.serialize());
  const incident=aftermath.bySector.sector_charon_expanse.find(row=>row.markerId===markerId);
  assert.ok(incident);assert.deepEqual(incident.pos,pos);assert.equal(incident.sectorId,'sector_charon_expanse');
  h.helpers.removeEntity(wreck.id);h.aft.deserialize(aftermath);h.owner.deserialize(missions);
  const restored=h.state.missions.active[0];h.owner._refreshTrackedMissionNav(restored);
  assert.equal(h.state.nav.waypoint.sectorId,sector);assert.deepEqual(plain(h.state.nav.waypoint.pos),pos);
  assert.match(h.state.nav.waypoint.label,/recovery pending/i);assert.match(h.state.nav.waypoint.reason,/if.*capacity/i);
  h.aft._spawnForSector(sector);const live=h.hull(restored,0);assert.ok(live,'physical sector Continue rematerializes real marked hull');
  assert.deepEqual(plain(live.pos),{...pos,y:0});assert.equal(live.homeSectorId,sector);assert.equal(live.data.provenance.sectorId,'sector_charon_expanse');
  h.aft._spawnForSector(sector);assert.equal(h.state.entityList.filter(e=>e.alive&&e.data?.markerId===markerId).length,1);
  h.owner._refreshTrackedMissionNav(restored);assert.equal(h.state.nav.waypoint.sectorId,sector);assert.equal(h.state.nav.waypoint.targetEntityId,live.id);
  assert.equal(restored.status,'active');assert.equal(h.events.filter(([name])=>name==='mission:completed').length,0);
  Object.assign(live.pos, rules.rookPadPosition());h.state.world.currentSectorId='sector_charon_expanse';h.booth._sync();h.sale(live);
  assert.equal(restored.status,'completed');assert.equal(h.events.filter(([name])=>name==='mission:completed').length,1);
});

test('Continue rejects duplicate/completed/out-of-range slots without inventing replacement identity',()=>{
  const h=harness(),m=h.accept();h.arrive(m);const targets=m.targetEntityIds.map(id=>h.state.entities.get(id));h.kill(targets[0]);
  const stale=h.helpers.spawnEntity({...plain(targets[0]),alive:true});
  const duplicate=h.helpers.spawnEntity({...plain(targets[1]),alive:true});
  const invalid=h.helpers.spawnEntity({...plain(targets[2]),data:{...plain(targets[2].data),missionTargetSlot:3,identityKey:`mission:${m.id}:3`}});
  const saved=plain(h.owner.serialize());h.owner.deserialize(saved);const restored=h.state.missions.active[0];
  h.owner._ensureMissionTargets(restored);assert.equal(restored.targetEntityIds.length,2);
  assert.deepEqual(plain(restored.targetEntityIds.map(id=>h.state.entities.get(id).data.missionTargetSlot)),[1,2]);
  assert.equal(stale.alive,false);assert.equal([targets[1],duplicate].filter(e=>e.alive).length,1);
  assert.equal(restored.targetEntityIds.includes(invalid.id),false);assert.equal(invalid.data.missionTargetSlot,3);
  assert.deepEqual(plain(restored.params.cinderIssuedSlots),[0,1,2]);
  assert.equal(h.events.filter(([k])=>k==='mission:completed').length,0);
});

test('actual newGame clears Cinder retry and published Ceres aftermath snapshots',()=>{
  const h=harness();h.state.missions.cinderRetry={sentinel:'old Cinder'};h.state.missions.furnaceWorksiteAftermath={sentinel:'old Ceres'};
  h.owner.newGame();assert.equal(h.state.missions.cinderRetry,undefined);assert.equal(h.state.missions.furnaceWorksiteAftermath,undefined);
  assert.equal(h.state.story.beatIndex,0);
  assert.deepEqual(h.state.missions.active.map(m=>m.storyTag),['campaign47a:b0:recovery']);
});

test('legacy accepted contract retains four-clearance quota and unbound booth-receipt behavior',()=>{
  const h=harness();const old=h.offer();delete old.params.cinderRouteVersion;old.params.clearCount=4;
  const m=h.owner._instanceFromOffer(old);h.state.missions.active=[m];h.state.world.currentSectorId=m.destSectorId;
  h.owner._ensureMissionTargets(m);assert.equal(m.targetEntityIds.length,4);assert.equal(m.objectiveTarget,4);
  const targets=m.targetEntityIds.map(id=>h.state.entities.get(id));targets.slice(0,3).forEach(e=>h.kill(e));
  h.owner._onRookWreckDelivered({entityId:'legacy-receipt'});assert.equal(m.status,'active');assert.equal(m.objectiveProgress,3);assert.equal(m.params.rookDeliveries,1);
});

console.log(`Cinder route passed ${checks} cases.`);
