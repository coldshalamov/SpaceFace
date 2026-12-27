import { COMMODITY_BY_ID } from '../data/commodities.js';
import { commodityDisplayName } from './commodityNames.js';
import { FACTION_BY_ID } from '../data/factions.js';
import {
  MISSION_TUNING,
  ONE_LOAD_CARGO_TYPES,
  DOCK_SETTLED_TYPES,
  missionMinRepForRisk,
  missionStandingGateForMinRep,
  STORY_BRANCH_INTROS,
  STORY_BRANCH_INTRO_MIN_REP,
  STORY_BRANCH_INTRO_TAG,
  TENDER_HAUL_TYPE,
} from '../data/missions.js';
import { MODULES } from '../data/modules.js';
import { SHIPS } from '../data/ships.js';
import { activeOwnedShip, starterJobForShip, shipCarriesModule } from '../data/starterJobs.js';
import { PQ019_FACILITIES } from '../data/heistFacilities.js';
import {
  PQ019C_HEIST_TYPE,
  BREAKAWAY_RECOVERY_TYPE,
  COUNTERWEIGHT_WATCH_TYPE,
} from '../data/heistMission.js';
import { missionConditionById } from '../data/missionConditions.js';
import { SECTORS, STATION_BY_ID, SECTOR_BY_ID } from '../data/sectors.js';
import { stationBerthRefusal } from '../data/frontierRumors.js';
import { forecastTransitFor, sectorSignalFor } from '../systems/sectorForecast.js';
import { authoredTenderHaul } from '../missions/tenderHaul.js';
import { slotFitFor, unitsPerSlotFor } from '../systems/cargoHold.js';
import { inShipStores } from '../systems/shipStores.js';
import { slotCountForCargoCap, slotUnitsFit } from '../data/cargoSlots.js';
import { book4MissionChips } from './book4Choice.js';
import {
  smugglingPreflightCopy,
  buildIllicitStacksFromCargo,
  buildProjectedMissionStacks,
} from '../economy/customsRisk.js';
import { counted, pluralWord } from './numberFormat.js';


const STATION_SECTOR_ID_BY_ID = new Map();
for (const sector of SECTORS) {
  for (const station of sector.stations || []) STATION_SECTOR_ID_BY_ID.set(station.id, sector.id);
}
const MARKET_STAGED_CARGO_MISSIONS = new Set(['cargo_delivery', 'bulk_trade', 'smuggling_run', 'tender_haul']);
const ECONOMY_ROUTE_MISSIONS = new Set(['cargo_delivery', 'bulk_trade', 'smuggling_run', 'passenger_transport', 'tender_haul']);
const DANGEROUS_MISSION_TYPES = new Set(['bounty_hunt', 'patrol_clear', 'escort', 'smuggling_run']);
const STORY_BRANCH_INTRO_BY_FACTION = new Map(STORY_BRANCH_INTROS.map((intro) => [intro.factionId, intro]));
const TIMER_TIGHT_S = 5 * 60;
const TIMER_CRITICAL_S = 2 * 60;
const ROUTE_RISK_WARNING_DANGER = 0.72;
const ROUTE_RISK_BAD_DANGER = 0.84;
const HULL_WARN_FRAC = 0.70;
const HULL_CRITICAL_FRAC = 0.35;
const FUEL_WARN_FRAC = 0.45;
const FUEL_CRITICAL_FRAC = 0.25;
const TASK_TIME_FALLBACK = {
  cargo_delivery: 20,
  bulk_trade: 30,
  bounty_hunt: 60,
  mining_quota: 45,
  works_contract: 240,
  salvage_retrieval: 30,
  escort: 90,
  patrol_clear: 45,
  smuggling_run: 20,
  passenger_transport: 20,
  recon_scan: 25,
};

function missionCollateral(m) {
  return Math.max(0, m && (m.collateral_cr || m.collateralCr || m.collateral || 0) || 0);
}

export function missionUpfrontCost(m) {
  const value = Number(m && m.upfrontCostCr);
  return Number.isFinite(value) && value > 0 ? Math.round(value) : 0;
}

export function missionClauseTerms(m) {
  const clauses = m && Array.isArray(m.clauses) ? m.clauses : [];
  return clauses.filter((clause) => clause && clause.id).map((clause) => {
    const rewardMult = Number(clause.rewardMult);
    const bonusPct = Number.isFinite(rewardMult) && rewardMult > 1
      ? Math.round((rewardMult - 1) * 100) : 0;
    // The catalog, not the serializable row, is the truth about what a broken or unmet term costs:
    // a non-blocking require (honest_sling, tender_window, grader_declared) and a forfeit-grade
    // forbid (manifest_undisclosed) re-price the run — the premium drops, the contract still
    // settles. The chips used to hard-code 'breach fails the contract', which lied about those.
    const def = clause.conditionId ? missionConditionById(clause.conditionId) : null;
    const nonBlocking = !!(def && (
      (def.kind === 'require' && def.blocking !== true)
      || (def.kind === 'forbid' && def.onBreach === 'forfeit')
    ));
    return {
      id: String(clause.id),
      label: String(clause.label || clause.id).replace(/_/g, ' '),
      prose: String(clause.prose || 'Keep this condition until settlement.'),
      bonusPct,
      nonBlocking,
    };
  });
}

function signedRep(value) {
  const n = Math.round(Number(value) || 0);
  return (n > 0 ? '+' : '') + n;
}

function factionShortName(id) {
  const fac = id ? FACTION_BY_ID.get(id) : null;
  return (fac && (fac.short || fac.name)) || 'this faction';
}

function stateRepFor(state, factionId) {
  const rec = factionId && state && state.factions ? state.factions[factionId] : null;
  const rep = Number(rec && rec.rep);
  // Raw rep, matching missions._repOf and the live dock gate — rounding here made the
  // dossier admit a 0.5-standing pilot the accept gate then refused.
  return Number.isFinite(rep) ? rep : 0;
}

function storyBranchIntroMinRep(m, state) {
  const intro = m && m.factionId ? STORY_BRANCH_INTRO_BY_FACTION.get(m.factionId) : null;
  if (
    m && m.factionId &&
    state && state.story && state.story.beatIndex === 4 &&
    (m.storyTag === STORY_BRANCH_INTRO_TAG || m.storyTag === 4) &&
    intro &&
    (!m.storyBranch || m.storyBranch === intro.branch)
  ) {
    return STORY_BRANCH_INTRO_MIN_REP;
  }
  return null;
}

export function missionRewardCredits(m) {
  const raw = m && (m.reward != null ? m.reward : (m.rewardCr != null ? m.rewardCr : m.reward_cr));
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? Math.round(value) : 0;
}

export function missionRepReward(m) {
  if (!m || !m.factionId) return 0;
  const explicit = Number(m.rep != null ? m.rep : m.repReward);
  if (Number.isFinite(explicit) && explicit !== 0) return Math.round(explicit);
  const risk = Number(m.riskTier != null ? m.riskTier : (m.risk != null ? m.risk : 0));
  const riskTier = Number.isFinite(risk) ? Math.max(0, Math.round(risk)) : 0;
  const base = MISSION_TUNING.BASE_REP[m.type] != null ? MISSION_TUNING.BASE_REP[m.type] : 3;
  return Math.round(base * (1 + riskTier * 0.4));
}

export function missionRepPenalty(m) {
  const reward = missionRepReward(m);
  return reward > 0 ? -Math.ceil(reward * 0.6) : 0;
}

export function missionRiskTier(m) {
  const raw = Number(m && (m.riskTier != null ? m.riskTier : m.risk));
  if (!Number.isFinite(raw)) return 0;
  return Math.max(0, Math.min(4, Math.round(raw)));
}

export function missionStandingRequirement(m, state) {
  if (!m || !m.factionId) return null;
  const explicit = Number(m.minRep);
  const storyMinRep = storyBranchIntroMinRep(m, state);
  const minRep = storyMinRep != null
    ? storyMinRep
    : (Number.isFinite(explicit) ? Math.round(explicit) : missionMinRepForRisk(missionRiskTier(m)));
  const rep = stateRepFor(state, m.factionId);
  const gate = missionStandingGateForMinRep(minRep);
  const ok = rep >= minRep;
  const faction = factionShortName(m.factionId);
  return {
    ok,
    factionId: m.factionId,
    faction,
    minRep,
    currentRep: rep,
    gateName: gate ? gate.name : 'Faction Standing',
    gateShort: gate ? gate.short : signedRep(minRep),
    missingRep: Math.max(0, minRep - rep),
    chip: {
      kind: ok ? 'ok' : 'bad',
      text: ok
        ? (gate ? gate.short : signedRep(minRep)) + ' standing met'
        : signedRep(minRep) + ' ' + faction + ' standing required',
    },
    blocker: ok ? null : 'Need ' + signedRep(minRep) + ' standing with ' + faction,
  };
}

// Mirror of _acceptPreflight's destination-berth refusal: a dock-settled contract to a berth
// the world refuses (repGated fence, closed Den) can never settle — surface it as a blocker
// here so the dossier cannot present an accept the sim refuses.
export function missionDestinationBerth(m, state) {
  if (!m || !m.destStationId || !DOCK_SETTLED_TYPES.has(m.type)) return null;
  const st = STATION_BY_ID.get(m.destStationId);
  if (!st) return null;
  const refusal = stationBerthRefusal(st, stateRepFor(state, st.factionId), state);
  if (!refusal) return null;
  const name = st.name || m.destStationId;
  return {
    blocker: refusal.kind === 'standing'
      ? `${name} refuses this berth — ${factionShortName(st.factionId)} standing ${signedRep(refusal.floor)} required`
      : refusal.kind === 'structural'
        ? `${name} refuses this berth — ${refusal.text}`
        : `${name} does not take this freight yet`,
    chip: { kind: 'bad', text: 'destination berth closed' },
  };
}

export function missionRiskRewardSummary(m) {
  const risk = missionRiskTier(m);
  const reward = missionRewardCredits(m);
  const collateral = missionCollateral(m);
  const rewardText = reward > 0 ? `+${reward.toLocaleString('en-US')} cr` : 'no listed payout';
  const stakeText = collateral > 0 ? ` - stake ${collateral.toLocaleString('en-US')} cr` : '';
  return {
    risk,
    reward,
    collateral,
    chip: {
      kind: risk >= 3 ? 'warn' : (reward > 0 ? 'ok' : 'info'),
      text: `Payout ${rewardText} / R${risk}${stakeText}`,
    },
  };
}

export function missionConsequenceSummary(m, state) {
  const reward = missionRewardCredits(m);
  const repReward = missionRepReward(m);
  const repPenalty = missionRepPenalty(m);
  const collateral = missionCollateral(m);
  const chips = [];
  const success = [];
  if (reward > 0) success.push(`+${reward.toLocaleString('en-US')} cr`);
  if (repReward > 0) success.push(`+${repReward} rep`);
  if (collateral > 0) success.push(`${collateral.toLocaleString('en-US')} cr collateral returned`);
  chips.push({
    kind: 'ok',
    label: 'Success',
    text: success.length ? success.join(', ') : 'contract closes cleanly',
  });

  const fail = [];
  if (repPenalty < 0) fail.push(`${repPenalty} rep`);
  if (collateral > 0) fail.push('collateral forfeited');
  fail.push('no payout');
  chips.push({
    kind: 'warn',
    label: 'Fail/expire',
    text: fail.join(', '),
  });

  if (m && m.type === 'smuggling_run') {
    chips.push({ kind: 'bad', label: 'Heat', text: 'customs scans can add legal trouble' });
  }

  for (const clause of missionClauseTerms(m)) {
    const bonus = clause.bonusPct > 0 ? ` for +${clause.bonusPct}% payout` : '';
    chips.push({
      kind: 'warn',
      label: `Clause: ${clause.label}`,
      text: clause.nonBlocking
        ? `${clause.prose} Keep it${bonus}; unmet or breached forfeits the premium — the contract still settles.`
        : `${clause.prose} Keep it${bonus}; breach fails the contract.`,
    });
  }

  chips.push(...book4MissionChips(m, state));

  return { reward, repReward, repPenalty, collateral, chips };
}

/**
 * missionSmugglingRisk(m, state) — pure projection of scan/fine/hidden-hold math for a
 * smuggling_run (or any mission that stages illicit cargo). Never charges; never writes heat.
 * Returns null when the mission is not a smuggling surface.
 */
export function missionSmugglingRisk(m, state) {
  if (!m || m.type !== 'smuggling_run') return null;

  const cargo = state && state.player && state.player.cargo || {};
  const liveStacks = buildIllicitStacksFromCargo(cargo);
  const projected = buildProjectedMissionStacks(m);
  // Prefer live hold when the player already staged cargo; else project the contract load.
  const stacks = liveStacks.length ? liveStacks : projected;

  const destSectorId = missionDestSectorId(m);
  const sector = destSectorId ? SECTOR_BY_ID.get(destSectorId) : null;
  const security = sector && Number.isFinite(Number(sector.security))
    ? Number(sector.security)
    : 0.5;

  const em = state && state.player && state.player.efficiencyMods || {};
  const playerEntity = state && state.entities && state.entities.get && state.playerId != null
    ? state.entities.get(state.playerId)
    : null;
  const derived = playerEntity && playerEntity.data && playerEntity.data.derived || {};
  const cloak = Number(derived.scannerCloak != null ? derived.scannerCloak : em.scannerCloak) || 0;
  const hiddenCargoPct = Number(derived.hiddenCargoPct != null ? derived.hiddenCargoPct : em.hiddenCargoPct) || 0;
  const capVolume = Number.isFinite(cargo.capVolume) ? cargo.capVolume : 0;

  // Hot-until reads: player.customsHotUntil (map or number) — lead may also write hotGates.
  const hotUntil = (state && state.player && (
    state.player.customsHotUntil != null
      ? state.player.customsHotUntil
      : state.player.hotGates
  )) || null;

  return smugglingPreflightCopy({
    security,
    cloak,
    hotUntil,
    simTime: Number(state && state.simTime) || 0,
    factionId: sector && sector.factionId || m.factionId || null,
    stacks,
    capVolume,
    hiddenCargoPct,
  });
}

export function missionCargoFootprint(m) {
  const p = m && m.params || {};
  if (!p.cmdtyId || !(p.qty > 0)) return { qty: 0, volume: 0 };
  const commodity = COMMODITY_BY_ID.get(p.cmdtyId);
  const volPerU = inShipStores(p.cmdtyId) ? 0 : commodity && commodity.volPerU > 0 ? commodity.volPerU : 1;
  return { qty: Math.floor(p.qty), volume: Math.floor(p.qty) * volPerU };
}

export function fmtHoldUnits(value) {
  if (!Number.isFinite(value)) return '0';
  return (Math.round(value * 10) / 10).toLocaleString('en-US');
}

function fmtClock(value) {
  const s = Math.max(0, Math.floor(Number(value) || 0));
  const m = Math.floor(s / 60);
  if (m >= 60) return (m / 60).toFixed(m >= 600 ? 0 : 1) + 'h';
  if (m >= 1) return m + 'm';
  return s + 's';
}

function commodityName(id) {
  return id ? commodityDisplayName(id) : 'cargo';
}

// W-TENDER: the priced rack ladder the CAUTION line names — read from the module catalog so the
// numbers are the shop's own, never re-authored here — filtered to the racks the active hull's
// cargo slots can actually take (a module fits a slot of its own size or larger, the shipped
// sizeFits rule in systems/ships.js).
const TENDER_LADDER_MODULE_IDS = ['mod_cargo_net_s', 'mod_cargo_pod_m', 'mod_cargo_expander_l'];
const MODULE_BY_ID = new Map(MODULES.map((def) => [def && def.id, def]));
const SHIP_BY_ID = new Map(SHIPS.map((def) => [def && def.id, def]));
const CARGO_SLOT_RANK = Object.freeze({ S: 1, M: 2, L: 3 });

/** The active hull's def (read from the player entity's def id, the hud.js pattern), or null. */
function tenderHullDef(state) {
  const ship = playerShip(state);
  const defId = ship && ship.data && ship.data.defId;
  return defId ? SHIP_BY_ID.get(defId) || null : null;
}

/** Cargo slot ranks on the active hull, or null when the hull is unknown. */
function tenderCargoSlotRanks(state) {
  const def = tenderHullDef(state);
  const slots = def && def.slots && Array.isArray(def.slots.cargo) ? def.slots.cargo : null;
  if (!slots) return null;
  return slots.map((size) => CARGO_SLOT_RANK[String(size || '').toUpperCase()] || 0);
}

function tenderLadderFits(def, slotRanks) {
  if (!slotRanks) return true; // unknown hull: name the whole ladder rather than guess
  const rank = CARGO_SLOT_RANK[String(def && def.size || '').toUpperCase()] || 0;
  return slotRanks.some((slotRank) => slotRank >= rank);
}

function tenderLadderUnits(def) {
  return Math.max(0, Math.round(Number(def && def.mods && def.mods.cargoFlat) || 0));
}

/** The most the ladder can add on this hull: the best-fitting rack in each cargo slot. */
function tenderBestRackUnits(slotRanks) {
  if (!slotRanks) return null;
  let total = 0;
  for (const slotRank of slotRanks) {
    let best = 0;
    for (const id of TENDER_LADDER_MODULE_IDS) {
      const def = MODULE_BY_ID.get(id);
      if (!def || !tenderLadderFits(def, [slotRank])) continue;
      best = Math.max(best, tenderLadderUnits(def));
    }
    total += best;
  }
  return total;
}

function tenderRackOutsLine(slotRanks) {
  const outs = TENDER_LADDER_MODULE_IDS.map((id) => {
    const def = MODULE_BY_ID.get(id);
    if (!def || !tenderLadderFits(def, slotRanks)) return null;
    const units = tenderLadderUnits(def);
    const price = Math.max(0, Math.round(Number(def.price) || 0));
    const techGated = def.requiresTech ? ', tech-gated' : '';
    return `${def.name} (+${units} units @${price.toLocaleString('en-US')} cr${techGated})`;
  }).filter(Boolean);
  return outs.length ? outs.join(', ') : 'fit a bigger hold at the shipworks';
}

function missionCargoTargetUnits(m) {
  const p = m && m.params || {};
  const cargoQty = Math.floor(Number(p.qty) || 0);
  if (cargoQty > 0 && MARKET_STAGED_CARGO_MISSIONS.has(m && m.type)) return cargoQty;
  const raw = m && (m.objectiveTarget != null ? m.objectiveTarget : p.qty);
  const target = Math.floor(Number(raw) || 0);
  return target > 0 ? target : 0;
}

function missionCargoProgressUnits(m) {
  const raw = m && m.objectiveProgress;
  const progress = Math.floor(Number(raw) || 0);
  return progress > 0 ? progress : 0;
}

function missionCargoOwnedUnits(m, state) {
  const cmdtyId = m && m.params && m.params.cmdtyId;
  const cargo = state && state.player && state.player.cargo || {};
  return Math.max(0, Math.floor(Number(cargo.items && cargo.items[cmdtyId]) || 0));
}

function dockedMarketEntry(state, cmdtyId) {
  const stationId = state && state.ui && state.ui.dockedStationId;
  const markets = state && state.economy && state.economy.markets;
  const market = stationId && markets && markets[stationId];
  return market && cmdtyId ? market[cmdtyId] || null : null;
}

function marketStockUnits(entry) {
  const stock = Math.floor(Number(entry && entry.stock) || 0);
  return stock > 0 ? stock : 0;
}

function marketHasBuyPrice(entry) {
  const price = Number(entry && (entry.lastBuy != null ? entry.lastBuy : entry.lastMid));
  return Number.isFinite(price) && price > 0;
}

export function missionCargoStaging(m, state) {
  const p = m && m.params || {};
  const cmdtyId = p.cmdtyId;
  if (!cmdtyId || !MARKET_STAGED_CARGO_MISSIONS.has(m && m.type)) return null;
  const target = missionCargoTargetUnits(m);
  if (target <= 0) return null;
  const remaining = Math.max(0, target - missionCargoProgressUnits(m));
  const name = commodityName(cmdtyId);
  if (remaining <= 0) return { chip: { kind: 'ok', text: name + ' objective complete' }, warning: null };

  const owned = missionCargoOwnedUnits(m, state);
  if (owned >= remaining) {
    return {
      chip: { kind: 'ok', text: fmtHoldUnits(owned) + '/' + fmtHoldUnits(remaining) + 'u ' + name + ' aboard' },
      warning: null,
    };
  }

  const need = Math.max(0, remaining - owned);
  const entry = dockedMarketEntry(state, cmdtyId);
  const stock = marketStockUnits(entry);
  if (entry && marketHasBuyPrice(entry)) {
    if (stock >= need) {
      return {
        chip: { kind: 'info', text: 'Buy ' + fmtHoldUnits(need) + 'u ' + name + ' here' },
        warning: null,
      };
    }
    if (stock > 0) {
      return {
        chip: { kind: 'warn', text: 'Market has ' + fmtHoldUnits(stock) + 'u ' + name },
        warning: 'Load ' + fmtHoldUnits(need) + 'u more ' + name + '; this market only shows ' + fmtHoldUnits(stock) + 'u.',
      };
    }
    return {
      chip: { kind: 'warn', text: 'Source ' + fmtHoldUnits(need) + 'u ' + name },
      warning: 'This station is not stocking enough ' + name + '; check Market or another station before undocking.',
    };
  }

  return {
    chip: { kind: owned > 0 ? 'warn' : 'info', text: fmtHoldUnits(owned) + '/' + fmtHoldUnits(remaining) + 'u ' + name + ' aboard' },
    warning: null,
  };
}

function clamp01(value, fallback = 0) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(1, n));
}

function fmtPct(value) {
  return Math.round(clamp01(value) * 100) + '%';
}

function routeRiskLabel(danger) {
  if (danger >= ROUTE_RISK_BAD_DANGER) return 'Hostile';
  if (danger >= ROUTE_RISK_WARNING_DANGER) return 'Hazardous';
  if (danger >= 0.48) return 'Guarded';
  return 'Calm';
}

function routeRiskChipKind(danger, forecast) {
  if (danger >= ROUTE_RISK_BAD_DANGER) return 'bad';
  if (danger >= ROUTE_RISK_WARNING_DANGER) return 'warn';
  if (forecast && forecast.survivalMargin < 0 && forecast.incidentChance >= 0.18) return 'warn';
  return 'ok';
}

function pressureLabel(value) {
  const pressure = Number(value) || 0;
  if (pressure > 0.18) return 'scarcity';
  if (pressure < -0.18) return 'surplus';
  return 'balanced';
}

function missionRiskBand(m) {
  const raw = m && (m.riskTier != null ? m.riskTier : (m.risk != null ? m.risk : 0));
  const risk = Number(raw);
  return Number.isFinite(risk) ? Math.max(0, Math.round(risk)) : 0;
}

function playerShip(state) {
  return state && state.entities && state.entities.get && state.playerId != null
    ? state.entities.get(state.playerId)
    : null;
}

function shipHullFraction(state) {
  const ship = playerShip(state);
  const max = Number(ship && ship.hullMax);
  if (!(max > 0)) return null;
  return clamp01((Number(ship.hull) || 0) / max, 0);
}

function shipFuelFraction(state) {
  const fuel = state && state.fuel || {};
  const max = Number(fuel.max);
  if (!(max > 0)) return null;
  return clamp01((Number(fuel.current) || 0) / max, 0);
}

function missionDestSectorId(m) {
  if (!m) return null;
  if (m.destSectorId) return m.destSectorId;
  if (m.destStationId && STATION_SECTOR_ID_BY_ID.has(m.destStationId)) return STATION_SECTOR_ID_BY_ID.get(m.destStationId);
  const raw = String(m.dest || '');
  return raw.startsWith('sector_') ? raw : null;
}

function sectorName(id) {
  const sector = id ? SECTOR_BY_ID.get(id) : null;
  return sector ? sector.name : (id || '').replace(/^sector_/, '').replace(/_/g, ' ') || 'target sector';
}

export function missionRouteScope(m, state) {
  const targetSectorId = missionDestSectorId(m);
  const currentSectorId = state && state.world && state.world.currentSectorId || null;
  const distance = Number(m && m.distance);
  if (targetSectorId && currentSectorId && targetSectorId === currentSectorId) {
    return { kind: 'ok', text: 'Local system' };
  }
  if (targetSectorId) {
    return {
      kind: 'info',
      text: currentSectorId ? `Jump route: ${sectorName(targetSectorId)}` : `Route: ${sectorName(targetSectorId)}`,
    };
  }
  if (Number.isFinite(distance) && distance > 0) {
    return { kind: 'info', text: `${Math.round(distance).toLocaleString('en-US')} m route` };
  }
  return null;
}

export function missionRouteIntel(m, state) {
  const targetSectorId = missionDestSectorId(m);
  if (!targetSectorId) return null;
  const currentSectorId = state && state.world && state.world.currentSectorId || null;
  const local = !!(currentSectorId && currentSectorId === targetSectorId);
  const signal = sectorSignalFor(state, targetSectorId);
  if (!signal) return null;
  const danger = clamp01(signal.danger);
  const label = routeRiskLabel(danger);
  const forecast = local ? null : forecastTransitFor(state, targetSectorId, {
    fromSectorId: currentSectorId,
    via: 'gate',
  });
  const chips = [{
    kind: local ? (danger >= ROUTE_RISK_WARNING_DANGER ? 'warn' : 'ok') : routeRiskChipKind(danger, forecast),
    text: (local ? 'Local risk: ' : 'Route risk: ') + label + ' ' + fmtPct(danger),
  }];

  if (ECONOMY_ROUTE_MISSIONS.has(m && m.type)) {
    chips.push({
      kind: Math.abs(Number(signal.pricePressure) || 0) > 0.18 ? 'info' : 'ok',
      text: 'Market: ' + pressureLabel(signal.pricePressure),
    });
  }

  let warning = null;
  if (!local && danger >= ROUTE_RISK_WARNING_DANGER) {
    warning = label + ' route risk to ' + sectorName(targetSectorId) + '; refuel, repair, and consider escort before accepting.';
  } else if (!local && forecast && forecast.survivalMargin < 0 && forecast.incidentChance >= 0.18) {
    warning = 'Projected transit exposure may exceed current defenses; repair or upgrade before accepting.';
  } else if (local && danger >= ROUTE_RISK_BAD_DANGER) {
    warning = label + ' local-sector risk near ' + sectorName(targetSectorId) + '; launch ready for contact.';
  }

  return {
    targetSectorId,
    targetName: sectorName(targetSectorId),
    danger,
    label,
    marketPressure: Number(signal.pricePressure) || 0,
    forecast,
    chips,
    warning,
  };
}

/**
 * INF-065: one mission briefed as a physical situation. Escort-only: a compact diagram of the
 * actual job — origin, destination, span, and the KNOWN lane danger from missionRouteIntel
 * (sector signals the board already shows; never spawn or target detail) — paired with one
 * concrete approach chosen from the live situation. The approach names only verbs the player
 * already has (accept, track, launch, fly, dock). Returns null for every other mission type.
 */
export function missionBriefingDiagram(m, state, originLabel) {
  if (!m || m.type !== 'escort') return null;
  const intel = missionRouteIntel(m, state);
  const pacing = missionTimePacing(m, state);
  const jumps = m.jumps != null ? m.jumps : (m.routeJumps != null ? m.routeJumps : 0);
  const distance = Number(m && m.distance);
  const span = jumps > 0
    ? `${counted(jumps, 'jump', 'jumps')}`
    : (Number.isFinite(distance) && distance > 0 ? `${Math.round(distance).toLocaleString('en-US')} m` : null);
  const danger = intel ? intel.danger : null;
  // missionTimePacing prefixes its chip 'Critical ' / 'Tight ' exactly when those bands apply.
  const chipText = (pacing && pacing.chip && pacing.chip.text) || '';
  const critical = chipText.startsWith('Critical ');
  const tight = chipText.startsWith('Tight ');
  let approach;
  if (critical) {
    approach = { id: 'launch', line: 'Launch directly after accepting — the clock is critical, not the lane.' };
  } else if (danger != null && danger >= ROUTE_RISK_WARNING_DANGER) {
    approach = { id: 'screen', line: 'Stay with the convoy and screen its contacts — do not run ahead: the contract settles only once the convoy docks.' };
  } else if (tight) {
    approach = { id: 'launch', line: 'Launch directly after accepting — the timer is tight for this span.' };
  } else {
    approach = { id: 'sweep', line: 'Run ahead, sweep the lane, and fall back to the convoy before the destination.' };
  }
  return {
    origin: String(originLabel || 'This station'),
    destination: intel ? intel.targetName : (m.destStationId ? String(m.destStationId) : 'destination'),
    span,
    danger,
    dangerLabel: intel ? intel.label : null,
    convoyGate: true,
    approach,
  };
}

function missionTaskEstimate(m) {
  const p = m && m.params || {};
  const explicit = Number(p.taskTime);
  if (Number.isFinite(explicit) && explicit > 0) return explicit;
  switch (m && m.type) {
    case 'bulk_trade': return Math.max(1, Number(p.qty) || 1) * 1.5;
    case 'mining_quota': return Math.max(1, Number(p.qty) || 1) * 3;
    case 'patrol_clear': return Math.max(1, Number(p.clearCount) || 1) * 45;
    case 'recon_scan': return Math.max(1, Number(p.scanTargets) || 1) * 25;
    default: return TASK_TIME_FALLBACK[m && m.type] || 30;
  }
}

/** The fitted ship's sustained travel speed in WU/s, or null when no ship is resolved. */
function shipTransitSpeedWuPerS(state) {
  const player = state && state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(state.playerId)
    : null;
  const speed = Number(player && player.maxSpeed)
    || Number(state && state.player && state.player.maxSpeed);
  return Number.isFinite(speed) && speed > 0 ? speed : null;
}

export function missionTimePacing(m, state) {
  const simTime = Number(state && state.simTime) || 0;
  const deadline = Number(m && (m.deadline_s != null ? m.deadline_s : m.deadlineS));
  const timeLimit = Number.isFinite(deadline) && deadline > 0
    ? Math.max(0, deadline - simTime)
    : Number(m && (m.expiresInS != null ? m.expiresInS : (m.timeLimitS != null ? m.timeLimitS : m.time_limit_s)));
  if (!Number.isFinite(timeLimit) || timeLimit <= 0) return null;
  // W-TENDER: the offer's time_limit_s is the desk's intake window (params.windowS), not a
  // deadline — the window close re-prices the run instead of expiring it, the same contract the
  // board's clock row keeps ('window left', never a timer). The offer carries no deadline_s, so
  // the chip names the window and keeps the timer bands' ordinary-contract meaning.
  const intakeWindow = !Number.isFinite(deadline) && authoredTenderHaul(m);
  const cfg = (state && state.missions && state.missions.config) || MISSION_TUNING;
  // NXB-039: the estimate answers for the fitted ship, not a reference hull; and an
  // uncharted off-sector leg must mark the window an estimate, not a promise.
  const shipSpeed = shipTransitSpeedWuPerS(state);
  const cruise = shipSpeed || Number(cfg && cfg.cruiseSpeedRef) || MISSION_TUNING.cruiseSpeedRef || 140;
  const distance = Math.max(0, Number(m && m.distance) || 0);
  const destSectorId = missionDestSectorId(m);
  const currentSectorId = state && state.world && state.world.currentSectorId || null;
  const routeKnown = !(destSectorId && currentSectorId && destSectorId !== currentSectorId && distance <= 0);
  const estimate = (routeKnown ? distance / Math.max(1, cruise) : 0) + missionTaskEstimate(m);
  const slack = estimate > 0 ? timeLimit / estimate : null;
  const uncertain = !routeKnown
    ? 'the route beyond this lane is uncharted'
    : (!shipSpeed ? "this ship's travel speed is not on record" : null);
  const critical = timeLimit <= TIMER_CRITICAL_S;
  const tight = critical || timeLimit <= TIMER_TIGHT_S || (slack != null && slack < 1.6);
  // SHIFT-46: a duration-timed contract mints deadline = acceptedAt_s + duration_s when
  // accepted (missions._instanceFromOffer), so the pre-accept chip names that leg. An
  // absolute deadline or the tender intake window is already running — no suffix.
  const durationS = Number(m && m.duration_s);
  const acceptedRaw = m && (m.acceptedAt_s != null ? m.acceptedAt_s : m.acceptedAtS);
  const startsOnAccept = !intakeWindow
    && !(Number.isFinite(deadline) && deadline > 0)
    && Number.isFinite(durationS) && durationS > 0
    && !(acceptedRaw != null && Number.isFinite(Number(acceptedRaw)));
  return {
    chip: {
      kind: critical ? 'bad' : (tight || !routeKnown ? 'warn' : 'ok'),
      text: (critical ? 'Critical ' : (tight ? 'Tight ' : '')) + `${fmtClock(timeLimit)} ${intakeWindow ? 'intake window' : 'timer'}${uncertain ? ' · est' : ''}${startsOnAccept ? ' · starts on accept' : ''}`,
    },
    warning: critical
      ? 'Timer is critical; accept only if the route is staged and the ship is ready to launch.'
      : (tight
        ? `Timer is tight for the route distance; refuel, repair, and launch directly after accepting.${uncertain ? ` Window is an estimate — ${uncertain}.` : ''}`
        // An unknown ship speed on a roomy timer is the game's bookkeeping, not the pilot's
        // problem: the chip already says "est". Only an uncharted route is worth a sentence.
        : (!routeKnown ? `Window is an estimate — ${uncertain}.` : null)),
    slack,
    estimateS: estimate,
    basis: { shipSpeed, routeKnown },
  };
}

export function missionShipReadiness(m, state) {
  const issues = [];
  const risk = missionRiskBand(m);
  const dangerous = risk >= 2 || DANGEROUS_MISSION_TYPES.has(m && m.type);
  const targetSectorId = missionDestSectorId(m);
  const currentSectorId = state && state.world && state.world.currentSectorId || null;
  const offSector = !!(targetSectorId && currentSectorId && targetSectorId !== currentSectorId);

  const hullFrac = shipHullFraction(state);
  if (hullFrac != null && (hullFrac < HULL_CRITICAL_FRAC || (dangerous && hullFrac < HULL_WARN_FRAC))) {
    const critical = hullFrac < HULL_CRITICAL_FRAC;
    issues.push({
      severity: critical ? 2 : 1,
      chip: { kind: critical ? 'bad' : 'warn', text: (critical ? 'Critical hull ' : 'Hull ') + fmtPct(hullFrac) },
      warning: critical
        ? 'Hull is critical; repair before accepting risky work.'
        : 'Hull is worn for a risky contract; repair before accepting combat or smuggling work.',
    });
  }

  const fuelFrac = shipFuelFraction(state);
  if (fuelFrac != null && (fuelFrac < FUEL_CRITICAL_FRAC || ((offSector || dangerous) && fuelFrac < FUEL_WARN_FRAC))) {
    const critical = fuelFrac < FUEL_CRITICAL_FRAC;
    issues.push({
      severity: critical ? 2 : 1,
      chip: { kind: critical ? 'bad' : 'warn', text: (critical ? 'Critical fuel ' : 'Fuel ') + fmtPct(fuelFrac) },
      warning: critical
        ? 'Fuel is critical; refuel before accepting routed work.'
        : (offSector ? 'Fuel is low for this route; refuel before launch.' : 'Fuel is low for risky work; refuel before accepting.'),
    });
  }

  issues.sort((a, b) => (b.severity - a.severity));
  return {
    chips: issues.map((issue) => issue.chip),
    warning: issues[0] ? issues[0].warning : null,
  };
}

export function missionPreflight(m, state) {
  const chips = [];
  const cfg = (state && state.missions && state.missions.config) || MISSION_TUNING;
  const activeCount = (state && state.missions && Array.isArray(state.missions.active)) ? state.missions.active.length : 0;
  const maxActive = cfg.maxActive || 8;
  const blockers = [];
  const warnings = [];

  if (activeCount >= maxActive) blockers.push('Active mission limit reached');
  chips.push({
    kind: activeCount >= maxActive ? 'bad' : 'ok',
    text: activeCount >= maxActive ? `Slots full ${activeCount}/${maxActive}` : `Slot ${activeCount + 1}/${maxActive}`,
  });

  const collateral = missionCollateral(m);
  const upfrontCost = missionUpfrontCost(m);
  const acceptCost = collateral + upfrontCost;
  const credits = Number(state && state.player && state.player.credits) || 0;
  if (acceptCost > 0 && credits < acceptCost) {
    blockers.push(upfrontCost > 0
      ? `Need ${acceptCost.toLocaleString('en-US')} cr for deposit and service fees`
      : `Need ${collateral.toLocaleString('en-US')} cr collateral`);
  }
  if (collateral > 0) {
    chips.push({
      kind: credits < acceptCost ? 'bad' : 'ok',
      text: `${collateral.toLocaleString('en-US')} cr collateral`,
    });
  } else {
    chips.push({ kind: 'ok', text: 'No collateral' });
  }
  if (upfrontCost > 0) {
    chips.push({
      kind: credits < acceptCost ? 'bad' : 'warn',
      text: `${upfrontCost.toLocaleString('en-US')} cr non-refundable service fee (first attempt only)`,
    });
  }

  for (const clause of missionClauseTerms(m)) {
    const bonus = clause.bonusPct > 0 ? `; +${clause.bonusPct}% clean payout` : '';
    const breach = clause.nonBlocking
      ? '; unmet or breached forfeits the premium — the contract still settles'
      : (collateral > 0
        ? '; breach fails the contract and forfeits collateral'
        : '; breach fails the contract');
    chips.push({
      kind: 'warn',
      text: `Fine print: ${clause.label} — ${clause.prose}${bonus}${breach}`,
    });
  }

  const riskReward = missionRiskRewardSummary(m);
  chips.push(riskReward.chip);

  const standing = missionStandingRequirement(m, state);
  if (standing) {
    if (!standing.ok) blockers.push(standing.blocker);
    chips.push(standing.chip);
  }
  const destBerth = missionDestinationBerth(m, state);
  if (destBerth) {
    blockers.push(destBerth.blocker);
    chips.push(destBerth.chip);
  }

  // Mirror of _acceptPreflight's five dock refusals — an active run, the wrong hull, the wrong
  // fit, a committed launcher and an occupied yard. The sim says each one AFTER Accept, so the
  // dossier must say the same words here; otherwise it offers an Accept the dock will refuse.
  const liveMissions = (state && state.missions && Array.isArray(state.missions.active))
    ? state.missions.active.filter((active) => active && active.status === 'active')
    : [];
  if (m && m.type === 'race' && liveMissions.some((active) => active.type === 'race')) {
    blockers.push('Finish or leave the current run before accepting another.');
  }
  if (m && m.params && m.params.starterEncounter
    && starterJobForShip(activeOwnedShip(state)?.defId)?.id !== m.params.starterJobId) {
    blockers.push('Switch back to the starter hull named on this ticket.');
  }
  if (m && m.params && m.params.requiredModule
    && !shipCarriesModule(activeOwnedShip(state), m.params.requiredModule)) {
    blockers.push('This job needs the fit you woke up in');
  }
  // The Tethys launcher holds exactly one schedule and the yard runs one watch at a time; a
  // second contract accepted while one is live is denied at the dock, so refuse it at the board.
  if (m && (m.type === PQ019C_HEIST_TYPE || m.type === BREAKAWAY_RECOVERY_TYPE)
    && liveMissions.some((active) => active.heist)) {
    blockers.push(`${PQ019_FACILITIES.heist_launcher.name} is committed to another run`);
  }
  if (m && m.type === COUNTERWEIGHT_WATCH_TYPE
    && liveMissions.some((active) => active.counterweight)) {
    blockers.push('The yard is already under a watch contract');
  }

  // W-TENDER prints its own one-jump route chip below (both ends named), so the shared scope chip
  // would only repeat it.
  const route = m && m.type === TENDER_HAUL_TYPE ? null : missionRouteScope(m, state);
  if (route) chips.push(route);

  const routeIntel = missionRouteIntel(m, state);
  let routeIntelWarning = null;
  if (routeIntel) {
    chips.push(...routeIntel.chips);
    routeIntelWarning = routeIntel.warning || null;
  }

  const pacing = missionTimePacing(m, state);
  let pacingWarning = null;
  if (pacing && pacing.chip) {
    chips.push(pacing.chip);
    pacingWarning = pacing.warning || null;
  }

  const cargoNeed = missionCargoFootprint(m);
  if (cargoNeed.qty > 0 && m.source === 'custodyRecovery') {
    // No consignment loads on acceptance. A return can settle with a partial lot,
    // including eligible goods already aboard, as in missions._acceptPreflight.
    chips.push({ kind: 'info', text: `Return up to ${fmtHoldUnits(cargoNeed.qty)} × ${commodityName(m.params.cmdtyId)} · partial returns accepted` });
  } else if (cargoNeed.qty > 0) {
    const oneLoad = ONE_LOAD_CARGO_TYPES.has(m && m.type);
    if (oneLoad) {
      // The sim's _acceptPreflight rejects on free slots, before collateral/upfront charges.
      // Same gate here — slotFitFor is what addCargo will actually admit.
      const p = (m && m.params) || {};
      const fit = p.cmdtyId ? slotFitFor(state, p.cmdtyId) : 0;
      const fits = fit >= cargoNeed.qty;
      if (!fits) blockers.push(`Need ${fmtHoldUnits(cargoNeed.qty)} units of hold space for this contract`);
      chips.push({
        kind: fits ? 'ok' : 'bad',
        text: m.type === 'salvage_retrieval' && inShipStores(p.cmdtyId)
          ? `${fmtHoldUnits(cargoNeed.qty)} ${pluralWord(cargoNeed.qty, 'unit')} · no hold space needed`
          : `${fmtHoldUnits(cargoNeed.qty)} units hold required`,
      });
    } else {
      chips.push({ kind: 'info', text: `${cargoNeed.qty.toLocaleString('en-US')} units quota` });
    }
    const staging = missionCargoStaging(m, state);
    if (staging && staging.chip) chips.push(staging.chip);
    if (staging && staging.warning) warnings.push(staging.warning);
  }

  // W-TENDER: the tender prints its own preflight truth — the desk fee as the payout (the stake is
  // refundable on any settled run, so it is never subtracted) and the honest rack-ladder CAUTION.
  // Deliberately NOT a hard block: the sim's ONE_LOAD gate never fires for tender_haul (the set
  // doesn't carry it), a two-run plan under-racked is an honest accept, and the fine print says
  // so — the world does not wait for ACCEPT, so the window is already running while the player
  // shops the ladder.
  if (m && m.type === TENDER_HAUL_TYPE) {
    const tenderParams = m.params || {};
    const lotUnits = Math.max(0, Math.floor(Number(tenderParams.qty) || 0));
    const deskFee = missionRewardCredits(m);
    const stake = missionCollateral(m);
    if (lotUnits > 0 && deskFee > 0) {
      // The ceiling is the fee under both premium rows the offer carries (tender_window,
      // grader_declared) — read from the catalog, never re-authored here.
      const premiumMult = ['tender_window', 'grader_declared'].reduce((mult, id) => {
        const def = missionConditionById(id);
        const rowMult = Number(def && def.rewardMult);
        return mult * (Number.isFinite(rowMult) && rowMult >= 1 ? rowMult : 1);
      }, 1);
      const feeMax = Math.round(deskFee * premiumMult);
      chips.push({
        kind: 'info',
        text: `Desk fee ${deskFee.toLocaleString('en-US')} cr`
          + (feeMax > deskFee ? `, up to ${feeMax.toLocaleString('en-US')} cr with premiums` : '')
          + (stake > 0 ? `; ${stake.toLocaleString('en-US')} cr stake held and returned on settle` : ''),
      });
    }
    // The route truth the desk prints: one jump, named both ends, because the sectors are direct
    // neighbors — it stands in for the shared route-scope chip, which is skipped for the tender.
    const originSectorId = m.stationId ? STATION_SECTOR_ID_BY_ID.get(m.stationId) : null;
    const destSectorId = missionDestSectorId(m);
    const destSector = destSectorId ? SECTOR_BY_ID.get(destSectorId) : null;
    if (originSectorId && destSectorId && originSectorId !== destSectorId) {
      const oneJump = Array.isArray(destSector && destSector.neighbors)
        && destSector.neighbors.includes(originSectorId);
      chips.push({
        kind: 'info',
        text: `Jump route: ${sectorName(originSectorId)} → ${sectorName(destSectorId)}`
          + (oneJump ? ' — one jump; the sectors are direct neighbors' : ''),
      });
    }
    const tenderCargo = state && state.player && state.player.cargo || {};
    const capVolume = Number.isFinite(tenderCargo.capVolume) ? tenderCargo.capVolume : 0;
    const tenderCmdtyId = tenderParams.cmdtyId || null;
    const freeHold = tenderCmdtyId ? Math.min(lotUnits, slotFitFor(state, tenderCmdtyId)) : 0;
    if (lotUnits > 0 && freeHold < lotUnits) {
      chips.push({
        kind: 'warn',
        text: `CAUTION — the lot is ${fmtHoldUnits(lotUnits)} units; this hold stacks ${fmtHoldUnits(freeHold)} units`,
      });
      // Only the racks this hull's cargo slots can take are named. When even the fullest fit
      // (the hull's base hold plus the best rack in every cargo slot — a rack already fitted is
      // inside capVolume, so the larger of the two is the ceiling) cannot carry the lot, the
      // honest line is the two-run plan, not a rack the hull can't mount.
      const slotRanks = tenderCargoSlotRanks(state);
      const bestRack = tenderBestRackUnits(slotRanks);
      const hull = tenderHullDef(state);
      const baseHold = Math.max(0, Number(hull && hull.cargo) || 0);
      const fullCapSlots = bestRack == null ? null
        : slotCountForCargoCap(Math.max(capVolume, baseHold + bestRack));
      const fullFitFree = fullCapSlots == null || !tenderCmdtyId ? null
        : slotUnitsFit(tenderCargo.slots || [], fullCapSlots, tenderCmdtyId,
            unitsPerSlotFor(state, tenderCmdtyId));
      if (fullFitFree != null && fullFitFree < lotUnits) {
        warnings.push(`The lot cannot ride one hold on this hull, even fully racked (${fmtHoldUnits(Math.max(0, fullFitFree))} units at best). The honest plan is two runs: haul what fits, sell it into the desk, and come back for the rest — the window is already running.`);
      } else {
        warnings.push(`The lot cannot ride one hold at this fit. The honest outs: ${tenderRackOutsLine(slotRanks)}. A two-run plan under-racked still accepts — the window is already running.`);
      }
    }
  }

  const shipReadiness = missionShipReadiness(m, state);
  for (const chip of shipReadiness.chips) chips.push(chip);
  if (shipReadiness.warning) warnings.push(shipReadiness.warning);
  if (routeIntelWarning) warnings.push(routeIntelWarning);
  if (pacingWarning) warnings.push(pacingWarning);

  // ECON-P4: smuggling risk adapters — scan/fine/hidden-hold projection chips (no authority writes).
  const smuggling = missionSmugglingRisk(m, state);
  if (smuggling) {
    for (const chip of smuggling.chips) chips.push(chip);
    if (smuggling.warning) warnings.push(smuggling.warning);
  }

  return {
    blocker: blockers[0] || null,
    warning: warnings[0] || null,
    chips,
    smuggling: smuggling || null,
  };
}
