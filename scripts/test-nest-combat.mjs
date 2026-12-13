// Actual combat kernel +705 runtime composition. Spawn/input ports do not claim a
// native solver, full flight, firing cadence, heat, aim, or renderer acceptance.
import { createImpactHit } from '../src/combat/damage.js';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { physics } from '../src/core/physics.js';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { combat as combatProto, makeEnemySpawnSpec } from '../src/systems/combat.js';
import { WEAPONS } from '../src/data/weapons.js';
import { runtime, applyNestBroodSpawnSpec, default as definition } from '../src/data/encounters/705-the-nest.js';
import { recordNestOutcome } from '../src/systems/nestVisit.js';
import { initCampaignSidecar, recordBeatStep, getBeatStepStatus } from '../src/story/campaign47a/campaignTransitions.js';
import { pathToFileURL } from 'node:url';

function contact(h, wasp, impulse = 100) {
  const plug = h.state.entities.get(h.live.data.nest.doorIds[0]);
  wasp.pos = { x: plug.pos.x, z: plug.pos.z - 16 };
  return h.sim.registry.get('physics')._emitOneSg02Impact(h.state, {
    aId: plug.id, bId: wasp.id, aGeneration: plug.occupantGeneration, bGeneration: wasp.occupantGeneration,
    impulse, pos: { ...plug.pos }, normal: { x: 0, z: -1 },
  });
}

export function harness({authored=false}={}) {
  const sim = createSimulation({ seed: 705, systems: [physics, combatProto, tetherGameplay] });
  const { state, bus, helpers, spawn } = sim;
  const combat = sim.registry.get('combat');
  state.mode = 'flight';
  state.simTime = 10;
  const player = spawn({ type: 'ship', isPlayer: true, team: 0, hull: 100, hullMax: 100,
    pos: { x: 650, z: 0 }, vel: { x: 0, z: 0 }, radius: 10, mass: 55, data: {}, flags: {} });
  state.playerId = player.id;
  state.story.beatIndex=2; initCampaignSidecar(state,10);
  // Preexisting checkpoint only: the positive Nest outcome still comes from its runtime.
  state.story.campaign47a.stepProgress['2']={completed:['cinder_board','compost'],updatedAtS:9};
  const events = [];
  bus.on('encounter:resolved',p=>recordBeatStep(state,'encounter:resolved',p,state.simTime));
  bus.on('entity:killed', p=>events.push(p));
  const live={id:authored?'campaign47a:charon:nest:v1':'nest-combat-proof',shapeId:'the_nest',squadId:'nest-combat-proof',sectorId:'sector_charon_expanse',
    phase:'pending',anchor:{x:0,z:0},plan:{zoneCenter:{x:0,z:0},ships:[]},data:{authoredNestVisit:authored},ids:[],roles:{},shape:definition};
  const d={state,bus,helpers,now:()=>state.simTime,player:()=>player,say:()=>{},emit:(n,p)=>bus.emit(n,p),
    spawnShips(lv,specs){return specs.map(sh=>{const spec=makeEnemySpawnSpec(sh.archetype,sh.level,sh.pos,{factionId:sh.factionId,startedTick:state.tick});
      applyNestBroodSpawnSpec(spec,lv,sh.nestActorSlot);const e=spawn(spec);lv.ids.push(e.id);lv.roles[e.id]=sh.role;return e.id;});},
    spawnProp(lv,o){return spawn({type:'beacon',pos:{...o.pos},vel:{x:0,z:0},radius:o.radius,mass:o.mass,hull:1,hullMax:1,data:{storyPropKind:o.storyPropKind,tetherable:true,encounterId:lv.id}});},
    resolve(lv,outcome){assert.equal(recordNestOutcome(d,lv,outcome),true,'actual owner accepts only runtime terminal proof');lv.phase='done';lv.outcome=outcome;bus.emit('encounter:resolved',{shape:'the_nest',encounterId:lv.id,outcome,sectorId:lv.sectorId});},abort(lv,why){lv.phase='done';lv.outcome='aborted:'+why;}};
  state.encounterDirector={live:{[live.id]:live}};
  bus.on('entity:killed',p=>runtime.event(d,live,state,'squadKill',p));
  bus.on('physics:impact',p=>runtime.event(d,live,state,'physicsImpact',p));
  runtime.fire(d,live,state); assert.equal(live.phase,'conflict');
  return {sim,state,player,d,live,combat,bus,events,carrier:state.entities.get(live.data.nest.carrierId)};
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
let passed=0;
function test(name,fn){fn();passed++;console.log('PASS '+name);}
test('starter pulse produces damage and a real combat death on the actual Nest archetype',()=>{
  const h=harness(), pulse=WEAPONS.find(w=>w.id==='wpn_pulse_laser_s');
  const before={hull:h.carrier.hull,armor:h.carrier.armor,shield:h.carrier.shield}; let shots=0;
  while(h.carrier.alive!==false&&shots<500){const result=h.combat.onHit(createImpactHit({targetId:h.carrier.id,ownerId:h.player.id,damage:pulse.dmg,damageType:pulse.damageType,weaponId:pulse.id,pos:{...h.carrier.pos}}));assert.equal(result.ok,true);shots++;}
  assert.equal(h.carrier.alive,false); assert(h.carrier.hull<before.hull); assert.equal(h.events.filter(e=>e.id===h.carrier.id).length,1);
  runtime.tick(h.d,h.live,h.state,h.state.simTime); assert.equal(h.live.outcome,'carrier_down');
  assert.deepEqual(getBeatStepStatus(h.state,2).completed,['cinder_board','compost','nest'],'real runtime receipt completes the guarded story step');
  console.log(JSON.stringify({before,shots,hullAfter:h.carrier.hull}));
});
test('actual impact producer at exposed plug routes damage death once; later tick cannot reuse Wasp',()=>{
  const h=harness(); h.state.simTime=h.live.data.nest.nextLaunchS+.1;runtime.tick(h.d,h.live,h.state,h.state.simTime);
  const wasp=h.state.entities.get(h.live.data.nest.waspIds[0]);assert(wasp);
  runtime.event(h.d,h.live,h.state,'tetherAttached',{actorId:h.player.id,targetId:wasp.id});contact(h,wasp);
  assert.equal(h.live.data.nest.returnHits,0,'contact queues only; no reentrant kill');
  runtime.tick(h.d,h.live,h.state,h.state.simTime);assert.equal(wasp.alive,false);assert.equal(h.live.data.nest.returnHits,1);assert.equal(h.events.filter(e=>e.id===wasp.id).length,1);
  runtime.tick(h.d,h.live,h.state,h.state.simTime);assert.equal(h.live.data.nest.returnHits,1);
});
test('actual invulnerability rejection cannot mint a return or consume the Wasp',()=>{
  const h=harness(); h.state.simTime=h.live.data.nest.nextLaunchS+.1;runtime.tick(h.d,h.live,h.state,h.state.simTime);
  const wasp=h.state.entities.get(h.live.data.nest.waspIds[0]);
  runtime.event(h.d,h.live,h.state,'tetherAttached',{actorId:h.player.id,targetId:wasp.id});
  contact(h,wasp); wasp.flags ||= {}; wasp.flags.invuln=true;
  runtime.tick(h.d,h.live,h.state,h.state.simTime);
  assert.notEqual(wasp.alive,false); assert.equal(h.live.data.nest.returnHits,0);
  assert.equal(h.events.filter(e=>e.id===wasp.id).length,0);
});
test('stationary marked Wasp beside an open plug has no return without physical contact',()=>{
  const h=harness();h.state.simTime=h.live.data.nest.nextLaunchS+.1;runtime.tick(h.d,h.live,h.state,h.state.simTime);
  const wasp=h.state.entities.get(h.live.data.nest.waspIds[0]),plug=h.state.entities.get(h.live.data.nest.doorIds[0]);
  runtime.event(h.d,h.live,h.state,'tetherAttached',{actorId:h.player.id,targetId:wasp.id});
  wasp.pos={...plug.pos};runtime.tick(h.d,h.live,h.state,h.state.simTime);
  assert.notEqual(wasp.alive,false);assert.equal(h.live.data.nest.returnHits,0);
  assert.equal(contact(h,wasp,0),false);runtime.tick(h.d,h.live,h.state,h.state.simTime);assert.equal(h.live.data.nest.returnHits,0);
});
test('real living departure writes the accepted escape receipt and opens Registry Writ',()=>{
  const h=harness();h.player.pos={x:3100,z:0};runtime.tick(h.d,h.live,h.state,h.state.simTime);
  assert.equal(h.live.outcome,'carrier_escapes');assert.deepEqual(getBeatStepStatus(h.state,2).completed,['cinder_board','compost','nest']);
});
if (process.argv.includes('--native-proof')) {
  const { ordinaryNestLatch } = await import('./test-nest-line-admission.mjs');
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false });
  try {
  for (const mode of ['nearest','preview']) test(`ordinary ${mode} compact Wasp latch drives native collision and actual return death`,()=>{
    const h=harness({authored:true});h.state.simTime=h.live.data.nest.nextLaunchS+.1;runtime.tick(h.d,h.live,h.state,h.state.simTime);
    const wasp=h.state.entities.get(h.live.data.nest.waspIds[0]),plug=h.state.entities.get(h.live.data.nest.doorIds[0]);
    assert.equal(wasp.mass,16);assert.equal(wasp.radius,9);wasp.pos={x:h.player.pos.x+80,z:h.player.pos.z};
    const {events,host,kernel}=ordinaryNestLatch(h,wasp,mode);assert.equal(events.filter(e=>e.attachmentId).length,1);assert.equal(wasp.data.thrownBy,'player');
    assert.equal(kernel.attachments.cut(host._active.attachmentId,h.player.id,'player_release').ok,true);
    const system = h.sim.registry.get('physics');
    system._sg02 = owner;
    wasp.pos = { x: plug.pos.x, z: plug.pos.z - 90 };
    wasp.vel = { x: 0, z: 100 };
    plug.vel = { x: 0, z: 0 };
    owner.syncFromEntities([wasp, plug]);
    assert.match(owner.records.get(wasp.id)?.proxyId, /^skin:/, 'the production Wasp uses its measured hull');
    let observed = false;
    h.bus.on('physics:impact', p => {
      if ([p.aId, p.bId].includes(wasp.id) && [p.aId, p.bId].includes(plug.id)) {
        observed = Number.isFinite(p.pos.x) && Number.isFinite(p.pos.z) && p.impulse > 0;
      }
    });
    for (let step = 0; step < 100 && !observed; step++) {
      h.state.tick++;
      owner.step(1 / 60);
      system._emitSg02ContactImpacts(h.state);
    }
    assert.ok(observed, 'the moving Wasp strikes the exposed plug in the native solver');
    assert.equal(h.live.data.nest.returnHits, 0, 'the callback only queues the hit');
    runtime.tick(h.d,h.live,h.state,h.state.simTime);
    assert.equal(wasp.alive, false);
    assert.equal(h.live.data.nest.returnHits, 1);
    assert.equal(h.events.filter(e => e.id === wasp.id).length, 1);
    runtime.tick(h.d,h.live,h.state,h.state.simTime);
    assert.equal(h.live.data.nest.returnHits, 1);
    owner.syncFromEntities([]);
    h.sim.dispose();
  });
  } finally { owner.dispose(); }
}
console.log(`nest-combat: ${passed} actual-owner groups passed; input/spawn ports, not native flight.`);
}
