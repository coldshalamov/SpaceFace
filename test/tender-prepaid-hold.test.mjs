import test from 'node:test';
import assert from 'node:assert/strict';

import { addCargo } from '../src/systems/cargo.js';
import { setPromptDeck } from '../src/ui/promptDeck.js';

import { normalizeTenderService } from '../src/features/salvageTender/model.js';
import { DT, clone, boot, choose } from './helpers/salvageTenderFixture.mjs';
async function bench(options={}){
 const h=await boot({native:true,prompts:true,...options});
 h.row.owned=true;h.row.stage=2;h.row.physical.mode='secured';h.row.revision++;
 h.player.pos.x=h.body.pos.x+60;h.player.pos.z=h.body.pos.z;
 h.player.hull=80;h.player.hullMax=100;h.player.armorHp=80;h.player.armorMax=100;
 addCargo(h.state,'cmdty_scrap_metal',2);h.advance(DT*2);
 return h;
}

const hold=(h,paused)=>h.action('hold_service',{paused,jobId:h.row.service?.id});
test('native service deck pauses paid repair in place, keeps its exact budget and resumes once without charge',async()=>{
 const deck={current:null,offerDecision(s){this.current=s;return true;},resolveDecision(){this.current=null;return true;}};setPromptDeck(deck);
 const h=await bench();try{
 h.action('repair',{priority:'hull'});h.advance(.5);h.tender.inspect('service');
 const before={hull:h.player.hull,armor:h.player.armorHp,remaining:h.row.service.remaining,delivered:h.row.service.delivered,id:h.row.service.id,cargo:clone(h.state.player.cargo.items)};
 const card=deck.current;assert.ok(card.choices.length<=9);assert.ok(card.choices.some(c=>c.id==='back'));assert.ok(card.choices.some(c=>c.id==='leave'));
 assert.equal(choose(h, card, 'hold_service'),true);assert.equal(h.row.service.manualPaused,true);
 h.advance(5);assert.equal(h.player.hull,before.hull);assert.equal(h.player.armorHp,before.armor);
 assert.equal(h.row.service.remaining,before.remaining);assert.equal(h.row.service.delivered,before.delivered);
 assert.match(h.row.service.pauseReason,/Held by you/);assert.equal(choose(h, card, 'hold_service'),false);
 const heldJob=clone(h.row.service);const refused=h.action('refuel');
 assert.equal(refused.ok,false);assert.match(refused.reason,/Finish or cancel/);
 assert.deepEqual(h.row.service,heldJob);assert.deepEqual(h.state.player.cargo.items,before.cargo);
 h.tender.inspect('service');assert.match(deck.current.choices.find(c=>c.id==='hold_service').label,/Resume prepaid/);
 assert.equal(choose(h, deck.current, 'hold_service'),true);h.advance(3);
 assert.equal(h.row.service,null);assert.ok(Math.abs(h.player.hull+h.player.armorHp-180)<1e-6);
 assert.deepEqual(h.state.player.cargo.items,before.cargo);assert.equal(h.state.player.credits,1000);
 }finally{h.close();setPromptDeck(null);}
});
test('manual hold survives automatic berth interruption; ordinary automatic pause still resumes',async()=>{
 const h=await bench();try{
 h.action('repair');assert.equal(hold(h,true).ok,true);
 h.row.physical.mode='released';h.advance(1);assert.equal(h.row.service.delivered,0);assert.equal(h.row.service.manualPaused,true);
 h.row.physical.mode='secured';h.advance(1);assert.equal(h.row.service.delivered,0);assert.match(h.row.service.pauseReason,/Held by you/);
 assert.equal(hold(h,false).ok,true);h.row.physical.mode='released';h.advance(1);assert.equal(h.row.service.delivered,0);
 h.row.physical.mode='secured';h.advance(.25);assert.ok(h.row.service.delivered>0);
 }finally{h.close();}
});
test('untouched held fuel refunds once, used held work remains spent, and invalid jobs cannot redirect a hold',async()=>{
 const h=await bench();try{
 addCargo(h.state,'cmdty_fuel_cells',1);assert.equal(h.action('refuel').ok,true);assert.equal(hold(h,true).ok,true);
 const fuel=h.state.fuel.current;h.advance(2);assert.equal(h.state.fuel.current,fuel);
 assert.equal(h.action('cancel_service').ok,true);assert.equal(h.state.player.cargo.items.cmdty_fuel_cells,1);
 assert.equal(h.action('cancel_service').ok,false);
 h.action('repair');h.advance(.25);hold(h,true);assert.equal(h.action('cancel_service').ok,true);
 assert.equal(h.state.player.cargo.items.cmdty_scrap_metal,1);
 h.action('repair');const id=h.row.service.id;
 assert.equal(h.action('hold_service',{paused:true,jobId:id+'old'}).ok,false);
 assert.equal(h.action('hold_service',{paused:'true',jobId:id}).ok,false);
 h.player.occupantGeneration++;assert.equal(hold(h,true).ok,false);h.advance(2);assert.equal(h.row.service.delivered,0);
 }finally{h.close();}
});
test('fresh native save envelope retains deliberate hold until explicit resume, while old saves default to automatic service',async()=>{
 const h=await bench({saving:true});let cold;try{
 h.action('repair',{priority:'armor'});h.advance(.5);hold(h,true);
 const remaining=h.row.service.remaining,delivered=h.row.service.delivered;
 const envelope=clone(h.sim.registry.get('save').serialize('held-service'));
 cold=await boot({native:true,saving:true,discover:false,credits:0});
 assert.equal(cold.sim.registry.get('save').loadEnvelope(envelope,'held-service'),true);
 cold.advance(3);assert.equal(cold.row.service.manualPaused,true);assert.equal(cold.row.service.remaining,remaining);assert.equal(cold.row.service.delivered,delivered);
 assert.equal(hold(cold,false).ok,true);cold.advance(3);assert.equal(cold.row.service,null);
 const raw=clone(h.row.service);delete raw.manualPaused;assert.equal(normalizeTenderService(raw).manualPaused,false);
 assert.equal(normalizeTenderService({...raw,manualPaused:'true'}).manualPaused,false);
 }finally{cold?.close();h.close();}
});
test('starter emergency weld can be held without consuming its one-time benefit twice',async()=>{
 const h=await bench();try{
 h.player.hull=20;h.row.emergencyAvailable=true;assert.equal(h.action('emergency').ok,true);
 hold(h,true);h.advance(2);assert.equal(h.player.hull,20);assert.equal(h.row.emergencyAvailable,false);
 assert.equal(h.action('cancel_service').ok,true);assert.equal(h.row.emergencyAvailable,true);
 assert.equal(h.action('emergency').ok,true);h.advance(3);assert.equal(h.player.hull,35);
 assert.equal(h.action('emergency').ok,false);
 }finally{h.close();}
});
