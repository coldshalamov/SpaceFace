// Fixed geography anchors for all sectors — merged into SECTORS at load time.
// Procedural scatter is NOT used for stations, gates, fields, or POIs when anchors exist.
// Gate positions are deterministic bearings toward neighbor star-map nodes (no RNG jitter).

import { FRONTIER_ANCHORS, FRONTIER_CORE_GATE_PATCHES } from './frontierRegions/index.js';
import { PQ019_FACILITY_ANCHORS } from './heistFacilities.js';
import { HELIOS_PRACTICE_YARD } from './heliosPracticeYard.js';
import { BOLUS_ANCHORS } from './theBolus.js';

const GATE_R = 0.82;

export const CERES_SECOND_MEASURE_LOCAL_POS = Object.freeze({ x: -500, z: 1600 });
export const CERES_WRECK_CATHEDRAL_LOCAL_POS = Object.freeze({ x: 300, z: 2700 });
export const CERES_THROUGHLINE_BEACON_LOCAL_POS = Object.freeze({ x: 3040, z: -920 });

function bearingGate(sector, neighbor) {
  const wr = sector.worldRadius || 4000;
  const dx = (neighbor.position.x - sector.position.x);
  const dz = (neighbor.position.y - sector.position.y);
  const ang = Math.atan2(dz, dx);
  const r = wr * GATE_R;
  return { x: Math.round(Math.cos(ang) * r), z: Math.round(Math.sin(ang) * r) };
}

/** @type {Record<string, { stations?: object[], gates?: object[], fields?: object[], pois?: object[] }>} */
const CORE_SECTOR_ANCHORS = {
  sector_helios_prime: {
    stations: [
      { id: 'station_helios', pos: { x: 1280, z: -420 }, archetypeGlb: 'place_station_trade_hub', landmark: true },
      { id: 'station_coalition', pos: { x: -920, z: 1080 }, archetypeGlb: 'place_station_military' },
    ],
    gates: [
      { to: 'sector_ceres_belt', pos: { x: -2388, z: 1592 } },
      { to: 'sector_tethys_junction', pos: { x: 1960, z: 1380 } },
      { to: 'sector_vesta_forge', pos: { x: 0, z: 2870 } },
    ],
    fields: [
      { id: 'f_helios_starter', center: { x: 720, z: -260 }, clusterRadius: 240 },
    ],
    pois: [
      { id: 'poi_tutorial', pos: { x: 380, z: -120 }, landmarkGlb: 'place_lane_beacon' },
      {
        id: 'poi_memorial',
        pos: { x: 1680, z: -820 },
        // The Candle Fleet's own Forge body; placeTargetRadius sets its drawn size (D54).
        landmarkGlb: 'place_landmark_candle_fleet',
        landmark: true,
        visualRadius: 28,
        // D54 hero-landmark scale: the Candle Fleet reads ~100 WU against the
        // 26.5 WU player hull, not a same-sized prop.
        placeTargetRadius: 100,
      },
      // The decommission frame screens the far pod from the rescue patrol.
      { id: 'poi_helios_yard', pos: { x: -1760, z: -1260 }, landmarkGlb: 'place_dead_hulk', visualRadius: 68, collides: true, sensorBlocking: true },
      // Lane furniture, placed along the spawn -> tutorial beacon -> starter seam corridor. These
      // are small (1.5-9 m) so their visualRadius is set explicitly rather than inherited from the
      // landmark default, which is sized for station-class bodies.
      { id: 'poi_helios_lane_pin', pos: { x: 215, z: -70 }, landmarkGlb: 'place_lane_pin', visualRadius: 10 },
      { id: 'poi_helios_tally', pos: { x: 120, z: 180 }, landmarkGlb: 'place_tally_post', visualRadius: 9 },
      { id: 'poi_helios_claim_mark', pos: { x: 636, z: -214 }, landmarkGlb: 'place_claim_mark', visualRadius: 5 },
      // Practice Yard beacon — position owned by heliosPracticeYard.js.
      { id: HELIOS_PRACTICE_YARD.poiId, pos: { ...HELIOS_PRACTICE_YARD.centerLocal }, landmarkGlb: 'place_lane_beacon', visualRadius: 10 },
      { id: 'poi_helios_locker', pos: { x: 772, z: -302 }, landmarkGlb: 'place_cold_locker', visualRadius: 11 },
      // FRAME-QA-4: Bay 7 used to float 170 wu off the hull, reading as a lit grey crate in the
      // void beside the berth. It now sits on the station's east spar tip (0.88R), so the cache
      // reads as part of Helios. Its sector-local anchor is the spar's world point.
      { id: 'poi_helios_bay7', pos: { x: 1360, z: -420 }, landmarkGlb: 'place_cold_locker', visualRadius: 14 },
      { id: 'poi_helios_ash_pin', pos: { x: 1642, z: -792 }, landmarkGlb: 'place_ash_pin', visualRadius: 6 },
      { id: 'poi_helios_whistle', pos: { x: -1704, z: -1212 }, landmarkGlb: 'place_whistle', visualRadius: 6 },
      {
        // The Pit Line — the Candle Fleet's dark plinth resolves its black-box smear to this
        // bearing (landmark_c3_pit_bearing), off the memorial's dark side toward the rim.
        id: 'poi_helios_pit_line',
        pos: { x: 2450, z: -1600 },
        landmarkGlb: 'place_debris_chunk',
        visualRadius: 14,
      },
      {
        // Checkpoint Niner — a Concord customs waypoint midway on the long Coalition chord;
        // without it the 2,663 wu run to HQ is the sector's barest lane.
        id: 'poi_helios_picket',
        pos: { x: -149, z: 555 },
        landmarkGlb: 'place_interdiction_buoy',
        visualRadius: 10,
      },
      {
        // Smear Marker 7 — survey chalk at the midpoint of the Fleet→Pit Line bearing: the
        // relighting procession walks this bearing, and the quest's answer lives down its
        // other end.
        id: 'poi_helios_smear_pin',
        pos: { x: 2027, z: -1171 },
        landmarkGlb: 'place_lane_pin',
        visualRadius: 6,
      },
    ],
  },
  sector_ceres_belt: {
    stations: [
      { id: 'station_ceres', pos: { x: -1100, z: 620 }, archetypeGlb: 'place_station_refinery', landmark: true },
      { id: 'station_beltout', pos: { x: 780, z: -940 }, archetypeGlb: 'place_station_mining' },
    ],
    gates: [
      { to: 'sector_helios_prime', pos: { x: 1870, z: -1230 } },
      { to: 'sector_tethys_junction', pos: { x: 2040, z: -10 } },
      { to: 'sector_pallas_drift', pos: { x: -1470, z: 1630 } },
    ],
    fields: [
      { id: 'f_ceres_1', center: { x: 420, z: -720 }, clusterRadius: 480 },
      { id: 'f_ceres_2', center: { x: -680, z: 240 }, clusterRadius: 420 },
      { id: 'f_ceres_3', center: { x: 920, z: 860 }, clusterRadius: 380 },
    ],
    pois: [
      { id: 'poi_driller', pos: { x: -840, z: -1180 }, landmarkGlb: 'place_dead_hulk', landmark: true },
      { id: 'poi_survey', pos: { x: -1240, z: -320 }, landmarkGlb: 'place_debris_chunk' },
      {
        // Refinery Flare Rack — first light on the ~3,500 wu inbound leg from the Helios
        // gate: the corridor every new player crosses after their first jump had nothing
        // authored on it.
        id: 'poi_ceres_flare_rack',
        pos: { x: 1544, z: -1067 },
        landmarkGlb: 'place_worklight_tower',
        visualRadius: 12,
      },
      {
        // Inbound Weigh Pin — the refinery queue's tally, two-thirds down the arrival leg.
        id: 'poi_ceres_weigh_pin',
        pos: { x: 222, z: -223 },
        landmarkGlb: 'place_tally_post',
        visualRadius: 8,
      },
      {
        id: 'poi_ceres_throughline',
        pos: CERES_THROUGHLINE_BEACON_LOCAL_POS,
        position: CERES_THROUGHLINE_BEACON_LOCAL_POS,
        landmarkGlb: 'place_lane_beacon',
        landmark: true,
        // PQ-020 transit no-presence contract: this route pin stays a non-colliding marker
        // even though it is a landmark draw (world must not grow a keep-out wall mid-lane).
        collides: false,
      },
      { id: 'world_site_wreck_cathedral', pos: CERES_WRECK_CATHEDRAL_LOCAL_POS, landmark: true },
      { id: 'world_site_ceres_second_measure', pos: CERES_SECOND_MEASURE_LOCAL_POS, landmark: true,
        visualRadius: 210, dressingExclusionRadius: 740 },
    ],
  },
  sector_tethys_junction: {
    stations: [
      { id: 'station_tethys', pos: { x: 1050, z: 380 }, archetypeGlb: 'place_station_trade_hub', landmark: true },
      { id: 'station_customs', pos: { x: -640, z: -1180 }, archetypeGlb: 'place_station_military' },
    ],
    gates: [
      { to: 'sector_helios_prime', pos: { x: -1577, z: -1149 } },
      { to: 'sector_ceres_belt', pos: { x: -2520, z: 120 } },
      { to: 'sector_vesta_forge', pos: { x: -2310, z: 1610 } },
      { to: 'sector_io_reach', pos: { x: 1390, z: 2240 } },
    ],
    fields: [
      { id: 'f_tethys_1', center: { x: -520, z: 680 }, clusterRadius: 400 },
    ],
    pois: [
      { id: 'poi_blackmkt', pos: { x: -1380, z: 420 }, landmarkGlb: 'place_nav_buoy' },
      { id: 'poi_tethys_weigh', pos: { x: 720, z: -980 }, landmarkGlb: 'place_lane_beacon' },
      { id: 'poi_tethys_customs_log', pos: { x: -920, z: -640 }, landmarkGlb: 'place_nav_buoy' },
      ...PQ019_FACILITY_ANCHORS,
    ],
  },
  sector_vesta_forge: {
    stations: [
      { id: 'station_forge', pos: { x: -480, z: 720 }, archetypeGlb: 'place_station_fab', landmark: true },
      { id: 'station_vesta_outlying_yard', pos: { x: -820, z: 280 }, archetypeGlb: 'place_station_fab' },
      { id: 'station_depot3', pos: { x: 1120, z: -560 }, archetypeGlb: 'place_station_mining' },
    ],
    gates: [
      { to: 'sector_helios_prime', pos: { x: 900, z: -1890 } },
      { to: 'sector_tethys_junction', pos: { x: 2710, z: -410 } },
      { to: 'sector_charon_expanse', pos: { x: 1980, z: 2860 } },
    ],
    fields: [
      { id: 'f_vesta_1', center: { x: -540, z: -480 }, clusterRadius: 450 },
      { id: 'f_vesta_2', center: { x: 680, z: 320 }, clusterRadius: 420 },
      { id: 'f_vesta_3', center: { x: 120, z: 980 }, clusterRadius: 360 },
    ],
    pois: [
      { id: 'poi_freighter', pos: { x: 860, z: -1240 }, landmarkGlb: 'place_dead_hulk', landmark: true },
      { id: 'poi_vesta_slag_relay', pos: { x: -980, z: 420 }, landmarkGlb: 'place_nav_buoy' },
      {
        id: 'poi_vesta_furnace_crown', pos: { x: 1640, z: -500 },
        landmarkGlb: 'place_vesta_furnace_crown', landmark: true, collides: false,
        visualRadius: 220, placeTargetRadius: 220,
      },
      { id: 'poi_vesta_ore_cache', pos: { x: 540, z: 1100 }, landmarkGlb: 'place_debris_chunk' },
    ],
  },
  sector_pallas_drift: {
    stations: [
      { id: 'station_drift', pos: { x: 620, z: -880 }, archetypeGlb: 'place_station_trade_hub' },
      { id: 'station_smuggler', pos: { x: -1080, z: 540 }, archetypeGlb: 'place_station_blackmarket', landmark: true },
    ],
    gates: [
      { to: 'sector_ceres_belt', pos: { x: 2047, z: -3070 } },
      { to: 'sector_io_reach', pos: { x: 2650, z: 640 } },
      { to: 'sector_sker_haven', pos: { x: 80, z: 2070 } },
    ],
    fields: [
      { id: 'f_pallas_1', center: { x: -320, z: -620 }, clusterRadius: 460 },
      { id: 'f_pallas_2', center: { x: 980, z: 420 }, clusterRadius: 400 },
      { id: 'f_pallas_3', center: { x: -840, z: 1180 }, clusterRadius: 380 },
    ],
    pois: [
      { id: 'poi_pwreck', pos: { x: 1420, z: 760 }, landmarkGlb: 'place_dead_hulk' },
      { id: 'poi_hcache', pos: { x: -1560, z: -280 }, landmarkGlb: 'place_debris_chunk' },
      {
        id: 'poi_quiessence',
        pos: { x: -1900, z: -1700 },
        landmarkGlb: 'place_nav_buoy',
        landmark: true,
      },
    ],
  },
  sector_io_reach: {
    stations: [
      { id: 'station_reach', pos: { x: -720, z: 940 }, archetypeGlb: 'place_station_trade_hub', landmark: true },
      { id: 'station_io_merc', pos: { x: 1280, z: 620 }, archetypeGlb: 'place_station_blackmarket', landmark: true },
    ],
    gates: [
      { to: 'sector_tethys_junction', pos: { x: -850, z: -2110 } },
      { to: 'sector_pallas_drift', pos: { x: -1650, z: -290 } },
      { to: 'sector_charon_expanse', pos: { x: -1730, z: 560 } },
      { to: 'sector_veil_nebula', pos: { x: 1100, z: 1320 } },
    ],
    fields: [
      { id: 'f_io_1', center: { x: 540, z: -480 }, clusterRadius: 440 },
      { id: 'f_io_2', center: { x: -1180, z: -320 }, clusterRadius: 400 },
    ],
    pois: [
      { id: 'poi_merc', pos: { x: 1520, z: 780 }, landmarkGlb: 'place_nav_buoy' },
      // Leave the bolthole's two stone horns clear of the wreck's transepts.
      { id: 'poi_cruiser', pos: { x: -1420, z: -920 }, landmarkGlb: 'place_io_reach_wreck', landmark: true, placeTargetRadius: 48, visualRadius: 48 },
      { id: 'poi_claim_pallas', pos: { x: 320, z: 1280 }, landmarkGlb: 'place_asteroid_seamed' },
    ],
  },
  sector_charon_expanse: {
    stations: [
      { id: 'station_expanse', pos: { x: 880, z: -640 }, archetypeGlb: 'place_station_refinery', landmark: true },
    ],
    gates: [
      { to: 'sector_vesta_forge', pos: { x: -1160, z: -1320 } },
      { to: 'sector_io_reach', pos: { x: 1720, z: -430 } },
      { to: 'sector_ashfall_reach', pos: { x: 1030, z: 3170 } },
    ],
    fields: [
      { id: 'f_charon_1', center: { x: -420, z: 820 }, clusterRadius: 420 },
      { id: 'f_charon_2', center: { x: 1120, z: 280 }, clusterRadius: 480 },
      { id: 'f_charon_3', center: { x: -980, z: -540 }, clusterRadius: 400 },
    ],
    pois: [
      { id: 'poi_colony', pos: { x: -620, z: 1420 }, landmarkGlb: 'place_charon_colony_service_barge', landmark: true },
      { id: 'poi_charon_lung_marker', pos: { x: 480, z: -1100 }, landmarkGlb: 'place_lane_beacon' },
      { id: 'poi_charon_tether_wreck', pos: { x: -1280, z: 360 }, landmarkGlb: 'place_dead_hulk' },
      // Alien Ecology program (AE-040): world-site-owned body — the anchors row only carries
      // the position the sectors.js POI row merges in; asteroidSites materializes the barge.
      { id: 'world_site_charon_cinder_nursery', pos: { x: 1700, z: -1400 }, landmark: true },
    ],
  },
  sector_sker_haven: {
    stations: [
      { id: 'station_sker', pos: { x: -540, z: 680 }, archetypeGlb: 'place_station_blackmarket', landmark: true },
    ],
    gates: [
      { to: 'sector_pallas_drift', pos: { x: 640, z: -950 } },
      { to: 'sector_veil_nebula', pos: { x: 1770, z: 830 } },
    ],
    fields: [
      { id: 'f_sker_1', center: { x: 720, z: -420 }, clusterRadius: 380 },
    ],
    pois: [
      { id: 'poi_bounty', pos: { x: 1180, z: 920 }, landmarkGlb: 'place_dead_hulk' },
      { id: 'poi_stash', pos: { x: -1280, z: -360 }, landmarkGlb: 'place_debris_chunk' },
    ],
  },
  sector_veil_nebula: {
    stations: [
      { id: 'station_veil', pos: { x: 420, z: -1120 }, archetypeGlb: 'place_station_research', landmark: true },
    ],
    gates: [
      { to: 'sector_io_reach', pos: { x: -1280, z: -2830 } },
      { to: 'sector_sker_haven', pos: { x: -3080, z: -360 } },
      { to: 'sector_ashfall_reach', pos: { x: 680, z: 4120 }, wormhole: true },
    ],
    fields: [
      { id: 'f_veil_1', center: { x: -280, z: 640 }, clusterRadius: 520 },
    ],
    pois: [
      { id: 'poi_anomaly', pos: { x: 0, z: 0 }, landmarkGlb: 'place_asteroid_seamed', landmark: true },
      // Keep discovery on the real wormhole's position. The gate owns its ring model.
      { id: 'poi_wormhole', pos: { x: 680, z: 4120 } },
    ],
  },
  sector_ashfall_reach: {
    stations: [
      { id: 'station_ashcache', pos: { x: -820, z: 480 }, archetypeGlb: 'place_station_blackmarket', landmark: true },
    ],
    gates: [
      { to: 'sector_charon_expanse', pos: { x: -2017, z: -4034 } },
    ],
    fields: [
      { id: 'f_ash_1', center: { x: 640, z: -280 }, clusterRadius: 400 },
      { id: 'f_ash_2', center: { x: -1120, z: -920 }, clusterRadius: 420 },
    ],
    pois: [
      { id: 'poi_boss', pos: { x: 240, z: 1180 }, landmarkGlb: 'place_nav_buoy', landmark: true },
      { id: 'poi_vault', pos: { x: -1480, z: 320 }, landmarkGlb: 'place_debris_chunk' },
      { id: 'poi_vault_maw', pos: { x: -980, z: 1240 }, landmarkGlb: 'place_asteroid_seamed', landmark: true },
    ],
  },
};

export const SECTOR_ANCHORS = {
  ...Object.fromEntries(Object.entries(CORE_SECTOR_ANCHORS).map(([sectorId, anchor]) => {
    const additions = FRONTIER_CORE_GATE_PATCHES[sectorId];
    return [sectorId, additions
      ? { ...anchor, gates: [...(anchor.gates || []), ...additions] }
      : anchor];
  })),
  ...FRONTIER_ANCHORS,
  ...BOLUS_ANCHORS,
};

/** Merge anchor overlays into a sector definition (pure data). */
export function applySectorAnchors(sector) {
  const anchor = SECTOR_ANCHORS[sector.id];
  if (!anchor) return sector;
  const out = { ...sector };
  if (anchor.stations) {
    out.stations = (sector.stations || []).map((st) => {
      const a = anchor.stations.find((x) => x.id === st.id);
      return a ? { ...st, ...a } : st;
    });
  }
  if (anchor.gates) out.gates = anchor.gates.map((g) => ({ ...g }));
  if (anchor.fields) {
    out.fields = (sector.fields || []).map((f) => {
      const a = anchor.fields.find((x) => x.id === f.id);
      return a ? { ...f, ...a } : f;
    });
  }
  if (anchor.pois) {
    out.pois = (sector.pois || []).map((p) => {
      const a = anchor.pois.find((x) => x.id === p.id);
      return a ? { ...p, ...a } : p;
    });
  }
  return out;
}

export { bearingGate, GATE_R };
