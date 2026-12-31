// Both runtime lanes are built from these declarations. Keep this file free of imports.
// After changing a binding run node scripts/generate-system-bindings.mjs for raw ESM hosts.
// The release build generates the same static imports before walking the player graph.

/** Combat-island clocks. Table stays 60 Hz; calendar is 1–2 Hz; glass never catch-up. */
export const SYSTEM_CLOCK = Object.freeze({
  TABLE: 'table',
  NEAR: 'near',
  CALENDAR: 'calendar',
  GLASS: 'glass',
});

/** 2 Hz on the 60 Hz step. Tick 0 always runs so short lab boots still initialize calendar state. */
export const CALENDAR_CLOCK_PERIOD_TICKS = 30;

/**
 * The 2 Hz calendar pass is straddled across three cohort ticks — tick%30 ∈ {0,10,20} — so
 * the ~46 calendar owners do not all land on the same step (measured 8.11 ms step max vs
 * 2.49 ms p50). Each system still runs once per 30-tick period; cohort assignment is the
 * system's index in CALENDAR_CLOCK_IDS % 3, stable across hosts and profiles.
 *
 * Within a cohort the load is further spread across the cohort's 10-tick window: each owner
 * fires on `cohort*stride + subPhase`, where subPhase round-robins 1..stride-1 over the
 * cohort's non-anchored members in list order. A ~15-owner cohort step lands as ~1–2 owners
 * per tick instead of one spike.
 */
export const CALENDAR_CLOCK_COHORTS = 3;
export const CALENDAR_CLOCK_COHORT_STRIDE = CALENDAR_CLOCK_PERIOD_TICKS / CALENDAR_CLOCK_COHORTS;

/**
 * E3 — Simulation execution modes and mode-scoped system scheduling.
 * Every id in PRODUCTION_UPDATE_ORDER carries an explicit mode scope declaration.
 * validateSystemModeDeclarations() verifies complete coverage.
 *
 * FLIGHT, SWARM and YARD are scheduling scopes. DOCKED is the only frozen-world label:
 * presentationFreeze owns it, so no queue is dispatched while it holds. A live shipbreaking yard
 * job is NOT frozen - the player is towing and working there - so YARD gets the flight-equivalent
 * queue (everything except SWARM-only systems). An unrecognised mode resolves UNKNOWN and
 * dispatches nothing: unknown input must fail closed, never fall back to the full unscoped set.
 */
export const SIM_MODE = Object.freeze({
  FLIGHT: 'flight',
  SWARM: 'swarm',
  UNSCOPED: 'unscoped',
  // Resolved for state labelling and skip decisions only. Deliberately absent from
  // ALL_SIM_MODES: a frozen step runs the hidden keepalive services, not a system queue.
  DOCKED: 'docked',
  YARD: 'shipbreakingYard',
  // Fail-closed label for an unrecognised state.mode. Never in ALL_SIM_MODES, so it has no
  // pre-built partition and dispatches an empty queue.
  UNKNOWN: 'unknown',
});

/** Scopes a queue can be dispatched for. A frozen label (DOCKED) is not one. */
export const ALL_SIM_MODES = Object.freeze([
  SIM_MODE.FLIGHT,
  SIM_MODE.SWARM,
  SIM_MODE.YARD,
]);


const ALL = ALL_SIM_MODES;
// A listener passes this as { modes: ADVENTURE } when an arena run's events mean nothing to it.
export const ADVENTURE = Object.freeze([SIM_MODE.FLIGHT, SIM_MODE.YARD]);
const SWARM = Object.freeze([SIM_MODE.SWARM]);

// A row's position is its update slot. Its independent init rank orders subscriptions,
// including event-only owners. Leave gaps for insertion. Calendar rank pins the stagger
// separately from either order. Period and phase are in fixed 60 Hz simulation ticks.
function tick(modes, clock, period, phase, rank = -1) {
  return { modes, clock, period, phase, rank, reads: [], writes: [] };
}
function table(modes, period = 1, phase = 0) { return tick(modes, SYSTEM_CLOCK.TABLE, period, phase); }
function near(modes, period = 1, phase = 0) { return tick(modes, SYSTEM_CLOCK.NEAR, period, phase); }
function glass(modes) { return tick(modes, SYSTEM_CLOCK.GLASS, 1, 0); }
function calendar(modes, rank) { return tick(modes, SYSTEM_CLOCK.CALENDAR, CALENDAR_CLOCK_PERIOD_TICKS, 0, rank); }

// Keep collision and status work on the owning tick. Only the named scans
// receive a slower elapsed step. Period and phase use the same 60 Hz clock.
function scans(owner, ...parts) {
  owner.scans = Object.freeze(parts.map(([key, period, phase]) => Object.freeze({ key, period, phase })));
  return owner;
}

const BROWSER_PROMPT = Object.freeze({ nodeSafe: false, phase: 'platform', capability: 'hud' });
const DECK_PROMPT = Object.freeze({ nodeSafe: true, phase: 'platform', capability: 'hud' });
const CORE = Object.freeze({ nodeSafe: true, phase: 'core', capability: 'core' });
const AI = Object.freeze({ nodeSafe: true, phase: 'sim', capability: 'ai', slot: true });
const FLIGHT = Object.freeze({ nodeSafe: true, phase: 'sim', capability: 'flight', slot: true });
const RENDER = Object.freeze({ nodeSafe: false, phase: 'render', capability: 'presentation' });
const PLATFORM = Object.freeze({ nodeSafe: false, phase: 'platform', capability: 'presentation' });
const OCCUPATION = Object.freeze({ nodeSafe: true, phase: 'sim', capability: 'occupation' });
const HUD = Object.freeze({ nodeSafe: true, phase: 'sim', capability: 'hud', domGuarded: true });
const RUN = Object.freeze({ nodeSafe: true, phase: 'sim', capability: 'run' });
const VOICE = Object.freeze({ nodeSafe: true, phase: 'sim', capability: 'voice' });
const PERSISTENCE = Object.freeze({ nodeSafe: true, phase: 'sim', capability: 'persistence' });
const GAMEPLAY = Object.freeze({ nodeSafe: true, phase: 'sim', capability: 'gameplay' });

// Event scope is independent of update scope. For example an Adventure ticker may
// still listen for Swarm kills to settle a shared ledger. Unscoped listeners use null.
const eventScopes = new Map([ALL, ADVENTURE, SWARM].map(modes => [modes, Object.freeze(new Set(modes))]));

// `optional` marks an owner whose update only records or announces, so a turn cut short leaves the
// world whole: the stepper reports a throw there and flies on. The kills, pay and drops these owners
// settle arrive as events, and the event bus already contains those. Every other throw ends the run,
// because a half-finished gameplay update cannot be trusted.
function system(initRank, id, update, {
  cap = GAMEPLAY, events = null, setup = events, shared = false, idle = null, optional = false, platformRank = null,
  registryName = id, aliases = [],
  module = '../systems/' + id + '.js', exportName = id, factory, deferred = false, clone = false, args = null,
} = {}) {
  // Node-safe deck adapters and DOM-guarded HUDs still belong exclusively to main.
  const lane = !cap.nodeSafe || cap.phase === 'platform' || cap.domGuarded ? 'presentation' : 'worker';
  const binding = Object.freeze({
    module, exportName: factory || exportName, kind: deferred ? 'deferred' : factory ? 'factory' : clone ? 'clone' : 'singleton', args,
  });
  if (events && !eventScopes.has(events)) throw new Error('Unknown event scope for ' + id);
  return Object.freeze({
    // Shared also covers modules imported for helpers by the opposite door.
    // Setup belongs to the boot door. A flight-only campaign can still
    // listen for kills in a nested Crucible match, where the mode flips.
    door: !shared && update && update.modes === setup
      ? setup === ADVENTURE ? 'flight' : setup === SWARM ? 'swarm' : null
      : null,
    id, initRank, lane, cap, platformRank, binding, idle, optional, events: eventScopes.get(events) || null,
    registryName, aliases: Object.freeze(registryName === id ? aliases : [registryName, ...aliases]),
    update: update && { id, ...update },
  });
}

const declarations = [
  system(210, 'input', table(ALL)),
  system(220, 'autoTargetAssist', table(ALL)),
  system(230, 'flybyFocus', near(ADVENTURE)),
  system(240, 'telekinesis', table(ALL)),
  system(250, 'cloak', table(ALL)),
  system(300, 'lawSecurity', near(ADVENTURE, 6, 4)),
  system(260, 'scanner', near(ADVENTURE)),
  system(270, 'spectrum', near(ADVENTURE), { events: ADVENTURE, module: '../systems/spectrum/index.js' }),
  system(280, 'scanReveal', near(ADVENTURE)),
  system(290, 'buildIdentity', calendar(ADVENTURE, 0), { events: ADVENTURE }),
  system(310, 'pirateDisguise', near(ADVENTURE), { events: ADVENTURE }),
  system(320, 'pirateParley', near(ADVENTURE, 6, 4), { events: ADVENTURE }),
  system(330, 'pirateDisengage', near(ADVENTURE), { shared: true, events: ADVENTURE }),
  system(340, 'aceMemory', calendar(ADVENTURE, 1)),
  system(1170, 'factionPresence', calendar(ADVENTURE, 2), { setup: ADVENTURE }),
  system(1300, 'nemesis', table(ADVENTURE), { events: ADVENTURE }),
  system(1310, 'nemesisEncounter', table(ADVENTURE), { events: ADVENTURE }),
  system(720, 'capitalBossEncounters', table(ALL), { module: '../systems/capitalBossRuntime.js' }),
  system(1650, 'kilnback', table(ADVENTURE), { shared: true, events: ADVENTURE }),
  system(1660, 'mothlight', table(ADVENTURE), { shared: true, events: ADVENTURE }),
  system(1680, 'palletJack', table(ADVENTURE), { shared: true, events: ADVENTURE }),
  system(1700, 'secondRinse', near(ADVENTURE, 6, 3), { shared: true, events: ADVENTURE }),
  system(360, 'aiSlot', table(ALL), { cap: AI, registryName: 'tacticalAI', aliases: ['ai'],
    module: '../systems/tacticalAI.js', factory: 'createTacticalAISystem', args: 'tacticalOptions' }),
  system(350, 'barkDirector', calendar(ALL, 3)),
  system(470, 'aiEncounter', table(ALL, 6, 1)),
  system(480, 'actions', table(ALL)),
  system(2380, 'beacons', calendar(ADVENTURE, 4)),
  system(1340, 'travelLanes', calendar(ADVENTURE, 5), { events: ADVENTURE }),
  system(490, 'heroManeuvers', table(ALL)),
  system(500, 'flightSlot', table(ALL), { cap: FLIGHT, registryName: 'flight', aliases: ['flightV3'],
    module: '../systems/flightV3.js', exportName: 'flightV3' }),
  system(510, 'cruise', table(ADVENTURE), { events: ADVENTURE }),
  system(1600, 'redKite', table(ADVENTURE), { events: ADVENTURE }),
  system(1630, 'ilexArk', table(ADVENTURE), { events: ADVENTURE }),
  system(400, 'aiPorts', table(ALL)),
  system(440, 'tumbleStates', table(ALL)),
  system(450, 'collisionConsequences', table(ALL)),
  system(460, 'stuntGrammar', table(ALL)),
  system(520, 'weapons', table(ALL)),
  system(530, 'countermeasures', table(ALL)),
  system(570, 'bombs', table(ALL)),
  system(580, 'emergentPrimitives', table(ALL), { idle: 'hasWork' }),
  system(590, 'environmentMaterials', table(ALL)),
  system(540, 'impulseCharges', table(ALL)),
  system(550, 'hullBurst', table(ALL)),
  system(560, 'mines', table(ALL), { idle: 'hasWork' }),
  system(600, 'massSeed', table(ALL)),
  system(610, 'uniqueLootAbilities', table(ALL)),
  system(370, 'dockingCorridor', table(ADVENTURE), { events: ADVENTURE }),
  system(660, 'environmentalMachinery', table(ADVENTURE), { events: ADVENTURE }),
  // Block, Boss Circuit and Powered Conveyor boot the flight scene, then
  // enter the survival tick scope. Both workers need the arena and results.
  system(100, 'survivalArena', table(SWARM), { shared: true, events: SWARM }),
  system(120, 'swarmFortify', table(SWARM), { events: SWARM }),
  system(620, 'fields', table(ALL)),
  system(630, 'stormChase', table(ADVENTURE), { events: ADVENTURE, idle: 'hasWork', module: '../features/stormChase/index.js', factory: 'createStormChaseSystem' }),
  system(640, 'gyreSnare', table(ALL)),
  system(650, 'shieldPylons', table(ALL), { idle: 'hasWork' }),
  system(655, 'heldShield', table(ALL), { idle: 'hasWork' }),
  system(670, 'planetRuntime', table(ADVENTURE), { events: ADVENTURE }),
  system(1460, 'morrow', table(ADVENTURE), { events: ADVENTURE, idle: 'hasWork' }),
  system(1470, 'vesper', table(ADVENTURE), { events: ADVENTURE }),
  system(1480, 'bracket', table(ADVENTURE), { events: ADVENTURE }),
  system(1490, 'ravel', table(ADVENTURE), { events: ADVENTURE, idle: 'hasWork' }),
  system(1500, 'solstice', table(ADVENTURE), { events: ADVENTURE, idle: 'hasWork' }),
  system(1510, 'rubric', table(ADVENTURE), { events: ADVENTURE, idle: 'hasWork' }),
  system(1520, 'ruckus', table(ADVENTURE), { events: ADVENTURE, idle: 'hasWork' }),
  system(1530, 'ruud', table(ADVENTURE), { shared: true, events: ADVENTURE }),
  system(1540, 'docket', table(ADVENTURE), { events: ADVENTURE, idle: 'hasWork' }),
  system(1100, 'industrialDisasters', table(ADVENTURE), { shared: true, events: ADVENTURE, module: '../features/industrialDisasters/runtime.js', factory: 'createIndustrialDisastersSystem' }),
  system(2050, 'salvageTender', table(ADVENTURE), { shared: true, events: ADVENTURE, module: '../features/salvageTender/runtime.js', factory: 'createSalvageTenderSystem' }),
  system(1250, 'convoyRaid', table(ADVENTURE), { events: ADVENTURE, module: '../features/convoyRaid/production.js', factory: 'createConvoyRaidProductionSystem' }),
  system(1260, 'towjaw', table(ADVENTURE), { events: ADVENTURE, module: '../features/towjaw/index.js', factory: 'createTowjawSystem' }),
  system(1230, 'derelictExpedition', table(ADVENTURE), { events: ADVENTURE, module: '../features/derelictExpedition/runtime.js', factory: 'createDerelictExpeditionSystem' }),
  system(1270, 'kineticCatalysts', table(ADVENTURE), { events: ADVENTURE, module: '../features/kineticCatalysts/runtime.js', factory: 'createKineticCatalystsRuntime' }),
  system(380, 'physics', table(ALL), { module: '../core/physics.js' }),
  system(410, 'reactiveMatter', table(ADVENTURE), { shared: true, events: ADVENTURE }),
  system(390, 'latchNine', table(ADVENTURE), { events: ADVENTURE }),
  // The light swarm's rows move on what physics just solved, before combat reads the step's hits.
  system(3000, 'battle', table(ALL)),
  system(680, 'combat', table(ALL)),
  system(690, 'combatOutcome', near(ALL, 6, 3), { optional: true }),
  system(700, 'aftermathWrecks', calendar(ADVENTURE, 46)),
  system(710, 'dyingHull', table(ALL), { idle: 'hasWork' }),
  system(750, 'titles', near(ALL, 15, 5), { exportName: 'titlesSystem' }),
  system(760, 'wingMorale', calendar(ADVENTURE, 47)),
  system(770, 'tetherGameplay', table(ALL)),
  system(2990, 'haul', table(ALL)),
  system(790, 'surrenderRecovery', table(ADVENTURE), { events: ADVENTURE }),
  system(800, 'shipjack', table(ADVENTURE), { events: ADVENTURE }),
  system(810, 'custodyConsequences', table(ADVENTURE), { shared: true, events: ADVENTURE }),
  system(820, 'mercyService', table(ADVENTURE), { events: ADVENTURE, module: '../response/mercyService/live.js', factory: 'createLiveMercyServiceSystem' }),
  system(830, 'wreckCourt', table(ADVENTURE), { events: ADVENTURE, factory: 'createWreckCourtSystem' }),
  system(840, 'masslineTelemetry', near(ALL)),
  system(850, 'masslineThreats', table(ALL), { optional: true }),
  system(860, 'masslineImpacts', table(ALL)),
  system(870, 'masslineSnares', table(ALL)),
  system(880, 'masslineThrow', table(ALL)),
  system(890, 'masslineImpactDamage', calendar(ALL, 50)),
  system(900, 'lootShards', table(ADVENTURE)),
  system(990, 'terrainAnchors', calendar(ADVENTURE, 48)),
  system(1000, 'jettisonImpulse', calendar(ADVENTURE, 49)),
  system(1980, 'lineHeads', table(ALL)),
  system(1010, 'volatileExposure', table(ADVENTURE, 15), { events: ADVENTURE }),
  // Mining stays in both doors: swarmDrops opens its Swarm Magnet window on state and
  // mining's pickup vacuum is the only consumer, so an Adventure-only tick would
  // silently kill that drop (and ordinary Swarm scrap magnetism).
  system(1020, 'mining', table(ALL)),
  system(1030, 'fieldDepletion', table(ADVENTURE), { shared: true, events: ADVENTURE }),
  system(1040, 'cargo', near(ADVENTURE), { shared: true, events: ADVENTURE }),
  system(1050, 'fragileCargo', table(ADVENTURE), { shared: true, events: ADVENTURE }),
  system(1060, 'moistureLoss', calendar(ADVENTURE, 57), { events: ADVENTURE }),
  system(1080, 'automation', calendar(ADVENTURE, 6), { shared: true, events: ADVENTURE }),
  system(1090, 'asteroidSites', calendar(ADVENTURE, 7), { events: ADVENTURE }),
  system(1110, 'asteroidFormations', calendar(ADVENTURE, 8), { events: ADVENTURE }),
  system(1120, 'wingmen', near(ADVENTURE, 6, 0), { events: ADVENTURE }),
  system(2320, 'crafting', calendar(ADVENTURE, 9), { events: ADVENTURE }),
  system(1070, 'economy', calendar(ADVENTURE, 10), { shared: true, events: ADVENTURE }),
  system(1130, 'intervention', calendar(ADVENTURE, 11), { events: ADVENTURE }),
  system(1190, 'world', table(ALL)),
  system(1200, 'heistFacilities', calendar(ADVENTURE, 12), { shared: true, events: ADVENTURE }),
  system(1210, 'regionalEcology', calendar(ADVENTURE, 13), { shared: true, events: ADVENTURE }),
  system(1220, 'tensionDirector', calendar(ADVENTURE, 14), { shared: true, events: ADVENTURE }),
  system(1240, 'encounterDirector', calendar(ADVENTURE, 15), { shared: true, events: ADVENTURE }),
  system(1280, 'rockCore', table(ADVENTURE), { events: ADVENTURE }),
  system(1290, 'scissorwake', table(ADVENTURE), { shared: true, events: ADVENTURE }),
  system(1330, 'routeFollower', calendar(ADVENTURE, 16), { events: ADVENTURE }),
  system(1350, 'livingPoiBehaviors', calendar(ADVENTURE, 17), { events: ADVENTURE }),
  system(1360, 'pirateRumor', calendar(ADVENTURE, 18), { events: ADVENTURE }),
  system(1370, 'ambushSignatures', calendar(ADVENTURE, 19), { events: ADVENTURE }),
  system(1380, 'bountyHunt', calendar(ADVENTURE, 20), { events: ADVENTURE }),
  system(1390, 'stationSideEventDirector', calendar(ADVENTURE, 21)),
  system(1420, 'stationServices', near(ADVENTURE, 6, 1)),
  system(1430, 'stationParts', calendar(ADVENTURE, 82), { setup: ADVENTURE }),
  system(1440, 'difficultyDirector', calendar(ADVENTURE, 51)),
  system(1450, 'gateControlDirector', calendar(ADVENTURE, 22)),
  system(1560, 'salvage', calendar(ADVENTURE, 23), { events: ADVENTURE }),
  system(1570, 'tallyThree', calendar(ADVENTURE, 24), { events: ADVENTURE }),
  system(1580, 'lastShift', calendar(ADVENTURE, 25), { events: ADVENTURE }),
  system(1620, 'sableVenn', calendar(ADVENTURE, 26), { events: ADVENTURE }),
  system(1710, 'lossInvestigation', calendar(ADVENTURE, 27), { events: ADVENTURE }),
  system(1720, 'salvageActions', calendar(ADVENTURE, 28), { events: ADVENTURE }),
  system(1730, 'survivorPod', calendar(ADVENTURE, 29), { shared: true, events: ADVENTURE }),
  system(1740, 'rookBooth', calendar(ADVENTURE, 58), { events: ADVENTURE }),
  system(1750, 'kesslerScale', calendar(ADVENTURE, 59), { events: ADVENTURE }),
  system(1760, 'furnaceIntake', calendar(ADVENTURE, 73), { events: ADVENTURE }),
  system(1770, 'gateThreeWeir', calendar(ADVENTURE, 60), { events: ADVENTURE }),
  system(1780, 'slateColumn', calendar(ADVENTURE, 61), { events: ADVENTURE }),
  system(1790, 'bouncer', calendar(ADVENTURE, 62), { events: ADVENTURE }),
  system(1800, 'receipt', calendar(ADVENTURE, 63), { events: ADVENTURE }),
  system(1810, 'mop', calendar(ADVENTURE, 64), { events: ADVENTURE }),
  system(1820, 'tallyho', calendar(ADVENTURE, 65), { events: ADVENTURE }),
  system(1830, 'tare', calendar(ADVENTURE, 66), { events: ADVENTURE }),
  system(1840, 'lamplighter', calendar(ADVENTURE, 67), { events: ADVENTURE }),
  system(1850, 'shepherd12', calendar(ADVENTURE, 68), { events: ADVENTURE }),
  system(1860, 'quill', calendar(ADVENTURE, 69), { shared: true, events: ADVENTURE }),
  system(1870, 'holdfast', calendar(ADVENTURE, 70), { events: ADVENTURE }),
  system(1880, 'bellhop', calendar(ADVENTURE, 71), { events: ADVENTURE }),
  system(1890, 'practiceYard', table(ADVENTURE), { events: ADVENTURE, idle: 'hasWork' }),
  system(1892, 'pointerBond', table(ADVENTURE), { events: ADVENTURE }),
  system(1893, 'strangeCargo', table(ADVENTURE), { events: ADVENTURE }),
  system(1895, 'castNotices', calendar(ALL, 83), { events: ALL, optional: true }),
  system(1900, 'gravedigger', calendar(ADVENTURE, 72), { events: ADVENTURE }),
  system(1910, 'recoveryEncounter', calendar(ADVENTURE, 30), { events: ADVENTURE }),
  system(1920, 'factions', calendar(ADVENTURE, 31), { shared: true, events: ADVENTURE }),
  system(1930, 'massSignature', near(ADVENTURE, 6, 5), { setup: ADVENTURE }),
  system(1940, 'faction_concord', near(ADVENTURE, 6, 2), { events: ADVENTURE, exportName: 'factionConcord' }),
  system(1950, 'faction_meridian', scans(table(ADVENTURE), ['ledger', 4, 0]), { events: ADVENTURE, exportName: 'factionMeridian' }),
  system(1960, 'faction_helix', scans(table(ADVENTURE), ['packs', 3, 2], ['desks', 3, 0]), { events: ADVENTURE, exportName: 'factionHelix' }),
  system(1970, 'faction_drift', near(ADVENTURE, 6, 5), { events: ADVENTURE, exportName: 'factionDrift' }),
  system(910, 'understoryGardens', near(ADVENTURE, 6, 2), { setup: ADVENTURE, idle: 'hasWork', module: '../systems/faction_understory.js' }),
  system(920, 'fulfillmentRoutes', near(ADVENTURE, 6, 0), { events: ADVENTURE, module: '../systems/faction_fulfillment.js' }),
  system(930, 'pitbornCull', table(ADVENTURE), { events: ADVENTURE, module: '../systems/faction_pitborn.js' }),
  system(940, 'vaelLiens', scans(table(ADVENTURE), ['telegraph', 3, 1], ['scan', 3, 2]), { setup: ADVENTURE, idle: 'hasWork', module: '../systems/faction_vael.js' }),
  system(950, 'archiveRedaction', scans(table(ADVENTURE), ['censors', 3, 2], ['desks', 3, 1]), { setup: ADVENTURE, idle: 'hasWork', module: '../systems/faction_archive.js' }),
  system(960, 'choirResonance', near(ADVENTURE, 6, 0), { events: ADVENTURE, module: '../systems/faction_choir.js' }),
  system(970, 'vergeCourt', scans(near(ADVENTURE, 6, 1), ['measure', 12, 1]), { setup: ADVENTURE, idle: 'hasWork', module: '../systems/faction_verge.js' }),
  system(980, 'frontierHomesteads', near(ADVENTURE, 6, 1), { setup: ADVENTURE, idle: 'hasWork', module: '../systems/faction_frontier.js' }),
  system(1990, 'sectorSim', calendar(ADVENTURE, 32), { shared: true, events: ADVENTURE }),
  system(2000, 'towlineTable', near(ADVENTURE), { events: ADVENTURE }),
  system(2020, 'shipbreakingYard', table(ADVENTURE), { events: ADVENTURE, idle: 'hasWork', cap: OCCUPATION, module: '../features/shipbreakingYard/integration.js', factory: 'createShipbreakingYard' }),
  system(2040, 'rigWorkshop', table(ADVENTURE), { shared: true, events: ADVENTURE, module: '../features/rigWorkshop/integration.js', factory: 'createRigWorkshopSystem' }),
  system(2090, 'counterweightCircuit', table(ADVENTURE), { events: ADVENTURE, cap: OCCUPATION, module: '../features/counterweightCircuit/runtime.js', factory: 'createCounterweightCircuitSystem' }),
  system(2110, 'breakwaterSpur', table(ADVENTURE), { events: ADVENTURE, idle: 'hasWork', cap: OCCUPATION, module: '../features/breakwaterSpur/runtime.js', factory: 'createBreakwaterSpurSystem' }),
  system(2150, 'borrowedVoice', near(ADVENTURE), { shared: true, events: ADVENTURE }),
  system(2130, 'borrowedSun', near(ADVENTURE, 6, 4), { events: ADVENTURE }),
  system(2170, 'salvageOutfits', near(ADVENTURE, 6, 3), { events: ADVENTURE, module: '../features/salvageOutfits/index.js', clone: true }),
  system(2190, 'npcJobsRuntime', near(ADVENTURE, 6, 0), { events: ADVENTURE }),
  system(2070, 'cinderglassJob', table(ADVENTURE), { events: ADVENTURE, module: '../features/cinderglassJob/runtime.js', factory: 'createCinderglassJobSystem' }),
  system(2230, 'missions', calendar(ADVENTURE, 33), { shared: true, events: ADVENTURE }),
  system(2200, 'careerOrigins', calendar(ADVENTURE, 34), { events: ADVENTURE, module: '../careers/origins/careerOrigins.js' }),
  system(2210, 'careerLadders', calendar(ADVENTURE, 35), { events: ADVENTURE, module: '../careers/ladders/careerLadders.js' }),
  system(2220, 'liveCareerLadderBranches', calendar(ADVENTURE, 36), { events: ADVENTURE, module: '../careers/ladders/liveCareerLadderBranches.js' }),
  system(2270, 'story', calendar(ADVENTURE, 37)),
  system(2280, 'scenarioRuntime', calendar(ADVENTURE, 38)),
  system(110, 'swarmArena', table(SWARM), { events: SWARM }),
  system(20, 'survivalWave', table(SWARM), { shared: true, events: SWARM }),
  system(180, 'swarmCourseTwists', table(SWARM), { events: SWARM }),
  system(190, 'survivalRun', table(SWARM), { shared: true, events: SWARM }),
  system(730, 'swarmBossTricks', table(SWARM), { events: SWARM, cap: RUN }),
  system(150, 'swarmChain', table(SWARM), { shared: true, events: SWARM, cap: RUN }),
  system(60, 'killReplay', table(ALL), { optional: true }),
  system(80, 'killcamRecorder', table(ALL), { cap: RUN, optional: true, module: '../sim/killcamTape.js' }),
  system(50, 'survivalResults', table(SWARM), { shared: true, events: SWARM }),
  system(160, 'swarmJuice', table(ALL), { events: ALL, cap: RUN, optional: true }),
  system(780, 'heroBeat', null),
  system(170, 'swarmElites', table(SWARM), { events: SWARM, cap: RUN }),
  system(140, 'swarmDrops', table(SWARM), { events: SWARM }),
  system(2330, 'heat', table(ADVENTURE)),
  system(2340, 'traffic', scans(near(ADVENTURE, 6, 2), ['maintenance', 60, 2]), { events: ADVENTURE }),
  system(2360, 'drill', calendar(ADVENTURE, 39)),
  system(2370, 'claims', calendar(ADVENTURE, 40), { setup: ADVENTURE }),
  system(1160, 'chronicler', table(ADVENTURE), { setup: ADVENTURE, factory: 'createChronicler', args: 'campaignOptions' }),
  system(2420, 'longBerth', calendar(ADVENTURE, 44), { setup: ADVENTURE }),
  system(2430, 'crew', calendar(ADVENTURE, 45), { events: ADVENTURE }),
  system(2390, 'bandRadio', calendar(ADVENTURE, 41), { events: ADVENTURE }),
  system(2400, 'plants', table(ALL), { module: '../systems/plants/plantsRuntime.js', exportName: 'plantsRuntime', deferred: true }),
  system(2440, 'onboarding', calendar(ADVENTURE, 42)),
  system(2450, 'masslineHud', glass(ALL), { cap: HUD, module: '../ui/masslineHud.js' }),
  system(2460, 'massSeedHud', glass(ALL), { cap: HUD, module: '../ui/massSeedHud.js' }),
  system(2470, 'fieldHud', glass(ADVENTURE), { cap: HUD, module: '../ui/fieldHud.js' }),
  system(2480, 'pylonHud', glass(ADVENTURE), { cap: HUD, module: '../ui/pylonHud.js' }),
  system(2490, 'planetHud', glass(ADVENTURE), { cap: HUD, module: '../ui/planetHud.js' }),
  system(2500, 'miningHud', glass(ADVENTURE), { cap: HUD, module: '../ui/miningHud.js' }),
  system(2510, 'survivalHud', glass(ALL), { cap: HUD, module: '../ui/survivalHud.js' }),
  system(2520, 'swarmJuiceHud', glass(ALL), { cap: HUD, module: '../ui/swarmJuiceHud.js' }),
  system(2530, 'crucibleFocus', glass(ALL), { cap: HUD, module: '../ui/crucibleFocus.js' }),
  system(2590, 'noFireAdvisory', calendar(ADVENTURE, 52), { module: '../data/stationBubbles.js' }),
  system(2740, 'moralTrapSystem', calendar(ADVENTURE, 53), { registryName: 'moralTrap', module: '../systems/moralTrap.js' }),
  system(2750, 'moralMemory', calendar(ADVENTURE, 74), { exportName: 'moralMemorySystem' }),
  system(2760, 'special500', calendar(ADVENTURE, 75), { setup: ADVENTURE, module: '../systems/special500Director.js', exportName: 'special500Director' }),
  system(2770, 'special500Spectacle', calendar(ADVENTURE, 76), { events: ADVENTURE }),
  system(2780, 'special500Question', calendar(ADVENTURE, 77), { events: ADVENTURE }),
  system(2790, 'special500Invoice', calendar(ADVENTURE, 78), { events: ADVENTURE }),
  system(2800, 'special500PortraitBuoys', calendar(ADVENTURE, 79), { events: ADVENTURE }),
  system(2810, 'special500Sommelier', calendar(ADVENTURE, 80), { events: ADVENTURE }),
  system(2850, 'special500CollectiveHours', calendar(ADVENTURE, 81), { events: ADVENTURE }),
  system(200, 'voiceArbiter', glass(ALL), { cap: VOICE, optional: true, module: '../ui/voiceArbiter.js' }),
  system(2890, 'mail', calendar(ADVENTURE, 54), { setup: ADVENTURE }),
  system(2900, 'worldClock', calendar(ADVENTURE, 55)),
  system(2910, 'worldPressure', calendar(ADVENTURE, 56), { events: ADVENTURE }),
  system(2920, 'lineProgression', near(ADVENTURE, 15, 13)),
  system(2980, 'save', calendar(ALL, 43), { cap: PERSISTENCE, module: '../save/saveSystem.js' }),

  // Init only. These owners participate in subscription order without acquiring a clock.
  system(0, 'core', null, { cap: CORE, module: '../core/coreSystem.js' }),
  system(10, 'runSession', null),
  system(30, 'survivalRewards', null, { events: SWARM }),
  system(40, 'survivalDraft', null),
  system(70, 'chainKills', null, { module: '../combat/chainKills.js' }),
  system(90, 'survivalAnnounce', null),
  system(130, 'swarmSupply', null, { events: SWARM }),
  system(740, 'uniqueWrecks', null, { events: ADVENTURE }),
  system(1140, 'lossLedger', null),
  system(1150, 'provenanceLedger', null),
  system(1180, 'spawnBudget', null),
  system(1320, 'nemesisSignals', null),
  system(1400, 'stationContacts', null),
  system(1410, 'stationContactLoadBoundary', null),
  system(1550, 'wexTicket', null),
  system(1590, 'lastShiftPrompt', null, { cap: BROWSER_PROMPT, module: '../ui/lastShiftPrompt.js' }),
  system(1610, 'redKitePrompt', null, { cap: DECK_PROMPT, module: '../ui/redKitePrompt.js' }),
  system(1640, 'ilexArkPrompt', null, { cap: BROWSER_PROMPT, module: '../ui/ilexArkPrompt.js' }),
  system(1670, 'mothlightPrompt', null, { cap: DECK_PROMPT, module: '../ui/mothlightPrompt.js' }),
  system(1690, 'palletJackPrompt', null, { cap: DECK_PROMPT, module: '../ui/palletJackPrompt.js' }),
  system(2010, 'towlineTablePrompt', null, { cap: BROWSER_PROMPT, module: '../ui/towlineTablePrompt.js' }),
  system(2030, 'shipbreakingYardBrowser', null, { cap: PLATFORM, platformRank: 5, module: '../features/shipbreakingYard/browser.js', factory: 'createShipbreakingYardBrowser' }),
  system(2060, 'salvageTenderPrompt', null, { cap: DECK_PROMPT, module: '../features/salvageTender/prompts.js', factory: 'createSalvageTenderPromptSystem' }),
  system(2080, 'cinderglassJobPrompt', null, { cap: DECK_PROMPT, module: '../features/cinderglassJob/presentation.js', factory: 'createCinderglassJobPromptSystem' }),
  system(2100, 'counterweightCircuitPrompt', null, { cap: DECK_PROMPT, module: '../features/counterweightCircuit/prompts.js', factory: 'createCounterweightCircuitPromptSystem' }),
  system(2120, 'breakwaterSpurPrompt', null, { cap: DECK_PROMPT, module: '../features/breakwaterSpur/presentation.js', factory: 'createBreakwaterSpurPromptSystem' }),
  system(2140, 'borrowedSunPrompt', null, { cap: BROWSER_PROMPT, module: '../ui/borrowedSunPrompt.js' }),
  system(2160, 'borrowedVoicePrompt', null, { cap: BROWSER_PROMPT, module: '../ui/borrowedVoicePrompt.js' }),
  system(2180, 'salvageOutfitsPrompt', null, { cap: DECK_PROMPT, module: '../features/salvageOutfits/integration.js', clone: true }),
  system(2240, 'careerContracts', null),
  system(2250, 'economyContracts', null),
  system(2260, 'postEndingReplay', null),
  system(2290, 'presentationOrchestrator', null),
  system(2300, 'presentationAdapters', null),
  system(2310, 'ships', null),
  system(2350, 'varianceAdjustmentBerth', null, { events: ADVENTURE }),
  system(2410, 'v2FlavorRuntime', null, { registryName: 'v2Flavor' }),
  system(2540, 'sectorPostcard', null, { cap: DECK_PROMPT, module: '../ui/sectorPostcard.js' }),
  system(2550, 'sectorArrivalPlate', null, { cap: HUD, module: '../ui/sectorArrivalPlate.js' }),
  system(2560, 'dockDenyBanner', null, { cap: DECK_PROMPT, module: '../ui/dockDenyBanner.js' }),
  system(2570, 'stationBroadcast', null),
  system(2580, 'hazardHints', null, { module: '../data/hazardLanguage.js' }),
  system(2600, 'bulkHaulTag', null, { module: '../ui/prompts/bulkHaulTag.js' }),
  system(2610, 'causeLedger', null, { cap: DECK_PROMPT, module: '../ui/causeLedger.js' }),
  system(2620, 'customsPrompt', null, { module: '../ui/customsPrompt.js' }),
  system(2630, 'impoundPayPrompt', null, { cap: DECK_PROMPT, module: '../ui/impoundPayPrompt.js' }),
  system(2640, 'warrantOfferPrompt', null, { cap: DECK_PROMPT, module: '../ui/warrantOfferPrompt.js' }),
  system(2650, 'moralTrapPrompt', null, { cap: DECK_PROMPT, module: '../ui/moralTrapPrompt.js' }),
  system(2660, 'wreckChoicePrompt', null, { cap: DECK_PROMPT, module: '../ui/wreckChoicePrompt.js' }),
  system(2670, 'stuckTowPrompt', null, { cap: DECK_PROMPT, module: '../ui/stuckTowPrompt.js' }),
  system(2680, 'deedRecord', null),
  system(2690, 'historyWear', null),
  system(2700, 'cargoConscience', null, { cap: DECK_PROMPT, module: '../ui/cargoConscience.js' }),
  system(2710, 'securityReadoutSystem', null, { cap: DECK_PROMPT, module: '../ui/securityReadout.js' }),
  system(2720, 'priceForecastSystem', null, { cap: DECK_PROMPT, module: '../ui/priceForecast.js' }),
  system(2730, 'contractClausesSystem', null, { registryName: 'contractClauses', module: '../systems/contractClauses.js' }),
  system(2820, 'special500DockLedger', null),
  system(2830, 'special500HullLog', null),
  system(2840, 'special500ReadEverything', null),
  system(2860, 'special500Confessional', null, { factory: 'createSpecial500Confessional' }),
  system(2870, 'special500DeathBell', null, { factory: 'createSpecial500DeathBell' }),
  system(2880, 'special500ForgeKaraoke', null, { factory: 'createSpecial500ForgeKaraoke' }),
  system(2930, 'render', null, { cap: RENDER, platformRank: 0, module: '../render/renderer.js' }),
  system(2940, 'vfx', null, { cap: RENDER, platformRank: 1, module: '../render/vfx.js' }),
  system(2950, 'feel', null, { cap: RENDER, platformRank: 2, module: '../render/feel.js' }),
  system(2960, 'audio', null, { cap: PLATFORM, platformRank: 3, module: '../audio/audioSystem.js' }),
  system(2970, 'ui', null, { cap: PLATFORM, platformRank: 4, module: '../ui/uiRoot.js' }),
];

export const SYSTEM_DECLARATIONS = Object.freeze([...declarations].sort((a, b) => a.initRank - b.initRank));
export const PRODUCTION_INIT_ORDER = Object.freeze(SYSTEM_DECLARATIONS.map(d => d.id));
export const SYSTEM_ALIASES = Object.freeze(SYSTEM_DECLARATIONS.flatMap(
  d => d.aliases.map(name => Object.freeze([name, d.id]))));

// Validate before constructing a Map can silently replace an owner. Only a real
// init row can be a target, including event-only owners with no update row.
export function validateSystemBindings(ids, aliases, expected = SYSTEM_DECLARATIONS) {
  const names = new Set(ids);
  if (names.size !== ids.length) throw new Error('Duplicate system id');
  if (ids.length !== expected.length) throw new Error('Incomplete system init order');
  // createSimulation always prepends core, regardless of the declared ranks.
  if (expected.some(d => d.lane === 'worker') && ids[0] !== 'core') {
    throw new Error('Invalid system init order: core must initialize first');
  }
  let rank = -Infinity;
  for (const [i, { id, initRank }] of expected.entries()) {
    if (!id || typeof id !== 'string' || ids[i] !== id || !Number.isInteger(initRank) || initRank <= rank) {
      throw new Error('Invalid system init order at ' + id);
    }
    rank = initRank;
  }
  const targets = new Map();
  for (const [name, id] of aliases) {
    if (!names.has(id)) throw new Error('Dangling system alias ' + name + ' -> ' + id);
    if (!name || typeof name !== 'string' || names.has(name) || targets.has(name)) {
      throw new Error('Invalid or duplicate system alias ' + name);
    }
    targets.set(name, id);
  }
  let count = 0;
  for (const { id, aliases: required } of expected) {
    for (const name of required) {
      count++;
      if (targets.get(name) !== id) throw new Error('Missing or misdirected system alias ' + name + ' -> ' + id);
    }
  }
  if (targets.size !== count) throw new Error('Undeclared system alias');
  return targets;
}

const aliasTargets = validateSystemBindings(PRODUCTION_INIT_ORDER, SYSTEM_ALIASES);
const systems = new Map(declarations.map(d => [d.id, d]));
export function canonicalSystemId(name) { return aliasTargets.get(name) ?? name; }
export function systemRegistryName(id) { return systems.get(canonicalSystemId(id))?.registryName; }

export const SLOT_SYSTEM_IDS = Object.freeze(SYSTEM_DECLARATIONS.filter(d => d.cap.slot).map(d => d.id));
// Platform exclusions are part of the v1 manifest fingerprint, in their original order.
export const PRESENTATION_PLATFORM_IDS = Object.freeze(SYSTEM_DECLARATIONS.filter(d => d.platformRank != null)
  .sort((a, b) => a.platformRank - b.platformRank).map(d => d.id));
export const SYSTEM_CAPABILITIES = Object.freeze(Object.fromEntries(
  declarations.filter(d => d.cap !== GAMEPLAY).map(d => [d.id, d.cap])));
export const SYSTEM_IDLE = Object.freeze(Object.fromEntries(
  declarations.filter(d => d.idle).map(d => [d.id, d.idle])));

/**
 * Bind the schedule's declared idle probe to a live owner. The returned function
 * is the owner's one eligibility decision for a scheduled turn (false only when
 * the owner reports no work); null means the owner never sleeps. The declared
 * method is read from the owner at call time so a reinitialised or wrapped owner
 * still answers for itself. Dispatch passes the decision to update() as its
 * fourth argument, so the owner does not re-read its ledger on a scheduled turn.
 */
export function bindSystemIdleProbe(owner) {
  const probe = owner && SYSTEM_IDLE[canonicalSystemId(owner.name)];
  if (!probe || typeof owner[probe] !== 'function') return null;
  return (state) => owner[probe](state) !== false;
}

export function isOptionalSystemId(id) { return systems.get(canonicalSystemId(id))?.optional === true; }
export function isWorkerLaneSystemId(id) { return systems.get(canonicalSystemId(id))?.lane === 'worker'; }
export function isMainLanePresentationSystemId(id) { return systems.get(canonicalSystemId(id))?.lane === 'presentation'; }
export function isNodeSafeSystemId(id) { return getSystemCapability(id).nodeSafe; }
export function getSystemCapability(id) { return systems.get(canonicalSystemId(id))?.cap || GAMEPLAY; }
export function getSystemEventModeScope(id) { return systems.get(canonicalSystemId(id))?.events || null; }

const rows = declarations.filter(d => d.update).map(d => d.update);
// Membership in the fixed update order, built once from the frozen rows.
// The order itself never changes after module init, so this set is the
// proven-unchanged key for the O(1) lookups below (no per-call linear scan).
const updateOrderIdSet = new Set(rows.map(r => r.id));

// The dependencies that constrain step order. These are same-tick handoffs,
// not an attempt to list every field a system can read. The route follower
// advances after sector entry. Its intent reaches flight on the next tick.
export const ORDER_CONSTRAINT = Object.freeze([
  ['input', 'travelLanes', 'latched drive input'],
  ['input', 'aiSlot', 'current pilot intent'],
  ['scanner', 'scanReveal', 'contact pulse'],
  ['scanReveal', 'buildIdentity', 'revealed contact'],
  ['buildIdentity', 'pirateDisguise', 'scanned hull identity'],
  ['pirateDisguise', 'aiSlot', 'revealed pirate'],
  ['scanner', 'pirateParley', 'scan terms'],
  ['pirateParley', 'aiSlot', 'toll truce'],
  ['pirateDisengage', 'aiSlot', 'patrol withdrawal'],
  ['aceMemory', 'aiSlot', 'returning ace'],
  ['factionPresence', 'aiSlot', 'patrol anchors'],
  ['capitalBossEncounters', 'aiSlot', 'boss orders'],
  ['aiSlot', 'barkDirector', 'intent transitions'],
  ['aiSlot', 'actions', 'AI commands'],
  ['actions', 'beacons', 'resolved actions'],
  ['beacons', 'travelLanes', 'lure intent'],
  ['travelLanes', 'flightSlot', 'travel boost'],
  ['flightSlot', 'aiPorts', 'flight control'],
  ['aiPorts', 'tumbleStates', 'pilot command'],
  ['tumbleStates', 'weapons', 'disabled controls'],
  ['collisionConsequences', 'weapons', 'stagger'],
  ['weapons', 'physics', 'projectile launch'],
  ['physics', 'battle', 'light rows read solved bodies'],
  ['battle', 'combat', 'light hits'],
  ['impulseCharges', 'uniqueLootAbilities', 'charge impulse'],
  ['uniqueLootAbilities', 'fields', 'special impulses'],
  ['massSeed', 'fields', 'material flips'],
  ['flightSlot', 'dockingCorridor', 'docking command'],
  ['dockingCorridor', 'physics', 'capture assist'],
  ['fields', 'planetRuntime', 'applied fields'],
  ['planetRuntime', 'physics', 'planet impulses'],
  ['shieldPylons', 'physics', 'panel state'],
  ['heldShield', 'physics', 'held shield state'],
  ['physics', 'reactiveMatter', 'contact receipts'],
  ['physics', 'combat', 'swept impacts'],
  ['combat', 'combatOutcome', 'kill and surrender facts'],
  ['combatOutcome', 'aftermathWrecks', 'named losses'],
  ['aftermathWrecks', 'dyingHull', 'successor wreck'],
  ['titles', 'wingMorale', 'title aura'],
  ['physics', 'haul', 'solved core'],
  ['tetherGameplay', 'haul', 'latched body'],
  ['tetherGameplay', 'surrenderRecovery', 'captured hull'],
  ['surrenderRecovery', 'custodyConsequences', 'custody change'],
  ['tetherGameplay', 'masslineTelemetry', 'tether mirror'],
  ['masslineTelemetry', 'masslineThreats', 'line motion'],
  ['masslineThreats', 'masslineImpacts', 'threat geometry'],
  ['masslineImpacts', 'masslineSnares', 'settled crossing'],
  ['masslineSnares', 'masslineThrow', 'snare endpoints'],
  ['mining', 'fieldDepletion', 'destroyed rock'],
  ['automation', 'asteroidSites', 'passive credit allowance'],
  ['automation', 'intervention', 'asset losses'],
  ['cargo', 'claims', 'refinery inputs'],
  ['economy', 'claims', 'refinery prices'],
  ['world', 'routeFollower', 'sector handoff'],
  ['world', 'sectorSim', 'current sector'],
  ['factions', 'sectorSim', 'faction power'],
  ['sectorSim', 'npcJobsRuntime', 'sector jobs'],
  ['npcJobsRuntime', 'traffic', 'civilian job intent'],
  ['world', 'traffic', 'station arrivals'],
  ['heat', 'traffic', 'piracy heat'],
  ['encounterDirector', 'pirateRumor', 'ambush facts'],
  ['pirateRumor', 'ambushSignatures', 'ambush rumours'],
  ['missions', 'story', 'mission beats'],
  ['survivalWave', 'survivalRun', 'wave events'],
  ['survivalRun', 'swarmChain', 'settled run'],
  ['swarmChain', 'killReplay', 'chain attribution'],
  ['killReplay', 'killcamRecorder', 'replay events'],
  ['killcamRecorder', 'survivalResults', 'final pose'],
  ['story', 'worldPressure', 'story outcomes'],
  ['lineProgression', 'save', 'credited line tonnage'],
  ['worldPressure', 'save', 'settled world'],
].map(Object.freeze));

export const PRODUCTION_UPDATE_ORDER = Object.freeze(rows.map(r => r.id));
export const SYSTEM_MODE_DECLARATIONS = Object.freeze(Object.fromEntries(rows.map(r => [r.id, r.modes])));
const byId = new Map(rows.map(r => [r.id, r]));
for (const [before, after, handoff] of ORDER_CONSTRAINT) {
  byId.get(before).writes.push(handoff);
  byId.get(after).reads.push(handoff);
}

export function validateSystemOrder(ids = PRODUCTION_UPDATE_ORDER) {
  const positions = new Map(ids.map((id, i) => [id, i]));
  const failures = [];
  if (positions.size !== ids.length) failures.push('duplicate update owner');
  for (const id of ids) if (!systems.has(id)) failures.push('update owner missing from init order: ' + id);
  if (ids[0] !== 'input') failures.push('input must publish the pilot command first');
  if (ids.at(-1) !== 'save') failures.push('save must run after all simulation owners');
  for (const [before, after, handoff] of ORDER_CONSTRAINT) {
    if (!(positions.get(before) < positions.get(after))) {
      failures.push(before + ' before ' + after + ' for ' + handoff);
    }
  }
  return failures;
}

export const CALENDAR_CLOCK_IDS = Object.freeze(rows.filter(r => r.clock === SYSTEM_CLOCK.CALENDAR)
  .sort((a, b) => a.rank - b.rank).map(r => r.id));
export const TABLE_CLOCK_IDS = Object.freeze(rows.filter(r => r.clock === SYSTEM_CLOCK.TABLE).map(r => r.id));
export const NEAR_CLOCK_IDS = Object.freeze(rows.filter(r => r.clock === SYSTEM_CLOCK.NEAR).map(r => r.id));
export const SYSTEM_CADENCE_TICKS = Object.freeze(Object.fromEntries(
  rows.filter(r => r.clock !== SYSTEM_CLOCK.CALENDAR && r.period > 1)
    .map(r => [r.id, Object.freeze([r.period, r.phase])])));
export function calendarCohortIndex(id) {
  const idx = byId.get(canonicalSystemId(id))?.rank ?? -1;
  // Capability-clocked ids outside the list land in the last cohort deterministically.
  return ((idx % CALENDAR_CLOCK_COHORTS) + CALENDAR_CLOCK_COHORTS) % CALENDAR_CLOCK_COHORTS;
}

/**
 * Owners whose firing tick is pinned by the sim-clock contract (the queue/cadence tests
 * name them at exact tick%30 values). They keep their cohort's base tick; every other
 * calendar owner takes a sub-phase inside the cohort window.
 */
export const CALENDAR_CLOCK_TICK_ANCHORS = new Set([
  'barkDirector', 'missions', // cohort 0 — tick%30===0
  'economy', 'regionalEcology', // cohort 1 — tick%30===10
  'salvage', // cohort 2 — tick%30===20
]);

const CALENDAR_CLOCK_SUB_PHASE = new Map();
{
  const subRank = [0, 0, 0];
  for (const id of CALENDAR_CLOCK_IDS) {
    const cohort = calendarCohortIndex(id);
    CALENDAR_CLOCK_SUB_PHASE.set(
      id,
      CALENDAR_CLOCK_TICK_ANCHORS.has(id)
        ? 0
        : 1 + (subRank[cohort]++ % (CALENDAR_CLOCK_COHORT_STRIDE - 1)),
    );
  }
}

/** Sub-phase inside the owner's 10-tick cohort window (0 = cohort base tick). */
export function calendarCohortSubPhase(id) {
  return CALENDAR_CLOCK_SUB_PHASE.get(canonicalSystemId(id)) || 0;
}

/** The tick%30 value this calendar owner fires on (production profile). */
export function calendarCohortTickMod(id) {
  return calendarCohortIndex(id) * CALENDAR_CLOCK_COHORT_STRIDE + calendarCohortSubPhase(id);
}


for (const r of rows) {
  if (r.clock === SYSTEM_CLOCK.CALENDAR) r.phase = calendarCohortTickMod(r.id);
  Object.freeze(r.reads);
  Object.freeze(r.writes);
  Object.freeze(r);
}
export const SYSTEM_SCHEDULE = Object.freeze(rows);

export function systemScans(id) {
  return byId.get(canonicalSystemId(id))?.scans;
}

/** Period in ticks for a cadenced system (1 = every tick). */
export function systemCadenceTicks(id) {
  const row = SYSTEM_CADENCE_TICKS[canonicalSystemId(id)];
  const p = row ? row[0] : 1;
  return Number.isInteger(p) && p > 1 ? p : 1;
}

/** The tick phase (0..period-1) a cadenced system runs on, fixed in the table. */
export function systemCadencePhase(id) {
  const p = systemCadenceTicks(id);
  if (p <= 1) return 0;
  const row = SYSTEM_CADENCE_TICKS[canonicalSystemId(id)];
  return ((row[1] | 0) % p + p) % p;
}

/**
 * The declared clock for a registered system id, or null when the id carries no clock
 * declaration (not in any clock list and no glass capability). Null is the signal the
 * coverage assertion rejects for production update-order ids.
 */
export function getDeclaredSystemClock(id) {
  // Hosts partition instantiated systems by name, after resolving manifest slots.
  const clockId = canonicalSystemId(id);
  const mapped = byId.get(clockId)?.clock;
  if (mapped) return mapped;
  const cap = SYSTEM_CAPABILITIES[clockId];
  const kind = cap && cap.capability;
  if (kind === 'hud' || kind === 'voice' || kind === 'presentation') return SYSTEM_CLOCK.GLASS;
  return null;
}

export function getSystemClock(id) {
  const declared = getDeclaredSystemClock(id);
  if (declared) return declared;
  const clockId = canonicalSystemId(id);
  if (updateOrderIdSet.has(clockId)) {
    // A registered production system with no clock declaration is a manifest bug, not a
    // default. Throw so the missing line surfaces at host init, not as a silent 60 Hz join.
    throw new Error(
      `[manifest] system '${id}' is in PRODUCTION_UPDATE_ORDER but has no declared clock —`
      + ' declare its clock in src/sim/schedule.js',
    );
  }
  // Harness/test rigs keep the historical table answer for non-manifest names.
  return SYSTEM_CLOCK.TABLE;
}

/**
 * FB-089 manifest assertion, run by the manifest tests. Returns violation strings (empty
 * when the declaration set is complete): an update-order id with no declared clock, a clock
 * entry naming no registered system, a duplicate across lists, or a clocked id that also
 * carries a glass capability.
 */
export function validateSystemClockDeclarations(updateIds = PRODUCTION_UPDATE_ORDER) {
  const violations = [];
  const declared = new Map();
  const lists = [
    [SYSTEM_CLOCK.TABLE, TABLE_CLOCK_IDS],
    [SYSTEM_CLOCK.NEAR, NEAR_CLOCK_IDS],
    [SYSTEM_CLOCK.CALENDAR, CALENDAR_CLOCK_IDS],
  ];
  const known = new Set(PRODUCTION_UPDATE_ORDER);
  for (const [clock, list] of lists) {
    for (const id of list) {
      const prev = declared.get(id);
      if (prev) violations.push(`'${id}' declared on two clocks (${prev} + ${clock})`);
      declared.set(id, clock);
      if (!known.has(id)) violations.push(`'${id}' has a ${clock} clock but is not a registered system id`);
      if (!updateIds.includes(id)) {
        violations.push(`'${id}' holds a ${clock} clock but is not in the update order (clock is dead weight)`);
      }
      const cap = SYSTEM_CAPABILITIES[id];
      const kind = cap && cap.capability;
      if (kind === 'hud' || kind === 'voice' || kind === 'presentation') {
        violations.push(`'${id}' has glass capability '${kind}' but also a ${clock} clock declaration`);
      }
    }
  }
  for (const id of updateIds) {
    if (getDeclaredSystemClock(id) == null) {
      violations.push(`'${id}' is in the update order with no declared clock`);
    }
  }
  return violations;
}

export function getDeclaredSystemModeScope(id) {
  const lookupId = canonicalSystemId(id);
  const scope = SYSTEM_MODE_DECLARATIONS[lookupId];
  return scope || null;
}

export function getSystemModeScope(id) {
  const declared = getDeclaredSystemModeScope(id);
  if (declared) return declared;
  const lookupId = canonicalSystemId(id);
  if (updateOrderIdSet.has(lookupId)) {
    throw new Error(
      `[manifest] system '${id}' is in PRODUCTION_UPDATE_ORDER but has no declared mode scope —`
      + ' declare its mode scope in src/sim/schedule.js',
    );
  }
  return ALL_SIM_MODES;
}

export function systemRunsInMode(id, mode) {
  if (!mode || mode === SIM_MODE.UNSCOPED) return true;
  const scope = getSystemModeScope(id);
  return scope.includes(mode);
}

export function validateSystemModeDeclarations(updateIds = PRODUCTION_UPDATE_ORDER) {
  const violations = [];
  const known = new Set(PRODUCTION_UPDATE_ORDER);
  for (const id of Object.keys(SYSTEM_MODE_DECLARATIONS)) {
    if (!known.has(id)) {
      violations.push(`'${id}' has a mode declaration but is not a registered system id`);
    }
    if (!updateIds.includes(id)) {
      violations.push(`'${id}' has a mode declaration but is not in the update order`);
    }
    const scope = SYSTEM_MODE_DECLARATIONS[id];
    if (!scope || (Array.isArray(scope) && scope.length === 0)) {
      violations.push(`'${id}' has an empty mode declaration`);
    } else if (Array.isArray(scope)) {
      for (const m of scope) {
        if (!ALL_SIM_MODES.includes(m)) {
          violations.push(`'${id}' declares invalid simulation mode '${m}'`);
        }
      }
    }
  }
  for (const id of updateIds) {
    if (getDeclaredSystemModeScope(id) == null) {
      violations.push(`'${id}' is in the update order with no declared mode scope`);
    }
  }
  return violations;
}

/** 60 Hz combat island: table + near + glass. Calendar owners are not in this list. */
export const PRODUCTION_COMBAT_UPDATE_ORDER = Object.freeze(
  PRODUCTION_UPDATE_ORDER.filter((id) => getSystemClock(id) !== SYSTEM_CLOCK.CALENDAR),
);

/** 1–2 Hz / event calendar pass, original relative order preserved. */
export const PRODUCTION_CALENDAR_UPDATE_ORDER = Object.freeze(
  PRODUCTION_UPDATE_ORDER.filter((id) => getSystemClock(id) === SYSTEM_CLOCK.CALENDAR),
);
