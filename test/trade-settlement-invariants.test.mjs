// §1.8 trade-slice settlement invariants over the real quote/execute/cargo path.
// A maturity-pass sweep: displayed price equals charged price, the hold never
// overflows or goes negative, refused trades move nothing, and one settlement
// emits exactly one tradeCompleted. Focused complements (stale-quote binding,
// custody intent replay, partial-fill receipts) live in inf-084-stale-quote,
// pq-177-06-cargo-custody, nxi-102-106-quote-accepts-capacity and
// nxi-106-partial-fill-receipt.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createSimulation } from '../src/core/sim.js';
import { economy } from '../src/systems/economy.js';
import { COMMODITIES } from '../src/data/commodities.js';
import { appendDent, shelfUnitsAt } from '../src/economy/marketModel.js';
import { addCargo } from '../src/systems/cargo.js';
import { SECTORS } from '../src/data/sectors.js';

function boot(seed = 4242) {
  const sim = createSimulation({ seed, systems: [economy] });
  const { state, bus } = sim;
  state.player.credits = 1_000_000;
  state.mode = 'flight';
  const econ = sim.registry.get('economy');
  for (const sec of SECTORS) econ.populateSector({ sectorId: sec.id });
  const events = [];
  bus.on('economy:tradeCompleted', (p) => events.push(p));
  return { sim, state, bus, econ, events };
}

test('every listed market settles buys and sells at exactly the quoted total, once', () => {
  const { sim, state, econ, events } = boot();
  const cargo = state.player.cargo;
  let buys = 0;
  let sells = 0;
  outer: for (const sid of Object.keys(state.economy.markets)) {
    for (const cid of Object.keys(state.economy.markets[sid])) {
      const entry = state.economy.markets[sid][cid];
      for (const qty of [1, 2, 7]) {
        const q = econ.quote(sid, cid, 'buy', qty);
        if (!q.ok) continue;
        const credits0 = state.player.credits;
        const ev0 = events.length;
        const r = econ.execute(sid, cid, 'buy', qty, { expectedTotal: q.total });
        if (!r.ok) continue;
        buys++;
        assert.ok(Number.isInteger(r.total) && r.total >= 0, `buy total integer (${sid} ${cid} x${qty})`);
        assert.equal(credits0 - state.player.credits, r.total,
          `charged == settled total (${sid} ${cid} x${qty})`);
        assert.ok(credits0 - state.player.credits <= q.total,
          `charged <= quoted (${sid} ${cid} x${qty}: ${q.total})`);
        assert.ok(cargo.usedVolume <= cargo.capVolume + 1e-9, 'hold never over cap');
        assert.ok(entry.stock >= 1, `stock floor 1 after buy (${sid} ${cid})`);
        assert.equal(events.length, ev0 + 1, 'exactly one tradeCompleted per buy');
        const ev = events[events.length - 1];
        assert.equal(ev.qty, r.qty); assert.equal(ev.total, r.total);
        assert.ok(Number.isInteger(cargo.items[cid] || 0) && (cargo.items[cid] || 0) >= 0);

        const held = cargo.items[cid] || 0;
        if (held <= 0) continue;
        const qs = econ.quote(sid, cid, 'sell', held);
        const c0 = state.player.credits;
        const evs0 = events.length;
        const rs = econ.execute(sid, cid, 'sell', held, { expectedTotal: qs.ok ? qs.total : undefined });
        if (!rs.ok) continue;
        sells++;
        assert.equal(state.player.credits - c0, rs.total,
          `granted == settled total (${sid} ${cid} x${held})`);
        assert.ok(qs.ok && rs.total >= qs.total, 'sell settles at or above the quote');
        assert.ok((cargo.items[cid] || 0) >= 0, 'cargo never negative after sell');
        assert.ok(cargo.usedVolume >= -1e-9, 'usedVolume never negative');
        assert.equal(events.length, evs0 + 1, 'exactly one tradeCompleted per sell');
      }
      if (buys > 200) break outer;
    }
  }
  assert.ok(buys > 150 && sells > 150, `sweep covered real markets (${buys} buys / ${sells} sells)`);
  sim.dispose();
});

test('malformed quantities refuse and mutate neither credits, cargo, nor stock', () => {
  const { sim, state, econ } = boot();
  const sid = 'station_ceres'; const cid = 'cmdty_ore_iron';
  const snap = () => JSON.stringify([state.player.credits, state.player.cargo, state.economy.markets[sid][cid].stock]);
  const before = snap();
  for (const qty of [0, -3, NaN, Infinity, 0.5, '4', {}, null, undefined, 1e9]) {
    const r = econ.execute(sid, cid, 'buy', qty);
    assert.equal(r.ok, false, `buy qty=${String(qty)} refused`);
    assert.equal(snap(), before, `buy qty=${String(qty)} moved nothing`);
    const rs = econ.execute(sid, cid, 'sell', qty);
    assert.equal(rs.ok, false, `sell qty=${String(qty)} refused`);
    assert.equal(snap(), before, `sell qty=${String(qty)} moved nothing`);
  }
  sim.dispose();
});

test('a repeated commit under one intent id charges and loads exactly once', () => {
  const { sim, state, econ, events } = boot();
  const sid = 'station_ceres'; const cid = 'cmdty_ore_iron';
  const credits0 = state.player.credits;
  const r1 = econ.execute(sid, cid, 'buy', 3, { intentId: 'dup-click-1' });
  const r2 = econ.execute(sid, cid, 'buy', 3, { intentId: 'dup-click-1' });
  assert.equal(r1.ok, true);
  assert.equal(r2.ok, true); assert.equal(r2.duplicate, true);
  assert.equal(r2.total, r1.total, 'replay republishes the same receipt');
  assert.equal(state.player.cargo.items[cid], 3, 'cargo settled once');
  assert.equal(credits0 - state.player.credits, r1.total, 'credits charged once');
  assert.equal(events.length, 1, 'one tradeCompleted for the pair');
  sim.dispose();
});

test('a fractional-volume commodity fills to the cap boundary without overflow', () => {
  const { sim, state, econ } = boot();
  let found = null;
  outer: for (const sid of Object.keys(state.economy.markets)) {
    for (const cid of Object.keys(state.economy.markets[sid])) {
      const def = COMMODITIES.find((c) => c.id === cid);
      if (def && def.volPerU === 0.8) { found = { sid, cid }; break outer; }
    }
  }
  assert.ok(found, 'fixture has a 0.8-volume commodity on some market');
  // R22 / CARGO-BUILD-1: slots are the only admission cap (20 ordinary units per slot); pre-fill
  // the single slot to 15 so only 5 more whole units fit before the bag hits its cap boundary.
  state.player.cargo.slotCount = 1;
  state.player.cargo.slots = [{ commodityId: found.cid, qty: 15 }];
  state.player.cargo.items = { [found.cid]: 15 };
  state.player.cargo.capVolume = 16.0; // 20 units at 0.8/u
  state.player.cargo.usedVolume = 12.0;
  const r = econ.execute(found.sid, found.cid, 'buy', 8);
  assert.equal(r.ok, true);
  assert.equal(r.qty, 5, 'partial fill takes the whole units that fit in the remaining slot capacity');
  assert.ok(state.player.cargo.usedVolume <= 16.0 + 1e-9, 'no overflow past the cap');
  sim.dispose();
});

test('a non-finite hold cache refuses the trade instead of reporting a phantom settle', () => {
  const { sim, state, econ, events } = boot();
  const sid = 'station_ceres'; const cid = 'cmdty_ore_iron';
  const entry = state.economy.markets[sid][cid];
  const stock0 = entry.stock;
  const credits0 = state.player.credits;
  // R22 / CARGO-BUILD-1: corrupt the slot bag bound alongside capVolume (an over-cap hold with
  // more stacks than slotCount must fail closed and refuse the buy).
  state.player.cargo.capVolume = NaN;
  state.player.cargo.slotCount = 1;
  state.player.cargo.slots = [{ commodityId: 'cmdty_ice_water', qty: 1 }, { commodityId: 'cmdty_ice_water', qty: 1 }];
  const r = econ.execute(sid, cid, 'buy', 3);
  assert.equal(r.ok, false, 'refused, never a phantom ok:true');
  assert.equal(r.reason, 'cargo_full');
  assert.deepEqual(state.player.cargo.items[cid] || 0, 0, 'nothing loaded');
  assert.equal(state.player.credits, credits0, 'nothing charged');
  assert.equal(entry.stock, stock0, 'market stock untouched');
  assert.equal(events.length, 0, 'no tradeCompleted');
  state.player.cargo.slotCount = 8;
  state.player.cargo.slots = [];
  assert.ok(econ.quote(sid, cid, 'buy', 1).ok, 'the listing stays tradeable after the refusal');
  sim.dispose();
});

test('C2: a full-only buy whose funds dropped to one unit refuses with no mutation', () => {
  const { sim, state, econ, events } = boot();
  const sid = 'station_ceres'; const cid = 'cmdty_ore_iron';
  const entry = state.economy.markets[sid][cid];
  const q2 = econ.quote(sid, cid, 'buy', 2);
  const q1 = econ.quote(sid, cid, 'buy', 1);
  assert.ok(q2.ok && q1.ok);
  // Settlement state is credits + hold + dents; the raw stock field is
  // normalized to the live shelf by the quote path even on refusal.
  const snap = () => JSON.stringify([state.player.credits, state.player.cargo.items, entry.dents]);
  state.player.credits = q1.total; // covers one unit, not the quoted two
  const before = snap();
  const refused = econ.execute(sid, cid, 'buy', 2, { expectedTotal: q2.total, requireFullQuantity: true, intentId: 'c2-full-buy' });
  assert.equal(refused.ok, false, 'full-only request refuses when only one unit is affordable');
  assert.equal(snap(), before, 'the refusal mutates nothing');
  assert.equal(events.length, 0);
  // Funds never partially fill: the wallet refuses outright. A legal partial
  // comes from the shelf clamp instead — drop the shelf to two units so a
  // two-unit buy can only accept one (the shelf floor keeps one unit home).
  state.player.credits = 1_000_000;
  const t = state.simTime || 0;
  appendDent(entry, cid, t, 2 - shelfUnitsAt(entry, cid, t));
  assert.equal(shelfUnitsAt(entry, cid, t), 2);
  const shelfBefore = snap();
  const shelfRefused = econ.execute(sid, cid, 'buy', 2, { expectedTotal: q2.total, requireFullQuantity: true, intentId: 'c2-shelf-full' });
  assert.equal(shelfRefused.ok, false, 'full-only buy refuses when the shelf dropped to one unit of room');
  assert.equal(shelfRefused.reason, 'load_changed');
  assert.equal(snap(), shelfBefore, 'the shelf refusal mutates nothing');
  const q1Now = econ.quote(sid, cid, 'buy', 1);
  const partial = econ.execute(sid, cid, 'buy', 2, { expectedTotal: q2.total, intentId: 'c2-part-buy' });
  assert.equal(partial.ok, true, 'without the full-only term the clamped partial settles');
  assert.equal(partial.qty, 1);
  assert.equal(partial.total, q1Now.total, 'charged exactly the accepted quantity at quoted terms');
  assert.equal(state.player.cargo.items[cid], 1);
  sim.dispose();
});

test('C2: a full-only sell short of the quoted quantity refuses; a quoted partial settles exactly', () => {
  const { sim, state, econ, events } = boot();
  const sid = 'station_ceres'; const cid = 'cmdty_ore_iron';
  const entry = state.economy.markets[sid][cid];
  assert.equal(addCargo(state, cid, 1), 1, 'only one sellable unit aboard');
  const q2 = econ.quote(sid, cid, 'sell', 2);
  const q1 = econ.quote(sid, cid, 'sell', 1);
  assert.ok(q2.ok && q1.ok);
  const snap = () => JSON.stringify([state.player.credits, state.player.cargo.items, entry.stock, entry.dents]);
  const before = snap();
  const refused = econ.execute(sid, cid, 'sell', 2, { expectedTotal: q2.total, requireFullQuantity: true, intentId: 'c2-full-sell' });
  assert.equal(refused.ok, false, 'full-only sell refuses when the hold dropped to one');
  assert.equal(snap(), before, 'the refusal mutates nothing');
  assert.equal(events.length, 0);
  const partial = econ.execute(sid, cid, 'sell', 1, { expectedTotal: q1.total, intentId: 'c2-part-sell' });
  assert.equal(partial.ok, true);
  assert.equal(partial.qty, 1);
  assert.equal(partial.total, q1.total, 'charged exactly the quoted partial terms');
  sim.dispose();
});

test('C2: price moved against the quote refuses; intent replay is exact and conflicts are rejected', () => {
  const { sim, state, econ, events } = boot();
  const sid = 'station_ceres'; const cid = 'cmdty_ore_iron';
  const entry = state.economy.markets[sid][cid];
  assert.equal(addCargo(state, cid, 2), 2);
  const q2 = econ.quote(sid, cid, 'sell', 2);
  assert.ok(q2.ok);
  // Flood the shelf so the live sell total falls below the quoted terms.
  appendDent(entry, cid, state.simTime || 0, 80);
  const moved = econ.execute(sid, cid, 'sell', 2, { expectedTotal: q2.total, intentId: 'c2-moved' });
  assert.equal(moved.ok, false);
  assert.equal(moved.reason, 'price_changed');
  assert.equal(state.player.cargo.items[cid], 2, 'nothing sold at moved prices');
  // Intent identity: same payload replays the receipt, changed payload conflicts,
  // a distinct intent in the same moment still settles.
  const q1 = econ.quote(sid, cid, 'sell', 1);
  const first = econ.execute(sid, cid, 'sell', 1, { expectedTotal: q1.total, intentId: 'c2-intent' });
  assert.equal(first.ok, true);
  const eventsAfterFirst = events.length;
  const replay = econ.execute(sid, cid, 'sell', 1, { expectedTotal: q1.total, intentId: 'c2-intent' });
  assert.equal(replay.duplicate, true);
  assert.equal(replay.total, first.total);
  assert.equal(events.length, eventsAfterFirst, 'replay emits no second settlement');
  assert.equal(econ.execute(sid, cid, 'sell', 2, { intentId: 'c2-intent' }).reason, 'intent_conflict', 'changed quantity under one intent conflicts');
  assert.equal(econ.execute(sid, cid, 'buy', 1, { intentId: 'c2-intent' }).reason, 'intent_conflict', 'changed side under one intent conflicts');
  const q1b = econ.quote(sid, cid, 'sell', 1);
  const distinct = econ.execute(sid, cid, 'sell', 1, { expectedTotal: q1b.total, intentId: 'c2-intent-2' });
  assert.equal(distinct.ok, true, 'a distinct intent settles independently');
  sim.dispose();
});

test('repeated buy/sell cycles leave no usedVolume drift', () => {
  const { sim, state, econ } = boot();
  const sid = 'station_ceres'; const cid = 'cmdty_ice_water';
  for (let i = 0; i < 50; i++) {
    econ.execute(sid, cid, 'buy', 7);
    econ.execute(sid, cid, 'sell', state.player.cargo.items[cid] || 0);
  }
  assert.ok(Math.abs(state.player.cargo.usedVolume) < 1e-6,
    `usedVolume returns to ~0 (got ${state.player.cargo.usedVolume})`);
  assert.equal(state.player.cargo.items[cid] || 0, 0);
  sim.dispose();
});
