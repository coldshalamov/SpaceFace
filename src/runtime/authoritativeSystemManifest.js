// Authoritative system manifest — single source of truth for system IDs, init order,
// update order, slot markers, and Node-safety. This module is import-boundary pure:
// it does NOT import render/UI/audio/DOM system factories (directive §5).
//
// Callers materialize system objects via a systemLookup map (createRegistry provides
// the full browser table; Node sims provide a Node-safe subset).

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

/**
 * Production sim update order — matches createRegistry UPDATE_ORDER.
 * Excludes pure render-phase systems; includes DOM-guarded HUD systems that no-op under Node.
 * `save` ticks last so interval autosave actually runs (event saves still fire from their owners).
 */
export const PRODUCTION_UPDATE_ORDER = Object.freeze([
  'input', 'autoTargetAssist', 'flybyFocus', 'telekinesis', 'cloak', 'lawSecurity', 'scanner',
  'spectrum', 'scanReveal', 'buildIdentity', 'pirateDisguise', 'pirateParley', 'pirateDisengage',
  'aceMemory', 'factionPresence',
  // Nemesis ordering contract (integration notes §2): engine → encounter host → tacticalAI,
  // so the AI sees spawned rival entities and current fire gates on the same fixed tick.
  // Packet 09 ordering contract (integration notes §3): the capital score sits immediately
  // before the tactical slot so its published orders precede AI action consumption on the SAME
  // fixed tick, and its observation reads the subsystem/status transitions the previous tick's
  // combat pass committed (kernel capabilities are effective by then). The fire gate itself also
  // re-runs inside tacticalAI on both full-decision and cached ticks, so a score-owned capital
  // can never double-fire through stock intent.
  'nemesis', 'nemesisEncounter', 'capitalBossEncounters', 'kilnback', 'mothlight', 'palletJack', 'secondRinse', 'aiSlot', 'barkDirector', 'aiEncounter', 'actions',
  'beacons', 'travelLanes', 'orbitalGallery', 'kineticLeague', 'heroManeuvers', 'flightSlot', 'cruise', 'redKite', 'ilexArk', 'aiPorts', 'tumbleStates',
  // Bombs and emergent primitives read the shared chargeDetonate edge before impulseCharges consumes it.
  'collisionConsequences', 'stuntGrammar', 'weapons', 'countermeasures', 'bombs', 'emergentPrimitives', 'environmentMaterials', 'impulseCharges', 'hullBurst', 'mines', 'massSeed',
  'uniqueLootAbilities', 'dockingCorridor', 'environmentalMachinery',
  // Arena toys intercept shots and update field strengths before fields and physics resolve this tick.
  // gyreSnare shares fields' slot contract: it queues its pull/hold/launch impulses on the physics
  // membrane so this tick's solve applies them (one slot later they'd always be a tick stale).
  'survivalArena', 'swarmFortify', 'fields', 'stormChase', 'gyreSnare', 'shieldPylons', 'planetRuntime', 'morrow', 'vesper', 'bracket', 'ravel', 'solstice', 'rubric', 'ruckus', 'ruud', 'docket', 'industrialDisasters', 'salvageTender', 'convoyRaid', 'towjaw', 'derelictExpedition', 'kineticCatalysts', 'physics', 'reactiveMatter', 'latchNine', 'combat',
  'combatOutcome', 'aftermathWrecks', 'dyingHull', 'titles', 'wingMorale', 'tetherGameplay', 'surrenderRecovery',
  'shipjack', 'custodyConsequences', 'mercyService', 'wreckCourt', 'masslineTelemetry', 'masslineThreats', 'masslineImpacts',
  'masslineSnares', 'masslineThrow', 'masslineImpactDamage', 'lootShards', 'terrainAnchors', 'jettisonImpulse',
  // lineHeads: §7.1 behavior heads move or join live bodies on the same settled tick
  // (train chaining, barb drag, sympathy momentum, staple channels) — the massline
  // physics row's contract, before physics read the pose it already consumed.
  'lineHeads',
  // NXB-008: exposure-driven volatile cargo state; its own 15-tick gate limits the pass,
  // so it runs on the full-rate table clock beside lootShards/fragileCargo.
  'volatileExposure', 'mining', 'fieldDepletion', 'cargo', 'fragileCargo', 'moistureLoss', 'automation', 'asteroidSites',
  'asteroidFormations', 'wingmen', 'crafting', 'economy', 'intervention', 'world',
  'heistFacilities',
  'regionalEcology', 'tensionDirector', 'encounterDirector', 'rockCore', 'scissorwake', 'routeFollower', 'livingPoiBehaviors', 'pirateRumor',
  'ambushSignatures', 'bountyHunt', 'stationSideEventDirector', 'stationServices', 'stationParts',
  'difficultyDirector', 'gateControlDirector',
  'salvage', 'tallyThree', 'lastShift', 'sableVenn', 'lossInvestigation', 'salvageActions', 'survivorPod', 'rookBooth', 'kesslerScale', 'furnaceIntake', 'gateThreeWeir', 'slateColumn', 'bouncer', 'receipt', 'mop', 'tallyho', 'tare', 'lamplighter', 'shepherd12', 'quill', 'holdfast', 'bellhop', 'practiceYard', 'gravedigger', 'recoveryEncounter',
  'factions',
  // §34 rows 513/515/516/526/530: these five tick real per-step work — the sweep-ring
  // sensor model, formation lock, coupler snap, flag-flip/lien dwell, and pylon claims all
  // read the settled post-physics positions of this tick, so they sit after 'factions'.
  'massSignature', 'faction_concord', 'faction_meridian', 'faction_helix', 'faction_drift',
  // faction-strange rows 517–532: gardens/trains/cull/liens/redaction/choir/court/homesteads
  // tick real per-step work (biomass digest, anchor/lien dwell, court sessions) — init-only
  // registration would silently never run their update().
  'understoryGardens', 'fulfillmentRoutes', 'pitbornCull', 'vaelLiens',
  'archiveRedaction', 'choirResonance', 'vergeCourt', 'frontierHomesteads',
  'sectorSim', 'towlineTable', 'shipbreakingYard', 'rigWorkshop', 'counterweightCircuit', 'breakwaterSpur', 'borrowedVoice', 'borrowedSun', 'salvageOutfits', 'npcJobsRuntime', 'cinderglassJob', 'missions', 'careerOrigins', 'careerLadders',
  'liveCareerLadderBranches', 'story', 'scenarioRuntime',
  // survivalWave: materializes the planned wave through spawnBudget and reports the cleared
  // receipt. Immediately before survivalRun so a wave cleared this tick advances the phase this tick.
  // survivalRun: Survival phase machine. After combat/world/spawn/scenario receipts this tick
  // (wave-cleared arrives as an explicit event, never an entity count); before heat/HUD/presentation.
  'swarmArena', 'survivalWave', 'swarmCourseTwists', 'survivalRun', 'swarmBossTricks',
  // swarmChain: the kill chain. It ticks only to notice a lapse, and it reads the phase
  // survivalRun has already settled this tick.
  // killcamRecorder: the instant kill-cam tape (DEMO_READINESS §4). A read-only pose
  // recorder over the same settled phase and entity list, one slot after the kill-replay
  // ring; it writes nothing but its own ring buffers.
  'swarmChain', 'killReplay', 'killcamRecorder',
  // survivalResults: holds a Swarm death's Run Over plate until the world clock says the
  // explosion has played (RESULTS_DEATH_DELAY_S). Otherwise event-driven; its update is one compare.
  'survivalResults',
  // swarmJuice: the arcade juice detector. It reads the same settled phase and the kill
  // receipts this tick committed, and ticks for the hit-stop lease and the boss bar.
  'swarmJuice',
  // heroBeat: the one sim owner of the 0.8 s hero-beat gate (thrown heavy, plough, razor, boss).
  // Event-driven; its update is empty, but it keeps the table clock so the gate is declared.
  'heroBeat',
  // swarmElites: the Threat/affix/perk runtime (SWARM-06). It stamps a wave's spawn receipts
  // once per body and reads the same settled phase — after swarmJuice so the cohort stamps
  // precede the HUDs' readout this tick.
  'swarmElites',
  // swarmDrops: the eight Pit drops; ticks effect timers, Loose Cannon and drop TTLs.
  'swarmDrops',
  'heat', 'traffic', 'drill', 'claims', 'chronicler', 'longBerth', 'crew',
  'bandRadio', 'plants', 'onboarding', 'masslineHud', 'massSeedHud', 'fieldHud', 'pylonHud', 'planetHud', 'miningHud',
  // survivalHud: the Crucible run readout. After survivalRun/survivalWave so it reads the phase
  // and census this tick advanced to; DOM-guarded so Node no-ops.
  'survivalHud',
  // swarmJuiceHud: the arcade layer over the same settled tick — hero, popups, boss bar.
  'swarmJuiceHud',
  // crucibleFocus: hides campaign-only panels while a Crucible run is live. Reads the phase after
  // the readout above has, and only ever toggles one class on the UI root.
  'crucibleFocus',
  // noFireAdvisory: the station no-fire ring watch. Its tick only tracks ring inside/outside so an
  // exit re-arms the advisory bark — observer-only, writes nothing the sim consumes.
  'noFireAdvisory',
  // moralTrapSystem: the trap-reveal drive. Its tick fires only a same-sector fork whose
  // short post-undock delay has elapsed (m._trapRevealAt); every other path stays event-driven.
  // A mission without a pending reveal makes it a two-comparison no-op. Sits before
  // voiceArbiter so a reveal it speaks is collected on the same tick.
  'moralTrapSystem',
  // moralMemory: the debt ledger's consequence tick — tickMoralMemory self-gates on a
  // 30 s simTime bucket (MORAL_TICK_S), so the call is one floor+compare when no new
  // bucket has arrived; escalation/offer/witness work is all 480–1200 s scale. Same
  // posture as moralTrapSystem above: verbs are bus events, the clocked pass is the
  // expiry lane. Before voiceArbiter so a same-tick escalated collect lands together.
  'moralMemory',
  // special500: sweeps the catalog after the story/deed/salvage owners have settled this
  // tick, so receipts and flags they produced are visible; comms lines it emits are
  // collected by voiceArbiter below on the same tick.
  'special500',
  // special500Spectacle: plays the spectacle legs the director fired THIS tick, same tick,
  // so a beat authored atS:0 lands with the noticing line. Emits presentation/news only;
  // before voiceArbiter like the director, and after it in init (the subscription exists
  // before the sweep that emits the event).
  'special500Spectacle',
  // special500 Phase 2 legs: read the flags the director wrote THIS tick (fresh-window reads
  // tolerate a cohort of latency), resolve their simTime windows, and emit comms/deck offers
  // that voiceArbiter and the UI collect on the same tick.
  'special500Question',
  'special500Invoice',
  'special500PortraitBuoys',
  'special500Sommelier',
  // special500 Phase 2 batch 18: SP1-173's logged-labor accrual — dt sums only while the
  // Ceres Belt sector is held and flight runs; a 2 Hz pass is generous for a seconds-scale
  // tally. The batch's other counter legs are event-only (init-only, above).
  'special500CollectiveHours',
  'voiceArbiter',
  // PULSE-MAIL / PULSE-TIME: mail delivery and calendar announcements run after the story
  // and deed systems so same-tick triggers resolve before letters and headlines go out.
  // worldPressure: the day-scale tide/audit/gray pass runs on the same calendar cadence,
  // after story and salvage so the day's clears and beats are settled facts when it reads.
  // lineProgression: ticks the held-mass strain clock off the same settled tick the tether
  // owner produced; its bus listeners do the tonnage crediting.
  'mail', 'worldClock', 'worldPressure', 'lineProgression',
  'save',
]);

/** Slot IDs resolved from settings.gameplay backends (not fixed module singletons). */
export const SLOT_SYSTEM_IDS = Object.freeze(['aiSlot', 'flightSlot']);

/**
 * Capability metadata for systems that need explicit classification.
 * Unlisted systems default to { nodeSafe: true, phase: 'sim' }.
 */
export const SYSTEM_CAPABILITIES = Object.freeze({
  // Event-only deck adapters. Capability stays hud: they are not a sim tick.
  // Last Shift, Ilex and Towline require the main realm's decision deck.
  // Other node-safe adapters can still clear cards during fresh-run setup.
  lastShiftPrompt: Object.freeze({ nodeSafe: false, phase: 'platform', capability: 'hud' }),
  redKitePrompt: Object.freeze({ nodeSafe: true, phase: 'platform', capability: 'hud' }),
  ilexArkPrompt: Object.freeze({ nodeSafe: false, phase: 'platform', capability: 'hud' }),
  towlineTablePrompt: Object.freeze({ nodeSafe: false, phase: 'platform', capability: 'hud' }),
  mothlightPrompt: Object.freeze({ nodeSafe: true, phase: 'platform', capability: 'hud' }),
  palletJackPrompt: Object.freeze({ nodeSafe: true, phase: 'platform', capability: 'hud' }),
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
  salvageTenderPrompt: Object.freeze({ nodeSafe: true, phase: 'platform', capability: 'hud' }),
  cinderglassJobPrompt: Object.freeze({ nodeSafe: true, phase: 'platform', capability: 'hud' }),
  counterweightCircuit: Object.freeze({ nodeSafe: true, phase: 'sim', capability: 'occupation' }),
  counterweightCircuitPrompt: Object.freeze({ nodeSafe: true, phase: 'platform', capability: 'hud' }),
  breakwaterSpur: Object.freeze({ nodeSafe: true, phase: 'sim', capability: 'occupation' }),
  breakwaterSpurPrompt: Object.freeze({ nodeSafe: true, phase: 'platform', capability: 'hud' }),
  salvageOutfitsPrompt: Object.freeze({ nodeSafe: true, phase: 'platform', capability: 'hud' }),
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

export function getSystemCapability(id) {
  return SYSTEM_CAPABILITIES[id] || Object.freeze({ nodeSafe: true, phase: 'sim', capability: 'gameplay' });
}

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

export function calendarCohortIndex(id) {
  const idx = CALENDAR_CLOCK_IDS.indexOf(clockLookupId(id));
  // Capability-clocked ids outside the list land in the last cohort deterministically.
  return ((idx % CALENDAR_CLOCK_COHORTS) + CALENDAR_CLOCK_COHORTS) % CALENDAR_CLOCK_COHORTS;
}

export const CALENDAR_CLOCK_IDS = Object.freeze([
  'buildIdentity', 'aceMemory', 'factionPresence', 'barkDirector', 'beacons', 'travelLanes',
  'automation', 'asteroidSites', 'asteroidFormations', 'crafting', 'economy', 'intervention',
  'heistFacilities', 'regionalEcology', 'tensionDirector', 'encounterDirector', 'routeFollower', 'livingPoiBehaviors',
  'pirateRumor', 'ambushSignatures', 'bountyHunt', 'stationSideEventDirector', 'gateControlDirector',
  'salvage', 'tallyThree', 'lastShift', 'sableVenn', 'lossInvestigation', 'salvageActions', 'survivorPod', 'recoveryEncounter',
  'factions', 'sectorSim', 'missions', 'careerOrigins', 'careerLadders', 'liveCareerLadderBranches',
  'story', 'scenarioRuntime', 'drill', 'claims', 'bandRadio', 'onboarding', 'save', 'longBerth', 'crew',
  // Ecology/morale are event-driven; the 60 Hz tick only expires or reseeds. 2 Hz is enough.
  'aftermathWrecks', 'wingMorale',
  // Event-driven owners whose update() is an empty registry placeholder.
  'terrainAnchors', 'jettisonImpulse', 'masslineImpactDamage',
  // FB-089 moves — pure observers / slow owners whose own code shows no per-tick physics:
  // pacing director: stances dwell for seconds and mults ramp on elapsed dt — nothing is
  // written per frame that a 2 Hz cadence changes.
  'difficultyDirector',
  // noFireAdvisory: the tick only tracks ring inside/outside to re-arm the advisory bark;
  // the bark itself emits on the combat:fire event, not the tick.
  'noFireAdvisory',
  // moralTrapSystem: fires the reveal fork once simTime passes _trapRevealAt; every other
  // path is already event-driven.
  'moralTrapSystem',
  // PULSE rows 435/439: letter delivery evaluates at most once a second; the calendar's
  // transition announcements are day-scale work — 2 Hz is generous for both.
  'mail', 'worldClock',
  // §34 rows 520–523: tide/audit/gray all step on the 600 s world day; the only
  // sub-day work is a cheap same-sector scaffold check — 2 Hz is plenty.
  'worldPressure',
  // row 542 Drift's hook: ice sublimates in sun; a seconds-scale drip is calendar work,
  // not a per-frame pass. Appended last so every existing cohort index stays put.
  'moistureLoss',
  // row 542 Rook's hook: the pad census reads settled wrecks on the 2 Hz pass.
  'rookBooth',
  // row 542 Kessler's hook: the weigh-slip plate reads settled pods on the 2 Hz pass.
  'kesslerScale',
  // row 542 Hale+Dree's hook: the Gate 3 weir census sweeps for cordon entries on the 2 Hz pass.
  'gateThreeWeir',
  // row 542 Slate's hook: the column's proximity read is a seconds-scale census.
  'slateColumn',
  // row 506 BOUNCER: the door robot's drift-home pass is a seconds-scale census.
  'bouncer',
  // row 506 RECEIPT: the printer's follow-steering + batch flush is a seconds-scale census.
  'receipt',
  // row 506 MOP: the clean-up patrol is a seconds-scale census.
  'mop',
  // row 506 TALLYHO: the hunt board's quarry/rival census is a seconds-scale read;
  // the event pump covers spawn/kill bursts, the tick covers expiry and steering.
  'tallyho',
  // row 506 TARE: the scale deck census reads settled bodies on the 2 Hz pass.
  'tare',
  // row 506 LAMPLIGHTER: the arm ring and stock census is a seconds-scale read.
  'lamplighter',
  // row 506 SHEPHERD-12: the flock census and patrol walk are a seconds-scale read.
  'shepherd12',
  // row 506 QUILL: the read ring and drift-home are a seconds-scale read.
  'quill',
  // row 506 HOLDFAST: the crack meter, clamp seats, and drift-home are a seconds-scale read.
  'holdfast',
  // row 506 BELLHOP: the floor restock and drift-home are a seconds-scale read
  // (the judging itself is event-driven off physics:impact).
  'bellhop',
  // row 506 GRAVEDIGGER: the race, the bury, and the pit are a seconds-scale read.
  'gravedigger',
  // W-BOOKS-0-2 row 533: the CR-FEED mouth census reads edible bodies inside the ring on
  // the 2 Hz pass. Appended last so every existing cohort index stays put.
  'furnaceIntake',
  // R-3a9d5dc fix: the moral ledger already self-throttles tickMoralMemory to one pass
  // per 30 s simTime bucket — the 2 Hz declaration only schedules that check. Appended
  // last so every existing cohort index stays put.
  'moralMemory',
  // special500: the catalog sweep self-throttles to 0.5 s of simTime (CHECK_S), which is
  // exactly this clock's period. Appended last so every cohort index stays put.
  'special500',
  // special500Spectacle: plays authored beats off state.simTime; the 2 Hz pass is finer
  // than every authored atS gap and matches its director's cadence. Appended last so
  // every existing cohort index stays put.
  'special500Spectacle',
  // special500 Phase 2 legs: window/expiry resolution and world reads at the director's own
  // cadence (0.5 s simTime), appended last so every existing cohort index stays put.
  'special500Question',
  'special500Invoice',
  'special500PortraitBuoys',
  'special500Sommelier',
  // special500 Phase 2 batch 18: SP1-173's logged-labor accrual — dt sums only while the
  // Ceres Belt sector is held and flight runs; a 2 Hz pass is generous for a seconds-scale
  // tally. Appended last so every existing cohort index stays put.
  'special500CollectiveHours',
  // fh2-u-station-parts: the fuel-tank part owner — anchored-body sync, crew repair deadlines
  // and welder posts are seconds-scale berth work. Appended last so every cohort index stays put.
  'stationParts',
]);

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

/**
 * Fixed cadences (ENGINE job 6). A system listed here runs on one tick in every N of the 60 Hz
 * step, on a phase fixed by its id — never by machine load — and receives the elapsed sim time
 * since its last run as dt (the calendar stamping). Steering they write (data.intent) is a held
 * desire that flight applies every tick, so motion stays smooth between runs. Periods divide the
 * 30-tick calendar period so the pre-partitioned tick queues stay exact. Physics, flight, weapons,
 * damage and the player's own controls are never listed: they run every tick.
 */
export const SYSTEM_CADENCE_TICKS = Object.freeze({
  // [period ticks, phase]: phases are assigned so no two heavy owners share a tick.
  npcJobsRuntime: [6, 0],   // 10 Hz: job intents, worksite bookkeeping
  aiEncounter: [6, 1],      // 10 Hz: encounter director
  traffic: [6, 2],          // 10 Hz: route intents, convoy bookkeeping
  combatOutcome: [6, 3],    // 10 Hz: flee/surrender receipts
  lawSecurity: [6, 4],      // 10 Hz: patrols, witnesses, wanted sweep
  titles: [15, 5],          // 4 Hz: title/reputation observers
  // SIM-RATE-TIERS-BREADTH batch A — Adventure ambient + faction owners at 10 Hz.
  // Phases are load-spread across the six 10 Hz lanes (audit sim-hot-path-events.txt §2
  // weights), never two heavy owners on one tick. Each received the elapsed-simTime dt
  // the cadence stamping supplies, so dwell/accumulator work stays exact.
  // ilexArk, archiveRedaction, vaelLiens, faction_helix, faction_meridian and pitbornCull
  // were audited back to TABLE: their update issues one-shot physics commands
  // (queuePhysicsImpulse / aiManeuver.request) for visible bodies — consumed once per
  // step, so a cadenced owner under-thrusts them 6x (proved by test/ilex-ark.test.mjs).
  choirResonance: [6, 0],
  fulfillmentRoutes: [6, 0],
  vergeCourt: [6, 1],
  frontierHomesteads: [6, 1],
  understoryGardens: [6, 2],
  secondRinse: [6, 3],
  borrowedSun: [6, 4],
  massSignature: [6, 5],
  // SIM-RATE-TIERS-BREADTH batch B — remaining 'only-needs-recent' audit rows that react
  // to the player inside a fight: 10 Hz keeps hostile/encounter reactions inside 100 ms.
  wingmen: [6, 0],
  stationServices: [6, 1],
  faction_concord: [6, 2],
  salvageOutfits: [6, 3],
  pirateParley: [6, 4],
  faction_drift: [6, 5],
  // Ledger-speed bookkeeping (Line tonnage/class memory): 4 Hz like titles.
  lineProgression: [15, 13],
});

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

export const NEAR_CLOCK_IDS = Object.freeze([
  'flybyFocus', 'scanner', 'spectrum', 'scanReveal', 'lawSecurity', 'pirateDisguise', 'pirateParley',
  'pirateDisengage', 'aiSlot', 'aiEncounter', 'traffic', 'titles',
  'towlineTable', 'borrowedVoice', 'npcJobsRuntime',
  // Pro-experience outfit table: near clock per its integration contract (update after
  // borrowedVoice, before npcJobsRuntime) — the prompt is glass and event-only.
  'salvageOutfits',
  // Observer receipts; primary ticks already throttle internally. Catch-up extra steps
  // must not rescan the island just to notice a flee flag.
  'combatOutcome',
  // Dirty-flag mass recompute; catch-up extra steps do not change the hold.
  'cargo',
  // FB-089: observer telemetry republished each active tick — a catch-up extra step would
  // only repaint the same kinematics read, so it does not belong on the table.
  'masslineTelemetry',
  // SIM-RATE-TIERS-BREADTH — cadenced owners (SYSTEM_CADENCE_TICKS) ride the near clock:
  // they fire on their fixed phase of primary ticks and skip catch-up extra steps, where
  // a table entry would re-run their whole pass just to stay recent. The accumulated
  // elapsed dt lands on their next phase tick.
  'secondRinse', 'borrowedSun', 'massSignature', 'lineProgression',
  'wingmen', 'stationServices',
  'faction_concord', 'faction_drift',
  'understoryGardens', 'fulfillmentRoutes',
  'choirResonance', 'vergeCourt', 'frontierHomesteads',
]);

/**
 * FB-089 — the table clock is now a declaration, not a default. Every id in
 * PRODUCTION_UPDATE_ORDER must appear in exactly one of TABLE_CLOCK_IDS, NEAR_CLOCK_IDS,
 * or CALENDAR_CLOCK_IDS, or carry a glass capability (hud/voice/presentation).
 * validateSystemClockDeclarations() is run by the manifest tests (and getSystemClock
 * throws for an undeclared production id) so a new system added to the update order
 * without a clock entry fails with its id named — it can no longer join the 60 Hz tick
 * by forgetting a line.
 */
export const TABLE_CLOCK_IDS = Object.freeze([
  // Input and control owners — per-tick player intent and assists.
  'input', 'autoTargetAssist', 'telekinesis', 'cloak', 'actions', 'reactiveMatter', 'orbitalGallery', 'kineticLeague', 'mercyService', 'wreckCourt',
  // Physical-integration owners that feed the physics step. A control or impulse is consumed once
  // per fixed step, so on a catch-up frame they must run on every step, not once per frame:
  // aiPorts flushes (and replays) the AI's maneuvers, planetRuntime queues planet drag/heat/harvest.
  'aiPorts', 'planetRuntime',
  // Flight + physics authorities: single writers of position/velocity.
  'heroManeuvers', 'flightSlot', 'cruise', 'tumbleStates', 'physics', 'dockingCorridor', 'latchNine', 'scissorwake', 'redKite', 'ilexArk', 'kilnback', 'mothlight', 'palletJack',
  // Nemesis: arc engine cadence + per-fixed-step spawn-request drain.
  'nemesis', 'nemesisEncounter',
  // Capital score publishes orders the tactical slot reads the same tick.
  'capitalBossEncounters',
  // Combat/contact owners and damage single-writers.
  'collisionConsequences', 'stuntGrammar', 'weapons', 'countermeasures', 'bombs',
  'emergentPrimitives', 'environmentMaterials', 'impulseCharges', 'hullBurst', 'mines', 'massSeed',
  'uniqueLootAbilities', 'fields', 'stormChase', 'gyreSnare', 'shieldPylons', 'environmentalMachinery',
  // Anchored set-pieces queue physics impulses every tick.
  'morrow', 'vesper', 'bracket', 'ravel', 'solstice', 'rubric', 'ruckus', 'ruud', 'docket',
  // PORT-PRO-FIVE expeditions queue real physics impulses on the physics membrane every tick.
  'convoyRaid', 'towjaw', 'derelictExpedition', 'kineticCatalysts',
  // plants: the PL-101..PL-256 world-reacts bank. Per-tick pass-through (each plant
  // internally gates its scans to ~1 Hz), needed at table cadence for lamp timers,
  // tow latches and the Pit round seams.
  'plants',
  // Combat island: damage/attachment/custody owners at combat cadence.
  'combat', 'dyingHull', 'tetherGameplay', 'surrenderRecovery', 'shipjack', 'custodyConsequences',
  // rockCore: flail chain constraint must resolve on the 60 Hz step (5-link stability proof).
  'rockCore',
  // Massline physics owners (throws, snares, impact resolution move or damage bodies).
  // lineHeads rides the same row: §7.1 head behaviors are per-step body work.
  'masslineThreats', 'masslineImpacts', 'masslineSnares', 'masslineThrow', 'lineHeads',
  // Debris/damage owners with live bodies or timed expiry.
  'lootShards', 'mining', 'fieldDepletion', 'fragileCargo',
  // NXB-008 volatile cargo exposure: table clock; the system's own tick%15 gate limits the pass.
  'volatileExposure',
  // practiceYard: the crusher-mouth and recall pass reads settled body positions every
  // tick — a thrown stone crosses the mouth in well under a calendar period.
  'practiceYard',
  // Survival/Crucible phase machines and per-tick recorders.
  'survivalArena', 'swarmArena', 'swarmFortify', 'survivalWave', 'survivalRun', 'swarmChain',
  'survivalResults', 'killReplay', 'killcamRecorder',
  // swarmJuice: hit-stop lease decay and boss-bar polling want the 60 Hz step.
  'swarmJuice',
  // heroBeat: the sim hero-beat gate (0.8 s on state.simTime) is declared on the table clock.
  'heroBeat',
  // swarmElites: affix stamps and live perk effects read the wave the same tick it materializes.
  'swarmElites',
  // swarmCourseTwists: rider releases, theft touches and yardmaster reversals all read the
  // same settled tick the wave and the freight owner already ran.
  'swarmCourseTwists',
  // swarmBossTricks: the late champions' trick clocks (wing break, crane stagger, Anvil
  // contact pay, Regent drag/crack) read the same settled tick the wave and the score ran.
  'swarmBossTricks',
  // swarmDrops: effect timers and the turret fire on the 60 Hz step.
  'swarmDrops',
  // Fleet movement owner, world bounds/sector authority, WANTED-heat single writer.
  'world', 'heat',
  // Chronicler: fact events must land on the tick that creates them (its FB-090 quiet
  // latch already covers the idle pole).
  'chronicler',
  // Pro-experience owners — salvageTender publishes this tick's bounded berth force and
  // industrialDisasters queues tether impulses immediately before physics; the yard and
  // workshop observe the settled tick and run their own body work on the 60 Hz step.
  'shipbreakingYard', 'rigWorkshop', 'salvageTender', 'industrialDisasters',
  // Counterweight Circuit observes the settled post-physics tick like the yard
  // and workshop — attempt legs read committed positions and impact receipts.
  'counterweightCircuit', 'breakwaterSpur', 'cinderglassJob',
  // §34 faction owners audited back from a [6] cadence (SIM-RATE-TIERS-BREADTH): their
  // update calls queuePhysicsImpulse / aiManeuver.request per step on visible patrol,
  // courier, collector and convoy bodies — one-shot commands, not held intents — so a
  // 10 Hz owner under-thrusts them (proved by test/ilex-ark.test.mjs). They stay table
  // until the steering moves to a held intent like traffic's data.intent.
  'faction_meridian', 'faction_helix', 'pitbornCull', 'vaelLiens', 'archiveRedaction',
]);

const CLOCK_BY_ID = new Map();
for (const id of CALENDAR_CLOCK_IDS) CLOCK_BY_ID.set(id, SYSTEM_CLOCK.CALENDAR);
for (const id of NEAR_CLOCK_IDS) CLOCK_BY_ID.set(id, SYSTEM_CLOCK.NEAR);
for (const id of TABLE_CLOCK_IDS) CLOCK_BY_ID.set(id, SYSTEM_CLOCK.TABLE);

/**
 * The declared clock for a registered system id, or null when the id carries no clock
 * declaration (not in any clock list and no glass capability). Null is the signal the
 * coverage assertion rejects for production update-order ids.
 */
export function getDeclaredSystemClock(id) {
  // Hosts partition instantiated systems by name, after resolving manifest slots. Both AI
  // backends must retain aiSlot's near clock or every extra catch-up step repeats full AI.
  // moralTrap's object name is not the manifest id; without the alias it is clocked as table.
  const clockId = clockLookupId(id);
  const mapped = CLOCK_BY_ID.get(clockId);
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
      + ' add it to TABLE_CLOCK_IDS, NEAR_CLOCK_IDS, or CALENDAR_CLOCK_IDS',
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
  const known = new Set([...PRODUCTION_UPDATE_ORDER, ...PRODUCTION_INIT_ORDER]);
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

const MODE_SCOPE_ALWAYS = ALL_SIM_MODES;
// The yard is flight-equivalent: adventure owners, flight-only exploration and combat-flight
// owners all run there. Only SWARM-only systems stay out. DOCKED has no scope at all.
const MODE_SCOPE_ADVENTURE = Object.freeze([SIM_MODE.FLIGHT, SIM_MODE.YARD]);
const MODE_SCOPE_FLIGHT_ONLY = Object.freeze([SIM_MODE.FLIGHT, SIM_MODE.YARD]);
const MODE_SCOPE_COMBAT_FLIGHT = Object.freeze([SIM_MODE.FLIGHT, SIM_MODE.SWARM, SIM_MODE.YARD]);
const MODE_SCOPE_SWARM_ONLY = Object.freeze([SIM_MODE.SWARM]);

export const SYSTEM_MODE_DECLARATIONS = Object.freeze({
  // Input and core state authorities
  input: MODE_SCOPE_ALWAYS,
  actions: MODE_SCOPE_ALWAYS,
  buildIdentity: MODE_SCOPE_ALWAYS,
  titles: MODE_SCOPE_ALWAYS,
  chronicler: MODE_SCOPE_ALWAYS,
  voiceArbiter: MODE_SCOPE_ALWAYS,
  save: MODE_SCOPE_ALWAYS,
  world: MODE_SCOPE_ALWAYS,
  physics: MODE_SCOPE_ALWAYS,

  // HUD and Glass (DOM-guarded). fh2-engine-sim-31: these stay ALWAYS on purpose — the
  // worker lane excludes them by capability (isWorkerLaneSystemId drops domGuarded under
  // nodeSafeOnly) and the main-lane presentation registry drives their DOM work, while the
  // browser in-process queue still steps them in Swarm. Do not rescope to ADVENTURE:
  // survivalHud/swarmJuiceHud/crucibleFocus are Swarm presentation owners.
  masslineHud: MODE_SCOPE_ALWAYS,
  massSeedHud: MODE_SCOPE_ALWAYS,
  fieldHud: MODE_SCOPE_ALWAYS,
  pylonHud: MODE_SCOPE_ALWAYS,
  planetHud: MODE_SCOPE_ALWAYS,
  miningHud: MODE_SCOPE_ALWAYS,
  survivalHud: MODE_SCOPE_ALWAYS,
  swarmJuiceHud: MODE_SCOPE_ALWAYS,
  crucibleFocus: MODE_SCOPE_ALWAYS,

  // Swarm / Crucible arena systems
  survivalArena: MODE_SCOPE_SWARM_ONLY,
  swarmFortify: MODE_SCOPE_SWARM_ONLY,
  swarmArena: MODE_SCOPE_SWARM_ONLY,
  survivalWave: MODE_SCOPE_SWARM_ONLY,
  survivalRun: MODE_SCOPE_SWARM_ONLY,
  survivalResults: MODE_SCOPE_SWARM_ONLY,
  swarmChain: MODE_SCOPE_SWARM_ONLY,
  // killReplay owns the Adventure pose tape too (trailer landmarks, one-off dressing, the worker
  // pose mirror), so it runs wherever a pilot flies — E3's SWARM_ONLY scoping silently stopped
  // Adventure recording.
  killReplay: MODE_SCOPE_COMBAT_FLIGHT,
  // The death camera is the same feature in both doors: gameOverScreen stages `adventure-killcam`
  // on an Adventure defeat, so the tape that feeds it must be read wherever the pilot flies.
  killcamRecorder: MODE_SCOPE_COMBAT_FLIGHT,
  swarmJuice: MODE_SCOPE_COMBAT_FLIGHT,
  swarmElites: MODE_SCOPE_SWARM_ONLY,
  swarmDrops: MODE_SCOPE_SWARM_ONLY,
  swarmCourseTwists: MODE_SCOPE_SWARM_ONLY,
  swarmBossTricks: MODE_SCOPE_SWARM_ONLY,

  // Flight & Swarm Combat systems (active when piloting or fighting, inactive when docked)
  autoTargetAssist: MODE_SCOPE_COMBAT_FLIGHT,
  telekinesis: MODE_SCOPE_COMBAT_FLIGHT,
  cloak: MODE_SCOPE_COMBAT_FLIGHT,
  flightSlot: MODE_SCOPE_COMBAT_FLIGHT,
  heroManeuvers: MODE_SCOPE_COMBAT_FLIGHT,
  tumbleStates: MODE_SCOPE_COMBAT_FLIGHT,
  aiSlot: MODE_SCOPE_COMBAT_FLIGHT,
  barkDirector: MODE_SCOPE_COMBAT_FLIGHT,
  aiEncounter: MODE_SCOPE_COMBAT_FLIGHT,
  aiPorts: MODE_SCOPE_COMBAT_FLIGHT,
  collisionConsequences: MODE_SCOPE_COMBAT_FLIGHT,
  heroBeat: MODE_SCOPE_COMBAT_FLIGHT,
  stuntGrammar: MODE_SCOPE_COMBAT_FLIGHT,
  weapons: MODE_SCOPE_COMBAT_FLIGHT,
  countermeasures: MODE_SCOPE_COMBAT_FLIGHT,
  bombs: MODE_SCOPE_COMBAT_FLIGHT,
  emergentPrimitives: MODE_SCOPE_COMBAT_FLIGHT,
  environmentMaterials: MODE_SCOPE_COMBAT_FLIGHT,
  impulseCharges: MODE_SCOPE_COMBAT_FLIGHT,
  hullBurst: MODE_SCOPE_COMBAT_FLIGHT,
  mines: MODE_SCOPE_COMBAT_FLIGHT,
  massSeed: MODE_SCOPE_COMBAT_FLIGHT,
  uniqueLootAbilities: MODE_SCOPE_COMBAT_FLIGHT,
  fields: MODE_SCOPE_COMBAT_FLIGHT,
  gyreSnare: MODE_SCOPE_COMBAT_FLIGHT,
  stormChase: MODE_SCOPE_FLIGHT_ONLY,
  shieldPylons: MODE_SCOPE_COMBAT_FLIGHT,
  combat: MODE_SCOPE_COMBAT_FLIGHT,
  combatOutcome: MODE_SCOPE_COMBAT_FLIGHT,
  dyingHull: MODE_SCOPE_COMBAT_FLIGHT,
  wingMorale: MODE_SCOPE_COMBAT_FLIGHT,

  // Open-World Adventure systems (Flight + Yard, not in Swarm; Docked is frozen)
  nemesis: MODE_SCOPE_ADVENTURE,
  latchNine: MODE_SCOPE_ADVENTURE,
  aftermathWrecks: MODE_SCOPE_ADVENTURE,
  shipjack: MODE_SCOPE_ADVENTURE,
  custodyConsequences: MODE_SCOPE_ADVENTURE,
  mercyService: MODE_SCOPE_ADVENTURE,
  wreckCourt: MODE_SCOPE_ADVENTURE,
  cargo: MODE_SCOPE_ADVENTURE,
  crafting: MODE_SCOPE_ADVENTURE,
  economy: MODE_SCOPE_ADVENTURE,
  stationSideEventDirector: MODE_SCOPE_ADVENTURE,
  stationServices: MODE_SCOPE_ADVENTURE,
  stationParts: MODE_SCOPE_ADVENTURE,
  difficultyDirector: MODE_SCOPE_ADVENTURE,
  gateControlDirector: MODE_SCOPE_ADVENTURE,
  factions: MODE_SCOPE_ADVENTURE,
  // These five faction owners deliberately keep their physical work alive in a Swarm
  // arena: equipped heads, cast/court/homestead/reef bodies and already-open obligations
  // still tick there, while each owner's dormant gate keeps an empty book from starting
  // Adventure traffic. Scoping them out of SWARM skips that gate entirely.
  vaelLiens: MODE_SCOPE_COMBAT_FLIGHT,
  archiveRedaction: MODE_SCOPE_COMBAT_FLIGHT,
  vergeCourt: MODE_SCOPE_COMBAT_FLIGHT,
  frontierHomesteads: MODE_SCOPE_COMBAT_FLIGHT,
  sectorSim: MODE_SCOPE_ADVENTURE,
  rigWorkshop: MODE_SCOPE_ADVENTURE,
  borrowedSun: MODE_SCOPE_ADVENTURE,
  missions: MODE_SCOPE_ADVENTURE,
  careerOrigins: MODE_SCOPE_ADVENTURE,
  careerLadders: MODE_SCOPE_ADVENTURE,
  liveCareerLadderBranches: MODE_SCOPE_ADVENTURE,
  story: MODE_SCOPE_ADVENTURE,
  scenarioRuntime: MODE_SCOPE_ADVENTURE,
  heat: MODE_SCOPE_ADVENTURE,
  drill: MODE_SCOPE_ADVENTURE,
  claims: MODE_SCOPE_ADVENTURE,
  longBerth: MODE_SCOPE_ADVENTURE,
  crew: MODE_SCOPE_ADVENTURE,
  bandRadio: MODE_SCOPE_ADVENTURE,
  plants: MODE_SCOPE_COMBAT_FLIGHT, // the plant bank lives in both doors (flight + swarm + yard)
  onboarding: MODE_SCOPE_ADVENTURE,
  noFireAdvisory: MODE_SCOPE_ADVENTURE,
  moralTrapSystem: MODE_SCOPE_ADVENTURE,
  moralMemory: MODE_SCOPE_ADVENTURE,
  special500: MODE_SCOPE_ADVENTURE,
  special500Spectacle: MODE_SCOPE_ADVENTURE,
  special500Question: MODE_SCOPE_ADVENTURE,
  special500Invoice: MODE_SCOPE_ADVENTURE,
  special500PortraitBuoys: MODE_SCOPE_ADVENTURE,
  special500Sommelier: MODE_SCOPE_ADVENTURE,
  special500CollectiveHours: MODE_SCOPE_ADVENTURE,
  mail: MODE_SCOPE_ADVENTURE,
  worldClock: MODE_SCOPE_ADVENTURE,
  worldPressure: MODE_SCOPE_ADVENTURE,
  lineProgression: MODE_SCOPE_ADVENTURE,

  // Open-World Flight & Yard exploration (Flight + Yard, not in Swarm; Docked is frozen)
  flybyFocus: MODE_SCOPE_FLIGHT_ONLY,
  scanner: MODE_SCOPE_FLIGHT_ONLY,
  spectrum: MODE_SCOPE_FLIGHT_ONLY,
  scanReveal: MODE_SCOPE_FLIGHT_ONLY,
  lawSecurity: MODE_SCOPE_FLIGHT_ONLY,
  pirateDisguise: MODE_SCOPE_FLIGHT_ONLY,
  pirateParley: MODE_SCOPE_FLIGHT_ONLY,
  pirateDisengage: MODE_SCOPE_FLIGHT_ONLY,
  aceMemory: MODE_SCOPE_FLIGHT_ONLY,
  factionPresence: MODE_SCOPE_FLIGHT_ONLY,
  nemesisEncounter: MODE_SCOPE_FLIGHT_ONLY,
  capitalBossEncounters: MODE_SCOPE_COMBAT_FLIGHT,
  kilnback: MODE_SCOPE_FLIGHT_ONLY,
  mothlight: MODE_SCOPE_FLIGHT_ONLY,
  palletJack: MODE_SCOPE_FLIGHT_ONLY,
  secondRinse: MODE_SCOPE_FLIGHT_ONLY,
  beacons: MODE_SCOPE_FLIGHT_ONLY,
  travelLanes: MODE_SCOPE_FLIGHT_ONLY,
  orbitalGallery: MODE_SCOPE_FLIGHT_ONLY,
  kineticLeague: MODE_SCOPE_FLIGHT_ONLY,
  cruise: MODE_SCOPE_FLIGHT_ONLY,
  redKite: MODE_SCOPE_FLIGHT_ONLY,
  ilexArk: MODE_SCOPE_FLIGHT_ONLY,
  dockingCorridor: MODE_SCOPE_FLIGHT_ONLY,
  environmentalMachinery: MODE_SCOPE_FLIGHT_ONLY,
  planetRuntime: MODE_SCOPE_FLIGHT_ONLY,
  morrow: MODE_SCOPE_FLIGHT_ONLY,
  vesper: MODE_SCOPE_FLIGHT_ONLY,
  bracket: MODE_SCOPE_FLIGHT_ONLY,
  ravel: MODE_SCOPE_FLIGHT_ONLY,
  solstice: MODE_SCOPE_FLIGHT_ONLY,
  rubric: MODE_SCOPE_FLIGHT_ONLY,
  ruckus: MODE_SCOPE_FLIGHT_ONLY,
  ruud: MODE_SCOPE_FLIGHT_ONLY,
  docket: MODE_SCOPE_FLIGHT_ONLY,
  industrialDisasters: MODE_SCOPE_FLIGHT_ONLY,
  salvageTender: MODE_SCOPE_FLIGHT_ONLY,
  // PORT-PRO-FIVE: the authored physical expeditions fly only in Adventure.
  convoyRaid: MODE_SCOPE_FLIGHT_ONLY,
  towjaw: MODE_SCOPE_FLIGHT_ONLY,
  derelictExpedition: MODE_SCOPE_FLIGHT_ONLY,
  kineticCatalysts: MODE_SCOPE_FLIGHT_ONLY,
  reactiveMatter: MODE_SCOPE_FLIGHT_ONLY,
  tetherGameplay: MODE_SCOPE_COMBAT_FLIGHT,
  surrenderRecovery: MODE_SCOPE_FLIGHT_ONLY,
  // The Crucible's whole weapon grammar is physical: the Line latches, moves and throws hulls.
  // A survival run resolves to SIM_MODE.SWARM, so these must stay in the combat scope or the
  // arena loses its signature verb (E3 review F1).
  masslineTelemetry: MODE_SCOPE_COMBAT_FLIGHT,
  masslineThreats: MODE_SCOPE_COMBAT_FLIGHT,
  masslineImpacts: MODE_SCOPE_COMBAT_FLIGHT,
  masslineSnares: MODE_SCOPE_COMBAT_FLIGHT,
  masslineThrow: MODE_SCOPE_COMBAT_FLIGHT,
  masslineImpactDamage: MODE_SCOPE_COMBAT_FLIGHT,
  lootShards: MODE_SCOPE_FLIGHT_ONLY,
  terrainAnchors: MODE_SCOPE_FLIGHT_ONLY,
  jettisonImpulse: MODE_SCOPE_FLIGHT_ONLY,
  // §7.1 head behaviors move live bodies on the settled tick; they ride the Line in Swarm too.
  lineHeads: MODE_SCOPE_COMBAT_FLIGHT,
  volatileExposure: MODE_SCOPE_FLIGHT_ONLY,
  // mining owns the pickup vacuum as well as the beam: Swarm credit chips are combat loot that
  // homes on the hull (with the hangar's magnet upgrades and the Magnet drop). Flight-only, the
  // vacuum never ran in the Pit — chips piled up (53 in a round-6 fight) and the run's money lay
  // on the floor. The beam itself stays out of Swarm because no Swarm loadout carries one.
  mining: MODE_SCOPE_COMBAT_FLIGHT,
  fieldDepletion: MODE_SCOPE_FLIGHT_ONLY,
  fragileCargo: MODE_SCOPE_FLIGHT_ONLY,
  moistureLoss: MODE_SCOPE_FLIGHT_ONLY,
  automation: MODE_SCOPE_FLIGHT_ONLY,
  asteroidSites: MODE_SCOPE_FLIGHT_ONLY,
  asteroidFormations: MODE_SCOPE_FLIGHT_ONLY,
  wingmen: MODE_SCOPE_FLIGHT_ONLY,
  intervention: MODE_SCOPE_FLIGHT_ONLY,
  heistFacilities: MODE_SCOPE_FLIGHT_ONLY,
  regionalEcology: MODE_SCOPE_FLIGHT_ONLY,
  tensionDirector: MODE_SCOPE_FLIGHT_ONLY,
  encounterDirector: MODE_SCOPE_FLIGHT_ONLY,
  rockCore: MODE_SCOPE_FLIGHT_ONLY,
  scissorwake: MODE_SCOPE_FLIGHT_ONLY,
  routeFollower: MODE_SCOPE_FLIGHT_ONLY,
  livingPoiBehaviors: MODE_SCOPE_FLIGHT_ONLY,
  pirateRumor: MODE_SCOPE_FLIGHT_ONLY,
  ambushSignatures: MODE_SCOPE_FLIGHT_ONLY,
  bountyHunt: MODE_SCOPE_FLIGHT_ONLY,
  salvage: MODE_SCOPE_FLIGHT_ONLY,
  tallyThree: MODE_SCOPE_FLIGHT_ONLY,
  lastShift: MODE_SCOPE_FLIGHT_ONLY,
  sableVenn: MODE_SCOPE_FLIGHT_ONLY,
  lossInvestigation: MODE_SCOPE_FLIGHT_ONLY,
  salvageActions: MODE_SCOPE_FLIGHT_ONLY,
  survivorPod: MODE_SCOPE_FLIGHT_ONLY,
  rookBooth: MODE_SCOPE_FLIGHT_ONLY,
  kesslerScale: MODE_SCOPE_FLIGHT_ONLY,
  furnaceIntake: MODE_SCOPE_FLIGHT_ONLY,
  gateThreeWeir: MODE_SCOPE_FLIGHT_ONLY,
  slateColumn: MODE_SCOPE_FLIGHT_ONLY,
  bouncer: MODE_SCOPE_FLIGHT_ONLY,
  receipt: MODE_SCOPE_FLIGHT_ONLY,
  mop: MODE_SCOPE_FLIGHT_ONLY,
  tallyho: MODE_SCOPE_FLIGHT_ONLY,
  tare: MODE_SCOPE_FLIGHT_ONLY,
  lamplighter: MODE_SCOPE_FLIGHT_ONLY,
  shepherd12: MODE_SCOPE_FLIGHT_ONLY,
  quill: MODE_SCOPE_FLIGHT_ONLY,
  holdfast: MODE_SCOPE_FLIGHT_ONLY,
  bellhop: MODE_SCOPE_FLIGHT_ONLY,
  practiceYard: MODE_SCOPE_FLIGHT_ONLY,
  gravedigger: MODE_SCOPE_FLIGHT_ONLY,
  recoveryEncounter: MODE_SCOPE_FLIGHT_ONLY,
  massSignature: MODE_SCOPE_FLIGHT_ONLY,
  faction_concord: MODE_SCOPE_FLIGHT_ONLY,
  faction_meridian: MODE_SCOPE_FLIGHT_ONLY,
  faction_helix: MODE_SCOPE_FLIGHT_ONLY,
  faction_drift: MODE_SCOPE_FLIGHT_ONLY,
  // Real gardens, spore heads and quiet-market obligations survive into the arena;
  // the owner's dormant gate, not the mode scheduler, decides whether there is work.
  understoryGardens: MODE_SCOPE_COMBAT_FLIGHT,
  fulfillmentRoutes: MODE_SCOPE_FLIGHT_ONLY,
  pitbornCull: MODE_SCOPE_FLIGHT_ONLY,
  choirResonance: MODE_SCOPE_FLIGHT_ONLY,
  towlineTable: MODE_SCOPE_FLIGHT_ONLY,
  shipbreakingYard: MODE_SCOPE_FLIGHT_ONLY,
  counterweightCircuit: MODE_SCOPE_FLIGHT_ONLY,
  breakwaterSpur: MODE_SCOPE_FLIGHT_ONLY,
  borrowedVoice: MODE_SCOPE_FLIGHT_ONLY,
  salvageOutfits: MODE_SCOPE_FLIGHT_ONLY,
  npcJobsRuntime: MODE_SCOPE_FLIGHT_ONLY,
  cinderglassJob: MODE_SCOPE_FLIGHT_ONLY,
  traffic: MODE_SCOPE_FLIGHT_ONLY,
});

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
      + ' declare its mode scope in SYSTEM_MODE_DECLARATIONS',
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
const EVENT_SCOPE_SWARM_SET = Object.freeze(new Set(MODE_SCOPE_SWARM_ONLY));
const EVENT_SCOPE_COMBAT_FLIGHT_SET = Object.freeze(new Set(MODE_SCOPE_COMBAT_FLIGHT));
const EVENT_SCOPE_ADVENTURE_SET = Object.freeze(new Set(MODE_SCOPE_ADVENTURE));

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
  const known = new Set([...PRODUCTION_UPDATE_ORDER, ...PRODUCTION_INIT_ORDER]);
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
