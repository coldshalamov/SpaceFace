// src/data/barRumours.js - bar rumours, each pointing at a real place one jump away (LINE-BANKS section 7).
import { hash32 } from '../core/rng.js';
import { SECTORS } from './sectors.js';

export const BAR_RUMOURS = Object.freeze([
  Object.freeze({ id: "r01", line: "Rocks hang wrong out past the Ceres side. Like washing.", placeId: "world_site_wreck_cathedral", sectorId: "sector_ceres_belt", heardAt: Object.freeze(["station_helios", "station_tethys"]) }),
  Object.freeze({ id: "r02", line: "The twenty-fifth candle stays dark. Somebody pays for that.", placeId: "poi_memorial", sectorId: "sector_helios_prime", heardAt: Object.freeze(["station_helios", "station_coalition"]) }),
  Object.freeze({ id: "r03", line: "Bay 7 had a crate nobody signed for. Still there.", placeId: "poi_helios_bay7", sectorId: "sector_helios_prime", heardAt: Object.freeze(["station_helios"]) }),
  Object.freeze({ id: "r04", line: "Relief pods hold formation off Helios. Nobody's aboard.", placeId: "poi_helios_pit_line", sectorId: "sector_helios_prime", heardAt: Object.freeze(["station_helios", "station_tethys"]) }),
  Object.freeze({ id: "r05", line: "Shift Bell 3 rings on its own. Nobody pulls it.", placeId: "poi_helios_shift_bell", sectorId: "sector_helios_prime", heardAt: Object.freeze(["station_helios"]) }),
  Object.freeze({ id: "r06", line: "Marker 12-K was misdeclared. The crate under it wasn't.", placeId: "poi_helios_misdeclared", sectorId: "sector_helios_prime", heardAt: Object.freeze(["station_helios", "station_customs"]) }),
  Object.freeze({ id: "r07", line: "The Closed Refinery still glows at the back. Closed, apparently.", placeId: "poi_ceres_closed_refinery", sectorId: "sector_ceres_belt", heardAt: Object.freeze(["station_ceres", "station_beltout"]) }),
  Object.freeze({ id: "r08", line: "The Kettle broke in three. The stern's still warm.", placeId: "poi_kettle_stern", sectorId: "sector_ceres_belt", heardAt: Object.freeze(["station_ceres", "station_helios"]) }),
  Object.freeze({ id: "r09", line: "Second Count Buoy never agrees with the first. Hale knows.", placeId: "poi_tethys_second_count", sectorId: "sector_tethys_junction", heardAt: Object.freeze(["station_tethys", "station_customs"]) }),
  Object.freeze({ id: "r10", line: "A re-filed hull floats off Tethys. Same hull, new name.", placeId: "poi_tethys_refiled", sectorId: "sector_tethys_junction", heardAt: Object.freeze(["station_tethys"]) }),
  Object.freeze({ id: "r11", line: "Red Cable Yard has a winch nobody can lift.", placeId: "poi_vesta_red_cable_yard", sectorId: "sector_vesta_forge", heardAt: Object.freeze(["station_forge", "station_vesta_outlying_yard"]) }),
  Object.freeze({ id: "r12", line: "The Forge pours off the edge. Under the pour, glass.", placeId: "poi_vesta_reject_run", sectorId: "sector_vesta_forge", heardAt: Object.freeze(["station_forge", "station_helios"]) }),
  Object.freeze({ id: "r13", line: "The Resonant Cathedral hums at Vesta. Rocks answer it.", placeId: "poi_vesta_resonant_cathedral", sectorId: "sector_vesta_forge", heardAt: Object.freeze(["station_forge", "station_depot3"]) }),
  Object.freeze({ id: "r14", line: "Overtime Berth's lights never go off. Neither does the meter.", placeId: "poi_helios_overtime", sectorId: "sector_helios_prime", heardAt: Object.freeze(["station_helios"]) }),
  Object.freeze({ id: "r15", line: "Pallas has an empty foundry. Furnaces cold, doors open.", placeId: "poi_pallas_empty_foundry", sectorId: "sector_pallas_drift", heardAt: Object.freeze(["station_ceres", "station_drift"]) }),
  Object.freeze({ id: "r16", line: "Somebody rings the Quiet Bell in Pallas. Only once.", placeId: "poi_pallas_quiet_bell", sectorId: "sector_pallas_drift", heardAt: Object.freeze(["station_ceres", "station_smuggler"]) }),
  Object.freeze({ id: "r17", line: "The Unwritten Bridge at Nyx goes nowhere. People cross anyway.", placeId: "world_site_nyx_unwritten_bridge", sectorId: "sector_nyx_march", heardAt: Object.freeze(["station_drift", "station_hyperion_cut"]) }),
  Object.freeze({ id: "r18", line: "Shepherd's Ring keeps rocks in a circle. Nobody herds them.", placeId: "poi_io_shepherds_ring", sectorId: "sector_io_reach", heardAt: Object.freeze(["station_tethys", "station_reach"]) }),
  Object.freeze({ id: "r19", line: "Three hulls planted in a row past Charon. Still growing.", placeId: "poi_charon_hull_garden", sectorId: "sector_charon_expanse", heardAt: Object.freeze(["station_forge", "station_expanse"]) }),
  Object.freeze({ id: "r20", line: "Charon's Warm Freighter died ten years ago. Still warm.", placeId: "poi_charon_warm_freighter", sectorId: "sector_charon_expanse", heardAt: Object.freeze(["station_expanse", "station_forge"]) }),
  Object.freeze({ id: "r21", line: "The Caved Shaft at Hyperion breathes out at shift change.", placeId: "poi_hyperion_driller", sectorId: "sector_hyperion_cut", heardAt: Object.freeze(["station_ceres", "station_hyperion_cut"]) }),
  Object.freeze({ id: "r22", line: "There's a ship inside the ice at Nereid. Lights on.", placeId: "world_site_nereid_ship_in_ice", sectorId: "sector_nereid_shoal", heardAt: Object.freeze(["station_tethys", "station_nereid"]) }),
  Object.freeze({ id: "r23", line: "Pallas has an empty habitat. Table's set for twelve.", placeId: "poi_pallas_empty_habitat", sectorId: "sector_pallas_drift", heardAt: Object.freeze(["station_drift", "station_reach"]) }),
  Object.freeze({ id: "r24", line: "A glass harp plays itself in Haumea Rift. Cold wind.", placeId: "world_site_haumea_glass_harp", sectorId: "sector_haumea_rift", heardAt: Object.freeze(["station_veil", "station_reach"]) }),
  Object.freeze({ id: "r25", line: "Kepler Scar keeps a flight deck nobody lands on.", placeId: "poi_kepler_hulk", sectorId: "sector_kepler_scar", heardAt: Object.freeze(["station_sker", "station_nyx_march"]) }),
  Object.freeze({ id: "r26", line: "Somebody hung a throne in Sker. Empty, mostly.", placeId: "poi_sker_throne", sectorId: "sector_sker_haven", heardAt: Object.freeze(["station_drift", "station_smuggler"]) }),
  Object.freeze({ id: "r27", line: "The Red Sun Engine still turns at Rhea. Nothing's driving.", placeId: "world_site_rhea_red_sun_engine", sectorId: "sector_rhea_cinder", heardAt: Object.freeze(["station_sker", "station_expanse"]) }),
  Object.freeze({ id: "r28", line: "The Black Orchard in the Veil grows hulls. Slowly.", placeId: "poi_veil_black_orchard", sectorId: "sector_veil_nebula", heardAt: Object.freeze(["station_reach", "station_veil"]) }),
  Object.freeze({ id: "r29", line: "Eunomia's Stepwell goes down further than the chart says.", placeId: "world_site_eunomia_stepwell", sectorId: "sector_eunomia_gulf", heardAt: Object.freeze(["station_veil", "station_eunomia"]) }),
  Object.freeze({ id: "r30", line: "The Bolus swallowed a Charon buoy. It still pings.", placeId: "poi_bolus_charon_buoy", sectorId: "sector_the_bolus", heardAt: Object.freeze(["station_expanse", "station_ashcache"]) }),
]);

export function barRumourFor(stationId, simTime) {
  const rows = BAR_RUMOURS.filter(r => r.heardAt.includes(stationId));
  if (!rows.length) return null;
  const row = rows[(hash32('bar-rumour', stationId) + Math.floor(Math.max(0, Number(simTime) || 0) / 600)) % rows.length];
  const sector = SECTORS.find(s => s.id === row.sectorId);
  const poi = sector && (sector.pois || []).find(p => p.id === row.placeId);
  return poi ? { ...row, placeName: poi.name } : null;
}
