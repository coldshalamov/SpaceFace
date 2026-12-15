// Load-time fit repair for owned hulls — moved out of ships.js (SHIPS-SPLIT-1) so the
// loadout validation pass lives beside the law it enforces instead of inside the ships
// system monolith.
//
// PQ-176.02: a fitting the mount law now refuses (a launcher on a turret ring in an older
// save) moves to inventory with its refusal sentence, so no hull carries a weapon that
// fires nothing.
// SIM-29: a fit written before a hull recast renumbered its slots sits past the end of the
// slot list (SHIP-TRIAD-1 took the Mule from three cargo slots to one, moving utility 6->4
// and thruster 7->5). That module was legally fitted when the save was written, so re-home
// it into the first compatible empty slot — instance follows — instead of stripping it to
// the hold and leaving the hull without its fitted plate. A module in a slot that still
// exists but now refuses it (mount law, size) keeps the inventory repair below.
//
// Pure move from ships.js `reconcileIllegalFittings`: same mutations, same event order.
// The function takes the sim state explicitly plus the small ships-owned callbacks it must
// not duplicate (instance take/mint, active-hull recompute, ship id, refusal sentence —
// `_takeFittedInstance` is also used by fit/unfit paths that stay in ships.js).
import { SHIPS } from '../data/ships.js';
import { MODULES } from '../data/modules.js';
import { WEAPONS } from '../data/weapons.js';
import { buildSlotList, fits } from '../data/rigShelves.js';

const SHIP_BY_ID = new Map(SHIPS.map((s) => [s.id, s]));
const MODULE_BY_ID = new Map(MODULES.map((m) => [m.id, m]));
const WEAPON_BY_ID = new Map(WEAPONS.map((w) => [w.id, w]));

// any fittable def (weapon OR module) by id
function defById(id) { return MODULE_BY_ID.get(id) || WEAPON_BY_ID.get(id) || null; }

/**
 * Validate each owned hull's fittings against the hull's current slot list.
 * `deps` is the ships-owned seam, all bound by the caller:
 *   bus                ships event bus (toast / module:unequipped emissions, in order)
 *   takeFittedInstance (owned, slotIndex) -> identity record removed from the slot
 *   nextInstanceId     () -> fresh fitted-instance id for a record-less fitting
 *   shipIdFor          (shipIndex) -> player/owner id for the unequipped receipt
 *   recomputeIfActive  (shipIndex, fittings) -> refresh derived stats for the live hull
 *   fitRefusalText     (slot, def) -> refusal sentence or null (the one fit law in ships.js)
 * Returns the number of fittings moved to inventory (re-homes are repairs, not moves).
 */
export function reconcileIllegalFittings(state, deps) {
  const p = state && state.player;
  if (!p || !Array.isArray(p.ownedShips)) return 0;
  let moved = 0;
  p.ownedShips.forEach((owned, shipIndex) => {
    const shipDef = owned && SHIP_BY_ID.get(owned.defId);
    if (!shipDef || !Array.isArray(owned.fittings)) return;
    const slots = buildSlotList(shipDef);
    let movedHere = 0;
    let rehomedHere = 0;
    owned.fittings.forEach((defId, slotIndex) => {
      if (!defId) return;
      const def = defById(defId);
      const slot = slots[slotIndex];
      // An id this build cannot resolve stays fitted exactly as saved (weapon lists and
      // derived stats already skip a null def); never let it fall into the repair below.
      if (!def || (slot && fits(slot, def))) return;
      if (!slot && def) {
        const targetIndex = slots.findIndex((candidate, i) => !owned.fittings[i] && fits(candidate, def));
        if (targetIndex >= 0) {
          const inst = deps.takeFittedInstance(owned, slotIndex);
          owned.fittings[slotIndex] = null;
          owned.fittings[targetIndex] = defId;
          if (inst) {
            if (!owned.fittedInstances || typeof owned.fittedInstances !== 'object') owned.fittedInstances = {};
            owned.fittedInstances[targetIndex] = inst;
          }
          rehomedHere += 1;
          return;
        }
      }
      const inst = deps.takeFittedInstance(owned, slotIndex);
      owned.fittings[slotIndex] = null;
      if (!Array.isArray(p.moduleInventory)) p.moduleInventory = [];
      p.moduleInventory.push(inst ? { ...inst } : { instanceId: deps.nextInstanceId(), defId });
      movedHere += 1;
      deps.bus.emit('toast', {
        text: (deps.fitRefusalText(slot, def) || (def ? def.name : String(defId)) + ' does not fit this slot') + ' It is in your inventory.',
        kind: 'warn',
        ttl: 6,
      });
      deps.bus.emit('module:unequipped', { shipId: deps.shipIdFor(shipIndex), slotIndex, defId });
    });
    if (movedHere || rehomedHere) {
      moved += movedHere;
      deps.recomputeIfActive(shipIndex, owned.fittings);
    }
  });
  return moved;
}
