// Stable identity for deterministic world entities across a regenerate/load boundary.
// Entity ids are allocator state, not identity: a reload can hand the same number to a
// different actor. These keys name the authored/durable thing itself when one exists.
export function stableEntityKeyOf(entity) {
  const d = entity && entity.data;
  if (!d || typeof d !== 'object') return null;
  const sector = d.homeSectorId || d.sectorId || entity?.homeSectorId || '';
  if (d.worldRecordId != null) return 'world:' + d.worldRecordId;
  if (d.authoredBoulderId != null) return 'boulder:' + d.authoredBoulderId;
  if (d.asteroidSlotId != null) return 'asteroid:' + sector + ':' + (d.fieldId ?? '') + ':' + d.asteroidSlotId;
  if (d.opticStructureId != null) return 'optic:' + sector + ':' + d.opticStructureId + ':' + (d.opticCell ?? '');
  if (d.ecology && d.ecology.siteId != null) return 'ecology:' + d.ecology.siteId;
  if (d.machine && d.machine.siteId != null) return 'machine:' + d.machine.siteId;
  if (d.oneOffId != null) return 'oneoff:' + d.oneOffId;
  return null;
}
