// economyContractTemplates.js — BP-12 packet ECONOMY_BORN_MISSIONS (design/revamp/detail/
// E_salvage_economy_contracts.md). Pure data + pure selection: the driver→offer-shape map that
// turns a live sector-field condition into ONE contract shape, with prose that names the commodity
// AND the cause.
//
// The map is spec-literal (the packet's five arrows):
//   route_surplus            → cargo_delivery (haul the surplus OUT to the neighbor that needs it)
//   route_scarcity           → high-pay cargo_delivery fuel run (bring fuel IN to this station)
//   rising danger            → escort / patrol_clear
//   reach_pressure           → bounty_hunt
//   infrastructure_disruption (station loss) → salvage_retrieval
//
// Selection is keyed to the FIELD DRIVER, never a free roll: `selectEconContract` scores each
// template against the local signal deterministically and returns the dominant one (ties break by
// authored order). RNG is used downstream only for qty/destination variety, from the packet's
// seeded stream mulberry32(hash32(seed, stationId, epoch, 'econContract')).
//
// No new tuning duplication: commodities come from the shipped catalog (fuel run = cmdty_fuel_cells
// by definition; surplus picks are seeded from the legal-trade catalog; salvage pools mirror
// missions.js's own salvage_retrieval commodity pair).

import { ECONOMY_BALANCE as BALANCE } from './economyDerived.js';

// M15 uses the ordinary salvage/delivery lifecycle. The receiver needs a real parts lot;
// a bought replacement and the matching workpiece cut from the marked wreck are equivalent.
export const SHORTAGE_GATE_REPAIR = Object.freeze({
  tag: 'shortage_gate_repair',
  qty: 4,
  correctionDurationS: 180,
  stationTypes: Object.freeze(['refinery', 'fab', 'mining']),
  components: Object.freeze(['cmdty_comp_hullplate', 'cmdty_electronics', 'cmdty_control_unit', 'cmdty_comp_circuitry']),
});

export function isShortageGateRepair(offer) {
  return !!(offer && offer.source === 'economyContract'
    && offer.cause && offer.cause.tag === SHORTAGE_GATE_REPAIR.tag);
}

export function shortageGateRepairProse({ station, commodity, supplier, volume }) {
  return {
    title: `Shortage at the gate: restore ${station}'s ${commodity} stock`,
    line: `${station}'s gate-side parts counter has run dry: deliver ${SHORTAGE_GATE_REPAIR.qty} units ${commodity}.`,
    brief: `Buy replacements at ${supplier}'s market, or cut equivalent parts from the marked approach wreck with a salvage-capable beam (fit a mining beam at Helios Station's outfitter if needed). `
      + `The wreck is claimed: cutting or towing it can provoke the crew. Need ${volume} units of cargo room and permission to dock at ${station}; no deposit or supplied cargo. `
      + 'The public gate route stays open. Decline by leaving this offer; abort from the Mission Log. '
      + 'Wrong or short loads stay yours and the job stays open: replace lost parts, or finish sourcing the lot, then return. '
      + `Delivery restocks the listed parts counter and applies a ${SHORTAGE_GATE_REPAIR.correctionDurationS}s price correction.`,
  };
}

/** Field thresholds that gate an offer at all (a calm field offers NOTHING — golden-sim safe). */
export const ECON_CONTRACT_THRESHOLDS = Object.freeze({
  scarcityPressure: 0.25,   // pricePressure above → scarcity fuel run (the packet's acceptance bar)
  surplusPressure: -0.12,   // pricePressure below → surplus haul-out (kernel's route_surplus band)
  dangerTrendRising: 0.0015, // trend.danger above (kernel's own rising band) → escort/patrol
  dangerFloor: 0.45,        // rising danger must also be materially dangerous before we sell escorts
  // BP-12 BLOCKADE_RELIEF: infrastructure_disruption + scarcity this severe → a relief run. Above
  // the plain scarcity band so a relief run only posts when a station is genuinely besieged, and high
  // enough that the relief template beats station_loss_salvage (the field is BOTH disrupted AND starving).
  blockadeScarcity: 0.45,
});

/** Scarcity pay scales with the LIVE modeled pressure (never a constant — the field sets the pay). */
export const SCARCITY_PAY_SCALE = 1.4;

/**
 * BP-12 BLOCKADE_RELIEF_CONTRACTS: relief-run pay scales with the LIVE modeled scarcity (never a
 * constant — the failureMode is a payout untethered from the field). +0% at the blockade threshold
 * up to ~+140% at full pressure. Higher than SCARCITY_PAY_SCALE because running a blockade is the
 * war-profiteer premium.
 */
export const BLOCKADE_PAY_SCALE = 2.0;

/** BP-12 BLOCKADE_RELIEF: the commodities a besieged station is starving for (relief cargo pool). */
export const BLOCKADE_RELIEF_CMDTYS = Object.freeze(['cmdty_medical', 'cmdty_food', 'cmdty_fuel_cells']);

/**
 * M03 warm cargo. One frozen volatile-lot haul on the ordinary cargo_delivery path.
 * `{limit}` is filled by the hold readout from `handlingLimit`, which is the fragile
 * impact constant (fragileCargo.js FRAGILE_CARGO_HARD_DELTA_V). This file does not
 * import that system: economy already imports this module, and the system imports cargo.
 */
export const WARM_CARGO_CONTRACT = Object.freeze({
  key: 'volatile_lot',
  offerType: 'cargo_delivery',
  source: 'warmCargoContract',
  cmdtyId: 'cmdty_volatiles',
  qty: 10,
  paysCr: 1000,
  handlingLimit: 18,
  stationId: 'station_helios',
  factionId: 'faction_scn',
  destStationId: 'station_ceres',
  destSectorId: 'sector_ceres_belt',
  distance: 8900,
  /** UI-JOB-1: the one-line board row and waypoint label; the brief keeps the full sentence. */
  boardTitle: 'Ice Volatiles for Ceres Refinery',
  /** The full text names the limit's unit. */
  boardText: 'Ice Volatiles for Ceres Refinery. Hard stops spoil it: anything over {limit} m/s of sudden speed change. What lands whole gets paid in full.',
});

// ── C11 — heat × contracts (THE WORLD ANSWERS): the deniable job ─────────────────────────────
// WANTED at an outlaw-friendly berth → the board offers a double-pay run with an ambush clause.
// The pay is the lawful quote × DENIABLE_PAY_SCALE (the same shape as the scarcity/blockade
// scales); the clause is REAL — the encounter director rolls it once at accept (see
// encounterDirector._onDeniableAccepted) at deniableAmbushChance(level).
export const DENIABLE_PAY_SCALE = 2.0;
export const DENIABLE_AMBUSH_CHANCE_MIN = 0.6;  // heat level 1
export const DENIABLE_AMBUSH_CHANCE_MAX = 1.0;  // top heat level (5) — the drop is always staked out
export const DENIABLE_HEAT_LEVEL_MAX = 5;
export const DENIABLE_TRUST_AMBUSH_STEP = 0.08; // odds fall this much per point of fence trust
export const DENIABLE_TRUST_MAX = 3;
export const DENIABLE_CAUSE_TAG = 'wanted_deniable';
export const DENIABLE_AMBUSH_CLAUSE = "No questions, double pay. If someone's waiting at the drop, that's your problem.";
/** Faction personalities that deal with a wanted pilot (the board only trades in what it can hide). */
export const OUTLAW_FRIENDLY_PERSONALITIES = Object.freeze(['pirate', 'smuggler', 'pitborn_patchwork']);

/**
 * deniableAmbushChance(level, trust = 0) -> 0.6 at heat level 1 rising linearly to 1.0 at level 5,
 * minus DENIABLE_TRUST_AMBUSH_STEP per point of positive fence trust (floor 0). PURE.
 * Level < 1 (not wanted at accept) clamps to the floor — the clause was priced for a wanted pilot.
 */
export function deniableAmbushChance(level, trust = 0) {
  const lv = Math.min(DENIABLE_HEAT_LEVEL_MAX, Math.max(1, Math.floor(Number(level) || 1)));
  const t = (lv - 1) / (DENIABLE_HEAT_LEVEL_MAX - 1);
  const base = DENIABLE_AMBUSH_CHANCE_MIN + (DENIABLE_AMBUSH_CHANCE_MAX - DENIABLE_AMBUSH_CHANCE_MIN) * t;
  // THE WORLD REMEMBERS (U-B): a fence that trusts the pilot sets them up less. Additive and
  // one-sided - trust 0 (the default) and any negative trust return the C11 number untouched.
  const trusted = Math.min(DENIABLE_TRUST_MAX, Math.max(0, Math.round(Number(trust) || 0)));
  return trusted > 0 ? Math.max(0, base - DENIABLE_TRUST_AMBUSH_STEP * trusted) : base;
}

/**
 * The template bank, in authored priority order (used as the deterministic tie-break).
 * Each entry:
 *   key       — stable template id (also the offer's cause key)
 *   offerType — a shipped missions.js type (routes through the existing accept path unchanged)
 *   causeTag(signal)  — the enumerated driver tag this offer traces to (axis-qualified)
 *   strength(signal)  — dominance score; 0/negative = not applicable to this field state
 *   cause     — prose template naming the commodity + the cause ({commodity}/{sector}/{station})
 */
export const ECON_CONTRACT_TEMPLATES = Object.freeze([
  // ── C11 DENIABLE_JOB — keyed to the PLAYER's heat (ctx), not the field. Zero without ctx, so
  // selectEconContract(signal) stays byte-compatible for every existing caller. ──
  Object.freeze({
    key: 'deniable_job',
    offerType: 'cargo_delivery',
    causeAxis: 'heat',
    appliesTag: DENIABLE_CAUSE_TAG,
    contextual: true, // strength reads ctx (and tolerates a null field signal)
    strength(signal, ctx) {
      if (!ctx || ctx.wanted !== true || ctx.outlawFriendly !== true) return 0;
      const level = Math.min(DENIABLE_HEAT_LEVEL_MAX, Math.max(1, Math.floor(Number(ctx.heatLevel) || 1)));
      // Outranks every field template (max ~5.x): a wanted pilot at a fence is offered THIS.
      return 8 + level * 0.1 + (ctx.blackmarket === true ? 0.5 : 0);
    },
    cause: `{station} has a crate that never touched a manifest — {commodity}, off the books, wanted pilots welcome. ${DENIABLE_AMBUSH_CLAUSE}`,
  }),
  // ── BP-12 BLOCKADE_RELIEF_CONTRACTS — first so it wins the authored-order tie-break when a
  // sector is BOTH infrastructure-disrupted AND deeply scarce (the besieged-station condition).
  // The relief run is a cargo_delivery whose pay scales with the LIVE scarcity and whose card names
  // the blockade cause. The danger tag is real: the field is disrupted, so the escort/patrol template
  // fires alongside on the same driver (the escort leg is the existing patrol_clear/escort path). ──
  Object.freeze({
    key: 'blockade_relief',
    offerType: 'cargo_delivery',
    causeAxis: 'pricePressure',
    appliesTag: 'infrastructure_disruption',
    strength(signal) {
      const disrupted = signal.driver.pricePressure === 'infrastructure_disruption'
        || signal.driver.danger === 'infrastructure_disruption';
      // Only fires when the station is BOTH disrupted AND starving past the blockade threshold — a
      // disrupted-but-fed station posts salvage (station_loss_salvage), not a relief run.
      const starving = signal.pricePressure > ECON_CONTRACT_THRESHOLDS.blockadeScarcity;
      return (disrupted && starving) ? 4 + signal.pricePressure : 0;
    },
    cause: '{station} is besieged — blockade has {commodity} running dry. Run relief cargo in past the interdiction and the station pays war-prices to keep breathing.',
  }),
  Object.freeze({
    key: 'station_loss_salvage',
    offerType: 'salvage_retrieval',
    causeAxis: 'pricePressure',
    appliesTag: 'infrastructure_disruption',
    strength(signal) {
      const tagged = signal.driver.pricePressure === 'infrastructure_disruption'
        || signal.driver.danger === 'infrastructure_disruption';
      return tagged ? 3 + Math.abs(signal.pricePressure) : 0;
    },
    cause: 'Station infrastructure was lost near {sector} — recover {commodity} from the debris before the scrappers do.',
  }),
  Object.freeze({
    key: 'scarcity_fuel_run',
    offerType: 'cargo_delivery',
    causeAxis: 'pricePressure',
    appliesTag: 'route_scarcity',
    strength(signal) {
      return (signal.driver.pricePressure === 'route_scarcity'
        && signal.pricePressure > ECON_CONTRACT_THRESHOLDS.scarcityPressure)
        ? 2 + signal.pricePressure : 0;
    },
    cause: 'Route scarcity has {station} short of {commodity} — supply lanes into {sector} are failing to deliver, and the station pays a premium to cover the gap.',
  }),
  Object.freeze({
    key: 'surplus_haul_out',
    offerType: 'cargo_delivery',
    causeAxis: 'pricePressure',
    appliesTag: 'route_surplus',
    strength(signal) {
      return (signal.driver.pricePressure === 'route_surplus'
        && signal.pricePressure < ECON_CONTRACT_THRESHOLDS.surplusPressure)
        ? 2 + Math.abs(signal.pricePressure) : 0;
    },
    cause: 'A local surplus has {commodity} stacking up at {station} — haul it out of {sector} to a market that still pays.',
  }),
  Object.freeze({
    key: 'reach_bounty',
    offerType: 'bounty_hunt',
    causeAxis: 'danger',
    appliesTag: 'reach_pressure',
    strength(signal) {
      return signal.driver.danger === 'reach_pressure' ? 1.5 + signal.danger : 0;
    },
    cause: 'Crimson Reach raiders are pushing into {sector} — a bounty is posted on the wing working the lanes.',
  }),
  Object.freeze({
    key: 'rising_danger_escort',
    offerType: 'escort', // resolved to patrol_clear for contested_space by the planner
    causeAxis: 'danger',
    appliesTag: 'rising_danger',
    strength(signal) {
      const rising = (signal.trend.danger || 0) > ECON_CONTRACT_THRESHOLDS.dangerTrendRising;
      const tagged = signal.driver.danger === 'contested_space'
        || signal.driver.danger === 'interdiction_wave'
        || signal.driver.danger === 'graph_flow';
      return (rising && tagged && signal.danger > ECON_CONTRACT_THRESHOLDS.dangerFloor)
        ? 1 + signal.danger : 0;
    },
    cause: 'Danger on the {sector} lanes is rising — traffic out of {station} wants guns alongside until it clears.',
  }),
]);

/**
 * selectEconContract(signal) -> { template, strength, causeTag } | null. PURE + deterministic:
 * scores every template against the local signal; the dominant driver wins; ties break by authored
 * order. A calm field selects nothing.
 */
export function selectEconContract(signal, ctx = null) {
  const fieldOk = !!(signal && signal.driver && signal.trend);
  // Contextual (player-situation) templates may still fire over a missing field signal.
  if (!fieldOk && !(ctx && typeof ctx === 'object')) return null;
  let best = null;
  for (const template of ECON_CONTRACT_TEMPLATES) {
    if (!fieldOk && template.contextual !== true) continue;
    const strength = template.contextual === true
      ? template.strength(fieldOk ? signal : null, ctx)
      : template.strength(signal);
    if (!(strength > 0)) continue;
    if (!best || strength > best.strength) {
      const causeTag = template.appliesTag === 'rising_danger' ? signal.driver.danger : template.appliesTag;
      best = { template, strength, causeTag };
    }
  }
  return best;
}

/**
 * isCalmField(signal) -> boolean. PURE: true when no field-contract template fires.
 * Used by checks and preflight adapters that need a strict silent no-op on quiet sectors.
 */
export function isCalmField(signal) {
  return selectEconContract(signal) == null;
}

/**
 * thresholdGate(signal, key) -> boolean. PURE diagnostic for the named ECON_CONTRACT_THRESHOLDS
 * gate (scarcity / surplus / dangerFloor / blockadeScarcity). Does not select a template.
 */
export function thresholdGate(signal, key) {
  if (!signal) return false;
  const t = ECON_CONTRACT_THRESHOLDS;
  switch (key) {
    case 'scarcity':
      return signal.driver
        && signal.driver.pricePressure === 'route_scarcity'
        && signal.pricePressure > t.scarcityPressure;
    case 'surplus':
      return signal.driver
        && signal.driver.pricePressure === 'route_surplus'
        && signal.pricePressure < t.surplusPressure;
    case 'blockade': {
      const disrupted = signal.driver
        && (signal.driver.pricePressure === 'infrastructure_disruption'
          || signal.driver.danger === 'infrastructure_disruption');
      return !!(disrupted && signal.pricePressure > t.blockadeScarcity);
    }
    case 'risingDanger': {
      const rising = (signal.trend && signal.trend.danger || 0) > t.dangerTrendRising;
      const tagged = signal.driver && (
        signal.driver.danger === 'contested_space'
        || signal.driver.danger === 'interdiction_wave'
        || signal.driver.danger === 'graph_flow'
      );
      return !!(rising && tagged && signal.danger > t.dangerFloor);
    }
    default:
      return false;
  }
}

// ── G06 first-trade teaching contract (authored, seed-stable) ───────────────────────────────
// One corridor-facing board-shaped offer that teaches accept → cargo → deliver → receipt.
// Offered at Helios Station on/after first dock; consumption uses existing missions accept,
// cargo writer, delivery, economy grant, and mission receipt seams.

export const FIRST_TRADE_CONTRACT_KEY = 'first_trade_loop';
export const FIRST_TRADE_CONTRACT_SOURCE = 'firstTradeContract';
export const FIRST_TRADE_CONTRACT_STATION_ID = 'station_helios';
export const FIRST_TRADE_CONTRACT_DEST_STATION_ID = 'station_tethys';
export const FIRST_TRADE_CONTRACT_DEST_SECTOR_ID = 'sector_tethys_junction';

/**
 * Authored first trade contract template.
 * Fields: reason (why this job exists), terms (pays/clock/risk/stake/miss), cargo manifest,
 * and receipt shape expectations for completion.
 */
export const FIRST_TRADE_CONTRACT = Object.freeze({
  key: FIRST_TRADE_CONTRACT_KEY,
  source: FIRST_TRADE_CONTRACT_SOURCE,
  offerType: 'cargo_delivery',
  stationId: FIRST_TRADE_CONTRACT_STATION_ID,
  factionId: 'faction_scn',
  destStationId: FIRST_TRADE_CONTRACT_DEST_STATION_ID,
  destSectorId: FIRST_TRADE_CONTRACT_DEST_SECTOR_ID,
  // True station-to-station run: Helios → Tethys gate is ~4,200 wu, the Tethys arrival leg is
  // ~4,700 wu. The old 1,800 quoted a run half as long as the corridor the player actually
  // flies, and priced it below the ~430 cr round-trip gate tolls — the teaching trade taught
  // that trade loses money.
  distance: 8900,
  title: 'First haul: 8 Fuel Cells to Tethys',
  brief: 'Sealed fuel for the Tethys Trade Hub. Gate tolls come out of the run — this pay clears them. Accept, hold the manifest, dock, collect.',
  reason: 'Helios logistics needs one reliable corridor haul — deliver sealed Fuel Cells to the Tethys Trade Hub so the first trade ledger closes cleanly.',
  preloadedCargo: true,
  terms: Object.freeze({
    // Authored corridor rate. The wage quote for an honest 8,900 wu tier-0 run is 455 cr,
    // which the mandatory 440 cr round-trip tolls would eat to +15 — the same trap as before,
    // one number later. The first trade is a teaching contract: it pays the starter-job band
    // (760 cr, cf. starterJobs 420-760) so the lesson ends with the tolls cleared and a
    // worker's margin left over.
    paysCr: 760,
    clockS: 1200,
    riskTier: 0,
    stakeCr: 0,
    miss: 'Board closes the file without payment if the deadline lapses or the run is abandoned.',
  }),
  cargo: Object.freeze({
    cmdtyId: 'cmdty_fuel_cells',
    qty: 8,
    preloaded: true,
    label: 'Fuel Cells',
  }),
  receipt: Object.freeze({
    outcome: 'completed',
    requiredFields: Object.freeze([
      'id', 'missionId', 'title', 'type', 'outcome', 'reason', 'at_s',
      'rewardCr', 'collateralRefundCr', 'collateralLostCr', 'stationId', 'destStationId',
    ]),
  }),
});

/**
 * Build a deterministic board-shaped first-trade offer.
 * Same seed ⇒ same offer id and terms (generation determinism).
 * Pure: does not mutate state.
 */
export function buildFirstTradeOffer(seed = 1, options = {}) {
  const template = FIRST_TRADE_CONTRACT;
  const seedN = (Number(seed) || 1) >>> 0;
  const nonce = options && options.nonce != null ? String(options.nonce) : '0';
  // Stable id: first_trade_<seed> — independent of simTime so re-docks do not re-roll terms.
  const id = `first_trade_${seedN.toString(16)}_${nonce}`;
  const qty = template.cargo.qty;
  const cmdtyId = template.cargo.cmdtyId;
  const unitVal = BALANCE.commodities[cmdtyId].basePrice; // sealed client principal, never paid twice
  const cargoValue = unitVal * qty;
  const reward_cr = template.terms.paysCr;
  const time_limit_s = template.terms.clockS;
  const collateral_cr = template.terms.stakeCr;
  const riskTier = template.terms.riskTier;
  const reason = template.reason;
  return {
    id,
    source: template.source,
    type: template.offerType,
    stationId: template.stationId,
    factionId: template.factionId,
    reward_cr,
    time_limit_s,
    // Instance path reads duration_s for deadline_s; keep both aligned.
    duration_s: time_limit_s,
    collateral_cr,
    riskTier,
    destStationId: template.destStationId,
    destSectorId: template.destSectorId,
    distance: template.distance,
    preloadedCargo: template.preloadedCargo,
    params: {
      cmdtyId,
      qty,
      cargoValue,
      fValue: 1 + cargoValue / 8000,
      taskTime: 20,
      passengers: 0,
    },
    title: template.title,
    brief: template.brief,
    summary: reason,
    description: reason,
    cause: {
      tag: template.key,
      axis: 'corridor_first_trade',
      line: reason,
      fingerprint: `first_trade:${seedN}:${nonce}`,
    },
    terms: {
      paysCr: reward_cr,
      clockS: time_limit_s,
      riskTier,
      stakeCr: collateral_cr,
      miss: template.terms.miss,
    },
    cargo: {
      cmdtyId,
      qty,
      preloaded: true,
      label: template.cargo.label,
    },
    receipt: {
      outcome: template.receipt.outcome,
      requiredFields: [...template.receipt.requiredFields],
    },
    teach: 'Accept → keep the sealed cargo aboard → dock at the marked destination → collect payment.',
    storyTag: null,
    expiresAtEpoch: Number.isFinite(Number(options.expiresAtEpoch))
      ? Math.floor(Number(options.expiresAtEpoch))
      : 999999,
  };
}

/** Fill an offer's cause prose. PURE. */
export function fillCause(template, tokens) {
  return String(template)
    .replace(/\{commodity\}/g, tokens.commodity || 'goods')
    .replace(/\{sector\}/g, tokens.sector || 'this sector')
    .replace(/\{station\}/g, tokens.station || 'the station')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * NXB-043 — the starvation row's title+cause line, shared between the emit-only producer
 * (economyContracts posts it) and the board owner (missions re-quotes it when the live
 * deficit moves). One builder keeps the posted row and the refreshed row in the same voice.
 * `rivalName` marks the competing pair: two yards bidding on the same finite feedstock.
 * `rivalStillHungry` lets a refreshed row admit the other berth was fed. PURE.
 */
export function starvedOfferProse({ qty, commodity, destName, rivalName = null, rivalStillHungry = true }) {
  const amount = `${Math.max(1, Math.floor(Number(qty) || 1))} units ${commodity || 'cargo'}`;
  if (rivalName) {
    const line = rivalStillHungry
      ? `${destName} and ${rivalName} are bidding on the same ${commodity} — one hold of `
        + `feedstock won't cover both yards. The first delivery takes the premium; the loser keeps waiting.`
      : `${rivalName}'s hopper filled — ${destName}'s ${commodity} bid stands alone now. `
        + `Its line is still idling on an empty hopper.`;
    return {
      title: `Feedstock bid: ${amount} to ${destName} — ${rivalName} wants the same`,
      line,
    };
  }
  return {
    title: `Yard feed run: ${amount} into ${destName} (line starved)`,
    line: `${destName}'s yard is starving for ${commodity} — its line is idling on an empty hopper. `
      + `Run feedstock in and the berth pays the scarcity premium while it lasts.`,
  };
}
