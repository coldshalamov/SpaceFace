// The live set of the Pilot Tree: a node is dealt, shown on the tree and choosable only when its
// effect is built and tested. isPilotCardEligible gates on this set, so the draw, the re-roll, the
// choose and the tree screen all refuse a node whose effect does not exist in the build.
//
// Tests that need a different live set inject one with withPilotLiveNodesForTest below — the
// exported set itself is frozen and is never mutated.

export const PILOT_LIVE_NODE_IDS = Object.freeze(new Set([
  // Guns
  'gunner_steady_hands',
  'gunner_hollow_point',
  'gunner_drum',
  'gunner_spin_up',
  'gunner_execution',
  'gunner_ricochet',
  'gunner_gold_thread',
  // Ranked primitives (src/data/swarmRanks.js): Swarm's level-up hand
  'gunner_plus_shot',
  'gunner_bounce',
  'gunner_pierce',
  'gunner_flame',
  'bruiser_knockback',
  'juggernaut_plating',
  'juggernaut_shield',
  'gunner_rapid_fire',
  'chain_reactor',
  'conjurer_wide_mind_rank',
  'rigger_long_reel_rank',
  // Knockback
  'bruiser_heavy_slugs',
  'bruiser_stagger',
  'bruiser_cue_sight',
  'bruiser_billiards',
  'bruiser_pass_it_on',
  'bruiser_wall_splat',
  'bruiser_newtons_cradle',
  // Line
  'rigger_long_reel',
  'rigger_quick_latch',
  'rigger_hummingbird',
  'rigger_crane',
  'rigger_cheese_wire',
  'rigger_lasso',
  'rigger_magnet_load',
  // Powers
  'conjurer_pull_rank',
  'conjurer_shove_rank',
  'conjurer_pin_rank',
  'conjurer_bomb_rank',
  'conjurer_quick_cast',
  'conjurer_wide_bore',
  'conjurer_implode',
  'conjurer_vortex',
  'conjurer_heavy_shove',
  'conjurer_shove_wave',
  'conjurer_telekinesis',
  'conjurer_strong_mind',
  'conjurer_wide_mind',
  'conjurer_cold_grip',
  'conjurer_echo',
  'conjurer_combo',
  'conjurer_plow_scoop',
  'conjurer_plow_sluice',
  'conjurer_avalanche',
  // Ramming
  'juggernaut_ram_plate',
  'juggernaut_ballast',
  'juggernaut_thick_skin',
  'juggernaut_snowplough',
  'juggernaut_run_up',
  'juggernaut_shoulder_check',
  'juggernaut_last_stand',
  'juggernaut_dozer_blade',
  'juggernaut_juggernaut',
  // Stealth
  'ghost_cloak',
  'ghost_cold_drift',
  'ghost_ambush',
  'ghost_deep_shroud',
  'ghost_vanish',
  'ghost_phantom',
  // Trading (Adventure only): the market screen's chart and hold reads (src/data/pilotWork.js).
  'trader_long_memory',
  'trader_market_sense',
  'trader_best_buyer',
  'trader_soft_hands',
  'trader_broker_margin',
  'trader_quick_turn',
  'trader_bulk_ledger',
  'trader_golden_route',
  // Mining (Adventure only)
  'prospector_steady_beam',
  'prospector_deep_bite',
  'prospector_ore_magnet',
  'prospector_quick_rover',
  'prospector_deep_assay',
  'prospector_clean_cut',
  'prospector_seam_sense',
  'prospector_motherlode',
  // Building (Adventure only): each opens a few claim machine kinds (src/data/pilotWork.js).
  'builder_foundations',
  'builder_tight_packing',
  'builder_yard_hand',
  'builder_tight_seams',
  'builder_field_kit',
  'builder_hardened_pads',
  'builder_drone_wing',
  'builder_foreman',
  // Evolutions
  'evolution_orbital_saw',
  'evolution_wrecking_ball',
  'evolution_freight_train',
  'evolution_meteor_shower',
  'evolution_black_hole',
  'evolution_pile_driver',
  'evolution_turncoat',
]));

let liveOverride = null;

/** The live set the tree gates on: the list above, or a test's injected stand-in. */
export function pilotLiveNodeIds() {
  return liveOverride || PILOT_LIVE_NODE_IDS;
}

/**
 * Test seam: run `fn` with `ids` as the live node set, restoring the list afterwards (and on
 * throw). Re-entrant calls stack; the outermost restore wins. Never mutate the frozen set — this
 * swap is the only sanctioned way to change the live set inside a test.
 */
export function withPilotLiveNodesForTest(ids, fn) {
  const previous = liveOverride;
  liveOverride = new Set(ids);
  try {
    return fn();
  } finally {
    liveOverride = previous;
  }
}
