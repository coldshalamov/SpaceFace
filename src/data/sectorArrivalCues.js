// One row per arrival. The sim sends cue IDs and never loads the mixer or the recipe bank.
export const ARRIVAL_SAMPLE_SHARE = Object.freeze({
  helios_prime: 0.58,
  tethys_junction: 0.58,
  ceres_belt: 0.6,
  vesta_forge: 0.6,
  charon_expanse: 0.6,
  pallas_drift: 0.55,
  io_reach: 0.55,
  sker_haven: 0.55,
  veil_nebula: 0.58,
  ashfall_reach: 0.58,
  nyx_march: 0.55,
  hyperion_cut: 0.6,
  kepler_scar: 0.55,
  orcus_shadow: 0.58,
  rhea_cinder: 0.6,
  haumea_rift: 0.55,
  eris_margin: 0.55,
  phoebe_echo: 0.58,
  nereid_shoal: 0.55,
  proteus_well: 0.55,
  triton_wake: 0.58,
  eunomia_gulf: 0.55,
  sedna_dark: 0.58,
  dione_lane: 0.58,
  the_bolus: 0.58,
});

export const SECTOR_ARRIVAL_CUES = Object.freeze(Object.fromEntries(
  Object.keys(ARRIVAL_SAMPLE_SHARE).map(id => ['sector_' + id, 'sfx_arrival_' + id])
));
