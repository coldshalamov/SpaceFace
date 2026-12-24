// Authored M3 career contracts. These are ordinary missions-system offers: missions owns the
// active id, objective marker, target spawning, settlement, cargo/credit receipts, and save data.
// CareerOrigins only records which authored link comes next.

import { hash32 } from '../../core/rng.js';
import { NEW_GAME } from '../../data/newGameDefaults.js';
import { YARD_WRIT, yardWritTerms } from './hunterOriginData.js';

export const ORIGIN_ROUTE_STATUS = Object.freeze({
  IDLE: 'idle',
  ACTIVE: 'active',
  RECOVERING: 'recovering',
  COMPLETED: 'completed',
  ABANDONED: 'abandoned',
});

export const ORIGIN_ROLE_KITS = Object.freeze({
  hauler: Object.freeze({
    defId: 'mod_market_data_s',
    label: 'Market Data Uplink S',
    tradeoff: 'Uses the Hitch utility slot. Check prices before you haul.',
  }),
  hunter: Object.freeze({
    defId: 'mod_ram_plate',
    label: 'Ram Plate',
    tradeoff: 'Occupies the Hitch utility slot; favors close pursuit over freight or extraction tools.',
    // The Mule and the Shiv leave the yard with a Ram Plate already bolted on.
    whenHeld: Object.freeze({
      defId: 'mod_grip_bumper_s',
      label: 'Grip Bumper S',
      issuedBy: 'Helios',
      tradeoff: 'Occupies the utility slot; Boost catches a light runner on the nose and carries it.',
    }),
  }),
  prospector: Object.freeze({
    defId: 'mod_winch_hd',
    label: 'Heavy-Duty Winch',
    tradeoff: 'Uses the Hitch utility slot. Pull heavier loads.',
  }),
});

/** The kit this pilot is paid: the career's own, or its stand-in when they already hold that part. */
export function originRoleKitFor(careerId, player) {
  const kit = ORIGIN_ROLE_KITS[careerId];
  if (!kit?.whenHeld) return kit || null;
  const held = (player?.moduleInventory || []).some((item) => item?.defId === kit.defId)
    || (player?.ownedShips || []).some((ship) => (ship?.fittings || []).includes(kit.defId));
  return held ? kit.whenHeld : kit;
}

// The Hitch ships with one utility slot, and the generic new-game fit fills it with the
// drill amp. A career's role kit is that same slot. Requiring the amp AND the kit is a
// loadout the hull cannot wear — the kit replaces the amp.
export const CAREER_STARTER_DISPLACED_UTILITY = 'mod_drill_amp';

export function careerStarterModuleIds(careerId) {
  const kit = ORIGIN_ROLE_KITS[careerId];
  const base = (NEW_GAME.fittedModules || []).filter((id) => id !== CAREER_STARTER_DISPLACED_UTILITY);
  return Object.freeze(kit ? [...base, kit.defId] : base.slice());
}

// The three first-dock paths must read differently through physical game authorities, not just
// through copy.  This compact contract is also persisted into the acceptance receipt so save/load,
// telemetry, and later UI work can report what the player actually signed up to do.
export const ORIGIN_PHYSICAL_IDENTITIES = Object.freeze({
  hauler: Object.freeze({
    lane: 'freight',
    verb: 'carry',
    cargo: Object.freeze({ mode: 'manifest', commodityId: 'cmdty_food', qty: 8 }),
    loadout: ORIGIN_ROLE_KITS.hauler,
  }),
  hunter: Object.freeze({
    lane: 'warrant',
    verb: 'intercept',
    cargo: null,
    loadout: ORIGIN_ROLE_KITS.hunter,
  }),
  prospector: Object.freeze({
    lane: 'extraction',
    verb: 'survey',
    cargo: Object.freeze({ mode: 'mine_then_sell', commodityId: 'cmdty_ore_iron', qty: 6 }),
    loadout: ORIGIN_ROLE_KITS.prospector,
  }),
});

// A clean first-pass lethal route earns 2,100 cr including the 650 cr completion award.
// Delivering the first mark alive instead adds 160 cr for the tow home.
// Retries haircut below this amount. Timed travel/combat/repair viability is proven by
// scripts/lib/balance/hunterPublicRoute.js (npm run check:m3:hunter-route), not by settlement alone.
export const HUNTER_ORIGIN_CLEAN_GROSS_ENVELOPE_CR = 2100;

const HUNTER_CONTRACTS = Object.freeze([
  Object.freeze({
    id: 'yard_writ', title: 'Rook Nine at the yard', type: 'bounty_hunt',
    stationId: 'station_helios', destSectorId: 'sector_helios_prime', factionId: 'faction_scn',
    riskTier: 0, rewardCr: YARD_WRIT.rewardCr,
    description: yardWritTerms(YARD_WRIT.rewardCr),
    objective: 'Rook Nine · dead or alive',
    storyTarget: Object.freeze({
      id: YARD_WRIT.targetId, name: 'Rook Nine', label: 'ROOK NINE — WARRANT',
      role: 'probationary_writ', archetype: 'wasp_swarmer', factionId: 'faction_reach',
      // The Memorial Array is inside Helios Station's lawful sanctuary. The opening writ belongs
      // at the already-authored outer-yard wreck instead: far enough from both lawful stations for
      // a legal interception, while still remaining a short, readable first contract from Helios.
      zoneId: 'mission_helios_yard_perimeter', anchorId: 'poi_helios_yard', anchorRadius: 180,
    }),
  }),
  Object.freeze({
    id: 'belt_pursuit', title: 'Hunt Red Ledger', type: 'bounty_hunt',
    stationId: 'station_helios', destSectorId: 'sector_ceres_belt', factionId: 'faction_scn',
    riskTier: 1, rewardCr: 480,
    description: 'Red Ledger’s running through Ceres. Stay close. Watch the crossfire.',
    objective: 'Hunt Red Ledger in the Ceres Belt',
    storyTarget: Object.freeze({
      id: 'origin_hunter_belt_mark', name: 'Red Ledger', label: 'RED LEDGER — WARRANT',
      role: 'pursuit_writ', archetype: 'reaver_pirate', factionId: 'faction_reach',
      zoneId: 'zone_ceres_ambush',
    }),
  }),
  Object.freeze({
    id: 'junction_counter', title: 'Catch Needle Wake', type: 'bounty_hunt',
    stationId: 'station_ceres', destSectorId: 'sector_tethys_junction', factionId: 'faction_scn',
    riskTier: 1, rewardCr: 650,
    description: 'Needle Wake’s at Tethys. Watch for the turn. Keep your fire off the traffic.',
    objective: 'Hunt Needle Wake at Tethys',
    storyTarget: Object.freeze({
      id: 'origin_hunter_junction_mark', name: 'Needle Wake', label: 'NEEDLE WAKE — WARRANT',
      role: 'counterplay_writ', archetype: 'corsair_raider', factionId: 'faction_reach',
      zoneId: 'zone_tethys_blackmkt',
    }),
  }),
]);

const PROSPECTOR_CONTRACTS = Object.freeze([
  Object.freeze({
    id: 'ceres_survey', title: 'Ceres Survey Sample', type: 'recon_scan',
    stationId: 'station_helios', destSectorId: 'sector_ceres_belt', factionId: 'faction_dmc',
    riskTier: 0, rewardCr: 220,
    description: 'Scan a field at Ceres. Cut 3 iron from the seam you scanned.',
    objective: 'Survey a Ceres field and mine a 3u iron sample',
    params: Object.freeze({
      scanTargets: 1,
      originSurveySample: true,
      sampleCmdtyId: 'cmdty_ore_iron',
      sampleQty: 3,
      surveyComplete: false,
    }),
  }),
  Object.freeze({
    id: 'iron_sample', title: 'Iron Seam Sample', type: 'mining_quota',
    stationId: 'station_helios', destSectorId: 'sector_ceres_belt', factionId: 'faction_dmc',
    riskTier: 0, rewardCr: 220, description: 'I need 6 iron from Ceres. Scan the seam before you cut.',
    objective: 'Mine 6u iron in Ceres', params: Object.freeze({ cmdtyId: 'cmdty_ore_iron', qty: 6 }),
  }),
  Object.freeze({
    id: 'refinery_assay', title: 'Refinery Assay', type: 'bulk_trade',
    stationId: 'station_ceres', destStationId: 'station_ceres',
    destSectorId: 'sector_ceres_belt', factionId: 'faction_dmc',
    riskTier: 0, rewardCr: 260, description: 'Sell 6 iron at Ceres Refinery. The buyer’s at Market.',
    objective: 'Sell 6u iron at Ceres Refinery', params: Object.freeze({ cmdtyId: 'cmdty_ore_iron', qty: 6 }),
  }),
]);

export const CAREER_ORIGIN_CONTRACTS = Object.freeze({
  hunter: HUNTER_CONTRACTS,
  prospector: PROSPECTOR_CONTRACTS,
});

export function createOriginRouteState(careerId) {
  return {
    careerId,
    status: ORIGIN_ROUTE_STATUS.IDLE,
    contractIndex: 0,
    activeMissionId: null,
    activeOfferId: null,
    attempt: 0,
    completedContractIds: [],
    startedAtS: null,
    completedAtS: null,
    lastFailure: null,
    upgradeGranted: false,
  };
}

export function normalizeOriginRouteState(careerId, raw) {
  const base = createOriginRouteState(careerId);
  if (!raw || typeof raw !== 'object') return base;
  const defs = CAREER_ORIGIN_CONTRACTS[careerId] || [];
  const status = Object.values(ORIGIN_ROUTE_STATUS).includes(raw.status) ? raw.status : base.status;
  return {
    ...base,
    ...raw,
    careerId,
    status,
    contractIndex: Math.max(0, Math.min(defs.length, Number.isInteger(raw.contractIndex) ? raw.contractIndex : 0)),
    activeMissionId: raw.activeMissionId == null ? null : String(raw.activeMissionId),
    activeOfferId: raw.activeOfferId == null ? null : String(raw.activeOfferId),
    attempt: Math.max(0, Number.isInteger(raw.attempt) ? raw.attempt : 0),
    completedContractIds: Array.isArray(raw.completedContractIds)
      ? raw.completedContractIds.map(String).filter((id) => defs.some((def) => def.id === id))
      : [],
    upgradeGranted: !!raw.upgradeGranted,
  };
}

export function originContractFee(base, attempt = 0) {
  return Math.max(1, Math.round(base * Math.max(0.7, 1 - attempt * 0.15)));
}

export function buildOriginContractOffer(state, careerId, contractIndex, attempt = 0) {
  const def = CAREER_ORIGIN_CONTRACTS[careerId] && CAREER_ORIGIN_CONTRACTS[careerId][contractIndex];
  if (!def) return null;
  const seed = ((state && state.meta && state.meta.seed) || state && state.seed || 1) >>> 0 || 1;
  const suffix = hash32(seed, 'career_origin', careerId, def.id, attempt | 0).toString(16);
  const reward_cr = originContractFee(def.rewardCr, attempt);
  const description = def.storyTarget?.id === YARD_WRIT.targetId ? yardWritTerms(reward_cr) : def.description;
  const params = {
    ...(def.params || {}),
    taskTime: def.type === 'bounty_hunt' ? 45 : 20,
    fValue: 1,
  };
  return {
    id: `mo_${careerId}_${def.id}_${suffix}`,
    type: def.type,
    title: def.title,
    description,
    brief: description,
    stationId: def.stationId,
    factionId: def.factionId,
    riskTier: def.riskTier,
    reward_cr,
    collateral_cr: 0,
    destStationId: def.destStationId || null,
    destSectorId: def.destSectorId,
    params,
    storyTag: `origin.${careerId}.v1:${def.id}`,
    originCareer: careerId,
    originContractId: def.id,
    originContractIndex: contractIndex,
    markerId: `origin:${careerId}:${def.id}`,
    markerKind: 'mission-objective',
    mapLabel: def.objective,
    storyTarget: def.storyTarget ? { ...def.storyTarget } : null,
  };
}
