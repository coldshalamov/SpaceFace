import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { consumePhysicsCommand } from '../src/core/physicsAuthority.js';
import { tumbleStates } from '../src/systems/tumbleStates.js';
import { input } from '../src/systems/input.js';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../src/core/inputCapture.js';
import { physics } from '../src/core/physics.js';
import { PRODUCTION_INIT_ORDER, PRODUCTION_UPDATE_ORDER } from '../src/sim/schedule.js';
import { chainKills } from '../src/combat/chainKills.js';
import { combat } from '../src/systems/combat.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { aftermathWrecks } from '../src/systems/aftermathWrecks.js';
import { mining } from '../src/systems/mining.js';
import { dyingHull } from '../src/systems/dyingHull.js';
import { actions } from '../src/systems/actions.js';
import { fields, fieldBodyProfile } from '../src/systems/fields.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { masslineImpacts } from '../src/systems/masslineImpacts.js';
import { masslineImpactDamage } from '../src/systems/masslineImpactDamage.js';
import { masslineThrow } from '../src/systems/masslineThrow.js';
import { spawnCollisionTearOff, reserveFracture } from '../src/systems/hullFracture.js';
import { WEAPON_BY_ID } from '../src/data/weapons.js';
import { HULL_FRACTURE_SEAMS } from '../src/data/hullFractureSeams.js';
import { wreckPackagedFile } from '../src/render/visualFactory.js';
import { showFieldContacts } from '../src/render/vfx/kit/powerVisualShared.js';

function setup(t, native = false) {
  const owners = [collisionConsequences, combat, aftermathWrecks, mining, dyingHull, tetherGameplay,
    fields, ...(native ? [input, actions, tumbleStates, physics, masslineImpacts, masslineThrow, masslineImpactDamage, chainKills] : [])];
  const ordered = ids => ids.map(id => owners.find(s => s.name === id)).filter(Boolean);
  const sim = createSimulation({ seed: 15400, systems: ordered(PRODUCTION_INIT_ORDER),
    updateOrder: native ? ordered(PRODUCTION_UPDATE_ORDER) : [] });
  t.after(() => { sim.registry.get('physics')?._disableSg02DynamicAuthority(); sim.dispose(); });
  const { state, bus } = sim;
  state.tick = 120;
  state.simTime = 2;
  state.mode = 'flight';
  state.world.currentSectorId = 'sector_helios_prime';
  state.input.actions = {};
  const ship = (team, x, mass, hull, defId) => sim.spawn({ type:'ship', team, pos:{x,z:0},
    vel:{x:0,z:0}, rot:0, angVel:0, radius:16, mass, hull, hullMax:180, shield:0, armorHp:0,
    collides:true, flags:{}, physicsBody:{schemaVersion:1,radius:16,mass,inertiaY:4096,
      dynamic:true,ccd:true,material:'ship',revision:0},
    data:{defId, shipClass:'fighter', combatProfileId:'combat_profile_standard_ship'} });
  const pilot = ship(0,-120,28,180,'ship_kestrel');
  state.playerId = pilot.id;
  const victim = ship(1,0,32,20,'ship_pelican');
  const gun = WEAPON_BY_ID.get('wpn_railgun_m');
  const events = [];
  for (const name of ['entity:killed','hull:fractured','wreck:settled','dyingHull:ruptured','tether:latched',
    'tether:cut','massline:throw','combat:chainKill','physics:impact','fields:contacts']) {
    bus.on(name,p => events.push({name, tick:state.tick, ...p}));
  }
  const hit = (z = 16, amount = gun.dmg) => bus.emit('projectile:hit', {
    ownerId:pilot.id, targetId:victim.id, targetGeneration:victim.occupantGeneration,
    weaponId:gun.id, pos:{x:victim.pos.x,z}, damageType:gun.damageType,
    damagePacket:{channels:{[gun.damageType]:amount},source:{kind:'weapon',weaponId:gun.id}},
  });
  const wrecks = () => state.entityList.filter(e => e?.alive && e.type === 'wreck');
  const sweep = () => { sim.registry.get('core').lifetimeSweep(1/60,state); bus.flush(); };
  return { sim,state,pilot,victim,ship,hit,sweep,wrecks,events };
}

for (const z of [-16,16]) test('deferred overkill follows the struck flank at z=' + z + ' after slot reuse', t => {
  const {sim,state,victim,hit,sweep,wrecks,events} = setup(t);
  victim.vel.x = 80;
  victim.angVel = 0.45;
  const generation = victim.occupantGeneration, id = victim.id;
  const aft = sim.registry.get('aftermathWrecks');
  const ledger = sim.helpers.spawnLedger;
  const capacity = ledger.unitsLeft();
  ledger.charge(capacity - 1);
  hit(z);
  sweep();
  assert.equal(wrecks().length,0);
  assert.equal(sim.helpers.pendingEntitySpawnJobs(),1);
  const queued = JSON.parse(JSON.stringify(aft.serialize())).pendingKillWreckFacts[0];
  assert.equal(queued.fracture.note.victimGeneration,generation);
  const next = sim.spawn({type:'ship',pos:{x:300,z:4},data:{defId:'ship_wasp'}});
  assert.equal(next.id,id);
  assert.notEqual(next.occupantGeneration,generation);
  state.tick++;
  sweep();
  assert.equal(next.data.physicalBreakup,undefined);
  const pair = wrecks();
  assert.equal(pair.length,2);
  assert.equal(pair.filter(e => e.data.markerId === queued.markerId).length,1);
  const seam = pair.find(e => e.data.fracturePiece === 'seam');
  assert.equal(seam.data.fractureVisual.sourceGeneration,generation);
  assert.equal(seam.data.fractureSeamId,z > 0 ? 'medium_starboard_outrigger' : 'medium_port_outrigger');
  assert.equal(Math.sign(seam.pos.z),Math.sign(z));
  assert.equal(ledger.unitsLeft(),capacity - 2 * ledger.chipUnits);
  let mass=0,px=0,pz=0,mx=0,mz=0,angular=0;
  for (const e of pair) {
    const {impulses:[j]} = consumePhysicsCommand(e);
    mass += e.mass;
    mx += e.mass*e.pos.x;
    mz += e.mass*e.pos.z;
    px += e.mass*e.vel.x+j.x;
    pz += e.mass*e.vel.z+j.z;
    angular += e.physicsBody.inertiaY*e.angVel + e.pos.x*j.z - e.pos.z*j.x;
  }
  for (const residual of [mass-32,mx,mz,px-32*80,pz,angular-4096*0.45]) assert.ok(Math.abs(residual)<1e-6,residual);
  sweep();
  for (const name of ['entity:killed','wreck:settled','hull:fractured']) assert.equal(events.filter(e=>e.name===name).length,1,name);
});

test('a refused pair leaves the ordinary marker alone', t => {
  const {sim,state,hit,sweep,wrecks,events} = setup(t);
  const ticket = reserveFracture(state,12);
  assert.ok(ticket);
  hit();
  sweep();
  assert.equal(wrecks().length,1);
  assert.ok(wrecks()[0].data.markerId);
  assert.equal(events.some(e=>e.name==='hull:fractured'),false);
  ticket.cancel();
});

test('deferred rupture siblings are eligible in the same round as the first slab', t => {
  const {sim,state,victim,sweep,wrecks} = setup(t);
  const ledger = sim.helpers.spawnLedger;
  ledger.charge(ledger.unitsLeft());
  const pieces = spawnCollisionTearOff(sim,{victimId:victim.id, pos:victim.pos,vel:victim.vel,
    radius:16,mass:32,closingSpeed:55,count:3,pieceCap:3,dyingHullRupture:true,
    normal:{x:1,z:0},runCohort:'survival',runWave:3});
  assert.equal(pieces.length,1);
  assert.equal(sim.helpers.pendingEntitySpawnJobs(),2);
  state.tick++;
  sweep();
  assert.equal(wrecks().length,3);
  assert.ok(wrecks().every(e=>e.data.runCohort==='survival' && e.data.runWave===3));
});

test('the Shove front strikes each life once even when a slot is recycled mid-pulse', t => {
  const {state,sim,pilot} = setup(t);
  const field = {kind:'repulsor',id:'wave',center:pilot.pos,radius:170,ownerId:pilot.id};
  const rt = {deployed:{wave:{deployedAt:1.7,swarmFeelPhases:{punchS:0.35,punchPressure:300}}}};
  const contacts = [], system = sim.registry.get('fields');
  const slab = () => sim.spawn({type:'wreck',pos:{x:-28,z:0},mass:8,radius:5,collides:true,
    data:{collisionTearOff:true},physicsBody:{mass:8,radius:5,dynamic:true,shape:'capsule'}});
  const press = e => system._applyPressureFront(state,rt,e,[field],fieldBodyProfile(e,state),1/60,2,contacts);
  const first = slab();
  press(first);
  press(first);
  assert.equal(contacts.length,1);
  sim.helpers.removeEntity(first.id,{immediate:true});
  const second = slab();
  press(second);
  assert.equal(contacts.length,2);
  assert.equal(contacts[0].targetId,contacts[1].targetId);
  assert.notEqual(contacts[0].generation,contacts[1].generation);
  assert.ok(contacts.every(c=>c.dx>0 && c.dz===0));
});

test('all ten offcuts draw a matching component independent of entity id', () => {
  for (const seam of Object.values(HULL_FRACTURE_SEAMS).flat()) {
    const data = {fracturePiece:'seam',fractureSeamId:seam.id};
    const file = wreckPackagedFile({type:'wreck',id:1,data});
    assert.equal(file,wreckPackagedFile({type:'wreck',id:712,data}));
    const role = seam.id.split('_').at(-1);
    assert.ok(file.endsWith(({canopy:'cockpit_section',spar:'weapon_spar',prow:'cockpit_section',
      outrigger:'weapon_spar',cleave:'armor_slab',sponson:'corvette_turret',engines:'engine_section'})[role]+'.glb'),file);
  }
});

test('two sparks catch the turning slab edge and retire before the lane fills', () => {
  const e = {id:2,occupantGeneration:7,pos:{x:110,z:0},radius:4,rot:Math.PI/2,data:{collisionTearOff:true}};
  const state = {entities:new Map([[2,e]])}, strokes = [];
  const fx = {echoes:new Map([['a',{heading:0,frontPieces:3}]]),time:0,host:{},reduced:{},
    _toLocal:(x,z)=>({x,z}), _spark:(...args)=>strokes.push(args)};
  const hit = {fieldId:'a',kind:'repulsor',targetId:2,generation:7,dx:5,dz:0};
  showFieldContacts(fx,state,{tick:5,contacts:[hit,hit]});
  e.rot *= -1;
  showFieldContacts(fx,state,{tick:6,contacts:[hit]});
  assert.equal(strokes.length,4);
  assert.ok(strokes.every(([x,y,z,vx,vy,vz,time,life])=>x < 110 && Math.abs(Math.hypot(x-110,z)-4)<1e-6 && life<0.1));
  assert.ok(strokes[0][2]<0 && strokes[2][2]>0);
});

test('a fast, free remainder can be caught with F and thrown into a real second contact', async t => {
  const {sim,state,victim,ship,hit,wrecks,events} = setup(t,true);
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  assert.ok(await sim.registry.get('physics').prepareBackend(state));
  victim.vel.x = 110;
  const receiver = ship(1,180,16,8,'ship_wasp');
  receiver.pos.z = -15;
  hit();
  sim.step();
  const main = wrecks().find(e => e.data.markerId);
  assert.ok(main);
  const send = event => sim.registry.get('input').ingestLaneDomEvent(event);
  function press() {
    const point = { ...main.pos, active:true,screenX:750,screenY:320 };
    send({type:'cursorProjection',...point,tetherPointer:point});
    send(flightKeyDownDescriptor(state,{code:'KeyF'},()=>point));
    sim.step();
    send(flightKeyUpDescriptor({code:'KeyF'}));
    sim.step();
  }
  press();
  assert.equal(state.player.tether.targetId,main.id);
  press();
  assert.equal(state.player.tether.active,false);
  for(let i=0;i<150 && receiver.alive;i++) sim.step();
  const impacts = events.filter(p=>p.name==='physics:impact' && [p.aId,p.bId].includes(main.id)
    && [p.aId,p.bId].includes(receiver.id));
  t.diagnostic(JSON.stringify({mainId:main.id,receiver:receiver.id,hull:receiver.hull,
    events:events.map(({name,tick,id,killerId,impactorId,chainWitness,payloadSpeed})=>
      ({name,tick,id,killerId,impactorId,chainWitness,payloadSpeed}))}));
  assert.ok(impacts.some(p=>p.backend==='rapier-dynamic'));
  const throws = events.filter(p=>p.name==='massline:throw');
  assert.equal(throws.length,1);
  assert.equal(throws[0].payloadId,main.id);
  assert.equal(throws[0].payloadGeneration,main.occupantGeneration);
  assert.ok(throws[0].payloadSpeed>25);
  assert.equal(events.filter(p=>p.name==='combat:chainKill').length,1);
  assert.equal(state.player.stats.kills,2);
  assert.equal(receiver.alive,false);
  assert.equal(events.filter(p=>p.name==='entity:killed' && p.id===receiver.id && p.killerId===state.playerId).length,1);
});

test('a normal kill ruptures its own successor and one radial pulse catches the live slabs', async t => {
  const {sim,state,victim,hit,wrecks,events} = setup(t,true);
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  assert.ok(await sim.registry.get('physics').prepareBackend(state));
  victim.mass = victim.physicsBody.mass = 128;
  hit(16,35);
  for (let i=0; i<180 && !events.some(p=>p.name==='dyingHull:ruptured'); i++) sim.step();
  const rupture = events.find(p=>p.name==='dyingHull:ruptured');
  assert.ok(rupture,JSON.stringify(events.map(p=>[p.name,p.tick,p.id])));
  const main = wrecks().find(e=>e.id===rupture.wreckId);
  assert.ok(main?.data.markerId && !main.data.fracturePiece);
  const chips = wrecks().filter(e=>e.data.collisionTearOffOf===main.id);
  assert.ok(chips.length);
  const start = chips.map(e=>Math.hypot(e.vel.x,e.vel.z));
  const send = event => sim.registry.get('input').ingestLaneDomEvent(event);
  send(flightKeyDownDescriptor(state,{code:'Digit2'},()=>null));
  sim.step();
  send(flightKeyUpDescriptor({code:'Digit2'}));
  for (let i=0;i<24;i++) sim.step();
  const contacts = events.filter(p=>p.name==='fields:contacts').flatMap(p=>p.contacts);
  const end = chips.map(e=>Math.hypot(e.vel.x,e.vel.z));
  t.diagnostic(JSON.stringify({rupture:rupture.tick,main:main.id,chips:chips.map(e=>e.id),start,end,contacts:contacts.map(c=>c.targetId)}));
  assert.ok(chips.some(e=>contacts.some(c=>c.targetId===e.id && c.generation===e.occupantGeneration && c.kind==='repulsor')));
  assert.ok(end.some((speed,i)=>speed>start[i]+20));
});

test('a save while the pair is queued restores one split, with no replayed kill or chain witness', t => {
  const donor = setup(t);
  donor.hit();
  const save = JSON.parse(JSON.stringify(donor.sim.registry.get('aftermathWrecks').serialize()));
  const {sim,state,sweep,wrecks,events} = setup(t);
  const aft = sim.registry.get('aftermathWrecks');
  state.restoreInProgress = true;
  sim.bus.emit('save:restoring');
  aft.deserialize(save);
  sim.bus.emit('save:loaded');
  state.restoreInProgress = false;
  aft.update(1/60,state);
  sweep();
  aft.update(1/60,state);
  sweep();
  assert.equal(wrecks().length,2);
  assert.equal(wrecks().filter(e=>e.data.markerId).length,1);
  assert.ok(wrecks().every(e=>e.data.fractureSeamId==='medium_starboard_outrigger'));
  assert.equal(events.filter(p=>p.name==='entity:killed' || p.name==='combat:chainKill').length,0);
  assert.equal(state.player.stats.kills,0);
});
