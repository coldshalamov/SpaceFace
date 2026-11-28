// W4-7: the five Pro-Five physical expeditions, signposted. Pure data + pure readers — the bar
// and the chart read this so a pilot hears where the big work lives before they ever jump.

export const PRO_FIVE_SIGNPOSTS = Object.freeze([
  Object.freeze({
    id: 'towjaw',
    encounterId: 'pro_five_towjaw',
    title: 'Dead Freighter Drift',
    sectorId: 'sector_vesta_forge',
    sectorName: 'Vesta Forge',
    zoneName: 'the derelict field',
    barRumor: 'They say a dead freighter still drifts in Vesta\'s wreck field, nose full of untouched cargo.',
    chartNote: 'Dead Freighter Drift - derelict field, Vesta Forge',
    nearbyHubs: Object.freeze(['station_forge']),
  }),
  Object.freeze({
    id: 'blackbox',
    encounterId: 'blackbox_runs',
    title: 'BLACKBOX RUNS - Cruiser Graveyard',
    sectorId: 'sector_io_reach',
    sectorName: 'Io Reach',
    zoneName: 'the cruiser graveyard',
    barRumor: 'A graveyard of old cruisers out in the Io Reach. Black boxes still whisper in there.',
    chartNote: 'Cruiser Graveyard - derelict field, Io Reach',
    nearbyHubs: Object.freeze(['station_io']),
  }),
  Object.freeze({
    id: 'convoy_raid',
    encounterId: 'pro_five_convoy_raid',
    title: 'SWITCHBACK - the convoy lanes',
    sectorId: 'sector_ceres_belt',
    sectorName: 'Ceres Belt',
    zoneName: 'the mining lanes',
    barRumor: 'Convoys out of Ceres run fat and regular. Somebody is going to switch back on one.',
    chartNote: 'SWITCHBACK - mining belt, Ceres Belt',
    nearbyHubs: Object.freeze(['station_ceres']),
  }),
  Object.freeze({
    id: 'storm_chase',
    encounterId: 'pro_five_storm_chase',
    title: 'GLASSWAKE - ride the eye',
    sectorId: 'sector_pallas_drift',
    sectorName: 'Pallas Drift',
    zoneName: 'the charged front',
    barRumor: 'A charged front crosses the Pallas Drift. Ride the eye with a sealed bottle and come home rich.',
    chartNote: 'GLASSWAKE - mining belt, Pallas Drift',
    nearbyHubs: Object.freeze(['station_pallas']),
  }),
  Object.freeze({
    id: 'kinetic_catalysts',
    encounterId: 'kinetic_catalysts_trial',
    title: 'Kinetic Catalysts - the Abandoned Driller',
    sectorId: 'sector_ceres_belt',
    sectorName: 'Ceres Belt',
    zoneName: 'the abandoned driller',
    barRumor: 'An abandoned driller in the Ceres derelict field still holds the kinetic catalysts.',
    chartNote: 'Kinetic Catalysts - derelict field, Ceres Belt',
    nearbyHubs: Object.freeze(['station_ceres']),
  }),
]);

const BY_SECTOR = new Map();
for (const row of PRO_FIVE_SIGNPOSTS) {
  const list = BY_SECTOR.get(row.sectorId) || [];
  list.push(row);
  BY_SECTOR.set(row.sectorId, list);
}

/** Every expedition signposted in one sector. */
export function expeditionSignpostsForSector(sectorId) {
  return Object.freeze((BY_SECTOR.get(sectorId) || []).slice());
}

/**
 * Bar rumor ROWS a pilot drinking in `sectorId` can hear — full signpost rows so the bar can
 * offer a Chart button per rumor. Heard when the expedition lives in this sector or a neighbor,
 * OR when the bar's own station (`stationId`) is one of the expedition's `nearbyHubs` — hub
 * talk carries even off the lane. Pure read.
 */
export function expeditionBarRumorRowsForSector(sectorId, neighbors = [], stationId = null) {
  const near = new Set([sectorId, ...(Array.isArray(neighbors) ? neighbors : [])]);
  const out = [];
  for (const row of PRO_FIVE_SIGNPOSTS) {
    if (near.has(row.sectorId)) { out.push(row); continue; }
    if (stationId && Array.isArray(row.nearbyHubs) && row.nearbyHubs.includes(stationId)) out.push(row);
  }
  // Always seed the core hubs' talk even without a neighbor map: the five expeditions span
  // Vesta, Io, Ceres and Pallas, and bar talk at the major hubs crosses the lane.
  if (!out.length && (sectorId === 'sector_helios_prime' || sectorId === 'sector_tethys_junction')) {
    out.push(PRO_FIVE_SIGNPOSTS[0]);
  }
  return Object.freeze(out);
}

/**
 * Bar rumors a pilot drinking in `sectorId` can hear: the expeditions in this sector, plus any
 * expedition whose hub neighbors it. `neighbors` is the sector's neighbor id list when the
 * caller knows it; rumors from one jump over always travel.
 */
export function expeditionBarRumorsForSector(sectorId, neighbors = [], stationId = null) {
  return Object.freeze(expeditionBarRumorRowsForSector(sectorId, neighbors, stationId).map((row) => row.barRumor));
}
