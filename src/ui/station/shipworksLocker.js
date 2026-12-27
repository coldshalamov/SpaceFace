// The chooser lists each permanent purchase once, alongside individually
// recovered parts. It can show a fitted item without pretending that the
// pilot has another physical spare to sell.
import { collectionHandle, ownsStationGear } from '../../systems/stationGear.js';
import { instanceIdentityText } from '../../systems/shipLedger.js';
import { inspectComponentProvenance } from '../../shipjack/componentProvenance.js';
import { registryOwnerLabel } from '../../shipjack/model.js';
import { normalizeModuleProvenance } from '../../data/lineProgression.js';

export function shipworksLocker(player) {
  const spares = [];
  const originals = new Map();
  for (const item of player?.moduleInventory || []) {
    if (item?.stationGear && ownsStationGear(player, item.defId)) {
      if (!originals.has(item.defId)) originals.set(item.defId, item);
    } else if (item && !item.stationCopy) spares.push(item);
  }
  const rows = [];
  for (const defId of player?.gearCollection || []) {
    if (!ownsStationGear(player, defId)) continue;
    rows.push({ ...originals.get(defId), defId, instanceId: collectionHandle(defId), collection: true });
  }
  return rows.concat(spares);
}

export function heldCopyOf(player, defId) {
  return ownsStationGear(player, defId) || (player.moduleInventory || [])
    .some((item) => item && item.defId === defId && typeof item.instanceId === 'string' && item.instanceId);
}

export function lockerIdentity(state, item) {
  const text = instanceIdentityText(item);
  if (!item) return text;
  const evidence = inspectComponentProvenance(state, item);
  if (!evidence.tracked || !evidence.sourceVesselId) return text;
  const vessels = state.player?.shipjack?.vesselsById || state.shipjack?.vesselsById || {};
  const vessel = vessels[evidence.sourceVesselId];
  const ownerId = vessel && (vessel.recognizedOwner || vessel.originalOwner);
  if (!ownerId || ownerId === 'unregistered') return text;
  const owner = `last legitimate owner: ${registryOwnerLabel(ownerId)}`;
  return text ? `${text} · ${owner}` : owner;
}

// A damaged or tracked item must never be stacked with a pristine unit or
// with a free refit. The action always targets the identity shown in the row.
export function groupedLockerRows(state, held) {
  const holdByDef = new Map();
  const holdRefusedByDef = new Map();
  for (const { item, d, accepted } of held) {
    const instText = lockerIdentity(state, item);
    const provMark = normalizeModuleProvenance(item, d)?.mark || null;
    const key = d.id + '|' + (item.collection ? 'collection' : 'unit') + '|' + instText;
    const rows = accepted ? holdByDef : holdRefusedByDef;
    const row = rows.get(key) || { d, count: 0, instanceId: item.instanceId, instText, provMark, collection: item.collection };
    row.count += 1;
    rows.set(key, row);
  }
  return { holdByDef, holdRefusedByDef };
}
