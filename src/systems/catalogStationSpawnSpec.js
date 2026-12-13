import { collisionProxyIdForStation } from '../data/collisionProxyManifests.js';
import { stationMinRepFor } from '../data/dockDeny.js';
import { POSTCARD_LANDMARK_PLACE_FILE_BY_ID } from '../data/everydaySpaceKitDressing.js';
import { BORROWED_SUN } from '../data/borrowedSun.js';
import { sectorGlobalOrigin, sectorLocalToGlobalForSector } from '../data/sectorCoordinates.js';

export const BORROWED_SUN_STATION_ARCHETYPE = 'place_station_trade_hub';

export function makeBorrowedSunStationSpawnSpec(berth) {
  const { sectorId, local } = berth;
  const pos = sectorLocalToGlobalForSector(local, sectorId);
  const origin = sectorGlobalOrigin(sectorId);
  const corridorBearingDeg = origin
    ? Math.atan2(origin.z - pos.z, origin.x - pos.x) * (180 / Math.PI) : 135;
  const dockRadius = BORROWED_SUN.radius;
  const collisionRadius = dockRadius * 0.46;
  return {
    type: 'station', team: 0, factionId: 'faction_mts', pos,
    radius: collisionRadius, visualRadius: dockRadius, mass: 1e6,
    hull: 1000000, hullMax: 1000000, collides: true, flags: { persistent: true },
    data: { stationId: BORROWED_SUN.stationId, stationTypeId: 'trade_hub',
      borrowedSunCarrierId: BORROWED_SUN.carrierId, persistenceOwner: BORROWED_SUN.owner,
      homeSectorId: sectorId, sectorId,
      name: 'The Borrowed Sun', services: [...BORROWED_SUN.services], size: 'L',
      archetypeGlb: BORROWED_SUN_STATION_ARCHETYPE, placeTargetRadius: dockRadius,
      factionId: 'faction_mts', placeScale: dockRadius / 14, renderScale: 1,
      dockRadius, collisionRadius, collisionProxy: 'station_ring_hub', corridorBearingDeg,
      landmark: true, scannable: true, chartNote: 'Nemi’s visiting market. Reflectors are outside its service approach.' },
  };
}

/** The native dockable body for a catalog row after its anchor has been placed. */
export function makeCatalogStationSpawnSpec(st, sector, pos, sectorOrigin, { privateDock = false } = {}) {
  const size = st.size || 'M';
  const dockRadius = size === 'L' ? 90 : size === 'S' ? 60 : 72;
  const collisionRadius = size === 'L' ? 42 : size === 'S' ? 26 : 34;
  // PQ-008 compound collision proxies: every procedural station shares the ring-hub
  // silhouette (buildStation), so every station gets the compound proxy — a single ball
  // let ships fly through the drawn rings and spars. The corridor bearing faces the sector
  // origin (the natural traffic approach), stamped in station-local degrees (station rot is
  // 0); the manifest snaps it to an inter-spar lane.
  const collisionProxyId = collisionProxyIdForStation(st.id) || 'station_ring_hub';
  const corridorBearingDeg = sectorOrigin && Number.isFinite(sectorOrigin.x)
    ? Math.atan2(sectorOrigin.z - pos.z, sectorOrigin.x - pos.x) * (180 / Math.PI)
    : null;
  const minRep = stationMinRepFor(st);
  return {
    type: 'station', factionId: st.factionId || sector.factionId, pos,
    radius: collisionRadius, mass: 1e6, hull: 1e6, hullMax: 1e6, collides: true,
    data: {
      stationId: st.id, stationTypeId: st.type, dockRadius,
      ...(privateDock
        ? { dockDeny: 'private' } : {}),
      placeScale: dockRadius / 14,
      collisionRadius,
      ...(collisionProxyId ? { collisionProxy: collisionProxyId, corridorBearingDeg } : {}),
      services: st.services || [], factionId: st.factionId || sector.factionId,
      name: st.name, size,
      // Chart note travels onto the live entity: the star chart's station lookup prefers live
      // entity data over the static catalog, so a catalog-only note would vanish once the
      // sector spawns. See src/ui/chart/chartScreen.js `findStationRecord`.
      chartNote: st.chartNote || null,
      // LOOK-05A: authored local lights for the station body (a Nocturne descriptor; render-only).
      ...(st.nocturne && typeof st.nocturne === 'object' ? { nocturne: st.nocturne } : {}),
      contested: !!st.contested, repGated: !!st.repGated,
      // The authored repGated flag means positive standing, not merely "not attack-on-sight".
      // An explicit minRep remains available for stations with a stricter local contract.
      ...(Number.isFinite(minRep) ? { minRep } : {}),
      sectorId: sector.id,
      homeSectorId: sector.id,
      archetypeGlb: st.archetypeGlb || null,
      landmark: !!st.landmark,
      landmarkGlb: st.landmarkGlb || null,
      // Stations are not authored set pieces, so a postcard body resolves only
      // when the live station is marked as kit dressing. Other station types stay unmarked.
      ...(st.archetypeGlb && POSTCARD_LANDMARK_PLACE_FILE_BY_ID[st.archetypeGlb]
        ? { everydaySpaceKit: true }
        : {}),
    },
  };
}
