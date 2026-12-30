// The Arranger / grammar v1. Pure, immutable sector-local art direction.
// These are *relations*, not a second geography registry. IDs resolve against the actual
// sector passed by world. Stations, gates, field centres and POIs NEVER move.
// Units: world units (WU); field dimensions below are fractions of the existing cluster radius.
// Do not retune v1 in a shipped campaign: add a version and migrate explicitly.

import { freezeAll as freeze } from '../core/deepFreeze.js';

// 0: saves from before the Arranger; raw scatter.
// 1: arranged scatter, but ladder rungs on fixed spokes and later fields shifted by earlier ones.
// 2: rungs are arranged too, and a worked field never moves another field's rocks.
export const ARRANGEMENT_VERSION = 2;
export const ARRANGEMENT_LIMITS = Object.freeze({
  motifCandidates: 32,
  repairCandidates: 24,
  rockGap: 5,
  spatialCell: 80,
  maxPeerChecksPerCandidate: 96,
});

// All motifs have an asymmetric dense side and a readable aperture. angleDeg is an offset
// from the field -> focus bearing, unless axisDeg explicitly gives a sector-local bearing.
const DEFAULTS = {
  stationHalo: 150,
  gateHalo: 110,
  poiMargin: 22,
  routeHalfWidth: 24,
  spawnHalo: 58,
  motif: 'crescent',
  angleDeg: 0,
  thickness: 0.15,
  aperture: [0.28, 0.17],
  openingDeg: 88,
  aspect: 0.90,
  bias: 0.66,
  dressingAngleDeg: 24,
};

export const SECTOR_COMPOSITIONS = freeze({
  sector_helios_prime: {
    ...DEFAULTS,
    name: 'The Open Hand',
    focus: 'station_helios',
    intent: 'A sheltered working bay opens toward the station. The first ore reads as a place to enter, not a fog to cross.',
    stationHalo: 155,
    routeHalfWidth: 17,
    fields: {
      f_helios_starter: { motif: 'crescent', openingDeg: 100, thickness: 0.20, aperture: [0.26, 0.17], aspect: 0.88 },
      f_helios_outer: { motif: 'islands', angleDeg: 32, thickness: 0.18, aperture: [0.25, 0.16] },
    },
  },
  sector_ceres_belt: {
    ...DEFAULTS,
    name: 'The Quarry Cathedral',
    focus: 'station_ceres',
    intent: 'Broken strata frame the refinery. An empty industrial throat separates the working faces; the authored activity cast keeps its marks.',
    stationHalo: 205,
    routeHalfWidth: 32,
    motif: 'strata',
    dressingAngleDeg: 142,
    fields: {
      f_ceres_1: { motif: 'strata', axisDeg: 148, thickness: 0.15, aperture: [0.38, 0.16] },
      f_ceres_2: { motif: 'crescent', openingDeg: 116, thickness: 0.16, aperture: [0.33, 0.22] },
      f_ceres_3: { motif: 'strata', axisDeg: 148, thickness: 0.20, aperture: [0.31, 0.16] },
    },
  },
  sector_tethys_junction: {
    ...DEFAULTS,
    name: 'The Shipping Lanes',
    focus: 'station_tethys',
    intent: 'Two unequal banks describe a navigable channel. Civic space is open; the rocks never turn the trade hub into another rubble pile.',
    stationHalo: 205,
    routeHalfWidth: 38,
    motif: 'braid',
    dressingAngleDeg: 8,
    fields: {
      f_tethys_1: { motif: 'braid', thickness: 0.13, aperture: [0.37, 0.15], aspect: 0.91 },
    },
  },
  sector_vesta_forge: {
    ...DEFAULTS,
    name: 'The Slag Fans',
    focus: 'station_forge',
    intent: 'Oblique fans and fractured shelves suggest material pushed out of an industry. Repeated direction, deliberately broken spacing.',
    stationHalo: 180,
    routeHalfWidth: 26,
    motif: 'fan',
    dressingAngleDeg: -34,
    fields: {
      f_vesta_1: { motif: 'fan', axisDeg: -34, thickness: 0.17, aperture: [0.25, 0.16] },
      f_vesta_2: { motif: 'strata', axisDeg: -34, thickness: 0.17, aperture: [0.34, 0.16] },
      f_vesta_3: { motif: 'fan', axisDeg: -34, thickness: 0.21, aperture: [0.25, 0.15] },
    },
  },
  sector_pallas_drift: {
    ...DEFAULTS,
    name: 'The Smuggler\'s Archipelago',
    focus: 'station_smuggler',
    intent: 'Unequal islands make cover and revelation alternate. The black market is screened at the sides, not blocked at its docking face.',
    stationHalo: 145,
    routeHalfWidth: 21,
    motif: 'islands',
    dressingAngleDeg: 168,
    fields: {
      f_pallas_1: { motif: 'islands', angleDeg: 28, thickness: 0.20, aperture: [0.27, 0.17], bias: 0.72 },
      f_pallas_2: { motif: 'braid', angleDeg: -23, thickness: 0.18, aperture: [0.34, 0.16] },
      f_pallas_3: { motif: 'islands', angleDeg: -14, thickness: 0.21, aperture: [0.25, 0.17] },
    },
  },
  sector_io_reach: {
    ...DEFAULTS,
    name: 'The Last Anchorage',
    focus: 'station_reach',
    intent: 'One open lee and one long broken wake. Dense punctuation makes the intervening frontier feel empty without removing a single rock.',
    stationHalo: 170,
    routeHalfWidth: 27,
    motif: 'fan',
    dressingAngleDeg: 36,
    fields: {
      f_io_1: { motif: 'crescent', openingDeg: 134, thickness: 0.16, aperture: [0.32, 0.24] },
      f_io_2: { motif: 'fan', axisDeg: 36, thickness: 0.19, aperture: [0.26, 0.17] },
    },
  },
  sector_charon_expanse: {
    ...DEFAULTS,
    name: 'The Broken Procession',
    focus: 'station_expanse',
    intent: 'Long parallel fragments read as the aftermath of a common force. Wreck satellites point down the same wake instead of orbiting arbitrarily.',
    stationHalo: 185,
    motif: 'strata',
    dressingAngleDeg: -57,
    fields: {
      f_charon_1: { motif: 'strata', axisDeg: -57, thickness: 0.14, aperture: [0.38, 0.18] },
      f_charon_2: { motif: 'fan', axisDeg: -57, thickness: 0.18, aperture: [0.28, 0.18] },
      f_charon_3: { motif: 'strata', axisDeg: -57, thickness: 0.22, aperture: [0.32, 0.17] },
    },
  },
  sector_sker_haven: {
    ...DEFAULTS,
    name: 'The Concealed Harbour',
    focus: 'station_sker',
    intent: 'A lopsided broken enclosure creates a refuge. It is shelter with a mouth, not a perfect ring and not a wall.',
    stationHalo: 145,
    routeHalfWidth: 19,
    motif: 'crescent',
    dressingAngleDeg: 112,
    fields: {
      f_sker_1: { motif: 'crescent', openingDeg: 74, thickness: 0.19, aperture: [0.30, 0.21], bias: 0.76 },
    },
  },
  sector_veil_nebula: {
    ...DEFAULTS,
    name: 'The Missing Centre',
    focus: 'poi_anomaly',
    intent: 'Two offset, incomplete caustics orbit a conspicuous absence. Asymmetry makes the disturbance geological rather than a decorative magic circle.',
    stationHalo: 190,
    routeHalfWidth: 23,
    motif: 'rift',
    dressingAngleDeg: 76,
    fields: {
      f_veil_1: { motif: 'rift', angleDeg: 24, thickness: 0.14, aperture: [0.39, 0.24], aspect: 0.79 },
    },
  },
  sector_ashfall_reach: {
    ...DEFAULTS,
    name: 'The Severed Jaw',
    focus: 'poi_boss',
    intent: 'Opposed fractured banks point toward the confrontation. The opening is wide enough to read as a choice, never an inescapable collision funnel.',
    stationHalo: 155,
    routeHalfWidth: 25,
    motif: 'rift',
    dressingAngleDeg: -108,
    fields: {
      f_ash_1: { motif: 'rift', angleDeg: -22, thickness: 0.19, aperture: [0.35, 0.21] },
      f_ash_2: { motif: 'fan', angleDeg: 26, thickness: 0.21, aperture: [0.28, 0.17] },
    },
  },
  sector_nyx_march: {
    ...DEFAULTS,
    name: 'The Unlogged Gate',
    focus: 'station_nyx_march',
    intent: 'Unequal islands screen the fence. Freight arrives without a lane mark.',
    motif: 'islands',
    dressingAngleDeg: 18,
    fields: {
      f_nyx_1: { motif: 'islands', angleDeg: 18, thickness: 0.19, aperture: [0.28, 0.16] },
    },
  },
  sector_hyperion_cut: {
    ...DEFAULTS,
    name: 'The Open Cut',
    focus: 'station_hyperion_cut',
    intent: 'Strata face the refinery. The working throat stays empty so the cut reads as a job.',
    motif: 'strata',
    dressingAngleDeg: 40,
    fields: {
      f_hyperion_1: { motif: 'strata', axisDeg: 40, thickness: 0.16, aperture: [0.34, 0.17] },
    },
  },
  sector_kepler_scar: {
    ...DEFAULTS,
    name: 'The Capsized Wake',
    focus: 'station_kepler_scar',
    intent: 'A broken fan points at the bazaar under the scar. The opening is a choice, not a funnel.',
    motif: 'fan',
    dressingAngleDeg: -70,
    fields: {
      f_kepler_1: { motif: 'fan', axisDeg: -70, thickness: 0.18, aperture: [0.30, 0.16] },
    },
  },
  sector_orcus_shadow: {
    ...DEFAULTS,
    name: 'The Dim Plinth',
    focus: 'station_orcus_shadow',
    intent: 'A narrow crescent keeps one lee. The rest of the shadow stays unread.',
    motif: 'crescent',
    dressingAngleDeg: 96,
    fields: {
      f_orcus_1: { motif: 'crescent', openingDeg: 70, thickness: 0.17, aperture: [0.32, 0.20] },
    },
  },
  sector_rhea_cinder: {
    ...DEFAULTS,
    name: 'The Scorched Throat',
    focus: 'station_rhea_cinder',
    intent: 'Short strata down the claim approach. Heat sits in the rock, not in a second drag term.',
    motif: 'strata',
    dressingAngleDeg: 12,
    fields: {
      f_rhea_1: { motif: 'strata', axisDeg: 12, thickness: 0.15, aperture: [0.36, 0.16] },
    },
  },
  sector_haumea_rift: {
    ...DEFAULTS,
    name: 'The Ice Fissure',
    focus: 'station_haumea_rift',
    intent: 'A rift motif splits the ice. The observatory sits in the gap, not under the mass.',
    motif: 'rift',
    dressingAngleDeg: -16,
    fields: {
      f_haumea_1: { motif: 'rift', angleDeg: -16, thickness: 0.14, aperture: [0.38, 0.22] },
    },
  },
  sector_eris_margin: {
    ...DEFAULTS,
    name: 'The Unmanifested Bank',
    focus: 'station_eris_margin',
    intent: 'Two unequal islands hide the fence from the Ashfall approach.',
    motif: 'islands',
    dressingAngleDeg: 150,
    fields: {
      f_eris_1: { motif: 'islands', angleDeg: 22, thickness: 0.2, aperture: [0.26, 0.16] },
    },
  },
  sector_phoebe_echo: {
    ...DEFAULTS,
    name: 'The Broken Song',
    focus: 'station_phoebe_echo',
    intent: 'An incomplete caustic around the shrine. The echo is a gap, not a ring.',
    motif: 'rift',
    dressingAngleDeg: 64,
    fields: {
      f_phoebe_1: { motif: 'rift', angleDeg: 28, thickness: 0.13, aperture: [0.4, 0.22] },
    },
  },
  sector_nereid_shoal: {
    ...DEFAULTS,
    name: 'The Ice Cut',
    focus: 'station_nereid',
    intent: 'A braid of ice and common rock leaves a channel to the waystation scale.',
    motif: 'braid',
    dressingAngleDeg: -8,
    fields: {
      f_nereid_1: { motif: 'braid', thickness: 0.14, aperture: [0.35, 0.16] },
    },
  },
  sector_proteus_well: {
    ...DEFAULTS,
    name: 'The Well Mouth',
    focus: 'station_proteus',
    intent: 'A crescent lee at the well. The funnel stays off the docking face.',
    motif: 'crescent',
    dressingAngleDeg: 128,
    fields: {
      f_proteus_1: { motif: 'crescent', openingDeg: 96, thickness: 0.18, aperture: [0.3, 0.2] },
    },
  },
  sector_triton_wake: {
    ...DEFAULTS,
    name: 'The Wake Line',
    focus: 'station_triton',
    intent: 'Long strata down the wake. Sensors are dim; the arrangement does not add drag.',
    motif: 'strata',
    dressingAngleDeg: -48,
    fields: {
      f_triton_1: { motif: 'strata', axisDeg: -48, thickness: 0.14, aperture: [0.37, 0.18] },
    },
  },
  sector_eunomia_gulf: {
    ...DEFAULTS,
    name: 'The License Bank',
    focus: 'station_eunomia',
    intent: 'Islands of wreck plate around the fence. Salvage has cover without a wall.',
    motif: 'islands',
    dressingAngleDeg: 44,
    fields: {
      f_eunomia_1: { motif: 'islands', angleDeg: 36, thickness: 0.19, aperture: [0.27, 0.16] },
    },
  },
  sector_sedna_dark: {
    ...DEFAULTS,
    name: 'The Dark Post',
    focus: 'station_sedna',
    intent: 'A thin crescent and a wide dark. One lee, then nothing.',
    motif: 'crescent',
    dressingAngleDeg: 160,
    fields: {
      f_sedna_1: { motif: 'crescent', openingDeg: 60, thickness: 0.16, aperture: [0.33, 0.2] },
    },
  },
  sector_dione_lane: {
    ...DEFAULTS,
    name: 'The Cleared Lane',
    focus: 'station_dione',
    intent: 'A braid wide enough for a convoy. Customs sits on the bank, not in the throat.',
    motif: 'braid',
    dressingAngleDeg: 6,
    fields: {
      f_dione_1: { motif: 'braid', thickness: 0.12, aperture: [0.4, 0.15] },
    },
  },
  sector_the_bolus: {
    ...DEFAULTS,
    name: 'The Swallowed Rib',
    focus: 'station_bolus_rib',
    intent: 'A throat, not a belt. The grit field is a chart fiction; the room is tissue.',
    motif: 'crescent',
    dressingAngleDeg: 90,
    fields: {
      f_bolus_grit: { motif: 'crescent', openingDeg: 40, thickness: 0.08, aperture: [0.2, 0.1] },
    },
  },
});

/** Unknown/untuned sectors are deliberately identity transforms, not copy-pasted art direction. */
export function sectorCompositionFor(sectorId) {
  return Object.hasOwn(SECTOR_COMPOSITIONS, sectorId) ? SECTOR_COMPOSITIONS[sectorId] : null;
}

/** Save schema policy: no version on an old save means the exact legacy layout. */
export function readArrangementVersion(value, missing = 0) {
  const version = value == null ? missing : value;
  if (!Number.isInteger(version) || version < 0 || version > ARRANGEMENT_VERSION) {
    throw new RangeError(`Unsupported world arrangement version: ${String(version)}`);
  }
  return version;
}
