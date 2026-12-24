// causePhrases.js — BP-12 packet CAUSE_LEDGER_TOOLTIP (design/revamp/detail/E_salvage_economy_contracts.md).
//
// THE tag→template bank, ONE source of truth for the cause ledger's prose. Pure data: no DOM, no
// bus, no imports of live systems. Each key below is an ENUMERATED driver tag produced by
// dangerModel.classifyDrivers (src/systems/dangerModel.js) — the only causes the ledger may
// surface. The packet's gate rule ("no economy change without cause") is enforced structurally:
// a tag with no entry here renders NOTHING (never invented free text), and the check script
// (scripts/check-cause-ledger.mjs) pins this bank to the kernel's literal tag set in BOTH
// directions — a kernel tag missing here fails, and an entry here the kernel can't produce fails.
//
// Template tokens (filled by causeLedger.driverPhrase, all optional per template):
//   {dir}     — per-axis direction word from the signal's trend sign (DIRECTION_WORDS below)
//   {faction} — the sector's dominant faction short name (from FACTION_META)
//   {sector}  — the sector display name
//
// Prose notes: "Meridian" / "Concord" / "Reach" / "Vael" appear verbatim where the tag itself
// names the faction (meridian_transmission is BY DEFINITION the MTS trade network) — that is the
// tag's meaning, not invention.

/** Per-axis direction words, chosen by the sign of trend[axis]. */
export const DIRECTION_WORDS = Object.freeze({
  danger: Object.freeze({ up: 'rising', down: 'easing', flat: 'holding steady' }),
  pricePressure: Object.freeze({ up: 'climbing', down: 'falling', flat: 'holding steady' }),
  influence: Object.freeze({ up: 'consolidating', down: 'slipping', flat: 'holding' }),
});

/** Trend magnitudes below this (per day) read as "flat" — matches the kernel's own ~0.002 bands. */
export const TREND_EPSILON = 1e-4;

export const CAUSE_PHRASES = Object.freeze({
  // ── danger axis: why hostile exposure is what it is ──────────────────────────────────────────
  danger: Object.freeze({
    graph_flow: 'Trouble coming into {sector} from next door. Danger {dir}.',
    structural_baseline: 'No more trouble than usual.',
    vael_frontier: 'Vael frontier. Hostile ground.',
    concord_patrols: 'Concord sent patrols. Danger {dir}.',
    reach_pressure: 'Crimson Reach raiders on the lanes. Danger {dir}.',
    contested_space: 'Two sides fighting here. Watch the crossfire.',
    combat_suppression: 'Fewer guns left on the lane. Danger {dir}.',
    combat_disruption: 'A lawful ship went down here.',
    infrastructure_disruption: 'Station took a hit. Lanes exposed.',
    interdiction_wave: 'Ships got stopped on the trade lanes.',
    transit_incident: 'Ambush on the way in.',
    freight_attrition: 'Freighters hit. Cargo loose. Danger {dir}.',
    dock_slam: 'A ship tore through the docking ring. Yard shut.',
  }),

  // ── pricePressure axis: why prices moved (the "why prices changed" tooltip) ──────────────────
  pricePressure: Object.freeze({
    market_balance: 'Enough stock to go round. Prices steady.',
    meridian_transmission: 'Meridian lanes moved the market. Prices {dir}.',
    route_scarcity: 'Loads aren’t getting through. Prices {dir}.',
    route_surplus: 'Goods piling up on the dock. Prices {dir}.',
    trade_shock: 'Big trade just went through. Prices {dir}.',
    infrastructure_disruption: 'Lost part of the supply line. Prices {dir}.',
    freight_attrition: 'Freighters going down loaded. Prices {dir}.',
    ore_flood: 'Haulers scooping ore off a split seam. Prices {dir}.',
    dock_slam: 'Docking ring wrecked. Yard shut. Prices {dir}.',
    lane_disruption: 'A hauler got pulled off course. Load came late. Prices {dir}.',
  }),

  // ── influence axis: why control looks the way it does ────────────────────────────────────────
  influence: Object.freeze({
    territorial_anchor: '{faction} holds {sector} uncontested.',
    territorial_shift: '{faction} has the upper hand.',
    contested_influence: 'Still fighting. {faction} barely ahead.',
    territory_flip: '{faction} took the sector.',
    combat_attrition: 'The side holding this sector is losing ships.',
  }),
});

/** The three signal axes, in display order. */
export const CAUSE_AXES = Object.freeze(['danger', 'pricePressure', 'influence']);
