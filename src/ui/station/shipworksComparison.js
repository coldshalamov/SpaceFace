import { FITTING_BY_ID } from '../../data/fittings.js';
import { fitFreightBlocker, freightSlotsForFit } from '../../systems/cargoHold.js';
import { buildWeaponList, findMasslineHeadConflict, getDerivedStats, outfitBudgetBlocker } from '../../systems/shipSpec.js';
import { adventureRigQuote } from '../../combat/adventureAttackReaders.js';
import { shipStatDelta, shipStatSheetFromDerived } from '../ship/shipStats.js';
import { counted } from '../numberFormat.js';
import { escapeHtml } from '../views/identity.js';

// Show the fit's actual gain and cost within three chips. A rig can add a
// projectile without changing a single bar on the six-stat sheet.
export function sheetDeltaChipsHtml(liveSheet, after, rank, capacityChip = '') {
  if (!liveSheet || !after) return '';
  // A rank no fitted gun can fire is still for sale, so say so without the colour of a gain.
  const rankChip = rank && rank.after > rank.before;
  const gain = rankChip && !rank.dormant;
  const changes = shipStatDelta(liveSheet, after)
    .filter(row => row.delta !== 0)
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
  const rows = changes.slice(0, 3 - Number(!!rankChip) - Number(!!capacityChip));
  // Keep the largest downside visible even when gains fill the row (and vice versa).
  if (changes.length > rows.length) {
    const missing = rows.every(row => row.delta > 0) ? 'loss'
      : !gain && rows.every(row => row.delta < 0) ? 'gain' : null;
    const other = missing && changes.find(row => row.tone === missing);
    if (other) rows[rows.length - 1] = other;
  }
  const chips = rows.map(row => {
    const sign = row.delta > 0 ? '+' : '\u2212';
    const amount = (Math.abs(row.delta) / 10).toFixed(1);
    return `<span class="sx-modrow__chip is-${row.tone === 'gain' ? 'up' : 'down'}">${sign}${amount} ${escapeHtml(row.label)}</span>`;
  });
  if (rankChip) chips.unshift(`<span class="sx-modrow__chip${gain ? ' is-up' : ''}">${escapeHtml(rank.text)}</span>`);
  if (capacityChip) chips.unshift(capacityChip);
  return chips.join(' ') || '<span class="sx-modrow__unchanged">Core stats unchanged</span>';
}

// One hold reading and one live stat sheet per open slot. Parked hulls
// never have to fit the active pilot's freight.
export function shipworksSlotComparison(state, def, fittings, slotIndex, shipIndex) {
  const player = state.player;
  const needed = shipIndex === (player.activeShipIndex || 0) ? freightSlotsForFit(state) : 0;
  const before = getDerivedStats(def.id, fittings, player);
  const liveSheet = shipStatSheetFromDerived(def, fittings, before);
  const fittedId = fittings[slotIndex];
  const owned = player.ownedShips?.[shipIndex];
  const starterGun = owned?.legacyWeaponFallback !== false && !owned?.shipjackNoLegacyWeapon;
  let removalBlocker = null;
  const mods = FITTING_BY_ID.get(fittedId)?.mods;
  if (needed && (mods?.cargoFlat || mods?.cargoCapPct)) {
    const removed = fittings.slice();
    removed[slotIndex] = null;
    removalBlocker = fitFreightBlocker(needed, getDerivedStats(def.id, removed, player).cargoSlots);
  }
  // Copies with different provenance share one prospective fit.
  const heldFits = new Map();
  function compareFit(d, held = false) {
    if (heldFits.has(d.id)) return heldFits.get(d.id);
    const prospective = fittings.slice();
    prospective[slotIndex] = d.id;
    const derived = getDerivedStats(def.id, prospective, player);
    // Ask the guns this fit would really mount. The Saucer's own emitters and an old save's
    // starter gun are not in its fittings.
    const rank = d.id !== fittedId && d.slotType === 'utility'
      && adventureRigQuote(player.pilot, fittings, slotIndex, d,
        buildWeaponList(def, prospective, true, derived, starterGun));
    const freight = fitFreightBlocker(needed, derived.cargoSlots);
    const capacityChip = before.cargoSlots === derived.cargoSlots ? ''
      : `<span class="sx-modrow__chip is-${before.cargoSlots < derived.cargoSlots ? 'up' : 'down'}">Hold ${before.cargoSlots} → ${derived.cargoSlots}</span>`;
    const chips = freight
      ? `<span class="sx-modrow__chip is-down">Free ${counted(needed - derived.cargoSlots, 'slot', 'slots')} to fit</span>`
      : sheetDeltaChipsHtml(liveSheet, shipStatSheetFromDerived(def, prospective, derived), rank, capacityChip);
    const fit = {
      prospective, derived, rank, chips,
      budgetBlocker: outfitBudgetBlocker(def, prospective) || freight,
      headConflict: findMasslineHeadConflict(fittings, slotIndex, d),
    };
    if (held) heldFits.set(d.id, fit);
    return fit;
  }
  return { before, liveSheet, compareFit, removalBlocker };
}
