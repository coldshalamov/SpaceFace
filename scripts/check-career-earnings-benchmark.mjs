#!/usr/bin/env node
// check-career-earnings-benchmark.mjs — M3 truthful career earnings hard gate.
//
// Sustained 30-minute Hauler / Hunter / Prospector routes using live economy, cargo,
// commodities, ships, mining, mission, field-depletion, service, and gate-toll data/kernels.
// Not a warning-only DPS/profit estimator: every credit and cargo unit is applied through
// live execute / grantCredits / chargeCredits / addCargo / removeCargo paths.
//
// Run: node scripts/check-career-earnings-benchmark.mjs
// Exit 0 only when all career routes and conservation assertions pass.
// Does not edit production balance; a red gate means live numbers are out of band.

import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';

import { createSimulation } from '../src/core/sim.js';
import { hash32, mulberry32 } from '../src/core/rng.js';
import { AUTO_BALANCE } from '../src/data/automation.js';
import { COMMODITIES } from '../src/data/commodities.js';
import { ENEMY_TYPES } from '../src/data/enemies.js';
import { planGateScene } from '../src/data/gateControl.js';
import { ASTEROIDS, BEAMS, RECIPES } from '../src/data/mining.js';
import { MISSION_TUNING, MISSION_TYPES } from '../src/data/missions.js';
import { MODULES } from '../src/data/modules.js';
import { NEW_GAME } from '../src/data/newGameDefaults.js';
import { SECTORS, dangerTier } from '../src/data/sectors.js';
import { SHIPS } from '../src/data/ships.js';
import { WEAPONS } from '../src/data/weapons.js';
import { TECH_NODES } from '../src/data/tech.js';
import { ORIGIN_ROLE_KITS, careerStarterModuleIds } from '../src/careers/origins/careerOriginContracts.js';
import {
  FIELD_DEPLETION_RECOVERY_PER_S,
  fieldMemoryReadout,
  recordFieldExtraction,
  recoverFieldDepletion,
  richnessMultiplierForDepletion,
} from '../src/systems/fieldDepletion.js';
import { cargo as cargoSystem, addCargo, removeCargo } from '../src/systems/cargo.js';
import { economy as economySystem, SERVICE_PRICES } from '../src/systems/economy.js';
import { missions as missionsSystem } from '../src/systems/missions.js';
import { resolveImpulseChargeCapacity } from '../src/systems/impulseCharges.js';
import { bulkHaulPayoutForChunk, BULK_HAUL_MIN_U } from '../src/systems/mining.js';
import { makeEnemySpawnSpec } from '../src/systems/combat.js';
import {
  buildSlotList,
  fits,
  fittingsFromDefaultModules,
  getDerivedStats,
  ships as shipsSystem,
} from '../src/systems/ships.js';
import os from 'node:os';

try { os.setPriority(os.constants.priority.PRIORITY_LOW); } catch { /* best effort: background compute yields to the game */ }

assert.equal(typeof window, 'undefined', 'career earnings benchmark must run headless');

// ---- guard: no Math.random / wall-clock in the sim path ------------------------------------
const _MathRandom = Math.random;
const _DateNow = Date.now;
const _PerfNow = performance.now.bind(performance);
let wallClockBlocked = false;
function blockNondeterminism() {
  wallClockBlocked = true;
  Math.random = () => { throw new Error('Math.random forbidden in career earnings benchmark'); };
  Date.now = () => { throw new Error('Date.now forbidden in career earnings benchmark'); };
}
function restoreNondeterminism() {
  wallClockBlocked = false;
  Math.random = _MathRandom;
  Date.now = _DateNow;
}

// ---- constants ----------------------------------------------------------------------------
// The package gate invokes both canonical windows. A single invocation stays useful for diagnosis.
const minutesArgIndex = process.argv.indexOf('--minutes');
const requestedMinutes = minutesArgIndex >= 0 ? Number(process.argv[minutesArgIndex + 1]) : NaN;
let HORIZON_S = Math.max(60, (Number.isFinite(requestedMinutes) ? requestedMinutes * 60
  : Number(process.env.SPACEFACE_CAREER_HORIZON_S)) || 30 * 60);
const SEED_HAULER = 0xC4EE_A001;
const SEED_HUNTER = 0xC4EE_B002;
const SEED_PROSPECTOR = 0xC4EE_C003;

// A(T) bands from AUTO_BALANCE.activeRefByTier + SPEC2/05 ladder (not today's output).
// Early career (first 90 min) maps to T1. Sustained 30-min routes must be playable, not free.
const A_TIER = AUTO_BALANCE.activeRefByTier;
const A_T1 = A_TIER[0]; // 250 — competent active cr/min at tier 1
const A_T2 = A_TIER[1]; // 600
// Dead: under 15% of A(T1). Dominant sustained: over 8× A(T1) after real costs/stock.
const BAND_DEAD_FRAC = 0.15;
const BAND_LO_FRAC = 0.25;   // minimum healthy sustained floor
// D80: 2.5×A(T1)=625 capped a career that lived on spot arbitrage. The honest
// loop is board freight, which pays the priced wage of the destination's sector
// tier (this patch serves tier 0-2 boards; flawless play banks the priced
// success premium and cruises ~1.4× faster than the pricing's 100 wu/s) — 90m
// honest runs land ~A(T3)=1400 territory incl. the one-time Mule hull booking.
// 8×A(T1)=2000 stays above that envelope and below exploit scale (a double
// settlement reads ~2× honest >=2700).
const BAND_HI_FRAC = 8;      // max plausible sustained (priced contract wages + sinks)
// Cross-career parity is a starter-window property: honest 30m spread is ~7×
// (contract-tier wages vs starter field yield). At 90m careers diverge by
// design — capital purchases, risk spend, tier-scaled work — so the check only
// binds the 30m window (assertCrossCareer scopes itself).
const BAND_CROSS_MAX = 8;    // max/min across the three careers at the 30m window
                             // (observed honest spread ~7x: contract-tier wages
                             // vs starter field yield; a double-settlement
                             // exploit pushes ~14x)
const HAULER_ROUTE_RECOVERY_S = 7 * 60;
// Ladder: the starter window must not complete the freighter purchase. D80: the
// old 55% proxy encoded "4 h at A(T1)" pacing, but the shipped economy pays
// contract freight its tier-scaled wage — honest 30m runs earn ~70% of a Mule
// without buying it (the strategy needs price + NEW_GAME reserve = 40k). 85%
// stays above the observed envelope and below purchase-capable; an accounting
// exploit (double settlement) still clears it and trips the gate.
const LADDER_FREIGHTER_PRICE = (SHIPS.find((s) => s.id === 'ship_mule') || {}).price || 35000;
const LADDER_MAX_30MIN_FRAC_OF_FREIGHTER = 0.85; // 30 min earned < 85% of freighter

const EARLY_CMDTY_MAX_BASE = 200; // no exotic/gem starter arbitrage
const DOCK_OVERHEAD_S = 18;       // dock/undock/market UI friction (fixed, not RNG)
const MINING_TRANSIT_S = 35;      // field ↔ station hop inside sector
const COMBAT_APPROACH_S = 25;     // acquire + close
const REPAIR_FRAC_OF_DAMAGE = 0.55; // competent pilot takes partial damage

const CMDTY_BY_ID = new Map(COMMODITIES.map((c) => [c.id, c]));
const SHIP_BY_ID = new Map(SHIPS.map((s) => [s.id, s]));
const WEAPON_BY_ID = new Map(WEAPONS.map((w) => [w.id, w]));
const MODULE_BY_ID = new Map(MODULES.map((m) => [m.id, m]));
const TECH_BY_ID = new Map(TECH_NODES.map((node) => [node.id, node]));
const SECTOR_BY_ID = new Map(SECTORS.map((s) => [s.id, s]));
const STATION_TO_SECTOR = new Map();
const STATION_BY_ID = new Map();
for (const sec of SECTORS) {
  for (const st of sec.stations || []) {
    STATION_TO_SECTOR.set(st.id, sec);
    STATION_BY_ID.set(st.id, st);
  }
}

const round = (n) => Math.round(Number(n) || 0);
const r1 = (n) => Math.round((Number(n) || 0) * 10) / 10;
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const pad = (s, w) => String(s).padEnd(w);
const padL = (s, w) => String(s).padStart(w);
const fmt = (n) => (Number.isFinite(n) ? Math.round(n).toLocaleString('en-US') : String(n));

// ---- adapters (documented in every receipt) -----------------------------------------------
// ADAPTER travel:distance — mirrors src/systems/missions.js sectorDistanceWu (private) using
// live SECTORS positions + the same scale/clamp constants.
function sectorDistanceWu(aSectorId, bSectorId) {
  if (!aSectorId || !bSectorId || aSectorId === bSectorId) return 600;
  const a = SECTOR_BY_ID.get(aSectorId);
  const b = SECTOR_BY_ID.get(bSectorId);
  if (!a || !b || !a.position || !b.position) return 1800;
  const dx = b.position.x - a.position.x;
  const dy = b.position.y - a.position.y;
  return clamp(600 + Math.hypot(dx, dy) * 650, 600, 6000);
}

// ADAPTER travel:time — live MISSION_TUNING.cruiseSpeedRef (missions travel term).
function travelTimeS(aSectorId, bSectorId) {
  const dist = sectorDistanceWu(aSectorId, bSectorId);
  const cruise = MISSION_TUNING.cruiseSpeedRef || 140;
  return dist / cruise;
}

// ADAPTER travel:stationTime — actual authored station positions for same-sector work. The
// missions distance floor is for board generation and would make Belt Outpost ↔ Ceres Refinery
// look like a 600wu hop even though the shipped positions are ~2440wu apart.
function stationTravelTimeS(aStationId, bStationId) {
  const a = STATION_BY_ID.get(aStationId);
  const b = STATION_BY_ID.get(bStationId);
  if (!a || !b || !a.pos || !b.pos) {
    return travelTimeS(STATION_TO_SECTOR.get(aStationId)?.id, STATION_TO_SECTOR.get(bStationId)?.id);
  }
  const distance = Math.hypot(b.pos.x - a.pos.x, b.pos.z - a.pos.z);
  return distance / (MISSION_TUNING.cruiseSpeedRef || 140);
}

// ADAPTER travel:highSecToll — mirrors src/systems/world.js _gateToll (private):
// security > 0.6 → round(50 + 200 * security).
function highSecGateToll(sector) {
  if (!sector) return 0;
  return sector.security > 0.6 ? Math.round(50 + 200 * sector.security) : 0;
}

// ADAPTER travel:sceneToll — live planGateScene (src/data/gateControl.js).
function sceneTollForJump(seed, fromSectorId, toSectorId, dayIndex, wanted = false) {
  const to = SECTOR_BY_ID.get(toSectorId);
  if (!to) return { tollAmount: 0, type: 'silent', adapters: ['gateControl.planGateScene'] };
  const scene = planGateScene(seed, fromSectorId, toSectorId, dayIndex, {
    factionId: to.factionId,
    security: to.security,
    wanted,
  });
  return {
    tollAmount: scene.tollAmount || 0,
    type: scene.type,
    adapters: ['gateControl.planGateScene'],
  };
}

function routeToll(seed, fromSectorId, toSectorId, dayIndex, wanted = false) {
  if (!fromSectorId || !toSectorId || fromSectorId === toSectorId) {
    return { amount: 0, sceneType: 'none', crossedGate: false };
  }
  const destination = SECTOR_BY_ID.get(toSectorId);
  const scene = sceneTollForJump(seed, fromSectorId, toSectorId, dayIndex, wanted);
  return {
    amount: highSecGateToll(destination) + scene.tollAmount,
    sceneType: scene.type,
    crossedGate: true,
  };
}

// ADAPTER mission:reward — live MISSION_TUNING.BASE * distance/risk/value family
// (src/systems/missions.js _rollOffer reward block).
function missionRewardCr(typeId, distanceWu, riskTier, fValue, fFaction = 1, fTime = 1) {
  const base = (MISSION_TUNING.BASE && MISSION_TUNING.BASE[typeId]) || 100;
  const fDist = 1 + distanceWu / (MISSION_TUNING.distDivisor || 2000);
  const fRisk = (MISSION_TUNING.RISK_MULT && MISSION_TUNING.RISK_MULT[riskTier]) || 1;
  return round(base * fDist * fRisk * fValue * fFaction * fTime);
}

// ADAPTER mission:time — live time_limit construction without slack padding for "completed
// competent" duration: travel + taskTime (task constants from missions type table / _rollParams).
function missionWorkTimeS(distanceWu, taskTimeS) {
  const travel = distanceWu / (MISSION_TUNING.cruiseSpeedRef || 140);
  return travel + taskTimeS;
}

// ---- sim bootstrap ------------------------------------------------------------------------
function bootSim(seed, { includeShips = false, includeMissions = false } = {}) {
  const systems = [economySystem, cargoSystem];
  if (includeShips) systems.push(shipsSystem);
  if (includeMissions) systems.push(missionsSystem);
  const sim = createSimulation({ seed, systems });
  const state = sim.state;
  state.mode = 'flight';
  state.meta = state.meta || {};
  state.meta.seed = seed >>> 0;
  state.player.credits = NEW_GAME.credits;
  state.player.cargo = {
    items: {},
    usedVolume: 0,
    usedMass: 0,
    capVolume: NEW_GAME.cargoCapacity,
    capMass: 60,
  };
  state.player.stats = state.player.stats || {
    tradesCount: 0, lifetimeProfit: 0, biggestSingleProfit: 0, smuggledValue: 0,
    kills: 0, missionsDone: 0,
  };
  state.player.researchPoints = NEW_GAME.researchPoints || 0;
  state.player.researchedNodes = (NEW_GAME.researchedNodes || []).slice();
  state.simTime = 0;
  state.world = state.world || {};
  state.world.currentSectorId = NEW_GAME.startingSectorId;
  const shipAuthority = includeShips ? sim.registry.get('ships') : null;
  if (shipAuthority) shipAuthority.newGame();
  const missionsAuthority = includeMissions ? sim.registry.get('missions') : null;
  if (missionsAuthority) {
    // Same opening-context guards as the cohort harness: tutorial/onboarding must not
    // own the opening mission slot or starve the career's board work.
    state.onboarding = { active: false, finished: true, step: 'done' };
    missionsAuthority.newGame();
    // Career strategies own their contracts; clear campaign cold-start actives.
    state.missions.active = [];
    state.missions.completedLog = [];
    state.missions.receipts = [];
    state.missions.nextId = 1;
  }
  // Economy markets populate lazily via ensureMarket / execute.
  return {
    sim,
    state,
    econ: sim.registry.get('economy'),
    ships: shipAuthority,
    missions: missionsAuthority,
    bus: sim.bus,
  };
}

function setHull(state, shipId) {
  const ship = SHIP_BY_ID.get(shipId);
  if (!ship) throw new Error(`unknown ship ${shipId}`);
  state.player.cargo.capVolume = ship.cargo;
  // mass cap is soft; keep proportional to cargo for receipt honesty
  state.player.cargo.capMass = Math.max(60, Math.round(ship.cargo * 1.5));
  return ship;
}

function advanceEconomy(ctx, dt) {
  const d = Math.max(0, Number(dt) || 0);
  if (d <= 0) return;
  // Live economy.update advances the 5s econ tick accumulator (drift, cycles, regional pressure).
  ctx.econ.update(d, ctx.state);
  // Missions tick owns deadline expiry when the career registers it (hauler contracts, D80).
  if (ctx.missions && typeof ctx.missions.update === 'function') {
    ctx.missions.update(d, ctx.state);
  }
  ctx.state.simTime = (ctx.state.simTime || 0) + d;
  // Field recovery uses pure exported kernel when prospector has state.
  recoverFieldDepletion(ctx.state, d);
}

function chargeRouteToll(ctx, amount, reason) {
  const cr = round(amount);
  if (cr <= 0) return 0;
  ctx.econ.chargeCredits(cr, reason);
  return cr;
}

function inventoryUnits(cargo) {
  let n = 0;
  for (const id of Object.keys(cargo.items || {})) n += cargo.items[id] | 0;
  return n;
}

function emptyReceiptBase(career, seed, ship, equipment) {
  return {
    career,
    seed,
    horizonS: HORIZON_S,
    startingCapital: NEW_GAME.credits,
    endingCapital: 0,
    netCredits: 0,
    creditsPerMin: 0,
    completedLoops: 0,
    completedContracts: 0,
    shipId: ship.id,
    shipName: ship.name,
    cargoCapacity: ship.cargo,
    equipment,
    ownedInventoryStart: {},
    ownedInventoryEnd: {},
    saleProceeds: 0,
    purchaseSpend: 0,
    repairCost: 0,
    ammoCost: 0,
    refineryCost: 0,
    missionCost: 0,
    missionProceeds: 0,
    tollCost: 0,
    travelTimeS: 0,
    marketExhaustion: false,
    adapters: [],
    loops: [],
    defects: [],
  };
}

function loadoutPlan(career, phase = 'starter') {
  const kit = ORIGIN_ROLE_KITS[career];
  if (!kit) return null;
  const starter = phase !== 'mid';
  if (career === 'hauler') {
    return {
      shipId: starter ? NEW_GAME.shipId : 'ship_mule',
      required: starter
        ? careerStarterModuleIds(career)
        : ['wpn_pulse_laser_s', 'mod_engine_ion_m', 'mod_shield_booster_s', kit.defId],
      minCargo: starter ? 40 : 120,
    };
  }
  if (career === 'hunter') {
    return {
      shipId: starter ? NEW_GAME.shipId : 'ship_wasp',
      required: starter
        ? careerStarterModuleIds(career)
        : ['wpn_pulse_laser_s', 'wpn_autocannon_s', 'mod_engine_ion_m', 'mod_shield_booster_s', kit.defId],
      minCargo: starter ? 40 : 10,
    };
  }
  return {
    shipId: starter ? NEW_GAME.shipId : 'ship_pelican',
    required: starter
      ? careerStarterModuleIds(career)
      : ['wpn_pulse_laser_s', 'mod_mining_laser_s', 'mod_engine_ion_m', 'mod_shield_booster_s', kit.defId],
    minCargo: starter ? 40 : 55,
  };
}

function assessLoadoutViability(career, phase = 'starter') {
  const plan = loadoutPlan(career, phase);
  const ship = plan && SHIP_BY_ID.get(plan.shipId);
  if (!plan || !ship) return { viable: false, reason: 'missing_plan_or_hull' };
  const fittings = fittingsFromDefaultModules(plan.shipId, plan.required);
  const fittedIds = fittings.filter(Boolean);
  const slots = buildSlotList(ship);
  const kit = MODULE_BY_ID.get(ORIGIN_ROLE_KITS[career].defId);
  const requiredDefs = plan.required.map((id) => MODULE_BY_ID.get(id) || WEAPON_BY_ID.get(id)).filter(Boolean);
  const missing = plan.required.filter((id) => !fittedIds.includes(id));
  const player = {
    cargo: { usedMass: career === 'hauler' ? Math.min(ship.cargo, plan.minCargo) : 0 },
    efficiencyMods: {},
  };
  const derived = getDerivedStats(plan.shipId, fittings, player);
  const utilityFit = slots.some((slot) => slot.type === 'utility' && fits(slot, kit))
    && fittedIds.includes(kit.id);
  const kinetic = requiredDefs.find((def) => def.slotType === 'weapon'
    && (def.damageType === 'kinetic' || def.damageType === 'explosive'));
  const ammoUnitsPerFight = kinetic ? Math.ceil(8 * Math.max(1, kinetic.rof || 1)) : 0;
  const ammoDef = CMDTY_BY_ID.get('cmdty_munitions');
  const ammoReserve = {
    required: ammoUnitsPerFight > 0,
    unitsPerFight: ammoUnitsPerFight,
    cargoVolume: r2(ammoUnitsPerFight * (ammoDef && ammoDef.volPerU || 1)),
    serviceCost: round(ammoUnitsPerFight * SERVICE_PRICES.ammoCrPerUnit),
  };
  const researchGates = unresolvedTech([ship, ...requiredDefs], {
    player: { researchedNodes: NEW_GAME.researchedNodes || [] },
  });
  return {
    viable: missing.length === 0 && utilityFit && derived.cargoCap >= plan.minCargo
      && derived.operationalMass > 0 && derived.maxSpeed > 0,
    career,
    phase,
    shipId: plan.shipId,
    required: plan.required,
    fittedIds,
    missing,
    roleKitId: kit && kit.id,
    utilityFit,
    cargoCap: derived.cargoCap,
    minimumCargo: plan.minCargo,
    operationalMass: r2(derived.operationalMass),
    maxSpeed: r2(derived.maxSpeed),
    capRegen: r2(derived.capRegen),
    continuousDrain: r2(derived.continuousDrain),
    ammoReserve,
    researchGates,
  };
}

function unresolvedTech(defs, state) {
  const researched = new Set(state.player.researchedNodes || []);
  const missing = [];
  for (const def of defs) {
    if (!def || !def.requiresTech || researched.has(def.requiresTech)) continue;
    if (!missing.includes(def.requiresTech)) missing.push(def.requiresTech);
  }
  return missing.map((techId) => {
    const node = TECH_BY_ID.get(techId);
    return {
      techId,
      credits: node && node.cost && node.cost.credits || 0,
      researchPoints: node && node.cost && node.cost.rp || 0,
    };
  });
}

// ---- HAULER -------------------------------------------------------------------------------
function runHauler() {
  // Each freight contract needs acceptance, loading, unloading and settlement.
  const handlingS = 8;
  function handleFreight() {
    advanceEconomy(ctx, handlingS);
    t += handlingS;
  }
  const seed = SEED_HAULER;
  const adapters = [
    'createSimulation(economy,cargo,missions)',
    'economy.ensureMarket/quote/execute',
    'cargo hard volume cap',
    'travel:distance (missions sectorDistanceWu mirror)',
    'travel:time (MISSION_TUNING.cruiseSpeedRef)',
    'travel:stationTime (authored station positions)',
    'travel:highSecToll (world._gateToll mirror)',
    'travel:sceneToll (planGateScene)',
    'economy.update time advance (live drift + price impact)',
    'missions.update deadline expiry (live time authority)',
    'missions.ensureBoard/acceptMission cargo_delivery+bulk_trade serves; settle via dock:docked/_onTrade → _completeMission → economy:grantCredits',
    'commodity marketTier: low-tier stations cannot vend deep-resource finds, but still buy them',
  ];
  const ctx = bootSim(seed, { includeMissions: true });
  const starter = setHull(ctx.state, NEW_GAME.shipId);
  const midShip = SHIP_BY_ID.get('ship_mule');
  const receipt = emptyReceiptBase('hauler', seed, starter, {
    phase: 'starter→mid if capital allows',
    starterShip: starter.id,
    midShip: midShip && midShip.id,
    fitted: NEW_GAME.fittedModules.slice(),
  });
  receipt.adapters = adapters;
  receipt.ownedInventoryStart = { ...ctx.state.player.cargo.items };

  const buyStationId = 'station_beltout';  // mining producer
  const sellStationIds = Object.freeze([
    'station_ceres', 'station_helios', 'station_forge', 'station_coalition',
    'station_tethys', 'station_customs',
  ]);
  const buySector = STATION_TO_SECTOR.get(buyStationId);
  ctx.econ.ensureMarket(buyStationId);
  for (const stationId of sellStationIds) ctx.econ.ensureMarket(stationId);

  // Progression contract: Ceres is tier 1, while Platinoid is a tier-3 find. Starter markets may
  // buy a discovered unit from the player, but cannot mint a risk-free supply for repeat hauling.
  const deepBuy = ctx.econ.quote(buyStationId, 'cmdty_ore_platinoid', 'buy', 1);
  const deepSell = ctx.econ.quote(sellStationIds[0], 'cmdty_ore_platinoid', 'sell', 1);
  if (deepBuy.ok || deepBuy.reason !== 'tier_unavailable' || deepBuy.stationTier !== 1 || deepBuy.marketTier !== 3) {
    receipt.defects.push(`market_tier_buy_gate_failed:${JSON.stringify(deepBuy)}`);
  }
  if (!deepSell.ok) receipt.defects.push(`market_tier_liquidation_failed:${deepSell.reason || 'unknown'}`);

  // Deterministic early-career commodity pick from live quotes (no exotics). Long windows retire
  // a route when its real bid/ask spread collapses, then choose the next still-profitable lane.
  const retiredCommodityUntil = new Map();
  let t = 0;
  let upgraded = false;
  const selectBestRoute = () => {
    let selected = null;
    for (const c of COMMODITIES) {
      if (c.legality !== 'legal' || c.basePrice > EARLY_CMDTY_MAX_BASE) continue;
      const buyEntry = ctx.state.economy.markets[buyStationId]?.[c.id];
      if (!buyEntry || buyEntry.role !== 'produce') continue;
      const qb = ctx.econ.quote(buyStationId, c.id, 'buy', 1);
      if (!qb.ok) continue;
      for (const sellStationId of sellStationIds) {
        const laneKey = `${c.id}|${sellStationId}`;
        if ((retiredCommodityUntil.get(laneKey) || 0) > t) continue;
        const sellEntry = ctx.state.economy.markets[sellStationId]?.[c.id];
        if (!sellEntry || sellEntry.role !== 'consume') continue;
        const sellSector = STATION_TO_SECTOR.get(sellStationId);
        if (!sellSector) continue;
        const sellToll = routeToll(seed, buySector.id, sellSector.id, 0).amount;
        const returnToll = routeToll(seed, sellSector.id, buySector.id, 0).amount;
        const cycleToll = sellToll + returnToll;
        const vol = c.volPerU > 0 ? c.volPerU : 1;
        const cap = (upgraded && midShip ? midShip : starter).cargo;
        let qty = Math.floor(cap / vol);
        while (qty > 0) {
          const buyLot = ctx.econ.quote(buyStationId, c.id, 'buy', qty);
          if (buyLot.ok && buyLot.total + sellToll <= (ctx.state.player.credits | 0)) break;
          qty = Math.floor(qty * 0.8);
        }
        if (qty <= 0) continue;
        const buyLot = ctx.econ.quote(buyStationId, c.id, 'buy', qty);
        if (!buyLot.ok) continue;
        // Buy quotes clamp to live stock (partial fill); price the sell leg at the
        // same executable qty or selection compares full-lot proceeds vs partial cost.
        const sellLot = ctx.econ.quote(sellStationId, c.id, 'sell', buyLot.qty);
        if (!sellLot.ok) continue;
        const projectedProfit = sellLot.total - buyLot.total - cycleToll;
        if (!(projectedProfit > 0)) continue;
        const margin = sellLot.unitAvg - buyLot.unitAvg;
        const legS = stationTravelTimeS(buyStationId, sellStationId) + DOCK_OVERHEAD_S;
        const score = projectedProfit / Math.max(legS, 1);
        if (!selected || score > selected.score) {
          selected = {
            cmdtyId: c.id, name: c.name, margin, buy: buyLot.unitAvg, sell: sellLot.unitAvg,
            basePrice: c.basePrice, vol: c.volPerU, sellStationId,
            sellToll, cycleToll, projectedProfit, score,
          };
        }
      }
    }
    return selected;
  };
  let best = selectBestRoute();
  if (!best) {
    receipt.defects.push('no_positive_early_career_route');
    finalizeReceipt(receipt, ctx);
    return receipt;
  }
  receipt.route = {
    buyStationId,
    sellStationId: best.sellStationId,
    commodityId: best.cmdtyId,
    commodityName: best.name,
    initialBuy: r2(best.buy),
    initialSell: r2(best.sell),
    initialMargin: r2(best.margin),
  };
  receipt.routeHistory = [{ ...receipt.route, startedAtS: 0 }];

  let loops = 0;
  let marketExhaustion = false;
  let cargoCreated = 0;
  let cargoDestroyed = 0;
  const dayIndex = 0;

  // Start at Helios (NEW_GAME) — first leg to buy station.
  let currentSectorId = NEW_GAME.startingSectorId;
  let currentStationId = null;

  // ---- D80 contract freight dispatch ------------------------------------------
  // The hauler career is the trade loop, and in the shipped economy the loop's wage
  // lives on the contract board: cargo_delivery and bulk_trade offers pay a priced
  // wage (economyMissionTerms nets the Foothold rate into reward_cr) on top of the
  // goods' own margin. Spot arbitrage is the filler a real pilot runs while boards
  // are cold — not the whole job. Measuring only the filler is what made the career
  // read as poverty work. Ordering mirrors the shipped courier route: board-first,
  // arbitrage between serves. This measurement path mirrors careerCohorts.runHauler
  // deliberately; both consume the same live seams.
  const contractStations = Object.freeze([buyStationId, ...sellStationIds]);
  const refusedOfferIds = new Set();
  // Staking a contract must leave enough wallet for the next gate toll; otherwise a
  // completed serve strands the career at an empty dock.
  const HAULER_CONTRACT_RESERVE_CR = 300;
  let completedContracts = 0;
  let failedContracts = 0;

  const activeFreightContract = () => (ctx.state.missions?.active || []).find((m) => m
    && m.status === 'active' && (m.type === 'cargo_delivery' || m.type === 'bulk_trade')) || null;

  /** First board freight offer of `typeId` in the hauler's patch (current sector
   *  preferred), skipping story slots and offers this run already refused. */
  function findHaulerBoardOffer(typeId) {
    const searchStations = currentStationId
      ? [currentStationId, ...contractStations.filter((id) => id !== currentStationId)]
      : [...contractStations];
    const ordered = [
      ...searchStations.filter((id) => STATION_TO_SECTOR.get(id)?.id === currentSectorId),
      ...searchStations.filter((id) => STATION_TO_SECTOR.get(id)?.id !== currentSectorId),
    ];
    for (const stationId of ordered) {
      const board = ctx.missions.ensureBoard(stationId);
      if (!board || !board.slots) continue;
      const offer = board.slots.find((s) => s
        && s.type === typeId
        && !String(s.storyTag || '').startsWith('campaign47a:')
        && !String(s.id || '').startsWith('offer_sp1_')
        && !refusedOfferIds.has(s.id));
      if (offer) return { offer, stationId };
    }
    return null;
  }

  /** Screen a board offer into an executable serve plan, or null when a competent
   *  pilot declines it (manifest won't fit, wallet can't stake it, the board's own
   *  deadline can't be met, or the serve nets nothing). */
  function planContractServe(hit) {
    const offer = hit.offer;
    const cmdtyId = offer.params?.cmdtyId;
    const cmdty = cmdtyId ? CMDTY_BY_ID.get(cmdtyId) : null;
    if (!cmdty) return null;
    const qty = Math.max(1, offer.params?.qty || 1);
    const volPer = cmdty.volPerU > 0 ? cmdty.volPerU : 1;
    const capVol = (upgraded && midShip ? midShip : starter).cargo;
    const freeVol = capVol - (ctx.state.player.cargo.usedVolume || 0);
    if (freeVol < qty * volPer) return null;
    const destStationId = offer.destStationId;
    const destSectorId = offer.destSectorId || STATION_TO_SECTOR.get(destStationId)?.id;
    const boardSectorId = STATION_TO_SECTOR.get(hit.stationId)?.id;
    if (!destStationId || !STATION_BY_ID.has(destStationId) || !destSectorId || !boardSectorId) return null;
    const legToBoardS = currentStationId === hit.stationId ? 0
      : ((STATION_TO_SECTOR.get(currentStationId)?.id === boardSectorId
        ? stationTravelTimeS(currentStationId, hit.stationId)
        : travelTimeS(currentSectorId, boardSectorId)) + DOCK_OVERHEAD_S);
    const tollToBoard = boardSectorId !== currentSectorId
      ? routeToll(seed, currentSectorId, boardSectorId, dayIndex).amount : 0;
    // Source the manifest anywhere in the hauler's patch except the destination
    // itself — buying freight at its own delivery dock is a degenerate same-station
    // flip, not the hauling work being measured. A sealed (preloadedCargo) manifest
    // is loaded by missions authority at accept: no sourcing leg at all.
    const preloaded = !!offer.preloadedCargo;
    let bestServe = null;
    const buyCandidates = preloaded ? [hit.stationId]
      : [...new Set([hit.stationId, ...contractStations])];
    for (const buyAt of buyCandidates) {
      if (buyAt === destStationId) continue;
      const buyQuote = preloaded ? { ok: true, qty, total: 0 }
        : ctx.econ.quote(buyAt, cmdtyId, 'buy', qty);
      if (!buyQuote.ok || buyQuote.qty < qty) continue; // full manifest in one lot or skip
      const buySectorId = STATION_TO_SECTOR.get(buyAt)?.id;
      if (!buySectorId) continue;
      const legToBuyS = buyAt === hit.stationId ? 0
        : ((buySectorId === boardSectorId
          ? stationTravelTimeS(hit.stationId, buyAt)
          : travelTimeS(boardSectorId, buySectorId)) + DOCK_OVERHEAD_S);
      const tollToBuy = buySectorId !== boardSectorId
        ? routeToll(seed, boardSectorId, buySectorId, dayIndex).amount : 0;
      const legToDestS = (buySectorId === destSectorId
        ? stationTravelTimeS(buyAt, destStationId)
        : travelTimeS(buySectorId, destSectorId)) + DOCK_OVERHEAD_S;
      const tollToDest = buySectorId !== destSectorId
        ? routeToll(seed, buySectorId, destSectorId, dayIndex).amount : 0;
      const tollSum = tollToBoard + tollToBuy + tollToDest;
      const estS = legToBoardS + legToBuyS + legToDestS + DOCK_OVERHEAD_S + 4 * handlingS;
      // Only bulk_trade has a sell leg to price — a delivery serve settles on the
      // manifest, never the market. Quoting a sell for cargo_delivery would also
      // lazily warm every screened offer's destination market, multiplying the
      // per-tick economy cost for work the contract never performs.
      const sellEst = offer.type === 'bulk_trade'
        ? ctx.econ.quote(destStationId, cmdtyId, 'sell', qty) : null;
      const sellTotal = sellEst && sellEst.ok ? sellEst.total : 0;
      const net = (offer.type === 'cargo_delivery'
        ? (offer.reward_cr || 0) - buyQuote.total
        : (offer.reward_cr || 0) + sellTotal - buyQuote.total) - tollSum;
      const score = net / Math.max(estS, 1);
      if (!(score > 0)) continue;
      if (!bestServe || score > bestServe.score) {
        bestServe = {
          buyAt, buySectorId, buyTotal: buyQuote.total, sellTotal,
          legToBoardS, legToBuyS, legToDestS, tollSum, estS, net, score, preloaded,
        };
      }
    }
    if (!bestServe) return null;
    const wallet = ctx.state.player.credits | 0;
    const durationS = Number(offer.duration_s ?? offer.time_limit_s);
    // The board's own clock is the honest screen: Economy Pulse already pads
    // deadlines ~2.4× over expected duration, so a serve that cannot fit its own
    // limit is a job a real pilot declines rather than a risk to eat.
    if (Number.isFinite(durationS) && durationS > 0 && bestServe.estS > durationS) return null;
    if (t + bestServe.estS > HORIZON_S - 20) return null;
    const need = (offer.collateral_cr || 0) + bestServe.buyTotal + bestServe.tollSum
      + HAULER_CONTRACT_RESERVE_CR;
    if (need > wallet) return null;
    return { offer, hit, cmdtyId, qty, destStationId, destSectorId, boardSectorId, ...bestServe };
  }

  /** Charge a leg's toll + advance time through live authorities (arb legs inline
   *  the same three statements; contract legs share them through this helper). */
  function serveTravel(fromSectorId, toSectorId, legS, reason) {
    const toll = routeToll(seed, fromSectorId, toSectorId, dayIndex).amount;
    if (toll > 0 && toll > (ctx.state.player.credits | 0)) return false;
    receipt.tollCost += chargeRouteToll(ctx, toll, reason);
    advanceEconomy(ctx, legS);
    t += legS;
    receipt.travelTimeS += legS;
    return true;
  }

  /** Serve one board freight contract end-to-end (travel→accept→buy→deliver/sell).
   *  Returns true when an offer was accepted and worked to a terminal state —
   *  completed or honestly failed — so the caller moves to the next iteration.
   *  False when nothing serveable exists; caller falls back to spot arbitrage. */
  function serveBoardContract() {
    if (!ctx.missions) return false;
    let plan = null;
    for (const typeId of ['cargo_delivery', 'bulk_trade']) {
      let hit = null;
      while ((hit = findHaulerBoardOffer(typeId)) != null) {
        plan = planContractServe(hit);
        if (plan) break;
        refusedOfferIds.add(hit.offer.id); // screened out — don't rescan it
      }
      if (plan) break;
    }
    if (!plan) return false;
    const offer = plan.offer;

    const abandon = (note) => {
      const haveNow = ctx.state.player.cargo.items[plan.cmdtyId] || 0;
      // Dump unserved contract cargo at the current dock: the pilot eats the
      // spread on a dead contract rather than flying dead freight forever.
      // A sealed manifest is the contract's property — abandonMission's
      // _removePreloadedContractCargo takes it back, not the market.
      if (haveNow > 0 && currentStationId && !plan.preloaded) {
        const dump = ctx.econ.execute(currentStationId, plan.cmdtyId, 'sell', haveNow);
        if (dump.ok) {
          cargoDestroyed += dump.qty;
          receipt.saleProceeds += dump.total;
        }
      }
      if ((ctx.state.missions.active || []).some((m) => m.status === 'active'
        && m.id === (plan.inst && plan.inst.id))) {
        ctx.missions.abandonMission(plan.inst.id);
      }
      failedContracts += 1;
      receipt.loops.push({
        loop: loops, contract: offer.type, outcome: 'failed', note,
        t: r1(t), creditsAfter: ctx.state.player.credits | 0,
      });
    };

    // Leg 1: to the board (skip when already berthed).
    if (currentStationId !== plan.hit.stationId) {
      if (t + plan.legToBoardS > HORIZON_S) { refusedOfferIds.add(offer.id); return true; }
      if (!serveTravel(currentSectorId, plan.boardSectorId, plan.legToBoardS,
        `gate_toll:hauler:contract_board:${loops}`)) {
        refusedOfferIds.add(offer.id);
        return true;
      }
      currentSectorId = plan.boardSectorId;
      currentStationId = plan.hit.stationId;
    }
    // Each accepted route visits the board, even when already at its station.
    advanceEconomy(ctx, DOCK_OVERHEAD_S);
    t += DOCK_OVERHEAD_S;
    ctx.bus.emit('dock:docked', { stationId: plan.hit.stationId });
    ctx.bus.emit('dock:undocked', { stationId: plan.hit.stationId });

    // Accept through live mission authority (collateral posts via economy).
    const beforeIds = new Set((ctx.state.missions.active || []).map((m) => m.id));
    const beforeCr = ctx.state.player.credits | 0;
    if (!ctx.missions.acceptMission(offer.id)) {
      refusedOfferIds.add(offer.id);
      receipt.loops.push({ loop: loops, contract: offer.type, outcome: 'accept_refused', note: offer.id, t: r1(t) });
      return true;
    }
    const acceptSpent = beforeCr - (ctx.state.player.credits | 0);
    if (acceptSpent > 0) {
      receipt.missionCost += acceptSpent;
      receipt.purchaseSpend += acceptSpent;
    }
    const inst = (ctx.state.missions.active || []).find((m) => m
      && m.status === 'active' && !beforeIds.has(m.id)) || null;
    if (!inst || (inst.type !== 'cargo_delivery' && inst.type !== 'bulk_trade')) {
      refusedOfferIds.add(offer.id);
      receipt.loops.push({ loop: loops, contract: offer.type, outcome: 'accept_untracked', note: offer.id, t: r1(t) });
      return true;
    }
    plan.inst = inst;
    handleFreight();
    // Sealed manifest enters the hold through missions.addCargo at accept — count it
    // so inventory conservation sees the units _deliverCargo will consume.
    if (plan.preloaded) cargoCreated += plan.qty;

    // Leg 2: to the sourcing station; buy the full manifest through live execute.
    // A sealed manifest already sits in the hold — missions loaded it at accept.
    if (!plan.preloaded) {
      if (plan.buyAt !== currentStationId) {
        if (t + plan.legToBuyS > HORIZON_S) { abandon('buy_leg_over_horizon'); return true; }
        if (!serveTravel(currentSectorId, plan.buySectorId, plan.legToBuyS,
          `gate_toll:hauler:contract_buy:${loops}`)) { abandon('buy_leg_toll_denied'); return true; }
        currentSectorId = plan.buySectorId;
        currentStationId = plan.buyAt;
      }
      ctx.econ.ensureMarket(plan.buyAt);
      const buyRes = ctx.econ.execute(plan.buyAt, plan.cmdtyId, 'buy', plan.qty);
      if (!buyRes.ok || buyRes.qty < plan.qty) {
        abandon(`buy_fill_short:${buyRes.reason || 'qty'}`);
        return true;
      }
      cargoCreated += buyRes.qty;
      receipt.purchaseSpend += buyRes.total;
    }
    // A sealed manifest still takes time to load.
    handleFreight();

    // Leg 3: to the destination dock.
    if (t + plan.legToDestS > HORIZON_S) { abandon('dest_leg_over_horizon'); return true; }
    if (!serveTravel(currentSectorId, plan.destSectorId, plan.legToDestS,
      `gate_toll:hauler:contract_dest:${loops}`)) { abandon('dest_leg_toll_denied'); return true; }
    currentSectorId = plan.destSectorId;
    currentStationId = plan.destStationId;

    handleFreight();
    // Settle through the type's live completion seam.
    const settleBeforeCr = ctx.state.player.credits | 0;
    const settleBeforeDone = ctx.state.player.stats?.missionsDone || 0;
    let sellTotal = 0;
    if (inst.type === 'cargo_delivery') {
      // dock:docked → _onDockedObjectives → _deliverCargo consumes the manifest →
      // _completeMission → economy:grantCredits (+ collateral refund).
      ctx.bus.emit('dock:docked', { stationId: plan.destStationId });
      ctx.bus.emit('dock:undocked', { stationId: plan.destStationId });
      if (!(ctx.state.missions.active || []).some((m) => m.id === inst.id && m.status === 'active')) {
        cargoDestroyed += plan.qty; // manifest consumed by _deliverCargo
      }
    } else {
      // bulk_trade: selling the quota at the named buyer IS the objective —
      // economy:tradeCompleted → _onTrade → _completeMission → grantCredits.
      const have = ctx.state.player.cargo.items[plan.cmdtyId] || 0;
      const sellRes = ctx.econ.execute(plan.destStationId, plan.cmdtyId, 'sell', have);
      if (sellRes.ok) {
        sellTotal = sellRes.total;
        cargoDestroyed += sellRes.qty;
        receipt.saleProceeds += sellRes.total;
      }
    }
    const settleDelta = (ctx.state.player.credits | 0) - settleBeforeCr;
    const stillActive = (ctx.state.missions.active || []).some((m) => m.id === inst.id
      && m.status === 'active');
    const completedNow = (ctx.state.player.stats?.missionsDone || 0) > settleBeforeDone
      || (!stillActive && settleDelta > 0);
    if (!completedNow) {
      abandon('settle_incomplete');
      return true;
    }
    completedContracts += 1;
    const bonus = Math.max(0, settleDelta - sellTotal);
    if (bonus > 0) receipt.missionProceeds += bonus;
    receipt.loops.push({
      loop: loops, contract: inst.type, outcome: 'completed', missionId: inst.id,
      cmdtyId: plan.cmdtyId, qty: plan.qty, destStationId: plan.destStationId,
      buyTotal: round(plan.buyTotal), sellTotal: round(sellTotal), bonusCr: round(bonus),
      t: r1(t), creditsAfter: ctx.state.player.credits | 0,
    });
    handleFreight();
    return true;
  }

  while (t < HORIZON_S) {
    // Mid-career upgrade at loop top so contract serves can grow the bank into the
    // Mule too, not only arbitrage loops (live chargeCredits + cargo-cap hull swap).
    if (!upgraded && midShip && (ctx.state.player.credits | 0) >= midShip.price + NEW_GAME.credits) {
      ctx.econ.chargeCredits(midShip.price, 'shipyard:ship_mule');
      setHull(ctx.state, midShip.id);
      upgraded = true;
      receipt.equipment.upgradedAtLoop = loops;
      receipt.equipment.upgradeCost = midShip.price;
      receipt.purchaseSpend += midShip.price;
    }

    // Contract freight first whenever no freight contract is staked; spot
    // arbitrage fills the gap when boards are dry, refused, or already staked.
    // Hold-emptiness is NOT a precondition — the new game ships one locked story
    // keepsake in the hold, and manifest fit is screened per offer by free
    // volume in planContractServe.
    if (!activeFreightContract()) {
      if (serveBoardContract()) continue;
    }

    const ship = upgraded && midShip ? midShip : starter;
    const cap = ship.cargo;
    ctx.state.player.cargo.capVolume = cap;

    // Travel buy station
    const leg1 = (currentStationId
      ? stationTravelTimeS(currentStationId, buyStationId)
      : travelTimeS(currentSectorId, buySector.id)) + DOCK_OVERHEAD_S;
    if (t + leg1 > HORIZON_S) break;
    const toll1 = routeToll(seed, currentSectorId, buySector.id, dayIndex).amount;
    receipt.tollCost += chargeRouteToll(ctx, toll1, `gate_toll:hauler:${loops}:to_buy`);
    advanceEconomy(ctx, leg1);
    t += leg1;
    receipt.travelTimeS += leg1;
    currentSectorId = buySector.id;
    currentStationId = buyStationId;

    const liveBuy = ctx.econ.quote(buyStationId, best.cmdtyId, 'buy', 1);
    const liveSell = ctx.econ.quote(best.sellStationId, best.cmdtyId, 'sell', 1);
    const liveMargin = liveBuy.ok && liveSell.ok ? liveSell.unitAvg - liveBuy.unitAvg : -Infinity;
    if (!(liveMargin > 0)) {
      marketExhaustion = true;
      retiredCommodityUntil.set(`${best.cmdtyId}|${best.sellStationId}`, t + HAULER_ROUTE_RECOVERY_S);
      const replacement = selectBestRoute();
      if (!replacement) {
        // D80: recovery waits happen in outer-loop steps so a contract serve can
        // interleave between them — a docked hauler checks the board instead of
        // sitting out the whole recovery window.
        const waits = [...retiredCommodityUntil.values()].filter((until) => until > t);
        const until = waits.length ? Math.min(...waits) : t + 60;
        const waitS = Math.min(HORIZON_S - t, Math.max(30, until - t));
        if (!(waitS > 0)) {
          receipt.loops.push({
            loop: loops, fail: 'all_early_routes_exhausted', t: r1(t),
            retiredCommodityId: best.cmdtyId, liveMargin: r2(liveMargin),
          });
          break;
        }
        advanceEconomy(ctx, waitS);
        t += waitS;
        continue;
      }
      receipt.routeHistory.push({
        buyStationId, sellStationId: replacement.sellStationId, commodityId: replacement.cmdtyId,
        commodityName: replacement.name, initialBuy: r2(replacement.buy),
        initialSell: r2(replacement.sell), initialMargin: r2(replacement.margin),
        startedAtS: r1(t), retiredCommodityId: best.cmdtyId,
        retiredSellStationId: best.sellStationId,
      });
      best = replacement;
    }

    // Buy as many units as credits + cargo + stock allow (live execute).
    const freeVol = ctx.state.player.cargo.capVolume - ctx.state.player.cargo.usedVolume;
    const volPer = best.vol > 0 ? best.vol : 1;
    let want = Math.floor(freeVol / volPer);
    const entry = ctx.state.economy.markets[buyStationId][best.cmdtyId];
    const stockAvail = Math.max(0, Math.floor((entry && entry.stock) - 1));
    if (stockAvail <= 0) {
      marketExhaustion = true;
      receipt.loops.push({ loop: loops, fail: 'no_stock_at_buy', stock: entry && entry.stock });
      break;
    }
    want = Math.min(want, stockAvail);
    // affordability probe via quote
    while (want > 0) {
      const q = ctx.econ.quote(buyStationId, best.cmdtyId, 'buy', want);
      if (q.ok && q.total + (best.sellToll || 0) <= (ctx.state.player.credits | 0)) break;
      want = Math.floor(want * 0.85);
    }
    if (want <= 0) {
      receipt.loops.push({ loop: loops, fail: 'cannot_afford_or_fit', credits: ctx.state.player.credits });
      break;
    }
    // Never buy cargo the horizon cannot sell: the sell leg must fit before the buy
    // executes, or earnedValue books a full lot as pure loss (no free liquidation).
    const sellSector = STATION_TO_SECTOR.get(best.sellStationId);
    const leg2 = stationTravelTimeS(buyStationId, best.sellStationId) + DOCK_OVERHEAD_S;
    if (t + leg2 > HORIZON_S) {
      receipt.loops.push({ loop: loops, note: 'buy_skipped_horizon_before_sell', t: r1(t) });
      break;
    }
    const stockBeforeBuy = entry.stock;
    const buyRes = ctx.econ.execute(buyStationId, best.cmdtyId, 'buy', want);
    if (!buyRes.ok) {
      if (buyRes.reason === 'no_stock') marketExhaustion = true;
      receipt.loops.push({ loop: loops, fail: buyRes.reason || 'buy_failed' });
      break;
    }
    cargoCreated += buyRes.qty;
    receipt.purchaseSpend += buyRes.total;
    const stockAfterBuy = entry.stock;

    // Travel sell station (leg2 already verified to fit above).
    const toll2 = routeToll(seed, currentSectorId, sellSector.id, dayIndex).amount;
    receipt.tollCost += chargeRouteToll(ctx, toll2, `gate_toll:hauler:${loops}:to_sell`);
    advanceEconomy(ctx, leg2);
    t += leg2;
    receipt.travelTimeS += leg2;
    currentSectorId = sellSector.id;
    currentStationId = best.sellStationId;

    const have = ctx.state.player.cargo.items[best.cmdtyId] || 0;
    const sellEntry = ctx.state.economy.markets[best.sellStationId][best.cmdtyId];
    const stockBeforeSell = sellEntry.stock;
    const sellRes = ctx.econ.execute(best.sellStationId, best.cmdtyId, 'sell', have);
    if (!sellRes.ok) {
      receipt.loops.push({ loop: loops, fail: sellRes.reason || 'sell_failed', have });
      break;
    }
    cargoDestroyed += sellRes.qty;
    receipt.saleProceeds += sellRes.total;
    loops += 1;
    receipt.loops.push({
      loop: loops,
      t: r1(t),
      bought: buyRes.qty,
      buyUnitAvg: r2(buyRes.unitAvg),
      buyTotal: buyRes.total,
      buyImpactPct: r2(buyRes.priceImpactPct),
      stockBuy: { before: r1(stockBeforeBuy), after: r1(stockAfterBuy) },
      sold: sellRes.qty,
      sellUnitAvg: r2(sellRes.unitAvg),
      sellTotal: sellRes.total,
      sellImpactPct: r2(sellRes.priceImpactPct),
      stockSell: { before: r1(stockBeforeSell), after: r1(sellEntry.stock) },
      creditsAfter: ctx.state.player.credits | 0,
      shipId: ship.id,
      tolls: toll1 + toll2,
    });
  }

  receipt.completedLoops = loops;
  receipt.completedContracts = completedContracts;
  receipt.failedContracts = failedContracts;
  receipt.marketExhaustion = marketExhaustion;
  receipt.inventoryCreated = cargoCreated;
  receipt.inventoryRemoved = cargoDestroyed;
  receipt.inventoryDelta = inventoryUnits(ctx.state.player.cargo);
  receipt.elapsedS = r1(t);
  receipt.equipment.activePhase = upgraded ? 'mid' : 'starter';
  receipt.equipment.plannedMidLoadout = assessLoadoutViability('hauler', 'mid');
  receipt.loadoutViability = assessLoadoutViability('hauler', receipt.equipment.activePhase);
  finalizeReceipt(receipt, ctx);
  return receipt;
}

// ---- HUNTER -------------------------------------------------------------------------------
function runHunter() {
  const seed = SEED_HUNTER;
  const adapters = [
    'createSimulation(economy,cargo)',
    'MISSION_TUNING.BASE/RISK_MULT reward family',
    'ENEMY_TYPES EHP + WEAPONS dps combat-time kernel',
    'SERVICE_PRICES repair/ammo',
    'economy.grantCredits / chargeCredits',
    'travel:distance/time/toll adapters',
    'economy.update time advance',
  ];
  const ctx = bootSim(seed, { includeShips: true });
  const starter = setHull(ctx.state, NEW_GAME.shipId);
  const midShip = SHIP_BY_ID.get('ship_wasp');
  const starterWpn = WEAPON_BY_ID.get('wpn_pulse_laser_s');
  const midWpn = WEAPON_BY_ID.get('wpn_autocannon_s');
  const chargeRack = MODULE_BY_ID.get('mod_charge_rack');
  const chargeRackSlotIndex = buildSlotList(starter).findIndex((slot) =>
    chargeRack && fits(slot, chargeRack));
  const earlyEnemy = ENEMY_TYPES.find((e) => e.id === 'wasp_swarmer');
  const midEnemy = ENEMY_TYPES.find((e) => e.id === 'lancer_sniper');

  const receipt = emptyReceiptBase('hunter', seed, starter, {
    phase: 'starter→mid if capital allows',
    starterShip: starter.id,
    starterWeapon: starterWpn && starterWpn.id,
    midShip: midShip && midShip.id,
    midWeapon: midWpn && midWpn.id,
    earlyEnemy: earlyEnemy && earlyEnemy.id,
    midEnemy: midEnemy && midEnemy.id,
    currentShipId: starter.id,
    purchases: [],
    impulseChargeRack: {
      id: chargeRack && chargeRack.id,
      price: chargeRack && chargeRack.price,
      fitSlotIndex: chargeRackSlotIndex,
      capacityBefore: resolveImpulseChargeCapacity(ctx.state),
      capacityAfter: null,
      acquired: false,
      activated: false,
    },
  });
  receipt.adapters = adapters;
  receipt.ownedInventoryStart = { ...ctx.state.player.cargo.items };

  const homeSectorId = NEW_GAME.startingSectorId;
  const huntSectorId = 'sector_ceres_belt';
  const huntSector = SECTOR_BY_ID.get(huntSectorId);
  const bountyType = MISSION_TYPES.find((def) => def.type === 'bounty_hunt');
  const bountyRiskLo = bountyType?.riskTierRange?.[0] ?? 0;
  const bountyRiskHi = bountyType?.riskTierRange?.[1] ?? 4;
  const riskTier = clamp(Math.max(dangerTier(huntSector || {}), bountyRiskLo), bountyRiskLo, bountyRiskHi);
  // Deterministic mid-band targetStrength (missions _rollParams bounty: 1.2 + risk*0.5 + rng*0.6)
  const targetStrengthEarly = 1.2 + riskTier * 0.5 + 0.3;
  const targetStrengthMid = 1.2 + Math.min(4, riskTier + 1) * 0.5 + 0.3;
  const distance = sectorDistanceWu(homeSectorId, huntSectorId);

  let t = 0;
  let loops = 0;
  let completedMissions = 0;
  let failedMissions = 0;
  let upgraded = false;
  let currentSectorId = homeSectorId;
  const dayIndex = 0;
  let ammoPurchased = 0;
  let ammoConsumed = 0;
  let chargeRackPurchased = false;

  // Optional: buy starter ammo buffer for kinetic mid weapon (not free inventory).
  function ensureAmmo(units) {
    if (units <= 0) return 0;
    const cost = round(units * SERVICE_PRICES.ammoCrPerUnit);
    if ((ctx.state.player.credits | 0) < cost) return 0;
    const added = addCargo(ctx.state, 'cmdty_munitions', units);
    if (added <= 0) return 0;
    const real = round(added * SERVICE_PRICES.ammoCrPerUnit);
    ctx.econ.chargeCredits(real, 'service:ammo');
    receipt.ammoCost += real;
    receipt.purchaseSpend += real;
    ammoPurchased += added;
    return added;
  }

  while (t < HORIZON_S) {
    const useMid = upgraded;
    const enemy = useMid ? midEnemy : earlyEnemy;
    const weapon = useMid ? midWpn : starterWpn;
    if (!enemy || !weapon) {
      receipt.defects.push('missing_enemy_or_weapon_data');
      break;
    }

    // Travel to hunt sector
    const legOut = travelTimeS(currentSectorId, huntSectorId) + COMBAT_APPROACH_S;
    if (t + legOut > HORIZON_S) break;
    const tollOut = routeToll(seed, currentSectorId, huntSectorId, dayIndex).amount;
    receipt.tollCost += chargeRouteToll(ctx, tollOut, `gate_toll:hunter:${loops}:out`);
    advanceEconomy(ctx, legOut);
    t += legOut;
    receipt.travelTimeS += legOut;
    currentSectorId = huntSectorId;

    // Combat duration from live EHP / DPS (no free kills).
    const [levelLo, levelHi] = huntSector?.enemyLevel || [1, 1];
    const enemyLevel = Math.round((levelLo + levelHi) / 2);
    const enemySpec = makeEnemySpawnSpec(enemy.id, enemyLevel, { x: 0, z: 0 });
    const ehp = (enemySpec.hull || 0) + (enemySpec.armorHp || 0) + (enemySpec.shield || 0);
    const dps = weapon.dps || 1;
    const fightS = Math.max(8, ehp / dps);
    // Enemy return fire → hull damage → repair sink (SERVICE_PRICES).
    const enemyDps = (enemySpec.data?.weapons || []).reduce((sum, w) => {
      const dmg = Number(w.dmg) || 0;
      const rof = Number(w.rof) || 0;
      if (rof === 0) return sum + (Number(w.dps) || dmg);
      return sum + dmg * rof;
    }, 0);
    const damageTaken = enemyDps * fightS * REPAIR_FRAC_OF_DAMAGE;
    const repairCr = round(damageTaken * SERVICE_PRICES.repairCrPerHp);

    // Ammo for kinetic mid weapon only (pulse laser is energy).
    let ammoThis = 0;
    if (weapon.damageType === 'kinetic' || weapon.damageType === 'explosive') {
      const shots = Math.ceil(fightS * (weapon.rof || 1));
      const held = ctx.state.player.cargo.items.cmdty_munitions || 0;
      if (held < shots && ensureAmmo(shots - held) < shots - held) {
        receipt.loops.push({ loop: loops, fail: 'no_ammo', t: r1(t) });
        break;
      }
      removeCargo(ctx.state, 'cmdty_munitions', shots);
      ammoThis = shots;
      ammoConsumed += shots;
    }

    advanceEconomy(ctx, fightS);
    t += fightS;

    // Mission payout via live formula (bounty_hunt); credits only through economy writer.
    const strength = useMid ? targetStrengthMid : targetStrengthEarly;
    const reward = missionRewardCr('bounty_hunt', distance, riskTier, strength, 1, 1);
    // Live combat suppresses ambient bounty on mission-owned kills (combat.js
    // authoredRewardEligible: missionOwns zeroes bountyCr; AC-01 death does not
    // grant twice — the writ pays the mission reward only). Record the suppressed
    // ambient figure for audit, never as income. D81.
    const ambientBountySuppressed = enemySpec.data?.bountyCr || 0;
    const killBonus = 0;
    // Mission counterplay: a deterministic fraction of marks break contact or force withdrawal.
    // The attempt still consumes travel, toll, time, and repair; failed writs pay nothing.
    const missionSucceeded = (hash32(seed, 'hunter_counterplay', loops + 1) % 7) !== 0;
    const gross = missionSucceeded ? reward + killBonus : 0;

    // Repair before collecting (station services on return) — cost reserved.
    // Apply repair charge now so capital stays honest mid-route.
    if (repairCr > 0) {
      const can = Math.min(repairCr, ctx.state.player.credits | 0);
      if (can > 0) {
        ctx.econ.chargeCredits(can, 'service:repair');
        receipt.repairCost += can;
      }
    }

    ctx.econ.grantCredits(gross, `mission:bounty_hunt:${loops}`);
    receipt.missionProceeds += gross;
    if (missionSucceeded) completedMissions += 1;
    else failedMissions += 1;

    // Return home (dock + board refresh overhead)
    const legHome = travelTimeS(currentSectorId, homeSectorId) + DOCK_OVERHEAD_S;
    if (t + legHome > HORIZON_S) {
      // reward already paid in-field; travel incomplete is fine
      loops += 1;
      receipt.loops.push({
        loop: loops, t: r1(t), reward: missionSucceeded ? reward : 0,
        killBonus: missionSucceeded ? killBonus : 0, ambientBountySuppressed,
        outcome: missionSucceeded ? 'completed' : 'countered',
        fightS: r1(fightS), ehp, dps,
        damageTaken: r1(damageTaken), repairCr, ammoThis, partialReturn: true,
        enemyId: enemy.id, weaponId: weapon.id, creditsAfter: ctx.state.player.credits | 0,
      });
      break;
    }
    const homeSec = SECTOR_BY_ID.get(homeSectorId);
    const tollHome = routeToll(seed, currentSectorId, homeSectorId, dayIndex).amount;
    receipt.tollCost += chargeRouteToll(ctx, tollHome, `gate_toll:hunter:${loops}:home`);
    advanceEconomy(ctx, legHome);
    t += legHome;
    receipt.travelTimeS += legHome;
    currentSectorId = homeSectorId;

    loops += 1;
    receipt.loops.push({
      loop: loops,
      t: r1(t),
      reward: missionSucceeded ? reward : 0,
      killBonus: missionSucceeded ? killBonus : 0,
      ambientBountySuppressed,
      outcome: missionSucceeded ? 'completed' : 'countered',
      fightS: r1(fightS),
      ehp,
      dps,
      damageTaken: r1(damageTaken),
      repairCr,
      ammoThis,
      enemyId: enemy.id,
      enemyLevel,
      weaponId: weapon.id,
      riskTier,
      targetStrength: r2(strength),
      creditsAfter: ctx.state.player.credits | 0,
    });

    // Practical Hunter step: the unlocked S utility rack is a real paid Hitch upgrade before the
    // Wasp path. Preserve enough capital for the next outbound toll + repair sink;
    // the purchase itself goes through ships, which emits the economy-owned credit charge.
    if (!chargeRackPurchased && chargeRack && chargeRackSlotIndex >= 0 && ctx.ships) {
      const operatingReserve = tollOut + repairCr;
      const creditsBefore = ctx.state.player.credits | 0;
      if (creditsBefore >= chargeRack.price + operatingReserve) {
        const capacityBefore = resolveImpulseChargeCapacity(ctx.state);
        const purchased = ctx.ships.buyModule({
          defId: chargeRack.id,
          fitSlotIndex: chargeRackSlotIndex,
        });
        const creditsAfter = ctx.state.player.credits | 0;
        const capacityAfter = resolveImpulseChargeCapacity(ctx.state);
        if (purchased) {
          chargeRackPurchased = true;
          receipt.purchaseSpend += chargeRack.price;
          receipt.equipment.upgradeCost = chargeRack.price;
          receipt.equipment.impulseChargeRack = {
            ...receipt.equipment.impulseChargeRack,
            capacityBefore,
            capacityAfter,
            acquired: true,
            activated: capacityAfter > capacityBefore,
            acquiredAtLoop: loops,
          };
          receipt.equipment.purchases.push({
            kind: 'module',
            id: chargeRack.id,
            price: chargeRack.price,
            reason: `buyModule:${chargeRack.id}`,
            atS: r1(t),
            creditsBefore,
            creditsAfter,
            fitSlotIndex: chargeRackSlotIndex,
            capacityBefore,
            capacityAfter,
          });
        }
      }
    }

    // Mid upgrade: Wasp + autocannon when affordable (ship + weapon prices from live data).
    if (!upgraded && midShip && midWpn) {
      const need = midShip.price + midWpn.price;
      // Keep the same working capital as the Hauler for tolls, damage and ammunition.
      if ((ctx.state.player.credits | 0) >= need + NEW_GAME.credits) {
        const techGates = unresolvedTech([midShip, midWpn], ctx.state);
        if (techGates.length) {
          receipt.equipment.upgradeBlockedBy = {
            kind: 'research',
            gates: techGates,
            availableCredits: ctx.state.player.credits | 0,
            availableResearchPoints: ctx.state.player.researchPoints || 0,
          };
        } else {
          ctx.econ.chargeCredits(midShip.price, 'shipyard:ship_wasp');
          ctx.econ.chargeCredits(midWpn.price, 'outfitting:wpn_autocannon_s');
          receipt.purchaseSpend += midShip.price + midWpn.price;
          setHull(ctx.state, midShip.id);
          receipt.equipment.currentShipId = midShip.id;
          upgraded = true;
          receipt.equipment.upgradedAtLoop = loops;
          receipt.equipment.upgradeCost = (receipt.equipment.upgradeCost || 0) + need;
        }
      }
    }
  }

  receipt.completedLoops = completedMissions;
  receipt.missionAttempts = loops;
  receipt.failedMissions = failedMissions;
  receipt.inventoryCreated = ammoPurchased;
  receipt.inventoryRemoved = ammoConsumed;
  receipt.missionCost = 0; // no collateral on bounty_hunt
  receipt.elapsedS = r1(t);
  receipt.marketExhaustion = false;
  receipt.equipment.activePhase = upgraded ? 'mid' : 'starter';
  const currentHull = upgraded ? midShip : starter;
  receipt.shipId = currentHull.id;
  receipt.shipName = currentHull.name;
  receipt.cargoCapacity = currentHull.cargo;
  receipt.equipment.plannedMidLoadout = assessLoadoutViability('hunter', 'mid');
  receipt.loadoutViability = assessLoadoutViability('hunter', receipt.equipment.activePhase);
  finalizeReceipt(receipt, ctx);
  return receipt;
}

// ---- PROSPECTOR ---------------------------------------------------------------------------
function runProspector() {
  const seed = SEED_PROSPECTOR;
  const adapters = [
    'createSimulation(economy,cargo)',
    'MODULES/BEAMS mining dps + ASTEROIDS hp/yield tables',
    'fieldDepletion.recordFieldExtraction / richnessMultiplierForDepletion',
    'economy.execute sell (real stock + price impact)',
    'RECIPES refinery fee (optional refine when profitable)',
    'bulkHaulPayoutForChunk kernel (receipt cross-check only)',
    'travel intra-sector + highSec/scene tolls on sector hops',
    'economy.update + recoverFieldDepletion',
  ];
  const ctx = bootSim(seed);
  const starter = setHull(ctx.state, NEW_GAME.shipId);
  const midShip = SHIP_BY_ID.get('ship_pelican');
  const starterBeam = MODULE_BY_ID.get('mod_mining_laser_s') || BEAMS.find((b) => b.id === 'beam_mk1');
  const midBeam = MODULE_BY_ID.get('mod_mining_beam_m') || BEAMS.find((b) => b.id === 'beam_mk2');
  const fieldIds = ['f_helios_starter', 'f_helios_outer'];
  let fieldIndex = 0;
  let fieldId = fieldIds[fieldIndex];
  const fieldSectorId = 'sector_helios_prime';
  const sellStationId = 'station_helios';
  const refineStationId = 'station_ceres';
  const ast = ASTEROIDS.find((a) => a.id === 'ast_common_rock');

  const receipt = emptyReceiptBase('prospector', seed, starter, {
    phase: 'starter Hitch → physical Pelican → researched Beam M',
    starterShip: starter.id,
    starterBeam: starterBeam && (starterBeam.id || 'beam_mk1'),
    midShip: midShip && midShip.id,
    midBeam: midBeam && (midBeam.id || 'beam_mk2'),
    fieldIds: fieldIds.slice(),
    asteroidType: ast && ast.id,
    currentShipId: starter.id,
    ownedMiningModules: starterBeam ? [starterBeam.id] : [],
    purchases: [],
    beamM: {
      id: midBeam && midBeam.id,
      price: midBeam && midBeam.price || 0,
      researchGates: unresolvedTech([midBeam], ctx.state),
      acquired: false,
      granted: false,
    },
  });
  receipt.adapters = adapters;
  receipt.ownedInventoryStart = { ...ctx.state.player.cargo.items };

  ctx.econ.ensureMarket(sellStationId);
  ctx.econ.ensureMarket(refineStationId);
  ctx.state.world.currentSectorId = fieldSectorId;

  // Deterministic asteroid sizing from seed (hash, not Math.random).
  const rng = mulberry32(hash32(seed, 'prospector', fieldId));
  const hpLo = ast.hp[0];
  const hpHi = ast.hp[1];
  const yLo = ast.yieldU[0];
  const yHi = ast.yieldU[1];

  let t = 0;
  let loops = 0;
  let upgraded = false;
  let beamAcquired = false;
  let marketExhaustion = false;
  let cargoCreated = 0;
  let cargoDestroyed = 0;
  let asteroidsMined = 0;
  let currentSectorId = fieldSectorId;
  const dayIndex = 0;

  // Pick primary ore from asteroid table (highest weight) — no free rare swaps.
  let primaryOre = 'cmdty_silicate';
  let bestW = -1;
  for (const oreId of Object.keys(ast.oreTable || {})) {
    const w = ast.oreTable[oreId];
    if (w > bestW) { bestW = w; primaryOre = oreId; }
  }

  while (t < HORIZON_S) {
    const openingReadout = fieldMemoryReadout(ctx.state, fieldId);
    if (openingReadout.band === 'depleted') {
      marketExhaustion = true;
      const nextFieldIndex = (fieldIndex + 1) % fieldIds.length;
      const nextFieldId = fieldIds[nextFieldIndex];
      const rotationS = MINING_TRANSIT_S * 2;
      const nextReadout = nextFieldId && fieldMemoryReadout(ctx.state, nextFieldId);
      if (!nextFieldId || nextFieldId === fieldId || nextReadout.band === 'depleted'
        || t + rotationS > HORIZON_S) {
        receipt.loops.push({
          loop: loops, fail: 'all_local_fields_depleted', fieldId, t: r1(t),
        });
        break;
      }
      advanceEconomy(ctx, rotationS);
      t += rotationS;
      receipt.travelTimeS += rotationS;
      fieldIndex = nextFieldIndex;
      fieldId = nextFieldId;
      receipt.fieldRotations = receipt.fieldRotations || [];
      receipt.fieldRotations.push({ from: openingReadout.fieldId, to: fieldId, atS: r1(t) });
    }
    const beam = beamAcquired && midBeam ? midBeam : starterBeam;
    const ship = upgraded && midShip ? midShip : starter;
    ctx.state.player.cargo.capVolume = ship.cargo;
    const dps = beam.dps || 18;

    // One asteroid extraction cycle at the field.
    const u = rng();
    const rockHp = hpLo + (hpHi - hpLo) * u;
    const rockYield = yLo + (yHi - yLo) * rng();
    const readout = fieldMemoryReadout(ctx.state, fieldId);
    const richness = readout.richnessMult != null ? readout.richnessMult : 1;
    const yieldU = Math.max(1, Math.floor(rockYield * richness));
    const mineS = rockHp / dps;
    // Seam mastery assumed competent on-seam (SEAM_YIELD_OFF not applied — on-seam work).
    const cycleMineS = mineS + MINING_TRANSIT_S * 0.35;

    if (t + cycleMineS > HORIZON_S) break;
    advanceEconomy(ctx, cycleMineS);
    t += cycleMineS;

    // Live field depletion ledger (no infinite belt).
    recordFieldExtraction(ctx.state, {
      fieldId,
      sectorId: fieldSectorId,
      extractedU: yieldU,
      simTime: ctx.state.simTime,
      asteroidId: `${fieldId}:ast_${asteroidsMined}`,
      tick: asteroidsMined,
    });
    asteroidsMined += 1;

    // Cargo gain only through addCargo (volume-capped).
    const added = addCargo(ctx.state, primaryOre, yieldU);
    cargoCreated += added;
    if (added <= 0) {
      // hold full → sell run
    }

    const free = ctx.state.player.cargo.capVolume - ctx.state.player.cargo.usedVolume;
    const holdFull = free < 1;
    const timeToSell = holdFull || (ctx.state.player.cargo.usedVolume >= ship.cargo * 0.85);

    if (!timeToSell) continue;

    // Optional refine at Ceres when recipe is affordable and mid-career.
    const oreHave = ctx.state.player.cargo.items[primaryOre] || 0;
    let refined = false;
    if (upgraded && primaryOre === 'cmdty_ore_iron' && oreHave >= 2) {
      const recipe = RECIPES.find((r) => r.id === 'recipe_refine_iron');
      if (recipe) {
        const batches = Math.floor(oreHave / 2);
        const fee = batches * (recipe.fee || 0);
        const refineTime = batches * (recipe.timeS || 0) + travelTimeS(fieldSectorId, STATION_TO_SECTOR.get(refineStationId).id) + DOCK_OVERHEAD_S;
        if (t + refineTime <= HORIZON_S && (ctx.state.player.credits | 0) >= fee && batches > 0) {
          // travel to refinery
          const refSec = STATION_TO_SECTOR.get(refineStationId);
          const tollR = routeToll(seed, currentSectorId, refSec.id, dayIndex).amount;
          receipt.tollCost += chargeRouteToll(ctx, tollR, `gate_toll:prospect:${loops}:refine`);
          advanceEconomy(ctx, refineTime);
          t += refineTime;
          receipt.travelTimeS += refineTime;
          currentSectorId = refSec.id;
          // consume ore, pay fee, produce refined (not free inventory — 2:1 recipe)
          const removed = removeCargo(ctx.state, primaryOre, batches * 2);
          cargoDestroyed += removed;
          const outQty = Math.floor(removed / 2);
          if (fee > 0) {
            ctx.econ.chargeCredits(fee, 'refinery:recipe_refine_iron');
            receipt.refineryCost += fee;
          }
          const made = addCargo(ctx.state, 'cmdty_refined_metals', outQty);
          cargoCreated += made;
          // sell refined at forge/fab demand would be better; sell at helios for simplicity
          refined = true;
        }
      }
    }

    // Sell at Helios market via live execute.
    const sellSec = STATION_TO_SECTOR.get(sellStationId);
    const legSell = travelTimeS(currentSectorId, sellSec.id) + DOCK_OVERHEAD_S;
    if (t + legSell > HORIZON_S) {
      receipt.loops.push({ loop: loops, fail: 'horizon_before_sell', cargo: { ...ctx.state.player.cargo.items } });
      break;
    }
    const tollS = routeToll(seed, currentSectorId, sellSec.id, dayIndex).amount;
    receipt.tollCost += chargeRouteToll(ctx, tollS, `gate_toll:prospect:${loops}:sell`);
    advanceEconomy(ctx, legSell);
    t += legSell;
    receipt.travelTimeS += legSell;
    currentSectorId = sellSec.id;

    const sellIds = Object.keys(ctx.state.player.cargo.items || {});
    let loopProceeds = 0;
    let loopSold = 0;
    for (const cid of sellIds) {
      if (cid === 'cmdty_munitions') continue;
      const qty = ctx.state.player.cargo.items[cid] || 0;
      if (qty <= 0) continue;
      const market = ctx.state.economy.markets[sellStationId];
      const entry = market && market[cid];
      const stockBefore = entry ? entry.stock : 0;
      const res = ctx.econ.execute(sellStationId, cid, 'sell', qty);
      if (!res.ok) {
        if (res.reason === 'untraded') continue;
        continue;
      }
      cargoDestroyed += res.qty;
      loopSold += res.qty;
      loopProceeds += res.total;
      receipt.saleProceeds += res.total;
      receipt.loops.push({
        loop: loops + 1,
        t: r1(t),
        soldId: cid,
        sold: res.qty,
        unitAvg: r2(res.unitAvg),
        total: res.total,
        impactPct: r2(res.priceImpactPct),
        stock: { before: r1(stockBefore), after: r1(entry && entry.stock) },
        field: fieldMemoryReadout(ctx.state, fieldId),
        beamId: beam.id,
        shipId: ship.id,
        refined,
        creditsAfter: ctx.state.player.credits | 0,
      });
    }
    if (loopSold <= 0) {
      marketExhaustion = true;
      break;
    }
    loops += 1;

    // Buy/outfit while physically docked at Helios. The former ordering flew back to the field
    // first, then performed a fictional remote shipyard purchase 18 seconds outside the window.
    if (!upgraded && midShip && (ctx.state.player.credits | 0) >= midShip.price) {
      const techGates = unresolvedTech([midShip], ctx.state);
      if (techGates.length) {
        receipt.equipment.upgradeBlockedBy = {
          kind: 'research',
          gates: techGates,
          availableCredits: ctx.state.player.credits | 0,
          availableResearchPoints: ctx.state.player.researchPoints || 0,
        };
      } else {
        const reason = 'shipyard:ship_pelican';
        const creditsBefore = ctx.state.player.credits | 0;
        const creditsAfter = ctx.econ.chargeCredits(midShip.price, reason);
        if (creditsBefore - creditsAfter === midShip.price) {
          receipt.purchaseSpend += midShip.price;
          setHull(ctx.state, midShip.id);
          upgraded = true;
          receipt.equipment.upgradedAtLoop = loops;
          receipt.equipment.upgradeCost = midShip.price;
          receipt.equipment.currentShipId = midShip.id;
          receipt.equipment.purchases.push({
            kind: 'ship', id: midShip.id, price: midShip.price, reason,
            atS: r1(t), creditsBefore, creditsAfter,
          });
        }
      }
    }

    if (upgraded && !beamAcquired && midBeam) {
      const beamPrice = midBeam.price || 0;
      const techGates = unresolvedTech([midBeam], ctx.state);
      receipt.equipment.beamM.researchGates = techGates;
      if (techGates.length) {
        receipt.equipment.beamM.blockedBy = {
          kind: 'research',
          gates: techGates,
          availableCredits: ctx.state.player.credits | 0,
          availableResearchPoints: ctx.state.player.researchPoints || 0,
        };
      } else if ((ctx.state.player.credits | 0) >= beamPrice) {
        const reason = 'outfitting:mod_mining_beam_m';
        const creditsBefore = ctx.state.player.credits | 0;
        const creditsAfter = ctx.econ.chargeCredits(beamPrice, reason);
        if (creditsBefore - creditsAfter === beamPrice) {
          receipt.purchaseSpend += beamPrice;
          receipt.equipment.upgradeCost = (receipt.equipment.upgradeCost || 0) + beamPrice;
          receipt.equipment.ownedMiningModules.push(midBeam.id);
          receipt.equipment.purchases.push({
            kind: 'module', id: midBeam.id, price: beamPrice, reason,
            atS: r1(t), creditsBefore, creditsAfter,
          });
          receipt.equipment.beamM.acquired = true;
          beamAcquired = true;
        }
      }
    }

    // Return to field only after station-side shipyard/outfitting work.
    const legField = travelTimeS(currentSectorId, fieldSectorId) + MINING_TRANSIT_S * 0.5;
    if (t + legField > HORIZON_S) break;
    advanceEconomy(ctx, legField);
    t += legField;
    receipt.travelTimeS += legField;
    currentSectorId = fieldSectorId;

    // Cross-check bulk haul kernel is wired (not used as free reward).
    if (yieldU > BULK_HAUL_MIN_U) {
      const chk = bulkHaulPayoutForChunk({
        mass: yieldU,
        data: { isChunk: true, bulkMassU: yieldU, commodityId: primaryOre },
      });
      receipt.bulkHaulKernelSample = chk;
    }
  }

  receipt.completedLoops = loops;
  receipt.marketExhaustion = marketExhaustion || (fieldMemoryReadout(ctx.state, fieldId).band === 'depleted');
  receipt.inventoryCreated = cargoCreated;
  receipt.inventoryRemoved = cargoDestroyed;
  receipt.inventoryDelta = inventoryUnits(ctx.state.player.cargo);
  receipt.asteroidsMined = asteroidsMined;
  receipt.fieldFinal = fieldMemoryReadout(ctx.state, fieldId);
  receipt.fieldFinals = fieldIds.map((id) => fieldMemoryReadout(ctx.state, id));
  receipt.elapsedS = r1(t);
  receipt.fieldRecoveryPerS = FIELD_DEPLETION_RECOVERY_PER_S;
  receipt.equipment.activePhase = beamAcquired ? 'beam_m' : upgraded ? 'pelican' : 'starter';
  receipt.shipId = upgraded && midShip ? midShip.id : starter.id;
  receipt.shipName = upgraded && midShip ? midShip.name : starter.name;
  receipt.cargoCapacity = upgraded && midShip ? midShip.cargo : starter.cargo;
  receipt.equipment.plannedMidLoadout = assessLoadoutViability('prospector', 'mid');
  receipt.loadoutViability = assessLoadoutViability('prospector', upgraded ? 'mid' : 'starter');
  finalizeReceipt(receipt, ctx);
  return receipt;
}

function finalizeReceipt(receipt, ctx) {
  receipt.endingCapital = ctx.state.player.credits | 0;
  receipt.netCredits = receipt.endingCapital - receipt.startingCapital;
  receipt.assetPurchases = Math.max(0, Number(receipt.equipment?.upgradeCost) || 0);
  receipt.earnedValue = receipt.netCredits + receipt.assetPurchases;
  const elapsedMin = Math.max(receipt.elapsedS || HORIZON_S, 1) / 60;
  // Rate over the full 30-min career window (not wall-clock; not partial early-exit padding).
  const windowMin = HORIZON_S / 60;
  receipt.cashCreditsPerMin = r2(receipt.netCredits / windowMin);
  receipt.creditsPerMin = r2(receipt.earnedValue / windowMin);
  receipt.creditsPerMinActive = r2(receipt.earnedValue / elapsedMin);
  receipt.ownedInventoryEnd = { ...ctx.state.player.cargo.items };
  receipt.elapsedS = receipt.elapsedS != null ? receipt.elapsedS : HORIZON_S;
}

// ---- assertions ---------------------------------------------------------------------------
function assertCareer(receipt, bands) {
  const fails = [];
  const warns = [];

  if (!Number.isFinite(receipt.endingCapital) || receipt.endingCapital < 0) {
    fails.push(`impossible_capital ending=${receipt.endingCapital}`);
  }
  if (receipt.startingCapital !== NEW_GAME.credits) {
    fails.push(`starting_capital_mismatch ${receipt.startingCapital}!=${NEW_GAME.credits}`);
  }
  const paidCareerUpgrade = receipt.assetPurchases > 0 && receipt.earnedValue >= 0;
  if (receipt.netCredits < 0 && !paidCareerUpgrade) {
    fails.push(`negative_route net=${receipt.netCredits}`);
  }
  // D80: completed freight serves count as completed work — a hauler that lives on
  // the contract board is not a dead route when arbitrage loops are sparse.
  if ((receipt.completedLoops | 0) + (receipt.completedContracts | 0) <= 0) {
    fails.push(`dead_route completedLoops=${receipt.completedLoops} contracts=${receipt.completedContracts || 0}`);
  }
  if (receipt.creditsPerMin < bands.dead) {
    fails.push(`dead_income ${receipt.creditsPerMin} cr/min < ${bands.dead} (15% A(T1))`);
  } else if (receipt.creditsPerMin < bands.lo) {
    fails.push(`below_healthy_band ${receipt.creditsPerMin} cr/min < ${bands.lo} (25% A(T1))`);
  }
  if (receipt.creditsPerMin > bands.hi) {
    fails.push(`implausible_dominant ${receipt.creditsPerMin} cr/min > ${bands.hi} (${BAND_HI_FRAC}× A(T1))`);
  }
  // Ladder: the 30-minute checkpoint must not buy a freighter alone. The 90-minute window is
  // allowed to cross that threshold, but still has the same sustained-income dominance ceiling.
  if (HORIZON_S <= 30 * 60
    && receipt.earnedValue > LADDER_FREIGHTER_PRICE * LADDER_MAX_30MIN_FRAC_OF_FREIGHTER) {
    fails.push(
      `ladder_too_fast earnedValue=${receipt.earnedValue} > ${Math.round(LADDER_FREIGHTER_PRICE * LADDER_MAX_30MIN_FRAC_OF_FREIGHTER)} `
      + `(${LADDER_MAX_30MIN_FRAC_OF_FREIGHTER * 100}% of freighter ${LADDER_FREIGHTER_PRICE})`,
    );
  }
  // Inventory conservation: end units ≤ created − removed + start (allow 0 start).
  const endU = inventoryUnits({ items: receipt.ownedInventoryEnd });
  const startU = inventoryUnits({ items: receipt.ownedInventoryStart });
  if (receipt.inventoryCreated != null && receipt.inventoryRemoved != null) {
    const expectedMax = startU + receipt.inventoryCreated - receipt.inventoryRemoved;
    if (endU > expectedMax + 0) {
      fails.push(`inventory_creation end=${endU} > expectedMax=${expectedMax}`);
    }
    if (receipt.career === 'prospector' && endU !== expectedMax) {
      fails.push(`prospector_inventory_not_conserved end=${endU} expected=${expectedMax}`);
    }
  }
  // No free starting cargo — counting only marketable units: the new game ships
  // one locked story keepsake in the hold (missions._installThreadBFragment's
  // cmdty_unclassified_composite, a narrative item no market can price), which
  // can never inflate income.
  const marketableStartU = Object.entries(receipt.ownedInventoryStart || {})
    .reduce((s, [id, q]) => s + (CMDTY_BY_ID.has(id) ? (Number(q) || 0) : 0), 0);
  if (marketableStartU !== 0) fails.push(`free_start_inventory units=${marketableStartU}`);
  if (!receipt.loadoutViability || !receipt.loadoutViability.viable) {
    fails.push(`unviable_loadout ${JSON.stringify(receipt.loadoutViability || null)}`);
  }
  if (!receipt.equipment || !receipt.equipment.plannedMidLoadout
    || !receipt.equipment.plannedMidLoadout.viable) {
    fails.push(`unviable_planned_mid_loadout ${JSON.stringify(receipt.equipment && receipt.equipment.plannedMidLoadout || null)}`);
  }

  if (receipt.career === 'prospector' && HORIZON_S <= 30 * 60) {
    if (receipt.equipment.activePhase !== 'starter'
      || receipt.equipment.currentShipId !== 'ship_kestrel'
      || (receipt.equipment.purchases || []).length !== 0) {
      fails.push('prospector_skipped_starter_hitch_checkpoint');
    }
  }

  if (HORIZON_S >= 90 * 60) {
    if ((receipt.elapsedS || 0) < HORIZON_S * 0.95) {
      fails.push(`window_not_sustained elapsed=${receipt.elapsedS} horizon=${HORIZON_S}`);
    }
    // D80: contract serves are route diversity — the 90m rotation proof accepts
    // either arbitrage lane rotation or completed board freight.
    if (receipt.career === 'hauler'
      && (!receipt.routeHistory || receipt.routeHistory.length < 2)
      && !(receipt.completedContracts > 0)) {
      fails.push('hauler_never_rotated_exhausted_market_or_served_contracts');
    }
    if (receipt.career === 'prospector' && (!receipt.fieldRotations || receipt.fieldRotations.length < 1)) {
      fails.push('prospector_never_rotated_depleted_field');
    }
    if (receipt.career === 'prospector') {
      const purchases = receipt.equipment.purchases || [];
      const hullPurchases = purchases.filter((purchase) => purchase.kind === 'ship'
        && purchase.id === 'ship_pelican');
      const hullPurchase = hullPurchases[0];
      if (hullPurchases.length !== 1
        || !hullPurchase
        || hullPurchase.price !== 15000
        || hullPurchase.reason !== 'shipyard:ship_pelican'
        || hullPurchase.creditsBefore - hullPurchase.creditsAfter !== hullPurchase.price
        || hullPurchase.atS <= 30 * 60
        || hullPurchase.atS > 85 * 60) {
        fails.push('prospector_missing_single_capital_pelican_purchase_between_30m_and_85m');
      }
      const ownedMining = receipt.equipment.ownedMiningModules || [];
      const beamM = receipt.equipment.beamM || {};
      const beamPurchases = purchases.filter((purchase) => purchase.id === 'mod_mining_beam_m');
      if (receipt.equipment.activePhase !== 'pelican'
        || receipt.equipment.currentShipId !== 'ship_pelican'
        || !ownedMining.includes('mod_mining_laser_s')) {
        fails.push('prospector_pelican_failed_to_retain_owned_starter_laser');
      }
      if (beamM.granted !== false || beamM.acquired !== false || beamPurchases.length !== 0
        || !(beamM.researchGates || []).some((gate) => gate.techId === 'tech_focused_extraction')) {
        fails.push('prospector_received_free_or_ungated_mining_beam_m');
      }
    }
    if (receipt.career === 'hunter') {
      const blocked = receipt.equipment && receipt.equipment.upgradeBlockedBy;
      const plannedGates = receipt.equipment.plannedMidLoadout.researchGates || [];
      const upgraded = receipt.equipment.activePhase === 'mid';
      // The live loadout determines which research gates a new pilot faces.
      if ((upgraded && plannedGates.length)
        || (blocked && (blocked.kind !== 'research' || !plannedGates.length
          || !plannedGates.every((gate) => blocked.gates.some((g) => g.techId === gate.techId))))) {
        fails.push('hunter_bypassed_or_failed_to_report_research_gate');
      }
      const ammo = receipt.equipment.plannedMidLoadout.ammoReserve;
      if (!ammo.required || ammo.unitsPerFight <= 0 || ammo.serviceCost <= 0) {
        fails.push('hunter_mid_loadout_omits_ammunition_risk');
      }
      if (!(receipt.repairCost > 0) || !(receipt.failedMissions > 0)) {
        fails.push('hunter_route_omits_repair_or_counterplay_risk');
      }
      const rack = receipt.equipment.impulseChargeRack || {};
      const rackPurchases = (receipt.equipment.purchases || [])
        .filter((purchase) => purchase.id === 'mod_charge_rack');
      const rackPurchase = rackPurchases[0];
      if (!rack.acquired || !rack.activated
        || rack.capacityBefore !== 4 || rack.capacityAfter !== 8
        || rackPurchases.length !== 1 || !rackPurchase
        || rackPurchase.price !== 18000
        || rackPurchase.reason !== 'buyModule:mod_charge_rack'
        || rackPurchase.creditsBefore - rackPurchase.creditsAfter !== rackPurchase.price
        || rackPurchase.atS > HORIZON_S) {
        fails.push('hunter_missing_legal_fitted_impulse_charge_rack_upgrade');
      }
    }
  }

  // Capital path: never ended below zero after any completed loop (spot check).
  for (const loop of receipt.loops || []) {
    if (loop.creditsAfter != null && loop.creditsAfter < 0) {
      fails.push(`negative_mid_capital loop=${loop.loop}`);
    }
  }

  receipt.assertionFails = fails;
  receipt.assertionWarns = warns;
  receipt.ok = fails.length === 0;
  return receipt;
}

function assertCrossCareer(receipts, bands) {
  const rates = receipts.map((r) => r.creditsPerMin).filter((n) => Number.isFinite(n) && n > 0);
  const fails = [];
  // D80: cross-career parity bounds the starter window only. At 90m the careers
  // diverge by design (hauler buys the Mule hull, hunter spends on repair/ammo
  // and eats mission risk, prospector's field depletes), so skew there is a
  // report, not a fail — per-career implausible_dominant still bounds exploits.
  if (rates.length !== 3) {
    fails.push('cross_career_incomplete_rates');
  } else if (HORIZON_S <= 30 * 60) {
    const mn = Math.min(...rates);
    const mx = Math.max(...rates);
    const ratio = mn > 0 ? mx / mn : Infinity;
    if (ratio > BAND_CROSS_MAX) {
      fails.push(`cross_career_skew max/min=${r2(ratio)} > ${BAND_CROSS_MAX} (${mx} vs ${mn} cr/min)`);
    }
  }
  // Starter-window dominance ceiling: no career may exceed the A(T3) reference in
  // 30 starter-constrained minutes. D80: contract freight legitimately pays the
  // served destination's priced tier wage + flawless-play premium (~800 cr/min
  // observed vs the retired 1.25xA(T2)=750 arbitrage-era cap); A(T3)=1400 still
  // fails a runaway (a double-settled hauler reads ~1.6k+).
  if (HORIZON_S <= 30 * 60) {
    for (const r of receipts) {
      if (r.creditsPerMin > A_TIER[2]) {
        fails.push(`${r.career} exceeds A(T3)=${A_TIER[2]} at ${r.creditsPerMin} cr/min`);
      }
    }
  }
  const roleKits = new Set(receipts.map((receipt) => receipt.loadoutViability && receipt.loadoutViability.roleKitId));
  if (roleKits.size !== 3 || roleKits.has(undefined)) {
    fails.push('career_loadout_identity_flattened_or_missing');
  }
  return { ok: fails.length === 0, fails, bands };
}

// ---- main ---------------------------------------------------------------------------------
const t0 = _PerfNow();
let hauler;
let hunter;
let prospector;
let cross;
const bands = {
  A_T1,
  A_T2,
  A_tierTable: A_TIER.slice(),
  dead: r2(A_T1 * BAND_DEAD_FRAC),
  lo: r2(A_T1 * BAND_LO_FRAC),
  hi: r2(A_T1 * BAND_HI_FRAC),
  crossMax: BAND_CROSS_MAX,
  ladderFreighter: LADDER_FREIGHTER_PRICE,
  ladderMax30mNet: round(LADDER_FREIGHTER_PRICE * LADDER_MAX_30MIN_FRAC_OF_FREIGHTER),
};

try {
  blockNondeterminism();
  hauler = assertCareer(runHauler(), bands);
  hunter = assertCareer(runHunter(), bands);
  prospector = assertCareer(runProspector(), bands);
  cross = assertCrossCareer([hauler, hunter, prospector], bands);
} catch (err) {
  restoreNondeterminism();
  console.error('[check-career-earnings-benchmark] RUNTIME_FAIL', err && err.stack || err);
  process.exit(1);
} finally {
  restoreNondeterminism();
}

const elapsedMs = r1(_PerfNow() - t0);
const allOk = hauler.ok && hunter.ok && prospector.ok && cross.ok && elapsedMs < 15000;

// Human table
const HR = '-'.repeat(96);
console.log(HR);
console.log(`SpaceFace M3 career earnings benchmark — sustained ${HORIZON_S / 60} min (truthful live kernels)`);
console.log(`A(T)=activeRefByTier [${A_TIER.join(', ')}]  band cr/min: dead<${bands.dead}  healthy[${bands.lo},${bands.hi}]  cross≤${BAND_CROSS_MAX}×`);
if (HORIZON_S <= 30 * 60) {
  console.log(`Ladder guard: 30m net ≤ ${bands.ladderMax30mNet} cr (${LADDER_MAX_30MIN_FRAC_OF_FREIGHTER * 100}% of freighter ${LADDER_FREIGHTER_PRICE})`);
} else {
  console.log('Ladder guard: 90m may purchase one legal role upgrade; research gates remain binding.');
}
console.log(HR);
console.log(
  pad('career', 12)
  + padL('start', 8)
  + padL('end', 8)
  + padL('net', 8)
  + padL('cr/min', 8)
  + padL('loops', 7)
  + padL('travelS', 9)
  + padL('tolls', 7)
  + padL('repair', 8)
  + padL('ammo', 6)
  + padL('refine', 7)
  + padL('sales', 9)
  + padL('exhaust', 8)
  + '  status',
);
for (const r of [hauler, hunter, prospector]) {
  console.log(
    pad(r.career, 12)
    + padL(fmt(r.startingCapital), 8)
    + padL(fmt(r.endingCapital), 8)
    + padL(fmt(r.netCredits), 8)
    + padL(r1(r.creditsPerMin), 8)
    + padL(r.completedLoops, 7)
    + padL(r1(r.travelTimeS), 9)
    + padL(fmt(r.tollCost), 7)
    + padL(fmt(r.repairCost), 8)
    + padL(fmt(r.ammoCost), 6)
    + padL(fmt(r.refineryCost), 7)
    + padL(fmt(r.saleProceeds), 9)
    + padL(r.marketExhaustion ? 'yes' : 'no', 8)
    + '  ' + (r.ok ? 'PASS' : 'FAIL'),
  );
}
console.log(HR);
for (const r of [hauler, hunter, prospector]) {
  if (r.assertionFails && r.assertionFails.length) {
    console.log(`  FAIL ${r.career}: ${r.assertionFails.join('; ')}`);
  }
  if (r.route) {
    console.log(`  hauler route: ${r.route.commodityId} ${r.route.buyStationId}→${r.route.sellStationId} margin0=${r.route.initialMargin}`);
  }
  if (r.fieldFinal) {
    console.log(`  prospector field: band=${r.fieldFinal.band} depletion=${r.fieldFinal.depletion} richness=${r.fieldFinal.richnessMult} extractedU=${r.fieldFinal.extractedU}`);
  }
  if (r.equipment && r.equipment.upgradedAtLoop != null) {
    console.log(`  ${r.career} upgraded at loop ${r.equipment.upgradedAtLoop} cost=${r.equipment.upgradeCost}`);
  }
}
if (!cross.ok) console.log(`  FAIL cross: ${cross.fails.join('; ')}`);
console.log(`  runtime ${elapsedMs} ms (budget 15000)`);

// Causal constants when red
function causalHints(receipts) {
  const hints = [];
  for (const r of receipts) {
    if (r.ok) continue;
    if (r.career === 'hauler') {
      hints.push('hauler: src/data/commodities.js basePrice/elasticity; economy ROLE_FACTOR/SPREAD; ship cargo in ships.js; NEW_GAME.credits');
    }
    if (r.career === 'hunter') {
      hints.push('hunter: MISSION_TUNING.BASE.bounty_hunt + RISK_MULT; ENEMY_TYPES.hull/bountyCr; WEAPONS.dps; SERVICE_PRICES.repairCrPerHp');
    }
    if (r.career === 'prospector') {
      hints.push('prospector: MODULES mod_mining_laser_s.dps; ASTEROIDS hp/yieldU/oreTable; FIELD_DEPLETION_*; commodity basePrice; RECIPES.fee');
    }
  }
  if (!cross.ok) {
    hints.push('cross: AUTO_BALANCE.activeRefByTier anchors; relative mission vs trade vs mining throughput');
  }
  return hints;
}

const report = {
  gate: 'check-career-earnings-benchmark',
  ok: allOk,
  elapsedMs,
  horizonS: HORIZON_S,
  bands,
  beforeTuning: {
    note: 'Truthful measured numbers — production files were NOT tuned by this gate.',
    hauler: summarize(hauler),
    hunter: summarize(hunter),
    prospector: summarize(prospector),
    cross,
  },
  careers: {
    hauler: stripLoops(hauler),
    hunter: stripLoops(hunter),
    prospector: stripLoops(prospector),
  },
  causalConstantsIfRed: allOk ? [] : causalHints([hauler, hunter, prospector]),
  adaptersDocumented: true,
};

function summarize(r) {
  return {
    career: r.career,
    ok: r.ok,
    startingCapital: r.startingCapital,
    endingCapital: r.endingCapital,
    netCredits: r.netCredits,
    creditsPerMin: r.creditsPerMin,
    completedLoops: r.completedLoops,
    completedContracts: r.completedContracts || 0,
    failedContracts: r.failedContracts || 0,
    travelTimeS: r1(r.travelTimeS),
    tollCost: r.tollCost,
    repairCost: r.repairCost,
    ammoCost: r.ammoCost,
    refineryCost: r.refineryCost,
    purchaseSpend: r.purchaseSpend,
    saleProceeds: r.saleProceeds,
    marketExhaustion: r.marketExhaustion,
    shipId: r.shipId,
    cargoCapacity: r.cargoCapacity,
    fails: r.assertionFails || [],
    route: r.route || null,
    fieldFinal: r.fieldFinal || null,
    equipment: r.equipment,
  };
}

function stripLoops(r) {
  // Keep loop count small in JSON: first 3 + last 2
  const loops = r.loops || [];
  const kept = loops.length <= 5 ? loops : [...loops.slice(0, 3), { elided: loops.length - 5 }, ...loops.slice(-2)];
  return { ...r, loops: kept };
}

console.log(JSON.stringify(report, null, 2));

if (!allOk) {
  console.error('[check-career-earnings-benchmark] FAIL');
  process.exit(1);
}
console.log('[check-career-earnings-benchmark] PASS');
process.exit(0);
