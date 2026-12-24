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
import { swarmSupply } from '../systems/swarmSupply.js';
import { swarmChain } from '../systems/swarmChain.js';
import { swarmJuice } from '../systems/swarmJuice.js';
import { survivalRun } from '../systems/survivalRun.js';
import { voiceArbiter } from '../ui/voiceArbiter.js';
import { input } from '../systems/input.js';
import { autoTargetAssist } from '../systems/autoTargetAssist.js';
import { flybyFocus } from '../systems/flybyFocus.js';
import { telekinesis } from '../systems/telekinesis.js';
import { cloak } from '../systems/cloak.js';
import { scanner } from '../systems/scanner.js';
import { scanReveal } from '../systems/scanReveal.js';
import { lawSecurity } from '../systems/lawSecurity.js';
import { pirateDisengage } from '../systems/pirateDisengage.js';
import { aceMemory } from '../systems/aceMemory.js';
import { barkDirector } from '../systems/barkDirector.js';
import { createTacticalAISystem } from '../systems/tacticalAI.js';
import { physics } from '../core/physics.js';
import { aiPorts } from '../systems/aiPorts.js';
import { reactiveMatter } from '../systems/reactiveMatter.js';
import { tumbleStates } from '../systems/tumbleStates.js';
import { collisionConsequences } from '../systems/collisionConsequences.js';
import { stuntGrammar } from '../systems/stuntGrammar.js';
import { aiEncounter } from '../systems/aiEncounter.js';
import { actions } from '../systems/actions.js';
import { heroManeuvers } from '../systems/heroManeuvers.js';
import { flightV3 } from '../systems/flightV3.js';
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
import { gyreSnare } from '../systems/gyreSnare.js';
import { shieldPylons } from '../systems/shieldPylons.js';
import { heldShield } from '../systems/heldShield.js';
import { combat } from '../systems/combat.js';
import { combatOutcome } from '../systems/combatOutcome.js';
import { aftermathWrecks } from '../systems/aftermathWrecks.js';
import { dyingHull } from '../systems/dyingHull.js';
import { capitalBossEncounters } from '../systems/capitalBossRuntime.js';
import { uniqueWrecks } from '../systems/uniqueWrecks.js';
import { titlesSystem } from '../systems/titles.js';
import { wingMorale } from '../systems/wingMorale.js';
import { tetherGameplay } from '../systems/tetherGameplay.js';
import { heroBeat } from '../systems/heroBeat.js';
import { custodyConsequences } from '../systems/custodyConsequences.js';
import { masslineTelemetry } from '../systems/masslineTelemetry.js';
import { masslineThreats } from '../systems/masslineThreats.js';
import { masslineImpacts } from '../systems/masslineImpacts.js';
import { masslineSnares } from '../systems/masslineSnares.js';
import { masslineThrow } from '../systems/masslineThrow.js';
import { masslineImpactDamage } from '../systems/masslineImpactDamage.js';
import { lootShards } from '../systems/lootShards.js';
import { terrainAnchors } from '../systems/terrainAnchors.js';
import { jettisonImpulse } from '../systems/jettisonImpulse.js';
import { mining } from '../systems/mining.js';
import { fieldDepletion } from '../systems/fieldDepletion.js';
import { cargo } from '../systems/cargo.js';
import { fragileCargo } from '../systems/fragileCargo.js';
import { economy } from '../systems/economy.js';
import { automation } from '../systems/automation.js';
import { createIndustrialDisastersSystem } from '../features/industrialDisasters/runtime.js';
import { lossLedger } from '../systems/lossLedger.js';
import { provenanceLedger } from '../systems/provenanceLedger.js';
import { spawnBudget } from '../systems/spawnBudget.js';
import { world } from '../systems/world.js';
import { heistFacilities } from '../systems/heistFacilities.js';
import { regionalEcology } from '../systems/regionalEcology.js';
import { tensionDirector } from '../systems/tensionDirector.js';
import { encounterDirector } from '../systems/encounterDirector.js';
import { scissorwake } from '../systems/scissorwake.js';
import { nemesisSignals } from '../systems/nemesisSignals.js';
import { stationSideEventDirector } from '../systems/stationSideEventDirector.js';
import { stationContacts } from '../systems/stationContacts.js';
import { stationContactLoadBoundary } from '../systems/stationContactLoadBoundary.js';
import { stationServices } from '../systems/stationServices.js';
import { difficultyDirector } from '../systems/difficultyDirector.js';
import { gateControlDirector } from '../systems/gateControlDirector.js';
import { ruud } from '../systems/ruud.js';
import { wexTicket } from '../systems/wexTicket.js';
import { kilnback } from '../systems/kilnback.js';
import { mothlight } from '../systems/mothlight.js';
import { palletJack } from '../systems/palletJack.js';
import { secondRinse } from '../systems/secondRinse.js';
import { survivorPod } from '../systems/survivorPod.js';
import { quill } from '../systems/quill.js';
import { castNotices } from '../systems/castNotices.js';
import { factions } from '../systems/factions.js';
import { lineHeads } from '../systems/lineHeads.js';
import { sectorSim } from '../systems/sectorSim.js';
import { createRigWorkshopSystem } from '../features/rigWorkshop/integration.js';
import { createSalvageTenderSystem } from '../features/salvageTender/runtime.js';
import { borrowedVoice } from '../systems/borrowedVoice.js';
import { missions } from '../systems/missions.js';
import { careerContracts } from '../systems/careerContracts.js';
import { economyContracts } from '../systems/economyContracts.js';
import { postEndingReplay } from '../systems/postEndingReplay.js';
import { story } from '../systems/story.js';
import { scenarioRuntime } from '../systems/scenarioRuntime.js';
import { presentationOrchestrator } from '../systems/presentationOrchestrator.js';
import { presentationAdapters } from '../systems/presentationAdapters.js';
import { ships } from '../systems/ships.js';
import { heat } from '../systems/heat.js';
import { varianceAdjustmentBerth } from '../systems/varianceAdjustmentBerth.js';
import { drill } from '../systems/drill.js';
import { beacons } from '../systems/beacons.js';
import { v2FlavorRuntime } from '../systems/v2FlavorRuntime.js';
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
import { special500DockLedger } from '../systems/special500DockLedger.js';
import { special500HullLog } from '../systems/special500HullLog.js';
import { special500ReadEverything } from '../systems/special500ReadEverything.js';
import { createSpecial500Confessional } from '../systems/special500Confessional.js';
import { createSpecial500DeathBell } from '../systems/special500DeathBell.js';
import { createSpecial500ForgeKaraoke } from '../systems/special500ForgeKaraoke.js';
import { worldClock } from '../systems/worldClock.js';
import { lineProgression } from '../systems/lineProgression.js';
import { save } from '../save/saveSystem.js';
import { haul } from '../systems/haul.js';

const doorImports = {
  flight: () => Promise.all([
    import('../systems/spectrum/index.js').then(m => ['spectrum', m.spectrum]),
    import('../systems/buildIdentity.js').then(m => ['buildIdentity', m.buildIdentity]),
    import('../systems/pirateDisguise.js').then(m => ['pirateDisguise', m.pirateDisguise]),
    import('../systems/pirateParley.js').then(m => ['pirateParley', m.pirateParley]),
    import('../systems/dockingCorridor.js').then(m => ['dockingCorridor', m.dockingCorridor]),
    import('../systems/latchNine.js').then(m => ['latchNine', m.latchNine]),
    import('../gallery/orbital/system.js').then(m => ['orbitalGallery', m.orbitalGallery]),
    import('../sports/kineticLeague/system.js').then(m => ['kineticLeague', m.createKineticLeague]),
    import('../systems/cruise.js').then(m => ['cruise', m.cruise]),
    import('../features/stormChase/index.js').then(m => ['stormChase', m.createStormChaseSystem]),
    import('../systems/environmentalMachinery.js').then(m => ['environmentalMachinery', m.environmentalMachinery]),
    import('../systems/planetRuntime.js').then(m => ['planetRuntime', m.planetRuntime]),
    import('../systems/surrenderRecovery.js').then(m => ['surrenderRecovery', m.surrenderRecovery]),
    import('../systems/shipjack.js').then(m => ['shipjack', m.shipjack]),
    import('../response/mercyService/live.js').then(m => ['mercyService', m.createLiveMercyServiceSystem]),
    import('../systems/wreckCourt.js').then(m => ['wreckCourt', m.createWreckCourtSystem]),
    import('../systems/faction_understory.js').then(m => ['understoryGardens', m.understoryGardens]),
    import('../systems/faction_fulfillment.js').then(m => ['fulfillmentRoutes', m.fulfillmentRoutes]),
    import('../systems/faction_pitborn.js').then(m => ['pitbornCull', m.pitbornCull]),
    import('../systems/faction_vael.js').then(m => ['vaelLiens', m.vaelLiens]),
    import('../systems/faction_archive.js').then(m => ['archiveRedaction', m.archiveRedaction]),
    import('../systems/faction_choir.js').then(m => ['choirResonance', m.choirResonance]),
    import('../systems/faction_verge.js').then(m => ['vergeCourt', m.vergeCourt]),
    import('../systems/faction_frontier.js').then(m => ['frontierHomesteads', m.frontierHomesteads]),
    import('../systems/volatileExposure.js').then(m => ['volatileExposure', m.volatileExposure]),
    import('../systems/moistureLoss.js').then(m => ['moistureLoss', m.moistureLoss]),
    import('../systems/asteroidSites.js').then(m => ['asteroidSites', m.asteroidSites]),
    import('../systems/asteroidFormations.js').then(m => ['asteroidFormations', m.asteroidFormations]),
    import('../systems/wingmen.js').then(m => ['wingmen', m.wingmen]),
    import('../systems/intervention.js').then(m => ['intervention', m.intervention]),
    import('../systems/chronicler.js').then(m => ['chronicler', m.createChronicler]),
    import('../systems/factionPresence.js').then(m => ['factionPresence', m.factionPresence]),
    import('../features/derelictExpedition/runtime.js').then(m => ['derelictExpedition', m.createDerelictExpeditionSystem]),
    import('../features/convoyRaid/production.js').then(m => ['convoyRaid', m.createConvoyRaidProductionSystem]),
    import('../features/towjaw/index.js').then(m => ['towjaw', m.createTowjawSystem]),
    import('../features/kineticCatalysts/runtime.js').then(m => ['kineticCatalysts', m.createKineticCatalystsRuntime]),
    import('../systems/rockCore.js').then(m => ['rockCore', m.rockCore]),
    import('../systems/nemesis.js').then(m => ['nemesis', m.nemesis]),
    import('../systems/nemesisEncounter.js').then(m => ['nemesisEncounter', m.nemesisEncounter]),
    import('../systems/routeFollower.js').then(m => ['routeFollower', m.routeFollower]),
    import('../systems/travelLanes.js').then(m => ['travelLanes', m.travelLanes]),
    import('../systems/livingPoiBehaviors.js').then(m => ['livingPoiBehaviors', m.livingPoiBehaviors]),
    import('../systems/pirateRumor.js').then(m => ['pirateRumor', m.pirateRumor]),
    import('../systems/ambushSignatures.js').then(m => ['ambushSignatures', m.ambushSignatures]),
    import('../systems/bountyHunt.js').then(m => ['bountyHunt', m.bountyHunt]),
    import('../systems/stationParts.js').then(m => ['stationParts', m.stationParts]),
    import('../systems/morrow.js').then(m => ['morrow', m.morrow]),
    import('../systems/vesper.js').then(m => ['vesper', m.vesper]),
    import('../systems/bracket.js').then(m => ['bracket', m.bracket]),
    import('../systems/ravel.js').then(m => ['ravel', m.ravel]),
    import('../systems/solstice.js').then(m => ['solstice', m.solstice]),
    import('../systems/rubric.js').then(m => ['rubric', m.rubric]),
    import('../systems/ruckus.js').then(m => ['ruckus', m.ruckus]),
    import('../systems/docket.js').then(m => ['docket', m.docket]),
    import('../systems/salvage.js').then(m => ['salvage', m.salvage]),
    import('../systems/tallyThree.js').then(m => ['tallyThree', m.tallyThree]),
    import('../systems/lastShift.js').then(m => ['lastShift', m.lastShift]),
    import('../systems/redKite.js').then(m => ['redKite', m.redKite]),
    import('../systems/sableVenn.js').then(m => ['sableVenn', m.sableVenn]),
    import('../systems/ilexArk.js').then(m => ['ilexArk', m.ilexArk]),
    import('../systems/lossInvestigation.js').then(m => ['lossInvestigation', m.lossInvestigation]),
    import('../systems/salvageActions.js').then(m => ['salvageActions', m.salvageActions]),
    import('../systems/rookBooth.js').then(m => ['rookBooth', m.rookBooth]),
    import('../systems/kesslerScale.js').then(m => ['kesslerScale', m.kesslerScale]),
    import('../systems/furnaceIntake.js').then(m => ['furnaceIntake', m.furnaceIntake]),
    import('../systems/gateThreeWeir.js').then(m => ['gateThreeWeir', m.gateThreeWeir]),
    import('../systems/slateColumn.js').then(m => ['slateColumn', m.slateColumn]),
    import('../systems/bouncer.js').then(m => ['bouncer', m.bouncer]),
    import('../systems/receipt.js').then(m => ['receipt', m.receipt]),
    import('../systems/mop.js').then(m => ['mop', m.mop]),
    import('../systems/tallyho.js').then(m => ['tallyho', m.tallyho]),
    import('../systems/tare.js').then(m => ['tare', m.tare]),
    import('../systems/lamplighter.js').then(m => ['lamplighter', m.lamplighter]),
    import('../systems/shepherd12.js').then(m => ['shepherd12', m.shepherd12]),
    import('../systems/holdfast.js').then(m => ['holdfast', m.holdfast]),
    import('../systems/bellhop.js').then(m => ['bellhop', m.bellhop]),
    import('../systems/practiceYard.js').then(m => ['practiceYard', m.practiceYard]),
    import('../systems/pointerBond.js').then(m => ['pointerBond', m.pointerBond]),
    import('../systems/strangeCargo.js').then(m => ['strangeCargo', m.strangeCargo]),
    import('../systems/gravedigger.js').then(m => ['gravedigger', m.gravedigger]),
    import('../systems/recoveryEncounter.js').then(m => ['recoveryEncounter', m.recoveryEncounter]),
    import('../systems/massSignature.js').then(m => ['massSignature', m.massSignature]),
    import('../systems/faction_concord.js').then(m => ['faction_concord', m.factionConcord]),
    import('../systems/faction_meridian.js').then(m => ['faction_meridian', m.factionMeridian]),
    import('../systems/faction_helix.js').then(m => ['faction_helix', m.factionHelix]),
    import('../systems/faction_drift.js').then(m => ['faction_drift', m.factionDrift]),
    import('../systems/towlineTable.js').then(m => ['towlineTable', m.towlineTable]),
    import('../features/shipbreakingYard/integration.js').then(m => ['shipbreakingYard', m.createShipbreakingYard]),
    import('../features/cinderglassJob/runtime.js').then(m => ['cinderglassJob', m.createCinderglassJobSystem]),
    import('../features/counterweightCircuit/runtime.js').then(m => ['counterweightCircuit', m.createCounterweightCircuitSystem]),
    import('../features/breakwaterSpur/runtime.js').then(m => ['breakwaterSpur', m.createBreakwaterSpurSystem]),
    import('../systems/borrowedSun.js').then(m => ['borrowedSun', m.borrowedSun]),
    import('../features/salvageOutfits/index.js').then(m => ['salvageOutfits', m.salvageOutfits]),
    import('../systems/npcJobsRuntime.js').then(m => ['npcJobsRuntime', m.npcJobsRuntime]),
    import('../careers/origins/careerOrigins.js').then(m => ['careerOrigins', m.careerOrigins]),
    import('../careers/ladders/careerLadders.js').then(m => ['careerLadders', m.careerLadders]),
    import('../careers/ladders/liveCareerLadderBranches.js').then(m => ['liveCareerLadderBranches', m.liveCareerLadderBranches]),
    import('../systems/crafting.js').then(m => ['crafting', m.crafting]),
    import('../systems/traffic.js').then(m => ['traffic', m.traffic]),
    import('../systems/claims.js').then(m => ['claims', m.claims]),
    import('../systems/bandRadio.js').then(m => ['bandRadio', m.bandRadio]),
    import('../systems/longBerth.js').then(m => ['longBerth', m.longBerth]),
    import('../systems/crew.js').then(m => ['crew', m.crew]),
    import('../systems/special500Director.js').then(m => ['special500', m.special500Director]),
    import('../systems/special500Spectacle.js').then(m => ['special500Spectacle', m.special500Spectacle]),
    import('../systems/special500Question.js').then(m => ['special500Question', m.special500Question]),
    import('../systems/special500Invoice.js').then(m => ['special500Invoice', m.special500Invoice]),
    import('../systems/special500PortraitBuoys.js').then(m => ['special500PortraitBuoys', m.special500PortraitBuoys]),
    import('../systems/special500Sommelier.js').then(m => ['special500Sommelier', m.special500Sommelier]),
    import('../systems/special500CollectiveHours.js').then(m => ['special500CollectiveHours', m.special500CollectiveHours]),
    import('../systems/mail.js').then(m => ['mail', m.mail]),
    import('../systems/worldPressure.js').then(m => ['worldPressure', m.worldPressure]),
  ]),
  swarm: () => Promise.all([
    import('../systems/swarmArena.js').then(m => ['swarmArena', m.swarmArena]),
    import('../systems/swarmFortify.js').then(m => ['swarmFortify', m.swarmFortify]),
    import('../systems/swarmDrops.js').then(m => ['swarmDrops', m.swarmDrops]),
    import('../systems/swarmElites.js').then(m => ['swarmElites', m.swarmElites]),
    import('../systems/swarmCourseTwists.js').then(m => ['swarmCourseTwists', m.swarmCourseTwists]),
    import('../systems/swarmBossTricks.js').then(m => ['swarmBossTricks', m.swarmBossTricks]),
  ]),
};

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
    ...(!options.door || options.door === 'swarm' ? [['swarmArena', options.swarmArena]] : []),
    ...(!options.door || options.door === 'swarm' ? [['swarmFortify', options.swarmFortify]] : []),
    ['swarmSupply', swarmSupply],
    ...(!options.door || options.door === 'swarm' ? [['swarmDrops', options.swarmDrops]] : []),
    ['swarmChain', swarmChain],
    ['swarmJuice', swarmJuice],
    ...(!options.door || options.door === 'swarm' ? [['swarmElites', options.swarmElites]] : []),
    ...(!options.door || options.door === 'swarm' ? [['swarmCourseTwists', options.swarmCourseTwists]] : []),
    ['survivalRun', survivalRun],
    ['voiceArbiter', voiceArbiter],
    ['input', input],
    ['autoTargetAssist', autoTargetAssist],
    ['flybyFocus', flybyFocus],
    ['telekinesis', telekinesis],
    ['cloak', cloak],
    ['scanner', scanner],
    ...(!options.door || options.door === 'flight' ? [['spectrum', options.spectrum]] : []),
    ['scanReveal', scanReveal],
    ...(!options.door || options.door === 'flight' ? [['buildIdentity', options.buildIdentity]] : []),
    ['lawSecurity', lawSecurity],
    ...(!options.door || options.door === 'flight' ? [['pirateDisguise', options.pirateDisguise]] : []),
    ...(!options.door || options.door === 'flight' ? [['pirateParley', options.pirateParley]] : []),
    ['pirateDisengage', pirateDisengage],
    ['aceMemory', aceMemory],
    ['barkDirector', barkDirector],
    ['aiSlot', options.aiSlot || createTacticalAISystem(tacticalOptions)],
    ...(!options.door || options.door === 'flight' ? [['dockingCorridor', options.dockingCorridor]] : []),
    ['physics', physics],
    ...(!options.door || options.door === 'flight' ? [['latchNine', options.latchNine]] : []),
    ['aiPorts', aiPorts],
    ['reactiveMatter', reactiveMatter],
    ...(!options.door || options.door === 'flight' ? [['orbitalGallery', options.orbitalGallery]] : []),
    ...(!options.door || options.door === 'flight' ? [['kineticLeague', options.kineticLeague()]] : []),
    ['tumbleStates', tumbleStates],
    ['collisionConsequences', collisionConsequences],
    ['stuntGrammar', stuntGrammar],
    ['aiEncounter', aiEncounter],
    ['actions', actions],
    ['heroManeuvers', heroManeuvers],
    ['flightSlot', options.flightSlot || flightV3],
    ...(!options.door || options.door === 'flight' ? [['cruise', options.cruise]] : []),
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
    ...(!options.door || options.door === 'flight' ? [['stormChase', options.stormChase()]] : []),
    ['gyreSnare', gyreSnare],
    ['shieldPylons', shieldPylons],
    ['heldShield', heldShield],
    ...(!options.door || options.door === 'flight' ? [['environmentalMachinery', options.environmentalMachinery]] : []),
    ...(!options.door || options.door === 'flight' ? [['planetRuntime', options.planetRuntime]] : []),
    ['combat', combat],
    ['combatOutcome', combatOutcome],
    ['aftermathWrecks', aftermathWrecks],
    ['dyingHull', dyingHull],
    ['capitalBossEncounters', capitalBossEncounters],
    ...(!options.door || options.door === 'swarm' ? [['swarmBossTricks', options.swarmBossTricks]] : []),
    ['uniqueWrecks', uniqueWrecks],
    ['titles', titlesSystem],
    ['wingMorale', wingMorale],
    ['tetherGameplay', tetherGameplay],
    ['heroBeat', heroBeat],
    ...(!options.door || options.door === 'flight' ? [['surrenderRecovery', options.surrenderRecovery]] : []),
    ...(!options.door || options.door === 'flight' ? [['shipjack', options.shipjack]] : []),
    ['custodyConsequences', custodyConsequences],
    ...(!options.door || options.door === 'flight' ? [['mercyService', options.mercyService()]] : []),
    ...(!options.door || options.door === 'flight' ? [['wreckCourt', options.wreckCourt()]] : []),
    ['masslineTelemetry', masslineTelemetry],
    ['masslineThreats', masslineThreats],
    ['masslineImpacts', masslineImpacts],
    ['masslineSnares', masslineSnares],
    ['masslineThrow', masslineThrow],
    ['masslineImpactDamage', masslineImpactDamage],
    ['lootShards', lootShards],
    ...(!options.door || options.door === 'flight' ? [['understoryGardens', options.understoryGardens]] : []),
    ...(!options.door || options.door === 'flight' ? [['fulfillmentRoutes', options.fulfillmentRoutes]] : []),
    ...(!options.door || options.door === 'flight' ? [['pitbornCull', options.pitbornCull]] : []),
    ...(!options.door || options.door === 'flight' ? [['vaelLiens', options.vaelLiens]] : []),
    ...(!options.door || options.door === 'flight' ? [['archiveRedaction', options.archiveRedaction]] : []),
    ...(!options.door || options.door === 'flight' ? [['choirResonance', options.choirResonance]] : []),
    ...(!options.door || options.door === 'flight' ? [['vergeCourt', options.vergeCourt]] : []),
    ...(!options.door || options.door === 'flight' ? [['frontierHomesteads', options.frontierHomesteads]] : []),
    ['terrainAnchors', terrainAnchors],
    ['jettisonImpulse', jettisonImpulse],
    ...(!options.door || options.door === 'flight' ? [['volatileExposure', options.volatileExposure]] : []),
    ['mining', mining],
    ['fieldDepletion', fieldDepletion],
    ['cargo', cargo],
    ['fragileCargo', fragileCargo],
    ...(!options.door || options.door === 'flight' ? [['moistureLoss', options.moistureLoss]] : []),
    ['economy', economy],
    ['automation', automation],
    ...(!options.door || options.door === 'flight' ? [['asteroidSites', options.asteroidSites]] : []),
    ['industrialDisasters', createIndustrialDisastersSystem()],
    ...(!options.door || options.door === 'flight' ? [['asteroidFormations', options.asteroidFormations]] : []),
    ...(!options.door || options.door === 'flight' ? [['wingmen', options.wingmen]] : []),
    ...(!options.door || options.door === 'flight' ? [['intervention', options.intervention]] : []),
    ['lossLedger', lossLedger],
    ['provenanceLedger', provenanceLedger],
    ...(!options.door || options.door === 'flight' ? [['chronicler', options.chronicler(campaignOptions)]] : []),
    ...(!options.door || options.door === 'flight' ? [['factionPresence', options.factionPresence]] : []),
    ['spawnBudget', spawnBudget],
    ['world', world],
    ['heistFacilities', heistFacilities],
    ['regionalEcology', regionalEcology],
    ['tensionDirector', tensionDirector],
    ...(!options.door || options.door === 'flight' ? [['derelictExpedition', options.derelictExpedition()]] : []),
    ['encounterDirector', encounterDirector],
    ...(!options.door || options.door === 'flight' ? [['convoyRaid', options.convoyRaid()]] : []),
    ...(!options.door || options.door === 'flight' ? [['towjaw', options.towjaw()]] : []),
    ...(!options.door || options.door === 'flight' ? [['kineticCatalysts', options.kineticCatalysts()]] : []),
    ...(!options.door || options.door === 'flight' ? [['rockCore', options.rockCore]] : []),
    ['scissorwake', scissorwake],
    ...(!options.door || options.door === 'flight' ? [['nemesis', options.nemesis]] : []),
    ...(!options.door || options.door === 'flight' ? [['nemesisEncounter', options.nemesisEncounter]] : []),
    ['nemesisSignals', nemesisSignals],
    ...(!options.door || options.door === 'flight' ? [['routeFollower', options.routeFollower]] : []),
    ...(!options.door || options.door === 'flight' ? [['travelLanes', options.travelLanes]] : []),
    ...(!options.door || options.door === 'flight' ? [['livingPoiBehaviors', options.livingPoiBehaviors]] : []),
    ...(!options.door || options.door === 'flight' ? [['pirateRumor', options.pirateRumor]] : []),
    ...(!options.door || options.door === 'flight' ? [['ambushSignatures', options.ambushSignatures]] : []),
    ...(!options.door || options.door === 'flight' ? [['bountyHunt', options.bountyHunt]] : []),
    ['stationSideEventDirector', stationSideEventDirector],
    ['stationContacts', stationContacts],
    ['stationContactLoadBoundary', stationContactLoadBoundary],
    ['stationServices', stationServices],
    ...(!options.door || options.door === 'flight' ? [['stationParts', options.stationParts]] : []),
    ['difficultyDirector', difficultyDirector],
    ['gateControlDirector', gateControlDirector],
    ...(!options.door || options.door === 'flight' ? [['morrow', options.morrow]] : []),
    ...(!options.door || options.door === 'flight' ? [['vesper', options.vesper]] : []),
    ...(!options.door || options.door === 'flight' ? [['bracket', options.bracket]] : []),
    ...(!options.door || options.door === 'flight' ? [['ravel', options.ravel]] : []),
    ...(!options.door || options.door === 'flight' ? [['solstice', options.solstice]] : []),
    ...(!options.door || options.door === 'flight' ? [['rubric', options.rubric]] : []),
    ...(!options.door || options.door === 'flight' ? [['ruckus', options.ruckus]] : []),
    ['ruud', ruud],
    ...(!options.door || options.door === 'flight' ? [['docket', options.docket]] : []),
    ['wexTicket', wexTicket],
    ...(!options.door || options.door === 'flight' ? [['salvage', options.salvage]] : []),
    ...(!options.door || options.door === 'flight' ? [['tallyThree', options.tallyThree]] : []),
    ...(!options.door || options.door === 'flight' ? [['lastShift', options.lastShift]] : []),
    ...(!options.door || options.door === 'flight' ? [['redKite', options.redKite]] : []),
    ...(!options.door || options.door === 'flight' ? [['sableVenn', options.sableVenn]] : []),
    ...(!options.door || options.door === 'flight' ? [['ilexArk', options.ilexArk]] : []),
    ['kilnback', kilnback],
    ['mothlight', mothlight],
    ['palletJack', palletJack],
    ['secondRinse', secondRinse],
    ...(!options.door || options.door === 'flight' ? [['lossInvestigation', options.lossInvestigation]] : []),
    ...(!options.door || options.door === 'flight' ? [['salvageActions', options.salvageActions]] : []),
    ['survivorPod', survivorPod],
    ...(!options.door || options.door === 'flight' ? [['rookBooth', options.rookBooth]] : []),
    ...(!options.door || options.door === 'flight' ? [['kesslerScale', options.kesslerScale]] : []),
    ...(!options.door || options.door === 'flight' ? [['furnaceIntake', options.furnaceIntake]] : []),
    ...(!options.door || options.door === 'flight' ? [['gateThreeWeir', options.gateThreeWeir]] : []),
    ...(!options.door || options.door === 'flight' ? [['slateColumn', options.slateColumn]] : []),
    ...(!options.door || options.door === 'flight' ? [['bouncer', options.bouncer]] : []),
    ...(!options.door || options.door === 'flight' ? [['receipt', options.receipt]] : []),
    ...(!options.door || options.door === 'flight' ? [['mop', options.mop]] : []),
    ...(!options.door || options.door === 'flight' ? [['tallyho', options.tallyho]] : []),
    ...(!options.door || options.door === 'flight' ? [['tare', options.tare]] : []),
    ...(!options.door || options.door === 'flight' ? [['lamplighter', options.lamplighter]] : []),
    ...(!options.door || options.door === 'flight' ? [['shepherd12', options.shepherd12]] : []),
    ['quill', quill],
    ...(!options.door || options.door === 'flight' ? [['holdfast', options.holdfast]] : []),
    ...(!options.door || options.door === 'flight' ? [['bellhop', options.bellhop]] : []),
    ...(!options.door || options.door === 'flight' ? [['practiceYard', options.practiceYard]] : []),
    ...(!options.door || options.door === 'flight' ? [['pointerBond', options.pointerBond]] : []),
    ...(!options.door || options.door === 'flight' ? [['strangeCargo', options.strangeCargo]] : []),
    ['castNotices', castNotices],
    ...(!options.door || options.door === 'flight' ? [['gravedigger', options.gravedigger]] : []),
    ...(!options.door || options.door === 'flight' ? [['recoveryEncounter', options.recoveryEncounter]] : []),
    ['factions', factions],
    ...(!options.door || options.door === 'flight' ? [['massSignature', options.massSignature]] : []),
    ...(!options.door || options.door === 'flight' ? [['faction_concord', options.faction_concord]] : []),
    ...(!options.door || options.door === 'flight' ? [['faction_meridian', options.faction_meridian]] : []),
    ...(!options.door || options.door === 'flight' ? [['faction_helix', options.faction_helix]] : []),
    ...(!options.door || options.door === 'flight' ? [['faction_drift', options.faction_drift]] : []),
    ['lineHeads', lineHeads],
    ['sectorSim', sectorSim],
    ...(!options.door || options.door === 'flight' ? [['towlineTable', options.towlineTable]] : []),
    ...(!options.door || options.door === 'flight' ? [['shipbreakingYard', options.shipbreakingYard()]] : []),
    ['rigWorkshop', createRigWorkshopSystem()],
    ['salvageTender', createSalvageTenderSystem()],
    ...(!options.door || options.door === 'flight' ? [['cinderglassJob', options.cinderglassJob()]] : []),
    ...(!options.door || options.door === 'flight' ? [['counterweightCircuit', options.counterweightCircuit()]] : []),
    ...(!options.door || options.door === 'flight' ? [['breakwaterSpur', options.breakwaterSpur()]] : []),
    ...(!options.door || options.door === 'flight' ? [['borrowedSun', options.borrowedSun]] : []),
    ['borrowedVoice', borrowedVoice],
    ...(!options.door || options.door === 'flight' ? [['salvageOutfits', Object.create(options.salvageOutfits)]] : []),
    ...(!options.door || options.door === 'flight' ? [['npcJobsRuntime', options.npcJobsRuntime]] : []),
    ...(!options.door || options.door === 'flight' ? [['careerOrigins', options.careerOrigins]] : []),
    ...(!options.door || options.door === 'flight' ? [['careerLadders', options.careerLadders]] : []),
    ...(!options.door || options.door === 'flight' ? [['liveCareerLadderBranches', options.liveCareerLadderBranches]] : []),
    ['missions', missions],
    ['careerContracts', careerContracts],
    ['economyContracts', economyContracts],
    ['postEndingReplay', postEndingReplay],
    ['story', story],
    ['scenarioRuntime', scenarioRuntime],
    ['presentationOrchestrator', presentationOrchestrator],
    ['presentationAdapters', presentationAdapters],
    ['ships', ships],
    ...(!options.door || options.door === 'flight' ? [['crafting', options.crafting]] : []),
    ['heat', heat],
    ...(!options.door || options.door === 'flight' ? [['traffic', options.traffic]] : []),
    ['varianceAdjustmentBerth', varianceAdjustmentBerth],
    ['drill', drill],
    ...(!options.door || options.door === 'flight' ? [['claims', options.claims]] : []),
    ['beacons', beacons],
    ...(!options.door || options.door === 'flight' ? [['bandRadio', options.bandRadio]] : []),
    ['plants', options.plants],
    ['v2FlavorRuntime', v2FlavorRuntime],
    ...(!options.door || options.door === 'flight' ? [['longBerth', options.longBerth]] : []),
    ...(!options.door || options.door === 'flight' ? [['crew', options.crew]] : []),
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
    ...(!options.door || options.door === 'flight' ? [['special500', options.special500]] : []),
    ...(!options.door || options.door === 'flight' ? [['special500Spectacle', options.special500Spectacle]] : []),
    ...(!options.door || options.door === 'flight' ? [['special500Question', options.special500Question]] : []),
    ...(!options.door || options.door === 'flight' ? [['special500Invoice', options.special500Invoice]] : []),
    ...(!options.door || options.door === 'flight' ? [['special500PortraitBuoys', options.special500PortraitBuoys]] : []),
    ...(!options.door || options.door === 'flight' ? [['special500Sommelier', options.special500Sommelier]] : []),
    ['special500DockLedger', special500DockLedger],
    ['special500HullLog', special500HullLog],
    ['special500ReadEverything', special500ReadEverything],
    ...(!options.door || options.door === 'flight' ? [['special500CollectiveHours', options.special500CollectiveHours]] : []),
    ['special500Confessional', createSpecial500Confessional()],
    ['special500DeathBell', createSpecial500DeathBell()],
    ['special500ForgeKaraoke', createSpecial500ForgeKaraoke()],
    ...(!options.door || options.door === 'flight' ? [['mail', options.mail]] : []),
    ['worldClock', worldClock],
    ...(!options.door || options.door === 'flight' ? [['worldPressure', options.worldPressure]] : []),
    ['lineProgression', lineProgression],
    ['save', save],
    ['haul', haul],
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
const prepared = new Map();
function prepareBindings(door) {
  if (!prepared.has(door)) prepared.set(door, doorImports[door]().then(Object.fromEntries));
  return prepared.get(door);
}

// Only cache module exports. Factories, listeners and plant owners belong to init.
export async function prepareWorkerModules(door) {
  if (door == null) return;
  const swarm = door === 'swarm';
  await Promise.all([prepareBindings(swarm ? 'swarm' : 'flight'),
    swarm ? import('./swarmPlants.js') : import('./flightPlants.js')]);
}

export async function loadWorkerSystemFactoryTable(hint) {
  const door = hint == null || hint === 'swarm' ? hint : 'flight';
  const [plants, flight, swarm] = await Promise.all([loadPlants(hint),
    door !== 'swarm' && prepareBindings('flight'), door !== 'flight' && prepareBindings('swarm')]);
  return createSystemFactoryTable({ ...flight, ...swarm, plants, door });
}

/** @param {{ plants: object, aiSlot?: object, flightSlot?: object }} options */
export function createSystemFactoryTable(options) {
  const lookup = createLookup(options);
  setScannerSiteProjectionSource({ find: findAsteroidSiteFromState, project: projectAsteroidSiteFromState });
  setDeadDropWitnessSource(lawWitnessesNear);
  return lookup;
}
