// The printed poster on each Pilot card (assets/ui/generated/card-posters, 480 px squares).
// Two or three ranks of one idea share a print; a branch with no print of its own per card has one for
// the branch.
import { runtimeAssetUrl } from '../core/runtimeAssetUrl.js';

const ROOT = 'assets/ui/generated/card-posters/';

export const PRINTS = new Set([
  'tumbler', 'gunner_plus_shot', 'gunner_bounce', 'gunner_pierce', 'gunner_flame', 'gunner_rapid_fire', 'gunner_steady_hands',
  'gunner_hollow_point', 'gunner_drum', 'gunner_spin_up', 'gunner_execution', 'chain_reactor',
  'bruiser_knockback', 'bruiser_stagger', 'bruiser_cue_sight', 'bruiser_billiards', 'bruiser_pass_it_on', 'bruiser_wall_splat',
  'bruiser_newtons_cradle', 'bruiser_heavy_slugs', 'evolution_wrecking_ball', 'evolution_pile_driver', 'evolution_freight_train', 'evolution_orbital_saw',
  'rigger_long_reel_rank', 'rigger_quick_latch', 'rigger_hummingbird', 'rigger_crane', 'rigger_cheese_wire', 'conjurer_pull_rank', 'conjurer_shove_rank', 'conjurer_strong_mind', 'conjurer_wide_mind_rank',
  'conjurer_cold_grip', 'conjurer_quick_cast', 'conjurer_wide_bore', 'conjurer_implode', 'conjurer_heavy_shove', 'conjurer_vortex',
  'conjurer_shove_wave', 'conjurer_echo', 'conjurer_combo', 'conjurer_plow_scoop', 'conjurer_plow_sluice', 'conjurer_avalanche',
  'juggernaut_plating', 'juggernaut_shield', 'juggernaut_ram_plate', 'juggernaut_ballast', 'juggernaut_thick_skin', 'juggernaut_snowplough',
  'juggernaut_run_up', 'juggernaut_shoulder_check', 'juggernaut_last_stand', 'juggernaut_dozer_blade', 'juggernaut_juggernaut', 'evolution_meteor_shower',
  'ghost_cloak', 'ghost_cold_drift', 'ghost_ambush', 'ghost_deep_shroud', 'ghost_vanish', 'ghost_phantom',
  'legendary_domino', 'legendary_graviton_heart', 'legendary_volatile_hulls', 'legendary_bumper_walls', 'legendary_second_sun', 'legendary_chain_feeder',
  'legendary_echo', 'evolution_black_hole',
  'gunner_gold_thread', 'gunner_ricochet',
  'conjurer_telekinesis',
  'trader_long_memory', 'trader_market_sense', 'trader_soft_hands', 'trader_quick_turn',
  'trader_broker_margin', 'trader_bulk_ledger', 'trader_golden_route',
  'prospector_deep_bite', 'prospector_ore_magnet', 'prospector_quick_rover', 'prospector_clean_cut',
  'prospector_deep_assay', 'prospector_seam_sense', 'prospector_motherlode',
  'builder_foundations', 'builder_tight_packing', 'builder_yard_hand', 'builder_field_kit',
  'builder_hardened_pads', 'builder_drone_wing', 'builder_foreman',
]);

const SAME_PRINT = Object.freeze({
  trader_best_buyer: 'ph_trade', prospector_steady_beam: 'ph_mine', builder_tight_seams: 'ph_build',
  rigger_long_reel: 'rigger_long_reel_rank', conjurer_wide_mind: 'conjurer_wide_mind_rank',
});

export const BRANCH_PRINT = Object.freeze({
  gunner: 'gunner_rapid_fire', bruiser: 'bruiser_knockback', rigger: 'rigger_quick_latch', conjurer: 'conjurer_strong_mind',
  juggernaut: 'juggernaut_plating', ghost: 'ghost_cloak', trader: 'ph_trade', prospector: 'ph_mine', builder: 'ph_build',
});

/** The print a card face hangs, by name. */
export function pilotCardPosterId(face) {
  if (!face) return null;
  if (PRINTS.has(face.id)) return face.id;
  return SAME_PRINT[face.id] || BRANCH_PRINT[face.branches?.[0]?.id] || null;
}

export function pilotCardPosterUrl(face) {
  const id = pilotCardPosterId(face);
  return id && runtimeAssetUrl(`${ROOT}${id}.webp`, import.meta.url);
}

// The ink each branch is printed in, measured off the posters: the card's banner is the same flood of colour.
const INK = Object.freeze({
  tumbler: '#fa9810', gunner: '#fa9810', chain: '#fa9810', bruiser: '#f94c2e', rigger: '#1dcee9', conjurer: '#ad6ff8',
  juggernaut: '#7cd440', ghost: '#80a4da', legendary: '#fd6f03', ph: '#fd7202', evolution: '#f94c2e',
  trader: '#fd7202', prospector: '#fd7202', builder: '#fd7202',
  evolution_black_hole: '#fd7302', evolution_meteor_shower: '#7cd440',
});

export function pilotCardInk(face) {
  const id = pilotCardPosterId(face);
  return id && (INK[id] || INK[id.split('_')[0]]) || null;
}
