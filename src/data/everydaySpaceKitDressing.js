// PQ-136.01 / PQ-136.00 — everyday-space kit ordinary-sector dressing.
//
// The incubator pack is 62 GLBs / 46 identities. Sixteen production bodies were
// already legal; the remaining thirty now have release/place bodies (PQ-136.00
// promotion). All forty-six place through the same world-dressing path: service
// and civic at stations, law at gates, mining at fields, salvage near wreck
// fields. Ceres/Tethys still-panel skips stay in force.

import { OCCUPATIONAL_PLACE_RADIUS } from './occupationalYardDressing.js';
import { tethysWatchOverlookForSector } from './tethysWatchOverlook.js';
import { SECTOR_BY_ID } from './sectors.js';
import { SECTOR_PALETTE_CLASSES } from './sectorPaletteClasses.js';
import { VEIL_RESEARCH_EDGE_MODELS, VEIL_RESEARCH_EDGE_SECTOR_ID, veilResearchEdgeForSector } from './veilResearchEdge.js';
import { tritonFieldLabDressingForSector } from './tritonFieldLabDressing.js';
import { nestPosition } from './nestVisit.js';

export const EVERYDAY_SPACE_KIT_SALT = 'everydaySpaceKit';
export const EVERYDAY_SPACE_KIT_MAX_PER_SECTOR = 6;
export const EVERYDAY_SPACE_KIT_MAX_CORE_PER_SECTOR = 4;

const RELEASE_PLACES_DIR = 'assets/ships/release/parts/places';

function releasePlaceGlb(placeId) {
  return `${RELEASE_PLACES_DIR}/${placeId}.glb`;
}

function legal(id, family, anchor, label, extra = {}) {
  return Object.freeze({
    id,
    stem: id.replace(/^place_/, ''),
    family,
    anchor,
    label,
    live: true,
    file: `places/${id}.glb`,
    releaseUrl: extra.releaseUrl || releasePlaceGlb(id),
    radius: extra.radius || OCCUPATIONAL_PLACE_RADIUS[id] || 12,
  });
}

function kitRadius(longestM) {
  return Math.max(8, Math.min(36, Math.round(Number(longestM) * 0.5) || 12));
}

// Sixteen PQ-045 production identities. Release GLBs already exist and already
// appear as sourceUrl literals in the render-package manifest.
export const EVERYDAY_SPACE_KIT_ORIGINAL_MODELS = Object.freeze([
  legal('place_cargo_pod_standard', 'cargo', 'station', 'Yard Cargo Pod'),
  legal('place_container_rack', 'cargo', 'station', 'Apron Container Rack'),
  legal('place_freight_platform', 'cargo', 'station', 'Freight Apron'),
  legal('place_transfer_arm', 'cargo', 'station', 'Transfer Arm'),
  legal('place_maintenance_gantry', 'service', 'station', 'Service Gantry'),
  legal('place_worklight_tower', 'service', 'station', 'Yard Worklight'),
  legal('place_transponder_gate', 'law', 'lane', 'Transponder Gate'),
  legal('place_interdiction_buoy', 'law', 'lane', 'Interdiction Buoy'),
  legal('place_sensor_mast', 'law', 'lane', 'Watch Mast'),
  legal('place_drill_platform', 'mining', 'work', 'Seam Drill'),
  legal('place_extraction_mast', 'mining', 'work', 'Extraction Mast'),
  legal('place_conveyor_truss', 'mining', 'work', 'Ore Conveyor'),
  legal('place_slurry_tank', 'mining', 'work', 'Slurry Bank'),
  legal('place_radiator_bank', 'mining', 'work', 'Heat Bank'),
  legal('place_scrap_cage', 'salvage', 'wreck', 'Scrap Cage'),
  legal('place_improvised_dock', 'salvage', 'station', 'Improvised Dock'),
]);

// Complete `assets/...glb` literals so the thirty newly-legal bodies become
// runtime-referenced. The original sixteen already live in the render package.
export const EVERYDAY_SPACE_KIT_PROMOTED_RELEASE_URL_BY_ID = Object.freeze({
  place_cargo_pod_hazmat: 'assets/ships/release/parts/places/place_cargo_pod_hazmat.glb',
  place_cargo_pod_standard_breached: 'assets/ships/release/parts/places/place_cargo_pod_standard_breached.glb',
  place_ore_bulk_container: 'assets/ships/release/parts/places/place_ore_bulk_container.glb',
  place_container_rack_abandoned: 'assets/ships/release/parts/places/place_container_rack_abandoned.glb',
  place_tanker_coupling: 'assets/ships/release/parts/places/place_tanker_coupling.glb',
  place_drill_platform_cold: 'assets/ships/release/parts/places/place_drill_platform_cold.glb',
  place_crusher_module: 'assets/ships/release/parts/places/place_crusher_module.glb',
  place_ore_sorter: 'assets/ships/release/parts/places/place_ore_sorter.glb',
  place_repair_scaffold: 'assets/ships/release/parts/places/place_repair_scaffold.glb',
  place_repair_scaffold_bent: 'assets/ships/release/parts/places/place_repair_scaffold_bent.glb',
  place_construction_frame: 'assets/ships/release/parts/places/place_construction_frame.glb',
  place_welding_drone: 'assets/ships/release/parts/places/place_welding_drone.glb',
  place_parts_rack: 'assets/ships/release/parts/places/place_parts_rack.glb',
  place_power_skid: 'assets/ships/release/parts/places/place_power_skid.glb',
  place_customs_pylon: 'assets/ships/release/parts/places/place_customs_pylon.glb',
  place_inspection_platform: 'assets/ships/release/parts/places/place_inspection_platform.glb',
  place_traffic_signal: 'assets/ships/release/parts/places/place_traffic_signal.glb',
  place_habitat_pod: 'assets/ships/release/parts/places/place_habitat_pod.glb',
  place_habitat_pod_derelict: 'assets/ships/release/parts/places/place_habitat_pod_derelict.glb',
  place_shuttle_dock: 'assets/ships/release/parts/places/place_shuttle_dock.glb',
  place_observation_blister: 'assets/ships/release/parts/places/place_observation_blister.glb',
  place_comms_array: 'assets/ships/release/parts/places/place_comms_array.glb',
  place_solar_array: 'assets/ships/release/parts/places/place_solar_array.glb',
  place_utility_module: 'assets/ships/release/parts/places/place_utility_module.glb',
  place_passenger_platform: 'assets/ships/release/parts/places/place_passenger_platform.glb',
  place_salvage_clamp: 'assets/ships/release/parts/places/place_salvage_clamp.glb',
  place_hull_rack: 'assets/ships/release/parts/places/place_hull_rack.glb',
  place_illicit_transfer_frame: 'assets/ships/release/parts/places/place_illicit_transfer_frame.glb',
  place_pirate_sensor_mast: 'assets/ships/release/parts/places/place_pirate_sensor_mast.glb',
  place_power_skid_patched: 'assets/ships/release/parts/places/place_power_skid_patched.glb',
});

function promoted(id, family, anchor, label, longestM) {
  return legal(id, family, anchor, label, {
    radius: kitRadius(longestM),
    releaseUrl: EVERYDAY_SPACE_KIT_PROMOTED_RELEASE_URL_BY_ID[id],
  });
}

export const EVERYDAY_SPACE_KIT_PROMOTED_MODELS = Object.freeze([
  promoted('place_cargo_pod_hazmat', 'cargo', 'station', 'Hazmat Pod', 6.12),
  promoted('place_cargo_pod_standard_breached', 'cargo', 'work', 'Breached Pod', 6.12),
  promoted('place_ore_bulk_container', 'cargo', 'work', 'Ore Bulk Box', 10.2),
  promoted('place_container_rack_abandoned', 'cargo', 'station', 'Abandoned Rack', 14.06),
  promoted('place_tanker_coupling', 'cargo', 'station', 'Tanker Coupling', 12.2),
  promoted('place_drill_platform_cold', 'mining', 'work', 'Cold Drill', 14.6),
  promoted('place_crusher_module', 'mining', 'work', 'Jaw Crusher', 11.95),
  promoted('place_ore_sorter', 'mining', 'work', 'Ore Sorter', 9.7),
  promoted('place_repair_scaffold', 'service', 'station', 'Repair Scaffold', 7.52),
  promoted('place_repair_scaffold_bent', 'service', 'work', 'Bent Scaffold', 7.4),
  promoted('place_construction_frame', 'service', 'station', 'Keel Frame', 27.22),
  promoted('place_welding_drone', 'service', 'station', 'Welding Drone', 2.06),
  promoted('place_parts_rack', 'service', 'station', 'Parts Rack', 8.62),
  promoted('place_power_skid', 'service', 'work', 'Power Skid', 8.25),
  promoted('place_customs_pylon', 'law', 'lane', 'Customs Pylon', 3.4),
  promoted('place_inspection_platform', 'law', 'lane', 'Inspection Dock', 20.4),
  promoted('place_traffic_signal', 'law', 'lane', 'Lane Signal', 4.75),
  promoted('place_habitat_pod', 'civic', 'station', 'Crew Habitat', 11.78),
  promoted('place_habitat_pod_derelict', 'civic', 'work', 'Derelict Habitat', 11.78),
  promoted('place_shuttle_dock', 'civic', 'station', 'Shuttle Cradle', 27.39),
  promoted('place_observation_blister', 'civic', 'station', 'Observation Blister', 6.29),
  promoted('place_comms_array', 'civic', 'station', 'Comms Array', 7.39),
  promoted('place_solar_array', 'civic', 'station', 'Solar Array', 21.46),
  promoted('place_utility_module', 'civic', 'station', 'Utility Module', 6.12),
  promoted('place_passenger_platform', 'civic', 'station', 'Passenger Walk', 16.5),
  promoted('place_salvage_clamp', 'salvage', 'wreck', 'Salvage Clamp', 5.6),
  promoted('place_hull_rack', 'salvage', 'wreck', 'Hull Rack', 17.12),
  promoted('place_illicit_transfer_frame', 'salvage', 'station', 'Illicit Transfer', 9.39),
  promoted('place_pirate_sensor_mast', 'salvage', 'lane', 'Pirate Ear', 5.97),
  promoted('place_power_skid_patched', 'salvage', 'wreck', 'Patched Power Skid', 8.25),
]);

export const EVERYDAY_SPACE_KIT_LEGAL_MODELS = Object.freeze([
  ...EVERYDAY_SPACE_KIT_ORIGINAL_MODELS,
  ...EVERYDAY_SPACE_KIT_PROMOTED_MODELS,
]);

export const EVERYDAY_SPACE_KIT_UNUSED_MODELS = Object.freeze([]);

// Frontier postcards. A landmark POI is an authored set piece, so partsLibrary
// resolves these ids from this map. They are not dressing models: ordinary
// sectors must not scatter a world-gap or a ringworld arc.
export const POSTCARD_LANDMARK_PLACE_FILE_BY_ID = Object.freeze({
  place_haumea_fracture_mouth: 'places/place_haumea_fracture_mouth.glb',
  place_hush_gap: 'places/place_hush_gap.glb',
  place_hyperion_caved_shaft: 'places/place_hyperion_caved_shaft.glb',
  place_io_reach_wreck: 'places/place_io_reach_wreck.glb',
  place_nyx_false_gate: 'places/place_nyx_false_gate.glb',
  place_orcus_signal_plinth: 'places/place_orcus_signal_plinth.glb',
  place_phoebe_shard_sphere: 'places/place_phoebe_shard_sphere.glb',
  place_proteus_funnel: 'places/place_proteus_funnel.glb',
  place_rhea_slag_hauler: 'places/place_rhea_slag_hauler.glb',
  place_sedna_ringworld_arc: 'places/place_sedna_ringworld_arc.glb',
  place_triton_aperture_monolith: 'places/place_triton_aperture_monolith.glb',
});

export const POSTCARD_LANDMARK_RELEASE_URL_BY_ID = Object.freeze({
  place_haumea_fracture_mouth: 'assets/ships/release/parts/places/place_haumea_fracture_mouth.glb',
  place_hush_gap: 'assets/ships/release/parts/places/place_hush_gap.glb',
  place_hyperion_caved_shaft: 'assets/ships/release/parts/places/place_hyperion_caved_shaft.glb',
  place_io_reach_wreck: 'assets/ships/release/parts/places/place_io_reach_wreck.glb',
  place_nyx_false_gate: 'assets/ships/release/parts/places/place_nyx_false_gate.glb',
  place_orcus_signal_plinth: 'assets/ships/release/parts/places/place_orcus_signal_plinth.glb',
  place_phoebe_shard_sphere: 'assets/ships/release/parts/places/place_phoebe_shard_sphere.glb',
  place_proteus_funnel: 'assets/ships/release/parts/places/place_proteus_funnel.glb',
  place_rhea_slag_hauler: 'assets/ships/release/parts/places/place_rhea_slag_hauler.glb',
  place_sedna_ringworld_arc: 'assets/ships/release/parts/places/place_sedna_ringworld_arc.glb',
  place_triton_aperture_monolith: 'assets/ships/release/parts/places/place_triton_aperture_monolith.glb',
});

export const EVERYDAY_SPACE_KIT_PLACE_FILE_BY_ID = Object.freeze({
  ...Object.fromEntries(EVERYDAY_SPACE_KIT_LEGAL_MODELS.map((model) => [model.id, model.file])),
  ...POSTCARD_LANDMARK_PLACE_FILE_BY_ID,
});

export const EVERYDAY_SPACE_KIT_MODEL_BY_ID = Object.freeze(Object.fromEntries(
  EVERYDAY_SPACE_KIT_LEGAL_MODELS.map((model) => [model.id, model]),
));

export const EVERYDAY_SPACE_KIT_UNUSED_IDS = Object.freeze(
  EVERYDAY_SPACE_KIT_UNUSED_MODELS.map((model) => model.id),
);

export const EVERYDAY_SPACE_KIT_LEGAL_IDS = Object.freeze(
  EVERYDAY_SPACE_KIT_LEGAL_MODELS.map((model) => model.id),
);

export const EVERYDAY_SPACE_KIT_PROMOTED_IDS = Object.freeze(
  EVERYDAY_SPACE_KIT_PROMOTED_MODELS.map((model) => model.id),
);

export const EVERYDAY_SPACE_KIT_ORIGINAL_IDS = Object.freeze(
  EVERYDAY_SPACE_KIT_ORIGINAL_MODELS.map((model) => model.id),
);

// fh2-u-habitation-kit — twelve procedural habitation/garrison parts for places
// that are meant to be lived in or held: bunk rows, lit windows, guard posts,
// drying lines in a wreck. Neon clockwork (gear-tick lit edges, brass and
// gunmetal), never steam and never fantasy. These bodies are built
// procedurally by src/render/partsLibrary.js (like the alien_growth_/machine_
// families), so they carry NO GLB file and stay OUT of the 46-model legal
// pool above; the authored clusters below place them at the Switchyard crew
// shack, the Niner Bastion and two inhabited wrecks. Each part carries its
// colliderId and collision radius, which the dressing row and the built
// visual both stamp.
function habitationPart(id, family, anchor, label, radius) {
  return Object.freeze({
    id,
    stem: id.replace(/^place_/, ''),
    family,
    anchor,
    label,
    live: true,
    procedural: true,
    radius,
    colliderId: `habitation:${id.replace(/^place_hab_/, '')}`,
  });
}

// Radii 24-45 WU (fh2-u-habitation-kit fix round): the first pass used 6-14 WU
// and read as specks at play zoom. These spans (drawn ~1.5-1.9x radius wide)
// match the rock-interior kit's legibility bar. Every part carries an authored
// census skin row (src/data/modelTruthCensus.json, skin:place_hab_*) so the
// dressing spawn takes a real fixed physics body, not just a collider string.
export const HABITATION_KIT_MODELS = Object.freeze([
  habitationPart('place_hab_bunk_row', 'habitation', 'station', 'Bunk Row', 34),
  habitationPart('place_hab_window_strip', 'habitation', 'station', 'Lit Window Strip', 32),
  habitationPart('place_hab_gantry', 'garrison', 'station', 'Crew Gantry', 45),
  habitationPart('place_hab_guard_post', 'garrison', 'station', 'Guard Post', 28),
  habitationPart('place_hab_drying_line', 'habitation', 'wreck', 'Drying Line', 30),
  habitationPart('place_hab_cargo_cage', 'garrison', 'station', 'Cargo Cage', 34),
  habitationPart('place_hab_lamp_mast', 'civic', 'station', 'Lamp Mast', 24),
  habitationPart('place_hab_hatch_door', 'habitation', 'wreck', 'Hatch Door', 28),
  habitationPart('place_hab_hammock_net', 'habitation', 'wreck', 'Hammock Net', 28),
  habitationPart('place_hab_stair_gantry', 'garrison', 'station', 'Stair Gantry', 42),
  habitationPart('place_hab_notice_board', 'civic', 'station', 'Notice Board', 24),
  habitationPart('place_hab_heater_grille', 'habitation', 'wreck', 'Heater Grille', 26),
]);

export const HABITATION_KIT_MODEL_BY_ID = Object.freeze(Object.fromEntries(
  HABITATION_KIT_MODELS.map((model) => [model.id, model]),
));

export const HABITATION_KIT_IDS = Object.freeze(
  HABITATION_KIT_MODELS.map((model) => model.id),
);

export function isHabitationKitPlaceId(placeId) {
  return Object.prototype.hasOwnProperty.call(
    HABITATION_KIT_MODEL_BY_ID,
    String(placeId || ''),
  );
}

// fh2-u-rock-interior-kit — ten procedural manufactured-terrain parts for the
// inside of mined rock: cut bays, blast baffles, terraced cut faces, ore
// rails, lamp rows and shoring ribs. Neon clockwork (gear-tick lit edges,
// brass banding, gunmetal and cut rock), never steam and never fantasy.
// Procedural-only like the habitation kit: src/render/partsLibrary.js builds
// them, so they carry NO GLB and stay OUT of the 46-model legal pool. They
// are sized big (radius 42-55 WU, drawn spans 90-140 WU) so each part reads
// at the normal play camera. Each part carries its colliderId and collision
// radius, which the dressing row and the built visual both stamp, and an
// authored census skin row (src/data/modelTruthCensus.json, skin:place_rockint_*)
// so the dressing spawn takes a real fixed physics body, not just the string.
function rockInteriorPart(id, family, anchor, label, radius) {
  return Object.freeze({
    id,
    stem: id.replace(/^place_rockint_/, ''),
    family,
    anchor,
    label,
    live: true,
    procedural: true,
    radius,
    colliderId: `rockInterior:${id.replace(/^place_rockint_/, '')}`,
  });
}

export const ROCK_INTERIOR_KIT_MODELS = Object.freeze([
  rockInteriorPart('place_rockint_bay_frame', 'rockInterior', 'work', 'Cut Bay Frame', 55),
  rockInteriorPart('place_rockint_baffle_wall', 'rockInterior', 'work', 'Blast Baffle Wall', 48),
  rockInteriorPart('place_rockint_cut_face', 'rockInterior', 'work', 'Cut Face', 50),
  rockInteriorPart('place_rockint_rail_run', 'rockInterior', 'work', 'Ore Rail Run', 52),
  rockInteriorPart('place_rockint_lamp_row', 'rockInterior', 'work', 'Lamp Row', 44),
  rockInteriorPart('place_rockint_scaffold_deck', 'rockInterior', 'work', 'Scaffold Deck', 42),
  rockInteriorPart('place_rockint_crusher_bay', 'rockInterior', 'work', 'Crusher Bay', 46),
  rockInteriorPart('place_rockint_shaft_collar', 'rockInterior', 'work', 'Shaft Collar', 44),
  rockInteriorPart('place_rockint_conduit_run', 'rockInterior', 'work', 'Conduit Run', 46),
  rockInteriorPart('place_rockint_support_rib', 'rockInterior', 'work', 'Support Rib Arch', 48),
]);

export const ROCK_INTERIOR_KIT_MODEL_BY_ID = Object.freeze(Object.fromEntries(
  ROCK_INTERIOR_KIT_MODELS.map((model) => [model.id, model]),
));

export const ROCK_INTERIOR_KIT_IDS = Object.freeze(
  ROCK_INTERIOR_KIT_MODELS.map((model) => model.id),
);

export function isRockInteriorKitPlaceId(placeId) {
  return Object.prototype.hasOwnProperty.call(
    ROCK_INTERIOR_KIT_MODEL_BY_ID,
    String(placeId || ''),
  );
}

export function isEverydaySpaceKitPlaceId(placeId) {
  return Object.prototype.hasOwnProperty.call(
    EVERYDAY_SPACE_KIT_PLACE_FILE_BY_ID,
    String(placeId || ''),
  );
}

export function everydaySpaceKitFileForPlaceId(placeId) {
  return EVERYDAY_SPACE_KIT_PLACE_FILE_BY_ID[String(placeId || '')] || null;
}

// Still-panel checkpoint: these two Ceres IDs and two Tethys IDs must not appear
// as live placeIds (test/unused-model-live-wire.test.mjs).
const SECTOR_SKIP_IDS = Object.freeze({
  sector_ceres_belt: Object.freeze(['place_slurry_tank', 'place_sensor_mast']),
  sector_tethys_junction: Object.freeze(['place_transponder_gate', 'place_interdiction_buoy']),
});

const PALETTE_CLASS_BY_REF = new Map(Object.entries(SECTOR_PALETTE_CLASSES).map(([key, value]) => [value, key]));

/**
 * The colour class a sector dresses under. world.js keeps a private copy of this lookup until the
 * boss-record work lands; both read the same table, so they agree.
 */
export function kitPaletteClassOfSector(sectorId) {
  const sector = SECTOR_BY_ID.get(sectorId);
  if (!sector) return 'core';
  if (PALETTE_CLASS_BY_REF.has(sector.palette)) return PALETTE_CLASS_BY_REF.get(sector.palette);
  const p = sector.palette || {};
  for (const [key, value] of Object.entries(SECTOR_PALETTE_CLASSES)) {
    if (p.nebulaTint === value.nebulaTint && p.fog === value.fog) return key;
  }
  return 'core';
}

/** The existing asteroid rock body the rock-interior sites' authored rock
 *  masses reuse (fh2-u-rock-interior-kit fix round). Named in the loader pool
 *  for its two sectors the way Veil names its locker: an authored-only body
 *  the manifest must warm, never a random-picker identity. */
export const ROCK_INTERIOR_ROCK_MODEL = Object.freeze({
  id: 'place_asteroid_rock_a',
  radius: 330,
  file: 'places/place_asteroid_rock_a.glb',
});

/** Every kit model the sector's picker can choose from, in manifest order: the closed set the loader plans. */
export function everydaySpaceKitPoolForSector(sectorId) {
  const pool = allowedModels(sectorId, kitPaletteClassOfSector(sectorId));
  // Veil composes its authored research edge, including a locker that is not in the random pool.
  if (sectorId === VEIL_RESEARCH_EDGE_SECTOR_ID) {
    for (const model of VEIL_RESEARCH_EDGE_MODELS) if (!pool.some((entry) => entry.id === model.id)) pool.push(model);
  }
  // The rock-interior rock masses (Ceres driller face, Charon Nest berth)
  // reuse the asteroid rock body; it must decode with its sector, not at the
  // glass. The picker never chooses it: authored rows name it directly.
  if (sectorId === 'sector_ceres_belt' || sectorId === 'sector_charon_expanse') {
    if (!pool.some((entry) => entry.id === ROCK_INTERIOR_ROCK_MODEL.id)) pool.push(ROCK_INTERIOR_ROCK_MODEL);
  }
  return Object.freeze(pool);
}

function allowedModels(sectorId, paletteClass) {
  const skip = new Set(SECTOR_SKIP_IDS[sectorId] || []);
  const klass = String(paletteClass || 'belt');
  return EVERYDAY_SPACE_KIT_LEGAL_MODELS.filter((model) => {
    if (skip.has(model.id)) return false;
    if (klass === 'core') {
      return model.anchor === 'station' || model.anchor === 'lane' || model.anchor === 'wreck';
    }
    if (klass === 'belt') {
      return model.anchor === 'work' || model.anchor === 'station' || model.anchor === 'wreck';
    }
    if (klass === 'fringe') return true;
    if (klass === 'anomaly') {
      return model.anchor === 'work' || model.anchor === 'station' || model.anchor === 'wreck';
    }
    return true;
  });
}

function pickMany(rng, list, count) {
  const pool = list.slice();
  const out = [];
  while (pool.length && out.length < count) {
    const index = Math.floor(rng() * pool.length) % pool.length;
    out.push(pool.splice(index, 1)[0]);
  }
  return out;
}

function offsetFrom(origin, angle, distance) {
  return {
    x: origin.x + Math.cos(angle) * distance,
    z: origin.z + Math.sin(angle) * distance,
  };
}

// A new pilot's first straight burn, and the first lesson's rock and wreck on the side away from the
// station. These props are fixed: one left here stops the ship dead with W held.
const LAUNCH = Object.freeze({ behind: 40, ahead: 420, station: 28, lesson: 110 });

/** Does a prop here stand in the launch lane of `seat` ({ x, z, heading }), seen from the station at `site`? */
export function blocksLaunch(pos, radius, seat, site) {
  const c = Math.cos(seat.heading), s = Math.sin(seat.heading);
  const along = (p) => (p.x - seat.x) * c + (p.z - seat.z) * s;
  const across = (p) => (p.z - seat.z) * c - (p.x - seat.x) * s;
  const ahead = along(pos);
  const aside = across(pos) * (across(site) > 0 ? -1 : 1);
  return ahead > -LAUNCH.behind - radius && ahead < LAUNCH.ahead + radius
    && aside > -LAUNCH.station - radius && aside < LAUNCH.lesson + radius;
}

// A prop that would stand in the lane takes the same seat on the far side of its station. It costs no
// random draw, so every other prop stays where the seed put it.
function seatFrom(site, angle, distance, radius, seat) {
  const pos = offsetFrom(site, angle, distance);
  return seat && blocksLaunch(pos, radius, seat, site)
    ? { pos: offsetFrom(site, angle + Math.PI, distance), turn: Math.PI } : { pos, turn: 0 };
}

function asRow(model, pos, rot, anchor, anchorPos) {
  return Object.freeze({
    placeId: model.id,
    pos: Object.freeze({ x: pos.x, z: pos.z }),
    rot,
    name: model.label,
    radius: model.radius,
    anchor,
    anchorPos: Object.freeze({ x: anchorPos.x, z: anchorPos.z }),
    everydaySpaceKit: true,
  });
}

function finitePos(value) {
  return value
    && Number.isFinite(Number(value.x))
    && Number.isFinite(Number(value.z))
    ? { x: Number(value.x), z: Number(value.z) }
    : null;
}

// fh2-u-habitation-kit authored clusters. Station-anchored clusters translate
// from the one named live station (the overlook/den pattern); wreck clusters
// sit at fixed offsets from the named inhabited-wreck POI. No RNG is drawn:
// authored rows are identical on every visit and every seed.
const HABITATION_SWITCHYARD_ANCHOR = Object.freeze({
  stationId: 'station_tethys', x: 1050, z: 380,
});
// Between the switchyard's main loop (centre local 620,600, halfZ 80) and the
// spur loop (centre 620,915, halfZ 65): the crew shack row in the yard gap.
// Two tight rows in the loop gap (fix round: parts are 3-4x larger, centres
// kept just over the sum of neighbouring radii so the cluster reads as one
// settlement row, not scattered furniture). All nine parts stand here,
// stair_gantry included.
const HABITATION_SWITCHYARD_PROPS = Object.freeze([
  Object.freeze({ placeId: 'place_hab_bunk_row', x: 465, z: 750, rot: 0 }),
  Object.freeze({ placeId: 'place_hab_window_strip', x: 552, z: 742, rot: 0 }),
  Object.freeze({ placeId: 'place_hab_hatch_door', x: 632, z: 752, rot: 0 }),
  Object.freeze({ placeId: 'place_hab_heater_grille', x: 700, z: 745, rot: 0.4 }),
  Object.freeze({ placeId: 'place_hab_stair_gantry', x: 785, z: 760, rot: -0.2 }),
  Object.freeze({ placeId: 'place_hab_notice_board', x: 470, z: 815, rot: -0.3 }),
  Object.freeze({ placeId: 'place_hab_cargo_cage', x: 555, z: 820, rot: 0.2 }),
  Object.freeze({ placeId: 'place_hab_drying_line', x: 640, z: 810, rot: 1.2 }),
  Object.freeze({ placeId: 'place_hab_lamp_mast', x: 715, z: 820, rot: 0 }),
]);

// Niner Bastion berth: station_dione_customs authored local is the bastion
// berthLocal in sectorVisualProfiles; the garrison ring stands off it.
const HABITATION_NINER_ANCHOR = Object.freeze({
  stationId: 'station_dione_customs', x: -580, z: -980,
});
const HABITATION_NINER_PROPS = Object.freeze([
  Object.freeze({ placeId: 'place_hab_guard_post', x: -430, z: -860, rot: -0.4 }),
  Object.freeze({ placeId: 'place_hab_gantry', x: -375, z: -1030, rot: 0.3 }),
  Object.freeze({ placeId: 'place_hab_lamp_mast', x: -460, z: -750, rot: 0 }),
  Object.freeze({ placeId: 'place_hab_cargo_cage', x: -310, z: -880, rot: 0.15 }),
  Object.freeze({ placeId: 'place_hab_window_strip', x: -500, z: -1140, rot: 0 }),
  Object.freeze({ placeId: 'place_hab_notice_board', x: -340, z: -750, rot: -0.2 }),
  Object.freeze({ placeId: 'place_hab_bunk_row', x: -275, z: -1035, rot: 0.1 }),
  Object.freeze({ placeId: 'place_hab_stair_gantry', x: -240, z: -780, rot: 0.5 }),
]);

const HABITATION_WRECK_CLUSTERS = Object.freeze({
  poi_charon_tether_wreck: Object.freeze([
    Object.freeze({ placeId: 'place_hab_drying_line', dx: 60, dz: 30, rot: 0.7 }),
    Object.freeze({ placeId: 'place_hab_hammock_net', dx: 95, dz: -25, rot: -0.4 }),
    Object.freeze({ placeId: 'place_hab_hatch_door', dx: 40, dz: -70, rot: 1.1 }),
    Object.freeze({ placeId: 'place_hab_heater_grille', dx: 120, dz: 65, rot: 0.2 }),
    Object.freeze({ placeId: 'place_hab_lamp_mast', dx: -55, dz: 80, rot: 0 }),
  ]),
  poi_den_arch_a: Object.freeze([
    Object.freeze({ placeId: 'place_hab_bunk_row', dx: 80, dz: 10, rot: 0.3 }),
    Object.freeze({ placeId: 'place_hab_drying_line', dx: 45, dz: -75, rot: 1.0 }),
    Object.freeze({ placeId: 'place_hab_hammock_net', dx: 130, dz: -40, rot: -0.6 }),
    Object.freeze({ placeId: 'place_hab_hatch_door', dx: 20, dz: 85, rot: -0.9 }),
    Object.freeze({ placeId: 'place_hab_cargo_cage', dx: 125, dz: 85, rot: 0.15 }),
    Object.freeze({ placeId: 'place_hab_heater_grille', dx: -30, dz: -95, rot: 0.5 }),
  ]),
});

// fh2-u-rock-interior-kit fix round: the worked rock itself. One authored
// static rock mass per site built from the existing asteroid rock body
// (place_asteroid_rock_a, census-adopted skin, so the dressing spawn takes a
// real fixed skin body), set BEHIND the kit parts so the lit bay/lamp rows
// stand against dark rock with the mouths facing the ordinary approach:
// the Ceres massif shells the bay frame and cut face from the north-west;
// at the Nest berth a north wall stands behind the baffle wall and a south
// wall behind the rail run, flanking the berth (both centres well outside
// the visit's core clearance plus the rocks' measured silhouettes).
export const ROCK_INTERIOR_ROCK_SPECS = Object.freeze({
  sector_ceres_belt: Object.freeze([
    Object.freeze({ placeId: 'place_asteroid_rock_a', dx: -170, dz: -400, rot: 0.5, radius: 360, name: 'Worked Rock Face' }),
  ]),
  sector_charon_expanse: Object.freeze([
    Object.freeze({ placeId: 'place_asteroid_rock_a', dx: 360, dz: -420, rot: 0.9, radius: 330, name: 'Nest Berth Rock Wall' }),
    Object.freeze({ placeId: 'place_asteroid_rock_a', dx: -210, dz: 650, rot: 2.1, radius: 300, name: 'Nest Berth South Rock' }),
  ]),
});

/** True for an authored rock-interior rock-mass row (an everyday-kit row
 *  naming the existing asteroid rock at massif radius; belt/field rocks
 *  never carry the everyday-kit flag, so this cannot misread them). */
export function isRockInteriorRockRow(row) {
  return !!row
    && String(row.placeId || '') === 'place_asteroid_rock_a'
    && Number(row.radius) >= 300
    && row.everydaySpaceKit === true;
}

// fh2-u-rock-interior-kit authored clusters. The Ceres cluster stands in the
// worked face around the Abandoned Driller POI (poi_driller, the rig that bit
// down on a face it never cracked): terraced cut face, cut bay, baffle, rails
// and lamps — a made place in the rock, translated from that one named POI.
// The Charon cluster flanks the Nest berth (nestPosition, the nursery site in
// src/data/nestVisit.js): every centre sits at least 310 WU from the anchor,
// outside the visit's 200 WU core clearance plus the largest part radius, so
// the manufactured terrain can never obstruct the visit's own admission.
// No RNG is drawn: authored rows are identical on every visit and every seed.
const ROCK_INTERIOR_DRILLER_PROPS = Object.freeze([
  Object.freeze({ placeId: 'place_rockint_cut_face', dx: -270, dz: -130, rot: 0.35 }),
  Object.freeze({ placeId: 'place_rockint_bay_frame', dx: -70, dz: -280, rot: 0.1 }),
  Object.freeze({ placeId: 'place_rockint_baffle_wall', dx: 200, dz: -200, rot: -0.5 }),
  Object.freeze({ placeId: 'place_rockint_rail_run', dx: 70, dz: 260, rot: 1.35 }),
  Object.freeze({ placeId: 'place_rockint_lamp_row', dx: -250, dz: 150, rot: 0.2 }),
  Object.freeze({ placeId: 'place_rockint_scaffold_deck', dx: 260, dz: 90, rot: -0.3 }),
  Object.freeze({ placeId: 'place_rockint_crusher_bay', dx: -60, dz: 330, rot: 0.15 }),
  Object.freeze({ placeId: 'place_rockint_shaft_collar', dx: 330, dz: -60, rot: 0 }),
  Object.freeze({ placeId: 'place_rockint_conduit_run', dx: -340, dz: 30, rot: 0.9 }),
]);

// Nest berth flanks: baffles, a shoring rib and a cut bay around the nursery
// carrier's ground. Distances from the anchor are all >= 385 WU (see above).
const ROCK_INTERIOR_NEST_PROPS = Object.freeze([
  Object.freeze({ placeId: 'place_rockint_baffle_wall', dx: 340, dz: -180, rot: -0.4 }),
  Object.freeze({ placeId: 'place_rockint_support_rib', dx: 430, dz: 200, rot: 0.5 }),
  Object.freeze({ placeId: 'place_rockint_bay_frame', dx: -60, dz: -390, rot: 0.15 }),
  Object.freeze({ placeId: 'place_rockint_lamp_row', dx: 360, dz: 330, rot: -0.2 }),
  Object.freeze({ placeId: 'place_rockint_cut_face', dx: -390, dz: 250, rot: 0.8 }),
  Object.freeze({ placeId: 'place_rockint_rail_run', dx: -150, dz: 440, rot: 1.2 }),
  Object.freeze({ placeId: 'place_rockint_shaft_collar', dx: -440, dz: -90, rot: 0 }),
]);

function rockInteriorRowsFrom(origin, props) {
  return Object.freeze(props.map((prop) => asRow(
    ROCK_INTERIOR_KIT_MODEL_BY_ID[prop.placeId],
    { x: origin.x + prop.dx, z: origin.z + prop.dz },
    prop.rot, 'work', origin,
  )));
}

function rockInteriorRockRowsFrom(origin, specs) {
  return specs.map((spec) => asRow(
    { id: spec.placeId, label: spec.name, radius: spec.radius },
    { x: origin.x + spec.dx, z: origin.z + spec.dz },
    spec.rot, 'work', origin,
  ));
}

/**
 * The authored rock-interior rows for one sector, or [] when the sector has
 * no rock-interior site or its named anchor (the Ceres driller POI) is
 * missing. The Nest cluster anchors on the visit's own published position.
 */
export function rockInteriorKitRowsForSector(sectorId, anchors = {}) {
  if (sectorId === 'sector_ceres_belt') {
    const origin = habitationPoiPos(anchors, 'poi_driller');
    return origin
      ? Object.freeze([
        ...rockInteriorRowsFrom(origin, ROCK_INTERIOR_DRILLER_PROPS),
        ...rockInteriorRockRowsFrom(origin, ROCK_INTERIOR_ROCK_SPECS[sectorId]),
      ])
      : Object.freeze([]);
  }
  if (sectorId === 'sector_charon_expanse') {
    const origin = nestPosition();
    if (!origin || !Number.isFinite(origin.x) || !Number.isFinite(origin.z)) return Object.freeze([]);
    return Object.freeze([
      ...rockInteriorRowsFrom(origin, ROCK_INTERIOR_NEST_PROPS),
      ...rockInteriorRockRowsFrom(origin, ROCK_INTERIOR_ROCK_SPECS[sectorId]),
    ]);
  }
  return Object.freeze([]);
}

function uniqueHabitationStation(anchors, stationId) {
  const matches = (anchors.stations || []).filter((row) => (row?.stationId || row?.id) === stationId);
  if (matches.length !== 1) return null;
  return finitePos(matches[0].pos);
}

function habitationPoiPos(anchors, poiId) {
  const rows = [...(anchors.wrecks || []), ...(anchors.pois || [])];
  for (const row of rows) {
    if ((row?.poiId || row?.id) !== poiId) continue;
    const pos = finitePos(row && (row.pos || row.center));
    if (pos) return pos;
  }
  return null;
}

function habitationStationRows(anchor, props, origin) {
  const dx = origin.x - anchor.x;
  const dz = origin.z - anchor.z;
  return props.map((prop) => asRow(
    HABITATION_KIT_MODEL_BY_ID[prop.placeId],
    { x: prop.x + dx, z: prop.z + dz },
    prop.rot, 'station', origin,
  ));
}

/**
 * The authored habitation rows for one sector, or [] when the sector has no
 * habitation cluster or its named anchor is missing/ambiguous. Placement data
 * already authored elsewhere: switchyard loops (environmentalMachinery.js /
 * sectorAnchors.js), Niner Bastion berth (sectorVisualProfiles.js /
 * frontierRegions/south.js), the Charon hab-pod and Pallas den hulks
 * (sectors.js POIs).
 */
export function habitationKitRowsForSector(sectorId, anchors = {}) {
  if (sectorId === 'sector_tethys_junction') {
    const origin = uniqueHabitationStation(anchors, HABITATION_SWITCHYARD_ANCHOR.stationId);
    return origin
      ? Object.freeze(habitationStationRows(HABITATION_SWITCHYARD_ANCHOR, HABITATION_SWITCHYARD_PROPS, origin))
      : Object.freeze([]);
  }
  if (sectorId === 'sector_dione_lane') {
    const origin = uniqueHabitationStation(anchors, HABITATION_NINER_ANCHOR.stationId);
    return origin
      ? Object.freeze(habitationStationRows(HABITATION_NINER_ANCHOR, HABITATION_NINER_PROPS, origin))
      : Object.freeze([]);
  }
  const poiId = sectorId === 'sector_charon_expanse' ? 'poi_charon_tether_wreck'
    : sectorId === 'sector_pallas_drift' ? 'poi_den_arch_a'
    : null;
  if (!poiId) return Object.freeze([]);
  const origin = habitationPoiPos(anchors, poiId);
  if (!origin) return Object.freeze([]);
  return Object.freeze(HABITATION_WRECK_CLUSTERS[poiId].map((prop) => asRow(
    HABITATION_KIT_MODEL_BY_ID[prop.placeId],
    { x: origin.x + prop.dx, z: origin.z + prop.dz },
    prop.rot, 'wreck', origin,
  )));
}

// Proteus's existing Den work gets a small western service margin instead of
// random kit scatter. This is dressing, not a berth, cache clue or safe zone.
// The runner/picket keep their real routes clear of this margin; the seam crew
// and hauler remain at the distant field, not invented visitors to the Den.
export const PROTEUS_DEN_WORKING_MARGIN = Object.freeze({
  stationId: 'station_proteus',
  stationPos: Object.freeze({ x: -640, z: 520 }),
  // Outer authoring references only, not a promise of shared camera visibility.
  // No navigation target, trigger or sanctuary.
  stop: Object.freeze({ x: -850, z: 600, clearRadius: 36 }),
  pass: Object.freeze([
    Object.freeze({ x: -1025, z: 470 }), Object.freeze({ x: -850, z: 470 }),
    Object.freeze({ x: -850, z: 600 }), Object.freeze({ x: -850, z: 730 }),
    Object.freeze({ x: -1025, z: 730 }),
  ]),
  props: Object.freeze([
    Object.freeze({ placeId: 'place_illicit_transfer_frame', x: -750, z: 460, rot: 0 }),
    Object.freeze({ placeId: 'place_parts_rack', x: -770, z: 476, rot: Math.PI / 2 }),
    Object.freeze({ placeId: 'place_power_skid_patched', x: -770, z: 444, rot: 0 }),
  ]),
});

function proteusDenWorkingMargin(sectorId, anchors, models) {
  if (sectorId !== 'sector_proteus_well') return null;
  const spec = PROTEUS_DEN_WORKING_MARGIN;
  const matches = (anchors.stations || []).filter((row) => row?.stationId === spec.stationId);
  if (matches.length !== 1) return null;
  const origin = matches[0].pos;
  if (!origin || !Number.isFinite(origin.x) || !Number.isFinite(origin.z)) return null;
  const chosen = spec.props.map((prop) => models.find((model) => model.id === prop.placeId));
  if (chosen.some((model) => !model)) return null;
  const dx = origin.x - spec.stationPos.x;
  const dz = origin.z - spec.stationPos.z;
  return Object.freeze(spec.props.map((prop, i) =>
    asRow(chosen[i], { x: prop.x + dx, z: prop.z + dz }, prop.rot, 'station', origin)));
}

/**
 * Deterministic kit dressing for one sector. `rng` must be the dedicated
 * everydaySpaceKit stream — never the world dressing/combat stream.
 */
export function everydaySpaceKitDressingForSector(sectorId, paletteClass, rng, anchors = {}) {
  const klass = String(paletteClass || 'belt');
  const cap = klass === 'core'
    ? EVERYDAY_SPACE_KIT_MAX_CORE_PER_SECTOR
    : EVERYDAY_SPACE_KIT_MAX_PER_SECTOR;
  const models = allowedModels(sectorId, klass);
  const denMargin = proteusDenWorkingMargin(sectorId, anchors, models);
  if (denMargin) return denMargin;
  // Compose the real Archive POI, never the separate Free Frontier station.
  const fieldLab = tritonFieldLabDressingForSector(sectorId, anchors);
  if (fieldLab) return fieldLab;
  // Veil composes existing occupational/kit stock through this same placement
  // owner. Its authored-only locker is not a forty-seventh random-kit model.
  const researchEdge = veilResearchEdgeForSector(sectorId, anchors);
  if (researchEdge) return researchEdge;
  // fh2-u-habitation-kit: authored lived-in clusters (switchyard crew shack,
  // Niner Bastion, two inhabited wrecks) ride this same dressing owner on top
  // of each sector's composed/picker rows. They draw no RNG.
  const habitationRows = habitationKitRowsForSector(sectorId, anchors);
  // fh2-u-rock-interior-kit: manufactured terrain inside mined rock (the
  // Ceres driller face, the Nest berth flanks) rides the same owner, on top
  // of the picker bound, drawing no RNG.
  const rockInteriorRows = rockInteriorKitRowsForSector(sectorId, anchors);
  // A place, not four more props: Tethys spends its existing core-kit allocation
  // on two readable pull-offs beside the log yard. The world owner still handles
  // placement, measured skins and residency. Other sectors retain their picker.
  const overlook = tethysWatchOverlookForSector(sectorId, anchors);
  if (overlook) {
    const overlookRows = overlook.slice(0, cap).map((prop) => {
      const model = models.find((entry) => entry.id === prop.placeId);
      return asRow({ ...model, label: prop.name }, prop.pos, prop.rot, 'station', prop.anchorPos);
    });
    return Object.freeze([...overlookRows, ...habitationRows, ...rockInteriorRows]);
  }
  const stations = (anchors.stations || []).map((row) => finitePos(row && (row.pos || row))).filter(Boolean);
  const gates = (anchors.gates || []).map((row) => finitePos(row && (row.pos || row))).filter(Boolean);
  const fields = (anchors.fields || []).map((row) => finitePos(row && (row.center || row.pos || row))).filter(Boolean);
  const wrecks = (anchors.wrecks || [])
    .filter((row) => {
      const id = String((row && (row.poiId || row.id)) || '');
      return !/lane_pin|tally|claim_mark|locker|ash_pin|whistle/.test(id);
    })
    .map((row) => finitePos(row && (row.pos || row)))
    .filter(Boolean);

  const stationPool = models.filter((model) => model.anchor === 'station');
  const lanePool = models.filter((model) => model.anchor === 'lane');
  const workPool = models.filter((model) => model.anchor === 'work');
  const wreckPool = models.filter((model) => model.anchor === 'wreck');

  const wanted = [];
  if (stations.length && stationPool.length) wanted.push({ kind: 'station', pool: stationPool, sites: stations, dist: () => 90 + rng() * 80 });
  if (gates.length && lanePool.length) wanted.push({ kind: 'lane', pool: lanePool, sites: gates, dist: () => 85 + rng() * 55 });
  if (fields.length && workPool.length) wanted.push({ kind: 'work', pool: workPool, sites: fields, dist: () => 190 + rng() * 90 });
  if (wrecks.length && wreckPool.length) wanted.push({ kind: 'wreck', pool: wreckPool, sites: wrecks, dist: () => 70 + rng() * 80 });
  if (!wanted.length) return Object.freeze([...habitationRows, ...rockInteriorRows]);

  const used = new Set();
  const rows = [];
  const perKind = Math.max(1, Math.floor(cap / wanted.length));
  for (const slot of wanted) {
    const take = Math.min(perKind, slot.pool.length, cap - rows.length);
    const chosen = pickMany(rng, slot.pool.filter((model) => !used.has(model.id)), take);
    for (let i = 0; i < chosen.length; i += 1) {
      const model = chosen[i];
      used.add(model.id);
      const site = slot.sites[i % slot.sites.length];
      const ang = rng() * Math.PI * 2;
      const { pos, turn } = seatFrom(site, ang, slot.dist(), model.radius, anchors.openingSeat);
      rows.push(asRow(model, pos, ang + turn + Math.PI * 0.5, slot.kind, site));
    }
  }

  if (rows.length < cap) {
    const leftover = models.filter((model) => !used.has(model.id));
    const extraSites = stations[0] || gates[0] || fields[0] || wrecks[0];
    if (leftover.length && extraSites) {
      const more = pickMany(rng, leftover, cap - rows.length);
      for (let i = 0; i < more.length; i += 1) {
        const model = more[i];
        const site = (model.anchor === 'lane' && gates[0])
          || (model.anchor === 'work' && fields[0])
          || (model.anchor === 'wreck' && wrecks[0])
          || extraSites;
        const ang = rng() * Math.PI * 2;
        const dist = model.anchor === 'work' ? 210 + rng() * 70
          : (model.anchor === 'wreck' ? 90 + rng() * 70 : 100 + rng() * 70);
        const { pos, turn } = seatFrom(site, ang, dist, model.radius, anchors.openingSeat);
        rows.push(asRow(model, pos, ang + turn, model.anchor, site));
      }
    }
  }

  return Object.freeze([...habitationRows, ...rows.slice(0, cap), ...rockInteriorRows]);
}

