import assert from 'node:assert/strict';
import test from 'node:test';

import { economy, TRADE_LEDGER_MAX } from '../src/systems/economy.js';
import { createSimulation } from '../src/core/sim.js';
import { appendDent } from '../src/economy/marketModel.js';
import { COMMITTED_INTENTS_CAP } from '../src/systems/cargoCustody.js';
import { TALLY_THREE } from '../src/data/tallyThree.js';
import { save } from '../src/save/saveSystem.js';

function makeState(seed = 0x47a) {
  return {
    meta: { seed },
    simTime: 420,
    player: {
      cargo: { items: {}, capVolume: 40, capMass: 60 },
      stats: {},
      tradeLedger: [],
      tradeLots: {},
    },
  };
}

function makeEconomy(state, emitted = []) {
  return {
    ...economy,
    state,
    bus: { emit: (name, payload) => emitted.push({ name, payload }) },
    snapshotIntel() {},
  };
}

function record(system, state, overrides = {}) {
  return system.recordTradeLedger(
    state,
    overrides.stationId || 'station_helios',
    overrides.commodityId || 'cmdty_ore_iron',
    overrides.side || 'buy',
    overrides.qty || 2,
    overrides.unitAvg || 25,
    overrides.total || 50,
    { basePrice: 20 },
  );
}

test('identical same-tick trades receive distinct durable identities published on tradeCompleted', () => {
  const state = makeState();
  const emitted = [];
  const system = makeEconomy(state, emitted);

  system.afterTrade(state, 'station_helios', 'cmdty_ore_iron', 'buy', 2, 25, 50, 0, { basePrice: 20 }, null);
  system.afterTrade(state, 'station_helios', 'cmdty_ore_iron', 'buy', 2, 25, 50, 0, { basePrice: 20 }, null);

  const [newest, oldest] = state.player.tradeLedger;
  assert.equal(oldest.tradeSequence, 1);
  assert.equal(newest.tradeSequence, 2);
  assert.notEqual(newest.receiptId, oldest.receiptId);
  const events = emitted.filter((entry) => entry.name === 'economy:tradeCompleted');
  assert.deepEqual(events.map((entry) => entry.payload.receiptId), [oldest.receiptId, newest.receiptId]);
  assert.deepEqual(events.map((entry) => entry.payload.tradeSequence), [1, 2]);
});

test('sale receipt, progression stats, and trade event share the carried-lot cost basis', () => {
  const state = makeState();
  state.player.tradeLots.cmdty_ore_iron = [{ qty: 2, unit: 50 }];
  const emitted = [];
  const system = makeEconomy(state, emitted);

  const receipt = system.afterTrade(
    state,
    'station_helios',
    'cmdty_ore_iron',
    'sell',
    2,
    80,
    160,
    0,
    { basePrice: 20, legality: 'legal' },
  );

  assert.equal(receipt.profit, 60, 'profit uses the 50 CR carried lot, not the 20 CR base price');
  assert.equal(state.player.stats.lifetimeProfit, 60);
  assert.equal(state.player.stats.biggestSingleProfit, 60);
  assert.equal(state.player.stats.tradesCount, 1);
  assert.equal(state.player.tradeLots.cmdty_ore_iron.length, 0);
  const completed = emitted.find((entry) => entry.name === 'economy:tradeCompleted');
  assert.equal(completed.payload.profit, receipt.profit);
  assert.equal(completed.payload.receiptId, receipt.receiptId);
});

test('trade receipt history stays capped while its occurrence sequence remains monotonic', () => {
  const state = makeState();
  const system = makeEconomy(state);

  for (let i = 0; i < TRADE_LEDGER_MAX + 3; i++) record(system, state);

  assert.equal(state.player.tradeLedger.length, TRADE_LEDGER_MAX);
  assert.equal(state.player.tradeReceiptSeq, TRADE_LEDGER_MAX + 3);
  assert.deepEqual(
    state.player.tradeLedger.map((entry) => entry.tradeSequence),
    Array.from({ length: TRADE_LEDGER_MAX }, (_, index) => TRADE_LEDGER_MAX + 3 - index),
  );
  assert.equal(new Set(state.player.tradeLedger.map((entry) => entry.receiptId)).size, TRADE_LEDGER_MAX);
});

test('player save round-trip preserves receipt identity and deterministic next occurrence', () => {
  const state = makeState(0xabc);
  const system = makeEconomy(state);
  record(system, state);
  record(system, state);

  const saveOwner = { ...save, state };
  const playerPayload = JSON.parse(JSON.stringify(saveOwner._serializePlayer()));
  const controlPayload = JSON.parse(JSON.stringify(playerPayload));
  const restoredState = makeState(0xabc);
  const restoreOwner = { ...save, state: restoredState };
  restoreOwner._restorePlayer(playerPayload);

  assert.deepEqual(restoredState.player.tradeLedger, state.player.tradeLedger);
  assert.equal(restoredState.player.tradeReceiptSeq, 2);

  const restoredNext = record(makeEconomy(restoredState), restoredState);
  const controlState = makeState(0xabc);
  ({ ...save, state: controlState })._restorePlayer(controlPayload);
  const controlNext = record(makeEconomy(controlState), controlState);
  assert.equal(restoredNext.tradeSequence, 3);
  assert.equal(restoredNext.receiptId, controlNext.receiptId);
  assert.notEqual(restoredNext.receiptId, state.player.tradeLedger[0].receiptId);
});

// C3 — carried cost across a split sale: two units bought at 10 and three at
// 16, then three sold. FIFO cost is 36 (unit basis 12), the remainder keeps
// two units at 16, and a reload between the sales settles identically.
function buys(system, state) {
  system.afterTrade(state, 'station_helios', 'cmdty_ore_iron', 'buy', 2, 10, 20, 0, { basePrice: 20 }, null);
  system.afterTrade(state, 'station_helios', 'cmdty_ore_iron', 'buy', 3, 16, 48, 0, { basePrice: 20 }, null);
}
function sellThree(system, state, emitted) {
  return system.afterTrade(state, 'station_helios', 'cmdty_ore_iron', 'sell', 3, 20, 60, 0, { basePrice: 20, legality: 'legal' }, null);
}

test('C3: split sale consumes FIFO cost once and keeps the partially consumed head lot', () => {
  const state = makeState();
  const emitted = [];
  const system = makeEconomy(state, emitted);
  buys(system, state);
  const receipt = sellThree(system, state, emitted);
  assert.equal(receipt.buyUnit, 12, 'unit basis is the 36 CR FIFO cost over 3 units');
  assert.equal(receipt.profit, 24, '60 proceeds minus 36 carried cost');
  assert.equal(receipt.marginPerUnit, 8);
  assert.deepEqual(state.player.tradeLots.cmdty_ore_iron, [{ qty: 2, unit: 16 }], 'remainder keeps two units at 16');
  assert.equal(state.player.stats.lifetimeProfit, 24);
  assert.equal(state.player.stats.tradesCount, 3);
  const completed = emitted.filter((entry) => entry.name === 'economy:tradeCompleted').at(-1);
  assert.equal(completed.payload.profit, 24, 'the event carries the same consumed-once profit');
  assert.equal(completed.payload.receiptId, receipt.receiptId);
  // Recovered (lot-less) units settle last at the base-price fallback:
  // selling three more covers 2 x 16 from lots and 1 x 20 fallback = 52.
  const second = sellThree(system, state, emitted);
  assert.equal(second.profit, 8, 'fallback basis for the uncovered recovered unit');
  assert.equal(second.buyUnit, 17);
  assert.deepEqual(state.player.tradeLots.cmdty_ore_iron, []);
  assert.equal(state.player.stats.lifetimeProfit, 32);
});

test('C4: the committed-intents journal stays at cap after direct writes at 511/512/513/1024', () => {
  const sim = createSimulation({ seed: 4242, systems: [economy] });
  try {
    const { state } = sim;
    const econ = sim.registry.get('economy');
    state.player.credits = 1_000_000_000;
    state.mode = 'flight';
    econ.ensureMarket('station_ceres');
    const entry = state.economy.markets.station_ceres.cmdty_ore_iron;
    state.player.cargo.capVolume = 1e9;
    state.player.cargo.capMass = 1e9;
    state.player.cargo.slotCount = 100000;
    state.player.cargo.slots = [];
    // Direct journal inspection: read the persisted object itself, never via
    // ensureCommittedIntents, whose access-time bound would hide an excess
    // entry a writer left behind.
    const journalKeys = () => Object.keys(state.economy.committedIntents || {});
    const checkpoints = new Set([511, 512, 513, 1024]);
    for (let i = 1; i <= 1024; i++) {
      appendDent(entry, 'cmdty_ore_iron', state.simTime || 0, 500);
      const r = econ.execute('station_ceres', 'cmdty_ore_iron', 'buy', 1, { intentId: `c4-${i}` });
      assert.equal(r.ok, true, `write ${i} settles`);
      if (checkpoints.has(i)) {
        const keys = journalKeys();
        assert.equal(keys.length, Math.min(i, COMMITTED_INTENTS_CAP), `after ${i} writes the journal holds at cap`);
        assert.ok(keys.includes(`c4-${i}`), `after ${i} writes the newest receipt survives`);
        assert.equal(keys.includes('c4-1'), i <= COMMITTED_INTENTS_CAP, `after ${i} writes the oldest receipt ${i <= COMMITTED_INTENTS_CAP ? 'survives' : 'is shed'}`);
      }
    }
    assert.equal(state.player.tradeReceiptSeq, 1024, 'next occurrence stays monotonic past the cap');
    assert.equal(state.player.tradeLedger.length, TRADE_LEDGER_MAX, 'receipt history stays capped');
    const newestRetry = econ.execute('station_ceres', 'cmdty_ore_iron', 'buy', 1, { intentId: 'c4-1024' });
    assert.equal(newestRetry.duplicate, true, 'the newest receipt still retries as a duplicate');
    const fresh = econ.execute('station_ceres', 'cmdty_ore_iron', 'buy', 1, { intentId: 'c4-fresh' });
    assert.equal(fresh.ok, true, 'a fresh trade still accepts past the cap');
    assert.equal(journalKeys().length, COMMITTED_INTENTS_CAP, 'journal remains bounded after the fresh write');
    // Save/load: the persisted journal round-trips bounded, newest intact.
    state.economy.committedIntents = JSON.parse(JSON.stringify(state.economy.committedIntents));
    assert.equal(journalKeys().length, COMMITTED_INTENTS_CAP);
    assert.ok(journalKeys().includes('c4-fresh'));
    const afterLoad = econ.execute('station_ceres', 'cmdty_ore_iron', 'buy', 1, { intentId: 'c4-fresh' });
    assert.equal(afterLoad.duplicate, true, 'newest retry still dedupes after load');
  } finally { sim.dispose(); }
});

test('E3: a long lot queue keeps its partially consumed head after one front trim', () => {
  const state = makeState();
  const system = makeEconomy(state);
  const lots = { cmdty_ore_iron: Array.from({ length: 5000 }, () => ({ qty: 1, unit: 10 })) };
  lots.cmdty_ore_iron.push({ qty: 4, unit: 30 });
  const basis = system.consumeTradeLots(lots, 'cmdty_ore_iron', 5002, { basePrice: 20 });
  assert.equal(Math.round(basis * 5002), 5000 * 10 + 2 * 30, 'FIFO cost over the long queue');
  assert.deepEqual(lots.cmdty_ore_iron, [{ qty: 2, unit: 30 }], 'the partial head lot survives the trim');
  const again = system.consumeTradeLots(lots, 'cmdty_ore_iron', 10, { basePrice: 20 });
  assert.equal(again, (2 * 30 + 8 * 20) / 10, 'fallback covers units past the lots');
  assert.deepEqual(lots.cmdty_ore_iron, []);
});

test('C4b: the single-key settlement writers also trim the journal at cap', () => {
  const fill = (state) => {
    state.economy = { markets: {} };
    state.economy.committedIntents = {};
    for (let i = 1; i <= COMMITTED_INTENTS_CAP; i++) state.economy.committedIntents[`c4-fill-${i}`] = { result: { ok: true } };
  };
  // Breakwater first-award settlement against a stubbed feature owner.
  {
    const state = makeState();
    state.player.credits = 0;
    state.player.stats = {};
    fill(state);
    const system = makeEconomy(state);
    system.registryGet = () => ({
      payoutAuthorization: (kind, sourceId) => ({ key: `breakwater:first:${kind}`, amount: 90, sourceId }),
      acceptPayout: () => true,
      payoutAlreadyAccepted: () => true,
    });
    const r = system.settleBreakwaterReceipt('scrap', 'src-1');
    assert.equal(r.ok, true, 'breakwater settlement lands');
    const keys = Object.keys(state.economy.committedIntents);
    assert.equal(keys.length, COMMITTED_INTENTS_CAP, 'journal stays at cap after the breakwater write');
    assert.ok(keys.includes('breakwater:first:scrap'), 'the new receipt survives');
    assert.ok(!keys.includes('c4-fill-1'), 'the oldest receipt sheds');
  }
  // Tally-three delivery settlement against the canonical source delivery.
  {
    const state = makeState();
    state.player.credits = 0;
    state.player.stats = {};
    fill(state);
    const receipt = {
      receiptId: 'tally-three:' + TALLY_THREE.worldRecordId,
      worldRecordId: TALLY_THREE.worldRecordId,
      stationId: 'station_ceres', commodityId: 'cmdty_ore_iron', qty: 2, quoteCr: 40,
    };
    state.salvage = { sources: { [TALLY_THREE.sourceKey]: { delivery: receipt } } };
    const system = makeEconomy(state);
    const r = system.settleTallyThreeDelivery(JSON.parse(JSON.stringify(receipt)));
    assert.equal(r.ok, true, 'tally-three settlement lands');
    const keys = Object.keys(state.economy.committedIntents);
    assert.equal(keys.length, COMMITTED_INTENTS_CAP, 'journal stays at cap after the tally write');
    assert.ok(keys.includes(receipt.receiptId), 'the tally receipt survives');
    assert.ok(!keys.includes('c4-fill-1'), 'the oldest receipt sheds');
  }
});

test('C3: reload between buy and sell settles the split sale identically', () => {
  const direct = makeState(0x47a);
  const directEmitted = [];
  const directSystem = makeEconomy(direct, directEmitted);
  buys(directSystem, direct);
  const directReceipt = sellThree(directSystem, direct, directEmitted);

  const armed = makeState(0x47a);
  const armedSystem = makeEconomy(armed);
  buys(armedSystem, armed);
  const payload = JSON.parse(JSON.stringify({ ...save, state: armed }._serializePlayer()));
  const resumed = makeState(0x47a);
  ({ ...save, state: resumed })._restorePlayer(payload);
  const resumedEmitted = [];
  const resumedSystem = makeEconomy(resumed, resumedEmitted);
  const resumedReceipt = sellThree(resumedSystem, resumed, resumedEmitted);

  assert.deepEqual(resumedReceipt, directReceipt, 'same receipt after reload');
  assert.deepEqual(resumed.player.tradeLots, direct.player.tradeLots, 'same carried remainder after reload');
  assert.deepEqual(resumed.player.tradeLedger, direct.player.tradeLedger, 'same ledger after reload');
  assert.deepEqual(
    resumedEmitted.filter((entry) => entry.name === 'economy:tradeCompleted').at(-1)?.payload,
    directEmitted.filter((entry) => entry.name === 'economy:tradeCompleted').at(-1)?.payload,
    'same completion event after reload');
});
