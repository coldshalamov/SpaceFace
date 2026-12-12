// The production fixed-step schedule. Add a system in its execution position;
// the other exports are projections for the queue builder and existing tools.
// Init and slot resolution live in runtime/authoritativeSystemManifest.js.
// Keep this module independent of system factories and rendering.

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

export function clockLookupId(id) {
  if (id === 'ai' || id === 'tacticalAI') return 'aiSlot';
  if (id === 'moralTrap') return 'moralTrapSystem';
  return id;
}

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
const ADVENTURE = Object.freeze([SIM_MODE.FLIGHT, SIM_MODE.YARD]);
const SWARM = Object.freeze([SIM_MODE.SWARM]);

// A near owner publishes held intent. Controls and one-shot impulses belong
// on the table. The last two arguments (period, phase) are fixed simulation
// ticks. Calendar ranks pin the stagger separately from execution order.
function row(id, modes, clock, period, phase, rank = -1) {
  return { id, modes, clock, period, phase, rank, reads: [], writes: [] };
}
function table(id, modes, period = 1, phase = 0) { return row(id, modes, SYSTEM_CLOCK.TABLE, period, phase); }
function near(id, modes, period = 1, phase = 0) { return row(id, modes, SYSTEM_CLOCK.NEAR, period, phase); }
function glass(id, modes) { return row(id, modes, SYSTEM_CLOCK.GLASS, 1, 0); }
function calendar(id, modes, rank) { return row(id, modes, SYSTEM_CLOCK.CALENDAR, CALENDAR_CLOCK_PERIOD_TICKS, 0, rank); }

// Keep collision and status work on the owning tick. Only the named scans
// receive a slower elapsed step. Period and phase use the same 60 Hz clock.
function scans(owner, ...parts) {
  owner.scans = Object.freeze(parts.map(([key, period, phase]) => Object.freeze({ key, period, phase })));
  return owner;
}

const rows = [
  table('input', ALL),
  table('autoTargetAssist', ALL),
  near('flybyFocus', ADVENTURE),
  table('telekinesis', ALL),
  table('cloak', ALL),
  near('lawSecurity', ADVENTURE, 6, 4),
  near('scanner', ADVENTURE),
  near('spectrum', ADVENTURE),
  near('scanReveal', ADVENTURE),
  calendar('buildIdentity', ALL, 0),
  near('pirateDisguise', ADVENTURE),
  near('pirateParley', ADVENTURE, 6, 4),
  near('pirateDisengage', ADVENTURE),
  calendar('aceMemory', ADVENTURE, 1),
  calendar('factionPresence', ADVENTURE, 2),
  table('nemesis', ADVENTURE),
  table('nemesisEncounter', ADVENTURE),
  table('capitalBossEncounters', ALL),
  table('kilnback', ADVENTURE),
  table('mothlight', ADVENTURE),
  table('palletJack', ADVENTURE),
  near('secondRinse', ADVENTURE, 6, 3),
  table('aiSlot', ALL),
  calendar('barkDirector', ALL, 3),
  table('aiEncounter', ALL, 6, 1),
  table('actions', ALL),
  calendar('beacons', ADVENTURE, 4),
  calendar('travelLanes', ADVENTURE, 5),
  table('orbitalGallery', ADVENTURE),
  table('kineticLeague', ADVENTURE),
  table('heroManeuvers', ALL),
  table('flightSlot', ALL),
  table('cruise', ADVENTURE),
  table('redKite', ADVENTURE),
  table('ilexArk', ADVENTURE),
  table('aiPorts', ALL),
  table('tumbleStates', ALL),
  table('collisionConsequences', ALL),
  table('stuntGrammar', ALL),
  table('weapons', ALL),
  table('countermeasures', ALL),
  table('bombs', ALL),
  table('emergentPrimitives', ALL),
  table('environmentMaterials', ALL),
  table('impulseCharges', ALL),
  table('hullBurst', ALL),
  table('mines', ALL),
  table('massSeed', ALL),
  table('uniqueLootAbilities', ALL),
  table('dockingCorridor', ADVENTURE),
  table('environmentalMachinery', ADVENTURE),
  table('survivalArena', SWARM),
  table('swarmFortify', SWARM),
  table('fields', ALL),
  table('stormChase', ADVENTURE),
  table('gyreSnare', ALL),
  table('shieldPylons', ALL),
  table('planetRuntime', ADVENTURE),
  table('morrow', ADVENTURE),
  table('vesper', ADVENTURE),
  table('bracket', ADVENTURE),
  table('ravel', ADVENTURE),
  table('solstice', ADVENTURE),
  table('rubric', ADVENTURE),
  table('ruckus', ADVENTURE),
  table('ruud', ADVENTURE),
  table('docket', ADVENTURE),
  table('industrialDisasters', ADVENTURE),
  table('salvageTender', ADVENTURE),
  table('convoyRaid', ADVENTURE),
  table('towjaw', ADVENTURE),
  table('derelictExpedition', ADVENTURE),
  table('kineticCatalysts', ADVENTURE),
  table('physics', ALL),
  table('reactiveMatter', ADVENTURE),
  table('latchNine', ADVENTURE),
  table('combat', ALL),
  near('combatOutcome', ALL, 6, 3),
  calendar('aftermathWrecks', ADVENTURE, 46),
  table('dyingHull', ALL),
  near('titles', ALL, 15, 5),
  calendar('wingMorale', ALL, 47),
  table('tetherGameplay', ALL),
  table('surrenderRecovery', ADVENTURE),
  table('shipjack', ADVENTURE),
  table('custodyConsequences', ADVENTURE),
  table('mercyService', ADVENTURE),
  table('wreckCourt', ADVENTURE),
  near('masslineTelemetry', ALL),
  table('masslineThreats', ALL),
  table('masslineImpacts', ALL),
  table('masslineSnares', ALL),
  table('masslineThrow', ALL),
  calendar('masslineImpactDamage', ALL, 50),
  table('lootShards', ADVENTURE),
  calendar('terrainAnchors', ADVENTURE, 48),
  calendar('jettisonImpulse', ADVENTURE, 49),
  table('lineHeads', ALL),
  table('volatileExposure', ADVENTURE),
  table('mining', ALL),
  table('fieldDepletion', ADVENTURE),
  near('cargo', ADVENTURE),
  table('fragileCargo', ADVENTURE),
  calendar('moistureLoss', ADVENTURE, 57),
  calendar('automation', ADVENTURE, 6),
  calendar('asteroidSites', ADVENTURE, 7),
  calendar('asteroidFormations', ADVENTURE, 8),
  near('wingmen', ADVENTURE, 6, 0),
  calendar('crafting', ADVENTURE, 9),
  calendar('economy', ADVENTURE, 10),
  calendar('intervention', ADVENTURE, 11),
  table('world', ALL),
  calendar('heistFacilities', ADVENTURE, 12),
  calendar('regionalEcology', ADVENTURE, 13),
  calendar('tensionDirector', ADVENTURE, 14),
  calendar('encounterDirector', ADVENTURE, 15),
  table('rockCore', ADVENTURE),
  table('scissorwake', ADVENTURE),
  calendar('routeFollower', ADVENTURE, 16),
  calendar('livingPoiBehaviors', ADVENTURE, 17),
  calendar('pirateRumor', ADVENTURE, 18),
  calendar('ambushSignatures', ADVENTURE, 19),
  calendar('bountyHunt', ADVENTURE, 20),
  calendar('stationSideEventDirector', ADVENTURE, 21),
  near('stationServices', ADVENTURE, 6, 1),
  calendar('stationParts', ADVENTURE, 82),
  calendar('difficultyDirector', ADVENTURE, 51),
  calendar('gateControlDirector', ADVENTURE, 22),
  calendar('salvage', ADVENTURE, 23),
  calendar('tallyThree', ADVENTURE, 24),
  calendar('lastShift', ADVENTURE, 25),
  calendar('sableVenn', ADVENTURE, 26),
  calendar('lossInvestigation', ADVENTURE, 27),
  calendar('salvageActions', ADVENTURE, 28),
  calendar('survivorPod', ADVENTURE, 29),
  calendar('rookBooth', ADVENTURE, 58),
  calendar('kesslerScale', ADVENTURE, 59),
  calendar('furnaceIntake', ADVENTURE, 73),
  calendar('gateThreeWeir', ADVENTURE, 60),
  calendar('slateColumn', ADVENTURE, 61),
  calendar('bouncer', ADVENTURE, 62),
  calendar('receipt', ADVENTURE, 63),
  calendar('mop', ADVENTURE, 64),
  calendar('tallyho', ADVENTURE, 65),
  calendar('tare', ADVENTURE, 66),
  calendar('lamplighter', ADVENTURE, 67),
  calendar('shepherd12', ADVENTURE, 68),
  calendar('quill', ADVENTURE, 69),
  calendar('holdfast', ADVENTURE, 70),
  calendar('bellhop', ADVENTURE, 71),
  table('practiceYard', ADVENTURE),
  calendar('gravedigger', ADVENTURE, 72),
  calendar('recoveryEncounter', ADVENTURE, 30),
  calendar('factions', ADVENTURE, 31),
  near('massSignature', ADVENTURE, 6, 5),
  near('faction_concord', ADVENTURE, 6, 2),
  scans(table('faction_meridian', ADVENTURE), ['ledger', 4, 0]),
  scans(table('faction_helix', ADVENTURE), ['packs', 3, 2], ['desks', 3, 0]),
  near('faction_drift', ADVENTURE, 6, 5),
  near('understoryGardens', ALL, 6, 2),
  near('fulfillmentRoutes', ADVENTURE, 6, 0),
  scans(table('pitbornCull', ADVENTURE), ['balls', 3, 0], ['yard', 3, 1]),
  scans(table('vaelLiens', ALL), ['telegraph', 3, 1], ['scan', 3, 2]),
  scans(table('archiveRedaction', ALL), ['censors', 3, 2], ['desks', 3, 1]),
  near('choirResonance', ADVENTURE, 6, 0),
  scans(near('vergeCourt', ALL, 6, 1), ['measure', 12, 1]),
  near('frontierHomesteads', ALL, 6, 1),
  calendar('sectorSim', ADVENTURE, 32),
  near('towlineTable', ADVENTURE),
  table('shipbreakingYard', ADVENTURE),
  table('rigWorkshop', ADVENTURE),
  table('counterweightCircuit', ADVENTURE),
  table('breakwaterSpur', ADVENTURE),
  near('borrowedVoice', ADVENTURE),
  near('borrowedSun', ADVENTURE, 6, 4),
  near('salvageOutfits', ADVENTURE, 6, 3),
  near('npcJobsRuntime', ADVENTURE, 6, 0),
  table('cinderglassJob', ADVENTURE),
  calendar('missions', ADVENTURE, 33),
  calendar('careerOrigins', ADVENTURE, 34),
  calendar('careerLadders', ADVENTURE, 35),
  calendar('liveCareerLadderBranches', ADVENTURE, 36),
  calendar('story', ADVENTURE, 37),
  calendar('scenarioRuntime', ADVENTURE, 38),
  table('swarmArena', SWARM),
  table('survivalWave', SWARM),
  table('swarmCourseTwists', SWARM),
  table('survivalRun', SWARM),
  table('swarmBossTricks', SWARM),
  table('swarmChain', SWARM),
  table('killReplay', ALL),
  table('killcamRecorder', ALL),
  table('survivalResults', SWARM),
  table('swarmJuice', ALL),
  table('heroBeat', ALL),
  table('swarmElites', SWARM),
  table('swarmDrops', SWARM),
  table('heat', ADVENTURE),
  near('traffic', ADVENTURE, 6, 2),
  calendar('drill', ADVENTURE, 39),
  calendar('claims', ADVENTURE, 40),
  table('chronicler', ALL),
  calendar('longBerth', ADVENTURE, 44),
  calendar('crew', ADVENTURE, 45),
  calendar('bandRadio', ADVENTURE, 41),
  table('plants', ALL),
  calendar('onboarding', ADVENTURE, 42),
  glass('masslineHud', ALL),
  glass('massSeedHud', ALL),
  glass('fieldHud', ALL),
  glass('pylonHud', ALL),
  glass('planetHud', ALL),
  glass('miningHud', ALL),
  glass('survivalHud', ALL),
  glass('swarmJuiceHud', ALL),
  glass('crucibleFocus', ALL),
  calendar('noFireAdvisory', ADVENTURE, 52),
  calendar('moralTrapSystem', ADVENTURE, 53),
  calendar('moralMemory', ADVENTURE, 74),
  calendar('special500', ADVENTURE, 75),
  calendar('special500Spectacle', ADVENTURE, 76),
  calendar('special500Question', ADVENTURE, 77),
  calendar('special500Invoice', ADVENTURE, 78),
  calendar('special500PortraitBuoys', ADVENTURE, 79),
  calendar('special500Sommelier', ADVENTURE, 80),
  calendar('special500CollectiveHours', ADVENTURE, 81),
  glass('voiceArbiter', ALL),
  calendar('mail', ADVENTURE, 54),
  calendar('worldClock', ADVENTURE, 55),
  calendar('worldPressure', ADVENTURE, 56),
  near('lineProgression', ADVENTURE, 15, 13),
  calendar('save', ALL, 43),
];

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
  ['impulseCharges', 'uniqueLootAbilities', 'charge impulse'],
  ['uniqueLootAbilities', 'fields', 'special impulses'],
  ['massSeed', 'fields', 'material flips'],
  ['flightSlot', 'dockingCorridor', 'docking command'],
  ['dockingCorridor', 'physics', 'capture assist'],
  ['fields', 'planetRuntime', 'applied fields'],
  ['planetRuntime', 'physics', 'planet impulses'],
  ['shieldPylons', 'physics', 'panel state'],
  ['physics', 'reactiveMatter', 'contact receipts'],
  ['physics', 'combat', 'swept impacts'],
  ['combat', 'combatOutcome', 'kill and surrender facts'],
  ['combatOutcome', 'aftermathWrecks', 'named losses'],
  ['aftermathWrecks', 'dyingHull', 'successor wreck'],
  ['titles', 'wingMorale', 'title aura'],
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
  const idx = byId.get(clockLookupId(id))?.rank ?? -1;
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
  return CALENDAR_CLOCK_SUB_PHASE.get(clockLookupId(id)) || 0;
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
  return byId.get(clockLookupId(id))?.scans;
}

/** Period in ticks for a cadenced system (1 = every tick). */
export function systemCadenceTicks(id) {
  const row = SYSTEM_CADENCE_TICKS[clockLookupId(id)];
  const p = row ? row[0] : 1;
  return Number.isInteger(p) && p > 1 ? p : 1;
}

/** The tick phase (0..period-1) a cadenced system runs on, fixed in the table. */
export function systemCadencePhase(id) {
  const p = systemCadenceTicks(id);
  if (p <= 1) return 0;
  const row = SYSTEM_CADENCE_TICKS[clockLookupId(id)];
  return ((row[1] | 0) % p + p) % p;
}

const DECK_PROMPT = Object.freeze({ nodeSafe: true, phase: 'platform', capability: 'hud' });

/**
 * Capability metadata for systems that need explicit classification.
 * Unlisted systems default to { nodeSafe: true, phase: 'sim' }.
 */
export const SYSTEM_CAPABILITIES = Object.freeze({
  // Event-only deck adapters. Capability stays hud: they are not a sim tick.
  // Last Shift, Ilex and Towline require the main realm's decision deck.
  // Other node-safe adapters can still clear cards during fresh-run setup.
  lastShiftPrompt: Object.freeze({ nodeSafe: false, phase: 'platform', capability: 'hud' }),
  impoundPayPrompt: DECK_PROMPT,
  warrantOfferPrompt: DECK_PROMPT,
  moralTrapPrompt: DECK_PROMPT,
  wreckChoicePrompt: DECK_PROMPT,
  sectorPostcard: DECK_PROMPT,
  dockDenyBanner: DECK_PROMPT,
  cargoConscience: DECK_PROMPT,
  priceForecastSystem: DECK_PROMPT,
  securityReadoutSystem: DECK_PROMPT,
  causeLedger: DECK_PROMPT,
  stuckTowPrompt: DECK_PROMPT,
  redKitePrompt: DECK_PROMPT,
  ilexArkPrompt: Object.freeze({ nodeSafe: false, phase: 'platform', capability: 'hud' }),
  towlineTablePrompt: Object.freeze({ nodeSafe: false, phase: 'platform', capability: 'hud' }),
  mothlightPrompt: DECK_PROMPT,
  palletJackPrompt: DECK_PROMPT,
  // The prompt deck lives on main; the authoritative offer already crosses the event bridge.
  borrowedSunPrompt: Object.freeze({ nodeSafe: false, phase: 'platform', capability: 'hud' }),
  borrowedVoicePrompt: Object.freeze({ nodeSafe: false, phase: 'platform', capability: 'hud' }),
  core: Object.freeze({ nodeSafe: true, phase: 'core', capability: 'core' }),
  aiSlot: Object.freeze({ nodeSafe: true, phase: 'sim', capability: 'ai', slot: true }),
  flightSlot: Object.freeze({ nodeSafe: true, phase: 'sim', capability: 'flight', slot: true }),
  render: Object.freeze({ nodeSafe: false, phase: 'render', capability: 'presentation' }),
  vfx: Object.freeze({ nodeSafe: false, phase: 'render', capability: 'presentation' }),
  feel: Object.freeze({ nodeSafe: false, phase: 'render', capability: 'presentation' }),
  audio: Object.freeze({ nodeSafe: false, phase: 'platform', capability: 'presentation' }),
  ui: Object.freeze({ nodeSafe: false, phase: 'platform', capability: 'presentation' }),
  shipbreakingYard: Object.freeze({ nodeSafe: true, phase: 'sim', capability: 'occupation' }),
  // nodeSafe:false is intentional (feature manifest.js): the browser driver owns the deck,
  // renderer and mixer on the main thread and must not boot in a Node production runtime.
  shipbreakingYardBrowser: Object.freeze({ nodeSafe: false, phase: 'platform', capability: 'presentation' }),
  // Event-only prompt owners — glass, no update slot, no clock declaration.
  salvageTenderPrompt: DECK_PROMPT,
  cinderglassJobPrompt: DECK_PROMPT,
  counterweightCircuit: Object.freeze({ nodeSafe: true, phase: 'sim', capability: 'occupation' }),
  counterweightCircuitPrompt: DECK_PROMPT,
  breakwaterSpur: Object.freeze({ nodeSafe: true, phase: 'sim', capability: 'occupation' }),
  breakwaterSpurPrompt: DECK_PROMPT,
  salvageOutfitsPrompt: DECK_PROMPT,
  masslineHud: Object.freeze({ nodeSafe: true, phase: 'sim', capability: 'hud', domGuarded: true }),
  survivalHud: Object.freeze({ nodeSafe: true, phase: 'sim', capability: 'hud', domGuarded: true }),
  crucibleFocus: Object.freeze({ nodeSafe: true, phase: 'sim', capability: 'hud', domGuarded: true }),
  swarmChain: Object.freeze({ nodeSafe: true, phase: 'sim', capability: 'run' }),
  swarmJuice: Object.freeze({ nodeSafe: true, phase: 'sim', capability: 'run' }),
  swarmElites: Object.freeze({ nodeSafe: true, phase: 'sim', capability: 'run' }),
  swarmBossTricks: Object.freeze({ nodeSafe: true, phase: 'sim', capability: 'run' }),
  swarmJuiceHud: Object.freeze({ nodeSafe: true, phase: 'sim', capability: 'hud', domGuarded: true }),
  killcamRecorder: Object.freeze({ nodeSafe: true, phase: 'sim', capability: 'run' }),
  massSeedHud: Object.freeze({ nodeSafe: true, phase: 'sim', capability: 'hud', domGuarded: true }),
  fieldHud: Object.freeze({ nodeSafe: true, phase: 'sim', capability: 'hud', domGuarded: true }),
  pylonHud: Object.freeze({ nodeSafe: true, phase: 'sim', capability: 'hud', domGuarded: true }),
  planetHud: Object.freeze({ nodeSafe: true, phase: 'sim', capability: 'hud', domGuarded: true }),
  miningHud: Object.freeze({ nodeSafe: true, phase: 'sim', capability: 'hud', domGuarded: true }),
  // PLACES-1 (INV-25 item 7): the arrival plate is a main-lane DOM system, not a sim system —
  // the worker lane is the production default and a DOM card that inits inside the worker never
  // mounts (workers have no document). Same posture as the HUD bank: main-lane, event-only,
  // no update slot, no clock; the worker-lane list (nodeSafeOnly) excludes it.
  sectorArrivalPlate: Object.freeze({ nodeSafe: true, phase: 'sim', capability: 'hud', domGuarded: true }),
  voiceArbiter: Object.freeze({ nodeSafe: true, phase: 'sim', capability: 'voice' }),
  save: Object.freeze({ nodeSafe: true, phase: 'sim', capability: 'persistence' }),
});

export function getSystemCapability(id) {
  return SYSTEM_CAPABILITIES[id] || Object.freeze({ nodeSafe: true, phase: 'sim', capability: 'gameplay' });
}


/**
 * The declared clock for a registered system id, or null when the id carries no clock
 * declaration (not in any clock list and no glass capability). Null is the signal the
 * coverage assertion rejects for production update-order ids.
 */
export function getDeclaredSystemClock(id) {
  // Hosts partition instantiated systems by name, after resolving manifest slots.
  // Both AI backends inherit aiSlot's clock after slot resolution.
  // moralTrap's object name is not the manifest id; without the alias it is clocked as table.
  const clockId = clockLookupId(id);
  const mapped = byId.get(clockId)?.clock;
  if (mapped) return mapped;
  const cap = SYSTEM_CAPABILITIES[id];
  const kind = cap && cap.capability;
  if (kind === 'hud' || kind === 'voice' || kind === 'presentation') return SYSTEM_CLOCK.GLASS;
  return null;
}

export function getSystemClock(id) {
  const declared = getDeclaredSystemClock(id);
  if (declared) return declared;
  const clockId = clockLookupId(id);
  if (PRODUCTION_UPDATE_ORDER.includes(clockId)) {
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

/**
 * Owners that sleep while they hold no owed work. The value names the O(1) probe the owner
 * exports on its system object; the fixed-step stepper (both its measured and unmeasured paths)
 * skips the owner's update on a tick whose probe answers false. The owner still gets its clock
 * stamp for the tick, so the dt it receives on waking is unchanged. The probe must answer true
 * whenever update() would do anything: a false answer is a promise that update() is a no-op.
 * Owners keep their mode scope in SYSTEM_MODE_DECLARATIONS (a Swarm owner that sleeps here still
 * runs in Swarm the moment it owes work). Their kill/spawn listeners are bus-synchronous, so no
 * event waits on an owner's update.
 */
export const SYSTEM_IDLE = Object.freeze({
  vaelLiens: 'hasWork',
  understoryGardens: 'hasWork',
  archiveRedaction: 'hasWork',
  vergeCourt: 'hasWork',
  frontierHomesteads: 'hasWork',
});

export function getDeclaredSystemModeScope(id) {
  const lookupId = clockLookupId(id);
  const scope = SYSTEM_MODE_DECLARATIONS[lookupId];
  return scope || null;
}

export function getSystemModeScope(id) {
  const declared = getDeclaredSystemModeScope(id);
  if (declared) return declared;
  const lookupId = clockLookupId(id);
  if (PRODUCTION_UPDATE_ORDER.includes(lookupId)) {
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

/**
 * Strictly single-door event scopes for hot gameplay bus events (physics:impact, combat:damage,
 * entity:killed, entity:destroyed, entity:spawned, projectile:hit, combat:fire).
 *
 * Systems that may still maintain shared cross-mode ledgers, arena wrecks, faction/law causality,
 * career records, or player rewards (aftermathWrecks, factions, lawSecurity, world, mining,
 * combatOutcome, lootShards, aceMemory, deedRecord, lossLedger, provenanceLedger, onboarding,
 * titles, chronicler, dyingHull, wingMorale, barkDirector, killReplay, chainKills, etc.) are
 * deliberately ABSENT so their listeners stay unscoped in every mode.
 */
const EVENT_SCOPE_SWARM_SET = Object.freeze(new Set(SWARM));
const EVENT_SCOPE_COMBAT_FLIGHT_SET = Object.freeze(new Set(ALL));
const EVENT_SCOPE_ADVENTURE_SET = Object.freeze(new Set(ADVENTURE));

const STRICT_EVENT_MODE_SCOPES = Object.freeze({
  // Impact receipts belong to both flight routes.
  swarmJuice: EVENT_SCOPE_COMBAT_FLIGHT_SET,
  // Strictly Swarm-only systems (never active in Adventure flight/yard)
  survivalWave: EVENT_SCOPE_SWARM_SET,
  survivalRewards: EVENT_SCOPE_SWARM_SET,
  survivalResults: EVENT_SCOPE_SWARM_SET,
  survivalArena: EVENT_SCOPE_SWARM_SET,
  swarmArena: EVENT_SCOPE_SWARM_SET,
  swarmFortify: EVENT_SCOPE_SWARM_SET,
  swarmSupply: EVENT_SCOPE_SWARM_SET,
  swarmDrops: EVENT_SCOPE_SWARM_SET,
  swarmChain: EVENT_SCOPE_SWARM_SET,
  swarmElites: EVENT_SCOPE_SWARM_SET,
  swarmCourseTwists: EVENT_SCOPE_SWARM_SET,
  swarmBossTricks: EVENT_SCOPE_SWARM_SET,
  survivalRun: EVENT_SCOPE_SWARM_SET,

  // Strictly Adventure-sector characters, berths, occupations, expeditions and POIs
  morrow: EVENT_SCOPE_ADVENTURE_SET,
  vesper: EVENT_SCOPE_ADVENTURE_SET,
  bracket: EVENT_SCOPE_ADVENTURE_SET,
  ravel: EVENT_SCOPE_ADVENTURE_SET,
  solstice: EVENT_SCOPE_ADVENTURE_SET,
  rubric: EVENT_SCOPE_ADVENTURE_SET,
  ruckus: EVENT_SCOPE_ADVENTURE_SET,
  ruud: EVENT_SCOPE_ADVENTURE_SET,
  docket: EVENT_SCOPE_ADVENTURE_SET,
  tallyThree: EVENT_SCOPE_ADVENTURE_SET,
  lastShift: EVENT_SCOPE_ADVENTURE_SET,
  redKite: EVENT_SCOPE_ADVENTURE_SET,
  sableVenn: EVENT_SCOPE_ADVENTURE_SET,
  ilexArk: EVENT_SCOPE_ADVENTURE_SET,
  kilnback: EVENT_SCOPE_ADVENTURE_SET,
  mothlight: EVENT_SCOPE_ADVENTURE_SET,
  palletJack: EVENT_SCOPE_ADVENTURE_SET,
  secondRinse: EVENT_SCOPE_ADVENTURE_SET,
  survivorPod: EVENT_SCOPE_ADVENTURE_SET,
  rookBooth: EVENT_SCOPE_ADVENTURE_SET,
  kesslerScale: EVENT_SCOPE_ADVENTURE_SET,
  furnaceIntake: EVENT_SCOPE_ADVENTURE_SET,
  gateThreeWeir: EVENT_SCOPE_ADVENTURE_SET,
  slateColumn: EVENT_SCOPE_ADVENTURE_SET,
  bouncer: EVENT_SCOPE_ADVENTURE_SET,
  receipt: EVENT_SCOPE_ADVENTURE_SET,
  mop: EVENT_SCOPE_ADVENTURE_SET,
  tallyho: EVENT_SCOPE_ADVENTURE_SET,
  tare: EVENT_SCOPE_ADVENTURE_SET,
  lamplighter: EVENT_SCOPE_ADVENTURE_SET,
  shepherd12: EVENT_SCOPE_ADVENTURE_SET,
  quill: EVENT_SCOPE_ADVENTURE_SET,
  holdfast: EVENT_SCOPE_ADVENTURE_SET,
  bellhop: EVENT_SCOPE_ADVENTURE_SET,
  practiceYard: EVENT_SCOPE_ADVENTURE_SET,
  gravedigger: EVENT_SCOPE_ADVENTURE_SET,
  recoveryEncounter: EVENT_SCOPE_ADVENTURE_SET,
  borrowedSun: EVENT_SCOPE_ADVENTURE_SET,
  borrowedVoice: EVENT_SCOPE_ADVENTURE_SET,
  breakwaterSpur: EVENT_SCOPE_ADVENTURE_SET,
  cinderglassJob: EVENT_SCOPE_ADVENTURE_SET,
  counterweightCircuit: EVENT_SCOPE_ADVENTURE_SET,
  salvageTender: EVENT_SCOPE_ADVENTURE_SET,
  salvageOutfits: EVENT_SCOPE_ADVENTURE_SET,
  rigWorkshop: EVENT_SCOPE_ADVENTURE_SET,
  towlineTable: EVENT_SCOPE_ADVENTURE_SET,
  shipbreakingYard: EVENT_SCOPE_ADVENTURE_SET,
  varianceAdjustmentBerth: EVENT_SCOPE_ADVENTURE_SET,
  convoyRaid: EVENT_SCOPE_ADVENTURE_SET,
  towjaw: EVENT_SCOPE_ADVENTURE_SET,
  derelictExpedition: EVENT_SCOPE_ADVENTURE_SET,
  industrialDisasters: EVENT_SCOPE_ADVENTURE_SET,
  kineticCatalysts: EVENT_SCOPE_ADVENTURE_SET,
  reactiveMatter: EVENT_SCOPE_ADVENTURE_SET,
  orbitalGallery: EVENT_SCOPE_ADVENTURE_SET,
  kineticLeague: EVENT_SCOPE_ADVENTURE_SET,
  heistFacilities: EVENT_SCOPE_ADVENTURE_SET,
  asteroidSites: EVENT_SCOPE_ADVENTURE_SET,
  asteroidFormations: EVENT_SCOPE_ADVENTURE_SET,

  // Strictly Adventure faction-strange, ecology, traffic, missions, economy and piracy systems
  faction_concord: EVENT_SCOPE_ADVENTURE_SET,
  faction_meridian: EVENT_SCOPE_ADVENTURE_SET,
  faction_helix: EVENT_SCOPE_ADVENTURE_SET,
  faction_drift: EVENT_SCOPE_ADVENTURE_SET,
  // understoryGardens, vaelLiens, archiveRedaction, vergeCourt and frontierHomesteads
  // are deliberately absent here: their kill/spawn listeners own cross-mode causality for
  // work that survives into Swarm, so scoping them to Adventure would drop in-step arena
  // receipts even though their updates now run there.
  fulfillmentRoutes: EVENT_SCOPE_ADVENTURE_SET,
  pitbornCull: EVENT_SCOPE_ADVENTURE_SET,
  choirResonance: EVENT_SCOPE_ADVENTURE_SET,
  sectorSim: EVENT_SCOPE_ADVENTURE_SET,
  regionalEcology: EVENT_SCOPE_ADVENTURE_SET,
  tensionDirector: EVENT_SCOPE_ADVENTURE_SET,
  encounterDirector: EVENT_SCOPE_ADVENTURE_SET,
  livingPoiBehaviors: EVENT_SCOPE_ADVENTURE_SET,
  rockCore: EVENT_SCOPE_ADVENTURE_SET,
  scissorwake: EVENT_SCOPE_ADVENTURE_SET,
  routeFollower: EVENT_SCOPE_ADVENTURE_SET,
  uniqueWrecks: EVENT_SCOPE_ADVENTURE_SET,
  traffic: EVENT_SCOPE_ADVENTURE_SET,
  npcJobsRuntime: EVENT_SCOPE_ADVENTURE_SET,
  economy: EVENT_SCOPE_ADVENTURE_SET,
  missions: EVENT_SCOPE_ADVENTURE_SET,
  careerOrigins: EVENT_SCOPE_ADVENTURE_SET,
  careerLadders: EVENT_SCOPE_ADVENTURE_SET,
  liveCareerLadderBranches: EVENT_SCOPE_ADVENTURE_SET,
  bountyHunt: EVENT_SCOPE_ADVENTURE_SET,
  pirateDisguise: EVENT_SCOPE_ADVENTURE_SET,
  pirateParley: EVENT_SCOPE_ADVENTURE_SET,
  pirateDisengage: EVENT_SCOPE_ADVENTURE_SET,
  pirateRumor: EVENT_SCOPE_ADVENTURE_SET,
  ambushSignatures: EVENT_SCOPE_ADVENTURE_SET,
  nemesis: EVENT_SCOPE_ADVENTURE_SET,
  nemesisEncounter: EVENT_SCOPE_ADVENTURE_SET,
  surrenderRecovery: EVENT_SCOPE_ADVENTURE_SET,
  shipjack: EVENT_SCOPE_ADVENTURE_SET,
  custodyConsequences: EVENT_SCOPE_ADVENTURE_SET,
  mercyService: EVENT_SCOPE_ADVENTURE_SET,
  wreckCourt: EVENT_SCOPE_ADVENTURE_SET,
  wingmen: EVENT_SCOPE_ADVENTURE_SET,
  crew: EVENT_SCOPE_ADVENTURE_SET,
  worldPressure: EVENT_SCOPE_ADVENTURE_SET,
  bandRadio: EVENT_SCOPE_ADVENTURE_SET,
  fragileCargo: EVENT_SCOPE_ADVENTURE_SET,
  volatileExposure: EVENT_SCOPE_ADVENTURE_SET,
  latchNine: EVENT_SCOPE_ADVENTURE_SET,
  travelLanes: EVENT_SCOPE_ADVENTURE_SET,
  cruise: EVENT_SCOPE_ADVENTURE_SET,
  dockingCorridor: EVENT_SCOPE_ADVENTURE_SET,
  environmentalMachinery: EVENT_SCOPE_ADVENTURE_SET,
  planetRuntime: EVENT_SCOPE_ADVENTURE_SET,
  stormChase: EVENT_SCOPE_ADVENTURE_SET,
  salvage: EVENT_SCOPE_ADVENTURE_SET,
  salvageActions: EVENT_SCOPE_ADVENTURE_SET,
  lossInvestigation: EVENT_SCOPE_ADVENTURE_SET,
  cargo: EVENT_SCOPE_ADVENTURE_SET,
  crafting: EVENT_SCOPE_ADVENTURE_SET,
  automation: EVENT_SCOPE_ADVENTURE_SET,
  fieldDepletion: EVENT_SCOPE_ADVENTURE_SET,
  moistureLoss: EVENT_SCOPE_ADVENTURE_SET,
  intervention: EVENT_SCOPE_ADVENTURE_SET,
});

export function getSystemEventModeScope(id) {
  if (!id) return null;
  const lookupId = clockLookupId(id);
  return STRICT_EVENT_MODE_SCOPES[lookupId] || null;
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
