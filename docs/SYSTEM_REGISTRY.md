# SpaceFace system registry

Generated from [the simulation schedule](../src/sim/schedule.js). Regenerate with `node scripts/fresh.mjs --write --only=code-index`.
Rows follow initialization order. Step gives the scheduled update position before mode and clock filtering.
A dash means there is no scheduled step. Event counts are literal sites in the linked module.
Use `node scripts/sf.mjs where flight` to see its callers and tests, or look up an [event](EVENT_ROUTING.md).

| System | Bound implementation | Lane | Step | Clock | Emits | Listens |
|---|---|---|---:|---|---:|---:|
| core | [core/coreSystem.js](../src/core/coreSystem.js) | worker | — | — | 3 | 10 |
| runSession | [systems/runSession.js](../src/systems/runSession.js) | worker | — | — | 1 | 22 |
| survivalWave | [systems/survivalWave.js](../src/systems/survivalWave.js) | worker | 191 | table | 0 | 9 |
| survivalRewards | [systems/survivalRewards.js](../src/systems/survivalRewards.js) | worker | — | — | 0 | 0 |
| survivalDraft | [systems/survivalDraft.js](../src/systems/survivalDraft.js) | worker | — | — | 0 | 13 |
| survivalResults | [systems/survivalResults.js](../src/systems/survivalResults.js) | worker | 198 | table | 0 | 30 |
| killReplay | [systems/killReplay.js](../src/systems/killReplay.js) | worker | 196 | table | 0 | 5 |
| chainKills | [combat/chainKills.js](../src/combat/chainKills.js) | worker | — | — | 0 | 1 |
| killcamRecorder | [sim/killcamTape.js](../src/sim/killcamTape.js) | worker | 197 | table | 0 | 6 |
| survivalAnnounce | [systems/survivalAnnounce.js](../src/systems/survivalAnnounce.js) | worker | — | — | 8 | 25 |
| survivalArena | [systems/survivalArena.js](../src/systems/survivalArena.js) | worker | 52 | table | 3 | 13 |
| swarmArena | [systems/swarmArena.js](../src/systems/swarmArena.js) | worker | 190 | table | 3 | 12 |
| swarmFortify | [systems/swarmFortify.js](../src/systems/swarmFortify.js) | worker | 53 | table | 0 | 9 |
| swarmSupply | [systems/swarmSupply.js](../src/systems/swarmSupply.js) | worker | — | — | 0 | 11 |
| swarmDrops | [systems/swarmDrops.js](../src/systems/swarmDrops.js) | worker | 201 | table | 0 | 13 |
| swarmChain | [systems/swarmChain.js](../src/systems/swarmChain.js) | worker | 195 | table | 0 | 5 |
| swarmJuice | [systems/swarmJuice.js](../src/systems/swarmJuice.js) | worker | 199 | table | 0 | 20 |
| swarmElites | [systems/swarmElites.js](../src/systems/swarmElites.js) | worker | 200 | table | 0 | 8 |
| swarmCourseTwists | [systems/swarmCourseTwists.js](../src/systems/swarmCourseTwists.js) | worker | 192 | table | 11 | 25 |
| survivalRun | [systems/survivalRun.js](../src/systems/survivalRun.js) | worker | 193 | table | 1 | 20 |
| voiceArbiter | [ui/voiceArbiter.js](../src/ui/voiceArbiter.js) | worker | 231 | glass | 7 | 8 |
| input | [systems/input.js](../src/systems/input.js) | worker | 1 | table | 1 | 6 |
| autoTargetAssist | [systems/autoTargetAssist.js](../src/systems/autoTargetAssist.js) | worker | 2 | table | 0 | 4 |
| flybyFocus | [systems/flybyFocus.js](../src/systems/flybyFocus.js) | worker | 3 | near | 4 | 7 |
| telekinesis | [systems/telekinesis.js](../src/systems/telekinesis.js) | worker | 4 | table | 15 | 1 |
| cloak | [systems/cloak.js](../src/systems/cloak.js) | worker | 5 | table | 7 | 11 |
| scanner | [systems/scanner.js](../src/systems/scanner.js) | worker | 7 | near | 38 | 17 |
| spectrum | [systems/spectrum/index.js](../src/systems/spectrum/index.js) | worker | 8 | near | 4 | 0 |
| scanReveal | [systems/scanReveal.js](../src/systems/scanReveal.js) | worker | 9 | near | 9 | 3 |
| buildIdentity | [systems/buildIdentity.js](../src/systems/buildIdentity.js) | worker | 10 | calendar / 30 | 1 | 2 |
| lawSecurity | [systems/lawSecurity.js](../src/systems/lawSecurity.js) | worker | 6 | near / 6 | 0 | 34 |
| pirateDisguise | [systems/pirateDisguise.js](../src/systems/pirateDisguise.js) | worker | 11 | near | 0 | 6 |
| pirateParley | [systems/pirateParley.js](../src/systems/pirateParley.js) | worker | 12 | near / 6 | 1 | 2 |
| pirateDisengage | [systems/pirateDisengage.js](../src/systems/pirateDisengage.js) | worker | 13 | near | 0 | 2 |
| aceMemory | [systems/aceMemory.js](../src/systems/aceMemory.js) | worker | 14 | calendar / 30 | 0 | 22 |
| barkDirector | [systems/barkDirector.js](../src/systems/barkDirector.js) | worker | 24 | calendar / 30 | 6 | 61 |
| aiSlot (tacticalAI) | [systems/tacticalAI.js](../src/systems/tacticalAI.js) | worker | 23 | table | 4 | 11 |
| dockingCorridor | [systems/dockingCorridor.js](../src/systems/dockingCorridor.js) | worker | 50 | table | 0 | 4 |
| physics | [core/physics.js](../src/core/physics.js) | worker | 75 | table | 13 | 5 |
| latchNine | [systems/latchNine.js](../src/systems/latchNine.js) | worker | 77 | table | 0 | 7 |
| aiPorts | [systems/aiPorts.js](../src/systems/aiPorts.js) | worker | 36 | table | 2 | 0 |
| reactiveMatter | [systems/reactiveMatter.js](../src/systems/reactiveMatter.js) | worker | 76 | table | 0 | 3 |
| orbitalGallery | [gallery/orbital/system.js](../src/gallery/orbital/system.js) | worker | 29 | table | 0 | 3 |
| kineticLeague | [sports/kineticLeague/system.js](../src/sports/kineticLeague/system.js) | worker | 30 | table | 0 | 0 |
| tumbleStates | [systems/tumbleStates.js](../src/systems/tumbleStates.js) | worker | 37 | table | 11 | 8 |
| collisionConsequences | [systems/collisionConsequences.js](../src/systems/collisionConsequences.js) | worker | 38 | table | 3 | 13 |
| stuntGrammar | [systems/stuntGrammar.js](../src/systems/stuntGrammar.js) | worker | 39 | table | 9 | 0 |
| aiEncounter | [systems/aiEncounter.js](../src/systems/aiEncounter.js) | worker | 25 | table / 6 | 0 | 6 |
| actions | [systems/actions.js](../src/systems/actions.js) | worker | 26 | table | 0 | 0 |
| heroManeuvers | [systems/heroManeuvers.js](../src/systems/heroManeuvers.js) | worker | 31 | table | 4 | 2 |
| flightSlot (flight) | [systems/flightV3.js](../src/systems/flightV3.js) | worker | 32 | table | 11 | 13 |
| cruise | [systems/cruise.js](../src/systems/cruise.js) | worker | 33 | table | 6 | 6 |
| weapons | [systems/weapons.js](../src/systems/weapons.js) | worker | 40 | table | 30 | 13 |
| countermeasures | [systems/countermeasures.js](../src/systems/countermeasures.js) | worker | 41 | table | 5 | 3 |
| impulseCharges | [systems/impulseCharges.js](../src/systems/impulseCharges.js) | worker | 45 | table | 28 | 10 |
| hullBurst | [systems/hullBurst.js](../src/systems/hullBurst.js) | worker | 46 | table | 17 | 0 |
| mines | [systems/mines.js](../src/systems/mines.js) | worker | 47 | table | 18 | 9 |
| bombs | [systems/bombs.js](../src/systems/bombs.js) | worker | 42 | table | 33 | 13 |
| emergentPrimitives | [systems/emergentPrimitives.js](../src/systems/emergentPrimitives.js) | worker | 43 | table | 2 | 1 |
| environmentMaterials | [systems/environmentMaterials.js](../src/systems/environmentMaterials.js) | worker | 44 | table | 2 | 1 |
| massSeed | [systems/massSeed.js](../src/systems/massSeed.js) | worker | 48 | table | 26 | 7 |
| uniqueLootAbilities | [systems/uniqueLootAbilities.js](../src/systems/uniqueLootAbilities.js) | worker | 49 | table | 3 | 5 |
| fields | [systems/fields.js](../src/systems/fields.js) | worker | 54 | table | 38 | 21 |
| stormChase | [features/stormChase/index.js](../src/features/stormChase/index.js) | worker | 55 | table | 0 | 0 |
| gyreSnare | [systems/gyreSnare.js](../src/systems/gyreSnare.js) | worker | 56 | table | 27 | 5 |
| shieldPylons | [systems/shieldPylons.js](../src/systems/shieldPylons.js) | worker | 57 | table | 17 | 6 |
| heldShield | [systems/heldShield.js](../src/systems/heldShield.js) | worker | 58 | table | 0 | 6 |
| environmentalMachinery | [systems/environmentalMachinery.js](../src/systems/environmentalMachinery.js) | worker | 51 | table | 17 | 10 |
| planetRuntime | [systems/planetRuntime.js](../src/systems/planetRuntime.js) | worker | 59 | table | 12 | 3 |
| combat | [systems/combat.js](../src/systems/combat.js) | worker | 78 | table | 20 | 25 |
| combatOutcome | [systems/combatOutcome.js](../src/systems/combatOutcome.js) | worker | 79 | near / 6 | 6 | 22 |
| aftermathWrecks | [systems/aftermathWrecks.js](../src/systems/aftermathWrecks.js) | worker | 80 | calendar / 30 | 27 | 27 |
| dyingHull | [systems/dyingHull.js](../src/systems/dyingHull.js) | worker | 81 | table | 4 | 2 |
| capitalBossEncounters | [systems/capitalBossRuntime.js](../src/systems/capitalBossRuntime.js) | worker | 18 | table | 6 | 6 |
| swarmBossTricks | [systems/swarmBossTricks.js](../src/systems/swarmBossTricks.js) | worker | 194 | table | 0 | 14 |
| uniqueWrecks | [systems/uniqueWrecks.js](../src/systems/uniqueWrecks.js) | worker | — | — | 35 | 27 |
| titles | [systems/titles.js](../src/systems/titles.js) | worker | 82 | near / 15 | 0 | 14 |
| wingMorale | [systems/wingMorale.js](../src/systems/wingMorale.js) | worker | 83 | calendar / 30 | 5 | 3 |
| tetherGameplay | [systems/tetherGameplay.js](../src/systems/tetherGameplay.js) | worker | 84 | table | 47 | 17 |
| heroBeat | [systems/heroBeat.js](../src/systems/heroBeat.js) | worker | — | — | 0 | 6 |
| surrenderRecovery | [systems/surrenderRecovery.js](../src/systems/surrenderRecovery.js) | worker | 86 | table | 0 | 16 |
| shipjack | [systems/shipjack.js](../src/systems/shipjack.js) | worker | 87 | table | 15 | 16 |
| custodyConsequences | [systems/custodyConsequences.js](../src/systems/custodyConsequences.js) | worker | 88 | table | 0 | 5 |
| mercyService | [response/mercyService/live.js](../src/response/mercyService/live.js) | worker | 89 | table | 8 | 7 |
| wreckCourt | [systems/wreckCourt.js](../src/systems/wreckCourt.js) | worker | 90 | table | 8 | 8 |
| masslineTelemetry | [systems/masslineTelemetry.js](../src/systems/masslineTelemetry.js) | worker | 91 | near | 3 | 6 |
| masslineThreats | [systems/masslineThreats.js](../src/systems/masslineThreats.js) | worker | 92 | table | 1 | 0 |
| masslineImpacts | [systems/masslineImpacts.js](../src/systems/masslineImpacts.js) | worker | 93 | table | 3 | 1 |
| masslineSnares | [systems/masslineSnares.js](../src/systems/masslineSnares.js) | worker | 94 | table | 8 | 5 |
| masslineThrow | [systems/masslineThrow.js](../src/systems/masslineThrow.js) | worker | 95 | table | 6 | 1 |
| masslineImpactDamage | [systems/masslineImpactDamage.js](../src/systems/masslineImpactDamage.js) | worker | 96 | calendar / 30 | 0 | 3 |
| lootShards | [systems/lootShards.js](../src/systems/lootShards.js) | worker | 97 | table | 8 | 5 |
| understoryGardens | [systems/faction_understory.js](../src/systems/faction_understory.js) | worker | 165 | near / 6 | 16 | 9 |
| fulfillmentRoutes | [systems/faction_fulfillment.js](../src/systems/faction_fulfillment.js) | worker | 166 | near / 6 | 17 | 0 |
| pitbornCull | [systems/faction_pitborn.js](../src/systems/faction_pitborn.js) | worker | 167 | table | 5 | 4 |
| vaelLiens | [systems/faction_vael.js](../src/systems/faction_vael.js) | worker | 168 | table | 49 | 2 |
| archiveRedaction | [systems/faction_archive.js](../src/systems/faction_archive.js) | worker | 169 | table | 45 | 3 |
| choirResonance | [systems/faction_choir.js](../src/systems/faction_choir.js) | worker | 170 | near / 6 | 46 | 1 |
| vergeCourt | [systems/faction_verge.js](../src/systems/faction_verge.js) | worker | 171 | near / 6 | 18 | 6 |
| frontierHomesteads | [systems/faction_frontier.js](../src/systems/faction_frontier.js) | worker | 172 | near / 6 | 48 | 8 |
| terrainAnchors | [systems/terrainAnchors.js](../src/systems/terrainAnchors.js) | worker | 98 | calendar / 30 | 1 | 6 |
| jettisonImpulse | [systems/jettisonImpulse.js](../src/systems/jettisonImpulse.js) | worker | 99 | calendar / 30 | 1 | 1 |
| volatileExposure | [systems/volatileExposure.js](../src/systems/volatileExposure.js) | worker | 101 | table / 15 | 7 | 4 |
| mining | [systems/mining.js](../src/systems/mining.js) | worker | 102 | table | 57 | 15 |
| fieldDepletion | [systems/fieldDepletion.js](../src/systems/fieldDepletion.js) | worker | 103 | table | 3 | 3 |
| cargo | [systems/cargo.js](../src/systems/cargo.js) | worker | 104 | near | 21 | 20 |
| fragileCargo | [systems/fragileCargo.js](../src/systems/fragileCargo.js) | worker | 105 | table | 2 | 2 |
| moistureLoss | [systems/moistureLoss.js](../src/systems/moistureLoss.js) | worker | 106 | calendar / 30 | 2 | 3 |
| economy | [systems/economy.js](../src/systems/economy.js) | worker | 112 | calendar / 30 | 58 | 40 |
| automation | [systems/automation.js](../src/systems/automation.js) | worker | 107 | calendar / 30 | 65 | 10 |
| asteroidSites | [systems/asteroidSites.js](../src/systems/asteroidSites.js) | worker | 108 | calendar / 30 | 53 | 23 |
| industrialDisasters | [features/industrialDisasters/runtime.js](../src/features/industrialDisasters/runtime.js) | worker | 69 | table | 11 | 9 |
| asteroidFormations | [systems/asteroidFormations.js](../src/systems/asteroidFormations.js) | worker | 109 | calendar / 30 | 1 | 5 |
| wingmen | [systems/wingmen.js](../src/systems/wingmen.js) | worker | 110 | near / 6 | 6 | 10 |
| intervention | [systems/intervention.js](../src/systems/intervention.js) | worker | 113 | calendar / 30 | 4 | 2 |
| lossLedger | [systems/lossLedger.js](../src/systems/lossLedger.js) | worker | — | — | 5 | 9 |
| provenanceLedger | [systems/provenanceLedger.js](../src/systems/provenanceLedger.js) | worker | — | — | 0 | 26 |
| chronicler | [systems/chronicler.js](../src/systems/chronicler.js) | worker | 206 | table | 0 | 8 |
| factionPresence | [systems/factionPresence.js](../src/systems/factionPresence.js) | worker | 15 | calendar / 30 | 25 | 19 |
| spawnBudget | [systems/spawnBudget.js](../src/systems/spawnBudget.js) | worker | — | — | 0 | 3 |
| world | [systems/world.js](../src/systems/world.js) | worker | 114 | table | 79 | 65 |
| heistFacilities | [systems/heistFacilities.js](../src/systems/heistFacilities.js) | worker | 115 | calendar / 30 | 23 | 8 |
| regionalEcology | [systems/regionalEcology.js](../src/systems/regionalEcology.js) | worker | 116 | calendar / 30 | 0 | 6 |
| tensionDirector | [systems/tensionDirector.js](../src/systems/tensionDirector.js) | worker | 117 | calendar / 30 | 0 | 14 |
| derelictExpedition | [features/derelictExpedition/runtime.js](../src/features/derelictExpedition/runtime.js) | worker | 73 | table | 2 | 6 |
| encounterDirector | [systems/encounterDirector.js](../src/systems/encounterDirector.js) | worker | 118 | calendar / 30 | 34 | 48 |
| convoyRaid | [features/convoyRaid/production.js](../src/features/convoyRaid/production.js) | worker | 71 | table | 0 | 0 |
| towjaw | [features/towjaw/index.js](../src/features/towjaw/index.js) | worker | 72 | table | 0 | 0 |
| kineticCatalysts | [features/kineticCatalysts/runtime.js](../src/features/kineticCatalysts/runtime.js) | worker | 74 | table | 0 | 18 |
| rockCore | [systems/rockCore.js](../src/systems/rockCore.js) | worker | 119 | table | 0 | 2 |
| scissorwake | [systems/scissorwake.js](../src/systems/scissorwake.js) | worker | 120 | table | 0 | 3 |
| nemesis | [systems/nemesis.js](../src/systems/nemesis.js) | worker | 16 | table | 0 | 18 |
| nemesisEncounter | [systems/nemesisEncounter.js](../src/systems/nemesisEncounter.js) | worker | 17 | table | 0 | 0 |
| nemesisSignals | [systems/nemesisSignals.js](../src/systems/nemesisSignals.js) | worker | — | — | 1 | 4 |
| routeFollower | [systems/routeFollower.js](../src/systems/routeFollower.js) | worker | 121 | calendar / 30 | 1 | 11 |
| travelLanes | [systems/travelLanes.js](../src/systems/travelLanes.js) | worker | 28 | calendar / 30 | 0 | 3 |
| livingPoiBehaviors | [systems/livingPoiBehaviors.js](../src/systems/livingPoiBehaviors.js) | worker | 122 | calendar / 30 | 0 | 15 |
| pirateRumor | [systems/pirateRumor.js](../src/systems/pirateRumor.js) | worker | 123 | calendar / 30 | 0 | 4 |
| ambushSignatures | [systems/ambushSignatures.js](../src/systems/ambushSignatures.js) | worker | 124 | calendar / 30 | 0 | 2 |
| bountyHunt | [systems/bountyHunt.js](../src/systems/bountyHunt.js) | worker | 125 | calendar / 30 | 0 | 3 |
| stationSideEventDirector | [systems/stationSideEventDirector.js](../src/systems/stationSideEventDirector.js) | worker | 126 | calendar / 30 | 1 | 4 |
| stationContacts | [systems/stationContacts.js](../src/systems/stationContacts.js) | worker | — | — | 12 | 29 |
| stationContactLoadBoundary | [systems/stationContactLoadBoundary.js](../src/systems/stationContactLoadBoundary.js) | worker | — | — | 0 | 2 |
| stationServices | [systems/stationServices.js](../src/systems/stationServices.js) | worker | 127 | near / 6 | 17 | 6 |
| stationParts | [systems/stationParts.js](../src/systems/stationParts.js) | worker | 128 | calendar / 30 | 0 | 5 |
| difficultyDirector | [systems/difficultyDirector.js](../src/systems/difficultyDirector.js) | worker | 129 | calendar / 30 | 2 | 5 |
| gateControlDirector | [systems/gateControlDirector.js](../src/systems/gateControlDirector.js) | worker | 130 | calendar / 30 | 2 | 8 |
| morrow | [systems/morrow.js](../src/systems/morrow.js) | worker | 60 | table | 5 | 0 |
| vesper | [systems/vesper.js](../src/systems/vesper.js) | worker | 61 | table | 8 | 9 |
| bracket | [systems/bracket.js](../src/systems/bracket.js) | worker | 62 | table | 7 | 10 |
| ravel | [systems/ravel.js](../src/systems/ravel.js) | worker | 63 | table | 8 | 0 |
| solstice | [systems/solstice.js](../src/systems/solstice.js) | worker | 64 | table | 5 | 0 |
| rubric | [systems/rubric.js](../src/systems/rubric.js) | worker | 65 | table | 6 | 0 |
| ruckus | [systems/ruckus.js](../src/systems/ruckus.js) | worker | 66 | table | 6 | 9 |
| ruud | [systems/ruud.js](../src/systems/ruud.js) | worker | 67 | table | 7 | 8 |
| docket | [systems/docket.js](../src/systems/docket.js) | worker | 68 | table | 7 | 0 |
| wexTicket | [systems/wexTicket.js](../src/systems/wexTicket.js) | worker | — | — | 2 | 4 |
| salvage | [systems/salvage.js](../src/systems/salvage.js) | worker | 131 | calendar / 30 | 16 | 7 |
| tallyThree | [systems/tallyThree.js](../src/systems/tallyThree.js) | worker | 132 | calendar / 30 | 1 | 10 |
| lastShift | [systems/lastShift.js](../src/systems/lastShift.js) | worker | 133 | calendar / 30 | 5 | 15 |
| lastShiftPrompt | [ui/lastShiftPrompt.js](../src/ui/lastShiftPrompt.js) | presentation | — | — | 8 | 2 |
| redKite | [systems/redKite.js](../src/systems/redKite.js) | worker | 34 | table | 5 | 11 |
| redKitePrompt | [ui/redKitePrompt.js](../src/ui/redKitePrompt.js) | presentation | — | — | 2 | 1 |
| sableVenn | [systems/sableVenn.js](../src/systems/sableVenn.js) | worker | 134 | calendar / 30 | 0 | 7 |
| ilexArk | [systems/ilexArk.js](../src/systems/ilexArk.js) | worker | 35 | table | 6 | 15 |
| ilexArkPrompt | [ui/ilexArkPrompt.js](../src/ui/ilexArkPrompt.js) | presentation | — | — | 0 | 1 |
| kilnback | [systems/kilnback.js](../src/systems/kilnback.js) | worker | 19 | table | 4 | 7 |
| mothlight | [systems/mothlight.js](../src/systems/mothlight.js) | worker | 20 | table | 3 | 7 |
| mothlightPrompt | [ui/mothlightPrompt.js](../src/ui/mothlightPrompt.js) | presentation | — | — | 0 | 1 |
| palletJack | [systems/palletJack.js](../src/systems/palletJack.js) | worker | 21 | table | 5 | 11 |
| palletJackPrompt | [ui/palletJackPrompt.js](../src/ui/palletJackPrompt.js) | presentation | — | — | 2 | 1 |
| secondRinse | [systems/secondRinse.js](../src/systems/secondRinse.js) | worker | 22 | near / 6 | 0 | 8 |
| lossInvestigation | [systems/lossInvestigation.js](../src/systems/lossInvestigation.js) | worker | 135 | calendar / 30 | 3 | 7 |
| salvageActions | [systems/salvageActions.js](../src/systems/salvageActions.js) | worker | 136 | calendar / 30 | 13 | 8 |
| survivorPod | [systems/survivorPod.js](../src/systems/survivorPod.js) | worker | 137 | calendar / 30 | 19 | 16 |
| rookBooth | [systems/rookBooth.js](../src/systems/rookBooth.js) | worker | 138 | calendar / 30 | 11 | 3 |
| kesslerScale | [systems/kesslerScale.js](../src/systems/kesslerScale.js) | worker | 139 | calendar / 30 | 4 | 5 |
| furnaceIntake | [systems/furnaceIntake.js](../src/systems/furnaceIntake.js) | worker | 140 | calendar / 30 | 3 | 9 |
| gateThreeWeir | [systems/gateThreeWeir.js](../src/systems/gateThreeWeir.js) | worker | 141 | calendar / 30 | 25 | 3 |
| slateColumn | [systems/slateColumn.js](../src/systems/slateColumn.js) | worker | 142 | calendar / 30 | 5 | 4 |
| bouncer | [systems/bouncer.js](../src/systems/bouncer.js) | worker | 143 | calendar / 30 | 18 | 5 |
| receipt | [systems/receipt.js](../src/systems/receipt.js) | worker | 144 | calendar / 30 | 3 | 4 |
| mop | [systems/mop.js](../src/systems/mop.js) | worker | 145 | calendar / 30 | 1 | 3 |
| tallyho | [systems/tallyho.js](../src/systems/tallyho.js) | worker | 146 | calendar / 30 | 30 | 5 |
| tare | [systems/tare.js](../src/systems/tare.js) | worker | 147 | calendar / 30 | 1 | 4 |
| lamplighter | [systems/lamplighter.js](../src/systems/lamplighter.js) | worker | 148 | calendar / 30 | 5 | 4 |
| shepherd12 | [systems/shepherd12.js](../src/systems/shepherd12.js) | worker | 149 | calendar / 30 | 1 | 4 |
| quill | [systems/quill.js](../src/systems/quill.js) | worker | 150 | calendar / 30 | 21 | 4 |
| holdfast | [systems/holdfast.js](../src/systems/holdfast.js) | worker | 151 | calendar / 30 | 1 | 4 |
| bellhop | [systems/bellhop.js](../src/systems/bellhop.js) | worker | 152 | calendar / 30 | 3 | 5 |
| practiceYard | [systems/practiceYard.js](../src/systems/practiceYard.js) | worker | 153 | table | 1 | 8 |
| pointerBond | [systems/pointerBond.js](../src/systems/pointerBond.js) | worker | 154 | table | 0 | 1 |
| strangeCargo | [systems/strangeCargo.js](../src/systems/strangeCargo.js) | worker | 155 | table | 0 | 0 |
| castNotices | [systems/castNotices.js](../src/systems/castNotices.js) | worker | 156 | calendar / 30 | 3 | 10 |
| gravedigger | [systems/gravedigger.js](../src/systems/gravedigger.js) | worker | 157 | calendar / 30 | 27 | 5 |
| recoveryEncounter | [systems/recoveryEncounter.js](../src/systems/recoveryEncounter.js) | worker | 158 | calendar / 30 | 0 | 13 |
| factions | [systems/factions.js](../src/systems/factions.js) | worker | 159 | calendar / 30 | 14 | 21 |
| massSignature | [systems/massSignature.js](../src/systems/massSignature.js) | worker | 160 | near / 6 | 12 | 4 |
| faction_concord | [systems/faction_concord.js](../src/systems/faction_concord.js) | worker | 161 | near / 6 | 5 | 0 |
| faction_meridian | [systems/faction_meridian.js](../src/systems/faction_meridian.js) | worker | 162 | table | 8 | 3 |
| faction_helix | [systems/faction_helix.js](../src/systems/faction_helix.js) | worker | 163 | table | 12 | 6 |
| faction_drift | [systems/faction_drift.js](../src/systems/faction_drift.js) | worker | 164 | near / 6 | 3 | 0 |
| lineHeads | [systems/lineHeads.js](../src/systems/lineHeads.js) | worker | 100 | table | 5 | 2 |
| sectorSim | [systems/sectorSim.js](../src/systems/sectorSim.js) | worker | 173 | calendar / 30 | 10 | 17 |
| towlineTable | [systems/towlineTable.js](../src/systems/towlineTable.js) | worker | 174 | near | 6 | 13 |
| towlineTablePrompt | [ui/towlineTablePrompt.js](../src/ui/towlineTablePrompt.js) | presentation | — | — | 0 | 1 |
| shipbreakingYard | [features/shipbreakingYard/integration.js](../src/features/shipbreakingYard/integration.js) | worker | 175 | table | 0 | 0 |
| shipbreakingYardBrowser | [features/shipbreakingYard/browser.js](../src/features/shipbreakingYard/browser.js) | presentation | — | — | 0 | 2 |
| rigWorkshop | [features/rigWorkshop/integration.js](../src/features/rigWorkshop/integration.js) | worker | 176 | table | 0 | 0 |
| salvageTender | [features/salvageTender/runtime.js](../src/features/salvageTender/runtime.js) | worker | 70 | table | 7 | 11 |
| salvageTenderPrompt | [features/salvageTender/prompts.js](../src/features/salvageTender/prompts.js) | presentation | — | — | 1 | 1 |
| cinderglassJob | [features/cinderglassJob/runtime.js](../src/features/cinderglassJob/runtime.js) | worker | 183 | table | 10 | 10 |
| cinderglassJobPrompt | [features/cinderglassJob/presentation.js](../src/features/cinderglassJob/presentation.js) | presentation | — | — | 0 | 6 |
| counterweightCircuit | [features/counterweightCircuit/runtime.js](../src/features/counterweightCircuit/runtime.js) | worker | 177 | table | 7 | 9 |
| counterweightCircuitPrompt | [features/counterweightCircuit/prompts.js](../src/features/counterweightCircuit/prompts.js) | presentation | — | — | 1 | 1 |
| breakwaterSpur | [features/breakwaterSpur/runtime.js](../src/features/breakwaterSpur/runtime.js) | worker | 178 | table | 21 | 15 |
| breakwaterSpurPrompt | [features/breakwaterSpur/presentation.js](../src/features/breakwaterSpur/presentation.js) | presentation | — | — | 3 | 9 |
| borrowedSun | [systems/borrowedSun.js](../src/systems/borrowedSun.js) | worker | 180 | near / 6 | 9 | 13 |
| borrowedSunPrompt | [ui/borrowedSunPrompt.js](../src/ui/borrowedSunPrompt.js) | presentation | — | — | 4 | 2 |
| borrowedVoice | [systems/borrowedVoice.js](../src/systems/borrowedVoice.js) | worker | 179 | near | 3 | 9 |
| borrowedVoicePrompt | [ui/borrowedVoicePrompt.js](../src/ui/borrowedVoicePrompt.js) | presentation | — | — | 1 | 1 |
| salvageOutfits | [features/salvageOutfits/index.js](../src/features/salvageOutfits/index.js) | worker | 181 | near / 6 | 11 | 13 |
| salvageOutfitsPrompt | [features/salvageOutfits/integration.js](../src/features/salvageOutfits/integration.js) | presentation | — | — | 0 | 0 |
| npcJobsRuntime | [systems/npcJobsRuntime.js](../src/systems/npcJobsRuntime.js) | worker | 182 | near / 6 | 27 | 21 |
| careerOrigins | [careers/origins/careerOrigins.js](../src/careers/origins/careerOrigins.js) | worker | 185 | calendar / 30 | 0 | 16 |
| careerLadders | [careers/ladders/careerLadders.js](../src/careers/ladders/careerLadders.js) | worker | 186 | calendar / 30 | 0 | 0 |
| liveCareerLadderBranches | [careers/ladders/liveCareerLadderBranches.js](../src/careers/ladders/liveCareerLadderBranches.js) | worker | 187 | calendar / 30 | 0 | 0 |
| missions | [systems/missions.js](../src/systems/missions.js) | worker | 184 | calendar / 30 | 94 | 123 |
| careerContracts | [systems/careerContracts.js](../src/systems/careerContracts.js) | worker | — | — | 4 | 8 |
| economyContracts | [systems/economyContracts.js](../src/systems/economyContracts.js) | worker | — | — | 4 | 11 |
| postEndingReplay | [systems/postEndingReplay.js](../src/systems/postEndingReplay.js) | worker | — | — | 2 | 8 |
| story | [systems/story.js](../src/systems/story.js) | worker | 188 | calendar / 30 | 52 | 54 |
| scenarioRuntime | [systems/scenarioRuntime.js](../src/systems/scenarioRuntime.js) | worker | 189 | calendar / 30 | 9 | 7 |
| presentationOrchestrator | [systems/presentationOrchestrator.js](../src/systems/presentationOrchestrator.js) | worker | — | — | 3 | 83 |
| presentationAdapters | [systems/presentationAdapters.js](../src/systems/presentationAdapters.js) | worker | — | — | 10 | 7 |
| ships | [systems/ships.js](../src/systems/ships.js) | worker | — | — | 52 | 32 |
| crafting | [systems/crafting.js](../src/systems/crafting.js) | worker | 111 | calendar / 30 | 10 | 0 |
| heat | [systems/heat.js](../src/systems/heat.js) | worker | 202 | table | 8 | 19 |
| traffic | [systems/traffic.js](../src/systems/traffic.js) | worker | 203 | near / 6 | 5 | 60 |
| varianceAdjustmentBerth | [systems/varianceAdjustmentBerth.js](../src/systems/varianceAdjustmentBerth.js) | worker | — | — | 0 | 8 |
| drill | [systems/drill.js](../src/systems/drill.js) | worker | 204 | calendar / 30 | 43 | 0 |
| claims | [systems/claims.js](../src/systems/claims.js) | worker | 205 | calendar / 30 | 51 | 15 |
| beacons | [systems/beacons.js](../src/systems/beacons.js) | worker | 27 | calendar / 30 | 5 | 3 |
| bandRadio | [systems/bandRadio.js](../src/systems/bandRadio.js) | worker | 209 | calendar / 30 | 10 | 12 |
| plants | [systems/plants/plantsRuntime.js](../src/systems/plants/plantsRuntime.js) | worker | 210 | table | 0 | 0 |
| v2FlavorRuntime (v2Flavor) | [systems/v2FlavorRuntime.js](../src/systems/v2FlavorRuntime.js) | worker | — | — | 2 | 6 |
| longBerth | [systems/longBerth.js](../src/systems/longBerth.js) | worker | 207 | calendar / 30 | 5 | 4 |
| crew | [systems/crew.js](../src/systems/crew.js) | worker | 208 | calendar / 30 | 39 | 10 |
| onboarding | [systems/onboarding.js](../src/systems/onboarding.js) | worker | 211 | calendar / 30 | 22 | 84 |
| masslineHud | [ui/masslineHud.js](../src/ui/masslineHud.js) | presentation | 212 | glass | 0 | 10 |
| massSeedHud | [ui/massSeedHud.js](../src/ui/massSeedHud.js) | presentation | 213 | glass | 0 | 0 |
| fieldHud | [ui/fieldHud.js](../src/ui/fieldHud.js) | presentation | 214 | glass | 0 | 0 |
| pylonHud | [ui/pylonHud.js](../src/ui/pylonHud.js) | presentation | 215 | glass | 0 | 0 |
| planetHud | [ui/planetHud.js](../src/ui/planetHud.js) | presentation | 216 | glass | 0 | 0 |
| miningHud | [ui/miningHud.js](../src/ui/miningHud.js) | presentation | 217 | glass | 0 | 13 |
| survivalHud | [ui/survivalHud.js](../src/ui/survivalHud.js) | presentation | 218 | glass | 3 | 16 |
| swarmJuiceHud | [ui/swarmJuiceHud.js](../src/ui/swarmJuiceHud.js) | presentation | 219 | glass | 0 | 24 |
| crucibleFocus | [ui/crucibleFocus.js](../src/ui/crucibleFocus.js) | presentation | 220 | glass | 0 | 0 |
| sectorPostcard | [ui/sectorPostcard.js](../src/ui/sectorPostcard.js) | presentation | — | — | 0 | 3 |
| sectorArrivalPlate | [ui/sectorArrivalPlate.js](../src/ui/sectorArrivalPlate.js) | presentation | — | — | 0 | 1 |
| dockDenyBanner | [ui/dockDenyBanner.js](../src/ui/dockDenyBanner.js) | presentation | — | — | 1 | 2 |
| stationBroadcast | [systems/stationBroadcast.js](../src/systems/stationBroadcast.js) | worker | — | — | 1 | 1 |
| hazardHints | [data/hazardLanguage.js](../src/data/hazardLanguage.js) | worker | — | — | 0 | 6 |
| noFireAdvisory | [data/stationBubbles.js](../src/data/stationBubbles.js) | worker | 221 | calendar / 30 | 0 | 1 |
| bulkHaulTag | [ui/prompts/bulkHaulTag.js](../src/ui/prompts/bulkHaulTag.js) | worker | — | — | 2 | 8 |
| causeLedger | [ui/causeLedger.js](../src/ui/causeLedger.js) | presentation | — | — | 0 | 2 |
| customsPrompt | [ui/customsPrompt.js](../src/ui/customsPrompt.js) | worker | — | — | 0 | 4 |
| impoundPayPrompt | [ui/impoundPayPrompt.js](../src/ui/impoundPayPrompt.js) | presentation | — | — | 6 | 24 |
| warrantOfferPrompt | [ui/warrantOfferPrompt.js](../src/ui/warrantOfferPrompt.js) | presentation | — | — | 1 | 0 |
| moralTrapPrompt | [ui/moralTrapPrompt.js](../src/ui/moralTrapPrompt.js) | presentation | — | — | 1 | 8 |
| wreckChoicePrompt | [ui/wreckChoicePrompt.js](../src/ui/wreckChoicePrompt.js) | presentation | — | — | 2 | 11 |
| stuckTowPrompt | [ui/stuckTowPrompt.js](../src/ui/stuckTowPrompt.js) | presentation | — | — | 1 | 1 |
| deedRecord | [systems/deedRecord.js](../src/systems/deedRecord.js) | worker | — | — | 1 | 25 |
| historyWear | [systems/historyWear.js](../src/systems/historyWear.js) | worker | — | — | 4 | 2 |
| cargoConscience | [ui/cargoConscience.js](../src/ui/cargoConscience.js) | presentation | — | — | 0 | 4 |
| securityReadoutSystem | [ui/securityReadout.js](../src/ui/securityReadout.js) | presentation | — | — | 0 | 2 |
| priceForecastSystem | [ui/priceForecast.js](../src/ui/priceForecast.js) | presentation | — | — | 0 | 2 |
| contractClausesSystem (contractClauses) | [systems/contractClauses.js](../src/systems/contractClauses.js) | worker | — | — | 10 | 11 |
| moralTrapSystem (moralTrap) | [systems/moralTrap.js](../src/systems/moralTrap.js) | worker | 222 | calendar / 30 | 5 | 5 |
| moralMemory | [systems/moralMemory.js](../src/systems/moralMemory.js) | worker | 223 | calendar / 30 | 0 | 7 |
| special500 | [systems/special500Director.js](../src/systems/special500Director.js) | worker | 224 | calendar / 30 | 4 | 0 |
| special500Spectacle | [systems/special500Spectacle.js](../src/systems/special500Spectacle.js) | worker | 225 | calendar / 30 | 4 | 3 |
| special500Question | [systems/special500Question.js](../src/systems/special500Question.js) | worker | 226 | calendar / 30 | 2 | 2 |
| special500Invoice | [systems/special500Invoice.js](../src/systems/special500Invoice.js) | worker | 227 | calendar / 30 | 12 | 2 |
| special500PortraitBuoys | [systems/special500PortraitBuoys.js](../src/systems/special500PortraitBuoys.js) | worker | 228 | calendar / 30 | 4 | 1 |
| special500Sommelier | [systems/special500Sommelier.js](../src/systems/special500Sommelier.js) | worker | 229 | calendar / 30 | 7 | 2 |
| special500DockLedger | [systems/special500DockLedger.js](../src/systems/special500DockLedger.js) | worker | — | — | 7 | 1 |
| special500HullLog | [systems/special500HullLog.js](../src/systems/special500HullLog.js) | worker | — | — | 2 | 2 |
| special500ReadEverything | [systems/special500ReadEverything.js](../src/systems/special500ReadEverything.js) | worker | — | — | 1 | 1 |
| special500CollectiveHours | [systems/special500CollectiveHours.js](../src/systems/special500CollectiveHours.js) | worker | 230 | calendar / 30 | 1 | 1 |
| special500Confessional | [systems/special500Confessional.js](../src/systems/special500Confessional.js) | worker | — | — | 7 | 4 |
| special500DeathBell | [systems/special500DeathBell.js](../src/systems/special500DeathBell.js) | worker | — | — | 3 | 1 |
| special500ForgeKaraoke | [systems/special500ForgeKaraoke.js](../src/systems/special500ForgeKaraoke.js) | worker | — | — | 4 | 1 |
| mail | [systems/mail.js](../src/systems/mail.js) | worker | 232 | calendar / 30 | 2 | 0 |
| worldClock | [systems/worldClock.js](../src/systems/worldClock.js) | worker | 233 | calendar / 30 | 8 | 0 |
| worldPressure | [systems/worldPressure.js](../src/systems/worldPressure.js) | worker | 234 | calendar / 30 | 13 | 2 |
| lineProgression | [systems/lineProgression.js](../src/systems/lineProgression.js) | worker | 235 | near / 15 | 3 | 4 |
| render | [render/renderer.js](../src/render/renderer.js) | presentation | — | — | 1 | 76 |
| vfx | [render/vfx.js](../src/render/vfx.js) | presentation | — | — | 9 | 140 |
| feel | [render/feel.js](../src/render/feel.js) | presentation | — | — | 2 | 28 |
| audio | [audio/audioSystem.js](../src/audio/audioSystem.js) | presentation | — | — | 3 | 182 |
| ui | [ui/uiRoot.js](../src/ui/uiRoot.js) | presentation | — | — | 4 | 43 |
| save | [save/saveSystem.js](../src/save/saveSystem.js) | worker | 236 | calendar / 30 | 50 | 29 |
| haul | [systems/haul.js](../src/systems/haul.js) | worker | 85 | table | 12 | 8 |
