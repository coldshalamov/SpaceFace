// src/audio/sampleLibrary.js — the PQ-158.00 sample-library runtime.
//
// The designed sample library (authored offline by assets/audio/generate-samples.mjs, WAV files
// under assets/audio/<family>/) becomes the BODY of the sound; the synth recipe stays as the
// live layer that keeps pitch/mass coupling and endless variation. A cue whose binding resolves
// and whose buffer is resident plays as a sample+synth HYBRID: the sample layer carries the
// designed body at `share` of the peak, the synth layer keeps playing at the remainder, and a
// not-yet-resident sample degrades to the full synth voice with no gap and no pop.
//
// Residency is gated like other assets: tier 0 (core) is prefetched once the AudioContext exists
// and is pinned; action/context tiers decode on first use under a byte budget with LRU eviction
// of unpinned buffers. Decode is promise-based `decodeAudioData` (browser decodes off the main
// thread) behind a small concurrency cap; NOTHING here runs per frame — the runtime is entirely
// event/promise driven, so idle frames do zero sample work (stats.workOps is the frame-sleep
// counter: it may only move on cue-triggered work, never on _frame ticks).

import { SAMPLE_BINDINGS, COLLISION_LADDER } from '../data/audioRecipes.js';
import { THEME_ASSETS } from './themeCompose.js';

export const SAMPLE_TIER = Object.freeze({ CORE: 0, ACTION: 1, CONTEXT: 2 });
// A failed fetch+decode retries after this long — one flaky fetch must not blacklist a sample
// for the whole session (acquire ages the failure out and re-enqueues).
const FAILED_RETRY_MS = 30000;

// Mirrors assets/audio/generate-samples.mjs SAMPLES[] (the generator's --check mode and
// test/pq-158-00-sample-library.test.mjs keep the three from drifting).
export const SAMPLE_MANIFEST = Object.freeze(new Map([
  ['wpn_pulse', { file: 'assets/audio/wpn/wpn_pulse.wav', tier: 0, loop: false, seconds: 0.34 }],
  ['wpn_cannon', { file: 'assets/audio/wpn/wpn_cannon.wav', tier: 0, loop: false, seconds: 0.5 }],
  ['wpn_rail', { file: 'assets/audio/wpn/wpn_rail.wav', tier: 1, loop: false, seconds: 0.9 }],
  ['wpn_missile_loop', { file: 'assets/audio/wpn/wpn_missile_loop.wav', tier: 1, loop: true, seconds: 2.4 }],
  ['wpn_beam_loop', { file: 'assets/audio/wpn/wpn_beam_loop.wav', tier: 1, loop: true, seconds: 2.0 }],
  ['near_miss', { file: 'assets/audio/wpn/near_miss.wav', tier: 1, loop: false, seconds: 0.4 }],
  ['doctrine_flyby', { file: 'assets/audio/doctrine/doctrine_flyby.wav', tier: 1, loop: false, seconds: 0.5 }],
  ['doctrine_spool', { file: 'assets/audio/doctrine/doctrine_spool.wav', tier: 1, loop: false, seconds: 0.55 }],
  ['doctrine_charge', { file: 'assets/audio/doctrine/doctrine_charge.wav', tier: 1, loop: false, seconds: 0.65 }],
  ['doctrine_broadside', { file: 'assets/audio/doctrine/doctrine_broadside.wav', tier: 1, loop: false, seconds: 1.5 }],
  ['doctrine_escort', { file: 'assets/audio/doctrine/doctrine_escort.wav', tier: 1, loop: false, seconds: 0.6 }],
  ['doctrine_growl', { file: 'assets/audio/doctrine/doctrine_growl.wav', tier: 1, loop: false, seconds: 0.85 }],
  ['impact_hull', { file: 'assets/audio/impact/impact_hull.wav', tier: 0, loop: false, seconds: 0.55 }],
  ['impact_rock', { file: 'assets/audio/impact/impact_rock.wav', tier: 0, loop: false, seconds: 0.6 }],
  ['impact_armor', { file: 'assets/audio/impact/impact_armor.wav', tier: 1, loop: false, seconds: 0.5 }],
  ['impact_kiss', { file: 'assets/audio/impact/impact_kiss.wav', tier: 1, loop: false, seconds: 0.45 }],
  ['impact_slam', { file: 'assets/audio/impact/impact_slam.wav', tier: 1, loop: false, seconds: 1.1 }],
  ['ladder_hull_light', { file: 'assets/audio/impact/ladder_hull_light.wav', tier: 0, loop: false, seconds: 0.42 }],
  ['ladder_hull_medium', { file: 'assets/audio/impact/ladder_hull_medium.wav', tier: 0, loop: false, seconds: 0.65 }],
  ['ladder_hull_heavy', { file: 'assets/audio/impact/ladder_hull_heavy.wav', tier: 0, loop: false, seconds: 1.05 }],
  ['ladder_rock_light', { file: 'assets/audio/impact/ladder_rock_light.wav', tier: 0, loop: false, seconds: 0.4 }],
  ['ladder_rock_medium', { file: 'assets/audio/impact/ladder_rock_medium.wav', tier: 0, loop: false, seconds: 0.62 }],
  ['ladder_rock_heavy', { file: 'assets/audio/impact/ladder_rock_heavy.wav', tier: 0, loop: false, seconds: 1.0 }],
  ['ladder_station_light', { file: 'assets/audio/impact/ladder_station_light.wav', tier: 0, loop: false, seconds: 0.5 }],
  ['ladder_station_medium', { file: 'assets/audio/impact/ladder_station_medium.wav', tier: 0, loop: false, seconds: 0.8 }],
  ['ladder_station_heavy', { file: 'assets/audio/impact/ladder_station_heavy.wav', tier: 0, loop: false, seconds: 1.4 }],
  ['exp_small', { file: 'assets/audio/explosion/exp_small.wav', tier: 0, loop: false, seconds: 0.9 }],
  ['exp_large', { file: 'assets/audio/explosion/exp_large.wav', tier: 0, loop: false, seconds: 1.7 }],
  ['exp_capital', { file: 'assets/audio/explosion/exp_capital.wav', tier: 1, loop: false, seconds: 2.6 }],
  ['vector_mine', { file: 'assets/audio/explosion/vector_mine.wav', tier: 1, loop: false, seconds: 0.7 }],
  ['shield_break', { file: 'assets/audio/explosion/shield_break.wav', tier: 0, loop: false, seconds: 0.7 }],
  ['shield_blowout', { file: 'assets/audio/explosion/shield_blowout.wav', tier: 1, loop: false, seconds: 0.6 }],
  ['player_death', { file: 'assets/audio/explosion/player_death.wav', tier: 1, loop: false, seconds: 2.4 }],
  ['mine_beam_loop', { file: 'assets/audio/mining/mine_beam_loop.wav', tier: 1, loop: true, seconds: 2.0 }],
  ['mine_impact', { file: 'assets/audio/mining/mine_impact.wav', tier: 1, loop: false, seconds: 0.4 }],
  ['mine_scan', { file: 'assets/audio/mining/mine_scan.wav', tier: 1, loop: false, seconds: 0.6 }],
  ['mine_seam', { file: 'assets/audio/mining/mine_seam.wav', tier: 1, loop: false, seconds: 0.8 }],
  ['mine_fracture', { file: 'assets/audio/mining/mine_fracture.wav', tier: 1, loop: false, seconds: 1.2 }],
  ['mine_core', { file: 'assets/audio/mining/mine_core.wav', tier: 1, loop: false, seconds: 1.1 }],
  ['mine_drill', { file: 'assets/audio/mining/mine_drill.wav', tier: 1, loop: false, seconds: 0.7 }],
  ['mine_vent', { file: 'assets/audio/mining/mine_vent.wav', tier: 1, loop: false, seconds: 1.1 }],
  ['mine_abort', { file: 'assets/audio/mining/mine_abort.wav', tier: 1, loop: false, seconds: 0.55 }],
  ['mine_gas', { file: 'assets/audio/mining/mine_gas.wav', tier: 1, loop: false, seconds: 1.8 }],
  ['mine_gravel', { file: 'assets/audio/mining/mine_gravel.wav', tier: 1, loop: false, seconds: 0.6 }],
  ['ui_click', { file: 'assets/audio/ui/ui_click.wav', tier: 0, loop: false, seconds: 0.14 }],
  // Promoted reference recordings (Kenney tick_002 / select_002, CC0), not generator output.
  ['ui_hover', { file: 'assets/audio/ui/ui_hover.wav', tier: 0, loop: false, seconds: 0.02 }],
  ['ui_tab', { file: 'assets/audio/ui/ui_tab.wav', tier: 0, loop: false, seconds: 0.04 }],
  ['ui_confirm', { file: 'assets/audio/ui/ui_confirm.wav', tier: 0, loop: false, seconds: 0.5 }],
  ['ui_deny', { file: 'assets/audio/ui/ui_deny.wav', tier: 1, loop: false, seconds: 0.45 }],
  ['ui_open', { file: 'assets/audio/ui/ui_open.wav', tier: 1, loop: false, seconds: 0.4 }],
  ['ui_alert', { file: 'assets/audio/ui/ui_alert.wav', tier: 1, loop: false, seconds: 1.0 }],
  ['ui_lock', { file: 'assets/audio/ui/ui_lock.wav', tier: 1, loop: false, seconds: 0.3 }],
  ['ui_mission', { file: 'assets/audio/ui/ui_mission.wav', tier: 1, loop: false, seconds: 0.7 }],
  ['ui_loot', { file: 'assets/audio/ui/ui_loot.wav', tier: 0, loop: false, seconds: 0.35 }],
  ['ui_dock', { file: 'assets/audio/ui/ui_dock.wav', tier: 0, loop: false, seconds: 1.0 }],
  ['ui_undock', { file: 'assets/audio/ui/ui_undock.wav', tier: 1, loop: false, seconds: 0.8 }],
  ['ui_respawn', { file: 'assets/audio/ui/ui_respawn.wav', tier: 1, loop: false, seconds: 1.0 }],
  ['ui_detent', { file: 'assets/audio/ui/ui_detent.wav', tier: 1, loop: false, seconds: 0.16 }],
  // Lock-on twins (fh2-feel-frame-27): authored by generate-samples.mjs (family 'ui').
  ['lock_sweep', { file: 'assets/audio/ui/lock_sweep.wav', tier: 0, loop: false, seconds: 0.11 }],
  ['lock_land', { file: 'assets/audio/ui/lock_land.wav', tier: 0, loop: false, seconds: 0.07 }],
  ['lock_break', { file: 'assets/audio/ui/lock_break.wav', tier: 0, loop: false, seconds: 0.045 }],
  ['engine_thrust_loop', { file: 'assets/audio/engine/engine_thrust_loop.wav', tier: 0, loop: true, seconds: 3.0 }],
  ['boost_whoosh', { file: 'assets/audio/engine/boost_whoosh.wav', tier: 1, loop: false, seconds: 0.7 }],
  ['dash_punch', { file: 'assets/audio/engine/dash_punch.wav', tier: 1, loop: false, seconds: 0.4 }],
  ['jump_charge', { file: 'assets/audio/engine/jump_charge.wav', tier: 1, loop: false, seconds: 1.7 }],
  ['jump_arrive', { file: 'assets/audio/engine/jump_arrive.wav', tier: 1, loop: false, seconds: 1.0 }],
  ['travel_lock', { file: 'assets/audio/engine/travel_lock.wav', tier: 1, loop: false, seconds: 0.5 }],
  ['travel_gate', { file: 'assets/audio/engine/travel_gate.wav', tier: 1, loop: false, seconds: 1.5 }],
  ['travel_commit', { file: 'assets/audio/engine/travel_commit.wav', tier: 1, loop: false, seconds: 1.0 }],
  ['travel_arrival', { file: 'assets/audio/engine/travel_arrival.wav', tier: 1, loop: false, seconds: 1.2 }],
  ['travel_fail', { file: 'assets/audio/engine/travel_fail.wav', tier: 1, loop: false, seconds: 0.9 }],
  ['travel_interdict', { file: 'assets/audio/engine/travel_interdict.wav', tier: 1, loop: false, seconds: 0.8 }],
  ['squelch_story', { file: 'assets/audio/comms/squelch_story.wav', tier: 1, loop: false, seconds: 0.9 }],
  ['squelch_ambient', { file: 'assets/audio/comms/squelch_ambient.wav', tier: 1, loop: false, seconds: 0.15 }],
  ['squelch_danger', { file: 'assets/audio/comms/squelch_danger.wav', tier: 1, loop: false, seconds: 0.9 }],
  ['massline_throw', { file: 'assets/audio/massline/massline_throw.wav', tier: 1, loop: false, seconds: 0.5 }],
  ['massline_sling', { file: 'assets/audio/massline/massline_sling.wav', tier: 1, loop: false, seconds: 0.9 }],
  ['massline_tumble', { file: 'assets/audio/massline/massline_tumble.wav', tier: 1, loop: false, seconds: 0.9 }],
  ['massline_bt', { file: 'assets/audio/massline/massline_bt.wav', tier: 1, loop: false, seconds: 0.6 }],
  ['massline_cloak', { file: 'assets/audio/massline/massline_cloak.wav', tier: 1, loop: false, seconds: 0.9 }],
  ['tether_latch', { file: 'assets/audio/massline/tether_latch.wav', tier: 1, loop: false, seconds: 0.3 }],
  ['tether_snap', { file: 'assets/audio/massline/tether_snap.wav', tier: 1, loop: false, seconds: 0.5 }],
  ['tether_strain', { file: 'assets/audio/massline/tether_strain.wav', tier: 1, loop: false, seconds: 0.6 }],
  ['massline_reel', { file: 'assets/audio/massline/massline_reel.wav', tier: 1, loop: false, seconds: 0.55 }],
  ['massline_release', { file: 'assets/audio/massline/massline_release.wav', tier: 1, loop: false, seconds: 0.35 }],
  ['massline_bridle', { file: 'assets/audio/massline/massline_bridle.wav', tier: 1, loop: false, seconds: 0.55 }],
  // Promoted reference recording (Kenney tick_001, CC0), not generator output.
  ['massline_deny', { file: 'assets/audio/massline/massline_deny.wav', tier: 1, loop: false, seconds: 0.045 }],
  ['bark_scn', { file: 'assets/audio/voice/bark_scn.wav', tier: 2, loop: false, seconds: 1.05 }],
  ['bark_mts', { file: 'assets/audio/voice/bark_mts.wav', tier: 2, loop: false, seconds: 1.05 }],
  ['bark_dmc', { file: 'assets/audio/voice/bark_dmc.wav', tier: 2, loop: false, seconds: 1.05 }],
  ['bark_reach', { file: 'assets/audio/voice/bark_reach.wav', tier: 2, loop: false, seconds: 1.05 }],
  ['bark_quiet', { file: 'assets/audio/voice/bark_quiet.wav', tier: 2, loop: false, seconds: 1.05 }],
  ['bark_choir', { file: 'assets/audio/voice/bark_choir.wav', tier: 2, loop: false, seconds: 1.05 }],
  ['bark_free', { file: 'assets/audio/voice/bark_free.wav', tier: 2, loop: false, seconds: 1.05 }],
  ['bark_vael', { file: 'assets/audio/voice/bark_vael.wav', tier: 2, loop: false, seconds: 1.05 }],
  ['bark_archive', { file: 'assets/audio/voice/bark_archive.wav', tier: 2, loop: false, seconds: 1.05 }],
  ['bark_fulfillment', { file: 'assets/audio/voice/bark_fulfillment.wav', tier: 2, loop: false, seconds: 1.05 }],
  ['bark_pitborn', { file: 'assets/audio/voice/bark_pitborn.wav', tier: 2, loop: false, seconds: 1.05 }],
  ['bark_understory', { file: 'assets/audio/voice/bark_understory.wav', tier: 2, loop: false, seconds: 1.05 }],
  ['bark_verge', { file: 'assets/audio/voice/bark_verge.wav', tier: 2, loop: false, seconds: 1.05 }],
  ['bark_helix', { file: 'assets/audio/voice/bark_helix.wav', tier: 2, loop: false, seconds: 1.05 }],
  ['bark_mechanic', { file: 'assets/audio/voice/bark_mechanic.wav', tier: 2, loop: false, seconds: 1.05 }],
  ['bark_instructor', { file: 'assets/audio/voice/bark_instructor.wav', tier: 2, loop: false, seconds: 1.05 }],
  ['kill_confirm_chime', { file: 'assets/audio/combat/kill_confirm_chime.wav', tier: 1, loop: false, seconds: 0.5 }],
  ['subsystem_pop', { file: 'assets/audio/combat/subsystem_pop.wav', tier: 1, loop: false, seconds: 0.5 }],
  ['cm_chaff', { file: 'assets/audio/combat/cm_chaff.wav', tier: 1, loop: false, seconds: 0.5 }],
  ['cm_ecm', { file: 'assets/audio/combat/cm_ecm.wav', tier: 1, loop: false, seconds: 0.9 }],
  ['rcs_disrupt', { file: 'assets/audio/combat/rcs_disrupt.wav', tier: 1, loop: false, seconds: 0.5 }],
  ['escalation_sub', { file: 'assets/audio/combat/escalation_sub.wav', tier: 1, loop: false, seconds: 0.7 }],
  // Hero sound recipes (fh2-feel-verbs-hero-sound-recipes): authored by generate-samples.mjs.
  ['sfx_hero_wallop', { file: 'assets/audio/impact/sfx_hero_wallop.wav', tier: 0, loop: false, seconds: 0.1 }],
  ['sfx_throw_impact_light', { file: 'assets/audio/impact/sfx_throw_impact_light.wav', tier: 0, loop: false, seconds: 0.36 }],
  ['sfx_throw_impact_medium', { file: 'assets/audio/impact/sfx_throw_impact_medium.wav', tier: 0, loop: false, seconds: 0.56 }],
  ['sfx_throw_impact_heavy', { file: 'assets/audio/impact/sfx_throw_impact_heavy.wav', tier: 0, loop: false, seconds: 0.88 }],
  ['sfx_rope_release_snap', { file: 'assets/audio/massline/sfx_rope_release_snap.wav', tier: 0, loop: false, seconds: 0.16 }],
  ['sfx_rope_throw_whoosh', { file: 'assets/audio/massline/sfx_rope_throw_whoosh.wav', tier: 0, loop: false, seconds: 0.22 }],
  ['sfx_tumble_whoosh', { file: 'assets/audio/massline/sfx_tumble_whoosh.wav', tier: 1, loop: false, seconds: 0.35 }],
  ['sfx_champion_arrive', { file: 'assets/audio/combat/sfx_champion_arrive.wav', tier: 1, loop: false, seconds: 0.6 }],
  ['sfx_boss_down', { file: 'assets/audio/combat/sfx_boss_down.wav', tier: 1, loop: false, seconds: 0.9 }],
  ['sfx_round_clear', { file: 'assets/audio/combat/sfx_round_clear.wav', tier: 1, loop: false, seconds: 0.5 }],
  ['sfx_death_sting', { file: 'assets/audio/combat/sfx_death_sting.wav', tier: 1, loop: false, seconds: 0.9 }],
  // Environment machine voices (fh2-feel-environment-environment-verb-sounds): authored by
  // generate-samples.mjs (family 'feel'). The siren sample is one two-tone cycle; its recipe
  // repeats the cycle to the crane's 4 s warning.
  ['furnace_swallow', { file: 'assets/audio/feel/furnace_swallow.wav', tier: 1, loop: false, seconds: 0.6 }],
  ['press_slam', { file: 'assets/audio/feel/press_slam.wav', tier: 1, loop: false, seconds: 0.1 }],
  ['crusher_bite', { file: 'assets/audio/feel/crusher_bite.wav', tier: 1, loop: false, seconds: 0.55 }],
  ['billet_land', { file: 'assets/audio/feel/billet_land.wav', tier: 1, loop: false, seconds: 0.6 }],
  ['crane_siren', { file: 'assets/audio/feel/crane_siren.wav', tier: 1, loop: false, seconds: 0.6 }],
  ['coil_strike', { file: 'assets/audio/feel/coil_strike.wav', tier: 1, loop: false, seconds: 0.3 }],
  ['wanted_alert', { file: 'assets/audio/ui/wanted_alert.wav', tier: 1, loop: false, seconds: 1.3 }],
  ['wanted_clear', { file: 'assets/audio/ui/wanted_clear.wav', tier: 1, loop: false, seconds: 0.8 }],
  ['station_hum_loop', { file: 'assets/audio/station/station_hum_loop.wav', tier: 2, loop: true, seconds: 4.0 }],
  ['station_tick', { file: 'assets/audio/station/station_tick.wav', tier: 2, loop: false, seconds: 0.3 }],
  ['traffic_blip', { file: 'assets/audio/station/traffic_blip.wav', tier: 2, loop: false, seconds: 0.5 }],
  ['rock_groan', { file: 'assets/audio/world/rock_groan.wav', tier: 2, loop: false, seconds: 2.8 }],
  ['rock_calve', { file: 'assets/audio/world/rock_calve.wav', tier: 2, loop: false, seconds: 1.2 }],
  ['ambient_swell', { file: 'assets/audio/world/ambient_swell.wav', tier: 2, loop: false, seconds: 2.2 }],
  ['fringe_tick', { file: 'assets/audio/world/fringe_tick.wav', tier: 2, loop: false, seconds: 0.2 }],
  // Sector arrival identities (WF-13): one designed body per live sector, rooted on that sector's
  // own bed tone. Authored by assets/audio/generate-samples.mjs (family 'arrival').
  ['arrival_helios_prime', { file: 'assets/audio/arrival/arrival_helios_prime.wav', tier: 1, loop: false, seconds: 0.9 }],
  ['arrival_tethys_junction', { file: 'assets/audio/arrival/arrival_tethys_junction.wav', tier: 1, loop: false, seconds: 0.85 }],
  ['arrival_ceres_belt', { file: 'assets/audio/arrival/arrival_ceres_belt.wav', tier: 1, loop: false, seconds: 0.8 }],
  ['arrival_vesta_forge', { file: 'assets/audio/arrival/arrival_vesta_forge.wav', tier: 1, loop: false, seconds: 0.9 }],
  ['arrival_charon_expanse', { file: 'assets/audio/arrival/arrival_charon_expanse.wav', tier: 1, loop: false, seconds: 1.0 }],
  ['arrival_pallas_drift', { file: 'assets/audio/arrival/arrival_pallas_drift.wav', tier: 1, loop: false, seconds: 0.7 }],
  ['arrival_io_reach', { file: 'assets/audio/arrival/arrival_io_reach.wav', tier: 1, loop: false, seconds: 0.7 }],
  ['arrival_sker_haven', { file: 'assets/audio/arrival/arrival_sker_haven.wav', tier: 1, loop: false, seconds: 0.7 }],
  ['arrival_veil_nebula', { file: 'assets/audio/arrival/arrival_veil_nebula.wav', tier: 1, loop: false, seconds: 1.4 }],
  ['arrival_ashfall_reach', { file: 'assets/audio/arrival/arrival_ashfall_reach.wav', tier: 1, loop: false, seconds: 1.5 }],
  // Frontier sectors — same generator family, each rooted on the sector's own hashed bed root
  // (mirrored between resolveSectorBed, the generator and the audioRecipes builder; the focused
  // test asserts the three agree).
  ['arrival_nyx_march', { file: 'assets/audio/arrival/arrival_nyx_march.wav', tier: 1, loop: false, seconds: 0.7 }],
  ['arrival_hyperion_cut', { file: 'assets/audio/arrival/arrival_hyperion_cut.wav', tier: 1, loop: false, seconds: 0.8 }],
  ['arrival_kepler_scar', { file: 'assets/audio/arrival/arrival_kepler_scar.wav', tier: 1, loop: false, seconds: 0.7 }],
  ['arrival_orcus_shadow', { file: 'assets/audio/arrival/arrival_orcus_shadow.wav', tier: 1, loop: false, seconds: 1.4 }],
  ['arrival_rhea_cinder', { file: 'assets/audio/arrival/arrival_rhea_cinder.wav', tier: 1, loop: false, seconds: 0.8 }],
  ['arrival_haumea_rift', { file: 'assets/audio/arrival/arrival_haumea_rift.wav', tier: 1, loop: false, seconds: 0.7 }],
  ['arrival_eris_margin', { file: 'assets/audio/arrival/arrival_eris_margin.wav', tier: 1, loop: false, seconds: 0.7 }],
  ['arrival_phoebe_echo', { file: 'assets/audio/arrival/arrival_phoebe_echo.wav', tier: 1, loop: false, seconds: 1.4 }],
  ['arrival_nereid_shoal', { file: 'assets/audio/arrival/arrival_nereid_shoal.wav', tier: 1, loop: false, seconds: 0.7 }],
  ['arrival_proteus_well', { file: 'assets/audio/arrival/arrival_proteus_well.wav', tier: 1, loop: false, seconds: 0.7 }],
  ['arrival_triton_wake', { file: 'assets/audio/arrival/arrival_triton_wake.wav', tier: 1, loop: false, seconds: 1.4 }],
  ['arrival_eunomia_gulf', { file: 'assets/audio/arrival/arrival_eunomia_gulf.wav', tier: 1, loop: false, seconds: 0.7 }],
  ['arrival_sedna_dark', { file: 'assets/audio/arrival/arrival_sedna_dark.wav', tier: 1, loop: false, seconds: 1.4 }],
  ['arrival_dione_lane', { file: 'assets/audio/arrival/arrival_dione_lane.wav', tier: 1, loop: false, seconds: 0.85 }],
  ['arrival_the_bolus', { file: 'assets/audio/arrival/arrival_the_bolus.wav', tier: 1, loop: false, seconds: 1.4 }],
  ['ore_tick', { file: 'assets/audio/mining/ore_tick.wav', tier: 1, loop: false, seconds: 0.25 }],
  ['hopper_thock', { file: 'assets/audio/mining/hopper_thock.wav', tier: 1, loop: false, seconds: 0.3 }],
  ...THEME_ASSETS.map((asset) => [asset.id, {
    file: `assets/audio/${asset.family}/${asset.id}.wav`,
    tier: asset.tier,
    loop: !!asset.loop,
    seconds: asset.seconds,
  }]),
]));

// AUDIO-AUDIT-1 — per-asset loudness trim, measured, never by editing the files.
//
// `scripts/audio/loudness-audit.mjs` decodes every asset the runtime fetches and measures
// BS.1770 K-weighted loudness (whole-sound for one-shots shorter than the 400 ms gate, gated
// integrated for music-length files) plus 4x-oversampled true peak. Assets more than 4 LU from
// their family target get a trim here; assets inside the window keep the unity default and do
// not appear. Trims are clamped to -12..+6 dB so a very quiet body is lifted without turning a
// near-full-scale transient into a limiter event. `resolveSampleBinding`, the collision ladder
// and the bark register path all multiply this trim into the binding gain, so the synth layer,
// the bus faders and the authored WAVs are untouched.
export const SAMPLE_LOUDNESS_GAIN = Object.freeze({
  // combat — target -15 LUFS
  wpn_beam_loop: 0.596,
  doctrine_spool: 1.995,
  doctrine_broadside: 0.501,
  doctrine_escort: 1.799,
  impact_armor: 1.778,
  impact_kiss: 1.995,
  ladder_rock_light: 1.995,
  exp_large: 0.543,
  exp_capital: 0.543,
  vector_mine: 1.995,
  shield_break: 1.995,
  player_death: 0.507,
  mine_impact: 1.995,
  mine_seam: 1.905,
  mine_vent: 1.718,
  mine_gas: 1.995,
  mine_gravel: 1.995,
  boost_whoosh: 1.679,
  dash_punch: 1.995,
  travel_commit: 1.884,
  massline_throw: 1.698,
  tether_latch: 1.995,
  tether_snap: 1.622,
  massline_deny: 1.862,
  ore_tick: 1.995,
  hopper_thock: 1.995,
  // ui — target -20 LUFS
  lock_sweep: 0.363,
  lock_break: 0.462,
  ui_hover: 0.49,
  ui_tab: 0.596,
  ui_deny: 0.596,
  ui_alert: 0.351,
  ui_lock: 0.617,
  ui_mission: 0.575,
  ui_detent: 0.624,
  wanted_alert: 0.398,
  // voice — target -16 LUFS
  bark_scn: 0.331,
  bark_mts: 0.313,
  bark_dmc: 0.355,
  bark_reach: 0.32,
  bark_quiet: 0.309,
  bark_choir: 0.309,
  bark_free: 0.32,
  bark_vael: 0.355,
  bark_archive: 0.327,
  bark_fulfillment: 0.305,
  bark_pitborn: 0.343,
  bark_understory: 0.355,
  bark_verge: 0.302,
  bark_helix: 0.302,
  bark_mechanic: 0.343,
  bark_instructor: 0.313,
  // world — target -16 LUFS
  station_hum_loop: 0.589,
  rock_groan: 0.513,
  arrival_charon_expanse: 1.928,
  arrival_phoebe_echo: 0.617,
  arrival_the_bolus: 0.589,
  // music — target -18 LUFS
  theme_travel: 0.403,
  theme_combat: 0.269,
  theme_station: 0.38,
  theme_wanted: 0.335,
  theme_boss: 0.367,
  bed_helios: 0.339,
  bed_ceres: 0.417,
  bed_tethys: 0.251,
  bed_vesta: 0.437,
  bed_pallas: 0.363,
  bed_io: 0.359,
  bed_charon: 0.422,
  bed_sker: 0.359,
  bed_veil: 0.359,
  bed_ashfall: 0.437,
});

// Default decoded-audio residency: generous enough that the whole library (86 files,
// ~5 MiB encoded / ~10 MiB decoded at runtime sample rates) stays resident in a normal session —
// the gate exists for bounded memory, not for austerity. Unit tests force it lower to prove eviction.
export const DEFAULT_SAMPLE_BYTE_BUDGET = 24 * 1024 * 1024;
export const SAMPLE_DECODE_CONCURRENCY = 3;

/** Resolve a recipe id to its sample binding, or null. Pure. */
export function resolveSampleBinding(recipeId) {
  const binding = SAMPLE_BINDINGS[recipeId];
  if (!binding) return null;
  const sampleId = typeof binding === 'string' ? binding : binding.id;
  const entry = SAMPLE_MANIFEST.get(sampleId);
  if (!entry) return null;
  const opts = typeof binding === 'string' ? {} : binding;
  return {
    sampleId,
    file: entry.file,
    tier: entry.tier,
    loop: !!entry.loop,
    share: opts.share == null ? 0.62 : opts.share,
    gain: (opts.gain == null ? 1 : opts.gain) * (SAMPLE_LOUDNESS_GAIN[sampleId] || 1),
    rate: opts.rate == null ? 1 : opts.rate,
  };
}

/** Pure measure: how many live RECIPES resolve to a sample-backed cue. */
export function countSampleBackedRecipes(recipes) {
  let count = 0;
  for (const recipe of recipes) {
    if (resolveSampleBinding(recipe.id)) count++;
  }
  return count;
}

/**
 * PQ-158.01 impact ladder: resolve a ladder cell id (`ladder_<material>_<weight>`) to the binding
 * shape resolveSampleBinding returns, so a collision cue keeps its recipe (and the PQ-139.01
 * pitch/gain law) while a DESIGNED material sample carries the body. Same contract as
 * resolveSampleBinding: null when the cell or its sample is unknown, which degrades the cue to
 * the recipe's own default hybrid binding with no gap and no pop. Pure.
 */
export function resolveLadderBinding(ladderId) {
  const entry = ladderId ? COLLISION_LADDER[ladderId] : null;
  if (!entry) return null;
  const manifestEntry = SAMPLE_MANIFEST.get(entry.id);
  if (!manifestEntry) return null;
  return {
    sampleId: entry.id,
    file: manifestEntry.file,
    tier: manifestEntry.tier,
    loop: !!manifestEntry.loop,
    share: entry.share == null ? 0.62 : entry.share,
    gain: (entry.gain == null ? 1 : entry.gain) * (SAMPLE_LOUDNESS_GAIN[entry.id] || 1),
    rate: entry.rate == null ? 1 : entry.rate,
  };
}

/**
 * Residency-gated sample store. All I/O is promise-driven; there is no per-frame polling.
 * `acquire(id)` returns the resident AudioBuffer or null (and schedules the fetch+decode that
 * will make the NEXT cue hybrid). `prefetchTier(0)` warms the core tier after the context exists.
 */
export function createSampleRuntime(options = {}) {
  const fetchImpl = options.fetchImpl
    || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
  const byteBudget = options.byteBudget == null ? DEFAULT_SAMPLE_BYTE_BUDGET : options.byteBudget;
  const maxInFlight = options.maxInFlight == null ? SAMPLE_DECODE_CONCURRENCY : options.maxInFlight;
  const ctxRef = { ctx: options.ctx || null };

  const resident = new Map(); // id -> AudioBuffer (insertion order = LRU order)
  const pending = new Map();  // id -> Promise
  const pinned = new Set();   // tier-0 ids: never evicted
  const failed = new Map();   // id -> { cause, timestamp }
  let residentBytes = 0;
  let inFlight = 0;
  let disposed = false;
  const queue = [];
  const queued = new Set();   // queue membership — prefetchTier/acquire must not double-enqueue

  function enqueue(id) {
    if (resident.has(id) || pending.has(id) || queued.has(id) || failed.has(id)) return;
    queued.add(id);
    queue.push(id);
  }
  const stats = {
    requests: 0, hits: 0, misses: 0, fetches: 0, decodes: 0,
    decodeFailures: 0, evictions: 0, workOps: 0,
    lastFailedId: null,
    lastFailureCause: null,
    get failedCount() { return failed.size; },
    get residentCount() { return resident.size; },
    get residentBytes() { return residentBytes; },
  };

  function bufferBytes(buffer) {
    if (!buffer) return 0;
    const channels = buffer.numberOfChannels || 1;
    return Math.max(1, Math.round(buffer.length * channels * 4));
  }

  function evictLRU() {
    while (residentBytes > byteBudget) {
      let evicted = false;
      for (const id of resident.keys()) {
        if (pinned.has(id)) continue;
        const buf = resident.get(id);
        resident.delete(id);
        residentBytes -= bufferBytes(buf);
        stats.evictions++;
        stats.workOps++;
        evicted = true;
        break; // restart scan from oldest after each eviction
      }
      if (!evicted) break; // everything resident is pinned
    }
  }

  function pump() {
    if (disposed) return;
    while (inFlight < maxInFlight && queue.length) {
      const id = queue.shift();
      queued.delete(id);
      if (resident.has(id) || pending.has(id)) continue;
      const entry = SAMPLE_MANIFEST.get(id);
      if (!entry || !fetchImpl || !ctxRef.ctx) continue;
      const run = (async () => {
        stats.fetches++;
        stats.workOps++;
        const response = await fetchImpl(entry.file);
        if (!response || !response.ok) throw new Error(`sample fetch failed: ${entry.file}`);
        const arrayBuffer = await response.arrayBuffer();
        stats.decodes++;
        stats.workOps++;
        // decodeAudioData decodes off the main thread in Chromium/Electron.
        const buffer = await ctxRef.ctx.decodeAudioData(arrayBuffer);
        return buffer;
      })();
      pending.set(id, run);
      inFlight++;
      run.then((buffer) => {
        if (disposed) return;
        resident.delete(id);
        resident.set(id, buffer);
        residentBytes += bufferBytes(buffer);
        pinned.add(id); // re-pin if tier 0 (also refreshes LRU position)
        if (SAMPLE_MANIFEST.get(id)?.tier !== SAMPLE_TIER.CORE) pinned.delete(id);
        evictLRU();
      }).catch((err) => {
        if (!disposed) {
          stats.decodeFailures++;
          const cause = err && err.message ? err.message : String(err);
          stats.lastFailedId = id;
          stats.lastFailureCause = cause;
          failed.set(id, { cause, time: Date.now() });
        }
      }).finally(() => {
        pending.delete(id);
        inFlight--;
        pump();
      });
    }
  }

  return {
    stats,
    setContext(ctx) { ctxRef.ctx = ctx; },
    prefetchTier(tier) {
      if (disposed || !ctxRef.ctx) return;
      for (const [id, entry] of SAMPLE_MANIFEST) {
        if (entry.tier === tier) enqueue(id);
      }
      pump();
    },
    /** Resident buffer or null; a miss schedules the async fetch+decode for next time. */
    acquire(id) {
      if (disposed) return null;
      stats.requests++;
      const buf = resident.get(id);
      if (buf) {
        // LRU touch
        resident.delete(id);
        resident.set(id, buf);
        stats.hits++;
        return buf;
      }
      stats.misses++;
      if (SAMPLE_MANIFEST.has(id)) {
        // One flaky fetch must not blacklist a sample for the whole session: age the failure
        // out after a cooldown so the next acquire retries the real fetch.
        const failure = failed.get(id);
        if (failure && Date.now() - failure.time > FAILED_RETRY_MS) failed.delete(id);
        if (!failed.has(id)) {
          enqueue(id);
          pump();
        }
      }
      return null;
    },
    getFailure(id) { return failed.get(id) || null; },
    hasFailed(id) { return failed.has(id); },
    dispose() {
      if (disposed) return;
      disposed = true;
      queue.length = 0;
      queued.clear();
      pending.clear();
      resident.clear();
      pinned.clear();
      failed.clear();
      residentBytes = 0;
    },
  };
}

/**
 * Attach the sample body of a hybrid voice. The sample plays through its own gain into the
 * voice's master gain (so panner/bus routing, release, and GC are identical to the synth layers),
 * and registers itself as a synthetic sub-voice so releaseVoice() ramps looping samples out with
 * the rest of the voice. One-shots stop themselves at buffer end; the voice stopAt is extended so
 * _gcVoices disposes the whole group after the tail.
 */
export function attachSampleLayer(ctx, buffer, binding, voice, t0, opts = {}) {
  if (!ctx || !buffer || !binding || !voice || !voice.gain) return null;
  if (typeof ctx.createBufferSource !== 'function' || typeof ctx.createGain !== 'function') return null;
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const rate = Math.max(0.25, (opts.rate || 1) * (binding.rate || 1));
  src.playbackRate.value = rate;
  if (opts.detune && src.detune) {
    try { src.detune.value = opts.detune; } catch (_) { /* no detune support */ }
  }
  const isLoop = !!(opts.loop && binding.loop);
  if (isLoop) src.loop = true;

  const gain = ctx.createGain();
  gain.gain.value = Math.max(0.0001, (opts.peak == null ? 1 : opts.peak) * binding.gain);
  src.connect(gain);
  gain.connect(voice.gain);

  try { src.start(t0); } catch (_) { try { gain.disconnect(); } catch (__) {} return null; }

  const end = isLoop ? Infinity : t0 + buffer.duration / rate + 0.02;
  const subVoice = {
    gain,
    tail: { stopAt: end, releaseDur: 0.12 },
    sources: [src],
    extra: [],
    nodes: [src, gain],
    sampleLayer: true,
  };
  voice.subVoices.push(subVoice);
  if (voice.nodes) voice.nodes.push(src, gain);
  if (!isLoop) {
    try { src.stop(end); } catch (_) {}
    if (voice.stopAt !== Infinity && end > voice.stopAt) voice.stopAt = end;
  }
  return subVoice;
}
