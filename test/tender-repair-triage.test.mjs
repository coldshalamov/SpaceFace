import test from 'node:test';
import assert from 'node:assert/strict';

import { addCargo } from '../src/systems/cargo.js';
import { setPromptDeck } from '../src/ui/promptDeck.js';

import { normalizeTenderService } from '../src/features/salvageTender/model.js';
import { rebindTenderService } from '../src/features/salvageTender/services.js';
import { DT, clone, boot, choose } from './helpers/salvageTenderFixture.mjs';
async function bench(options={}){
 const h=await boot({native:true,prompts:true,...options});
 h.row.owned=true;h.row.stage=2;h.row.physical.mode='secured';h.row.revision++;
 h.player.pos.x=h.body.pos.x+60;h.player.pos.z=h.body.pos.z;
 h.player.hull=80;h.player.hullMax=100;h.player.armorHp=80;h.player.armorMax=100;
 addCargo(h.state,'cmdty_scrap_metal',2);h.advance(DT*2);
 return h;
}
test('actual service deck books hull-first work and redirects its prepaid remainder to armor without charging again',async()=>{
 const deck={current:null,offerDecision(s){this.current=s;return true;},resolveDecision(){this.current=null;return true;}};setPromptDeck(deck);
 const h=await bench();try{
 assert.equal(h.tender.inspect('service').ok,true);assert.ok(deck.current.choices.length<=9);
 assert.ok(deck.current.choices.some(c=>c.id==='back'));assert.ok(deck.current.choices.some(c=>c.id==='leave'));
 const stale=deck.current;assert.equal(choose(h, stale, 'repair_hull'),true);
 assert.equal(h.row.service.repairPriority,'hull');assert.equal(h.state.player.cargo.items.cmdty_scrap_metal,1);
 h.advance(.5);assert.ok(h.player.hull>80);assert.equal(h.player.armorHp,80);
 const delivered=h.row.service.delivered, id=h.row.service.id;
 h.tender.inspect('service');assert.equal(choose(h, deck.current, 'priority_armor'),true);
 assert.equal(h.row.service.id,id);assert.equal(h.row.service.delivered,delivered);
 assert.equal(h.state.player.cargo.items.cmdty_scrap_metal,1);
 assert.equal(choose(h, stale, 'repair_hull'),false);
 h.advance(3);assert.equal(h.row.service,null);
 assert.ok(h.player.armorHp>80);assert.ok(Math.abs(h.player.hull+h.player.armorHp-180)<1e-6);
 assert.equal(h.state.player.credits,1000);
 }finally{h.close();setPromptDeck(null);}
});
test('priority spills into the other deficit within the same paid tick and untouched cancellation refunds once',async()=>{
 const h=await bench();try{
 h.player.hull=99;h.player.armorHp=70;
 assert.equal(h.action('repair',{priority:'hull'}).ok,true);h.advance(.25);
 assert.equal(h.player.hull,100);assert.ok(h.player.armorHp>70);
 assert.equal(h.action('cancel_service').ok,true);assert.equal(h.state.player.cargo.items.cmdty_scrap_metal,1);
 assert.equal(h.action('repair',{priority:'armor'}).ok,true);
 assert.equal(h.action('cancel_service').ok,true);assert.equal(h.state.player.cargo.items.cmdty_scrap_metal,1);
 assert.equal(h.action('cancel_service').ok,false);
 }finally{h.close();}
});
test('saved priority and remainder require trusted original-hull rebind; stale life cannot redirect work',async()=>{
 const h=await bench();try{
 h.action('repair',{priority:'armor'});h.advance(.5);
 const raw=JSON.parse(JSON.stringify(h.row.service)), left=raw.remaining;
 h.row.service=normalizeTenderService(raw);assert.equal(h.row.service.repairPriority,'armor');
 assert.equal(rebindTenderService(h.tender.ctx,h.row),true);h.advance(.25);
 assert.ok(h.row.service.remaining<left);assert.equal(h.player.hull,80);
 const id=h.row.service.id;h.player.occupantGeneration++;
 assert.equal(h.action('repair_priority',{priority:'hull',jobId:id}).ok,false);
 const before=h.player.hull+h.player.armorHp;h.advance(1);assert.equal(h.player.hull+h.player.armorHp,before);
 const legacy={...raw};delete legacy.repairPriority;
 assert.equal(normalizeTenderService(legacy).repairPriority,'balanced');
 assert.equal(normalizeTenderService({...raw,repairPriority:'bogus'}).repairPriority,'balanced');
 }finally{h.close();}
});

test('sealed scrap and invalid priority cannot book work; callback reentry cannot spend twice',async()=>{
 const h=await bench();try{
 h.state.missions.active.push({id:'sealed-triage',status:'active',preloadedCargo:true,params:{cmdtyId:'cmdty_scrap_metal',qty:2}});
 assert.equal(h.action('repair',{priority:'hull'}).ok,false);assert.equal(h.row.service,null);
 h.state.missions.active.length=0;
 assert.equal(h.action('repair',{priority:'invalid'}).ok,false);
 assert.equal(h.state.player.cargo.items.cmdty_scrap_metal,2);
 let nested;h.bus.on('cargo:changed',()=>{nested=h.action('repair',{priority:'armor'});});
 assert.equal(h.action('repair',{priority:'hull'}).ok,true);
 assert.equal(h.state.player.cargo.items.cmdty_scrap_metal,1);
 assert.equal(nested?.ok,false, 'actual cargo callback reentry is refused');
 h.advance(3);assert.ok(Math.abs(h.player.hull+h.player.armorHp-180)<1e-6);
 }finally{h.close();}
});
test('real save envelope cold-restores priority and paid remainder without another scrap debit',async()=>{
 const h=await bench({saving:true});let envelope,expected;let cold;
 try{
 h.action('repair',{priority:'armor'});h.advance(.5);
 expected={id:h.row.service.id,remaining:h.row.service.remaining,delivered:h.row.service.delivered,cargo:clone(h.state.player.cargo.items)};
 envelope=clone(h.sim.registry.get('save').serialize('triage'));
 cold=await boot({native:true,saving:true,discover:false,credits:0});
 assert.equal(cold.sim.registry.get('save').loadEnvelope(envelope,'triage'),true);
 assert.equal(cold.row.service.id,expected.id);assert.equal(cold.row.service.repairPriority,'armor');
 assert.equal(cold.row.service.remaining,expected.remaining);
 cold.advance(3);assert.equal(cold.row.service,null);
 assert.deepEqual(cold.state.player.cargo.items,expected.cargo);
 }finally{cold?.close();h.close();}
});
