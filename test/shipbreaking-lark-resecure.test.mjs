import test from 'node:test';
import assert from 'node:assert/strict';
import { queuePhysicsImpulse } from '../src/core/physicsAuthority.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { shipbreakingDecisionSpec } from '../src/features/shipbreakingYard/presentation.js';
import { copy, okay, fixture } from './helpers/shipbreakingYardFixture.mjs';

async function released(){
 const h=await fixture();okay(h.accept());okay(h.disconnect());
 const part=h.body(),frame=h.body('frame');h.near(part);h.tow(part);h.tick(3);
 return Object.assign(h,{part,frame,resecure:()=>h.owner.resecure('engine-clamp',h.s.shipbreakingYard.revision,h.job().id)});
}
test('actual part offer requests native re-securing of the same LARK originals without hull repair or payment',async()=>{
 const h=await released();try{
  const before={hull:h.part.hull,credits:h.s.player.credits,pos:{x:h.part.pos.x,z:h.part.pos.z},id:h.part.id};
  okay(h.owner.inspectPart('engine',h.job().id));const offer=h.offers.at(-1);
  assert.ok(offer.actions.length<=9);assert.ok(offer.actions.some(a=>a.id==='leave'));
  const action=offer.actions.find(a=>a.id==='resecure');assert.ok(action);assert.equal(action.disabled,false,action.title);
  let result;const card=shipbreakingDecisionSpec(offer,payload=>{result=h.owner.command(payload);});
  assert.ok(card.choices.length<=8);assert.ok(card.choices.some(c=>c.id==='leave'));assert.equal(card.onChoose('resecure'),true);okay(result);
  h.tick(4);const status=h.owner.physics.lineStatus(h.job(),'engine-clamp');assert.equal(status.connected,true);assert.equal(status.admitted,true);
  assert.equal(h.part.id,before.id);assert.equal(h.part.hull,before.hull);assert.equal(h.s.player.credits,before.credits);
  assert.equal(h.owner.physics.deliveryGate(h.job(),'engine',h.owner.receiver()).reason,'component_still_attached');
  queuePhysicsImpulse(h.frame,{x:100,z:0});h.tick(30);assert.ok(Math.hypot(h.part.pos.x-before.pos.x,h.part.pos.z-before.pos.z)>.001);
  h.near(h.part);okay(h.disconnect());assert.equal(h.job().couplings['engine-clamp'].status,'released');
 }finally{h.close();}
});
test('broken or hazardous couplings, foreign lines, moving loads and stale originals cannot re-secure',async()=>{
 const h=await released();try{
  h.job().couplings['engine-clamp'].status='broken';assert.equal(h.resecure().ok,false);h.job().couplings['engine-clamp'].status='released';
  h.part.vel.x+=20;assert.equal(h.resecure().ok,false);h.part.vel.copy(h.frame.vel);
  const other=h.sim.spawn(makeShipEntitySpec('ship_kestrel',{pos:{x:h.part.pos.x+50,z:h.part.pos.z},fittings:[]}));
  h.tick(2);const foreign=h.kernel.attachments.create({defId:'attachment_massline',ownerId:other.id,targetId:h.part.id,sourceWorld:other.pos,targetWorld:h.part.pos});okay(foreign);
  assert.equal(h.resecure().ok,false);h.kernel.attachments.cut(foreign.attachment.id,null,'fixture');
  h.part.occupantGeneration++;assert.equal(h.resecure().ok,false);
  assert.equal(h.owner.physics.resecureGate(h.job('meridian'),'coolant-return').ok,false);
 }finally{h.close();}
});
test('attachment callback cannot duplicate request; callback save cold-recreates one same-span clamp',async()=>{
 const h=await released();let cold;try{
  let nested,snapshot;const off=h.sim.bus.on('tether:attached',e=>{if(e.controlMode!=='shipbreakingYard')return;nested=h.resecure();snapshot=copy(h.owner.serialize());});
  okay(h.resecure());off();h.tick(4);assert.equal(nested.ok,false);assert.ok(snapshot);
  const token=`shipbreaking:${h.job().id}:engine-clamp`;
  assert.equal(h.kernel.attachments.listForEntity(h.frame.id).filter(l=>l.state==='active'&&l.actionInstanceId===token).length,1);
  cold=await fixture({discover:false});cold.owner.deserialize(snapshot);cold.owner.afterContinue();await cold.admit();cold.tick(4);
  const status=cold.owner.physics.lineStatus(cold.job(),'engine-clamp');assert.equal(status.connected,true);assert.equal(status.admitted,true);
  assert.ok(Math.abs(status.line.restLength-h.owner.physics.lineStatus(h.job(),'engine-clamp').line.restLength)<.001);
  assert.equal(cold.job().recoveredCr,0);assert.equal(cold.job().modules.engine.hull,h.job().modules.engine.hull);
 }finally{cold?.close();h.close();}
});
test('attachment callback replacing a life or leaving flight aborts without a surviving new clamp or receipt',async()=>{
 for(const mutate of [h=>h.part.occupantGeneration++,h=>h.player.occupantGeneration++,h=>h.s.mode='menu',h=>h.s.ui.docked=true,h=>h.s.world.currentSectorId='sector_helios_prime',h=>h.owner.physics.dispose()]){
 const h=await released();try{
  const before=h.s.player.credits;const off=h.sim.bus.on('tether:attached',e=>{if(e.controlMode==='shipbreakingYard')mutate(h);});
  assert.equal(h.resecure().ok,false);off();
  assert.equal(h.s.player.credits,before);assert.equal(h.job().couplings['engine-clamp'].status,'released');
  assert.equal(h.kernel.attachments.listForEntity(h.frame.id).filter(l=>l.state==='active'&&l.actionInstanceId===`shipbreaking:${h.job().id}:engine-clamp`).length,0);
 }finally{h.close();}
 }
});

test('callback cutting the newly created clamp fails and a callback save cannot remint that canceled restraint',async()=>{
 const h=await released();let cold;try{
  let snapshot,calls=0;const off=h.sim.bus.on('tether:attached',event=>{
   if(event.controlMode!=='shipbreakingYard')return;calls++;
   h.kernel.attachments.cut(event.attachmentId,null,'review_cancel');snapshot=copy(h.owner.serialize());
  });
  assert.equal(h.resecure().ok,false);off();assert.equal(calls,1);assert.notEqual(h.job().couplings['engine-clamp'].status,'connected');
  assert.equal(h.owner.physics.lineStatus(h.job(),'engine-clamp').connected,false);
  cold=await fixture({discover:false});cold.owner.deserialize(snapshot);cold.owner.afterContinue();await cold.admit();cold.tick(5);
  assert.notEqual(cold.job().couplings['engine-clamp'].status,'connected');assert.equal(cold.owner.physics.lineStatus(cold.job(),'engine-clamp').connected,false);
 }finally{cold?.close();h.close();}
});
