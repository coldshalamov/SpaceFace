// The owner and the presentation mirror share these calculations. Only the owner installs simulation commands.
import { COMMODITY_BY_ID as CMDTY_BY_ID } from '../data/commodities.js';
import { traderFeeScale, traderServiceScale, traderVolumeBuyScale, traderVolumeSellMult } from '../data/pilotWork.js';
import { ECONOMY_BALANCE as BALANCE } from '../data/economyDerived.js';
import { stationInfo, toleratesContraband } from '../economy/stationMarketProfile.js';
import { normalizedTradeQuantity, settleCredits, commodityStandingMultipliers } from '../economy/economyMath.js';
import { hasTethysBlackMarketAccess, TETHYS_BLACK_MARKET_RUN } from '../data/tethysBlackMarket.js';
import { liveStationConditions, stationServiceMult, stationTradeMultParts, fuelTankBuyMult } from '../economy/stationConditions.js';
import { RECIPES } from '../data/mining.js';
import { reservedCargoQuantity, sellableCargoQuantity } from './cargoReservations.js';
import { slotFitFor } from './cargoHold.js';
import {
  DENT_DEV_LO, DENT_DEV_HI, marketMidAt, marketAvgMidAt, eventSpreadAt, eventsAffecting,
  shelfUnitsAt, marketContextFor, listingDefFor,
} from '../economy/marketModel.js';
import { pressureRecipesForRegion } from '../economy/regionalSupply.js';
import { effectiveDemandFor } from '../economy/demandModel.js';
import { priceModForState, rankServiceDiscount } from './factions.js';
import { swarmCrossoverServiceDiscount } from '../data/swarmCrossover.js';
import { endingStationTradeMults } from '../story/endings/worldAfter.js';
import { hasFittedModuleFlag } from '../core/fittedModules.js';
import { contaminationSaleMult } from '../data/alienEcology.js';

// ---- tunables (design/specs/03 "Formulas") ------------------------------------------------
// M3 courier/freight balance (2026-07): produce=2.0 / consume=0.35 at baseEq=1000 left a permanent
// ~85% freestyle margin with <1% price impact on starter-scale lots, so same-sector arbitrage
// compounded through 90 minutes (saleProceeds dominated missions). Causal levers (not Courier tax):
//   1) milder produce/consume stock targets compress structural route spreads;
//   2) moderately shallower baseEq makes freighter lots move the book (capacity sweet spot);
//   3) slightly slower drift keeps flooded/drained lanes cooler between hauls.
// Generated work-budget projections. Stock depth varies by commodity, not just station size.
export const BASE_EQ_DEFAULT = BALANCE.market.baseEqDefault;

export const ROLE_FACTOR = BALANCE.market.roleFactor;

export const SIZE_FACTOR = { S: 0.5, M: 1, L: 2 };

export const PRICE_MULT_LO = BALANCE.market.priceLo, PRICE_MULT_HI = BALANCE.market.priceHi;

export const SPREAD_BASE = BALANCE.market.spread;

export const SPREAD_LO = 0.04, SPREAD_HI = 0.40;

const FRONTIER_SPREAD_BONUS = 0.06;

// service prices — used by ui:service refuel/repair/ammo/hull_wash
export const FUEL_UNIT_CR = 6;

export const REPAIR_HP_CR = 0.9;

export const AMMO_UNIT_CR = 12;

export const HULL_WASH_CR = 75;

// PQ-155.03 sink: a Pitborn yard buys out a claimed salvage right at a premium over a medium
// kill's chip line (2 chips × 60–120 cr). Rights stay scarce by mint, not by a cheap sink.
export const SALVAGE_RIGHT_CR = 150;

export const SERVICE_PRICES = Object.freeze({
  fuelCrPerUnit: FUEL_UNIT_CR,
  repairCrPerHp: REPAIR_HP_CR,
  ammoCrPerUnit: AMMO_UNIT_CR,
  hullWashCr: HULL_WASH_CR,
  salvageRightCr: SALVAGE_RIGHT_CR,
});

/**
 * Docked-service unit price after the standing discount — the one source the quote layer and
 * the charge both read, so the number on the button is the number the yard takes. The rank
 * that matters is the player's standing with the docked station's own faction; only a docked
 * service honors it, so the off-station emergency reserve and depot running costs stay at list.
 * A proven Swarm Yard Chit rides beside standing under the same docked-only rule — the crossover
 * ledger's own credential, stacked on whatever the berth's faction already grants (SWARM-06 §8).
 */
export function serviceUnitCr(state, baseCr, service = null) {
  const stationId = state && state.ui && state.ui.dockedStationId;
  const info = stationId ? stationInfo(state, stationId) : null;
  // THE WORLD REMEMBERS — a strike makes the yard costlier, a boom makes it cheaper. Only a named
  // yard service ('repair' | 'refuel') reads the berth's condition.
  const condition = stationId && service ? stationServiceMult(state, stationId, service) : 1;
  const chit = stationId ? swarmCrossoverServiceDiscount() : 0;
  // Quick Turn (Trading, t2): a pilot who turns berths fast pays a third less on the two
  // docked yard services the card names — hull repair and refuel. Undocked and ammo stay list.
  const quickTurn = stationId && (service === 'repair' || service === 'refuel') ? traderServiceScale(state) : 1;
  return baseCr * (1 - rankServiceDiscount(state, info && info.factionId)) * (1 - chit) * condition * quickTurn;
}

/** Live hull-insurance defaults. The deductible is the named sink PQ-155.01 reads. */
export const INSURANCE_DEFAULTS = Object.freeze({
  rate: 0.6,
  deductibleCr: 500,
});

/**
 * stationServiceOutage(state, stationId, service) -> { untilSimTime, cause, remainingS } | null.
 * The one read for "is this berth's yard down right now" — now an alias over the station-condition
 * record (`outageRepairUntil`), with the legacy `stationOutages[id].<service>Until` shape still
 * honored on read. Economy writes outages (dock slams); the service handler and the UI quote read them.
 */
export function stationServiceOutage(state, stationId, service) {
  if (!state || !stationId) return null;
  if (service === 'repair') {
    const live = liveStationConditions(state, stationId, null);
    return live && live.outage
      ? { untilSimTime: live.outage.untilSimTime, cause: live.outage.cause, remainingS: live.outage.remainingS }
      : null;
  }
  const legacy = state.economy && state.economy.stationOutages && state.economy.stationOutages[stationId];
  if (!legacy || typeof legacy !== 'object') return null;
  const until = Number(legacy[`${service}Until`]);
  const now = Number(state.simTime) || 0;
  if (!Number.isFinite(until) || until <= now) return null;
  return { untilSimTime: until, cause: legacy.cause || null, remainingS: until - now };
}

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

export const round = Math.round;

export function commodityDef(state, id) {
  const reg = state && state.content && state.content.commodities;
  if (reg) {
    const c = Array.isArray(reg) ? reg.find((x) => x.id === id) : reg[id];
    if (c) return c;
  }
  return CMDTY_BY_ID.get(id) || null;
}

// A station with an authored regional produce recipe makes the good locally, so it lists and
// sells it even when the commodity's marketTier is above the sector tier (VERB-09 Helios).
// Deep-world goods (marketTier 3+) stay gated regardless — a local produce line never stocks
// resources that only exist deeper in the world (ECON-01).
export const PRODUCE_OVERRIDES_TIER_UP_TO = 2;

function producedAtStation(info, stationId, def) {
  if (!def || !info || !info.sectorId) return false;
  if ((Number(def.marketTier) || 0) > PRODUCE_OVERRIDES_TIER_UP_TO) return false;
  for (const recipe of pressureRecipesForRegion(info.sectorId)) {
    if (recipe.role === 'produce' && recipe.stationId === stationId && recipe.commodityId === def.id) return true;
  }
  return false;
}

// Shared empty demand-driver row set. demandModel already returns frozen rows; this covers the
// defensive non-array fallback and normalizes a missing cache without allocating per call.
const EMPTY_DRIVERS = Object.freeze([]);

// Structural equality for demand-driver rows, replacing the old JSON.stringify pair that built two
// full strings per listing per tick just to say "unchanged". Rows are flat frozen objects of
// primitives from demandModel.driverFor (single fixed key set since that model's introduction;
// spread clones and save/load round-trips preserve its key order), so length + own-key/value
// comparison is exactly equivalent — and allocates nothing.
function demandDriversEqual(prev, next) {
  if (prev === next) return true;
  const a = Array.isArray(prev) ? prev : (prev ? null : EMPTY_DRIVERS);
  const b = Array.isArray(next) ? next : (next ? null : EMPTY_DRIVERS);
  if (!a || !b) return false; // a truthy non-array never stringified equal to an array
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const ra = a[i];
    const rb = b[i];
    if (ra === rb) continue;
    if (!ra || !rb) return false;
    let keys = 0;
    for (const k in ra) {
      if (!Object.hasOwn(rb, k) || ra[k] !== rb[k]) return false;
      keys++;
    }
    for (const k in rb) keys--;
    if (keys !== 0) return false;
  }
  return true;
}

const INDUSTRY_TIME_NORM_S = 12;

export const INDUSTRY_INPUT_FULL = 1.0;

export const INDUSTRY_STARVED_FILL = 0.3;

export const STATION_INDUSTRY_BOOK = (() => {
  const byType = new Map();
  for (const recipe of RECIPES) {
    const outputId = recipe && recipe.output ? Object.keys(recipe.output)[0] : null;
    const def = outputId ? CMDTY_BY_ID.get(outputId) : null;
    if (!def || !(def.producedBy || []).length) continue;
    const inputs = Object.entries(recipe.inputs || {})
      .filter(([cid, qty]) => CMDTY_BY_ID.has(cid) && Number.isFinite(qty) && qty > 0)
      .map(([cid, qty]) => [cid, qty]);
    if (!inputs.length) continue;
    const job = {
      id: recipe.id,
      inputs,
      outputId,
      outputQty: Math.max(1, Number(recipe.output[outputId]) || 1),
      stationTier: Math.max(0, Number(recipe.stationTier) || 0),
      runsPerMin: INDUSTRY_TIME_NORM_S / Math.max(1, Number(recipe.timeS) || INDUSTRY_TIME_NORM_S),
    };
    for (const type of def.producedBy) {
      let list = byType.get(type);
      if (!list) { list = []; byType.set(type, list); }
      list.push(job);
    }
  }
  for (const list of byType.values()) {
    list.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)); // stable catalog order
  }
  return byType;
})();

/**
 * Live starvation read for one station: the hungriest input leg of its tier-eligible industry
 * book, or null when nothing is starving. Pure — reads the same stock/baseEq fill the industry
 * tick throttles on, so a posted shortage is the real hopper, not a rolled event.
 * Returns { jobId, inputId, fill, deficitUnits } with deficitUnits ≈ what restores full feed.
 */
export function starvedIndustryNeedFor(stationType, stationTier, market, simTime = null) {
  const jobs = STATION_INDUSTRY_BOOK.get(stationType);
  if (!jobs || !market) return null;
  const tier = Math.max(0, Number(stationTier) || 0);
  let worst = null;
  for (const job of jobs) {
    if (tier < job.stationTier) continue;
    for (const [cid] of job.inputs) {
      const entry = market[cid];
      if (!entry || !(entry.baseEq > 0)) continue;
      const stock = simTime == null ? entry.stock : shelfUnitsAt(entry, cid, simTime);
      const fill = stock / entry.baseEq;
      if (!worst || fill < worst.fill) worst = { jobId: job.id, inputId: cid, fill, entry };
    }
  }
  if (!worst || !(worst.fill < INDUSTRY_STARVED_FILL)) return null;
  return {
    jobId: worst.jobId,
    inputId: worst.inputId,
    fill: worst.fill,
    deficitUnits: Math.max(1, Math.ceil((INDUSTRY_INPUT_FULL - worst.fill) * worst.entry.baseEq)),
  };
}

// ---- price math ---------------------------------------------------------------------------
export function priceMult(stock, baseEq, elasticity) {
  return clamp(Math.pow(Math.max(stock, 1) / baseEq, -elasticity), PRICE_MULT_LO, PRICE_MULT_HI);
}

export function economyBaseEqForSize(size) {
  return BASE_EQ_DEFAULT * (SIZE_FACTOR[size] || 1);
}

export function economyStockTargetForRole(role, baseEq = BASE_EQ_DEFAULT) {
  return baseEq * (ROLE_FACTOR[role] || 0);
}

export function economyMidPrice(def, stock, baseEq = BASE_EQ_DEFAULT) {
  if (!def) return 0;
  return def.basePrice * priceMult(stock, baseEq, def.elasticity);
}

export function economySpotPriceForRole(def, role, side = 'mid', opts = {}) {
  const baseEq = opts.baseEq || BASE_EQ_DEFAULT;
  const stock = opts.stock != null ? opts.stock : economyStockTargetForRole(role, baseEq);
  const spread = opts.spread != null ? opts.spread : SPREAD_BASE;
  const mid = economyMidPrice(def, stock, baseEq);
  if (side === 'buy') return mid * (1 + spread / 2);
  if (side === 'sell') return mid * (1 - spread / 2);
  return mid;
}

/** Effective spread (base * live event spread multiplier * frontier penalty), clamped. */
function spreadOf(eventSpreadMult, frontierPenalty) {
  const ev = Number.isFinite(eventSpreadMult) ? eventSpreadMult : 1;
  return clamp(SPREAD_BASE * ev * (1 + (frontierPenalty || 0)), SPREAD_LO, SPREAD_HI);
}

export function sealedSellFree(state, commodityId, qty) {
  if (reservedCargoQuantity(state, commodityId) <= 0) return null;
  const free = sellableCargoQuantity(state, commodityId);
  const requested = Math.max(0, Math.floor(Number(qty) || 0));
  if (requested <= free) return null;
  return free;
}

function biohazardSaleRefusal(state, info, def) {
  if (def.biohazard !== true || !info?.factionId) return null;
  const policy = contaminationSaleMult(state, info.sectorId, info.factionId);
  if (!policy?.refuses) return null;
  // Containment Seal paperwork lets a quarantine counter accept a sealed specimen.
  return hasFittedModuleFlag(state, 'containmentSeal') ? null : policy;
}

// ---------------------------------------------------------------------------------------------

export const economyReadMethods = {
  // -------------------------------------------------------------------------------------------
  // QUOTE / EXECUTE  (the public trade API; UI calls quote() live, execute() on confirm)
  // -------------------------------------------------------------------------------------------
  /** quote(stationId, cmdtyId, side, qty) -> { ok, unitAvg, total, priceImpactPct, stockAfter,
   *  legalityWarning, reason } — no transaction writes; may initialize a lazy market/cycle. side = 'buy' | 'sell'. */
  quote(stationId, commodityId, side, qty, opts = null) {
    qty = normalizedTradeQuantity(qty);
    if (side !== 'buy' && side !== 'sell') return { ok: false, reason: 'side' };
    if (qty === null) return { ok: false, reason: 'qty' };
    const state = this.state;
    if (stationId === TETHYS_BLACK_MARKET_RUN.stationId && !hasTethysBlackMarketAccess(state)) {
      return { ok: false, reason: 'black_market_locked', unitAvg: 0, total: 0, priceImpactPct: 0, stockAfter: 0 };
    }
    const market = state.economy.markets[stationId];
    const def = commodityDef(state, commodityId);
    if (!def) return { ok: false, reason: 'untraded', unitAvg: 0, total: 0, priceImpactPct: 0, stockAfter: 0 };
    const info = stationInfo(state, stationId);
    const stationTier = info ? Math.max(0, Number(info.tier) || 0) : 0;
    const marketTier = Math.max(0, Number(def.marketTier) || 0);
    const free = side === 'sell' && opts?.operationCustody !== true ? sealedSellFree(state, commodityId, qty) : null;
    // Alien Ecology AE-077 — a quarantine refusal bars custody, including the first quote.
    const refusal = side === 'sell' ? biohazardSaleRefusal(state, info, def) : null;
    let entry = market && market[commodityId];
    if (!entry) {
      // Stateless read: the pure listing book prices a never-minted market, and the
      // liquidation book prices a player-brought good without a live row. Quote
      // itself stays read-only — minting is a settlement concern (execute/pressure).
      const produced = producedAtStation(info, stationId, def);
      const ldef = listingDefFor(def, info, stationId, { producedHere: produced });
      if (ldef) {
        entry = {
          equilibrium: ldef.eq, baseEq: ldef.baseEq, role: ldef.role, dents: [],
          stock: ldef.eq, lastMid: 0, lastBuy: 0, lastSell: 0,
          demandMult: 1, demandDrivers: [], transient: true,
        };
      } else {
        if (def.noMarketSeed !== true && marketTier <= stationTier && !produced) {
          return { ok: false, reason: 'untraded', unitAvg: 0, total: 0, priceImpactPct: 0, stockAfter: 0 };
        }
        // Liquidation pricing honors the same legality gate as seeding: a lawful port does not
        // conjure a narcotics book because a carrier happened to bring one.
        if ((def.legality === 'contraband' || def.legality === 'illegal') && !toleratesContraband(info)) {
          return { ok: false, reason: 'untraded', unitAvg: 0, total: 0, priceImpactPct: 0, stockAfter: 0 };
        }
        const baseEqRef = (BALANCE.commodities[def.id]?.baseEq || BASE_EQ_DEFAULT)
          * (SIZE_FACTOR[(info && info.size) || 'M'] || 1);
        entry = {
          equilibrium: 0, baseEq: baseEqRef, role: 'none', dents: [],
          stock: 0, lastMid: 0, lastBuy: 0, lastSell: 0,
          demandMult: 1, demandDrivers: [], transient: true,
        };
      }
      this._stampEntryQuote(entry, def, stationId, commodityId);
    }
    if (free != null) {
      return {
        ok: false, reason: 'mission_cargo_locked',
        ...(free > 0 ? { free } : {}),
        unitAvg: entry?.lastSell || 0, total: 0,
        priceImpactPct: 0, stockAfter: entry?.stock ?? 0,
      };
    }
    if (refusal) {
      // The refusal itself mints the liquidation row: the berth saw the lot and named
      // its quarantine, so the empty book persists — priced (lastSell) but permanently
      // stocked at zero (equilibrium 0), never healing into sellable stock.
      if (entry && entry.transient) {
        entry = this._liveEntryForWrite(stationId, commodityId, def) || entry;
      }
      return {
        ok: false, reason: 'contamination_refusal', policyNote: refusal.note || null,
        unitAvg: entry?.lastSell || 0, total: 0, priceImpactPct: 0, stockAfter: entry?.stock ?? 0,
        legalityWarning: def.legality !== 'legal' ? def.legality : null,
      };
    }
    const standingBase = priceModForState(state, info && info.factionId);
    // THE WORLD REMEMBERS — a strike worsens what this berth pays the player; a blockade makes
    // its goods dear. One lookup, applied here so quote/execute/automation all see the same price.
    // The causal half (strike, blockade) only worsens and rides the standing clamp; the calendar
    // half (market day, festival) moves either way and is applied after it, like the ending terms.
    const { causal: conditionMult, calendar: calendarMult } = stationTradeMultParts(state, stationId, info);
    const frontier = info ? this.frontierPenalty(info) : 0;
    const tNow = state.simTime || 0;
    const ctx = marketContextFor(state, stationId, commodityId, entry);
    // A quote is an observation: a minted row re-stamps its displayed price on
    // read, so the book the screen shows is always the price it was just quoted.
    if (!entry.transient) this._stampEntryQuote(entry, def, stationId, commodityId, tNow);
    const stockNow = shelfUnitsAt(entry, commodityId, tNow);
    const evInfo = ctx
      ? eventsAffecting(ctx.seed, ctx.sectorId, stationId, commodityId, tNow,
        ctx.events, ctx.stations, ctx.goodPool)
      : { levelMult: 1, spreadMult: 1, active: [] };
    const spread = spreadOf(evInfo.spreadMult, frontier);
    // Reputation alone, before the strike/blockade multiply. The market names this component
    // separately from scarcity, fees and stale intel (board row 321).
    const standingOnly = commodityStandingMultipliers(spread, standingBase, {});
    const standing = commodityStandingMultipliers(spread, standingBase, conditionMult);
    const endingTerms = endingStationTradeMults(state, stationId);
    standing.buy *= endingTerms.buy;
    standing.sell *= endingTerms.sell;
    standing.buy *= calendarMult.buy;
    standing.sell *= calendarMult.sell;
    // fh2-u-station-parts: a berth whose fuel tank is down sells fuel dear — fuel commodities
    // only, through this same standing fold, until the crew's repair deadline passes.
    standing.buy *= fuelTankBuyMult(state, stationId, commodityId);
    // Low-tier ports buy valuable finds from the player but do not create an infinite local
    // supply of resources that only occur deeper in the world. This preserves discovery value
    // and stops starter markets from becoming risk-free rare-ore vending machines.
    if (side === 'buy' && marketTier > stationTier && !producedAtStation(info, stationId, def)) {
      return {
        ok: false, reason: 'tier_unavailable', unitAvg: entry.lastBuy * standing.buy, total: 0,
        priceImpactPct: 0, stockAfter: stockNow, marketTier, stationTier,
        legalityWarning: def.legality !== 'legal' ? def.legality : null,
      };
    }
    if (qty <= 0) {
      const u = side === 'buy' ? entry.lastBuy * standing.buy : entry.lastSell * standing.sell;
      return { ok: false, reason: 'qty', unitAvg: u, total: 0, priceImpactPct: 0, stockAfter: stockNow, legalityWarning: def.legality !== 'legal' ? def.legality : null };
    }
    if (!Number.isFinite(stockNow) || stockNow < 0 || !(entry.baseEq > 0)) {
      return { ok: false, reason: 'invalid_market' };
    }
    const requestedQty = qty;
    if (side === 'buy') qty = Math.min(qty, Math.max(0, Math.floor(stockNow - 1)));
    if (qty <= 0) return { ok: false, reason: 'no_stock' };
    const el = def.elasticity;
    // Benefits cannot invert the same-port spread over an unchanged stock interval.
    const bidFactor = 1 - spread / 2;
    const sellMultiplier = bidFactor > 0
      ? Math.min(standing.sell, standing.buy * (1 + spread / 2) / bidFactor)
      : standing.sell;
    const stockAfter = side === 'buy' ? stockNow - qty : stockNow + qty;
    // Closed-form lot pricing: the same bounded dent-curve integral that used to run
    // through live stock, evaluated against the shelf position the lot would leave.
    const avgMidPrice = ctx ? marketAvgMidAt(ctx, tNow,
      Math.min(stockNow, stockAfter), Math.max(stockNow, stockAfter)) : def.basePrice;
    const standingPriceMultiplier = side === 'buy' ? standing.buy : sellMultiplier;
    // trader_broker_margin - the house take on the spread drops by a third on both sides.
    const feeScale = traderFeeScale(state);
    // Bulk Ledger (Trading, t3): a lot of 10+ units reads a volume break — keener buy cost,
    // richer sell payout. When the card is not owned the math below is bit-identical to the
    // pure book path, so nothing else in the market moves.
    const volBuy = traderVolumeBuyScale(state, qty);
    const volSell = traderVolumeSellMult(state, qty);
    let unitAvg;
    if (volBuy === 1 && volSell === 1) {
      const marketUnitAvg = side === 'buy' ? avgMidPrice * (1 + (spread / 2) * feeScale) : avgMidPrice * (1 - (spread / 2) * feeScale);
      unitAvg = marketUnitAvg * standingPriceMultiplier;
    } else {
      const buyUnitFactor = (1 + (spread / 2) * feeScale) * standing.buy * volBuy;
      // Hard non-inversion guard: even with every benefit stacked, same-port sell never
      // reaches 99.5% of same-port buy — a buy-10/sell-10 loop cannot mint credits.
      const sellUnitFactor = Math.min((1 - (spread / 2) * feeScale) * sellMultiplier * volSell, buyUnitFactor * 0.995);
      unitAvg = avgMidPrice * (side === 'buy' ? buyUnitFactor : sellUnitFactor);
    }
    const total = settleCredits(unitAvg * qty, side);
    if (total === null) return { ok: false, reason: 'invalid_total' };
    // ECON-10: attribution of the scarcity already in this quote, never an extra payout.
    // Capture it before settlement feeds the hopper and refreshes the shortage board.
    const postedNeed = side === 'sell' && info
      ? starvedIndustryNeedFor(info.type, info.tier || 0, market, tNow) : null;
    const shortagePremium = side === 'sell' && stockNow < entry.baseEq
      && (postedNeed?.inputId === commodityId || evInfo.active.some((event) =>
        event.type === 'shortage' && (!event.goods || event.goods.includes(commodityId)
          || event.goods.includes('*'))));
    // The price-impact read is the dent deviation the lot would leave: same ±15% cap
    // the persistent market memory heals against.
    const eqRef = Math.max(1, Number(entry.eq ?? entry.equilibrium) || Number(ctx && ctx.eq) || 1);
    const devBefore = clamp(Math.pow(Math.max(1, stockNow) / eqRef, -el), DENT_DEV_LO, DENT_DEV_HI);
    const devAfter = clamp(Math.pow(Math.max(1, stockAfter) / eqRef, -el), DENT_DEV_LO, DENT_DEV_HI);
    const priceImpactPct = devBefore > 0 ? ((devAfter - devBefore) / devBefore) * 100 : 0;
    // NXI-102: the commit also binds whole-unit hold capacity on a buy. The quote names that
    // accepted quantity under the same capacity rule and prices it on the same curve, so a
    // nearly full hold cannot preview a fraction the settlement rejects or reprices. The
    // market answer (qty/unitAvg/total) stays the pure book side for intel and automation reads.
    let acceptQty = qty;
    let acceptUnitAvg = unitAvg;
    let acceptTotal = total;
    if (side === 'buy' && state.player && state.player.cargo) {
      const canFit = slotFitFor(state, commodityId);
      if (canFit < qty) {
        acceptQty = canFit;
        if (acceptQty > 0) {
          const acceptStockAfter = stockNow - acceptQty;
          const acceptMid = ctx ? marketAvgMidAt(ctx, tNow,
            Math.min(stockNow, acceptStockAfter), Math.max(stockNow, acceptStockAfter)) : def.basePrice;
          acceptUnitAvg = acceptMid * (1 + (spread / 2) * feeScale) * standingPriceMultiplier * traderVolumeBuyScale(state, acceptQty);
          acceptTotal = settleCredits(acceptUnitAvg * acceptQty, side);
        } else {
          acceptUnitAvg = 0;
          acceptTotal = 0;
        }
      }
    }
    return {
      ok: true, stationId, commodityId, side, qty, requestedQty, partial: qty !== requestedQty,
      unitAvg, total,
      ...(shortagePremium ? { shortagePremium: true } : {}),
      acceptQty, acceptUnitAvg, acceptTotal, holdLimited: acceptQty < qty,
      priceImpactPct, stockAfter,
      standingPriceMultiplier,
      // The waiver is a property of the berth's standing, not of which side was asked.
      // A sold-out buy must not be the only quote that can say the surcharge was waived.
      stationSurchargeWaived: standing.surchargeWaived === true,
      reputationBuyMult: standingOnly.buy,
      reputationSellMult: standingOnly.sell,
      legalityWarning: def.legality !== 'legal' ? def.legality : null,
    };
  },
  /**
   * Stamp lastMid/lastBuy/lastSell + the live shelf mirror from the closed form.
   * Replaces the old stock-mid×cycle cache: same fields, same integer rules.
   */
  _stampEntryQuote(entry, def, stationId, commodityId, atT) {
    const state = this.state;
    const t = Number.isFinite(atT) ? atT : (state.simTime || 0);
    const sid = stationId || null;
    const info = sid ? stationInfo(state, sid) : null;
    const ctx = marketContextFor(state, sid, commodityId || (def && def.id), entry);
    if (!ctx) return entry;
    const mid = marketMidAt(ctx, t);
    const frontier = info ? this.frontierPenalty(info) : 0;
    const spread = spreadOf(eventSpreadAt(ctx, t), frontier);
    if (!entry.transient) this._marketSavePages?.delete(state.economy.markets[sid]);
    entry.lastMid = Math.max(1, round(mid));
    entry.lastBuy = Math.max(1, round(mid * (1 + spread / 2)));
    entry.lastSell = Math.max(1, Math.min(entry.lastBuy - 1, round(mid * (1 - spread / 2))));
    if (entry.lastSell < 1) entry.lastSell = 1;
    if (entry.lastBuy <= entry.lastSell) entry.lastBuy = entry.lastSell + 1;
    entry.stock = shelfUnitsAt(entry, commodityId || (def && def.id), t);
    return entry;
  },
  /**
   * Materialize the one live row settlement needs when quote() priced a stateless
   * book. Same listing gates as the read lane: listed goods open at rest (eq),
   * player-brought goods (noMarketSeed / above-tier / locally produced) open as
   * empty liquidation books. Returns null when the berth cannot trade the good.
   */
  _liveEntryForWrite(stationId, commodityId, def) {
    const state = this.state;
    const info = stationInfo(state, stationId);
    const produced = producedAtStation(info, stationId, def);
    const ldef = listingDefFor(def, info, stationId, { producedHere: produced });
    if (!ldef) {
      const stationTier = info ? Math.max(0, Number(info.tier) || 0) : 0;
      const marketTier = Math.max(0, Number(def.marketTier) || 0);
      if (def.noMarketSeed !== true && marketTier <= stationTier && !produced) return null;
      if ((def.legality === 'contraband' || def.legality === 'illegal') && !toleratesContraband(info)) {
        return null;
      }
    }
    const econ = state.economy;
    const market = econ.markets[stationId] || (econ.markets[stationId] = {});
    let entry = market[commodityId];
    if (!entry) {
      this._marketSavePages?.delete(market);
      entry = market[commodityId] = ldef ? {
        equilibrium: ldef.eq, baseEq: ldef.baseEq, role: ldef.role,
        dents: [], stock: ldef.eq,
        lastMid: 0, lastBuy: 0, lastSell: 0,
        demandMult: 1, demandDrivers: [],
      } : {
        equilibrium: 0,
        baseEq: (BALANCE.commodities[commodityId]?.baseEq || BASE_EQ_DEFAULT)
          * (SIZE_FACTOR[(info && info.size) || 'M'] || 1),
        role: 'none', dents: [], stock: 0,
        lastMid: 0, lastBuy: 0, lastSell: 0,
        demandMult: 1, demandDrivers: [],
      };
      this.refreshListingDemand(entry, def, stationId, info);
      this._stampEntryQuote(entry, def, stationId, commodityId);
    }
    return entry;
  },
  /** Frontier (low-wealth) stations widen the spread. Derived from sector security. */
  frontierPenalty(info) {
    const sec = (info && info.security != null) ? info.security : 0.7;
    // low security -> up to +FRONTIER_SPREAD_BONUS
    return clamp((1 - sec) * FRONTIER_SPREAD_BONUS, 0, FRONTIER_SPREAD_BONUS);
  },
  /** Rebuild one derived demand cache from factions + the averaged sector field. */
  refreshListingDemand(entry, def, stationId, resolvedInfo = undefined, projectDemand = null) {
    if (!entry || !def) return false;
    const info = resolvedInfo === undefined ? stationInfo(this.state, stationId) : resolvedInfo;
    const sectorId = info && info.sectorId;
    const result = projectDemand
      ? projectDemand(def, sectorId)
      : effectiveDemandFor({ state: this.state, sectorId, commodity: def });
    const prevMult = Number(entry.demandMult) || 1;
    let nextMult = Number(result.multiplier) || 1;
    // Alien Ecology AE-077/078 — biohazard lots price off the station faction's
    // contamination policy (custody refusal deep-discounts; Meridian/Understory pay premiums).
    let biohazardPolicy = null;
    if (def.biohazard === true && info && info.factionId) {
      biohazardPolicy = contaminationSaleMult(this.state, sectorId, info.factionId);
      if (biohazardPolicy && Number.isFinite(biohazardPolicy.priceMult)) {
        nextMult *= biohazardPolicy.priceMult;
      }
    }
    // demandModel returns fresh frozen driver rows per projection and every consumer reads or
    // clones them — nothing mutates — so store the projection's rows directly instead of
    // re-cloning them into every listing on every tick.
    const nextDrivers = biohazardPolicy
      ? [...(Array.isArray(result.drivers) ? result.drivers : EMPTY_DRIVERS),
        { kind: 'contamination_policy', note: biohazardPolicy.note || 'biohazard pricing policy' }]
      : (Array.isArray(result.drivers) ? result.drivers : EMPTY_DRIVERS);
    const changed = Math.abs(prevMult - nextMult) > 1e-9
      || !demandDriversEqual(entry.demandDrivers, nextDrivers);
    if (entry.demandMult !== nextMult) this._marketSavePages?.delete(this.state.economy.markets[stationId]);
    entry.demandMult = nextMult;
    entry.demandDrivers = nextDrivers;
    // A material move is worth a traceable receipt (depletion intensity crossing its gate is the
    // mid-game case); the baseline observation is marked silently.
    if (changed) this._noteDemandShift(stationId, def, prevMult, nextMult, nextDrivers, result);
    return changed;
  },
  /**
   * Publish a material demand move so the long-session ledger can trace *why* a market repriced.
   * Material means at least a 2% move or a changed cause set; the per-listing mark remembers the
   * last announced level so slow depletion intensity drift does not flood the event stream. This
   * is a read-model receipt: it writes no stock, price, or credits.
   */
  _noteDemandShift(stationId, def, prevMult, nextMult, drivers, result) {
    const bus = this.bus;
    if (!bus || typeof bus.emit !== 'function' || !stationId || !def) return;
    const marks = this._demandShiftMarks || (this._demandShiftMarks = new Map());
    const key = `${stationId}\u001f${def.id}`;
    const causeIds = (drivers || []).map((d) => d && d.id).filter(Boolean).sort();
    const causeKey = causeIds.join('+');
    const prior = marks.get(key);
    if (!prior) {
      // First observation is the baseline, never an "event": a fresh market must not announce
      // a shift just because it was built. Later observations measure from this mark.
      marks.set(key, { to: nextMult, causes: causeKey });
      return;
    }
    const material = Math.abs(nextMult - prior.to) >= 0.02 || prior.causes !== causeKey;
    if (!material) return; // slow drift keeps accumulating against the same mark
    marks.set(key, { to: nextMult, causes: causeKey });
    const round3 = (v) => Math.round((Number(v) || 1) * 1000) / 1000;
    bus.emit('economy:demandShift', {
      stationId,
      commodityId: def.id,
      from: round3(prevMult),
      to: round3(nextMult),
      causes: causeKey || null,
      depletion: !!(result && result.context && result.context.depletion),
    });
  },
};

// Market display prices unminted listings from the listing book. It has no
// command bus and cannot dispatch a trade or advance the market simulation.
export function economyReadView(state) {
  return Object.assign(Object.create(economyReadMethods), { state, bus: null });
}
