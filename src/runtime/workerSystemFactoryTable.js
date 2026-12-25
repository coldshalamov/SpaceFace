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

function createLookup(options) {
  const flight = !options.door || options.door === 'flight';
  const swarm = !options.door || options.door === 'swarm';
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
    swarm && ['swarmArena', options.swarmArena],
    swarm && ['swarmFortify', options.swarmFortify],
    ['swarmSupply', swarmSupply],
    swarm && ['swarmDrops', options.swarmDrops],
    ['swarmChain', swarmChain],
    ['swarmJuice', swarmJuice],
    swarm && ['swarmElites', options.swarmElites],
    swarm && ['swarmCourseTwists', options.swarmCourseTwists],
    ['survivalRun', survivalRun],
    ['voiceArbiter', voiceArbiter],
    ['input', input],
    ['autoTargetAssist', autoTargetAssist],
    ['flybyFocus', flybyFocus],
    ['telekinesis', telekinesis],
    ['cloak', cloak],
    ['scanner', scanner],
    flight && ['spectrum', options.spectrum],
    ['scanReveal', scanReveal],
    flight && ['buildIdentity', options.buildIdentity],
    ['lawSecurity', lawSecurity],
    flight && ['pirateDisguise', options.pirateDisguise],
    flight && ['pirateParley', options.pirateParley],
    ['pirateDisengage', pirateDisengage],
    ['aceMemory', aceMemory],
    ['barkDirector', barkDirector],
    ['aiSlot', options.aiSlot || createTacticalAISystem(tacticalOptions)],
    flight && ['dockingCorridor', options.dockingCorridor],
    ['physics', physics],
    flight && ['latchNine', options.latchNine],
    ['aiPorts', aiPorts],
    ['reactiveMatter', reactiveMatter],
    flight && ['orbitalGallery', options.orbitalGallery],
    flight && ['kineticLeague', options.kineticLeague()],
    ['tumbleStates', tumbleStates],
    ['collisionConsequences', collisionConsequences],
    ['stuntGrammar', stuntGrammar],
    ['aiEncounter', aiEncounter],
    ['actions', actions],
    ['heroManeuvers', heroManeuvers],
    ['flightSlot', options.flightSlot || flightV3],
    flight && ['cruise', options.cruise],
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
    flight && ['stormChase', options.stormChase()],
    ['gyreSnare', gyreSnare],
    ['shieldPylons', shieldPylons],
    ['heldShield', heldShield],
    flight && ['environmentalMachinery', options.environmentalMachinery],
    flight && ['planetRuntime', options.planetRuntime],
    ['combat', combat],
    ['combatOutcome', combatOutcome],
    ['aftermathWrecks', aftermathWrecks],
    ['dyingHull', dyingHull],
    ['capitalBossEncounters', capitalBossEncounters],
    swarm && ['swarmBossTricks', options.swarmBossTricks],
    ['uniqueWrecks', uniqueWrecks],
    ['titles', titlesSystem],
    ['wingMorale', wingMorale],
    ['tetherGameplay', tetherGameplay],
    ['heroBeat', heroBeat],
    flight && ['surrenderRecovery', options.surrenderRecovery],
    flight && ['shipjack', options.shipjack],
    ['custodyConsequences', custodyConsequences],
    flight && ['mercyService', options.mercyService()],
    flight && ['wreckCourt', options.wreckCourt()],
    ['masslineTelemetry', masslineTelemetry],
    ['masslineThreats', masslineThreats],
    ['masslineImpacts', masslineImpacts],
    ['masslineSnares', masslineSnares],
    ['masslineThrow', masslineThrow],
    ['masslineImpactDamage', masslineImpactDamage],
    ['lootShards', lootShards],
    flight && ['understoryGardens', options.understoryGardens],
    flight && ['fulfillmentRoutes', options.fulfillmentRoutes],
    flight && ['pitbornCull', options.pitbornCull],
    flight && ['vaelLiens', options.vaelLiens],
    flight && ['archiveRedaction', options.archiveRedaction],
    flight && ['choirResonance', options.choirResonance],
    flight && ['vergeCourt', options.vergeCourt],
    flight && ['frontierHomesteads', options.frontierHomesteads],
    ['terrainAnchors', terrainAnchors],
    ['jettisonImpulse', jettisonImpulse],
    flight && ['volatileExposure', options.volatileExposure],
    ['mining', mining],
    ['fieldDepletion', fieldDepletion],
    ['cargo', cargo],
    ['fragileCargo', fragileCargo],
    flight && ['moistureLoss', options.moistureLoss],
    ['economy', economy],
    ['automation', automation],
    flight && ['asteroidSites', options.asteroidSites],
    ['industrialDisasters', createIndustrialDisastersSystem()],
    flight && ['asteroidFormations', options.asteroidFormations],
    flight && ['wingmen', options.wingmen],
    flight && ['intervention', options.intervention],
    ['lossLedger', lossLedger],
    ['provenanceLedger', provenanceLedger],
    flight && ['chronicler', options.chronicler(campaignOptions)],
    flight && ['factionPresence', options.factionPresence],
    ['spawnBudget', spawnBudget],
    ['world', world],
    ['heistFacilities', heistFacilities],
    ['regionalEcology', regionalEcology],
    ['tensionDirector', tensionDirector],
    flight && ['derelictExpedition', options.derelictExpedition()],
    ['encounterDirector', encounterDirector],
    flight && ['convoyRaid', options.convoyRaid()],
    flight && ['towjaw', options.towjaw()],
    flight && ['kineticCatalysts', options.kineticCatalysts()],
    flight && ['rockCore', options.rockCore],
    ['scissorwake', scissorwake],
    flight && ['nemesis', options.nemesis],
    flight && ['nemesisEncounter', options.nemesisEncounter],
    ['nemesisSignals', nemesisSignals],
    flight && ['routeFollower', options.routeFollower],
    flight && ['travelLanes', options.travelLanes],
    flight && ['livingPoiBehaviors', options.livingPoiBehaviors],
    flight && ['pirateRumor', options.pirateRumor],
    flight && ['ambushSignatures', options.ambushSignatures],
    flight && ['bountyHunt', options.bountyHunt],
    ['stationSideEventDirector', stationSideEventDirector],
    ['stationContacts', stationContacts],
    ['stationContactLoadBoundary', stationContactLoadBoundary],
    ['stationServices', stationServices],
    flight && ['stationParts', options.stationParts],
    ['difficultyDirector', difficultyDirector],
    ['gateControlDirector', gateControlDirector],
    flight && ['morrow', options.morrow],
    flight && ['vesper', options.vesper],
    flight && ['bracket', options.bracket],
    flight && ['ravel', options.ravel],
    flight && ['solstice', options.solstice],
    flight && ['rubric', options.rubric],
    flight && ['ruckus', options.ruckus],
    ['ruud', ruud],
    flight && ['docket', options.docket],
    ['wexTicket', wexTicket],
    flight && ['salvage', options.salvage],
    flight && ['tallyThree', options.tallyThree],
    flight && ['lastShift', options.lastShift],
    flight && ['redKite', options.redKite],
    flight && ['sableVenn', options.sableVenn],
    flight && ['ilexArk', options.ilexArk],
    ['kilnback', kilnback],
    ['mothlight', mothlight],
    ['palletJack', palletJack],
    ['secondRinse', secondRinse],
    flight && ['lossInvestigation', options.lossInvestigation],
    flight && ['salvageActions', options.salvageActions],
    ['survivorPod', survivorPod],
    flight && ['rookBooth', options.rookBooth],
    flight && ['kesslerScale', options.kesslerScale],
    flight && ['furnaceIntake', options.furnaceIntake],
    flight && ['gateThreeWeir', options.gateThreeWeir],
    flight && ['slateColumn', options.slateColumn],
    flight && ['bouncer', options.bouncer],
    flight && ['receipt', options.receipt],
    flight && ['mop', options.mop],
    flight && ['tallyho', options.tallyho],
    flight && ['tare', options.tare],
    flight && ['lamplighter', options.lamplighter],
    flight && ['shepherd12', options.shepherd12],
    ['quill', quill],
    flight && ['holdfast', options.holdfast],
    flight && ['bellhop', options.bellhop],
    flight && ['practiceYard', options.practiceYard],
    flight && ['pointerBond', options.pointerBond],
    flight && ['strangeCargo', options.strangeCargo],
    ['castNotices', castNotices],
    flight && ['gravedigger', options.gravedigger],
    flight && ['recoveryEncounter', options.recoveryEncounter],
    ['factions', factions],
    flight && ['massSignature', options.massSignature],
    flight && ['faction_concord', options.faction_concord],
    flight && ['faction_meridian', options.faction_meridian],
    flight && ['faction_helix', options.faction_helix],
    flight && ['faction_drift', options.faction_drift],
    ['lineHeads', lineHeads],
    ['sectorSim', sectorSim],
    flight && ['towlineTable', options.towlineTable],
    flight && ['shipbreakingYard', options.shipbreakingYard()],
    ['rigWorkshop', createRigWorkshopSystem()],
    ['salvageTender', createSalvageTenderSystem()],
    flight && ['cinderglassJob', options.cinderglassJob()],
    flight && ['counterweightCircuit', options.counterweightCircuit()],
    flight && ['breakwaterSpur', options.breakwaterSpur()],
    flight && ['borrowedSun', options.borrowedSun],
    ['borrowedVoice', borrowedVoice],
    flight && ['salvageOutfits', Object.create(options.salvageOutfits)],
    flight && ['npcJobsRuntime', options.npcJobsRuntime],
    flight && ['careerOrigins', options.careerOrigins],
    flight && ['careerLadders', options.careerLadders],
    flight && ['liveCareerLadderBranches', options.liveCareerLadderBranches],
    ['missions', missions],
    ['careerContracts', careerContracts],
    ['economyContracts', economyContracts],
    ['postEndingReplay', postEndingReplay],
    ['story', story],
    ['scenarioRuntime', scenarioRuntime],
    ['presentationOrchestrator', presentationOrchestrator],
    ['presentationAdapters', presentationAdapters],
    ['ships', ships],
    flight && ['crafting', options.crafting],
    ['heat', heat],
    flight && ['traffic', options.traffic],
    ['varianceAdjustmentBerth', varianceAdjustmentBerth],
    ['drill', drill],
    flight && ['claims', options.claims],
    ['beacons', beacons],
    flight && ['bandRadio', options.bandRadio],
    ['plants', options.plants],
    ['v2FlavorRuntime', v2FlavorRuntime],
    flight && ['longBerth', options.longBerth],
    flight && ['crew', options.crew],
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
    flight && ['special500', options.special500],
    flight && ['special500Spectacle', options.special500Spectacle],
    flight && ['special500Question', options.special500Question],
    flight && ['special500Invoice', options.special500Invoice],
    flight && ['special500PortraitBuoys', options.special500PortraitBuoys],
    flight && ['special500Sommelier', options.special500Sommelier],
    ['special500DockLedger', special500DockLedger],
    ['special500HullLog', special500HullLog],
    ['special500ReadEverything', special500ReadEverything],
    flight && ['special500CollectiveHours', options.special500CollectiveHours],
    ['special500Confessional', createSpecial500Confessional()],
    ['special500DeathBell', createSpecial500DeathBell()],
    ['special500ForgeKaraoke', createSpecial500ForgeKaraoke()],
    flight && ['mail', options.mail],
    ['worldClock', worldClock],
    flight && ['worldPressure', options.worldPressure],
    ['lineProgression', lineProgression],
    ['save', save],
    ['haul', haul],
  ].filter(Boolean), [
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

// Import failure rejects init before any system takes ownership. The ESM
// loader shares module evaluation with the synchronous fixture graph.
const flightBindings = () => import('./flightSystems.js');
const swarmBindings = () => import('./swarmSystems.js');

// Only cache module exports. Factories, listeners and plant owners belong to init.
export async function prepareWorkerModules(door) {
  if (door == null) return;
  const swarm = door === 'swarm';
  await Promise.all([swarm ? swarmBindings() : flightBindings(),
    swarm ? import('./swarmPlants.js') : import('./flightPlants.js')]);
}

export async function loadWorkerSystemFactoryTable(hint) {
  const door = hint == null || hint === 'swarm' ? hint : 'flight';
  const [plants, flight, swarm] = await Promise.all([loadPlants(hint),
    door !== 'swarm' && flightBindings(), door !== 'flight' && swarmBindings()]);
  return createSystemFactoryTable({ ...flight, ...swarm, plants, door });
}

/** @param {{ plants: object, aiSlot?: object, flightSlot?: object }} options */
export function createSystemFactoryTable(options) {
  const lookup = createLookup(options);
  setScannerSiteProjectionSource({ find: findAsteroidSiteFromState, project: projectAsteroidSiteFromState });
  setDeadDropWitnessSource(lawWitnessesNear);
  return lookup;
}
