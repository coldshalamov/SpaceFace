// Flight supplies and personal effects travel with the pilot. A freight slot
// represents something the player chose to haul, mine, smuggle or trade.
// Keep the existing cargo.items read surface for powers, customs and missions.
import { COMMODITIES } from '../data/commodities.js';
import { PERSISTENT_CARGO } from '../data/narrative.js';

export const MAGAZINE_SIZE = 100;
const racks = new Map([['cmdty_munitions', MAGAZINE_SIZE], ['cmdty_impulse_charge', 10]]);
const stores = new Set([...racks.keys(), 'cmdty_dmc_black_box', 'cmdty_filament_sample', ...PERSISTENT_CARGO.map(c => c.id)]);
for (const c of COMMODITIES) {
  // Protocol keys and field-only crafting samples have no bulk market
  // supply. A cradled live specimen, by contrast, is actual freight.
  if (c.category === 'protocol' || c.category === 'bioresource') stores.add(c.id);
}

export const inShipStores = id => stores.has(id);
export const storeCapacity = id => racks.get(id) ?? Infinity;

export function storeRoom(items, id) {
  const aboard = Math.max(0, Math.floor(Number(items?.[id]) || 0));
  return Math.max(0, storeCapacity(id) - aboard);
}

// A legacy slot manifest is authoritative, including when its mirror disagrees.
// Move these rows out once, preserving quantities above today's rack sizes.
export function unpackShipStores(cargo) {
  const slots = cargo.slots;
  if (!slots?.some(s => inShipStores(s?.commodityId))) return;
  const items = { ...cargo.items };
  for (const s of slots) if (inShipStores(s?.commodityId)) delete items[s.commodityId];
  cargo.slots = slots.filter(s => {
    const id = s?.commodityId;
    if (!inShipStores(id)) return true;
    if (Number.isFinite(s.qty) && s.qty > 0) items[id] = (items[id] || 0) + Math.floor(s.qty);
    return false;
  });
  cargo.items = items;
}

export function copyShipStores(items, out = {}) {
  if (items) for (const id of Object.keys(items)) {
    if (inShipStores(id) && Number.isSafeInteger(items[id]) && items[id] > 0) out[id] = items[id];
  }
  return out;
}

// The save format remains a manifest and a redundant total. Older saves
// already carry the items as rows, so don't append the same store twice.
export function appendStoresToManifest(slots, items) {
  for (const [commodityId, qty] of Object.entries(copyShipStores(items))) {
    if (!slots.some(s => s?.commodityId === commodityId)) slots.push({ commodityId, qty });
  }
  return slots;
}

