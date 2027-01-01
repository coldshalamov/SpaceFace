// Stable identity for deterministic world entities across a regenerate/load boundary.
// Entity ids are allocator state, not identity: a reload can hand the same number to a
// different actor. These keys name the authored/durable thing itself when one exists.
export function stableEntityKeyOf(entity) {
  const d = entity && entity.data;
  if (!d || typeof d !== 'object') return null;
  const sector = d.homeSectorId || d.sectorId || entity?.homeSectorId || '';
  if (d.worldRecordId != null) return 'world:' + d.worldRecordId;
  // A fracture copies its parent's data onto every shard, authoredBoulderId included, and
  // gives each shard its own slot (`boulder:<id>:shard:<i>`). Only the boulder itself owns
  // the boulder key; sharing it made a save restore collapse four shards into one body and
  // re-bind a towed shard's line to a sibling a kilometre away.
  if (d.authoredBoulderId != null && (d.asteroidSlotId == null || d.asteroidSlotId === 'boulder:' + d.authoredBoulderId)) {
    return 'boulder:' + d.authoredBoulderId;
  }
  if (d.asteroidSlotId != null) return 'asteroid:' + sector + ':' + (d.fieldId ?? '') + ':' + d.asteroidSlotId;
  if (d.opticStructureId != null) return 'optic:' + sector + ':' + d.opticStructureId + ':' + (d.opticCell ?? '');
  if (d.ecology && d.ecology.siteId != null) return 'ecology:' + d.ecology.siteId;
  if (d.machine && d.machine.siteId != null) return 'machine:' + d.machine.siteId + ':' + (d.machine.kind ?? '');
  // The crates left at a find all carry its id, and each has its own slot. Under one shared key a Continue
  // beside them put back a single crate and threw the rest away.
  if (d.oneOffId != null) return 'oneoff:' + d.oneOffId + (d.offeringSlot != null ? ':' + d.offeringSlot : '');
  return null;
}

// Saves written before the shard split named every shard of a fractured authored boulder by
// its parent's key. Only an explicit save-id remap may accept a body through this old key;
// it is never a lookup key, because it cannot tell the shards apart.
export function legacyStableEntityKeyOf(entity) {
  const d = entity && entity.data;
  if (!d || typeof d !== 'object' || d.worldRecordId != null) return null;
  if (d.authoredBoulderId != null) return 'boulder:' + d.authoredBoulderId;
  // Saves written before machine keys gained their kind suffix name a machine by
  // site alone; only an explicit save-id remap may accept a body through it.
  if (d.machine && d.machine.siteId != null) return 'machine:' + d.machine.siteId;
  return null;
}
