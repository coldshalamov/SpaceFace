// wayfinding-partial-fill-repeat-remainder.test.mjs
//
// A partial fill (sell 10, only 6 settle) stamps its 4-unit remainder; the market's own
// trade controls offer "Repeat remainder", one tap restores lot/side/quantity 4 without
// touching settlement, and a moved quote is named as needing a requote. Driven through a
// real economy.execute() clamp, as in pb-wire-trade.test.mjs.

import test from 'node:test';
import assert from 'node:assert/strict';

import { economy } from '../src/systems/economy.js';
import { latestTradeReceipt } from '../src/ui/sim/tradeTruth.js';
import {
  tradeClearedReceipt, takeRepeatRemainder,
  MARKET_REPEAT_REMAINDER_KEY, TRADE_EXPECTATION_KEY,
} from '../src/ui/station/tradeReceipt.js';
import { marketTradeHtml } from '../src/ui/views/marketPresentation.js';
import { applyRepeatRemainder, marketRepeatRemainderOffer } from '../src/ui/station/screens/market.js';
import { bindStationMarkup } from '../src/ui/station/stationBindingMap.js';

const CMDTY = 'cmdty_ore_iron';
const STATION = 'station_test';

function makeState({ holdQty = 6 } = {}) {
  return {
    meta: { seed: 4242 },
    simTime: 420,
    playerId: 1,
    player: {
      credits: 5000,
      cargo: { items: holdQty ? { [CMDTY]: holdQty } : {}, capVolume: 40, capMass: 60, usedVolume: 0 },
      stats: {},
      tradeLedger: [],
      tradeLots: {},
    },
    world: { currentSectorId: 'sector_helios_prime' },
    ui: { dockedStationId: STATION, trackedMissionId: null },
    missions: { active: [] },
    story: { persistentCargo: [] },
    economy: { markets: { [STATION]: { [CMDTY]: { stock: 20 } } } },
  };
}

function makeEconomy(state, emitted) {
  return {
    ...economy,
    state,
    bus: { emit: (name, payload) => emitted.push({ name, payload }) },
    quote(_stationId, _commodityId, side, qty) {
      return { ok: true, side, qty, total: qty * 10, priceImpactPct: 0 };
    },
    registryGet() { return null; },
    grantCredits(total) { state.player.credits += total; },
    chargeCredits(total) { state.player.credits -= total; },
    recomputeLivePrices() {},
    recordLivePriceHistory() {},
    snapshotIntel() {},
  };
}

function stampExpectation(state, { qty, side = 'sell', total = null, stationId = STATION }) {
  const lastReceipt = latestTradeReceipt(state);
  state.ui[TRADE_EXPECTATION_KEY] = {
    commodityId: CMDTY, side, qty, total, stationId,
    afterSequence: lastReceipt ? lastReceipt.tradeSequence : 0,
    atSimTime: Number(state.simTime) || 0,
  };
}

function settlePartial({ expectedTotal = 100 } = {}) {
  const state = makeState({ holdQty: 6 });
  const emitted = [];
  const system = makeEconomy(state, emitted);
  stampExpectation(state, { qty: 10, side: 'sell', total: expectedTotal });
  const res = system.execute(STATION, CMDTY, 'sell', 10);
  assert.equal(res.ok, true);
  assert.equal(res.qty, 6, 'the economy settled 6 of the confirmed 10');
  const payload = emitted.filter((e) => e.name === 'economy:tradeCompleted').pop().payload;
  return { state, system, receipt: tradeClearedReceipt(state, payload) };
}

test('partial fill: receipt names the remainder and stamps it for the trade controls', () => {
  const { state, receipt } = settlePartial();
  assert.equal(receipt.line, 'Sold 6 of the 10 you asked for');
  assert.match(receipt.detail, /4 units unfilled — Repeat remainder to retry/);
  assert.doesNotMatch(receipt.detail, /requote/, 'settled at the confirmed unit price: no requote caveat');
  assert.deepEqual(receipt.repeatRemainder, {
    commodityId: CMDTY, side: 'sell', qty: 4,
    requestedQty: 10, executedQty: 6, expectedTotal: 100,
    stationId: STATION, intentId: null,
  });
  const slot = takeRepeatRemainder(state);
  assert.equal(slot.qty, 4);
  assert.equal(takeRepeatRemainder(state), null, 'the offer is consumed exactly once');
});

test('partial fill at a moved price: the receipt says a requote is needed', () => {
  const { receipt } = settlePartial({ expectedTotal: 200 });
  assert.match(receipt.detail, /price moved, so a requote is needed before retrying/);
  assert.equal(receipt.repeatRemainder.qty, 4);
});

test('full fill stamps no remainder and supersedes a stale offer for the lot', () => {
  const state = makeState({ holdQty: 10 });
  const emitted = [];
  state.ui[MARKET_REPEAT_REMAINDER_KEY] = {
    commodityId: CMDTY, side: 'sell', qty: 4, requestedQty: 10, executedQty: 6,
    expectedTotal: 100, stationId: STATION, intentId: null,
  };
  stampExpectation(state, { qty: 10, side: 'sell', total: 100 });
  makeEconomy(state, emitted).execute(STATION, CMDTY, 'sell', 10);
  const payload = emitted.filter((e) => e.name === 'economy:tradeCompleted').pop().payload;
  const receipt = tradeClearedReceipt(state, payload);
  assert.equal(receipt.repeatRemainder, undefined);
  assert.equal(state.ui[MARKET_REPEAT_REMAINDER_KEY], null);
});

test('the verb shows only for the stamped lot, side and berth, and never while pending', () => {
  const slot = { commodityId: CMDTY, side: 'sell', qty: 4, stationId: STATION };
  assert.deepEqual(
    marketRepeatRemainderOffer(slot, { selectedId: CMDTY, mode: 'sell', stationId: STATION }),
    { commodityId: CMDTY, side: 'sell', qty: 4 },
  );
  assert.equal(marketRepeatRemainderOffer(slot, { selectedId: 'cmdty_water', mode: 'sell', stationId: STATION }), null);
  assert.equal(marketRepeatRemainderOffer(slot, { selectedId: CMDTY, mode: 'buy', stationId: STATION }), null);
  assert.equal(marketRepeatRemainderOffer(slot, { selectedId: CMDTY, mode: 'sell', stationId: 'station_elsewhere' }), null);
  assert.equal(marketRepeatRemainderOffer(slot, { selectedId: CMDTY, mode: 'sell', stationId: STATION, pending: true }), null);
  assert.equal(marketRepeatRemainderOffer(null, { selectedId: CMDTY, mode: 'sell', stationId: STATION }), null);
});

test('one tap restores 4 into the controls and leaves settlement untouched', () => {
  const { state, receipt } = settlePartial();
  const creditsBefore = state.player.credits;
  const heldBefore = state.player.cargo.items[CMDTY] || 0;
  const slot = takeRepeatRemainder(state);
  const applied = applyRepeatRemainder(slot, {
    stationId: STATION,
    freshQuote: { ok: true, partial: false, commodityId: CMDTY, side: 'sell', qty: 4, total: 40 },
  });
  assert.deepEqual(
    { selectedId: applied.selectedId, side: applied.side, qty: applied.qty },
    { selectedId: CMDTY, side: 'sell', qty: 4 },
  );
  assert.equal(applied.expectedRemainderTotal, 40, 'its share of the confirmed 100 cr for 10');
  assert.equal(applied.requoteRequired, false);
  assert.equal(state.player.credits, creditsBefore, 'choosing the verb moves no credits');
  assert.equal(state.player.cargo.items[CMDTY] || 0, heldBefore, 'choosing the verb moves no cargo');

  // The live controls then carry the restored quantity and the verb itself.
  const html = marketTradeHtml({
    mode: applied.side, qty: applied.qty, canAct: true, receiptHtml: '',
    totalLabel: 'Sale proceeds', totalText: '40 cr', note: '', limit: 10,
    repeatRemainder: { commodityId: CMDTY, side: 'sell', qty: 4 },
  });
  assert.match(html, /data-repeat-remainder="1"/);
  assert.match(html, /Repeat remainder \(4\)/);
  assert.match(html, /value="4"/, 'the quantity control reads the restored 4');
  const plain = marketTradeHtml({
    mode: 'sell', qty: 6, canAct: true, receiptHtml: '', totalLabel: 'Sale proceeds', totalText: '', note: '', limit: 10,
  });
  assert.doesNotMatch(plain, /data-repeat-remainder/, 'no partial, no verb');
});

test('a part-filled lot draws a Repeat remainder key the station binder can label', () => {
  const { state } = settlePartial();
  // The live market reads the stamped slot straight off the ui key (market.js full render);
  // the offer is the same value marketTradeHtml receives there.
  const offer = marketRepeatRemainderOffer(state.ui[MARKET_REPEAT_REMAINDER_KEY], {
    selectedId: CMDTY, mode: 'sell', stationId: STATION,
  });
  assert.deepEqual(offer, { commodityId: CMDTY, side: 'sell', qty: 4 });
  const bound = bindStationMarkup(marketTradeHtml({
    mode: 'sell', qty: offer.qty, canAct: true, receiptHtml: '',
    totalLabel: 'Sale proceeds', totalText: '40 cr', note: '', limit: 10,
    repeatRemainder: offer,
  }));
  const button = /<button[^>]*data-repeat-remainder="1"[^>]*>/.exec(bound);
  assert.ok(button, 'the repeat key must ship in the trade console');
  assert.match(button[0], /data-station-control="repeat-remainder"/, 'the binder labels it instead of throwing');
  assert.match(button[0], /data-control-label="Repeat remainder"/);
  // The verifier's direct case: the same markup, no receipt, still binds.
  assert.doesNotThrow(() => bindStationMarkup(marketTradeHtml({
    mode: 'buy', qty: 4, canAct: true, receiptHtml: '', repeatRemainder: { qty: 4 },
  })));
});

test('a changed quote requires a requote; a dead quote does too', () => {
  const slot = {
    commodityId: CMDTY, side: 'sell', qty: 4, requestedQty: 10, executedQty: 6,
    expectedTotal: 100, stationId: STATION, intentId: null,
  };
  const moved = applyRepeatRemainder(slot, {
    stationId: STATION,
    freshQuote: { ok: true, partial: false, commodityId: CMDTY, side: 'sell', qty: 4, total: 48 },
  });
  assert.equal(moved.qty, 4, 'quantity still restores');
  assert.equal(moved.requoteRequired, true, '48 cr is not the confirmed 40 cr share');
  const dead = applyRepeatRemainder(slot, {
    stationId: STATION,
    freshQuote: { ok: true, partial: true, commodityId: CMDTY, side: 'sell', qty: 2, total: 20 },
  });
  assert.equal(dead.requoteRequired, true);
  assert.equal(applyRepeatRemainder(slot, { stationId: 'station_elsewhere', freshQuote: null }), null);
  assert.equal(applyRepeatRemainder(null, { stationId: STATION }), null);
});
