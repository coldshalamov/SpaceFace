import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { findHeliosClaimFace, stepHeliosClaimOpening, heliosClaimAwaitingWitness, heliosClaimVisualEpoch, HELIOS_CLAIM_OPENING as D } from '../src/systems/heliosClaimOpening.js';
import { expireRichSeamOpportunities, openRichSeamOpportunity, richSeamOpportunityReadout, fieldDepletion } from '../src/systems/fieldDepletion.js';
import { mining } from '../src/systems/mining.js';
import { world, heliosOpeningFaceBinding } from '../src/systems/world.js';
import { npcJobsRuntime } from '../src/systems/npcJobsRuntime.js';
import { NPC_JOB_PHASE } from '../src/systems/npcJobs.js';
import { traffic } from '../src/systems/traffic.js';
import { SECTORS } from '../src/data/sectors.js';
import { ensureResourceBodies } from '../src/world/resourceBodyRecords.js';

// Field rocks as the materializer leaves them: typed, slot-stamped, home-sector-stamped, seams laid.
function fieldRock(id, pos, slot, hp, yieldU, extra = {}) {
  return { id, type: 'asteroid', alive: true, pos: { ...pos }, rot: 0, radius: 8, hull: hp, hullMax: hp,
    homeSectorId: D.sectorId,
    data: { typeId: 'ast_common_rock', fieldId: D.fieldId, asteroidSlotId: slot, homeSectorId: D.sectorId,
      sectorId: D.sectorId, oreHP: hp, oreHPMax: hp, yieldU, seams: [], ...extra } };
}

function fixture() {
  // One seam on the side the pilot and cutter approach from, inside the body as deriveAsteroidSeams lays it.
  const face = fieldRock(2, { x: 200, z: 0 }, '1', 10, 2, { activityObjectSlotId: D.slotId,
    seams: [{ angle: Math.PI, localOffset: { x: -4, z: 0 } }] });
  const player = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, data: {} };
  const state = { world: { currentSectorId: D.sectorId }, playerId: 1, entities: new Map([[1, player], [2, face]]),
    entityList: [player, face], simTime: 20, tick: 1200, onboarding: { active: false }, meta: { seed: 47 } };
  const events = [];
  const owner = { state, bus: { emit: (type, payload) => events.push({ type, payload }) }, _ceresCausal: { seeds: { claim_staked: true } } };
  const f = { face, player, state, events, owner };
  f.step = () => stepHeliosClaimOpening(owner, () => f.face);
  f.put = (e) => { state.entities.set(e.id, e); state.entityList.push(e); return e; };
  return f;
}

// The production mining owner. Only the body-splitting, rich-core reveal and pickup ejection
// adapters are replaced; ore HP, seam aim, finite claim, persistence and receipts are real.
function miningOwner(f, releases) {
  return Object.assign(Object.create(mining), {
    state: f.state, bus: f.owner.bus, helpers: {}, _pulseOre: 0,
    _fractureAsteroid() {}, _maybeExposeRichCore() {},
    _releaseOre(ast, def, units, miner, lot) { releases.push({ units, minerId: miner?.id, lot: lot || null }); },
  });
}

// The pilot points at the seam mark the scanner draws (pointer aim, not stick).
function aimAtSeam(state, rock) {
  const l = rock.data.seams[0].localOffset, r = rock.rot || 0;
  state.input = { aimIntentActive: true, aimFromStick: false, aimWorld: {
    x: rock.pos.x + l.x * Math.cos(r) - l.z * Math.sin(r),
    z: rock.pos.z + l.x * Math.sin(r) + l.z * Math.cos(r) } };
}

function mine(f, minerId = 1, dps = 10, dt = 1, rock = f.face) {
  const releases = [];
  if (minerId === f.state.playerId) aimAtSeam(f.state, rock);
  const units = miningOwner(f, releases).applyMining(rock.id, dps, dt, minerId);
  return { units, releases };
}

function cutter(f, extra = {}) {
  return { id: 3, type: 'ship', team: 2, alive: true, occupantGeneration: 1, pos: { x: 100, z: 0 },
    homeSectorId: D.sectorId,
    data: { worldRecordId: 'worker:47', jobId: 'job:worker:47', jobKind: 'miner', homeSectorId: D.sectorId,
      sectorId: D.sectorId, activityActorSlotId: 'helios_seam_miner', minerShiftRockId: 2, ...extra } };
}

// The real NPC job owner driving the real mining owner through its registry.
function minerCrew(f, { phase, routeIndex, pos }) {
  const npc = f.put({ ...cutter(f, { minerShiftActive: true }), pos: { ...pos } });
  const entry = { worldRecordId: 'worker:47', entityId: 3, entityRef: npc, sectorId: D.sectorId,
    job: { id: 'job:worker:47', kind: 'miner', phase, routeIndex, progress: 0, workS: 30, materialized: true, loopCount: 0,
      route: [{ id: 'home:station_helios', pos: { x: 0, z: 0 }, label: 'Refinery' },
        { id: 'field:2', pos: { ...f.face.pos }, label: 'Belt' }] } };
  f.state.npcJobs = { byId: { [entry.job.id]: entry }, revision: 0 };
  const cuts = [], releases = [];
  const miningSys = miningOwner(f, releases);
  const applyMining = miningSys.applyMining;
  miningSys.applyMining = function (id, ...rest) { cuts.push(id); return applyMining.call(this, id, ...rest); };
  const jobs = Object.assign(Object.create(npcJobsRuntime), { state: f.state, helpers: {},
    registry: { get: name => (name === 'mining' ? miningSys : null) },
    _heliosStarterMinerRecordId: 'worker:47', _heliosStarterRockId: 2 });
  return { npc, entry, jobs, cuts, releases };
}

test('ordinary approach opens one physical face with hints skipped, no waypoint mutation or actor spawn',()=>{
  const f=fixture(); f.state.nav={waypoint:{reason:'My route'}};
  assert.equal(f.step().state,'open'); assert.equal(f.state.entities.size,2);
  assert.equal(f.state.nav.waypoint.reason,'My route');
  assert.equal(f.events.filter(e=>e.type==='field:richSeamOpened').length,1);
  f.step(); assert.equal(f.events.length,3);
});

test('claim face lookup follows promotion, exhaustion and replaced field ledgers', () => {
  const { face, state } = fixture();
  const dormant = { ...face, pos: { x: 220, z: 0 } };
  const field = { rocks: [dormant], version: 1 };
  state.world.asteroidField = field;
  state.entityList = [];
  assert.equal(findHeliosClaimFace(state), dormant);

  dormant.liveEntityId = face.id;
  state.entityList.push(face);
  assert.equal(findHeliosClaimFace(state), face);
  const duplicate = { ...face, id: 3 };
  const bucket = new Set([duplicate, face]);
  state.entityIndex = { __spacefaceEntityIndexV1: true, ready: true,
    byActivityObjectSlotId: new Map([[D.slotId, bucket]]), asteroids: [face, duplicate] };
  assert.equal(findHeliosClaimFace(state), duplicate, 'ambiguous slots keep the live roster order');
  bucket.delete(duplicate);
  state.entityIndex.asteroids.pop();
  assert.equal(findHeliosClaimFace(state), face);
  face.alive = false;
  assert.equal(findHeliosClaimFace(state), null);

  const restored = { ...dormant, liveEntityId: null };
  state.world.asteroidField = { rocks: [restored], version: 1 };
  assert.equal(findHeliosClaimFace(state), restored);
  state.world.asteroidField.rocks.length = 0;
  state.world.asteroidField.version++;
  assert.equal(findHeliosClaimFace(state), null);
});
test('unseen distance and optional rail do not burn the finite window',()=>{
  const f=fixture(); f.player.pos.x=1000; f.state.simTime=5000; assert.equal(f.step(),null);
  f.player.pos.x=0; f.state.onboarding.active=true; assert.equal(f.step(),null);
  f.state.onboarding.finished=true; assert.equal(f.step().expiresAtT,5180);
});
test('missing, exhausted, unstaked or wrong slot never mints an opportunity',()=>{
  const f=fixture(); f.owner._ceresCausal.seeds={}; assert.equal(f.step(),null);
  f.owner._ceresCausal.seeds.claim_staked=true; f.face.data.oreHP=0; assert.equal(f.step(),null);
  f.face.data.oreHP=10; f.face.data.activityObjectSlotId='other'; assert.equal(f.step(),null);
  assert.equal(stepHeliosClaimOpening(f.owner,()=>null),null);
});
test('player must physically finish clast: partial cut pays ordinary ore; finish releases eight real bonus units exactly once',()=>{
  const f=fixture(); f.step(); const partial=mine(f,1,5); assert.equal(partial.units,1);
  assert.equal(partial.releases[0].lot,null,'a partial cut carries no rich lot');
  assert.equal(f.step().state,'open'); const finish=mine(f,1,5); assert.equal(finish.units,9);
  assert.equal(finish.releases[0].lot.richBonusU,8); assert.equal(finish.releases[0].lot.sourceOwner,'player');
  assert.equal(f.face.alive,false);
  assert.equal(f.step().claimedByKind,'player'); assert.equal(mine(f).units,0);
  assert.equal(f.events.filter(e=>e.type==='field:richSeamWorked').length,1);
  // The durable resource record says the face is spent: Continue restores no ghost face.
  const body=ensureResourceBodies(f.state.world).byId[f.face.data.resourceBodyId];
  assert.ok(body,'the cut face is written to the resource-body ledger'); assert.equal(body.outcome,'depleted');
});
test('existing named physical cutter can win the same clast without duplicate work-timer ore',()=>{
  const f=fixture(); f.step(); f.put(cutter(f));
  const cut=mine(f,3); assert.equal(cut.units,10); assert.equal(cut.releases[0].lot.sourceOwner,'npc');
  assert.equal(cut.releases[0].minerId,3);
  assert.equal(f.step().claimedByKind,'npc'); assert.equal(mine(f,1).units,0);
});
test('unassigned or unrelated NPC cannot claim Helios bonus',()=>{
  for(const slot of ['helios_seam_fence','ceres_seam_miner']) {
    const f=fixture(); f.step(); f.put(cutter(f,{activityActorSlotId:slot}));
    assert.equal(mine(f,3).units,2); assert.equal(f.step().state,'open');
  }
  const f=fixture(); f.step(); f.put(cutter(f,{minerShiftRockId:9}));
  assert.equal(mine(f,3).units,2,'a seam miner assigned elsewhere does not finish this face for bonus');
  assert.equal(f.step().state,'open');
});
test('miss persists across JSON save and later chain cycles; ordinary ore stays mineable',()=>{
  const f=fixture(); f.step(); f.state.simTime=201; expireRichSeamOpportunities(f.state);
  const saved=JSON.parse(JSON.stringify(f.state.fieldDepletion));
  f.state.fieldDepletion=saved; f.owner._ceresCausal.cycle=99; f.owner._heliosClaimOpeningRead=null;
  assert.equal(f.step().state,'missed'); assert.equal(mine(f).units,2);
  assert.equal(f.events.filter(e=>e.type==='field:richSeamOpened').length,1);
});
test('worked return retains claimant and cannot re-arm; no offscreen clock reset',()=>{
  const f=fixture(); f.step(); mine(f); const expiry=f.step().expiresAtT;
  f.state.fieldDepletion=JSON.parse(JSON.stringify(f.state.fieldDepletion));
  f.state.simTime=9999; f.owner._ceresCausal.cycle=999;
  assert.equal(f.step().state,'worked'); assert.equal(f.step().expiresAtT,expiry);
});
test('Ceres negative control: opening stages nothing; existing player extraction still pays its own rich face',()=>{
  const f=fixture(); f.state.world.currentSectorId='sector_ceres_belt'; assert.equal(f.step(),null);
  f.face.homeSectorId=f.face.data.homeSectorId=f.face.data.sectorId='sector_ceres_belt';
  f.face.data.fieldId='f_ceres_1'; f.face.data.activityObjectSlotId='ceres_seam_ore_clast';
  openRichSeamOpportunity(f.state,{fieldId:f.face.data.fieldId,activityObjectSlotId:f.face.data.activityObjectSlotId,bonusU:12});
  assert.equal(mine(f).units,14);
  assert.equal(richSeamOpportunityReadout(f.state,'f_ceres_1','ceres_seam_ore_clast').claimedByKind,'player');
});
test('ordinary player and unrelated NPC mining without an opportunity retain ordinary yield',()=>{
  for(const minerId of [1,3]) {
    const f=fixture(); f.put({id:3,type:'ship',alive:true,pos:{x:100,z:0},data:{}});
    assert.equal(mine(f,minerId).units,2);
    assert.equal(f.events.filter(e=>e.type==='field:richSeamWorked').length,0);
  }
});
test('Continue rebinds the same visible open face without extending its deadline',()=>{
  const f=fixture(); const first=f.step(); f.owner._heliosClaimOpeningRead=null;
  f.state.simTime=100; f.state.fieldDepletion=JSON.parse(JSON.stringify(f.state.fieldDepletion));
  assert.equal(f.step().expiresAtT,first.expiresAtT);
  assert.equal(f.events.filter(e=>e.type==='field:richSeamOpened').length,2);
});
test('real fieldDepletion save owner retains terminal state and New Game releases old suppression',()=>{
  const f=fixture(); f.step(); mine(f);
  const fd={...fieldDepletion,state:f.state};
  const saved=JSON.parse(JSON.stringify(fd.serialize()));
  fd.newGame(); fd.deserialize(saved);
  assert.equal(f.step().state,'worked');
  fd.newGame(); f.face.alive=true; f.face.data.oreHP=10;
  assert.equal(f.step().state,'open');
  fd.newGame(); assert.equal(f.step().state,'open');
  assert.equal(f.events.filter(e=>e.type==='field:richSeamOpened').length,3);
});
test('early player may lawfully cut ordinary face: no bonus and no phantom first opportunity',()=>{
  const f=fixture(); f.state.onboarding.active=true;
  assert.equal(mine(f).units,2); f.state.onboarding.finished=true;
  assert.equal(f.step(),null); assert.equal(f.events.filter(e=>e.type==='field:richSeamOpened').length,0);
});
test('ordinary traffic update owns staging, not New Game hints or board acceptance',()=>{
  const traffic=fs.readFileSync(new URL('../src/systems/trafficCausalChainOps.js',import.meta.url),'utf8');
  const method=traffic.slice(traffic.indexOf('  _stepCeresCausalChain(dt)'),traffic.indexOf('  /** Test/support seam:'));
  assert.match(method,/stepHeliosClaimOpening\(this/); assert.match(method,/findHeliosClaimFace\(this\.state\)/);
  assert.doesNotMatch(method,/mission:accepted|tutorial:finished|tutorialHints/);
});

test('ordinary world materializer binds exactly one of 42 budgeted rocks; real spawn carries slot into mining',()=>{
  // Authored geography: Sanctioned Claim (720,-260) plus slot offset (-62,24). A nonzero origin
  // proves the local→global callback is used rather than passing at the Helios origin.
  const toGlobal=p=>({x:p.x+10000,z:p.z-4000});
  const pinned=heliosOpeningFaceBinding(D.sectorId,D.fieldId,1,toGlobal);
  assert.equal(pinned.id,D.slotId); assert.equal(pinned.pos.x,10658); assert.equal(pinned.pos.z,-4236);
  assert.equal(heliosOpeningFaceBinding(D.sectorId,D.fieldId,0,toGlobal),null,'index zero keeps its authored geology');
  assert.equal(heliosOpeningFaceBinding('sector_ceres_belt',D.fieldId,1,toGlobal),null);

  // The real field pass over the real Helios sector def. Only the per-rock spawn is recorded,
  // and the composition arranger, authored boulders and ladder rungs are left out.
  const sector=SECTORS.find(s=>s.id===D.sectorId);
  const fdef=sector.fields.find(row=>row.id===D.fieldId);
  assert.equal(fdef.count,42);
  const f=fixture(); const calls=[];
  const materializer=Object.assign(Object.create(world),{state:f.state,helpers:{},
    _arrangerForSector:()=>null,_spawnAuthoredBoulder:()=>null,_ensureRockLadderBedrock(){},
    _spawnAsteroid(...args){calls.push(args);return null;}});
  materializer._spawnFields(sector,{fields:[]},{},()=>0.5);
  assert.equal(calls.filter(a=>a[0].id===D.fieldId).length,42,'binding spends no extra rock');
  const bound=calls.filter(a=>a[6]);
  assert.equal(bound.length,1,'exactly one rock in the whole sector is the claim face');
  const [args]=bound;
  assert.equal(args[0].id,D.fieldId); assert.equal(args[8],1); assert.equal(args[6].id,D.slotId);
  assert.equal(args[7],null);
  const expected=materializer._toGlobal({x:658,z:-236},D.sectorId);
  assert.equal(args[6].pos.x,expected.x); assert.equal(args[6].pos.z,expected.z);

  // The same call through the real spawner: every original draw is consumed, the face stays live.
  let draws=0; const rng=()=>{draws++;return .5;};
  const spawner=Object.assign(Object.create(world),{state:f.state,
    helpers:{spawnEntity:s=>({...s,id:2,alive:true})}});
  const spawnArgs=args.slice(); spawnArgs[4]=rng;
  const face=spawner._spawnAsteroid(...spawnArgs);
  assert.equal(draws,5); assert.equal(face.type,'asteroid');
  assert.equal(face.data.activityObjectSlotId,D.slotId); assert.equal(face.data.fieldId,D.fieldId);
  assert.equal(face.homeSectorId,D.sectorId); assert.ok(face.data.oreHP>0);
  assert.equal(face.pos.x,expected.x); assert.equal(face.pos.z,expected.z);
  assert.ok(face.data.seams.length>0);

  f.state.entities.set(2,face); f.state.entityList[1]=face; f.face=face;
  f.player.pos={x:face.pos.x-60,z:face.pos.z};
  assert.equal(f.step().state,'open');
  const cut=mine(f,1,1e6);
  assert.equal(cut.units,face.data.yieldU+D.bonusU,'the full seam cut plus the eight-unit face');
  assert.equal(cut.releases[0].lot.richBonusU,D.bonusU);
  assert.equal(richSeamOpportunityReadout(f.state,D.fieldId,D.slotId).claimedByKind,'player');
});

test('production NPC picker/current target/beam reselect other real work before witness, admit face after arming',()=>{
  const f=fixture(); f.player.pos.x=1000;
  const other=f.put(fieldRock(4,{x:250,z:0},'3',400,12));
  const {npc,entry,jobs,cuts,releases}=minerCrew(f,{phase:NPC_JOB_PHASE.APPROACH,routeIndex:0,pos:{x:150,z:0}});
  assert.equal(jobs._pickHeliosStarterRock(npc.pos).id,4);
  assert.equal(jobs._starterRockForMinerJob(entry),null);
  jobs._holdHeliosStarterMinerBeam(entry,npc,1); assert.equal(npc.data.minerShiftActive,false); assert.equal(cuts.length,0);

  // Home-side turn: the same job is pointed at another real rock, with a durable identity.
  jobs._ensureHeliosStarterMiner(); assert.equal(jobs._heliosStarterRockId,4);
  assert.equal(entry.job.route[1].id,'field:4'); assert.equal(npc.data.minerShiftRockId,4);
  assert.match(entry.job.payload.heliosWorkFace.identityKey,/^sector_helios_prime:f_helios_starter:3:/);
  assert.equal(npc.pos.x,150);

  // Arrived: the beam goes through the real mining owner on the real rock.
  entry.job.phase=NPC_JOB_PHASE.WORK; entry.job.routeIndex=1;
  jobs._holdHeliosStarterMinerBeam(entry,npc,1); assert.deepEqual(cuts,[4]);
  assert.ok(other.data.oreHP<400); assert.equal(npc.data.minerShiftActive,true);

  // The unwitnessed face is never cut even when the shift names it.
  jobs._heliosStarterRockId=2; entry.heliosShiftStopped=false;
  jobs._holdHeliosStarterMinerBeam(entry,npc,1);
  assert.equal(npc.data.minerShiftActive,false); assert.equal(entry.heliosShiftStopped,true); assert.deepEqual(cuts,[4]);
  assert.equal(f.face.data.oreHP,10);
  other.alive=false; assert.equal(jobs._pickHeliosStarterRock(npc.pos),null); other.alive=true;
  jobs._heliosStarterRockId=4;

  // The pilot arrives and the survey opens the face.
  f.player.pos.x=0; assert.equal(f.step().state,'open');
  assert.equal(jobs._pickHeliosStarterRock(npc.pos).id,2);
  // Mid-shift, the bound rock is kept; at the next home turn after it is spent, the face is taken.
  entry.job.phase=NPC_JOB_PHASE.APPROACH; entry.job.routeIndex=0;
  jobs._ensureHeliosStarterMiner(); assert.equal(entry.job.route[1].id,'field:4');
  other.data.oreHP=0;
  jobs._ensureHeliosStarterMiner(); assert.equal(jobs._heliosStarterRockId,2);
  assert.equal(entry.job.route[1].id,'field:2'); assert.equal(npc.data.minerShiftRockId,2);
  assert.match(entry.job.payload.heliosWorkFace.identityKey,/^sector_helios_prime:f_helios_starter:helios_seam_ore_face:/);

  entry.job.phase=NPC_JOB_PHASE.WORK; entry.job.routeIndex=1;
  jobs._holdHeliosStarterMinerBeam(entry,npc,1); assert.deepEqual(cuts,[4,2]);
  assert.equal(f.face.alive,false);
  const faceReleases=releases.filter(r=>r.lot&&r.lot.richOpportunityId===D.opportunityId);
  assert.equal(faceReleases.reduce((s,r)=>s+r.units,0),10); assert.equal(faceReleases[0].lot.sourceOwner,'npc');
  assert.equal(f.step().claimedByKind,'npc');
  f.state.world.currentSectorId='sector_ceres_belt';assert.equal(heliosClaimAwaitingWitness(f.state,f.face),false);
});

test('unopened claim with no other mineable rock leaves existing NPC honestly idle, never a phantom cut',()=>{
  const f=fixture(); assert.equal(heliosClaimAwaitingWitness(f.state,f.face),true);
  // A seam miner already standing at the unwitnessed face mid-shift.
  f.player.pos.x=1000;
  const {npc,entry,jobs,cuts}=minerCrew(f,{phase:NPC_JOB_PHASE.WORK,routeIndex:1,pos:{x:150,z:0}});
  jobs._holdHeliosStarterMinerBeam(entry,npc,1);
  assert.deepEqual(cuts,[]); assert.equal(npc.data.minerShiftActive,false); assert.equal(f.face.data.oreHP,10);
  // It flies its ordinary home leg; it neither stands at the mark nor chases another body.
  jobs._ensureHeliosStarterMiner();
  assert.equal(entry.job.phase,NPC_JOB_PHASE.RETURN); assert.equal(entry.job.payload.heliosUnworkedReturn.version,1);
  assert.equal(entry.job.route[1].id,'field:2'); assert.equal(npc.pos.x,150); assert.deepEqual(cuts,[]);
  assert.equal(f.events.filter(e=>e.type==='field:richSeamWorked').length,0);

  f.player.pos.x=0; f.step(); assert.equal(heliosClaimAwaitingWitness(f.state,f.face),false);
  f.state.simTime=201;expireRichSeamOpportunities(f.state);
  assert.equal(heliosClaimAwaitingWitness(f.state,f.face),false);
});

test('actual default Helios chain advances hunt→stake at20s, not an injected seed',()=>{
  const f=fixture();delete f.owner._ceresCausal;
  f.state.entityList = [f.face];
  // The real traffic chain owner and the real Helios chain table; only receipts, cues,
  // job hints and actor-roster reads are owner-supplied.
  Object.assign(Object.setPrototypeOf(f.owner, traffic), {
    _emitCeresCausalReceipt(){},_stampCeresCausalCue(){},_applyCeresCausalJobHints(){},
    _ceresCausalRequiredActorsLive:()=>true,_ceresCausalRequiredActorsTerminallyGone:()=>false,_ceresCausalActorBySlot:()=>null,
  });
  f.state.simTime=0;f.owner._stepCeresCausalChain(.2);
  assert.equal(f.owner._ceresCausal.sectorId,D.sectorId);
  assert.equal(f.owner._ceresCausal.active[0].phase,'hunt');assert.equal(f.state.fieldDepletion.opportunitiesOpen,0);
  assert.equal(f.events.filter(e=>e.type==='field:richSeamVisible').length,0);
  assert.ok(f.events.some(e=>e.type==='news:publish'&&/first survey pending/.test(e.payload.text)));
  f.state.simTime=19.9;f.owner._stepCeresCausalChain(.2);assert.equal(f.state.fieldDepletion.opportunitiesOpen,0);
  f.state.simTime=20;f.owner._stepCeresCausalChain(.1);
  assert.equal(f.owner._ceresCausal.seeds.claim_staked,true);
  assert.equal(f.owner._ceresCausal.active[0].phase,'stake');
  assert.equal(richSeamOpportunityReadout(f.state,D.fieldId,D.slotId).openedAtT,20);
  assert.equal(f.events.filter(e=>e.type==='field:richSeamVisible').length,1);
});

test('visible mark is six-second bounded and never repeats news or crosses invalid body/range/deadline',()=>{
  const f=fixture();f.step();
  for(let i=1;i<60;i++){f.state.simTime=20+i*.1;f.step();}
  assert.equal(f.events.filter(e=>e.type==='field:richSeamVisible').length,1);
  f.state.simTime=26;f.step();
  const marks=f.events.filter(e=>e.type==='field:richSeamVisible');
  assert.equal(marks.length,2);assert.equal(marks[0].payload.announce,true);assert.equal(marks[1].payload.announce,false);
  assert.equal(f.events.filter(e=>e.type==='news:publish').length,1);
  f.player.pos.x=1000;f.state.simTime=32;f.step();assert.equal(f.events.filter(e=>e.type==='field:richSeamVisible').length,2);
  f.player.pos.x=0;f.face.alive=false;f.state.simTime=38;f.step();assert.equal(f.events.filter(e=>e.type==='field:richSeamVisible').length,2);
  f.face.alive=true;f.state.simTime=201;f.step();assert.equal(f.events.filter(e=>e.type==='field:richSeamVisible').length,2);
});

test('actual subscribe→admission→ActionVfx builds attached capture geometry, including reduced modes',async(t)=>{
  const {presentationOrchestrator}=await import(process.env.HELIOS_ORCHESTRATOR_MODULE
    || new URL('../src/systems/presentationOrchestrator.js',import.meta.url).href);
  const renderRoot=process.env.HELIOS_RENDER_ROOT || new URL('../src/render/',import.meta.url).href;
  const {ActionVfx,ACTION_VFX_EVENTS}=await import(new URL('actionVfx.js',renderRoot).href);
  const THREE=await import('three');
  assert.ok(ACTION_VFX_EVENTS.includes('presentation:cue'));
  for(const reduced of [false,true]) {
    const f=fixture();f.state.mode='flight';f.state.settings={video:{motionReduce:reduced,flashReduce:reduced}};
    const listeners=new Map();const bus={on(name,fn){const list=listeners.get(name)||[];list.push(fn);listeners.set(name,list);return()=>{};},
      emit(name,p){for(const fn of listeners.get(name)||[])fn(p);}};
    f.owner.bus=bus;const cues=[];const vfx=new ActionVfx(new THREE.Scene());
    bus.on('presentation:cue',p=>{cues.push(p);vfx.emit('presentation:cue',p,f.state);});
    const orchestrator={...presentationOrchestrator};orchestrator.init({state:f.state,bus});
    assert.equal((listeners.get('field:richSeamVisible')||[]).length,1);
    const facts=[];bus.on('field:richSeamVisible',p=>facts.push(p));f.step();
    assert.equal(cues.length,1);assert.equal(cues[0].id,'mining.survey.tracked');
    assert.equal(cues[0].sourceEvent,'field:richSeamVisible');assert.equal(cues[0].targetId,2);
    assert.match(cues[0].accessibilityText,/Finish this rock/);
    f.state.simTime+=.1;vfx.update(f.state);
    const read=vfx.inspect();assert.ok(read.surfaces>0);assert.equal(read.instances[0].primitive,'capture');
    assert.equal(read.instances[0].id,2);assert.equal(read.instances[0].x,f.face.pos.x);
    if(reduced)assert.equal(read.particles,0);
    t.diagnostic(JSON.stringify({mode:reduced?'reduced-motion-and-flash':'standard',surfaces:read.surfaces,particles:read.particles,primitive:read.instances[0].primitive,targetId:read.instances[0].id}));
    f.state.simTime=26;f.state.tick=1560;f.step();assert.equal(cues.length,2);
    assert.ok(cues[1].playerRelevance<.8,'world pulse must not repeat player caption/UI lanes');
    const stale=facts[1];
    f.state.world.currentSectorId='sector_ceres_belt';bus.emit('field:richSeamVisible',stale);assert.equal(cues.length,2);
    f.state.world.currentSectorId=D.sectorId;f.state.fieldDepletion.opportunities=structuredClone(f.state.fieldDepletion.opportunities);
    bus.emit('field:richSeamVisible',stale);assert.equal(cues.length,2,'restore epoch rejects old deferred fact');
    f.face.alive=false;bus.emit('field:richSeamVisible',{...stale,visualEpoch:heliosClaimVisualEpoch(f.state)});assert.equal(cues.length,2);
    f.face.alive=true;f.state.simTime=201;bus.emit('field:richSeamVisible',{...stale,atS:201,visualEpoch:heliosClaimVisualEpoch(f.state)});assert.equal(cues.length,2);
    vfx.dispose();
  }
});
