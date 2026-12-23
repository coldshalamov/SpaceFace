// src/data/newGameDefaults.js – canonical new-game starting state.
// All IDs use canonical prefixes per ARCHITECTURE §0.4.
// Pure data; the Swarm power table is imported so the door and the sim read one source.
import { SWARM_STARTER_PROFILES } from './swarmStarterProfiles.js';

export const NEW_GAME = {
  credits: 5000,
  shipId: 'ship_kestrel',
  // Must match the starter Kestrel's derived cargo cap (no cargo modules in the default
  // fit): live capVolume syncs from derived stats, so a stale constant here silently models
  // the wrong hold in benchmarks and corrupt-save fallbacks.
  cargoCapacity: 250,
  startingSectorId: 'sector_helios_prime',

  // Starting reputation per faction (ARCHITECTURE §3.10).
  factionRep: {
    faction_scn:   0,
    faction_mts:   0,
    faction_dmc:   0,
    faction_reach: -50,
    faction_quiet: 0,
    faction_vael:  -120,
    faction_free:  40,
    faction_choir: 0,
  },

  // Starting equipment fitted to ship_kestrel.
  fittedModules: [
    'wpn_pulse_laser_s',   // weapon slot S (starter gun, visible in loadout)
    'mod_mining_laser_s',   // mining slot S (starter laser, price 0)
    'mod_engine_ion_m',     // engine slot M
    'mod_shield_booster_s',  // shield slot S — the balanced starter's real first shield
    'mod_drill_amp',        // utility slot S — the hitch's cut; the other two hulls do not carry it
  ],

  // Starting cargo.
  cargo: [],

  // Story beat FSM initial state.
  storyBeat: 0,

  // Tech research state – all locked.
  researchedNodes: [],

  // Research points.
  researchPoints: 0,

  // Salvage rights — stunt-paid claim currency; redeemed at Pitborn yards.
  salvageRights: 0,

  // Automation assets.
  drones: [],
  traders: [],
  outposts: [],

  // Visited sectors.
  visitedSectors: ['sector_helios_prime'],

  // Discovered POIs.
  discoveredPOIs: [],
};

// ---- PQ-156.00 three starters ------------------------------------------------------
// Three ways to wake up. Each starter is a hull, a fit, and a first-ten-minutes bias —
// a starting point, never a class lock: any hull can buy and fit the game's normal
// modules and verbs later, and nothing here restricts a refit.
//
// `fittedModules` follows the NEW_GAME.fittedModules convention: an ordered default-fit
// id list that src/systems/ships.js fittingsFromDefaultModules resolves into real slots,
// silently dropping unknown or illegal ids. The pq-156 regression test asserts every
// listed id survives resolution on its hull so a typo never ships as a missing module.
export const NEW_GAME_STARTERS = Object.freeze([
  Object.freeze({
    id: 'starter_hitch',
    shipId: 'ship_kestrel',
    swarmProfile: SWARM_STARTER_PROFILES.ship_kestrel,
    name: 'Hitch',
    tag: 'Pickpocket',
    blurb: 'Strong Rope. Catch something heavy and it flings you round it. Easy to fly.',
    // TRAITS-UI-1: the one-line strength/weakness under the six trait bars on both doors.
    summary: 'Best winch flying. One small gun.',
    line: 'A small frame built round a winch too big for it. Forgiving helm, a real shield, and room for salvage, mining, or a first dogfight. The deck plate under the pilot seat is replacement stock — the first one went out with the crew before yours.',
    fittedModules: Object.freeze(NEW_GAME.fittedModules.slice()),
  }),
  Object.freeze({
    id: 'starter_mule',
    shipId: 'ship_mule',
    swarmProfile: SWARM_STARTER_PROFILES.ship_mule,
    name: 'Mule',
    tag: 'Juggernaut',
    blurb: 'Boost into a pack and its bow throws ships into their friends. Heavy ones stop it cold. Slow to turn.',
    summary: 'Its bow throws ships. Slow to turn.',
    line: 'A heavy armored starter with a ram plate, a hard bow dash, and enough mass to hold a line through the first brawl. It answers late and arrives all at once. The bow plate is second-hand — the original is still on someone else’s hull.',
    fittedModules: Object.freeze([
      'wpn_autocannon_s',     // weapon slot S (front) — the shove gun
      'mod_shield_booster_s', // shield slot M (S def, S fits M)
      'mod_engine_ion_m',     // engine slot M
      'mod_cargo_pod_m',      // cargo slot M
      'mod_ram_plate',        // utility slot S — the ram
    ]),
  }),
  Object.freeze({
    id: 'starter_wasp',
    shipId: 'ship_wasp',
    swarmProfile: SWARM_STARTER_PROFILES.ship_wasp,
    name: 'Shiv',
    tag: 'Light',
    blurb: 'Fast light fighter. Boost locks your course, so you can fly past and shoot backwards. Easy to hurt.',
    summary: 'Fastest, can’t take a hit.',
    line: 'A light strike frame with rapid acceleration, a short dash clock, and very little plating. Built for pilots who win by not being there when the answer arrives.',
    fittedModules: Object.freeze([
      'wpn_pulse_laser_s',    // weapon slot S (front)
      'wpn_pulse_laser_s',    // second weapon slot S (front) — fragile, but it bites
      'mod_shield_liner_s',   // shield slot M (S def, S fits M) — thin on purpose
      'mod_engine_ion_m',     // engine slot M
      'mod_ram_plate',        // utility slot S — the Shiv's first job is a ram, so the plate is aboard
    ]),
  }),
]);

export const DEFAULT_STARTER_ID = 'starter_hitch';
const NEW_GAME_STARTER_BY_ID = new Map(NEW_GAME_STARTERS.map((starter) => [starter.id, starter]));

/** The catalog entry for a starter id, or null when the id is absent or unknown. */
export function starterById(id) {
  return NEW_GAME_STARTER_BY_ID.get(id) || null;
}

/** The starter a `game:new` payload asks for (opts.starter). Absent or unknown ids mean
 *  "no pick": return null so the caller keeps the legacy NEW_GAME defaults untouched. */
export function resolveNewGameStarter(opts) {
  return starterById(opts && typeof opts === 'object' ? opts.starter : null);
}
