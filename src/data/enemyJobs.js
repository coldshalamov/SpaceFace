// Enemy jobs (design/overhaul/03_COMBAT.md §9A, ruling R19). Every enemy kind does exactly one
// job; the job decides its brain tier, what the player should do about it, how a cast reads in
// plain words, and what it costs a fight's budget. The composer (src/systems/encounterComposer.js)
// builds every fight from these rows.
//
// brain: 'pack'     — the shared context-steering pack brain (src/ai/core/brain.js)
//        'pack+'    — the pack brain plus the kind's one extra behaviour (still its doctrine today;
//                     it moves onto the pack brain as that behaviour is ported)
//        'tactical' — the full tactical stack: phased Walls (bosses) and Sources only
// cost:  budget units — how hard the kind is to answer. Fodder is cheap so a late round can
//        still be a crowd.

export const ENEMY_JOB = Object.freeze({
  RUSH: 'rush',
  BURST: 'burst',
  REACH: 'reach',
  WALL: 'wall',
  SKIRMISH: 'skirmish',
  DENY: 'deny',
  SEIZE: 'seize',
  SOURCE: 'source',
});

/** Plain words for a job — the round card and contract card read these. */
export const ENEMY_JOB_WORDS = Object.freeze({
  rush: Object.freeze({ one: 'a rushing pack', answer: 'Bowl a rock through the pack' }),
  burst: Object.freeze({ one: 'darts that dive and blow', answer: 'Shove them back into their friends' }),
  reach: Object.freeze({ one: 'a sniper on the rim', answer: 'Break its line with a rock, or close on the Rope' }),
  wall: Object.freeze({ one: 'a plated heavy', answer: 'Swing around it and throw a wreck into its side' }),
  skirmish: Object.freeze({ one: 'raiders on strafing passes', answer: 'Pin one mid-pass' }),
  deny: Object.freeze({ one: 'a ship that fills space with danger', answer: 'Use its mines and fields against its own side' }),
  seize: Object.freeze({ one: 'a ship that grabs you', answer: 'Cut the cable, or tow it into something' }),
  source: Object.freeze({ one: 'a carrier that makes more', answer: 'Kill the source first' }),
});

// These are the lights on the hull during its real wind-up. The simulation
// still owns the duration, firing line and the kind's authored telegraph.
const tell = (pattern, hz, voice, rate = 1) => Object.freeze({ pattern, hz, voice, rate });
export const ENEMY_JOB_TELL = Object.freeze({
  rush: tell('exhaust', 6, 'sfx_doctrine_flyby', 1.24),
  burst: tell('fuse', 2, 'sfx_doctrine_flyby_break', 1.18),
  reach: tell('barrel', 0, 'sfx_doctrine_ranged_charge'),
  wall: tell('prow', 0.5, 'sfx_doctrine_brawler_commit', 0.84),
  skirmish: tell('wings', 2, 'sfx_doctrine_flyby', 0.91),
  deny: tell('rotor', 1, 'sfx_doctrine_escort_screen'),
  seize: tell('hook', 0.75, 'sfx_doctrine_tether_spool'),
  source: tell('bay', 0.3, 'sfx_doctrine_capital_broadside', 0.85),
});

// Hulls with a warning of their own, keyed by the telegraph kind the sim publishes. It replaces the
// job tell (lights, voice and caption) for that one wind-up; the job still colours the body.
const hullTell = (pattern, voice, answer) => Object.freeze({ pattern, hz: 0, voice, rate: 1, answer });
export const ENEMY_HULL_TELL = Object.freeze({
  prow_lamps: hullTell('lamps', 'sfx_tell_prow_siren', 'Get behind it.'),
  dish_glow: hullTell('dish', 'sfx_tell_dish_whine', 'Leave the cone.'),
});

const row = (job, brain, cost, tell = null) => Object.freeze({ job, brain, cost, tell });

/**
 * One row per enemy id in src/data/enemies.js that fights. Law ships and traders have reasons to
 * be somewhere and are not combat jobs (they carry job: null).
 */
export const ENEMY_JOBS = Object.freeze({
  wasp_swarmer: row('rush', 'pack', 1),
  choir_zealot: row('wall', 'pack', 1.5, 'screen_flare'),
  detonator_dart: row('burst', 'pack', 2, 'detonator_fuse'),
  lancer_sniper: row('reach', 'pack', 4, 'charge_cue'),
  load_tug: row('wall', 'pack', 3, 'weapon_charge'),
  mothlight: row('deny', 'pack+', 5, 'weapon_charge'),
  quiet_ghost: row('seize', 'pack+', 4, 'shimmer_ripple'),
  bruiser_brawler: row('wall', 'pack', 5),
  kilnback: row('wall', 'pack+', 5),
  corsair_raider: row('skirmish', 'pack', 4, 'lance_cue'),
  reaver_pirate: row('skirmish', 'pack', 3, 'pack_call'),
  scissorwake: row('skirmish', 'pack+', 4),
  pallet_jack: row('seize', 'pack+', 4),
  mine_layer_jackal: row('deny', 'pack', 3, 'wake_mines'),
  field_anchor_controller: row('deny', 'pack+', 6, 'field_spool'),
  pd_screen_escort: row('deny', 'pack+', 4, 'tracer_stream'),
  warden_escort: row('deny', 'pack+', 5, 'ward_link'),
  tether_control_raider: row('seize', 'pack+', 4, 'rope_shot'),
  brood_tendril: row('seize', 'tactical', 6, 'rope_shot'),
  casket_worm: row('wall', 'tactical', 8),
  nest_carrier: row('source', 'tactical', 12, 'broadside_charge'),
  brood_queen: row('source', 'tactical', 12),
  hive_hulk: row('source', 'tactical', 14, 'broadside_charge'),
  dreadnought_boss: row('wall', 'tactical', 20, 'broadside_charge'),
  mirrorjaw_foreman: row('wall', 'tactical', 16),
  forge_regent: row('wall', 'tactical', 20, 'lance_cue'),
  furnace_maw: row('wall', 'tactical', 16, 'broadside_charge'),
  yardmaster: row('wall', 'tactical', 18, 'broadside_charge'),
  adjudicator_44c: row('wall', 'tactical', 16, 'broadside_charge'),
  last_argument: row('wall', 'tactical', 24, 'broadside_charge'),
  the_anvil: row('wall', 'tactical', 20, 'broadside_charge'),
  enemy_iron_kraken: row('wall', 'tactical', 16, 'broadside_charge'),
  enemy_iron_kraken_colossus: row('wall', 'tactical', 22, 'broadside_charge'),
  patrol_lawman: row(null, 'pack', 4, 'prow_lamps'),
  customs_cutter: row(null, 'pack', 4, 'dish_glow'),
  mule_trader: row(null, 'tactical', 0, null),
});

export function enemyJobFor(enemyId) {
  return typeof enemyId === 'string' ? ENEMY_JOBS[enemyId] || null : null;
}

// Law hulls have civilian duties in Adventure, so their job row stays null there.
// In the arena the pack brain flies them (brain 'pack' above) and the contracts give
// their plated charge and EMP cone the same reads as familiar combat jobs.
export function enemyTellJobFor(data) {
  if (data?.combatJob) return data.combatJob;
  const id = data?.lootTableId || data?.enemyTypeId || data?.archetypeId;
  if (data?.runCohort === 'survival') {
    if (id === 'patrol_lawman') return ENEMY_JOB.WALL;
    if (id === 'customs_cutter') return ENEMY_JOB.DENY;
  }
  return enemyJobFor(id)?.job ?? null;
}

/** Jobs of a cast list ([{ enemyId, count }]) in first-seen order, without duplicates. */
export function castJobs(cast) {
  const out = [];
  for (const entry of cast || []) {
    const row = enemyJobFor(entry && entry.enemyId);
    if (row && row.job && !out.includes(row.job)) out.push(row.job);
  }
  return out;
}
