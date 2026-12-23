// One market redraw prices each visible row once per side; the list signature and the rows share
// that quote, and a changed price still reaches the screen.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createMarketScreen } from '../src/ui/station/screens/market.js';
import { COMMODITIES } from '../src/data/commodities.js';
import { installDom } from './helpers/mini-dom.mjs';

const STATION = 'station_test';
const IDS = COMMODITIES.filter((c) => c && c.id && c.category !== 'contraband').slice(0, 12).map((c) => c.id);

function makeState() {
  const market = {};
  for (const id of IDS) market[id] = { stock: 40, lastBuy: 20, lastSell: 15, lastMid: 18, demandMult: 1 };
  return {
    meta: { seed: 7 }, simTime: 0, mode: 'station', story: { persistentCargo: [] }, missions: { active: [] },
    player: { credits: 5000, cargo: { items: {}, capVolume: 80, usedVolume: 0, usedMass: 0 }, stats: {}, tradeLedger: [], tradeLots: {} },
    economy: { markets: { [STATION]: market } },
    ui: { dockedStationId: STATION },
    world: { sectors: {} },
  };
}

test('a redraw prices each visible row once per side and the second redraw never shows a stale price', () => {
  const dom = installDom();
  try {
    const state = makeState();
    const counts = new Map();
    const owner = {
      quote(_sid, id, side, qty) {
        // Only the single-unit price reads are counted; lot-sized probes are a separate question.
        if (qty !== 1) return { ok: true, side, qty, total: (side === 'buy' ? 20 : 15) * qty, commodityId: id, partial: false, priceImpactPct: 0 };
        const key = `${id}|${side}`;
        counts.set(key, (counts.get(key) || 0) + 1);
        const entry = state.economy.markets[STATION][id];
        const unit = side === 'buy' ? entry.lastBuy : entry.lastSell;
        return { ok: true, side, qty, total: unit * qty, unitAvg: unit, commodityId: id, partial: false, priceImpactPct: 0 };
      },
    };
    const bus = { emit() {}, on: () => () => {}, off() {} };
    const screen = createMarketScreen({ state, bus, registry: { get: (n) => (n === 'economy' ? owner : null) } });
    document.body.appendChild(screen.el);
    screen.onShow({ tradeMode: 'buy', state });

    counts.clear();
    screen.refresh({ state });
    // Held-cargo and unchanged state: the list signature still reads quotes, but through the book.
    const selectedId = screen.el.querySelector('.sx-mkt__stage').getAttribute('aria-labelledby').slice('sx-market-tab-'.length);
    assert.ok(IDS.includes(selectedId));
    for (const id of IDS) {
      for (const side of ['buy', 'sell']) {
        const n = counts.get(`${id}|${side}`) || 0;
        const allowed = id === selectedId ? 2 : 1;
        assert.ok(n >= 1 && n <= allowed, `${id} ${side} quoted ${n} times in one redraw (expected 1..${allowed})`);
      }
    }

    const target = IDS[3];
    state.economy.markets[STATION][target].lastBuy = 77;
    state.economy.markets[STATION][target].stock = 12;
    counts.clear();
    screen.refresh({ state });
    const rowEl = screen.el.querySelector(`[data-cmdty="${target}"]`);
    assert.ok(rowEl, 'the changed row is listed');
    const buyCell = rowEl.querySelector('.sx-mkt-row__price');
    assert.ok(buyCell, 'the changed row shows its buy cell');
    assert.ok(/\b77\b/.test(buyCell.textContent || buyCell.innerHTML || ''), 'the new buy price shows in the buy cell');
  } finally { dom.restore && dom.restore(); }
});
