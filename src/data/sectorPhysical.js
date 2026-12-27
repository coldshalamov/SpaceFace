// §22 B6 — each of six sectors keeps one physical number that is not Helios's.
// Helios is the baseline (every ratio 1). A ratio is consumed by the sim:
// rock mass by asteroid spawn, patrol response by the distress ETA.

export const HELIOS_SECTOR_ID = 'sector_helios_prime';

const ROW = (rockMass, trafficSpeed, gravity, patrolResponse) => Object.freeze({
  rockMass, trafficSpeed, gravity, patrolResponse,
});

export const SECTOR_PHYSICAL = Object.freeze({
  sector_helios_prime: ROW(1, 1, 1, 1),
  sector_ceres_belt: ROW(1, 1, 1, 1.6),
  sector_tethys_junction: ROW(1, 1, 1, 0.8),
  sector_vesta_forge: ROW(2.2, 1, 1, 1),
  sector_pallas_drift: ROW(1, 1, 1, 1.75),
  sector_io_reach: ROW(0.65, 1, 1, 1),
  sector_charon_expanse: ROW(1, 1, 1, 2.2),
  // Frontier and the three core sectors that were still inheriting Helios.
  // Exactly one ratio leaves 1. Nebula keeps trafficSpeed at 1 (no drag) and
  // dims the patrol response. Radiation moves gravity. Dense rock moves mass.
  sector_sker_haven: ROW(1.4, 1, 1, 1),
  sector_veil_nebula: ROW(1, 1, 1, 1.3),
  sector_ashfall_reach: ROW(1, 1, 1.22, 1),
  sector_nyx_march: ROW(1, 1, 1, 0.72),
  sector_hyperion_cut: ROW(1.7, 1, 1, 1),
  sector_kepler_scar: ROW(1, 1, 0.84, 1),
  sector_orcus_shadow: ROW(1, 1, 1.4, 1),
  sector_rhea_cinder: ROW(1, 1, 1.55, 1),
  sector_haumea_rift: ROW(0.78, 1, 1, 1),
  sector_eris_margin: ROW(1, 1, 1, 2.05),
  sector_phoebe_echo: ROW(1, 1, 0.66, 1),
  sector_nereid_shoal: ROW(1.9, 1, 1, 1),
  sector_proteus_well: ROW(1, 1, 1, 0.62),
  sector_triton_wake: ROW(1, 1, 1.75, 1),
  sector_eunomia_gulf: ROW(1, 0.84, 1, 1),
  sector_sedna_dark: ROW(1, 1, 0.58, 1),
  sector_dione_lane: ROW(1, 1.15, 1, 1),
  sector_the_bolus: ROW(1, 1, 1, 0.55),
});

/** The six sectors the row names, in chart order. Helios is the comparison, not a member. */
export const B6_SECTOR_IDS = Object.freeze([
  'sector_ceres_belt',
  'sector_tethys_junction',
  'sector_vesta_forge',
  'sector_pallas_drift',
  'sector_io_reach',
  'sector_charon_expanse',
]);

const KEYS = Object.freeze(['rockMass', 'trafficSpeed', 'gravity', 'patrolResponse']);

export function sectorPhysical(sectorId) {
  return SECTOR_PHYSICAL[sectorId] || SECTOR_PHYSICAL[HELIOS_SECTOR_ID];
}

export function scaleBySector(sectorId, key, base) {
  const ratio = Number(sectorPhysical(sectorId)[key]);
  const n = Number(base);
  if (!(ratio > 0) || !Number.isFinite(n)) return n;
  return n * ratio;
}

/** Which physical keys differ from Helios. A B6 sector has exactly one. */
export function differingPhysical(sectorId) {
  const row = sectorPhysical(sectorId);
  const helios = sectorPhysical(HELIOS_SECTOR_ID);
  return KEYS.filter((key) => row[key] !== helios[key]);
}

/**
 * Belt-rock mass, by volume. A fist of a rock is ammunition (8 across the radius: 51 t), a boulder
 * is a wrecking ball (16: 410 t) and a big one is an anchor (30: 2,700 t). The old straight line
 * made the smallest rock 500 t, so nothing in the belt could be slung.
 * Optic lattices do not use this — they are not ore.
 */
export function asteroidMass(sectorId, size) {
  const span = Number(size);
  const base = Math.max(6, (Number.isFinite(span) ? span : 0) ** 3 * 0.1);
  return scaleBySector(sectorId, 'rockMass', base);
}
