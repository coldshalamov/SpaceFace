// Arena boss identities for the eight non-Foundry swarm arenas. The base boss rotation in
// swarmMode.js is deliberately arena-blind; these rows give every non-Foundry room a champion
// that belongs to its physical law — the name, the entrance line, the dressing the hull wears
// (lawArenaDressing BOSS_DRESSING_KINDS where the arena has law machinery), and the hunter trick
// its bodies telegraph (live ids from hunterTricks.js only). helios_core keeps the Foundry's own
// contracts untouched: this table returns null for it.
//
// Pure frozen data. No runtime state, no randomness.

const ARENA_BOSS_IDENTITIES = Object.freeze({
  ceres_belt: Object.freeze({
    bossLabel: 'Quarry Overseer',
    act2Label: 'Overclocked Quarry Overseer',
    act3Label: 'Apex Quarry Overseer',
    bossLine: 'The quarry does not waste a cut.',
    bossDressing: null, // Ceres carries no law machinery — no dressing kind exists for it.
    bossTrickId: 'mine-dropper',
  }),
  tethys_hub: Object.freeze({
    bossLabel: 'Exchange Enforcer',
    act2Label: 'Overclocked Exchange Enforcer',
    act3Label: 'Apex Exchange Enforcer',
    bossLine: 'Everything in this concourse is inspected. Nothing leaves unpaid.',
    bossDressing: null, // The Exchange is a concourse, not a law room.
    bossTrickId: 'shield-turtle',
  }),
  lagrange_crucible: Object.freeze({
    bossLabel: 'Tidal Engine',
    act2Label: 'Overclocked Tidal Engine',
    act3Label: 'Apex Tidal Engine',
    bossLine: 'The saddle does not hold you. It only waits for you to drift.',
    bossDressing: 'tidal_engine',
    bossTrickId: 'tether-cutter',
  }),
  cinder_sluice: Object.freeze({
    bossLabel: 'Chain Tug',
    act2Label: 'Overclocked Chain Tug',
    act3Label: 'Apex Chain Tug',
    bossLine: 'The slag runs downhill, and so will you.',
    bossDressing: 'chain_tug',
    bossTrickId: 'wake-mines',
  }),
  cryo_drift: Object.freeze({
    bossLabel: 'Manifold Warden',
    act2Label: 'Overclocked Manifold Warden',
    act3Label: 'Apex Manifold Warden',
    bossLine: 'Heat is owed here. The manifold collects.',
    bossDressing: 'manifold_warden',
    bossTrickId: 'sensor-ghost',
  }),
  storm_lattice: Object.freeze({
    bossLabel: 'Grid Tyrant',
    act2Label: 'Overclocked Grid Tyrant',
    act3Label: 'Apex Grid Tyrant',
    bossLine: 'Every wire in this lattice answers to me.',
    bossDressing: 'grid_tyrant',
    bossTrickId: 'phase-jammer',
  }),
  asteroid_mill: Object.freeze({
    bossLabel: 'Seam Crusher',
    act2Label: 'Overclocked Seam Crusher',
    act3Label: 'Apex Seam Crusher',
    bossLine: 'The mill does not hate you. It grinds everything.',
    bossDressing: 'seam_crusher',
    bossTrickId: 'ram-plate',
  }),
  the_hive: Object.freeze({
    bossLabel: 'Queen Warden',
    act2Label: 'Overclocked Queen Warden',
    act3Label: 'Apex Queen Warden',
    bossLine: 'The chamber knows you are warm.',
    bossDressing: 'queen_warden',
    bossTrickId: 'decoy-clone',
  }),
});

export const ARENA_BOSS_IDS = Object.freeze(Object.keys(ARENA_BOSS_IDENTITIES));

/** Wave 10 is the act-I boss, wave 20 the escalation, wave 30 the climax. */
function actForWave(wave) {
  const w = Number(wave);
  if (!Number.isFinite(w)) return 1;
  if (w >= 30) return 3;
  if (w >= 20) return 2;
  return 1;
}

/**
 * Resolve the arena's champion identity for one boss wave, or null for the Foundry
 * (`helios_core` keeps its own boss contracts) and unknown arenas.
 * Returns `{ arenaId, act, label, line, dressing, trickId }`.
 */
export function arenaBossIdentityFor(arenaId, wave = 10) {
  if (!Object.hasOwn(ARENA_BOSS_IDENTITIES, arenaId)) return null;
  const row = ARENA_BOSS_IDENTITIES[arenaId];
  const act = actForWave(wave);
  return {
    arenaId,
    act,
    label: act === 3 ? row.act3Label : act === 2 ? row.act2Label : row.bossLabel,
    line: row.bossLine,
    dressing: row.bossDressing,
    trickId: row.bossTrickId,
  };
}
