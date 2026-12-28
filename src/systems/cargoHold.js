// Shared hold and salvage-bay math. Lazy slot adoption also handles pre-slot saves.
import { copyShipStores, inShipStores, storeRoom, unpackShipStores } from './shipStores.js';
import { frozenIndex } from '../data/rowIndex.js';
import { COMMODITIES, COMMODITY_NAME_BY_ID } from '../data/commodities.js';
import { PERSISTENT_CARGO } from '../data/narrative.js';
import { finiteWholePickupAmount } from '../core/pickupAcceptance.js';
import { packItemsIntoSlots, slotCountForCargoCap, slotUnitsFit, unitsPerSlotForDef } from '../data/cargoSlots.js';

// Keep the same slot footprint for every quote and pickup of a catalog item.
export const FOOTPRINTS = frozenIndex(COMMODITIES, c => c.id, c => Object.freeze({
  vol: c.volPerU, mass: c.massPerU, legality: c.legality, stack: c.stack,
  basePrice: Number.isFinite(c.basePrice) ? c.basePrice : 0,
}));

// Supplies and personal effects never occupy freight slots. A pre-slot
// save may still have only the item totals.
export function isFreightPickup(receipt) {
  return (receipt?.kind === 'cargo' || receipt?.kind === 'ore')
    && FOOTPRINTS.has(receipt.commodityId) && !inShipStores(receipt.commodityId);
}

export function cargoOccupied(cargo) {
  if (Array.isArray(cargo?.slots)) return cargo.slots.some(s => s?.qty > 0 && !inShipStores(s.commodityId));
  if (!cargo) return false;
  const items = cargo.items;
  if (items && typeof items === 'object') {
    for (const key of Object.keys(items)) {
      if (Number(items[key]) > 0 && !inShipStores(key)) return true;
    }
  }
  return Number(cargo.usedVolume) > 0;
}

// Receipt copy needs the player-facing name (the mechanic voice uses the same registry).
export function commodityName(commodityId) {
  return COMMODITY_NAME_BY_ID.get(commodityId) || String(commodityId || '');
}

export const PERSISTENT_FOOTPRINT = frozenIndex(PERSISTENT_CARGO, c => c.id, c => Object.freeze({ vol: 0, mass: c.mass, persistent: true, stack: 1 }));

export function volumePerUnit(def) {
  return def.persistent ? 0 : (def.vol > 0 ? def.vol : 1);
}

/** Per-unit hold footprint for a commodity — the same resolution and volume law addCargo's
    acceptance math uses. Exported for quote paths that must predict what the hold takes. */
export function cargoUnitVolume(state, commodityId) {
  const def = defOf(state, commodityId);
  return inShipStores(commodityId) ? 0 : def ? volumePerUnit(def) : 1;
}

// ---- CARGO-BUILD-1: the slot bag --------------------------------------------------------------
// `cargo.slots` is a dense list of stacks [{commodityId, qty}] and `cargo.slotCount` the bag's
// bound, derived from the hull cargoCap (slotCountForCargoCap). Entries beyond slotCount are the
// over-cap tail: they stay aboard, block all adds, and drain first on removal. `cargo.items`
// includes the pilot's ship stores. Only the freight rows need bag space.

/** Units of `commodityId` one slot holds (20 ordinary / 10 bulky / 1 never-stack). */
export function unitsPerSlotFor(state, commodityId) {
  const def = defOf(state, commodityId);
  return def ? unitsPerSlotForDef(def) : 20;
}

/** Lazy slot adoption: legacy holds ({items} only) pack once into slots; nothing is dropped,
 *  so an over-cap legacy load becomes the over-cap tail rather than being deleted. */
export function ensureSlots(state, cargo) {
  if (!cargo) return null;
  if (!Number.isFinite(cargo.slotCount) || cargo.slotCount <= 0) {
    cargo.slotCount = slotCountForCargoCap(cargo.capVolume);
  }
  if (!Array.isArray(cargo.slots)) {
    cargo.slots = packItemsIntoSlots(cargo.items || {}, (id) => unitsPerSlotFor(state, id));
  }
  unpackShipStores(cargo);
  return cargo;
}

/** True while the bag carries more stacks than it has slots (migration, module loss). */
export function cargoOverCapacity(cargo) {
  return !!(cargo && Array.isArray(cargo.slots)
    && cargo.slots.length > (Number(cargo.slotCount) || 0));
}

/** Empty in-bag slots on a hold record — stacks beyond the bound sit in the over-cap tail. */
export function cargoFreeSlotCount(cargo) {
  if (!cargo || !Array.isArray(cargo.slots) || !(cargo.slotCount > 0)) return 0;
  return Math.max(0, Math.floor(cargo.slotCount) - Math.min(cargo.slots.length, Math.floor(cargo.slotCount)));
}

/** The ONE admission helper (packet Part A): how many more units of `commodityId` the hold
 *  accepts right now — partial in-bag stacks first, then empty slots. Over-cap → 0. Persistent
 *  effects and the ship's supply racks are independent of that count. */
export function slotFitFor(state, commodityId) {
  const cargo = state && state.player && state.player.cargo;
  const def = defOf(state, commodityId);
  if (!cargo || !def) return 0;
  if (inShipStores(commodityId)) return storeRoom(cargo.items, commodityId);
  // A route preview may inspect a legacy hold before the first transaction.
  // Pack only that case on a copy. Ordinary slot reads stay allocation-free.
  const slots = Array.isArray(cargo.slots) && Number.isFinite(cargo.slotCount) && cargo.slotCount > 0
    ? cargo : ensureSlots(state, { ...cargo });
  return slotUnitsFit(slots.slots, slots.slotCount, commodityId, unitsPerSlotForDef(def));
}

/** Minimum slots the current contents need once consolidated — the refit/berth "does the
 *  cargo fit the smaller hold" gate, counted the way the bag actually packs. */
export function slotsNeededForHold(state, cargoLike) {
  const cargo = cargoLike || (state && state.player && state.player.cargo);
  if (!cargo || !Array.isArray(cargo.slots)) return 0;
  const totals = new Map();
  for (const s of cargo.slots) {
    if (s && s.qty > 0 && !inShipStores(s.commodityId)) totals.set(s.commodityId, (totals.get(s.commodityId) || 0) + s.qty);
  }
  let need = 0;
  for (const [id, qty] of totals) need += Math.ceil(qty / unitsPerSlotFor(state, id));
  return need;
}

// Shipworks quotes the same freight the fit transaction will keep aboard.
// Only legacy holds without slot records use their volume as a fallback.
export function freightSlotsForFit(state) {
  const hold = state?.player?.cargo;
  return Array.isArray(hold?.slots) && hold.slots.length
    ? slotsNeededForHold(state, hold)
    : Math.ceil(Math.max(0, Number(hold?.usedVolume) || 0) / 20);
}

export function fitFreightBlocker(needed, capacity) {
  if (needed <= capacity) return null;
  return {
    reason: 'cargo_overflow', needed, capacity,
    text: `Freight needs ${needed} slots. This fit leaves ${capacity}. Sell or transfer cargo first.`,
  };
}

/** Read-side bag description so one screen can show cargo, unfitted gear and salvage alike. */
export function bagSections(state) {
  const p = state && state.player;
  const cargo = ensureSlots(state, p && p.cargo);
  const gear = Array.isArray(p && p.moduleInventory) ? p.moduleInventory : [];
  const bay = ensureBaySlots(state, p);
  return {
    cargo: {
      slots: cargo ? cargo.slots : [],
      slotCount: cargo ? cargo.slotCount : 0,
      freeSlots: cargoFreeSlotCount(cargo),
      overCapacity: cargoOverCapacity(cargo),
    },
    stores: { slots: Object.entries(copyShipStores(cargo?.items)).map(([commodityId, qty]) => ({ commodityId, qty })) },
    gear: { slots: gear.map((m) => ({ kind: 'module', defId: m && m.defId, instanceId: m && m.instanceId })), slotCount: null },
    salvage: bay ? { slots: bay.slots, slotCount: bay.slotCount, freeSlots: cargoFreeSlotCount(bay) } : null,
  };
}

// Resolve per-unit footprint, preferring a runtime content registry if one was loaded.
export function defOf(state, id) {
  const reg = state && state.content && state.content.commodities;
  if (reg && reg !== COMMODITIES) {
    const c = Array.isArray(reg) ? reg.find((x) => x.id === id) : reg[id];
    if (c) return { vol: c.volPerU, mass: c.massPerU, legality: c.legality, basePrice: c.basePrice, stack: c.stack };
  }
  return FOOTPRINTS.get(id) || PERSISTENT_FOOTPRINT.get(id) || null;
}

// ---- Salvage bay (hull-burst overhaul slice D, design doc section 7.5; flag combat.salvageBay) ----------------------
// The player's own KILL loot lands in a separate store instead of the trade hold: the hold keeps its trade and
// mining role, and the pilot never weighs loot against pack space. The bay auto-fills, is filled by the cargo system, and
// its contents are cashed in when the player docks (the scrap rate) through the economy owner. When the bay is full a
// pickup is refused as usual and mining converts the remainder to credits (arcade overflow).
// state.player.salvageBay = { items:{[cmdtyId]:qty}, usedVolume }, created lazily (absent until the first pickup, so a
// player who never fights, and the frozen 47-A profile, carry no new field).
export const SALVAGE_BAY = Object.freeze({
  capMult: 5,       // bay volume = this x the ordinary hold...
  capFloor: 600,    // ...but never less than this, so a small hull still has a usable bay
  saleRate: 0.6,    // share of a commodity's reference price the dock pays (the doc's 60% scrap placeholder)
});

export function salvageBayCap(state) {
  const hold = Number(state && state.player && state.player.cargo && state.player.cargo.capVolume) || 0;
  return Math.max(SALVAGE_BAY.capFloor, hold * SALVAGE_BAY.capMult);
}

/** The bay joins the same slot shape as the hold (CARGO-BUILD-1): its bound derives from the
 *  bay's volume cap through the one slot law, so a small hull keeps a usable bay. */
export function salvageBaySlotCount(state) {
  return slotCountForCargoCap(salvageBayCap(state));
}

export function ensureBaySlots(state, player) {
  if (!player || !player.salvageBay || typeof player.salvageBay !== 'object') return null;
  const bay = player.salvageBay;
  bay.slotCount = salvageBaySlotCount(state);
  if (!Array.isArray(bay.slots)) {
    bay.slots = packItemsIntoSlots(bay.items || {}, (id) => unitsPerSlotFor(state, id));
  }
  return bay;
}

/** What the UI shows: { used, cap, units, summary? } or null when the bay has never held anything. Pure. */
export function salvageBayReading(state) {
  const bay = state && state.player && state.player.salvageBay;
  if (!bay) return null;
  let units = 0;
  for (const id in bay.items) units += Number(bay.items[id]) || 0;
  const reading = { used: Math.round(Number(bay.usedVolume) || 0), cap: Math.round(salvageBayCap(state)), units };
  // Read only. Same id sort as cash-in, so the tip does not follow insertion order.
  if (units > 0 && bay.items) {
    const parts = [];
    for (const id of Object.keys(bay.items).sort()) {
      const qty = Number(bay.items[id]);
      if (!Number.isFinite(qty) || qty <= 0) continue;
      parts.push(`${commodityName(id)}: ${qty}`);
    }
    if (parts.length) reading.summary = parts.join(', ');
  }
  return reading;
}

/** Quote legal scrap using the same active commodity registry and rounding as dock cash-in. */
export function salvageScrapValue(state, commodityId, qty) {
  const def = defOf(state, commodityId);
  const units = finiteWholePickupAmount(qty);
  const price = Number(def?.basePrice);
  if (!def || (def.legality && def.legality !== 'legal') || units <= 0
      || !Number.isFinite(price) || price <= 0) return 0;
  const value = Math.floor(units * price * SALVAGE_BAY.saleRate);
  return Number.isSafeInteger(value) && value > 0 ? value : 0;
}
