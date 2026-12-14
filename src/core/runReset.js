import { PRODUCTION_INIT_ORDER } from '../sim/schedule.js';

// Only dependencies need a reset rank. All other owners follow schedule order, including
// event-only systems. Resolve newGame on the live factory instances, never on a second
// table constructed in core (or on a factory alias such as v2Flavor).
const resetFirst = [
  'runSession', // Clear the envelope before any content owner rebuilds.
  // Reset witnesses before startup events and abandon paid work before the hull changes.
  'mail', 'worldClock', 'stationServices',
  'input', 'heroManeuvers', 'swarmFortify',
  // Release wave cohorts before wiping their reservations.
  'survivalWave', 'survivalArena', 'survivalRewards', 'survivalDraft', 'survivalResults', 'spawnBudget',
  // Release response claims before deleting their virtual jobs. Clear durable ownership,
  // encounter streams and old entity bindings before the world can rematerialize them.
  'lawSecurity', 'npcJobsRuntime', 'salvage', 'convoyRaid', 'towjaw', 'derelictExpedition',
  'stormChase', 'kineticCatalysts', 'terrainAnchors', 'travelLanes', 'bountyHunt',
  'lineProgression', 'worldPressure', 'world',
  // Ecology reads the new sector catalog. Factions and markets build on that world.
  'regionalEcology', 'factions', 'economy',
];
const rank = new Map(resetFirst.map((id, index) => [id, index]));
const separateBootSteps = new Set([
  'ships', // runNewGameSimBoot installs the chosen starter after game:newGame.
  'aftermathWrecks', // game:newGame increments the wreck run token exactly once.
]);

// Candidate ids, including systems that a particular lane may omit. The schedule gives
// each factory one canonical id, even when the registry also accepts its exported name.
export const FRESH_RUN_SYSTEMS = Object.freeze(PRODUCTION_INIT_ORDER
  .filter(id => !separateBootSteps.has(id))
  .sort((a, b) => (rank.get(a) ?? rank.size) - (rank.get(b) ?? rank.size)));

// A retained system's next scan may belong to a later timeline. A real cooldown
// can never have more than its entire interval remaining.
export function isScanDue(now, nextAt, interval) {
  return !(now < nextAt && nextAt - now <= interval);
}

export function resetFreshRunSystems(registry, options = {}) {
  if (!registry || typeof registry.get !== 'function') return true;
  const afterEach = typeof options.afterEach === 'function' ? options.afterEach : null;
  for (const name of FRESH_RUN_SYSTEMS) {
    const system = registry.get(name);
    if (typeof system?.newGame !== 'function') continue;
    if (options.swarmBoot && (name === 'world' || name === 'missions')) system.newGame({ campaign: false });
    else system.newGame();
    if (afterEach && afterEach(name, system) === false) return false;
  }
  return true;
}
