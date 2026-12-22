// Semantic cue id -> recipe id table, moved whole out of src/audio/audioSystem.js
// (FND-STRUCT-SPLIT-AUDIO). Same frozen table, same values; audioSystem re-exports
// it so existing imports do not move.
import { FIRST_HOUR_AUDIO_SIGNATURES } from './doctrineAudioSignatures.js';

// FIGHT-07: Mine cap refusal voice (combat refusal, distinct from UI error blip)
export const MINE_CAP_REFUSAL_RECIPE = 'sfx_massline_deny';

export const CAPITAL_PREDET_RECIPE = 'sfx_doctrine_ranged_charge';

// Semantic cue ids (audio:cue / toast / ui:*) -> recipe id.
export const AUDIO_CUE_TO_RECIPE = Object.freeze({
  'mines:capReached': MINE_CAP_REFUSAL_RECIPE,
  'moment.stinger': 'sfx_moment_stinger',
  // Swarm moments (swarmJuice.js SWARM_MOMENT_CUES, swarmChain.js SWARM_CHAIN_WARN_CUE). Each
  // beat has its own id so the reward cues and the one warning never resolve to the same recipe.
  'swarm.slamThud': 'sfx_swarm_slam_thud',
  'swarm.slamStinger': 'sfx_moment_stinger',
  'swarm.tallyTick': 'sfx_ui_confirm',
  'swarm.clearResolve': 'sfx_round_clear',
  'swarm.bossIntro': 'sfx_champion_arrive',
  'swarm.bossDown': 'sfx_boss_down',
  'swarm.chainTier': 'sfx_promotion_chord',
  'swarm.chainShatter': 'sfx_swarm_chain_shatter',
  'swarm.chainWarn': 'sfx_swarm_alert_tick',
  click: 'sfx_ui_click', ui_click: 'sfx_ui_click', uiClick: 'sfx_ui_click',
  hover: 'sfx_ui_hover', ui_hover: 'sfx_ui_hover', uiHover: 'sfx_ui_hover',
  confirm: 'sfx_ui_confirm', ui_confirm: 'sfx_ui_confirm', buy: 'sfx_ui_confirm', sell: 'sfx_ui_confirm',
  deny: 'sfx_ui_error', error: 'sfx_ui_error', alert: 'sfx_ui_alert', warning: 'sfx_ui_alert',
  pickup: 'sfx_loot_collect', cash: 'sfx_ui_confirm',
  lock_acquired: 'sfx_lock_acquired', lock: 'sfx_lock_acquired',
  // UI navigation + feedback cues emitted with the ui_* prefix (hud.js, input.js, stationHub.js).
  // Without these they collapse to the generic sfx_ui_click; each now maps to its own SPEC2/07 recipe.
  ui_open: 'sfx_ui_open', ui_back: 'sfx_ui_back', ui_tab: 'sfx_ui_tab', ui_tick: 'sfx_ui_tab',
  ui_deny: 'sfx_ui_error', ui_alert: 'sfx_ui_alert', ui_dock: 'sfx_dock_clunk',
  // Authored encounter receipts use the same docking and capital-warning voices as
  // their physical counterparts; these cue names are not standalone recipe ids.
  sfx_station_dock: 'sfx_dock_clunk',
  sfx_capital_predetonation: CAPITAL_PREDET_RECIPE,
  // A refused self-serve decant (sealed cells, or tank room a paid pump already owns) is a
  // capacity refusal — it rides the capacity-refusal recipe, never a toast tone. The warn
  // toast keeps the words with audio:false so the two never stack.
  'service.decantRefused': MINE_CAP_REFUSAL_RECIPE,
  // Station hub / mission-log navigation cues (must not collapse to generic click).
  ui_accept: 'sfx_ui_confirm', ui_undock: 'sfx_undock_release',
  ui_charge_start: 'sfx_jump_charge', ui_charge_abort: 'sfx_ui_back',
  // Salvage scan resolve — soft Focus-adjacent ping, distinct from lock_acquired.
  scan_resolve: 'sfx_scan_pulse',
  // Gameplay cues with dedicated recipes (drill.js loot/hazard, countermeasures.js, combat shield break).
  loot_collect: 'sfx_loot_collect', mining_core_fizzle: 'sfx_mining_core_fizzle',
  shield_break: 'sfx.shieldBreak', cm_chaff: 'sfx_cm_chaff', cm_ecm: 'sfx_cm_ecm',
  // WANTED heat escalation/clear — gameplay warning voices, not menu feedback. They ride the ui
  // bus like every established warning: the alarm cuts through squelch as a priority voice
  // ('alert' substring in _isPriorityVoice); the clear sting survives via its critical importance.
  wanted_escalate: 'sfx_wanted_alert', wanted_clear: 'sfx_wanted_clear',
  escape_bell: 'sfx_escape_bell',
  [FIRST_HOUR_AUDIO_SIGNATURES.masslineLatch.semanticId]: FIRST_HOUR_AUDIO_SIGNATURES.masslineLatch.recipeId,
  [FIRST_HOUR_AUDIO_SIGNATURES.masslineStrain.semanticId]: FIRST_HOUR_AUDIO_SIGNATURES.masslineStrain.recipeId,
  [FIRST_HOUR_AUDIO_SIGNATURES.masslineBreak.semanticId]: FIRST_HOUR_AUDIO_SIGNATURES.masslineBreak.recipeId,
  'presentation.tether.whip_impact': 'sfx.tetherSnap',
  // Massline Physics Identity (Wave M2): throw/sling/tumble/bullet-time/cloak semantic cues.
  'massline.throw': 'sfx_massline_throw',
  'massline.solutionLock': 'sfx_massline_solution',
  'massline.sling': 'sfx_massline_sling',
  // Apex crest release (tetherGameplay.rateRelease releasedAtApex): the "you nailed that" whoosh.
  'massline.slingshotApex': 'sfx_massline_apex',
  'massline.tumble': 'sfx_massline_tumble',
  'massline.bulletTimeIn': 'sfx_massline_bt_in',
  'massline.bulletTimeOut': 'sfx_massline_bt_out',
  'massline.cloakOn': 'sfx_massline_cloak_on',
  'massline.cloakOff': 'sfx_massline_cloak_off',
  // FB-073: 'massline.jettisonKick' (jettisonImpulse's physics-adjacent emit) deliberately has NO
  // row — the unguarded cargo:jettisoned handler is the single jettison voice (sfx_cargo_jettison),
  // and a mapped row would stack a second hit.
  'massline.bombDrop': 'sfx_massline_bomb_drop',
  'massline.reel': 'sfx_massline_reel_whine',
  'massline.release': 'sfx_massline_release',
  'massline.bridle': 'sfx_massline_bridle_chord',
  // Gyre Snare (held-verb katamari lash): wake shimmer, snag latch, per-absorb glass tick,
  // strain tension, launch bowl, lash release, beam power-down, ball-death grave shatter.
  gyre_snare_beam: 'sfx_gyre_beam', gyre_snare_snag: 'sfx_gyre_snag',
  gyre_snare_riser: 'sfx_gyre_riser',
  gyre_snare_catch: 'sfx_gyre_catch',
  gyre_snare_absorb: 'sfx_gyre_absorb', gyre_snare_launch: 'sfx_gyre_launch',
  gyre_snare_strain: 'sfx_gyre_strain', gyre_snare_ball_death: 'sfx_gyre_ball_death',
  gyre_snare_drop: 'sfx_gyre_drop', gyre_snare_off: 'sfx_gyre_off',
  gyre_snare_tear: 'sfx_gyre_tear',
  gyre_snare_full: 'sfx_gyre_full',
  gyre_snare_fuse_low: 'sfx_gyre_fuse_low', gyre_snare_windup: 'sfx_gyre_windup',
  // The flight whoosh emits beside the launch stack (not in it) — the tail's
  // shape grades by payload alone, and a layer shares the parent's single rate.
  gyre_snare_whoosh: 'sfx_gyre_ball_whoosh',
  // Rung-10 threat warning (massline.threat / massline.counter_tether.* presentation cues): the
  // low growl authored beside the other massline recipes — a live line under load, not a break.
  'presentation.massline.threat': 'sfx_massline_threat',
  'presentation.tether.reel': 'sfx_massline_reel_whine',
  'presentation.tether.release': 'sfx_massline_release',
  'presentation.tether.bridle': 'sfx_massline_bridle_chord',
  'presentation.travel.cruise_charge': 'sfx.cruiseCharging',
  'presentation.travel.lane_lock': 'sfx_travel_motif',
  'presentation.travel.cancel': 'sfx_travel_cancel',
  'presentation.travel.fail': 'sfx_travel_fail',
  'presentation.travel.gate_approach': 'sfx_travel_gate_approach',
  'presentation.travel.gate_align': 'sfx_travel_gate_align',
  'presentation.travel.commit_window': 'sfx_travel_commit_window',
  'presentation.travel.commit': 'sfx_travel_commit',
  'presentation.travel.transit': 'sfx_travel_transit',
  'presentation.travel.arrival': 'sfx_travel_arrival',
  'presentation.travel.sector_identity': 'sfx_travel_sector_identity',
  'presentation.travel.discovery': 'sfx_scan_pulse',
  'presentation.travel.interdiction': 'sfx_travel_interdiction',
  'presentation.travel.recovery': 'sfx_travel_recovery',
  'presentation.travel.settle': 'sfx_travel_settle',
  'presentation.travel.contested': 'sfx_travel_interdiction',
  'presentation.mining.scan_pulse': 'sfx_mining_scan_pulse',
  'presentation.mining.scan_return': 'sfx_mining_scan_return',
  'presentation.mining.scan_classified': 'sfx_mining_scan_classified',
  'presentation.mining.scan_tracked': 'sfx_mining_scan_tracked',
  'presentation.mining.scan_investigated': 'sfx_mining_scan_investigated',
  // FB-131 — the scanner speaks. Bearing/revealed reuse existing scan voices; the pitch step
  // per counted bearing arrives via the cue's rate. Escape is the family's one new tone (falling).
  'presentation.mining.scan_escaped': 'sfx_mining_scan_escaped',
  'presentation.mining.scan_bearing': 'sfx_mining_scan_tracked',
  'presentation.mining.scan_revealed': 'sfx_mining_scan_classified',
  'presentation.mining.cutter_lock': 'sfx_mining_cutter_lock',
  'presentation.mining.hardness': 'sfx_mining_hardness',
  'presentation.mining.seam_reward': 'sfx_mining_seam_reward',
  'presentation.mining.fracture_warning': 'sfx_mining_fracture_warning',
  'presentation.mining.fracture_break': 'sfx_mining_fracture_break',
  'presentation.mining.core_exposed': 'sfx_mining_core_exposed',
  'presentation.mining.core_charge': 'sfx_mining_core_charge',
  'presentation.mining.core_reward': 'sfx_mining_core_reward',
  'presentation.mining.core_fizzle': 'sfx_mining_core_fizzle',
  'presentation.mining.mass_required': 'sfx_mining_mass_required',
  'presentation.mining.mass_engaged': 'sfx_mining_mass_engaged',
  'presentation.mining.cargo_settle': 'sfx_mining_cargo_settle',
  'presentation.mining.cargo_full': 'sfx_mining_cargo_full',
  'presentation.mining.field_settle': 'sfx_mining_field_settle',
  'presentation.mining.heat_warning': 'sfx_mining_heat_warning',
  'world.foghorn': 'sfx_hauler_foghorn',
  // World-event announcement bells (worldEventsPlant kit.cue): the toll for Helios/Io
  // traffic, the refinery hooter for Ceres, the forge bell for Vesta. Existing recipes —
  // each cue gets its own voice, never the generic click.
  'world.toll': 'sfx_eighth_bell_toll',
  'world.hooter': 'sfx_hauler_foghorn',
  'world.forgeBell': 'sfx_core_bell',
  // The rescue delivery (survivorPod station handoff): the berth takes someone in — its own
  // receiving chime, never the player hull's dock clunk and never a UI confirm blip.
  'rescue.delivery': 'sfx_rescue_delivery_chime',
  'presentation.mining.vent_ready': 'sfx_vent_chime',
  'presentation.mining.yield': 'sfx_mining_yield',
  'presentation.mining.seismic_pulse': 'sfx_mining_seismic_pulse',
  'presentation.mining.drill_contact': 'sfx_mining_drill_contact',
  'presentation.mining.drill_break': 'sfx_mining_drill_break',
  'presentation.mining.drill_yield': 'sfx_mining_drill_yield',
  'presentation.mining.gas_hazard': 'sfx_mining_gas_hazard',
  'presentation.mining.drill_abort': 'sfx_mining_drill_abort',
  'presentation.mining.drill_retry': 'sfx_mining_drill_retry',
  // Docking cradle: the magnetic guide takes hold inside the capture lane (feature 14).
  'presentation.dock.capture': 'sfx_dock_capture',
  'presentation.combat.doctrine_setup': 'sfx_doctrine_tether_spool',
  'presentation.combat.doctrine_telegraph': 'sfx_doctrine_ranged_charge',
  'presentation.combat.doctrine_commit': 'sfx_doctrine_brawler_commit',
  'presentation.combat.doctrine_aftermath': 'sfx_doctrine_withdraw',
  'presentation.combat.doctrine_break': 'sfx_doctrine_break',
  'presentation.combat.doctrine_withdraw': 'sfx_doctrine_withdraw',
  'presentation.combat.interceptor_flyby.setup': 'sfx_doctrine_flyby',
  'presentation.combat.interceptor_flyby.break': 'sfx_doctrine_flyby_break',
  'presentation.combat.interceptor_flyby.withdraw': 'sfx_doctrine_flyby_withdraw',
  'presentation.combat.brawler_commit.setup': 'sfx_doctrine_brawler_commit',
  'presentation.combat.brawler_commit.break': 'sfx_doctrine_brawler_break',
  'presentation.combat.brawler_commit.withdraw': 'sfx_doctrine_brawler_withdraw',
  'presentation.combat.tether_control_raider.setup': 'sfx_doctrine_tether_spool',
  'presentation.combat.tether_control_raider.break': 'sfx_doctrine_tether_break',
  'presentation.combat.tether_control_raider.withdraw': 'sfx_doctrine_tether_withdraw',
  'presentation.combat.ranged_disengager.setup': 'sfx_doctrine_ranged_charge',
  'presentation.combat.ranged_disengager.break': 'sfx_doctrine_ranged_break',
  'presentation.combat.ranged_disengager.withdraw': 'sfx_doctrine_ranged_withdraw',
  // The warden shares the house break/withdraw voices; its own setup phrase is the guard cadence.
  'presentation.combat.escort_screen.setup': 'sfx_doctrine_escort_screen',
  'presentation.combat.escort_screen.break': 'sfx_doctrine_break',
  'presentation.combat.escort_screen.withdraw': 'sfx_doctrine_withdraw',
  'presentation.combat.damage_applied': 'sfx.hullHit',
  // The rated cluster moment gets the authored layered boom — distinct from the per-link
  // sfx_explosion_small the sympathetic cook-offs already play.
  'presentation.fields.cluster_detonate': 'sfx_explosion_large',
  'presentation.combat.near_miss': 'sfx_combat_near_miss',
  'presentation.combat.player_hit': 'sfx.playerDamage',
  // Drift-bomb bay (PQ-205.01). Semantic ids from src/data/bombs.js — dedicated recipes, never
  // the UI click and never one shared boom for eight verbs.
  'bombs.frag.burst': 'sfx_bomb_frag_burst',
  'bombs.concussion.shove': 'sfx_bomb_concussion_shove',
  'bombs.slug.inhale': 'sfx_bomb_slug_inhale',
  'bombs.slug.collapse': 'sfx_bomb_slug_collapse',
  'bombs.goo.burst': 'sfx_bomb_goo_burst',
  'bombs.emp.pulse': 'sfx_bomb_emp_pulse',
  'bombs.thermite.ignite': 'sfx_bomb_thermite_ignite',
  'bombs.scrambler.spin': 'sfx_bomb_scrambler_spin',
  'bombs.anchor.settle': 'sfx_bomb_anchor_settle',
  'combat.status.burning': 'sfx_bomb_thermite_burn',
  'combat.status.goo': 'sfx_bomb_goo_residue',
  [FIRST_HOUR_AUDIO_SIGNATURES.enemyKill.semanticId]: FIRST_HOUR_AUDIO_SIGNATURES.enemyKill.recipeId,
  [FIRST_HOUR_AUDIO_SIGNATURES.shieldBreak.semanticId]: FIRST_HOUR_AUDIO_SIGNATURES.shieldBreak.recipeId,
  'presentation.subsystem.disabled': 'sfx_subsystem_disabled',
  // Iron Maw's bow-plate tear (tacticalAI _prowWindowOpen) emits combat.* directly, not through
  // the presentation lane — the prow takes out both RCS thrusters, so it gets the authored
  // propulsion-wind-down voice. The generic sfx_subsystem_disabled pop stays reserved for the
  // player's own subsystem death via the presentation lane above.
  'combat.subsystem.disabled': 'sfx_subsystem_drive_disabled',
  'presentation.subsystem.drive_disabled': 'sfx_subsystem_drive_disabled',
  'presentation.subsystem.sensor_disabled': 'sfx_subsystem_sensor_disabled',
  'presentation.subsystem.weapon_disabled': 'sfx_subsystem_weapon_disabled',
  // PQ-133.04 R4 — the ricochet continuation's voice. `sfx.armorHit` is the authored recipe whose
  // PQ-158 sample binding IS `impact_armor` (src/data/audioRecipes.js SAMPLE_BINDINGS) — the
  // designed armor impact, no new asset. The hull-hit voice stays plain damage's own.
  'presentation.combat.bounce': 'sfx.armorHit',
  'presentation.scenario.signal': 'sfx_scenario_signal',
  'presentation.comms.kessler': 'sfx_comms_kessler',
  'presentation.comms.denial': 'sfx_comms_denial',
  'presentation.comms.priority': 'sfx_ui_alert',
  'presentation.objective.split': 'sfx_objective_priority_split',
  'presentation.branch.resolved': 'sfx_branch_resolved',
  // Causal grammar family voices (causalVfxGrammar.audioCue). field/reaction are the
  // currently-unvoiced families and actually play; the rest ride the bus for observability
  // behind playbackOwnedByRaw while their raw receipts keep ownership.
  'combat.causal.direct': 'sfx.hullHit',
  'combat.causal.bank': 'sfx.armorHit',
  'combat.causal.chain': 'sfx.hullHit',
  'combat.causal.collision': 'sfx_hull_scrape',
  'combat.causal.terrain': 'sfx_mining_impact',
  'combat.causal.tether': 'sfx.tetherSnap',
  'combat.causal.field': 'sfx_mining_field_settle',
  'combat.causal.reaction': 'sfx_reactor_overload_shudder',
  // The contact layer's authored material/event ids (causalVfxGrammar IMPACT_MATERIAL_GRAMMAR /
  // IMPACT_EVENT_GRAMMAR). One row per authored id, each an EXISTING synthesized recipe: a
  // damaged surface answers with its own matter, while a decisive structural event answers with
  // its own shape. `resolveImpactDamageVoice` picks exactly one of these rows per contact; no
  // material hit stacks a generic impact layer underneath it.
  'combat.impact.hull': 'sfx.hullHit',
  'combat.impact.armor': 'sfx.armorHit',
  'combat.impact.rock': 'sfx_mining_impact',
  'combat.impact.ice': 'sfx_optic_reflect',
  'combat.impact.ceramic': 'sfx_optic_split',
  'combat.impact.composite': 'sfx_salvage_plate',
  'combat.impact.shield': 'sfx.shieldHit',
  'combat.impact.generic': 'sfx_hull_scrape',
  'combat.impact.graze': 'sfx_hull_scrape',
  'combat.impact.pinprick': 'sfx_mining_cutter_lock',
  'combat.impact.cut': 'sfx_mining_drill_contact',
  'combat.impact.slam': 'sfx_swarm_slam_thud',
  'combat.impact.breach': 'sfx_hull_decompress',
  'combat.impact.fracture': 'sfx_mining_fracture_break',
  'combat.impact.detonation': 'sfx.chargeDetonate',
  'combat.impact.breakup': 'sfx_explosion_large',
  // Field deploy voices (INST-24): primary cue table mapping
  'fields:deployed:well': 'sfx_field_deploy_well',
  'fields:deployed:repulsor': 'sfx_field_deploy_repulsor',
  'fields:deployed:cone': 'sfx_field_deploy_cone',
  'fields:deployed:skim': 'sfx_field_deploy_skim',
  'fields:deployed:seed': 'sfx_field_deploy_seed',
  'fields.deployed.well': 'sfx_field_deploy_well',
  'fields.deployed.repulsor': 'sfx_field_deploy_repulsor',
  'fields.deployed.cone': 'sfx_field_deploy_cone',
  'fields.deployed.skim': 'sfx_field_deploy_skim',
  'fields.deployed.seed': 'sfx_field_deploy_seed',
  'field.deploy.well': 'sfx_field_deploy_well',
  'field.deploy.repulsor': 'sfx_field_deploy_repulsor',
  'field.deploy.cone': 'sfx_field_deploy_cone',
  'field.deploy.skim': 'sfx_field_deploy_skim',
  'field.deploy.seed': 'sfx_field_deploy_seed',
  well: 'sfx_field_deploy_well',
  repulsor: 'sfx_field_deploy_repulsor',
  cone: 'sfx_field_deploy_cone',
  skim: 'sfx_field_deploy_skim',
  seed: 'sfx_field_deploy_seed',
  'bombs:cycle': 'sfx_bomb_rack_cycle',
  'bombs:rackChanged': 'sfx_bomb_rack_change',
});
