// The belt's street-life towns by public station id (src/data/sectors.js): Helios Station,
// Ceres Refinery, Tethys Trade Hub, Forge Foundry, Reach Station, Sker Bazaar, Drift Market,
// Ruined Cache Station, Dione, Phoebe Echo. The canonical "five towns" list lives only in
// design prose, so the radio rows ask for five distinct towns from this set — the line is
// true in every firing ("Five towns, one rope, one day.").
export const RADIO_TOWN_STATION_IDS = Object.freeze([
  'station_helios', 'station_ceres', 'station_tethys', 'station_forge', 'station_reach',
  'station_sker', 'station_drift', 'station_ashcache', 'station_dione', 'station_phoebe_echo',
]);

// One in-game day on the shared core calendar (day:tick cadence in coreSystem.js).
export const RADIO_DAY_LENGTH_S = 600;

/** Pure: the core calendar day index at a sim time. */
export function radioDayIndexAt(simTime) {
  return Math.floor(Math.max(0, Number(simTime) || 0) / RADIO_DAY_LENGTH_S);
}
