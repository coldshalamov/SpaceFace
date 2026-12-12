// Authoritative boot order, platform admission and profile resolution.
// The fixed-step schedule in src/sim/schedule.js owns all update declarations.
import { PRODUCTION_UPDATE_ORDER, SYSTEM_CAPABILITIES, getSystemCapability } from '../sim/schedule.js';
export * from '../sim/schedule.js';

import { LEGACY47A_SYSTEM_IDS, LEGACY47A_TACTICAL_SYSTEM_IDS } from './runtimeProfiles.js';

/** Platform presentation systems attached only on the browser registry path. */
export const PRESENTATION_PLATFORM_IDS = Object.freeze([
  'render',
  'vfx',
  'feel',
  'audio',
  'ui',
  // Pro-experience browser driver (nodeSafe:false — deck, renderer and mixer live on the
  // main thread; the sim owner 'shipbreakingYard' stays node-safe).
  'shipbreakingYardBrowser',
]);

const PRESENTATION_SET = new Set(PRESENTATION_PLATFORM_IDS);

/**
 * Production init order — matches the createRegistry production system set.
 * baseline. Includes presentation platform IDs so the browser path can materialize an
 * identical full list; Node consumers filter with isNodeSafeSystemId.
 * Invariant: every PRODUCTION_UPDATE_ORDER id must also appear here (update ⊆ init).
 */
export const PRODUCTION_INIT_ORDER = Object.freeze([
  'core', 'runSession', 'survivalWave', 'survivalRewards', 'survivalDraft', 'survivalResults', 'killReplay', 'chainKills', 'killcamRecorder',
  'survivalAnnounce', 'survivalArena', 'swarmArena', 'swarmFortify', 'swarmSupply', 'swarmDrops', 'swarmChain', 'swarmJuice', 'swarmElites', 'swarmCourseTwists', 'survivalRun', 'voiceArbiter', 'input', 'autoTargetAssist', 'flybyFocus', 'telekinesis', 'cloak',
  'scanner', 'spectrum', 'scanReveal', 'buildIdentity', 'lawSecurity', 'pirateDisguise', 'pirateParley',
  'pirateDisengage', 'aceMemory', 'barkDirector', 'aiSlot', 'dockingCorridor', 'physics', 'latchNine',
  'aiPorts', 'reactiveMatter', 'orbitalGallery', 'kineticLeague', 'tumbleStates', 'collisionConsequences', 'stuntGrammar', 'aiEncounter', 'actions', 'heroManeuvers', 'flightSlot',
  'cruise', 'weapons', 'countermeasures', 'impulseCharges', 'hullBurst', 'mines', 'bombs', 'emergentPrimitives', 'environmentMaterials', 'massSeed',
  'uniqueLootAbilities', 'fields', 'stormChase', 'gyreSnare', 'shieldPylons', 'environmentalMachinery', 'planetRuntime', 'combat', 'combatOutcome', 'aftermathWrecks', 'dyingHull',
  // Packet 09 (Three Capitals): the score system validates helpers.routeCombatDamage /
  // getCombatCapabilities at init, so it initialises after the combat kernel installs them.
  'capitalBossEncounters',
  // SWARM-BOSSES-1: the five late champions' trick state. It reads the combat damage route
  // and the capital fight record, so it initialises after both owners exist.
  'swarmBossTricks',
  // memorialThief is a uniqueWrecks sub-object (no id, no clock). Do not add it here.
  'uniqueWrecks', 'titles', 'wingMorale', 'tetherGameplay', 'heroBeat', 'surrenderRecovery', 'shipjack', 'custodyConsequences',
  'mercyService', 'wreckCourt', 'masslineTelemetry', 'masslineThreats', 'masslineImpacts', 'masslineSnares', 'masslineThrow',
  'masslineImpactDamage', 'lootShards', 'understoryGardens', 'fulfillmentRoutes', 'pitbornCull', 'vaelLiens', 'archiveRedaction', 'choirResonance', 'vergeCourt', 'frontierHomesteads', 'terrainAnchors', 'jettisonImpulse', 'volatileExposure', 'mining',
  'fieldDepletion', 'cargo', 'fragileCargo', 'moistureLoss', 'economy', 'automation', 'asteroidSites',
  'industrialDisasters',
  'asteroidFormations', 'wingmen', 'intervention', 'lossLedger', 'provenanceLedger', 'chronicler', 'factionPresence',
  'spawnBudget', 'world', 'heistFacilities', 'regionalEcology', 'tensionDirector', 'derelictExpedition', 'encounterDirector', 'convoyRaid', 'towjaw', 'kineticCatalysts', 'rockCore', 'scissorwake',
  // Nemesis packet: the arc engine (nemesis) decides and schedules, the encounter host
  // (nemesisEncounter) drains one spawn request per fixed step, and nemesisSignals routes
  // voice/toast receipts — event-only, registered but never ticked.
  'nemesis', 'nemesisEncounter', 'nemesisSignals', 'routeFollower',
  'travelLanes', 'livingPoiBehaviors', 'pirateRumor', 'ambushSignatures', 'bountyHunt',
  'stationSideEventDirector', 'stationContacts', 'stationContactLoadBoundary',
  'stationServices', 'stationParts', 'difficultyDirector',
  'gateControlDirector', 'morrow', 'vesper', 'bracket', 'ravel', 'solstice', 'rubric', 'ruckus', 'ruud', 'docket', 'wexTicket', 'salvage', 'tallyThree', 'lastShift', 'lastShiftPrompt', 'redKite', 'redKitePrompt', 'sableVenn', 'ilexArk', 'ilexArkPrompt', 'kilnback', 'mothlight', 'mothlightPrompt', 'palletJack', 'palletJackPrompt', 'secondRinse', 'lossInvestigation', 'salvageActions', 'survivorPod', 'rookBooth', 'kesslerScale', 'furnaceIntake', 'gateThreeWeir', 'slateColumn', 'bouncer', 'receipt', 'mop', 'tallyho', 'tare', 'lamplighter', 'shepherd12', 'quill', 'holdfast', 'bellhop', 'practiceYard', 'gravedigger',
  // (the eight faction-signature owners above already init at line 41 — the earlier
  // duplicate block here was a merge artifact; init ids are unique)
  'recoveryEncounter', 'factions',
  // §34 faction-signature rows: mass/heat sensor model (513), Concord formation lock (515),
  // Meridian cargo spines (516), Helix false-flag packs + lien drones (526), Drift claim pylons (530).
  'massSignature', 'faction_concord', 'faction_meridian', 'faction_helix', 'faction_drift',
  // w-501: the §7.1 behavior heads' sim owner — event-only (tether:whipImpact subscription),
  // no update slot, no clock, same posture as customsPrompt.
  'lineHeads',
  'sectorSim', 'towlineTable', 'towlineTablePrompt', 'shipbreakingYard', 'shipbreakingYardBrowser', 'rigWorkshop', 'salvageTender', 'salvageTenderPrompt', 'cinderglassJob', 'cinderglassJobPrompt', 'counterweightCircuit', 'counterweightCircuitPrompt', 'breakwaterSpur', 'breakwaterSpurPrompt', 'borrowedSun', 'borrowedSunPrompt', 'borrowedVoice', 'borrowedVoicePrompt', 'salvageOutfits', 'salvageOutfitsPrompt', 'npcJobsRuntime', 'careerOrigins',
  'careerLadders', 'liveCareerLadderBranches', 'missions', 'careerContracts',
  'economyContracts', 'postEndingReplay', 'story', 'scenarioRuntime',
  'presentationOrchestrator', 'presentationAdapters', 'ships', 'crafting', 'heat', 'traffic',
  'varianceAdjustmentBerth',
  'drill', 'claims', 'beacons', 'bandRadio', 'plants', // plants: PL-101..PL-256 world-reacts bank; after bandRadio so the radio floor is settled before plants speak
  'v2FlavorRuntime', 'longBerth', 'crew', 'onboarding', 'masslineHud',
  // J6: massSeedHud is in UPDATE_ORDER (DOM-guarded HUD) — must also init so helpers bind.
  // miningHud: the mining beam's vent/rich-core/seam instrument — event-mirrored, DOM-guarded,
  // ticks only to place the world-anchored dial (same posture as the sibling HUDs).
  'massSeedHud', 'fieldHud', 'pylonHud', 'planetHud', 'miningHud', 'survivalHud', 'swarmJuiceHud', 'crucibleFocus', 'sectorPostcard', 'sectorArrivalPlate', 'dockDenyBanner', 'stationBroadcast',
  'hazardHints', 'noFireAdvisory', 'bulkHaulTag', 'causeLedger', 'customsPrompt',
  // impoundPayPrompt, moralTrapPrompt and wreckChoicePrompt are event-only like customsPrompt —
  // init order matters (bus subscriptions); all are deliberately absent from
  // PRODUCTION_UPDATE_ORDER.
  'impoundPayPrompt', 'warrantOfferPrompt', 'moralTrapPrompt', 'wreckChoicePrompt', 'stuckTowPrompt',
  // deedRecord: the world-remembers ledger was a lookup-only entry — it materialized but never
  // initialized, so its receipt listeners never attached and the deed record stayed empty in
  // production (found while wiring PULSE-HISTORY). Event-only: no update, no clock.
  'deedRecord',
  // historyWear (PULSE-HISTORY, row 440): event-only like the prompts — it listens on
  // lossLedger:recorded and dock:docked, projects the deed ledger into trinket/decal intents and
  // memorial arrays, and is deliberately absent from PRODUCTION_UPDATE_ORDER.
  'historyWear',
  'cargoConscience', 'securityReadoutSystem', 'priceForecastSystem', 'contractClausesSystem',
  'moralTrapSystem',
  // moralMemory (EXP-25 / R-3a9d5dc fix): the reactive debt ledger's registered runtime.
  // init attaches the moralMemory:* action verbs to the bus; its update is the 30 s
  // simTime-bucketed consequence pass (pressure escalation, offer expiry, witness
  // souring). Calendar clock beside its moralTrapSystem neighbor — see below.
  'moralMemory',
  // special500: the 500-entry special catalog runtime. init subscribes the receipt events;
  // update is the 0.5 s self-throttled trigger sweep (calendar clock, matches CHECK_S).
  'special500',
  // special500Spectacle: the spectacle leg owner (Phase 2). init subscribes
  // 'special500:spectacle' (parked, drained per update — the director's receipt pattern);
  // update plays each firing's authored registry steps off state.simTime through the
  // existing owner seams (presentation:vfxCue / news:publish). Presentation dispatch only.
  'special500Spectacle',
  // special500 Phase 2 choice/vendor legs, each keyed off the director's fired flags (never
  // re-evaluating the trigger): special500Question runs SP2-012's reply-listen interpreter
  // (bus listeners + a simTime window); special500Invoice runs SP2-044's pay-or-refuse invoice
  // (simTime deadline, economy/factions intents); special500PortraitBuoys rebuilds SP1-193's
  // corridor buoy line from authored data + the deed record and settles the story-priced
  // commission; special500Sommelier settles SP2-065's pour through the economy, cargo and
  // factions intents. All four are bus/state readers with plain-named flags — node-safe.
  'special500Question',
  'special500Invoice',
  'special500PortraitBuoys',
  'special500Sommelier',
  // special500 Phase 2 batch 18 counter legs: event-only readers of receipts other owners
  // already emit (dock:docked, combat:damage, player:death) — like historyWear/deedRecord,
  // init-only subscriptions with plain-named flag writes, deliberately absent from
  // PRODUCTION_UPDATE_ORDER; special500CollectiveHours carries the one accrual clock and
  // joins the update order from there.
  'special500DockLedger',
  'special500HullLog',
  'special500ReadEverything',
  'special500CollectiveHours',
  // Incoming event-only legs: canonical dock/death receipts and an explicit public choice.
  // No update slot or additional polling clock.
  'special500Confessional',
  'special500DeathBell',
  'special500ForgeKaraoke',
  // PULSE-MAIL (435) / PULSE-TIME (439): listener+tick delivery and the world calendar's
  // transition announcer — both slow observers on the calendar clock.
  // worldPressure (§34 rows 520–523): the tide/gate-audit/slow-gray owner — reads
  // settled aftermath + understory facts, writes only state.worldPressure.
  // lineProgression (rows 498–501): the Line's tonnage/class/strain memory — listens on
  // the tether bus, writes only state.lineProgression.
  'mail', 'worldClock', 'worldPressure', 'lineProgression',
  'render', 'vfx', 'feel', 'audio', 'ui', 'save',
]);

/** Slot IDs resolved from settings.gameplay backends (not fixed module singletons). */
export const SLOT_SYSTEM_IDS = Object.freeze(['aiSlot', 'flightSlot']);

export function isPresentationPlatformId(id) {
  return PRESENTATION_SET.has(id);
}

/**
 * Modules with live game-world behavior that are NOT registered systems (MACH-01). Each entry
 * names the manifest system id that owns its clock — an undeclared ticker is a manifest
 * violation. `owned` means the module exports no init/update and the owning system drives its
 * entry points from its own registered tick and event handlers.
 */
export const OWNED_RUNTIME_MODULES = Object.freeze({
  // createMemorialThief(uniqueWrecks) returns { sync, killed, clear }; uniqueWrecks — an
  // event-driven registered system — drives sync() from its 'economy:tick' listener and
  // killed() from 'entity:killed'. The thief has no independent tick.
  memorialThief: Object.freeze({
    owner: 'uniqueWrecks',
    tick: 'owned',
    driven: Object.freeze(['economy:tick', 'entity:killed']),
  }),
  // createScavengerOccupationSwitch(uniqueWrecks) returns { departed, jobComplete, killed,
  // sync, clear, status }; uniqueWrecks — an event-driven registered system — drives departed
  // from 'wreckEcology:departed', jobComplete from 'npcjobs:complete', killed from
  // 'entity:killed', and sync from its 'economy:tick' listener. The switch has no own tick.
  scavengerOccupationSwitch: Object.freeze({
    owner: 'uniqueWrecks',
    tick: 'owned',
    driven: Object.freeze(['wreckEcology:departed', 'npcjobs:complete', 'entity:killed', 'economy:tick']),
  }),
});

export function isNodeSafeSystemId(id) {
  if (PRESENTATION_SET.has(id)) return false;
  const cap = SYSTEM_CAPABILITIES[id];
  if (cap && cap.nodeSafe === false) return false;
  return true;
}

/**
 * The worker/Node lane's materialization set: nodeSafe AND not main-lane
 * presentation. nodeSafe platform-phase and domGuarded systems are owned by the
 * main thread (core/registry.js isMainLanePresentationSystemId): their bus
 * listeners are UI listeners, and a nodeSafeOnly runtime — the sim worker —
 * must never order them. swarmJuiceHud subscribing `swarm:bossIntro` inside the
 * worker and reading `document` is the leak this closes (FIX-04); their
 * sim-side effects reach the main lane through the event bridge instead.
 */
export function isWorkerLaneSystemId(id) {
  if (!isNodeSafeSystemId(id)) return false;
  const cap = getSystemCapability(id);
  return cap.phase !== 'platform' && cap.domGuarded !== true;
}

/**
 * Authoritative init IDs for a named system set.
 * @param {'production'|'legacy47a'} systemSet
 * @param {{ tacticalAI?: boolean, nodeSafeOnly?: boolean }} [opts]
 */
export function getAuthoritativeInitOrder(systemSet, opts = {}) {
  let ids;
  if (systemSet === 'legacy47a') {
    ids = opts.tacticalAI ? LEGACY47A_TACTICAL_SYSTEM_IDS : LEGACY47A_SYSTEM_IDS;
    // createSimulation always prepends core; include it for full init identity when requested.
    if (opts.includeCore !== false) ids = Object.freeze(['core', ...ids]);
  } else {
    ids = PRODUCTION_INIT_ORDER;
  }
  if (opts.nodeSafeOnly) {
    return Object.freeze(ids.filter(isWorkerLaneSystemId));
  }
  return ids;
}

/**
 * Authoritative update-order IDs for a named system set.
 * legacy47a uses the curated list order (createSimulation steps in registration order).
 */
export function getAuthoritativeUpdateOrder(systemSet, opts = {}) {
  let ids;
  if (systemSet === 'legacy47a') {
    const init = getAuthoritativeInitOrder('legacy47a', { ...opts, includeCore: false });
    ids = init;
  } else {
    ids = PRODUCTION_UPDATE_ORDER;
  }
  if (opts.nodeSafeOnly) {
    return Object.freeze(ids.filter(isWorkerLaneSystemId));
  }
  return ids;
}

/** Stable manifest identity payload (IDs + capabilities only — no factories). */
export function getManifestIdentityPayload() {
  return {
    schema: 'spaceface.authoritativeSystemManifest.v1',
    productionInitOrder: PRODUCTION_INIT_ORDER,
    productionUpdateOrder: PRODUCTION_UPDATE_ORDER,
    legacy47aSystemIds: LEGACY47A_SYSTEM_IDS,
    presentationPlatformIds: PRESENTATION_PLATFORM_IDS,
    slotSystemIds: SLOT_SYSTEM_IDS,
  };
}
