// The Adventure work branches' gates (progression lead 2026-11-20). Pure data + pure reads.
//
// Building (ruling 2026-11-20, "skills unlock complexity gradually"): a new claim board offers the
// basic kit — the first working chain: the Line Core (power), the Geological Extractor (the drill),
// the Cargo Port (storage and export), the Refinery (the first processor) and the Site Relay. The
// advanced machines open a few at a time through the Building skills, in the order a base grows:
//   Foundations    — Gas Tap, Auto-Bore Head, Fabricator        (more inputs, then assembly)
//   Ear to the Rock (builder_tight_packing) — Capacitor Bank, Cryo-Coolant Condenser, Charge Press   (a denser hall)
//   Yard Hand      — Hydraulic Pillar Brace, Sub-Surface Mass Driver, Exotic Lattice Synthesizer,
//                    Geodesic Vein Exciter                                    (the big works)
// A machine already built keeps working whatever the tree says; the gate is read only when the
// player installs a new one. Old saves get the covering skills granted free by the v25->26
// migration, so nobody's board shrinks.

import { activePilotRecord, getPilotCard, pilotHas } from './pilotTree.js';

export const BUILDER_MACHINE_SKILL = Object.freeze({
  sm_gas_tap: 'builder_foundations',
  sm_auto_drill: 'builder_foundations',
  sm_fabricator: 'builder_foundations',
  sm_capacitor_bank: 'builder_tight_packing',
  sm_cryo_condenser: 'builder_tight_packing',
  sm_charge_press: 'builder_tight_packing',
  sm_seismic_brace: 'builder_yard_hand',
  sm_mass_driver: 'builder_yard_hand',
  sm_deep_synthesizer: 'builder_yard_hand',
  sm_harmonic_resonator: 'builder_yard_hand',
});

/** The Building skills in the order they open (each needs the one before). */
export const BUILDER_SKILL_ORDER = Object.freeze(['builder_foundations', 'builder_tight_packing', 'builder_yard_hand']);

/**
 * Null when the player may install this machine kind; otherwise the skill that opens it:
 * { nodeId, name, line } where `line` is the one sentence the board prints.
 */
export function builderMachineLock(state, defId) {
  const nodeId = BUILDER_MACHINE_SKILL[defId];
  if (!nodeId) return null;
  const pilot = activePilotRecord(state);
  if (pilot && Array.isArray(pilot.nodes) && pilot.nodes.includes(nodeId)) return null;
  const card = getPilotCard(nodeId);
  const name = card ? card.name : nodeId;
  return { nodeId, name, line: `Learn ${name} (Building) in the Pilot Tree to build this.` };
}

/** The Building skills (in order, each with its prerequisites) that cover a set of built kinds. */
export function builderSkillsCovering(defIds) {
  let deepest = -1;
  for (const id of defIds || []) {
    const node = BUILDER_MACHINE_SKILL[id];
    if (node) deepest = Math.max(deepest, BUILDER_SKILL_ORDER.indexOf(node));
  }
  return BUILDER_SKILL_ORDER.slice(0, deepest + 1);
}

// ── Trading (ruling 2026-11-20) ──────────────────────────────────────────────────────────────
// A player learns to read the price shapes; the skills make the reading easier, never replace it.
//   trader_long_memory  — the chart shows twice the history (20 minutes instead of 10).
//   trader_market_sense — the chart names the trend in plain words and how long it has run
//                         ("Climbing for 12 min"). Without it no trend is named anywhere.
//   trader_best_buyer   — a good in the hold shows the best price you remember for it, where
//                         and how old.
export const TRADER_HISTORY_SPAN_S = Object.freeze({ plain: 600, longMemory: 1200 });
/** The history RPC's grid for Long Memory (15 s samples), sized to cover the doubled window. */
export const TRADER_LONG_MEMORY_HISTORY = Object.freeze({ spanS: 15 * 95, stepS: 15, limit: 96 });

const TREND_WORDS = Object.freeze({
  steady: 'Steady', climb: 'Climbing', slide: 'Sliding', swing: 'Swinging', squeeze: 'Squeezed', glut: 'Flooded',
});

export function traderHistorySpanS(state) {
  const pilot = activePilotRecord(state);
  return pilot && Array.isArray(pilot.nodes) && pilot.nodes.includes('trader_long_memory')
    ? TRADER_HISTORY_SPAN_S.longMemory : TRADER_HISTORY_SPAN_S.plain;
}

/** "Climbing for 12 min" with Market Sense, '' without it (the chart names no trend). */
export function traderTrendLine(state, regimeState) {
  const pilot = activePilotRecord(state);
  if (!(pilot && Array.isArray(pilot.nodes) && pilot.nodes.includes('trader_market_sense'))) return '';
  if (!regimeState) return '';
  const word = TREND_WORDS[regimeState.kind] || 'Steady';
  const minutes = Math.max(1, Math.round((Number(regimeState.elapsed) || 0) / 60));
  return `${word} for ${minutes} min`;
}

export function traderHasBestBuyer(state) {
  const pilot = activePilotRecord(state);
  return !!(pilot && Array.isArray(pilot.nodes) && pilot.nodes.includes('trader_best_buyer'));
}

// W4-6: the expanded work branches' effect reads. Pure; identity without the node.

/** trader_soft_hands - the player's own trades dent local prices half as hard. */
export function traderDentScale(state) {
  return pilotHas(state, 'trader_soft_hands') ? 0.5 : 1;
}
/** trader_broker_margin - the house take on every buy and sell drops by a third. */
export function traderFeeScale(state) {
  return pilotHas(state, 'trader_broker_margin') ? 0.67 : 1;
}
/** trader_golden_route - trade profits pay half again as much experience. */
export function traderSaleXpMult(state) {
  return pilotHas(state, 'trader_golden_route') ? 1.5 : 1;
}
/** prospector_quick_rover - the rover cruises a quarter faster. */
export function prospectorRoverSpeedScale(state) {
  return pilotHas(state, 'prospector_quick_rover') ? 0.75 : 1;
}
/** prospector_quick_rover - the drill head cools a third again as fast. */
export function prospectorDrillCoolingMult(state) {
  return pilotHas(state, 'prospector_quick_rover') ? 1.35 : 1;
}
/** prospector_deep_assay - deep seams pull a quarter more ore. */
export function prospectorDeepYieldMult(state) {
  return pilotHas(state, 'prospector_deep_assay') ? 1.25 : 1;
}
/** prospector_motherlode - every mined rock yields a third more ore. */
export function prospectorYieldMult(state) {
  return pilotHas(state, 'prospector_motherlode') ? 1.33 : 1;
}
/** builder_tight_seams - machines touching rock or vein gain a quarter adjacency output. */
export function builderAdjacencyMult(state) {
  return pilotHas(state, 'builder_tight_seams') ? 1.25 : 1;
}
/** builder_drone_wing - one extra transport drone slot per claimed rock. */
export function builderBonusDroneSlots(state) {
  return pilotHas(state, 'builder_drone_wing') ? 1 : 0;
}
/** builder_drone_wing - a fifth less upkeep. */
export function builderUpkeepScale(state) {
  return pilotHas(state, 'builder_drone_wing') ? 0.8 : 1;
}
/** builder_foreman - yards store half again as much. */
/** Quick Turn (trader, t2): docked repair/refuel quotes run a third less. */
export function traderServiceScale(state) {
  return pilotHas(state, 'trader_quick_turn') ? 2 / 3 : 1;
}

/** Bulk Ledger (trader, t3): 10+ units in one transaction earns the volume break. */
export const TRADER_VOLUME_QTY = 10;
export function traderVolumeBuyScale(state, qty) {
  return pilotHas(state, 'trader_bulk_ledger') && qty >= TRADER_VOLUME_QTY ? 0.92 : 1;
}
export function traderVolumeSellMult(state, qty) {
  return pilotHas(state, 'trader_bulk_ledger') && qty >= TRADER_VOLUME_QTY ? 1.08 : 1;
}

/** Clean Cut (prospector, t2): the beam builds a third less heat. */
export function prospectorBeamHeatScale(state) {
  return pilotHas(state, 'prospector_clean_cut') ? 2 / 3 : 1;
}

/** Seam Sense (prospector, t3): sustained seam lock ramps yield toward this cap. */
export function prospectorSeamRampCap(state) {
  return pilotHas(state, 'prospector_seam_sense') ? 1.33 : 1;
}

/** Field Kit (builder, t2): claim fees and yard module builds cost a fifth less. */
export function builderClaimCostScale(state) {
  return pilotHas(state, 'builder_field_kit') ? 0.8 : 1;
}

/** Hardened Pads (builder, t3): batteries hit half again as hard, yards self-repair twice as fast. */
export function builderDefenseMult(state) {
  return pilotHas(state, 'builder_hardened_pads') ? 1.5 : 1;
}
export function builderRepairMult(state) {
  return pilotHas(state, 'builder_hardened_pads') ? 2.0 : 1;
}

export function builderStorageMult(state) {
  return pilotHas(state, 'builder_foreman') ? 1.5 : 1;
}
/** builder_foreman - raids wear the yard half as much. */
export function builderRaidWearScale(state) {
  return pilotHas(state, 'builder_foreman') ? 0.5 : 1;
}
