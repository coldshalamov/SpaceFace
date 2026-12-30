import { COMMODITIES , COMMODITY_BY_ID, COMMODITY_NAME_BY_ID } from '../../data/commodities.js';
import {
  economyBaseEqForSize,
  economyEquilibriumForListing,
  economySpotPriceForRole,
  economyStockTargetForRole,
  priceMult,
} from '../../systems/economy.js';
import { sectorSignalFor, effectiveDangerTierFor } from '../../systems/sectorForecast.js';
import { getDerivedStats } from '../../systems/shipSpec.js';
import { shipworksStationAccess } from '../../systems/shipworksAccess.js';
import { SHIP_BY_ID as SHIP_DEF_BY_ID } from '../../data/ships.js';
import { stationInfoFor } from '../../systems/missionShared.js';
import { rankTradeRoutes } from '../chart/chartWorldModel.js';
import { slotFitFor } from '../../systems/cargoHold.js';
import { sellableCargoQuantity } from '../../systems/cargoReservations.js';
import { inShipStores } from '../../systems/shipStores.js';
import {
  activeDriveForState,
  computeDiscoveredRoute,
  machineRouteStanding,
  wormholeGateCheck,
} from '../../systems/routePlanner.js';
import { SECTOR_ORIGIN_LATTICE_WU, sectorGlobalOrigin } from '../../data/sectorCoordinates.js';
import { stationPositionById, stationSectorIdById } from './stationPlaces.js';

const DEFAULT_RISK = 0.18;
/** A berth nothing can place counts as one short sector crossing away, never as next door. */
const UNPLACED_DISTANCE_WU = 4 * SECTOR_ORIGIN_LATTICE_WU;

function clamp01(value) {
  return Math.max(0, Math.min(1, Number(value) || 0));
}

function currentSectorId(state) {
  return state && state.world && (state.world.currentSectorId || state.world.sectorId) || null;
}

function playerEntity(state) {
  if (!state) return null;
  const entities = state.entities;
  if (!entities || typeof entities.get !== 'function') return null;
  return entities.get(state.playerId) || null;
}

function sectorRecords(state) {
  const list = state && state.world && state.world.sectors;
  return list && typeof list === 'object' ? Object.values(list) : [];
}

// One station lookup for the trade lanes: the shared catalogue (authored table, then runtime
// berths in state.content.sectors). world.sectors shares the same station objects.
function stationEntry(state, stationId) {
  const info = stationInfoFor(state, stationId);
  return info ? { record: info.record || null, sectorId: info.sectorId || null, name: info.name } : null;
}

function findStationRecord(state, stationId) {
  const entry = stationEntry(state, stationId);
  return (entry && entry.record) || null;
}

function stationNameById(state, stationId) {
  const entry = stationEntry(state, stationId);
  const rec = entry && entry.record;
  return (rec && (rec.name || rec.stationName)) || (entry && entry.name) || stationId || 'Station';
}

function stationRoleForCommodity(def, stationType) {
  if (!def || !stationType) return 'none';
  if ((def.producedBy || []).includes(stationType)) return 'produce';
  if ((def.consumedBy || []).includes(stationType)) return 'consume';
  return 'none';
}

function stationInfoForBeacon(state, stationId) {
  const rec = findStationRecord(state, stationId);
  return {
    id: stationId,
    name: (rec && (rec.name || rec.stationName)) || stationId,
    type: (rec && (rec.type || rec.stationTypeId)) || '',
    size: (rec && rec.size) || 'M',
    marketEquilibriumFactors: (rec && rec.marketEquilibriumFactors) || null,
  };
}

function marketEntryForStationCommodity(state, stationId, commodityId) {
  const markets = state && state.economy && state.economy.markets;
  const stationMarket = markets && markets[stationId];
  return stationMarket && stationMarket[commodityId] ? stationMarket[commodityId] : null;
}

function buildModelBeacon(state, stationId, nowS) {
  const info = stationInfoForBeacon(state, stationId);
  const quotes = {};
  const baseEq = economyBaseEqForSize(info.size || 'M');
  for (const def of COMMODITIES) {
    if (!def || !def.id) continue;
    const role = stationRoleForCommodity(def, info.type);
    const equilibrium = Math.max(1, economyEquilibriumForListing(info, def.id, role, baseEq));
    const stockTarget = Math.max(1, economyStockTargetForRole(role, baseEq) || equilibrium);
    const market = marketEntryForStationCommodity(state, stationId, def.id);
    // Guard on the ENTRY first: Number(null && x) is Number(null) === 0, which is finite, so the
    // old shape took the live-market branch with a null market and threw reading `.stock`.
    const stock = market != null && Number.isFinite(Number(market.stock))
      ? Math.max(0, Number(market.stock))
      : stockTarget;
    const buy = market != null && Number.isFinite(Number(market.lastBuy))
      ? Math.max(1, Number(market.lastBuy))
      : Math.max(1, economySpotPriceForRole(def, role, 'buy', { baseEq, stock }));
    const sell = market != null && Number.isFinite(Number(market.lastSell))
      ? Math.max(1, Number(market.lastSell))
      : Math.max(1, economySpotPriceForRole(def, role, 'sell', { baseEq, stock }));
    const demand = role === 'consume'
      ? Math.max(20, Math.round(equilibrium * 0.08))
      : role === 'none'
        ? Math.max(10, Math.round(equilibrium * 0.04))
        : 0;
    const elasticity = Number(def && def.elasticity) || 1;
    const mid = Math.max(1, Number(def && def.basePrice) || 1) * priceMult(Math.max(1, stock), baseEq, elasticity);
    const loMid = Math.max(1, Number(def && def.basePrice) || 1) * priceMult(Math.max(1, stock + 1), baseEq, elasticity);
    const hiMid = Math.max(1, Number(def && def.basePrice) || 1) * priceMult(Math.max(1, stock - 1), baseEq, elasticity);
    const modelBandPct = Math.max(0, ((Math.max(hiMid, loMid) - Math.min(hiMid, loMid)) / Math.max(1, mid)) * 50);
    quotes[def.id] = { buy, sell, stock, demand, source: 'model', approx: true, modelBandPct };
  }
  return {
    stationId,
    quotes,
    capturedAtS: nowS,
    reliability: 0.45,
    source: 'model',
  };
}

function marketIntelBeacons(state, nowS) {
  const intel = state && state.economy && state.economy.marketIntel;
  const out = [];
  if (!intel || typeof intel !== 'object') return out;
  for (const stationId of Object.keys(intel)) {
    const entry = intel[stationId];
    if (!entry || !entry.snapshot) continue;
    const quotes = {};
    for (const commodityId of Object.keys(entry.snapshot)) {
      const q = entry.snapshot[commodityId] || {};
      quotes[commodityId] = {
        buy: q.buy || q.mid || 0,
        sell: q.sell || q.mid || 0,
        stock: q.stock || 0,
        demand: q.role === 'consume' ? 100 : 0,
        source: 'memory',
      };
    }
    out.push({
      stationId,
      quotes,
      capturedAtS: Number(entry.seenAtT) || nowS,
      reliability: 1,
      source: 'memory',
    });
  }
  return out;
}

function modelAndMemoryBeacons(state, nowS) {
  const byStation = new Map();
  for (const sector of sectorRecords(state)) {
    for (const station of (sector && sector.stations) || []) {
      if (!station || !station.id) continue;
      byStation.set(station.id, buildModelBeacon(state, station.id, nowS));
    }
  }
  for (const memory of marketIntelBeacons(state, nowS)) {
    const prev = byStation.get(memory.stationId) || {
      stationId: memory.stationId,
      quotes: {},
      capturedAtS: nowS,
      reliability: 0.35,
      source: 'model',
    };
    for (const commodityId of Object.keys(memory.quotes || {})) {
      const modelQuote = prev.quotes[commodityId] || null;
      prev.quotes[commodityId] = {
        ...memory.quotes[commodityId],
        source: 'memory',
        approx: false,
        modelSell: modelQuote && Number(modelQuote.sell),
        modelBandPct: modelQuote && Number(modelQuote.modelBandPct),
      };
    }
    prev.capturedAtS = Math.max(prev.capturedAtS || 0, memory.capturedAtS || nowS);
    prev.reliability = Math.max(prev.reliability || 0, memory.reliability || 1);
    prev.source = 'memory';
    byStation.set(memory.stationId, prev);
  }
  return Array.from(byStation.values());
}

function nearestStationIdToPlayer(state) {
  const player = playerEntity(state);
  if (!player || !player.pos) return null;
  let bestId = null;
  let bestDist = Infinity;
  for (const sector of sectorRecords(state)) {
    for (const station of (sector && sector.stations) || []) {
      if (!station || !station.id) continue;
      const pos = stationPositionById(state, station.id);
      if (!pos) continue;
      const dist = Math.hypot(pos.x - player.pos.x, pos.z - player.pos.z);
      if (dist < bestDist) {
        bestDist = dist;
        bestId = station.id;
      }
    }
  }
  return bestId;
}

function heldCargoLots(state) {
  const hold = state && state.player && state.player.cargo;
  const items = hold && hold.items;
  if (!items || typeof items !== 'object') return [];
  const tradeLots = (state.player && state.player.tradeLots) || {};
  const lots = [];
  for (const commodityId of Object.keys(items)) {
    if (inShipStores(commodityId)) continue;
    const qty = sellableCargoQuantity(state, commodityId);
    if (!(qty > 0)) continue;
    // FB-048: cost basis is the FIFO average of the surviving buy lots — the number the hold
    // actually cost, not a hardcoded zero that made every lot read as free money.
    const queue = Array.isArray(tradeLots[commodityId]) ? tradeLots[commodityId] : null;
    let basisUnits = 0;
    let basisCost = 0;
    if (queue) {
      for (const lot of queue) {
        const u = Math.max(0, Math.floor(Number(lot && lot.qty) || 0));
        basisCost += u * (Number(lot && lot.unit) || 0);
        basisUnits += u;
      }
    }
    lots.push({
      commodityId,
      units: qty,
      costBasis: basisUnits > 0 ? basisCost / basisUnits : 0,
      sellHint: 0,
      source: 'held',
    });
  }
  return lots;
}

function createRiskEstimator(state) {
  const pairMemo = new Map();
  return (originStationId, destinationStationId) => {
    const fromSectorId = originStationId === 'HERE'
      ? currentSectorId(state)
      : stationSectorIdById(state, originStationId);
    const toSectorId = destinationStationId === 'HERE'
      ? currentSectorId(state)
      : stationSectorIdById(state, destinationStationId);
    if (!fromSectorId || !toSectorId) return DEFAULT_RISK;
    const key = fromSectorId < toSectorId
      ? `${fromSectorId}|${toSectorId}`
      : `${toSectorId}|${fromSectorId}`;
    if (pairMemo.has(key)) return pairMemo.get(key);
    const a = sectorSignalFor(state, fromSectorId);
    const b = sectorSignalFor(state, toSectorId);
    const danger = ((clamp01(a && a.danger) + clamp01(b && b.danger)) * 0.5);
    const tier = Math.max(
      0,
      Number(effectiveDangerTierFor(state, fromSectorId)) || 0,
      Number(effectiveDangerTierFor(state, toSectorId)) || 0,
    );
    const risk = clamp01((danger * 0.74) + (clamp01(tier / 4) * 0.26));
    pairMemo.set(key, risk);
    return risk;
  };
}

/** Centres of the sectors passed through on the plotted road, or none when it is a direct hop. */
function roadCentres(state, fromSectorId, toSectorId) {
  if (!fromSectorId || !toSectorId || fromSectorId === toSectorId) return [];
  const world = { ...state.world, currentSectorId: fromSectorId, discovery: state.world.discovery || {} };
  const route = computeDiscoveredRoute({ world }, toSectorId, 'fuel', {
    drive: activeDriveForState(state),
    wormholeGate: (_state, sector) => wormholeGateCheck(state, sector, machineRouteStanding).status,
  });
  return route ? route.legs.slice(0, -1).map((leg) => sectorGlobalOrigin(leg.to)) : [];
}

/** Flying time along the road the route planner would plot, at the ship's own speed. */
function createTravelEstimator(state) {
  const player = playerEntity(state);
  const speed = Math.max(50, (player && player.maxSpeed) || 200);
  const memo = new Map();
  const placeOf = (id) => (id === 'HERE'
    ? { pos: (player && player.pos) || null, sectorId: currentSectorId(state) }
    : { pos: stationPositionById(state, id), sectorId: stationSectorIdById(state, id) });
  return (originId, destinationId) => {
    const key = `${originId}|${destinationId}`;
    if (memo.has(key)) return memo.get(key);
    const from = placeOf(originId);
    const to = placeOf(destinationId);
    let dist = UNPLACED_DISTANCE_WU;
    if (from.pos && to.pos) {
      dist = 0;
      let last = from.pos;
      for (const point of [...roadCentres(state, from.sectorId, to.sectorId), to.pos]) {
        dist += Math.hypot(point.x - last.x, point.z - last.z);
        last = point;
      }
    }
    const travel = { timeS: dist / speed, fuel: dist * 0.01 };
    memo.set(key, travel);
    return travel;
  };
}

export function buildTradeLanesModel(state, limit = 5, options = {}) {
  const nowS = Math.max(0, Number(state && state.simTime) || 0);
  const beacons = modelAndMemoryBeacons(state, nowS);
  const player = playerEntity(state);
  const cargoState = state && state.player && state.player.cargo;
  const cargoCapacity = Math.max(1, Number(cargoState && cargoState.capVolume)
    || (player && player.data && player.data.cargoCap) || 40);
  const includeHeldCargo = options.includeHeldCargo !== false;
  const heldLots = includeHeldCargo ? heldCargoLots(state) : [];
  const hasHold = heldLots.length > 0;
  const fallbackStation = beacons[0] && beacons[0].stationId || null;
  const currentStation = hasHold ? 'HERE' : (nearestStationIdToPlayer(state) || fallbackStation);
  const heldCargo = hasHold ? {
    stationId: 'HERE',
    capturedAtS: nowS,
    reliability: 1,
    lots: heldLots,
  } : null;

  // All candidate buyers share the same hold. Check each stack once per chart refresh.
  const room = new Map();
  function loadCapacityFor(id) {
    if (inShipStores(id)) return 0;
    if (!cargoState) return cargoCapacity;
    if (!room.has(id)) room.set(id, slotFitFor(state, id));
    return room.get(id);
  }
  let routes = [];
  try {
    routes = rankTradeRoutes({
      beacons,
      cargoCapacity,
      loadCapacityFor,
      currentStationId: currentStation,
      travelEstimator: createTravelEstimator(state),
      riskEstimator: createRiskEstimator(state),
      nowS,
      heldCargo,
      sortBy: options.sortBy === 'safest' ? 'safest' : 'best',
    }) || [];
  } catch (_) {
    routes = [];
  }
  return routes.slice(0, Math.max(1, limit)).map((route) => {
    const source = route.originSynthetic
      ? 'HERE'
      : String(route.source || '').toLowerCase() === 'memory'
        ? 'MEMORY'
        : 'MODEL';
    return {
      ...route,
      source,
      originName: route.originSynthetic ? 'HERE (cargo hold)' : stationNameById(state, route.originId),
      destinationName: stationNameById(state, route.destinationId),
      commodityName: COMMODITY_NAME_BY_ID.get(route.commodityId) || route.commodityId,
      destSectorId: stationSectorIdById(state, route.destinationId),
      modelApprox: source === 'MODEL',
    };
  });
}


function parkedHoldUnits(owned) {
  const items = owned && owned.cargo && owned.cargo.items;
  if (!items || typeof items !== 'object') return 0;
  let units = 0;
  for (const id of Object.keys(items)) units += Math.max(0, Math.floor(Number(items[id]) || 0));
  return units;
}

/**
 * FB-061 — the cargo-deck read for the fleet panel: which parked hulls still carry a hold,
 * whether this berth has a shipyard deck crew, and what the live hold holds. Pure read; the
 * transfer verbs emit ui:transferParkedCargo and the cargo system performs the move.
 */
export function buildParkedHoldModel(state) {
  const player = state && state.player;
  const ownedShips = player && Array.isArray(player.ownedShips) ? player.ownedShips : [];
  const live = player && player.cargo && player.cargo.items ? player.cargo : null;
  const activeIndex = Math.max(0, Math.floor(Number(player && player.activeShipIndex) || 0));
  const access = shipworksStationAccess(state);
  let activeUnits = 0;
  if (live) {
    for (const id of Object.keys(live.items)) activeUnits += Math.max(0, Math.floor(Number(live.items[id]) || 0));
  }
  const holds = ownedShips.map((owned, index) => {
    if (!owned || index === activeIndex) return null;
    const def = SHIP_DEF_BY_ID.get(owned.defId) || null;
    const derived = getDerivedStats(owned.defId, owned.fittings || [], player);
    return {
      index,
      defId: owned.defId || null,
      name: (def && def.name) || 'hull',
      units: parkedHoldUnits(owned),
      usedVolume: Math.max(0, Number(owned.cargo && owned.cargo.usedVolume) || 0),
      capVolume: Math.max(0, Number(derived && derived.cargoCap) || 0),
    };
  }).filter(Boolean);
  return {
    dockedAtShipyard: !!access.hull,
    stationId: access.stationId || null,
    activeIndex,
    activeUnits,
    activeUsedVolume: Math.max(0, Number(live && live.usedVolume) || 0),
    activeCapVolume: Math.max(0, Number(live && live.capVolume) || 0),
    shipCount: ownedShips.length,
    holds,
  };
}

export const __cargoDeckInternals = Object.freeze({
  stationSectorIdById,
  stationPositionById,
  stationNameById,
  createTravelEstimator,
  nearestStationIdToPlayer,
  heldCargoLots,
  createRiskEstimator,
  COMMODITY_BY_ID,
});
