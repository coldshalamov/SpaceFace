// enterSector selects a resident bag by key. Standalone sectors can carry
// their id directly. Never return a retained neighbor or an old bag during
// a handoff, even if it still has markers with matching names.
export function activeSectorBag(world, sectorId) {
  const active = world?.activeSector;
  if (!active || !sectorId) return null;
  if (world.currentSectorId != null && world.currentSectorId !== sectorId) return null;
  const resident = world.sectorContents?.[sectorId];
  if (resident && resident !== active) return null;
  if (active.id != null) return active.id === sectorId ? active : null;
  return world.currentSectorId === sectorId && resident === active ? active : null;
}
