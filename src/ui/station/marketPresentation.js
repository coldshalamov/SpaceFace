// W4: pilot work-branch skills made visible at point of use. Pure readers — every helper
// returns plain-English receipt lines for owned skills and nothing for a fresh pilot, so the
// market, the rock readout and the industry floor can show the skills working without any of
// them owning the rules (the rules live in src/data/pilotWork.js).

import {
  traderFeeScale,
  traderDentScale,
  traderSaleXpMult,
  prospectorDeepYieldMult,
  builderAdjacencyMult,
  builderBonusDroneSlots,
  builderUpkeepScale,
  builderStorageMult,
  builderRaidWearScale,
  TRADER_VOLUME_QTY,
  traderServiceScale,
  traderVolumeBuyScale,
  builderClaimCostScale,
  builderDefenseMult,
} from '../../data/pilotWork.js';

/**
 * Trading skill tags for the market quote/receipt area. Only owned skills produce a line,
 * each named after its card so the pilot connects cause and effect.
 */
export function activeTradingSkillBadges(state) {
  const out = [];
  if (traderServiceScale(state) < 1) out.push('Quick Turn · −33% repair & fuel');
  if (traderVolumeBuyScale(state, TRADER_VOLUME_QTY) < 1) out.push('Bulk Ledger · 10+ lot volume break');
  if (traderFeeScale(state) < 1) out.push('House Terms · −33% broker fee');
  if (traderDentScale(state) < 1) out.push('Soft Hands · gentler price impact');
  if (traderSaleXpMult(state) > 1) out.push('Golden Route · +50% trade XP');
  return Object.freeze(out);
}

/**
 * Golden Route's card promise, fulfilled: the best destination the pilot actually knows for
 * this commodity. Reads the pilot's own market memory — never prices they have not seen.
 * Null when the skill is unowned or no better market is known.
 */
export function goldenRouteTipForCommodity(state, commodityId, currentSectorId) {
  if (!(traderSaleXpMult(state) > 1)) return null;
  if (!commodityId) return null;
  const memory = state && state.economy && state.economy.marketMemory;
  if (!memory || typeof memory !== 'object') return null;
  let best = null;
  for (const key of Object.keys(memory)) {
    const entry = memory[key];
    if (!entry || typeof entry !== 'object') continue;
    if (entry.commodityId && entry.commodityId !== commodityId) continue;
    const rows = entry.commodities && commodityId ? entry.commodities[commodityId] : entry;
    const sell = Number(rows && (rows.sell != null ? rows.sell : rows.sellPrice));
    if (!(sell > 0)) continue;
    const sectorId = entry.sectorId || null;
    if (sectorId && currentSectorId && sectorId === currentSectorId) continue;
    if (!best || sell > best.sell) {
      best = { sell, sectorId, stationName: entry.stationName || entry.stationId || key, sectorName: entry.sectorName || null };
    }
  }
  if (!best) return null;
  const where = best.sectorName || best.stationName;
  if (!where) return null;
  return `Golden Route tip: stronger demand in ${where}`;
}

/**
 * Core Assay's card promise, fulfilled: a deep-seam richness suffix for asteroid readouts.
 * Empty string when the skill is unowned so the caller can append unconditionally.
 */
export function coreAssayVeinSuffix(state) {
  if (!(prospectorDeepYieldMult(state) > 1)) return '';
  return ' · Core Assay: rich deep veins (+25%)';
}

/**
 * One compact line naming the owned Building perks for the industry/automation floor.
 * Null when the pilot owns none — a fresh pilot sees zero clutter.
 */
export function activeBuilderSkillSummary(state) {
  const parts = [];
  if (builderAdjacencyMult(state) > 1) parts.push('Adjacency +25%');
  if (builderBonusDroneSlots(state) > 0) parts.push('+1 drone bay');
  if (builderUpkeepScale(state) < 1) parts.push('−20% upkeep');
  if (builderStorageMult(state) > 1) parts.push('+50% storage');
  if (builderClaimCostScale(state) < 1) parts.push('−20% claim & build cost');
  if (builderDefenseMult(state) > 1) parts.push('+50% battery · 2× yard repair');
  if (builderRaidWearScale(state) < 1) parts.push('−50% raid wear');
  if (!parts.length) return null;
  return 'Building skills working: ' + parts.join(' · ');
}
