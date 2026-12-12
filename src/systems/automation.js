// Automation & passive-income system — the anti-idle build-up layer.
// Contract: ARCHITECTURE §0.5 (seeded RNG), §0.6 (single-writer credits — emit
// economy:grant/chargeCredits, never write player.credits), §2.3 step 12 (runs after
// economy+mining, before UI), §3.9 (state.automation schema), §4.4 (master event table),
// design/specs/08-automation-passive-income-anti-idle-layer.md.
//
// THREE ACCRUAL TYPES:
//   - Mining DRONES: continuous mineRate*count*dt into a SHARED group buffer (capped at bufferCap).
//     Buffer is realized to credits on Recall (collect/bank). Fuel bleeds while the group is
//     operating; fuel=0 strands the machine in place. Purchased equipment is never deleted for a
//     routine fuel shortage (PQ-177.07).
//   - Hired TRADERS: discrete. cycleProgress += dt/cycleTime; on a completed cycle, credit the
//     spread profit (read live via economy.priceOf/quote), roll a danger-scaled loss, and emit
//     economy:applyTradePressure so the route self-limits. upkeep drains regardless.
//   - OUTPOSTS: continuous production into a capped storage buffer; if autoSell, the local market
//     buys the surplus at a 20% penalty each minute. Raidable on a 600s interval.
//
// Pure-data deps only (no 'three'). Reads economy via the registry (priceOf/quote/getMarket),
// danger from the SECTORS catalog (dangerIndex), the player tier from player.droneTierCap.
import { DRONES, TRADERS, OUTPOSTS, AUTO_BALANCE, EXCAVATION_ROBOT } from '../data/automation.js';
import { builderUpkeepScale } from '../data/pilotWork.js';
import { CLAIM_REFINERY_RECIPES, CLAIM_REFINERY_INPUT_IDS } from '../data/sites.js';
import { TECH_NODES, techDisplayName } from '../data/tech.js';
import { SECTORS, SECTOR_BY_ID, dangerIndex } from '../data/sectors.js';
import { drawSeeded, hash32 } from '../core/rng.js';
import { occupantGenerationOf } from '../core/entity.js';
import { deferSectorEnterMaterialization } from '../core/sectorEnterDefer.js';
import { consumePeriodicClock, normalizePeriodicAccumulator } from '../core/periodicClock.js';
import { queryNearbyEntities, hasActiveSpatialHash } from '../core/spatialQuery.js';
import { entityIndexReady } from '../core/entityIndexRead.js';
import { fittedModuleDefs } from '../core/fittedModules.js';
import { hasMachineProtocol } from '../data/alienEcology.js';
import { tickProgram, assignTemplate, clearTemplate, assignReaction, clearReaction, resolveStationDisplayName, resolveProgram, validateProgram, hasProgram, TEMPLATES } from './alphabet.js';
import { resolvePropulsionProfile } from '../core/flight/propulsionCatalog.js';
import { ASTEROIDS } from '../data/mining.js';
import { isMawWorksiteBody } from '../missions/mawWorksite.js';
import {
  addToShipment,
  commitShipmentSale,
  ensureShipment,
  shipmentQty,
  shipmentUsed,
} from './cargoCustody.js';
import { indexedTypeScan } from '../world/livingWorldViews.js';
import { addCargo, removeCargo, sellableCargoQuantity, slotFitFor } from './cargo.js';
import { COMMODITY_BY_ID } from '../data/commodities.js';
import {
  normalizeOutpostOperation, outpostCommodity, outpostInputCapacity, outpostInputIds,
  outpostInputUsed, outpostLevel, outpostSaleExplanation, outpostTransferAccess,
  outpostUpgradeCost,
} from './outpostOperations.js';
import {
  applyFuelShortage,
  boundDemandQty,
  cycleSnapshot,
  isFuelStranded,
  isThroughputSettledSource,
  migrateDroneOperation,
  operatingCostPerMin,
  recordCycleInput,
  recordGrossUnits,
  recordOperationWithdrawal,
  recordRealisedSale,
  resumeAfterFuel,
  stampOperation,
} from './automationOperations.js';
import {
  WING_ORDER,
  WING_ORDER_SCOPE,
  legacyFleetOrderFor,
  makeRecipientWingOrder,
  makeWingOrderCommand,
  normalizeLiveWingOrder,
  normalizePersistedWingOrder,
} from '../data/wingOrders.js';
import { isHostileForAI } from '../ai/engagementAuthority.js';
import { droneBayCompatibleSlotCount, droneBayCountForFittings } from './ships.js';
import {
  dropDressingRow,
  forEachDressingRow,
  getDressingRow,
  insertDressingRow,
  markDressingRowPoseDirty,
} from '../world/dressingTable.js';
import { counted } from '../core/numberFormat.js';
import { resolveDockRange } from '../core/dockRange.js';
import { seedCharterOffer, normalizeSeedCharter, SEED_CHARTER_DEF, SEED_CHARTER_STATION } from './seedCharter.js';


const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const compareStableId = (left, right) => {
  const a = String(left && left.id != null ? left.id : left);
  const b = String(right && right.id != null ? right.id : right);
  return a < b ? -1 : a > b ? 1 : 0;
};
const feedsOutpostGood = (g, goodId) => (
  (goodId == null || (g.oreType || DRONE_ORE_ID) === goodId) && (g.buffer || 0) > 0);

// Static lookups (built once).
const DRONE_BY_ID = new Map(DRONES.map((d) => [d.id, d]));
const TRADER_BY_ID = new Map(TRADERS.map((t) => [t.id, t]));
const OUTPOST_BY_ID = new Map(OUTPOSTS.map((o) => [o.id, o]));
const TECH_BY_ID = new Map(TECH_NODES.map((node) => [node.id, node]));
const ASTEROID_BY_ID = new Map(ASTEROIDS.map((a) => [a.id, a]));
const AUTOMATION_RECORD_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,95}$/;
const COMMON_ORES = ['cmdty_ore_iron', 'cmdty_ore_copper', 'cmdty_ore_titanium', 'cmdty_ore_platinoid'];
const TRADER_SHIP_DEF = Object.freeze({
  trader_hauler_l: 'ship_mule',
  trader_freighter_m: 'ship_mule',
  trader_bulk_h: 'ship_atlas',
});
const OUTPOST_VISUAL_BY_DEF = Object.freeze({
  outpost_refinery: Object.freeze({
    placeId: 'place_claim_outpost_refinery',
    claimSpecId: 'spec_refinery',
  }),
  outpost_fuelsynth: Object.freeze({
    placeId: 'place_claim_outpost_refinery',
    claimSpecId: 'spec_refinery',
  }),
  outpost_habhub: Object.freeze({
    placeId: 'place_claim_outpost_relay',
    claimSpecId: 'spec_relay',
  }),
});

/** Keep persisted automation identities stable when valid, and replace malformed identities with
 * a caller-supplied canonical fallback before UI/data-ref consumers can observe them. */
export function normalizeAutomationRecordId(value, fallback = null) {
  const candidate = typeof value === 'string'
    ? value.trim()
    : (Number.isSafeInteger(value) ? String(value) : '');
  if (candidate && AUTOMATION_RECORD_ID_RE.test(candidate)) return candidate;
  const safeFallback = typeof fallback === 'string' ? fallback.trim() : '';
  return safeFallback && AUTOMATION_RECORD_ID_RE.test(safeFallback) ? safeFallback : null;
}

function normalizeAutomationRecordList(value, prefix) {
  const list = Array.isArray(value) ? value : [];
  const used = new Set();
  const out = [];
  for (let index = 0; index < list.length; index += 1) {
    const record = list[index];
    if (!record || typeof record !== 'object' || Array.isArray(record)) continue;
    const baseFallback = `${prefix}_${index + 1}`;
    let id = normalizeAutomationRecordId(record.id, baseFallback) || baseFallback;
    let suffix = 2;
    while (used.has(id)) id = `${baseFallback}_${suffix++}`;
    record.id = id;
    used.add(id);
    out.push(record);
  }
  return out;
}

/**
 * Resolve the active hull's durable drone capacity.
 *
 * Existing drone groups are never removed when a refit or ship swap lowers capacity; callers use
 * `available` only to authorize a new purchase. Research ids are deduplicated and resolved through
 * the canonical tech catalog so malformed save entries cannot inflate the multiplier.
 */
export function droneBayCapacityForState(state = {}) {
  const player = state && state.player;
  const ownedShips = player && Array.isArray(player.ownedShips) ? player.ownedShips : [];
  const activeShipIndex = player && player.activeShipIndex;
  const activeShip = Number.isInteger(activeShipIndex)
    && activeShipIndex >= 0
    && activeShipIndex < ownedShips.length
    ? ownedShips[activeShipIndex]
    : null;
  const bayCount = activeShip && typeof activeShip.defId === 'string'
    ? droneBayCountForFittings(activeShip.defId, activeShip.fittings)
    : 0;
  const compatibleSlotCount = activeShip && typeof activeShip.defId === 'string'
    ? droneBayCompatibleSlotCount(activeShip.defId)
    : 0;

  let extraPerBay = 0;
  const researched = new Set(player && Array.isArray(player.researchedNodes)
    ? player.researchedNodes.filter((id) => typeof id === 'string')
    : []);
  const droneControlResearched = researched.has('tech_drone_control');
  if (droneControlResearched) {
    for (const id of researched) {
      const node = TECH_BY_ID.get(id);
      const value = node && node.unlocks && node.unlocks.extraDronePerBay;
      if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) continue;
      const next = extraPerBay + value;
      if (Number.isSafeInteger(next)) extraPerBay = next;
    }
  }

  const perBay = 1 + extraPerBay;
  const rawCapacity = bayCount * perBay;
  const capacity = Number.isSafeInteger(rawCapacity) && rawCapacity >= 0 ? rawCapacity : 0;
  const groups = state && state.automation && Array.isArray(state.automation.drones)
    ? state.automation.drones
    : [];
  const used = groups.length;
  return Object.freeze({
    bayCount,
    compatibleSlotCount,
    droneControlResearched,
    extraPerBay,
    perBay,
    capacity,
    used,
    available: Math.max(0, capacity - used),
  });
}

// stationId -> { sectorId, factionId, type, position } from the SECTORS graph (same resolve
// pattern economy uses — dock/UI hands us station ids, sectors own the geometry).
const STATION_SECTOR = new Map();
const ALL_STATIONS = [];
for (const sec of SECTORS) {
  for (const st of sec.stations || []) {
    STATION_SECTOR.set(st.id, {
      name: st.name,
      sectorId: sec.id,
      sectorName: sec.name,
      factionId: st.factionId,
      type: st.type,
      position: sec.position,
    });
    ALL_STATIONS.push({ id: st.id, name: st.name, type: st.type, sectorId: sec.id, sectorName: sec.name, position: sec.position });
  }
}

// A nominal ore commodity drone buffers bank as, with a fallback value when no market exists.
const DRONE_ORE_ID = 'cmdty_ore_iron';
const DRONE_ORE_FALLBACK_VALUE = 28; // cmdty_ore_iron basePrice (informational fallback)

// Cadences (s).
const OUTPOST_RAID_INTERVAL_S = 600;
const OUTPOST_AUTOSELL_INTERVAL_S = 60;
const OFFSCREEN_NETWORK_INTERVAL_S = 60;

// ---- mining-drone FLYING-ENTITY tuning (real type:'drone' entities that orbit/seek asteroids) ----
const DRONE_ENTITY_RADIUS = 2.4;      // wu collision radius of a single drone mesh
const DRONE_SPEED = 130;              // wu/s cruise toward the targeted asteroid
const DRONE_MINE_RANGE = 34;          // wu standoff at which the drone "chips" the rock
const DRONE_ORBIT_GAP = 14;           // wu added to the asteroid radius for the standoff ring
const DRONE_GRIND_CYCLE_S = 4.2;      // authored grind-cycle length; refire cadence while on rock
const DRONE_SPREAD = 26;              // wu spacing so multiple drones in a group fan out
const ASTEROID_QUERY_RADIUS_PAD = 64;

// Match Flight V3's deterministic static-obstacle projection envelope for autonomous hulls. The
// player autopilot keeps this guidance private because it carries a per-route side commitment;
// programmed drones recompute a pure waypoint from the live pose each tick instead. The clearance
// and lookahead values stay on the same authored geometry so a station remains a real obstacle,
// while a save/load cannot strand a group behind transient navigation state.
const DRONE_NAV_LOOKAHEAD_MIN = 180;
const DRONE_NAV_LOOKAHEAD_MAX = 760;
const DRONE_NAV_CLEARANCE_BASE = 58;

// Loss/raid tuning (spec Formulas).
const TRADER_LOSS_CAP = 0.35;
const OUTPOST_RAID_CAP = 0.5;
const HOTNESS_GAIN = 0.05;     // per consecutive cycle on the same route
const HOTNESS_DECAY = 0.1;     // per minute when idle
const ROUTE_FUEL_PER_WU = 0.4; // cr per wu (sector-position distance proxy)
const SECTOR_POS_TO_WU = 600;  // sector graph spacing -> rough wu so route fuel is non-trivial
const OUTPOST_AUTOSELL_MULT = 0.8; // local surplus sale penalty.

export const AUTOMATION_PASSIVE_TUNING = Object.freeze({
  droneOreId: DRONE_ORE_ID,
  droneOreFallbackValue: DRONE_ORE_FALLBACK_VALUE,
  outpostAutosellMult: OUTPOST_AUTOSELL_MULT,
});

// Offline catch-up receipt schema (summary event + meta.lastOfflineReceipt).
export const OFFLINE_RECEIPT_SCHEMA_ID = 'spaceface.automationOfflineReceipt.v1';
// Hard upper bound strictly below 1 so presence always out-earns offline for the same gross.
export const OFFLINE_EFF_MAX = 0.999;

export function passiveCapPerMinForTier(balance = AUTO_BALANCE, tier = 1) {
  const bal = balance || AUTO_BALANCE;
  const ref = bal.activeRefByTier || AUTO_BALANCE.activeRefByTier || [];
  const maxTier = Math.max(1, ref.length);
  const safeTier = clamp(Math.round(tier) || 1, 1, maxTier);
  const active = ref[safeTier - 1] || ref[0] || 0;
  const frac = bal.passiveCapFrac != null ? bal.passiveCapFrac
    : (AUTO_BALANCE.passiveCapFrac != null ? AUTO_BALANCE.passiveCapFrac : 0.45);
  return active * frac;
}

function recoveryPosition(pos) {
  return pos && Number.isFinite(pos.x) && Number.isFinite(pos.z)
    ? { x: pos.x, z: pos.z } : null;
}

function normalizeDroneRecovery(record) {
  if (!record || record.version !== 1 || !['fuel', 'upkeep'].includes(record.reason)
      || typeof record.sectorId !== 'string' || !record.sectorId
      || !recoveryPosition(record.pos) || !recoveryPosition(record.beaconPos)
      || !Number.isFinite(record.startedAt)) return null;
  return {
    version: 1, reason: record.reason, sectorId: record.sectorId,
    pos: recoveryPosition(record.pos), beaconPos: recoveryPosition(record.beaconPos),
    stationId: STATION_SECTOR.has(record.stationId) ? record.stationId : null,
    delivered: record.delivered === true, startedAt: record.startedAt,
  };
}

/** Same whole-credit arrears and fuel tariff as the existing manual service paths. */
export function droneRecoveryCost(state, group) {
  const def = DRONE_BY_ID.get(group.defId) || group;
  const fuelCr = (Number(group.fuel) || 0) <= 0
    ? Math.round(Math.max(0, (def.fuelMax || group.fuelMax || 0) - (Number(group.fuel) || 0)) * 0.5) : 0;
  const upkeepCr = Math.max(0, Math.floor(Number(state.automation?.accumulators?.upkeepDebt) || 0));
  return { fuelCr, upkeepCr, totalCr: fuelCr + upkeepCr };
}

export function creditPassiveFromBudget(grossAmount, capBudget) {
  const gross = Math.max(0, grossAmount || 0);
  const budget = Math.max(0, capBudget || 0);
  const take = Math.min(gross, budget);
  return {
    credited: Math.round(take),
    debitedBudget: take,
    remainingBudget: budget - take,
    overflow: Math.max(0, gross - take),
  };
}

// Clamp offline efficiency to [0, OFFLINE_EFF_MAX] so offline never matches or beats presence.
export function clampOfflineEff(eff, defaultEff = 0.6) {
  const fallback = Number.isFinite(defaultEff) ? defaultEff : 0.6;
  const raw = Number.isFinite(eff) ? eff : fallback;
  return clamp(raw, 0, OFFLINE_EFF_MAX);
}

// Resolve elapsed between two clock stamps for offline catch-up. Negative / non-finite fail closed.
export function resolveOfflineElapsed(lastTickMs, nowMs, offlineCapSec = 14400) {
  const cap = Number.isFinite(offlineCapSec) && offlineCapSec > 0 ? offlineCapSec : 14400;
  if (!Number.isFinite(lastTickMs) || lastTickMs <= 0) {
    return { elapsedSec: 0, rawSec: 0, capped: false, failClosed: 'no_baseline' };
  }
  if (!Number.isFinite(nowMs)) {
    return { elapsedSec: 0, rawSec: 0, capped: false, failClosed: 'bad_now' };
  }
  const rawSec = (nowMs - lastTickMs) / 1000;
  if (!(rawSec > 0)) {
    return {
      elapsedSec: 0,
      rawSec,
      capped: false,
      failClosed: rawSec < 0 ? 'negative_wall' : 'zero_elapsed',
    };
  }
  const elapsedSec = Math.min(rawSec, cap);
  return {
    elapsedSec,
    rawSec,
    capped: rawSec > cap,
    failClosed: null,
  };
}

// Size the passive token bucket for a multi-minute offline window (cap/min * minutes).
export function offlineCapBudgetForElapsed(passiveCapPerMin, elapsedSec) {
  const cap = Math.max(0, passiveCapPerMin || 0);
  const elapsed = Math.max(0, elapsedSec || 0);
  return cap * (elapsed / 60);
}

// Apply offlineEff then the passive per-window cap. Pure; no side effects.
export function settleOfflinePassive({ grossCr = 0, offlineEff = 0.6, capBudget = 0 } = {}) {
  const eff = clampOfflineEff(offlineEff);
  const gross = Math.max(0, grossCr || 0);
  const grossOffline = gross * eff;
  const settlement = creditPassiveFromBudget(grossOffline, capBudget);
  return {
    offlineEff: eff,
    grossCr: gross,
    grossOfflineCr: grossOffline,
    credited: settlement.credited,
    overflowDropped: settlement.overflow,
    remainingBudget: settlement.remainingBudget,
    debitedBudget: settlement.debitedBudget,
    // Presence earns full gross through the same cap; offline is strictly lower when eff < 1 and gross > 0.
    presenceAdvantage: eff < 1,
  };
}

export function buildOfflineReceipt(parts = {}) {
  const receipt = {
    schemaId: OFFLINE_RECEIPT_SCHEMA_ID,
    windowStartMs: parts.windowStartMs || 0,
    nowMs: parts.nowMs || 0,
    elapsedSec: Math.round(parts.elapsedSec || 0),
    rawElapsedSec: Math.round(parts.rawElapsedSec || 0),
    elapsedCapped: !!parts.elapsedCapped,
    failClosed: parts.failClosed || null,
    skipped: !!parts.skipped,
    skipReason: parts.skipReason || null,
    offlineEff: parts.offlineEff != null ? parts.offlineEff : 0,
    passiveCapPerMin: parts.passiveCapPerMin || 0,
    capBudgetCr: parts.capBudgetCr || 0,
    grossCr: Math.round(parts.grossCr || 0),
    grossOfflineCr: Math.round(parts.grossOfflineCr || 0),
    credited: Math.round(parts.credited || 0),
    overflowDropped: Math.round(parts.overflowDropped || 0),
    droneCr: Math.round(parts.droneCr || 0),
    traderCr: Math.round(parts.traderCr || 0),
    outpostCr: Math.round(parts.outpostCr || 0),
    cycles: parts.cycles || 0,
    lost: parts.lost || 0,
    upkeep: Math.round(parts.upkeep || 0),
    upkeepCharged: Math.round(parts.upkeepCharged || 0),
    upkeepUnpaid: Math.round(parts.upkeepUnpaid || 0),
    distressed: !!parts.distressed,
    // Offline never emits economy:applyTradePressure (owner-safe: economy sole market writer).
    tradePressureEvents: parts.tradePressureEvents != null ? parts.tradePressureEvents : 0,
    ownerSafePressure: parts.ownerSafePressure !== false,
    grantIntentsOnly: parts.grantIntentsOnly !== false,
  };
  return receipt;
}

export function droneGrossCrPerMin(def, orePrice, count = 1) {
  return Math.round(((def && def.mineRate) || 0) * (count || 1) * 60 * (orePrice || 0));
}

export function outpostOutputGoodId(def) {
  const recipe = def && def.recipe;
  // AL-LG-13: a book-driven refinery's flagship estimate stays alloys — the same good legacy
  // saves banked — while a live instance reports its own stamped storageGoodId.
  if (recipe && recipe.book === 'claim_refinery') return 'cmdty_alloys';
  return recipe && recipe.output ? Object.keys(recipe.output)[0] : DRONE_ORE_ID;
}

export function outpostRecipeBook(recipe) {
  return recipe && recipe.book === 'claim_refinery' ? CLAIM_REFINERY_RECIPES : null;
}

// The good actually sitting in storage. Old saves banked only the old recipe's output, so an
// unstamped non-empty refinery store reads as alloys.
export function outpostStoredGoodId(o, def) {
  if (o && o.storageGoodId != null) return o.storageGoodId;
  const recipe = def && def.recipe;
  if (recipe && recipe.book === 'claim_refinery') {
    return (o && Number(o.storage) > 0) ? 'cmdty_alloys' : null;
  }
  return null;
}

export function outpostGrossValue(def, quantity, orePriceForGood, goodId = null) {
  const qty = Math.max(0, quantity || 0);
  if (def && def.recipe && def.recipe.passive) return qty;
  goodId = goodId || outpostOutputGoodId(def);
  const price = typeof orePriceForGood === 'function' ? orePriceForGood(goodId) : orePriceForGood;
  return qty * (price || 0) * OUTPOST_AUTOSELL_MULT;
}

export function outpostGrossCrPerMin(def, orePriceForGood, opts = {}) {
  const level = opts.level || 1;
  const outRate = opts.outRate != null
    ? opts.outRate
    : ((def && def.outRate) || 0) * Math.pow(1.6, level - 1);
  return Math.round(outpostGrossValue(def, outRate * 60, orePriceForGood, opts.goodId || null));
}

// Pure coarse production planner shared by live ticks and offline catch-up. The planner knows
// recipe ratios and storage capacity, but nothing about drones, UI, entities, or wall time.
export function planOutpostProduction({
  recipe = null,
  requestedOutput = 0,
  storageRoom = Infinity,
  availableByGood = {},
} = {}) {
  const requested = Math.max(0, Number(requestedOutput) || 0);
  const room = Number.isFinite(storageRoom) ? Math.max(0, storageRoom) : Infinity;
  const targetOutput = Math.min(requested, room);
  const inputs = recipe && recipe.inputs && typeof recipe.inputs === 'object'
    ? Object.entries(recipe.inputs)
      .filter(([, amount]) => Number(amount) > 0)
      .sort(([a], [b]) => compareStableId(a, b))
    : [];
  const output = recipe && recipe.output && typeof recipe.output === 'object'
    ? Object.entries(recipe.output).find(([, amount]) => Number(amount) > 0)
    : null;
  const outputPerBatch = output ? Number(output[1]) : 1;

  if (!(targetOutput > 0)) {
    return {
      produced: 0,
      consumedByGood: {},
      missingByGood: {},
      limitingGoodId: null,
      status: room <= 0 ? 'storage_full' : 'idle',
    };
  }

  // Passive facilities intentionally have no feedstock contract. Preserve that authored behavior.
  if (recipe && recipe.passive) {
    return {
      produced: targetOutput,
      consumedByGood: {},
      missingByGood: {},
      limitingGoodId: null,
      status: 'producing',
    };
  }

  // Missing or malformed recipe data must fail closed. Treating an absent input/output contract as
  // passive would silently recreate the produce-from-nothing bug this planner exists to prevent.
  if (!recipe || inputs.length === 0 || !output) {
    return {
      produced: 0,
      consumedByGood: {},
      missingByGood: {},
      limitingGoodId: null,
      status: 'invalid_recipe',
    };
  }

  const requestedBatches = targetOutput / outputPerBatch;
  let possibleBatches = requestedBatches;
  let limitingGoodId = null;
  for (const [goodId, amountPerBatchRaw] of inputs) {
    const amountPerBatch = Number(amountPerBatchRaw);
    const available = Math.max(0, Number(availableByGood[goodId]) || 0);
    const byInput = available / amountPerBatch;
    if (byInput < possibleBatches) {
      possibleBatches = byInput;
      limitingGoodId = goodId;
    }
  }

  const batches = Math.max(0, Math.min(requestedBatches, possibleBatches));
  const produced = batches * outputPerBatch;
  const consumedByGood = {};
  const missingByGood = {};
  for (const [goodId, amountPerBatchRaw] of inputs) {
    const amountPerBatch = Number(amountPerBatchRaw);
    const consumed = Math.min(
      Math.max(0, Number(availableByGood[goodId]) || 0),
      batches * amountPerBatch,
    );
    consumedByGood[goodId] = consumed;
    const neededForRequest = requestedBatches * amountPerBatch;
    const missing = Math.max(0, neededForRequest - Math.max(0, Number(availableByGood[goodId]) || 0));
    if (missing > 1e-9) missingByGood[goodId] = missing;
  }

  return {
    produced,
    consumedByGood,
    missingByGood,
    limitingGoodId,
    status: produced + 1e-9 < targetOutput ? 'starved' : 'producing',
  };
}

export function traderProfitPerCycle(def, buyA, sellB, opts = {}) {
  const spread = Math.max(0, (sellB || 0) - (buyA || 0));
  const hotPenalty = opts.hotPenalty != null ? opts.hotPenalty : (1 - 0.5 * (opts.hotness || 0));
  const units = opts.units != null ? opts.units : ((def && def.cargoVol) || 0);
  const tradeEff = def && def.tradeEff != null ? def.tradeEff : 0.9;
  return Math.max(0, units * spread * tradeEff * hotPenalty - (opts.routeFuelCost || 0));
}

export const automation = {
  name: 'automation',

  init(ctx) {
    this.state = ctx.state;
    this.bus = ctx.bus;
    this.helpers = ctx.helpers || {};
    this._registry = ctx.registry || null;
    automation._instance = this;

    const state = this.state;
    if (!state.automation) state.automation = makeDefaultAutomation();
    this._normalizeAutomation(state.automation);

    // Per-minute token bucket for the passive cap (transient — rebuilt at runtime, refilled per tick).
    this._capBudget = 0;
    // Cadence accumulators (transient).
    this._outpostRaidAccum = 0;
    this._outpostSellAccum = 0;
    this._nextId = 1;
    this._asteroidScratch = [];
    this._diag = {
      asteroidSpatialQueries: 0,
      asteroidCandidates: 0,
      alphabetSpatialQueries: 0,
      alphabetCandidates: 0,
    };
    this._programCtx = makeProgramContext(this);
    this._saveRestoring = false;

    // Dedicated seeded RNG stream (§0.5) for loss/raid rolls so they don't disturb other streams.
    this._initRng();

    const bus = this.bus;
    // Single intent channel from the AutomationPanel UI (§4.4 ui:fleetOrder). The panel multiplexes
    // every button (buyDrone/hireTrader/buildOutpost/recall/assignRoute/dismiss/decommission/order*/
    // assignFleet) through this one event; `order` is the verb we switch on.
    bus.on('ui:fleetOrder', (p) => { if (p) this.handleOrder(p); });
    import('../ui/automationSummary.js').then((mod) => {
      if (mod && typeof mod.installAutomationLossSummary === 'function') mod.installAutomationLossSummary();
    }).catch(() => {});
    bus.on('ui:wingOrder', (p) => { if (p) this.handleWingOrder(p); });

    // Combat dealing damage to one of our assets (drone group / outpost / fleet ship).
    bus.on('combat:hitAsset', (p) => { if (p) this.onHitAsset(p); });
    bus.on('entity:destroyed', (p) => {
      const e = p && p.entity;
      if (!e || e.type !== 'drone') return;
      const g = (this.state.automation?.drones || []).find((x) => x.id === e.data?.groupId
        && x.entityIds?.includes(e.id));
      // A delayed receipt must not destroy a new occupant or a rematerialized group.
      const current = this.helpers.getEntity?.(e.id) || this.state.entities?.get(e.id);
      if (g && (!current || current === e)) {
        this.onHitAsset({ assetKind: 'drone', assetId: g.id, damage: Infinity });
      }
    });

    // Save restore re-enters the saved sector before automation.deserialize() runs. Suppress
    // presence during that interval so structures from the previous run cannot flash into view.
    bus.on('save:restoring', () => {
      this._saveRestoring = true;
      const bucket = this._presenceBucket();
      for (const o of this.state.automation.outposts) this._releaseOutpostEntity(o, true, bucket);
    });
    // Offline catch-up: when a save is loaded, simulate the elapsed-away window once, then
    // materialize only the restored current-sector ledger.
    bus.on('save:loaded', () => {
      this._saveRestoring = false;
      this._registry?.get?.('claims')?.migrateRetiredRefineries?.();
      this.runOfflineCatchup();
      this._syncOutpostPresence(this.state.automation);
      // Respawn current-sector drone hulls now — deferring to the first update would drop that
      // tick of flight/physics, leaving restored drones one step behind their uninterrupted selves.
      const curSector = (this.state.world && this.state.world.currentSectorId) || null;
      for (const g of this.state.automation.drones) {
        if (g.sectorId !== curSector || (g.entityIds && g.entityIds.length)) continue;
        this._spawnDroneEntities(g, DRONE_BY_ID.get(g.defId) || g);
      }
    });
    bus.on('save:error', () => {
      if (!this._saveRestoring) return;
      this._saveRestoring = false;
      this._syncOutpostPresence(this.state.automation);
    });
    bus.on('game:started', () => {
      this._saveRestoring = false;
      // G2: stamp sim-time baseline, never wall-clock.
      this.meta().lastTickTime = simTimeMs(this.state);
    });

    // Hard sector exit: world despawns sector-scoped entities — release live drone hulls and drop
    // ids (they re-spawn from the group when the player returns). Continuous free-flight membership
    // preserves live drone identity / task / route / progress across Voronoi handoffs (M2-C1).
    bus.on('sector:exit', (p) => {
      // The off-screen cadence bucket describes the sector set that was remote during the elapsed
      // partial minute. Settle that exact set before current-sector membership changes; otherwise
      // the next sector can inherit time accrued before the handoff and receive/miss production.
      this._flushOffscreenNetworkBeforeSectorTransition(p && p.sectorId);
      if (p && (p.continuous || p.noTeleport)) return;
      for (const g of this.state.automation.drones) this._releaseDroneEntities(g);
      const bucket = this._presenceBucket();
      for (const o of this.state.automation.outposts) this._releaseOutpostEntity(o, true, bucket);
    });
    // Continuous enter: adopt sector membership for still-live drone groups. No spawn, no task/
    // route/program/cargo reset — identity stays on the live entity ids (M2-C1).
    bus.on('sector:enter', (p) => {
      this._onContinuousDroneMembership(p);
      if (this._saveRestoring) return;
      // Live GPU + flight + hard enter: the presence sync defers into the cook's FIFO —
      // the census drains the same call under its slice clock in listener order.
      if (deferSectorEnterMaterialization(this.state, p, this._cookProvider)) return;
      this._syncOutpostPresence(this.state.automation);
    });
    // Census arm: outpost presence materialization lands inside the sector cook
    // deterministically (continuous-membership adoption stays on the bus payload).
    this._cookProvider = () => {
      if (this._saveRestoring) return;
      return this._syncOutpostPresenceSteps(this.state.automation);
    };
    (this.helpers.sectorCookProviders || (this.helpers.sectorCookProviders = []))
      .push(this._cookProvider);

    // Tech can raise the drone tier cap → just affects gating/cap; nothing to do eagerly.
  },

  /** Soft handoff: live drone groups follow current sector membership without teardown or re-spawn. */
  _onContinuousDroneMembership(p) {
    // A stale queued tail stamps live groups with the departed sector id — it self-heals
    // next tick but a mid-window save would persist the wrong sector.
    if (p && p.enterEpoch != null && this.state.world
        && this.state.world.enterSerial != null && p.enterEpoch !== this.state.world.enterSerial) return;
    if (!(p && (p.continuous || p.noTeleport))) return;
    const sid = p.sectorId || (this.state.world && this.state.world.currentSectorId) || null;
    if (!sid || !this.state.automation || !this.state.automation.drones) return;
    for (const g of this.state.automation.drones) {
      if (this._hasLiveDroneEntities(g)) {
        g.sectorId = sid;
        if (g.recovery && g.recovery.sectorId !== sid) {
          this._releaseDroneRecoveryBeacon(g);
          g.recovery.sectorId = sid;
          g.recovery.stationId = null;
          g.recovery.delivered = false;
          this._rememberDroneRecoveryPosition(g);
        }
      }
    }
  },

  // ------------------------------------------------------------------------------------------
  // PER-TICK UPDATE (§2.3 step 12). Order: refill cap bucket → drones → traders → outposts →
  // upkeep drain → distress/repossession. Credits only ever move through creditPassive()/upkeep.
  // ------------------------------------------------------------------------------------------
  update(dt, state) {
    const a = state.automation;
    if (!a) return;
    if (!(dt > 0)) return;
    ensureAutomationRuntime(this);
    resetAutomationDiagnostics(this._diag);

    this._updateDrones(dt, a);
    this._updateTraders(dt, a);
    this._updateOffscreenNetwork(dt, a);
    this._updateOutposts(dt, a);
    this._drainUpkeep(dt, a);

    // G2: authoritative tick stamp is sim-time only (deterministic across run speeds).
    this.meta().lastTickTime = simTimeMs(state);
    state.automationRuntime = state.automationRuntime || {};
    state.automationRuntime.diagnostics = this._diag;
  },

  // ------------------------------------------------------------------------------------------
  // DRONES — REAL flying entities. Each deployed group owns N type:'drone' entities that orbit
  // and seek the nearest live asteroid, chip ore (inline mining math), and bank it to the SHARED
  // capped buffer. Fuel bleeds while active; fuel=0 strands the group in place until refuel.
  // Purchased equipment is never deleted for a routine fuel shortage (PQ-177.07).
  //
  // The per-second mine RATE is still authored by AUTO_BALANCE/DRONES.mineRate (def.mineRate*count)
  // so balance is untouched — the flying entities are the *vehicle* for that yield, gated on the
  // drone actually being in range of a rock (so an empty field starves the group, the spec's
  // "fly to a field" intent). When the player isn't in the drone's home sector the world has no
  // live asteroids loaded, so we fall back to the abstract accrual (entities only exist in-sector).
  // ------------------------------------------------------------------------------------------
  _updateDrones(dt, a) {
    const curSector = (this.state.world && this.state.world.currentSectorId) || null;
    for (let i = a.drones.length - 1; i >= 0; i--) {
      const g = a.drones[i];
      const def = DRONE_BY_ID.get(g.defId) || g;
      if (g.status === 'distressed') {
        this._syncDroneRecovery(g, def, dt);
        // A distressed drone is still billed upkeep — book it so the open cycle sees the charge.
        if (g.operation) {
          recordCycleInput(g, { upkeepCr: this._upkeepOf(DRONE_BY_ID, g) / 60 * dt });
        }
        continue;
      } // frozen until upkeep paid
      if (isFuelStranded(g)) {
        this._strandForFuel(g, def, { toast: false, dt });
        this._syncDroneRecovery(g, def, dt);
        continue;
      }

      g.oreType = g.oreType || DRONE_ORE_ID;

      // Continuous membership / mid-task sector cross (M2-C1): if live hulls still exist after a
      // free-flight handoff, adopt current sector membership — never soft-reset task/route/ids by
      // releasing just because g.sectorId lagged the player bubble. Abstract away-from-field path
      // only when there are no live entities left for this group. Runs before program+legacy paths.
      if (g.sectorId !== curSector) {
        if (this._hasLiveDroneEntities(g)) g.sectorId = curSector;
        else if (g.entityIds && g.entityIds.length) g.entityIds = [];
      }

      if (hasProgram(g) && g.sectorId !== curSector) g.ratePerMin = 0;

      // Away-sector groups are aggregated with their local outposts once per minute. Keeping them
      // out of the fixed tick preserves the observable-when-present / averaged-when-absent contract.
      if (g.sectorId !== curSector) continue;

      // PROGRAM PATH (V2 §4 / cut-list #28): if the group has an assigned alphabet template,
      // run it instead of the legacy mine-to-buffer loop. PQ-177.06: ore lands in the operation
      // shipment, never the player hold. Depot sales move that shipment once, with a receipt.
      if (hasProgram(g)) {
        this._runProgrammedGroup(g, def, dt, curSector);
        if (this._burnOperatingFuel(g, def, dt)) continue;
        g.status = 'program';
        continue;
      }

      const cap = g.bufferCap || def.bufferCap || 0;
      const room = cap - (g.buffer || 0);

      // Drive the visible drone entities (only meaningful in the group's home sector, where the
      // field is loaded). Returns true if at least one drone is actually on a rock this tick.
      const onRock = (g.sectorId === curSector)
        ? this._steerDroneEntities(g, def, dt, room > 0)
        : false;

      // Mine into the shared buffer at the authored rate. In-sector the drones must be on a rock;
      // out-of-sector (abstract) we accrue as before so away-from-field passive income still works.
      if (room > 0 && (onRock || g.sectorId !== curSector)) {
        const mined = Math.min((def.mineRate || 0) * (g.count || 1) * dt, room);
        g.buffer = (g.buffer || 0) + mined;
      }

      if (this._burnOperatingFuel(g, def, dt)) continue;
      g.status = (g.buffer || 0) >= cap - 1e-6 ? 'idle' : 'mining';
      g.ratePerMin = this._droneRatePerMin(g, def);
    }
  },

  // Run a drone group's alphabet program (V2 §4 / cut-list #28). Provides the callbacks the
  // alphabet runtime needs: steerTo, mineIntoCargo (operation shipment), sellMinedCargo (credits
  // via the passive funnel from that shipment only). Mines the same authored rate as the legacy
  // path. The player hold is never a worker's inventory.
  _runProgrammedGroup(g, def, dt, curSector) {
    // ensure entities exist (same spawn as legacy)
    this._hasLiveDroneEntities(g);
    if ((!g.entityIds || !g.entityIds.length) && g.sectorId === curSector) this._spawnDroneEntities(g, def);
    ensureAutomationRuntime(this);
    const ctx = this._programCtx;
    ctx.state = this.state;
    ctx.helpers = this.helpers;
    ctx.group = g;
    ctx.def = def;
    ctx.curSector = curSector;
    ctx.diagnostics = this._diag;
    ctx.bus = this.bus;
    if (g.program?.blocked) {
      this._parkDroneEntities(g, dt);
      g.ratePerMin = 0;
      return;
    }
    tickProgram(g, ctx, dt);
    this._syncProgrammedOperation(g, def, curSector);
  },

  // Steer every live entity in the group toward a beacon; returns true when the lead entity is
  // "at" the beacon (within arrival range). Movement is published through the flight intent.
  _steerGroupTo(g, def, beacon, dt, curSector) {
    if (!beacon || g.sectorId !== curSector || !g.entityIds || !g.entityIds.length) return false;
    const getEnt = (this.helpers && this.helpers.getEntity) || ((id) => this.state.entities.get(id));
    const target = { x: beacon.x, z: beacon.z };
    // Keep the lead hull in the same work envelope used by the alphabet's arrival predicate. The
    // brake is an intent, so the flight and physics owners can settle the hull without a second
    // writer reaching into its velocity.
    const arriveR = beacon.entity && beacon.entity.type === 'asteroid'
      ? (beacon.entity.radius || 6) + 14 + 34
      : beacon.entity?.type === 'station'
        // A depot's outer spars/ring extend beyond its coarse collision radius. Hand cargo off
        // outside the authored dock envelope, leaving room for the physical braking distance.
        ? Math.max(60, Number(beacon.entity.data?.dockRadius || beacon.entity.radius) + 24)
        : beacon.bodyId ? Math.max(60, (Number(beacon.entity?.radius) || 0) + 24) : 60;
    let lead = null;
    for (const id of g.entityIds) {
      const e = getEnt(id);
      if (!isGroupDrone(e, g)) continue;
      lead = e;
      const distance = Math.hypot(target.x - e.pos.x, target.z - e.pos.z);
      const detour = resolveDroneDetour(this.state, e, target, beacon.entity, arriveR);
      const steeringTarget = detour || target;
      let braking = !detour && distance < arriveR;
      if (!detour && distance > 0) {
        const speed = Math.hypot(Number(e.vel?.x) || 0, Number(e.vel?.z) || 0);
        const profile = resolvePropulsionProfile(e, this.state);
        const brakeAccel = Math.max(1, Number(profile.reverseAccel) || Number(profile.maxBrakeAccel) || 1);
        const stoppingDistance = (speed * speed) / (2 * brakeAccel);
        // Kinetic stopping: total speed (not just radial) determines required braking distance
        // (same contract as flightV3 autopilot). Also brake if momentum is misaligned after detour.
        const stDx = steeringTarget.x - e.pos.x, stDz = steeringTarget.z - e.pos.z;
        const stDist = Math.hypot(stDx, stDz);
        const align = speed > 4 && stDist > 1e-4
          ? (stDx * (e.vel?.x || 0) + stDz * (e.vel?.z || 0)) / (stDist * speed)
          : 1;
        const misaligned = align < 0.35 && speed > 25;
        braking ||= (speed > 4 && distance - arriveR <= stoppingDistance + speed * 0.4 + 8) || misaligned;
      }
      this._driveDrone(e, steeringTarget, dt, braking);
    }
    if (!lead) return false;
    const dx = lead.pos.x - target.x, dz = lead.pos.z - target.z;
    return (dx * dx + dz * dz) < arriveR * arriveR;
  },

  // Cheap spatial threat check for a drone group (reaction slot FLT-01).
  _isDroneThreatNear(g) {
    if (!g || !this.state) return false;
    const curSector = (this.state.world && this.state.world.currentSectorId) || null;
    if (g.sectorId && curSector && g.sectorId !== curSector) return false;
    let self = this.state.entities?.get(this.state.playerId);
    let pos = g.originPos;
    if (g.entityIds && g.entityIds.length) {
      const getEnt = (this.helpers && this.helpers.getEntity) || ((id) => this.state.entities && this.state.entities.get(id));
      const lead = getEnt(g.entityIds[0]);
      if (lead && lead.alive !== false && lead.pos) { self = lead; pos = lead.pos; }
    }
    if (!pos && this.state.entities) {
      const p = this.state.entities.get(this.state.playerId);
      pos = p ? p.pos : null;
    }
    if (!pos) return false;
    const radius = 600;
    const r2 = radius * radius;
    const scratch = this._threatScratch || (this._threatScratch = []);
    const fallback = (this.state.entityIndex && (this.state.entityIndex.shipLike || this.state.entityIndex.ships))
      || this.state.entityList
      || (this.state.entities && typeof this.state.entities.values === 'function' ? this.state.entities.values() : null);
    const candidates = queryNearbyEntities(this.state, pos, radius, scratch, fallback);
    for (const e of candidates) {
      if (!e || e.alive === false) continue;
      if (e.id === this.state.playerId) continue;
      if (g.entityIds && g.entityIds.includes(e.id)) continue;
      if (!isHostileForAI(this.state, self, e)) continue;
      if (!e.pos) continue;
      const dx = e.pos.x - pos.x;
      const dz = e.pos.z - pos.z;
      if (dx * dx + dz * dz <= r2) return true;
    }
    return false;
  },

  // Mine into the OPERATION shipment at the authored rate (capped by the group's buffer).
  // Whole units only enter the shipment; sub-unit progress lives on a per-group carry.
  _programMineIntoCargo(g, def, dt, targetRock = null) {
    ensureShipment(g);
    const cap = Math.max(0, Number(g.bufferCap || def.bufferCap) || 0) || 40;
    const rate = Math.max(0, (def.mineRate || 0.8) * Math.max(1, Number(g.count) || 1));
    const rock = targetRock || this._nearestAsteroid(g.originPos || this._playerPos(), def.deployRange || 400);
    if (!rock || rock.alive === false || rock.data?.respawnAt != null
      || isMawWorksiteBody(rock) || rate <= 0) return;
    const room = Math.max(0, cap - shipmentUsed(g) - (Number(g._programMineCarry) || 0));
    const fuelTime = Math.max(0, Number(g.fuel) || 0) / Math.max(0.001, Number(def.fuelRate) || 1);
    const workTime = Math.min(Math.max(0, Number(dt) || 0), fuelTime, room / rate);
    if (workTime <= 0) return;
    // The same depletion owner used by manual drones bounds the shipment. Two miners cannot
    // both extract the final unit from a rock, and moving the player does not create a new source.
    let miner = null;
    for (const id of g.entityIds || []) {
      const entity = this.state.entities?.get(id);
      if (isGroupDrone(entity, g)) { miner = entity; break; }
    }
    const removedHp = this._chipAsteroid(rock, { mineRate: rate }, workTime, miner);
    g._programMineCarry = (Number(g._programMineCarry) || 0) + removedHp / 14;
    const want = Math.floor(g._programMineCarry + 1e-9);
    if (want <= 0) return;
    const oreId = g.oreType || DRONE_ORE_ID;
    const added = addToShipment(g, oreId, want, cap);
    if (added > 0) {
      g._programMineCarry = Math.max(0, g._programMineCarry - added);
      recordGrossUnits(g, added);
      return;
    }
    g._programMineCarry = Math.min(g._programMineCarry, 1);
  },

  // Sell the operation shipment at the depot. Never reads or writes the player hold.
  // Station price is quoted at this call. A pending intent survives save/reload so a retry
  // returns the same receipt instead of paying twice.
  _programSellCargo(g, stationId, goodId = g.oreType || DRONE_ORE_ID) {
    ensureShipment(g);
    const oreId = goodId;
    let pending = g.pendingSale;
    if (pending && pending.intentId && g.saleReceipts && g.saleReceipts[pending.intentId]) {
      const sealed = g.saleReceipts[pending.intentId];
      g.pendingSale = null;
      g._lastSaleBlock = null;
      return { ok: true, duplicate: true, receipt: sealed.receipt };
    }
    const have = shipmentQty(g, oreId);
    if (have <= 0) {
      g.pendingSale = null;
      g._lastSaleBlock = null;
      return null;
    }
    const dest = (pending && pending.stationId) || stationId || null;
    if (!dest) {
      g._lastSaleBlock = 'blocked_lane';
      return { ok: false, reason: 'blocked_lane' };
    }
    if (!pending || pending.good !== oreId || !(pending.quantity > 0)) {
      g.saleSeq = (g.saleSeq | 0) + 1;
      pending = g.pendingSale = {
        intentId: `drone-sale:${g.id}:${g.saleSeq}`,
        stationId: dest,
        good: oreId,
        quantity: have,
      };
    }
    const quote = this._quoteOperationSale(pending.stationId || dest, pending.good, Math.min(pending.quantity | 0, have), g);
    const qty = boundDemandQty(Math.min(pending.quantity | 0, have), quote);
    if (qty <= 0) {
      const reason = quote && quote.saturated ? 'demand_saturation'
        : quote && quote.reason === 'credit_limit' ? 'credit_limit' : 'poor_destination';
      g._lastSaleBlock = reason;
      return { ok: false, reason };
    }
    pending.quantity = qty;
    pending.stationId = pending.stationId || dest;
    const plan = {
      intentId: pending.intentId,
      stationId: pending.stationId,
      good: pending.good,
      quantity: qty,
      unitPrice: quote.unitAvg,
      total: quote.total,
      quoteVersion: quote.quoteVersion,
    };
    const result = commitShipmentSale(g, plan, () => this.creditPassive(plan.total, 'drone:program'));
    if (result && result.ok && !result.duplicate) {
      g._lastSaleBlock = null;
      const def = DRONE_BY_ID.get(g.defId) || g;
      recordRealisedSale(g, {
        stationId: plan.stationId,
        quantity: plan.quantity,
        unitPrice: plan.unitPrice,
        credited: result.receipt && result.receipt.credited,
        operatingCostPerMin: operatingCostPerMin(def.upkeepPerMin, 'running'),
        // Stock the depot refused stays aboard — held inventory, not income.
        heldUnits: shipmentUsed(g),
      });
      if (plan.stationId) {
        this.bus.emit('economy:applyTradePressure', {
          stationId: plan.stationId,
          good: plan.good,
          vol: plan.quantity,
        });
      }
    }
    return result;
  },

  _quoteOperationSale(stationId, commodityId, qty, operation) {
    const quantity = Math.max(0, Math.floor(Number(qty) || 0));
    const econ = this._economy();
    const q = stationId && quantity > 0 && typeof econ?.quoteAutomationIntake === 'function'
      ? econ.quoteAutomationIntake(stationId, commodityId, quantity, { operation })
      : null;
    return {
      unitAvg: q?.ok ? q.unitAvg : 0,
      total: q?.ok ? q.total : 0,
      quoteVersion: q?.stock ?? 0,
      fillable: q?.ok ? q.fillable : 0,
      saturated: q?.reason === 'demand_saturation',
      reason: q?.reason || null,
    };
  },


  // Spawn the visible flying drones for a freshly deployed group near the nearest asteroid field.
  // Best-effort: needs the core spawnEntity helper and the group's home sector loaded.
  // Continuous handoff must never stack a second wave on an already-live group (M2-C1).
  _spawnDroneEntities(g, def, recoveryPos = null) {
    const spawn = this.helpers && this.helpers.spawnEntity;
    if (!spawn) return;
    if (this._hasLiveDroneEntities(g) && !recoveryPos) return;
    const count = Math.max(1, g.count || 1);
    const origin = recoveryPos || this._droneFieldOrigin(g, def);
    g.entityIds = g.entityIds || [];
    for (let k = g.entityIds.length; k < count; k++) {
      // fan the drones out around the field origin so they don't stack on one point
      const ang = (k / count) * Math.PI * 2;
      const spread = recoveryPos && k === 0 ? 0 : DRONE_SPREAD;
      const motion = !recoveryPos && g.program?.kind === 'custom' ? g.programMotion?.[k] : null;
      const pos = motion?.pos || { x: origin.x + Math.cos(ang) * spread, z: origin.z + Math.sin(ang) * spread };
      // collides:false on purpose — physics' pickup branch treats any colliding type:'drone' as a
      // collector and would silently vacuum (and destroy) the player's loose ore pickups with a
      // non-player collectorId. Flight V3 steers these bodies through Rapier to a standoff;
      // this flag excludes the pickup collector path, not the physics authority.
      const ent = spawn({
        type: 'drone', team: 0, factionId: 'faction_player',
        pos, rot: motion?.rot ?? ang, ...(motion ? { vel: motion.vel, angVel: motion.angVel } : {}),
        radius: DRONE_ENTITY_RADIUS, mass: 6, collides: false,
        hull: motion?.hull ?? (def.durabilityMax || 40), hullMax: motion?.hullMax ?? (def.durabilityMax || 40),
        maxSpeed: DRONE_SPEED, drag: 1.4,
        data: { kind: 'mining_drone', groupId: g.id, targetAstId: null, ...(motion ? restoreDroneFlightData(motion) : {}) },
      });
      if (ent) {
        g.entityIds.push(ent.id);
        if (motion) g.programMotion[k] = null;
      }
    }
  },

  // Where the group's drones congregate: the nearest live asteroid (field) to the deploy point,
  // else the player's position (deploy-range anchor), else the stored origin.
  _droneFieldOrigin(g, def) {
    const anchor = g.originPos || this._playerPos() || { x: 0, z: 0 };
    const rock = this._nearestAsteroid(anchor, (def && def.deployRange) || 400);
    if (rock) return { x: rock.pos.x, z: rock.pos.z };
    return { x: anchor.x, z: anchor.z };
  },

  // Steer each live drone entity toward the nearest live asteroid and chip ore when in range.
  // Returns true if at least one drone is currently on a rock (so the group should accrue).
  _steerDroneEntities(g, def, dt, wantOre) {
    if (!g.entityIds || !g.entityIds.length) { this._spawnDroneEntities(g, def); }
    if (!g.entityIds || !g.entityIds.length) return false;
    const getEnt = (this.helpers && this.helpers.getEntity) || ((id) => this.state.entities.get(id));
    let anyOnRock = false;
    const alive = [];
    for (const id of g.entityIds) {
      const e = getEnt(id);
      if (!isGroupDrone(e, g)) continue; // lost/recycled ids are never another entity's ownership
      alive.push(id);

      // (re)acquire the nearest live asteroid within the deploy range of the drone itself.
      let ast = e.data && e.data.targetAstId != null ? getEnt(e.data.targetAstId) : null;
      if (!ast || !ast.alive || ast.type !== 'asteroid' || (ast.data && ast.data.respawnAt != null)
        || isMawWorksiteBody(ast)) {
        ast = this._nearestAsteroid(e.pos, ((def && def.deployRange) || 400) * 1.6);
        e.data.targetAstId = ast ? ast.id : null;
      }

      if (!ast) {
        this._driveDrone(e, e.pos, dt, true); // no rock: drift/idle in place
        this._setDroneGrinding(e, false);
        continue;
      }

      const dx = ast.pos.x - e.pos.x, dz = ast.pos.z - e.pos.z;
      const dist = Math.hypot(dx, dz) || 1e-4;
      const standoff = (ast.radius || 6) + DRONE_ORBIT_GAP;
      if (dist > standoff + DRONE_MINE_RANGE) {
        // cruise toward a standoff point just off the rock surface
        const tx = ast.pos.x - (dx / dist) * standoff, tz = ast.pos.z - (dz / dist) * standoff;
        const target = { x: tx, z: tz };
        const detour = resolveDroneDetour(this.state, e, target, ast, standoff + DRONE_MINE_RANGE);
        this._driveDrone(e, detour || target, dt, false);
        this._setDroneGrinding(e, false);
      } else {
        // in range: face the rock, ease to a hover, and chip ore into the shared buffer.
        this._driveDrone(e, { x: ast.pos.x, z: ast.pos.z }, dt, true);
        anyOnRock = true;
        this._setDroneGrinding(e, !!wantOre);
        this._maybeRefireDroneGrind(e);
        if (wantOre) this._chipAsteroid(ast, def, dt, e);
      }
    }
    if (alive.length !== g.entityIds.length) g.entityIds = alive;
    return anyOnRock;
  },

  // Publish the drone's on-rock grinding state so authored motion can spin its cutter drum —
  // drone:grindStart / drone:grindStop carry the drone's own entity id and fire on transitions
  // only, never per tick.
  _setDroneGrinding(e, grinding) {
    const data = e.data || (e.data = {});
    if (!!data.grinding === !!grinding) return;
    data.grinding = !!grinding;
    if (!grinding) delete data.grindCycleAt;
    if (this.bus && typeof this.bus.emit === 'function') {
      this.bus.emit(grinding ? 'drone:grindStart' : 'drone:grindStop', { id: e.id });
    }
  },

  // A grind cycle is one authored clip (~4.2 s); while the drone stays on the rock the sim
  // re-fires grindStart on the clip's own cadence so the drum keeps working cycle to cycle.
  _maybeRefireDroneGrind(e) {
    const data = e.data || {};
    if (!data.grinding || !this.bus || typeof this.bus.emit !== 'function') return;
    const now = this.state.simTime || 0;
    if (now - (data.grindCycleAt || 0) < DRONE_GRIND_CYCLE_S) return;
    data.grindCycleAt = now;
    this.bus.emit('drone:grindStart', { id: e.id });
  },

  // Publish a drone's desired world heading through the canonical Flight V3 intent. The flight
  // adapter turns this into a physics-authority control; automation never writes a body velocity
  // or pose directly because SG-02 overwrites those fields from Rapier each fixed step.
  _driveDrone(e, target, dt, brake) {
    const dx = target.x - e.pos.x, dz = target.z - e.pos.z;
    const d = Math.hypot(dx, dz);
    const hasDirection = d > 1e-4;
    const ux = hasDirection ? dx / d : 0;
    const uz = hasDirection ? dz / d : 0;
    const heading = hasDirection ? Math.atan2(uz, ux) : e.rot;
    const cf = Math.cos(e.rot), sf = Math.sin(e.rot);
    const forward = ux * cf + uz * sf;
    const right = -ux * sf + uz * cf;
    const throttle = brake ? 0 : (forward > 0 ? forward : 0);
    const data = e.data || (e.data = {});
    const intent = data.intent || (data.intent = {
      moveX: 0, moveZ: 0, boost: false, brake: false,
      fire: false, fireGroup: null, aimAngle: e.rot,
    });
    intent.moveX = clamp(right * (brake ? 0 : 1), -1, 1);
    intent.moveZ = clamp(forward * throttle, -1, 1);
    intent.boost = false;
    intent.brake = !!brake;
    intent.fire = false;
    intent.fireGroup = null;
    intent.aimAngle = heading;
  },

  // Inline mining: shave ore-HP off the rock and emit a mining-style yield pulse (cosmetic/feedback).
  // Sim-affecting yield is the group's authored buffer accrual (kept in _updateDrones), so this only
  // depletes the field + drives VFX — it never double-credits ore. Deterministic (no RNG draw here).
  _chipAsteroid(ast, def, dt, miner = null) {
    if (isMawWorksiteBody(ast)) return 0;
    const d = ast.data || (ast.data = {});
    const hpMax = d.oreHPMax || d.oreHP || ast.hullMax || 1;
    if (d.oreHPMax == null) d.oreHPMax = hpMax;
    if (d.oreHP == null) d.oreHP = (ast.hull != null && ast.hull > 0) ? ast.hull : hpMax;
    const dps = (def.mineRate || 0.8) * 14; // chip speed ~ proportional to the drone's mine rate
    const before = d.oreHP;
    d.oreHP = Math.max(0, d.oreHP - dps * dt);
    ast.hull = d.oreHP;
    // A remote operation still depletes ore, but only a present cutter owns a visible work face.
    if (d.oreHP < before && miner?.alive !== false && miner?.pos) {
      const dx = miner.pos.x - ast.pos.x, dz = miner.pos.z - ast.pos.z;
      const distance = Math.hypot(dx, dz);
      const nx = distance > 1e-6 ? dx / distance : -Math.cos(miner.rot || 0);
      const nz = distance > 1e-6 ? dz / distance : -Math.sin(miner.rot || 0);
      const radius = Math.max(0, Number(ast.radius) || 0);
      this.bus.emit('mining:tick', {
        sourceEntityId: miner.id, targetId: ast.id,
        contactPos: { x: ast.pos.x + nx * radius, z: ast.pos.z + nz * radius },
        oreType: DRONE_ORE_ID,
      });
    }
    if (d.oreHP <= 0 && ast.alive) {
      const respawn = (d.respawnSec != null ? d.respawnSec : 120);
      d.respawnAt = (this.state.simTime || 0) + respawn; // world repopulates
      ast.alive = false;
      this.bus.emit('asteroid:destroyed', { id: ast.id, typeId: d.typeId || null, pos: { x: ast.pos.x, z: ast.pos.z } });
    }
    return Math.max(0, before - d.oreHP);
  },

  _nearestAsteroid(pos, range) {
    ensureAutomationRuntime(this);
    const fallback = (this.state.entityIndex && this.state.entityIndex.asteroids) || this.state.entityList;
    if (!fallback || !pos) return null;
    const list = queryNearbyEntities(
      this.state,
      pos,
      (range || 1e9) + ASTEROID_QUERY_RADIUS_PAD,
      this._asteroidScratch,
      fallback,
    );
    if (list === this._asteroidScratch) this._diag.asteroidSpatialQueries++;
    this._diag.asteroidCandidates += list.length;
    let best = null, bestD2 = (range || 1e9) * (range || 1e9);
    for (const e of list) {
      if (!e.alive || e.type !== 'asteroid' || isMawWorksiteBody(e)) continue;
      if (e.data && e.data.respawnAt != null) continue; // mined-out
      const dx = e.pos.x - pos.x, dz = e.pos.z - pos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) { bestD2 = d2; best = e; }
    }
    return best;
  },

  _playerPos() {
    const p = (this.helpers && this.helpers.player && this.helpers.player())
      || (this.state.entities && this.state.entities.get(this.state.playerId));
    return p ? { x: p.pos.x, z: p.pos.z } : null;
  },

  // True when the group still owns at least one live flying drone entity. Continuous handoff
  // uses this to distinguish soft membership (keep task/route/identity) from abstract unload.
  _hasLiveDroneEntities(g) {
    if (!g || !g.entityIds || !g.entityIds.length) return false;
    const getEnt = (this.helpers && this.helpers.getEntity) || ((id) => this.state.entities.get(id));
    const alive = [];
    for (const id of g.entityIds) {
      const e = getEnt(id);
      if (isGroupDrone(e, g)) alive.push(id);
    }
    if (alive.length !== g.entityIds.length) g.entityIds = alive;
    return alive.length > 0;
  },

  // Despawn a group's flying drones (recall / loss / hard sector exit). Marks entities dead (swept
  // end-of-step) and clears the id list so a later re-entry re-spawns them. Continuous free-flight
  // membership must not call this solely because sectorId lagged (M2-C1).
  _releaseDroneEntities(g) {
    this._rememberDroneRecoveryPosition(g);
    this._releaseDroneRecoveryBeacon(g);
    if (!g || !g.entityIds || !g.entityIds.length) return;
    const getEnt = (this.helpers && this.helpers.getEntity) || ((id) => this.state.entities.get(id));
    for (const id of g.entityIds) { const e = getEnt(id); if (isGroupDrone(e, g)) e.alive = false; }
    g.entityIds = [];
  },

  _updateOffscreenNetwork(dt, a) {
    a.accumulators = a.accumulators || {};
    a.accumulators.offscreenNetworkS = Math.max(0,
      (Number(a.accumulators.offscreenNetworkS) || 0) + dt);
    const due = consumePeriodicClock(
      a.accumulators.offscreenNetworkS, 0, OFFSCREEN_NETWORK_INTERVAL_S, { epsilon: 1e-9 });
    a.accumulators.offscreenNetworkS = due.accumulator;
    for (let i = 0; i < due.steps; i++) {
      this._settleOffscreenNetwork(OFFSCREEN_NETWORK_INTERVAL_S, a);
    }
  },

  _flushOffscreenNetworkBeforeSectorTransition(exitingSectorId = null) {
    const a = this.state.automation;
    if (!a) return;
    a.accumulators = a.accumulators || {};
    const rawPending = a.accumulators.offscreenNetworkS;
    const pending = normalizePeriodicAccumulator(rawPending, OFFSCREEN_NETWORK_INTERVAL_S);
    if (pending !== rawPending) {
      console.warn('[automation] field accumulators.offscreenNetworkS was not a usable pending clock; repaired',
        rawPending);
    }
    if (pending > 1e-9) {
      this._settleOffscreenNetwork(pending, a, exitingSectorId || undefined);
    }
    a.accumulators.offscreenNetworkS = 0;
  },

  _settleOffscreenNetwork(elapsed, a, currentSectorIdOverride = undefined) {
    const currentSectorId = currentSectorIdOverride !== undefined
      ? currentSectorIdOverride
      : (this.state.world && this.state.world.currentSectorId || null);

    // Aggregate extraction into a temporary streaming supply. Production consumes it before the
    // physical drone buffer cap is applied, matching what repeated live ticks would deliver.
    const strandFuel = (g) => {
      this._strandForFuel(g, DRONE_BY_ID.get(g.defId) || g, { toast: false });
    };
    const exhaustedBeforeWork = [];
    const exhaustedAfterWork = [];
    for (let i = a.drones.length - 1; i >= 0; i--) {
      const g = a.drones[i];
      if (!g || g.sectorId === currentSectorId || g.status === 'distressed') continue;
      if (isFuelStranded(g)) {
        strandFuel(g);
        continue;
      }
      const def = DRONE_BY_ID.get(g.defId) || g;
      g.oreType = g.oreType || DRONE_ORE_ID;
      // Alphabet steps resolve live beacons, steer rendered entities, and may touch the current
      // player's cargo. None of those are valid proxies for a remote sector. Keep the assignment
      // intact and park it until the logistics phase provides a program-aware averaged route model.
      if (hasProgram(g)) {
        g.status = 'program';
        // Away-sector drones still pay upkeep for the settle window through the offline/upkeep
        // charge — book it into the operation cycle so a parked-out-of-sector run reconciles the
        // same as an in-sector one.
        if (g.operation) {
          recordCycleInput(g, { upkeepCr: this._upkeepOf(DRONE_BY_ID, g) / 60 * elapsed });
        }
        continue;
      }
      const fuelRate = Math.max(0, Number(def.fuelRate) || 0);
      const activeSec = fuelRate > 0
        ? Math.min(elapsed, Math.max(0, Number(g.fuel) || 0) / fuelRate)
        : elapsed;

      g.buffer = Math.max(0, Number(g.buffer) || 0)
        + Math.max(0, Number(def.mineRate) || 0) * Math.max(1, Number(g.count) || 1) * activeSec;
      g.ratePerMin = this._droneRatePerMin(g, def);

      g.fuel = Math.max(0, (Number(g.fuel) || 0) - fuelRate * activeSec);
      if (g.fuel <= 0) {
        (activeSec > 1e-9 ? exhaustedAfterWork : exhaustedBeforeWork).push(g);
      }
    }

    // A group with no operating time waits in place; its hold is not a refinery feed.
    for (const g of exhaustedBeforeWork) strandFuel(g);

    const orderedOutposts = a.outposts
      .filter((o) => o && o.sectorId !== currentSectorId)
      .slice()
      .sort(compareStableId);
    for (const o of orderedOutposts) {
      const def = OUTPOST_BY_ID.get(o.defId) || o;
      this._advanceOutpost(o, def, elapsed, a);
    }

    // A group that worked during this cadence delivers its final fuel-bounded batch first, then
    // waits in place. Fuel shortage never deletes the purchased machine.
    for (const g of exhaustedAfterWork) strandFuel(g);

    // Only residual ore occupies the drone's physical buffer after the coarse transfer settles.
    for (const g of a.drones) {
      if (!g || g.sectorId === currentSectorId || g.status === 'distressed' || g.status === 'stranded'
        || (hasProgram(g))) continue;
      const def = DRONE_BY_ID.get(g.defId) || g;
      const cap = Math.max(0, Number(g.bufferCap || def.bufferCap) || 0);
      g.buffer = Math.min(cap, Math.max(0, Number(g.buffer) || 0));
      g.status = g.buffer >= cap - 1e-6 ? 'idle' : 'mining';
    }
  },

  // Outposts remain coarse ledger records everywhere, but materialize one authored place entity
  // while their home sector is the player's current sector.
  _syncOutpostPresence(a, { reconcile = true } = {}) {
    // Sync lane (emit listener, save paths, tier updates): drain the chunked steps
    // inline — the census drive holds the same generator across its slices.
    for (const _ of this._syncOutpostPresenceSteps(a, { reconcile })) { /* inline */ }
  },

  *_syncOutpostPresenceSteps(a, { reconcile = true } = {}) {
    if (this._saveRestoring) return;
    if (!a || !Array.isArray(a.outposts) || a.outposts.length === 0) return;
    const currentSectorId = this.state.world && this.state.world.currentSectorId || null;
    // Bucket live presence once up front — a per-outpost presence walk costs
    // O(dressing table + fx lane), so an N-outpost empire paid N × O(D+F)
    // inside one drive. Rows are keyed by data.automationOutpostId; per-outpost
    // steps become O(1) lookups (tracked entity still resolves per call).
    const bucket = new Map();
    const table = this.state.world && this.state.world.dressing;
    if (table && Array.isArray(table.rows)) {
      for (const row of table.rows.slice()) {
        yield;
        if (row && row.alive !== false) this._presenceBucketPush(bucket, row);
      }
    }
    for (const entity of indexedTypeScan(this.state, 'fx').slice()) {
      yield;
      if (entity && entity.type === 'fx') this._presenceBucketPush(bucket, entity);
    }
    // Snapshot the live roster — a mid-flight _repossessOne splice can shift it.
    for (const o of a.outposts.slice()) {
      yield;
      // A repossess/decommission landing while this drive is suspended splices o
      // off the live roster; stepping it would mint a ghost presence entity no
      // ledger owner ever releases.
      if (!a.outposts.includes(o)) continue;
      if (currentSectorId && o.sectorId === currentSectorId) this._spawnOutpostEntity(o, reconcile, bucket);
      else if (reconcile || o.entityId != null) this._releaseOutpostEntity(o, reconcile, bucket);
    }
  },

  _presenceBucketPush(bucket, entity) {
    if (!entity || entity.alive === false || entity.id == null || !entity.data) return;
    const key = entity.data.automationOutpostId;
    if (key == null) return;
    const arr = bucket.get(key) || [];
    arr.push(entity);
    bucket.set(key, arr);
  },

  // One bucket for a whole release loop — the per-outpost fallback walk is
  // O(dressing + fx) per call, so an N-outpost loop paid N × O(D+F) inside an
  // emit handler firing mid-transition.
  _presenceBucket() {
    const bucket = new Map();
    const table = this.state.world && this.state.world.dressing;
    if (table && Array.isArray(table.rows)) {
      for (const row of table.rows) this._presenceBucketPush(bucket, row);
    }
    for (const entity of indexedTypeScan(this.state, 'fx')) {
      if (entity && entity.type === 'fx') this._presenceBucketPush(bucket, entity);
    }
    return bucket;
  },

  _collectOutpostPresence(o, bucket) {
    const live = [];
    const seen = new Set();
    const push = (entity) => {
      if (!entity || entity.alive === false || entity.id == null || seen.has(entity.id)) return;
      if (!entity.data || entity.data.automationOutpostId !== o.id) return;
      // dropDressingRow splices + byId.delete but never stamps alive — a row
      // dropped after a snapshot bucket was built lingers in it as a phantom and
      // would still win the canonical pick. Adopt only rows a live table owns.
      if (getDressingRow(this.state, entity.id) !== entity
          && !(this.state.entities && this.state.entities.get(entity.id) === entity)) return;
      seen.add(entity.id);
      live.push(entity);
    };
    push(this._getRuntimeEntity(o.entityId));
    if (bucket) {
      for (const entity of bucket.get(o.id) || []) push(entity);
    } else {
      forEachDressingRow(this.state, push);
      // Pre-dressing leftovers stay type fx on the table; skip ships/stations/shots.
      const list = indexedTypeScan(this.state, 'fx');
      for (let i = 0; i < list.length; i++) {
        const entity = list[i];
        if (entity && entity.type === 'fx') push(entity);
      }
    }
    return live;
  },

  _spawnOutpostEntity(o, reconcile = true, bucket) {
    if (!o || !this.state) return null;

    this._ensureOutpostPosition(o);

    const tracked = this._getRuntimeEntity(o.entityId);
    if (tracked && tracked.alive !== false && tracked.data
      && tracked.data.automationOutpostId === o.id && !reconcile) {
      this._placeOutpostEntity(tracked, o);
      this._syncOutpostModules(o, false, bucket);
      return tracked;
    }
    if (o.entityId != null) delete o.entityId;

    // Reconcile leftover live entities and dressing rows. Repeated enter/load must stay
    // idempotent and collapse a duplicate if an earlier partial transition spawned twice.
    const live = this._collectOutpostPresence(o, bucket).filter(row => !row.data.outpostModuleIndex);
    if (live.length) {
      const canonical = tracked && live.includes(tracked) ? tracked : live[0];
      o.entityId = canonical.id;
      this._placeOutpostEntity(canonical, o);
      for (const duplicate of live) {
        if (duplicate !== canonical) this._removeRuntimeEntity(duplicate);
      }
      this._syncOutpostModules(o, true, bucket);
      return canonical;
    }

    const visual = OUTPOST_VISUAL_BY_DEF[o.defId]
      || { placeId: 'place_claim_outpost_base', claimSpecId: null };
    const entity = insertDressingRow(this.state, {
      type: 'fx',
      pos: { x: Number(o.pos && o.pos.x) || 0, z: Number(o.pos && o.pos.z) || 0 },
      rot: this._outpostOrientation(o),
      radius: 24,
      homeSectorId: o.sectorId,
      data: {
        kind: 'automation_outpost',
        automationOutpostId: o.id,
        defId: o.defId,
        sectorId: o.sectorId,
        homeSectorId: o.sectorId,
        placeId: visual.placeId,
        landmarkGlb: visual.placeId,
        claimSpecId: visual.claimSpecId,
        claimOwned: true,
        factionId: 'faction_player',
      },
    });
    if (entity) o.entityId = entity.id;
    this._syncOutpostModules(o, true, bucket);
    return entity || null;
  },

  _syncOutpostModules(o, reconcile, bucket) {
    // At most two authored annexes, on the same dressing residency path as the facility.
    // Expansion adds storage/receiver silhouettes without introducing worker physics bodies.
    const count = outpostLevel(o) - 1;
    const ids = o.moduleEntityIds;
    // Nothing-changed lane: the level's annexes are already placed and tracked — refresh
    // their placement and return with no allocation and no dressing/entity-list walk.
    // The reconcile lane keeps its scan; only it can find and retire an untracked orphan.
    if (!reconcile && (ids ? ids.length : 0) === count) {
      const rot = this._outpostOrientation(o);
      const ox = Number(o.pos && o.pos.x) || 0;
      const oz = Number(o.pos && o.pos.z) || 0;
      let covered = true;
      for (let index = 1; index <= count; index++) {
        const side = index === 1 ? -1 : 1;
        const pos = { x: ox + Math.cos(rot) * 92 * side, z: oz + Math.sin(rot) * 92 * side };
        let row = null;
        for (const id of ids || []) {
          const candidate = this._getRuntimeEntity(id);
          if (candidate && candidate.alive !== false && candidate.data
              && candidate.data.automationOutpostId === o.id
              && candidate.data.outpostModuleIndex === index) { row = candidate; break; }
        }
        if (!row) { covered = false; break; }
        this._placeOutpostEntity(row, { pos });
      }
      if (covered) return;
    }
    const tracked = (o.moduleEntityIds || []).map(id => this._getRuntimeEntity(id)).filter(row => row?.alive !== false && row?.data?.automationOutpostId === o.id);
    const live = reconcile ? this._collectOutpostPresence(o, bucket).filter(row => row.data.outpostModuleIndex) : tracked;
    const keep = [];
    const rot = this._outpostOrientation(o);
    for (let index = 1; index <= count; index++) {
      let row = live.find(item => item.data.outpostModuleIndex === index);
      const side = index === 1 ? -1 : 1;
      const pos = { x: o.pos.x + Math.cos(rot) * 92 * side, z: o.pos.z + Math.sin(rot) * 92 * side };
      if (!row) row = insertDressingRow(this.state, {
        type: 'fx', pos, rot, radius: 24, homeSectorId: o.sectorId,
        data: { kind: 'automation_outpost', automationOutpostId: o.id, outpostModuleIndex: index,
          defId: o.defId, sectorId: o.sectorId, homeSectorId: o.sectorId,
          placeId: index === 1 ? 'place_claim_outpost_base' : 'place_claim_outpost_relay',
          landmarkGlb: index === 1 ? 'place_claim_outpost_base' : 'place_claim_outpost_relay',
          claimOwned: true, factionId: 'faction_player' },
      });
      if (row) { this._placeOutpostEntity(row, { pos }); keep.push(row); }
    }
    for (const row of live) if (!keep.includes(row)) this._removeRuntimeEntity(row);
    o.moduleEntityIds = keep.map(row => row.id);
  },

  _releaseOutpostEntity(o, reconcile = true, bucket) {
    if (!o) return;
    const ids = new Set();
    if (o.entityId != null) ids.add(o.entityId);
    for (const id of o.moduleEntityIds || []) ids.add(id);
    if (reconcile) {
      for (const entity of this._collectOutpostPresence(o, bucket)) ids.add(entity.id);
    }
    for (const id of ids) {
      const entity = this._getRuntimeEntity(id);
      if (entity) {
        if (entity.data?.automationOutpostId === o.id) this._removeRuntimeEntity(entity);
      } else dropDressingRow(this.state, id);
    }
    delete o.entityId;
    delete o.moduleEntityIds;
  },

  _getRuntimeEntity(id) {
    if (id == null) return null;
    if (this.helpers && this.helpers.getEntity) {
      const ent = this.helpers.getEntity(id);
      if (ent) return ent;
    }
    const fromMap = this.state.entities && this.state.entities.get(id) || null;
    if (fromMap) return fromMap;
    return getDressingRow(this.state, id);
  },

  _removeRuntimeEntity(entity) {
    if (!entity) return;
    if (entity.dressingResident || getDressingRow(this.state, entity.id) === entity) {
      dropDressingRow(this.state, entity.id);
      return;
    }
    if (this.helpers && this.helpers.removeEntity) this.helpers.removeEntity(entity.id);
    else entity.alive = false;
  },

  _placeOutpostEntity(entity, o) {
    if (!entity || !o || !o.pos) return;
    entity.pos = entity.pos || { x: 0, z: 0 };
    const nx = Number(o.pos.x) || 0;
    const nz = Number(o.pos.z) || 0;
    if (entity.pos.x === nx && entity.pos.z === nz) return;
    entity.pos.x = nx;
    entity.pos.z = nz;
    markDressingRowPoseDirty(this.state, entity.id);
  },

  _ensureOutpostPosition(o) {
    const x = Number(o && o.pos && o.pos.x);
    const z = Number(o && o.pos && o.pos.z);
    if (Number.isFinite(x) && Number.isFinite(z) && (Math.abs(x) > 1e-6 || Math.abs(z) > 1e-6)) return;
    const currentSectorId = this.state.world && this.state.world.currentSectorId || null;
    if (!currentSectorId || o.sectorId !== currentSectorId) return;
    o.pos = this._outpostDeploymentPos(o.defId, o.id);
  },

  _outpostOrientation(o) {
    const seed = this.state.meta && this.state.meta.seed || 1;
    return (hash32(seed, o.sectorId, o.id, o.defId, 'outpost-orientation') / 0xFFFFFFFF) * Math.PI * 2;
  },

  _outpostDeploymentPos(defId, outpostId) {
    const world = this.state.world || {};
    const fields = world.activeSector && world.activeSector.fields || [];
    const player = this._playerPos();
    const field = fields
      .filter((entry) => entry && entry.center
        && Number.isFinite(entry.center.x) && Number.isFinite(entry.center.z))
      .sort((left, right) => {
        if (!player) return compareStableId(left, right);
        const ld = Math.hypot(left.center.x - player.x, left.center.z - player.z);
        const rd = Math.hypot(right.center.x - player.x, right.center.z - player.z);
        return ld - rd || compareStableId(left, right);
      })[0] || null;
    const fieldNearPlayer = field && (!player
      || Math.hypot(field.center.x - player.x, field.center.z - player.z) <= 512);
    const asteroid = player ? this._nearestAsteroid(player, 800) : null;
    const anchor = (asteroid && asteroid.pos)
      || (fieldNearPlayer && field.center)
      || player
      || (field && field.center)
      || world.entryPoint
      || { x: 0, z: 0 };
    const seed = this.state.meta && this.state.meta.seed || 1;
    const angle = (hash32(seed, world.currentSectorId, outpostId, defId, 'outpost-position') / 0xFFFFFFFF) * Math.PI * 2;
    const offset = (asteroid || fieldNearPlayer) ? 88 : 112;
    return {
      x: Number(anchor.x || 0) + Math.cos(angle) * offset,
      z: Number(anchor.z || 0) + Math.sin(angle) * offset,
    };
  },

  // Distressed or fuel-stranded group: stop the drones in place (don't despawn — they resume
  // when upkeep is paid or fuel returns).
  _recoveryDrone(g) {
    for (const id of g.entityIds || []) {
      const e = this.helpers?.getEntity?.(id) || this.state.entities?.get(id);
      if (isGroupDrone(e, g)) return e;
    }
    return null;
  },

  _rememberDroneRecoveryPosition(g) {
    if (!g?.recovery) return;
    const pos = recoveryPosition(this._recoveryDrone(g)?.pos);
    if (pos) g.recovery.pos = pos;
  },

  _beginDroneRecovery(g, reason) {
    if (g.recovery) return g.recovery;
    const pos = recoveryPosition(this._recoveryDrone(g)?.pos) || recoveryPosition(g.originPos);
    const sectorId = g.sectorId || this.state.world?.currentSectorId;
    if (!pos || !sectorId) return null;
    g.recovery = {
      version: 1, reason, sectorId, pos, beaconPos: { ...pos },
      stationId: null, delivered: false, startedAt: this.state.simTime,
    };
    this.bus.emit('automation:droneDistressed', { id: g.id, sectorId, pos: { ...pos }, reason });
    return g.recovery;
  },

  _releaseDroneRecoveryBeacon(g) {
    if (!g) return;
    const e = this.helpers?.getEntity?.(g._recoveryBeaconId) || this.state.entities?.get(g._recoveryBeaconId);
    if (e?.type === 'beacon' && e.data?.automationRecoveryId === g.id) e.alive = false;
    delete g._recoveryBeaconId;
  },

  _clearDroneRecovery(g) {
    this._releaseDroneRecoveryBeacon(g);
    for (const id of g.entityIds || []) {
      const e = this.helpers?.getEntity?.(id) || this.state.entities?.get(id);
      if (!isGroupDrone(e, g) || !e.data.automationRecoveryLabel) continue;
      const previous = e.data.automationRecoveryLabel;
      if (previous.present) e.data.scanLabel = previous.value;
      else delete e.data.scanLabel;
      delete e.data.automationRecoveryLabel;
    }
    g.recovery = null;
  },

  _playerTowsDrone(g, drone) {
    if (!isGroupDrone(drone, g)) return false;
    const player = this.state.entities?.get(this.state.playerId);
    if (!player || player.alive === false) return false;
    const matches = (entity, generation) => entity && entity.alive !== false
      && (generation == null || occupantGenerationOf(entity) === generation);
    return Object.values(this.state.combat?.attachments?.byId || {}).some((line) => {
      if (line.state !== 'active' || line.targetId !== drone.id
          || (line.ownerId !== player.id && line.controllerId !== player.id)) return false;
      const owner = this.state.entities.get(line.ownerId);
      const controller = line.controllerId == null ? null : this.state.entities.get(line.controllerId);
      return matches(owner, line.ownerGeneration) && matches(drone, line.targetGeneration)
        && (line.controllerId == null || matches(controller, line.controllerGeneration));
    });
  },

  _droneRecoveryStation(g, drone) {
    let nearest = null, distance = Infinity;
    for (const station of this.state.entities?.values() || []) {
      const id = station.data?.stationId;
      if (station.alive === false || station.type !== 'station' || !STATION_SECTOR.has(id)
          || !recoveryPosition(station.pos)) continue;
      if (id === g.recovery.stationId) return station;
      const d = Math.hypot(station.pos.x - drone.pos.x, station.pos.z - drone.pos.z);
      if (d < distance || (d === distance && String(id) < String(nearest?.data.stationId))) {
        nearest = station; distance = d;
      }
    }
    if (nearest && g.recovery.stationId !== nearest.data.stationId) {
      g.recovery.stationId = nearest.data.stationId;
      g.recovery.delivered = false;
    }
    return nearest;
  },

  _restoreDroneRecovery(g) {
    const cost = droneRecoveryCost(this.state, g);
    if ((Number(this.state.player?.credits) || 0) < cost.totalCr) return false;
    const recovery = g.recovery;
    const a = this.state.automation;
    // Preflight the combined bill before either existing charge path can spend credits.
    if ((Number(g.fuel) || 0) <= 0 && !this.refuelDrone(g.id, { recovery: true })) return false;
    if (cost.upkeepCr > 0 && !this._charge(cost.upkeepCr, 'upkeep')) return false;
    a.accumulators.upkeepDebt = Math.max(0, (a.accumulators.upkeepDebt || 0) - cost.upkeepCr);
    a.meta.graceTimer = 0;
    if (g.status === 'distressed') {
      g.status = g._prevStatus || (hasProgram(g) ? 'program' : 'mining');
      delete g._prevStatus;
    }
    if (g.status === 'stranded') g.status = hasProgram(g) ? 'program' : 'mining';
    resumeAfterFuel(g, g.fuel, (DRONE_BY_ID.get(g.defId) || g).upkeepPerMin || 0);
    this._clearDroneRecovery(g);
    this.bus.emit('automation:droneRecovered', {
      id: g.id, sectorId: recovery.sectorId, stationId: recovery.stationId, reason: recovery.reason,
    });
    const name = String(g.defId || 'drone').replace(/^drone_/, 'Drone ').replace(/_/g, ' ');
    this.toast(`${name} restored at ${STATION_SECTOR.get(recovery.stationId)?.name || 'station'} (-${cost.totalCr} cr).`, 'success');
    return true;
  },

  _syncDroneRecovery(g, def, dt) {
    if (this._saveRestoring) return;
    // A dead physical hull is a loss, never a reason to manufacture a replacement.
    const destroyed = (g.entityIds || []).some((id) => {
      const e = this.state.entities?.get(id);
      return e?.type === 'drone' && e.data?.groupId === g.id && e.alive === false && e.hull <= 0;
    });
    if (destroyed) {
      this.onHitAsset({ assetKind: 'drone', assetId: g.id, damage: Infinity });
      return;
    }
    const record = this._beginDroneRecovery(g, g.status === 'distressed' ? 'upkeep' : 'fuel');
    if (!record) { this._parkDroneEntities(g, dt); return; }
    const sectorId = this.state.world?.currentSectorId;
    if (record.sectorId !== sectorId) {
      if (this._hasLiveDroneEntities(g)) {
        this._onContinuousDroneMembership({ continuous: true, sectorId });
      } else { this._releaseDroneRecoveryBeacon(g); return; }
    }
    this._spawnDroneEntities(g, def, record.pos);
    const lead = this._recoveryDrone(g);
    if (!lead) return;
    this._rememberDroneRecoveryPosition(g);
    if (!lead.data.automationRecoveryLabel) {
      lead.data.automationRecoveryLabel = {
        present: Object.hasOwn(lead.data, 'scanLabel'), value: lead.data.scanLabel,
      };
    }
    lead.data.scanLabel = 'Stranded Drone';
    const beacon = this.helpers?.getEntity?.(g._recoveryBeaconId) || this.state.entities?.get(g._recoveryBeaconId);
    if (!beacon || beacon.alive === false || beacon.type !== 'beacon' || beacon.data?.automationRecoveryId !== g.id) {
      const spawned = this.helpers?.spawnEntity?.({
        type: 'beacon', pos: { ...record.beaconPos }, radius: 5,
        physicsBody: false, collides: false,
        data: { masslineTetherable: false, automationRecoveryId: g.id,
          scanLabel: 'Stranded Drone — tow to a station' },
      });
      if (spawned) g._recoveryBeaconId = spawned.id;
    }
    this._parkDroneEntities(g, dt);
    const station = this._droneRecoveryStation(g, lead);
    if (!station) return;
    const distance = Math.hypot(lead.pos.x - station.pos.x, lead.pos.z - station.pos.z);
    if (distance > (station.data.dockRadius || station.radius) + 64) {
      record.delivered = false;
      return;
    }
    if (this._playerTowsDrone(g, lead)) record.delivered = true;
    if (record.delivered) this._restoreDroneRecovery(g);
  },

  // Parked is also the docked state a repairDockedDrones bay knits (FB-054): the group's
  // durability record repairs even when no live hulls are loaded this tick. An active player
  // tow releases only the parking brake; the attachment and physics owners move the hull.
  _parkDroneEntities(g, dt = 0) {
    if (!g) return;
    const dtS = Math.max(0, Number(dt) || 0);
    if (dtS > 0 && (g.durabilityMax || 0) > 0 && (g.durability || 0) < g.durabilityMax) {
      const repairRate = dockedDroneRepairRate(this.state);
      if (repairRate > 0) {
        g.durability = Math.min(g.durabilityMax, g.durability + repairRate * dtS);
      }
    }
    if (!g.entityIds || !g.entityIds.length) return;
    const getEnt = (this.helpers && this.helpers.getEntity) || ((id) => this.state.entities.get(id));
    for (const id of g.entityIds) {
      const e = getEnt(id);
      if (isGroupDrone(e, g)) this._driveDrone(e, e.pos, 0, !this._playerTowsDrone(g, e));
    }
  },

  _burnOperatingFuel(g, def, dt) {
    if (!g || isFuelStranded(g) || g.status === 'distressed') return isFuelStranded(g);
    const rate = Math.max(0, Number(def && def.fuelRate) || 1);
    const dtSec = Math.max(0, Number(dt) || 0);
    // SF-115: upkeep accrues whenever this tick is charging it — _upkeepOf already scales to the
    // operation state, so idle miners and non-miner templates book what _drainUpkeep bills.
    if (g.operation && hasProgram(g)) {
      recordCycleInput(g, { upkeepCr: this._upkeepOf(DRONE_BY_ID, g) / 60 * dtSec });
    }
    if (g.program?.templateId === 'mine_to_depot'
      && g.operation && g.operation.operatingState !== 'running') return false;
    const fuelBefore = Number(g.fuel) || 0;
    g.fuel = Math.max(0, fuelBefore - rate * dtSec);
    // SF-115: the per-cycle ledger books actual inputs — fuel burned and upkeep accrued while the
    // machine runs — so the closed breakdown reconciles credits and inventory, not a rate guess.
    if (g.operation && hasProgram(g)) {
      recordCycleInput(g, { fuelUnits: fuelBefore - g.fuel });
    }
    if (g.fuel > 0) {
      g._fuelStrandNotified = false;
      return false;
    }
    this._strandForFuel(g, def, { toast: true, dt });
    return true;
  },

  _strandForFuel(g, def, { toast = false, dt = 0 } = {}) {
    this._beginDroneRecovery(g, 'fuel');
    this._parkDroneEntities(g, dt);
    applyFuelShortage(g);
    g.ratePerMin = 0;
    const stored = shipmentUsed(g);
    const cap = Math.max(0, Number(g.bufferCap || (def && def.bufferCap)) || 0);
    stampOperation(g, {
      fuel: 0,
      distressed: false,
      hasRock: true,
      hasDepot: true,
      shipmentUsed: stored,
      shipmentCap: cap,
      grossUnits: g.operation && g.operation.grossUnits,
      lastSale: g.operation && g.operation.lastSale,
      upkeepPerMin: 0,
    });
    if (toast && !g._fuelStrandNotified) {
      g._fuelStrandNotified = true;
      this.bus.emit('toast', {
        text: 'Drone out of fuel — waiting. The machine is still here.',
        kind: 'warn',
        ttl: 4,
      });
    }
  },

  _syncProgrammedOperation(g, def, curSector) {
    if (g.program?.kind === 'custom') { g.ratePerMin = 0; return; }
    if (g.program?.templateId !== 'mine_to_depot') return;
    ensureShipment(g);
    const cap = Math.max(0, Number(g.bufferCap || (def && def.bufferCap)) || 0) || 40;
    const stored = shipmentUsed(g);
    const rock = this._nearestAsteroid(g.originPos || this._playerPos(), (def && def.deployRange) || 400);
    const depot = this._homeStation();
    const step = g.program && TEMPLATES[g.program.templateId]
      ? (TEMPLATES[g.program.templateId].steps[(g.programState && g.programState.pc) || 0] || {})
      : {};
    let programStep = 'mine';
    if (step.op === 'move' && step.target === 'depot') programStep = 'haul';
    else if (step.op === 'interact' || step.verb === 'sell') programStep = 'sell';
    const block = g._lastSaleBlock;
    const demandOpen = block !== 'demand_saturation';
    const quoteOk = block !== 'poor_destination';
    const hasDepot = !!depot && block !== 'blocked_lane';
    const bay = droneBayCapacityForState(this.state);
    const orePrice = this._orePrice(g.oreType || DRONE_ORE_ID);
    const grossValuePerMin = (def.mineRate || 0) * Math.max(1, Number(g.count) || 1) * 60 * (orePrice || 0);
    const op = stampOperation(g, {
      fuel: Number(g.fuel) || 0,
      distressed: g.status === 'distressed',
      hasRock: !!rock || g.sectorId !== curSector,
      hasDepot,
      shipmentUsed: stored,
      shipmentCap: cap,
      quoteOk,
      demandOpen,
      bayFull: bay.available <= 0,
      programStep,
      upkeepPerMin: def.upkeepPerMin || 0,
      grossUnits: g.operation && g.operation.grossUnits,
      lastSale: g.operation && g.operation.lastSale,
      grossValuePerMin: isFuelStranded(g) ? 0 : grossValuePerMin,
    });
    g.ratePerMin = op && op.operatingState === 'running' ? grossValuePerMin : 0;
  },

  // Buffer realized to credits only on recall (collect/bank). Display rate is the gross mine value
  // converted to cr/min (pre-cap; the header shows the headline, the cap bar shows throttling).
  _droneRatePerMin(g, def) {
    const orePrice = this._orePrice(g.oreType || DRONE_ORE_ID);
    return droneGrossCrPerMin(def, orePrice, g.count || 1);
  },

  _droneBufferValue(g) {
    const oreId = g.oreType || DRONE_ORE_ID;
    const shipped = shipmentQty(g, oreId);
    return Math.round(((g.buffer || 0) + shipped) * this._orePrice(oreId));
  },

  // ------------------------------------------------------------------------------------------
  // TRADERS — discrete cycle profit on a 2-station route, danger-scaled loss roll, self-limiting.
  // ------------------------------------------------------------------------------------------
  _updateTraders(dt, a) {
    for (let i = a.traders.length - 1; i >= 0; i--) {
      const t = a.traders[i];
      const def = TRADER_BY_ID.get(t.defId) || t;
      if (t.status === 'distressed') continue;
      if (!t.route || !t.route.from || !t.route.to) { t.status = 'idle'; t.ratePerMin = 0; continue; }

      t.cycleProgress = (t.cycleProgress || 0) + dt / (def.cycleTime || 180);
      t.status = 'enroute';

      if (t.cycleProgress >= 1) {
        t.cycleProgress -= 1;
        this._completeTraderCycle(t, def, a, i);
        if (i >= a.traders.length || a.traders[i] !== t) continue; // trader was lost
      }
      // cache a net cr/min estimate for the panel header (profit/cycle minus upkeep), cap-agnostic.
      const profit = this._estTraderProfit(t, def);
      t.lastEstProfit = profit;
      t.ratePerMin = Math.round(profit / ((def.cycleTime || 180) / 60));
    }
  },

  _completeTraderCycle(t, def, a, idx) {
    const quote = this._traderCycleQuote(t, def);
    const profit = quote.profit;
    t.lastCycleProfit = Math.round(profit);
    // hotness rises each consecutive cycle on the same route (forces re-routing — the management cost)
    t.hotness = clamp((t.hotness || 0) + HOTNESS_GAIN, 0, 1);

    // Compact delivery receipt on the job record itself (not a second ledger): purchase, sale,
    // cost, and result entries. Outlay/revenue are working-capital legs — informational only;
    // the ONLY credit is `credited` below, which is exactly what the economy owner receives.
    // A receipt is record-only, so save/load can never pay it twice.
    t.cycles = (t.cycles || 0) + 1;
    const eff = quote.tradeEff * quote.hotPenalty;
    t.lastReceipt = {
      n: t.cycles,
      from: t.route.from, to: t.route.to, good: quote.good,
      qty: quote.units,
      buyUnit: quote.buyA, sellUnit: quote.sellB,
      outlay: quote.units * quote.buyA * eff,
      revenue: quote.units * quote.sellB * eff,
      fuelCost: quote.fuelCost,
      grossProfit: Math.max(0, profit),
      credited: 0,
      overflowDropped: 0,
      walletWithheld: 0,
      result: profit > 0 ? 'paid' : 'no_spread',
    };

    if (profit > 0) {
      const before = Number(this.state.player.credits) || 0;
      const budgetCredited = this.creditPassive(profit, 'trader');
      t.lastReceipt.credited = Math.max(0, (Number(this.state.player.credits) || 0) - before);
      t.lastReceipt.overflowDropped = Math.max(0, profit - budgetCredited);
      t.lastReceipt.walletWithheld = Math.max(0, budgetCredited - t.lastReceipt.credited);
      t.lastReceipt.result = t.lastReceipt.credited > 0 ? 'paid' : budgetCredited > 0 ? 'wallet_full' : 'capped';
      // self-limit: each cycle pushes prices so the next spread shrinks (§ spec).
      this._applyTradePressure(t);
    }
    this.bus.emit('automation:traderCycleCompleted', {
      kind: 'trader', id: t.id, defId: t.defId, receipt: { ...t.lastReceipt },
    });

    // danger-scaled loss roll
    const pLoss = this._traderLossProb(t, def, a);
    if (this._rng() < pLoss) {
      const value = def.hireCost || 0;
      a.traders.splice(idx, 1);
      this._loseAsset('trader', t, value, this._routeSectorId(t));
      // spawn a pirate encounter flag in the route sector (composes with combat/spawn).
      this.bus.emit('spawn:request', {
        entityType: 'pirate', sectorId: this._routeSectorId(t),
        position: null, tags: ['ambush', 'trader_kill'], refId: t.id,
      });
    }
  },

  // profit = cargoVol * max(0, sellB - buyA) * tradeEff - routeFuelCost  (spec Formula).
  _computeTraderProfit(t, def) {
    return this._traderCycleQuote(t, def).profit;
  },

  // Component quote behind the profit formula, so a completed cycle can itemize the same
  // numbers it was paid on. Numbers here are identical to _computeTraderProfit by construction.
  _traderCycleQuote(t, def) {
    const good = t.route.good || DRONE_ORE_ID;
    const buyA = this._stationPrice(t.route.from, good, 'buy', def.cargoVol);
    const sellB = this._stationPrice(t.route.to, good, 'sell', def.cargoVol);
    const tradeEff = def && def.tradeEff != null ? def.tradeEff : 0.9;
    const hotPenalty = 1 - 0.5 * (t.hotness || 0);
    const fuelCost = this._routeFuelCost(t);
    // hotness collapses the realized spread (route fatigue), on top of the economy's price move.
    const profit = traderProfitPerCycle(def, buyA, sellB, { hotness: t.hotness || 0, routeFuelCost: fuelCost });
    return { good, units: def.cargoVol || 0, buyA, sellB, tradeEff, hotPenalty, fuelCost, profit };
  },

  // cheap pre-roll estimate for the header (no qty-impact integral, just last prices).
  _estTraderProfit(t, def) {
    const econ = this._economy();
    const good = t.route.good || DRONE_ORE_ID;
    const buyA = econ ? (econ.priceOf(t.route.from, good, 'buy') || 0) : 0;
    const sellB = econ ? (econ.priceOf(t.route.to, good, 'sell') || 0) : 0;
    return traderProfitPerCycle(def, buyA, sellB, { hotness: t.hotness || 0, routeFuelCost: this._routeFuelCost(t) });
  },

  _routeFuelCost(t) {
    const dist = this._routeDistWu(t);
    return dist * ROUTE_FUEL_PER_WU;
  },

  _routeDistWu(t) {
    const ia = STATION_SECTOR.get(t.route.from), ib = STATION_SECTOR.get(t.route.to);
    if (!ia || !ib || !ia.position || !ib.position) return 1 * SECTOR_POS_TO_WU;
    const dx = (ia.position.x - ib.position.x), dy = (ia.position.y - ib.position.y);
    return (Math.hypot(dx, dy) || 1) * SECTOR_POS_TO_WU;
  },

  // pLoss = clamp(baseLoss * dangerMult * hotnessMult * speedMult / guardMult, 0, 0.35).
  // speedMult: a faster hauler (lower cycleTime) outruns danger — per-encounter survival advantage
  // (V2 §33 "faster ship means less chance of damage"). Derived relative to the slowest trader so the
  // fastest hauler (180s) gets ~40% reduction and the slowest (320s) gets none.
  _traderLossProb(t, def, a) {
    const danger = this._routeDanger(t);
    const dangerMult = 1 + danger * 2;
    const hotnessMult = 1 + (t.hotness || 0);
    const guardMult = 1 + 0.5 * this._guardCountFor('trader', t.id, a);
    const cycleTime = (def && def.cycleTime) || 320;
    const speedMult = clamp((320 - cycleTime) / 320 * 0.4, 0, 0.4);   // 0..0.4 reduction
    return clamp((def.baseLossPerCycle || 0.02) * dangerMult * hotnessMult * (1 - speedMult) / guardMult, 0, TRADER_LOSS_CAP);
  },

  _routeDanger(t) {
    const sid = this._routeSectorId(t);
    // Prefer the sectorSim danger resolver (drifted security) when available so live trader-loss
    // rolls reflect the current world state, not just the static catalog. Falls back to static
    // dangerIndex when sectorSim isn't present (e.g. unit tests, pre-init).
    if (this._dangerResolver) {
      try { const d = this._dangerResolver(sid); if (typeof d === 'number') return d; } catch (_) { /* fall through */ }
    }
    const sec = SECTOR_BY_ID.get(sid);
    return sec ? dangerIndex(sec) : 0.1;
  },

  _routeSectorId(t) {
    const info = STATION_SECTOR.get(t.route && t.route.to);
    return info ? info.sectorId : (this.state.world && this.state.world.currentSectorId) || 'sector_helios_prime';
  },

  _applyTradePressure(t) {
    const good = t.route.good || DRONE_ORE_ID;
    const vol = TRADER_BY_ID.get(t.defId) ? TRADER_BY_ID.get(t.defId).cargoVol : (t.cargoVol || 80);
    // buy depletes A's stock (vol negative), sell floods B's stock (vol positive) — economy moves both.
    this.bus.emit('economy:applyTradePressure', { stationId: t.route.from, good, vol: -vol });
    this.bus.emit('economy:applyTradePressure', { stationId: t.route.to, good, vol: +vol });
  },

  // ------------------------------------------------------------------------------------------
  // OUTPOSTS — continuous production into capped storage; periodic autosell + raid roll.
  // ------------------------------------------------------------------------------------------
  _updateOutposts(dt, a) {
    if (!a.outposts.length) return;
    const currentSectorId = this.state.world && this.state.world.currentSectorId || null;
    // Stable id order makes shared-feed allocation reproducible even if a save or UI reorders rows.
    const ordered = this._outpostOrderScratch || (this._outpostOrderScratch = []);
    ordered.length = 0;
    for (const o of a.outposts) if (o && o.sectorId === currentSectorId) ordered.push(o);
    ordered.sort(compareStableId);
    const feeders = ordered.length ? this._outpostFeeders(currentSectorId, a) : null;
    for (const o of ordered) {
      const def = OUTPOST_BY_ID.get(o.defId) || o;
      this._advanceOutpost(o, def, dt, a, feeders);
    }
    ordered.length = 0;

    // periodic autosell (every 60s) — banks the surplus through the capped funnel.
    this._outpostSellAccum += dt;
    const sellDue = consumePeriodicClock(this._outpostSellAccum, 0, OUTPOST_AUTOSELL_INTERVAL_S);
    this._outpostSellAccum = sellDue.accumulator;
    for (let i = 0; i < sellDue.steps; i++) this._outpostAutosell(a);
    // periodic raid roll (every 600s).
    this._outpostRaidAccum += dt;
    const raidDue = consumePeriodicClock(this._outpostRaidAccum, 0, OUTPOST_RAID_INTERVAL_S);
    this._outpostRaidAccum = raidDue.accumulator;
    for (let i = 0; i < raidDue.steps; i++) this._outpostRaids(a);
  },

  _outpostRatePerMin(o, def, outRate) {
    // Hab/trade hub generates credits directly; production outposts bank goods at the local price -20%.
    return outpostGrossCrPerMin(def, (goodId) => this._orePrice(goodId),
      { outRate, level: o.level || 1, goodId: outpostStoredGoodId(o, def) });
  },

  _advanceOutpost(o, def, dt, a, feeders) {
    if (def.retiredInto) return null;
    if (o.status === 'distressed') return null;
    if (o.status === 'raided') {
      const blockedS = Math.min(Math.max(0, dt), Math.max(0, Number(o.raidCooldown) || 0));
      o.raidCooldown = Math.max(0, (Number(o.raidCooldown) || 0) - blockedS);
      if (o.raidCooldown > 0) return null;
      o.status = 'producing';
      const productiveS = Math.max(0, dt - blockedS);
      return productiveS > 1e-9 ? this._produceOutpost(o, def, productiveS, a, feeders) : null;
    }
    return this._produceOutpost(o, def, dt, a, feeders);
  },

  _produceOutpost(o, def, dt, a, feeders = this._outpostFeeders(o.sectorId, a)) {
    if (!o.inputStock) normalizeOutpostOperation(o);
    const level = o.level || 1;
    const authoredRate = (def.outRate || 0) * Math.pow(1.6, level - 1);
    const cap = (def.storageCap || 0) * Math.pow(1.7, level - 1);
    const room = Math.max(0, cap - (o.storage || 0));
    const recipeDef = def.recipe || o.recipe || null;
    const availableByGood = this._availableOutpostInputs(o, recipeDef, feeders);
    const recipe = this._resolveOutpostRecipe(o, def, recipeDef, availableByGood);
    const requestedOutput = Math.max(0, authoredRate * dt);
    const plan = planOutpostProduction({ recipe, requestedOutput, storageRoom: room, availableByGood });

    this._consumeOutpostInputs(o, plan.consumedByGood, feeders);
    o.storage = Math.min(cap, Math.max(0, (o.storage || 0) + plan.produced));
    if (plan.produced > 1e-9 && recipe && recipe.output) {
      o.storageGoodId = Object.keys(recipe.output)[0];
    }
    o.storageCap = cap;
    o.status = plan.status === 'storage_full' ? 'storage_full' : plan.status;
    const actualRate = dt > 0 ? plan.produced / dt : 0;
    o.ratePerMin = this._outpostRatePerMin(o, def, actualRate);
    o.production = {
      status: o.status,
      outputGoodId: recipe && recipe.passive ? 'credits'
        : (recipe && recipe.output ? Object.keys(recipe.output)[0] : outpostOutputGoodId(def)),
      recipeId: recipe && recipe.id ? recipe.id : null,
      requestedRate: authoredRate,
      actualRate,
      consumedByGood: plan.consumedByGood,
      missingByGood: plan.missingByGood,
      limitingGoodId: plan.limitingGoodId,
      localFeeders: feeders.length,
      inputStored: outpostInputUsed(o),
    };
    return plan;
  },

  // One retained, stable-id-ordered array of a sector's live feeder groups (no per-tick allocation).
  _outpostFeeders(sectorId, a) {
    const out = this._outpostFeederScratch || (this._outpostFeederScratch = []);
    out.length = 0;
    for (const g of a.drones || out) {
      if (g && g.sectorId === sectorId && g.status !== 'distressed' && g.status !== 'stranded'
        && !hasProgram(g)) out.push(g);
    }
    return out.sort(compareStableId);
  },

  _resolveOutpostRecipe(o, def, recipeDef, availableByGood) {
    const book = outpostRecipeBook(recipeDef);
    if (!book) return recipeDef;
    // Storage holds one good: a non-empty store pins the recipe to the banked good; an empty
    // store takes the first book recipe the feedstock can run (claim-refinery book order).
    const storedGood = outpostStoredGoodId(o, def);
    const candidates = book.filter((r) => !storedGood || Object.keys(r.output)[0] === storedGood);
    // Continuous production runs partial batches — a recipe is feedable while every input has
    // nonzero stock; the planner then limits batches by the scarcest good (book order).
    const feedable = candidates.find((r) => Object.keys(r.inputs).every(
      (id) => (Number(availableByGood[id]) || 0) > 1e-9));
    const chosen = feedable || candidates[0] || book[0];
    return chosen ? { id: chosen.id, inputs: chosen.inputs, output: chosen.output } : null;
  },

  _availableOutpostInputs(o, recipe, feeders) {
    const book = outpostRecipeBook(recipe);
    const inputIds = book ? CLAIM_REFINERY_INPUT_IDS : Object.keys((recipe && recipe.inputs) || {}).sort();
    const available = {};
    for (const goodId of inputIds) {
      let sum = 0;
      for (const g of feeders) if (feedsOutpostGood(g, goodId)) sum += Math.max(0, Number(g.buffer) || 0);
      available[goodId] = sum + Math.max(0, Number(o.inputStock?.[goodId]) || 0);
    }
    return available;
  },

  _consumeOutpostInputs(o, consumedByGood, feeders) {
    for (const goodId of Object.keys(consumedByGood || {}).sort()) {
      let remaining = Math.max(0, Number(consumedByGood[goodId]) || 0);
      const stored = Math.min(remaining, Math.max(0, Number(o.inputStock?.[goodId]) || 0));
      if (stored > 0) {
        o.inputStock[goodId] = Math.max(0, o.inputStock[goodId] - stored);
        remaining -= stored;
      }
      for (const g of feeders) {
        if (!feedsOutpostGood(g, goodId)) continue;
        if (!(remaining > 1e-9)) break;
        const take = Math.min(Math.max(0, Number(g.buffer) || 0), remaining);
        g.buffer = Math.max(0, (Number(g.buffer) || 0) - take);
        remaining -= take;
      }
    }
  },

  _outpostAutosell(a) {
    for (const o of a.outposts.slice().sort(compareStableId)) {
      if (this.state.automation !== a || !a.outposts.includes(o)) break;
      if (!o.autoSell) continue;
      if (o.status === 'distressed' || o.status === 'raided') continue;
      this._sellOutpost(o);
    }
  },

  _outpostBuyers(o) {
    return ALL_STATIONS.filter(station => station.sectorId === o.sectorId);
  },

  _selectOutpostBuyer(o, avoid = null) {
    const econ = this._economy(), good = outpostCommodity(o);
    const candidates = this._outpostBuyers(o).filter(station => station.id !== avoid);
    if (!econ || !good) return candidates[0]?.id || null;
    let best = null, bestValue = -1;
    for (const station of candidates) {
      const quote = econ.quoteAutomationIntake?.(station.id, good, Math.max(1, Math.floor(o.storage || 0)), { outpost: o });
      if (quote?.ok && quote.total > bestValue) { best = station.id; bestValue = quote.total; }
    }
    return best || candidates[0]?.id || null;
  },

  _recordOutpostIncome(o, amount) {
    o.totalSaleCredits = (o.totalSaleCredits || 0) + amount;
    this.meta().totalPassiveEarnedLifetime = (this.meta().totalPassiveEarnedLifetime || 0) + amount;
    const stats = this.state.player?.stats;
    if (stats) stats.totalPassiveEarnedLifetime = (stats.totalPassiveEarnedLifetime || 0) + amount;
  },

  _sellOutpost(o, { efficiency = 1 } = {}) {
    const a = this.state.automation;
    if (!o || !a?.outposts.includes(o)) return { ok: false, reason: 'missing' };
    if (o.status === 'distressed' || o.status === 'raided') return { ok: false, reason: o.status };
    const def = OUTPOST_BY_ID.get(o.defId) || o;
    if (def.retiredInto) { o.saleBlock = 'retired'; return { ok: false, reason: 'retired' }; }
    const have = Math.max(0, Number(o.storage) || 0);
    if (have < 1) return { ok: false, reason: 'empty' };
    this._outpostTransfers ||= new WeakSet();
    if (this._outpostTransfers.has(o)) return { ok: false, reason: 'busy' };
    this._outpostTransfers.add(o);
    try {
      if (def.recipe?.passive) {
        // The habitat produces a service credit buffer, not a commodity shipment. Keep its
        // existing cap, and retain every credit the bucket cannot currently accept.
        const econ = this._economy();
        if (!econ?.grantCredits) { o.saleBlock = 'economy_unavailable'; return { ok: false, reason: o.saleBlock }; }
        const scale = Math.max(0, Math.min(1, efficiency));
        const room = Math.max(0, Number.MAX_SAFE_INTEGER - Math.floor(this.state.player?.credits || 0));
        // OVH-12: wallet room is the only settlement bound — never the retired token bucket.
        const payable = Math.min(Math.floor(have * scale), room);
        if (payable <= 0) { o.saleBlock = room <= 0 ? 'credit_limit' : 'empty'; return { ok: false, reason: o.saleBlock }; }
        const sequence = (o.saleSequence || 0) + 1;
        const receipt = { id: `outpost-service:${o.id}:${sequence}`, sequence, kind: 'service',
          stationId: null, good: null, requestedQty: have, quantity: 0,
          gross: payable / scale, credited: payable, simTime: this.state.simTime || 0 };
        o.storage = Math.max(0, have - payable / scale);
        o.saleSequence = sequence;
        o.lastSale = receipt;
        this._recordOutpostIncome(o, payable);
        o.saleBlock = null;
        econ.grantCredits(payable, 'automation:outpost');
        if (this.state.automation === a && a.outposts.includes(o)) {
          this.bus.emit('automation:incomeCredited', { amount: payable, source: 'outpost' });
          this.bus.emit('automation:outpostsChanged', { id: o.id, action: 'sold', receipt: { ...receipt } });
        }
        return { ok: true, receipt };
      }
      const econ = this._economy();
      if (!econ?.executeOutpostIntake) { o.saleBlock = 'economy_unavailable'; return { ok: false, reason: o.saleBlock }; }
      if (!this._outpostBuyers(o).some(station => station.id === o.saleStationId))
        o.saleStationId = this._selectOutpostBuyer(o);
      if (!o.saleStationId) { o.saleBlock = 'no_buyer'; return { ok: false, reason: o.saleBlock }; }
      const result = econ.executeOutpostIntake(o.saleStationId, o, Math.floor(have), {
        sequence: (o.saleSequence || 0) + 1,
        // OVH-12: bounded by wallet room alone — market saturation and intake own the real limit.
        maxCredit: Math.max(0, Number.MAX_SAFE_INTEGER - Math.floor(this.state.player?.credits || 0)),
        payoutScale: OUTPOST_AUTOSELL_MULT * Math.max(0, Math.min(1, efficiency)),
      }, receipt => {
        // No dispatch between custody, receipt, budget and stock commitment. Reentrant credit
        // observers see all four settled; a save can never contain paid but unremoved output.
        if (this.state.automation !== a || !a.outposts.includes(o) || o.storage !== have
          || receipt.quantity > have) return false;
        o.storage = Math.max(0, have - receipt.quantity);
        if (o.storage <= 1e-9) { o.storage = 0; o.storageGoodId = null; }
        o.saleSequence = receipt.sequence;
        o.lastSale = { ...receipt };
        o.totalSoldUnits = (o.totalSoldUnits || 0) + receipt.quantity;
        o.saleBlock = o.storage >= 1 ? 'partial' : null;
        this._recordOutpostIncome(o, receipt.credited);
        return true;
      });
      if (!result.ok) o.saleBlock = result.reason;
      else if (!result.duplicate && this.state.automation === a && a.outposts.includes(o)) {
        if (o.status === 'storage_full') o.status = 'producing';
        this.bus.emit('automation:incomeCredited', { amount: result.receipt.credited, source: 'outpost' });
        this.bus.emit('automation:outpostsChanged', { id: o.id, action: 'sold', receipt: { ...result.receipt } });
      }
      return result;
    } finally { this._outpostTransfers.delete(o); }
  },

  _outpostRaids(a) {
    for (let i = 0; i < a.outposts.length; i++) {
      const o = a.outposts[i];
      if (o.status === 'distressed') continue;
      const sec = SECTOR_BY_ID.get(o.sectorId);
      const danger = sec ? dangerIndex(sec) : 0;
      if (danger <= 0) continue;
      const def = OUTPOST_BY_ID.get(o.defId) || o;
      const level = o.level || 1;
      const defense = (def.defense || 0) + 15 * (level - 1);
      const guard = this._guardCountFor('outpost', o.id, a) > 0 ? 1.8 : 1;
      const defenseMult = (defense / 20) * guard;
      const pRaid = clamp(danger * 0.4 / (defenseMult || 1), 0, OUTPOST_RAID_CAP);
      if (this._rng() < pRaid) {
        const lossVol = (o.storage || 0) * 0.7;
        o.storage = (o.storage || 0) * 0.3;
        o.status = 'raided';
        o.raidCooldown = 300;
        this.bus.emit('automation:outpostRaided', { outpostId: o.id, sectorId: o.sectorId, lossVol: Math.round(lossVol) });
        this.bus.emit('toast', { text: `Outpost raided in ${prettySector(o.sectorId)} (-${Math.round(lossVol)} goods)`, kind: 'warn', ttl: 4 });
      }
    }
  },

  // ------------------------------------------------------------------------------------------
  // UPKEEP — sum upkeep/min, drain per tick via the accumulator; distress + repossession.
  // ------------------------------------------------------------------------------------------
  _drainUpkeep(dt, a) {
    const upkeepPerMin = this.totalUpkeepPerMin(a);
    if (upkeepPerMin <= 0) {
      // idle hotness decay for traders that completed no cycle this window.
      this._decayHotness(dt, a);
      return;
    }
    a.accumulators.upkeepDebt = (a.accumulators.upkeepDebt || 0) + (upkeepPerMin / 60) * dt;
    const creditBalance = Number(this.state.player?.credits);
    const credits = Number.isFinite(creditBalance) ? Math.max(0, Math.floor(creditBalance)) : 0;
    const whole = Math.floor(a.accumulators.upkeepDebt);
    if (whole >= 1) {
      // A delivered rescue has one combined bill. Automatic upkeep must not spend the fuel
      // portion while that bill is unaffordable (or silently clear its waiting state).
      const waiting = a.drones.some((g) => g.recovery?.delivered
        && droneRecoveryCost(this.state, g).totalCr > credits);
      if (!waiting && credits >= whole) {
        a.accumulators.upkeepDebt -= whole;
        this.bus.emit('economy:chargeCredits', { amount: whole, reason: 'automation:upkeep' });
        this._undistressAll(a); // paid → assets recover
        a.meta.graceTimer = 0;
      } else {
        // Preserve an unaffordable combined rescue bill, but keep ordinary distress
        // and repossession enforcement running for unpaid upkeep on every asset.
        if (!waiting && credits > 0) {
          a.accumulators.upkeepDebt -= credits;
          this.bus.emit('economy:chargeCredits', { amount: credits, reason: 'automation:upkeep' });
        }
        this._distressAll(a);
        a.meta.graceTimer = (a.meta.graceTimer || 0) + dt;
        const grace = (a.balance && a.balance.distressGraceSec) || 120;
        if (a.meta.graceTimer >= grace) { a.meta.graceTimer = 0; this._repossessOne(a); }
      }
    }
    this._decayHotness(dt, a);
  },

  _decayHotness(dt, a) {
    const perTick = (HOTNESS_DECAY / 60) * dt;
    for (const t of a.traders) {
      if (t.status === 'idle' || !t.route) t.hotness = Math.max(0, (t.hotness || 0) - perTick);
    }
  },

  totalUpkeepPerMin(a) {
    a = a || this.state.automation;
    let sum = 0;
    for (const g of a.drones) sum += this._upkeepOf(DRONE_BY_ID, g);
    for (const t of a.traders) sum += this._upkeepOf(TRADER_BY_ID, t);
    for (const o of a.outposts) {
      const def = OUTPOST_BY_ID.get(o.defId) || o;
      sum += (def.upkeepPerMin || 0) * Math.pow(1.5, (o.level || 1) - 1);
    }
    return sum;
  },

  _upkeepOf(map, inst) {
    if (map === DRONE_BY_ID && inst && isFuelStranded(inst)) return 0;
    const def = map.get(inst.defId);
    const upkeep = (def ? def.upkeepPerMin : inst.upkeepPerMin) || 0;
    const scale = builderUpkeepScale(this.state);
    if (map === DRONE_BY_ID && inst.status !== 'distressed'
      && inst.program?.templateId === 'mine_to_depot' && inst.operation) {
      return operatingCostPerMin(upkeep, inst.operation.operatingState) * scale;
    }
    return upkeep * scale;
  },

  _distressAll(a) {
    for (const list of [a.drones, a.traders, a.outposts]) {
      for (const x of list) {
        if (x.status !== 'distressed') {
          x._prevStatus = x.status; x.status = 'distressed';
          this.bus.emit('automation:assetDistressed', { kind: kindOf(list, a), id: x.id });
          if (list === a.drones) this._beginDroneRecovery(x, 'upkeep');
        }
      }
    }
  },

  _undistressAll(a) {
    for (const list of [a.drones, a.traders, a.outposts]) {
      for (const x of list) {
        if (x.status === 'distressed') {
          x.status = x._prevStatus || 'idle'; delete x._prevStatus;
          if (list === a.drones) {
            if ((Number(x.fuel) || 0) > 0) {
              if (x.status === 'stranded') x.status = hasProgram(x) ? 'program' : 'mining';
              resumeAfterFuel(x, x.fuel, (DRONE_BY_ID.get(x.defId) || x).upkeepPerMin || 0);
              this._clearDroneRecovery(x);
            } else applyFuelShortage(x);
          }
        }
      }
    }
  },

  // Repossess one (lowest-value) distressed asset — a soft failure, never a hard wipe (spec).
  _repossessOne(a) {
    const candidates = [];
    for (const g of a.drones) candidates.push({ kind: 'drone', inst: g, val: (DRONE_BY_ID.get(g.defId) || {}).cost || 0, list: a.drones });
    for (const t of a.traders) candidates.push({ kind: 'trader', inst: t, val: (TRADER_BY_ID.get(t.defId) || {}).hireCost || 0, list: a.traders });
    // Fixed facilities remain owned during routine shortages. They can be supplied, their
    // arrears settled and production resumed; a grace timer must not erase a purchased place.
    if (!candidates.length) return;
    candidates.sort((x, y) => x.val - y.val);
    const pick = candidates[0];
    const idx = pick.list.indexOf(pick.inst);
    if (pick.kind === 'outpost') this._releaseOutpostEntity(pick.inst);
    if (pick.kind === 'drone') {
      this._clearDroneRecovery(pick.inst);
      this._releaseDroneEntities(pick.inst);
    }
    if (idx >= 0) pick.list.splice(idx, 1);
    // SF-115: a repossessed machine's loaded shipment vanishes with it — close the cycle into the
    // event payload so the ledger still reconciles what was mined, burned, paid and carried.
    let breakdown = null;
    if (pick.kind === 'drone' && pick.inst.operation) {
      recordOperationWithdrawal(pick.inst, shipmentUsed(pick.inst));
      breakdown = cycleSnapshot(pick.inst, 0);
    }
    this.bus.emit('automation:assetRepossessed', {
      kind: pick.kind, id: pick.inst.id, ...(breakdown ? { breakdown } : {}),
    });
    this.bus.emit('toast', { text: `${assetLabel(pick.kind)} repossessed — its upkeep went unpaid`, kind: 'error', ttl: 4 });
  },

  // ------------------------------------------------------------------------------------------
  // THE CAP FUNNEL — every passive credit passes through here (spec risk #1).
  // Per-minute token bucket: income up to the bucket pays full; overflow is crushed to overflowEff.
  // ------------------------------------------------------------------------------------------
  // 05_ADVENTURE.md §5 / OVH-12: the global per-minute passive token bucket is retired. Live
  // passive income settles full earned gross; storage, market saturation, fuel, upkeep and raids
  // are the real throughput limits. creditPassiveFromBudget survives as a pure math helper for
  // offline settlement callers that pass an explicit budget.
  creditPassive(grossAmount, source) {
    const gross = Math.max(0, grossAmount);
    if (gross <= 0) return 0;
    return this._creditThroughput(gross, source);
  },

  _creditThroughput(grossAmount, source) {
    const credited = Math.round(Math.max(0, grossAmount || 0));
    if (credited <= 0) return 0;
    this.bus.emit('economy:grantCredits', { amount: credited, reason: 'automation:' + (source || 'throughput') });
    this.meta().totalPassiveEarnedLifetime = (this.meta().totalPassiveEarnedLifetime || 0) + credited;
    const stats = this.state.player && this.state.player.stats;
    if (stats) stats.totalPassiveEarnedLifetime = (stats.totalPassiveEarnedLifetime || 0) + credited;
    this.bus.emit('automation:incomeCredited', { amount: credited, source: source || 'throughput' });
    return credited;
  },

  passiveCapPerMin() {
    return passiveCapPerMinForTier(this.balance(), this.playerTier());
  },

  // Matches the panel's _playerTier(): clamp(droneTierCap, 1, 5) so the enforced cap == the shown cap.
  playerTier() {
    const cap = (this.state.player && this.state.player.droneTierCap) || 1;
    return clamp(Math.round(cap) || 1, 1, 5);
  },

  // ------------------------------------------------------------------------------------------
  // UI INTENT HANDLER — ui:fleetOrder {shipId, order, targetRef, kind}. The panel multiplexes
  // every action through `order`. Purchases carry targetRef=defId and shipId=null; asset orders
  // carry shipId=instanceId (or, for assignFleet, targetRef=owned-ship index).
  // ------------------------------------------------------------------------------------------
  handleOrder(p) {
    const order = p.order;
    switch (order) {
      case 'buyDrone': return this.buyDrone(p.targetRef);
      case 'recall': return this.recallDrone(p.shipId);
      case 'refuel': return this.refuelDrone(p.shipId);
      case 'hireTrader': return this.hireTrader(p.targetRef);
      case 'commissionSeedCharter': return this.commissionSeedCharter();
      case 'assignRoute': return this.reroute(p.shipId);
      case 'dismiss': return this.dismissTrader(p.shipId);
      case 'resumeTrader': return this.resumeTrader(p.shipId);
      case 'buildOutpost': return this.buildOutpost(p.targetRef);
      case 'decommission': return this.decommissionOutpost(p.shipId);
      case 'supplyOutpost': return this.supplyOutpost(p.shipId);
      case 'collectOutpost': return this.collectOutpost(p.shipId);
      case 'recoverOutpostInputs': return this.recoverOutpostInputs(p.shipId);
      case 'sellOutpost': return this.sellOutpost(p.shipId);
      case 'toggleOutpostSales': return this.toggleOutpostSales(p.shipId);
      case 'routeOutpost': return this.routeOutpost(p.shipId);
      case 'upgradeOutpost': return this.upgradeOutpost(p.shipId);
      case 'resumeOutpost': return this.resumeOutpost(p.shipId);
      case 'assignFleet': return this.assignFleet(p.targetRef);
      case 'releaseFleet': return this.releaseFleet(p.shipId);
      case 'orderEscort': return this.setFleetOrder(p.shipId, 'escort', p.targetRef);
      case 'orderMine': return this.setFleetOrder(p.shipId, 'mine', p.targetRef);
      case 'orderRecall': return this.setFleetOrder(p.shipId, 'idle', p.targetRef);
      // Wingman command radial (Micro-Loops): "attack my target" / "defend me". targetRef carries the
      // player's current target id (attack) so wingmen.js can point the live wing at it.
      case 'orderAttack': return this.setFleetOrder(p.shipId, 'attack', p.targetRef);
      case 'orderGuard': return this.setFleetOrder(p.shipId, 'guard', p.targetRef);
      // V2 §4 / cut-list #28: assign an alphabet template to a drone group (program it). targetRef
      // is the templateId ('mine_to_depot' | 'patrol_guard' | 'scout_report'); null/'' clears it.
      case 'assignProgram': return this.assignProgram(p.shipId, p.targetRef, p.reaction);
      case 'assignReaction': return this.assignReaction(p.shipId, p.targetRef);
      default: return false;
    }
  },

  handleWingOrder(p) {
    const requestedOrder = String(p && p.order || '');
    const validOrder = Object.values(WING_ORDER).includes(requestedOrder);
    const meta = this.meta();
    meta.wingCommandSeq = Math.max(0, Number.isInteger(meta.wingCommandSeq) ? meta.wingCommandSeq : 0) + 1;
    const command = makeWingOrderCommand({
      order: validOrder ? requestedOrder : WING_ORDER.REGROUP,
      scope: p && p.scope,
      selectedWingmanId: p && p.selectedWingmanId,
      targetId: p && p.targetId,
      issuedTick: Number.isInteger(this.state.tick) ? this.state.tick : 0,
      sequence: meta.wingCommandSeq,
      seed: this.state.meta && this.state.meta.seed,
    });
    const fleet = (this.state.automation.fleet || []).slice()
      .sort((a, b) => String(a && a.id).localeCompare(String(b && b.id)));
    let recipients = fleet;
    if (command.scope === WING_ORDER_SCOPE.SELECTED) {
      recipients = fleet.filter((row) => row && row.id === command.selectedWingmanId);
    }
    const acceptedRecipientIds = [];
    const blockedRecipients = [];
    if (!validOrder) {
      blockedRecipients.push({ recipientId: null, reason: 'order_invalid' });
      recipients = [];
    } else if (command.scope === WING_ORDER_SCOPE.SELECTED && recipients.length === 0) {
      blockedRecipients.push({ recipientId: command.selectedWingmanId, reason: 'recipient_missing' });
    }

    const player = this.state.entities && this.state.entities.get(this.state.playerId);
    const target = command.targetId == null || !this.state.entities
      ? null : this.state.entities.get(command.targetId);
    const sectorId = this.state.world && this.state.world.currentSectorId || null;
    for (const fs of recipients) {
      const live = fs && fs._liveId != null && this.state.entities
        ? this.state.entities.get(fs._liveId) : null;
      let reason = null;
      if (!live || live.alive === false) reason = 'not_deployed';
      else if (command.order === WING_ORDER.ATTACK
        && (!target || target.alive === false || !isHostileForAI(this.state, player, target))) {
        reason = target && target.alive !== false ? 'target_not_hostile' : 'target_missing';
      }
      if (reason) {
        blockedRecipients.push({ recipientId: fs.id, reason });
        continue;
      }
      fs.wingOrder = makeRecipientWingOrder(command, {
        anchor: command.order === WING_ORDER.HOLD ? live.pos : null,
        sectorId,
      });
      fs.order = legacyFleetOrderFor(command.order);
      fs.targetRef = command.order === WING_ORDER.ATTACK
        ? { kind: 'ref', refId: command.targetId } : null;
      fs.redeployTimer = 0;
      fs.status = command.order;
      acceptedRecipientIds.push(fs.id);
    }

    const payload = Object.freeze({
      commandId: command.id,
      order: command.order,
      scope: command.scope,
      targetId: command.targetId,
      acceptedRecipientIds: Object.freeze(acceptedRecipientIds),
      blockedRecipients: Object.freeze(blockedRecipients.map((row) => Object.freeze(row))),
      text: acceptedRecipientIds.length
        ? `Executing ${command.order.toUpperCase()} ${acceptedRecipientIds.length}/${acceptedRecipientIds.length + blockedRecipients.length}`
        : `${command.order.toUpperCase()} blocked`,
    });
    if (acceptedRecipientIds.length) this.bus.emit('wingOrder:accepted', payload);
    if (blockedRecipients.length) this.bus.emit('wingOrder:blocked', payload);
    this.bus.emit('wingOrder:status', payload);
    const acknowledgement = acceptedRecipientIds.length === 0 ? 'UNABLE'
      : blockedRecipients.length ? 'PARTIAL' : command.order.toUpperCase();
    const voice = this.helpers && this.helpers.voice;
    if (voice && typeof voice.say === 'function') {
      voice.say({ channel: 'comms', text: acknowledgement, kind: 'wingOrder', id: command.id });
    }
    return payload;
  },

  _robotProgramTarget(robotId) {
    const sites = this.state && this.state.sites;
    if (!sites || !sites.byId || typeof robotId !== 'string') return null;
    for (const sid of sites.order || Object.keys(sites.byId)) {
      const site = sites.byId[sid];
      const robot = site && Array.isArray(site.excavationRobots)
        ? site.excavationRobots.find((r) => r && r.id === robotId) : null;
      if (robot) return { site, robot };
    }
    return null;
  },

  _assignRobotProgram({ site, robot }, instruction) {
    robot.groupId = typeof robot.groupId === 'string' && robot.groupId ? robot.groupId : `site:${site.id}`;
    if (instruction == null || instruction === '' || instruction === 'auto') {
      robot.targetAsteroidId = null;
      robot.phase = 'seeking';
      robot.stockFull = false;
      const ent = robot.entityId != null && this.state.entities ? this.state.entities.get(robot.entityId) : null;
      if (ent && ent.data) ent.data.targetAsteroidId = null;
      this.toast(`${robot.callsign || 'Robot'} set to auto-seek the nearest wild rock`, 'info');
      return true;
    }
    const targetId = Math.trunc(Number(instruction));
    const target = Number.isFinite(targetId) && this.state.entities ? this.state.entities.get(targetId) : null;
    const works = site.asteroidId != null && this.state.entities ? this.state.entities.get(site.asteroidId) : null;
    const inRange = !!(target && works && target.pos && works.pos
      && Math.hypot(target.pos.x - works.pos.x, target.pos.z - works.pos.z) <= EXCAVATION_ROBOT.rangeWu);
    if (!target || target.alive === false || target.type !== 'asteroid'
      || target.id === site.asteroidId || (target.data && target.data.siteId) || !inRange) {
      this.toast(`${robot.callsign || 'Robot'} cannot work that rock — pick a wild rock in range`, 'error');
      return false;
    }
    robot.targetAsteroidId = target.id;
    robot.phase = 'seeking';
    robot.stockFull = false;
    const ent = robot.entityId != null && this.state.entities ? this.state.entities.get(robot.entityId) : null;
    if (ent && ent.data) ent.data.targetAsteroidId = target.id;
    this.toast(`${robot.callsign || 'Robot'} assigned to a wild rock`, 'success');
    return true;
  },

  // Assign (or clear) an alphabet program on a drone group. The drone then runs the template
  // instead of the legacy mine-to-buffer loop — mining into real cargo + selling at a depot.
  assignProgram(droneId, instruction, reaction = null) {
    // Excavation robots (site Robot Factory bodies) are members of their site's mining
    // group — the same drone capacity law as belt commissions. The ONE assignment verb
    // routes them too: instruction is a wild-rock asteroid id, or null/'auto' for the
    // default nearest-rock seek. There is no second robot assignment verb.
    const robotHit = this._robotProgramTarget(droneId);
    if (robotHit) return this._assignRobotProgram(robotHit, instruction);
    const g = this.state.automation.drones.find((x) => x.id === droneId);
    if (!g) return false;
    let custom = null;
    if (instruction && typeof instruction === 'object') {
      const result = validateProgram(instruction, { state: this.state, group: g });
      if (!result.ok) {
        const { reason, stepIndex, message } = result;
        this.bus.emit('automation:programRejected', { id: g.id, reason, stepIndex, message });
        this.toast(message, 'error');
        return false;
      }
      custom = result.program;
    } else if (instruction && !TEMPLATES[instruction]) {
      const message = 'Step 1: That drone program is not available at this deck';
      this.bus.emit('automation:programRejected', { id: g.id, reason: 'invalid_program', stepIndex: 0, message });
      this.toast(message, 'error');
      return false;
    }
    // Committed receipts stay sealed. Only a quote awaiting commit is cancelled. Warm
    // flight records belong to the outgoing program — a reassigned or cleared group must
    // not respawn its drones at the old loop's poses.
    g.pendingSale = null;
    g._lastSaleBlock = null;
    g.programMotion = null;
    if (!instruction) {
      clearTemplate(g);
      this.toast('Drone program cleared — the drone returns to default mining', 'info');
      return true;
    }
    if (custom) {
      // The reaction slot is protocol-owned, not authored: an assigned token or an
      // explicit 'none' survives a loop edit, and an absent slot stays absent so the
      // FLT-01 default flee still applies once the machine protocol is unlocked.
      const priorReaction = g.program?.reaction;
      g.program = custom;
      if (priorReaction != null) g.program.reaction = priorReaction;
      else delete g.program.reaction;
      g.programState = { pc: 0, waitT: 0, cargoWasFull: false, interrupt: null,
        reactionLatched: false, stepMoved: 0, cycles: 0, blockedReason: null };
    } else assignTemplate(g, instruction, reaction);
    const definition = resolveProgram(g);
    this.bus.emit('automation:programAssigned', {
      kind: 'drone', id: g.id, defId: g.defId, templateId: custom ? null : instruction,
      programKind: custom ? 'custom' : 'template', name: definition.name,
      reaction: g.program?.reaction?.id || null, sectorId: g.sectorId || null,
    });
    this.toast('Drone program: ' + definition.name, 'success');
    return true;
  },

  // Assign a reaction token to an active drone program (FLT-01).
  assignReaction(droneId, reactionToken) {
    const g = this.state.automation.drones.find((x) => x.id === droneId);
    if (!g || !g.program) return false;
    const ok = assignReaction(g, reactionToken, this.state);
    if (!ok) return false;
    this.bus.emit('automation:reactionAssigned', {
      kind: 'drone', id: g.id, reaction: g.program.reaction ? g.program.reaction.id : null,
    });
    return true;
  },

  // Clear a drone group's reaction slot.
  clearReaction(droneId) {
    const g = this.state.automation.drones.find((x) => x.id === droneId);
    if (!g || !g.program) return;
    clearReaction(g);
    this.bus.emit('automation:reactionCleared', {
      kind: 'drone', id: g.id,
    });
  },

  // ---- DRONES ----
  buyDrone(defId) {
    const def = DRONE_BY_ID.get(defId);
    if (!def) return false;
    if (def.tier > this.playerTier()) { this.toast('Drone tier locked', 'error'); return false; }
    const bay = droneBayCapacityForState(this.state);
    if (bay.compatibleSlotCount <= 0) {
      this.toast(bay.droneControlResearched
        ? 'Switch to a hull with an L utility slot for Drone Bay L'
        : 'Research Drone Control, then switch to an L-utility hull', 'error');
      return false;
    }
    if (!bay.droneControlResearched) {
      this.toast('Research Drone Control before fitting Drone Bay L', 'error');
      return false;
    }
    if (bay.capacity <= 0) {
      this.toast('Fit a Drone Bay L on the active ship first', 'error');
      return false;
    }
    if (bay.used >= bay.capacity) {
      this.toast(`Drone Bay at capacity (${bay.used}/${bay.capacity})`, 'error');
      return false;
    }
    if (!this._charge(def.cost, 'buy:' + defId)) return false;
    const ppos = this._playerPos();
    const g = {
      id: this._allocId(), defId, count: 1, tier: def.tier,
      sectorId: (this.state.world && this.state.world.currentSectorId) || 'sector_helios_prime',
      fieldId: this._currentFieldId(), oreType: this._currentOreId(),
      originPos: ppos ? { x: ppos.x, z: ppos.z } : { x: 0, z: 0 }, // deploy-range anchor for the field seek
      buffer: 0, bufferCap: def.bufferCap, fuel: def.fuelMax, fuelMax: def.fuelMax,
      durability: def.durabilityMax, durabilityMax: def.durabilityMax,
      autoReturn: false, status: 'mining', ratePerMin: 0, entityIds: [],
    };
    this.state.automation.drones.push(g);
    this._spawnDroneEntities(g, def); // materialize the real flying drones near the nearest field
    this.bus.emit('asset:deployed', { kind: 'drone', id: g.id, defId: g.defId, sectorId: g.sectorId });
    this.toast(`Drone deployed (${prettySector(g.sectorId)})`, 'success');
    return true;
  },

  recallDrone(id) {
    const a = this.state.automation;
    const idx = a.drones.findIndex((g) => g.id === id);
    if (idx < 0) return false;
    const g = a.drones[idx];
    const value = this._droneBufferValue(g);
    // The toast names what the cap funnel actually paid, not the gross ore hold.
    const paid = value > 0 ? this.creditPassive(value, 'drone') : 0;
    // Recalled stock was banked at the recall price, not a depot receipt — the cycle ledger
    // books it as withdrawn so the final tally still reconciles mined vs sold vs held.
    if (g.operation) recordOperationWithdrawal(g, shipmentUsed(g));
    if (g.shipment) g.shipment.items = {};
    g.pendingSale = null;
    // refuel cost on recall (attention cost): (fuelMax - fuel)*0.5 cr
    const def = DRONE_BY_ID.get(g.defId) || g;
    const refuel = Math.round(((def.fuelMax || 0) - (g.fuel || 0)) * 0.5);
    if (refuel > 0) this._charge(refuel, 'drone:refuel');
    this._clearDroneRecovery(g);
    this._releaseDroneEntities(g); // despawn the flying drones
    a.drones.splice(idx, 1);
    this.toast(`Drone recalled (+${paid} cr ore, -${refuel} cr fuel)`, 'success');
    return true;
  },

  refuelDrone(id, options = {}) {
    const g = this.state.automation.drones.find((x) => x.id === id);
    if (!g) return false;
    const def = DRONE_BY_ID.get(g.defId) || g;
    const max = def.fuelMax || g.fuelMax || 0;
    const need = Math.max(0, max - (Number(g.fuel) || 0));
    if (need <= 0) {
      if (!options.recovery && g.status !== 'distressed') this._clearDroneRecovery(g);
      return true;
    }
    const cost = Math.round(need * 0.5);
    if (cost > 0 && !this._charge(cost, 'drone:refuel')) return false;
    const distressed = g.status === 'distressed';
    resumeAfterFuel(g, max, def.upkeepPerMin || 0);
    g._fuelStrandNotified = false;
    if (hasProgram(g)) {
      if (!distressed) g.status = 'program';
      this._syncProgrammedOperation(g, def, (this.state.world && this.state.world.currentSectorId) || g.sectorId);
    } else {
      g.status = (g.buffer || 0) >= (g.bufferCap || def.bufferCap || 0) - 1e-6 ? 'idle' : 'mining';
      g.ratePerMin = this._droneRatePerMin(g, def);
    }
    if (distressed) g.status = 'distressed';
    if (!options.recovery && !distressed) this._clearDroneRecovery(g);
    if (!options.recovery) this.toast(distressed
      ? `Drone refueled (-${cost} cr). Unpaid upkeep still halts work.`
      : `Drone refueled (-${cost} cr). Work resumes.`, 'success');
    return true;
  },

  // ---- TRADERS ----
  // The tech gate is enforced at the transaction owner, not only in the panel: an intent on
  // ui:fleetOrder must not bypass the research the shop UI shows. Same rule claims.buildModule
  // applies for claim construction and ships applies at the fit boundary.
  _researchedTech(nodeId) {
    const researched = this.state.player && this.state.player.researchedNodes;
    return Array.isArray(researched) && researched.includes(nodeId);
  },

  hireTrader(defId) {
    const def = TRADER_BY_ID.get(defId);
    if (!def) return false;
    if (!this._researchedTech('tech_autonomous_fleets')) {
      this.toast('Research required: ' + techDisplayName('tech_autonomous_fleets'), 'error');
      return false;
    }
    if (!this._charge(def.hireCost, 'hire:' + defId)) return false;
    const t = this._createTrader(def);
    this.bus.emit('asset:deployed', { kind: 'trader', id: t.id, defId: t.defId });
    this.toast(`Trader hired — route ${routeLabel(t.route)}`, 'success');
    return true;
  },

  // Book 6's one-use crewed charter: a Hauler bought at the Belt Outpost berth, earned by
  // finishing Book 5 — admission reads live in seedCharter.js; this owner charges credits,
  // deploys the real trader, and records the spent admission in automation.meta.
  commissionSeedCharter() {
    const offer = seedCharterOffer(this.state);
    if (this._seedCharterPending || !offer || !offer.atDesk || !offer.affordable
      || resolveDockRange(this.state, {}).stationId !== SEED_CHARTER_STATION) {
      this.toast('The first crewed charter is available once, at the Belt Outpost berth after Book 5.', 'error');
      return false;
    }
    const def = TRADER_BY_ID.get(SEED_CHARTER_DEF);
    this._seedCharterPending = true;
    try {
      if (!this._charge(def.hireCost, 'seed_charter:' + def.id)) return false;
      const t = this._createTrader(def);
      // Spend admission before synchronous mission/story callbacks can observe deployment.
      this.meta().seedCharter = { version: 1, assetId: t.id, defId: t.defId,
        stationId: SEED_CHARTER_STATION, issuedAt: this.state.simTime || 0, costCr: def.hireCost };
      this.bus.emit('asset:deployed', { kind: 'trader', id: t.id, defId: t.defId });
      this.toast('Crewed charter commissioned. The first remittance waits for a paid run.', 'success');
      return true;
    } finally { this._seedCharterPending = false; }
  },

  _createTrader(def) {
    const defId = def.id;
    const good = this._currentOreId();
    const t = {
      id: this._allocId(), defId, tier: def.tier,
      route: this._pickRoute(null, def), good,
      cycleProgress: 0, cycleTime: def.cycleTime, cargoVol: def.cargoVol,
      lastCycleProfit: 0, upkeepPerMin: def.upkeepPerMin, hotness: 0,
      status: 'enroute', ratePerMin: 0,
    };
    if (t.route) t.route.good = good;
    this.state.automation.traders.push(t);
    return t;
  },

  // Re-roll the trade route (the panel "Route" button — no station picker, so we auto-pick a fresh
  // profitable pair and reset hotness, which is the in-fiction "re-route" management action).
  reroute(id) {
    const t = this.state.automation.traders.find((x) => x.id === id);
    if (!t) return false;
    t.route = this._pickRoute(t.route, TRADER_BY_ID.get(t.defId) || t);
    if (t.route) t.route.good = this._currentOreId();
    t.hotness = 0;
    t.cycleProgress = 0;
    t.ratePerMin = 0;
    // Route selection does not settle the upkeep debt. Only Resume/the upkeep owner
    // releases distress, and every new route begins a fresh physical travel clock.
    if (t.status === 'distressed') t._prevStatus = t.route?.from ? 'enroute' : 'idle';
    else t.status = t.route?.from ? 'enroute' : 'idle';
    this.toast(`Trader re-routed — ${routeLabel(t.route)}`, 'info');
    return true;
  },

  dismissTrader(id) {
    const a = this.state.automation;
    const idx = a.traders.findIndex((x) => x.id === id);
    if (idx < 0) return false;
    a.traders.splice(idx, 1);
    this.toast('Trader dismissed', 'info');
    return true;
  },

  // Resume a distressed (upkeep-stalled) trader NOW by settling upkeep arrears immediately.
  // The passive upkeep tick recovers distressed assets on its own, but only when the debt
  // accumulator crosses a whole credit — a stalled card offers this so the player is never
  // stuck watching a frozen trader while holding credits. Fails closed when credits are short.
  resumeTrader(id) {
    const a = this.state.automation;
    const t = a.traders.find((x) => x.id === id);
    if (!t || t.status !== 'distressed') return false;
    const arrears = Math.floor((a.accumulators && a.accumulators.upkeepDebt) || 0);
    if (arrears >= 1 && !this._charge(arrears, 'upkeep')) return false;
    if (a.accumulators) a.accumulators.upkeepDebt = Math.max(0, (a.accumulators.upkeepDebt || 0) - arrears);
    if (a.meta) a.meta.graceTimer = 0;
    t.status = t._prevStatus || (t.route && t.route.from ? 'enroute' : 'idle');
    delete t._prevStatus;
    this.bus.emit('automation:assetResumed', { kind: 'trader', id: t.id });
    this.toast(arrears >= 1 ? `Trader resumed — upkeep settled (-${arrears} cr)` : 'Trader resumed', 'success');
    return true;
  },

  // Pick a 2-station A->B route: A produces our good cheaply, B consumes it dearly. Falls back to
  // any two distinct stations. Deterministic-ish (price-driven), avoids re-picking the same pair.
  _pickRoute(avoid, def = TRADERS[0]) {
    const econ = this._economy(), good = this._currentOreId();
    // The settlement buys a whole shipment and pays route fuel. Rank that same quote, not
    // independent headline prices: the widest spread can be a loss across several sectors.
    const ports = ALL_STATIONS.map(st => {
      if (econ && econ.getMarket) econ.getMarket(st.id);
      const buyKnown = Number(econ?.priceOf?.(st.id, good, 'buy')) > 0;
      const sellKnown = Number(econ?.priceOf?.(st.id, good, 'sell')) > 0;
      // Settlement has an old nominal fallback. It must not invent a newly selectable port
      // that has no live market for this good. Keep the original selector's availability gate.
      return { id: st.id, buy: buyKnown ? this._stationPrice(st.id, good, 'buy', def.cargoVol) : 0,
        sell: sellKnown ? this._stationPrice(st.id, good, 'sell', def.cargoVol) : 0 };
    });
    let best = null, other = null;
    for (const from of ports) for (const to of ports) {
      if (from.id === to.id || !(from.buy > 0) || !(to.sell > 0)) continue;
      const route = { from: from.id, to: to.id, good };
      const fuelCost = this._routeFuelCost({ route });
      const profit = traderProfitPerCycle(def, from.buy, to.sell, { hotness: 0, routeFuelCost: fuelCost });
      const row = { route, profit, fuelCost };
      // Catalog iteration breaks equal-quote ties deterministically. When all quotes are zero,
      // prefer the shorter fuel bill rather than manufacturing a positive estimate.
      const better = old => !old || profit > old.profit || profit === old.profit && fuelCost < old.fuelCost;
      if (better(best)) best = row;
      if ((!avoid || avoid.from !== from.id || avoid.to !== to.id) && better(other)) other = row;
    }
    // A reroute can seek another paying lane; do not throw away the only positive route merely
    // to change its names. Prices can still move during the normal 180–320 second cycle.
    if (avoid && other?.profit > 0) return other.route;
    if (best) return best.route;
    const from = ALL_STATIONS[0]?.id;
    return { from, to: ALL_STATIONS.find(st => st.id !== from)?.id || from, good };
  },

  // ---- OUTPOSTS ----
  buildOutpost(defId) {
    const def = OUTPOST_BY_ID.get(defId);
    if (!def) return false;
    if (def.retiredInto) {
      this.toast('Refinery outposts are now Industrial Refinery claims. Claim a body and commission its refinery.', 'info');
      return false;
    }
    if (!this._researchedTech('tech_outpost_charter')) {
      this.toast('Research required: ' + techDisplayName('tech_outpost_charter'), 'error');
      return false;
    }
    if (this._outpostBuildInFlight) return false;
    const a = this.state.automation;
    const id = this._allocId();
    const o = {
      id, defId, level: 1,
      sectorId: (this.state.world && this.state.world.currentSectorId) || 'sector_helios_prime',
      pos: this._outpostDeploymentPos(defId, id), recipeId: defId,
      storage: 0, storageCap: def.storageCap, defense: def.defense,
      upkeepPerMin: def.upkeepPerMin, autoSell: true, raidCooldown: 0,
      status: 'producing', ratePerMin: 0,
    };
    normalizeOutpostOperation(o);
    this._outpostBuildInFlight = true;
    let paid = false;
    try {
      paid = this._chargeOutpost(def.buildCost, 'build:' + defId, () => {
        if (this.state.automation !== a) return false;
        a.outposts.push(o);
        return true;
      });
    } finally { this._outpostBuildInFlight = false; }
    if (!paid || this.state.automation !== a || !a.outposts.includes(o)) return false;
    o.saleStationId = this._selectOutpostBuyer(o);
    this._syncOutpostPresence(this.state.automation);
    // Enrich payload with stable defId so story/campaign sidecar can tag specialization.
    // automation remains sole outpost deployer — no second ownership system.
    this.bus.emit('asset:deployed', { kind: 'outpost', id: o.id, defId: def.id || defId });
    this.bus.emit('automation:outpostsChanged', { id: o.id, action: 'built' });
    this.toast(`Outpost established in ${prettySector(o.sectorId)}`, 'success');
    return true;
  },

  decommissionOutpost(id) {
    const a = this.state.automation;
    const idx = a.outposts.findIndex((o) => o.id === id);
    if (idx < 0) return false;
    if (this._outpostTransfers?.has(a.outposts[idx])) return false;
    if ((a.outposts[idx].storage || 0) >= 1 || outpostInputUsed(a.outposts[idx]) >= 1) {
      this.toast('Collect output and stored inputs first.', 'warn');
      return false;
    }
    this._releaseOutpostEntity(a.outposts[idx]);
    a.outposts.splice(idx, 1);
    this.bus.emit('automation:outpostsChanged', { id, action: 'decommissioned' });
    this.toast('Outpost decommissioned', 'info');
    return true;
  },

  _outpostTransfer(id, transfer) {
    const o = this.state.automation?.outposts.find(row => row.id === id);
    if (!o) return false;
    if (!outpostTransferAccess(this.state, o)) {
      this.toast('Move within 450 m of your outpost.', 'info');
      return false;
    }
    this._outpostTransfers ||= new WeakSet();
    if (this._outpostTransfers.has(o)) return false;
    this._outpostTransfers.add(o);
    try {
      if (!o.inputStock) normalizeOutpostOperation(o);
      return transfer(o);
    } finally { this._outpostTransfers.delete(o); }
  },

  supplyOutpost(id) {
    return this._outpostTransfer(id, o => {
      const a = this.state.automation, def = OUTPOST_BY_ID.get(o.defId) || o;
      const ids = outpostInputIds(o, def), cap = outpostInputCapacity(o, def);
      const ratios = def.recipe?.inputs || Object.fromEntries(ids.map(good => [good, 1]));
      const ratioTotal = ids.reduce((sum, good) => sum + Math.max(0, Number(ratios[good]) || 0), 0);
      let moved = 0;
      for (const good of ids) {
        if (this.state.automation !== a || !a.outposts.includes(o)) break;
        // Reserve a recipe-shaped share for every input; a hold of iron cannot occupy the
        // hydrogen/silicate bins and permanently prevent the first fuel cell from being made.
        const binCap = Math.floor(cap * (Number(ratios[good]) || 1) / Math.max(1, ratioTotal));
        const qty = Math.min(Math.floor(sellableCargoQuantity(this.state, good)),
          Math.max(0, Math.floor(binCap - (o.inputStock[good] || 0))),
          Math.max(0, Math.floor(cap - outpostInputUsed(o))));
        if (!(qty > 0)) continue;
        o.inputStock[good] = (o.inputStock[good] || 0) + qty;
        const removed = removeCargo(this.state, good, qty);
        o.inputStock[good] -= qty - removed;
        moved += removed;
      }
      if (moved > 0) {
        this.bus.emit('automation:outpostsChanged', { id: o.id, action: 'supplied', quantity: moved });
        this.toast(`Supplied ${moved} units.`, 'success');
      } else this.toast('No recipe input is free to move.', 'info');
      return moved > 0;
    });
  },

  _collectOutpostGood(o, good, available, consume) {
    const def = COMMODITY_BY_ID.get(good), cargo = this.state.player?.cargo;
    if (!def || !cargo) return 0;
    const qty = Math.max(0, Math.min(Math.floor(available), slotFitFor(this.state, good)));
    if (qty <= 0) return 0;
    consume(qty);
    const accepted = addCargo(this.state, good, qty);
    if (accepted !== qty) consume(accepted - qty);
    return accepted;
  },

  collectOutpost(id) {
    return this._outpostTransfer(id, o => {
      const good = outpostCommodity(o);
      if (!good) {
        this.toast((OUTPOST_BY_ID.get(o.defId) || o).recipe?.passive
          ? 'Habitat output is credits. Settle it instead.'
          : 'Unrecognized output. It stays here.', 'info');
        return false;
      }
      const moved = this._collectOutpostGood(o, good, o.storage, qty => { o.storage -= qty; });
      if (moved > 0) {
        if (o.storage <= 1e-9) { o.storage = 0; o.storageGoodId = null; }
        if (o.status === 'storage_full') o.status = 'producing';
        this.bus.emit('automation:outpostsChanged', { id: o.id, action: 'collected', quantity: moved });
        this.toast(`Collected ${moved} ${COMMODITY_BY_ID.get(good)?.name || 'units'}.`, 'success');
      } else this.toast(o.storage >= 1 ? 'Hold is full.' : 'No output unit is ready.', 'info');
      return moved > 0;
    });
  },

  recoverOutpostInputs(id) {
    return this._outpostTransfer(id, o => {
      const a = this.state.automation;
      let moved = 0;
      for (const good of outpostInputIds(o)) {
        if (this.state.automation !== a || !a.outposts.includes(o)) break;
        moved += this._collectOutpostGood(o, good, o.inputStock[good] || 0,
          qty => { o.inputStock[good] = (o.inputStock[good] || 0) - qty; });
      }
      if (moved > 0) this.bus.emit('automation:outpostsChanged', { id: o.id, action: 'inputsRecovered', quantity: moved });
      this.toast(moved > 0 ? `Recovered ${moved} units.`
        : 'No input unit fits the hold.', moved > 0 ? 'success' : 'info');
      return moved > 0;
    });
  },

  sellOutpost(id) {
    const o = this.state.automation?.outposts.find(row => row.id === id);
    if (!o) return false;
    const result = this._sellOutpost(o);
    this.toast(result.ok ? `Sold output for ${result.receipt.credited} cr.`
      : result.reason === 'empty' ? 'No output is ready to settle.'
        : o.status === 'distressed' ? 'Pay arrears to resume it first.'
          : o.status === 'raided' ? 'Still recovering from a raid.' : outpostSaleExplanation(o),
    result.ok ? 'success' : 'info');
    return result.ok;
  },

  toggleOutpostSales(id) {
    const o = this.state.automation?.outposts.find(row => row.id === id);
    if (!o) return false;
    o.autoSell = !o.autoSell;
    this.bus.emit('automation:outpostsChanged', { id, action: 'salesChanged' });
    return true;
  },

  routeOutpost(id) {
    const o = this.state.automation?.outposts.find(row => row.id === id);
    if (!o || !outpostCommodity(o)) return false;
    const next = this._selectOutpostBuyer(o, o.saleStationId);
    if (!next) { this.toast('No other buyer here.', 'info'); return false; }
    o.saleStationId = next;
    o.saleBlock = null;
    this.bus.emit('automation:outpostsChanged', { id, action: 'buyerChanged' });
    this.toast(`Now selling to ${ALL_STATIONS.find(station => station.id === next)?.name || 'local market'}.`, 'info');
    return true;
  },

  upgradeOutpost(id) {
    const a = this.state.automation, o = a?.outposts.find(row => row.id === id);
    if (!o || o.status === 'distressed' || o.status === 'raided') return false;
    const def = OUTPOST_BY_ID.get(o.defId) || o, cost = outpostUpgradeCost(o, def);
    if (cost == null || def.retiredInto) return false;
    this._outpostTransfers ||= new WeakSet();
    if (this._outpostTransfers.has(o)) return false;
    this._outpostTransfers.add(o);
    try {
      if (!this._chargeOutpost(cost, 'upgrade:' + o.id, () => {
        if (this.state.automation !== a || !a.outposts.includes(o)) return false;
        o.level = outpostLevel(o) + 1;
        o.storageCap = def.storageCap * Math.pow(1.7, o.level - 1);
        o.defense = (def.defense || 0) + 15 * (o.level - 1);
        o.upkeepPerMin = (def.upkeepPerMin || 0) * Math.pow(1.5, o.level - 1);
        return true;
      })) return false;
      if (this.state.automation !== a || !a.outposts.includes(o)) return false;
      this._syncOutpostPresence(a);
      this.bus.emit('automation:outpostsChanged', { id, action: 'upgraded', level: o.level });
      this.toast(`Expanded to level ${o.level}.`, 'success');
      return true;
    } finally { this._outpostTransfers.delete(o); }
  },

  resumeOutpost(id) {
    const a = this.state.automation, o = a?.outposts.find(row => row.id === id);
    if (!o || o.status !== 'distressed') return false;
    this._outpostTransfers ||= new WeakSet();
    if (this._outpostTransfers.has(o)) return false;
    this._outpostTransfers.add(o);
    try {
      const arrears = Math.floor(a.accumulators?.upkeepDebt || 0);
      if (!this._chargeOutpost(arrears, 'upkeep', () => {
        if (this.state.automation !== a || !a.outposts.includes(o)) return false;
        if (a.accumulators) a.accumulators.upkeepDebt = Math.max(0, (a.accumulators.upkeepDebt || 0) - arrears);
        if (a.meta) a.meta.graceTimer = 0;
        o.status = o._prevStatus || 'producing';
        delete o._prevStatus;
        return true;
      })) return false;
      if (this.state.automation !== a || !a.outposts.includes(o)) return false;
      this.bus.emit('automation:outpostsChanged', { id, action: 'resumed' });
      this.toast(arrears ? `Resumed; paid ${arrears} cr arrears.` : 'Facility resumed.', 'success');
      return true;
    } finally { this._outpostTransfers.delete(o); }
  },

  // ---- FLEET ----
  assignFleet(ownedShipIndex) {
    const a = this.state.automation;
    const reject = (reason) => {
      this.bus.emit('automation:fleetChanged', { action: 'assignmentRejected', reason });
      return false;
    };
    const cap = this.fleetCap();
    if (a.fleet.length >= cap) return reject('capacity');
    const i = Number(ownedShipIndex);
    const ships = this._registry?.get('ships');
    if (!ships || typeof ships.claimFleetHull !== 'function') return reject('unavailable');
    const id = this._allocId();
    const claim = ships.claimFleetHull(i, id);
    if (!claim.ok) return reject(claim.reason);
    const ship = claim.ship;
    const hullPct = ships.fleetHullFraction(ship);
    const fs = {
      id, shipDefId: ship.defId, defId: ship.defId,
      name: ship.name || ship.customName || null, order: 'escort', targetRef: null,
      wingOrder: normalizeLiveWingOrder({ kind: WING_ORDER.SCREEN }),
      redeployTimer: 0, hp: hullPct, hullPct, status: 'escort',
    };
    a.fleet.push(fs);
    this.bus.emit('automation:fleetChanged', { id, action: 'assigned', name: fs.name,
      ...(ship.vesselId ? { vesselId: ship.vesselId } : {}) });
    return true;
  },

  releaseFleet(id) {
    const fleet = this.state.automation.fleet;
    const index = fleet.findIndex((row) => row && row.id === id);
    const fs = fleet[index];
    const ships = this._registry?.get('ships');
    const candidate = fs?._liveId != null ? this.state.entities?.get(fs._liveId) : null;
    const entity = candidate?.data?.isWingman && candidate.data.wingmanOf === id ? candidate : null;
    if (entity && entity.id === this.state.playerId) {
      this.bus.emit('automation:fleetChanged', { id, action: 'releaseRejected', reason: 'player_body' });
      return false;
    }
    const owned = fs && ships?.fleetOwnedHull?.(id);
    if (owned?.vesselId && !this._registry?.get('shipjack')?.returnFleetVessel?.(fs, entity)) {
      this.bus.emit('automation:fleetChanged', { id, action: 'releaseRejected', reason: 'tracked_not_berthed' });
      return false;
    }
    if (!fs || !ships?.releaseFleetHull?.(id, entity, fs)) {
      this.bus.emit('automation:fleetChanged', { id, action: 'releaseRejected' });
      return false;
    }
    // Use the wingmen owner's existing brace cleanup and normal lifetime sweep.
    this._registry?.get('wingmen')?._clearBrace?.(fs, entity);
    if (entity) entity.alive = false;
    fs._liveId = null;
    fleet.splice(index, 1);
    this.bus.emit('automation:fleetChanged', { id, action: 'released', name: fs.name,
      ...(owned?.vesselId ? { vesselId: owned.vesselId } : {}) });
    return true;
  },

  setFleetOrder(id, order, targetRef) {
    const fs = this.state.automation.fleet.find((x) => x.id === id);
    if (!fs) return false;
    fs.order = order;
    fs.targetRef = order !== 'mine' && order !== 'idle' && targetRef != null
      ? { kind: 'ref', refId: targetRef } : null;
    fs.redeployTimer = 2; // brief redeploy delay (spec)
    fs.status = order;
    if (order === 'attack' || order === 'guard' || order === 'escort' || order === 'idle') {
      fs.wingOrder = normalizeLiveWingOrder({
        kind: order,
        targetId: order === 'attack' && targetRef != null ? targetRef : null,
      }, this.state.world && this.state.world.currentSectorId, order);
    }
    this.bus.emit('automation:fleetChanged', { id: fs.id, action: 'order' });
    return true;
  },

  fleetCap() {
    const a = this.state.automation;
    const byTier = (a.balance && a.balance.fleetCapByTier) || AUTO_BALANCE.fleetCapByTier || [2, 3, 4, 6, 8];
    const cap = byTier[this.playerTier() - 1] || byTier[0];
    a.fleetCap = cap;
    return cap;
  },

  // Count guard-order fleet ships protecting a given asset (cuts loss/raid probability).
  // The UI/system exposes fleet orders as 'escort' with a targetRef; treat that as guarding.
  _guardCountFor(kind, assetId, a) {
    a = a || this.state.automation;
    let n = 0;
    for (const fs of a.fleet) {
      if ((fs.order === 'guard' || fs.order === 'escort') && fs.targetRef && fs.targetRef.refId == assetId) n++;
    }
    return n;
  },

  // ------------------------------------------------------------------------------------------
  // COMBAT DAMAGE TO ASSETS — drone durability / outpost/fleet hp; may trigger LOST.
  // ------------------------------------------------------------------------------------------
  onHitAsset(p) {
    const a = this.state.automation;
    const dmg = p.damage || 0;
    if (p.assetKind === 'drone') {
      const idx = a.drones.findIndex((g) => g.id === p.assetId);
      if (idx < 0) return;
      const g = a.drones[idx];
      g.durability = Math.max(0, (g.durability || 0) - dmg);
      if (g.durability <= 0) { this._clearDroneRecovery(g); this._releaseDroneEntities(g); this._loseAsset('drone', g, this._droneBufferValue(g), g.sectorId); a.drones.splice(idx, 1); }
    } else if (p.assetKind === 'fleet') {
      const fs = a.fleet.find((x) => x.id === p.assetId);
      if (!fs) return;
      fs.hp = Math.max(0, (fs.hp || 1) - dmg / 100);
      fs.hullPct = fs.hp;
      if (fs.hp <= 0) {
        // The fleet job can be lost without silently healing the player's owned hull.
        // Keep its fittings and hold on the owned record, at zero hull integrity.
        const live = fs._liveId != null ? this.state.entities?.get(fs._liveId) : null;
        const armor = live?.data?.wingmanOf === fs.id ? live : fs.parkedBody;
        const destroyed = { hull: 0, armorHp: armor?.armorHp, armorMax: armor?.armorMax };
        const returned = this._registry?.get('ships')?.releaseFleetHull?.(fs.id, destroyed, fs);
        const i = a.fleet.indexOf(fs);
        if (i >= 0) a.fleet.splice(i, 1);
        this._loseAsset('fleet', fs, 0, p.sectorId || (this.state.world && this.state.world.currentSectorId));
        if (returned) this.bus.emit('automation:fleetChanged', { id: fs.id, action: 'released', reason: 'destroyed' });
      }
    }
  },

  _loseAsset(kind, inst, value, sectorId) {
    const shipDefId = kind === 'fleet'
      ? (inst.shipDefId || inst.defId || null)
      : (kind === 'trader' ? (TRADER_SHIP_DEF[inst.defId] || null) : null);
    // A destroyed operation never reaches a depot: close its open cycle into the loss log so the
    // wreck's ledger still reconciles what it mined, burned, paid and was carrying.
    let breakdown = null;
    if (kind === 'drone' && inst.operation) {
      recordOperationWithdrawal(inst, shipmentUsed(inst));
      breakdown = cycleSnapshot(inst, 0);
    }
    this.meta().lostAssetsLog.push({
      kind, id: inst.id, value: value || 0, sectorId: sectorId || null,
      t: this.state.simTime || 0, ...(breakdown ? { breakdown } : {}),
    });
    this.bus.emit('automation:assetLost', {
      kind,
      id: inst.id,
      value: value || 0,
      sectorId: sectorId || null,
      shipDefId,
    });
    this.bus.emit('toast', { text: `${assetLabel(kind)} lost${sectorId ? ` in ${prettySector(sectorId)}` : ''}`, kind: 'error', ttl: 4 });
  },

  // ------------------------------------------------------------------------------------------
  // OFFLINE / AWAY CATCH-UP (spec): one coarse pass over elapsed time, capped + offlineEff-scaled.
  // Deterministic cap accounting, idempotent re-entry, grant/charge intents only, owner-safe
  // pressure (no economy:applyTradePressure — markets stay economy-owned).
  // G2: offline catch-up is deterministic. Elapsed sources (first match):
  //   1. opts.offlineElapsedSec — injected seconds
  //   2. opts.nowMs + lastTickTime — test-harness window injection
  //   3. otherwise zero elapsed (sim-time stamp equality → no idle grant)
  // Production never reads a wall clock here; there is no host opt-in.
  // ------------------------------------------------------------------------------------------
  runOfflineCatchup(opts = {}) {
    const a = this.state.automation;
    if (!a) return null;
    this.meta(); // ensure meta bag
    const bal = a.balance || AUTO_BALANCE;
    const resolvedNow = resolveAutomationOfflineNow(this.state, a, opts);
    const now = resolvedNow.nowMs;
    const windowStart = (a.meta && a.meta.lastTickTime) || 0;

    // Bootstrap: no baseline yet — stamp now, no credits (fail closed).
    if (!windowStart) {
      a.meta.lastTickTime = now;
      const receipt = buildOfflineReceipt({
        windowStartMs: 0, nowMs: now, failClosed: 'no_baseline', skipped: true, skipReason: 'no_baseline',
      });
      a.meta.lastOfflineReceipt = receipt;
      this.bus.emit('automation:offlineSummary', receipt);
      return receipt;
    }

    // Idempotent re-load / double save:loaded: same window start already settled → no second grant.
    if (a.meta.lastOfflineWindowStart === windowStart) {
      const prior = a.meta.lastOfflineReceipt || buildOfflineReceipt({
        windowStartMs: windowStart, nowMs: now, skipped: true, skipReason: 'idempotent',
      });
      const receipt = buildOfflineReceipt({
        ...prior,
        windowStartMs: windowStart,
        nowMs: now,
        skipped: true,
        skipReason: 'idempotent',
        credited: 0,
        upkeepCharged: 0,
        upkeepUnpaid: 0,
        tradePressureEvents: 0,
        ownerSafePressure: true,
        grantIntentsOnly: true,
      });
      a.meta.lastOfflineReceipt = receipt;
      a.meta.lastTickTime = now;
      this.bus.emit('automation:offlineSummary', receipt);
      return receipt;
    }

    const capSec = bal.offlineCapSec != null ? bal.offlineCapSec : 14400;
    const resolved = resolveOfflineElapsed(windowStart, now, capSec);

    // Fail closed on negative/non-finite wall time; stamp clock so we don't spin.
    if (resolved.failClosed) {
      a.meta.lastTickTime = now;
      a.meta.lastOfflineWindowStart = windowStart;
      const receipt = buildOfflineReceipt({
        windowStartMs: windowStart,
        nowMs: now,
        elapsedSec: 0,
        rawElapsedSec: resolved.rawSec,
        failClosed: resolved.failClosed,
        skipped: true,
        skipReason: resolved.failClosed,
        tradePressureEvents: 0,
        ownerSafePressure: true,
        grantIntentsOnly: true,
      });
      a.meta.lastOfflineReceipt = receipt;
      this.bus.emit('automation:offlineSummary', receipt);
      return receipt;
    }

    const elapsed = resolved.elapsedSec;
    // Sub-second absence is a no-op (still mark window so double-fire is idempotent).
    if (elapsed < 1) {
      a.meta.lastTickTime = now;
      a.meta.lastOfflineWindowStart = windowStart;
      const receipt = buildOfflineReceipt({
        windowStartMs: windowStart,
        nowMs: now,
        elapsedSec: elapsed,
        rawElapsedSec: resolved.rawSec,
        elapsedCapped: resolved.capped,
        skipped: true,
        skipReason: 'elapsed_lt_1',
        offlineEff: clampOfflineEff(bal.offlineEff != null ? bal.offlineEff : 0.6),
        tradePressureEvents: 0,
        ownerSafePressure: true,
        grantIntentsOnly: true,
      });
      a.meta.lastOfflineReceipt = receipt;
      this.bus.emit('automation:offlineSummary', receipt);
      return receipt;
    }

    // Claim this window before side effects so a re-entrant call cannot double-grant.
    a.meta.lastOfflineWindowStart = windowStart;
    a.meta.lastTickTime = now;

    const offlineEff = clampOfflineEff(bal.offlineEff != null ? bal.offlineEff : 0.6);
    // OVH-12 note: the LIVE per-minute throughput ceiling is retired; offline catch-up keeps its
    // own window-sized anti-abuse budget (cap/min × minutes away), computed locally — it is not
    // the retired live token bucket and never refills or persists.
    const passiveCapPerMin = this.passiveCapPerMin();
    const offlineWindowBudget = offlineCapBudgetForElapsed(passiveCapPerMin, elapsed);

    let droneCr = 0, traderCr = 0, outpostCr = 0, cycles = 0, lost = 0;

    // Accrue upkeep from the roster that existed during the offline window, before coarse
    // settlement can retire exhausted or lost assets. Legacy drone groups pay through their
    // fuel-bounded operating lifetime; retained/programmed/distressed drones, traders, and
    // outposts pay for the whole capped window. Trader loss is intentionally settled after the
    // window, so an aggregate survival roll cannot also become an upkeep-evasion roll.
    let offlineUpkeep = 0;
    for (const g of a.drones) {
      const def = DRONE_BY_ID.get(g.defId) || g;
      const isLegacyWorker = g.status !== 'distressed'
        && !(hasProgram(g));
      const fuelRate = Math.max(0, Number(def.fuelRate) || 0);
      const ownedSec = isLegacyWorker && fuelRate > 0
        ? Math.min(elapsed, Math.max(0, Number(g.fuel) || 0) / fuelRate)
        : elapsed;
      const share = this._upkeepOf(DRONE_BY_ID, g) * (ownedSec / 60);
      offlineUpkeep += share;
      // SF-115: the offline window charges real upkeep — book it so the cycle that closes on the
      // next depot visit doesn't report a run that never paid to exist.
      if (share > 0 && g.operation && hasProgram(g)) {
        recordCycleInput(g, { upkeepCr: share });
      }
    }
    for (const t of a.traders) {
      offlineUpkeep += this._upkeepOf(TRADER_BY_ID, t) * (elapsed / 60);
    }
    for (const o of a.outposts) {
      const def = OUTPOST_BY_ID.get(o.defId) || o;
      const perMin = (def.upkeepPerMin || 0) * Math.pow(1.5, (o.level || 1) - 1);
      offlineUpkeep += perMin * (elapsed / 60);
    }

    // Settle the abstract drone -> facility -> sale network in bounded minute slices. This is not
    // per-entity simulation: it is the same coarse node ledger used while a sector is absent. The
    // cadence matters because auto-sell frees facility storage each minute; a single four-hour
    // storage clamp would silently erase valid throughput.
    for (const g of a.drones) {
      if (g && isFuelStranded(g) && g.status !== 'distressed') {
        this._strandForFuel(g, DRONE_BY_ID.get(g.defId) || g, { toast: false });
      }
    }
    const legacyDrones = a.drones.filter((g) => (
      g
      && g.status !== 'distressed'
      && g.status !== 'stranded'
      && !isFuelStranded(g)
      && !(hasProgram(g))
    ));
    const orderedOutposts = [...a.outposts].sort(compareStableId);
    const parkOfflineDrone = ({ g, def }) => {
      this._strandForFuel(g, def, { toast: false });
      const coarseIndex = legacyDrones.indexOf(g);
      if (coarseIndex >= 0) legacyDrones.splice(coarseIndex, 1);
    };
    let networkRemainingS = elapsed;
    while (networkRemainingS > 1e-9) {
      const stepS = Math.min(OFFSCREEN_NETWORK_INTERVAL_S, networkRemainingS);

      // Keep the whole streamed supply available until local outposts consume it. The physical
      // drone buffer cap applies only to the residual after the production network settles.
      const exhaustedBeforeWork = [];
      const exhaustedAfterWork = [];
      for (const g of legacyDrones) {
        const def = DRONE_BY_ID.get(g.defId) || g;
        const fuelRate = Math.max(0, Number(def.fuelRate) || 0);
        const activeSec = fuelRate > 0
          ? Math.min(stepS, Math.max(0, Number(g.fuel) || 0) / fuelRate)
          : stepS;
        const mined = Math.max(0, Number(def.mineRate) || 0)
          * Math.max(1, Number(g.count) || 1) * activeSec;
        g.buffer = Math.max(0, Number(g.buffer) || 0) + mined;
        g.fuel = Math.max(0, (Number(g.fuel) || 0) - fuelRate * activeSec);
        if (g.fuel <= 0) {
          (activeSec > 1e-9 ? exhaustedAfterWork : exhaustedBeforeWork).push({ g, def });
        }
      }

      // A group with no active time waits with its hold; facilities do not siphon a stranded machine.
      for (const exhausted of exhaustedBeforeWork) parkOfflineDrone(exhausted);

      // Same-sector recipe consumers compete in stable ledger-id order.
      for (const o of orderedOutposts) {
        if (o.status === 'distressed') continue;
        const def = OUTPOST_BY_ID.get(o.defId) || o;
        this._advanceOutpost(o, def, stepS, a);
      }

      // Facilities take the final streamed ore, then the machine waits in place.
      for (const exhausted of exhaustedAfterWork) parkOfflineDrone(exhausted);

      // Mirror the live minute-cadence auto-sell without emitting market pressure off-screen.
      for (const o of orderedOutposts) {
        if (this.state.automation !== a) return null;
        if (!a.outposts.includes(o)) continue;
        if (!o.autoSell || o.status === 'distressed' || o.status === 'raided') continue;
        const result = this._sellOutpost(o, { efficiency: offlineEff });
        if (result.ok && !result.duplicate) outpostCr += result.receipt.credited;
      }

      networkRemainingS -= stepS;
    }
    if (this.state.automation !== a) return null;

    // Realize only raw feedstock left after local production has consumed its inputs.
    for (const g of legacyDrones) {
      const def = DRONE_BY_ID.get(g.defId) || g;
      const residual = Math.min(
        Math.max(0, Number(g.bufferCap || def.bufferCap) || 0),
        Math.max(0, Number(g.buffer) || 0),
      );
      const value = residual * this._orePrice(g.oreType || DRONE_ORE_ID);
      g.buffer = 0;
      droneCr += value;
    }

    // traders: complete floor(elapsed/cycleTime) cycles with one aggregated survival roll.
    // Owner-safe pressure: do NOT emit economy:applyTradePressure offline (economy sole market writer).
    for (let i = a.traders.length - 1; i >= 0; i--) {
      const t = a.traders[i];
      const def = TRADER_BY_ID.get(t.defId) || t;
      if (!t.route || t.status === 'distressed') continue;
      const n = Math.floor(elapsed / (def.cycleTime || 180));
      if (n <= 0) continue;
      const pLoss = this._traderLossProb(t, def, a);
      const survival = Math.pow(1 - pLoss, n);
      if (this._rng() >= survival) { // aggregated loss
        a.traders.splice(i, 1);
        this._loseAsset('trader', t, def.hireCost || 0, this._routeSectorId(t));
        lost++;
        continue;
      }
      const per = this._computeTraderProfit(t, def);
      traderCr += Math.max(0, per) * n;
      cycles += n;
      // hotness rises for completed offline cycles (management cost preserved)
      t.hotness = clamp((t.hotness || 0) + HOTNESS_GAIN * Math.min(n, 8), 0, 1);
    }

    // Facility receipts above already settled real output against real market intake. Only
    // the remaining legacy workers enter the aggregate funnel; never pay those receipts twice.
    // Unaccepted facility output is inventory, not discarded overflow or promised earnings.
    const grossCr = droneCr + traderCr + (offlineEff > 0 ? outpostCr / offlineEff : 0);
    const walletRoom = Math.max(0, Number.MAX_SAFE_INTEGER - Math.floor(this.state.player?.credits || 0));
    const settlement = settleOfflinePassive({ grossCr: droneCr + traderCr, offlineEff,
      capBudget: Math.min(offlineWindowBudget, walletRoom) });
    // creditPassive uses the residual bucket; pass pre-scaled grossOffline so offlineEff is not applied twice.
    // We emit grantCredits ourselves here (via creditPassive) with the already-capped credited amount.
    let credited = outpostCr;
    if (settlement.credited > 0) {
      // Bypass second offlineEff: feed credited amount as a hard grant through the funnel with infinite
      // remaining? No — settlement already applied the window cap. Emit grant intent only via bus.
      this.bus.emit('economy:grantCredits', { amount: settlement.credited, reason: 'automation:offline' });
      this.meta().totalPassiveEarnedLifetime = (this.meta().totalPassiveEarnedLifetime || 0) + settlement.credited;
      const stats = this.state.player && this.state.player.stats;
      if (stats) stats.totalPassiveEarnedLifetime = (stats.totalPassiveEarnedLifetime || 0) + settlement.credited;
      this.bus.emit('automation:incomeCredited', { amount: settlement.credited, source: 'offline' });
      credited += settlement.credited;
    }
    if (this.state.automation !== a) return null;

    // deduct upkeep for the elapsed window, clamped to available credits; distress unpaid remainder.
    // Read credits for affordability only — never write player.credits (economy is sole writer).
    const upkeep = Math.round(offlineUpkeep);
    const playerCredits = (this.state.player && this.state.player.credits) || 0;
    const charge = Math.min(upkeep, Math.max(0, playerCredits));
    const unpaid = upkeep - charge;
    if (charge > 0) this.bus.emit('economy:chargeCredits', { amount: charge, reason: 'automation:upkeep:offline' });
    let distressed = false;
    if (unpaid > 0) {
      a.accumulators.upkeepDebt = (a.accumulators.upkeepDebt || 0) + unpaid;
      this._distressAll(a);
      distressed = true;
      this.bus.emit('toast', { text: `Offline upkeep short ${unpaid} cr. Assets distressed.`, kind: 'warn', ttl: 4 });
    }

    const receipt = buildOfflineReceipt({
      windowStartMs: windowStart,
      nowMs: now,
      elapsedSec: elapsed,
      rawElapsedSec: resolved.rawSec,
      elapsedCapped: resolved.capped,
      failClosed: null,
      skipped: false,
      offlineEff: settlement.offlineEff,
      passiveCapPerMin,
      capBudgetCr: Math.min(offlineWindowBudget, walletRoom),
      grossCr,
      grossOfflineCr: settlement.grossOfflineCr + outpostCr,
      credited,
      overflowDropped: settlement.overflowDropped,
      droneCr: droneCr * settlement.offlineEff,
      traderCr: traderCr * settlement.offlineEff,
      outpostCr,
      cycles,
      lost,
      upkeep,
      upkeepCharged: charge,
      upkeepUnpaid: unpaid,
      distressed,
      tradePressureEvents: 0,
      ownerSafePressure: true,
      grantIntentsOnly: true,
    });
    a.meta.lastOfflineReceipt = receipt;
    this.bus.emit('automation:offlineSummary', receipt);

    const hrs = (elapsed / 3600).toFixed(1);
    if (credited > 0 || cycles > 0 || lost > 0 || distressed) {
      this.bus.emit('toast', {
        text: `While away (${hrs}h): earned +${credited} cr over ${cycles} production runs${lost ? `, ${counted(lost, 'asset', 'assets')} lost` : ''}`,
        kind: 'info',
        ttl: 6,
      });
    }
    return receipt;
  },

  // ------------------------------------------------------------------------------------------
  // OFFSCREEN SECTOR-SIM RISK PASS (ADR-0002 / V2 §33): sectorSim calls this once per day-tick with
  // an effective-danger resolver so trader/outpost losses in non-current sectors roll against the
  // drifted danger, not the static catalog. It owns state.automation (sole writer) and reuses the
  // existing _traderLossProb / _outpostRaid / _loseAsset machinery — no parallel loss path.
  //
  // days        = in-game days to advance
  // dangerFor   = (sectorId) => effective dangerIndex 0..1, provided by sectorSim
  // Returns the number of assets lost this pass (for telemetry).
  // ------------------------------------------------------------------------------------------
  offscreenRiskPass(days, dangerFor) {
    const a = this.state.automation;
    if (!a) return 0;
    // Install the resolver so _routeDanger (and _outpostRaids via the same hook) read drifted danger.
    const prevResolver = this._dangerResolver;
    this._dangerResolver = typeof dangerFor === 'function' ? dangerFor : null;
    let lost = 0;
    try {
      // Only assets whose route/sector is NOT the player's current sector are at offscreen risk —
      // assets in the current sector are already tick-simulated (view boundary = simulation boundary).
      const currentId = (this.state.world && this.state.world.currentSectorId) || null;

      // Traders: one aggregated survival roll over `days` worth of cycles (mirrors runOfflineCatchup).
      for (let i = a.traders.length - 1; i >= 0; i--) {
        const t = a.traders[i];
        const def = TRADER_BY_ID.get(t.defId) || t;
        if (!t.route) continue;
        const routeSector = this._routeSectorId(t);
        if (routeSector === currentId) continue;       // in-view: handled by the live tick
        const cycleTime = (def && def.cycleTime) || 180;
        const daySeconds = 600;
        const n = Math.max(1, Math.floor((days * daySeconds) / cycleTime));
        const pLoss = this._traderLossProb(t, def, a);
        const survival = Math.pow(1 - pLoss, n);
        if (this._rng() >= survival) {
          a.traders.splice(i, 1);
          this._loseAsset('trader', t, def.hireCost || 0, routeSector);
          lost++;
        }
      }

      // Outposts: a danger-driven raid roll scaled by `days` (mirrors _outpostRaids probability
      // shape but aggregated). A raided outpost loses a fraction of stored output, not the asset.
      for (const o of a.outposts) {
        if (o.sectorId === currentId) continue;        // in-view
        if (o.status === 'distressed' || o.status === 'raided') continue;
        const danger = dangerFor ? (dangerFor(o.sectorId) || 0) : 0;
        if (danger <= 0) continue;
        const def = OUTPOST_BY_ID.get(o.defId) || o;
        const level = o.level || 1;
        const defense = (def.defense || 0) + 15 * (level - 1);
        const guard = this._guardCountFor('outpost', o.id, a) > 0 ? 1.8 : 1;
        const defenseMult = (defense / 20) * guard;
        const pRaidPerDay = clamp(danger * 0.4 / (defenseMult || 1), 0, 0.5);
        const pRaid = 1 - Math.pow(1 - pRaidPerDay, days);
        if (this._rng() < pRaid) {
          // Lose ~25% of stored volume — raid, not destruction (outpost survives, status flags it).
          const lossVol = Math.floor((o.storage || 0) * 0.25);
          if (lossVol > 0) {
            o.storage = Math.max(0, (o.storage || 0) - lossVol);
            o.status = 'raided';
            o.raidCooldown = 600;                      // matches _outpostRaids cooldown
            this.bus.emit('automation:outpostRaided', { outpostId: o.id, sectorId: o.sectorId, lossVol });
          }
        }
      }
    } finally {
      this._dangerResolver = prevResolver;             // always restore (live tick keeps static danger)
    }
    return lost;
  },

  // ------------------------------------------------------------------------------------------
  // helpers / glue
  // ------------------------------------------------------------------------------------------
  balance() { return (this.state.automation && this.state.automation.balance) || AUTO_BALANCE; },
  meta() {
    const a = this.state.automation;
    if (!a.meta) {
      a.meta = {
        lastTickTime: 0, totalPassiveEarnedLifetime: 0, lostAssetsLog: [], rngSeed: 0,
        lastOfflineWindowStart: 0, lastOfflineReceipt: null,
      };
    }
    if (!a.meta.lostAssetsLog) a.meta.lostAssetsLog = [];
    if (a.meta.lastOfflineWindowStart == null) a.meta.lastOfflineWindowStart = 0;
    if (a.meta.lastOfflineReceipt === undefined) a.meta.lastOfflineReceipt = null;
    return a.meta;
  },

  _economy() { return (this._registry && this._registry.get) ? this._registry.get('economy') : null; },

  // Best-effort live price for a commodity at a station (buy=A cost, sell=B proceeds); falls back to
  // the closed-form quote, then to the nominal ore value, so a trader never silently earns 0.
  _stationPrice(stationId, commodityId, side, qty) {
    const econ = this._economy();
    if (econ) {
      if (econ.quote) {
        const q = econ.quote(stationId, commodityId, side, Math.max(1, Math.floor(qty || 1)));
        if (q && q.ok && q.unitAvg > 0) return q.unitAvg;
      }
      if (econ.priceOf) { const p = econ.priceOf(stationId, commodityId, side); if (p) return p; }
    }
    return DRONE_ORE_FALLBACK_VALUE;
  },

  // Nominal per-unit value for an ore/good (best market price at the home station, else basePrice).
  _orePrice(commodityId) {
    const econ = this._economy();
    if (econ && econ.priceOf) {
      const home = this._homeStation();
      if (home) { const p = econ.priceOf(home, commodityId, 'sell'); if (p) return p; }
    }
    return DRONE_ORE_FALLBACK_VALUE;
  },

  _homeStation() {
    const sid = (this.state.world && this.state.world.currentSectorId) || 'sector_helios_prime';
    const sec = SECTOR_BY_ID.get(sid);
    const st = sec && sec.stations && sec.stations[0];
    return st ? st.id : (ALL_STATIONS[0] && ALL_STATIONS[0].id) || null;
  },

  _currentFieldId() {
    const af = this.state.world && this.state.world.activeSector;
    const f = af && af.fields && af.fields[0];
    return f ? f.id : null;
  },

  _currentOreId() {
    const fields = this.state.world && this.state.world.activeSector && this.state.world.activeSector.fields;
    if (fields && fields.length) {
      const f = fields[0];
      const def = ASTEROID_BY_ID.get(f.type);
      if (def && def.oreTable) {
        const authoredGoods = Object.entries(def.oreTable)
          .filter(([, weight]) => Number(weight) > 0)
          .sort((left, right) => (Number(right[1]) - Number(left[1]))
            || compareStableId(left[0], right[0]));
        if (authoredGoods.length) {
          // A deployed group is the only local feed source facilities can currently consume. When
          // this field can yield an input required by a same-sector outpost, connect that authored
          // supply chain first. Otherwise retain the established metal-ore preference where one
          // exists, then fall back to the field's dominant authored commodity. This stays
          // deterministic without inventing resources absent from the field.
          const sectorId = (this.state.world && this.state.world.currentSectorId) || null;
          const requiredInputs = new Set();
          const localOutposts = ((this.state.automation && this.state.automation.outposts) || [])
            .filter((o) => o && o.sectorId === sectorId)
            .slice()
            .sort(compareStableId);
          for (const o of localOutposts) {
            const outpostDef = OUTPOST_BY_ID.get(o.defId) || o;
            const recipe = outpostDef.recipe || o.recipe;
            const inputIds = outpostRecipeBook(recipe)
              ? CLAIM_REFINERY_INPUT_IDS
              : Object.keys((recipe && recipe.inputs) || {}).sort();
            for (const goodId of inputIds) {
              requiredInputs.add(goodId);
            }
          }
          const requiredGood = authoredGoods.find(([goodId]) => requiredInputs.has(goodId));
          const legacyOre = authoredGoods.find(([goodId]) => goodId.includes('_ore_'));
          return (requiredGood || legacyOre || authoredGoods[0])[0];
        }
      }
    }
    const seed = (this.state.meta && this.state.meta.seed) || 1;
    const sid = (this.state.world && this.state.world.currentSectorId) || '';
    return COMMON_ORES[hash32(seed, sid) % COMMON_ORES.length];
  },

  // charge with an affordability guard (chargeCredits clamps silently at 0 and won't report failure).
  _charge(amount, reason) {
    amount = Math.round(amount || 0);
    if (amount <= 0) return true;
    if ((Number(this.state.player?.credits) || 0) < amount) { this.toast('Insufficient credits', 'error'); return false; }
    this.bus.emit('economy:chargeCredits', { amount, reason: 'automation:' + reason });
    return true;
  },

  _chargeOutpost(amount, reason, commit) {
    amount = Math.round(amount || 0);
    const credits = Number(this.state.player?.credits) || 0;
    if (!Number.isSafeInteger(amount) || amount < 0 || credits < amount) {
      this.toast('Not enough credits.', 'info');
      return false;
    }
    const request = { amount, reason: 'automation:' + reason, requireFull: true,
      expectedCredits: credits, commit, result: false };
    this.bus.emit('economy:chargeCredits', request);
    if (request.result !== true) this.toast('Payment refused. Facility unchanged.', 'info');
    return request.result === true;
  },

  toast(text, kind) { this.bus.emit('toast', { text, kind: kind || 'info', ttl: 3 }); },

  _allocId() { return 'au_' + (this._nextId++); },

  // ---- seeded RNG (§0.5) — loss/raid rolls; deterministic + reproducible across save/offline ----
  _initRng(reset = false) {
    const state = this.state;
    const seed = (state.meta && state.meta.seed) || 1;
    if (!state.automation.meta) state.automation.meta = {};
    if (reset || !Number.isFinite(state.automation.meta.rngSeed) || (state.automation.meta.rngSeed >>> 0) === 0) {
      state.automation.meta.rngSeed = hash32(seed, 'automation');
    }
    const fn = () => this._rng();
    Object.defineProperty(fn, 'seed', { get: () => (this.state.automation && this.state.automation.meta && this.state.automation.meta.rngSeed) || 0 });
    state.automation.rng = fn;
    this.rng = fn;
  },

  _rng() {
    if (!this.state.automation) this.state.automation = makeDefaultAutomation();
    if (!this.state.automation.meta) this.state.automation.meta = {};
    return drawSeeded(this.state.automation.meta, 'rngSeed', hash32(this.state.meta && this.state.meta.seed, 'automation'));
  },

  // Heal a deserialized / partial automation tree to the full schema (§3.9).
  _normalizeAutomation(a) {
    a.drones = normalizeAutomationRecordList(a.drones, 'drone');
    // entityIds are runtime-only; a fresh load/normalize starts with none so they re-spawn in-sector.
    for (const g of a.drones) {
      g.entityIds = [];
      if (g.program?.kind === 'custom') {
        // Reaction tokens are owned by FLT-01, separately from loop authoring validation.
        const reaction = g.program.reaction;
        const result = g.program.blocked ? { ok: false, message: g.program.blocked }
          : validateProgram({ ...g.program, reaction: 'none' }, { group: g, validateTargets: false });
        if (result.ok) {
          g.program = result.program;
          // validateProgram drops/absorbs reaction ('none' is the only authorable value); a saved
          // absent or null reaction must survive as absent so FLT-01's default flee still applies.
          if (reaction == null) delete g.program.reaction; else g.program.reaction = reaction;
        } else {
          g.program = { kind: 'custom', version: 1, name: 'Blocked saved loop', steps: [], blocked: result.message,
            ...(reaction != null ? { reaction } : {}) };
        }
      }
      if (hasProgram(g)) {
        const ps = g.programState || {};
        const count = resolveProgram(g)?.steps?.length || 1;
        g.programState = { pc: Number.isInteger(ps.pc) && ps.pc >= 0 && ps.pc < count ? ps.pc : 0,
          waitT: finiteProgramNumber(ps.waitT), stepMoved: Math.floor(finiteProgramNumber(ps.stepMoved)),
          cycles: Math.floor(finiteProgramNumber(ps.cycles)), cargoWasFull: !!ps.cargoWasFull,
          interrupt: ps.interrupt ? JSON.parse(JSON.stringify(ps.interrupt)) : null,
          reactionLatched: !!ps.reactionLatched, blockedReason: g.program.blocked || (typeof ps.blockedReason === 'string' ? ps.blockedReason : null) };
      }
      g.programMotion = normalizeProgramMotion(g.programMotion, g.count);
      g.recovery = normalizeDroneRecovery(g.recovery);
      delete g._recoveryBeaconId;
      migrateDroneOperation(g);
    }
    a.traders = normalizeAutomationRecordList(a.traders, 'trader');
    a.outposts = normalizeAutomationRecordList(a.outposts, 'outpost');
    for (const o of a.outposts) { delete o.entityId; delete o.moduleEntityIds; normalizeOutpostOperation(o); }
    a.fleet = normalizeAutomationRecordList(a.fleet, 'fleet');
    const sectorId = this.state && this.state.world && this.state.world.currentSectorId || null;
    for (const fs of a.fleet) {
      const mining = fs.order === 'mine';
      fs.wingOrder = normalizePersistedWingOrder(fs.wingOrder, sectorId, fs.order);
      fs.order = mining ? 'mine' : legacyFleetOrderFor(fs.wingOrder.kind);
      if (mining) fs.status = 'mine';
      fs.targetRef = fs.wingOrder.kind === WING_ORDER.ATTACK && fs.wingOrder.targetId != null
        ? { kind: 'ref', refId: fs.wingOrder.targetId } : null;
    }
    if (a.fleetCap == null) a.fleetCap = 0;
    a.balance = Object.assign({}, AUTO_BALANCE, a.balance || {});
    a.accumulators = { ...(a.accumulators || { creditBuffer: 0, upkeepDebt: 0 }) };
    if (a.accumulators.upkeepDebt == null) a.accumulators.upkeepDebt = 0;
    if (a.accumulators.creditBuffer == null) a.accumulators.creditBuffer = 0;
    if (a.accumulators.offscreenNetworkS == null) a.accumulators.offscreenNetworkS = 0;
    else {
      const normalized = normalizePeriodicAccumulator(
        a.accumulators.offscreenNetworkS, OFFSCREEN_NETWORK_INTERVAL_S);
      if (normalized !== a.accumulators.offscreenNetworkS) {
        console.warn('[automation] save field accumulators.offscreenNetworkS was not a usable pending clock; repaired',
          a.accumulators.offscreenNetworkS);
        a.accumulators.offscreenNetworkS = normalized;
      }
    }
    a.meta = a.meta || {};
    if (a.meta.lastTickTime == null) a.meta.lastTickTime = 0;
    if (a.meta.totalPassiveEarnedLifetime == null) a.meta.totalPassiveEarnedLifetime = 0;
    if (!a.meta.lostAssetsLog) a.meta.lostAssetsLog = [];
    if (a.meta.rngSeed == null) a.meta.rngSeed = 0;
    if (a.meta.lastOfflineWindowStart == null) a.meta.lastOfflineWindowStart = 0;
    if (a.meta.lastOfflineReceipt === undefined) a.meta.lastOfflineReceipt = null;
    if (!Number.isInteger(a.meta.wingCommandSeq) || a.meta.wingCommandSeq < 0) a.meta.wingCommandSeq = 0;
    // A missing charter field (old save) stays absent; an unreadable one stays spent so a
    // damaged admission can never mint a second crewed charter on Continue.
    if (a.meta.seedCharter != null) {
      a.meta.seedCharter = normalizeSeedCharter(a.meta.seedCharter) || { spent: true };
    }
  },

  // ------------------------------------------------------------------------------------------
  // newGame / save-load (§4.5 — save key 'automation', order 9)
  // ------------------------------------------------------------------------------------------
  newGame() {
    for (const g of this.state.automation?.drones || []) {
      this._clearDroneRecovery(g);
      this._releaseDroneEntities(g);
    }
    if (this.state.automation && Array.isArray(this.state.automation.outposts)) {
      const bucket = this._presenceBucket();
      for (const o of this.state.automation.outposts) this._releaseOutpostEntity(o, true, bucket);
    }
    this.state.automation = makeDefaultAutomation();
    this._normalizeAutomation(this.state.automation);
    this._initRng(true);
    // G2: sim-time baseline only.
    this.state.automation.meta.lastTickTime = simTimeMs(this.state);
    this._nextId = 1;
    this._capBudget = 0;
    this._outpostRaidAccum = 0;
    this._outpostSellAccum = 0;
  },

  serialize() {
    const a = this.state.automation;
    // G2: stamp lastTickTime from sim-time (never Date.now).
    a.meta.lastTickTime = simTimeMs(this.state);
    // entityIds are live runtime ids (don't survive save/load or sector unload) → strip them; the
    // flying drones re-spawn from the group on the next in-sector tick.
    const drones = a.drones.map((g) => {
      this._rememberDroneRecoveryPosition(g);
      const { entityIds, _recoveryBeaconId, ...rest } = g;
      const saved = JSON.parse(JSON.stringify(rest));
      if (g.program?.kind === 'custom') {
        const live = (entityIds || []).map((id) => this.state.entities.get(id)).filter((e) => isGroupDrone(e, g));
        saved.programMotion = live.length ? normalizeProgramMotion(live, g.count) : normalizeProgramMotion(g.programMotion, g.count);
      }
      return { ...saved, recovery: normalizeDroneRecovery(g.recovery) };
    });
    const outposts = a.outposts.map((o) => {
      const { entityId, moduleEntityIds, ...rest } = o;
      return JSON.parse(JSON.stringify(rest));
    });
    // Fleet entries carry a transient _liveId (the live wingman entity id, set by systems/wingmen.js
    // on spawn). It doesn't survive save/load (entity ids are per-session) → strip it like drone
    // entityIds so a reloaded save doesn't reference a dead/stale entity.
    const sectorId = this.state.world && this.state.world.currentSectorId || null;
    const fleet = a.fleet.map((fs) => {
      const { _liveId, _mineRockId, ...rest } = fs;
      const wingOrder = normalizePersistedWingOrder(fs.wingOrder, sectorId, fs.order);
      const entity = _liveId != null ? this.state.entities?.get(_liveId) : null;
      const ships = this._registry?.get('ships');
      const parkedBody = ships?.fleetOwnedHull?.(fs.id) && entity?.data?.wingmanOf === fs.id
        ? ships.fleetHullCondition(entity) : fs.parkedBody;
      return { ...rest, ...(parkedBody ? { parkedBody } : {}), order: fs.order === 'mine' ? 'mine' : legacyFleetOrderFor(wingOrder.kind), targetRef: null, wingOrder };
    });
    return {
      drones, traders: a.traders, outposts, fleet,
      fleetCap: a.fleetCap, balance: a.balance, accumulators: a.accumulators,
      meta: {
        lastTickTime: a.meta.lastTickTime,
        totalPassiveEarnedLifetime: a.meta.totalPassiveEarnedLifetime,
        lostAssetsLog: a.meta.lostAssetsLog,
        rngSeed: a.meta.rngSeed,
        // Offline idempotency + last receipt (plain JSON — re-load must not double-grant).
        lastOfflineWindowStart: a.meta.lastOfflineWindowStart || 0,
        lastOfflineReceipt: a.meta.lastOfflineReceipt || null,
        wingCommandSeq: a.meta.wingCommandSeq || 0,
        // Invalid restored admission stays spent rather than minting a second charter.
        seedCharter: normalizeSeedCharter(a.meta.seedCharter) || (a.meta.seedCharter != null ? { spent: true } : null),
      },
      nextId: this._nextId,
    };
  },

  deserialize(data) {
    if (!data) return;
    for (const g of this.state.automation?.drones || []) {
      this._clearDroneRecovery(g);
      this._releaseDroneEntities(g);
    }
    if (this.state.automation && Array.isArray(this.state.automation.outposts)) {
      const bucket = this._presenceBucket();
      for (const o of this.state.automation.outposts) this._releaseOutpostEntity(o, true, bucket);
    }
    const a = this.state.automation = Object.assign(makeDefaultAutomation(), data);
    this._normalizeAutomation(a);
    this._nextId = data.nextId || (a.drones.length + a.traders.length + a.outposts.length + a.fleet.length + 1);
    this._initRng(); // rebuild the rng fn from the restored rngSeed → deterministic continuation
    this._capBudget = 0;
    this._outpostRaidAccum = 0;
    this._outpostSellAccum = 0;
    // runOfflineCatchup() runs on the subsequent save:loaded event.
  },
};

// ---- module-scope helpers -----------------------------------------------------------------------
function ensureAutomationRuntime(host) {
  if (!host._asteroidScratch) host._asteroidScratch = [];
  if (!host._programCtx) host._programCtx = makeProgramContext(host);
  if (!host._diag) {
    host._diag = {
      asteroidSpatialQueries: 0,
      asteroidCandidates: 0,
      alphabetSpatialQueries: 0,
      alphabetCandidates: 0,
    };
  }
  if (host._diag.alphabetSpatialQueries == null) host._diag.alphabetSpatialQueries = 0;
  if (host._diag.alphabetCandidates == null) host._diag.alphabetCandidates = 0;
}

function resetAutomationDiagnostics(diag) {
  if (!diag) return;
  diag.asteroidSpatialQueries = 0;
  diag.asteroidCandidates = 0;
  diag.alphabetSpatialQueries = 0;
  diag.alphabetCandidates = 0;
}

// Resolve one deterministic lateral steering waypoint when a live static body blocks the current
// beacon line. This follows the same projection, lookahead, clearance, and side choice as Flight
// V3's autopilot guidance, but returns a moving point for the canonical drone intent instead of
// mutating an autopilot context. Recomputing from the physical pose keeps the route save-safe and
// avoids a second movement writer or a teleport around the station.
function isGroupDrone(entity, group) {
  return !!entity && entity.alive !== false && entity.type === 'drone'
    && entity.data?.groupId === group.id;
}

// FB-054 — docked-drone repair rate: the strongest hullRepairOOC tempo authored on a fitted
// module that declares repairDockedDrones. The flag alone carries no pace; the carrier's own
// repair number does, so nothing is re-authored here.
function dockedDroneRepairRate(state) {
  let rate = 0;
  for (const def of fittedModuleDefs(state)) {
    if (!def || !def.mods || def.mods.repairDockedDrones !== true) continue;
    const authored = Number.isFinite(def.mods.hullRepairOOC) ? def.mods.hullRepairOOC : 0;
    if (authored > rate) rate = authored;
  }
  return rate;
}

const DRONE_DETOUR_BUCKETS = Object.freeze(['stations', 'asteroids', 'wrecks', 'ships']);
const droneDetourScratch = [];

function visitDroneDetourObstacles(state, fn) {
  const index = state && state.entityIndex;
  if (entityIndexReady(state)) {
    for (let b = 0; b < DRONE_DETOUR_BUCKETS.length; b++) {
      const list = index[DRONE_DETOUR_BUCKETS[b]];
      if (!list) continue;
      for (let i = 0; i < list.length; i++) fn(list[i]);
    }
    return;
  }
  const list = state.entityList || [];
  for (let i = 0; i < list.length; i++) fn(list[i]);
}

function resolveDroneDetour(state, drone, target, targetEntity, arrivalRadius) {
  if (!state || !drone || !drone.pos || !target) return null;
  const dx = Number(target.x) - Number(drone.pos.x);
  const dz = Number(target.z) - Number(drone.pos.z);
  const distance = Math.hypot(dx, dz);
  const arrival = Math.max(0, Number(arrivalRadius) || 0);
  if (!(distance > Math.max(0.0001, arrival))) return null;

  const baseX = dx / distance;
  const baseZ = dz / distance;
  const perpX = -baseZ;
  const perpZ = baseX;
  const speed = Math.hypot(
    Number(drone.vel && drone.vel.x) || 0,
    Number(drone.vel && drone.vel.z) || 0,
  );
  const lookAhead = Math.max(
    DRONE_NAV_LOOKAHEAD_MIN,
    Math.min(DRONE_NAV_LOOKAHEAD_MAX, speed * 3.2 + distance * 0.24),
  );
  const maxProjection = Math.max(0, Math.min(distance - arrival, lookAhead));
  if (!(maxProjection > 0)) return null;

  const targetId = targetEntity && targetEntity.id;
  const blockers = [];
  const consider = (obstacle) => {
    if (!obstacle || obstacle === drone || obstacle === targetEntity
      || (targetId != null && obstacle.id === targetId)
      || obstacle.alive === false || obstacle.collides === false || !obstacle.pos) return;
    if (obstacle.type !== 'station' && obstacle.type !== 'asteroid'
      && obstacle.type !== 'wreck' && obstacle.type !== 'ship') return;
    const ox = Number(obstacle.pos.x) - Number(drone.pos.x);
    const oz = Number(obstacle.pos.z) - Number(drone.pos.z);
    const projection = ox * baseX + oz * baseZ;
    if (!(projection > 0) || projection > maxProjection) return;
    const lateral = ox * perpX + oz * perpZ;
    const obstacleRadius = Number.isFinite(obstacle.radius) ? Math.max(0, obstacle.radius) : 0;
    const clearance = Math.max(0, Number(drone.radius) || DRONE_ENTITY_RADIUS)
      + obstacleRadius + DRONE_NAV_CLEARANCE_BASE + Math.min(70, speed * 0.22);
    if (Math.abs(lateral) >= clearance) return;
    const depth = 1 - projection / Math.max(1, maxProjection);
    const strength = (1 - Math.abs(lateral) / Math.max(1, clearance)) * (0.7 + depth * 0.8);
    blockers.push({ obstacle, projection, lateral, clearance, strength });
  };
  if (hasActiveSpatialHash(state.spatialHash)) {
    const nearby = queryNearbyEntities(
      state,
      drone.pos,
      maxProjection + DRONE_NAV_CLEARANCE_BASE + 80,
      droneDetourScratch,
    );
    for (let i = 0; i < nearby.length; i++) consider(nearby[i]);
  } else {
    visitDroneDetourObstacles(state, consider);
  }
  if (!blockers.length) return null;

  blockers.sort((left, right) => left.projection - right.projection
    || compareStableId(left.obstacle, right.obstacle));
  const weightedLateral = blockers.reduce((sum, blocker) => sum + blocker.lateral * blocker.strength, 0);
  const totalStrength = blockers.reduce((sum, blocker) => sum + blocker.strength, 0);
  const side = Math.abs(weightedLateral) > 0.01
    ? -Math.sign(weightedLateral / Math.max(1, totalStrength))
    : deterministicDroneAvoidanceSide(baseX, baseZ);
  let steerX = baseX;
  let steerZ = baseZ;
  for (const blocker of blockers) {
    steerX += perpX * side * blocker.strength * 1.65;
    steerZ += perpZ * side * blocker.strength * 1.65;
  }
  const steerLength = Math.hypot(steerX, steerZ) || 1;
  const horizon = Math.max(24, Math.min(lookAhead, distance));
  return {
    x: Number(drone.pos.x) + (steerX / steerLength) * horizon,
    z: Number(drone.pos.z) + (steerZ / steerLength) * horizon,
  };
}

function deterministicDroneAvoidanceSide(baseX, baseZ) {
  return Math.abs(baseX) >= Math.abs(baseZ)
    ? (baseX >= 0 ? 1 : -1)
    : (baseZ >= 0 ? 1 : -1);
}

function makeProgramContext(host) {
  return {
    state: null,
    helpers: null,
    group: null,
    def: null,
    curSector: null,
    diagnostics: null,
    bus: null,
    steerTo(beacon, ddt) {
      return host._steerGroupTo(this.group, this.def, beacon, ddt, this.curSector);
    },
    park() { host._parkDroneEntities(this.group, 0); },
    mineIntoCargo(ddt, rock) {
      return host._programMineIntoCargo(this.group, this.def, ddt, rock);
    },
    sellMinedCargo(stationId, goodId) {
      return host._programSellCargo(this.group, stationId, goodId);
    },
    shipmentQty(goodId) { return shipmentQty(this.group, goodId); },
    transferFreight(args) {
      return host._registry?.get('claims')?.transferDroneFreight({ ...args, groupId: this.group.id })
        || { ok: false, moved: 0, reason: 'Claim freight service unavailable' };
    },
    dropBeacon() {
      return host._registry?.get('beacons')?.deployDrone(this.group) || false;
    },
    hailStation(stationId) {
      const stName = resolveStationDisplayName(this.state, stationId);
      const b = this.bus || host.bus;
      if (b && typeof b.emit === 'function') {
        b.emit('comms:log', {
          from: 'Drone transport',
          text: `Drone group hails ${stName}: holding for beacon custody transfer.`,
          kind: 'machine',
        });
        b.emit('toast', {
          text: `Drone group hails ${stName}`,
          kind: 'info',
          ttl: 3,
        });
      }
    },
    onInteract(step, beacon) {
      const b = this.bus || host.bus;
      if (b && typeof b.emit === 'function') {
        b.emit('automation:interact', {
          groupId: this.group ? this.group.id : null,
          verb: step && step.verb,
          stationId: beacon && beacon.stationId,
        });
      }
    },
    isThreatNear() {
      return host._isDroneThreatNear(this.group);
    },
    operationUsed() {
      const s = shipmentUsed(this.group);
      return s > 0 ? s : (Number(this.group?.buffer) || 0);
    },
    operationFull() {
      const g = this.group;
      const def = this.def || {};
      const cap = Math.max(0, Number(g.bufferCap || def.bufferCap) || 0) || 40;
      const s = shipmentUsed(g);
      const total = s > 0 ? s : (Number(g?.buffer) || 0);
      return total >= cap - 1e-9;
    },
  };
}

function makeDefaultAutomation() {
  return {
    drones: [], traders: [], outposts: [], fleet: [],
    fleetCap: 0,
    balance: Object.assign({}, AUTO_BALANCE),
    accumulators: { creditBuffer: 0, upkeepDebt: 0 },
    meta: {
      lastTickTime: 0, totalPassiveEarnedLifetime: 0, lostAssetsLog: [], rngSeed: 0,
      lastOfflineWindowStart: 0, lastOfflineReceipt: null,
    },
  };
}

/**
 * G2: sim-time in milliseconds (same unit as historical lastTickTime wall stamps).
 * Used for authoritative tick/serialize baselines — never wall-clock.
 */
function simTimeMs(state) {
  const t = state && Number.isFinite(state.simTime) ? state.simTime : 0;
  return Math.max(0, t * 1000);
}

/**
 * Resolve "now" for offline catch-up without Date.now() or any other wall clock.
 * Tests inject opts.nowMs or opts.offlineElapsedSec; every other caller resolves
 * "now" from the authoritative simulation clock.
 *
 * When offlineElapsedSec is provided, synthesizes a nowMs that yields that elapsed
 * against lastTickTime so resolveOfflineElapsed stays unit-compatible.
 */
function resolveAutomationOfflineNow(state, automation, opts = {}) {
  const windowStart = (automation && automation.meta && automation.meta.lastTickTime) || 0;

  // Explicit elapsed seconds (host/test) → synthesize now relative to baseline.
  if (Number.isFinite(opts.offlineElapsedSec)) {
    const elapsed = Math.max(0, opts.offlineElapsedSec);
    return { nowMs: windowStart + elapsed * 1000, source: 'opts.offlineElapsedSec' };
  }
  if (Number.isFinite(opts.nowMs)) {
    return { nowMs: opts.nowMs, source: 'opts.nowMs' };
  }
  // Deterministic default: "now" is current sim-time → near-zero elapsed after save/load.
  return { nowMs: simTimeMs(state), source: 'simTime' };
}

function kindOf(list, a) {
  if (list === a.drones) return 'drone';
  if (list === a.traders) return 'trader';
  if (list === a.outposts) return 'outpost';
  return 'asset';
}

function titleCaseWords(value) {
  return String(value || '').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function prettySector(id) {
  const sector = SECTOR_BY_ID.get(id);
  return (sector && sector.name) || titleCaseWords(String(id || '').replace(/^sector_/, ''));
}

// Player-facing word for an automated asset kind ('trader' → 'Trader'), never the raw slug.
const ASSET_LABEL = {
  drone: 'Drone', mining_drone: 'Mining drone', trader: 'Trade hauler',
  outpost: 'Outpost', automation_outpost: 'Outpost',
};
function assetLabel(kind) {
  return ASSET_LABEL[kind] || titleCaseWords(String(kind || 'asset'));
}

function routeLabel(route) {
  if (!route) return 'idle';
  return `${prettyStation(route.from)} → ${prettyStation(route.to)}`;
}

function prettyStation(id) {
  const station = STATION_SECTOR.get(id);
  return (station && station.name) || titleCaseWords(String(id || '?').replace(/^station_/, ''));
}

// Only bounded scalar motion data crosses the save boundary. Null slots keep group order.
function finiteProgramNumber(n) { return Number.isFinite(n) && n >= 0 ? n : 0; }
// Deep-clone a saved warm-state channel with non-finite numbers clamped to 0 — a crafted
// partial ledger (e.g. {energySpent: 5} missing sibling keys) must not poison applyResourceDelta.
function finiteClone(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (Array.isArray(value)) return value.map(finiteClone);
  if (value && typeof value === 'object') {
    const out = {};
    for (const key of Object.keys(value)) out[key] = finiteClone(value[key]);
    return out;
  }
  return value;
}
// Warm-start channels the record may carry: live entities publish them under data.*, saved records
// keep them flat. A mid-flight reload must resume the drivetrain spool and the in-flight intent —
// a cold restart re-ramped cmdThrottle from zero and lagged the MOVE by ~20 ticks (R403 review).
function normalizeMotionIntent(i) {
  if (!i || typeof i !== 'object') return null;
  return {
    moveX: Number.isFinite(i.moveX) ? i.moveX : 0,
    moveZ: Number.isFinite(i.moveZ) ? i.moveZ : 0,
    boost: i.boost === true, brake: i.brake === true,
    fire: i.fire === true, fireGroup: i.fireGroup == null ? null : i.fireGroup,
    aimAngle: Number.isFinite(i.aimAngle) ? i.aimAngle : 0,
  };
}

function normalizeProgramMotion(records, count) {
  if (!Array.isArray(records)) return [];
  return records.slice(0, Math.max(1, Math.min(64, Number(count) || 1))).map((r) => {
    if (!r || ![r.pos?.x, r.pos?.z, r.vel?.x, r.vel?.z, r.rot, r.angVel, r.hull, r.hullMax].every(Number.isFinite)
      || r.hullMax <= 0 || r.hull < 0 || r.hull > r.hullMax) return null;
    const out = { pos: { x: r.pos.x, z: r.pos.z }, vel: { x: r.vel.x, z: r.vel.z },
      rot: r.rot, angVel: r.angVel, hull: r.hull, hullMax: r.hullMax };
    const data = (r.data && typeof r.data === 'object') ? r.data : r;
    const intent = normalizeMotionIntent(data.intent);
    if (intent) out.intent = intent;
    for (const key of ['propulsionRuntime', 'propulsionResources']) {
      if (data[key] && typeof data[key] === 'object') out[key] = finiteClone(data[key]);
    }
    return out;
  });
}

// Re-publish the saved flight channels onto a respawned hull. Flight V3 still owns every force and
// velocity write; this only hands back the state it had already published before the save.
function restoreDroneFlightData(motion) {
  const out = {};
  for (const key of ['intent', 'propulsionRuntime', 'propulsionResources']) {
    if (motion[key] && typeof motion[key] === 'object') out[key] = JSON.parse(JSON.stringify(motion[key]));
  }
  return out;
}
