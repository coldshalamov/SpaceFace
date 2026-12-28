// Adventure ownership belongs to the pilot, separately from the equipment
// mounted on each hull and the cargo stacked in each hold. The collection
// stores catalog ids. The existing instance ledger still owns real objects.
import { FITTING_BY_ID } from '../data/fittings.js';

const prefix = 'station:';

export function stationCatalogGear(defId) {
  const def = FITTING_BY_ID.get(defId);
  // Recovered relics, one-off story parts and intrinsic weapons have no
  // purchase license. The basic mining laser and stock RCS are starter kit.
  return !!def && !def.intrinsicHull && !def.id.startsWith('unique_')
    && (def.price > 0 || defId === 'mod_mining_laser_s' || defId.startsWith('mod_thruster_stock_'));
}

export function normalizeGearCollection(ids) {
  if (!Array.isArray(ids)) return [];
  const known = new Set();
  for (const id of ids) if (stationCatalogGear(id)) known.add(id);
  return [...known];
}

export function ownsStationGear(player, defId) {
  return Array.isArray(player?.gearCollection) && player.gearCollection.includes(defId)
    && stationCatalogGear(defId);
}

export function registerStationGear(player, defId) {
  if (!stationCatalogGear(defId)) return false;
  if (!Array.isArray(player.gearCollection)) player.gearCollection = [];
  if (!player.gearCollection.includes(defId)) player.gearCollection.push(defId);
  return true;
}

// A UI handle names a saved entitlement, never an arbitrary definition.
// The simulation checks ownership again even for a previously drawn row.
export function collectionHandle(defId) { return prefix + defId; }

export function resolveCollectionHandle(player, handle) {
  if (typeof handle !== 'string' || !handle.startsWith(prefix)) return null;
  const id = handle.slice(prefix.length);
  return ownsStationGear(player, id) ? id : null;
}

// The first paid unit retains its real instance identity for existing
// recipes. Extra mounts issued from the collection are not transferable
// stock, repair donors, or a source of resale credits.
export function issueStationMount(defId, instanceId) {
  return { defId, instanceId, stationGear: true, stationCopy: true };
}

export function returnToLocker(inventory, item) {
  if (item && !item.stationCopy) inventory.push({ ...item });
}

// Pre-collection saves recorded ordinary purchases without provenance.
// Keep their exact ids and condition. Never turn an extracted part, a
// special reward or a prize hull's own equipment into unlimited stock.
export function adoptLegacyGear(player) {
  player.gearCollection = normalizeGearCollection(player.gearCollection);
  const register = (defId, item) => {
    if (item && (item.defId !== defId || item.stationCopy || item.sourceVesselId
        || (item.provenance != null && !(item.provenance.source === 'issued'
          && ['Issued by Shipyard', 'Issued by Helios'].includes(item.provenance.label))))) return;
    if (registerStationGear(player, defId) && item) item.stationGear = true;
  };
  if (Array.isArray(player.moduleInventory)) {
    for (const item of player.moduleInventory) if (item?.defId) register(item.defId, item);
  }
  if (Array.isArray(player.ownedShips)) {
    for (const ship of player.ownedShips) {
      if (!Array.isArray(ship?.fittings)) continue;
      // A distress call or a helm transfer registers the pilot's own hull too.
      // A prize can gain clean title later, so only its original owner counts.
      if (ship.vesselId != null) {
        if (typeof ship.vesselId !== 'string' || !ship.vesselId || !ship.defId) continue;
        const vessel = player.shipjack?.vesselsById?.[ship.vesselId];
        if (vessel?.originalOwner !== 'player' || vessel.vesselId !== ship.vesselId
            || vessel.defId !== ship.defId) continue;
      }
      ship.fittings.forEach((id, slot) => { if (id) register(id, ship.fittedInstances?.[slot]); });
    }
  }
}
