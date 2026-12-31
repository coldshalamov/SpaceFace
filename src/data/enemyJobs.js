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
  burst: Object.freeze({ one: 'darts that dive and blow', answer: 'Throw them back into their friends' }),
  reach: Object.freeze({ one: 'a sniper on the rim', answer: 'Break its line with a rock, or close on the Rope' }),
  wall: Object.freeze({ one: 'a plated heavy', answer: 'Swing around it and throw a wreck into its side' }),
  skirmish: Object.freeze({ one: 'raiders on strafing passes', answer: 'Catch one mid-pass with a thrown rock' }),
  deny: Object.freeze({ one: 'a ship that fills space with danger', answer: 'Use its mines and fields against its own side' }),
  seize: Object.freeze({ one: 'a ship that grabs you', answer: 'Cut the cable, or tow it into something' }),
  source: Object.freeze({ one: 'a carrier that makes more', answer: 'Kill the source first' }),
});

// What a wind-up looks like on the hull and sounds like. The simulation still owns the duration, the
// firing line and the telegraph kind. `answer` is the caption; without one the job's answer is read.
const tell = (pattern, hz, voice, rate = 1, more = null) => Object.freeze({ pattern, hz, voice, rate, ...more });
export const ENEMY_TELLS = Object.freeze({
  // One act of one ship, by the telegraph kind the sim publishes.
  pack_call: tell('mast', 0, 'sfx_pack_call_horn', 1, { answer: 'Kill the caller.' }),
  prow_lamps: tell('lamps', 0, 'sfx_tell_prow_siren', 1, { answer: 'Get behind it.' }),
  dish_glow: tell('dish', 0, 'sfx_tell_dish_whine', 1, { answer: 'Leave the cone.' }),
  // One kind of ship. No two in the Swarm share a shape or a voice.
  bruiser_brawler: tell('blade', 0, 'sfx_doctrine_brawler_commit', 0.72, { answer: 'Step aside.' }),
  choir_zealot: tell('vane', 0, 'sfx_tell_choir_hum', 1, { answer: 'Knock it off its post.', color: [3.0, 0.75, 2.6] }),
  picket: tell('rack', 0, 'sfx_doctrine_ranged_charge', 0.76, {
    answer: 'Shoot the missiles or Shove them back.', color: [3.1, 0.55, 0.23] }),
  load_tug: tell('winch', 0, 'sfx_doctrine_tether_spool', 0.62, { answer: 'Rope its load.' }),
  reaver_pirate: tell('wedge', 0, 'sfx_doctrine_flyby', 0.7, { answer: 'Slide off its line.' }),
  corsair_raider: tell('wings', 2, 'sfx_doctrine_flyby', 1.12, { answer: 'Sidestep the pass.' }),
  mine_layer_jackal: tell('gates', 3, 'sfx_tell_mine_beeps', 1, { answer: 'Pull its mines in.' }),
  pd_screen_escort: tell('drums', 5, 'sfx_tell_flak_chatter', 1, { answer: 'Throw something big.' }),
  warden_escort: tell('shutters', 0, 'sfx_doctrine_escort_screen', 1, { answer: 'Shove it out of range.' }),
  field_anchor_controller: tell('vanes', 0, 'sfx_tell_field_drone', 1, { answer: 'Shove it as it spools.' }),
  quiet_ghost: tell('shimmer', 0, 'sfx_tell_ghost_shimmer', 1, { answer: 'Get close to it.', color: [2.0, 2.5, 3.2], lane: 'reach' }),
  // Everyone else speaks for the job.
  rush: tell('exhaust', 6, 'sfx_doctrine_flyby', 1.24),
  burst: tell('fuse', 2, 'sfx_doctrine_flyby_break', 1.18),
  reach: tell('barrel', 0, 'sfx_doctrine_ranged_charge'),
  wall: tell('prow', 0.5, 'sfx_doctrine_brawler_commit', 0.84),
  skirmish: tell('wings', 2, 'sfx_doctrine_flyby', 0.91),
  deny: tell('rotor', 1, 'sfx_doctrine_escort_screen', 1.2),
  seize: tell('hook', 0.75, 'sfx_doctrine_tether_spool', 1, { answer: 'Tow it in.' }),
  source: tell('bay', 0.3, 'sfx_doctrine_capital_broadside', 0.85),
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
  picket: row('reach', 'pack+', 4, 'weapon_charge'),
  load_tug: row('wall', 'pack', 3, 'weapon_charge'),
  mothlight: row('deny', 'pack+', 5, 'weapon_charge'),
  quiet_ghost: row('seize', 'pack', 4, 'shimmer_ripple'),
  bruiser_brawler: row('wall', 'pack', 5),
  kilnback: row('wall', 'pack+', 5),
  corsair_raider: row('skirmish', 'pack', 4, 'lance_cue'),
  reaver_pirate: row('skirmish', 'pack', 3, 'pack_call'),
  scissorwake: row('skirmish', 'pack+', 4),
  pallet_jack: row('seize', 'pack+', 4),
  mine_layer_jackal: row('deny', 'pack', 3, 'wake_mines'),
  field_anchor_controller: row('deny', 'pack', 6, 'field_spool'),
  pd_screen_escort: row('deny', 'pack', 4, 'tracer_stream'),
  warden_escort: row('deny', 'pack', 5, 'ward_link'),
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

const enemyIdOf = (data) => data?.lootTableId || data?.enemyTypeId || data?.archetypeId;

/** The ENEMY_TELLS key for one wind-up: the act, else the ship, else its job. Null when nothing fits. */
export function enemyTellKey(kind, data, job = enemyTellJobFor(data)) {
  for (const key of [kind, enemyIdOf(data), job]) if (key && Object.hasOwn(ENEMY_TELLS, key)) return key;
  return null;
}

// Law hulls have civilian duties in Adventure, so their job row stays null there.
// In the arena the pack brain flies them (brain 'pack' above) and the contracts give
// their plated charge and EMP cone the same reads as familiar combat jobs.
export function enemyTellJobFor(data) {
  if (data?.combatJob) return data.combatJob;
  const id = enemyIdOf(data);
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
