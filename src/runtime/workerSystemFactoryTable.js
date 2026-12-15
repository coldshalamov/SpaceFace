// Static worker/Node bindings. The defaults construct a fresh tactical brain and
// a campaign-only chronicler for each runtime. Slots can be supplied by the host.
import { loadPlants } from './plantRuntime.js';
import { bindSystemEntries } from './authoritativeSystemManifest.js';
import { isRunSealed } from '../core/runSeal.js';
import { PRODUCTION_ENEMY_MIND_CONFIG } from '../systems/tacticalAI.js';

// <generated:system-bindings>
// Generated from src/sim/schedule.js by scripts/generate-system-bindings.mjs.
import { core } from '../core/coreSystem.js';
import { runSession } from '../systems/runSession.js';
import { survivalWave } from '../systems/survivalWave.js';
import { survivalRewards } from '../systems/survivalRewards.js';
import { survivalDraft } from '../systems/survivalDraft.js';
import { survivalResults } from '../systems/survivalResults.js';
import { killReplay } from '../systems/killReplay.js';
import { chainKills } from '../combat/chainKills.js';
import { killcamRecorder } from '../sim/killcamTape.js';
import { survivalAnnounce } from '../systems/survivalAnnounce.js';
import { survivalArena } from '../systems/survivalArena.js';
import { swarmArena } from '../systems/swarmArena.js';
import { swarmFortify } from '../systems/swarmFortify.js';
import { swarmSupply } from '../systems/swarmSupply.js';
import { swarmDrops } from '../systems/swarmDrops.js';
import { swarmChain } from '../systems/swarmChain.js';
import { swarmJuice } from '../systems/swarmJuice.js';
import { swarmElites } from '../systems/swarmElites.js';
import { swarmCourseTwists } from '../systems/swarmCourseTwists.js';
import { survivalRun } from '../systems/survivalRun.js';
import { voiceArbiter } from '../ui/voiceArbiter.js';
import { input } from '../systems/input.js';
import { autoTargetAssist } from '../systems/autoTargetAssist.js';
import { flybyFocus } from '../systems/flybyFocus.js';
import { telekinesis } from '../systems/telekinesis.js';
import { cloak } from '../systems/cloak.js';
import { scanner } from '../systems/scanner.js';
import { spectrum } from '../systems/spectrum/index.js';
import { scanReveal } from '../systems/scanReveal.js';
import { buildIdentity } from '../systems/buildIdentity.js';
import { lawSecurity } from '../systems/lawSecurity.js';
import { pirateDisguise } from '../systems/pirateDisguise.js';
import { pirateParley } from '../systems/pirateParley.js';
import { pirateDisengage } from '../systems/pirateDisengage.js';
import { aceMemory } from '../systems/aceMemory.js';
import { barkDirector } from '../systems/barkDirector.js';
import { createTacticalAISystem } from '../systems/tacticalAI.js';
import { dockingCorridor } from '../systems/dockingCorridor.js';
import { physics } from '../core/physics.js';
import { latchNine } from '../systems/latchNine.js';
import { aiPorts } from '../systems/aiPorts.js';
import { reactiveMatter } from '../systems/reactiveMatter.js';
import { orbitalGallery } from '../gallery/orbital/system.js';
import { createKineticLeague } from '../sports/kineticLeague/system.js';
import { tumbleStates } from '../systems/tumbleStates.js';
import { collisionConsequences } from '../systems/collisionConsequences.js';
import { stuntGrammar } from '../systems/stuntGrammar.js';
import { aiEncounter } from '../systems/aiEncounter.js';
import { actions } from '../systems/actions.js';
import { heroManeuvers } from '../systems/heroManeuvers.js';
import { flightV3 } from '../systems/flightV3.js';
import { cruise } from '../systems/cruise.js';
import { weapons } from '../systems/weapons.js';
import { countermeasures } from '../systems/countermeasures.js';
import { impulseCharges } from '../systems/impulseCharges.js';
import { hullBurst } from '../systems/hullBurst.js';
import { mines } from '../systems/mines.js';
import { bombs } from '../systems/bombs.js';
import { emergentPrimitives } from '../systems/emergentPrimitives.js';
import { environmentMaterials } from '../systems/environmentMaterials.js';
import { massSeed } from '../systems/massSeed.js';
import { uniqueLootAbilities } from '../systems/uniqueLootAbilities.js';
import { fields } from '../systems/fields.js';
import { createStormChaseSystem } from '../features/stormChase/index.js';
import { gyreSnare } from '../systems/gyreSnare.js';
import { shieldPylons } from '../systems/shieldPylons.js';
import { environmentalMachinery } from '../systems/environmentalMachinery.js';
import { planetRuntime } from '../systems/planetRuntime.js';
import { combat } from '../systems/combat.js';
import { combatOutcome } from '../systems/combatOutcome.js';
import { aftermathWrecks } from '../systems/aftermathWrecks.js';
import { dyingHull } from '../systems/dyingHull.js';
import { capitalBossEncounters } from '../systems/capitalBossRuntime.js';
import { swarmBossTricks } from '../systems/swarmBossTricks.js';
import { uniqueWrecks } from '../systems/uniqueWrecks.js';
import { titlesSystem } from '../systems/titles.js';
import { wingMorale } from '../systems/wingMorale.js';
import { tetherGameplay } from '../systems/tetherGameplay.js';
import { heroBeat } from '../systems/heroBeat.js';
import { surrenderRecovery } from '../systems/surrenderRecovery.js';
import { shipjack } from '../systems/shipjack.js';
import { custodyConsequences } from '../systems/custodyConsequences.js';
import { createLiveMercyServiceSystem } from '../response/mercyService/live.js';
import { createWreckCourtSystem } from '../systems/wreckCourt.js';
import { masslineTelemetry } from '../systems/masslineTelemetry.js';
import { masslineThreats } from '../systems/masslineThreats.js';
import { masslineImpacts } from '../systems/masslineImpacts.js';
import { masslineSnares } from '../systems/masslineSnares.js';
import { masslineThrow } from '../systems/masslineThrow.js';
import { masslineImpactDamage } from '../systems/masslineImpactDamage.js';
import { lootShards } from '../systems/lootShards.js';
import { understoryGardens } from '../systems/faction_understory.js';
import { fulfillmentRoutes } from '../systems/faction_fulfillment.js';
import { pitbornCull } from '../systems/faction_pitborn.js';
import { vaelLiens } from '../systems/faction_vael.js';
import { archiveRedaction } from '../systems/faction_archive.js';
import { choirResonance } from '../systems/faction_choir.js';
import { vergeCourt } from '../systems/faction_verge.js';
import { frontierHomesteads } from '../systems/faction_frontier.js';
import { terrainAnchors } from '../systems/terrainAnchors.js';
import { jettisonImpulse } from '../systems/jettisonImpulse.js';
import { volatileExposure } from '../systems/volatileExposure.js';
import { mining } from '../systems/mining.js';
import { fieldDepletion } from '../systems/fieldDepletion.js';
import { cargo } from '../systems/cargo.js';
import { fragileCargo } from '../systems/fragileCargo.js';
import { moistureLoss } from '../systems/moistureLoss.js';
import { economy } from '../systems/economy.js';
import { automation } from '../systems/automation.js';
import { asteroidSites } from '../systems/asteroidSites.js';
import { createIndustrialDisastersSystem } from '../features/industrialDisasters/runtime.js';
import { asteroidFormations } from '../systems/asteroidFormations.js';
import { wingmen } from '../systems/wingmen.js';
import { intervention } from '../systems/intervention.js';
import { lossLedger } from '../systems/lossLedger.js';
import { provenanceLedger } from '../systems/provenanceLedger.js';
import { createChronicler } from '../systems/chronicler.js';
import { factionPresence } from '../systems/factionPresence.js';
import { spawnBudget } from '../systems/spawnBudget.js';
import { world } from '../systems/world.js';
import { heistFacilities } from '../systems/heistFacilities.js';
import { regionalEcology } from '../systems/regionalEcology.js';
import { tensionDirector } from '../systems/tensionDirector.js';
import { createDerelictExpeditionSystem } from '../features/derelictExpedition/runtime.js';
import { encounterDirector } from '../systems/encounterDirector.js';
import { createConvoyRaidProductionSystem } from '../features/convoyRaid/production.js';
import { createTowjawSystem } from '../features/towjaw/index.js';
import { createKineticCatalystsRuntime } from '../features/kineticCatalysts/runtime.js';
import { rockCore } from '../systems/rockCore.js';
import { scissorwake } from '../systems/scissorwake.js';
import { nemesis } from '../systems/nemesis.js';
import { nemesisEncounter } from '../systems/nemesisEncounter.js';
import { nemesisSignals } from '../systems/nemesisSignals.js';
import { routeFollower } from '../systems/routeFollower.js';
import { travelLanes } from '../systems/travelLanes.js';
import { livingPoiBehaviors } from '../systems/livingPoiBehaviors.js';
import { pirateRumor } from '../systems/pirateRumor.js';
import { ambushSignatures } from '../systems/ambushSignatures.js';
import { bountyHunt } from '../systems/bountyHunt.js';
import { stationSideEventDirector } from '../systems/stationSideEventDirector.js';
import { stationContacts } from '../systems/stationContacts.js';
import { stationContactLoadBoundary } from '../systems/stationContactLoadBoundary.js';
import { stationServices } from '../systems/stationServices.js';
import { stationParts } from '../systems/stationParts.js';
import { difficultyDirector } from '../systems/difficultyDirector.js';
import { gateControlDirector } from '../systems/gateControlDirector.js';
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
import { salvage } from '../systems/salvage.js';
import { tallyThree } from '../systems/tallyThree.js';
import { lastShift } from '../systems/lastShift.js';
import { redKite } from '../systems/redKite.js';
import { sableVenn } from '../systems/sableVenn.js';
import { ilexArk } from '../systems/ilexArk.js';
import { kilnback } from '../systems/kilnback.js';
import { mothlight } from '../systems/mothlight.js';
import { palletJack } from '../systems/palletJack.js';
import { secondRinse } from '../systems/secondRinse.js';
import { lossInvestigation } from '../systems/lossInvestigation.js';
import { salvageActions } from '../systems/salvageActions.js';
import { survivorPod } from '../systems/survivorPod.js';
import { rookBooth } from '../systems/rookBooth.js';
import { kesslerScale } from '../systems/kesslerScale.js';
import { furnaceIntake } from '../systems/furnaceIntake.js';
import { gateThreeWeir } from '../systems/gateThreeWeir.js';
import { slateColumn } from '../systems/slateColumn.js';
import { bouncer } from '../systems/bouncer.js';
import { receipt } from '../systems/receipt.js';
import { mop } from '../systems/mop.js';
import { tallyho } from '../systems/tallyho.js';
import { tare } from '../systems/tare.js';
import { lamplighter } from '../systems/lamplighter.js';
import { shepherd12 } from '../systems/shepherd12.js';
import { quill } from '../systems/quill.js';
import { holdfast } from '../systems/holdfast.js';
import { bellhop } from '../systems/bellhop.js';
import { practiceYard } from '../systems/practiceYard.js';
import { gravedigger } from '../systems/gravedigger.js';
import { recoveryEncounter } from '../systems/recoveryEncounter.js';
import { factions } from '../systems/factions.js';
import { massSignature } from '../systems/massSignature.js';
import { factionConcord } from '../systems/faction_concord.js';
import { factionMeridian } from '../systems/faction_meridian.js';
import { factionHelix } from '../systems/faction_helix.js';
import { factionDrift } from '../systems/faction_drift.js';
import { lineHeads } from '../systems/lineHeads.js';
import { sectorSim } from '../systems/sectorSim.js';
import { towlineTable } from '../systems/towlineTable.js';
import { createShipbreakingYard } from '../features/shipbreakingYard/integration.js';
import { createRigWorkshopSystem } from '../features/rigWorkshop/integration.js';
import { createSalvageTenderSystem } from '../features/salvageTender/runtime.js';
import { createCinderglassJobSystem } from '../features/cinderglassJob/runtime.js';
import { createCounterweightCircuitSystem } from '../features/counterweightCircuit/runtime.js';
import { createBreakwaterSpurSystem } from '../features/breakwaterSpur/runtime.js';
import { borrowedSun } from '../systems/borrowedSun.js';
import { borrowedVoice } from '../systems/borrowedVoice.js';
import { salvageOutfits } from '../features/salvageOutfits/index.js';
import { npcJobsRuntime } from '../systems/npcJobsRuntime.js';
import { careerOrigins } from '../careers/origins/careerOrigins.js';
import { careerLadders } from '../careers/ladders/careerLadders.js';
import { liveCareerLadderBranches } from '../careers/ladders/liveCareerLadderBranches.js';
import { missions } from '../systems/missions.js';
import { careerContracts } from '../systems/careerContracts.js';
import { economyContracts } from '../systems/economyContracts.js';
import { postEndingReplay } from '../systems/postEndingReplay.js';
import { story } from '../systems/story.js';
import { scenarioRuntime } from '../systems/scenarioRuntime.js';
import { presentationOrchestrator } from '../systems/presentationOrchestrator.js';
import { presentationAdapters } from '../systems/presentationAdapters.js';
import { ships } from '../systems/ships.js';
import { crafting } from '../systems/crafting.js';
import { heat } from '../systems/heat.js';
import { traffic } from '../systems/traffic.js';
import { varianceAdjustmentBerth } from '../systems/varianceAdjustmentBerth.js';
import { drill } from '../systems/drill.js';
import { claims } from '../systems/claims.js';
import { beacons } from '../systems/beacons.js';
import { bandRadio } from '../systems/bandRadio.js';
import { v2FlavorRuntime } from '../systems/v2FlavorRuntime.js';
import { longBerth } from '../systems/longBerth.js';
import { crew } from '../systems/crew.js';
import { onboarding } from '../systems/onboarding.js';
import { stationBroadcast } from '../systems/stationBroadcast.js';
import { hazardHints } from '../data/hazardLanguage.js';
import { noFireAdvisory } from '../data/stationBubbles.js';
import { bulkHaulTag } from '../ui/prompts/bulkHaulTag.js';
import { customsPrompt } from '../ui/customsPrompt.js';
import { deedRecord } from '../systems/deedRecord.js';
import { historyWear } from '../systems/historyWear.js';
import { contractClausesSystem } from '../systems/contractClauses.js';
import { moralTrapSystem } from '../systems/moralTrap.js';
import { moralMemorySystem } from '../systems/moralMemory.js';
import { special500Director } from '../systems/special500Director.js';
import { special500Spectacle } from '../systems/special500Spectacle.js';
import { special500Question } from '../systems/special500Question.js';
import { special500Invoice } from '../systems/special500Invoice.js';
import { special500PortraitBuoys } from '../systems/special500PortraitBuoys.js';
import { special500Sommelier } from '../systems/special500Sommelier.js';
import { special500DockLedger } from '../systems/special500DockLedger.js';
import { special500HullLog } from '../systems/special500HullLog.js';
import { special500ReadEverything } from '../systems/special500ReadEverything.js';
import { special500CollectiveHours } from '../systems/special500CollectiveHours.js';
import { createSpecial500Confessional } from '../systems/special500Confessional.js';
import { createSpecial500DeathBell } from '../systems/special500DeathBell.js';
import { createSpecial500ForgeKaraoke } from '../systems/special500ForgeKaraoke.js';
import { mail } from '../systems/mail.js';
import { worldClock } from '../systems/worldClock.js';
import { worldPressure } from '../systems/worldPressure.js';
import { lineProgression } from '../systems/lineProgression.js';
import { save } from '../save/saveSystem.js';

function createLookup(options) {
  const tacticalOptions = { config: { enemyMind: PRODUCTION_ENEMY_MIND_CONFIG } };
  const campaignOptions = { shouldObserve: state => !isRunSealed(state) };
  return bindSystemEntries('worker', [
    ['core', core],
    ['runSession', runSession],
    ['survivalWave', survivalWave],
    ['survivalRewards', survivalRewards],
    ['survivalDraft', survivalDraft],
    ['survivalResults', survivalResults],
    ['killReplay', killReplay],
    ['chainKills', chainKills],
    ['killcamRecorder', killcamRecorder],
    ['survivalAnnounce', survivalAnnounce],
    ['survivalArena', survivalArena],
    ['swarmArena', swarmArena],
    ['swarmFortify', swarmFortify],
    ['swarmSupply', swarmSupply],
    ['swarmDrops', swarmDrops],
    ['swarmChain', swarmChain],
    ['swarmJuice', swarmJuice],
    ['swarmElites', swarmElites],
    ['swarmCourseTwists', swarmCourseTwists],
    ['survivalRun', survivalRun],
    ['voiceArbiter', voiceArbiter],
    ['input', input],
    ['autoTargetAssist', autoTargetAssist],
    ['flybyFocus', flybyFocus],
    ['telekinesis', telekinesis],
    ['cloak', cloak],
    ['scanner', scanner],
    ['spectrum', spectrum],
    ['scanReveal', scanReveal],
    ['buildIdentity', buildIdentity],
    ['lawSecurity', lawSecurity],
    ['pirateDisguise', pirateDisguise],
    ['pirateParley', pirateParley],
    ['pirateDisengage', pirateDisengage],
    ['aceMemory', aceMemory],
    ['barkDirector', barkDirector],
    ['aiSlot', options.aiSlot || createTacticalAISystem(tacticalOptions)],
    ['dockingCorridor', dockingCorridor],
    ['physics', physics],
    ['latchNine', latchNine],
    ['aiPorts', aiPorts],
    ['reactiveMatter', reactiveMatter],
    ['orbitalGallery', orbitalGallery],
    ['kineticLeague', createKineticLeague()],
    ['tumbleStates', tumbleStates],
    ['collisionConsequences', collisionConsequences],
    ['stuntGrammar', stuntGrammar],
    ['aiEncounter', aiEncounter],
    ['actions', actions],
    ['heroManeuvers', heroManeuvers],
    ['flightSlot', options.flightSlot || flightV3],
    ['cruise', cruise],
    ['weapons', weapons],
    ['countermeasures', countermeasures],
    ['impulseCharges', impulseCharges],
    ['hullBurst', hullBurst],
    ['mines', mines],
    ['bombs', bombs],
    ['emergentPrimitives', emergentPrimitives],
    ['environmentMaterials', environmentMaterials],
    ['massSeed', massSeed],
    ['uniqueLootAbilities', uniqueLootAbilities],
    ['fields', fields],
    ['stormChase', createStormChaseSystem()],
    ['gyreSnare', gyreSnare],
    ['shieldPylons', shieldPylons],
    ['environmentalMachinery', environmentalMachinery],
    ['planetRuntime', planetRuntime],
    ['combat', combat],
    ['combatOutcome', combatOutcome],
    ['aftermathWrecks', aftermathWrecks],
    ['dyingHull', dyingHull],
    ['capitalBossEncounters', capitalBossEncounters],
    ['swarmBossTricks', swarmBossTricks],
    ['uniqueWrecks', uniqueWrecks],
    ['titles', titlesSystem],
    ['wingMorale', wingMorale],
    ['tetherGameplay', tetherGameplay],
    ['heroBeat', heroBeat],
    ['surrenderRecovery', surrenderRecovery],
    ['shipjack', shipjack],
    ['custodyConsequences', custodyConsequences],
    ['mercyService', createLiveMercyServiceSystem()],
    ['wreckCourt', createWreckCourtSystem()],
    ['masslineTelemetry', masslineTelemetry],
    ['masslineThreats', masslineThreats],
    ['masslineImpacts', masslineImpacts],
    ['masslineSnares', masslineSnares],
    ['masslineThrow', masslineThrow],
    ['masslineImpactDamage', masslineImpactDamage],
    ['lootShards', lootShards],
    ['understoryGardens', understoryGardens],
    ['fulfillmentRoutes', fulfillmentRoutes],
    ['pitbornCull', pitbornCull],
    ['vaelLiens', vaelLiens],
    ['archiveRedaction', archiveRedaction],
    ['choirResonance', choirResonance],
    ['vergeCourt', vergeCourt],
    ['frontierHomesteads', frontierHomesteads],
    ['terrainAnchors', terrainAnchors],
    ['jettisonImpulse', jettisonImpulse],
    ['volatileExposure', volatileExposure],
    ['mining', mining],
    ['fieldDepletion', fieldDepletion],
    ['cargo', cargo],
    ['fragileCargo', fragileCargo],
    ['moistureLoss', moistureLoss],
    ['economy', economy],
    ['automation', automation],
    ['asteroidSites', asteroidSites],
    ['industrialDisasters', createIndustrialDisastersSystem()],
    ['asteroidFormations', asteroidFormations],
    ['wingmen', wingmen],
    ['intervention', intervention],
    ['lossLedger', lossLedger],
    ['provenanceLedger', provenanceLedger],
    ['chronicler', createChronicler(campaignOptions)],
    ['factionPresence', factionPresence],
    ['spawnBudget', spawnBudget],
    ['world', world],
    ['heistFacilities', heistFacilities],
    ['regionalEcology', regionalEcology],
    ['tensionDirector', tensionDirector],
    ['derelictExpedition', createDerelictExpeditionSystem()],
    ['encounterDirector', encounterDirector],
    ['convoyRaid', createConvoyRaidProductionSystem()],
    ['towjaw', createTowjawSystem()],
    ['kineticCatalysts', createKineticCatalystsRuntime()],
    ['rockCore', rockCore],
    ['scissorwake', scissorwake],
    ['nemesis', nemesis],
    ['nemesisEncounter', nemesisEncounter],
    ['nemesisSignals', nemesisSignals],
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
    ['salvage', salvage],
    ['tallyThree', tallyThree],
    ['lastShift', lastShift],
    ['redKite', redKite],
    ['sableVenn', sableVenn],
    ['ilexArk', ilexArk],
    ['kilnback', kilnback],
    ['mothlight', mothlight],
    ['palletJack', palletJack],
    ['secondRinse', secondRinse],
    ['lossInvestigation', lossInvestigation],
    ['salvageActions', salvageActions],
    ['survivorPod', survivorPod],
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
    ['shepherd12', shepherd12],
    ['quill', quill],
    ['holdfast', holdfast],
    ['bellhop', bellhop],
    ['practiceYard', practiceYard],
    ['gravedigger', gravedigger],
    ['recoveryEncounter', recoveryEncounter],
    ['factions', factions],
    ['massSignature', massSignature],
    ['faction_concord', factionConcord],
    ['faction_meridian', factionMeridian],
    ['faction_helix', factionHelix],
    ['faction_drift', factionDrift],
    ['lineHeads', lineHeads],
    ['sectorSim', sectorSim],
    ['towlineTable', towlineTable],
    ['shipbreakingYard', createShipbreakingYard()],
    ['rigWorkshop', createRigWorkshopSystem()],
    ['salvageTender', createSalvageTenderSystem()],
    ['cinderglassJob', createCinderglassJobSystem()],
    ['counterweightCircuit', createCounterweightCircuitSystem()],
    ['breakwaterSpur', createBreakwaterSpurSystem()],
    ['borrowedSun', borrowedSun],
    ['borrowedVoice', borrowedVoice],
    ['salvageOutfits', Object.create(salvageOutfits)],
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
    ['traffic', traffic],
    ['varianceAdjustmentBerth', varianceAdjustmentBerth],
    ['drill', drill],
    ['claims', claims],
    ['beacons', beacons],
    ['bandRadio', bandRadio],
    ['plants', options.plants],
    ['v2FlavorRuntime', v2FlavorRuntime],
    ['longBerth', longBerth],
    ['crew', crew],
    ['onboarding', onboarding],
    ['stationBroadcast', stationBroadcast],
    ['hazardHints', hazardHints],
    ['noFireAdvisory', noFireAdvisory],
    ['bulkHaulTag', bulkHaulTag],
    ['customsPrompt', customsPrompt],
    ['deedRecord', deedRecord],
    ['historyWear', historyWear],
    ['contractClausesSystem', contractClausesSystem],
    ['moralTrapSystem', moralTrapSystem],
    ['moralMemory', moralMemorySystem],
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
    ['mail', mail],
    ['worldClock', worldClock],
    ['worldPressure', worldPressure],
    ['lineProgression', lineProgression],
    ['save', save],
  ], [
    ['tacticalAI', 'aiSlot'],
    ['ai', 'aiSlot'],
    ['flight', 'flightSlot'],
    ['flightV3', 'flightSlot'],
    ['v2Flavor', 'v2FlavorRuntime'],
    ['contractClauses', 'contractClausesSystem'],
    ['moralTrap', 'moralTrapSystem'],
  ], options);
}
// </generated:system-bindings>

import { setScannerSiteProjectionSource } from '../systems/scanner.js';
import { findAsteroidSiteFromState, projectAsteroidSiteFromState } from '../systems/asteroidSiteReadModel.js';
import { setDeadDropWitnessSource } from '../systems/boreDeadDrop.js';
import { lawWitnessesNear } from '../systems/lawSecurity.js';

// Keep import failure on the init promise, before any system takes ownership.
export async function loadWorkerSystemFactoryTable(door) {
  return createSystemFactoryTable({ plants: await loadPlants(door) });
}

/** @param {{ plants: object, aiSlot?: object, flightSlot?: object }} options */
export function createSystemFactoryTable(options) {
  const lookup = createLookup(options);
  setScannerSiteProjectionSource({ find: findAsteroidSiteFromState, project: projectAsteroidSiteFromState });
  setDeadDropWitnessSource(lawWitnessesNear);
  return lookup;
}
