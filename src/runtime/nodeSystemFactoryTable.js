// Synchronous fixtures supply the full bank to the same table the worker uses.
import { createSystemFactoryTable } from './workerSystemFactoryTable.js';

// <generated:system-bindings>
// Generated from src/sim/schedule.js by scripts/generate-system-bindings.mjs.
import { swarmArena } from '../systems/swarmArena.js';
import { swarmFortify } from '../systems/swarmFortify.js';
import { swarmDrops } from '../systems/swarmDrops.js';
import { swarmElites } from '../systems/swarmElites.js';
import { swarmCourseTwists } from '../systems/swarmCourseTwists.js';
import { spectrum } from '../systems/spectrum/index.js';
import { buildIdentity } from '../systems/buildIdentity.js';
import { pirateDisguise } from '../systems/pirateDisguise.js';
import { pirateParley } from '../systems/pirateParley.js';
import { dockingCorridor } from '../systems/dockingCorridor.js';
import { latchNine } from '../systems/latchNine.js';
import { orbitalGallery } from '../gallery/orbital/system.js';
import { createKineticLeague } from '../sports/kineticLeague/system.js';
import { cruise } from '../systems/cruise.js';
import { createStormChaseSystem } from '../features/stormChase/index.js';
import { environmentalMachinery } from '../systems/environmentalMachinery.js';
import { planetRuntime } from '../systems/planetRuntime.js';
import { swarmBossTricks } from '../systems/swarmBossTricks.js';
import { surrenderRecovery } from '../systems/surrenderRecovery.js';
import { shipjack } from '../systems/shipjack.js';
import { createLiveMercyServiceSystem } from '../response/mercyService/live.js';
import { createWreckCourtSystem } from '../systems/wreckCourt.js';
import { understoryGardens } from '../systems/faction_understory.js';
import { fulfillmentRoutes } from '../systems/faction_fulfillment.js';
import { pitbornCull } from '../systems/faction_pitborn.js';
import { vaelLiens } from '../systems/faction_vael.js';
import { archiveRedaction } from '../systems/faction_archive.js';
import { choirResonance } from '../systems/faction_choir.js';
import { vergeCourt } from '../systems/faction_verge.js';
import { frontierHomesteads } from '../systems/faction_frontier.js';
import { volatileExposure } from '../systems/volatileExposure.js';
import { moistureLoss } from '../systems/moistureLoss.js';
import { asteroidSites } from '../systems/asteroidSites.js';
import { asteroidFormations } from '../systems/asteroidFormations.js';
import { wingmen } from '../systems/wingmen.js';
import { intervention } from '../systems/intervention.js';
import { createChronicler } from '../systems/chronicler.js';
import { factionPresence } from '../systems/factionPresence.js';
import { createDerelictExpeditionSystem } from '../features/derelictExpedition/runtime.js';
import { createConvoyRaidProductionSystem } from '../features/convoyRaid/production.js';
import { createTowjawSystem } from '../features/towjaw/index.js';
import { createKineticCatalystsRuntime } from '../features/kineticCatalysts/runtime.js';
import { rockCore } from '../systems/rockCore.js';
import { nemesis } from '../systems/nemesis.js';
import { nemesisEncounter } from '../systems/nemesisEncounter.js';
import { routeFollower } from '../systems/routeFollower.js';
import { travelLanes } from '../systems/travelLanes.js';
import { livingPoiBehaviors } from '../systems/livingPoiBehaviors.js';
import { pirateRumor } from '../systems/pirateRumor.js';
import { ambushSignatures } from '../systems/ambushSignatures.js';
import { bountyHunt } from '../systems/bountyHunt.js';
import { stationParts } from '../systems/stationParts.js';
import { morrow } from '../systems/morrow.js';
import { vesper } from '../systems/vesper.js';
import { bracket } from '../systems/bracket.js';
import { ravel } from '../systems/ravel.js';
import { solstice } from '../systems/solstice.js';
import { rubric } from '../systems/rubric.js';
import { ruckus } from '../systems/ruckus.js';
import { docket } from '../systems/docket.js';
import { salvage } from '../systems/salvage.js';
import { tallyThree } from '../systems/tallyThree.js';
import { lastShift } from '../systems/lastShift.js';
import { redKite } from '../systems/redKite.js';
import { sableVenn } from '../systems/sableVenn.js';
import { ilexArk } from '../systems/ilexArk.js';
import { lossInvestigation } from '../systems/lossInvestigation.js';
import { salvageActions } from '../systems/salvageActions.js';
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
import { holdfast } from '../systems/holdfast.js';
import { bellhop } from '../systems/bellhop.js';
import { practiceYard } from '../systems/practiceYard.js';
import { pointerBond } from '../systems/pointerBond.js';
import { strangeCargo } from '../systems/strangeCargo.js';
import { gravedigger } from '../systems/gravedigger.js';
import { recoveryEncounter } from '../systems/recoveryEncounter.js';
import { massSignature } from '../systems/massSignature.js';
import { factionConcord } from '../systems/faction_concord.js';
import { factionMeridian } from '../systems/faction_meridian.js';
import { factionHelix } from '../systems/faction_helix.js';
import { factionDrift } from '../systems/faction_drift.js';
import { towlineTable } from '../systems/towlineTable.js';
import { createShipbreakingYard } from '../features/shipbreakingYard/integration.js';
import { createCinderglassJobSystem } from '../features/cinderglassJob/runtime.js';
import { createCounterweightCircuitSystem } from '../features/counterweightCircuit/runtime.js';
import { createBreakwaterSpurSystem } from '../features/breakwaterSpur/runtime.js';
import { borrowedSun } from '../systems/borrowedSun.js';
import { salvageOutfits } from '../features/salvageOutfits/index.js';
import { npcJobsRuntime } from '../systems/npcJobsRuntime.js';
import { careerOrigins } from '../careers/origins/careerOrigins.js';
import { careerLadders } from '../careers/ladders/careerLadders.js';
import { liveCareerLadderBranches } from '../careers/ladders/liveCareerLadderBranches.js';
import { crafting } from '../systems/crafting.js';
import { traffic } from '../systems/traffic.js';
import { claims } from '../systems/claims.js';
import { bandRadio } from '../systems/bandRadio.js';
import { plantsRuntime } from '../systems/plants/plantsRuntime.js';
import { longBerth } from '../systems/longBerth.js';
import { crew } from '../systems/crew.js';
import { special500Director } from '../systems/special500Director.js';
import { special500Spectacle } from '../systems/special500Spectacle.js';
import { special500Question } from '../systems/special500Question.js';
import { special500Invoice } from '../systems/special500Invoice.js';
import { special500PortraitBuoys } from '../systems/special500PortraitBuoys.js';
import { special500Sommelier } from '../systems/special500Sommelier.js';
import { special500CollectiveHours } from '../systems/special500CollectiveHours.js';
import { mail } from '../systems/mail.js';
import { worldPressure } from '../systems/worldPressure.js';

export function getNodeSystemFactoryTable(options = {}) {
  return createSystemFactoryTable({ ...options,
    swarmArena: swarmArena,
    swarmFortify: swarmFortify,
    swarmDrops: swarmDrops,
    swarmElites: swarmElites,
    swarmCourseTwists: swarmCourseTwists,
    spectrum: spectrum,
    buildIdentity: buildIdentity,
    pirateDisguise: pirateDisguise,
    pirateParley: pirateParley,
    dockingCorridor: dockingCorridor,
    latchNine: latchNine,
    orbitalGallery: orbitalGallery,
    kineticLeague: createKineticLeague,
    cruise: cruise,
    stormChase: createStormChaseSystem,
    environmentalMachinery: environmentalMachinery,
    planetRuntime: planetRuntime,
    swarmBossTricks: swarmBossTricks,
    surrenderRecovery: surrenderRecovery,
    shipjack: shipjack,
    mercyService: createLiveMercyServiceSystem,
    wreckCourt: createWreckCourtSystem,
    understoryGardens: understoryGardens,
    fulfillmentRoutes: fulfillmentRoutes,
    pitbornCull: pitbornCull,
    vaelLiens: vaelLiens,
    archiveRedaction: archiveRedaction,
    choirResonance: choirResonance,
    vergeCourt: vergeCourt,
    frontierHomesteads: frontierHomesteads,
    volatileExposure: volatileExposure,
    moistureLoss: moistureLoss,
    asteroidSites: asteroidSites,
    asteroidFormations: asteroidFormations,
    wingmen: wingmen,
    intervention: intervention,
    chronicler: createChronicler,
    factionPresence: factionPresence,
    derelictExpedition: createDerelictExpeditionSystem,
    convoyRaid: createConvoyRaidProductionSystem,
    towjaw: createTowjawSystem,
    kineticCatalysts: createKineticCatalystsRuntime,
    rockCore: rockCore,
    nemesis: nemesis,
    nemesisEncounter: nemesisEncounter,
    routeFollower: routeFollower,
    travelLanes: travelLanes,
    livingPoiBehaviors: livingPoiBehaviors,
    pirateRumor: pirateRumor,
    ambushSignatures: ambushSignatures,
    bountyHunt: bountyHunt,
    stationParts: stationParts,
    morrow: morrow,
    vesper: vesper,
    bracket: bracket,
    ravel: ravel,
    solstice: solstice,
    rubric: rubric,
    ruckus: ruckus,
    docket: docket,
    salvage: salvage,
    tallyThree: tallyThree,
    lastShift: lastShift,
    redKite: redKite,
    sableVenn: sableVenn,
    ilexArk: ilexArk,
    lossInvestigation: lossInvestigation,
    salvageActions: salvageActions,
    rookBooth: rookBooth,
    kesslerScale: kesslerScale,
    furnaceIntake: furnaceIntake,
    gateThreeWeir: gateThreeWeir,
    slateColumn: slateColumn,
    bouncer: bouncer,
    receipt: receipt,
    mop: mop,
    tallyho: tallyho,
    tare: tare,
    lamplighter: lamplighter,
    shepherd12: shepherd12,
    holdfast: holdfast,
    bellhop: bellhop,
    practiceYard: practiceYard,
    pointerBond: pointerBond,
    strangeCargo: strangeCargo,
    gravedigger: gravedigger,
    recoveryEncounter: recoveryEncounter,
    massSignature: massSignature,
    faction_concord: factionConcord,
    faction_meridian: factionMeridian,
    faction_helix: factionHelix,
    faction_drift: factionDrift,
    towlineTable: towlineTable,
    shipbreakingYard: createShipbreakingYard,
    cinderglassJob: createCinderglassJobSystem,
    counterweightCircuit: createCounterweightCircuitSystem,
    breakwaterSpur: createBreakwaterSpurSystem,
    borrowedSun: borrowedSun,
    salvageOutfits: salvageOutfits,
    npcJobsRuntime: npcJobsRuntime,
    careerOrigins: careerOrigins,
    careerLadders: careerLadders,
    liveCareerLadderBranches: liveCareerLadderBranches,
    crafting: crafting,
    traffic: traffic,
    claims: claims,
    bandRadio: bandRadio,
    plants: plantsRuntime,
    longBerth: longBerth,
    crew: crew,
    special500: special500Director,
    special500Spectacle: special500Spectacle,
    special500Question: special500Question,
    special500Invoice: special500Invoice,
    special500PortraitBuoys: special500PortraitBuoys,
    special500Sommelier: special500Sommelier,
    special500CollectiveHours: special500CollectiveHours,
    mail: mail,
    worldPressure: worldPressure,
  });
}
// </generated:system-bindings>

export { getNodeSystemFactoryTable as createNodeProductionSystemLookup };
