// From the repo root: node --max-old-space-size=240 docs/visual-assets/finish/strike.mjs swarm free
// Arguments: flight | swarm, then free | held | slam | npc. Observe the split, do not require one.
// Focused-explicit observer. Register real owners in the production manifest's order.
// No game start, physics backend, gun firing, latch action, sector simulation or rendering.
import assert from 'node:assert/strict';
import { createSimulation } from '../../../src/core/sim.js';
import { recordImpulseProvenance } from '../../../src/combat/impulseKernel.js';
import { createRunState, liveSurvivalRun } from '../../../src/core/runState.js';
import { PRODUCTION_INIT_ORDER, SYSTEM_DECLARATIONS } from '../../../src/sim/schedule.js';
import { WEAPON_BY_ID } from '../../../src/data/weapons.js';
import { SHIP_BY_ID } from '../../../src/data/ships.js';
import { collisionConsequences } from '../../../src/systems/collisionConsequences.js';
import { combat } from '../../../src/systems/combat.js';
import { aftermathWrecks } from '../../../src/systems/aftermathWrecks.js';
import { dyingHull } from '../../../src/systems/dyingHull.js';
import { noteSwarmPilotAction, swarmPilotHasActed } from '../../../src/systems/swarmSafety.js';
import { tetherGameplay } from '../../../src/systems/tetherGameplay.js';
import { mining } from '../../../src/systems/mining.js';
import { heldBreakupBody, isOverkillFractureCandidate, peekPendingSlam } from '../../../src/systems/hullFracture.js';
import { SURVIVAL_COHORT_TAG } from '../../../src/systems/waveMaterialization.js';

const [door, variant] = process.argv.slice(2);
assert.ok(['flight','swarm'].includes(door));
assert.ok(['free','held','slam','npc'].includes(variant));
const owners = [mining, aftermathWrecks, combat, collisionConsequences, tetherGameplay, dyingHull];
const systems = PRODUCTION_INIT_ORDER.map(id => owners.find(s => s.name === id)).filter(Boolean);
assert.equal(systems.length, owners.length);
for (const s of systems) {
  const d = SYSTEM_DECLARATIONS.find(d => d.id === s.name);
  assert.ok(!d.door || d.door === door);
}
const seed = 15400;
const sim = createSimulation({ seed, systems, updateOrder: [] });
const { state, helpers, bus, registry } = sim;
const log = { door, variant, seed, class: sim.evidenceClassification.class,
  registration: registry.systems.map(s=>s.name), trace: [] };
const trace = msg => log.trace.push(msg);
try {
  state.tick = 120;
  state.simTime = 2;
  state.mode = 'flight';
  if (door === 'flight') state.world.currentSectorId = 'sector_helios_prime';
  else {
    state.run = createRunState({ kind:'survival', ruleset:'swarm', seed });
    Object.assign(state.run, { phase:'active', wave:3, arenaId:'helios_core' });
    state.input.fire = true;
    noteSwarmPilotAction(state);
    assert.ok(swarmPilotHasActed(state));
    assert.equal(liveSurvivalRun(state),state.run);
  }
  const ship = (team, x, mass, hull, defId, hullMax=100, radius=14) => sim.spawn({type:'ship', team,
    pos:{x,z:0},vel:{x:0,z:0},rot:0,angVel:0,radius,mass,hull,hullMax,
    shield:0,shieldMax:0,armorHp:0,armorMax:0,collides:true,flags:{},
    physicsBody:{schemaVersion:1,radius,mass,inertiaY:40,dynamic:true,ccd:true,material:'ship',revision:0},
    data:{defId,shipClass:team===1?'mining':'fighter',combatProfileId:'combat_profile_standard_ship',
      ...(door==='swarm' && team===1 ? {runCohort:SURVIVAL_COHORT_TAG,runWave:3} : {})}});
  const player = ship(0,-160,18,100,'ship_kestrel');
  state.playerId = player.id;
  const def=SHIP_BY_ID.get('ship_pelican');
  const victim = ship(1,0,def.mass,20,def.id,def.hull,def.collisionRadius);
  log.victim={id:def.id,mass:victim.mass,radius:victim.radius,hull:victim.hull,max:victim.hullMax};
  const actor = variant==='npc' ? ship(2,-80,18,100,'ship_wasp') : player;
  if (variant==='held') state.player.tether = { active:true,sourceId:player.id,targetId:victim.id,latchedTick:1 };
  log.held = heldBreakupBody(state,victim.id);
  assert.equal(log.held,variant==='held');
  const aft = registry.get('aftermathWrecks');
  const probe = (owner, method, after) => {
    const real = owner[method];
    assert.equal(typeof real,'function');
    owner[method] = function(...args) {
      trace(method);
      const result = real.apply(this,args);
      after?.(result,args);
      return result;
    };
  };
  probe(registry.get('collisionConsequences'),'_onCombatDamage');
  probe(aft,'_recordKill', m => { log.marker = m?.markerId; log.field = m?.sectorId; });
  probe(aft,'_spawnArenaKillWreck', () => trace({pending:aft._pendingKillWrecks?.size||0,
    freshSlam:!!peekPendingSlam(state,victim.id,state.tick)}));
  probe(registry.get('mining'),'_onShipDestroyed');
  probe(aft,'immediateWreckPlan',p => { log.plan = {marker:p?.markerId,deferred:p?.deferred===true,existing:p?.entityId??null}; });
  probe(aft,'_materializeArenaKillWreck');
  probe(aft,'bindImmediateWreck');
  bus.on('combat:damage',p=>{
    if (p.targetId !== victim.id) return;
    const blow={originKind:p.origin?.kind,rawBlow:p.rawTotal,hullBefore:p.before?.hull,hullMax:p.before?.hullMax};
    log.damage={...blow,eligible:isOverkillFractureCandidate(blow),after:p.after?.hull};
    trace('combat:damage');
  });
  bus.on('entity:killed',p=>{if(p.id===victim.id){log.killer=p.killerId; trace('entity:killed');}});
  bus.on('hull:fractured',p=>{trace('hull:fractured');log.fracture={seam:p.seamId,overkill:!!p.overkill,ids:[...p.pieceIds]};});
  if (variant==='slam') {
    const ball=sim.spawn({type:'payload',pos:{x:-26,z:0},vel:{x:75,z:0},radius:10,mass:400,hull:200,hullMax:200,
      collides:true,data:{payloadType:'wrecking_ball',label:'Wrecking Ball'}});
    recordImpulseProvenance(ball,{actorId:player.id,tag:'massline_throw',appliedTick:state.tick,magnitude:75});
    bus.emit('physics:impact',{consequenceKernelVersion:1,tick:state.tick,aId:ball.id,bId:victim.id,
      causalActorId:player.id,impulse:5000,dp:5000,preSolveClosingSpeed:75,pos:{x:-victim.radius,z:0},normal:{x:1,z:0}});
  } else {
    const gun=WEAPON_BY_ID.get('wpn_railgun_m');
    bus.emit('projectile:hit',{ownerId:actor.id,targetId:victim.id,targetGeneration:victim.occupantGeneration,
      weaponId:gun.id,pos:{x:-victim.radius,z:0},damageType:gun.damageType,
      damagePacket:{channels:{[gun.damageType]:gun.dmg},source:{kind:'weapon',weaponId:gun.id}}});
  }
  const snap = () => ({jobs:helpers.pendingEntitySpawnJobs(),wrecks:state.entityList.filter(e=>e?.alive!==false&&e?.type==='wreck')
    .map(e=>({id:e.id,mass:e.mass,marker:e.data.markerId,piece:e.data.fracturePiece,of:e.data.fractureOf,shard:e.data.arenaShardOf}))});
  log.before=snap();
  trace('lifetimeSweep');
  registry.get('core').lifetimeSweep(1/60,state);
  bus.flush();
  log.after=snap();
  assert.equal(log.killer,actor.id);
  assert.equal(log.damage.after,0);
  assert.equal(log.damage.eligible,variant!=='slam');
  assert.ok(log.marker && log.plan.marker===log.marker);
  assert.equal(log.after.wrecks.filter(w=>w.marker===log.marker).length,1);
} finally {
  log.peakMiB=Math.round(process.resourceUsage().maxRSS/1024);
  console.log(JSON.stringify(log));
  sim.dispose();
}
