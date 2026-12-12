// System registry: holds every system, runs init in registration order, runs the sim UPDATE_ORDER
// each step (§2.3), and the render-phase systems each frame. main.js builds it with the ctx.
import { core } from './coreSystem.js';
import { TEARDOWN_DEPENDENCIES, createSystemLifecycle } from '../runtime/registryLifecycle.js';
export { ORDER_CONSTRAINT, validateSystemOrder } from '../sim/schedule.js';
export { TEARDOWN_DEPENDENCIES, createSystemLifecycle, destroySystems, orderSystemsForTeardown } from '../runtime/registryLifecycle.js';
import { createPresentationRegistry } from '../runtime/presentationRegistry.js';
import { runSession } from '../systems/runSession.js';
import { survivalDraft } from '../systems/survivalDraft.js';
import { survivalResults } from '../systems/survivalResults.js';
import { killReplay } from '../systems/killReplay.js';
import { chainKills } from '../combat/chainKills.js';
import { killcamRecorder } from '../sim/killcamTape.js';
import { survivalAnnounce } from '../systems/survivalAnnounce.js';
import { survivalArena } from '../systems/survivalArena.js';
import { swarmArena } from '../systems/swarmArena.js';
import { swarmFortify } from '../systems/swarmFortify.js';
import { heroManeuvers } from '../systems/heroManeuvers.js';
import { swarmSupply } from '../systems/swarmSupply.js';
import { swarmDrops } from '../systems/swarmDrops.js';
import { swarmChain } from '../systems/swarmChain.js';
import { swarmJuice } from '../systems/swarmJuice.js';
import { heroBeat } from '../systems/heroBeat.js';
import { swarmElites } from '../systems/swarmElites.js';
import { swarmCourseTwists } from '../systems/swarmCourseTwists.js';
import { swarmBossTricks } from '../systems/swarmBossTricks.js';
import { survivalRewards } from '../systems/survivalRewards.js';
import { survivalHud } from '../ui/survivalHud.js';                 // Crucible run readout (DOM-guarded)
import { swarmJuiceHud } from '../ui/swarmJuiceHud.js';             // Swarm arcade juice layer (DOM-guarded)
import { crucibleFocus } from '../ui/crucibleFocus.js';             // hides campaign chrome in a run (DOM-guarded)
import { survivalWave } from '../systems/survivalWave.js';
import { survivalRun } from '../systems/survivalRun.js';
import { physics } from './physics.js';
import { input } from '../systems/input.js';
import { createTouch } from '../systems/touch.js';
import { autoTargetAssist } from '../systems/autoTargetAssist.js';
import { flybyFocus } from '../systems/flybyFocus.js';
import { scanner, setScannerSiteProjectionSource } from '../systems/scanner.js';
import { mines } from '../systems/mines.js';
import { bombs } from '../systems/bombs.js';
import { dockingCorridor } from '../systems/dockingCorridor.js'; // PQ-008: truthful exterior corridor/capture docking (assist via physics membrane)
import { scanReveal } from '../systems/scanReveal.js';
import { latchNine } from '../systems/latchNine.js';
import { scissorwake } from '../systems/scissorwake.js';
import { tallyThree } from '../systems/tallyThree.js';
import { lastShift } from '../systems/lastShift.js';
import { lastShiftPrompt } from '../ui/lastShiftPrompt.js';
import { redKite } from '../systems/redKite.js';
import { redKitePrompt } from '../ui/redKitePrompt.js';
import { sableVenn } from '../systems/sableVenn.js';
import { ilexArk } from '../systems/ilexArk.js';
import { ilexArkPrompt } from '../ui/ilexArkPrompt.js';
import { kilnback } from '../systems/kilnback.js';
import { mothlight } from '../systems/mothlight.js';
import { mothlightPrompt } from '../ui/mothlightPrompt.js';
import { palletJack } from '../systems/palletJack.js';
import { palletJackPrompt } from '../ui/palletJackPrompt.js';
import { secondRinse } from '../systems/secondRinse.js';
import { towlineTable } from '../systems/towlineTable.js';
import { towlineTablePrompt } from '../ui/towlineTablePrompt.js';
import { borrowedVoice } from '../systems/borrowedVoice.js';
import { borrowedVoicePrompt } from '../ui/borrowedVoicePrompt.js';
import { borrowedSun } from '../systems/borrowedSun.js';
import { borrowedSunPrompt } from '../ui/borrowedSunPrompt.js';
import { createProExperienceSystemEntries } from '../features/proExperienceSystems.js';
import { createShipbreakingYardBrowserEntries } from '../features/shipbreakingYard/browser.js';
import { buildIdentity } from '../systems/buildIdentity.js';
import { lawSecurity, lawWitnessesNear } from '../systems/lawSecurity.js';
import { setDeadDropWitnessSource } from '../systems/boreDeadDrop.js';
import { pirateDisguise } from '../systems/pirateDisguise.js';
import { pirateParley } from '../systems/pirateParley.js';
import { pirateDisengage } from '../systems/pirateDisengage.js';
import { surrenderRecovery } from '../systems/surrenderRecovery.js';
import { shipjack } from '../systems/shipjack.js';
import { custodyConsequences } from '../systems/custodyConsequences.js';
import { aceMemory } from '../systems/aceMemory.js';
import { deedRecord } from '../systems/deedRecord.js';
import { historyWear } from '../systems/historyWear.js';
import { longBerth } from '../systems/longBerth.js';
import { crew } from '../systems/crew.js';
import { mail } from '../systems/mail.js';
import { worldClock } from '../systems/worldClock.js';
import { worldPressure } from '../systems/worldPressure.js';
import { lineProgression } from '../systems/lineProgression.js';
import { barkDirector } from '../systems/barkDirector.js';
import { stuntGrammar } from '../systems/stuntGrammar.js';
import { aiPorts } from '../systems/aiPorts.js';
import { createTacticalAISystem, PRODUCTION_ENEMY_MIND_CONFIG } from '../systems/tacticalAI.js';
import { aiEncounter } from '../systems/aiEncounter.js';
import { actions } from '../systems/actions.js';
import { flightV3 } from '../systems/flightV3.js';
import { cruise } from '../systems/cruise.js';
import { weapons } from '../systems/weapons.js';
import { countermeasures } from '../systems/countermeasures.js';
import { combat } from '../systems/combat.js';
import { combatOutcome } from '../systems/combatOutcome.js';
import { aftermathWrecks } from '../systems/aftermathWrecks.js';
import { dyingHull } from '../systems/dyingHull.js';              // Packet 08: the failure interval between a decisive kill and its single rupture
import { uniqueWrecks } from '../systems/uniqueWrecks.js';
import { uniqueLootAbilities } from '../systems/uniqueLootAbilities.js';
import { titlesSystem } from '../systems/titles.js';
import { wingMorale } from '../systems/wingMorale.js';
import { tetherGameplay } from '../systems/tetherGameplay.js';
import { masslineTelemetry } from '../systems/masslineTelemetry.js';
import { masslineThreats } from '../systems/masslineThreats.js';
import { masslineImpacts } from '../systems/masslineImpacts.js';
import { masslineSnares } from '../systems/masslineSnares.js';
import { impulseCharges } from '../systems/impulseCharges.js';
import { hullBurst } from '../systems/hullBurst.js';                   // hull-burst overhaul slice C: timed front-wedge hurl (Gravity Bumper)
import { massSeed } from '../systems/massSeed.js';               // PQ-011/SF-11 deployable anchor Mass Seed
import { fields } from '../systems/fields.js';                   // PQ-012/SF-12 continuous field kernel (Well/Repulsor/Cone)
import { gyreSnare } from '../systems/gyreSnare.js';             // Gyre Snare: held-key telekinetic katamari lash (Quote)
import { shieldPylons } from '../systems/shieldPylons.js';       // Controlled Chaos packet 06: linked shield pylons (relation-selective wall)
import { environmentMaterials } from '../systems/environmentMaterials.js';
import { emergentPrimitives } from '../systems/emergentPrimitives.js';
import { environmentalMachinery } from '../systems/environmentalMachinery.js'; // PQ-027/SF-22 timed Ceres current + World Site adapter
import { planetRuntime } from '../systems/planetRuntime.js';     // PQ-013/SF-14 planetary site (sling/skim/harvest/reentry)
import { massSeedHud } from '../ui/massSeedHud.js';              // PQ-011: seed status pill + lock-point marker (DOM-guarded)
import { fieldHud } from '../ui/fieldHud.js';                    // PQ-012: field state/cooldown/denial chip (DOM-guarded)
import { pylonHud } from '../ui/pylonHud.js';                    // Linked shield pylons: next-operation label + wall state pill (DOM-guarded)
import { planetHud } from '../ui/planetHud.js';                  // PQ-013: band pill + heat readout (DOM-guarded)
import { miningHud } from '../ui/miningHud.js';                  // INF: mining beam's vent/rich-core/seam rhythms at the contact (DOM-guarded)
// Massline Physics Identity — Wave M2 (design/revamp/MASSLINE_PHYSICS_IDENTITY.md). All eight are
// massline2Flag-gated (OFF headless) and are deliberately NOT in the sf-sim curated harness list,
// so the 47-A golden never executes them. New runtime state lives under state.massline2.
import { masslineThrow } from '../systems/masslineThrow.js';          // §3.3 throw/release assist + §4.1 self-sling
import { telekinesis } from '../systems/telekinesis.js';                // RMB telekinesis; owns player slow time on core/timeEffects
import { tumbleStates } from '../systems/tumbleStates.js';            // §3.4 uncontrolled-spin states on whipped NPCs
import { collisionConsequences } from '../systems/collisionConsequences.js'; // PQ-009: bounded contact momentum -> control/combat receipts
import { masslineImpactDamage } from '../systems/masslineImpactDamage.js'; // §3.5 whip-recoil + tumble contact damage
import { cloak } from '../systems/cloak.js';                          // §4.2 cloak module runtime + detection ring
import { lootShards } from '../systems/lootShards.js';                // §4.3 kill shards over the shipped loot:drop seam
import { terrainAnchors } from '../systems/terrainAnchors.js';        // §4.4 big-and-few rocks per encounter bubble
import { jettisonImpulse } from '../systems/jettisonImpulse.js';      // §5.3 cargo dump reaction impulse
import { volatileExposure } from '../systems/volatileExposure.js';    // NXB-008: exposure-driven volatile load state (shock/heat facts, vent/rupture)
import { masslineHud } from '../ui/masslineHud.js';                   // M2 surfacing: release indicator + cloak ring + meters (DOM-guarded)
import { mining } from '../systems/mining.js';
import { fieldDepletion } from '../systems/fieldDepletion.js';
import { cargo } from '../systems/cargo.js';
import { fragileCargo } from '../systems/fragileCargo.js';
import { economy } from '../systems/economy.js';
import { automation } from '../systems/automation.js';
import {
  asteroidSites,
  findAsteroidSiteFromState,
  projectAsteroidSiteFromState,
} from '../systems/asteroidSites.js'; // durable in-asteroid machine sites (ASTEROID_SITES_BRIEF)
import { asteroidFormations } from '../systems/asteroidFormations.js'; // discovered-formation knowledge owner (A02)
import { wingmen } from '../systems/wingmen.js';
import { world } from '../systems/world.js';
import { heistFacilities } from '../systems/heistFacilities.js';
import { routeFollower } from '../systems/routeFollower.js';         // reader for nav.autoTravel (RC-5)
import { travelLanes } from '../systems/travelLanes.js';             // D8 lane infrastructure: multiplies the pilot's own travel drive
import { factions } from '../systems/factions.js';
import { sectorSim } from '../systems/sectorSim.js';   // ADR-0002 / V2 §33 — offscreen stat sim
import { understoryGardens } from '../systems/faction_understory.js';
import { fulfillmentRoutes } from '../systems/faction_fulfillment.js';
import { pitbornCull } from '../systems/faction_pitborn.js';
import { vaelLiens } from '../systems/faction_vael.js';
import { archiveRedaction } from '../systems/faction_archive.js';
import { choirResonance } from '../systems/faction_choir.js';
import { vergeCourt } from '../systems/faction_verge.js';
import { frontierHomesteads } from '../systems/faction_frontier.js';
import { massSignature } from '../systems/massSignature.js';               // §34 row 513 — sweep-ring mass/heat sensor state
import { factionConcord } from '../systems/faction_concord.js';            // §34 row 515 — commander formations, clamp tenders
import { factionMeridian } from '../systems/faction_meridian.js';          // §34 row 516 — cargo-spine couplers, hull tickers
import { factionHelix } from '../systems/faction_helix.js';                // §34 row 526 — false-flag packs, lien drones
import { factionDrift } from '../systems/faction_drift.js';                // §34 row 530 — claim pylons
import { lineHeads } from '../systems/lineHeads.js';                       // w-501 — §7.1 behavior heads
import { npcJobsRuntime } from '../systems/npcJobsRuntime.js'; // PQ-014/SF-15/W06 — drives the pure npcJobs kernel into live NPC miner/hauler/patrol hulls
import { missions } from '../systems/missions.js';
import { careerContracts } from '../systems/careerContracts.js';
import { postEndingReplay } from '../systems/postEndingReplay.js';
import { economyContracts } from '../systems/economyContracts.js';
import { careerOrigins } from '../careers/origins/careerOrigins.js';
import { careerLadders } from '../careers/ladders/careerLadders.js';
import { liveCareerLadderBranches } from '../careers/ladders/liveCareerLadderBranches.js';
import { story } from '../systems/story.js';
import { scenarioRuntime } from '../systems/scenarioRuntime.js';
import { presentationOrchestrator } from '../systems/presentationOrchestrator.js';
import { presentationAdapters } from '../systems/presentationAdapters.js';
import { ships } from '../systems/ships.js';
import { crafting } from '../systems/crafting.js';
import { heat } from '../systems/heat.js';
import { traffic } from '../systems/traffic.js';
import { drill } from '../systems/drill.js';
import { intervention } from '../systems/intervention.js';
import { claims } from '../systems/claims.js';
import { beacons } from '../systems/beacons.js';
import { onboarding } from '../systems/onboarding.js';
// WORLD OVERHAUL / REVAMP 2.1 — Wave 1 systems (see design/revamp/REVAMP_MASTER.md).
import { spawnBudget } from '../systems/spawnBudget.js';            // single ship-cap arbiter (ctx.helpers.spawnBudget)
import { regionalEcology } from '../systems/regionalEcology.js';     // M4 persistent regional simulation inputs
import { tensionDirector } from '../systems/tensionDirector.js'; // session-scale pacing owner
import { encounterDirector } from '../systems/encounterDirector.js'; // zone-anchored living-universe encounters
import { rockCore } from '../systems/rockCore.js'; // rows 482-485: Line rating, flail, rock-gun ledger
import { nemesis } from '../systems/nemesis.js'; // adaptive named-rival arc engine (state.nemesis)
import { nemesisEncounter } from '../systems/nemesisEncounter.js'; // spawn-host adapter (state.nemesisDeployment)
import { nemesisSignals } from '../systems/nemesisSignals.js'; // event-only voice/toast router
import { capitalBossEncounters } from '../systems/capitalBossRuntime.js'; // packet 09 authored capital scores
import { createConvoyRaidProductionSystem } from '../features/convoyRaid/production.js'; // PORT-PRO-FIVE SWITCHBACK
import { createTowjawSystem } from '../features/towjaw/index.js'; // PORT-PRO-FIVE TOWJAW
import { createDerelictExpeditionSystem } from '../features/derelictExpedition/index.js'; // PORT-PRO-FIVE BLACKBOX RUNS
import { createStormChaseSystem } from '../features/stormChase/index.js'; // PORT-PRO-FIVE GLASSWAKE
import { createKineticCatalystsRuntime } from '../features/kineticCatalysts/runtime.js'; // PORT-PRO-FIVE KINETIC CATALYSTS
import { livingPoiBehaviors } from '../systems/livingPoiBehaviors.js'; // M4 six causal POI behavior families
import { pirateRumor } from '../systems/pirateRumor.js';             // BP-13/B12 zone pirate rumors from real events
import { ambushSignatures } from '../systems/ambushSignatures.js';   // BP-13/B14 passive pre-ambush scan tells
import { bountyHunt } from '../systems/bountyHunt.js';               // BP-13/B16 neutral bounty hunter contracts
import { morrow } from '../systems/morrow.js';
import { vesper } from '../systems/vesper.js';
import { bracket } from '../systems/bracket.js';
import { ravel } from '../systems/ravel.js';
import { solstice } from '../systems/solstice.js';
import { rubric } from '../systems/rubric.js';
import { ruckus } from '../systems/ruckus.js';
import { ruud } from '../systems/ruud.js';
import { docket } from '../systems/docket.js';
import { wexTicket } from '../systems/wexTicket.js';
import { moistureLoss } from '../systems/moistureLoss.js';
import { rookBooth } from '../systems/rookBooth.js';
import { kesslerScale } from '../systems/kesslerScale.js';
import { furnaceIntake } from '../systems/furnaceIntake.js';
import { gateThreeWeir } from '../systems/gateThreeWeir.js';
import { slateColumn } from '../systems/slateColumn.js';
import { varianceAdjustmentBerth } from '../systems/varianceAdjustmentBerth.js';
import { bouncer } from '../systems/bouncer.js';
import { receipt } from '../systems/receipt.js';
import { mop } from '../systems/mop.js';
import { tallyho } from '../systems/tallyho.js';
import { tare } from '../systems/tare.js';
import { lamplighter } from '../systems/lamplighter.js';
import { special500Director } from '../systems/special500Director.js';   // special-500 campaign catalog runtime
import { special500Spectacle } from '../systems/special500Spectacle.js'; // special-500 spectacle leg owner (presentation registry runtime)
import { special500Question } from '../systems/special500Question.js';       // SP2-012 leg: the question's reply-listen interpreter
import { special500Invoice } from '../systems/special500Invoice.js';         // SP2-044 leg: the standby-fee invoice
import { special500PortraitBuoys } from '../systems/special500PortraitBuoys.js'; // SP1-193 leg: the corridor's portrait buoy line
import { special500Sommelier } from '../systems/special500Sommelier.js';     // SP2-065 leg: the depot bar's censer pour
import { special500DockLedger } from '../systems/special500DockLedger.js';   // batch 18 counter legs: the per-station dock counter
import { special500HullLog } from '../systems/special500HullLog.js';         // batch 18 counter legs: the player-hull log
import { special500ReadEverything } from '../systems/special500ReadEverything.js'; // batch 18 counter leg: SP2-188's run-end chain
import { special500CollectiveHours } from '../systems/special500CollectiveHours.js'; // batch 18 counter leg: SP1-173's tally
import { createSpecial500Confessional } from '../systems/special500Confessional.js';
import { createSpecial500DeathBell } from '../systems/special500DeathBell.js';
import { createSpecial500ForgeKaraoke } from '../systems/special500ForgeKaraoke.js';

import { shepherd12 } from '../systems/shepherd12.js';
import { quill } from '../systems/quill.js';
import { holdfast } from '../systems/holdfast.js';
import { bellhop } from '../systems/bellhop.js';
import { practiceYard } from '../systems/practiceYard.js';
import { gravedigger } from '../systems/gravedigger.js';
import { salvage } from '../systems/salvage.js';                     // derelict-field discovery loop
import { voiceArbiter } from '../ui/voiceArbiter.js';                // "one voice at a time" priority queue (ctx.helpers.voice)
// BP-11 Sector Atmosphere (Wave 3, design/revamp/detail/A_sector_station.md) — SYSTEMS-only
// surfacing modules (event-driven; no update; DOM fully guarded; voice via ctx.helpers.voice).
import { sectorPostcard } from '../ui/sectorPostcard.js';             // A1: arrival identity card + one 'news' rumor line
import { sectorArrivalPlate } from '../ui/sectorArrivalPlate.js';     // PLACES-1: one-shot arrival name plate + the sector's first greeting bark
import { dockDenyBanner } from '../ui/dockDenyBanner.js';             // A3: dockDeny.js surfaced — scan line + one 'comms' denial
import { stationBroadcast } from '../systems/stationBroadcast.js';    // A5: ambient station flavor (window-timer only; lowest voice priority)
import { hazardHints } from '../data/hazardLanguage.js';               // A7: once-per-type counterplay hint (tutorial channel) + state.ui.hazardRead
import { noFireAdvisory } from '../data/stationBubbles.js';            // BP-11 A2: station no-fire ring 'warn' advisory on player fire
import { bulkHaulTag } from '../ui/prompts/bulkHaulTag.js';             // T3-17: TOW-THE-CHUNK oversized mining chunk prompt
// BP-12 Causal Economy (Wave 3, design/revamp/detail/E_salvage_economy_contracts.md) — SYSTEMS-only
// read layers over the shipped dangerModel/sectorSim field ("no economy change without cause").
import { causeLedger } from '../ui/causeLedger.js';                    // E: "why prices changed" tooltip over the live driver tags (voice:none)
// BP-12 remaining 7 packets — SYSTEMS-only surfacing + enrich modules (event-driven; no update;
// DOM fully guarded; voice via ctx.helpers.voice; emit-only — single-writer honored).
import { customsPrompt } from '../ui/customsPrompt.js';                // Customs result receipts; encounter and law systems own pre-scan choices
import { impoundPayPrompt } from '../ui/impoundPayPrompt.js';          // impound clerk counter: pay verb over the shipped _payWantedImpound (choice, not overlap)
import { warrantOfferPrompt } from '../ui/warrantOfferPrompt.js';        // world-remembers: the licensed hunter's offer as deck verbs over warrant:acceptPayment
import { moralTrapPrompt } from '../ui/moralTrapPrompt.js';            // moral-trap fork: deck verbs over the shipped moralTrap:choose intent
import { stuckTowPrompt } from '../ui/stuckTowPrompt.js';              // FB-111: wedged-hull tow offer as deck verbs over world:stuckTowAccept
import { wreckChoicePrompt } from '../ui/wreckChoicePrompt.js';        // wreck communicator/survivor-pod choices: deck verbs over wreckMission:choose + survivorPod:choose
import { cargoConscience } from '../ui/cargoConscience.js';            // CARGO_REPUTATION_GLYPH: hold moral-color lean glyph (read-only)
import { securityReadoutSystem } from '../ui/securityReadout.js';      // SECURITY_RESPONSE_READ: "patrols responding" map line over driver.danger
import { priceForecastSystem } from '../ui/priceForecast.js';          // PRICE_FORECAST_CONE: rising/falling map arrow over trend.pricePressure
import { contractClausesSystem } from '../systems/contractClauses.js'; // COLLATERAL_AND_CLAUSES: clause breach → contract:clauseBroken (one penalty path)
import { moralTrapSystem } from '../systems/moralTrap.js';             // MORAL_TRAP_CONTRACTS: mid-run reveal + binary choice → distinct shipped consequences
import { moralMemorySystem } from '../systems/moralMemory.js';         // EXP-25/R-3a9d5dc: reactive debt ledger runtime — moralMemory:* bus verbs + 30s-bucketed consequence tick
import { lossLedger } from '../systems/lossLedger.js';                 // BP-01.1 WRECK_PROVENANCE: event-sourced loss recorder (assetLost/outpostRaided → ring buffer + wreck tag)
import { provenanceLedger } from '../systems/provenanceLedger.js';     // J10 Footprint: event-sourced act→incident→standing consequence chains
import { createChronicler } from '../systems/chronicler.js';           // Genie 01: world memory — causal stories, news, legends (design/genie-returns/01-chronicler)
import { isRunSealed } from './runSeal.js';
import { factionPresence } from '../systems/factionPresence.js';       // Depth Program K1: five additive faction presences + service/boarding seams
import { bandRadio } from '../systems/bandRadio.js';                   // Depth Program A1: deterministic in-flight radio/ticker state
import { plantsRuntime } from '../systems/plants/plantsRuntime.js';      // PL-101..PL-256: the world-reacts plant bank (one registration point)
import { v2FlavorRuntime } from '../systems/v2FlavorRuntime.js';       // Depth Program V2 physical-carrier flavor reachability
import { lossInvestigation } from '../systems/lossInvestigation.js';   // CONVOY_LOSS_INVESTIGATION: loss-ledger provenance overlay on salvage communicator offers
import { salvageActions } from '../systems/salvageActions.js';         // SALVAGE_DISTINCT_FROM_MINING: wreck verb readouts + unstable reactor counterplay
import { survivorPod } from '../systems/survivorPod.js';               // SURVIVOR_POD_TRIAGE: wm_survivor_pod rescue/strip backend over salvage communicators
import { recoveryEncounter } from '../systems/recoveryEncounter.js';   // physical scanner-to-derelict recovery loop + durable settlement
import { stationSideEventDirector } from '../systems/stationSideEventDirector.js'; // A6: seeded station side-events director (spawnBudget client)
import { stationContacts } from '../systems/stationContacts.js';                   // contact memory + read-only freight receipts
import { stationContactLoadBoundary } from '../systems/stationContactLoadBoundary.js'; // clear/normalize continuity at restore edge
import { stationServices } from '../systems/stationServices.js';                   // station yard: berths, crews, service queue + timed repair/refuel delivery
import { stationParts } from '../systems/stationParts.js';                         // fh2-u-station-parts: breakable fuel tank on trade hubs + crew repair
import { difficultyDirector } from '../systems/difficultyDirector.js';             // pacing director: player-state reads → bounded pressure/opportunity mults + pin release
import { gateControlDirector } from '../systems/gateControlDirector.js';          // A8: seeded gate traffic-control director (toll via economy:chargeCredits)
import { render } from '../render/renderer.js';
import { vfx } from '../render/vfx.js';
import { feel } from '../render/feel.js';
import { audio } from '../audio/audioSystem.js';
import { ui } from '../ui/uiRoot.js';
import { save } from '../save/saveSystem.js';
import { orbitalGallery } from '../gallery/orbital/system.js';
import { createKineticLeague } from '../sports/kineticLeague/system.js';
import { reactiveMatter } from '../systems/reactiveMatter.js';
import { spectrum } from '../systems/spectrum/index.js';
import { createLiveMercyServiceSystem } from '../response/mercyService/live.js';
import { createWreckCourtSystem } from '../systems/wreckCourt.js';
import { ensurePerfRuntime, perfNow } from './perfRuntime.js';
import { createAuthoritativeStepper } from './authoritativeSimStep.js';
import { runRenderUpdatePhase } from './renderUpdatePhase.js';
import { resolveRuntimeManifest } from '../runtime/resolveRuntimeManifest.js';
import { getSystemCapability, isNodeSafeSystemId } from '../runtime/authoritativeSystemManifest.js';
import { DEFAULT_RUNTIME_PROFILE_ID } from '../runtime/runtimeProfiles.js';
import { applyFeatureConfigToMaps } from '../data/featureFlags.js';
import { bindRuntimeToState } from '../runtime/bindRuntimeToState.js';
import { partitionUpdateSystems } from './catchupPolicy.js';

export function isMainLanePresentationSystemId(id) {
  if (!isNodeSafeSystemId(id)) return false;
  const capability = getSystemCapability(id);
  return capability.phase === 'platform' || capability.domGuarded === true;
}

export function laneSimOwnedSystemIds(systemIds) {
  return new Set((systemIds || []).filter((id) => (
    isNodeSafeSystemId(id) && !isMainLanePresentationSystemId(id)
  )));
}

export function updateMainLaneHudSystems(systems, frameDt, state, onError = null) {
  for (const system of systems || []) {
    if (typeof system?.update !== 'function') continue;
    try { system.update(frameDt, state); }
    catch (error) { if (typeof onError === 'function') onError(system, error); }
  }
}

// Genie 01: one campaign-gated Chronicler per GameState. Crucible/lab runs are run-sealed and
// never chronicled. The module's default singleton export is for standalone tooling — never
// import both in the same runtime.
const chronicler = createChronicler({
  shouldObserve: (state) => !isRunSealed(state),
});

/**
 * Build the browser/registry system lookup table. Presentation platform systems live here;
 * the authoritative init/update *order* comes from the runtime manifest (Phase 2).
 *
 * Manifest IDs match the historical SYSTEMS source identifiers. A few systems use a different
 * runtime `.name` (e.g. v2FlavorRuntime → "v2Flavor"); both keys are registered.
 */
function buildRegistrySystemLookup(aiSlot, flightSlot) {
  /** @type {Array<[string, object]>} */
  const entries = [
    ['core', core],
    ['runSession', runSession],
    ['survivalWave', survivalWave],
    ['survivalRewards', survivalRewards],
    ['survivalHud', survivalHud],
    ['swarmJuiceHud', swarmJuiceHud],
    ['crucibleFocus', crucibleFocus],
    ['survivalDraft', survivalDraft],
    ['survivalResults', survivalResults],
    ['killReplay', killReplay],
    ['chainKills', chainKills],
    ['killcamRecorder', killcamRecorder],
    ['survivalAnnounce', survivalAnnounce],
    ['survivalArena', survivalArena],
    ['swarmArena', swarmArena],
    ['swarmFortify', swarmFortify],
    ['heroManeuvers', heroManeuvers],
    ['swarmSupply', swarmSupply],
    ['swarmDrops', swarmDrops],
    ['swarmChain', swarmChain],
    ['swarmJuice', swarmJuice],
    ['heroBeat', heroBeat],
    ['swarmElites', swarmElites],
    ['swarmCourseTwists', swarmCourseTwists],
    ['swarmBossTricks', swarmBossTricks],
    ['survivalRun', survivalRun],
    ['voiceArbiter', voiceArbiter],
    ['input', input],
    ['autoTargetAssist', autoTargetAssist],
    ['flybyFocus', flybyFocus],
    ['telekinesis', telekinesis],
    ['cloak', cloak],
    ['scanner', scanner],
    ['scanReveal', scanReveal],
    ['buildIdentity', buildIdentity],
    ['lawSecurity', lawSecurity],
    ['pirateDisguise', pirateDisguise],
    ['spectrum', spectrum],
    ['pirateParley', pirateParley],
    ['pirateDisengage', pirateDisengage],
    ['aceMemory', aceMemory],
    ['barkDirector', barkDirector],
    ['dockingCorridor', dockingCorridor],
    ['physics', physics],
    ['reactiveMatter', reactiveMatter],
    ['orbitalGallery', orbitalGallery],
    ['kineticLeague', createKineticLeague()],
    ['mercyService', createLiveMercyServiceSystem()],
    ['wreckCourt', createWreckCourtSystem()],
    ['aiPorts', aiPorts],
    ['tumbleStates', tumbleStates],
    ['collisionConsequences', collisionConsequences],
    ['stuntGrammar', stuntGrammar],
    ['aiEncounter', aiEncounter],
    ['actions', actions],
    ['cruise', cruise],
    ['weapons', weapons],
    ['countermeasures', countermeasures],
    ['impulseCharges', impulseCharges],
    ['hullBurst', hullBurst],
    ['mines', mines],
    ['bombs', bombs],
    ['massSeed', massSeed],
    ['uniqueLootAbilities', uniqueLootAbilities],
    ['fields', fields],
    ['gyreSnare', gyreSnare],
    ['shieldPylons', shieldPylons],
    ['emergentPrimitives', emergentPrimitives],
    ['environmentMaterials', environmentMaterials],
    ['environmentalMachinery', environmentalMachinery],
    ['latchNine', latchNine],
    ['scissorwake', scissorwake],
    ['tallyThree', tallyThree],
    ['lastShift', lastShift],
    ['lastShiftPrompt', lastShiftPrompt],
    ['redKite', redKite],
    ['redKitePrompt', redKitePrompt],
    ['sableVenn', sableVenn],
    ['ilexArk', ilexArk],
    ['ilexArkPrompt', ilexArkPrompt],
    ['kilnback', kilnback],
    ['mothlight', mothlight],
    ['mothlightPrompt', mothlightPrompt],
    ['palletJack', palletJack],
    ['palletJackPrompt', palletJackPrompt],
    ['secondRinse', secondRinse],
    ['towlineTable', towlineTable],
    ['towlineTablePrompt', towlineTablePrompt],
    ['borrowedVoice', borrowedVoice],
    ['borrowedVoicePrompt', borrowedVoicePrompt],
    ['borrowedSun', borrowedSun],
    ['borrowedSunPrompt', borrowedSunPrompt],
    ...createProExperienceSystemEntries(),
    ...createShipbreakingYardBrowserEntries(),
    ['planetRuntime', planetRuntime],
    ['combat', combat],
    ['combatOutcome', combatOutcome],
    ['aftermathWrecks', aftermathWrecks],
    ['dyingHull', dyingHull],
    ['uniqueWrecks', uniqueWrecks],
    ['titles', titlesSystem],
    ['wingMorale', wingMorale],
    ['tetherGameplay', tetherGameplay],
    ['surrenderRecovery', surrenderRecovery],
    ['shipjack', shipjack],
    ['custodyConsequences', custodyConsequences],
    ['masslineTelemetry', masslineTelemetry],
    ['masslineThreats', masslineThreats],
    ['masslineImpacts', masslineImpacts],
    ['masslineSnares', masslineSnares],
    ['masslineThrow', masslineThrow],
    ['masslineImpactDamage', masslineImpactDamage],
    ['lootShards', lootShards],
    ['terrainAnchors', terrainAnchors],
    ['jettisonImpulse', jettisonImpulse],
    ['volatileExposure', volatileExposure],
    ['mining', mining],
    ['fieldDepletion', fieldDepletion],
    ['cargo', cargo],
    ['fragileCargo', fragileCargo],
    ['economy', economy],
    ['automation', automation],
    ['asteroidSites', asteroidSites],
    ['asteroidFormations', asteroidFormations],
    ['wingmen', wingmen],
    ['intervention', intervention],
    ['lossLedger', lossLedger],
    ['provenanceLedger', provenanceLedger],
    ['chronicler', chronicler],
    ['factionPresence', factionPresence],
    ['understoryGardens', understoryGardens],
    ['fulfillmentRoutes', fulfillmentRoutes],
    ['pitbornCull', pitbornCull],
    ['vaelLiens', vaelLiens],
    ['archiveRedaction', archiveRedaction],
    ['choirResonance', choirResonance],
    ['vergeCourt', vergeCourt],
    ['frontierHomesteads', frontierHomesteads],
    ['massSignature', massSignature],
    ['faction_concord', factionConcord],
    ['faction_meridian', factionMeridian],
    ['faction_helix', factionHelix],
    ['faction_drift', factionDrift],
    ['lineHeads', lineHeads],
    ['spawnBudget', spawnBudget],
    ['world', world],
    ['heistFacilities', heistFacilities],
    ['regionalEcology', regionalEcology],
    ['tensionDirector', tensionDirector],
    ['encounterDirector', encounterDirector],
    // rockCore runs after the encounter directors: its flail constraint resolves post-physics
    // and its kill ledger reads entity:killed the same tick.
    ['rockCore', rockCore],
    // Nemesis packet (Counterexample): engine -> encounter host -> tacticalAI fixed-step order
    // is owned by the authoritative manifest; nemesisSignals is event-only (init, no update).
    ['nemesis', nemesis],
    ['nemesisEncounter', nemesisEncounter],
    ['nemesisSignals', nemesisSignals],
    // Packet 09 (Three Capitals): executable authored capital scores. Publishes fire/move orders
    // the tactical slot consumes the same fixed tick; routes all damage through the combat owner.
    ['capitalBossEncounters', capitalBossEncounters],
    ['convoyRaid', createConvoyRaidProductionSystem()],
    ['towjaw', createTowjawSystem()],
    ['derelictExpedition', createDerelictExpeditionSystem()],
    ['stormChase', createStormChaseSystem()],
    ['kineticCatalysts', createKineticCatalystsRuntime()],
    ['routeFollower', routeFollower],
    ['travelLanes', travelLanes],
    ['livingPoiBehaviors', livingPoiBehaviors],
    ['pirateRumor', pirateRumor],
    ['ambushSignatures', ambushSignatures],
    ['bountyHunt', bountyHunt],
    ['stationSideEventDirector', stationSideEventDirector],
    ['stationContacts', stationContacts],
    ['stationContactLoadBoundary', stationContactLoadBoundary],
    ['stationServices', stationServices],
    ['stationParts', stationParts],
    ['difficultyDirector', difficultyDirector],
    ['gateControlDirector', gateControlDirector],
    ['morrow', morrow],
    ['vesper', vesper],
    ['bracket', bracket],
    ['ravel', ravel],
    ['solstice', solstice],
    ['rubric', rubric],
    ['ruckus', ruckus],
    ['ruud', ruud],
    ['docket', docket],
    ['wexTicket', wexTicket],
    ['moistureLoss', moistureLoss],
    ['rookBooth', rookBooth],
    ['kesslerScale', kesslerScale],
    ['furnaceIntake', furnaceIntake],
    ['gateThreeWeir', gateThreeWeir],
    ['slateColumn', slateColumn],
    ['bouncer', bouncer],
    ['receipt', receipt],
    ['mop', mop],
    ['tallyho', tallyho],
    ['tare', tare],
    ['lamplighter', lamplighter],
    ['special500', special500Director],
    ['special500Spectacle', special500Spectacle],
    ['special500Question', special500Question],
    ['special500Invoice', special500Invoice],
    ['special500PortraitBuoys', special500PortraitBuoys],
    ['special500Sommelier', special500Sommelier],
    ['special500DockLedger', special500DockLedger],
    ['special500HullLog', special500HullLog],
    ['special500ReadEverything', special500ReadEverything],
    ['special500CollectiveHours', special500CollectiveHours],
    ['special500Confessional', createSpecial500Confessional()],
    ['special500DeathBell', createSpecial500DeathBell()],
    ['special500ForgeKaraoke', createSpecial500ForgeKaraoke()],

    ['shepherd12', shepherd12],
    ['quill', quill],
    ['holdfast', holdfast],
    ['bellhop', bellhop],
    ['practiceYard', practiceYard],
    ['gravedigger', gravedigger],
    ['salvage', salvage],
    ['lossInvestigation', lossInvestigation],
    ['salvageActions', salvageActions],
    ['survivorPod', survivorPod],
    ['recoveryEncounter', recoveryEncounter],
    ['factions', factions],
    ['sectorSim', sectorSim],
    ['npcJobsRuntime', npcJobsRuntime],
    ['careerOrigins', careerOrigins],
    ['careerLadders', careerLadders],
    ['liveCareerLadderBranches', liveCareerLadderBranches],
    ['missions', missions],
    ['careerContracts', careerContracts],
    ['economyContracts', economyContracts],
    ['postEndingReplay', postEndingReplay],
    ['story', story],
    ['scenarioRuntime', scenarioRuntime],
    ['presentationOrchestrator', presentationOrchestrator],
    ['presentationAdapters', presentationAdapters],
    ['ships', ships],
    ['crafting', crafting],
    ['heat', heat],
    ['deedRecord', deedRecord],   // THE WORLD REMEMBERS: listener-only ledger of player deeds under state.story.record
    ['historyWear', historyWear], // PULSE-HISTORY: deeds → trinkets/decal/graffiti; loss ledger → memorial arrays
    ['traffic', traffic],
    ['varianceAdjustmentBerth', varianceAdjustmentBerth],
    ['drill', drill],
    ['claims', claims],
    ['longBerth', longBerth], // GOLD-HOME: tow/restore/yard persistence on the abandoned tug
    ['crew', crew], // GOLD-CREW: roster, perks via efficiencyMods, banter, loyalty, injury/loss
    ['beacons', beacons],
    ['bandRadio', bandRadio],
    ['plants', plantsRuntime],
    ['v2FlavorRuntime', v2FlavorRuntime],
    ['onboarding', onboarding],
    ['masslineHud', masslineHud],
    ['massSeedHud', massSeedHud],
    ['fieldHud', fieldHud],
    ['pylonHud', pylonHud],
    ['planetHud', planetHud],
    ['miningHud', miningHud],
    ['sectorPostcard', sectorPostcard],
    ['sectorArrivalPlate', sectorArrivalPlate],
    ['dockDenyBanner', dockDenyBanner],
    ['stationBroadcast', stationBroadcast],
    ['hazardHints', hazardHints],
    ['noFireAdvisory', noFireAdvisory],
    ['bulkHaulTag', bulkHaulTag],
    ['causeLedger', causeLedger],
    ['customsPrompt', customsPrompt],
    ['impoundPayPrompt', impoundPayPrompt],
    ['warrantOfferPrompt', warrantOfferPrompt],
    ['moralTrapPrompt', moralTrapPrompt],
    ['stuckTowPrompt', stuckTowPrompt],
    ['wreckChoicePrompt', wreckChoicePrompt],
    ['cargoConscience', cargoConscience],
    ['securityReadoutSystem', securityReadoutSystem],
    ['priceForecastSystem', priceForecastSystem],
    ['contractClausesSystem', contractClausesSystem],
    ['moralTrapSystem', moralTrapSystem],
    ['moralMemory', moralMemorySystem],
    ['mail', mail],               // PULSE-MAIL: triggered letter delivery under state.mail
    ['worldClock', worldClock],   // PULSE-TIME: world calendar transition announcer
    ['worldPressure', worldPressure], // §34 rows 520–523: tide/audits/gray + colossus remains
    ['lineProgression', lineProgression], // LINE-03/04/05 rows 498–501: tonnage, class, strain
    ['render', render],
    ['vfx', vfx],
    ['feel', feel],
    ['audio', audio],
    ['ui', ui],
    ['save', save],
  ];
  const lookup = new Map();
  for (const [id, system] of entries) {
    if (!system) continue;
    lookup.set(id, system);
    if (typeof system.name === 'string' && system.name) lookup.set(system.name, system);
  }
  // Slot aliases: manifest IDs aiSlot/flightSlot materialize to the selected backends.
  lookup.set('aiSlot', aiSlot);
  lookup.set('flightSlot', flightSlot);
  lookup.set('ai', aiSlot);
  lookup.set('flight', flightSlot);
  if (aiSlot && aiSlot.name) lookup.set(aiSlot.name, aiSlot);
  if (flightSlot && flightSlot.name) lookup.set(flightSlot.name, flightSlot);
  return lookup;
}

export function createRegistry(ctx) {
  if (ctx?.simLane === 'worker') return createPresentationRegistry(ctx);
  // The main-realm host owns the deck. The worker only reduces resolved touch frames.
  ctx.createTouch = createTouch;
  // The bore dead-drop cannot import the law system (cycle through combat and cargo): it gets the witness query here.
  setDeadDropWitnessSource(lawWitnessesNear);
  // The scanner cannot import the asteroid-site owner (cycle through drill, cargo and combat): same seam.
  setScannerSiteProjectionSource({ find: findAsteroidSiteFromState, project: projectAsteroidSiteFromState });
  const aiSlot = createTacticalAISystem({ config: { enemyMind: PRODUCTION_ENEMY_MIND_CONFIG } });
  // Normal play is SG-06 tactical AI + Flight V3 on rapier-dynamic; the compatibility AI backend
  // was deleted in Q4 and the legacy flight system with it.
  const flightSlot = flightV3;

  const gameplay = ctx && ctx.state && ctx.state.settings && ctx.state.settings.gameplay || {};
  const profileId = gameplay.runtimeProfile || DEFAULT_RUNTIME_PROFILE_ID;
  const systemLookup = buildRegistrySystemLookup(aiSlot, flightSlot);
  const slots = {
    aiSlot,
    flightSlot,
    aiBackend: (aiSlot && aiSlot.name === 'tacticalAI') ? 'sg06-tactical' : 'legacy',
  };

  // Authoritative init + update order from the single manifest (eliminates hard-coded duplication).
  const resolved = resolveRuntimeManifest({
    profileId,
    systemLookup,
    slots,
    // Browser registry path includes presentation platform systems (render/vfx/feel/audio/ui).
    nodeSafeOnly: false,
  });

  // Seed process flag MAPS from the resolved profile so combatFlag/massline2Flag/travelFlag
  // match production browser defaults without typeof window. Instance binding is also stored.
  if (ctx && ctx.applyRuntimeFeatures !== false) {
    applyFeatureConfigToMaps(resolved.features);
  }
  if (ctx && ctx.state) {
    bindRuntimeToState(ctx.state, {
      profileId: resolved.profileId,
      features: resolved.features,
      evidenceClass: resolved.evidenceClass,
      exclusions: resolved.exclusions,
    }, resolved);
  }

  // init / registration order — materialised from PRODUCTION_INIT_ORDER (or profile set)
  const SYSTEMS = resolved.authoritativeSystems.slice();
  // Same-tick data dependencies are declared with the ordered schedule.
  const UPDATE_ORDER = resolved.authoritativeUpdateOrder.slice();
  if (UPDATE_ORDER[0] !== input) {
    throw new Error('Runtime manifest must publish input from the first fixed-tick update slot');
  }
  const POST_INPUT_UPDATE_ORDER = UPDATE_ORDER.slice(1);
  const postInputPartitions = partitionUpdateSystems(POST_INPUT_UPDATE_ORDER, {
    state: ctx && ctx.state,
    bus: ctx && ctx.bus,
  });
  const byName = new Map(SYSTEMS.map((s) => [s.name, s]));
  byName.set('ai', aiSlot);
  byName.set('flight', flightSlot);
  byName.set('aiSlot', aiSlot);
  byName.set('flightSlot', flightSlot);
  // Manifest ids that differ from the runtime .name (like the slot aliases above):
  // get('v2FlavorRuntime')/get('moralTrapSystem') resolve the same objects.
  byName.set('v2FlavorRuntime', v2FlavorRuntime);
  byName.set('moralTrapSystem', moralTrapSystem);

  const stepper = createAuthoritativeStepper({
    state: ctx.state,
    input,
    core,
    postInputPartitions,
    getSystem: name => byName.get(name),
    bus: ctx.bus,
    mode: 'registry',
    getPerf: ensurePerfRuntime,
    perfNow,
  });

  const lifecycle = createSystemLifecycle({
    systems: SYSTEMS,
    context: ctx,
    getDestroyCandidates: () => [...UPDATE_ORDER, ...SYSTEMS],
    dependencies: TEARDOWN_DEPENDENCIES,
    onTeardown: () => postInputPartitions.dispose(),
  });

  return {
    systems: SYSTEMS,
    /** Sim step order (same object refs as SYSTEMS slots). Exposed for contract tests. */
    updateOrder: UPDATE_ORDER,
    /** Structured Phase-2 runtime manifest resolve result (profile, hashes, orders, features). */
    runtimeManifest: resolved,
    ctx,
    get(name) {
      return byName.get(name);
    },
    init: lifecycle.init,
    initAsync: lifecycle.initAsync,
    destroy: lifecycle.destroy,
    keepalive: stepper.keepalive,
    step: stepper.step,
    renderUpdate(alpha, frameDt, presentationFrame = null) {
      const state = ctx.state;
      const perf = ensurePerfRuntime(state);
      try {
        return runRenderUpdatePhase({
          state,
          bus: ctx.bus,
          render,
          vfx,
          feel,
          ui,
          alpha,
          frameDt,
          presentationFrame,
          recordPhase: (name, ms) => perf.recordPhase(name, ms),
          now: perfNow,
        });
      } finally {
        const diag = state.render && state.render.diagnostics;
        try {
          if (diag && typeof diag.update === 'function') diag.update(frameDt);
        } catch (diagError) {
          // Quarantined like the other presented-frame lanes: a diagnostics
          // throw must not mask runRenderUpdatePhase's return (the journal-ack
          // contract at renderUpdatePhase.js:68) or escape to the rAF caller.
          const n = (perf._diagErrorLogCount = (perf._diagErrorLogCount || 0) + 1);
          if (n <= 20) console.error('[loop] diagnostics error:', diagError);
          else if (n === 21) console.error('[loop] further diagnostics errors suppressed');
        }
      }
    },
  };
}

