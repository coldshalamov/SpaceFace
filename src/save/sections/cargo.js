// cargo save section, moved out of saveSystem.js (STRUCT-SPLIT-SAVE-SECTIONS).
// Zero behaviour change: bodies are the host methods verbatim with this. -> save.;
// saveSystem.js keeps one-line delegates.

import { appendStoresToManifest } from '../../systems/shipStores.js';
import { clonePlain } from '../sanitize.js';
export function serializeCargo(save) {
    const c = save.state.player.cargo || {};
    // One manifest on disk. Cargo separates stores from freight when the hold is restored.
    const out = {
      items: clonePlain(c.items || {}),
      capVolume: c.capVolume,
      capMass: c.capMass,
    };
    if (Array.isArray(c.slots)) out.slots = appendStoresToManifest(clonePlain(c.slots), c.items);
    if (Number.isFinite(c.slotCount)) out.slotCount = c.slotCount;
    if (Array.isArray(c.richLots) && c.richLots.length) out.richLots = clonePlain(c.richLots);
    // Hull-burst overhaul slice D: the salvage bay rides the cargo record as an OPTIONAL key (absent = empty), so old
    // saves load unchanged and a save without one is byte-identical to before.
    const bay = save.state.player.salvageBay;
    if (bay && bay.items && Object.keys(bay.items).length) {
      out.salvageBay = { items: clonePlain(bay.items) };
      if (Array.isArray(bay.slots)) out.salvageBay.slots = clonePlain(bay.slots);
    }
    // W-CAST-HANDS row 542 (Drift): the fractional sun-sublimation progress rides the cargo record
    // as an OPTIONAL key (absent = nothing ever melted), so a save without one is byte-identical.
    if (c.moisture && typeof c.moisture === 'object' && Object.keys(c.moisture).length) out.moisture = clonePlain(c.moisture);
    return out;
  }

export function restoreCargo(save, c) {
    const cargo = save.state.player.cargo;
    if (!c) return;
    // The slot list is the record. v24 saves carry it; anything older arrived through the
    // migration with slots already packed. A crafted/absent list falls back to the items map,
    // which the cargo owner packs into slots on first touch — same law, nothing lost.
    if (Array.isArray(c.slots)) {
      cargo.slots = clonePlain(c.slots).filter((s) => s && typeof s.commodityId === 'string'
        && Number.isFinite(s.qty) && s.qty > 0)
        .map((s) => ({ commodityId: s.commodityId, qty: Math.floor(s.qty) }));
    } else if (Object.hasOwn(cargo, 'slots')) delete cargo.slots;
    if (typeof c.slotCount === 'number' && c.slotCount > 0) cargo.slotCount = Math.floor(c.slotCount);
    if (Array.isArray(cargo.slots)) {
      const items = {};
      for (const s of cargo.slots) items[s.commodityId] = (items[s.commodityId] || 0) + s.qty;
      cargo.items = items;
    } else {
      cargo.items = c.items || {};
    }
    if (typeof c.capVolume === 'number') cargo.capVolume = c.capVolume;
    if (typeof c.capMass === 'number') cargo.capMass = c.capMass;
    if (Array.isArray(c.richLots)) cargo.richLots = clonePlain(c.richLots);
    else if (Object.hasOwn(cargo, 'richLots')) delete cargo.richLots;
    if (c.salvageBay && typeof c.salvageBay === 'object' && (c.salvageBay.items || Array.isArray(c.salvageBay.slots))) {
      // usedVolume is a cache: the cargo owner recomputes it from the slots right after the restore.
      const bay = {
        items: c.salvageBay.items && typeof c.salvageBay.items === 'object' ? clonePlain(c.salvageBay.items) : {},
        usedVolume: 0,
      };
      if (Array.isArray(c.salvageBay.slots)) {
        bay.slots = clonePlain(c.salvageBay.slots).filter((s) => s && typeof s.commodityId === 'string'
          && Number.isFinite(s.qty) && s.qty > 0)
          .map((s) => ({ commodityId: s.commodityId, qty: Math.floor(s.qty) }));
      }
      save.state.player.salvageBay = bay;
    } else if (Object.hasOwn(save.state.player, 'salvageBay')) delete save.state.player.salvageBay;
    // Drift moisture-loss accumulator (row 542): restored or cleared with the cargo record, same
    // optional-key law as salvageBay — a save that never melted leaves no key behind.
    if (c.moisture && typeof c.moisture === 'object' && !Array.isArray(c.moisture)) cargo.moisture = clonePlain(c.moisture);
    else if (Object.hasOwn(cargo, 'moisture')) delete cargo.moisture;
  }
