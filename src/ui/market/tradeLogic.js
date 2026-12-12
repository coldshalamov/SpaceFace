// Shared market quotes, route intelligence, and navigation.
// DOM rendering belongs to src/ui/station/screens/market.js (where: if (tradeBusy) return; protects trade submit).

// src/ui/screens/market.js — STATION "Market" tab panel.
// Lists commodities with the station's buy/sell prices, a qty stepper, and Buy/Sell buttons.
// Uses an industrial control panel layout with commodity card grid, left category filter rail,
// right intel panel, and an expanded canvas price history & prediction chart.
import { planTradeLoad } from '../../economy/tradePlanning.js';
import { COMMODITY_BY_ID } from '../../data/commodities.js';
import { economyBaseEqForSize, economySpotPriceForRole } from '../../systems/economy.js';
import { massLoadFactor } from '../../systems/ships.js';
import { stationSurchargeWaiverActive } from '../../systems/factions.js';
import { confirm } from '../confirm.js';
import { escapeHtml } from '../comms.js';
import { summarizeDemandDrivers } from '../demandDriverSummary.js';
import { quoteProvenance } from '../marketIntelligence.js';
import { laneSetNavWaypoint } from '../../core/simLaneCommands.js';
import { SECTORS } from '../../data/sectors.js';
import { effectiveSectorFor } from '../../systems/sectorSim.js';
import { isUnsellableCargo, sellableCargoQuantity, slotFitFor } from '../../systems/cargo.js';
import { formatCount } from '../numberFormat.js';

const STEP_PRESETS = [1, 10, 100];

const STATION_SECTOR = new Map();
for (const sector of SECTORS) {
  for (const station of sector.stations || []) {
    if (station && station.id) STATION_SECTOR.set(station.id, sector);
  }
}

/** The sector a station belongs to, preferring live content over the authored table. */
function stationSectorFor(state, stationId) {
  if (!stationId) return null;
  const registry = state && state.content && state.content.sectors;
  if (registry) {
    const sectors = Array.isArray(registry) ? registry : Object.values(registry);
    for (const sector of sectors) {
      const station = (sector && sector.stations || []).find((candidate) => candidate && candidate.id === stationId);
      if (station) return sector;
    }
  }
  return STATION_SECTOR.get(stationId) || null;
}

/** Live sector security when the runtime field has one, the authored value otherwise. */
function sectorSecurityFor(state, sector) {
  if (!sector || !sector.id) return null;
  const live = effectiveSectorFor(state, sector.id);
  const liveSecurity = Number(live && live.security);
  if (Number.isFinite(liveSecurity)) return liveSecurity;
  const authored = Number(sector.security);
  return Number.isFinite(authored) ? authored : null;
}

/** Same bands and words as the bar's lane label (barContacts.securityLabel). */
export function laneSecurityWord(security) {
  const s = Number(security);
  if (!Number.isFinite(s)) return null;
  if (s >= 0.72) return 'secure lane';
  if (s >= 0.45) return 'watchful lane';
  if (s >= 0.18) return 'rough lane';
  return 'lawless lane';
}

/** Row 465 lane-risk word on route cards: a lane is only as safe as its worst end. */
export function routeLaneRisk(state, fromStationId, toStationId) {
  let min = null;
  for (const stationId of [fromStationId, toStationId]) {
    const sector = stationSectorFor(state, stationId);
    const security = sectorSecurityFor(state, sector);
    if (security == null) continue;
    if (min == null || security < min) min = security;
  }
  if (min == null) return null;
  return Object.freeze({ word: laneSecurityWord(min), security: Math.round(min * 100) / 100 });
}

/** Safe hold quantity. Empty cargo / missing player is 0, never a throw. */
export function cargoQty(state, cmdtyId) {
  const items = state && state.player && state.player.cargo && state.player.cargo.items;
  return Math.max(0, Math.floor(Number(items && items[cmdtyId]) || 0));
}

/** Render the event label for the chart log as text, never as markup. */
export function marketEventTypeHtml(value) {
  return escapeHtml(String(value == null ? 'EVENT' : value).toUpperCase());
}

/** Look up the live MarketEntry for a station+commodity, or null. */
function marketEntry(state, stationId, cmdtyId) {
  const markets = state.economy && state.economy.markets;
  const m = markets && markets[stationId];
  return (m && m[cmdtyId]) || null;
}

function stationRecordId(station) {
  if (!station) return null;
  if (typeof station.stationId === 'string' && station.stationId) return station.stationId;
  return (typeof station.id === 'string' && station.id) ? station.id : null;
}

function liveStationEntity(state, stationId) {
  if (!state || !stationId) return null;
  const byStationId = state.entityIndex && state.entityIndex.byStationId;
  const indexed = byStationId && byStationId.get && byStationId.get(stationId);
  if (indexed && indexed.alive !== false && indexed.type === 'station') return indexed;
  const stations = state.entityIndex && state.entityIndex.stations;
  if (Array.isArray(stations)) {
    for (let i = 0; i < stations.length; i++) {
      const e = stations[i];
      if (e && e.type === 'station' && e.data && e.data.stationId === stationId) return e;
    }
    return null;
  }
  for (const e of ((state && state.entityList) || [])) {
    if (e && e.type === 'station' && e.data && e.data.stationId === stationId) return e;
  }
  return null;
}

// Stash the last computed list of best trades so it doesn't run every tick if unchanged.
let lastBestTrades = [];

function stationInfoFrom(record, entity, stationId) {
  if (!record && !entity) return null;
  const data = (entity && entity.data) || {};
  return {
    ...(record || {}),
    id: stationId || stationRecordId(record) || data.stationId || null,
    name: (record && record.name) || data.name || data.stationName || data.stationId || stationId || 'Station',
    type: (record && (record.type || record.stationTypeId)) || data.stationTypeId || data.type || '',
    size: (record && record.size) || data.size || 'M',
    services: (record && record.services) || data.services || [],
    factionId: (record && record.factionId) || data.factionId || (entity && entity.factionId) || null,
  };
}

function usableQuoteUnit(q) {
  if (q == null || (typeof q === 'object' && q.ok === false)) return null;
  const v = (typeof q === 'number') ? q : (q.unit != null ? q.unit : (q.unitAvg != null ? q.unitAvg : (q.total != null ? q.total : null)));
  return Number.isFinite(v) && v > 0 ? v : null;
}

function usablePrice(v) {
  return Number.isFinite(v) && v > 0 ? v : null;
}

/** Best-effort unit price for a side ('buy' = player buys from station, 'sell' = player sells). */
export function unitPrice(ctx, stationId, cmdtyId, side) {
  const state = ctx.state;
  const econ = ctx.registry && ctx.registry.get && ctx.registry.get('economy');
  if (econ && typeof econ.quote === 'function') {
    try {
      const q = econ.quote(stationId, cmdtyId, side, 1);
      const v = usableQuoteUnit(q);
      if (v != null) return v;
    } catch (_) { /* fall through */ }
  }
  const e = marketEntry(state, stationId, cmdtyId);
  if (e) {
    if (side === 'buy') {
      const buy = usablePrice(e.lastBuy);
      if (buy != null) return buy;
    }
    if (side === 'sell') {
      const sell = usablePrice(e.lastSell);
      if (sell != null) return sell;
    }
    const mid = usablePrice(e.lastMid);
    if (mid != null) return mid;
  }
  return staticRolePrice(state, stationId, cmdtyId, side);
}

function staticRolePrice(state, stationId, cmdtyId, side) {
  const def = COMMODITY_BY_ID.get(cmdtyId);
  const base = def ? def.basePrice : 0;
  const info = stationInfoFor(state, stationId);
  const role = stationRoleFor(def, info && info.type);
  if (def && role !== 'none') {
    return Math.round(economySpotPriceForRole(def, role, side, {
      baseEq: economyBaseEqForSize((info && info.size) || 'M'),
    }));
  }
  return side === 'buy' ? Math.round(base * 1.04) : Math.round(base * 0.96);
}

function stationTrades(state, stationId, cmdtyId) {
  // Any commodity with a live market entry is tradeable here. ensureMarket creates an entry for
  // every legal commodity at every station (role only drives price), so the player can always sell
  // what they mined or bought. The role fallback below is a safety net for entries that haven't
  // been lazily built yet — it deliberately admits 'none'-role goods too, matching ensureMarket.
  const e = marketEntry(state, stationId, cmdtyId);
  if (e) return true;
  const def = COMMODITY_BY_ID.get(cmdtyId);
  if (!def) return false;
  const stationType = stationTypeFor(state, stationId);
  if (!stationType) return false;
  return true;
}

function stationInfoFor(state, stationId) {
  const sect = state.world && state.world.activeSector;
  const live = liveStationEntity(state, stationId);
  let stn = sect && (sect.stations || []).find((x) => stationRecordId(x) === stationId);
  if (!stn) {
    for (const s of (state.world && state.world.sectors ? Object.values(state.world.sectors) : [])) {
      stn = (s.stations || []).find((x) => stationRecordId(x) === stationId);
      if (stn) break;
    }
  }
  return stationInfoFrom(stn, live, stationId);
}

function stationTypeFor(state, stationId) {
  const stn = stationInfoFor(state, stationId);
  return (stn && stn.type) || '';
}

function stationRoleFor(def, stationType) {
  if (!def || !stationType) return 'none';
  if ((def.producedBy || []).includes(stationType)) return 'produce';
  if ((def.consumedBy || []).includes(stationType)) return 'consume';
  return 'none';
}

/**
 * Stock pressure as a 0..1 scope reading: 0 = glutted (stock far above equilibrium, cheap), 1 = scarce
 * (stock far below equilibrium, dear). Uses the same baseEq pricing reference as the economy. 0.5 is
 * equilibrium. This drives the row mini-gauge and the trade-inspector flooding readout.
 */
function stockPressure01(entry) {
  if (!entry || !entry.baseEq || entry.baseEq <= 0) return 0.5;
  const ratio = (entry.stock || 0) / entry.baseEq;             // 1 at equilibrium
  // Map the economy's price-mult clamp band [0.40, 2.60] into a 0..1 scarcity gauge. log scale so the
  // gauge is legible across the wide stock range (baseEq spans 500..2000 across station sizes).
  // ratio=1 -> 0.5; ratio=2.6 (glut) -> ~0; ratio=0.4 (scarce) -> ~1.
  const logR = Math.log(ratio) / Math.log(2.6);                // 0 at eq, +1 at 2.6x, negative when scarce
  return Math.max(0, Math.min(1, 0.5 - logR * 0.5));
}

/** Compact role glyph + label for the supply/demand column of a row. */
function roleGlyph(role) {
  if (role === 'produce') return { glyph: '▲', label: 'SUPPLY', cls: 'st-role--produce' };
  if (role === 'consume') return { glyph: '▼', label: 'DEMAND', cls: 'st-role--consume' };
  return { glyph: '—', label: 'NEUTRAL', cls: 'st-role--none' };
}

/**
 * Build supplyTree nodes for a commodity: its producedBy station-types (producers) and consumedBy
 * station-types (consumers), with the commodity itself as the hub. `flowStationType` (the current
 * station's type) marks the edge that is actively trading this good.
 */
function supplyTreeNodesFor(def, flowStationType) {
  if (!def) return [];
  const nodes = [{ id: 'hub', label: def.name, role: 'hub' }];
  for (const t of (def.producedBy || [])) {
    nodes.push({ id: 'p_' + t, label: stationTypeLabel(t), role: 'produce', flow: t === flowStationType });
  }
  for (const t of (def.consumedBy || [])) {
    nodes.push({ id: 'c_' + t, label: stationTypeLabel(t), role: 'consume', flow: t === flowStationType });
  }
  return nodes;
}

function stationTypeLabel(t) {
  if (!t) return '—';
  return t.replace(/_/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase());
}

function fmtCr(n) { return (Math.round(n) || 0).toLocaleString('en-US'); }

export function formatCargoUnits(value) {
  if (!Number.isFinite(value)) return '0';
  return (Math.round(value * 10) / 10).toLocaleString('en-US');
}

/**
 * True when a route entry is a real run the player can review or plot a course for. A refused-load entry
 * (computeBestTrades returns those only when no real run exists) explains why and has nowhere to go.
 */
export function routeIsActionable(trade) {
  return !!trade && trade.denied !== true && Math.floor(Number(trade.loadUnits) || 0) > 0;
}

/**
 * Player sentence for a load the quote or hold predicate already refused.
 * Volume, legality, and service availability stay three different sentences.
 * Reason codes are not copied into the sentence.
 */
export function explainDeniedLoad(denial) {
  if (!denial || typeof denial !== 'object') return null;
  if (denial.reason === 'contamination_refusal') {
    return 'This berth will not accept that cargo.';
  }
  if (denial.reason === 'tier_unavailable' || denial.reason === 'black_market_locked'
    || (denial.outage && Number(denial.outage.remainingS) > 0)) {
    return 'That trade is not available at this berth.';
  }
  const noRoom = denial.reason === 'cargo_full'
    || denial.loadReason === 'hold full'
    || (denial.holdLimited === true && !(Number(denial.acceptQty) > 0));
  if (noRoom) return 'The hold has no free volume for this load.';
  return null;
}

/** Keep the entered amount intact until the pilot explicitly picks the smaller order. */
export function marketLimitingFactor({ mode, qty, maxAffordable, creditCap, stockCap, holdCap } = {}) {
  const max = Math.max(0, Math.floor(Number(maxAffordable) || 0));
  if (max && qty <= max) return null;
  const units = max.toLocaleString('en-US') + (max === 1 ? ' unit' : ' units');
  const reason = (factor, sentence) => ({ factor, sentence, maxAffordable: max });
  if (mode === 'sell') return reason('held', max ? units + ' available to sell.' : 'No sellable cargo aboard.');
  if (max === stockCap) return reason('stock', max ? 'Station can spare ' + units + '.' : 'Station stock depleted.');
  if (max === holdCap) return reason('hold', max ? 'Room for ' + units + '.' : 'Hold full.');
  if (max === creditCap) return reason('credits', max ? 'Credits cover ' + units + '.' : 'Short on credits.');
  return reason('quote', max ? 'Station can quote ' + units + '.' : 'Live quote unavailable.');
}

function tradeFailureText(reason) {
  const explained = explainDeniedLoad({ reason });
  if (explained) return explained;
  switch (reason) {
    case 'credits': return 'insufficient credits';
    case 'no_cargo': return 'nothing to sell';
    case 'no_stock': return 'station out of stock';
    case 'not_docked': return 'not docked';
    default: return 'trade failed';
  }
}

function setFooterText(footer, text) {
  const msg = footer && footer.querySelector && footer.querySelector('.st-foot-msg');
  if (msg) msg.textContent = text;
}

function commodityPurpose(c) {
  const cat = (c && c.category) || '';
  if (c && c.legality === 'contraband') return 'Risk cargo: high margins at black markets, but scans and trouble matter.';
  if (c && c.legality === 'restricted') return 'Restricted cargo: profitable where wanted, risky around patrols.';
  if (/raw|gas|crystal/.test(cat)) return 'Mining output: sell to buyers or feed refineries and fabs.';
  if (/refined/.test(cat)) return 'Industrial input: useful for manufacturing and station demand.';
  if (/component|tech/.test(cat)) return 'Upgrade economy: fabs, research, and military buyers want this.';
  if (/military/.test(cat)) return 'Combat supply: military demand can pay well, but legality varies.';
  if (/salvage/.test(cat)) return 'Recovered cargo: convert wreck runs into credits or fab inputs.';
  if (/food|med|consumer|luxury/.test(cat)) return 'Route cargo: move it from producers to high-demand stations for profit.';
  return 'Trade cargo: buy where cheap, sell where demanded, then spend credits on ship upgrades.';
}

function stationMarketPurpose(state, stationId) {
  const type = stationTypeFor(state, stationId);
  switch (type) {
    case 'mining':
      return 'Mining markets buy supplies and move raw ore into the trade loop; sell mined cargo or stock up before asteroid work.';
    case 'refinery':
      return 'Refineries want ore, gas, and volatiles, then feed refined materials into manufacturing and ship upgrades.';
    case 'fab':
      return 'Fabricators consume refined goods and components; bring materials here when you want modules or hull production.';
    case 'military':
      return 'Military stations pay for combat supply chains and keep repair/refuel options close to dangerous work.';
    case 'blackmarket':
      return 'Black markets trade risky cargo and covert margins; profits can be high, but legal pressure is part of the cost.';
    case 'research':
      return 'Research stations value scans, exotic goods, medical supply, and tech-linked inputs.';
    case 'trade_hub':
      return 'Trade hubs compare many routes; buy low here, set nav to a better buyer, then spend profits on hulls and modules.';
    default:
      return 'Markets turn cargo space into credits; credits buy hulls, modules, repairs, fuel, and mission readiness.';
  }
}

export function stationSurchargeWaiverLabel(state) {
  return stationSurchargeWaiverActive(state)
    ? 'CONCORD AUXILIARY · STATION SURCHARGES WAIVED'
    : '';
}

const MARKET_MISSION_TYPES = new Set(['bulk_trade', 'cargo_delivery', 'smuggling_run', 'salvage_retrieval']);

function trackedMarketMission(state, stationId) {
  const trackedId = state && state.ui && state.ui.trackedMissionId;
  const active = state && state.missions && state.missions.active || [];
  const mission = trackedId ? active.find((m) => m && m.id === trackedId && m.status === 'active') : null;
  const cmdtyId = mission && mission.params && mission.params.cmdtyId;
  if (!mission || !cmdtyId || !MARKET_MISSION_TYPES.has(mission.type)) return null;
  const def = COMMODITY_BY_ID.get(cmdtyId);
  const target = Math.max(1, Number(mission.objectiveTarget || mission.params.qty || 1) || 1);
  const progress = Math.max(0, Number(mission.objectiveProgress) || 0);
  const remaining = Math.max(0, target - progress);
  const owned = cargoQty(state, cmdtyId);
  const atDestination = !!(mission.destStationId && mission.destStationId === stationId);
  return {
    mission,
    cmdtyId,
    cmdtyName: def ? def.name : cmdtyId,
    target,
    progress,
    remaining,
    owned,
    needToLoad: Math.max(0, remaining - owned),
    atDestination,
    destination: mission.destStationId ? stationName(state, mission.destStationId) : 'destination',
  };
}

function trackedMarketActionText(info) {
  if (!info) return '';
  if (info.atDestination) {
    return 'Tracked contract destination: sell ' + formatCargoUnits(info.remaining) + 'u here to finish the job.';
  }
  if (info.needToLoad > 0) {
    return 'Tracked contract cargo: load ' + formatCargoUnits(info.needToLoad) + 'u more before undocking for ' + info.destination + '.';
  }
  return 'Tracked contract cargo is aboard: undock and follow nav guidance to ' + info.destination + '.';
}

function activeTradeRoute(state, stationId) {
  const waypoint = state && state.nav && state.nav.waypoint;
  if (!waypoint || waypoint.kind !== 'trade' || waypoint.stationId !== stationId || !waypoint.commodityId) return null;
  const cmdtyId = waypoint.commodityId;
  const def = COMMODITY_BY_ID.get(cmdtyId);
  const cargo = state.player && state.player.cargo || {};
  const owned = Math.max(0, Math.floor(Number(cargo.items && cargo.items[cmdtyId]) || 0));
  return {
    cmdtyId,
    cmdtyName: def ? def.name : cmdtyId,
    owned,
    destination: stationName(state, stationId),
    reason: waypoint.reason || (def ? 'Sell ' + def.name : 'Sell cargo'),
  };
}

function ageLabel(state, seenAt) {
  const now = Math.max(0, Number(state && state.simTime) || 0);
  const ageS = Math.max(0, now - Math.max(0, Number(seenAt) || 0));
  if (ageS < 60) return 'fresh';
  return Math.max(1, Math.round(ageS / 60)) + ' min ago';
}

function stationHops(state, stationId) {
  const sector = stationSectorInfo(state, stationId);
  const target = sector && sector.id;
  const start = state && state.world && state.world.currentSectorId;
  if (!start || !target || start === target) return 0;
  const sectors = state.world && state.world.sectors || {};
  const queue = [{ id: start, d: 0 }];
  const seen = new Set([start]);
  while (queue.length) {
    const cur = queue.shift();
    const sec = sectors[cur.id] || {};
    for (const next of sec.neighbors || []) {
      if (seen.has(next)) continue;
      if (next === target) return cur.d + 1;
      seen.add(next);
      queue.push({ id: next, d: cur.d + 1 });
    }
  }
  return null;
}

export function bestKnownSellFor(state, commodityId, hereStationId = null) {
  const memory = state && state.player && state.player.marketMemory;
  if (!memory || !commodityId) return null;
  let best = null;
  for (const stationId in memory) {
    const quote = memory[stationId] && memory[stationId][commodityId];
    if (!quote || !Number.isFinite(Number(quote.sell))) continue;
    const sell = Math.round(Number(quote.sell) || 0);
    if (!best || sell > best.sell || (sell === best.sell && String(stationId) < String(best.stationId))) {
      best = {
        stationId,
        sell,
        buy: Math.round(Number(quote.buy) || 0),
        seenAt: Number(quote.seenAt) || 0,
        stationName: stationName(state, stationId),
        jumps: stationHops(state, stationId),
        isHere: hereStationId === stationId,
      };
    }
  }
  return best;
}

export function formatBestKnownSellLine(state, best) {
  if (!best) return '';
  const jumps = best.jumps == null ? '?' : best.jumps;
  const jumpLabel = jumps === 1 ? '1 jump' : jumps + ' jumps';
  return 'Best known sell: ' + fmtCr(best.sell) + ' cr - ' + best.stationName +
    ' (' + ageLabel(state, best.seenAt) + ', ' + jumpLabel + ')';
}

function selectedQtyFor(qtySetting, maxValue) {
  if (qtySetting === 'max') return Math.max(0, Math.floor(maxValue || 0));
  return Math.max(0, Math.floor(Number(qtySetting) || 0));
}

async function confirmMarketPurchase(ctx, stationId, cmdtyId, qty, opts = {}) {
  const state = ctx.state;
  const unit = unitPrice(ctx, stationId, cmdtyId, 'buy') || 0;
  const total = unit * qty;
  const credits = Math.max(0, Number(state && state.player && state.player.credits) || 0);
  const bigShare = credits > 0 && total >= credits * 0.5;
  const bigAbs = total >= 25000;
  if (!bigShare && !bigAbs) return true;
  const name = (COMMODITY_BY_ID.get(cmdtyId) || {}).name || cmdtyId;
  const routeLine = opts.routeName
    ? '\n\nThis loads the Best Trades route and sets nav for ' + opts.routeName + '.'
    : '\n\nCargo pays when you sell it into demand or use it for a contract or manufacturing.';
  return confirm({
    title: 'Confirm purchase',
    body: 'Buy ' + qty + ' ' + name + ' for ' + Math.round(total).toLocaleString() + ' cr?' + routeLine,
    confirmLabel: 'Buy',
    danger: bigShare,
  });
}

const CATEGORIES = [
  { id: 'all', label: 'All Listings', icon: '⚖' },
  { id: 'raw ore', label: 'Raw Ore', icon: '🪨' },
  { id: 'gas', label: 'Gas', icon: '💨' },
  { id: 'crystal', label: 'Crystal', icon: '💎' },
  { id: 'exotic', label: 'Exotics', icon: '🌀' },
  { id: 'refined', label: 'Refined', icon: '🔥' },
  { id: 'component', label: 'Components', icon: '🔩' },
  { id: 'tech', label: 'Technology', icon: '💾' },
  { id: 'consumer', label: 'Consumer', icon: '📦' },
  { id: 'luxury', label: 'Luxury', icon: '🏆' },
  { id: 'food', label: 'Food', icon: '🍎' },
  { id: 'med', label: 'Medical', icon: '💉' },
  { id: 'salvage', label: 'Salvage', icon: '🔧' },
  { id: 'contraband', label: 'Contraband', icon: '💀' },
  { id: 'military', label: 'Military', icon: '⚔' }
];

function maxBuyable(ctx, stationId, cmdtyId) {
  const p = ctx.state.player;
  const buyP = Math.max(1, unitPrice(ctx, stationId, cmdtyId, 'buy'));
  const byCredits = Math.floor(p.credits / buyP);
  const byRoom = slotFitFor(ctx.state, cmdtyId);
  return Math.max(0, Math.min(byCredits, byRoom));
}

function stationName(state, stationId) {
  const info = stationInfoFor(state, stationId);
  return (info && info.name) || stationId || 'Station';
}

function stationSectorInfo(state, stationId) {
  const world = (state && state.world) || {};
  const currentSectorId = world.currentSectorId;
  const currentSector = currentSectorId && world.sectors && world.sectors[currentSectorId];
  const active = world.activeSector && (world.activeSector.stations || []).find((x) => stationRecordId(x) === stationId);
  if (active && currentSectorId) return { id: currentSectorId, name: (currentSector && (currentSector.name || currentSector.id)) || currentSectorId };
  for (const s of (world.sectors ? Object.values(world.sectors) : [])) {
    const stn = (s.stations || []).find((x) => stationRecordId(x) === stationId);
    if (stn) return { id: s.id || null, name: s.name || s.id || null };
  }
  return { id: null, name: null };
}

export function applyTradeNavigation(ctx, stationId, cmdtyId) {
  const state = ctx.state;
  state.nav = state.nav || {};
  let pos = null;
  let liveStation = liveStationEntity(state, stationId);
  if (liveStation && liveStation.pos) pos = { x: liveStation.pos.x, z: liveStation.pos.z };
  const cmdty = COMMODITY_BY_ID.get(cmdtyId);
  const sector = stationSectorInfo(state, stationId);
  const currentSectorId = state.world && state.world.currentSectorId;
  const currentSector = currentSectorId && state.world && state.world.sectors && state.world.sectors[currentSectorId];
  const sectorId = sector.id || (liveStation ? currentSectorId : null);
  const sectorName = sector.name || (liveStation && currentSector ? (currentSector.name || currentSector.id) : null);
  const waypoint = {
    kind: 'trade',
    stationId,
    commodityId: cmdtyId,
    pos: pos || null,
    label: stationName(state, stationId) + (cmdty ? ' · ' + cmdty.name : ''),
    reason: cmdty ? `Sell ${cmdty.name}` : 'Trade destination',
    sectorId,
    sectorName,
  };
  laneSetNavWaypoint(state, waypoint);
  ctx.bus.emit('nav:waypoint', waypoint);
  if (waypoint.sectorId && currentSectorId && waypoint.sectorId !== currentSectorId) {
    ctx.bus.emit('ui:setCourse', { sectorId: waypoint.sectorId, waypointKind: 'trade', stationId, commodityId: cmdtyId });
  }
  ctx.bus.emit('toast', { text: 'Nav set: ' + waypoint.label + (pos ? '' : ' (in another sector — undock & jump)'), kind: 'info', ttl: 3 });
  ctx.bus.emit('audio:cue', { id: 'ui_click' });
}

/**
 * SFQ-B084 route preflight: what the planned load WEIGHS and the handling it buys, forecast
 * through the one honest carrier — cargo.usedMass -> derived operational mass ->
 * MASS_LOAD_LAW (ships.js) — the same law the flight kernel feels. Volume stays the only
 * capacity; this reads the projected load factor, it never gates the load. Null when the
 * hull or its derived block is not reachable (headless/legacy callers): the card then simply
 * carries no mass phrase, like every other optional field.
 *
 * The base mass is projected, not read: operationalMass only re-derives on the
 * cargo:massSettled flush (ships.js) and the registry skips cargo/ships while ui.docked —
 * the exact session in which this card renders — so after a buy the block lags the hold.
 * dryMass only moves on refit (recomputed synchronously), and cargo.usedMass is updated
 * synchronously by the single writer, so dryMass + usedMass is the always-current operational
 * mass; when the block is fresh the two are equal (ships.js: operationalMass = dryMass +
 * cargo.usedMass) and the forecast is identical either way.
 */
function loadHandlingForecast(state, def, units) {
  if (!(units > 0)) return null;
  const massPerU = def && Number.isFinite(def.massPerU) && def.massPerU > 0 ? def.massPerU : 0;
  if (!(massPerU > 0)) return null;
  const entity = state && state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(state.playerId)
    : null;
  const data = (entity && entity.data) || {};
  const derived = data.derived || null;
  if (!data.defId || !derived) return null;
  const cargo = (state && state.player && state.player.cargo) || null;
  const heldMass = cargo && Number.isFinite(Number(cargo.usedMass))
    ? Math.max(0, Number(cargo.usedMass))
    : 0;
  const dryMass = Number(derived.dryMass);
  const operationalMass = Number(derived.operationalMass);
  const baseMass = Number.isFinite(dryMass) && dryMass > 0
    ? dryMass + heldMass
    : (Number.isFinite(operationalMass) && operationalMass > 0 ? operationalMass : 0);
  if (!(baseMass > 0)) return null;
  const loadMassT = Math.round(units * massPerU * 10) / 10;
  const load = massLoadFactor(data.defId, baseMass + units * massPerU);
  return { loadMassT, thrustPct: Math.max(0, Math.round((1 - load) * 100)) };
}

function tradeRunCapacity(state, def, buyHere, margin) {
  const player = (state && state.player) || {};
  const cargo = player.cargo || {};
  const credits = Math.max(0, Number(player.credits) || 0);
  const vol = def && def.volPerU > 0 ? def.volPerU : 1;
  // Slot law: how many more units of this good the bag stacks is the hold's honest answer.
  const holdUnits = slotFitFor(state, def && def.id);
  const affordableUnits = buyHere > 0 ? Math.max(0, Math.floor(credits / buyHere)) : 0;
  const loadUnits = Math.max(0, Math.min(holdUnits, affordableUnits));
  let loadReason = 'no load available';
  if (loadUnits <= 0) {
    if (holdUnits <= 0) loadReason = 'hold full';
    else if (credits < buyHere) loadReason = 'need ' + fmtCr(buyHere) + ' CR/u';
  }
  // INF-085: name the binding constraint so the card can state its cargo limit.
  const loadBound = loadUnits <= 0 ? 'none' : (holdUnits <= affordableUnits ? 'hold' : 'credits');
  // SFQ-B084: the heavy-freight half of the same forecast — tonnes aboard and the thrust the
  // mass law will take from the flown accelerations at that load.
  const massForecast = loadHandlingForecast(state, def, loadUnits);
  return {
    holdUnits,
    affordableUnits,
    loadUnits,
    loadBound,
    loadCost: Math.round(loadUnits * buyHere),
    loadProfit: Math.round(loadUnits * margin),
    loadVolume: Math.round(loadUnits * vol * 10) / 10,
    ...(massForecast ? { loadMassT: massForecast.loadMassT, loadThrustPct: massForecast.thrustPct } : {}),
    loadReason,
  };
}

/**
 * INF-085: one trade-route card as reproducible forecast. Gross spread (buy→sell),
 * known cost (the load's purchase), net, cargo limit with its binding constraint, and
 * intelligence age are DISTINCT fields — never a bare "+X cr" that reads as guaranteed
 * profit. The destination price is remembered intel (memory/scan) or the live feed,
 * named as such; the route action itself is untouched.
 */
export function formatRouteCard(trade) {
  const units = Math.max(0, Math.floor(Number(trade && trade.loadUnits) || 0));
  const denied = units <= 0 ? explainDeniedLoad(trade) : null;
  if (denied) return { units: 0, sub: denied, profitText: '—' };
  const buy = Math.round(Number(trade && trade.buyHere) || 0);
  const sell = Math.round(Number(trade && trade.sellThere) || 0);
  const cost = Math.round(Number(trade && trade.loadCost) || 0);
  const net = Math.round(Number(trade && trade.loadProfit) || 0);
  const bound = trade && trade.loadBound === 'credits'
    ? 'credits bind'
    : trade && trade.loadBound === 'stock' ? 'station stock binds'
    : trade && trade.loadBound === 'margin' ? 'smaller load preserves margin'
    : `hold fits ${Math.max(0, Math.floor(Number(trade && trade.holdUnits) || 0))} units`;
  // SFQ-B084: the handling cost of the load, forecast before purchase. The tonnes ride the
  // same cargo.usedMass carrier the flight kernel feels; a penalty-free load prints the mass
  // alone (a full hold of feathers reads full volume, full thrust).
  const massT = Number(trade && trade.loadMassT);
  const thrustPct = Number(trade && trade.loadThrustPct);
  const mass = massT > 0
    ? ` · +${massT.toLocaleString('en-US')} t` + (thrustPct > 0 ? ` → -${Math.round(thrustPct)}% thrust` : '')
    : '';
  const intel = (trade && trade.intelLabel) || 'unknown intel';
  const demand = trade && trade.destinationDemand && trade.destinationDemand.label
    ? ` · ${trade.destinationDemand.label}` : '';
  const quoted = trade && trade.sourceQuoteExact === true;
  const cash = quoted && Number.isFinite(trade.cashAfterPurchase)
    ? ` · ${Math.floor(trade.cashAfterPurchase).toLocaleString('en-US')} cr left` : '';
  const basis = quoted ? 'local batch quoted' : 'spot estimate';
  const lane = trade && trade.laneRisk && trade.laneRisk.word ? ` · ${trade.laneRisk.word}` : '';
  return {
    units,
    sub: `${units} units · cost ${cost.toLocaleString('en-US')} · buy ${buy.toLocaleString('en-US')} → sell ${sell.toLocaleString('en-US')}${lane} · ${intel} · ${bound}${mass}${demand} · ${basis}${cash}`,
    profitText: net > 0 ? `${quoted ? 'Est. ' : ''}+${net.toLocaleString('en-US')} cr` : '—',
  };
}

function positiveQuote(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function knownMarketSnapshots(state) {
  const out = Object.create(null);
  const now = Math.max(0, Number(state && state.simTime) || 0);
  const add = (sid, cid, row, time, source, priority) => {
    if (!row || typeof row !== 'object') return;
    const seenAtT = Number(time);
    if (!Number.isFinite(seenAtT) || seenAtT < 0 || seenAtT > now) return;
    if (!(positiveQuote(row.sell) > 0)) return;
    const station = out[sid] || (out[sid] = { snapshot: Object.create(null) });
    const prior = station.snapshot[cid];
    if (prior && (prior.seenAtT > seenAtT || (prior.seenAtT === seenAtT && prior.priority >= priority))) return;
    station.snapshot[cid] = {
      buy: positiveQuote(row.buy), sell: positiveQuote(row.sell), seenAtT, intelSource: source, priority,
      demandMult: Number(row.demandMult) || 1,
      demandDrivers: Array.isArray(row.demandDrivers) ? row.demandDrivers.map((driver) => ({ ...driver })) : [],
    };
  };
  const memory = state && state.player && state.player.marketMemory;
  if (memory && typeof memory === 'object' && !Array.isArray(memory)) {
    for (const [sid, station] of Object.entries(memory)) {
      for (const [cid, q] of Object.entries(station || {})) {
        // quoteProvenance owns the tag contract: a remembered dock visit may be untagged or
        // carry 'dock'/'visit'/'market'; unknown tags fail closed so a live-feed row can
        // never masquerade as price memory.
        const prov = q ? quoteProvenance(q) : null;
        if (!prov) continue;
        const source = prov.source === 'dock' ? 'memory' : prov.source;
        add(sid, cid, q, q.seenAt, source, source === 'memory' ? 3 : source === 'uplink' ? 2 : 1);
      }
    }
  }
  for (const [sid, intel] of Object.entries(state && state.economy && state.economy.marketIntel || {})) {
    if (!intel || !intel.snapshot || (intel.source != null && !['uplink', 'survey', 'scan', 'scanned'].includes(intel.source))) continue;
    const source = intel.source === 'uplink' ? 'uplink' : intel.source === 'survey' ? 'survey' : 'scanned';
    for (const [cid, row] of Object.entries(intel.snapshot)) {
      add(sid, cid, row, row && row.seenAt != null ? row.seenAt : intel.seenAtT, source, source === 'uplink' ? 2 : 1);
    }
  }
  // Missing memory is unknown, including old saves. Never leak remote live books.
  return out;
}

export function describeTradeIntel(state, trade) {
  if (!trade) return 'unknown intel';
  if (trade.intelSource === 'market') return 'market feed';
  // INF-085: remembered prices carry their age — a 20-minute-old memory must read as
  // old on the card, not as timeless knowledge. The live feed stays ageless (it is now).
  const now = Math.max(0, Number(state && state.simTime) || 0);
  const seen = Math.max(0, Number(trade.seenAtT != null ? trade.seenAtT : trade.age) || 0);
  const ageS = Math.max(0, now - seen);
  const base = trade.intelSource === 'survey' ? 'survey' : trade.intelSource === 'scanned' ? 'scan'
    : trade.intelSource === 'uplink' ? 'uplink' : 'price memory';
  if (ageS < 120) return `${base} · fresh`;
  const minutes = Math.max(1, Math.round(ageS / 60));
  return `${minutes >= 15 ? 'stale ' : ''}${base} · ${minutes}m old`;
}

export function computeBestTrades(state, hereStationId, options = {}) {
  const hereMarket = state.economy && state.economy.markets && state.economy.markets[hereStationId];
  if (!hereMarket) return [];
  const knownMarkets = knownMarketSnapshots(state);
  const out = [];
  const denied = [];
  const noteDenied = (cmdtyId, def, denial) => {
    if (!explainDeniedLoad(denial)) return;
    if (denied.some((row) => row.cmdtyId === cmdtyId)) return;
    denied.push({
      denied: true,
      cmdtyId,
      cmdtyName: def.name,
      buyHere: 0,
      sellThere: 0,
      margin: 0,
      perVol: 0,
      destStation: hereStationId,
      age: 0,
      seenAtT: 0,
      intelSource: 'unknown',
      intelLabel: 'unknown intel',
      loadUnits: 0,
      loadProfit: 0,
      loadCost: 0,
      holdUnits: 0,
      loadBound: 'none',
      reason: denial.reason,
      holdLimited: denial.holdLimited === true,
      acceptQty: denial.acceptQty,
      loadReason: denial.loadReason,
      outage: denial.outage,
    });
  };
  for (const cmdtyId in hereMarket) {
    const entry = hereMarket[cmdtyId];
    if (!entry || !(Number(entry.lastBuy) > 0)) continue;
    const def = COMMODITY_BY_ID.get(cmdtyId);
    if (!def) continue;
    const vol = def.volPerU > 0 ? def.volPerU : 1;
    // Runtime callers supply the local quote owner. The no-owner path is retained for
    // read-only legacy projections and is explicitly labelled a spot estimate, not a quote.
    const quote = typeof options.quote === 'function'
      ? (n) => options.quote(hereStationId, cmdtyId, 'buy', n) : null;
    let unitQuote = null;
    if (quote) { try { unitQuote = quote(1); } catch (_) { unitQuote = null; } }
    if (quote && (!unitQuote || !unitQuote.ok || unitQuote.qty !== 1)) {
      noteDenied(cmdtyId, def, unitQuote);
      continue;
    }
    const buyHere = unitQuote ? unitQuote.total : entry.lastBuy;
    let bestSell = -1, bestStation = null, bestSeen = 0, bestSource = 'unknown', bestDemand = null;
    for (const sid in knownMarkets) {
      if (sid === hereStationId) continue;
      const known = knownMarkets[sid];
      const snap = known.snapshot || {};
      const s = snap[cmdtyId];
      if (!s || !(Number(s.sell) > 0)) continue;
      if (s.sell > bestSell) {
        bestSell = s.sell;
        bestStation = sid;
        bestSeen = s.seenAtT;
        bestSource = s.intelSource;
        bestDemand = s;
      }
    }
    if (!bestStation || bestSell <= buyHere) continue;
    const margin = bestSell - buyHere;
    let load = tradeRunCapacity(state, def, buyHere, margin);
    if (quote) {
      const planned = planTradeLoad({
        credits: Number(state.player && state.player.credits),
        reserveCredits: options.reserveCredits == null ? 0 : options.reserveCredits,
        holdUnits: load.holdUnits,
        stockUnits: Math.max(0, Math.floor(Number(entry.stock) - 1)),
        sellEstimate: bestSell, quote,
      });
      if (!planned) {
        noteDenied(cmdtyId, def, unitQuote && explainDeniedLoad(unitQuote) ? unitQuote : load);
        continue;
      }
      const handling = loadHandlingForecast(state, def, planned.loadUnits);
      load = { ...planned, loadVolume: Math.round(planned.loadUnits * vol * 10) / 10,
        ...(handling ? { loadMassT: handling.loadMassT, loadThrustPct: handling.thrustPct } : {}),
        sourceQuoteExact: true, loadReason: 'estimated margin before flight costs' };
    } else {
      load.sourceQuoteExact = false;
      load.loadReason = 'spot estimate; no executable purchase quote';
    }
    const perVol = margin / vol;
    const destinationDemandSummary = summarizeDemandDrivers(
      bestDemand && bestDemand.demandDrivers,
      bestDemand && bestDemand.demandMult,
    );
    const trade = {
      cmdtyId,
      cmdtyName: def.name,
      buyHere,
      sellThere: bestSell,
      margin,
      perVol,
      destStation: bestStation,
      laneRisk: routeLaneRisk(state, hereStationId, bestStation),
      age: bestSeen,
      seenAtT: bestSeen,
      intelSource: bestSource,
      destinationDemand: {
        multiplier: Number(bestDemand && bestDemand.demandMult) || 1,
        label: destinationDemandSummary ? destinationDemandSummary.shortLabel : 'Market price advantage',
        direction: destinationDemandSummary ? destinationDemandSummary.direction : 'flat',
        drivers: Array.isArray(bestDemand && bestDemand.demandDrivers)
          ? bestDemand.demandDrivers.map((driver) => ({ ...driver }))
          : [],
      },
      ...load,
    };
    trade.intelLabel = describeTradeIntel(state, trade);
    out.push(trade);
  }
  out.sort((a, b) => (b.loadProfit - a.loadProfit) || (b.perVol - a.perVol) || a.cmdtyId.localeCompare(b.cmdtyId) || a.destStation.localeCompare(b.destStation));
  if (!out.length && denied.length) {
    denied.sort((a, b) => a.cmdtyId.localeCompare(b.cmdtyId));
    return denied.slice(0, 5);
  }
  return out.slice(0, 5);
}

/**
 * The nearest live station that pays for `commodityId`, measured from the player's
 * entity over the sector plane. "Buys" is priced through `unitPrice` — the same
 * market read the trade screen quotes — so a station without a paying quote is not
 * a buyer. Gates, wormholes and dockless bodies are not buyers either.
 */
function nearestCargoBuyerStationId(state, ctx, commodityId) {
  if (!state || !commodityId) return null;
  const player = state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(state.playerId) : null;
  const pos = player && player.pos;
  const ents = state.entities && typeof state.entities.values === 'function'
    ? state.entities.values()
    : (Array.isArray(state.entityList) ? state.entityList : []);
  let bestId = null;
  let bestD2 = Infinity;
  for (const e of ents) {
    if (!e || e.alive === false || e.type !== 'station' || !e.pos) continue;
    const data = e.data || {};
    if (data.isGate === true || data.isWormhole === true || data.dockless === true) continue;
    const stationId = data.stationId;
    if (!stationId) continue;
    const price = unitPrice(ctx, stationId, commodityId, 'sell');
    if (!(price != null && price > 0)) continue;
    const d2 = pos && Number.isFinite(e.pos.x) && Number.isFinite(e.pos.z)
      && Number.isFinite(pos.x) && Number.isFinite(pos.z)
      ? (e.pos.x - pos.x) ** 2 + (e.pos.z - pos.z) ** 2
      : 0;
    if (d2 < bestD2) { bestD2 = d2; bestId = stationId; }
  }
  return bestId;
}

/**
 * Resolves the sell price of a single commodity unit in the current context.
 * Destination station takes priority; fallback checks best-known buyer, then local sector stations.
 * Returns { unitSell, unsellable }.
 */
export function resolveCargoSellPrice(state, ctx, commodityId, destinationStationId = null) {
  if (!state || !commodityId || isUnsellableCargo(state, commodityId)) {
    return { unitSell: 0, unsellable: true };
  }
  return quoteCargoMarket(state, ctx || { state }, commodityId, destinationStationId);
}

function quoteCargoMarket(state, context, commodityId, destinationStationId) {
  if (destinationStationId) {
    const price = unitPrice(context, destinationStationId, commodityId, 'sell');
    if (price != null && price > 0) {
      return { unitSell: Math.round(price), unsellable: false };
    }
    return { unitSell: 0, unsellable: true };
  }
  // No destination set: the fallback is the NEAREST station that buys the cargo,
  // quoted through the same market price helper — never the highest remembered
  // sell, which lets stale remote intel outbid the buyer actually in reach.
  const buyerStationId = nearestCargoBuyerStationId(state, context, commodityId);
  if (buyerStationId) {
    const price = unitPrice(context, buyerStationId, commodityId, 'sell');
    if (price != null && price > 0) {
      return { unitSell: Math.round(price), unsellable: false };
    }
  }
  return { unitSell: 0, unsellable: true };
}

/**
 * Calculates hold contents worth and formats the flight cargo bar readout.
 * EC-G19 §5: "HOLD 12/40 · ≈ 3,480 cr"
 * Quotes only free units in the hold and indicates when some cargo cannot be sold.
 */
export function calculateHoldWorth(state, ctx) {
  const context = ctx || { state };
  const s = (ctx && ctx.state) || state;
  const c = (s && s.player && s.player.cargo) || {};
  const items = c.items || {};
  // The HOLD line reads the bag (stacks over slots); volume stays an inspector readout.
  const slotted = Array.isArray(c.slots) || Number.isFinite(c.slotCount);
  const used = slotted ? Math.min((c.slots || []).length, Number(c.slotCount) || 0)
    : Math.round(Number(c.usedVolume) || 0);
  const cap = slotted ? Math.round(Number(c.slotCount) || 0)
    : Math.round(Number(c.capVolume) || 40);

  // Destination resolution: nav waypoint station, or active job destination
  let destStationId = null;
  if (s?.nav?.waypoint?.stationId) {
    destStationId = s.nav.waypoint.stationId;
  } else if (s?.player?.waypoint?.stationId) {
    destStationId = s.player.waypoint.stationId;
  } else if (s?.missions?.active && Array.isArray(s.missions.active)) {
    const trackedId = s.ui?.trackedMissionId;
    const tracked = trackedId ? s.missions.active.find((m) => m && m.id === trackedId) : null;
    const mission = tracked || s.missions.active.find((m) => m && m.status === 'active' && (m.destStationId || m.destinationStationId || m.targetStationId || m.params?.destinationStationId || m.params?.destStationId));
    if (mission) {
      destStationId = mission.destStationId || mission.destinationStationId || mission.targetStationId || mission.params?.destinationStationId || mission.params?.destStationId || null;
    }
  }

  let totalWorth = 0;
  let hasUnsellable = false;

  for (const [cmdtyId, qtyVal] of Object.entries(items)) {
    const qty = Math.max(0, Math.floor(Number(qtyVal) || 0));
    if (qty <= 0) continue;
    const freeQty = sellableCargoQuantity(s, cmdtyId);
    if (freeQty < qty) hasUnsellable = true;
    if (freeQty === 0) continue;

    const priceInfo = quoteCargoMarket(s, context, cmdtyId, destStationId);
    if (priceInfo.unsellable || priceInfo.unitSell <= 0) {
      hasUnsellable = true;
    } else {
      totalWorth += freeQty * priceInfo.unitSell;
    }
  }

  // Loose cargo on the Line (towed)
  let towedCount = 0;
  const tether = s?.player?.tether;
  if (tether && tether.active && tether.targetId != null) {
    const target = s?.entities?.get
      ? s.entities.get(tether.targetId)
      : (s?.entityList || []).find((e) => e && e.id === tether.targetId);
    if (target && target.alive !== false) {
      const isLooseCargo = target.type === 'cargo'
        || target.type === 'payload'
        || target.type === 'ore'
        || target.data?.kind === 'payload'
        || target.data?.payloadType === 'cargo_pod'
        || !!target.data?.commodityId
        || !!target.commodityId
        || !!target.isCargoPod;
      if (isLooseCargo) {
        towedCount = 1;
        const cmdtyId = target.data?.commodityId || target.commodityId || target.data?.oreType || target.data?.mineralId || 'cmdty_scrap_metal';
        const qty = Math.max(1, Math.floor(Number(target.data?.amount ?? target.data?.qty ?? target.qty) || 1));
        const priceInfo = resolveCargoSellPrice(s, context, cmdtyId, destStationId);
        if (priceInfo.unsellable || priceInfo.unitSell <= 0) {
          hasUnsellable = true;
        } else {
          totalWorth += qty * priceInfo.unitSell;
        }
      }
    }
  }

  const worthFormatted = formatCount(totalWorth, s);
  let text = `HOLD ${used}/${cap} · ≈ ${worthFormatted} cr`;
  if (hasUnsellable) text += " · some cargo can't be sold";
  if (towedCount > 0) text += ` + ${towedCount} towed`;

  return {
    used,
    cap,
    destStationId,
    totalWorth,
    hasUnsellable,
    towedCount,
    text,
  };
}
