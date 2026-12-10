// The archetype name table: the one integer <-> cooked-key naming shared by the simulation
// worker (which writes each body's archetype id into render-table column ARCHETYPE at publish)
// and the renderer (which reads it back to the cooked record it must draw). Pure data and pure
// functions: no Three.js, no DOM, no imports, so both realms load this module as-is.
//
// Index space: 0 is the unnamed sentinel (a body this table cannot name yet; the renderer keeps
// its existing draw path for it). Indices 1..N are the sorted union of every record key in the
// cooked tables the release cook emits (assets/cooked/archetypes.*.json, named by
// assets/cooked/archetypes.index.json; see scripts/build-archetype-table.mjs). Sorted order is
// the whole contract: it is stable across levels and rebuilds, and test/render-table-archetype
// pins ARCHETYPE_NAMES against the cooked JSONs on disk, so a cook change fails loudly here
// instead of silently renumbering (regenerate the names below from the sorted union, nothing
// else in this file changes).
//
// Resolution mirrors the choices the renderer already makes for a body, in the same precedence:
// a ship's look is its boss dressing, then its owned-appearance variant, then its hostile
// (enemy) identity, then its silhouette, then its traffic role, then its ship def — the order
// ordinaryWholeShipVisualForEntity (src/data/wholeShipVisualIdentity.js) and the content
// manifest's hull rows use. Non-ship bodies name by the fields their spawners stamp at spawn
// (a wreck's class, a rock's typeId, a drop's dropId, a brood body's familyId, a place's
// placeId/archetypeGlb). The first candidate present in the cooked union wins; a body with no
// candidate in the union is unnamed (0), never a guessed index.

/** Unnamed sentinel: no cooked record names this body (yet). */
export const ARCHETYPE_INDEX_UNNAMED = 0;

/** Reverse name table: ARCHETYPE_NAMES[index] is the cooked record key for that index. */
export const ARCHETYPE_NAMES = Object.freeze([
  null,
  
  "arena-prop|place_aftermath_wreck_corvette_forward",
  "arena-prop|place_aftermath_wreck_liner_drum__derelict",
  "arena-prop|place_aftermath_wreck_ore_freighter_bow__derelict",
  "arena-prop|place_asteroid_graffiti",
  "arena-prop|place_asteroid_rock_a",
  "arena-prop|place_asteroid_rock_b",
  "arena-prop|place_asteroid_rock_c",
  "arena-prop|place_asteroid_seamed",
  "arena-prop|place_ceres_grave_shard",
  "arena-prop|place_dead_hulk",
  "arena-set|asteroid_mill",
  "arena-set|ceres_belt",
  "arena-set|cinder_sluice",
  "arena-set|cryo_drift",
  "arena-set|helios_core",
  "arena-set|lagrange_crucible",
  "arena-set|storm_lattice",
  "arena-set|tethys_hub",
  "arena-set|the_hive",
  "brood-body|ashwisp",
  "brood-body|assembler",
  "brood-body|beam_turret",
  "brood-body|bellows",
  "brood-body|brood_mother",
  "brood-body|burrower",
  "brood-body|charger",
  "brood-body|clutchstone",
  "brood-body|formation_drone",
  "brood-body|glassback",
  "brood-body|gloomcap",
  "brood-body|keelback",
  "brood-body|lantern_cyst",
  "brood-body|leecher",
  "brood-body|magnet_sentry",
  "brood-body|mirebulb",
  "brood-body|mite",
  "brood-body|poxsac",
  "brood-body|remora",
  "brood-body|repair_drone",
  "brood-body|sawblade",
  "brood-body|shield_linker",
  "brood-body|spitter",
  "brood-body|splitter",
  "brood-body|spore_drift",
  "brood-body|undertow",
  "brood-body|wake_eel",
  "debris-body|rock_crystal_boulder",
  "debris-body|rock_crystal_monolith",
  "debris-body|rock_crystal_pebble",
  "debris-body|rock_ice_boulder",
  "debris-body|rock_ice_monolith",
  "debris-body|rock_ice_pebble",
  "debris-body|rock_junk_boulder",
  "debris-body|rock_junk_pebble",
  "debris-body|rock_metallic_ore_boulder",
  "debris-body|rock_metallic_ore_monolith",
  "debris-body|rock_metallic_ore_pebble",
  "debris-body|rock_reef_metal_boulder",
  "debris-body|rock_reef_metal_monolith",
  "debris-body|rock_reef_metal_pebble",
  "debris-body|rock_silicate_boulder",
  "debris-body|rock_silicate_monolith",
  "debris-body|rock_silicate_pebble",
  "debris-body|rock_slag_boulder",
  "debris-body|rock_slag_monolith",
  "debris-body|rock_slag_pebble",
  "debris-rock|ast_common_rock",
  "debris-rock|ast_crystalline",
  "debris-rock|ast_gas_cloud",
  "debris-rock|ast_icy",
  "debris-rock|ast_metallic",
  "debris-rock|ast_rare_exotic",
  "dock-preview|ship_atlas",
  "dock-preview|ship_bastion",
  "dock-preview|ship_colossus",
  "dock-preview|ship_drifter",
  "dock-preview|ship_hawser",
  "dock-preview|ship_hornet",
  "dock-preview|ship_ironback",
  "dock-preview|ship_kestrel",
  "dock-preview|ship_leviathan",
  "dock-preview|ship_mule",
  "dock-preview|ship_pelican",
  "dock-preview|ship_ranger",
  "dock-preview|ship_saucer",
  "dock-preview|ship_warden",
  "dock-preview|ship_wasp",
  "enemy-hull|adjudicator_44c|ship_warden|patrol_interdict",
  "enemy-hull|brood_queen|ship_saucer|drone_swarm",
  "enemy-hull|brood_tendril|ship_hornet|drone_swarm",
  "enemy-hull|bruiser_brawler|ship_bastion|bruiser_armor",
  "enemy-hull|casket_worm|ship_ironback|dreadnought_enemy",
  "enemy-hull|choir_zealot|ship_wasp|drone_swarm",
  "enemy-hull|corsair_raider|ship_hornet|corsair_blade",
  "enemy-hull|customs_cutter|ship_hornet|customs_prow",
  "enemy-hull|detonator_dart|ship_wasp|detonator_dart",
  "enemy-hull|dreadnought_boss|ship_leviathan|dreadnought_enemy",
  "enemy-hull|enemy_iron_kraken_colossus|ship_bastion|iron_kraken",
  "enemy-hull|enemy_iron_kraken|ship_bastion|iron_kraken",
  "enemy-hull|field_anchor_controller|ship_bastion|anchor_dish",
  "enemy-hull|forge_regent|ship_bastion|bruiser_armor",
  "enemy-hull|furnace_maw|ship_ironback|bruiser_armor",
  "enemy-hull|hive_hulk|ship_leviathan|dreadnought_enemy",
  "enemy-hull|lancer_sniper|ship_wasp|sniper_lance",
  "enemy-hull|last_argument|ship_leviathan|last_argument",
  "enemy-hull|manifold_warden",
  "enemy-hull|mine_layer_jackal|ship_drifter|jackal_rack",
  "enemy-hull|mirrorjaw_foreman|ship_bastion|bruiser_armor",
  "enemy-hull|mule_trader|ship_mule|trader_haul",
  "enemy-hull|nest_carrier|ship_atlas|trader_haul",
  "enemy-hull|patrol_lawman|ship_hornet|patrol_interdict",
  "enemy-hull|pd_screen_escort|ship_bastion|bruiser_armor",
  "enemy-hull|quiet_ghost|ship_wasp|sniper_lance",
  "enemy-hull|reaver_pirate|ship_drifter|pirate_swoop",
  "enemy-hull|tether_control_raider|ship_hornet|corsair_blade",
  "enemy-hull|the_anvil|ship_leviathan|dreadnought_enemy",
  "enemy-hull|tidal_engine",
  "enemy-hull|warden_escort|ship_bastion|warden_screen",
  "enemy-hull|wasp_swarmer|ship_wasp|drone_swarm",
  "enemy-hull|yardmaster|ship_colossus|bruiser_armor",
  "enemy-wreck|adjudicator_44c",
  "enemy-wreck|brood_queen",
  "enemy-wreck|brood_tendril",
  "enemy-wreck|bruiser_brawler",
  "enemy-wreck|casket_worm",
  "enemy-wreck|choir_zealot",
  "enemy-wreck|corsair_raider",
  "enemy-wreck|customs_cutter",
  "enemy-wreck|detonator_dart",
  "enemy-wreck|dreadnought_boss",
  "enemy-wreck|enemy_iron_kraken",
  "enemy-wreck|enemy_iron_kraken_colossus",
  "enemy-wreck|field_anchor_controller",
  "enemy-wreck|forge_regent",
  "enemy-wreck|furnace_maw",
  "enemy-wreck|hive_hulk",
  "enemy-wreck|lancer_sniper",
  "enemy-wreck|last_argument",
  "enemy-wreck|mine_layer_jackal",
  "enemy-wreck|mirrorjaw_foreman",
  "enemy-wreck|mule_trader",
  "enemy-wreck|nest_carrier",
  "enemy-wreck|patrol_lawman",
  "enemy-wreck|pd_screen_escort",
  "enemy-wreck|quiet_ghost",
  "enemy-wreck|reaver_pirate",
  "enemy-wreck|tether_control_raider",
  "enemy-wreck|the_anvil",
  "enemy-wreck|warden_escort",
  "enemy-wreck|wasp_swarmer",
  "enemy-wreck|yardmaster",
  "pickup|big_bang",
  "pickup|dead_weight",
  "pickup|double_scrap",
  "pickup|free_forge",
  "pickup|full_rack",
  "pickup|heavy_hands",
  "pickup|loose_cannon",
  "pickup|magnet",
  "sector-ambient|encounter:adjudicator_44c",
  "sector-ambient|encounter:brood_queen",
  "sector-ambient|encounter:brood_tendril",
  "sector-ambient|encounter:bruiser_brawler",
  "sector-ambient|encounter:casket_worm",
  "sector-ambient|encounter:choir_zealot",
  "sector-ambient|encounter:corsair_raider",
  "sector-ambient|encounter:customs_cutter",
  "sector-ambient|encounter:detonator_dart",
  "sector-ambient|encounter:enemy_iron_kraken",
  "sector-ambient|encounter:enemy_iron_kraken_colossus",
  "sector-ambient|encounter:field_anchor_controller",
  "sector-ambient|encounter:forge_regent",
  "sector-ambient|encounter:furnace_maw",
  "sector-ambient|encounter:hive_hulk",
  "sector-ambient|encounter:kilnback",
  "sector-ambient|encounter:lancer_sniper",
  "sector-ambient|encounter:last_argument",
  "sector-ambient|encounter:mine_layer_jackal",
  "sector-ambient|encounter:mirrorjaw_foreman",
  "sector-ambient|encounter:mothlight",
  "sector-ambient|encounter:mule_trader",
  "sector-ambient|encounter:nest_carrier",
  "sector-ambient|encounter:pallet_jack",
  "sector-ambient|encounter:patrol_lawman",
  "sector-ambient|encounter:pd_screen_escort",
  "sector-ambient|encounter:quiet_ghost",
  "sector-ambient|encounter:reaver_pirate",
  "sector-ambient|encounter:scissorwake",
  "sector-ambient|encounter:tether_control_raider",
  "sector-ambient|encounter:the_anvil",
  "sector-ambient|encounter:warden_escort",
  "sector-ambient|encounter:wasp_swarmer",
  "sector-ambient|encounter:yardmaster",
  "sector-ambient|enemy:adjudicator_44c",
  "sector-ambient|enemy:brood_queen",
  "sector-ambient|enemy:brood_tendril",
  "sector-ambient|enemy:bruiser_brawler",
  "sector-ambient|enemy:casket_worm",
  "sector-ambient|enemy:choir_zealot",
  "sector-ambient|enemy:corsair_raider",
  "sector-ambient|enemy:customs_cutter",
  "sector-ambient|enemy:detonator_dart",
  "sector-ambient|enemy:dreadnought_boss",
  "sector-ambient|enemy:enemy_iron_kraken",
  "sector-ambient|enemy:enemy_iron_kraken_colossus",
  "sector-ambient|enemy:field_anchor_controller",
  "sector-ambient|enemy:forge_regent",
  "sector-ambient|enemy:furnace_maw",
  "sector-ambient|enemy:hive_hulk",
  "sector-ambient|enemy:kilnback",
  "sector-ambient|enemy:lancer_sniper",
  "sector-ambient|enemy:last_argument",
  "sector-ambient|enemy:mine_layer_jackal",
  "sector-ambient|enemy:mirrorjaw_foreman",
  "sector-ambient|enemy:mothlight",
  "sector-ambient|enemy:mule_trader",
  "sector-ambient|enemy:nest_carrier",
  "sector-ambient|enemy:pallet_jack",
  "sector-ambient|enemy:patrol_lawman",
  "sector-ambient|enemy:pd_screen_escort",
  "sector-ambient|enemy:quiet_ghost",
  "sector-ambient|enemy:reaver_pirate",
  "sector-ambient|enemy:scissorwake",
  "sector-ambient|enemy:tether_control_raider",
  "sector-ambient|enemy:the_anvil",
  "sector-ambient|enemy:warden_escort",
  "sector-ambient|enemy:wasp_swarmer",
  "sector-ambient|enemy:yardmaster",
  "sector-ambient|role:arclight",
  "sector-ambient|role:courier",
  "sector-ambient|role:customs",
  "sector-ambient|role:express",
  "sector-ambient|role:hauler",
  "sector-ambient|role:miner",
  "sector-ambient|role:ore_carrier",
  "sector-ambient|role:pirate",
  "sector-ambient|role:prospector",
  "sector-ambient|role:rescue",
  "sector-ambient|role:salvor",
  "sector-ambient|role:shuttle",
  "sector-ambient|role:smuggler",
  "sector-ambient|role:stormshift_collector",
  "sector-ambient|role:stormshift_receiver",
  "sector-ambient|role:surveyor",
  "sector-ambient|role:sweeper",
  "sector-ambient|role:tanker",
  "sector-ambient|role:tender",
  "sector-ambient|role:tug",
  "sector-ambient|traffic:ship_drifter",
  "sector-ambient|traffic:ship_hawser",
  "sector-ambient|traffic:ship_hornet",
  "sector-ambient|traffic:ship_kestrel",
  "sector-ambient|traffic:ship_mule",
  "sector-ambient|traffic:ship_pelican",
  "sector-ambient|traffic:ship_wasp",
  "sector-field|ast_common_rock",
  "sector-field|ast_crystalline",
  "sector-field|ast_gas_cloud",
  "sector-field|ast_icy",
  "sector-field|ast_metallic",
  "sector-field|ast_rare_exotic",
  "sector-place|dressing:place_aftermath_aft_armor_slab_authored_down",
  "sector-place|dressing:place_aftermath_aft_cargo_module",
  "sector-place|dressing:place_aftermath_aft_cockpit_section",
  "sector-place|dressing:place_aftermath_aft_dock_collar",
  "sector-place|dressing:place_aftermath_aft_engine_section",
  "sector-place|dressing:place_aftermath_aft_pressure_tank",
  "sector-place|dressing:place_aftermath_aft_radiator_panel",
  "sector-place|dressing:place_aftermath_aft_weapon_spar",
  "sector-place|dressing:place_aftermath_deb_corvette_armor_belt",
  "sector-place|dressing:place_aftermath_deb_corvette_barbette_ring",
  "sector-place|dressing:place_aftermath_deb_liner_drive_pod",
  "sector-place|dressing:place_aftermath_deb_liner_hull_panel_authored_down",
  "sector-place|dressing:place_aftermath_deb_ore_freighter_drive_bell",
  "sector-place|dressing:place_aftermath_deb_ore_freighter_hopper_lid_authored_down",
  "sector-place|dressing:place_aftermath_deb_ore_freighter_ring_span",
  "sector-place|dressing:place_aftermath_frag_cable_bundle",
  "sector-place|dressing:place_aftermath_frag_grating_sheet_authored_down",
  "sector-place|dressing:place_aftermath_frag_pipe_tangle",
  "sector-place|dressing:place_aftermath_frag_plate_curl",
  "sector-place|dressing:place_aftermath_frag_rib_cluster",
  "sector-place|dressing:place_aftermath_frag_strut_shard",
  "sector-place|dressing:place_aftermath_wreck_corvette_engine",
  "sector-place|dressing:place_aftermath_wreck_corvette_forward",
  "sector-place|dressing:place_aftermath_wreck_corvette_forward__fresh",
  "sector-place|dressing:place_aftermath_wreck_corvette_forward__stripped_heavy",
  "sector-place|dressing:place_aftermath_wreck_corvette_turret",
  "sector-place|dressing:place_aftermath_wreck_liner_boatbay_authored_down",
  "sector-place|dressing:place_aftermath_wreck_liner_bow_authored_down",
  "sector-place|dressing:place_aftermath_wreck_liner_drum",
  "sector-place|dressing:place_aftermath_wreck_liner_drum__derelict",
  "sector-place|dressing:place_aftermath_wreck_liner_drum__fresh",
  "sector-place|dressing:place_aftermath_wreck_ore_freighter_hopper_authored_down",
  "sector-place|dressing:place_cargo_pod_hazmat",
  "sector-place|dressing:place_cargo_pod_standard",
  "sector-place|dressing:place_cargo_pod_standard_breached",
  "sector-place|dressing:place_cold_locker",
  "sector-place|dressing:place_comms_array",
  "sector-place|dressing:place_construction_frame",
  "sector-place|dressing:place_container_rack",
  "sector-place|dressing:place_container_rack_abandoned",
  "sector-place|dressing:place_conveyor_truss",
  "sector-place|dressing:place_crusher_module",
  "sector-place|dressing:place_customs_pylon",
  "sector-place|dressing:place_drill_platform",
  "sector-place|dressing:place_drill_platform_cold",
  "sector-place|dressing:place_extraction_mast",
  "sector-place|dressing:place_freight_platform",
  "sector-place|dressing:place_habitat_pod",
  "sector-place|dressing:place_habitat_pod_derelict",
  "sector-place|dressing:place_hull_rack",
  "sector-place|dressing:place_illicit_transfer_frame",
  "sector-place|dressing:place_improvised_dock",
  "sector-place|dressing:place_inspection_platform",
  "sector-place|dressing:place_interdiction_buoy",
  "sector-place|dressing:place_maintenance_gantry",
  "sector-place|dressing:place_observation_blister",
  "sector-place|dressing:place_ore_bulk_container",
  "sector-place|dressing:place_ore_sorter",
  "sector-place|dressing:place_parts_rack",
  "sector-place|dressing:place_passenger_platform",
  "sector-place|dressing:place_pirate_sensor_mast",
  "sector-place|dressing:place_power_skid",
  "sector-place|dressing:place_power_skid_patched",
  "sector-place|dressing:place_radiator_bank",
  "sector-place|dressing:place_repair_scaffold",
  "sector-place|dressing:place_repair_scaffold_bent",
  "sector-place|dressing:place_salvage_clamp",
  "sector-place|dressing:place_scrap_cage",
  "sector-place|dressing:place_sensor_mast",
  "sector-place|dressing:place_shuttle_dock",
  "sector-place|dressing:place_slurry_tank",
  "sector-place|dressing:place_solar_array",
  "sector-place|dressing:place_tanker_coupling",
  "sector-place|dressing:place_traffic_signal",
  "sector-place|dressing:place_transfer_arm",
  "sector-place|dressing:place_transponder_gate",
  "sector-place|dressing:place_utility_module",
  "sector-place|dressing:place_welding_drone",
  "sector-place|dressing:place_worklight_tower",
  "sector-place|heist-payload:place_breakaway_sp07",
  "sector-place|heist-payload:pod_cargo_container",
  "sector-place|kit:station_ashcache",
  "sector-place|kit:station_beltout",
  "sector-place|kit:station_bolus_rib",
  "sector-place|kit:station_ceres",
  "sector-place|kit:station_coalition",
  "sector-place|kit:station_customs",
  "sector-place|kit:station_depot3",
  "sector-place|kit:station_dione",
  "sector-place|kit:station_dione_customs",
  "sector-place|kit:station_drift",
  "sector-place|kit:station_eris_margin",
  "sector-place|kit:station_eunomia",
  "sector-place|kit:station_expanse",
  "sector-place|kit:station_forge",
  "sector-place|kit:station_haumea_rift",
  "sector-place|kit:station_helios",
  "sector-place|kit:station_hyperion_claim",
  "sector-place|kit:station_hyperion_cut",
  "sector-place|kit:station_io_merc",
  "sector-place|kit:station_kepler_scar",
  "sector-place|kit:station_nereid",
  "sector-place|kit:station_nereid_claim",
  "sector-place|kit:station_nyx_march",
  "sector-place|kit:station_orcus_shadow",
  "sector-place|kit:station_phoebe_echo",
  "sector-place|kit:station_proteus",
  "sector-place|kit:station_reach",
  "sector-place|kit:station_rhea_cinder",
  "sector-place|kit:station_sedna",
  "sector-place|kit:station_sker",
  "sector-place|kit:station_smuggler",
  "sector-place|kit:station_tethys",
  "sector-place|kit:station_triton",
  "sector-place|kit:station_veil",
  "sector-place|kit:station_vesta_outlying_yard",
  "sector-place|last-shift:recorder",
  "sector-place|place_aftermath_wreck_liner_bow_authored_down",
  "sector-place|place_ash_pin",
  "sector-place|place_asteroid_graffiti",
  "sector-place|place_asteroid_seamed",
  "sector-place|place_cargo_pod_standard",
  "sector-place|place_ceres_bait_wreck",
  "sector-place|place_ceres_grave_shard",
  "sector-place|place_charon_colony_service_barge",
  "sector-place|place_claim_mark",
  "sector-place|place_claim_outpost_catcher",
  "sector-place|place_claim_outpost_fence",
  "sector-place|place_claim_outpost_relay",
  "sector-place|place_cold_locker",
  "sector-place|place_comms_array",
  "sector-place|place_container_rack",
  "sector-place|place_customs_pylon",
  "sector-place|place_dead_hulk",
  "sector-place|place_debris_chunk",
  "sector-place|place_drill_platform_cold",
  "sector-place|place_gate_jump_ring",
  "sector-place|place_haumea_fracture_mouth",
  "sector-place|place_hush_gap",
  "sector-place|place_hyperion_caved_shaft",
  "sector-place|place_interdiction_buoy",
  "sector-place|place_io_reach_wreck",
  "sector-place|place_landmark_candle_fleet",
  "sector-place|place_landmark_resonant_cathedral",
  "sector-place|place_landmark_skerris_throne",
  "sector-place|place_lane_beacon",
  "sector-place|place_lane_pin",
  "sector-place|place_memorial_array",
  "sector-place|place_nav_buoy",
  "sector-place|place_orcus_signal_plinth",
  "sector-place|place_phoebe_shard_sphere",
  "sector-place|place_pirate_sensor_mast",
  "sector-place|place_proteus_funnel",
  "sector-place|place_rhea_slag_hauler",
  "sector-place|place_rock_cooked_rock_boulder",
  "sector-place|place_rock_cooked_rock_monolith",
  "sector-place|place_rock_crystal_monolith",
  "sector-place|place_rock_ice_boulder",
  "sector-place|place_rock_ice_monolith",
  "sector-place|place_rock_junk_boulder",
  "sector-place|place_rock_junk_monolith",
  "sector-place|place_rock_junk_pebble",
  "sector-place|place_rock_metallic_ore_boulder",
  "sector-place|place_rock_metallic_ore_monolith",
  "sector-place|place_rock_reef_metal_monolith",
  "sector-place|place_rock_silicate_monolith",
  "sector-place|place_rock_slag_boulder",
  "sector-place|place_rock_slag_monolith",
  "sector-place|place_sedna_ringworld_arc",
  "sector-place|place_sensor_mast",
  "sector-place|place_slurry_tank",
  "sector-place|place_station_blackmarket",
  "sector-place|place_station_fab",
  "sector-place|place_station_military",
  "sector-place|place_station_mining",
  "sector-place|place_station_refinery",
  "sector-place|place_station_research",
  "sector-place|place_station_trade_hub",
  "sector-place|place_tally_post",
  "sector-place|place_triton_aperture_monolith",
  "sector-place|place_whistle",
  "sector-place|place_worklight_tower",
  "traffic-hull|ship_drifter",
  "traffic-hull|ship_hawser",
  "traffic-hull|ship_hornet",
  "traffic-hull|ship_ironback",
  "traffic-hull|ship_kestrel",
  "traffic-hull|ship_mule",
  "traffic-hull|ship_pelican",
  "traffic-hull|ship_ranger",
  "traffic-hull|ship_wasp",
  "traffic-role|activity:ceres_ambush_escort",
  "traffic-role|activity:ceres_ambush_loaded_hauler",
  "traffic-role|activity:ceres_cathedral_patrol",
  "traffic-role|activity:ceres_cathedral_salvor",
  "traffic-role|activity:ceres_cinder_service_hauler",
  "traffic-role|activity:ceres_refinery_hauler",
  "traffic-role|activity:ceres_seam_miner",
  "traffic-role|activity:ceres_seam_surveyor",
  "traffic-role|arclight",
  "traffic-role|courier",
  "traffic-role|customs",
  "traffic-role|escort",
  "traffic-role|express",
  "traffic-role|hauler",
  "traffic-role|miner",
  "traffic-role|ore_carrier",
  "traffic-role|patrol",
  "traffic-role|pirate",
  "traffic-role|prospector",
  "traffic-role|rescue",
  "traffic-role|salvor",
  "traffic-role|shuttle",
  "traffic-role|smuggler",
  "traffic-role|surveyor",
  "traffic-role|sweeper",
  "traffic-role|tanker",
  "traffic-role|tender",
  "traffic-role|tourist",
  "traffic-role|tug",
  "weapon-projectile|wpn_autocannon_m",
  "weapon-projectile|wpn_autocannon_s",
  "weapon-projectile|wpn_beam_laser_m",
  "weapon-projectile|wpn_concussion_cannon_m",
  "weapon-projectile|wpn_emp_disruptor_m",
  "weapon-projectile|wpn_flak_turret_s",
  "weapon-projectile|wpn_heavy_beam_l",
  "weapon-projectile|wpn_missile_rack_m",
  "weapon-projectile|wpn_plasma_cannon_m",
  "weapon-projectile|wpn_pulse_laser_m",
  "weapon-projectile|wpn_pulse_laser_s",
  "weapon-projectile|wpn_railgun_m",
  "weapon-projectile|wpn_torpedo_l",
  "wreck-class|battlefield",
  "wreck-class|military",
  "wreck-class|reactor",
]);

const INDEX_BY_KEY = new Map(ARCHETYPE_NAMES.slice(1).map((name, i) => [name, i + 1]));

/** First cooked enemy-hull key carrying this silhouette suffix, or null (sorted-union order). */
const ENEMY_HULL_KEY_BY_SILHOUETTE = new Map();
for (const name of ARCHETYPE_NAMES.slice(1)) {
  if (!name.startsWith('enemy-hull|')) continue;
  const silhouette = name.slice(name.lastIndexOf('|') + 1);
  if (silhouette && !ENEMY_HULL_KEY_BY_SILHOUETTE.has(silhouette)) ENEMY_HULL_KEY_BY_SILHOUETTE.set(silhouette, name);
}
const str = (value) => (typeof value === 'string' && value ? value : null);

/** A place ref as cooked sector-place/arena-prop ids carry it (no places/ prefix, no .glb). */
function placeIdOf(ref) {
  const raw = str(ref);
  if (!raw) return null;
  return raw.replace(/\\/g, '/').replace(/^.*places\//, '').replace(/\.glb$/i, '') || null;
}

/** Index of a cooked record key, or 0 when the union does not carry it. */
export function archetypeIndexOfKey(key) {
  const index = INDEX_BY_KEY.get(key);
  return index == null ? ARCHETYPE_INDEX_UNNAMED : index;
}

/** The cooked record key an archetype index names, or null for the unnamed sentinel / out of range. */
export function archetypeNameForIndex(index) {
  if (!Number.isSafeInteger(index) || index < 1 || index >= ARCHETYPE_NAMES.length) return null;
  return ARCHETYPE_NAMES[index];
}

/**
 * Candidate cooked keys for a spawn definition: `def` is a ship def id, an enemy id, or another
 * spawn-def id (drop, rock type, wreck class, place, family); `role` is a traffic role or, for
 * an enemy hull, its ship def id; `variant` is a silhouette or an appearance variant id.
 * The first candidate present in the cooked union wins.
 */
export function archetypeKeyFor(def, role, variant) {
  const d = str(def);
  const r = str(role);
  const v = str(variant);
  if (!d && !r) return null;
  const candidates = [];
  const push = (...keys) => { for (const key of keys) if (key) candidates.push(key); };
  // Owned appearance carried on the hull itself (the captured customs cutter).
  if (d === 'ship_hornet' && v === 'customs_cutter') push('enemy-hull|customs_cutter|ship_hornet|customs_prow');
  // An enemy hull: def is the enemy id, role its ship def, variant its silhouette.
  if (d && r && r.startsWith('ship_')) {
    push(`enemy-hull|${d}|${r}|${v || 'base'}`, `enemy-hull|${d}|${r}|base`);
  }
  if (v && ENEMY_HULL_KEY_BY_SILHOUETTE.has(v)) push(ENEMY_HULL_KEY_BY_SILHOUETTE.get(v));
  // Traffic roles (the sector cast names them under both families).
  const trafficRole = r === 'stormshift_receiver' ? 'hauler' : r;
  if (trafficRole && !trafficRole.startsWith('ship_')) {
    push(`traffic-role|${trafficRole}`, `sector-ambient|role:${trafficRole}`);
    if (r === 'stormshift_receiver') push('traffic-role|stormshift_receiver', 'sector-ambient|role:stormshift_receiver');
  }
  if (d) {
    push(
      `sector-ambient|enemy:${d}`, `sector-ambient|encounter:${d}`,
      `traffic-hull|${d}`, `sector-ambient|traffic:${d}`, `dock-preview|${d}`,
      `pickup|${d}`, `brood-body|${d}`, `enemy-wreck|${d}`, `wreck-class|${d}`,
      `debris-rock|${d}`, `sector-field|${d}`, `debris-body|${d}`,
      `sector-place|${d}`, `arena-prop|${d}`, `weapon-projectile|${d}`,
    );
  }
  for (const key of candidates) if (INDEX_BY_KEY.has(key)) return key;
  return null;
}

/** Index of a spawn definition (see archetypeKeyFor), or 0 when unnamed. */
export function archetypeIndexFor(def, role, variant) {
  const key = archetypeKeyFor(def, role, variant);
  return key ? INDEX_BY_KEY.get(key) : ARCHETYPE_INDEX_UNNAMED;
}

/**
 * The cooked key naming one live entity (or an entity-spec-shaped object, as spawners build
 * before the body exists). Pure: reads only fields stamped at spawn, so the worker's publish
 * step can call it on the sim entity it already holds. Null when no candidate is in the union.
 */
export function archetypeKeyOf(entity) {
  if (!entity || typeof entity !== 'object') return null;
  const data = entity.data && typeof entity.data === 'object' ? entity.data : {};
  const type = str(entity.type);
  const defId = str(data.defId) || str(data.hullDefId);
  const silhouette = str(data.silhouette);
  // A captured cutter keeps its loot tag after the piloted hull changes; its current hull owns the look.
  const hostileId = entity.isPlayer === true && str(data.lootTableId) === 'customs_cutter'
    ? null : str(data.lootTableId) || str(data.enemyId) || str(data.enemyTypeId);
  const candidates = [];
  const push = (...keys) => { for (const key of keys) if (key) candidates.push(key); };

  // Only ships (and ship-shaped specs) name by hull identity; every other type names below.
  const shipShaped = type === 'ship' || type === 'drone' || type === 'freighter' || !type
    || (defId && type !== 'wreck' && type !== 'asteroid' && type !== 'pickup' && type !== 'station');
  if (shipShaped) {
    const bossKind = data.bossDressing && typeof data.bossDressing === 'object' ? str(data.bossDressing.kind) : null;
    if (bossKind) push(`enemy-hull|${bossKind}`);
    if (defId === 'ship_hornet' && str(data.appearance && data.appearance.variantId) === 'customs_cutter') {
      push('enemy-hull|customs_cutter|ship_hornet|customs_prow');
    }
    if (hostileId) {
      if (defId && silhouette) push(`enemy-hull|${hostileId}|${defId}|${silhouette}`);
      if (defId) push(`enemy-hull|${hostileId}|${defId}|base`);
      push(`sector-ambient|enemy:${hostileId}`, `sector-ambient|encounter:${hostileId}`);
    }
    if (silhouette && ENEMY_HULL_KEY_BY_SILHOUETTE.has(silhouette)) {
      push(ENEMY_HULL_KEY_BY_SILHOUETTE.get(silhouette));
    }
    // Traffic role, with the receiver normalization the visual identity applies: a bare
    // stormshift_receiver tag on an ordinary hauler is the hauler look, the anvil receiver keeps its own.
    const requestedRole = str(data.trafficRole);
    const trafficRole = requestedRole === 'stormshift_receiver'
      && !(data.worldRecordId && data.itinerary?.kind === 'anvil_work' && data.itinerary.role === 'receiver')
      ? 'hauler' : requestedRole;
    if (trafficRole) {
      push(`traffic-role|${trafficRole}`, `sector-ambient|role:${trafficRole}`);
      if (requestedRole === 'stormshift_receiver') {
        push('traffic-role|stormshift_receiver', 'sector-ambient|role:stormshift_receiver');
      }
    }
    const activityCast = str(data.activityCastId) || str(data.activityId);
    if (activityCast) push(`traffic-role|activity:${activityCast}`);
    // The brood's crowd bodies are ships by type with a family stamp instead of a ship def.
    const broodFamily = str(data.broodFamilyId) || str(data.familyId) || str(data.broodId);
    if (broodFamily) push(`brood-body|${broodFamily}`);
    if (defId) push(`brood-body|${defId}`);
    if (defId) push(`traffic-hull|${defId}`, `sector-ambient|traffic:${defId}`, `dock-preview|${defId}`);
  }

  if (type === 'wreck') {
    const hulkLoot = data.hulkVisual && typeof data.hulkVisual === 'object'
      ? str(data.hulkVisual.lootTableId) : null;
    if (hulkLoot) push(`enemy-wreck|${hulkLoot}`);
    if (hostileId) push(`enemy-wreck|${hostileId}`);
    const wreckClass = str(data.wreckClass);
    if (wreckClass) push(`wreck-class|${wreckClass}`);
  }

  if (type === 'asteroid' || type === 'boulder' || type === 'rock' || type === 'debris') {
    const rockType = str(data.typeId) || str(data.rockType) || str(data.bodyId);
    if (rockType) push(`sector-field|${rockType}`, `debris-rock|${rockType}`, `debris-body|${rockType}`);
    const place = placeIdOf(data.placeId) || placeIdOf(data.rockPlaceId);
    if (place) push(`arena-prop|${place}`, `sector-place|${place}`);
  }

  if (type === 'pickup') {
    const dropId = str(data.dropId);
    if (dropId) push(`pickup|${dropId}`);
  }

  if (type === 'projectile') {
    const weaponId = str(data.weaponDefId) || str(data.weaponId) || defId;
    if (weaponId) push(`weapon-projectile|${weaponId}`);
  }

  // Places and payloads, by whatever ref the spawner stamped.
  const place = placeIdOf(data.placeId) || placeIdOf(data.archetypeGlb);
  if (type === 'station' || type === 'gate' || data.isGate === true) {
    if (data.isGate === true) push('sector-place|place_gate_jump_ring');
    if (place) push(`sector-place|${place}`, `arena-prop|${place}`);
    const stationType = str(data.stationTypeId) || str(data.stationType);
    if (stationType) push(`sector-place|place_station_${stationType}`);
  }
  const payloadAsset = str(data.authoredPayloadAssetId);
  if (payloadAsset) push(`sector-place|heist-payload:${payloadAsset}`, `sector-place|${payloadAsset}`);
  const dressingModel = str(data.dressingId) || str(data.modelId);
  if (dressingModel) push(`sector-place|dressing:${dressingModel}`);
  if (place && type !== 'station' && type !== 'gate') push(`sector-place|${place}`, `arena-prop|${place}`);

  for (const key of candidates) if (INDEX_BY_KEY.has(key)) return key;
  return null;
}

// Per-entity cache for archetypeIndexOf(entity): the worker publish step asks for every body's
// id on every tick, and archetypeKeyOf builds a candidates array and template strings per call —
// per-tick garbage in the hottest loop of the sim worker. The entry stores the raw spawn fields
// archetypeKeyOf reads (compared with ===; the hit path reads fields and allocates nothing) and
// the resolved index; any field change (a visual change, what ship:appearanceChanged announces)
// misses, rebuilds once, and the next published row carries the new id.
const archetypeIndexCache = new WeakMap();
let archetypeKeyBuilds = 0;

/** How many times archetypeIndexOf(entity) has rebuilt a key (cache misses since realm load). */
export function archetypeKeyBuildCount() {
  return archetypeKeyBuilds;
}

/**
 * The archetype id of one body: its index into ARCHETYPE_NAMES, or 0 (unnamed).
 * Two forms, one function:
 *   archetypeIndexOf(entity)          a live entity or spawn spec (the worker's publish step)
 *   archetypeIndexOf(def, role, variant)  a spawn definition (see archetypeIndexFor)
 * The entity form is cached per entity on the fields above, so a visual change (an appearance
 * swap, a loot/role change) is carried by the next published row with no separate notification
 * path, and an unchanged body costs no key rebuild.
 */
export function archetypeIndexOf(entityOrDef, role, variant) {
  if (typeof entityOrDef === 'string') return archetypeIndexFor(entityOrDef, role, variant);
  if (!entityOrDef || typeof entityOrDef !== 'object') return ARCHETYPE_INDEX_UNNAMED;
  const data = entityOrDef.data;
  const hasData = data !== null && typeof data === 'object';
  const type = entityOrDef.type;
  const isPlayer = entityOrDef.isPlayer;
  const defId = hasData ? data.defId : undefined;
  const hullDefId = hasData ? data.hullDefId : undefined;
  const silhouette = hasData ? data.silhouette : undefined;
  const lootTableId = hasData ? data.lootTableId : undefined;
  const enemyId = hasData ? data.enemyId : undefined;
  const enemyTypeId = hasData ? data.enemyTypeId : undefined;
  const bossDressing = hasData ? data.bossDressing : undefined;
  const bossKind = bossDressing && typeof bossDressing === 'object' ? bossDressing.kind : undefined;
  const appearance = hasData ? data.appearance : undefined;
  const appearanceVariantId = appearance ? appearance.variantId : undefined;
  const trafficRole = hasData ? data.trafficRole : undefined;
  const worldRecordId = hasData ? data.worldRecordId : undefined;
  const itinerary = hasData ? data.itinerary : undefined;
  const itineraryKind = itinerary ? itinerary.kind : undefined;
  const itineraryRole = itinerary ? itinerary.role : undefined;
  const activityCastId = hasData ? data.activityCastId : undefined;
  const activityId = hasData ? data.activityId : undefined;
  const broodFamilyId = hasData ? data.broodFamilyId : undefined;
  const familyId = hasData ? data.familyId : undefined;
  const broodId = hasData ? data.broodId : undefined;
  const hulkVisual = hasData ? data.hulkVisual : undefined;
  const hulkLootTableId = hulkVisual && typeof hulkVisual === 'object' ? hulkVisual.lootTableId : undefined;
  const wreckClass = hasData ? data.wreckClass : undefined;
  const typeId = hasData ? data.typeId : undefined;
  const rockType = hasData ? data.rockType : undefined;
  const bodyId = hasData ? data.bodyId : undefined;
  const placeId = hasData ? data.placeId : undefined;
  const rockPlaceId = hasData ? data.rockPlaceId : undefined;
  const archetypeGlb = hasData ? data.archetypeGlb : undefined;
  const dropId = hasData ? data.dropId : undefined;
  const weaponDefId = hasData ? data.weaponDefId : undefined;
  const weaponId = hasData ? data.weaponId : undefined;
  const isGate = hasData ? data.isGate : undefined;
  const stationTypeId = hasData ? data.stationTypeId : undefined;
  const stationType = hasData ? data.stationType : undefined;
  const authoredPayloadAssetId = hasData ? data.authoredPayloadAssetId : undefined;
  const dressingId = hasData ? data.dressingId : undefined;
  const modelId = hasData ? data.modelId : undefined;
  const cached = archetypeIndexCache.get(entityOrDef);
  if (cached
    && cached.type === type && cached.isPlayer === isPlayer
    && cached.defId === defId && cached.hullDefId === hullDefId
    && cached.silhouette === silhouette
    && cached.lootTableId === lootTableId && cached.enemyId === enemyId && cached.enemyTypeId === enemyTypeId
    && cached.bossKind === bossKind && cached.appearanceVariantId === appearanceVariantId
    && cached.trafficRole === trafficRole && cached.worldRecordId === worldRecordId
    && cached.itineraryKind === itineraryKind && cached.itineraryRole === itineraryRole
    && cached.activityCastId === activityCastId && cached.activityId === activityId
    && cached.broodFamilyId === broodFamilyId && cached.familyId === familyId && cached.broodId === broodId
    && cached.hulkLootTableId === hulkLootTableId && cached.wreckClass === wreckClass
    && cached.typeId === typeId && cached.rockType === rockType && cached.bodyId === bodyId
    && cached.placeId === placeId && cached.rockPlaceId === rockPlaceId && cached.archetypeGlb === archetypeGlb
    && cached.dropId === dropId && cached.weaponDefId === weaponDefId && cached.weaponId === weaponId
    && cached.isGate === isGate && cached.stationTypeId === stationTypeId && cached.stationType === stationType
    && cached.authoredPayloadAssetId === authoredPayloadAssetId
    && cached.dressingId === dressingId && cached.modelId === modelId) {
    return cached.index;
  }
  archetypeKeyBuilds++;
  const key = archetypeKeyOf(entityOrDef);
  const index = key ? INDEX_BY_KEY.get(key) : ARCHETYPE_INDEX_UNNAMED;
  archetypeIndexCache.set(entityOrDef, {
    type, isPlayer, defId, hullDefId, silhouette, lootTableId, enemyId, enemyTypeId,
    bossKind, appearanceVariantId, trafficRole, worldRecordId, itineraryKind, itineraryRole,
    activityCastId, activityId, broodFamilyId, familyId, broodId, hulkLootTableId, wreckClass,
    typeId, rockType, bodyId, placeId, rockPlaceId, archetypeGlb, dropId, weaponDefId, weaponId,
    isGate, stationTypeId, stationType, authoredPayloadAssetId, dressingId, modelId, index,
  });
  return index;
}
