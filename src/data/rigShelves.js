// Fittings are stored by slot index. Keep the rules here independent of the UI and the economy.
import { HARDPOINT_ACCEPTS, WEAPONS, WEAPON_MOUNT_CLASSES } from './weapons.js';

const SIZE_RANK = { S: 1, M: 2, L: 3 };
// PQ-176.01: `thruster` is LAST on purpose. `buildSlotList` numbers slots in this order, so a new
// bay anywhere else would renumber every saved `fittings` array and need a migration; appended, an
// older save is simply one entry short and `asFittingsArray` pads it to the hull's stock set.
const SLOT_TYPES = ['weapon', 'shield', 'engine', 'cargo', 'mining', 'utility', 'thruster'];

/** Build the canonical list of slots [{type,size,index,facing?}] for a ship def, in a stable order
 *  (weapon, shield, engine, cargo, mining, utility, thruster) so fittings[] indices are deterministic.
 *  Weapon slots carry a `facing` ('front'|'left'|'right'|'rear'|'turret'); other slot types don't. */
export function buildSlotList(shipDef) {
  const slots = [];
  for (const type of SLOT_TYPES) {
    const arr = (shipDef.slots && shipDef.slots[type]) || [];
    for (const entry of arr) {
      const slot = { type, size: (typeof entry === 'string') ? entry : (entry && entry.size) || 'S', index: slots.length };
      if (type === 'weapon') slot.facing = entry?.facing || 'front';
      slots.push(slot);
    }
  }
  return slots;
}

/** §0.18 fitting rule: a module fits a slot iff types match, the slot is large enough, and (for a
 *  weapon) the hardpoint class carries the weapon's mount class (PQ-176.02, `mountRefusal`). */
export function fits(slot, def) {
  if (!slot || !def) return false;
  if (slot.type !== def.slotType || !sizeFits(slot, def)) return false;
  return slot.type !== 'weapon' || !mountRefusal(slot, def);
}

/** Size half of the fit rule on its own, so a chooser can tell "wrong size" from "wrong mount". */
export function sizeFits(slot, def) {
  return !!slot && !!def && SIZE_RANK[slot.size] >= SIZE_RANK[def.size];
}

// ---- PQ-176.02 mount classes ---------------------------------------------------------------
// The data (weapons.js HARDPOINT_ACCEPTS / TURRET_RING_OUTPUT) says what a ring carries and what
// an aimed gun pays there; these are the only readers, so the chooser, the presets, the Crucible
// draft, the lab schema and the runtime all agree.

/** A weapon's mount class. Authored `mount` wins; otherwise the tracking mode says it. */
export function mountClassOf(def) {
  if (!def || def.slotType !== 'weapon') return null;
  if (typeof def.mount === 'string' && WEAPON_MOUNT_CLASSES.includes(def.mount)) return def.mount;
  const tracking = def.tracking || 'fixed';
  if (tracking === 'auto_turret') return 'turret';
  if (tracking === 'homing' || tracking === 'deploy') return 'launcher';
  return 'gun';
}

/** A weapon slot's hardpoint class: 'ring' (facing turret) or 'fixed'. Null for other slot types. */
export function hardpointClassOf(slot) {
  if (!slot || slot.type !== 'weapon') return null;
  return slot.facing === 'turret' ? 'ring' : 'fixed';
}

const MOUNT_CLASS_WORD = { gun: 'an aimed gun', turret: 'a turret', launcher: 'a launcher', spinal: 'a spinal gun' };
const HARDPOINT_WORD = { ring: 'turret ring', fixed: 'fixed hardpoint' };

/** The sentence a weapon slot refuses a weapon with, or null when the mount is legal. */
export function mountRefusal(slot, def) {
  if (!slot || !def || slot.type !== 'weapon' || def.slotType !== 'weapon') return null;
  const hardpoint = hardpointClassOf(slot);
  const where = HARDPOINT_WORD[hardpoint] || 'hardpoint';
  if (!sizeFits(slot, def)) {
    return `${def.name} does not fit here: it needs a size ${def.size} hardpoint and this ${where} is size ${slot.size}.`;
  }
  const mount = mountClassOf(def);
  if (def.id === 'wpn_incinerator_m' && slot.facing && slot.facing !== 'front') {
    return 'Incinerator needs a forward fixed hardpoint: both beams are locked to the nose.';
  }
  const accepts = HARDPOINT_ACCEPTS[hardpoint] || HARDPOINT_ACCEPTS.fixed;
  if (accepts.includes(mount)) return null;
  return `${def.name} does not fit a ${where}: it is ${MOUNT_CLASS_WORD[mount] || 'the wrong class'}, and a ring carries only guns and turrets. Fit it on a fixed hardpoint.`;
}

export const SWARM_OPENING_GUN_LINES = Object.freeze({
  wpn_autocannon_s: 'Steady slugs. Good damage, a little kick.',
  wpn_pulse_laser_s: 'Fast bolts. Most damage, almost no push.',
  wpn_concussion_cannon_s: 'Barely scratches. Every hit throws the ship.',
});
const OPENING_GUN_ORDER = Object.keys(SWARM_OPENING_GUN_LINES);

const WEAPON_BY_ID = new Map(WEAPONS.map((def) => [def.id, def]));

/** The opening armory's granted cards retain their exact offer and hardpoint for launch. */
export function swarmRigShelf(offers) {
  const available = new Map();
  for (const offer of offers || []) {
    if (!Number.isInteger(offer.slotIndex) || !OPENING_GUN_ORDER.includes(offer.defId) || available.has(offer.defId)) continue;
    const def = WEAPON_BY_ID.get(offer.defId);
    if (!def || def.slotType !== 'weapon' || def.tier > 1) continue;
    available.set(def.id, {
      offerId: offer.id, defId: def.id, slotIndex: offer.slotIndex,
      name: def.name, line: SWARM_OPENING_GUN_LINES[def.id],
    });
  }
  return OPENING_GUN_ORDER.map(id => available.get(id)).filter(Boolean);
}

/** Filter by physical fit before pricing. An owned item can outlive its catalog listing.
 * Preserve instance identity, even when two salvaged parts share a definition. */
export function adventureRigShelf(slot, catalog, inventory, listed) {
  const available = [], refused = [], held = [];
  const classify = (def) => {
    if (def?.slotType !== slot.type || !sizeFits(slot, def)) return null;
    return mountRefusal(slot, def) ? refused : available;
  };
  for (const def of catalog.values()) {
    if (def.purchasable === false || def.retiredInto || def.slotType !== slot.type || !listed(def)) continue;
    classify(def)?.push(def);
  }
  refused.sort((a, b) => (a.tier - b.tier) || (a.price - b.price));
  for (const item of inventory || []) {
    const d = catalog.get(item?.defId);
    const group = classify(d);
    if (!group || (group === available && !(typeof item.instanceId === 'string' && item.instanceId))) continue;
    held.push({ item, d, accepted: group === available });
  }
  return { available, refused, held };
}
