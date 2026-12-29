// Actual authored first-trade acceptance, service request, mission delivery, economy and Save.
// Board posting and docking/time are fixture inputs, not player flight or rendered UI proof.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createSimulation} from '../src/core/sim.js';
import {missions} from '../src/systems/missions.js';
import {economy} from '../src/systems/economy.js';
import {stationServices, decantQuote} from '../src/systems/stationServices.js';
import {save} from '../src/save/saveSystem.js';
import {buildFirstTradeOffer,FIRST_TRADE_CONTRACT_DEST_STATION_ID,FIRST_TRADE_CONTRACT_DEST_SECTOR_ID} from '../src/data/economyContractTemplates.js';
import {addCargo,removeCargo,sellableCargoQty} from '../src/systems/cargo.js';
import { shelfUnitsAt } from '../src/economy/marketModel.js';
import {campaignStore} from './helpers/campaignStore.mjs';
const CELL='cmdty_fuel_cells';
function boot(t){const storeT=t||{after(){}};let storePromise=null;
 const storage=new Map();globalThis.localStorage={get length(){return storage.size},key:i=>[...storage.keys()][i]??null,getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,String(v)),removeItem:k=>storage.delete(k)};
 const sim=createSimulation({seed:4242,systems:[missions,economy,stationServices,save]});const{state,bus}=sim;state.mode='flight';state.world.currentSectorId='sector_helios_prime';state.playerId=sim.spawn({type:'ship',team:0,pos:{x:0,z:0},hull:100}).id;Object.assign(state.player.cargo,{capVolume:100,capMass:100});state.player.credits=20000;Object.assign(state.ui,{docked:true,dockedStationId:'station_helios'});state.fuel={current:0,max:100};state.onboarding={active:false,finished:true};
 const notices=[],decanted=[],completed=[];bus.on('toast',p=>notices.push(p.text));bus.on('service:decanted',p=>decanted.push(p));bus.on('mission:completed',p=>completed.push(p));const m=sim.registry.get('missions'),yard=sim.registry.get('stationServices');
 const accept=()=>{const offer=buildFirstTradeOffer(4242);state.missions.boards.station_helios={slots:[offer]};assert.equal(m.acceptMission(offer.id),true);return state.missions.active.find(x=>x.sourceOfferId===offer.id);};
 const reload=async()=>{const s=sim.registry.get('save');if(!s.helpers.saveFileStore){storePromise??=campaignStore(storeT);s.helpers.saveFileStore=(await storePromise).store;}assert.equal(await s.saveAsync('quick'),true);assert.equal(await s.load('latest'),true);Object.assign(state.ui,{docked:true,dockedStationId:'station_helios'});state.world.currentSectorId='sector_helios_prime';bus.emit('dock:docked',{stationId:'station_helios'});};
 const deliver=()=>{state.world.currentSectorId=FIRST_TRADE_CONTRACT_DEST_SECTOR_ID;state.ui.dockedStationId=FIRST_TRADE_CONTRACT_DEST_STATION_ID;bus.emit('dock:docked',{stationId:FIRST_TRADE_CONTRACT_DEST_STATION_ID});};
 return{sim,state,bus,m,yard,notices,decanted,completed,accept,reload,deliver,close(){sim.dispose();delete globalThis.localStorage;}};
}
test('market purchases and free-unit sales preserve the first freight delivery', () => {
  const t = boot();
  try {
    const mission = t.accept();
    const stationId = 'station_helios';
    const provisions = 'cmdty_food';
    const market = t.sim.registry.get('economy');
    const completedTrades = [];
    const failedTrades = [];
    t.bus.on('economy:tradeCompleted', trade => completedTrades.push(trade));
    t.bus.on('economy:tradeFailed', trade => failedTrades.push(trade));
    t.bus.emit('economy:marketOpened', { stationId });

    function settle(side, commodityId, qty) {
      const intentId = `first-freight:${side}:${commodityId}`;
      const quote = market.quote(stationId, commodityId, side, qty);
      assert.equal(quote.ok, true);
      t.bus.emit(`ui:${side}`, {
        commodityId, qty, expectedTotal: quote.total, sourceStationId: stationId,
        requireFullQuantity: true, intentId,
      });
      const settled = completedTrades.find(trade => trade.intentId === intentId);
      assert.ok(settled, `Missing settlement for ${side} ${commodityId}`);
      assert.equal(settled.qty, qty);
      assert.equal(settled.total, quote.total);
      return settled.total;
    }

    const initialCredits = t.state.player.credits;
    const cellCost = settle('buy', CELL, 2);
    assert.equal(t.state.player.cargo.items[CELL], 10);
    assert.equal(sellableCargoQty(t.state, CELL), 2);
    const provisionsCost = settle('buy', provisions, 2);
    const beforeSale = initialCredits - cellCost - provisionsCost;
    t.bus.emit('ui:sell', { commodityId: CELL, qty: 3, sourceStationId: stationId });
    assert.deepEqual(failedTrades.map(trade => trade.reason), ['mission_cargo_locked']);
    assert.equal(t.state.player.credits, beforeSale);
    assert.equal(t.state.player.cargo.items[CELL], 10);

    const proceeds = settle('sell', CELL, 2);
    assert.equal(t.state.player.cargo.items[CELL], 8);
    assert.equal(mission.params.sealedRemaining, 8);
    assert.equal(sellableCargoQty(t.state, CELL), 0);
    assert.equal(t.state.player.credits, beforeSale + proceeds);

    t.deliver();
    t.deliver();
    assert.deepEqual(t.completed.map(row => row.missionId), [mission.id]);
    assert.equal(t.state.player.credits, beforeSale + proceeds + 760);
    assert.equal(t.state.player.cargo.items[CELL] || 0, 0);
    assert.equal(t.state.player.cargo.items[provisions], 2);
  } finally { t.close(); }
});
test('first trade keeps all eight sealed cells and full760cr after station Decant request',()=>{
 const t=boot();try{t.accept();const credits=t.state.player.credits;assert.equal(sellableCargoQty(t.state,CELL),0);t.bus.emit('service:decantRequest',{});assert.equal(t.state.player.cargo.items[CELL],8);assert.equal(t.state.fuel.current,0);assert.equal(t.state.player.credits,credits);assert.equal(t.decanted.length,0);assert.ok(t.notices.includes('No unreserved whole fuel cells are available to decant.'));t.deliver();assert.equal(t.completed.length,1);assert.equal(t.state.player.credits,credits+760);assert.ok(!t.notices.some(s=>/Short delivery/.test(s)));}finally{t.close();}
});
test('sealed-only refusal survives repeated Save/Continue and still delivers full manifest',async(tc)=>{
 const t=boot(tc);try{const id=t.accept().id;await t.reload();await t.reload();assert.equal(t.state.missions.active.find(m=>m.id===id).params.sealedRemaining,8);const before=structuredClone(t.state.player.cargo);for(let i=0;i<3;i++)assert.equal(t.yard.decantFuelCells().reason,'no_free_cells');assert.deepEqual(t.state.player.cargo,before);assert.equal(t.state.fuel.current,0);await t.reload();t.deliver();assert.equal(t.completed.length,1);assert.equal(t.state.player.credits,20760);}finally{t.close();}
});
test('mixed free and sealed cells decant only the free surplus across Continue',async(tc)=>{
 const t=boot(tc);try{t.accept();assert.equal(addCargo(t.state,CELL,2),2);assert.equal(sellableCargoQty(t.state,CELL),2);const r=t.yard.decantFuelCells();assert.equal(r.cells,2);assert.equal(r.units,48);assert.equal(t.state.player.cargo.items[CELL],8);assert.equal(t.state.missions.active[0].params.sealedRemaining,8);await t.reload();assert.equal(t.yard.decantFuelCells().reason,'no_free_cells');t.deliver();assert.equal(t.state.player.credits,20760);}finally{t.close();}
});
for(const mode of ['legacy-counted','legacy-ambiguous','partially-delivered'])test(`existing ${mode} reservation is honored without rewriting its ledger`,()=>{
 const t=boot();try{const m=t.accept();if(mode==='legacy-counted'){delete m.params.sealAccounted;delete m.params.sealedRemaining;}if(mode==='legacy-ambiguous'){delete m.params.sealAccounted;delete m.params.sealedRemaining;delete m.params.qty;}if(mode==='partially-delivered'){m.params.sealedRemaining=5;m.params.sealedDelivered=3;}const before=structuredClone(m.params);const free=sellableCargoQty(t.state,CELL);const r=t.yard.decantFuelCells();assert.equal(r.cells,free);assert.equal(t.state.player.cargo.items[CELL],8-free);assert.deepEqual(m.params,before);}finally{t.close();}
});
test('abandoned contract releases its claim through the mission owner; newly free cells remain usable',()=>{
 const t=boot();try{const m=t.accept();addCargo(t.state,CELL,2);t.m.abandonMission(m.id);assert.equal(t.state.missions.active.some(x=>x.id===m.id),false);const before=t.state.player.cargo.items[CELL]||0;assert.equal(before,2,'mission owner removes only its eight sealed cells');const free=sellableCargoQty(t.state,CELL);const r=t.yard.decantFuelCells();assert.equal(r.cells,Math.min(free,4));assert.equal((t.state.player.cargo.items[CELL]||0),before-r.cells);}finally{t.close();}
});
test('completed contract leaves purchased surplus available for later emergency fuel',()=>{
 const t=boot();try{t.accept();addCargo(t.state,CELL,2);t.deliver();assert.equal(t.state.player.cargo.items[CELL],2);assert.equal(t.yard.decantFuelCells().cells,2);assert.equal(t.state.fuel.current,48);assert.equal(t.yard.decantFuelCells().ok,false);}finally{t.close();}
});
test('free cells retain whole-cell room,8-cell cap,no-service berth and repeated-pass behavior',()=>{
 const t=boot();try{t.state.ui.dockedStationId='station_beltout';t.state.world.currentSectorId='sector_ceres_belt';t.state.fuel.max=300;addCargo(t.state,CELL,9);assert.equal(t.yard.decantFuelCells().cells,8);assert.equal(t.yard.decantFuelCells().cells,1);assert.equal(t.state.fuel.current,216);assert.equal(t.yard.decantFuelCells().reason,'no_cells');addCargo(t.state,CELL,1);t.state.fuel.current=290;assert.equal(t.yard.decantFuelCells().reason,'tank_full');assert.equal(t.state.player.cargo.items[CELL],1);t.state.ui.docked=false;assert.equal(t.yard.decantFuelCells().reason,'not_docked');}finally{t.close();}
});
test('expired first trade removes its sealed stock, not purchased surplus, through the existing owner',async(tc)=>{
 const t=boot(tc);try{const m=t.accept();addCargo(t.state,CELL,2);t.state.simTime=m.deadline_s+1;t.m._expireMission(m,t.state.missions.active.indexOf(m));assert.equal(t.state.missions.active.some(x=>x.id===m.id),false);assert.equal(t.state.player.cargo.items[CELL],2);await t.reload();assert.equal(t.yard.decantFuelCells().cells,2);assert.equal(t.state.fuel.current,48);assert.equal(t.state.player.credits,20000);}finally{t.close();}
});
for (const [arrival, ticksAfterDeadline] of [['before', -1], ['at', 0], ['after', 1]]) {
  test(`first trade docking ${arrival} its deadline settles exactly once`, () => {
    const t = boot();
    try {
      t.state.simTime = 10.2;
      t.state.tick = 612;
      const mission = t.accept();
      assert.equal(addCargo(t.state, CELL, 2), 2);
      const credits = t.state.player.credits;
      const delivered = [];
      const expired = [];
      t.bus.on('cargo:delivered', p => delivered.push(p));
      t.bus.on('mission:expired', p => expired.push(p));

      t.state.simTime = mission.deadline_s + ticksAfterDeadline / 60;
      t.state.tick = Math.round(t.state.simTime * 60);
      const onTime = ticksAfterDeadline < 0;
      t.deliver();
      // Expiry can accept a separate follow-up, which belongs to a later dock event.
      if (onTime) t.deliver();

      const receipts = t.state.missions.receipts.filter(r => r.missionId === mission.id);
      assert.equal(receipts.length, 1);
      assert.equal(receipts[0].outcome, onTime ? 'completed' : 'expired');
      assert.equal(receipts[0].reason, onTime ? null : 'deadline');
      assert.equal(receipts[0].rewardCr, onTime ? 760 : 0);
      assert.equal(receipts[0].contractCargoRemoved, onTime ? 0 : 8);
      assert.deepEqual(delivered.map(p => [p.missionId, p.qty]), onTime ? [[mission.id, 8]] : []);
      assert.deepEqual(expired.map(p => p.missionId), onTime ? [] : [mission.id]);
      assert.deepEqual(t.completed.map(p => p.missionId), onTime ? [mission.id] : []);
      assert.equal(t.state.player.credits, credits + (onTime ? 760 : 0));
      assert.equal(t.state.player.cargo.items[CELL], 2);
      assert.equal(sellableCargoQty(t.state, CELL), 2);
      assert.equal(t.state.missions.active.some(row => row.id === mission.id), false);
    } finally { t.close(); }
  });
}
test('unrelated real cargo loss still uses existing short-delivery write-off and380cr policy',()=>{
 const t=boot();try{t.accept();assert.equal(removeCargo(t.state,CELL,4),4);t.deliver();assert.equal(t.completed.length,1);assert.equal(t.state.player.credits,20380);assert.ok(t.notices.some(s=>/4 of 8 got here\. 380 cr for those\./.test(s)),'partial-delivery notice names the shortfall and the write-off');}finally{t.close();}
});
test('already-booked pump room is preserved while free cargo remains unspent',()=>{
 const t=boot();try{addCargo(t.state,CELL,3);assert.equal(t.yard.enqueuePlayerJob({type:'refuel',units:90,stationId:'station_helios'}),true);assert.equal(t.yard.decantFuelCells().reason,'tank_full');assert.equal(t.state.player.cargo.items[CELL],3);assert.equal(t.state.fuel.current,0);}finally{t.close();}
});
for (const parts of [[], [4], [4, 4], [2, 3]]) {
  test('same eight cells reach the shelf via ' + (parts.join('+') || 'dock'), () => {
    const t = boot();
    try {
      const m = t.accept(), dest = m.destStationId;
      const econ = t.sim.registry.get('economy');
      econ.ensureMarket(dest);
      const shelf = () => shelfUnitsAt(t.state.economy.markets[dest][CELL], CELL, t.state.simTime);
      const before = shelf(), delivered = [];
      t.bus.on('cargo:delivered', p => delivered.push({ ...p }));
      t.state.world.currentSectorId = FIRST_TRADE_CONTRACT_DEST_SECTOR_ID;
      t.state.ui.dockedStationId = dest;
      for (const n of parts) assert.equal(t.m.deliverSealedPortion(m.id, n).removed, n);
      t.deliver();
      assert.equal(t.completed.length, 1);
      assert.equal(t.state.player.credits, 20760);
      assert.equal(t.state.player.cargo.items[CELL] ?? 0, 0);
      assert.equal(delivered.reduce((sum, p) => sum + p.qty, 0), 8);
      assert.equal(shelf() - before, 8);
      for (const p of delivered) assert.equal(econ.applyFreightDelivery(p).duplicate, true);
      assert.equal(shelf() - before, 8);
    } finally { t.close(); }
  });
}
test('A2: reload after a first portion keeps the legacy receipt and stocks the rest', async () => {
  const t = boot();
  try {
    const m = t.accept(), dest = m.destStationId;
    const econ = t.sim.registry.get('economy');
    econ.ensureMarket(dest);
    const shelf = () => shelfUnitsAt(t.state.economy.markets[dest][CELL], CELL, t.state.simTime);
    const before = shelf(), delivered = [];
    t.bus.on('cargo:delivered', p => delivered.push({ ...p }));
    t.state.world.currentSectorId = FIRST_TRADE_CONTRACT_DEST_SECTOR_ID;
    t.state.ui.dockedStationId = dest;
    assert.equal(t.m.deliverSealedPortion(m.id, 3).removed, 3);
    assert.equal(delivered[0].receiptId, 'mission-delivery:' + m.id, 'first portion keeps the legacy key');
    assert.equal(shelf() - before, 3);
    await t.reload();
    t.state.world.currentSectorId = FIRST_TRADE_CONTRACT_DEST_SECTOR_ID;
    t.state.ui.dockedStationId = dest;
    econ.ensureMarket(dest);
    assert.equal(t.m.deliverSealedPortion(m.id, 5).removed, 5);
    assert.equal(delivered[1].receiptId, `mission-delivery:${m.id}:from:3`);
    t.deliver();
    assert.equal(t.completed.length, 1);
    assert.equal(shelf() - before, 8);
    for (const p of delivered) assert.equal(econ.applyFreightDelivery(p).duplicate, true);
    assert.equal(shelf() - before, 8);
  } finally { t.close(); }
});
test('E2: one mixed route — trade, service, split turn-in and finish — settles identically through restore arms', async () => {
  const DEST = FIRST_TRADE_CONTRACT_DEST_STATION_ID;
  async function runArm(reloadAt) {
    const t = boot();
    try {
      const m = t.accept();
      const econ = t.sim.registry.get('economy');
      t.bus.emit('economy:marketOpened', { stationId: 'station_helios' });
      t.bus.emit('dock:docked', { stationId: 'station_helios' });
      const trades = [];
      t.bus.on('economy:tradeCompleted', (p) => trades.push(p));
      const settle = (side, qty, intentId) => {
        const q = econ.quote('station_helios', CELL, side, qty);
        assert.equal(q.ok, true);
        t.bus.emit(`ui:${side}`, { commodityId: CELL, qty, expectedTotal: q.total, sourceStationId: 'station_helios', requireFullQuantity: true, intentId });
        const done = trades.find((row) => row.intentId === intentId);
        assert.ok(done, `${side} settled`);
        return done.total;
      };
      const startCredits = t.state.player.credits;
      const purchases = settle('buy', 2, 'e2-buy');
      const proceeds = settle('sell', 1, 'e2-sell');
      assert.equal(t.state.player.cargo.items[CELL], 9, '8 sealed plus 1 free cell after buy 2 sell 1');
      if (reloadAt === 'early') await t.reload();
      // Book the real pump at Helios, let it deliver partway, then leave it.
      const beforeService = t.state.player.credits;
      econ.handleService({ type: 'refuel' });
      const paidService = beforeService - t.state.player.credits;
      assert.ok(paidService > 0, 'the pump charged at booking');
      for (let i = 0; i < 60 * 120 && t.state.fuel.current < 45; i += 1) t.sim.step();
      assert.ok(t.state.fuel.current > 0 && t.state.fuel.current < 100, 'pump delivered partway');
      if (reloadAt === 'late') await t.reload();
      const beforeAbort = t.state.player.credits;
      t.bus.emit('dock:undocked', { stationId: 'station_helios' });
      const refunded = t.state.player.credits - beforeAbort;
      assert.ok(refunded > 0 && refunded < paidService, 'undelivered pump share returned');
      const netService = paidService - refunded;
      // Turn in two sealed cells at the destination through the mission API.
      econ.ensureMarket(DEST);
      const shelfOf = () => shelfUnitsAt(t.state.economy.markets[DEST][CELL], CELL, t.state.simTime);
      const shelfBefore = shelfOf();
      t.state.world.currentSectorId = FIRST_TRADE_CONTRACT_DEST_SECTOR_ID;
      t.state.ui.dockedStationId = DEST;
      assert.equal(t.m.deliverSealedPortion(m.id, 2).removed, 2);
      assert.equal(t.state.missions.active.find((row) => row.id === m.id).params.sealedRemaining, 6);
      if (reloadAt === 'mid') {
        await t.reload();
        t.state.world.currentSectorId = FIRST_TRADE_CONTRACT_DEST_SECTOR_ID;
        t.state.ui.dockedStationId = DEST;
      }
      // Finish the remaining six by docking.
      t.deliver();
      assert.equal(t.completed.length, 1, 'one completion');
      assert.equal(t.state.player.cargo.items[CELL], 1, 'one free cell remains');
      assert.equal(shelfOf() - shelfBefore, 8, 'destination stock gained all eight cells exactly once');
      const walletAfterFinish = t.state.player.credits;
      assert.equal(walletAfterFinish, startCredits - purchases + proceeds + 760 - netService,
        'wallet = start - purchases + sale + reward - net service');
      // Leave and save again: the settled route persists.
      await t.reload();
      assert.equal(t.state.player.credits, walletAfterFinish, 'wallet persists across the final save');
      assert.equal(t.state.player.cargo.items[CELL], 1, 'free cell persists across the final save');
      assert.equal(t.state.missions.active.some((row) => row.id === m.id), false, 'the completed contract stays closed');
      return { wallet: walletAfterFinish, fuel: t.state.fuel.current, purchases, proceeds, netService };
    } finally { t.close(); }
  }
  const uninterrupted = await runArm('none');
  const early = await runArm('early');
  const late = await runArm('late');
  const mid = await runArm('mid');
  assert.deepEqual(early, uninterrupted, 'early restore arm settles identically');
  assert.deepEqual(late, uninterrupted, 'late restore arm settles identically');
  assert.deepEqual(mid, uninterrupted, 'mid restore arm settles identically');
});
test('D4: a booked pump owns its room — decant takes only whole cells in the unreserved remainder', async () => {
  const t = boot();
  try {
    t.accept();
    assert.equal(addCargo(t.state, CELL, 3), 3, '8 sealed cells plus 3 free');
    assert.equal(t.yard.enqueuePlayerJob({ type: 'refuel', units: 40, stationId: 'station_helios' }), true, 'the pump books 40 units of the tank');
    const quote = decantQuote(t.state);
    assert.equal(quote.ok, true);
    assert.equal(quote.cells, 2, 'quote names the two whole cells that fit the unreserved 60');
    const r = t.yard.decantFuelCells();
    assert.equal(r.cells, 2, 'the verb moves exactly what the quote named');
    assert.equal(r.units, 48);
    assert.equal(t.state.fuel.current, 48);
    assert.equal(t.state.player.cargo.items[CELL], 9, '8 sealed remain plus 1 free');
    assert.equal(t.state.missions.active[0].params.sealedRemaining, 8, 'sealed cells never decanted');
    const again = t.yard.decantFuelCells();
    assert.equal(again.ok, false, 'a second request sees the first debit and the pump reservation');
    assert.equal(again.reason, 'tank_full');
    assert.equal(t.state.fuel.current, 48, 'the refusal burns nothing');
    await t.reload();
    const afterReload = t.yard.decantFuelCells();
    assert.equal(afterReload.ok, false, 'the pump reservation survives Continue');
    assert.equal(afterReload.reason, 'tank_full');
    assert.equal(t.state.fuel.current, 48);
    assert.equal(t.state.player.cargo.items[CELL], 9);
  } finally { t.close(); }
});
test('A2: a changed quantity under one receipt id conflicts without moving stock', () => {
  const t = boot();
  try {
    const m = t.accept(), dest = m.destStationId;
    const econ = t.sim.registry.get('economy');
    econ.ensureMarket(dest);
    const shelf = () => shelfUnitsAt(t.state.economy.markets[dest][CELL], CELL, t.state.simTime);
    const before = shelf(), delivered = [];
    t.bus.on('cargo:delivered', p => delivered.push({ ...p }));
    t.state.world.currentSectorId = FIRST_TRADE_CONTRACT_DEST_SECTOR_ID;
    t.state.ui.dockedStationId = dest;
    assert.equal(t.m.deliverSealedPortion(m.id, 4).removed, 4);
    const payload = delivered[0];
    const conflict = econ.applyFreightDelivery({ ...payload, qty: 3 });
    assert.equal(conflict.ok, false);
    assert.equal(conflict.reason, 'receipt_conflict');
    assert.equal(shelf() - before, 4);
  } finally { t.close(); }
});

// D4 save-boundary sweep: public-envelope cuts at every stage this fixture reaches
// (before accepting, after accepting, in transit, at handover, after receipt,
// after cleanup). Each cut is compared against uninterrupted play and against a
// second independent restore into a fresh boot, on explicit durable keys only.
const D4_MISSING = '«missing»';
const d4Field = (obj, key) => (key in obj ? obj[key] : D4_MISSING);
function d4TradeDurable(t, mid) {
  const m = t.state.missions.active.find(x => x.id === mid);
  return {
    credits: t.state.player.credits,
    cargoCells: d4Field(t.state.player.cargo.items, CELL),
    // Fuel deliberately excluded: this fixture boots no world system, and
    // fuel's durable owner is the world save section (world serialize /
    // deserialize round-trip it in production boots). Asserting it here
    // would grade a section this fixture cannot reach (D4 card rule).
    simTime: t.state.simTime,
    missionActive: !!m,
    sealedRemaining: m ? d4Field(m.params, 'sealedRemaining') : D4_MISSING,
    sealedDelivered: m ? d4Field(m.params, 'sealedDelivered') : D4_MISSING,
    sealAccounted: m ? d4Field(m.params, 'sealAccounted') : D4_MISSING,
    qty: m ? d4Field(m.params, 'qty') : D4_MISSING,
    receipts: t.state.missions.receipts.filter(r => r.missionId === mid)
      .map(r => [r.outcome, d4Field(r, 'reason'), r.rewardCr, r.contractCargoRemoved]),
    completed: t.completed.map(r => r.missionId),
    decantedCount: t.decanted.length,
  };
}
function d4AssertDurableEqual(actual, expected, label) {
  for (const key of Object.keys(expected)) {
    const a = JSON.stringify(actual[key]), e = JSON.stringify(expected[key]);
    assert.equal(a, e, `D4 ${label}: first disagreement field=${key} expected=${e} actual=${a} (full expected=${JSON.stringify(expected)} actual=${JSON.stringify(actual)})`);
  }
}
const d4AtDest = (t) => {
  t.state.world.currentSectorId = FIRST_TRADE_CONTRACT_DEST_SECTOR_ID;
  t.state.ui.dockedStationId = FIRST_TRADE_CONTRACT_DEST_STATION_ID;
};
async function d4TradePrefix(t, cut) {
  t.state.simTime = 10;
  if (cut === 'beforeAccept') {
    const offer = buildFirstTradeOffer(4242);
    t.state.missions.boards.station_helios = { slots: [offer] };
    return null;
  }
  const mid = t.accept().id;
  if (cut === 'afterAccept') return mid;
  assert.equal(addCargo(t.state, CELL, 2), 2);
  if (cut === 'inTransit') { d4AtDest(t); assert.equal(t.m.deliverSealedPortion(mid, 3).removed, 3); }
  if (cut === 'atHandover') {
    d4AtDest(t);
    assert.equal(t.m.deliverSealedPortion(mid, 3).removed, 3);
    assert.equal(t.m.deliverSealedPortion(mid, 5).removed, 5);
  }
  if (cut === 'afterReceipt') t.deliver();
  if (cut === 'afterCleanup') {
    t.deliver();
    await t.reload();
    const r = t.yard.decantFuelCells();
    assert.equal(r.cells, 2);
    assert.equal(r.units, 48);
  }
  return mid;
}
function d4TradeSuffix(t, cut, midIn) {
  t.completed.length = 0;
  t.decanted.length = 0;
  let mid = midIn;
  if (mid == null) {
    const offer = t.state.missions.boards.station_helios.slots[0];
    assert.equal(t.m.acceptMission(offer.id), true);
    mid = t.state.missions.active.find(x => x.sourceOfferId === offer.id).id;
    assert.equal(addCargo(t.state, CELL, 2), 2);
  }
  const m = t.state.missions.active.find(x => x.id === mid);
  if (m) {
    d4AtDest(t);
    const rem = d4Field(m.params, 'sealedRemaining');
    if (typeof rem === 'number' && rem > 0) assert.equal(t.m.deliverSealedPortion(mid, rem).removed, rem);
    t.deliver();
  }
  if (cut === 'afterCleanup') assert.equal(t.yard.decantFuelCells().ok, false, 'cleanup suffix cannot decant twice');
  return mid;
}
const D4_TRADE_AT_CUT = {
  beforeAccept: { missionActive: false, cargoCells: D4_MISSING, credits: 20000 },
  afterAccept: { missionActive: true, sealedRemaining: 8, sealedDelivered: 0, cargoCells: 8 },
  inTransit: { missionActive: true, sealedRemaining: 5, sealedDelivered: 3, cargoCells: 7 },
  atHandover: { missionActive: true, sealedRemaining: 0, sealedDelivered: 8, cargoCells: 2 },
  afterReceipt: { missionActive: false, credits: 20760, receipts: [['completed', null, 760, 0]] },
  afterCleanup: { missionActive: false, credits: 20760, cargoCells: D4_MISSING },
};
for (const cut of Object.keys(D4_TRADE_AT_CUT)) {
  test(`D4 first-trade save-boundary sweep: ${cut} cut resumes to the uninterrupted durable result`, async (tc) => {
    let t = null, t2 = null;
    try {
      t = boot(tc);
      const saver = t.sim.registry.get('save');
      const mid0 = await d4TradePrefix(t, cut);
      const atCut = d4TradeDurable(t, mid0);
      for (const [k, v] of Object.entries(D4_TRADE_AT_CUT[cut]))
        assert.deepEqual(atCut[k], v, `${cut} at-cut durable field=${k}`);
      const env = JSON.parse(JSON.stringify(saver.serialize('quick')));
      const control = d4TradeDurable(t, d4TradeSuffix(t, cut, mid0));
      assert.equal(saver.loadEnvelope(JSON.parse(JSON.stringify(env)), 'quick'), true, `${cut}: same-sim envelope restore`);
      const resumed = d4TradeDurable(t, d4TradeSuffix(t, cut, mid0));
      d4AssertDurableEqual(resumed, control, `${cut} resumed`);
      t2 = boot(tc);
      const saver2 = t2.sim.registry.get('save');
      assert.equal(saver2.loadEnvelope(JSON.parse(JSON.stringify(env)), 'quick'), true, `${cut}: fresh-sim envelope restore`);
      const second = d4TradeDurable(t2, d4TradeSuffix(t2, cut, mid0));
      d4AssertDurableEqual(second, control, `${cut} second-restore`);
    } finally {
      t2?.close();
      t?.close();
    }
  });
}
