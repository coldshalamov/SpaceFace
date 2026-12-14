// Canonical fresh-run system reset order. Keeping this outside main.js makes the real New Game
// transition directly testable and prevents additive systems from depending on imaginary events.
export const FRESH_RUN_SYSTEMS = Object.freeze([
  // runSession first: New Game must clear the run envelope before any content owner rebuilds.
  // Keeping this on FRESH_RUN_SYSTEMS makes that transition directly testable (the purpose of this file).
  'runSession',
  'input',
  'heroManeuvers',
  'swarmFortify',
  // survivalWave holds the previous run's wave cohort and budget owners. Clear it with the
  // envelope, before spawnBudget wipes the ledger it reserved from.
  'survivalWave',
  // survivalArena holds the room it installed for the last wave; New Game must clear it.
  'survivalArena',
  'survivalRewards',
  'survivalDraft',
  'survivalResults',
  // Clear the global live-ship ledger before world or any content owner rematerializes a fresh run.
  'spawnBudget',
  // Release old lawful response claims and attacker identities before their NPC jobs are discarded.
  'lawSecurity',
  // Clear virtual jobs before world or traffic can rematerialize a same-worldRecordId actor.
  'npcJobsRuntime',
  // Clear durable extraction records before world entry replans authored salvage sources.
  'salvage',
  // PORT-PRO-FIVE: a settled SWITCHBACK raid must not survive New Game.
  'convoyRaid',
  // TOWJAW's cage/boss ownership is run-scoped; a finished or live fight cannot
  // carry its bindings into a fresh run.
  'towjaw',
  // PORT-PRO-FIVE BLACKBOX RUNS: the wreck ledger/custody is run-scoped; an
  // accepted or spent site must not leak into a fresh run.
  'derelictExpedition',
  // PORT-PRO-FIVE GLASSWAKE: an active or banked storm run cannot survive New Game.
  'stormChase',
  'kineticCatalysts',
  // Encounter-cover placement and spin use a private per-run stream. Reset it before
  // world/encounter owners can rematerialize content on a retained New Game instance.
  'terrainAnchors',
  // Lane carriers are ephemeral exact-life bindings, not durable numeric entity IDs.
  'travelLanes',
  // Ambient contract scheduling is run-local even when no hunter currently exists.
  'bountyHunt',
  // The Line's tonnage ledger and any held-target strain state are run-scoped: a fresh
  // run starts at class I with no winch heat and no held body.
  'lineProgression',
  // Bloom tide, Slow Gray index and audit gates are run-scoped. Clear them before world entry.
  'worldPressure',
  'world',
  'livingPoiBehaviors',
  'reactiveMatter', 'spectrum', 'orbitalGallery', 'kineticLeague', 'mercyService', 'wreckCourt',
  'regionalEcology',
  'factions',
  'economy',
  'automation',
  'intervention',
  'sectorSim',
  'missions',
  'postEndingReplay',
  'aiEncounter',
  'crafting',
  'traffic',
  'drill',
  'claims',
  'beacons',
  'aceMemory',
  'lossLedger',
  'factionPresence',
  'titles',
  'fragileCargo',
  'fieldDepletion',
  'wingMorale',
  'lossInvestigation',
  'careerContracts',
  // Clear saved progress before the retained branches reset their local state.
  'careerLadders', 'liveCareerLadderBranches',
  'cloak',
  // Scanner pulse cooldown keys on absolute simTime and signal investigation state persists
  // on state.signalInvestigation — both must clear before the fresh run's clock restarts.
  'scanner',
  'scanReveal', // Recognition and chart receipts belong to this run, not the retained instance.
  'latchNine', 'scissorwake',
  'tallyThree', 'lastShift', 'lastShiftPrompt',
  'redKite', 'redKitePrompt', 'sableVenn',
  'ilexArk', 'ilexArkPrompt',
  'kilnback',
  'mothlight', 'mothlightPrompt',
  'palletJack', 'palletJackPrompt',
  'secondRinse',
  'towlineTable', 'towlineTablePrompt',
  'shipbreakingYard', 'shipbreakingYardBrowser', 'salvageTender', 'salvageTenderPrompt', 'industrialDisasters', 'rigWorkshop',
  // Counterweight Circuit records/attempts are run-scoped world state; a fresh
  // run retires its owned bodies and clears the section before rematerializing.
  'counterweightCircuit', 'counterweightCircuitPrompt', 'breakwaterSpur', 'breakwaterSpurPrompt',
  'cinderglassJob', 'cinderglassJobPrompt',
  'borrowedSun', 'borrowedSunPrompt',
  'borrowedVoice', 'borrowedVoicePrompt',
  'salvageOutfits', 'salvageOutfitsPrompt',
  // Bark receipts/suppression are keyed per entity id and per run; a fresh run must not
  // inherit the previous run's said-latches on recycled ids.
  'barkDirector',
  // Session-scoped advisory watches hold per-entry latches keyed on entity ids that New Game
  // recycles — a stale latch could suppress the first legitimate bark of the next run.
  'noFireAdvisory',
  'hazardHints',
]);

export function resetFreshRunSystems(registry, options = {}) {
  if (!registry || typeof registry.get !== 'function') return true;
  const afterEach = typeof options.afterEach === 'function' ? options.afterEach : null;
  for (const name of FRESH_RUN_SYSTEMS) {
    const system = registry.get(name);
    if (system && typeof system.newGame === 'function') {
      if (options.swarmBoot && (name === 'world' || name === 'missions')) system.newGame({ campaign: false });
      else system.newGame();
    }
    if (afterEach && afterEach(name, system) === false) return false;
  }
  return true;
}
