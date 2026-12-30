// Freight comparison: two-stop route pricing against remembered books. Moved out of
// systems/economy.js (STRUCT-SPLIT-ECONOMY); bodies verbatim. The dock toll curve lives
// here with knownStationToll; systems/economy.js imports the toll consts back.
import { COMMODITY_BY_ID as CMDTY_BY_ID } from '../data/commodities.js';
import { SECTORS } from '../data/sectors.js';
import { slotFitFor } from '../systems/cargo.js';

export const DOCK_TOLL_BASE_CR = 50;
export const DOCK_TOLL_SECURITY_CR = 200;

function finiteTradePrice(value) {
  const price = Number(value);
  return Number.isFinite(price) && price > 0 ? price : null;
}

function knownPurchasableStock(value) {
  if (value == null || value === '') return null;
  const stock = Number(value);
  if (!Number.isFinite(stock) || stock < 0) return null;
  return Math.floor(stock);
}

let stationTollCache = null;
function knownStationToll(stationId) {
  if (!stationId) return 0;
  if (!stationTollCache) {
    stationTollCache = new Map();
    for (const sector of SECTORS) {
      const security = Number(sector && sector.security) || 0;
      const toll = Math.round(DOCK_TOLL_BASE_CR + DOCK_TOLL_SECURITY_CR * security);
      for (const station of (sector && sector.stations) || []) {
        if (!station || !station.id) continue;
        const services = Array.isArray(station.services) ? station.services : [];
        stationTollCache.set(station.id, services.includes('toll') ? toll : 0);
      }
    }
  }
  return stationTollCache.get(stationId) || 0;
}

function legBuyCapacity({ credits, fitUnits, freeVolume, buy, stock, volume, qty }) {
  if (buy == null || stock == null) {
    return { units: 0, headroom: 0, limit: 'unknown', cost: null, volumeTied: 0 };
  }
  const vol = volume > 0 ? volume : 1;
  // Slot law: the caller's slotFitFor answer wins; a freeVolume readout is the legacy fallback.
  const holdUnits = Number.isFinite(fitUnits)
    ? Math.max(0, Math.floor(fitUnits))
    : Math.max(0, Math.floor(freeVolume / vol));
  const caps = [
    { name: 'credits', units: Math.max(0, Math.floor(credits / buy)) },
    { name: 'volume', units: holdUnits },
    { name: 'stock', units: Math.max(0, stock) },
  ];
  let binding = caps[0];
  for (const row of caps) if (row.units < binding.units) binding = row;
  let units = binding.units;
  let limit = binding.name;
  if (qty != null && Number.isFinite(Number(qty))) {
    const ask = Math.max(0, Math.floor(Number(qty)));
    if (ask < units) {
      units = ask;
      limit = 'quantity';
    }
  }
  return {
    units,
    headroom: binding.units,
    limit,
    cost: units * buy,
    volumeTied: units * vol,
  };
}

/**
 * Compare one selected two-stop freight plan. Read-only: present dock prices stay quoted,
 * later prices stay estimates, and a missing price is unknown rather than zero profit.
 * Leg 1's cargo and capital stay tied up until that load is sold; the second buy is then
 * capped by the credits, volume, and stock that remain. Known fees are subtracted once.
 */
export function compareTwoStopFreight(plan) {
  const source = plan && typeof plan === 'object' ? plan : {};
  const credits = Math.max(0, Number(source.credits) || 0);
  const capVolume = Math.max(0, Number(source.capVolume) || 0);
  const usedVolume = Math.max(0, Math.min(capVolume, Number(source.usedVolume) || 0));
  const leg1In = source.leg1 || {};
  const leg2In = source.leg2 || {};
  const buy1 = finiteTradePrice(leg1In.buy);
  const sell1 = finiteTradePrice(leg1In.sell);
  const buy2 = finiteTradePrice(leg2In.buy);
  const sell2 = finiteTradePrice(leg2In.sell);
  const stock1 = knownPurchasableStock(leg1In.stock);
  const stock2 = knownPurchasableStock(leg2In.stock);
  const vol1 = Number(leg1In.volume) > 0 ? Number(leg1In.volume) : 1;
  const vol2 = Number(leg2In.volume) > 0 ? Number(leg2In.volume) : 1;
  const operatingCost = source.operatingCost != null
    ? Math.max(0, Math.round(Number(source.operatingCost) || 0))
    : knownStationToll(source.midStationId) + knownStationToll(source.destStationId);
  const creditsAfterFee = Math.max(0, credits - operatingCost);
  const freeVolume = Math.max(0, capVolume - usedVolume);
  const first = legBuyCapacity({
    credits: creditsAfterFee,
    fitUnits: Number.isFinite(source.fitUnits1) ? source.fitUnits1 : undefined,
    freeVolume,
    buy: buy1,
    stock: stock1,
    volume: vol1,
    qty: leg1In.qty,
  });
  const sale1 = sell1 == null ? null : first.units * sell1;
  const creditsTied = creditsAfterFee - (first.cost || 0);
  const beforeSale = {
    credits: creditsTied,
    freeVolume: Math.max(0, capVolume - usedVolume - first.volumeTied),
    loadAboard: first.units,
  };
  const creditsAfterSale = sale1 == null ? null : creditsTied + sale1;
  const freeAfterSale = Math.max(0, capVolume - usedVolume);
  const second = legBuyCapacity({
    credits: creditsAfterSale == null ? 0 : creditsAfterSale,
    fitUnits: Number.isFinite(source.fitUnits2) ? source.fitUnits2 : undefined,
    freeVolume: freeAfterSale,
    buy: buy2,
    stock: stock2,
    volume: vol2,
    qty: leg2In.qty,
  });
  if (sale1 == null || buy2 == null) {
    second.units = 0;
    second.cost = null;
    second.volumeTied = 0;
    second.headroom = 0;
    second.limit = 'unknown';
  }
  const sale2 = sell2 == null || second.units <= 0 ? (sell2 == null ? null : 0) : second.units * sell2;
  const priced = buy1 != null && sell1 != null && buy2 != null && sell2 != null
    && first.cost != null && second.cost != null && sale1 != null && sale2 != null;
  const net = priced ? sale1 + sale2 - first.cost - second.cost - operatingCost : null;
  const limiting = second.headroom < first.headroom
    ? { leg: 2, input: second.limit }
    : { leg: 1, input: first.limit };
  const directIn = source.direct || null;
  let direct = null;
  if (directIn) {
    const units = Math.max(0, Math.floor(Number(directIn.units) || 0));
    const sell = finiteTradePrice(directIn.sell);
    direct = {
      units,
      proceeds: sell == null ? null : units * sell,
      certainty: sell == null ? 'unknown' : (directIn.certainty || 'quoted'),
      settled: false,
    };
  }
  return {
    settled: false,
    guaranteed: false,
    selectable: true,
    boughtBeforeSale: false,
    operatingCost,
    feesCounted: 1,
    carriedVolume: usedVolume,
    uncertainty: leg1In.stale || leg2In.stale ? 'stale' : 'estimate',
    basis: {
      leg1Buy: buy1,
      leg1Sell: sell1,
      leg2Buy: buy2,
      leg2Sell: sell2,
      operatingCost,
    },
    direct,
    beforeSale,
    afterSale: {
      credits: creditsAfterSale,
      freeVolume: freeAfterSale,
    },
    leg1: {
      units: first.units,
      cost: first.cost,
      proceeds: sale1,
      limit: first.limit,
      headroom: first.headroom,
      volumeTied: first.volumeTied,
      buyCertainty: leg1In.buyCertainty || (buy1 == null ? 'unknown' : 'quoted'),
      sellCertainty: sell1 == null ? 'unknown' : (leg1In.sellCertainty || 'estimate'),
    },
    leg2: {
      units: second.units,
      cost: second.cost,
      proceeds: sell2 == null ? null : sale2,
      limit: second.limit,
      headroom: second.headroom,
      buyCertainty: buy2 == null ? 'unknown' : (leg2In.buyCertainty || 'estimate'),
      sellCertainty: sell2 == null ? 'unknown' : (leg2In.sellCertainty || 'estimate'),
    },
    net,
    profitText: net == null ? 'unknown' : String(Math.round(net)),
    limitingLeg: limiting.leg,
    limitingInput: limiting.input,
  };
}

// Player-facing words for a legBuyCapacity limit token: the comparison card names the real
// binding input, and a leg the books could not price admits it plainly instead of 'unknown'.
const FREIGHT_LIMIT_LABELS = Object.freeze({
  credits: 'credits',
  volume: 'hold space',
  stock: 'berth stock',
  quantity: 'the order size',
});

function freightLimitText(token) {
  if (token == null) return null;
  const key = String(token);
  if (key === 'unknown') return 'route price unavailable';
  return FREIGHT_LIMIT_LABELS[key] || 'route price unavailable';
}

export function formatFreightComparison(result) {
  if (!result) return '';
  const direct = !result.direct ? ''
    : result.direct.certainty === 'unknown' || result.direct.proceeds == null
      ? 'direct sale unknown'
      : `direct ${Math.round(result.direct.proceeds).toLocaleString('en-US')} cr quoted`;
  const net = result.net == null
    ? 'two-stop estimate unknown'
    : `two-stop estimate ${result.net > 0 ? '+' : ''}${Math.round(result.net).toLocaleString('en-US')} cr`;
  const limitText = freightLimitText(result.limitingInput);
  const leg = result.limitingLeg && limitText
    ? `leg ${result.limitingLeg} limited by ${limitText}`
    : '';
  const fee = result.operatingCost > 0
    ? `fees ${Math.round(result.operatingCost).toLocaleString('en-US')} cr once`
    : '';
  const age = result.uncertainty === 'stale' ? 'stale prices' : 'future prices are estimates';
  return [direct, net, leg, fee, age, 'not guaranteed'].filter(Boolean).join(' · ');
}

function rememberedCommodityBooks(state) {
  const books = new Map();
  const put = (stationId, commodityId, row) => {
    if (!stationId || !commodityId || !row) return;
    let book = books.get(stationId);
    if (!book) {
      book = new Map();
      books.set(stationId, book);
    }
    const prior = book.get(commodityId) || {};
    book.set(commodityId, {
      buy: row.buy != null ? row.buy : prior.buy,
      sell: row.sell != null ? row.sell : prior.sell,
      stock: row.stock != null ? row.stock : prior.stock,
      seenAt: row.seenAt != null ? row.seenAt : prior.seenAt,
    });
  };
  const intel = state && state.economy && state.economy.marketIntel;
  if (intel && typeof intel === 'object') {
    for (const stationId of Object.keys(intel)) {
      const snapshot = intel[stationId] && intel[stationId].snapshot;
      if (!snapshot) continue;
      for (const commodityId of Object.keys(snapshot)) {
        const row = snapshot[commodityId];
        if (!row) continue;
        put(stationId, commodityId, {
          buy: row.buy,
          sell: row.sell,
          stock: row.stock,
          seenAt: intel[stationId].seenAtT,
        });
      }
    }
  }
  const memory = state && state.player && state.player.marketMemory;
  if (memory && typeof memory === 'object' && !Array.isArray(memory)) {
    for (const stationId of Object.keys(memory)) {
      const station = memory[stationId];
      if (!station || typeof station !== 'object') continue;
      for (const commodityId of Object.keys(station)) {
        const row = station[commodityId];
        if (!row) continue;
        put(stationId, commodityId, row);
      }
    }
  }
  return books;
}

function projectedPurchasableStock(state, stationId, commodityId, remembered) {
  if (remembered && remembered.stock != null && Number.isFinite(Number(remembered.stock))) {
    return Math.max(0, Math.floor(Number(remembered.stock)));
  }
  const live = state && state.economy && state.economy.markets
    && state.economy.markets[stationId]
    && state.economy.markets[stationId][commodityId];
  if (!live || !Number.isFinite(Number(live.stock))) return null;
  return Math.max(0, Math.floor(Number(live.stock) - 1));
}

/** One selected route from the market the player is standing in. Not an automatic trader. */
export function compareDockedFreight(state, hereStationId, trade) {
  if (!state || !hereStationId || !trade || !trade.cmdtyId || !trade.destStation) return null;
  const books = rememberedCommodityBooks(state);
  const farIds = [...books.keys()]
    .filter((id) => id !== hereStationId && id !== trade.destStation)
    .sort();
  if (!farIds.length) return null;
  const midBook = books.get(trade.destStation) || new Map();
  const here = state.economy && state.economy.markets && state.economy.markets[hereStationId];
  const hereEntry = here && here[trade.cmdtyId];
  const cargo = state.player && state.player.cargo || {};
  const held = Math.max(0, Math.floor(Number(cargo.items && cargo.items[trade.cmdtyId]) || 0));
  const def1 = CMDTY_BY_ID.get(trade.cmdtyId);
  const seen = Number(trade.seenAtT != null ? trade.seenAtT : trade.age) || 0;
  const stale = Math.max(0, (Number(state.simTime) || 0) - seen) >= 900;
  const leg1 = {
    buy: trade.buyHere != null ? trade.buyHere : (hereEntry && hereEntry.lastBuy),
    sell: trade.sellThere,
    stock: projectedPurchasableStock(state, hereStationId, trade.cmdtyId, null),
    volume: def1 && def1.volPerU > 0 ? def1.volPerU : 1,
    buyCertainty: 'quoted',
    sellCertainty: 'estimate',
    stale,
  };
  // The second leg is a real pick, not the alphabet's first answer: price every remembered
  // (far berth, good) pair the books can quote and keep the best positive margin. Nothing
  // priced, or nothing that earns, means there is no second leg to print — return null.
  let best = null;
  for (const farId of farIds) {
    const farBook = books.get(farId) || new Map();
    const commodityIds = [...new Set([...midBook.keys(), ...farBook.keys()])]
      .filter((id) => id !== trade.cmdtyId && CMDTY_BY_ID.has(id))
      .sort();
    for (const commodityId of commodityIds) {
      const mid = midBook.get(commodityId) || {};
      const far = farBook.get(commodityId) || {};
      const def2 = CMDTY_BY_ID.get(commodityId);
      const candidate = compareTwoStopFreight({
        credits: state.player && state.player.credits,
        capVolume: cargo.capVolume,
        usedVolume: cargo.usedVolume,
        // Both legs quote against the same hold: leg 2 buys only after leg 1's load sold.
        fitUnits1: slotFitFor(state, trade.cmdtyId),
        fitUnits2: slotFitFor(state, commodityId),
        midStationId: trade.destStation,
        destStationId: farId,
        direct: {
          units: held,
          sell: hereEntry ? hereEntry.lastSell : null,
          certainty: 'quoted',
        },
        leg1,
        leg2: {
          buy: mid.buy,
          sell: far.sell,
          stock: projectedPurchasableStock(state, trade.destStation, commodityId, mid),
          volume: def2 && def2.volPerU > 0 ? def2.volPerU : 1,
          buyCertainty: 'estimate',
          sellCertainty: 'estimate',
          stale,
        },
      });
      const leg2 = candidate && candidate.leg2;
      const margin = leg2 && leg2.units > 0 && leg2.cost != null && leg2.proceeds != null
        ? leg2.proceeds - leg2.cost
        : null;
      if (!(margin > 0)) continue;
      if (!best || margin > best.margin
        || (margin === best.margin
          && (farId < best.farId || (farId === best.farId && commodityId < best.commodityId)))) {
        best = { result: candidate, margin, farId, commodityId };
      }
    }
  }
  return best ? best.result : null;
}
