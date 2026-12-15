# Event Routing Map — auto-generated

> **Do not edit by hand.** Regenerate with `npm run build:indexes`. Scans `src/**/*.js` for
> `bus.emit`/`.on`/`add('event', ...)` sites. Use this to trace any event end-to-end:
> who emits it, who subscribes. Companion to `docs/MODULE_MAP.md` and
> `design/EVENT_TAXONOMY.md` (which covers only the telemetry-sink subset).
> This is a static source index: dynamic names, bus taps, and consumers in scripts or tests
> are not listed. A missing endpoint does not establish that an event is unused.
>
> 2253 events · 8097 routing sites.

## By event (alphabetical)

| Event | Emitters (file:line) | Subscribers (file:line) |
|---|---|---|
| `aceMemory:transition` | — | `systems/claims.js:391`, `systems/encounterDirector.js:411`, `ui/discoveryPlate.js:219` |
| `achievement:unlocked` | — | `audio/audioSystem.js:3579` |
| `adventureArenaSite:arc` | `systems/adventureArenaSites.js:204` | — |
| `adventureArenaSite:entered` | `systems/adventureArenaSites.js:258` | `systems/hazardTotems.js:974` |
| `adventureArenaSite:thermalShock` | `systems/adventureArenaSites.js:166` | — |
| `aftermath:causeExhausted` | `systems/aftermathWrecks.js:2792` | — |
| `aftermath:causeRecorded` | `systems/aftermathWrecks.js:956` | — |
| `aftermath:custodyFreight` | `systems/aftermathWrecks.js:2678` | — |
| `aftermath:custodySurvivor` | `systems/aftermathWrecks.js:2690` | — |
| `aftermath:remedied` | `systems/aftermathWrecks.js:2771` | — |
| `aftermathWreck:completed` | `systems/aftermathWrecks.js:3196`, `systems/aftermathWrecks.js:3208` | `systems/combatOutcome.js:286`, `systems/missions.js:1103` |
| `aftermathWreck:recorded` | `systems/aftermathWrecks.js:1035` | `render/vfx.js:2910`, `systems/missions.js:1102`, `systems/salvage.js:159` |
| `aftermathWreck:retired` | `systems/aftermathWrecks.js:1995`, `systems/aftermathWrecks.js:2561`, `systems/aftermathWrecks.js:2572` | `systems/combatOutcome.js:287`, `systems/missions.js:1104` |
| `aftermathWreck:siteUnavailable` | `systems/aftermathWrecks.js:2233` | — |
| `aftermathWreck:spawned` | `systems/aftermathWrecks.js:2894` | `systems/alienEcology.js:438`, `systems/dyingHull.js:176`, `systems/lawSecurity.js:425`, `systems/salvage.js:160` |
| `ai:counterTether` | `ai/sg03ActionPort.js:386` | `systems/presentationOrchestrator.js:174` |
| `ai:doctrinePhase` | `ai/core/brain.js:2107`, `ai/core/effects.js:82`, `ai/core/effects.js:132`, `ai/core/effects.js:243` | `audio/audioSystem.js:3526`, `audio/bombAudio.js:649`, `render/authoredMotion.js:1299`, `render/vfx.js:3026`, `systems/presentationOrchestrator.js:175`, `systems/scissorwake.js:103`, `systems/tetherGameplay.js:347`, `ui/threatHalo.js:1096` |
| `ai:egressExit` | `ai/egressExit.js:118`, `systems/missionStoryOps.js:1435` | — |
| `ai:encounterCommand` | `systems/aiPorts.js:416` | — |
| `ai:flee` | `ai/core/effects.js:32`, `systems/trafficRoleOps.js:599`, `systems/wingMorale.js:331` | `render/authoredMotion.js:1302`, `render/vfx.js:3027`, `systems/combatOutcome.js:280`, `systems/encounterDirector.js:449`, `systems/presentationOrchestrator.js:176` |
| `ai:formationBroken` | `systems/wingMorale.js:281` | `render/vfx.js:3028` |
| `ai:mayday` | `ai/shovePanic.js:72` | — |
| `ai:senseTransition` | `ai/adventureSenses.js:297` | `audio/audioSystem.js:3141` |
| `ai:stateChange` | — | `render/authoredMotion.js:1319`, `systems/combatOutcome.js:318` |
| `ai:telegraph` | `ai/core/effects.js:110`, `ai/core/effects.js:225`, `ai/counterplay/live.js:148`, `systems/encounterScripts.js:167`, `systems/encounterScripts.js:1232`, `systems/encounterScripts/weirAmbush.js:256`, `systems/masslineSnares.js:348`, `systems/mines.js:217`, `systems/tacticalAI.js:128`, `systems/tacticalAI.js:164`, `systems/tacticalAI.js:1026` | `audio/audioSystem.js:3525`, `audio/bombAudio.js:646`, `render/authoredMotion.js:1298`, `render/vfx.js:2746`, `render/vfx.js:3025`, `systems/presentationOrchestrator.js:173`, `systems/scissorwake.js:96`, `systems/survivalResults.js:644`, `systems/swarmJuice.js:283`, `ui/survivalHud.js:725`, `ui/threatHalo.js:1092` |
| `ai:ventPress` | `ai/ventPress.js:153` | — |
| `aiTrader:requestTrade` | `systems/trafficEscortOps.js:256` | `systems/economy.js:1753` |
| `alienEcology:blackBoxRecovered` | `systems/world.js:984` | `systems/world.js:955` |
| `alienEcology:cystRupture` | `systems/alienEcology.js:1662` | — |
| `alienEcology:lureDropped` | `systems/impulseCharges.js:1593` | `systems/world.js:963` |
| `alienEcology:nurseryBloom` | — | `systems/world.js:953` |
| `alienEcology:nurseryPowered` | — | `systems/world.js:951` |
| `alienEcology:relaySevered` | — | `systems/world.js:952` |
| `alienEcology:relocateSite` | — | `systems/world.js:954` |
| `alienEcology:vented` | `systems/alienEcology.js:3256` | — |
| `ambientComms:register` | `systems/e1EncounterRuntime.js:114`, `systems/economyContracts.js:789` | `systems/story.js:180` |
| `ambientComms:toneChanged` | `systems/e1EncounterRuntime.js:289` | `systems/story.js:181` |
| `ambush:clauseDecided` | `systems/encounterDirector.js:1134` | — |
| `ambush:clauseFired` | `systems/encounterDirector.js:1327` | — |
| `anomaly:bearing` | `systems/scanner.js:1476` | `systems/presentationOrchestrator.js:210` |
| `anomaly:triangulated` | `systems/scanner.js:1494` | `systems/world.js:848` |
| `archive:amnesty` | `systems/faction_archive.js:1339`, `systems/faction_archive.js:1690` | — |
| `archive:annotated` | `systems/faction_archive.js:1658` | — |
| `archive:cited` | `systems/faction_archive.js:770` | — |
| `archive:copyPublished` | `systems/faction_archive.js:1182` | — |
| `archive:copySuppressed` | `systems/faction_archive.js:1303` | — |
| `archive:courierArrived` | `systems/faction_archive.js:1784` | — |
| `archive:courierHail` | `systems/faction_archive.js:1776` | — |
| `archive:courierSpawn` | `systems/faction_archive.js:1851` | — |
| `archive:deskRefused` | `systems/faction_archive.js:1151` | — |
| `archive:errandExpired` | `systems/faction_archive.js:1374`, `systems/faction_archive.js:1394`, `systems/faction_archive.js:1558` | — |
| `archive:errandPosted` | `systems/faction_archive.js:1476`, `systems/faction_archive.js:1499` | — |
| `archive:errandSettled` | `systems/faction_archive.js:1525` | — |
| `archive:expunged` | `systems/faction_archive.js:1664`, `systems/faction_archive.js:1686` | — |
| `archive:fieldCastSpawn` | `systems/faction_archive.js:1955` | — |
| `archive:fileCirculated` | `systems/faction_archive.js:1606`, `systems/faction_archive.js:1632` | — |
| `archive:folioBought` | `systems/faction_archive.js:1235` | — |
| `archive:folioRecovered` | `systems/faction_archive.js:1405` | — |
| `archive:indexFiled` | `systems/faction_archive.js:1124` | — |
| `archive:indexRead` | `systems/faction_archive.js:1075` | — |
| `archive:logCopied` | `systems/faction_archive.js:1038` | — |
| `archive:markForgiven` | `systems/faction_archive.js:1677` | — |
| `archive:marked` | `systems/faction_archive.js:1655` | — |
| `archive:penance` | `systems/faction_archive.js:1329` | — |
| `archive:redacted` | `systems/faction_archive.js:951` | — |
| `archive:redactionLifted` | `systems/faction_archive.js:968` | — |
| `archive:suppressOffered` | `systems/faction_archive.js:1262` | — |
| `archive:tier` | `systems/faction_archive.js:750` | — |
| `asset:deployed` | `systems/automation.js:2851`, `systems/automation.js:2928`, `systems/automation.js:2951`, `systems/automation.js:3092`, `systems/claims.js:604` | `systems/missions.js:1373`, `systems/onboarding.js:956`, `systems/story.js:271` |
| `asteroid:chunked` | `systems/environmentMaterials.js:402`, `systems/mining.js:2773` | `audio/audioSystem.js:3295`, `render/asteroidMotionPresentation.js:539`, `render/authoredMotion.js:1317`, `render/vfx.js:2951`, `systems/presentationOrchestrator.js:223` |
| `asteroid:destroyed` | `systems/automation.js:1227`, `systems/mining.js:1348` | `audio/audioSystem.js:3291`, `render/authoredMotion.js:1316`, `render/vfx.js:2949`, `systems/asteroidFormations.js:131`, `systems/environmentalMachinery.js:333`, `systems/fieldDepletion.js:755`, `ui/prompts/bulkHaulTag.js:148` |
| `audio:cue` | `combat/kernel.js:425`, `features/breakwaterSpur/presentation.js:117`, `features/industrialDisasters/presentation.js:126`, `features/salvageTender/presentation.js:64`, `features/shipbreakingYard/audio.js:28`, `features/towjaw/presentation.js:279`, `matter/collectorKnot.js:155`, `matter/collectorKnot.js:178`, `matter/collectorKnot.js:363`, `matter/collectorKnot.js:410`, `render/feel.js:1254`, `render/scrapClearFlight.js:78`, `render/trailerStaging.js:39`, `render/vfx.js:3062`, `render/vfx.js:5624`, `render/vfx.js:6110`, `render/vfx.js:7927`, `render/vfx.js:10990`, `render/vfx/tetherCableEventMethods.js:368`, `systems/alienEcology.js:929`, `systems/asteroidSites.js:4247`, `systems/barkDirector.js:2284`, `systems/barkDirector.js:2338`, `systems/barkDirector.js:2554`, `systems/beacons.js:79`, `systems/beacons.js:84`, `systems/beacons.js:96`, `systems/bellhop.js:198`, `systems/blindWelderRuntime.js:161`, `systems/bombs.js:1376`, `systems/bracket.js:125`, `systems/cargo.js:1663`, `systems/cargo.js:1686`, `systems/claims.js:446`, `systems/claims.js:536`, `systems/claims.js:581`, `systems/claims.js:1745`, `systems/claims.js:1865`, `systems/claims.js:2618`, `systems/cloak.js:260`, `systems/cloak.js:300`, `systems/combat.js:579`, `systems/countermeasures.js:548`, `systems/countermeasures.js:584`, `systems/crafting.js:357`, `systems/crafting.js:367`, `systems/crafting.js:389`, `systems/discoverySound.js:25`, `systems/docket.js:158`, `systems/eighthBellRuntime.js:122`, `systems/eighthBellRuntime.js:137`, `systems/environmentalMachinery.js:1752`, `systems/fields.js:935`, `systems/fields.js:1515`, `systems/fields.js:1695`, `systems/fields.js:1986`, `systems/flybyFocus.js:539`, `systems/glueMeetMassRuntime.js:109`, `systems/gyreSnare.js:566`, `systems/gyreSnare.js:1477`, `systems/gyreSnare.js:1891`, `systems/gyreSnare.js:1912`, `systems/gyreSnare.js:1987`, `systems/gyreSnare.js:2345`, `systems/gyreSnare.js:2458`, `systems/gyreSnare.js:2540`, `systems/gyreSnare.js:2798`, `systems/gyreSnare.js:2823`, `systems/gyreSnare.js:2838`, `systems/gyreSnare.js:2851`, `systems/gyreSnare.js:2880`, `systems/gyreSnare.js:2911`, `systems/gyreSnare.js:3016`, `systems/gyreSnare.js:3035`, `systems/gyreSnare.js:3051`, `systems/gyreSnare.js:3098`, `systems/gyreSnare.js:3107`, `systems/gyreSnare.js:3129`, `systems/gyreSnare.js:3230`, `systems/gyreSnare.js:3306`, `systems/gyreSnare.js:3316`, `systems/gyreSnare.js:3362`, `systems/gyreSnare.js:3369`, `systems/heroManeuvers.js:453`, `systems/heroManeuvers.js:493`, `systems/heroManeuvers.js:739`, `systems/heroManeuvers.js:749`, `systems/hullBurst.js:238`, `systems/hullBurst.js:401`, `systems/hullBurst.js:432`, `systems/hullBurst.js:546`, `systems/hullBurst.js:618`, `systems/hullFracture.js:858`, `systems/hullFracture.js:1251`, `systems/impulseCharges.js:923`, `systems/impulseCharges.js:1039`, `systems/impulseCharges.js:1316`, `systems/impulseCharges.js:1363`, `systems/impulseCharges.js:1607`, `systems/impulseCharges.js:1815`, `systems/jettisonImpulse.js:73`, `systems/lineHeads.js:298`, `systems/machineWork.js:214`, `systems/machineWork.js:264`, `systems/machineWork.js:323`, `systems/machineWork.js:399`, `systems/machineWork.js:481`, `systems/massSeed.js:311`, `systems/massSeed.js:793`, `systems/massSeed.js:839`, `systems/masslineThrow.js:151`, `systems/masslineThrow.js:180`, `systems/mining.js:1058`, `systems/mining.js:2862`, `systems/momentDetector.js:200`, `systems/morrow.js:202`, `systems/phaseBlink.js:193`, `systems/phaseBlink.js:338`, `systems/plants/afterHoursCoach.js:404`, `systems/plants/anselsDish.js:170`, `systems/plants/badMagnetPlant.js:148`, `systems/plants/borrowedBoost.js:346`, `systems/plants/borrowedLadder.js:150`, `systems/plants/brokenTollPlant.js:307`, `systems/plants/broodShortcutPlant.js:134`, `systems/plants/busDoesntMove.js:391`, `systems/plants/carriedWord.js:371`, `systems/plants/chalkSeat.js:139`, `systems/plants/chasedThiefPlant.js:360`, `systems/plants/coatRack.js:158`, `systems/plants/coffeeHatch.js:155`, `systems/plants/convoyGodmother.js:372`, `systems/plants/coveredWindow.js:171`, `systems/plants/crowdCoinPlant.js:134`, `systems/plants/crowdCoinPlant.js:219`, `systems/plants/crowdCoinPlant.js:232`, `systems/plants/crowdCoinPlant.js:249`, `systems/plants/darkStretchPlant.js:340`, `systems/plants/deadLane.js:254`, `systems/plants/deadStickPlant.js:276`, `systems/plants/dingPlant.js:83`, `systems/plants/doorstop.js:273`, `systems/plants/doorstop.js:290`, `systems/plants/dutchAfterYou.js:104`, `systems/plants/dutchAfterYou.js:204`, `systems/plants/emptyBerthPlant.js:382`, `systems/plants/farBerth.js:282`, `systems/plants/farePool.js:159`, `systems/plants/figureheadPlant.js:229`, `systems/plants/firstLight.js:363`, `systems/plants/freeForgePlant.js:182`, `systems/plants/freeForgePlant.js:236`, `systems/plants/gateGawkerPlant.js:193`, `systems/plants/glassPays.js:143`, `systems/plants/glassPays.js:149`, `systems/plants/glassPays.js:177`, `systems/plants/goodPatch.js:81`, `systems/plants/goodPatch.js:129`, `systems/plants/goodWord.js:184`, `systems/plants/gullDrone.js:141`, `systems/plants/kidMechanic.js:161`, `systems/plants/lanternLoan.js:141`, `systems/plants/litter.js:151`, `systems/plants/loanerGunPlant.js:100`, `systems/plants/looseBolts.js:157`, `systems/plants/magpieReads.js:137`, `systems/plants/mascotPlant.js:255`, `systems/plants/medicMulePlant.js:221`, `systems/plants/medicMulePlant.js:249`, `systems/plants/mercies/pl269KindnessLocker.js:245`, `systems/plants/mercies/pl270StashedMedal.js:187`, `systems/plants/mercies/pl270StashedMedal.js:268`, `systems/plants/mercies/pl271MapInTheLid.js:303`, `systems/plants/mercies/pl271MapInTheLid.js:376`, `systems/plants/mercies/pl272ForwardBeacon.js:232`, `systems/plants/mercies/pl272ForwardBeacon.js:310`, `systems/plants/mercies/pl364KindnessLedger.js:251`, `systems/plants/mercies/pl365LampGarden.js:175`, `systems/plants/mercies/pl365LampGarden.js:275`, `systems/plants/mercies/pl366RegistryHatch.js:210`, `systems/plants/mercies/pl366RegistryHatch.js:259`, `systems/plants/mercies/pl367LingeringLift.js:262`, `systems/plants/mercies/pl368ThankYouSlate.js:202`, `systems/plants/mercies/pl368ThankYouSlate.js:212`, `systems/plants/mercies/pl369LastAllowance.js:200`, `systems/plants/mercies/pl369LastAllowance.js:256`, `systems/plants/mercies/pl369LastAllowance.js:351`, `systems/plants/mercies/pl370HousewarmingPart.js:170`, `systems/plants/mercies/pl370HousewarmingPart.js:194`, `systems/plants/mercies/pl371LaneTithe.js:225`, `systems/plants/mercies/pl372WreckersCourtesy.js:189`, `systems/plants/mercies/pl372WreckersCourtesy.js:213`, `systems/plants/mercies/pl373HearthLamp.js:170`, `systems/plants/mistaken.js:216`, `systems/plants/mooringAlarms.js:162`, `systems/plants/movingHousePlant.js:334`, `systems/plants/nightBell.js:153`, `systems/plants/nightlyGhostPlant.js:103`, `systems/plants/onTheCallPlant.js:110`, `systems/plants/oneShotShortPlant.js:123`, `systems/plants/oneYank.js:267`, `systems/plants/oneYank.js:301`, `systems/plants/oneYank.js:307`, `systems/plants/oneYank.js:371`, `systems/plants/openDoorPlant.js:89`, `systems/plants/openHatch.js:354`, `systems/plants/orphanWreck.js:248`, `systems/plants/otherSide.js:264`, `systems/plants/otherSide.js:294`, `systems/plants/outriderPlant.js:276`, `systems/plants/overtimeMug.js:150`, `systems/plants/ownFaultPlant.js:404`, `systems/plants/paperTrail.js:133`, `systems/plants/perspective.js:188`, `systems/plants/pipsCounts.js:229`, `systems/plants/pl02FenderBender.js:102`, `systems/plants/pl08Applause.js:65`, `systems/plants/pl104Inventory.js:151`, `systems/plants/pl104Inventory.js:174`, `systems/plants/pl105Standoff.js:144`, `systems/plants/pl106PartsSled.js:122`, `systems/plants/pl107EmptySlot.js:123`, `systems/plants/pl11TheFridge.js:142`, `systems/plants/pl124ParkedLight.js:312`, `systems/plants/pl125UnderPaint.js:105`, `systems/plants/pl126KeepingIt.js:184`, `systems/plants/pl128TheSurge.js:123`, `systems/plants/pl129SomebodysCrate.js:116`, `systems/plants/pl12TheSofa.js:83`, `systems/plants/pl130TheStamp.js:125`, `systems/plants/pl146FirstCaller.js:225`, `systems/plants/pl146FirstCaller.js:261`, `systems/plants/pl148TheCount.js:139`, `systems/plants/pl148TheCount.js:233`, `systems/plants/pl149SeedlingLean.js:172`, `systems/plants/pl151NoPapers.js:149`, `systems/plants/pl151NoPapers.js:257`, `systems/plants/pl152TheTally.js:145`, `systems/plants/pl153TheMinute.js:119`, `systems/plants/pl153TheMinute.js:130`, `systems/plants/pl153TheMinute.js:135`, `systems/plants/pl155FairTrade.js:241`, `systems/plants/pl15BoxSeat.js:103`, `systems/plants/pl171RattleInB.js:163`, `systems/plants/pl171RattleInB.js:170`, `systems/plants/pl172ShadeMarket.js:219`, `systems/plants/pl173HesperLight.js:193`, `systems/plants/pl173HesperLight.js:234`, `systems/plants/pl175First.js:213`, `systems/plants/pl178SlingshotHour.js:145`, `systems/plants/pl180ChalkThief.js:109`, `systems/plants/pl181HotCargo.js:115`, `systems/plants/pl182FlagTruce.js:118`, `systems/plants/pl183TheWeather.js:145`, `systems/plants/pl190DroneRange.js:171`, `systems/plants/pl190DroneRange.js:206`, `systems/plants/pl191StormLamps.js:181`, `systems/plants/pl191StormLamps.js:195`, `systems/plants/pl193OneShort.js:195`, `systems/plants/pl196MirrorRock.js:161`, `systems/plants/pl199TheJug.js:122`, `systems/plants/pl200TwoTaps.js:226`, `systems/plants/pl200TwoTaps.js:241`, `systems/plants/pl200TwoTaps.js:272`, `systems/plants/pl201OddQueue.js:187`, `systems/plants/pl201OddQueue.js:225`, `systems/plants/pl202KeptBerth.js:264`, `systems/plants/pl202KeptBerth.js:327`, `systems/plants/pl203TheTour.js:204`, `systems/plants/pl203TheTour.js:236`, `systems/plants/pl203TheTour.js:246`, `systems/plants/pl204TheHook.js:218`, `systems/plants/pl204TheHook.js:297`, `systems/plants/pl205TheLitHull.js:151`, `systems/plants/pl205TheLitHull.js:172`, `systems/plants/pl205TheLitHull.js:197`, `systems/plants/pl214PyrrhaBox.js:234`, `systems/plants/pl215SomebodysStall.js:238`, `systems/plants/pl215SomebodysStall.js:244`, `systems/plants/pl216BlueMinute.js:177`, `systems/plants/pl230VennsWindow.js:262`, `systems/plants/pl231MarshsLine.js:214`, `systems/plants/pl231MarshsLine.js:231`, `systems/plants/pl232TheValidInstruction.js:199`, `systems/plants/pl232TheValidInstruction.js:252`, `systems/plants/pl232TheValidInstruction.js:276`, `systems/plants/pl232TheValidInstruction.js:283`, `systems/plants/pl233TheFreshMark.js:194`, `systems/plants/pl233TheFreshMark.js:214`, `systems/plants/pl234TheMiddleSeat.js:208`, `systems/plants/pl234TheMiddleSeat.js:266`, `systems/plants/pl235CleanWeld.js:201`, `systems/plants/pl236IvesMinute.js:186`, `systems/plants/pl237HonkAtHeat.js:189`, `systems/plants/pl238SeeHim.js:235`, `systems/plants/pl239RowansTap.js:191`, `systems/plants/pl245TheBellsHush.js:181`, `systems/plants/pl245TheBellsHush.js:200`, `systems/plants/pl245TheBellsHush.js:215`, `systems/plants/pl246WallTime.js:284`, `systems/plants/pl246WallTime.js:296`, `systems/plants/pl246WallTime.js:312`, `systems/plants/pl246WallTime.js:322`, `systems/plants/pl247TheScandal.js:250`, `systems/plants/pl247TheScandal.js:265`, `systems/plants/pl252RegularsHour.js:113`, `systems/plants/pl252RegularsHour.js:125`, `systems/plants/pl253WallDent.js:151`, `systems/plants/pl257GutterRun.js:252`, `systems/plants/pl258TowAlong.js:276`, `systems/plants/pl259SpareAndShare.js:216`, `systems/plants/pl259SpareAndShare.js:222`, `systems/plants/pl259SpareAndShare.js:258`, `systems/plants/pl260FiftiethVisit.js:113`, `systems/plants/pl260FiftiethVisit.js:139`, `systems/plants/pl261OpenTank.js:151`, `systems/plants/pl261OpenTank.js:184`, `systems/plants/pl262GatheredPile.js:205`, `systems/plants/pl263LessonAlongside.js:112`, `systems/plants/pl263LessonAlongside.js:147`, `systems/plants/pl264LaneLight.js:199`, `systems/plants/pl266SomebodysSpare.js:123`, `systems/plants/pl266SomebodysSpare.js:170`, `systems/plants/pl267QueuePass.js:214`, `systems/plants/pl267QueuePass.js:228`, `systems/plants/pl268WakeGift.js:195`, `systems/plants/pl333NoQuestionsShelf.js:272`, `systems/plants/pl333NoQuestionsShelf.js:345`, `systems/plants/pl334WindBreakChain.js:276`, `systems/plants/pl334WindBreakChain.js:282`, `systems/plants/pl334WindBreakChain.js:296`, `systems/plants/pl335DawnLine.js:313`, `systems/plants/pl335DawnLine.js:331`, `systems/plants/pl335DawnLine.js:344`, `systems/plants/pl335DawnLine.js:369`, `systems/plants/pl336LampKeeper.js:234`, `systems/plants/pl336LampKeeper.js:250`, `systems/plants/pl337HonorUrn.js:232`, `systems/plants/pl337HonorUrn.js:246`, `systems/plants/pl337HonorUrn.js:260`, `systems/plants/pl338TowPost.js:218`, `systems/plants/pl338TowPost.js:247`, `systems/plants/pl338TowPost.js:256`, `systems/plants/pl339SignalMirror.js:230`, `systems/plants/pl339SignalMirror.js:240`, `systems/plants/pl339SignalMirror.js:258`, `systems/plants/pl340EchoCount.js:226`, `systems/plants/pl340EchoCount.js:249`, `systems/plants/pl340EchoCount.js:257`, `systems/plants/pl341RestringBuoys.js:262`, `systems/plants/pl341RestringBuoys.js:280`, `systems/plants/pl342BleedVent.js:206`, `systems/plants/pl342BleedVent.js:285`, `systems/plants/pl342BleedVent.js:307`, `systems/plants/pl343LiftBell.js:241`, `systems/plants/pl343LiftBell.js:261`, `systems/plants/pl343LiftBell.js:272`, `systems/plants/pl343LiftBell.js:283`, `systems/plants/pl344NeedsList.js:295`, `systems/plants/pl344NeedsList.js:299`, `systems/plants/pl344NeedsList.js:312`, `systems/plants/pl345KettleWindow.js:232`, `systems/plants/pl345KettleWindow.js:252`, `systems/plants/pl345KettleWindow.js:259`, `systems/plants/pl345KettleWindow.js:270`, `systems/plants/pl346FixedRope.js:266`, `systems/plants/pl346FixedRope.js:300`, `systems/plants/pl347SmallHullDrum.js:260`, `systems/plants/pl347SmallHullDrum.js:297`, `systems/plants/pl347SmallHullDrum.js:321`, `systems/plants/pl347SmallHullDrum.js:331`, `systems/plants/pl348SeamKitchen.js:273`, `systems/plants/pl348SeamKitchen.js:281`, `systems/plants/pl348SeamKitchen.js:293`, `systems/plants/pl348SeamKitchen.js:312`, `systems/plants/pl349MercyTug.js:272`, `systems/plants/pl349MercyTug.js:305`, `systems/plants/pl349MercyTug.js:326`, `systems/plants/pl350KeyWall.js:290`, `systems/plants/pl350KeyWall.js:327`, `systems/plants/pl350KeyWall.js:353`, `systems/plants/pl350KeyWall.js:371`, `systems/plants/pl351SamplePad.js:314`, `systems/plants/pl351SamplePad.js:351`, `systems/plants/pl352ChalkedName.js:306`, `systems/plants/pl352ChalkedName.js:325`, `systems/plants/pl353CleanStamp.js:257`, `systems/plants/pl353CleanStamp.js:279`, `systems/plants/pl353CleanStamp.js:294`, `systems/plants/pl354GoodHullRate.js:118`, `systems/plants/pl355TheUnit.js:141`, `systems/plants/pl355TheUnit.js:215`, `systems/plants/pl356ParadeBerth.js:202`, `systems/plants/pl357WarmGrid.js:139`, `systems/plants/pl357WarmGrid.js:155`, `systems/plants/pl358ApprenticesReturn.js:228`, `systems/plants/pl358ApprenticesReturn.js:261`, `systems/plants/pl359EscortsGift.js:226`, `systems/plants/pl359EscortsGift.js:263`, `systems/plants/pl360RainCheck.js:127`, `systems/plants/pl360RainCheck.js:160`, `systems/plants/pl361SecondStart.js:142`, `systems/plants/pl362NameOnPlate.js:215`, `systems/plants/pl362NameOnPlate.js:239`, `systems/plants/pl363FamilyRate.js:235`, `systems/plants/pl63CrowdPleaser.js:72`, `systems/plants/pl66RedBarrels.js:120`, `systems/plants/pl67TheGong.js:120`, `systems/plants/pl69KilnsTip.js:93`, `systems/plants/ratRun.js:237`, `systems/plants/ratRun.js:251`, `systems/plants/redAtHome.js:119`, `systems/plants/redMinute.js:108`, `systems/plants/redMinute.js:269`, `systems/plants/reversedRobberyPlant.js:191`, `systems/plants/rungPlant.js:115`, `systems/plants/ruthsKnock.js:149`, `systems/plants/ruthsKnock.js:177`, `systems/plants/ruthsKnock.js:185`, `systems/plants/sameTimeTomorrowPlant.js:341`, `systems/plants/secondChair.js:153`, `systems/plants/seen.js:93`, `systems/plants/sennaReads.js:174`, `systems/plants/shadowPilotPlant.js:310`, `systems/plants/snaggedPod.js:239`, `systems/plants/someonesCourse.js:310`, `systems/plants/spareBed.js:384`, `systems/plants/sponsorshipPlant.js:173`, `systems/plants/stalledStringPlant.js:362`, `systems/plants/stillEvenPlant.js:329`, `systems/plants/surrenderDoorPlant.js:98`, `systems/plants/surrenderDoorPlant.js:116`, `systems/plants/sweepingLine.js:357`, `systems/plants/tapCheerPlant.js:111`, `systems/plants/tapCheerPlant.js:188`, `systems/plants/theArch.js:138`, `systems/plants/theArch.js:145`, `systems/plants/theBrightOne.js:286`, `systems/plants/theBrightOne.js:293`, `systems/plants/theBrightOne.js:333`, `systems/plants/theOldTrail.js:245`, `systems/plants/theSampler.js:147`, `systems/plants/theShelf.js:145`, `systems/plants/theShelf.js:185`, `systems/plants/theWindowThatDoesnt.js:121`, `systems/plants/theWindowThatDoesnt.js:224`, `systems/plants/threeCount.js:118`, `systems/plants/threeCount.js:124`, `systems/plants/threeCount.js:148`, `systems/plants/tickingCratePlant.js:371`, `systems/plants/tipJar.js:137`, `systems/plants/tipLine.js:339`, `systems/plants/twice.js:117`, `systems/plants/twice.js:248`, `systems/plants/twice.js:268`, `systems/plants/twoRopes.js:102`, `systems/plants/twoRopes.js:232`, `systems/plants/twoRopes.js:242`, `systems/plants/twoRopes.js:248`, `systems/plants/umbrellaCrane.js:392`, `systems/plants/veteranSeatPlant.js:100`, `systems/plants/veteranSeatPlant.js:243`, `systems/plants/veteranTapPlant.js:114`, `systems/plants/veteranTapPlant.js:159`, `systems/plants/waitingLinePlant.js:265`, `systems/plants/walkingLunch.js:161`, `systems/plants/waveBackPlant.js:199`, `systems/plants/weldersSparksPlant.js:306`, `systems/plants/windowWarmer.js:155`, `systems/plants/wrongWay.js:251`, `systems/precursorMachines.js:194`, `systems/precursorMachines.js:580`, `systems/precursorMachines.js:670`, `systems/precursorMachines.js:1053`, `systems/precursorMachines.js:1111`, `systems/presentationAdapters.js:324`, `systems/presentationAdapters.js:713`, `systems/presentationOrchestrator.js:588`, `systems/ravel.js:131`, `systems/rubric.js:308`, `systems/ruckus.js:143`, `systems/runawayKilnRuntime.js:190`, `systems/runawayKilnRuntime.js:208`, `systems/ruud.js:553`, `systems/ruud.js:557`, `systems/salvage.js:1107`, `systems/salvage.js:1207`, `systems/salvage.js:1263`, `systems/shieldPylons.js:353`, `systems/shieldPylons.js:373`, `systems/shieldPylons.js:383`, `systems/shipjack.js:90`, `systems/solstice.js:307`, `systems/special500DeathBell.js:87`, `systems/special500ForgeKaraoke.js:87`, `systems/special500Spectacle.js:151`, `systems/stationServices.js:346`, `systems/stationServices.js:615`, `systems/survivorPod.js:1722`, `systems/tacticalAI.js:1168`, `systems/tailgater.js:295`, `systems/tailgater.js:335`, `systems/telekinesis.js:417`, `systems/telekinesis.js:435`, `systems/theBolus.js:375`, `systems/tumbleStates.js:758`, `systems/tumbleStates.js:873`, `systems/twoShipsOneMistakeRuntime.js:193`, `systems/vesper.js:245`, `systems/volatileExposure.js:495`, `systems/volatileExposure.js:569`, `systems/weapons.js:2937`, `systems/weapons.js:3071`, `systems/worldClock.js:142`, `ui/calloutVoice.js:30`, `ui/calloutVoice.js:58`, `ui/cargoBag.js:319`, `ui/cargoBag.js:702`, `ui/commsRadial.js:535`, `ui/commsRadial.js:584`, `ui/commsRadial.js:598`, `ui/commsRadial.js:825`, `ui/commsRadial.js:868`, `ui/contextWheel.js:292`, `ui/contextWheel.js:294`, `ui/contextWheel.js:320`, `ui/hud.js:4213`, `ui/hud.js:4424`, `ui/hud.js:4819`, `ui/input.js:448`, `ui/input.js:509`, `ui/input.js:646`, `ui/input.js:717`, `ui/input.js:741`, `ui/input.js:779`, `ui/input.js:785`, `ui/input.js:828`, `ui/input.js:946`, `ui/input.js:1033`, `ui/input.js:1040`, `ui/input.js:1048`, `ui/input.js:1312`, `ui/input.js:1508`, `ui/input.js:1679`, `ui/input.js:1684`, `ui/input.js:1702`, `ui/input.js:1707`, `ui/input.js:1847`, `ui/input.js:1853`, `ui/input.js:1882`, `ui/input.js:1896`, `ui/input.js:1905`, `ui/input.js:1910`, `ui/input.js:1919`, `ui/input.js:1955`, `ui/input.js:2003`, `ui/input.js:2017`, `ui/input.js:2023`, `ui/input.js:2026`, `ui/input.js:2040`, `ui/kit/sound.js:14`, `ui/lineClassMoment.js:42`, `ui/market/tradeLogic.js:590`, `ui/screens/base.js:644`, `ui/screens/base.js:891`, `ui/screens/missionLog.js:2611`, `ui/screens/missionLog.js:2615`, `ui/screens/missionLog.js:2619`, `ui/screens/missionLog.js:2623`, `ui/screens/missionLog.js:2639`, `ui/screens/missionLog.js:2647`, `ui/screens/missionLog.js:2654`, `ui/screens/missionLog.js:2661`, `ui/screens/missionLog.js:2669`, `ui/screens/missionLog.js:2676`, `ui/screens/missionLog.js:2683`, `ui/screens/missionLog.js:2692`, `ui/screens/missionLog.js:2699`, `ui/screens/missionLog.js:2715`, `ui/screens/missionLog.js:2746`, `ui/screens/missionLog.js:2760`, `ui/shipLedgerPanel.js:253`, `ui/shipLedgerPanel.js:529`, `ui/shipLedgerPanel.js:536`, `ui/station/screens/bar.js:806`, `ui/station/screens/bar.js:925`, `ui/station/screens/bar.js:935`, `ui/station/screens/bar.js:939`, `ui/station/screens/bar.js:943`, `ui/station/screens/bar.js:965`, `ui/station/screens/bar.js:1002`, `ui/station/screens/bar.js:1076`, `ui/station/screens/bar.js:1143`, `ui/station/screens/bar.js:1152`, `ui/station/screens/contracts.js:1968`, `ui/station/screens/contracts.js:1979`, `ui/station/screens/contracts.js:2043`, `ui/station/screens/contracts.js:2047`, `ui/station/screens/contracts.js:2142`, `ui/station/screens/factions.js:418`, `ui/station/screens/industry.js:622`, `ui/station/screens/industry.js:672`, `ui/station/screens/industry.js:709`, `ui/station/screens/industry.js:718`, `ui/station/screens/industry.js:726`, `ui/station/screens/industry.js:732`, `ui/station/screens/industry.js:742`, `ui/station/screens/market.js:1871`, `ui/station/screens/market.js:2732`, `ui/station/screens/market.js:2809`, `ui/station/screens/market.js:2842`, `ui/station/screens/market.js:2858`, `ui/station/screens/market.js:2921`, `ui/station/screens/market.js:2959`, `ui/station/screens/market.js:3152`, `ui/station/screens/shipworks.js:1314`, `ui/station/screens/shipworks.js:4327`, `ui/station/screens/shipworks.js:4741`, `ui/station/screens/shipworks.js:5450`, `ui/station/screens/shipworks.js:5509`, `ui/station/screens/shipworks.js:5526`, `ui/station/screens/shipworks.js:5539`, `ui/station/screens/shipworks.js:5543`, `ui/station/screens/shipworks.js:5548`, `ui/station/screens/shipworks.js:5578`, `ui/station/screens/shipworks.js:5596`, `ui/station/screens/shipworks.js:5632`, `ui/station/screens/shipworks.js:5654`, `ui/station/screens/shipworks.js:5656`, `ui/station/screens/shipworks.js:5674`, `ui/station/screens/shipworks.js:5721`, `ui/station/screens/shipworks.js:5776`, `ui/station/screens/shipworks.js:5790`, `ui/station/screens/shipworks.js:5797`, `ui/station/screens/shipworks.js:5855`, `ui/station/screens/shipworks.js:5863`, `ui/station/screens/shipworks.js:5905`, `ui/station/screens/shipworks.js:5916`, `ui/station/screens/shipworks.js:5927`, `ui/station/screens/shipworks.js:5937`, `ui/station/screens/shipworks.js:5942`, `ui/station/screens/shipworks.js:5950`, `ui/station/screens/shipworks.js:5959`, `ui/station/screens/shipworks.js:5966`, `ui/station/screens/shipworks.js:6122`, `ui/station/screens/shipworks.js:6132`, `ui/station/screens/shipworks.js:6142`, `ui/station/screens/shipworks.js:6152`, `ui/station/screens/shipworks.js:6214`, `ui/station/screens/shipworks.js:6265`, `ui/station/screens/shipworks.js:6269`, `ui/station/screens/shipworks.js:6297`, `ui/station/screens/shipworks.js:6302`, `ui/station/screens/shipworks.js:6324`, `ui/station/screens/shipworks.js:6328`, `ui/station/stationApp.js:930`, `ui/station/stationApp.js:964`, `ui/station/stationApp.js:1414`, `ui/station/stationApp.js:1473`, `ui/station/stationApp.js:1509`, `ui/station/stationApp.js:2042`, `ui/station/stationLife.js:33`, `ui/survivalHud.js:1540`, `ui/toasts.js:733`, `ui/uiRoot.js:780`, `ui/wingmanRadial.js:230`, `ui/wingmanRadial.js:253`, `ui/wingmanRadial.js:278`, `ui/wingmanRadial.js:315`, `ui/wingmanRadial.js:340`, `world/motionFossil.js:188` | `audio/audioSystem.js:3688` |
| `audio:foundryPress` | — | `audio/audioSystem.js:3622` |
| `audio:outputDeviceChanged` | `audio/audioSystem.js:4117` | — |
| `audio:sfx` | `systems/capitalBossRuntime.js:362`, `systems/plants/pl14DoNotTilt.js:104`, `systems/plants/pl14DoNotTilt.js:142`, `systems/plants/pl19BellsTwin.js:138`, `systems/plants/pl23AnselsQueue.js:81`, `systems/plants/pl35PhoebeQuiet.js:89`, `systems/plants/pl47HotContainer.js:120`, `systems/plants/pl49WeddingConvoy.js:83`, `systems/plants/pl64TheHeckler.js:120`, `systems/plants/pl65LooseContainer.js:155`, `systems/plants/pl68Leftovers.js:139`, `systems/plants/pl96SomethingBig.js:77`, `systems/plants/tumblerVaultHeist.js:105`, `systems/stageKillers.js:119` | — |
| `automation:assetDistressed` | `systems/automation.js:2478` | `ui/automationPayoff.js:107` |
| `automation:assetLost` | `systems/automation.js:3429` | `systems/intervention.js:75`, `systems/lossLedger.js:456`, `systems/missions.js:1375` |
| `automation:assetRepossessed` | `systems/automation.js:2526` | `ui/automationPayoff.js:114` |
| `automation:assetResumed` | `systems/automation.js:3013` | — |
| `automation:droneDistressed` | `systems/automation.js:1709` | — |
| `automation:droneRecovered` | `systems/automation.js:1785` | — |
| `automation:fleetChanged` | `systems/automation.js:3290`, `systems/automation.js:3310`, `systems/automation.js:3323`, `systems/automation.js:3328`, `systems/automation.js:3332`, `systems/automation.js:3340`, `systems/automation.js:3359`, `systems/automation.js:3409`, `systems/ships.js:3131`, `systems/ships.js:3185` | `runtime/laneSimulationService.js:2182` |
| `automation:incomeCredited` | `systems/automation.js:2339`, `systems/automation.js:2371`, `systems/automation.js:2553`, `systems/automation.js:3707` | — |
| `automation:interact` | `systems/automation.js:4356` | — |
| `automation:offlineSummary` | `systems/automation.js:3465`, `systems/automation.js:3489`, `systems/automation.js:3513`, `systems/automation.js:3536`, `systems/automation.js:3756` | `ui/automationPayoff.js:104`, `ui/dockArrival.js:153` |
| `automation:outpostRaided` | `systems/automation.js:2396`, `systems/automation.js:3831` | `systems/lossLedger.js:457` |
| `automation:outpostsChanged` | `systems/automation.js:2340`, `systems/automation.js:2372`, `systems/automation.js:3093`, `systems/automation.js:3109`, `systems/automation.js:3152`, `systems/automation.js:3183`, `systems/automation.js:3199`, `systems/automation.js:3222`, `systems/automation.js:3233`, `systems/automation.js:3257`, `systems/automation.js:3280` | `runtime/laneSimulationService.js:2179` |
| `automation:programAssigned` | `systems/automation.js:2783` | `systems/missions.js:1374`, `ui/screens/automationPanel.js:2043` |
| `automation:programInterrupted` | `systems/alphabet.js:235`, `systems/alphabet.js:600`, `systems/alphabet.js:608` | — |
| `automation:programRejected` | `systems/automation.js:2749`, `systems/automation.js:2756` | `ui/screens/automationPanel.js:2038` |
| `automation:reactionAssigned` | `systems/automation.js:2798` | — |
| `automation:reactionCleared` | `systems/automation.js:2809` | — |
| `automation:traderCycleCompleted` | `systems/automation.js:2034` | `systems/story.js:270`, `ui/screens/automationPanel.js:1208` |
| `band:bearingReceipt` | `systems/bandRadio.js:1304` | `systems/presentationOrchestrator.js:211` |
| `band:bearingRequest` | `systems/bandRadio.js:1277` | — |
| `band:bearingResolved` | `systems/uniqueWrecks.js:923`, `systems/uniqueWrecks.js:966` | `render/authoredMotion.js:1287` |
| `band:bearingUnavailable` | `systems/uniqueWrecks.js:930`, `systems/uniqueWrecks.js:938`, `systems/uniqueWrecks.js:952` | `ui/bandHud.js:147` |
| `band:bed` | `systems/bandRadio.js:1756` | `audio/audioSystem.js:3895` |
| `band:cycle` | `ui/input.js:882` | — |
| `band:ghostArrived` | `systems/bandRadio.js:1513` | — |
| `band:ghostOverheard` | `systems/bandRadio.js:1603` | — |
| `band:ghostSpoof` | `ui/bandHud.js:241` | — |
| `band:ghostSpoofRefused` | `systems/bandRadio.js:1614` | — |
| `band:ghostSpoofSelect` | `ui/bandHud.js:242` | — |
| `band:ghostSpoofed` | `systems/bandRadio.js:1698` | `systems/cloak.js:125` |
| `band:status` | `systems/bandRadio.js:1738` | `ui/bandHud.js:146` |
| `band:swarmBuildAnnounced` | `systems/bandRadio.js:659` | `ui/uiRoot.js:1690` |
| `band:tune` | `ui/bandHud.js:200` | — |
| `bark:triggered` | `systems/nearMissPlant.js:307`, `systems/scramblePlant.js:144` | — |
| `barkDirector:silence` | — | `audio/audioSystem.js:3363` |
| `barkDirector:voice` | `features/salvageOutfits/presentation.js:103`, `systems/bandRadio.js:1229`, `systems/barkDirector.js:1075`, `systems/npcJobsRuntime.js:3995`, `systems/survivorPod.js:1566`, `systems/survivorPod.js:1597`, `systems/traffic.js:4486`, `ui/station/stationArrival.js:241`, `ui/station/stationLife.js:41`, `ui/voiceArbiter.js:888` | `audio/audioSystem.js:3847` |
| `beacon:deploy` | — | `systems/beacons.js:52` |
| `beacon:deployed` | `systems/beacons.js:91` | `render/shipMicroMotion.js:1869`, `systems/onboarding.js:1099` |
| `beam:denied` | `systems/mining.js:477`, `systems/mining.js:561`, `systems/mining.js:677`, `systems/mining.js:693`, `systems/mining.js:705`, `systems/mining.js:736` | `render/authoredMotion.js:1259` |
| `beam:repaired` | `systems/combat.js:563`, `systems/mining.js:806` | — |
| `beam:transferred` | `systems/mining.js:867` | — |
| `body:sled` | — | `data/spectrum/liveBodies.js:40` |
| `bombs:armed` | `systems/bombs.js:1303` | `audio/bombAudio.js:659` |
| `bombs:commanded` | `systems/bombs.js:1258` | `systems/fields.js:560` |
| `bombs:cycle` | `systems/bombs.js:852`, `systems/bombs.js:862`, `systems/bombs.js:1236` | `audio/bombAudio.js:705` |
| `bombs:denied` | `systems/bombs.js:684`, `systems/bombs.js:839`, `systems/bombs.js:879`, `systems/bombs.js:936`, `systems/bombs.js:975`, `systems/bombs.js:1000`, `systems/bombs.js:1162`, `systems/bombs.js:1181` | — |
| `bombs:destroyed` | `systems/bombs.js:1763` | `audio/bombAudio.js:669`, `render/vfx.js:3005` |
| `bombs:detonated` | `systems/bombs.js:1369` | `audio/bombAudio.js:673`, `render/vfx.js:3003`, `systems/fields.js:564` |
| `bombs:dropped` | `systems/bombs.js:1244` | `audio/bombAudio.js:654`, `render/ordnanceMotionPresentation.js:315`, `systems/onboarding.js:973` |
| `bombs:fieldEnded` | `systems/bombs.js:1662` | `audio/bombAudio.js:682`, `render/vfx.js:3004` |
| `bombs:primed` | `systems/bombs.js:1270` | `audio/bombAudio.js:658`, `ui/stuntCallout.js:1066` |
| `bombs:rackChanged` | `systems/bombs.js:1102` | `audio/bombAudio.js:710` |
| `bombs:redirected` | `systems/bombs.js:1729` | — |
| `bombs:released` | `systems/bombs.js:1786` | `audio/bombAudio.js:685` |
| `bombs:stockChanged` | `systems/bombs.js:886`, `systems/bombs.js:1024`, `systems/bombs.js:1241` | — |
| `borrowedSun:charter` | `ui/borrowedSunPrompt.js:35` | — |
| `borrowedSun:collectorsOut` | `systems/borrowedSun.js:1236` | — |
| `borrowedSun:contract` | `systems/borrowedSun.js:1029` | — |
| `borrowedSun:contractAccepted` | `systems/borrowedSun.js:1048` | — |
| `borrowedSun:contractClosed` | `systems/borrowedSun.js:1131`, `systems/borrowedSun.js:1145` | — |
| `borrowedSun:debtEscalated` | `systems/borrowedSun.js:1195`, `systems/borrowedSun.js:1434` | — |
| `borrowedSun:debtPosted` | `systems/borrowedSun.js:1162` | — |
| `borrowedSun:debtSettle` | `ui/borrowedSunPrompt.js:36` | — |
| `borrowedSun:debtSettled` | `systems/borrowedSun.js:941`, `systems/borrowedSun.js:1179`, `systems/borrowedSun.js:1274` | — |
| `borrowedSun:deed` | `systems/borrowedSun.js:645` | — |
| `borrowedSun:freightPosted` | `systems/borrowedSun.js:1068` | — |
| `borrowedSun:leaseBeat` | `systems/borrowedSun.js:902` | — |
| `borrowedSun:leaseBuy` | `ui/borrowedSunPrompt.js:34` | — |
| `borrowedSun:leaseClosed` | `systems/borrowedSun.js:958` | — |
| `borrowedSun:leaseSold` | `systems/borrowedSun.js:871` | — |
| `borrowedSun:levy` | `systems/borrowedSun.js:1266` | — |
| `borrowedSun:lost` | `systems/borrowedSun.js:602` | — |
| `borrowedSun:notice` | `systems/borrowedSun.js:518` | — |
| `borrowedSun:offer` | `systems/borrowedSun.js:589` | `ui/borrowedSunPrompt.js:5` |
| `borrowedSun:phase` | `systems/borrowedSun.js:508` | `ui/borrowedSunPrompt.js:8` |
| `borrowedSun:record` | `systems/borrowedSun.js:664` | — |
| `borrowedSun:regard` | `systems/borrowedSun.js:648` | — |
| `borrowedSun:route` | `ui/borrowedSunPrompt.js:33` | — |
| `borrowedSun:sailDeployed` | `systems/borrowedSun.js:752` | — |
| `borrowedSun:sailLost` | `systems/borrowedSun.js:1411` | — |
| `borrowedSun:shadowFilled` | `systems/borrowedSun.js:1369` | — |
| `borrowedSun:shadowLapsed` | `systems/borrowedSun.js:982`, `systems/borrowedSun.js:1341` | — |
| `borrowedSun:shadowPosted` | `systems/borrowedSun.js:999` | — |
| `borrowedSun:shadowProgress` | `systems/borrowedSun.js:1358` | — |
| `borrowedSun:wash` | `systems/borrowedSun.js:809` | — |
| `borrowedVoice:disposition` | `ui/borrowedVoicePrompt.js:16` | — |
| `borrowedVoice:dispositionAccepted` | `systems/borrowedVoice.js:156` | — |
| `borrowedVoice:fragmentRecovered` | `systems/borrowedVoice.js:118` | — |
| `borrowedVoice:offer` | `systems/borrowedVoice.js:128` | `ui/borrowedVoicePrompt.js:4` |
| `boss:defeated` | `systems/world.js:1249` | `systems/survivalAnnounce.js:500` |
| `boss:plateDetached` | `systems/capitalBossRuntime.js:355` | — |
| `bouncer:banned` | `systems/bouncer.js:725` | — |
| `bouncer:ejected` | `systems/bouncer.js:684` | — |
| `bouncer:muscleHired` | `systems/bouncer.js:776` | — |
| `bouncer:muscleShove` | `systems/bouncer.js:928` | — |
| `bouncer:muscleStandDown` | `systems/bouncer.js:861` | — |
| `bouncer:offense` | `systems/bouncer.js:530` | — |
| `bouncer:vipDischarge` | `systems/bouncer.js:575` | — |
| `bouncer:vipEarned` | `systems/bouncer.js:560` | — |
| `bouncer:wanted` | `systems/bouncer.js:706` | — |
| `bouncer:wantedCleared` | `systems/bouncer.js:799` | — |
| `bouncer:warned` | `systems/bouncer.js:632` | — |
| `bounty:cleared` | `systems/economy.js:4904` | `systems/heat.js:451` |
| `bounty:cooled` | `systems/heat.js:827` | — |
| `bracket:bank` | `systems/bracket.js:182` | — |
| `bracket:matchFinished` | `systems/bracket.js:239` | — |
| `bracket:matchStarted` | `systems/bracket.js:143` | — |
| `bracket:save` | `systems/bracket.js:188` | — |
| `bracket:shotResolved` | `systems/bracket.js:227` | — |
| `bracket:voice` | `systems/bracket.js:123` | — |
| `breakwaterSpur:action` | `features/breakwaterSpur/presentation.js:65` | `features/breakwaterSpur/runtime.js:71` |
| `breakwaterSpur:close` | `features/breakwaterSpur/runtime.js:143` | `features/breakwaterSpur/presentation.js:32` |
| `breakwaterSpur:cue` | `features/breakwaterSpur/freight.js:72`, `features/breakwaterSpur/runtime.js:121` | `features/breakwaterSpur/presentation.js:101` |
| `breakwaterSpur:offer` | `features/breakwaterSpur/runtime.js:136`, `features/breakwaterSpur/runtime.js:251` | `features/breakwaterSpur/presentation.js:30`, `ui/screens/missionLog.js:2885` |
| `breakwaterSpur:receipt` | `features/breakwaterSpur/runtime.js:290`, `features/breakwaterSpur/runtime.js:317`, `features/breakwaterSpur/runtime.js:319`, `features/breakwaterSpur/runtime.js:326`, `features/breakwaterSpur/runtime.js:350`, `features/breakwaterSpur/runtime.js:356`, `features/breakwaterSpur/runtime.js:361`, `features/breakwaterSpur/runtime.js:366`, `features/breakwaterSpur/runtime.js:371`, `features/breakwaterSpur/runtime.js:378`, `features/breakwaterSpur/runtime.js:398`, `features/breakwaterSpur/runtime.js:405`, `features/breakwaterSpur/runtime.js:429` | `features/breakwaterSpur/presentation.js:31`, `ui/screens/missionLog.js:2886` |
| `buildIdentity:revealed` | `systems/buildIdentity.js:327` | `audio/audioSystem.js:3514` |
| `bulletTime:end` | `systems/telekinesis.js:434`, `systems/telekinesis.js:823` | `audio/audioSystem.js:3894` |
| `bulletTime:start` | `systems/telekinesis.js:416` | `audio/audioSystem.js:3893`, `ui/swarmTeaching.js:745` |
| `calendar:festival` | `systems/worldClock.js:122` | — |
| `calendar:marketDay` | `systems/worldClock.js:170` | — |
| `calendar:rushHour` | `systems/worldClock.js:198` | — |
| `calendar:stormSeason` | `systems/worldClock.js:107` | — |
| `callout:firstBeat` | `ui/stuntCallout.js:917` | — |
| `camera:zoom` | `ui/input.js:1131`, `ui/input.js:1136`, `ui/input.js:1404` | — |
| `capitalBoss:actChanged` | — | `audio/audioSystem.js:3277`, `ui/toasts.js:1114` |
| `capitalBoss:actRetried` | `systems/capitalBossEncounters.js:1166` | — |
| `capitalBoss:countered` | — | `ui/toasts.js:1123` |
| `capitalBoss:detach` | `systems/missions.js:1426` | — |
| `capitalBoss:disarmed` | — | `ui/toasts.js:1125` |
| `capitalBoss:ended` | — | `audio/audioSystem.js:3278`, `ui/toasts.js:1140` |
| `capitalBoss:hit` | — | `ui/toasts.js:1132` |
| `capitalBoss:keelbreakerStun` | `systems/capitalBossEncounters.js:211` | — |
| `capitalBoss:mawDeath` | `systems/capitalBossRuntime.js:286` | — |
| `capitalBoss:mawFood` | `systems/capitalBossEncounters.js:850` | — |
| `capitalBoss:mawHullBite` | `systems/capitalBossEncounters.js:296` | — |
| `capitalBoss:mawSlugs` | `systems/capitalBossEncounters.js:469` | — |
| `capitalBoss:mawSwallowed` | `systems/capitalBossEncounters.js:368` | `render/feel.js:1035` |
| `capitalBoss:plateTorn` | `systems/capitalBossEncounters.js:1104` | — |
| `capitalBoss:recovery` | — | `ui/toasts.js:1124` |
| `capitalBoss:start` | `systems/missionObjectiveOps.js:2677` | `systems/swarmJuice.js:243` |
| `capitalBoss:started` | — | `ui/toasts.js:1107` |
| `capitalBoss:telegraph` | `systems/capitalBossEncounters.js:608` | `render/authoredMotion.js:1318`, `ui/toasts.js:1092` |
| `capitalBoss:telegraphEnd` | `systems/capitalBossEncounters.js:198`, `systems/capitalBossEncounters.js:1159`, `systems/capitalBossEncounters.js:1202`, `systems/capitalBossEncounters.js:1230` | — |
| `captain:remembered` | `systems/captainMemory.js:92` | — |
| `cargo:breakwaterFreightAccepted` | `systems/cargo.js:1895` | — |
| `cargo:caughtByNet` | `systems/lootShards.js:969` | `systems/world.js:850` |
| `cargo:changed` | `features/salvageTender/physical.js:406`, `systems/cargo.js:503`, `systems/mining.js:3129` | `audio/audioSystem.js:3387`, `systems/moistureLoss.js:89`, `systems/onboarding.js:874`, `systems/ships.js:2070`, `ui/cargoConscience.js:142` |
| `cargo:cinderglassReceived` | `features/cinderglassJob/ownerSeams.js:46` | — |
| `cargo:delivered` | `systems/asteroidSites.js:5468`, `systems/missions.js:4868`, `systems/missions.js:4919`, `systems/missions.js:5053`, `systems/missions.js:5103` | `systems/economy.js:1765`, `world/adventureXp.js:101` |
| `cargo:fragileLost` | `systems/fragileCargo.js:325` | `systems/survivalResults.js:636` |
| `cargo:freightLocationChanged` | `systems/cargo.js:1031`, `systems/cargo.js:1137` | `systems/missions.js:968` |
| `cargo:full` | `systems/cargo.js:646`, `systems/cargo.js:1102`, `systems/mining.js:2005`, `systems/mining.js:3094` | `audio/audioSystem.js:3388`, `systems/onboarding.js:877`, `systems/presentationOrchestrator.js:231`, `ui/alerts.js:823` |
| `cargo:hotDockSpill` | `systems/cargo.js:1608` | — |
| `cargo:jettisonSealed` | `systems/cargo.js:1929` | — |
| `cargo:jettisonStack` | `ui/cargoBag.js:559`, `ui/cargoBag.js:744` | — |
| `cargo:jettisoned` | `systems/cargo.js:2047` | `audio/audioSystem.js:3468`, `render/authoredMotion.js:1327`, `render/shipMicroMotion.js:1867`, `systems/cloak.js:81`, `systems/jettisonImpulse.js:52`, `systems/lawSecurity.js:449`, `systems/onboarding.js:1049`, `systems/onboarding.js:1107` |
| `cargo:massSettled` | `systems/cargo.js:1304` | `systems/presentationOrchestrator.js:230`, `systems/ships.js:2071` |
| `cargo:mergeStacks` | `ui/cargoBag.js:528` | — |
| `cargo:moveStack` | `ui/cargoBag.js:529` | — |
| `cargo:parkedHoldSwapped` | `systems/cargo.js:1482` | `systems/shipControlTransfer.js:143` |
| `cargo:parkedTransfer` | `systems/cargo.js:1547` | — |
| `cargo:persistentAdded` | `systems/e1EncounterRuntime.js:84` | — |
| `cargo:podIntake` | `systems/economy.js:3880` | `systems/economy.js:1775` |
| `cargo:radiationCooked` | `systems/fragileCargo.js:151` | — |
| `cargo:sealedFreightJettisoned` | `systems/cargo.js:2058` | `systems/missions.js:967` |
| `cargo:sortBag` | `ui/cargoBag.js:314` | — |
| `cargo:splitStack` | `ui/cargoBag.js:573` | — |
| `cargo:tallyThreeDelivered` | `systems/economy.js:4323` | — |
| `cargo:vesselFreightReleased` | `systems/cargo.js:1742` | — |
| `cargo:volatileCorrosive` | `systems/lootShards.js:1139` | — |
| `cargo:volatileCryo` | `systems/lootShards.js:1175` | — |
| `cargo:volatileExposed` | `systems/volatileExposure.js:385` | — |
| `cargo:volatileRupture` | `systems/volatileExposure.js:549` | — |
| `cargo:volatileSlam` | `systems/lootShards.js:1059`, `systems/lootShards.js:1115` | `systems/volatileExposure.js:219` |
| `cargo:volatileVent` | `systems/volatileExposure.js:473` | — |
| `ceresNinthMouth:action` | `ui/ceresNinthMouthPrompt.js:58` | `systems/ceresNinthMouth.js:362` |
| `ceresNinthMouth:rescueCommitted` | `systems/ceresNinthMouth.js:470` | — |
| `ceresWinching:action` | `ui/ceresWinchingPrompt.js:26` | `systems/ceresAnchorWinching.js:202` |
| `ceresWorkfleet:interrupted` | `systems/ceresWorkfleet.js:317` | — |
| `chain:detonated` | `systems/impulseCharges.js:1295` | `systems/fields.js:549` |
| `chain:primeEnded` | `systems/impulseCharges.js:1239` | — |
| `chain:primed` | `systems/impulseCharges.js:1216` | — |
| `chain:slam` | `systems/impulseCharges.js:1132`, `systems/impulseCharges.js:1152` | `systems/fields.js:548` |
| `chain:tetherShare` | `systems/tetherGameplay.js:1181`, `systems/tetherGameplay.js:2715` | — |
| `charge:aftDropped` | `systems/impulseCharges.js:1603` | `systems/onboarding.js:1069` |
| `charge:armed` | `systems/impulseCharges.js:1382` | — |
| `charge:combo` | `systems/impulseCharges.js:1714`, `systems/impulseCharges.js:1795` | `systems/tetherGameplay.js:352` |
| `charge:detonated` | `systems/impulseCharges.js:914`, `systems/impulseCharges.js:1030`, `systems/impulseCharges.js:1307`, `systems/impulseCharges.js:1354`, `systems/impulseCharges.js:1803` | `audio/audioSystem.js:3546`, `render/vfx.js:2984`, `systems/fields.js:550`, `systems/fields.js:561`, `systems/fields.js:565`, `systems/flightV3.js:281`, `systems/gamepad.js:1199` |
| `charge:stuck` | `systems/impulseCharges.js:1505` | `render/ordnanceMotionPresentation.js:317`, `render/shipMicroMotion.js:1866` |
| `charge:thrown` | `systems/impulseCharges.js:1590`, `systems/impulseCharges.js:1674` | `render/ordnanceMotionPresentation.js:316` |
| `choir:bellHeadRing` | `systems/faction_choir.js:754` | — |
| `choir:bellPulse` | `systems/faction_choir.js:573` | — |
| `choir:blessing` | `systems/faction_choir.js:819` | — |
| `choir:blessingEnded` | `systems/faction_choir.js:830` | — |
| `choir:circuitComplete` | `systems/faction_choir.js:996` | — |
| `choir:crystalShattered` | `systems/faction_choir.js:603` | — |
| `choir:devotionalYield` | `systems/faction_choir.js:1155` | — |
| `choir:escortComplete` | `systems/faction_choir.js:1437` | — |
| `choir:escortRequest` | `systems/faction_choir.js:1319` | — |
| `choir:heresyLapsed` | `systems/faction_choir.js:1525`, `systems/faction_choir.js:1533` | — |
| `choir:heresyMarked` | `systems/faction_choir.js:1502` | — |
| `choir:heresyResolved` | `systems/faction_choir.js:1647` | — |
| `choir:offering` | `systems/faction_choir.js:1122` | — |
| `choir:pilgrimArrived` | `systems/faction_choir.js:1441` | — |
| `choir:pilgrimLeg` | `systems/faction_choir.js:958` | — |
| `choir:pilgrimLost` | `systems/faction_choir.js:1461` | — |
| `choir:pilgrimSpawn` | `systems/faction_choir.js:1372` | — |
| `choir:pilgrimVisit` | `systems/faction_choir.js:915` | — |
| `choir:relicAlarm` | `systems/faction_choir.js:696` | — |
| `choir:relicCracked` | `systems/faction_choir.js:664` | — |
| `choir:relicPing` | `systems/faction_choir.js:682` | — |
| `choir:sacrilege` | `systems/faction_choir.js:877` | — |
| `choir:sanctuary` | `systems/faction_choir.js:863`, `systems/faction_choir.js:893` | — |
| `choir:siteRaised` | `systems/faction_choir.js:1702`, `systems/faction_choir.js:1723` | — |
| `choir:titheAssessed` | `systems/faction_choir.js:1047` | — |
| `choir:tithePaid` | `systems/faction_choir.js:1066` | — |
| `choir:tribute` | `systems/faction_choir.js:716` | — |
| `chronicler:radio` | — | `chronicler/voiceBridge.js:22` |
| `chronicler:recall` | — | `chronicler/voiceBridge.js:23` |
| `cinderglassJob:action` | `features/cinderglassJob/integration.js:39` | — |
| `cinderglassJob:close` | `features/cinderglassJob/runtime.js:483` | — |
| `cinderglassJob:fact` | `features/cinderglassJob/runtime.js:336`, `features/cinderglassJob/runtime.js:470` | — |
| `cinderglassJob:offer` | `features/cinderglassJob/runtime.js:149` | — |
| `cinderglassJob:refused` | `features/cinderglassJob/runtime.js:428` | `ui/screens/missionLog.js:2888` |
| `cinderglassJob:servicePrompt` | `features/cinderglassJob/runtime.js:320`, `features/cinderglassJob/runtime.js:483` | — |
| `cinderglassJob:view` | `features/cinderglassJob/runtime.js:481` | `features/cinderglassJob/integration.js:89`, `ui/screens/missionLog.js:2887` |
| `claim:claimed` | `systems/claims.js:445` | `systems/onboarding.js:962`, `systems/story.js:280`, `systems/traffic.js:2117` |
| `claim:convoyAbandoned` | `systems/claims.js:1553` | `systems/traffic.js:2120` |
| `claim:convoyDocked` | `systems/trafficConvoyOps.js:211` | `systems/claims.js:399` |
| `claim:convoyManifested` | `systems/trafficConvoyOps.js:111` | `systems/claims.js:398` |
| `claim:defenseDelegate` | — | `systems/claims.js:390` |
| `claim:defenseDelegateRefused` | `systems/claims.js:1938` | — |
| `claim:defenseEncounterRequested` | `systems/claims.js:1820` | — |
| `claim:defenseGo` | — | `systems/claims.js:389` |
| `claim:defenseIgnore` | — | `systems/claims.js:385` |
| `claim:defenseResolved` | `systems/claims.js:2024` | `ui/encounterChoicePrompt.js:204` |
| `claim:defenseStarted` | `systems/claims.js:1830` | `ui/encounterChoicePrompt.js:203` |
| `claim:defenseWarning` | `systems/claims.js:1727`, `systems/claims.js:1845` | `systems/encounterDirector.js:421`, `ui/encounterChoicePrompt.js:200` |
| `claim:depotPatrolCompleted` | `systems/claims.js:3209` | `systems/factions.js:625` |
| `claim:depotPatrolRotation` | `systems/claims.js:3165` | — |
| `claim:depotPatrolSpent` | `systems/claims.js:1925` | — |
| `claim:depotSupport` | `systems/claims.js:3076`, `systems/claims.js:3102` | — |
| `claim:freightDelivered` | `systems/trafficConvoyOps.js:423` | — |
| `claim:infrastructureActive` | `systems/claims.js:1132`, `systems/claims.js:2868` | `systems/traffic.js:2115` |
| `claim:infrastructureConstructed` | `systems/claims.js:517`, `systems/claims.js:2805` | — |
| `claim:infrastructureStatus` | `systems/claims.js:1143` | `systems/traffic.js:2116` |
| `claim:moduleBuilt` | `systems/claims.js:535` | — |
| `claim:raidRepelled` | `systems/claims.js:1676` | — |
| `claim:raidWarning` | `systems/claims.js:1668` | `audio/audioSystem.js:3502` |
| `claim:receipt` | `systems/claims.js:2253` | — |
| `claim:sensorPostRumor` | `systems/claims.js:1192` | `systems/world.js:912` |
| `claim:specialized` | `systems/claims.js:576` | — |
| `claim:trophyHeadGranted` | `systems/claims.js:3343` | — |
| `claims:migrated` | `systems/claims.js:2431` | — |
| `cloak:ambush` | `systems/cloak.js:230` | — |
| `cloak:burned` | `systems/cloak.js:367` | `audio/audioSystem.js:3313` |
| `cloak:dropped` | `systems/cloak.js:299` | `audio/audioSystem.js:3308`, `render/authoredMotion.js:1322`, `render/shipMicroMotion.js:1863` |
| `cloak:engaged` | `systems/cloak.js:259` | `render/authoredMotion.js:1321`, `render/shipMicroMotion.js:1862`, `systems/fields.js:535`, `systems/gamepad.js:1204`, `systems/onboarding.js:1066` |
| `cloak:faded` | `systems/aiPorts.js:1294` | `audio/audioSystem.js:3307` |
| `cloak:vanished` | `systems/cloak.js:245` | — |
| `coldburnRey:playerDelivered` | `systems/missions.js:5674` | — |
| `coldburnRey:raceSettled` | `systems/coldburnRey.js:95` | — |
| `collector:absorbed` | `matter/collectorKnot.js:174` | — |
| `collector:freed` | `matter/collectorKnot.js:114` | — |
| `collector:lost` | `matter/collectorKnot.js:123` | — |
| `collector:released` | `matter/collectorKnot.js:405` | — |
| `collector:snagged` | `matter/collectorKnot.js:154` | — |
| `collision:tearOff` | `systems/hullFracture.js:1242` | `render/vfx.js:2847` |
| `combat:actionCancelled` | `combat/actions.js:406` | — |
| `combat:actionCompleted` | `combat/actions.js:392` | — |
| `combat:actionPhase` | `combat/actions.js:250` | — |
| `combat:actionRejected` | `combat/actions.js:428` | `ui/toasts.js:1151` |
| `combat:actionStarted` | `combat/actions.js:217` | `systems/presentationOrchestrator.js:182`, `systems/scenarioRuntime.js:25` |
| `combat:aftermathChoices` | `systems/combatOutcome.js:510`, `systems/combatOutcome.js:592`, `systems/combatOutcome.js:638` | `ui/aftermathChoicePrompt.js:114` |
| `combat:aftermathChoose` | `ui/aftermathChoicePrompt.js:102` | `systems/combatOutcome.js:312` |
| `combat:aftermathChosen` | `systems/combatOutcome.js:273` | `ui/aftermathChoicePrompt.js:115` |
| `combat:bankShot` | — | `render/vfx.js:2821` |
| `combat:baseDestroyed` | `systems/combat.js:1042` | `systems/economy.js:1844`, `systems/gamepad.js:1314` |
| `combat:beamStop` | `systems/swarmFortifyEffects.js:309`, `systems/weapons.js:1888`, `systems/weapons.js:1977` | `audio/audioSystem.js:3142`, `render/asteroidMotionPresentation.js:538`, `render/vfx.js:2812` |
| `combat:bounceContinued` | `combat/attackHit.js:38` | `render/vfx.js:2822`, `systems/presentationOrchestrator.js:274` |
| `combat:chainKill` | — | `systems/killReplay.js:394` |
| `combat:collisionConsequence` | `systems/collisionConsequences.js:890` | `render/vfx.js:2840`, `runtime/laneSimulationService.js:3105`, `systems/economy.js:1846`, `systems/fields.js:552`, `systems/gamepad.js:1166`, `systems/lawSecurity.js:420`, `systems/ships.js:2203`, `systems/survivalAnnounce.js:484`, `systems/survivalRecords.js:1358`, `systems/swarmLegendaries.js:119`, `ui/swarmTeaching.js:761` |
| `combat:collisionDebris` | `systems/collisionConsequences.js:911` | `render/vfx.js:2841` |
| `combat:crushed` | — | `audio/audioSystem.js:3626`, `render/vfx.js:3014`, `systems/swarmJuice.js:236` |
| `combat:damage` | `combat/damage.js:794` | `audio/audioSystem.js:3169`, `data/encounters/367-the-salvage-tail.js:147`, `data/encounters/8305-countersign.js:156`, `render/asteroidMotionPresentation.js:531`, `render/authoredMotion.js:1275`, `render/camera.js:719`, `render/feel.js:1055`, `render/shipMicroMotion.js:1847`, `render/vfx.js:2823`, `render/vfx.js:2825`, `runtime/laneSimulationService.js:1279`, `systems/achievements.js:1438`, `systems/aiEncounter.js:134`, `systems/asteroidSites.js:1099`, `systems/cloak.js:77`, `systems/collisionConsequences.js:218`, `systems/combatOutcome.js:317`, `systems/cruise.js:58`, `systems/difficultyDirector.js:153`, `systems/encounterDirector.js:390`, `systems/environmentalMachinery.js:331`, `systems/factionPresence.js:513`, `systems/gamepad.js:1322`, `systems/heat.js:378`, `systems/killReplay.js:382`, `systems/lawSecurity.js:419`, `systems/missions.js:1236`, `systems/missions.js:1359`, `systems/npcJobsRuntime.js:1280`, `systems/npcJobsRuntime.js:1281`, `systems/onboarding.js:797`, `systems/onboarding.js:809`, `systems/onboarding.js:821`, `systems/presentationOrchestrator.js:172`, `systems/routeFollower.js:435`, `systems/salvageActions.js:133`, `systems/scenarioRuntime.js:38`, `systems/ships.js:2192`, `systems/special500HullLog.js:44`, `systems/stationBroadcast.js:259`, `systems/survivalResults.js:633`, `systems/survivalRun.js:158`, `systems/survivalWave.js:323`, `systems/swarmArena.js:1020`, `systems/swarmElites.js:178`, `systems/swarmElites.js:179`, `systems/swarmElites.js:180`, `systems/swarmJuice.js:237`, `systems/titles.js:599`, `systems/traffic.js:2033`, `systems/volatileExposure.js:217`, `systems/world.js:842`, `systems/world.js:843`, `ui/alerts.js:803` |
| `combat:emp` | `combat/damage.js:800` | — |
| `combat:fire` | `data/encounters/8305-countersign.js:399`, `systems/combat.js:1699`, `systems/impulseCharges.js:956`, `systems/swarmFortifyEffects.js:306`, `systems/swarmFortifyEffects.js:410`, `systems/weapons.js:1762`, `systems/weapons.js:1957`, `systems/weapons.js:2233`, `systems/weapons.js:2809` | `audio/audioSystem.js:3140`, `data/stationBubbles.js:182`, `render/farPlaneLife.js:97`, `render/shipMicroMotion.js:1845`, `render/vfx.js:2811`, `runtime/laneSimulationService.js:3103`, `systems/asteroidSites.js:916`, `systems/cloak.js:83`, `systems/cruise.js:66`, `systems/gamepad.js:1333`, `systems/lawSecurity.js:421`, `systems/missions.js:1239`, `systems/onboarding.js:726`, `systems/presentationOrchestrator.js:181`, `systems/story.js:285`, `systems/survivalResults.js:608`, `systems/traffic.js:2034`, `systems/world.js:961` |
| `combat:hit` | `systems/salvageActions.js:608`, `systems/salvageActions.js:699` | `render/farPlaneLife.js:96`, `systems/routeFollower.js:433`, `systems/story.js:286` |
| `combat:hitAsset` | `systems/wingmen.js:238` | `systems/automation.js:607` |
| `combat:hitstunImpulse` | — | `systems/rubberneckers.js:100`, `systems/scramblePlant.js:119` |
| `combat:hullImpact` | `systems/plants/pl68Leftovers.js:127` | — |
| `combat:hullRepair` | `combat/kernel.js:562` | — |
| `combat:kill` | `systems/world.js:8151` | `systems/factionPresence.js:521` |
| `combat:lockChanged` | — | `systems/onboarding.js:834`, `systems/world.js:841`, `ui/alerts.js:818` |
| `combat:lockSourceChanged` | — | `ui/alerts.js:819` |
| `combat:outcome` | `systems/combatOutcome.js:487` | `ui/aftermathChoicePrompt.js:114` |
| `combat:outcomeConsequence` | `systems/combatOutcome.js:488` | — |
| `combat:ploughKill` | `combat/ploughFlight.js:151` | — |
| `combat:repairSubsystem` | `systems/npcJobsRuntime.js:6605`, `systems/npcJobsRuntime.js:6971` | `combat/kernel.js:232` |
| `combat:requestAction` | — | `combat/kernel.js:220` |
| `combat:routeDamage` | `systems/bombs.js:1723`, `systems/capitalBossEncounters.js:143`, `systems/drill.js:2097`, `systems/foldAberrant.js:173`, `systems/hullBurst.js:554`, `systems/impulseCharges.js:2068`, `systems/mines.js:654`, `systems/missionObjectiveOps.js:3084`, `systems/theBolus.js:365`, `systems/tumbleStates.js:814` | `combat/kernel.js:231`, `systems/routeFollower.js:434` |
| `combat:shattered` | `systems/hullFracture.js:1052` | `render/feel.js:1026`, `render/vfx.js:2842` |
| `combat:shipjackPulse` | `combat/kernel.js:637` | — |
| `combat:shipjackShutdown` | `combat/kernel.js:652` | — |
| `combat:shockwavePass` | — | `render/asteroidMotionPresentation.js:533`, `render/vfx.js:3021` |
| `combat:shove` | `systems/onboarding.js:3658` | `audio/audioSystem.js:3519`, `systems/onboarding.js:725` |
| `combat:statusApplied` | `combat/statuses.js:571` | `audio/bombAudio.js:694`, `render/feel.js:1076`, `render/vfx.js:2848`, `systems/runSession.js:290`, `systems/survivalResults.js:613`, `ui/stuntCallout.js:1026` |
| `combat:statusExpired` | `combat/statuses.js:442`, `systems/bombs.js:1700` | `audio/bombAudio.js:697`, `render/feel.js:1080`, `systems/tumbleStates.js:152`, `ui/stuntCallout.js:1047` |
| `combat:subsystemDisabled` | — | `systems/combatOutcome.js:281`, `systems/encounterDirector.js:381`, `systems/factionPresence.js:511`, `systems/npcJobsRuntime.js:1285`, `systems/presentationOrchestrator.js:253`, `systems/surrenderRecovery.js:93`, `systems/tumbleStates.js:156`, `systems/wingMorale.js:202`, `ui/alerts.js:790` |
| `combat:subsystemEnabled` | `combat/latchRepair.js:112` | `render/shipMicroMotion.js:1865`, `systems/factionPresence.js:512`, `systems/npcJobsRuntime.js:1286`, `systems/presentationOrchestrator.js:262`, `systems/surrenderRecovery.js:94`, `ui/alerts.js:795` |
| `combat:surrendered` | — | `systems/combatOutcome.js:282`, `systems/surrenderRecovery.js:92` |
| `combat:thrownWreck` | `systems/deedRecord.js:524` | — |
| `combat:tumbleRake` | `systems/tumbleStates.js:802` | — |
| `combat:tumbled` | `systems/tumbleStates.js:756` | `render/shipMicroMotion.js:1848`, `render/vfx.js:3022`, `systems/fields.js:551`, `systems/missions.js:1255`, `systems/tetherGameplay.js:346` |
| `combat:warded` | `combat/damage.js:735` | `audio/audioSystem.js:3349` |
| `combat:weakPointHit` | `combat/damage.js:664`, `systems/combat.js:930` | `render/vfx.js:2827` |
| `comms:log` | `data/boundaryField.js:42`, `data/curlField.js:41`, `data/encounters/344-opening-hauler-raid.js:56`, `data/encounters/344-opening-hauler-raid.js:601`, `data/encounters/344-opening-hauler-raid.js:629`, `data/encounters/350-the-long-tail.js:229`, `data/encounters/350-the-long-tail.js:264`, `data/encounters/350-the-long-tail.js:282`, `data/encounters/351-the-chord.js:141`, `data/encounters/351-the-chord.js:165`, `data/encounters/352-the-slot.js:155`, `data/encounters/352-the-slot.js:175`, `data/encounters/353-the-wake.js:132`, `data/encounters/353-the-wake.js:172`, `data/encounters/353-the-wake.js:206`, `data/encounters/354-the-sweep.js:138`, `data/encounters/354-the-sweep.js:198`, `data/encounters/354-the-sweep.js:215`, `data/encounters/355-the-winnow-throw.js:144`, `data/encounters/355-the-winnow-throw.js:161`, `data/encounters/355-the-winnow-throw.js:168`, `data/encounters/355-the-winnow-throw.js:186`, `data/encounters/356-the-surge-line.js:188`, `data/encounters/356-the-surge-line.js:204`, `data/encounters/356-the-surge-line.js:213`, `data/encounters/356-the-surge-line.js:230`, `data/encounters/357-the-handoff.js:73`, `data/encounters/357-the-handoff.js:246`, `data/encounters/357-the-handoff.js:261`, `data/encounters/357-the-handoff.js:296`, `data/encounters/357-the-handoff.js:312`, `data/encounters/357-the-handoff.js:355`, `data/encounters/358-the-press-camp.js:117`, `data/encounters/358-the-press-camp.js:153`, `data/encounters/358-the-press-camp.js:344`, `data/encounters/358-the-press-camp.js:358`, `data/encounters/358-the-press-camp.js:372`, `data/encounters/358-the-press-camp.js:382`, `data/encounters/362-the-salvage-watch.js:446`, `data/encounters/367-the-salvage-tail.js:339`, `data/encounters/700-the-weighing.js:142`, `data/encounters/700-the-weighing.js:227`, `data/encounters/701-spine-break.js:143`, `data/encounters/701-spine-break.js:159`, `data/encounters/701-spine-break.js:196`, `data/encounters/701-spine-break.js:212`, `data/encounters/702-the-swap.js:55`, `data/encounters/702-the-swap.js:180`, `data/encounters/702-the-swap.js:201`, `data/encounters/703-too-perfect-pack.js:117`, `data/encounters/703-too-perfect-pack.js:162`, `data/encounters/704-claim-jump.js:128`, `data/encounters/704-claim-jump.js:145`, `data/encounters/705-the-nest.js:256`, `data/encounters/705-the-nest.js:423`, `data/encounters/705-the-nest.js:462`, `data/encounters/705-the-nest.js:467`, `data/encounters/705-the-nest.js:651`, `data/laneField.js:53`, `data/laneField.js:65`, `data/velocityPlane.js:46`, `features/derelictExpedition/runtime.js:591`, `features/industrialDisasters/presentation.js:119`, `features/salvageOutfits/index.js:72`, `systems/aftermathWrecks.js:3254`, `systems/alienEcology.js:926`, `systems/alienEcology.js:955`, `systems/alienEcology.js:978`, `systems/alienEcology.js:1057`, `systems/alienEcology.js:1088`, `systems/alienEcology.js:1098`, `systems/alienEcology.js:1119`, `systems/alienEcology.js:1126`, `systems/alienEcology.js:1145`, `systems/alienEcology.js:1539`, `systems/alienEcology.js:1731`, `systems/alienEcology.js:1881`, `systems/alienEcology.js:1914`, `systems/alienEcology.js:1956`, `systems/alienEcology.js:1991`, `systems/alienEcology.js:1996`, `systems/alienEcology.js:2065`, `systems/alienEcology.js:2150`, `systems/alienEcology.js:2162`, `systems/alienEcology.js:2219`, `systems/alienEcology.js:2453`, `systems/alienEcology.js:3092`, `systems/alienEcology.js:3189`, `systems/alienEcology.js:3559`, `systems/alienEcology.js:3587`, `systems/alienEcology.js:3878`, `systems/alienEcology.js:3906`, `systems/alienEcology.js:3917`, `systems/alienEcology.js:3976`, `systems/alienEcology.js:4018`, `systems/alienEcology.js:4225`, `systems/alphabet.js:247`, `systems/asteroidSites.js:1966`, `systems/automation.js:4341`, `systems/borrowedSun.js:656`, `systems/contractClauses.js:771`, `systems/docket.js:210`, `systems/docket.js:220`, `systems/economy.js:3840`, `systems/encounterDirector.js:3522`, `systems/encounterScripts.js:837`, `systems/encounterScripts.js:3732`, `systems/encounterScripts.js:3991`, `systems/faction_archive.js:669`, `systems/faction_archive.js:955`, `systems/faction_archive.js:970`, `systems/faction_archive.js:1041`, `systems/faction_archive.js:1076`, `systems/faction_choir.js:641`, `systems/faction_choir.js:665`, `systems/faction_choir.js:685`, `systems/faction_choir.js:699`, `systems/faction_choir.js:878`, `systems/faction_choir.js:879`, `systems/faction_choir.js:917`, `systems/faction_choir.js:959`, `systems/faction_choir.js:997`, `systems/faction_choir.js:1049`, `systems/faction_choir.js:1055`, `systems/faction_choir.js:1057`, `systems/faction_choir.js:1126`, `systems/faction_choir.js:1129`, `systems/faction_choir.js:1133`, `systems/faction_choir.js:1138`, `systems/faction_choir.js:1320`, `systems/faction_choir.js:1444`, `systems/faction_choir.js:1462`, `systems/faction_choir.js:1503`, `systems/faction_choir.js:1526`, `systems/faction_choir.js:1534`, `systems/faction_choir.js:1645`, `systems/faction_concord.js:215`, `systems/faction_frontier.js:891`, `systems/faction_frontier.js:1195`, `systems/faction_frontier.js:1316`, `systems/faction_frontier.js:1321`, `systems/faction_frontier.js:1326`, `systems/faction_frontier.js:1376`, `systems/faction_frontier.js:1438`, `systems/faction_frontier.js:1495`, `systems/faction_frontier.js:1698`, `systems/faction_frontier.js:2619`, `systems/faction_fulfillment.js:263`, `systems/faction_fulfillment.js:272`, `systems/faction_fulfillment.js:325`, `systems/faction_fulfillment.js:329`, `systems/faction_fulfillment.js:343`, `systems/faction_fulfillment.js:356`, `systems/faction_fulfillment.js:395`, `systems/faction_fulfillment.js:429`, `systems/faction_helix.js:597`, `systems/faction_helix.js:802`, `systems/faction_helix.js:880`, `systems/faction_meridian.js:453`, `systems/faction_meridian.js:770`, `systems/faction_pitborn.js:668`, `systems/faction_pitborn.js:779`, `systems/faction_pitborn.js:863`, `systems/faction_pitborn.js:889`, `systems/faction_pitborn.js:895`, `systems/faction_pitborn.js:898`, `systems/faction_pitborn.js:948`, `systems/faction_understory.js:991`, `systems/faction_understory.js:1017`, `systems/faction_understory.js:1070`, `systems/faction_understory.js:1203`, `systems/faction_understory.js:1251`, `systems/faction_understory.js:1411`, `systems/faction_understory.js:2132`, `systems/faction_vael.js:539`, `systems/faction_vael.js:552`, `systems/faction_vael.js:707`, `systems/faction_vael.js:759`, `systems/faction_vael.js:937`, `systems/faction_vael.js:938`, `systems/faction_vael.js:968`, `systems/faction_verge.js:593`, `systems/faction_verge.js:1709`, `systems/faction_verge.js:1768`, `systems/faction_verge.js:1805`, `systems/faction_verge.js:1856`, `systems/faction_verge.js:1866`, `systems/faction_verge.js:1892`, `systems/faction_verge.js:1916`, `systems/factions.js:854`, `systems/foldAberrant.js:44`, `systems/impoundGrudge.js:1100`, `systems/lamplighter.js:635`, `systems/lineHeads.js:357`, `systems/machineWork.js:14`, `systems/massSignature.js:509`, `systems/massSignature.js:526`, `systems/massSignature.js:625`, `systems/missionObjectiveOps.js:1733`, `systems/morrow.js:254`, `systems/nestVisit.js:182`, `systems/nestVisit.js:202`, `systems/patrolBait.js:92`, `systems/plants/pl216BlueMinute.js:172`, `systems/precursorMachines.js:66`, `systems/precursorMachines.js:132`, `systems/precursorMachines.js:165`, `systems/precursorMachines.js:172`, `systems/precursorMachines.js:185`, `systems/precursorMachines.js:191`, `systems/precursorMachines.js:409`, `systems/precursorMachines.js:422`, `systems/precursorMachines.js:440`, `systems/precursorMachines.js:464`, `systems/precursorMachines.js:487`, `systems/precursorMachines.js:503`, `systems/precursorMachines.js:517`, `systems/precursorMachines.js:529`, `systems/precursorMachines.js:536`, `systems/precursorMachines.js:552`, `systems/precursorMachines.js:613`, `systems/precursorMachines.js:709`, `systems/precursorMachines.js:728`, `systems/precursorMachines.js:750`, `systems/precursorMachines.js:784`, `systems/precursorMachines.js:799`, `systems/precursorMachines.js:831`, `systems/precursorMachines.js:859`, `systems/precursorMachines.js:907`, `systems/precursorMachines.js:1026`, `systems/precursorMachines.js:1040`, `systems/precursorMachines.js:1086`, `systems/precursorMachines.js:1100`, `systems/precursorMachines.js:1166`, `systems/precursorMachines.js:1219`, `systems/precursorMachines.js:1227`, `systems/quill.js:485`, `systems/rubric.js:475`, `systems/salvage.js:179`, `systems/salvage.js:996`, `systems/salvage.js:1067`, `systems/salvage.js:1101`, `systems/salvage.js:1261`, `systems/shipjack.js:84`, `systems/special500CollectiveHours.js:78`, `systems/special500Confessional.js:234`, `systems/special500Confessional.js:272`, `systems/special500DeathBell.js:92`, `systems/special500Director.js:284`, `systems/special500DockLedger.js:166`, `systems/special500DockLedger.js:178`, `systems/special500DockLedger.js:191`, `systems/special500DockLedger.js:215`, `systems/special500DockLedger.js:239`, `systems/special500ForgeKaraoke.js:89`, `systems/special500HullLog.js:92`, `systems/special500HullLog.js:112`, `systems/special500Invoice.js:129`, `systems/special500Invoice.js:174`, `systems/special500Invoice.js:189`, `systems/special500PortraitBuoys.js:228`, `systems/special500Question.js:90`, `systems/special500Sommelier.js:103`, `systems/special500Sommelier.js:150`, `systems/special500Sommelier.js:156`, `systems/stationContacts.js:389`, `systems/towlineTable.js:269`, `systems/uniqueWrecks.js:2099`, `systems/vesper.js:287`, `systems/wingmen.js:320`, `systems/wingmen.js:326`, `systems/wingmen.js:333`, `systems/worldClock.js:148`, `systems/worldPressure.js:238`, `systems/worldPressure.js:286`, `world/motionFossil.js:41`, `world/playerHullEcho.js:100`, `world/playerHullEcho.js:111`, `world/playerHullEcho.js:133`, `world/vestaWinnowRecovery.js:159`, `world/vestaWinnowRecovery.js:342`, `world/vestaWinnowRecovery.js:552` | `ui/floatingText.js:138` |
| `comms:message` | `systems/ceresAnchorWinching.js:141`, `systems/ceresNinthMouth.js:139`, `systems/ceresWorkfleetStagecraft.js:99`, `systems/economy.js:4270`, `systems/precursorMachines.js:313`, `systems/trafficRoleOps.js:367`, `systems/trafficRoleOps.js:1404`, `systems/trafficRoleOps.js:1547` | — |
| `comms:popup` | `missions/cinderReceivingScene.js:69`, `missions/compostArrivalScene.js:191`, `missions/furnaceArrivalScene.js:62`, `missions/furnaceCapstan.js:299`, `missions/furnaceCapstan.js:360`, `missions/furnaceCasingReturn.js:113`, `missions/furnaceReceivingLane.js:59`, `missions/furnaceWorksiteRuntime.js:55`, `missions/lanternWardConversation.js:46`, `missions/lanternWardConversation.js:54`, `missions/starterWaspRoute.js:80`, `missions/starterWorkday.js:79`, `missions/weighingWorksite.js:144`, `systems/alienEcology.js:1515`, `systems/alienEcology.js:1522`, `systems/bellhop.js:140`, `systems/bouncer.js:352`, `systems/bouncer.js:555`, `systems/bouncer.js:571`, `systems/bouncer.js:628`, `systems/bouncer.js:679`, `systems/bouncer.js:710`, `systems/bouncer.js:728`, `systems/careerContracts.js:456`, `systems/careerContracts.js:470`, `systems/careerContracts.js:486`, `systems/coldburnRey.js:68`, `systems/crew.js:250`, `systems/crew.js:361`, `systems/crew.js:382`, `systems/crew.js:507`, `systems/crew.js:523`, `systems/crew.js:539`, `systems/crew.js:561`, `systems/crew.js:570`, `systems/crew.js:590`, `systems/crew.js:614`, `systems/crew.js:623`, `systems/crew.js:646`, `systems/crew.js:667`, `systems/crew.js:692`, `systems/crew.js:712`, `systems/crew.js:741`, `systems/crew.js:771`, `systems/crew.js:788`, `systems/crew.js:800`, `systems/factionPresence.js:809`, `systems/factionPresence.js:1478`, `systems/factionPresence.js:1529`, `systems/factionPresence.js:1544`, `systems/furnaceIntake.js:131`, `systems/furnaceIntake.js:182`, `systems/gateThreeWeir.js:318`, `systems/gateThreeWeir.js:336`, `systems/gravedigger.js:533`, `systems/holdfast.js:163`, `systems/impoundGrudge.js:489`, `systems/kesslerScale.js:267`, `systems/kesslerScale.js:317`, `systems/kesslerScale.js:363`, `systems/lamplighter.js:630`, `systems/mail.js:230`, `systems/memorialThief.js:103`, `systems/missionObjectiveOps.js:458`, `systems/missionObjectiveOps.js:1626`, `systems/missionObjectiveOps.js:3301`, `systems/missionObjectiveOps.js:3365`, `systems/missionObjectiveOps.js:3391`, `systems/missionSpawningOps.js:642`, `systems/missionSpawningOps.js:1027`, `systems/missionSpawningOps.js:1400`, `systems/missionSpawningOps.js:1533`, `systems/missionSpawningOps.js:1547`, `systems/missionSpawningOps.js:1558`, `systems/missionSpawningOps.js:1761`, `systems/missionSpawningOps.js:1826`, `systems/missionStoryOps.js:108`, `systems/missionStoryOps.js:274`, `systems/missionStoryOps.js:1484`, `systems/missionStoryOps.js:1526`, `systems/missionStoryOps.js:1797`, `systems/missionStoryOps.js:1886`, `systems/missionStoryOps.js:1894`, `systems/missionStoryOps.js:1908`, `systems/missionStoryOps.js:1914`, `systems/missionStoryOps.js:1921`, `systems/missionStoryOps.js:1927`, `systems/missionStoryOps.js:1939`, `systems/missionStoryOps.js:1950`, `systems/missionStoryOps.js:1959`, `systems/missionStoryOps.js:2005`, `systems/missionStoryOps.js:2010`, `systems/missionStoryOps.js:2025`, `systems/missionStoryOps.js:2073`, `systems/missionStoryOps.js:2176`, `systems/missionStoryOps.js:2292`, `systems/missionStoryOps.js:2296`, `systems/missionStoryOps.js:2721`, `systems/missionStoryOps.js:2803`, `systems/missionStoryOps.js:2969`, `systems/missionStoryOps.js:2978`, `systems/missionStoryOps.js:2996`, `systems/missionStoryOps.js:3015`, `systems/missionStoryOps.js:3035`, `systems/missionStoryOps.js:3047`, `systems/missions.js:5300`, `systems/missions.js:5467`, `systems/missions.js:5702`, `systems/missions.js:5708`, `systems/missions.js:5716`, `systems/moistureLoss.js:148`, `systems/mop.js:135`, `systems/onboarding.js:1689`, `systems/onboarding.js:4208`, `systems/onboarding.js:4387`, `systems/plants/afterHoursCoach.js:400`, `systems/plants/anselsDish.js:160`, `systems/plants/borrowedBoost.js:342`, `systems/plants/borrowedLadder.js:146`, `systems/plants/brokenTollPlant.js:303`, `systems/plants/busDoesntMove.js:392`, `systems/plants/busDoesntMove.js:413`, `systems/plants/carriedWord.js:363`, `systems/plants/carriedWord.js:367`, `systems/plants/chalkSeat.js:135`, `systems/plants/chasedThiefPlant.js:356`, `systems/plants/coatRack.js:154`, `systems/plants/coffeeHatch.js:151`, `systems/plants/convoyGodmother.js:368`, `systems/plants/coveredWindow.js:167`, `systems/plants/darkStretchPlant.js:327`, `systems/plants/deadStickPlant.js:272`, `systems/plants/doorstop.js:226`, `systems/plants/doorstop.js:274`, `systems/plants/doorstop.js:291`, `systems/plants/doorstop.js:299`, `systems/plants/ducklings.js:237`, `systems/plants/dutchAfterYou.js:233`, `systems/plants/farBerth.js:372`, `systems/plants/farePool.js:155`, `systems/plants/firstLight.js:359`, `systems/plants/glassPays.js:183`, `systems/plants/goodPatch.js:140`, `systems/plants/goodWord.js:180`, `systems/plants/gullDrone.js:135`, `systems/plants/kidMechanic.js:153`, `systems/plants/kindChecker.js:280`, `systems/plants/lanternLoan.js:137`, `systems/plants/litter.js:152`, `systems/plants/looseBolts.js:153`, `systems/plants/magpieReads.js:151`, `systems/plants/measuringHullPlant.js:317`, `systems/plants/mercies/pl269KindnessLocker.js:237`, `systems/plants/mercies/pl270StashedMedal.js:179`, `systems/plants/mercies/pl270StashedMedal.js:260`, `systems/plants/mercies/pl271MapInTheLid.js:295`, `systems/plants/mercies/pl271MapInTheLid.js:336`, `systems/plants/mercies/pl271MapInTheLid.js:368`, `systems/plants/mercies/pl272ForwardBeacon.js:224`, `systems/plants/mercies/pl272ForwardBeacon.js:238`, `systems/plants/mercies/pl272ForwardBeacon.js:302`, `systems/plants/mercies/pl364KindnessLedger.js:243`, `systems/plants/mercies/pl364KindnessLedger.js:294`, `systems/plants/mercies/pl365LampGarden.js:167`, `systems/plants/mercies/pl365LampGarden.js:242`, `systems/plants/mercies/pl365LampGarden.js:267`, `systems/plants/mercies/pl366RegistryHatch.js:202`, `systems/plants/mercies/pl366RegistryHatch.js:213`, `systems/plants/mercies/pl366RegistryHatch.js:251`, `systems/plants/mercies/pl367LingeringLift.js:254`, `systems/plants/mercies/pl367LingeringLift.js:303`, `systems/plants/mercies/pl367LingeringLift.js:314`, `systems/plants/mercies/pl368ThankYouSlate.js:194`, `systems/plants/mercies/pl368ThankYouSlate.js:204`, `systems/plants/mercies/pl368ThankYouSlate.js:247`, `systems/plants/mercies/pl369LastAllowance.js:192`, `systems/plants/mercies/pl369LastAllowance.js:248`, `systems/plants/mercies/pl369LastAllowance.js:281`, `systems/plants/mercies/pl369LastAllowance.js:295`, `systems/plants/mercies/pl369LastAllowance.js:343`, `systems/plants/mercies/pl370HousewarmingPart.js:162`, `systems/plants/mercies/pl370HousewarmingPart.js:186`, `systems/plants/mercies/pl371LaneTithe.js:183`, `systems/plants/mercies/pl371LaneTithe.js:217`, `systems/plants/mercies/pl372WreckersCourtesy.js:181`, `systems/plants/mercies/pl372WreckersCourtesy.js:205`, `systems/plants/mercies/pl373HearthLamp.js:162`, `systems/plants/mercies/pl373HearthLamp.js:212`, `systems/plants/mistaken.js:256`, `systems/plants/movingHousePlant.js:330`, `systems/plants/nightBell.js:147`, `systems/plants/orphanWreck.js:213`, `systems/plants/orphanWreck.js:240`, `systems/plants/otherSide.js:221`, `systems/plants/otherSide.js:257`, `systems/plants/overtimeMug.js:146`, `systems/plants/ownFaultPlant.js:400`, `systems/plants/paperTrail.js:134`, `systems/plants/paperTrail.js:183`, `systems/plants/pipsCounts.js:248`, `systems/plants/pl02FenderBender.js:52`, `systems/plants/pl02FenderBender.js:98`, `systems/plants/pl07Witness.js:137`, `systems/plants/pl104Inventory.js:166`, `systems/plants/pl105Standoff.js:139`, `systems/plants/pl106PartsSled.js:117`, `systems/plants/pl107EmptySlot.js:107`, `systems/plants/pl124ParkedLight.js:226`, `systems/plants/pl124ParkedLight.js:262`, `systems/plants/pl125UnderPaint.js:97`, `systems/plants/pl125UnderPaint.js:130`, `systems/plants/pl126KeepingIt.js:176`, `systems/plants/pl126KeepingIt.js:196`, `systems/plants/pl128TheSurge.js:118`, `systems/plants/pl129SomebodysCrate.js:100`, `systems/plants/pl130TheStamp.js:120`, `systems/plants/pl146FirstCaller.js:253`, `systems/plants/pl147FirstPart.js:136`, `systems/plants/pl148TheCount.js:131`, `systems/plants/pl148TheCount.js:225`, `systems/plants/pl149SeedlingLean.js:164`, `systems/plants/pl150ItsSpot.js:165`, `systems/plants/pl151NoPapers.js:141`, `systems/plants/pl151NoPapers.js:261`, `systems/plants/pl152TheTally.js:122`, `systems/plants/pl152TheTally.js:137`, `systems/plants/pl153TheMinute.js:111`, `systems/plants/pl15BoxSeat.js:99`, `systems/plants/pl171RattleInB.js:131`, `systems/plants/pl172ShadeMarket.js:218`, `systems/plants/pl175First.js:205`, `systems/plants/pl175First.js:236`, `systems/plants/pl178SlingshotHour.js:140`, `systems/plants/pl179KesslersNumber.js:102`, `systems/plants/pl180ChalkThief.js:104`, `systems/plants/pl181HotCargo.js:110`, `systems/plants/pl182FlagTruce.js:113`, `systems/plants/pl183TheWeather.js:129`, `systems/plants/pl190DroneRange.js:144`, `systems/plants/pl192AgainMaybe.js:113`, `systems/plants/pl193OneShort.js:209`, `systems/plants/pl195FixedX.js:142`, `systems/plants/pl196MirrorRock.js:143`, `systems/plants/pl196MirrorRock.js:153`, `systems/plants/pl199TheJug.js:117`, `systems/plants/pl200TwoTaps.js:157`, `systems/plants/pl201OddQueue.js:217`, `systems/plants/pl203TheTour.js:185`, `systems/plants/pl204TheHook.js:315`, `systems/plants/pl214PyrrhaBox.js:229`, `systems/plants/pl214PyrrhaBox.js:249`, `systems/plants/pl215SomebodysStall.js:213`, `systems/plants/pl215SomebodysStall.js:234`, `systems/plants/pl216BlueMinute.js:173`, `systems/plants/pl231MarshsLine.js:206`, `systems/plants/pl232TheValidInstruction.js:191`, `systems/plants/pl232TheValidInstruction.js:244`, `systems/plants/pl233TheFreshMark.js:296`, `systems/plants/pl247TheScandal.js:242`, `systems/plants/pl247TheScandal.js:246`, `systems/plants/pl252RegularsHour.js:105`, `systems/plants/pl252RegularsHour.js:117`, `systems/plants/pl253WallDent.js:128`, `systems/plants/pl253WallDent.js:143`, `systems/plants/pl257GutterRun.js:245`, `systems/plants/pl259SpareAndShare.js:245`, `systems/plants/pl259SpareAndShare.js:257`, `systems/plants/pl260FiftiethVisit.js:106`, `systems/plants/pl261OpenTank.js:150`, `systems/plants/pl262GatheredPile.js:235`, `systems/plants/pl267QueuePass.js:227`, `systems/plants/pl333NoQuestionsShelf.js:284`, `systems/plants/pl334WindBreakChain.js:216`, `systems/plants/pl335DawnLine.js:249`, `systems/plants/pl336LampKeeper.js:170`, `systems/plants/pl337HonorUrn.js:187`, `systems/plants/pl338TowPost.js:180`, `systems/plants/pl339SignalMirror.js:192`, `systems/plants/pl340EchoCount.js:196`, `systems/plants/pl341RestringBuoys.js:215`, `systems/plants/pl342BleedVent.js:185`, `systems/plants/pl343LiftBell.js:199`, `systems/plants/pl344NeedsList.js:222`, `systems/plants/pl345KettleWindow.js:187`, `systems/plants/pl346FixedRope.js:215`, `systems/plants/pl347SmallHullDrum.js:221`, `systems/plants/pl348SeamKitchen.js:209`, `systems/plants/pl349MercyTug.js:215`, `systems/plants/pl350KeyWall.js:244`, `systems/plants/pl351SamplePad.js:248`, `systems/plants/pl352ChalkedName.js:232`, `systems/plants/pl353CleanStamp.js:207`, `systems/plants/pl354GoodHullRate.js:170`, `systems/plants/pl355TheUnit.js:134`, `systems/plants/pl355TheUnit.js:178`, `systems/plants/pl356ParadeBerth.js:201`, `systems/plants/pl357WarmGrid.js:119`, `systems/plants/pl357WarmGrid.js:154`, `systems/plants/pl358ApprenticesReturn.js:227`, `systems/plants/pl358ApprenticesReturn.js:251`, `systems/plants/pl358ApprenticesReturn.js:263`, `systems/plants/pl358ApprenticesReturn.js:281`, `systems/plants/pl359EscortsGift.js:170`, `systems/plants/pl359EscortsGift.js:225`, `systems/plants/pl359EscortsGift.js:262`, `systems/plants/pl360RainCheck.js:126`, `systems/plants/pl360RainCheck.js:159`, `systems/plants/pl360RainCheck.js:181`, `systems/plants/pl360RainCheck.js:188`, `systems/plants/pl361SecondStart.js:135`, `systems/plants/pl361SecondStart.js:184`, `systems/plants/pl362NameOnPlate.js:202`, `systems/plants/pl362NameOnPlate.js:226`, `systems/plants/pl363FamilyRate.js:190`, `systems/plants/pl363FamilyRate.js:234`, `systems/plants/pl62TheJanitor.js:122`, `systems/plants/pl69KilnsTip.js:89`, `systems/plants/pl69KilnsTip.js:106`, `systems/plants/ratRun.js:312`, `systems/plants/redAtHome.js:154`, `systems/plants/redMinute.js:276`, `systems/plants/rescueDividend.js:458`, `systems/plants/sameTimeTomorrowPlant.js:337`, `systems/plants/secondChair.js:149`, `systems/plants/sennaReads.js:246`, `systems/plants/shadowPilotPlant.js:306`, `systems/plants/sharedCab.js:407`, `systems/plants/someonesCourse.js:264`, `systems/plants/spareBed.js:380`, `systems/plants/stillEvenPlant.js:325`, `systems/plants/sweepingLine.js:350`, `systems/plants/theArch.js:247`, `systems/plants/theBrightOne.js:348`, `systems/plants/theOldTrail.js:321`, `systems/plants/theOtherName.js:176`, `systems/plants/theOtherName.js:198`, `systems/plants/theSampler.js:143`, `systems/plants/theWindowThatDoesnt.js:243`, `systems/plants/threeCount.js:274`, `systems/plants/tickingCratePlant.js:367`, `systems/plants/tipJar.js:131`, `systems/plants/tipLine.js:335`, `systems/plants/twoNames.js:218`, `systems/plants/twoRopes.js:275`, `systems/plants/umbrellaCrane.js:388`, `systems/plants/walkingLunch.js:157`, `systems/plants/weldersSparksPlant.js:302`, `systems/plants/windowWarmer.js:149`, `systems/plants/witness.js:180`, `systems/plants/yourBerth.js:149`, `systems/plants/yourBerth.js:182`, `systems/plants/yourWake.js:209`, `systems/quill.js:480`, `systems/receipt.js:111`, `systems/receipt.js:129`, `systems/receipt.js:177`, `systems/rookBooth.js:404`, `systems/rookBooth.js:435`, `systems/scenarioRuntime.js:203`, `systems/shepherd12.js:174`, `systems/slateColumn.js:138`, `systems/slateColumn.js:156`, `systems/slateColumn.js:180`, `systems/special500Director.js:276`, `systems/special500Invoice.js:122`, `systems/special500Question.js:89`, `systems/special500ReadEverything.js:70`, `systems/story.js:591`, `systems/story.js:1417`, `systems/story.js:1445`, `systems/tallyho.js:464`, `systems/tallyho.js:517`, `systems/tallyho.js:665`, `systems/tare.js:129`, `systems/traffic.js:4170`, `systems/wexTicket.js:121`, `systems/worldClock.js:214`, `ui/station/screens/bar.js:1096` | `audio/audioSystem.js:3669`, `ui/screens/codex.js:1370` |
| `concord:clampAttached` | `systems/faction_concord.js:270` | — |
| `concord:clampReleased` | `systems/faction_concord.js:246` | — |
| `concord:formationLocked` | `systems/faction_concord.js:209` | — |
| `concord:formationReformed` | `systems/faction_concord.js:226` | — |
| `conflict:flip` | `systems/factions.js:1169` | `systems/factionPresence.js:520`, `systems/gateControlDirector.js:80`, `systems/sectorSim.js:146`, `systems/story.js:275` |
| `conflict:frontAction` | `systems/factions.js:1042` | — |
| `conflict:warDeclared` | `systems/factions.js:1102` | — |
| `contactHail:availability` | `systems/scanner.js:2324`, `systems/scanner.js:2344` | — |
| `contactHail:cancel` | `ui/contactHailPrompt.js:188` | `systems/scanner.js:1169` |
| `contactHail:choice` | `ui/commsRadial.js:529`, `ui/contactHailPrompt.js:374` | `systems/scanner.js:1168`, `systems/special500Question.js:105` |
| `contactHail:clear` | `systems/scanner.js:1847`, `systems/scanner.js:1864`, `systems/scanner.js:1876`, `systems/scanner.js:1891`, `systems/scanner.js:2113`, `systems/scanner.js:2362` | — |
| `contactHail:handoff` | `systems/scanner.js:1992` | — |
| `contactHail:offer` | `systems/scanner.js:1897`, `systems/scanner.js:2035`, `systems/scanner.js:2303` | — |
| `contactHail:request` | `ui/commsRadial.js:599`, `ui/contactHailPrompt.js:368` | `systems/scanner.js:1167`, `systems/special500Question.js:104` |
| `contactHail:response` | `systems/scanner.js:1880`, `systems/scanner.js:2061`, `systems/scanner.js:2125` | `systems/traffic.js:2000` |
| `contraband:bribe` | `systems/encounterScripts.js:425` | `systems/economy.js:1838` |
| `contraband:scanned` | `systems/economy.js:5790` | `systems/encounterDirector.js:391`, `systems/factions.js:605`, `systems/heat.js:383`, `systems/lawSecurity.js:431`, `systems/lawSecurity.js:450`, `ui/customsPrompt.js:56` |
| `contract:clauseBroken` | `systems/contractClauses.js:784` | `systems/missions.js:1314` |
| `contract:clauseHonored` | `systems/contractClauses.js:703`, `systems/missions.js:5730` | `systems/contractClauses.js:382` |
| `contract:clauseSettledKill` | `systems/contractClauses.js:560` | `systems/missions.js:1172` |
| `convoyRaid:command` | `features/convoyRaid/interactions.js:95` | — |
| `countermeasure:denied` | `systems/countermeasures.js:561` | — |
| `countermeasure:deployed` | `systems/countermeasures.js:543` | `render/shipMicroMotion.js:1868`, `runtime/laneSimulationService.js:1283` |
| `counterplay:encountered` | `ai/counterplay/adventure.js:82` | `ui/toasts.js:970` |
| `counterweightCircuit:action` | `features/counterweightCircuit/prompts.js:60` | — |
| `counterweightCircuit:attemptStarted` | `features/counterweightCircuit/runtime.js:150` | — |
| `counterweightCircuit:close` | `features/counterweightCircuit/runtime.js:307` | `ui/screens/missionLog.js:2884` |
| `counterweightCircuit:discovered` | `features/counterweightCircuit/runtime.js:506` | — |
| `counterweightCircuit:offer` | `features/counterweightCircuit/runtime.js:273` | — |
| `counterweightCircuit:view` | `features/counterweightCircuit/runtime.js:460` | `ui/screens/missionLog.js:2883` |
| `craft:cancelled` | `systems/crafting.js:387` | — |
| `craft:complete` | `systems/crafting.js:356`, `systems/crafting.js:428` | `runtime/laneSimulationService.js:2156`, `ui/station/screens/industry.js:753` |
| `craft:queueChanged` | `systems/crafting.js:217`, `systems/crafting.js:241`, `systems/crafting.js:366`, `systems/crafting.js:388` | `render/authoredMotion.js:1285`, `systems/onboarding.js:967`, `ui/station/screens/industry.js:753` |
| `credits:changed` | `systems/economy.js:4306`, `systems/economy.js:4356`, `systems/economy.js:4441`, `systems/economy.js:4453` | `audio/audioSystem.js:3453` |
| `crew:decide` | `ui/crewPrompt.js:83` | `systems/crew.js:94` |
| `crew:decisionOffer` | `systems/crew.js:309` | `ui/crewPrompt.js:95` |
| `crew:decline` | `ui/crewPrompt.js:49` | `systems/crew.js:84` |
| `crew:demandSettled` | `systems/crew.js:627` | — |
| `crew:hire` | `ui/crewPrompt.js:46` | `systems/crew.js:83` |
| `crew:hireDenied` | `systems/crew.js:355`, `systems/crew.js:365` | — |
| `crew:hired` | `systems/crew.js:385` | — |
| `crew:injured` | `systems/crew.js:804` | — |
| `crew:lost` | `systems/crew.js:792` | — |
| `crew:loyalty` | `systems/crew.js:744` | — |
| `crew:promoted` | `systems/crew.js:668` | — |
| `crew:quit` | `systems/crew.js:647` | — |
| `crew:recruitOffer` | `systems/crew.js:287` | `ui/crewPrompt.js:94` |
| `crew:salvage` | `systems/crew.js:694` | — |
| `crew:strike` | `systems/crew.js:542` | — |
| `crew:strikeSettled` | `systems/crew.js:593` | — |
| `crew:wagesPaid` | `systems/crew.js:505` | — |
| `cruise:charging` | `systems/cruise.js:183` | `render/vfx.js:2981`, `systems/presentationOrchestrator.js:189` |
| `cruise:dropped` | `systems/cruise.js:249` | `audio/audioSystem.js:3657`, `render/authoredMotion.js:1292`, `render/vfx.js:2983`, `systems/presentationOrchestrator.js:191` |
| `cruise:engaged` | `systems/cruise.js:138` | `audio/audioSystem.js:3653`, `render/vfx.js:2982`, `systems/presentationOrchestrator.js:190` |
| `cruise:snareRequest` | `systems/encounterScripts.js:612` | `render/authoredMotion.js:1291`, `systems/cruise.js:72` |
| `cruise:snared` | `systems/cruise.js:248` | `audio/audioSystem.js:3661` |
| `cruise:wrestleEscaped` | `systems/cruise.js:150` | — |
| `cruise:wrestleStarted` | `systems/cruise.js:80` | — |
| `custody:aftermathChanged` | — | `systems/combatOutcome.js:313` |
| `custody:aftermathSettled` | — | `systems/aftermathWrecks.js:1368` |
| `customs:breakScan` | `systems/encounterScripts.js:400` | `render/authoredMotion.js:1306` |
| `customs:massSlipFiled` | — | `systems/economyContracts.js:267` |
| `customs:scanAborted` | — | `ui/customsPrompt.js:57` |
| `customs:scanWaived` | — | `ui/customsPrompt.js:59` |
| `customs:submit` | `systems/encounterScripts.js:436` | `render/authoredMotion.js:1305`, `systems/lawSecurity.js:446` |
| `customs:trustMarked` | — | `ui/customsPrompt.js:58` |
| `customs:weirBolt` | — | `systems/economy.js:1837`, `systems/heat.js:398` |
| `danger:miningNoise` | `systems/mining.js:3141` | `audio/audioSystem.js:3356` |
| `day:tick` | `core/coreSystem.js:833` | `systems/crew.js:121`, `systems/custodyConsequences.js:57`, `systems/economy.js:1721`, `systems/encounterDirector.js:359`, `systems/factions.js:637`, `systems/impoundLot.js:1095`, `systems/sectorSim.js:126` |
| `debug:invulnerable` | `ui/screens/crucibleLabControls.js:176` | `systems/combat.js:475` |
| `debug:refillPlayer` | `ui/screens/crucibleLabControls.js:167` | `systems/combat.js:474` |
| `deniable:fenceBurned` | — | `systems/fenceDesk.js:52` |
| `deniable:fenceEmboldened` | — | `systems/fenceDesk.js:51` |
| `deniable:fenceThanked` | `systems/encounterDirector.js:1225` | `systems/fenceDesk.js:50` |
| `derby:finished` | `data/encounters/706-breaker-derby.js:213` | — |
| `derby:slam` | `data/encounters/706-breaker-derby.js:143`, `data/encounters/706-breaker-derby.js:165` | — |
| `detonator:detonated` | `systems/impulseCharges.js:902` | `audio/bombAudio.js:653`, `render/vfx.js:2748` |
| `detonator:lineFuse` | `systems/impulseCharges.js:638` | `audio/bombAudio.js:652`, `render/vfx.js:2747` |
| `difficulty:pinReleased` | `systems/difficultyDirector.js:351` | `systems/combatOutcome.js:320` |
| `difficulty:stanceChanged` | `systems/difficultyDirector.js:397` | — |
| `discovery:chartFiled` | `systems/world.js:5785` | — |
| `discovery:plateUnlocked` | `systems/world.js:1204`, `systems/world.js:7864`, `systems/world.js:8508`, `systems/world.js:9140` | `audio/audioSystem.js:3515`, `ui/discoveryPlate.js:217`, `ui/screens/codex.js:1372` |
| `distress:call` | `systems/trafficRoleOps.js:365`, `systems/trafficRoleOps.js:418` | `audio/audioSystem.js:3324` |
| `distress:rescued` | `systems/encounterScripts.js:836` | `systems/factions.js:615` |
| `dock:attempt` | `testing/bots/adventureRoute.js:185`, `ui/input.js:436` | `ui/dockDenyBanner.js:124` |
| `dock:committed` | `ui/dockStateCommit.js:19` | `systems/encounterDirector.js:442`, `systems/special500Confessional.js:134`, `testing/bots/adventureRoute.js:92`, `ui/alerts.js:690` |
| `dock:denied` | `ui/dockDenyBanner.js:156` | `render/authoredMotion.js:1337` |
| `dock:docked` | `systems/world.js:8363`, `testing/bots/adventureRoute.js:187`, `ui/input.js:447` | `audio/audioSystem.js:3518`, `render/authoredMotion.js:1335`, `render/infrastructureMotion.js:296`, `render/shipMicroMotion.js:1858`, `save/saveSystem.js:667`, `systems/achievements.js:1459`, `systems/aftermathWrecks.js:1365`, `systems/autoTargetAssist.js:149`, `systems/combat.js:425`, `systems/crew.js:126`, `systems/economy.js:1796`, `systems/economyContracts.js:247`, `systems/encounterDirector.js:441`, `systems/factionPresence.js:505`, `systems/fenceDesk.js:49`, `systems/flightV3.js:259`, `systems/impoundLot.js:1096`, `systems/lawSecurity.js:441`, `systems/lawSecurity.js:445`, `systems/mining.js:315`, `systems/mining.js:317`, `systems/missions.js:1040`, `systems/onboarding.js:666`, `systems/onboarding.js:933`, `systems/pirateDisguise.js:436`, `systems/runSession.js:312`, `systems/scanner.js:1174`, `systems/shieldPylons.js:253`, `systems/special500CollectiveHours.js:39`, `systems/special500DockLedger.js:124`, `systems/special500ForgeKaraoke.js:45`, `systems/special500HullLog.js:45`, `systems/special500Invoice.js:73`, `systems/stationServices.js:333`, `systems/story.js:234`, `systems/world.js:905`, `systems/world.js:964`, `ui/cargoConscience.js:143`, `ui/causeLedger.js:233`, `ui/comms.js:160`, `ui/contextWheel.js:391`, `ui/dockDenyBanner.js:125`, `ui/impoundPayPrompt.js:82`, `ui/impoundPayPrompt.js:92`, `ui/impoundPayPrompt.js:103`, `ui/input.js:518`, `ui/priceForecast.js:85`, `ui/promptDeck.js:1399`, `ui/securityReadout.js:156`, `ui/station/screens/bar.js:230`, `ui/uiRoot.js:1525`, `ui/watchlistHud.js:90`, `ui/wingmanRadial.js:358`, `ui/worldObjectInteraction.js:613`, `ui/wreckChoicePrompt.js:61` |
| `dock:launder` | `ui/station/launderService.js:21`, `ui/station/launderService.js:72` | `systems/pirateDisguise.js:437` |
| `dock:range` | `core/physics.js:2065`, `core/physics.js:2069`, `ui/input.js:398` | `render/authoredMotion.js:1334`, `systems/onboarding.js:837`, `systems/plants/doorstop.js:124`, `systems/plants/litter.js:74`, `systems/plants/paperTrail.js:75`, `systems/plants/redAtHome.js:81`, `systems/plants/theOtherName.js:91`, `systems/plants/twoNames.js:100`, `systems/plants/witness.js:93`, `systems/plants/yourBerth.js:89`, `testing/bots/adventureRoute.js:87`, `ui/alerts.js:664`, `ui/input.js:413` |
| `dock:undocked` | `ui/input.js:1360`, `ui/station/stationApp.js:1380` | `audio/audioSystem.js:3523`, `render/authoredMotion.js:1336`, `render/infrastructureMotion.js:297`, `render/shipMicroMotion.js:1859`, `render/vfx.js:2752`, `save/saveSystem.js:668`, `systems/combat.js:430`, `systems/economy.js:1810`, `systems/economyContracts.js:277`, `systems/factionPresence.js:506`, `systems/missions.js:1079`, `systems/moralTrap.js:188`, `systems/onboarding.js:764`, `systems/pirateDisguise.js:440`, `systems/presentationAdapters.js:347`, `systems/scenarioRuntime.js:33`, `systems/special500Sommelier.js:27`, `systems/stationServices.js:334`, `systems/wingmen.js:169`, `systems/world.js:906`, `ui/comms.js:161`, `ui/impoundPayPrompt.js:86`, `ui/impoundPayPrompt.js:90`, `ui/impoundPayPrompt.js:95`, `ui/input.js:423`, `ui/moralTrapPrompt.js:42`, `ui/uiRoot.js:1602`, `ui/wreckChoicePrompt.js:66` |
| `docket:delivered` | `systems/docket.js:219` | — |
| `docket:met` | `systems/docket.js:182`, `systems/docket.js:187` | — |
| `docket:voice` | `systems/docket.js:154` | — |
| `drift:claimContested` | `systems/faction_drift.js:244` | — |
| `drift:claimLifted` | `systems/faction_drift.js:217` | — |
| `drift:claimStaked` | `systems/faction_drift.js:240` | — |
| `drill:approachCancelled` | `systems/tetherGameplay.js:1820` | `ui/uiRoot.js:799` |
| `drill:approachCompleted` | `systems/tetherGameplay.js:1806`, `ui/sandbox/sandboxSetup.js:758` | `ui/uiRoot.js:783` |
| `drill:approachRequested` | `ui/fieldBuild/fieldBuildMode.js:567`, `ui/input.js:1253`, `ui/input.js:1267` | `systems/tetherGameplay.js:345` |
| `drill:approachStarted` | `systems/tetherGameplay.js:1694`, `ui/sandbox/sandboxSetup.js:757` | `ui/asteroid/asteroidScreen.js:3043`, `ui/uiRoot.js:769` |
| `drill:backblast` | `systems/drill.js:1611` | `systems/missions.js:1244`, `ui/asteroid/asteroidScreen.js:2937` |
| `drill:beginRejected` | `systems/input.js:1340` | `ui/asteroid/asteroidScreen.js:2879` |
| `drill:break` | `systems/asteroidSites.js:4296`, `systems/drill.js:1537`, `systems/drill.js:1565`, `systems/drill.js:1709`, `systems/drill.js:2056` | `audio/audioSystem.js:3937`, `render/authoredMotion.js:1296`, `systems/asteroidSites.js:932`, `systems/missions.js:1242`, `systems/presentationOrchestrator.js:239`, `ui/asteroid/asteroidScreen.js:2972` |
| `drill:cargoFull` | `systems/drill.js:256`, `systems/drill.js:352` | `audio/audioSystem.js:3939`, `systems/presentationOrchestrator.js:246`, `ui/asteroid/asteroidScreen.js:2919` |
| `drill:caveIn` | `systems/drill.js:1729` | `audio/audioSystem.js:3945`, `systems/asteroidSites.js:952`, `ui/asteroid/asteroidScreen.js:2947` |
| `drill:chargeArm` | `systems/drill.js:1418`, `systems/drill.js:1428`, `systems/drill.js:1450` | — |
| `drill:chargeBlast` | `systems/drill.js:1616` | `audio/audioSystem.js:3942`, `systems/asteroidSites.js:992`, `ui/asteroid/asteroidScreen.js:2930` |
| `drill:chargePlanted` | `systems/drill.js:1491` | `audio/audioSystem.js:3941`, `systems/asteroidSites.js:991`, `ui/asteroid/asteroidScreen.js:2925` |
| `drill:chargeTick` | `systems/drill.js:1794` | `audio/audioSystem.js:3943` |
| `drill:end` | `systems/drill.js:1038` | `audio/audioSystem.js:3954`, `render/authoredMotion.js:1297`, `systems/asteroidSites.js:994`, `systems/faction_pitborn.js:647`, `systems/presentationOrchestrator.js:247` |
| `drill:fill` | `systems/asteroidSites.js:1785` | `audio/audioSystem.js:3947`, `ui/asteroid/asteroidScreen.js:2955` |
| `drill:gasHit` | `systems/drill.js:1587`, `systems/drill.js:2085` | `audio/audioSystem.js:3938`, `systems/missions.js:1243`, `systems/presentationOrchestrator.js:241`, `ui/asteroid/asteroidScreen.js:2906` |
| `drill:gasVent` | `systems/drill.js:1536` | `audio/audioSystem.js:3946`, `systems/asteroidSites.js:967`, `ui/asteroid/asteroidScreen.js:2961` |
| `drill:retry` | `systems/drill.js:1087` | `systems/presentationOrchestrator.js:248` |
| `drill:rockCreak` | `systems/drill.js:1678` | `audio/audioSystem.js:3944`, `ui/asteroid/asteroidScreen.js:2941` |
| `drill:rockDepleted` | `systems/drill.js:272`, `systems/drill.js:301`, `systems/drill.js:361`, `systems/drill.js:997` | `audio/audioSystem.js:3940`, `ui/asteroid/asteroidScreen.js:2916` |
| `drill:scanPulse` | `systems/drill.js:1188` | `audio/audioSystem.js:3948`, `systems/asteroidSites.js:1018`, `systems/presentationOrchestrator.js:237`, `ui/asteroid/asteroidScreen.js:2966` |
| `drill:spark` | `systems/drill.js:2024` | `audio/audioSystem.js:3936`, `systems/presentationOrchestrator.js:238`, `ui/asteroid/asteroidScreen.js:2977` |
| `drill:start` | `systems/drill.js:988` | `audio/audioSystem.js:3953`, `render/authoredMotion.js:1295`, `systems/asteroidSites.js:924`, `systems/onboarding.js:938`, `systems/presentationOrchestrator.js:236`, `ui/asteroid/asteroidScreen.js:2882` |
| `drill:warn` | `systems/drill.js:257`, `systems/drill.js:279`, `systems/drill.js:320`, `systems/drill.js:353`, `systems/drill.js:1003`, `systems/drill.js:1008`, `systems/drill.js:1461`, `systems/drill.js:1679`, `systems/drill.js:1877`, `systems/drill.js:1912`, `systems/drill.js:1935`, `systems/drill.js:1956` | `audio/audioSystem.js:3949`, `systems/presentationOrchestrator.js:235`, `ui/asteroid/asteroidRenderer3d.js:7533`, `ui/asteroid/asteroidScreen.js:2912` |
| `drill:yield` | `systems/drill.js:299`, `systems/drill.js:348` | `audio/audioSystem.js:3933`, `systems/missions.js:1151`, `systems/missions.js:1241`, `systems/presentationOrchestrator.js:240`, `ui/asteroid/asteroidScreen.js:2898` |
| `drone:grindStart` | `systems/automation.js:1166` | `render/authoredMotion.js:1281` |
| `drone:grindStop` | — | `render/authoredMotion.js:1282` |
| `dyingHull:begin` | `systems/dyingHull.js:348` | `render/vfx.js:2886` |
| `dyingHull:lost` | `systems/dyingHull.js:259`, `systems/dyingHull.js:408` | `render/vfx.js:2888` |
| `dyingHull:ruptured` | `systems/dyingHull.js:499` | `render/vfx.js:2887` |
| `ecology:claimCrew` | `systems/alienEcology.js:3879` | — |
| `ecology:coherence` | `systems/alienEcology.js:1900` | — |
| `ecology:collar` | `systems/alienEcology.js:937` | — |
| `ecology:evidence` | `systems/precursorMachines.js:134`, `systems/precursorMachines.js:135`, `systems/precursorMachines.js:417`, `systems/precursorMachines.js:803`, `systems/precursorMachines.js:835`, `systems/precursorMachines.js:1223`, `world/motionFossil.js:256`, `world/veilRayNursery.js:158` | `systems/world.js:967` |
| `ecology:factionOutcome` | `systems/economy.js:3138`, `systems/economy.js:3445` | `systems/world.js:966` |
| `ecology:fossilRecorded` | `world/motionFossil.js:231` | — |
| `ecology:fossilSettled` | `world/motionFossil.js:257` | — |
| `ecology:quarantinePulse` | `systems/precursorMachines.js:753` | `systems/world.js:968` |
| `ecology:relayPulse` | `systems/alienEcology.js:2020` | `audio/audioSystem.js:3969` |
| `ecology:setpiece` | `systems/alienEcology.js:2051`, `systems/alienEcology.js:4098`, `systems/alienEcology.js:4165` | — |
| `economy:applyTradePressure` | `systems/automation.js:1024`, `systems/automation.js:2127`, `systems/automation.js:2128`, `systems/claims.js:1535`, `systems/encounterDirector.js:2893`, `systems/encounterDirector.js:2941`, `systems/lossLedger.js:612`, `systems/scavengerOccupationSwitch.js:589`, `systems/sectorSim.js:437`, `systems/trafficCausalChainOps.js:2789`, `systems/trafficRecoveryOps.js:333` | `systems/economy.js:1757` |
| `economy:auditorTally` | `systems/economy.js:3913` | — |
| `economy:automationIntake` | `systems/economy.js:2906` | — |
| `economy:cargoKillOpportunity` | `systems/economy.js:3314` | `systems/missions.js:1146` |
| `economy:chargeCredits` | `data/encounters/1206-the-fire-sale.js:258`, `data/encounters/1208-the-vetting.js:241`, `data/encounters/1212-the-clean-sheet.js:314`, `features/breakwaterSpur/services.js:113`, `features/salvageTender/services.js:58`, `features/shipbreakingYard/runtime.js:281`, `shipjack/fleetOperations.js:116`, `shipjack/yardOperations.js:128`, `shipjack/yardOperations.js:194`, `shipjack/yardOperations.js:226`, `shipjack/yardOperations.js:239`, `systems/asteroidSites.js:5120`, `systems/asteroidSites.js:5213`, `systems/automation.js:2423`, `systems/automation.js:2431`, `systems/automation.js:3718`, `systems/automation.js:3946`, `systems/automation.js:3959`, `systems/beacons.js:88`, `systems/beamRepairResources.js:99`, `systems/bombs.js:883`, `systems/bombs.js:986`, `systems/bombs.js:1004`, `systems/bombs.js:1070`, `systems/borrowedSun.js:672`, `systems/borrowedSun.js:1265`, `systems/claims.js:425`, `systems/claims.js:500`, `systems/claims.js:571`, `systems/claims.js:1628`, `systems/combat.js:1240`, `systems/crew.js:381`, `systems/crew.js:504`, `systems/crew.js:589`, `systems/crew.js:622`, `systems/drill.js:1476`, `systems/economy.js:5095`, `systems/eighthBellRuntime.js:304`, `systems/encounterDirector.js:2887`, `systems/faction_archive.js:796`, `systems/faction_choir.js:1052`, `systems/faction_helix.js:632`, `systems/faction_meridian.js:442`, `systems/faction_pitborn.js:694`, `systems/faction_understory.js:2050`, `systems/faction_understory.js:2081`, `systems/faction_vael.js:585`, `systems/faction_vael.js:967`, `systems/faction_verge.js:712`, `systems/faction_verge.js:978`, `systems/faction_verge.js:1441`, `systems/faction_verge.js:1492`, `systems/factions.js:889`, `systems/fenceDesk.js:355`, `systems/gateControlDirector.js:129`, `systems/gateThreeWeir.js:538`, `systems/gateThreeWeir.js:608`, `systems/gateThreeWeir.js:640`, `systems/gateThreeWeir.js:723`, `systems/gravedigger.js:586`, `systems/impoundGrudge.js:748`, `systems/impoundGrudge.js:816`, `systems/longBerth.js:284`, `systems/manifestGame.js:32`, `systems/missions.js:1811`, `systems/missions.js:2016`, `systems/missions.js:2019`, `systems/npcJobsRuntime.js:3766`, `systems/npcJobsRuntime.js:6230`, `systems/pirateParley.js:787`, `systems/plants/jobBorrowedAccordingToYou.js:62`, `systems/plants/jobFreeLunch.js:64`, `systems/plants/jobSecondOwnerHull.js:52`, `systems/plants/litter.js:149`, `systems/plants/pl07Witness.js:151`, `systems/plants/pl215SomebodysStall.js:232`, `systems/plants/pl30TheDoorToll.js:107`, `systems/plants/pl86Itemised.js:51`, `systems/quill.js:702`, `systems/quill.js:723`, `systems/quill.js:858`, `systems/runSession.js:1167`, `systems/shieldPylons.js:297`, `systems/shipjack.js:229`, `systems/ships.js:2713`, `systems/ships.js:2898`, `systems/ships.js:3005`, `systems/ships.js:3034`, `systems/special500Confessional.js:263`, `systems/special500Invoice.js:162`, `systems/special500Invoice.js:187`, `systems/special500Sommelier.js:89`, `systems/special500Sommelier.js:148`, `systems/tallyho.js:641`, `systems/traffic.js:4186`, `systems/world.js:5822`, `systems/world.js:5866`, `systems/world.js:7462` | `systems/economy.js:1710` |
| `economy:coldChainArmed` | `systems/economy.js:4086` | — |
| `economy:coldChainSpoiled` | `systems/economy.js:4143` | — |
| `economy:convoyShareBought` | `systems/economy.js:3704` | — |
| `economy:convoyShareSettled` | `systems/economy.js:3980`, `systems/economy.js:4034` | — |
| `economy:debtEscalated` | `systems/economy.js:4942` | — |
| `economy:demandShift` | `systems/economy.js:2157` | — |
| `economy:eventEnded` | `systems/economy.js:1978`, `systems/economy.js:1988` | — |
| `economy:eventStarted` | `systems/economy.js:1972`, `systems/economy.js:5872` | — |
| `economy:forwardSlipBought` | `systems/economy.js:3758` | — |
| `economy:forwardSlipSettled` | `systems/economy.js:4002`, `systems/economy.js:4047` | — |
| `economy:freightAccepted` | `systems/economy.js:3585`, `systems/economy.js:3638` | `systems/claims.js:381`, `systems/economyContracts.js:251`, `systems/missions.js:1142` |
| `economy:grantCredits` | `features/industrialDisasters/runtime.js:441`, `features/rigWorkshop/jobs.js:292`, `missions/lanternWardStory.js:71`, `shipjack/fleetOperations.js:98`, `shipjack/fleetOperations.js:136`, `shipjack/yardOperations.js:195`, `shipjack/yardOperations.js:263`, `systems/alienEcology.js:1118`, `systems/automation.js:2549`, `systems/automation.js:3703`, `systems/bellhop.js:221`, `systems/bombs.js:1023`, `systems/borrowedSun.js:624`, `systems/cargo.js:1648`, `systems/claims.js:1534`, `systems/claims.js:2417`, `systems/combat.js:1054`, `systems/combat.js:1066`, `systems/combat.js:1250`, `systems/crew.js:689`, `systems/encounterDirector.js:2888`, `systems/faction_archive.js:765`, `systems/faction_archive.js:778`, `systems/faction_choir.js:961`, `systems/faction_choir.js:998`, `systems/faction_choir.js:1154`, `systems/faction_choir.js:1433`, `systems/faction_choir.js:1643`, `systems/faction_frontier.js:1529`, `systems/faction_fulfillment.js:426`, `systems/faction_helix.js:625`, `systems/faction_meridian.js:436`, `systems/faction_pitborn.js:688`, `systems/faction_pitborn.js:813`, `systems/faction_understory.js:1254`, `systems/faction_understory.js:1350`, `systems/faction_vael.js:579`, `systems/faction_verge.js:904`, `systems/fenceDesk.js:265`, `systems/fenceDesk.js:300`, `systems/gateThreeWeir.js:426`, `systems/gateThreeWeir.js:596`, `systems/gravedigger.js:581`, `systems/impoundGrudge.js:677`, `systems/lamplighter.js:651`, `systems/manifestGame.js:15`, `systems/mining.js:2682`, `systems/mining.js:2878`, `systems/mining.js:3053`, `systems/missionStoryOps.js:2628`, `systems/missions.js:5502`, `systems/missions.js:5544`, `systems/missions.js:5743`, `systems/missions.js:5746`, `systems/missions.js:6299`, `systems/moralTrap.js:326`, `systems/npcJobsRuntime.js:3781`, `systems/npcJobsRuntime.js:4071`, `systems/plants/glassPays.js:141`, `systems/plants/glassPays.js:147`, `systems/plants/heistNinthMouthDoor.js:98`, `systems/plants/heistVanesOwnHull.js:66`, `systems/plants/heistVanesOwnHull.js:158`, `systems/plants/heistWarshipPourPlate.js:116`, `systems/plants/heistWholeString.js:124`, `systems/plants/jobBellLoad.js:59`, `systems/plants/jobBorrowedAccordingToYou.js:182`, `systems/plants/jobColdSideFurnace.js:165`, `systems/plants/jobFiveMinutesLate.js:59`, `systems/plants/jobFreeLunch.js:77`, `systems/plants/jobPlateWithYourName.js:134`, `systems/plants/jobSecondOwnerHull.js:54`, `systems/plants/jobSecondOwnerHull.js:118`, `systems/plants/jobVanesFavor.js:127`, `systems/plants/jobWrongAddress.js:62`, `systems/plants/pl13NumberStation.js:116`, `systems/plants/pl14DoNotTilt.js:105`, `systems/plants/pl151NoPapers.js:256`, `systems/plants/pl19BellsTwin.js:104`, `systems/plants/pl24LeakingContainer.js:108`, `systems/plants/pl24LeakingContainer.js:132`, `systems/plants/pl36EscapePod.js:90`, `systems/plants/pl36EscapePod.js:106`, `systems/plants/pl37SlippingLoad.js:96`, `systems/plants/pl38TugOfWar.js:119`, `systems/plants/pl39HoldThis.js:135`, `systems/plants/pl39HoldThis.js:151`, `systems/plants/pl40TailInRock.js:117`, `systems/plants/pl41GateRacer.js:97`, `systems/plants/pl42TolliverTow.js:109`, `systems/plants/pl42TolliverTow.js:120`, `systems/plants/pl43JunoHeavyLoad.js:93`, `systems/plants/pl44HeavyTrapPod.js:89`, `systems/plants/pl45LooseWasps.js:92`, `systems/plants/pl46WreckArgument.js:119`, `systems/plants/pl50LostDrone.js:107`, `systems/plants/pl71StalledCadet.js:102`, `systems/plants/pl72RangeDrone.js:76`, `systems/plants/pl75SnaggedTender.js:112`, `systems/plants/pl78FoldingStall.js:82`, `systems/plants/pl79SwingingLoad.js:75`, `systems/plants/pl80ScaleCheater.js:84`, `systems/plants/pl81WarmBuoy.js:105`, `systems/plants/pl90WrongTurn.js:105`, `systems/quill.js:676`, `systems/quill.js:762`, `systems/quill.js:774`, `systems/rookBooth.js:562`, `systems/scanReveal.js:206`, `systems/scanReveal.js:241`, `systems/scavengerOccupationSwitch.js:604`, `systems/shieldPylons.js:343`, `systems/shieldPylons.js:570`, `systems/ships.js:2803`, `systems/ships.js:3170`, `systems/stageKillers.js:121`, `systems/stationServices.js:483`, `systems/survivorPod.js:1704`, `systems/survivorPod.js:2077`, `systems/tallyho.js:635`, `systems/uniqueWrecks.js:2014`, `systems/uniqueWrecks.js:2143`, `systems/world.js:5777`, `systems/wreckCourt.js:1029` | `systems/economy.js:1706`, `systems/onboarding.js:692`, `systems/story.js:269` |
| `economy:marketContractExpired` | `systems/economy.js:3967`, `systems/economy.js:4121` | — |
| `economy:marketOpened` | `ui/station/screens/market.js:3201` | `systems/economy.js:1726` |
| `economy:oreFlood` | `systems/sectorSim.js:716` | `systems/economy.js:1785` |
| `economy:payBounty` | `ui/screens/footprint.js:1662` | `systems/economy.js:1713` |
| `economy:podIntakeAccepted` | `systems/economy.js:3799`, `systems/economy.js:3814` | — |
| `economy:releaseDebt` | `systems/stationServices.js:492` | `systems/economy.js:1711` |
| `economy:salvageIntakeApplied` | `systems/economy.js:4424` | `ui/alerts.js:725` |
| `economy:shortageRelieved` | `systems/economy.js:3630` | `systems/missions.js:1143` |
| `economy:shortageRepairRestored` | `systems/economyContracts.js:884` | — |
| `economy:sinkCharged` | `systems/economy.js:4467` | `ui/alerts.js:741` |
| `economy:tick` | `systems/economy.js:1930` | `systems/achievements.js:1445`, `systems/economyContracts.js:290`, `systems/stationBroadcast.js:266` |
| `economy:towCharge` | `systems/world.js:8327` | `systems/economy.js:1830` |
| `economy:tradeCompleted` | `systems/economy.js:3124` | `audio/audioSystem.js:3456`, `audio/audioSystem.js:3599`, `save/saveSystem.js:674`, `systems/claims.js:378`, `systems/factions.js:581`, `systems/missions.js:1128`, `systems/missions.js:1144`, `systems/onboarding.js:683`, `systems/sectorSim.js:141`, `systems/story.js:264`, `ui/adventureDecisions.js:468`, `ui/station/screens/market.js:2688`, `world/adventureXp.js:118` |
| `economy:tradeFailed` | `systems/economy.js:3398`, `systems/economy.js:3430` | `audio/audioSystem.js:3462`, `ui/adventureDecisions.js:469`, `ui/station/screens/market.js:2687` |
| `emergent:audio` | `systems/emergentPrimitives.js:186`, `systems/environmentMaterials.js:311` | `audio/audioSystem.js:4006` |
| `emergent:contact` | `systems/emergentPrimitives.js:192` | — |
| `encounter:castAnnounced` | — | `ui/survivalHud.js:708` |
| `encounter:choiceOffered` | `features/industrialDisasters/presentation.js:140`, `features/industrialDisasters/presentation.js:188`, `systems/encounterDirector.js:2689` | `ui/encounterChoicePrompt.js:197` |
| `encounter:choose` | `ui/encounterChoicePrompt.js:45` | `systems/encounterDirector.js:417` |
| `encounter:claimDefenseRoster` | `systems/encounterDirector.js:1885` | — |
| `encounter:convoyEscorted` | `systems/encounterScripts.js:3346` | — |
| `encounter:distressBroadcast` | `systems/encounterScripts.js:796` | `systems/encounterDirector.js:432` |
| `encounter:fingerprint` | `systems/encounterDirector.js:2821` | — |
| `encounter:hostileCommitted` | `data/encounters/353-the-wake.js:179`, `data/encounters/354-the-sweep.js:203`, `data/encounters/586-the-blank-page.js:323`, `systems/encounterDirector.js:3567` | — |
| `encounter:lootSweepCollected` | `ai/lootSweep.js:486` | — |
| `encounter:lootSweepDispatched` | `ai/lootSweep.js:288` | — |
| `encounter:lootSweepEnded` | `ai/lootSweep.js:319` | — |
| `encounter:namedCaptainBound` | `systems/missionSpawningOps.js:1223` | `systems/encounterDirector.js:389` |
| `encounter:namedCaptainDefeated` | `systems/encounterDirector.js:3092`, `systems/encounterScripts.js:3958` | — |
| `encounter:patrolIntervened` | `systems/encounterDirector.js:3527` | — |
| `encounter:predationCleared` | `systems/encounterScripts.js:1327` | — |
| `encounter:predationEngaged` | `systems/encounterScripts.js:1244`, `systems/encounterScripts.js:1312` | `render/authoredMotion.js:1303` |
| `encounter:predationTelegraph` | — | `render/authoredMotion.js:1320` |
| `encounter:receipt` | `systems/encounterDirector.js:2838` | `ui/recoveryEncounterPrompt.js:499` |
| `encounter:resolved` | `features/industrialDisasters/presentation.js:113`, `systems/encounterDirector.js:2816`, `systems/encounterDirector.js:2871`, `systems/survivalArena.js:1798` | `audio/audioSystem.js:3528`, `data/encounters/362-the-salvage-watch.js:80`, `data/encounters/367-the-salvage-tail.js:130`, `data/encounters/8305-countersign.js:163`, `features/towjaw/runtime.js:279`, `systems/aftermathWrecks.js:1364`, `systems/claims.js:393`, `systems/claims.js:394`, `systems/encounterDirector.js:428`, `systems/encounterDirector.js:433`, `systems/missions.js:1097`, `systems/story.js:171`, `systems/terrainAnchors.js:127`, `systems/traffic.js:1985`, `systems/traffic.js:2121`, `systems/uniqueLootAbilities.js:160`, `testing/bots/adventureRoute.js:116`, `ui/encounterChoicePrompt.js:198` |
| `encounter:scarcityRumor` | `systems/encounterDirector.js:1077` | — |
| `encounter:spawned` | `systems/encounterDirector.js:2014` | `systems/uniqueLootAbilities.js:159` |
| `encounter:stale` | `systems/encounterDirector.js:654` | — |
| `encounter:telegraph` | `systems/encounterDirector.js:1985`, `systems/survivalArena.js:1690` | `audio/audioSystem.js:3527`, `render/authoredMotion.js:1315`, `systems/onboarding.js:696`, `systems/survivalResults.js:645`, `systems/terrainAnchors.js:126`, `systems/world.js:915` |
| `encounter:voice` | `systems/encounterDirector.js:2670` | — |
| `encounter:waitStarted` | `data/encounters/367-the-salvage-tail.js:96`, `data/encounters/367-the-salvage-tail.js:263`, `systems/e1EncounterRuntime.js:499` | `ui/encounterChoicePrompt.js:199` |
| `encounter:winnerHostile` | `systems/e1EncounterRuntime.js:458` | `systems/story.js:186` |
| `endgame:archive` | `systems/story.js:250`, `systems/story.js:1179` | `ui/screens/codex.js:1375` |
| `endgame:chosen` | `systems/story.js:1167` | `systems/routeFollower.js:425`, `systems/traffic.js:1952`, `ui/screens/missionLog.js:2907` |
| `endgame:confirmRequired` | `systems/story.js:1050` | `ui/screens/missionLog.js:2906` |
| `endgame:eligibility` | `systems/story.js:861` | `ui/screens/missionLog.js:2905` |
| `endgame:finaleCompleted` | `systems/story.js:937` | — |
| `endgame:finaleReady` | `systems/story.js:1176` | — |
| `endgame:ineligible` | `systems/story.js:947`, `systems/story.js:1004`, `systems/story.js:1030`, `systems/story.js:1097` | — |
| `endgame:loopBack` | — | `systems/story.js:258` |
| `endgame:promptChoiceC` | `systems/story.js:1015` | — |
| `endgame:promptChoiceD` | `systems/story.js:973` | — |
| `endgame:promptSandbox` | `systems/story.js:872` | — |
| `endgame:pullCompleted` | `systems/claims.js:3289` | `systems/factions.js:628` |
| `endgame:sandboxContinued` | `systems/story.js:1161` | `ui/screens/missionLog.js:2908` |
| `entity:destroyed` | `core/newGameBoot.js:237`, `main.js:1483`, `save/saveSystem.js:9604`, `systems/survivorPod.js:434`, `systems/trafficTugOps.js:281` | `audio/audioSystem.js:3249`, `audio/audioSystem.js:3275`, `combat/kernel.js:211`, `core/physics.js:287`, `data/encounters/362-the-salvage-watch.js:196`, `features/breakwaterSpur/runtime.js:74`, `render/authoredMotion.js:1301`, `render/vfx.js:2889`, `runtime/laneSimulationService.js:1272`, `runtime/laneSimulationService.js:1383`, `runtime/laneSimulationService.js:3102`, `systems/aiEncounter.js:133`, `systems/asteroidFormations.js:140`, `systems/asteroidSites.js:1123`, `systems/automation.js:608`, `systems/cloak.js:118`, `systems/collisionConsequences.js:217`, `systems/combatOutcome.js:285`, `systems/encounterDirector.js:375`, `systems/environmentalMachinery.js:329`, `systems/gateControlDirector.js:77`, `systems/heistFacilities.js:325`, `systems/lawSecurity.js:424`, `systems/missions.js:1174`, `systems/missions.js:1361`, `systems/missions.js:1365`, `systems/npcJobsRuntime.js:1268`, `systems/plants/snaggedPod.js:115`, `systems/plants/someonesCourse.js:126`, `systems/presentationOrchestrator.js:188`, `systems/scramblePlant.js:121`, `systems/spawnBudget.js:75`, `systems/stationSideEventDirector.js:104`, `systems/survivalWave.js:320`, `systems/swarmArena.js:999`, `systems/swarmDrops.js:86`, `systems/swarmFortify.js:194`, `systems/swarmSupply.js:120`, `systems/traffic.js:1981`, `systems/traffic.js:2014`, `systems/traffic.js:2018`, `systems/traffic.js:2025`, `systems/world.js:859`, `systems/world.js:860`, `ui/prompts/bulkHaulTag.js:149` |
| `entity:destroyedBatch` | — | `core/hitchRecorder.js:745`, `systems/aftermathWrecks.js:1341` |
| `entity:kill` | `systems/tallyho.js:970` | `core/coreSystem.js:735` |
| `entity:killed` | `combat/damage.js:944`, `combat/kernel.js:122`, `systems/combat.js:1005`, `systems/tallyho.js:972` | `audio/audioSystem.js:3274`, `combat/chainKills.js:88`, `features/breakwaterSpur/runtime.js:73`, `features/towjaw/runtime.js:274`, `render/authoredMotion.js:1300`, `render/shipMicroMotion.js:1840`, `render/timeBeats.js:47`, `render/vfx.js:2826`, `render/vfx.js:2869`, `render/vfx.js:2883`, `systems/aftermathWrecks.js:1339`, `systems/asteroidSites.js:1102`, `systems/cloak.js:123`, `systems/combatOutcome.js:279`, `systems/crew.js:99`, `systems/dyingHull.js:175`, `systems/economy.js:1781`, `systems/economy.js:1784`, `systems/encounterDirector.js:376`, `systems/environmentalMachinery.js:332`, `systems/faction_archive.js:620`, `systems/faction_choir.js:520`, `systems/faction_frontier.js:500`, `systems/faction_helix.js:529`, `systems/faction_meridian.js:385`, `systems/faction_pitborn.js:646`, `systems/faction_understory.js:722`, `systems/faction_vael.js:477`, `systems/factions.js:471`, `systems/factions.js:536`, `systems/factions.js:549`, `systems/gamepad.js:1306`, `systems/impoundGrudge.js:397`, `systems/impulseCharges.js:275`, `systems/killReplay.js:366`, `systems/lawSecurity.js:423`, `systems/lawSecurity.js:435`, `systems/lawSecurity.js:436`, `systems/lootShards.js:705`, `systems/lossLedger.js:460`, `systems/mining.js:310`, `systems/missions.js:1167`, `systems/missions.js:1360`, `systems/missions.js:1364`, `systems/npcJobsRuntime.js:1260`, `systems/onboarding.js:727`, `systems/onboarding.js:728`, `systems/onboarding.js:784`, `systems/pirateDisguise.js:439`, `systems/plants/theOtherName.js:92`, `systems/plants/twoNames.js:99`, `systems/presentationOrchestrator.js:187`, `systems/rockCore.js:107`, `systems/rubberneckers.js:97`, `systems/scramblePlant.js:120`, `systems/sectorSim.js:145`, `systems/surrenderRecovery.js:101`, `systems/survivalResults.js:625`, `systems/survivalRun.js:161`, `systems/survivalWave.js:321`, `systems/survivorPod.js:743`, `systems/swarmChain.js:173`, `systems/swarmDrops.js:79`, `systems/swarmElites.js:177`, `systems/swarmJuice.js:234`, `systems/swarmLegendaries.js:116`, `systems/swarmSupply.js:112`, `systems/telekinesis.js:148`, `systems/titles.js:600`, `systems/traffic.js:1978`, `systems/traffic.js:2013`, `systems/wingMorale.js:201`, `systems/wingmen.js:137`, `systems/world.js:919`, `testing/playerTruth/reader.js:415`, `ui/killFeed.js:390`, `ui/stuntCallout.js:1001`, `ui/survivalHud.js:648`, `ui/swarmTeaching.js:742`, `world/adventureXp.js:84` |
| `entity:retired` | `systems/plants/pl100TheSeedling.js:92`, `systems/plants/pl13NumberStation.js:115`, `systems/plants/pl19BellsTwin.js:103`, `systems/plants/pl24LeakingContainer.js:106`, `systems/plants/pl27RejectedPlates.js:68`, `systems/plants/pl32MailbagChutes.js:95`, `systems/plants/pl36EscapePod.js:88`, `systems/plants/pl36EscapePod.js:118`, `systems/plants/pl39HoldThis.js:120`, `systems/plants/pl39HoldThis.js:133`, `systems/plants/pl39HoldThis.js:149`, `systems/plants/pl44HeavyTrapPod.js:87`, `systems/plants/pl46WreckArgument.js:117`, `systems/plants/pl50LostDrone.js:105`, `systems/plants/pl62TheJanitor.js:88`, `systems/plants/pl64TheHeckler.js:113`, `systems/plants/pl66RedBarrels.js:119`, `systems/plants/pl70HadEnough.js:129`, `systems/plants/pl73RibStreetBall.js:80`, `systems/plants/pl74PaintPod.js:77`, `systems/plants/pl82VigilLight.js:95` | — |
| `entity:spawnRequest` | `data/scanReveal.js:537`, `systems/salvageActions.js:270`, `systems/salvageActions.js:511` | `core/coreSystem.js:739` |
| `entity:spawned` | `core/coreSystem.js:450`, `core/coreSystem.js:531` | `audio/audioSystem.js:3273`, `combat/kernel.js:205`, `core/entityQuery.js:839`, `render/asteroidMotionPresentation.js:540`, `render/ordnanceMotionPresentation.js:313`, `render/pickupMotionPresentation.js:270`, `render/shipMicroMotion.js:1841`, `render/vfx.js:2895`, `render/vfx.js:2900`, `runtime/laneSimulationService.js:1271`, `runtime/laneSimulationService.js:1382`, `runtime/laneSimulationService.js:3055`, `runtime/laneSimulationService.js:3101`, `systems/ceresAnchorWinching.js:281`, `systems/ceresNinthMouth.js:357`, `systems/collisionConsequences.js:216`, `systems/combatOutcome.js:284`, `systems/factionPresence.js:518`, `systems/faction_understory.js:721`, `systems/fields.js:546`, `systems/flybyFocus.js:312`, `systems/foundryPlateTheft.js:149`, `systems/lawSecurity.js:422`, `systems/lossLedger.js:458`, `systems/npcJobsRuntime.js:1234`, `systems/plants/litter.js:72`, `systems/salvageActions.js:130`, `systems/scanReveal.js:68`, `systems/survivalSwarm.js:217`, `systems/swarmDrops.js:84`, `systems/swarmElites.js:176`, `systems/swarmFortify.js:195`, `systems/swarmSupply.js:118`, `systems/titles.js:601`, `systems/uniqueLootAbilities.js:162`, `testing/playerTruth/impulseObserver.js:123` |
| `entity:spawnedBatch` | — | `core/hitchRecorder.js:744`, `systems/aiEncounter.js:132` |
| `environment:detonated` | `systems/missionStoryOps.js:2420` | `render/vfx.js:2950` |
| `environment:fractured` | — | `systems/sectorSim.js:161` |
| `environmentalMachinery:ensureAnvil` | `systems/environmentalMachinery.js:646`, `systems/environmentalMachinery.js:1575` | `systems/terrainAnchors.js:128` |
| `environmentalMachinery:ensureAperturePlug` | `systems/environmentalMachinery.js:1158` | `systems/terrainAnchors.js:132` |
| `environmentalMachinery:ensureReef` | `systems/environmentalMachinery.js:1468` | `systems/terrainAnchors.js:130` |
| `environmentalMachinery:phaseChanged` | `systems/environmentalMachinery.js:1683` | `data/hazardLanguage.js:177` |
| `environmentalMachinery:releaseAperturePlug` | `systems/environmentalMachinery.js:1170` | `systems/terrainAnchors.js:134` |
| `episode:cleared` | `systems/adventureEpisodes.js:249` | `systems/missions.js:952`, `systems/runSession.js:311` |
| `episode:spawned` | `systems/adventureEpisodes.js:218` | — |
| `erisChoir:drinkReceipt` | `systems/special500Sommelier.js:140` | — |
| `escalation:arrived` | `systems/encounterDirector.js:694` | — |
| `escalation:seeded` | `systems/encounterDirector.js:681` | — |
| `faction:aggro` | `systems/e1EncounterRuntime.js:138`, `systems/e1EncounterRuntime.js:342`, `systems/factions.js:848`, `systems/factions.js:931`, `systems/factions.js:1343` | `systems/heat.js:405` |
| `faction:bribe` | `data/encounters/1208-the-vetting.js:277`, `ui/screens/footprint.js:1668` | `systems/factions.js:449` |
| `faction:repChanged` | `systems/factions.js:844`, `systems/factions.js:926`, `systems/factions.js:1339` | `audio/audioSystem.js:3596`, `runtime/laneSimulationService.js:2152`, `systems/factionPresence.js:522`, `systems/missions.js:965`, `ui/station/screens/factions.js:466` |
| `faction:repDelta` | `features/industrialDisasters/runtime.js:442`, `missions/tenderHaul.js:513`, `missions/tenderHaul.js:553`, `systems/borrowedSun.js:629`, `systems/choirReliefBerth.js:427`, `systems/choirReliefBerth.js:461`, `systems/choirReliefBerth.js:482`, `systems/claims.js:2005`, `systems/economy.js:4574`, `systems/economy.js:5399`, `systems/economy.js:5782`, `systems/encounterDirector.js:2889`, `systems/faction_archive.js:768`, `systems/faction_archive.js:803`, `systems/faction_archive.js:1601`, `systems/faction_archive.js:1628`, `systems/faction_choir.js:962`, `systems/faction_choir.js:999`, `systems/faction_choir.js:1061`, `systems/faction_choir.js:1130`, `systems/faction_choir.js:1134`, `systems/faction_choir.js:1139`, `systems/faction_choir.js:1200`, `systems/faction_choir.js:1228`, `systems/faction_choir.js:1434`, `systems/faction_choir.js:1644`, `systems/faction_frontier.js:1535`, `systems/faction_helix.js:639`, `systems/faction_meridian.js:448`, `systems/faction_pitborn.js:700`, `systems/faction_understory.js:1253`, `systems/faction_understory.js:1356`, `systems/faction_vael.js:591`, `systems/faction_vael.js:999`, `systems/faction_verge.js:760`, `systems/faction_verge.js:779`, `systems/faction_verge.js:905`, `systems/faction_verge.js:1116`, `systems/faction_verge.js:1134`, `systems/faction_verge.js:1413`, `systems/faction_verge.js:1463`, `systems/faction_verge.js:1552`, `systems/faction_verge.js:1579`, `systems/faction_verge.js:1622`, `systems/faction_verge.js:1674`, `systems/fenceDesk.js:268`, `systems/gateThreeWeir.js:427`, `systems/gateThreeWeir.js:539`, `systems/gateThreeWeir.js:597`, `systems/gateThreeWeir.js:609`, `systems/gravedigger.js:591`, `systems/lamplighter.js:656`, `systems/missionStoryOps.js:2561`, `systems/missionStoryOps.js:2563`, `systems/missionStoryOps.js:2647`, `systems/missions.js:6296`, `systems/missions.js:6398`, `systems/moralTrap.js:320`, `systems/quill.js:703`, `systems/quill.js:903`, `systems/scavengerOccupationSwitch.js:762`, `systems/scavengerOccupationSwitch.js:767`, `systems/special500Confessional.js:266`, `systems/special500ForgeKaraoke.js:82`, `systems/special500Invoice.js:173`, `systems/special500Invoice.js:188`, `systems/special500Sommelier.js:97`, `systems/stuntGrammar.js:184`, `systems/stuntGrammar.js:192`, `systems/survivorPod.js:1693`, `systems/survivorPod.js:2083`, `systems/tallyho.js:647`, `systems/uniqueWrecks.js:2018`, `systems/uniqueWrecks.js:2145`, `systems/world.js:5781`, `systems/world.js:8636`, `systems/world.js:8870` | `systems/factions.js:421` |
| `faction:repSpillover` | `systems/factions.js:924` | — |
| `faction:tradePosture` | `systems/e1EncounterRuntime.js:126`, `systems/e1EncounterRuntime.js:130`, `systems/e1EncounterRuntime.js:140` | `systems/factions.js:441` |
| `factionPresence:administrativeRouting` | `systems/factionPresence.js:1827` | — |
| `factionPresence:archiveEvidenceRead` | `systems/factionPresence.js:1482` | `systems/story.js:299` |
| `factionPresence:berthGreeting` | `systems/factionPresence.js:1019` | — |
| `factionPresence:berthReturned` | `systems/factionPresence.js:996` | — |
| `factionPresence:berthRobbed` | `systems/factionPresence.js:982` | — |
| `factionPresence:boardingPhase` | `systems/factionPresence.js:1739` | `ui/uiRoot.js:644` |
| `factionPresence:conduct` | `systems/factionPresence.js:793`, `systems/factionPresence.js:900` | — |
| `factionPresence:fulfillmentProvoked` | `systems/factionPresence.js:1316` | — |
| `factionPresence:service` | `systems/factionPresence.js:1421` | — |
| `factionPresence:serviceAction` | `systems/factionPresence.js:1552` | — |
| `factionPresence:spawned` | `systems/factionPresence.js:769`, `systems/factionPresence.js:940`, `systems/factionPresence.js:1132` | — |
| `feat:earned` | — | `systems/swarmJuice.js:266` |
| `fence:routeLegDue` | — | `systems/economyContracts.js:260` |
| `fence:scrubAsk` | — | `systems/fenceDesk.js:62` |
| `field:depletedChanged` | `systems/fieldDepletion.js:841` | `systems/world.js:847` |
| `field:opportunity` | `systems/world.js:6581` | — |
| `field:regrown` | `systems/world.js:6510` | `systems/presentationOrchestrator.js:233` |
| `field:richSeamMissed` | `systems/fieldDepletion.js:769`, `systems/traffic.js:2547`, `systems/trafficCausalChainOps.js:2708` | `systems/presentationOrchestrator.js:234` |
| `field:richSeamOpened` | `systems/heliosClaimOpening.js:159`, `systems/trafficCausalChainOps.js:535` | `systems/traffic.js:1971` |
| `field:richSeamVisible` | `systems/heliosClaimOpening.js:148` | `systems/presentationOrchestrator.js:201` |
| `field:richSeamWorked` | `systems/mining.js:1312`, `systems/trafficRecoveryOps.js:698` | `systems/traffic.js:1972` |
| `field:slotRestocked` | `systems/world.js:3746` | — |
| `fieldDepletion:changed` | `systems/fieldDepletion.js:840` | `systems/npcJobsRuntime.js:1276`, `systems/presentationOrchestrator.js:232` |
| `fields:anchorRegistered` | `systems/fields.js:1158` | `audio/audioSystem.js:3867`, `render/forceLanguage/fieldForcePresentation.js:62` |
| `fields:cleared` | `systems/fields.js:2051` | `audio/fieldAudio.js:313`, `render/forceLanguage/fieldForcePresentation.js:63` |
| `fields:clusterDetonate` | `systems/fields.js:2916` | `systems/presentationOrchestrator.js:295` |
| `fields:coneToggled` | `systems/fields.js:1684`, `systems/fields.js:1694`, `systems/fields.js:1809`, `systems/fields.js:1824` | `systems/onboarding.js:775` |
| `fields:deployDenied` | `systems/fields.js:1511` | — |
| `fields:deployed` | `systems/fields.js:778`, `systems/fields.js:870`, `systems/fields.js:1603`, `systems/fields.js:1681`, `systems/fields.js:1800`, `systems/fields.js:1905` | `audio/audioSystem.js:3868`, `render/vfx.js:2986`, `systems/fields.js:547`, `systems/onboarding.js:774`, `ui/swarmTeaching.js:772` |
| `fields:ended` | `systems/fields.js:1177`, `systems/fields.js:1200`, `systems/fields.js:1264`, `systems/fields.js:1823`, `systems/fields.js:1848`, `systems/fields.js:1984` | `audio/fieldAudio.js:310` |
| `fields:hitchCut` | `systems/fields.js:816` | — |
| `fields:hitchLatched` | `systems/fields.js:804` | — |
| `fields:plowCaptured` | `systems/plow.js:208` | `systems/rockCore.js:119` |
| `fields:plowDropped` | `systems/fields.js:1691`, `systems/plow.js:156` | — |
| `fields:plowLaunched` | `systems/plow.js:255` | `render/vfx.js:2996` |
| `fields:pullMarked` | `systems/fields.js:1646` | — |
| `fields:specialistDisrupt` | `systems/fields.js:687` | `audio/fieldAudio.js:314` |
| `fields:thermalCreated` | `systems/fields.js:2096` | — |
| `fields:thermalHit` | `core/fields/thermalFields.js:37` | — |
| `firsthour:milestone` | `systems/onboarding.js:2050` | `audio/audioSystem.js:3860`, `testing/playerTruth/reader.js:410` |
| `firsthour:sentence` | `systems/onboarding.js:3176` | — |
| `firsthour:sentenceOffer` | `systems/onboarding.js:3157` | — |
| `firsthour:sentencePresented` | `ui/station/stationApp.js:1247` | `systems/onboarding.js:740` |
| `flight:modeChanged` | `systems/flightV3.js:1227` | — |
| `flight:racePrecision` | `systems/missions.js:4497` | `systems/flightV3.js:237` |
| `flight:sweptHull` | `systems/flightV3.js:1126` | — |
| `flybyFocus:cancel` | `systems/flybyFocus.js:388` | `render/cameraDirector.js:1981` |
| `flybyFocus:end` | `systems/flybyFocus.js:389` | `render/cameraDirector.js:1980` |
| `flybyFocus:start` | `systems/flybyFocus.js:522` | — |
| `formation:discovered` | `systems/asteroidFormations.js:329` | — |
| `foundry:billetReclaimed` | — | `audio/audioSystem.js:3633` |
| `foundry:craneDrop` | — | `audio/audioSystem.js:3630` |
| `foundry:craneLoad` | — | `audio/audioSystem.js:3632` |
| `foundry:craneWarning` | — | `audio/audioSystem.js:3629` |
| `foundry:gate` | `systems/foundryGate.js:48` | `audio/audioSystem.js:3619` |
| `freight:arrival` | `systems/trafficEscortOps.js:273` | `render/authoredMotion.js:1311`, `systems/economy.js:1777`, `systems/traffic.js:2027` |
| `freight:cargoSpilled` | `systems/encounterScripts.js:2229`, `systems/encounterScripts.js:2522`, `systems/trafficRoleOps.js:543` | `systems/economy.js:1712`, `systems/encounterDirector.js:447`, `systems/lootShards.js:708`, `systems/plants/sweepingLine.js:121`, `systems/presentationOrchestrator.js:308`, `systems/scramblePlant.js:118`, `systems/sectorSim.js:152`, `systems/traffic.js:2011`, `systems/traffic.js:2016`, `systems/traffic.js:2021`, `systems/traffic.js:2023` |
| `freight:clear` | — | `render/vfx.js:2834` |
| `freight:custodyChanged` | `systems/cargoCustody.js:50`, `systems/encounterScripts.js:2062` | `render/authoredMotion.js:1310`, `systems/aftermathWrecks.js:1366` |
| `freight:custodyRebound` | `systems/encounterDirector.js:912` | — |
| `freight:custodyReceipt` | `systems/encounterScripts.js:2119`, `systems/encounterScripts.js:2141` | — |
| `freight:departed` | — | `systems/survivalWave.js:326` |
| `freight:gratitudeGift` | `systems/missions.js:4692` | — |
| `freight:lootSweepStarted` | `systems/encounterScripts.js:1785` | — |
| `freight:loss` | `systems/encounterDirector.js:2951`, `systems/trafficCausalChainOps.js:2801`, `systems/trafficRecoveryOps.js:335` | `systems/claims.js:400`, `systems/economy.js:1778`, `systems/encounterDirector.js:448`, `systems/sectorSim.js:151` |
| `freight:manifestRemaining` | `systems/encounterScripts.js:2063` | `systems/surrenderRecovery.js:102` |
| `freight:raiderEscaped` | `systems/encounterScripts.js:2678` | — |
| `freight:recovery` | — | `systems/encounterDirector.js:387`, `systems/traffic.js:2003` |
| `freight:recoveryAbandoned` | — | `systems/encounterDirector.js:388`, `systems/traffic.js:2004` |
| `freight:reverseRequested` | `systems/swarmCourseTwists.js:593` | `systems/freightLane.js:646` |
| `freight:rushRequested` | `systems/swarmCourseTwists.js:318` | `systems/freightLane.js:647` |
| `freight:sweeperEscaped` | `systems/encounterScripts.js:1946` | — |
| `freight:warning` | — | `render/vfx.js:2833` |
| `frontier:barnRetry` | `systems/faction_frontier.js:1372` | `systems/missions.js:999` |
| `frontier:debtLapsed` | `systems/faction_frontier.js:1957` | — |
| `frontier:debtPosted` | `systems/faction_frontier.js:1890` | — |
| `frontier:debtSettled` | `systems/faction_frontier.js:1937` | — |
| `frontier:deed` | `systems/faction_frontier.js:1510` | — |
| `frontier:defenseCalled` | `systems/faction_frontier.js:2302` | — |
| `frontier:defenseCleared` | `systems/faction_frontier.js:2310` | — |
| `frontier:defenseFailed` | `systems/faction_frontier.js:2331` | — |
| `frontier:disputeJumped` | `systems/faction_frontier.js:2145` | — |
| `frontier:disputeLapsed` | `systems/faction_frontier.js:2150` | — |
| `frontier:disputePosted` | `systems/faction_frontier.js:2008` | — |
| `frontier:disputeSettled` | `systems/faction_frontier.js:2117` | — |
| `frontier:homesteadLost` | `systems/faction_frontier.js:2340` | — |
| `frontier:homesteadRaised` | — | `systems/missions.js:1000` |
| `frontier:jobTier` | `systems/faction_frontier.js:1515` | — |
| `frontier:justiceFiled` | `systems/faction_frontier.js:1548` | — |
| `frontier:leadPosted` | `systems/faction_frontier.js:1759` | — |
| `frontier:leadSoured` | `systems/faction_frontier.js:1774` | — |
| `frontier:leadVerified` | `systems/faction_frontier.js:1795` | — |
| `frontier:missionAttemptLost` | `systems/faction_frontier.js:775`, `systems/faction_frontier.js:1074` | `systems/missions.js:1001` |
| `frontier:missionAttemptStarted` | `systems/faction_frontier.js:608` | — |
| `frontier:missionAttemptUnavailable` | `systems/faction_frontier.js:598` | `systems/missions.js:1002` |
| `frontier:moduleRestocked` | `systems/faction_frontier.js:1258` | — |
| `frontier:moduleSnapped` | `systems/faction_frontier.js:1307` | `systems/missions.js:998` |
| `frontier:raidSpawned` | `systems/faction_frontier.js:2196` | — |
| `frontier:raiderRepelled` | `systems/faction_frontier.js:2512`, `systems/faction_frontier.js:2530` | — |
| `frontier:sitePlanted` | `systems/faction_frontier.js:886`, `systems/faction_frontier.js:1191` | `systems/missions.js:997` |
| `frontier:steadStruck` | `systems/faction_frontier.js:2273` | — |
| `frontier:supplyDelivered` | `systems/faction_frontier.js:1621`, `systems/faction_frontier.js:1720` | — |
| `frontier:supplyRunAsked` | `systems/faction_frontier.js:1697`, `systems/faction_frontier.js:2269` | — |
| `frontier:trafficTick` | `systems/faction_frontier.js:1691` | — |
| `frontier:vendettaLapsed` | `systems/faction_frontier.js:2432` | — |
| `frontier:vendettaPaid` | `systems/faction_frontier.js:2491` | — |
| `frontier:vendettaPosted` | `systems/faction_frontier.js:2410` | — |
| `frontier:welded` | `systems/faction_frontier.js:2616` | — |
| `frontierRumor:acquired` | `systems/world.js:5885` | — |
| `frontierRumor:blackMarketAccess` | `systems/world.js:9107` | — |
| `frontierRumor:contacted` | `systems/world.js:8997` | — |
| `frontierRumor:resolved` | `systems/world.js:5902` | — |
| `fuel:changed` | `features/salvageTender/services.js:189`, `systems/economy.js:5017`, `systems/economy.js:5193`, `systems/economy.js:5210`, `systems/stationServices.js:597`, `systems/stationServices.js:722`, `systems/stationServices.js:816`, `systems/world.js:8173`, `systems/world.js:8181` | — |
| `fuel:crackCell` | `ui/cargoBag.js:320` | `systems/world.js:840` |
| `fuel:empty` | `systems/world.js:8174` | `audio/audioSystem.js:3558`, `systems/economy.js:1828`, `ui/alerts.js:824` |
| `fulfillment:boardingDocked` | `systems/faction_fulfillment.js:355` | — |
| `fulfillment:boardingFlung` | `systems/faction_fulfillment.js:342` | — |
| `fulfillment:cargoFiled` | `systems/faction_fulfillment.js:394` | — |
| `fulfillment:derailed` | `systems/faction_fulfillment.js:260` | — |
| `fulfillment:hitchhike` | `systems/faction_fulfillment.js:323` | — |
| `fulfillment:orderOneClosed` | `systems/faction_fulfillment.js:428` | — |
| `fulfillment:rerailed` | `systems/faction_fulfillment.js:271` | — |
| `fulfillment:trainSpawned` | `systems/faction_fulfillment.js:502` | — |
| `furnace:fed` | `systems/furnaceIntake.js:172` | `systems/missions.js:1109` |
| `game:embarkSpeculation` | `ui/sandbox/sandboxSetup.js:459`, `ui/screens/gameOver.js:575`, `ui/screens/newGame.js:999` | — |
| `game:exitToMenu` | `ui/loadingPresenter.js:1415`, `ui/screens/crucible.js:3935`, `ui/screens/gameOver.js:603`, `ui/screens/pause.js:1375` | `audio/audioSystem.js:3997`, `core/gameStartRecovery.js:101`, `core/gameStartRecovery.js:218`, `main.js:757`, `main.js:793`, `runtime/workerContinueTransition.js:7`, `save/saveSystem.js:707`, `systems/missions.js:1336`, `systems/runSession.js:324`, `systems/swarmFortify.js:197`, `ui/confirm.js:394`, `ui/hud.js:5893`, `ui/loadingPresenter.js:1523`, `ui/sandbox/sandboxSetup.js:738`, `ui/screens/crucibleLabControls.js:401`, `ui/survivalHud.js:704`, `ui/swarmTeaching.js:847`, `ui/uiRoot.js:1716` |
| `game:load` | `main.js:1221`, `ui/input.js:790`, `ui/input.js:1120`, `ui/screens/mainMenu.js:1017`, `ui/screens/saveLoad.js:1965`, `ui/screens/saveLoad.js:2062` | `core/gameStartRecovery.js:49`, `core/gameStartRecovery.js:219`, `main.js:970`, `save/saveSystem.js:494`, `systems/scanner.js:1173`, `ui/loadingPresenter.js:1522`, `ui/loadingPresenter.js:1577`, `ui/promptDeck.js:1398` |
| `game:loadingProgress` | `main.js:297`, `main.js:539`, `main.js:587`, `main.js:740`, `main.js:1422`, `main.js:1519`, `main.js:1618`, `main.js:1645`, `main.js:1678`, `main.js:1689`, `main.js:1717`, `main.js:1893`, `runtime/laneSimulationService.js:2963`, `save/saveSystem.js:7957`, `ui/screens/mainMenu.js:156` | `ui/gameGraphWaves.js:216`, `ui/loadingPresenter.js:1469`, `ui/screens/newGame.js:932`, `ui/screens/saveLoad.js:1284` |
| `game:new` | `main.js:1131`, `main.js:1228`, `systems/devSectorJump.js:43`, `ui/physicsVenues.js:28`, `ui/sandbox/sandboxSetup.js:475`, `ui/screens/gameOver.js:590`, `ui/screens/newGame.js:1091`, `ui/screens/raceBoard.js:68` | `audio/audioSystem.js:3992`, `audio/bombAudio.js:688`, `audio/fieldAudio.js:317`, `core/coreSystem.js:759`, `core/gameStartRecovery.js:48`, `core/gameStartRecovery.js:217`, `features/breakwaterSpur/presentation.js:35`, `features/stormChase/runtime.js:638`, `main.js:694`, `render/feel.js:987`, `render/vfx.js:2913`, `render/vfx.js:2924`, `save/saveSystem.js:614`, `sim/killcamTape.js:471`, `systems/aftermathWrecks.js:1374`, `systems/aiEncounter.js:137`, `systems/bombs.js:692`, `systems/cloak.js:113`, `systems/combatOutcome.js:291`, `systems/countermeasures.js:218`, `systems/difficultyDirector.js:160`, `systems/dockingCorridor.js:84`, `systems/encounterDirector.js:373`, `systems/environmentalMachinery.js:335`, `systems/faction_frontier.js:512`, `systems/faction_helix.js:542`, `systems/fields.js:528`, `systems/impulseCharges.js:280`, `systems/killReplay.js:354`, `systems/massSeed.js:266`, `systems/massSeed.js:269`, `systems/masslineSnares.js:138`, `systems/masslineTelemetry.js:125`, `systems/mines.js:125`, `systems/mining.js:331`, `systems/planetRuntime.js:211`, `systems/presentationOrchestrator.js:297`, `systems/reactiveMatter.js:595`, `systems/rockCore.js:108`, `systems/salvageActions.js:137`, `systems/scanner.js:1172`, `systems/scissorwake.js:95`, `systems/shieldPylons.js:250`, `systems/ships.js:2053`, `systems/special500Spectacle.js:206`, `systems/surrenderRecovery.js:108`, `systems/survivorPod.js:739`, `systems/swarmFortify.js:196`, `systems/swarmLegendaries.js:128`, `systems/tetherGameplay.js:308`, `systems/titles.js:603`, `systems/tumbleStates.js:154`, `ui/aftermathChoicePrompt.js:116`, `ui/capitalBossOverlayMount.js:741`, `ui/hudLayout.js:124`, `ui/loadingPresenter.js:1521`, `ui/loadingPresenter.js:1567`, `ui/moralTrapPrompt.js:44`, `ui/promptDeck.js:1397`, `ui/screens/crucibleLabControls.js:395`, `ui/swarmTeaching.js:853`, `ui/uiRoot.js:1023`, `ui/uiRoot.js:1720`, `ui/voiceArbiter.js:535`, `ui/wreckChoicePrompt.js:68` |
| `game:newGame` | `core/newGameBoot.js:281` | `audio/audioSystem.js:3993`, `audio/bombAudio.js:689`, `audio/fieldAudio.js:318`, `core/coreSystem.js:760`, `core/physics.js:281`, `features/derelictExpedition/runtime.js:153`, `render/npcJobSignatureVfx.js:899`, `render/shipMicroMotion.js:1844`, `render/vfx.js:2753`, `render/vfx.js:2914`, `render/vfx.js:2925`, `runtime/laneSimulationService.js:1276`, `save/saveSystem.js:621`, `systems/aftermathWrecks.js:1375`, `systems/bombs.js:695`, `systems/cloak.js:114`, `systems/collisionConsequences.js:225`, `systems/combatOutcome.js:298`, `systems/countermeasures.js:219`, `systems/difficultyDirector.js:161`, `systems/faction_frontier.js:513`, `systems/faction_helix.js:543`, `systems/fieldDepletion.js:757`, `systems/fields.js:531`, `systems/fragileCargo.js:420`, `systems/lossInvestigation.js:131`, `systems/lossLedger.js:463`, `systems/masslineTelemetry.js:126`, `systems/moistureLoss.js:85`, `systems/onboarding.js:643`, `systems/plants/orphanWreck.js:104`, `systems/plants/snaggedPod.js:118`, `systems/salvageActions.js:138`, `systems/scanReveal.js:67`, `systems/survivorPod.js:738`, `systems/tumbleStates.js:155`, `systems/wingMorale.js:203`, `ui/cargoConscience.js:147`, `ui/uiRoot.js:1083`, `world/adventureXp.js:152` |
| `game:over` | `systems/combat.js:958`, `systems/combat.js:1132` | `ui/confirm.js:393`, `ui/uiRoot.js:1677` |
| `game:retryStart` | `main.js:412`, `ui/loadingPresenter.js:1391` | `core/gameStartRecovery.js:68` |
| `game:save` | `ui/input.js:789`, `ui/input.js:1113`, `ui/saveFeedback.js:41`, `ui/screens/saveLoad.js:2101` | `save/saveSystem.js:474` |
| `game:scenePrepared` | `core/newGameBoot.js:358` | `systems/missions.js:1011`, `systems/onboarding.js:619`, `ui/loadingPresenter.js:1598`, `ui/sandbox/sandboxSetup.js:536` |
| `game:startFailed` | `core/gameStartRecovery.js:40`, `core/gameStartRecovery.js:90`, `main.js:1835`, `ui/loadingPresenter.js:915`, `ui/loadingPresenter.js:1552` | `core/gameStartRecovery.js:62`, `main.js:808`, `main.js:958`, `main.js:972`, `ui/loadingPresenter.js:1520`, `ui/sandbox/sandboxSetup.js:539`, `ui/sandbox/sandboxSetup.js:737`, `ui/screens/crucibleLabControls.js:397`, `ui/screens/newGame.js:931`, `ui/screens/saveLoad.js:1290`, `ui/swarmTeaching.js:848` |
| `game:started` | `main.js:1440`, `runtime/laneSimulationService.js:3282`, `testing/bots/harness.js:70` | `audio/audioSystem.js:3998`, `core/coreSystem.js:761`, `features/towjaw/runtime.js:288`, `main.js:680`, `render/vfx/hazardArcVfx.js:359`, `render/vfx/hazardFireVfx.js:361`, `render/vfx/hazardRadiationVfx.js:233`, `render/vfx/hazardShieldBellVfx.js:285`, `save/saveSystem.js:608`, `save/saveSystem.js:641`, `sim/killcamTape.js:470`, `systems/automation.js:647`, `systems/collisionConsequences.js:224`, `systems/combat.js:472`, `systems/economyContracts.js:254`, `systems/factionPresence.js:509`, `systems/faction_helix.js:544`, `systems/factions.js:418`, `systems/flightV3.js:256`, `systems/heat.js:425`, `systems/masslineSnares.js:139`, `systems/missions.js:947`, `systems/onboarding.js:642`, `systems/presentationAdapters.js:345`, `systems/presentationOrchestrator.js:298`, `systems/sectorSim.js:132`, `systems/ships.js:2246`, `systems/story.js:169`, `systems/surrenderRecovery.js:109`, `systems/survivalDraft.js:180`, `systems/survivalRecords.js:1351`, `systems/tetherGameplay.js:309`, `systems/wingmen.js:170`, `ui/alerts.js:711`, `ui/miningHud.js:277`, `ui/sandbox/sandboxSetup.js:531`, `ui/sandbox/sandboxSetup.js:730`, `ui/screens/crucibleLabControls.js:396`, `ui/uiRoot.js:1024`, `ui/uiRoot.js:1667`, `ui/uiRoot.js:1711`, `ui/uiRoot.js:1721` |
| `gamepad:connected` | `systems/gamepad.js:1687` | — |
| `gamepad:disconnected` | `systems/gamepad.js:1635` | `ui/input.js:1492` |
| `gate:range` | `core/physics.js:2075`, `core/physics.js:2079` | `render/authoredMotion.js:1338`, `systems/onboarding.js:846`, `systems/presentationOrchestrator.js:192`, `ui/alerts.js:692` |
| `gate:verdict` | `systems/gateControlDirector.js:144` | `render/infrastructureMotion.js:298` |
| `gateThree:bondLapsed` | `systems/gateThreeWeir.js:434` | — |
| `gateThree:bonded` | `systems/gateThreeWeir.js:652` | — |
| `gateThree:contested` | `systems/gateThreeWeir.js:602`, `systems/gateThreeWeir.js:614` | — |
| `gateThree:evaded` | `systems/gateThreeWeir.js:544` | — |
| `gateThree:inspection` | `systems/gateThreeWeir.js:694` | — |
| `gateThree:laneWeighed` | `systems/gateThreeWeir.js:491` | — |
| `gateThree:logged` | `systems/gateThreeWeir.js:548`, `systems/gateThreeWeir.js:672`, `systems/gateThreeWeir.js:742` | — |
| `gateThree:maintenance` | `systems/gateThreeWeir.js:413` | — |
| `gateThree:weighed` | `systems/gateThreeWeir.js:668`, `systems/gateThreeWeir.js:735` | — |
| `graffiti:show` | `data/encounters/366-the-counting-relay.js:102`, `data/encounters/366-the-counting-relay.js:112`, `systems/blindWelderRuntime.js:153`, `systems/e1EncounterRuntime.js:108`, `systems/e1EncounterRuntime.js:169`, `systems/e1EncounterRuntime.js:285`, `systems/e1EncounterRuntime.js:678`, `systems/historyWear.js:103`, `systems/missionStoryOps.js:3032`, `systems/special500DockLedger.js:158`, `systems/story.js:671`, `systems/story.js:688`, `systems/story.js:722`, `systems/story.js:1575`, `systems/story.js:1984`, `systems/story.js:1989`, `systems/story.js:2204`, `systems/uniqueWrecks.js:2024` | `systems/ships.js:2223`, `ui/comms.js:231`, `ui/screens/codex.js:1371` |
| `gratitude:parcel` | `world/gratitudeParcel.js:131` | — |
| `gravedigger:claimClosed` | `systems/gravedigger.js:896`, `systems/gravedigger.js:912`, `systems/gravedigger.js:935`, `systems/gravedigger.js:973` | — |
| `gravedigger:claimLapsed` | `systems/gravedigger.js:915` | — |
| `gravedigger:claimPosted` | `systems/gravedigger.js:879` | — |
| `gravedigger:claimRobbed` | `systems/gravedigger.js:976` | — |
| `gravedigger:claimYielded` | `systems/gravedigger.js:938` | — |
| `gravedigger:forgiven` | `systems/gravedigger.js:1059` | — |
| `gravedigger:graveDesecrated` | `systems/gravedigger.js:1323` | — |
| `gravedigger:graveNamed` | `systems/gravedigger.js:1209` | — |
| `gravedigger:grudged` | `systems/gravedigger.js:985` | — |
| `gravedigger:kinSlain` | `systems/gravedigger.js:1305` | — |
| `gravedigger:offering` | `systems/gravedigger.js:1079` | — |
| `gravedigger:pitRefused` | `systems/gravedigger.js:1387` | — |
| `gravedigger:portionPaid` | `systems/gravedigger.js:1070` | — |
| `gravedigger:standing` | `systems/gravedigger.js:1083` | — |
| `gravedigger:verdictFiled` | `systems/gravedigger.js:612` | — |
| `gravedigger:vigilBegun` | `systems/gravedigger.js:747` | — |
| `gravedigger:vigilDeparting` | `systems/gravedigger.js:790` | — |
| `gravedigger:vigilInbound` | `systems/gravedigger.js:722` | — |
| `gravedigger:vigilPosted` | `systems/gravedigger.js:687` | — |
| `gyre:absorbTick` | — | `systems/gamepad.js:1271` |
| `gyre:ballGrave` | — | `systems/gamepad.js:1250` |
| `gyre:beamOn` | — | `systems/gamepad.js:1209` |
| `gyre:caught` | — | `systems/gamepad.js:1251` |
| `gyre:dropped` | — | `systems/gamepad.js:1280` |
| `gyre:full` | — | `systems/gamepad.js:1248` |
| `gyre:fuseLow` | — | `systems/gamepad.js:1249` |
| `gyre:snagged` | — | `systems/gamepad.js:1210` |
| `gyre:strained` | — | `systems/gamepad.js:1295` |
| `gyre:thrown` | — | `systems/gamepad.js:1233` |
| `gyre:windup` | — | `systems/gamepad.js:1220` |
| `harasser:disengaged` | `systems/encounterDirector.js:3360` | — |
| `hazard:arcDischarge` | — | `audio/audioSystem.js:3715`, `render/vfx/hazardArcVfx.js:352` |
| `hazard:changed` | `systems/world.js:1197`, `systems/world.js:8040` | `ui/alerts.js:841` |
| `hazard:doseTick` | — | `render/vfx/hazardRadiationVfx.js:228`, `render/vfx/hazardShieldBellVfx.js:234` |
| `hazard:enter` | `systems/environmentalMachinery.js:1621`, `systems/world.js:7911` | `data/hazardLanguage.js:173`, `render/shipMicroMotion.js:1851`, `render/vfx.js:2942`, `ui/alerts.js:754` |
| `hazard:exit` | `systems/environmentalMachinery.js:1632`, `systems/world.js:7921` | `data/hazardLanguage.js:174`, `render/shipMicroMotion.js:1852`, `render/vfx.js:2943`, `ui/alerts.js:765` |
| `hazard:fireWake` | `combat/statuses.js:204` | `render/vfx/hazardFireVfx.js:335` |
| `hazard:totemHum` | — | `audio/audioSystem.js:3702` |
| `hazard:totemMode` | — | `render/vfx/hazardArcVfx.js:355`, `render/vfx/hazardFireVfx.js:352`, `render/vfx/hazardRadiationVfx.js:223`, `render/vfx/hazardShieldBellVfx.js:230` |
| `heat:add` | `systems/plants/heistVanesOwnHull.js:156`, `systems/plants/heistWarshipPourPlate.js:105`, `systems/plants/heistWholeString.js:113`, `systems/plants/jobBorrowedAccordingToYou.js:79` | `systems/heat.js:417` |
| `heat:changed` | `systems/heat.js:997` | `audio/audioSystem.js:3561`, `render/vfx.js:2921`, `systems/lawSecurity.js:442`, `systems/onboarding.js:787`, `systems/plants/pl92Clean.js:36`, `systems/titles.js:610` |
| `heat:clear` | — | `systems/heat.js:429` |
| `heat:scrubRequested` | `data/encounters/1212-the-clean-sheet.js:328`, `systems/fenceDesk.js:352` | `systems/heat.js:465` |
| `heat:searchLost` | `systems/plants/pl10Getaway.js:57` | — |
| `heist:capsuleLaunched` | `systems/heistFacilities.js:1058` | `systems/missions.js:1265` |
| `heist:capsuleResumed` | `systems/heistFacilities.js:1522` | — |
| `heist:captureFork` | `systems/heistFacilities.js:2061` | `systems/missions.js:1274` |
| `heist:counterweight` | `systems/heistFacilities.js:3202` | `systems/missions.js:1285` |
| `heist:counterweightSceneReceipt` | `systems/heistFacilities.js:3525`, `systems/heistFacilities.js:3533`, `systems/heistFacilities.js:3538`, `systems/heistFacilities.js:3560` | — |
| `heist:facilityCandidate` | `systems/heistFacilities.js:1948` | `systems/missions.js:1270` |
| `heist:launchCue` | `systems/heistFacilities.js:452`, `systems/heistFacilities.js:3897` | — |
| `heist:launchScheduleReceipt` | `systems/heistFacilities.js:592`, `systems/heistFacilities.js:601`, `systems/heistFacilities.js:605`, `systems/heistFacilities.js:619` | — |
| `heist:launchScheduleReleased` | `systems/heistFacilities.js:2510` | — |
| `heist:monitorScan` | `systems/heistFacilities.js:3854` | `systems/missions.js:1278` |
| `heist:observed` | `systems/heistFacilities.js:2721` | — |
| `heist:receiverAborted` | `systems/heistFacilities.js:2452` | — |
| `heist:receiverCommitted` | `systems/heistFacilities.js:2433` | `systems/npcJobsRuntime.js:1295` |
| `heist:receiverPrepared` | `systems/heistFacilities.js:2371` | — |
| `heist:requestLaunchSchedule` | — | `systems/heistFacilities.js:327` |
| `heist:routineReceipt` | `systems/heistFacilities.js:1811` | — |
| `heist:shipmentUnit` | `systems/heistFacilities.js:1926` | `systems/missions.js:1281` |
| `helix:appealHeard` | `systems/faction_helix.js:1529`, `systems/faction_helix.js:1539` | — |
| `helix:auditBegun` | `systems/faction_helix.js:1607` | — |
| `helix:auditEvaded` | `systems/faction_helix.js:1674` | — |
| `helix:auditRuled` | `systems/faction_helix.js:1665` | — |
| `helix:deed` | `systems/faction_helix.js:657` | — |
| `helix:deskFiled` | `systems/faction_helix.js:986` | — |
| `helix:deskLost` | `systems/faction_helix.js:1024` | — |
| `helix:docketChoice` | `ui/impoundPayPrompt.js:189` | `systems/faction_helix.js:540` |
| `helix:fineOverdue` | `systems/faction_helix.js:1458` | — |
| `helix:finePaid` | `systems/faction_helix.js:1503` | — |
| `helix:finePosted` | `systems/faction_helix.js:1443` | — |
| `helix:flagsDropped` | `systems/faction_helix.js:798` | — |
| `helix:garnished` | `systems/faction_helix.js:1477` | — |
| `helix:lienFiled` | `systems/faction_helix.js:876` | — |
| `helix:lienScraped` | `systems/faction_helix.js:843`, `systems/faction_helix.js:2009` | — |
| `helix:lienStuck` | `systems/faction_helix.js:913` | — |
| `helix:manifestFiled` | `systems/faction_helix.js:1572` | — |
| `helix:noticeJumped` | `systems/faction_helix.js:1969` | — |
| `helix:noticeLapsed` | `systems/faction_helix.js:1017`, `systems/faction_helix.js:1267`, `systems/faction_helix.js:1282`, `systems/faction_helix.js:1318`, `systems/faction_helix.js:1356`, `systems/faction_helix.js:1379`, `systems/faction_helix.js:1394`, `systems/faction_helix.js:1973`, `systems/faction_helix.js:1990` | — |
| `helix:noticePosted` | `systems/faction_helix.js:1153` | — |
| `helix:noticeVerified` | `systems/faction_helix.js:1420` | — |
| `helix:precedent` | `systems/faction_helix.js:695` | — |
| `helix:serviceOffer` | `systems/faction_helix.js:2106` | `ui/impoundPayPrompt.js:101` |
| `helix:tier` | `systems/faction_helix.js:662` | — |
| `helix:verdictFiled` | `systems/faction_helix.js:681` | — |
| `helix:warrantEscalated` | `systems/faction_helix.js:1741` | — |
| `helix:warrantPosted` | `systems/faction_helix.js:1756` | — |
| `helix:warrantSettled` | `systems/faction_helix.js:1820` | — |
| `helix:writLevy` | `systems/faction_helix.js:1893` | — |
| `helix:writSpawned` | `systems/faction_helix.js:1795` | — |
| `hero:beat` | — | `audio/feelVerbCues.js:391`, `systems/gamepad.js:1175` |
| `history:deadNoted` | `systems/historyWear.js:65` | — |
| `history:decal` | `systems/historyWear.js:90` | `systems/ships.js:2236` |
| `history:trinket` | `systems/historyWear.js:85` | `systems/ships.js:2232` |
| `hud:firstUse` | `systems/onboarding.js:1292`, `systems/onboarding.js:1360`, `systems/onboarding.js:2612`, `systems/onboarding.js:2620`, `systems/onboarding.js:2624`, `systems/tetherGameplay.js:2413`, `systems/tetherGameplay.js:2484` | `ui/swarmTeaching.js:814` |
| `hud:layoutChanged` | `ui/hudLayout.js:87` | `save/saveSystem.js:694`, `ui/stuntCallout.js:871` |
| `hud:phase` | `systems/story.js:362`, `systems/story.js:392`, `systems/story.js:395`, `systems/story.js:765` | — |
| `hud:recallObjective` | `ui/input.js:890` | — |
| `hud:tagFlicker` | `systems/story.js:740` | — |
| `hull:fractured` | `systems/hullFracture.js:837` | `audio/audioSystem.js:3692`, `render/authoredMotion.js:1278` |
| `hull:plateDropped` | `systems/hullFracture.js:979` | — |
| `hullBurst:activated` | `systems/hullBurst.js:231` | — |
| `hullBurst:ended` | `systems/hullBurst.js:253` | — |
| `hullBurst:hit` | `systems/hullBurst.js:400`, `systems/hullBurst.js:431`, `systems/hullBurst.js:610` | `render/authoredMotion.js:1276` |
| `hullBurst:released` | `systems/hullBurst.js:545` | — |
| `ilexArk:accepted` | `systems/ilexArk.js:245` | — |
| `ilexArk:finished` | `systems/ilexArk.js:277` | — |
| `ilexArk:harvested` | `systems/economy.js:4238` | — |
| `ilexArk:offer` | `systems/ilexArk.js:309` | `ui/ilexArkPrompt.js:7` |
| `ilexArk:vaultDelivered` | `systems/ilexArk.js:263` | — |
| `ilexArk:vaultReleased` | `systems/ilexArk.js:185` | — |
| `impoundGrudge:escalated` | `systems/impoundGrudge.js:636` | — |
| `impoundGrudge:offer` | `systems/impoundGrudge.js:718` | — |
| `impoundGrudge:offerRefused` | `systems/impoundGrudge.js:732` | — |
| `impoundGrudge:resolved` | `systems/impoundGrudge.js:693` | — |
| `impoundGrudge:sabotage` | `systems/impoundGrudge.js:818` | — |
| `impoundGrudge:settled` | `systems/impoundGrudge.js:752` | — |
| `impoundGrudge:surfaced` | `systems/impoundGrudge.js:1073` | — |
| `impoundGrudge:surfacingEnded` | `systems/impoundGrudge.js:650` | — |
| `impoundGrudge:tracked` | `systems/impoundGrudge.js:808` | — |
| `impoundLot:deskAnswered` | — | `runtime/laneSimulationService.js:2191`, `ui/station/screens/shipworks.js:5738` |
| `impoundLot:deskIntent` | `ui/station/screens/shipworks.js:5746` | `systems/impoundLot.js:1101` |
| `industrialDisasters:commandRejected` | `features/industrialDisasters/runtime.js:208` | — |
| `industrialDisasters:consequence` | `features/industrialDisasters/runtime.js:443` | — |
| `industrialDisasters:discover` | `features/industrialDisasters/encounter.js:17` | — |
| `industrialDisasters:event` | `features/industrialDisasters/runtime.js:405` | — |
| `industrialDisasters:inspect` | `features/industrialDisasters/runtime.js:319`, `features/industrialDisasters/runtime.js:416` | — |
| `industrialDisasters:poses` | `features/industrialDisasters/workerAdapter.js:119` | — |
| `industrialDisasters:signal` | `features/industrialDisasters/runtime.js:264` | — |
| `industrialDisasters:status` | `features/industrialDisasters/runtime.js:456` | — |
| `industry:haulRequested` | `systems/environmentalMachinery.js:1200` | `systems/traffic.js:2135` |
| `interdiction:triggered` | `systems/encounterScripts.js:613`, `systems/world.js:7319` | `render/authoredMotion.js:1290`, `systems/presentationOrchestrator.js:200`, `systems/sectorSim.js:142` |
| `intervention:available` | `systems/intervention.js:267` | — |
| `intervention:closed` | `systems/intervention.js:325` | — |
| `intervention:jumperRipped` | `systems/intervention.js:447` | — |
| `intervention:logged` | `systems/intervention.js:144` | — |
| `jump:arrive` | `systems/world.js:7245` | `render/authoredMotion.js:1341`, `render/feel.js:1138`, `render/infrastructureMotion.js:313`, `render/shipMicroMotion.js:1856`, `render/vfx.js:2948`, `save/saveSystem.js:669`, `systems/gateControlDirector.js:75`, `systems/onboarding.js:863`, `systems/presentationOrchestrator.js:198`, `systems/sectorSim.js:166` |
| `jump:chargeAbort` | `systems/world.js:7265`, `systems/world.js:7399`, `systems/world.js:7494`, `systems/world.js:7560` | `audio/audioSystem.js:3534`, `render/authoredMotion.js:1342`, `render/shipMicroMotion.js:1857`, `systems/gateControlDirector.js:76`, `systems/presentationOrchestrator.js:197`, `systems/routeFollower.js:423`, `ui/chart/chartScreen.js:3025`, `ui/toasts.js:1203` |
| `jump:chargeStart` | `systems/world.js:7476`, `systems/world.js:7520` | `audio/audioSystem.js:3537`, `render/authoredMotion.js:1339`, `render/feel.js:1130`, `render/shipMicroMotion.js:1853`, `systems/cloak.js:79`, `systems/cruise.js:70`, `systems/gateControlDirector.js:73`, `systems/missions.js:1033`, `systems/presentationOrchestrator.js:194`, `systems/story.js:240`, `ui/chart/chartScreen.js:3024` |
| `jump:chargeTick` | `systems/world.js:7111` | `render/authoredMotion.js:1333`, `render/shipMicroMotion.js:1854`, `systems/presentationOrchestrator.js:195` |
| `jump:departurePreflight` | `systems/world.js:7458` | `systems/story.js:239` |
| `jump:interdictionWarning` | `systems/world.js:7140` | — |
| `jump:start` | `systems/world.js:7145` | `audio/audioSystem.js:3533`, `render/authoredMotion.js:1340`, `render/feel.js:1134`, `render/infrastructureMotion.js:306`, `render/shipMicroMotion.js:1855`, `systems/economy.js:1833`, `systems/gateControlDirector.js:74`, `systems/mining.js:318`, `systems/presentationOrchestrator.js:196`, `systems/sectorSim.js:165` |
| `jump:unfiledConfirmed` | `systems/world.js:7540` | `systems/story.js:241` |
| `kesslerPod:weighed` | `systems/kesslerScale.js:367` | `systems/missions.js:1093` |
| `kilnback:caskReleased` | `systems/kilnback.js:156` | — |
| `kilnback:caskSalvaged` | `systems/kilnback.js:217` | — |
| `kilnback:coolantReleased` | `systems/kilnback.js:205` | — |
| `kilnback:phase` | `systems/kilnback.js:245` | — |
| `lagrange:slingshot` | `systems/swarmArena.js:1144` | — |
| `lamplighter:amends` | `systems/lamplighter.js:693` | — |
| `lamplighter:askLapsed` | `systems/lamplighter.js:839`, `systems/lamplighter.js:874` | — |
| `lamplighter:askPosted` | `systems/lamplighter.js:809` | — |
| `lamplighter:askSoured` | `systems/lamplighter.js:888` | — |
| `lamplighter:askVerified` | `systems/lamplighter.js:827` | — |
| `lamplighter:favor` | `systems/lamplighter.js:676` | — |
| `lamplighter:forgiven` | `systems/lamplighter.js:697` | — |
| `lamplighter:grudge` | `systems/lamplighter.js:715` | — |
| `lamplighter:guttered` | `systems/lamplighter.js:911` | — |
| `lamplighter:keeperTier` | `systems/lamplighter.js:679` | — |
| `lamplighter:lampSiphoned` | `systems/lamplighter.js:1063` | — |
| `lamplighter:lampTended` | `systems/lamplighter.js:1119` | — |
| `lamplighter:logged` | `systems/lamplighter.js:668` | — |
| `lamplighter:oilPodDropped` | `systems/lamplighter.js:948` | — |
| `lamplighter:oilSold` | `systems/lamplighter.js:1098` | — |
| `lamplighter:oiled` | `systems/lamplighter.js:1147` | — |
| `lamplighter:planted` | `systems/lamplighter.js:1168` | — |
| `lamplighter:rimPaid` | `systems/lamplighter.js:1180` | — |
| `lamplighter:snufferDowned` | `systems/lamplighter.js:1270` | — |
| `lamplighter:snufferInbound` | `systems/lamplighter.js:983` | — |
| `lamplighter:spurned` | `systems/lamplighter.js:718` | — |
| `lamplighter:wayfarerArrived` | `systems/lamplighter.js:1015` | — |
| `lamplighter:wayfarerInbound` | `systems/lamplighter.js:967` | — |
| `lamplighter:wayfarerLost` | `systems/lamplighter.js:1282` | — |
| `lamplighter:wayfarerTurned` | `systems/lamplighter.js:1000` | — |
| `landmark:artifactRecovered` | `systems/missionObjectiveOps.js:1142` | `systems/world.js:907` |
| `lane:disrupted` | — | `testing/bots/adventureRoute.js:100` |
| `lane:facadeMiss` | `runtime/laneSystemFacades.js:58` | — |
| `lanternWard:serviceCommitted` | — | `systems/missions.js:949` |
| `lastShift:archive` | `ui/lastShiftPrompt.js:92`, `ui/lastShiftPrompt.js:102` | — |
| `lastShift:archived` | `systems/lastShift.js:408` | — |
| `lastShift:cancelRecovery` | `ui/lastShiftPrompt.js:104` | — |
| `lastShift:cue` | `systems/lastShift.js:268` | `ui/lastShiftPrompt.js:25` |
| `lastShift:cueSurfaced` | `ui/lastShiftPrompt.js:56` | — |
| `lastShift:offer` | `systems/lastShift.js:387` | `ui/lastShiftPrompt.js:26` |
| `lastShift:readRecovery` | `ui/lastShiftPrompt.js:97`, `ui/lastShiftPrompt.js:99` | — |
| `lastShift:recorderReturned` | `systems/lastShift.js:450` | — |
| `lastShift:recover` | `ui/lastShiftPrompt.js:103` | — |
| `lastShift:returnRecorder` | `ui/lastShiftPrompt.js:105` | — |
| `law:audit` | — | `systems/lawSecurity.js:453` |
| `law:custodyTransfer` | — | `systems/custodyConsequences.js:56`, `systems/lossLedger.js:464` |
| `law:fineAssessed` | — | `systems/plants/paperTrail.js:79`, `ui/impoundPayPrompt.js:88` |
| `law:fineChoice` | `ui/impoundPayPrompt.js:351`, `ui/impoundPayPrompt.js:445`, `ui/station/lawFineDesk.js:44` | `systems/lawSecurity.js:451` |
| `law:fineRefused` | — | `ui/impoundPayPrompt.js:89` |
| `law:impoundPay` | `ui/impoundPayPrompt.js:228` | `systems/lawSecurity.js:443` |
| `law:impoundPayOffer` | — | `ui/impoundPayPrompt.js:77` |
| `law:impoundPayRefused` | — | `ui/impoundPayPrompt.js:78` |
| `law:impoundPosted` | — | `systems/custodyConsequences.js:58` |
| `law:impoundRecovered` | — | `systems/custodyConsequences.js:60`, `systems/heat.js:439`, `ui/impoundPayPrompt.js:79` |
| `law:impoundReleased` | — | `ui/impoundPayPrompt.js:80` |
| `law:impoundWorked` | — | `systems/custodyConsequences.js:59` |
| `law:incidentOpened` | — | `systems/plants/paperTrail.js:76`, `systems/plants/witness.js:92`, `systems/traffic.js:2035` |
| `law:killedAdjudicated` | — | `systems/factions.js:458` |
| `law:obligationNoted` | — | `ui/impoundPayPrompt.js:93` |
| `law:obligationPaid` | — | `systems/factions.js:466`, `ui/impoundPayPrompt.js:94` |
| `law:playerSurrender` | — | `systems/lawSecurity.js:452` |
| `law:reportIncidentReceipt` | — | `systems/factions.js:555`, `systems/heat.js:462` |
| `law:sponsorOffer` | — | `ui/impoundPayPrompt.js:83` |
| `law:sponsorPay` | `ui/impoundPayPrompt.js:119` | `systems/lawSecurity.js:444` |
| `law:sponsorPayRefused` | — | `ui/impoundPayPrompt.js:84` |
| `law:sponsorSettled` | — | `systems/heat.js:447`, `ui/impoundPayPrompt.js:85` |
| `law:wantedCheckpointBroken` | — | `systems/heat.js:435` |
| `law:wantedSweepEscaped` | — | `systems/heat.js:443` |
| `law:warrantIssued` | `data/encounters/700-the-weighing.js:286` | — |
| `law:witnessChoice` | — | `systems/encounterDirector.js:446` |
| `law:witnessedAssault` | — | `systems/heat.js:474` |
| `lawfulInspection:choose` | `ui/lawfulInspectionPrompt.js:43` | `render/authoredMotion.js:1304`, `systems/lawSecurity.js:430` |
| `lawfulInspection:offered` | — | `ui/lawfulInspectionPrompt.js:78` |
| `lawfulInspection:resolved` | — | `ui/lawfulInspectionPrompt.js:80` |
| `lawfulInspection:scanning` | — | `ui/lawfulInspectionPrompt.js:79` |
| `ledger:evidenceLinked` | `runtime/laneSimulationService.js:2658`, `ui/shipLedgerPanel.js:561` | `systems/story.js:198` |
| `line:classChanged` | `systems/lineProgression.js:162` | `ui/lineClassMoment.js:31` |
| `line:recordStamped` | `systems/lineProgression.js:111` | — |
| `lineHead:barbHooked` | `combat/lineHeadBehaviors.js:91` | — |
| `lineHead:bellRing` | `combat/lineHeadBehaviors.js:155` | — |
| `lineHead:breakerSplit` | `combat/lineHeadBehaviors.js:145`, `systems/lineHeads.js:288` | — |
| `lineHead:lawfulMarked` | `combat/lineHeadBehaviors.js:105` | — |
| `lineHead:magnetAccrete` | `combat/lineHeadBehaviors.js:250` | — |
| `lineHead:sealed` | `systems/lineHeads.js:353` | — |
| `lineHead:sporeTagged` | `combat/lineHeadBehaviors.js:262` | — |
| `lineHead:stapled` | `systems/lineHeads.js:564` | — |
| `lineHead:sympathyTransfer` | `combat/lineHeadBehaviors.js:169` | — |
| `lineHead:tieExpired` | `combat/lineHeadBehaviors.js:51` | — |
| `lineHead:welded` | `combat/lineHeadBehaviors.js:122` | — |
| `longBerth:claim` | `ui/longBerthPrompt.js:39` | `systems/longBerth.js:65` |
| `longBerth:claimOffer` | `systems/longBerth.js:159` | `ui/longBerthPrompt.js:78` |
| `longBerth:restore` | `ui/longBerthPrompt.js:66` | `systems/longBerth.js:66` |
| `longBerth:restoreOffer` | `systems/longBerth.js:253` | `ui/longBerthPrompt.js:79` |
| `longBerth:stage` | `systems/longBerth.js:290` | `systems/crew.js:111` |
| `longBerth:trophy` | `systems/longBerth.js:311` | `systems/crew.js:114` |
| `loot:drop` | `systems/combat.js:1070`, `systems/lootShards.js:1309`, `systems/plants/pl62TheJanitor.js:114`, `systems/plants/pl63CrowdPleaser.js:65`, `systems/stuntGrammar.js:202` | `systems/mining.js:312` |
| `loot:magnetCaptured` | `systems/lootShards.js:840` | `audio/audioSystem.js:3390` |
| `loot:manifestPayload` | `systems/lootShards.js:1438` | `systems/missions.js:1369`, `systems/traffic.js:2012`, `systems/traffic.js:2017` |
| `loot:overflowConverted` | `systems/mining.js:3058` | `audio/audioSystem.js:3389` |
| `lossInvestigation:closed` | `systems/lossInvestigation.js:331` | — |
| `lossInvestigation:promoted` | `systems/lossInvestigation.js:194` | `systems/lossInvestigation.js:129` |
| `lossLedger:claimSurvey` | `systems/scanReveal.js:172` | `systems/lossLedger.js:459` |
| `lossLedger:priceMove` | `systems/lossLedger.js:621` | — |
| `lossLedger:recorded` | `systems/lossLedger.js:399` | `systems/factionPresence.js:510`, `systems/ships.js:2173` |
| `machine:appealAccepted` | `systems/precursorMachines.js:187` | — |
| `machine:jurisdictionResolved` | `systems/machineWork.js:262` | — |
| `machine:repairCompleted` | `systems/machineWork.js:221`, `systems/machineWork.js:328` | — |
| `machine:tokenDelivered` | `systems/precursorMachines.js:1046`, `systems/precursorMachines.js:1107` | — |
| `machine:workpiecePlaced` | `systems/machineWork.js:398` | — |
| `mail:delivered` | `systems/mail.js:238` | — |
| `manifest:changed` | `systems/manifestGame.js:10` | `ui/screens/manifest.js:152` |
| `manifest:completed` | `systems/manifestGame.js:17` | — |
| `map:sectorCharted` | `systems/world.js:5826` | `systems/economy.js:1742` |
| `massSeed:cleared` | `systems/massSeed.js:855` | — |
| `massSeed:collapsed` | `systems/massSeed.js:675`, `systems/massSeed.js:725`, `systems/massSeed.js:807`, `systems/massSeed.js:838` | `render/authoredMotion.js:1332` |
| `massSeed:collapsing` | `systems/massSeed.js:674`, `systems/massSeed.js:696`, `systems/massSeed.js:791`, `systems/massSeed.js:835` | `audio/audioSystem.js:3834` |
| `massSeed:deployDenied` | `systems/massSeed.js:305` | — |
| `massSeed:deployed` | `systems/massSeed.js:405` | `audio/audioSystem.js:3818`, `render/authoredMotion.js:1329`, `render/vfx.js:2987`, `systems/onboarding.js:1074` |
| `massSeed:destroyed` | `systems/massSeed.js:834` | — |
| `massSeed:locked` | `systems/massSeed.js:561` | `audio/audioSystem.js:3826`, `render/authoredMotion.js:1330`, `render/vfx.js:3000` |
| `massSeed:locking` | `systems/massSeed.js:626` | `audio/audioSystem.js:3822`, `render/vfx.js:2999` |
| `massSeed:stakeCast` | `systems/massSeed.js:444` | `render/vfx.js:2988` |
| `massSeed:stakeReleased` | `systems/massSeed.js:464`, `systems/massSeed.js:510` | `render/vfx.js:2998` |
| `massSeed:staked` | `systems/massSeed.js:477` | `render/vfx.js:2997` |
| `massSeed:tetherCut` | `systems/massSeed.js:753` | `audio/audioSystem.js:3839`, `render/authoredMotion.js:1331` |
| `massSeed:warning` | `systems/massSeed.js:588` | `audio/audioSystem.js:3830` |
| `massline:bridleCut` | `systems/tetherGameplay.js:1084` | `ui/stuntCallout.js:1020` |
| `massline:bridleEnded` | `systems/tetherGameplay.js:1021`, `systems/tetherGameplay.js:1039`, `systems/tetherGameplay.js:1258` | `ui/masslineHud.js:1051` |
| `massline:bridleEndpointSelected` | `systems/tetherGameplay.js:873` | — |
| `massline:bridleLinked` | `systems/tetherGameplay.js:927` | — |
| `massline:bridleSetupEnded` | `systems/tetherGameplay.js:1094` | — |
| `massline:cadenceChanged` | `systems/tetherGameplay.js:3038` | — |
| `massline:flailOffer` | `systems/tetherGameplay.js:475`, `systems/tetherGameplay.js:708` | `systems/rockCore.js:111` |
| `massline:npcCounterplay` | `systems/tetherGameplay.js:3231` | — |
| `massline:npcLineCut` | `systems/tetherGameplay.js:2167` | — |
| `massline:playerLineCut` | `systems/tetherGameplay.js:2273` | `systems/gamepad.js:1207` |
| `massline:recovered` | `systems/tumbleStates.js:293` | `render/vfx.js:3024` |
| `massline:recovering` | `systems/tumbleStates.js:950` | `render/vfx.js:3023` |
| `massline:releaseCancelled` | — | `audio/audioSystem.js:3377` |
| `massline:releaseValidated` | `systems/masslineThrow.js:220` | `systems/plants/otherSide.js:140`, `systems/plants/towWatch.js:95`, `systems/presentationOrchestrator.js:171` |
| `massline:releaseWindow` | — | `ui/stuntCallout.js:984` |
| `massline:rideStarted` | `systems/tetherGameplay.js:2457` | `ui/stuntCallout.js:985` |
| `massline:selfSling` | `systems/masslineThrow.js:179` | `systems/flightV3.js:297`, `systems/onboarding.js:1046`, `ui/stuntCallout.js:877` |
| `massline:snareArmed` | `systems/masslineSnares.js:240` | `audio/audioSystem.js:3810`, `render/authoredMotion.js:1267` |
| `massline:snareCaught` | `systems/masslineSnares.js:435` | `systems/gamepad.js:1198` |
| `massline:snareCut` | `systems/masslineSnares.js:727` | `audio/audioSystem.js:3814` |
| `massline:snareDeployed` | `systems/masslineSnares.js:342`, `systems/masslineSnares.js:686` | `render/authoredMotion.js:1261` |
| `massline:snareEnded` | `systems/masslineSnares.js:729` | `render/authoredMotion.js:1265` |
| `massline:sweepImpact` | `systems/masslineImpacts.js:456` | `render/vfx.js:2909`, `systems/masslineImpactDamage.js:59`, `systems/presentationOrchestrator.js:158`, `ui/stuntCallout.js:1019` |
| `massline:threat` | `systems/masslineThreats.js:270` | `systems/presentationOrchestrator.js:134` |
| `massline:throw` | `systems/masslineThrow.js:148` | `render/camera.js:713`, `systems/gamepad.js:1179`, `systems/lootShards.js:707`, `systems/mines.js:122`, `systems/missions.js:1231`, `systems/onboarding.js:706`, `systems/swarmDrops.js:87`, `systems/tumbleStates.js:138`, `ui/stuntCallout.js:987`, `ui/swarmTeaching.js:752` |
| `massline:tumbleEnd` | `systems/tumbleStates.js:949` | `render/feel.js:1178`, `render/shipMicroMotion.js:1849` |
| `massline:tumbled` | `systems/tumbleStates.js:757` | `render/feel.js:1164` |
| `matter:refused` | `matter/collectorKnot.js:97`, `systems/gyreSnare.js:2611`, `systems/gyreSnare.js:3108` | `ui/arsenalDenials.js:32` |
| `mercyService:completed` | `response/mercyService/live.js:226` | — |
| `mercyService:failedForward` | `response/mercyService/live.js:272` | — |
| `mercyService:order` | `ui/physicalJobsPrompt.js:25` | — |
| `mercyService:started` | `response/mercyService/live.js:83` | — |
| `mercyService:tool` | `ui/physicalJobsPrompt.js:28` | — |
| `mercyService:toolResult` | `response/mercyService/live.js:53` | — |
| `meridian:accountCharged` | `systems/faction_meridian.js:497` | — |
| `meridian:accountPaid` | `systems/faction_meridian.js:687` | — |
| `meridian:accountWarned` | `systems/faction_meridian.js:1552` | — |
| `meridian:assessmentCharged` | `systems/faction_meridian.js:1548` | — |
| `meridian:blacklistLifted` | `systems/faction_meridian.js:1523` | — |
| `meridian:blacklisted` | `systems/faction_meridian.js:1516`, `systems/faction_meridian.js:1534` | — |
| `meridian:claimPosted` | `systems/faction_meridian.js:1052` | — |
| `meridian:claimSettled` | `systems/faction_meridian.js:1112` | — |
| `meridian:claimStolen` | `systems/faction_meridian.js:1156` | — |
| `meridian:containerRecoupled` | `systems/faction_meridian.js:817` | — |
| `meridian:containerSold` | `data/encounters/701-spine-break.js:195` | — |
| `meridian:contractDefaulted` | `systems/faction_meridian.js:1012` | — |
| `meridian:contractDelivered` | `systems/faction_meridian.js:970` | — |
| `meridian:contractExpired` | `systems/faction_meridian.js:982` | — |
| `meridian:contractPosted` | `systems/faction_meridian.js:930` | — |
| `meridian:contractTaken` | `systems/faction_meridian.js:666` | — |
| `meridian:convoyArrived` | `systems/faction_meridian.js:1341` | — |
| `meridian:convoyDeparted` | `systems/faction_meridian.js:1254` | — |
| `meridian:convoyLost` | `systems/faction_meridian.js:1363` | — |
| `meridian:convoyRaided` | `systems/faction_meridian.js:1392` | — |
| `meridian:couplerSnapped` | `systems/faction_meridian.js:767` | — |
| `meridian:deed` | `systems/faction_meridian.js:471` | — |
| `meridian:escortAsked` | `systems/faction_meridian.js:1258` | — |
| `meridian:escortSigned` | `systems/faction_meridian.js:1307` | — |
| `meridian:levyCollected` | `systems/faction_meridian.js:1611` | — |
| `meridian:raiderPlucked` | `systems/faction_meridian.js:1443` | — |
| `meridian:raiderRepelled` | `systems/faction_meridian.js:1778` | — |
| `meridian:refused` | `systems/faction_meridian.js:517` | — |
| `meridian:repoFielded` | `systems/faction_meridian.js:1650` | — |
| `meridian:tickerFloor` | `systems/faction_meridian.js:843` | — |
| `meridian:tier` | `systems/faction_meridian.js:466` | — |
| `meridian:verdictFiled` | `systems/faction_meridian.js:483` | — |
| `meridian:warrantLapsed` | `systems/faction_meridian.js:1501` | — |
| `meridian:warrantPaid` | `systems/faction_meridian.js:1758` | — |
| `meridian:warrantPosted` | `systems/faction_meridian.js:1476` | — |
| `meridian:writPosted` | `systems/faction_meridian.js:1573` | — |
| `meridian:writSettled` | `systems/faction_meridian.js:1670` | — |
| `mines:armed` | `systems/mines.js:262`, `systems/mines.js:341`, `systems/mines.js:384` | `audio/audioSystem.js:3344`, `render/ordnanceMotionPresentation.js:314` |
| `mines:capReached` | `systems/mines.js:154` | `audio/audioSystem.js:3463` |
| `mines:detonated` | `systems/mines.js:632` | `audio/audioSystem.js:3331` |
| `mines:expired` | `systems/mines.js:249` | `systems/survivalAnnounce.js:493` |
| `mines:placeRequest` | `systems/encounterScripts.js:147`, `systems/encounterScripts/weirAmbush.js:241`, `systems/impoundGrudge.js:990`, `systems/survivalArena.js:1661`, `systems/swarmEvents.js:289` | `systems/mines.js:121` |
| `mines:placed` | `systems/mines.js:225` | `systems/survivalArena.js:1110` |
| `mines:released` | `systems/mines.js:449`, `systems/mines.js:670` | `systems/survivalAnnounce.js:494` |
| `mines:struck` | `systems/mines.js:565` | `render/vfx.js:3008` |
| `mines:triggered` | `systems/mines.js:620` | — |
| `mines:turned` | `systems/mines.js:345` | `render/vfx.js:3009` |
| `mining:beamLocked` | `systems/mining.js:1190` | — |
| `mining:bulkHaulDelivered` | `systems/mining.js:2879` | `systems/missions.js:1165`, `ui/prompts/bulkHaulTag.js:147` |
| `mining:bulkRequiresTether` | `systems/mining.js:1204` | `systems/presentationOrchestrator.js:228`, `ui/prompts/bulkHaulTag.js:143` |
| `mining:heatChanged` | `systems/mining.js:971` | `ui/miningHud.js:279` |
| `mining:npcExtraction` | `systems/trafficRecoveryOps.js:686` | `systems/fieldDepletion.js:756` |
| `mining:podSplit` | `systems/mining.js:2208` | — |
| `mining:richCoreChargeStart` | `systems/mining.js:2823` | `render/asteroidMotionPresentation.js:542`, `systems/presentationOrchestrator.js:225`, `ui/miningHud.js:282` |
| `mining:richCoreCompleted` | `systems/mining.js:2857` | `render/asteroidMotionPresentation.js:543`, `systems/presentationOrchestrator.js:226`, `ui/miningHud.js:283` |
| `mining:richCoreExposed` | `systems/mining.js:2801` | `render/asteroidMotionPresentation.js:541`, `systems/presentationOrchestrator.js:224`, `ui/miningHud.js:281` |
| `mining:richCoreFizzle` | `systems/mining.js:2861` | `render/asteroidMotionPresentation.js:544`, `systems/presentationOrchestrator.js:227`, `ui/miningHud.js:284` |
| `mining:rockSpent` | `systems/mining.js:1361` | `systems/world.js:759` |
| `mining:seamHit` | `systems/mining.js:3245` | `systems/presentationOrchestrator.js:217` |
| `mining:start` | `systems/mining.js:496`, `systems/mining.js:552`, `systems/mining.js:613`, `systems/mining.js:754`, `systems/mining.js:2154` | `audio/audioSystem.js:3288`, `render/asteroidMotionPresentation.js:536`, `render/authoredMotion.js:1256`, `render/authoredMotion.js:1283`, `render/vfx.js:2934`, `systems/missions.js:1355`, `systems/onboarding.js:693`, `systems/presentationOrchestrator.js:214`, `ui/miningHud.js:273`, `ui/worldObjectInteraction.js:602` |
| `mining:stop` | `systems/mining.js:886` | `audio/audioSystem.js:3289`, `render/asteroidMotionPresentation.js:537`, `render/authoredMotion.js:1258`, `render/authoredMotion.js:1284`, `render/vfx.js:2935`, `systems/presentationOrchestrator.js:215`, `ui/miningHud.js:278` |
| `mining:tick` | `systems/automation.js:1217`, `systems/mining.js:1236` | `audio/audioSystem.js:3290`, `render/vfx.js:2936`, `systems/heliosSharedCut.js:62`, `systems/presentationOrchestrator.js:216`, `ui/miningHud.js:280` |
| `mining:ventBonus` | `systems/mining.js:1047` | `systems/onboarding.js:893`, `ui/miningHud.js:285` |
| `mining:ventReady` | `systems/mining.js:952` | `systems/presentationOrchestrator.js:221` |
| `mining:volatileCracked` | `systems/mining.js:1033` | — |
| `mining:volatileRuptured` | `systems/mining.js:944` | — |
| `mining:yield` | `systems/mining.js:1042`, `systems/mining.js:1481`, `systems/mining.js:1556`, `systems/mining.js:2313`, `systems/mining.js:2388`, `systems/mining.js:2854` | `render/authoredMotion.js:1257`, `render/vfx.js:2939`, `systems/encounterDirector.js:423`, `systems/missions.js:1148`, `systems/presentationOrchestrator.js:222`, `world/adventureXp.js:106` |
| `missile:guidanceLost` | `systems/weapons.js:1575` | — |
| `mission:abandon` | `systems/moralTrap.js:310` | `systems/missions.js:1026` |
| `mission:abandoned` | — | `systems/contractClauses.js:372` |
| `mission:accepted` | `systems/missions.js:2040` | `audio/audioSystem.js:3480`, `runtime/laneSimulationService.js:2146`, `systems/aftermathWrecks.js:1370`, `systems/contractClauses.js:367`, `systems/contractClauses.js:368`, `systems/economy.js:1703`, `systems/encounterDirector.js:425`, `systems/faction_frontier.js:501`, `systems/fenceDesk.js:53`, `systems/moralTrap.js:191`, `systems/onboarding.js:694`, `testing/bots/adventureRoute.js:95`, `ui/screens/missionLog.js:2890`, `ui/wreckChoicePrompt.js:51` |
| `mission:completed` | `missions/lanternWardStory.js:84`, `systems/missions.js:5546`, `systems/missions.js:5566`, `systems/missions.js:5880` | `audio/audioSystem.js:3484`, `save/saveSystem.js:670`, `systems/aftermathWrecks.js:1371`, `systems/claims.js:382`, `systems/contractClauses.js:369`, `systems/contractClauses.js:376`, `systems/crew.js:106`, `systems/economyContracts.js:265`, `systems/encounterDirector.js:434`, `systems/faction_frontier.js:503`, `systems/factions.js:590`, `systems/fenceDesk.js:54`, `systems/lossLedger.js:462`, `systems/onboarding.js:695`, `systems/story.js:262`, `testing/bots/adventureRoute.js:125`, `ui/asteroid/asteroidScreen.js:2885`, `ui/moralTrapPrompt.js:39`, `ui/screens/missionLog.js:2891`, `world/adventureXp.js:95` |
| `mission:conditionBroken` | `systems/contractClauses.js:671`, `systems/missions.js:1664`, `systems/missions.js:1778` | `systems/missions.js:1320` |
| `mission:conditionPending` | `systems/missions.js:1844` | — |
| `mission:conditionProgress` | `systems/contractClauses.js:639`, `systems/missions.js:1647` | — |
| `mission:conditionSatisfied` | `systems/contractClauses.js:650`, `systems/missions.js:1655`, `systems/missions.js:1771` | `systems/missions.js:1317` |
| `mission:expired` | `systems/missions.js:6411` | `audio/audioSystem.js:3495`, `save/saveSystem.js:672`, `systems/aftermathWrecks.js:1373`, `systems/contractClauses.js:371`, `systems/contractClauses.js:381`, `systems/encounterDirector.js:439`, `systems/factions.js:599`, `systems/fenceDesk.js:60`, `ui/screens/missionLog.js:2893` |
| `mission:failed` | `systems/missions.js:6330` | `audio/audioSystem.js:3490`, `save/saveSystem.js:671`, `systems/aftermathWrecks.js:1372`, `systems/contractClauses.js:370`, `systems/encounterDirector.js:435`, `systems/faction_frontier.js:502`, `systems/factions.js:598`, `systems/fenceDesk.js:55`, `systems/story.js:263`, `ui/moralTrapPrompt.js:40`, `ui/screens/missionLog.js:2892` |
| `mission:forceEvent` | `data/encounters/1206-the-fire-sale.js:123`, `systems/economyContracts.js:881` | `systems/economy.js:1843` |
| `mission:gateCleared` | `systems/missions.js:4513`, `systems/missions.js:4640` | — |
| `mission:offerBoarded` | `systems/missionBoardOps.js:1377` | `systems/aftermathWrecks.js:1369`, `systems/economyContracts.js:245` |
| `mission:offered` | `response/mercyService/live.js:136`, `systems/aftermathWrecks.js:2714`, `systems/alienEcology.js:917`, `systems/careerContracts.js:329`, `systems/e1EncounterRuntime.js:520`, `systems/economyContracts.js:403`, `systems/lossInvestigation.js:284`, `systems/lossLedger.js:375`, `systems/postEndingReplay.js:371`, `systems/salvage.js:1271`, `systems/uniqueWrecks.js:1126` | `systems/economy.js:1702`, `systems/lossInvestigation.js:128`, `systems/missions.js:1031`, `systems/survivorPod.js:735` |
| `mission:setPieceTransition` | `systems/missions.js:5454` | `systems/lossInvestigation.js:130` |
| `mission:setPieceTravelLine` | `systems/missionStoryOps.js:1490` | — |
| `mission:spawnDeferred` | `systems/missionSpawningOps.js:1489` | — |
| `mission:targetsProjected` | `systems/missionSpawningOps.js:109` | — |
| `mission:updated` | `missions/blackFlagMissions.js:183`, `missions/cinderRoute.js:172`, `missions/cinderRoute.js:199`, `missions/furnaceWorksiteRuntime.js:181`, `missions/worksContractRuntime.js:90`, `systems/contractClauses.js:644`, `systems/contractClauses.js:654`, `systems/contractClauses.js:683`, `systems/missionBoardOps.js:74`, `systems/missionBoardOps.js:136`, `systems/missionBoardOps.js:312`, `systems/missionBoardOps.js:594`, `systems/missionBoardOps.js:741`, `systems/missionBoardOps.js:1169`, `systems/missionBoardOps.js:1203`, `systems/missionBoardOps.js:1215`, `systems/missionBoardOps.js:1376`, `systems/missionObjectiveOps.js:124`, `systems/missionObjectiveOps.js:207`, `systems/missionObjectiveOps.js:254`, `systems/missionObjectiveOps.js:368`, `systems/missionObjectiveOps.js:387`, `systems/missionObjectiveOps.js:401`, `systems/missionObjectiveOps.js:447`, `systems/missionObjectiveOps.js:489`, `systems/missionObjectiveOps.js:563`, `systems/missionObjectiveOps.js:646`, `systems/missionObjectiveOps.js:677`, `systems/missionObjectiveOps.js:805`, `systems/missionObjectiveOps.js:922`, `systems/missionObjectiveOps.js:931`, `systems/missionObjectiveOps.js:1216`, `systems/missionObjectiveOps.js:1242`, `systems/missionObjectiveOps.js:1313`, `systems/missionObjectiveOps.js:1329`, `systems/missionObjectiveOps.js:1373`, `systems/missionObjectiveOps.js:1394`, `systems/missionObjectiveOps.js:1424`, `systems/missionObjectiveOps.js:1447`, `systems/missionObjectiveOps.js:1554`, `systems/missionObjectiveOps.js:1576`, `systems/missionObjectiveOps.js:1780`, `systems/missionObjectiveOps.js:3170`, `systems/missionObjectiveOps.js:3300`, `systems/missionObjectiveOps.js:3336`, `systems/missionObjectiveOps.js:3364`, `systems/missionObjectiveOps.js:3390`, `systems/missionObjectiveOps.js:3408`, `systems/missionObjectiveOps.js:3425`, `systems/missionObjectiveOps.js:3567`, `systems/missionObjectiveOps.js:3692`, `systems/missionObjectiveOps.js:3794`, `systems/missionSpawningOps.js:557`, `systems/missionSpawningOps.js:575`, `systems/missionSpawningOps.js:647`, `systems/missionSpawningOps.js:1099`, `systems/missionSpawningOps.js:1453`, `systems/missionSpawningOps.js:1480`, `systems/missionSpawningOps.js:1577`, `systems/missionSpawningOps.js:1707`, `systems/missionSpawningOps.js:1888`, `systems/missionStoryOps.js:280`, `systems/missionStoryOps.js:362`, `systems/missionStoryOps.js:432`, `systems/missionStoryOps.js:636`, `systems/missionStoryOps.js:669`, `systems/missionStoryOps.js:684`, `systems/missionStoryOps.js:698`, `systems/missionStoryOps.js:883`, `systems/missionStoryOps.js:1025`, `systems/missionStoryOps.js:1073`, `systems/missionStoryOps.js:1159`, `systems/missionStoryOps.js:1752`, `systems/missionStoryOps.js:2093`, `systems/missionStoryOps.js:2685`, `systems/missionStoryOps.js:2877`, `systems/missionStoryOps.js:2938`, `systems/missions.js:482`, `systems/missions.js:855`, `systems/missions.js:867`, `systems/missions.js:877`, `systems/missions.js:1138`, `systems/missions.js:1651`, `systems/missions.js:1659`, `systems/missions.js:1680`, `systems/missions.js:1783`, `systems/missions.js:1874`, `systems/missions.js:1892`, `systems/missions.js:1906`, `systems/missions.js:1916`, `systems/missions.js:1929`, `systems/missions.js:1948`, `systems/missions.js:2053`, `systems/missions.js:2294`, `systems/missions.js:2321`, `systems/missions.js:2494`, `systems/missions.js:2809`, `systems/missions.js:3679`, `systems/missions.js:3712`, `systems/missions.js:3761`, `systems/missions.js:3772`, `systems/missions.js:3788`, `systems/missions.js:4187`, `systems/missions.js:4430`, `systems/missions.js:4452`, `systems/missions.js:4527`, `systems/missions.js:4570`, `systems/missions.js:4646`, `systems/missions.js:4726`, `systems/missions.js:4891`, `systems/missions.js:5526`, `systems/missions.js:5865`, `systems/missions.js:6344`, `systems/missions.js:6422`, `systems/wakeHandoffRuntime.js:25`, `systems/workingBattlefieldRuntime.js:148` | `runtime/laneSimulationService.js:2139`, `systems/contractClauses.js:390`, `ui/screens/missionLog.js:2889`, `ui/station/screens/contracts.js:2148` |
| `mission:venueFailure` | `response/mercyService/live.js:283`, `systems/wreckCourt.js:1071` | `systems/missions.js:1189` |
| `mission:venueProof` | `response/mercyService/live.js:227`, `systems/wreckCourt.js:1034` | `systems/missions.js:1177` |
| `mode:changed` | `core/simLaneCommands.js:174`, `main.js:767`, `main.js:1773`, `main.js:1821`, `main.js:1833`, `save/saveSystem.js:7579`, `save/saveSystem.js:7606`, `save/saveSystem.js:8335`, `save/saveSystem.js:8684` | `main.js:954`, `main.js:962`, `render/feel.js:991`, `systems/autoTargetAssist.js:144`, `systems/input.js:1699`, `systems/presentationAdapters.js:344`, `systems/scanner.js:1175`, `systems/telekinesis.js:142`, `ui/contextWheel.js:390`, `ui/loadingPresenter.js:1496`, `ui/masslineHud.js:1074`, `ui/screenManager.js:774`, `ui/screens/mainMenu.js:1469`, `ui/uiRoot.js:1282`, `ui/uiRoot.js:1854`, `ui/wingmanRadial.js:357` |
| `module:equipped` | `systems/ships.js:3506` | `runtime/laneSimulationService.js:2161`, `systems/onboarding.js:745`, `systems/onboarding.js:754`, `systems/onboarding.js:1090`, `systems/ships.js:2059`, `systems/survivalDraft.js:174`, `systems/world.js:844`, `ui/station/screens/shipworks.js:5059` |
| `module:fitRefused` | `systems/ships.js:2150`, `systems/ships.js:2156`, `systems/ships.js:2815`, `systems/ships.js:3437`, `systems/ships.js:3516` | `ui/station/screens/shipworks.js:5063`, `ui/station/screens/shipworks.js:5086`, `ui/station/screens/shipworks.js:5095` |
| `module:granted` | `systems/ships.js:2442`, `systems/ships.js:2927`, `systems/ships.js:2938` | — |
| `module:purchased` | `systems/ships.js:2899` | `save/saveSystem.js:680`, `systems/onboarding.js:903`, `systems/survivalResults.js:618` |
| `module:sold` | `systems/ships.js:2804` | `runtime/laneSimulationService.js:2210` |
| `module:unequipped` | `systems/ships.js:2303`, `systems/ships.js:3550` | `runtime/laneSimulationService.js:2162`, `systems/ships.js:2060`, `systems/survivalDraft.js:175`, `systems/world.js:845`, `ui/station/screens/shipworks.js:5083` |
| `moisture:loss` | `systems/moistureLoss.js:208` | — |
| `moment:amended` | `systems/momentDetector.js:164` | — |
| `moment:holyShit` | — | `render/feel.js:1153`, `systems/gamepad.js:1345` |
| `moralMemory:remember` | `data/encounters/1211-the-forecastle-vote.js:437`, `data/encounters/1211-the-forecastle-vote.js:444` | `systems/encounterDirector.js:410` |
| `moralMemory:vengefulReturn` | `systems/e1EncounterRuntime.js:530` | `systems/encounterDirector.js:412` |
| `moralTrap:choose` | `ui/moralTrapPrompt.js:78` | `systems/moralTrap.js:190` |
| `moralTrap:resolved` | `systems/moralTrap.js:306` | `ui/moralTrapPrompt.js:38` |
| `moralTrap:revealed` | `systems/moralTrap.js:254` | `ui/moralTrapPrompt.js:37` |
| `morrow:launch` | `systems/morrow.js:292` | — |
| `morrow:met` | `systems/morrow.js:224` | — |
| `morrow:voice` | `systems/morrow.js:198` | — |
| `mothlight:identified` | `systems/mothlight.js:220` | `ui/mothlightPrompt.js:6` |
| `mothlight:lampReleased` | `systems/mothlight.js:125` | — |
| `mothlight:phase` | `systems/mothlight.js:172` | — |
| `namedAce:appeared` | `systems/encounterScripts.js:3908` | — |
| `namedAce:fled` | — | `systems/encounterDirector.js:450` |
| `nav:abortRoute` | — | `systems/routeFollower.js:415` |
| `nav:autopilot` | `systems/flightV3.js:1547`, `systems/flightV3.js:1568`, `systems/flightV3.js:1949`, `systems/missions.js:2886`, `systems/missions.js:2908`, `systems/world.js:7676` | `systems/routeFollower.js:418`, `ui/input.js:517` |
| `nav:engageRoute` | `systems/routeFollower.js:413` | `systems/routeFollower.js:408` |
| `nav:flyToBerth` | — | `ui/input.js:520` |
| `nav:routeBrake` | — | `audio/audioSystem.js:3641` |
| `nav:waypoint` | `features/industrialDisasters/runtime.js:307`, `save/saveSystem.js:9526`, `systems/claims.js:2053`, `systems/claims.js:2061`, `systems/encounterDirector.js:2714`, `systems/encounterDirector.js:2726`, `systems/missionObjectiveOps.js:342`, `systems/missionObjectiveOps.js:1506`, `systems/missionStoryOps.js:3295`, `systems/missions.js:1050`, `systems/missions.js:2779`, `systems/missions.js:2798`, `systems/missions.js:2941`, `systems/missions.js:2976`, `systems/onboarding.js:2197`, `systems/onboarding.js:2429`, `systems/world.js:7675`, `ui/market/tradeLogic.js:585` | `render/authoredMotion.js:1286` |
| `nemesis:encounterRejected` | `nemesis/encounterHost.js:135` | — |
| `nemesis:encounterStarted` | `nemesis/encounterHost.js:205` | — |
| `nemesis:escaped` | `nemesis/encounterHost.js:131` | — |
| `nemesis:spare` | `ui/nemesisComms.js:69` | — |
| `nest:waspsLaunched` | `data/encounters/705-the-nest.js:461` | — |
| `news:headline` | `systems/aftermathWrecks.js:923`, `systems/aftermathWrecks.js:1037`, `systems/e1EncounterRuntime.js:329`, `systems/lastShift.js:403`, `systems/nemesisSignals.js:25`, `systems/presentationOrchestrator.js:1395`, `systems/trafficCausalChainOps.js:2803`, `systems/trafficRecoveryOps.js:336`, `ui/marketNews.js:295` | — |
| `news:publish` | `data/encounters/1311-eris-last-pod.js:266`, `data/encounters/1311-eris-last-pod.js:294`, `data/encounters/362-the-salvage-watch.js:344`, `data/encounters/362-the-salvage-watch.js:360`, `data/encounters/362-the-salvage-watch.js:451`, `data/encounters/365-the-grandee.js:102`, `data/encounters/365-the-grandee.js:166`, `data/encounters/365-the-grandee.js:196`, `data/encounters/367-the-salvage-tail.js:274`, `data/encounters/367-the-salvage-tail.js:319`, `data/encounters/367-the-salvage-tail.js:345`, `systems/aftermathWrecks.js:931`, `systems/aftermathWrecks.js:1055`, `systems/blindWelderRuntime.js:162`, `systems/choirReliefBerth.js:369`, `systems/choirReliefBerth.js:409`, `systems/claims.js:2605`, `systems/claims.js:2813`, `systems/claims.js:3297`, `systems/claims.js:3344`, `systems/crSituationKit.js:69`, `systems/driftAuctionRuntime.js:194`, `systems/driftAuctionRuntime.js:211`, `systems/driftAuctionRuntime.js:403`, `systems/eighthBellRuntime.js:140`, `systems/factions.js:429`, `systems/factions.js:857`, `systems/glueMeetMassRuntime.js:110`, `systems/heliosClaimOpening.js:124`, `systems/heliosClaimOpening.js:160`, `systems/impoundGrudge.js:682`, `systems/impoundLot.js:1385`, `systems/memorialThief.js:136`, `systems/npcJobsRuntime.js:1670`, `systems/presentationOrchestrator.js:1402`, `systems/runawayKilnRuntime.js:193`, `systems/runawayKilnRuntime.js:210`, `systems/special500Director.js:290`, `systems/special500Spectacle.js:136`, `systems/trafficCausalChainOps.js:2303`, `systems/trafficJobOps.js:981`, `systems/uniqueWrecks.js:672`, `systems/uniqueWrecks.js:2068`, `systems/uniqueWrecks.js:2147`, `systems/world.js:1206`, `systems/world.js:5792`, `systems/worldClock.js:222`, `systems/worldPressure.js:446`, `ui/watchlistHud.js:77` | — |
| `news:render` | `ui/hud.js:2419` | — |
| `npc:hailed` | `systems/barkDirector.js:2290`, `systems/barkDirector.js:2440` | `render/authoredMotion.js:1324` |
| `npcJobs:towAssistComplete` | `systems/npcJobsRuntime.js:3891` | `systems/scanner.js:1170` |
| `npcJobs:towAssistLost` | `systems/npcJobsRuntime.js:3424`, `systems/npcJobsRuntime.js:4035`, `systems/npcJobsRuntime.js:4074` | `systems/missions.js:1366`, `systems/scanner.js:1171` |
| `npcjobs:approach` | — | `features/breakwaterSpur/runtime.js:78` |
| `npcjobs:arrived` | — | `features/breakwaterSpur/runtime.js:77` |
| `npcjobs:closeCall` | `systems/npcJobsRuntime.js:5876` | — |
| `npcjobs:complete` | — | `features/breakwaterSpur/runtime.js:80`, `systems/traffic.js:2008` |
| `npcjobs:crewResponse` | `systems/npcJobsRuntime.js:7035` | — |
| `npcjobs:cycle` | — | `systems/traffic.js:2006`, `systems/traffic.js:2007` |
| `npcjobs:depart` | — | `features/breakwaterSpur/runtime.js:76` |
| `npcjobs:distress` | `systems/npcJobsRuntime.js:7241` | `systems/traffic.js:1997` |
| `npcjobs:errand` | `systems/laneErrands.js:376` | — |
| `npcjobs:hold` | — | `systems/traffic.js:1994` |
| `npcjobs:load` | — | `features/breakwaterSpur/runtime.js:75`, `systems/traffic.js:1992` |
| `npcjobs:loadEmpty` | `systems/npcJobsRuntime.js:1471`, `systems/npcJobsRuntime.js:1485` | — |
| `npcjobs:lotClaimed` | `systems/npcJobsRuntime.js:1478` | `ui/station/barContacts.js:223` |
| `npcjobs:lotPosted` | `systems/npcJobsRuntime.js:1458` | `ui/station/barContacts.js:222` |
| `npcjobs:lotReplaced` | `systems/npcJobsRuntime.js:1456` | — |
| `npcjobs:minerRelocated` | `systems/npcJobsRuntime.js:4203` | `render/authoredMotion.js:1309` |
| `npcjobs:oncallTenderRetired` | `systems/npcJobsRuntime.js:6470` | — |
| `npcjobs:resumed` | `systems/npcJobsRuntime.js:6012` | — |
| `npcjobs:surveyMarked` | `systems/npcJobsRuntime.js:1629` | — |
| `npcjobs:threatened` | `systems/npcJobsRuntime.js:6080` | `render/npcJobSignatureVfx.js:712`, `render/npcJobSignatureVfx.js:898` |
| `npcjobs:unload` | — | `features/breakwaterSpur/runtime.js:79`, `systems/traffic.js:1993` |
| `npcjobs:work` | — | `systems/traffic.js:1991` |
| `npcjobs:yardDispatch` | `systems/npcJobsRuntime.js:6212` | `systems/stationSideEventDirector.js:107` |
| `npcjobs:yardDispatchDone` | `systems/npcJobsRuntime.js:6235` | — |
| `occupation:delivered` | `systems/scavengerOccupationSwitch.js:611` | — |
| `occupation:licensed` | `systems/scavengerOccupationSwitch.js:956` | — |
| `occupation:lost` | `systems/scavengerOccupationSwitch.js:692`, `systems/scavengerOccupationSwitch.js:751` | — |
| `occupation:recommissioned` | `systems/scavengerOccupationSwitch.js:861` | — |
| `occupation:settled` | `systems/scavengerOccupationSwitch.js:632` | — |
| `occupation:switched` | `systems/scavengerOccupationSwitch.js:503` | — |
| `onboarding:rangePrompt` | `systems/onboarding.js:2283`, `systems/onboarding.js:2680`, `systems/onboarding.js:3434` | — |
| `onboarding:rosterPrewarm` | `systems/onboarding.js:3068` | — |
| `onboarding:swingClinic` | `systems/onboarding.js:2685` | — |
| `optic:beamContact` | `systems/combat.js:1654` | — |
| `optic:contact` | `systems/weapons.js:3854`, `systems/weapons.js:3920` | `audio/audioSystem.js:3186` |
| `optic:rekindled` | — | `audio/audioSystem.js:3187` |
| `orrinWitness:ensureEvidence` | `systems/story.js:1299` | `systems/world.js:851` |
| `orrinWitness:evidenceEnsured` | `systems/world.js:2847` | `systems/story.js:176` |
| `orrinWitness:evidenceRecovered` | `systems/story.js:1412` | — |
| `orrinWitness:submitted` | `systems/story.js:1440` | — |
| `pallas:shift` | `systems/pallasWorkLoop.js:136` | — |
| `pallasHiddenCache:cargoChanged` | `systems/world.js:8963` | — |
| `pallasHiddenCache:choose` | `ui/recoveryEncounterPrompt.js:394` | `systems/world.js:853` |
| `pallasHiddenCache:clueRecovered` | `systems/world.js:8759` | — |
| `pallasHiddenCache:decisionReady` | `systems/world.js:8794` | `ui/recoveryEncounterPrompt.js:497` |
| `pallasHiddenCache:pickupReady` | `systems/world.js:8923` | — |
| `pallasHiddenCache:resolved` | `systems/world.js:8877` | `ui/recoveryEncounterPrompt.js:498` |
| `palletJack:drop` | `ui/palletJackPrompt.js:19` | — |
| `palletJack:lost` | `systems/palletJack.js:382` | — |
| `palletJack:offer` | `systems/palletJack.js:283` | `ui/palletJackPrompt.js:6` |
| `palletJack:phase` | `systems/palletJack.js:187` | — |
| `palletJack:released` | `systems/palletJack.js:266` | — |
| `palletJack:trail` | `ui/palletJackPrompt.js:20` | — |
| `patrol:proximity` | `systems/encounterScripts.js:448`, `systems/faction_verge.js:810` | `systems/economy.js:1834`, `systems/moralTrap.js:189` |
| `patrolBait:cleared` | `systems/patrolBait.js:330` | — |
| `patrolBait:opened` | `systems/patrolBait.js:262` | — |
| `patrolBait:voice` | `systems/patrolBait.js:93` | — |
| `pds:intercept` | `systems/countermeasures.js:459` | `audio/audioSystem.js:3161` |
| `physics:authorityStalled` | — | `ui/toasts.js:1197` |
| `physics:contactsCompleted` | — | `systems/collisionConsequences.js:210`, `systems/survivalArena.js:1100` |
| `physics:floorLanding` | `core/physics.js:1119` | `audio/audioSystem.js:3181`, `render/vfx.js:2830`, `systems/survivalArena.js:1097` |
| `physics:impact` | `core/physics.js:2725`, `core/physics.js:2729` | `audio/audioSystem.js:3179`, `combat/kernel.js:222`, `features/breakwaterSpur/runtime.js:72`, `features/industrialDisasters/physicalSite.js:505`, `features/rigWorkshop/cargoImpact.js:54`, `missions/racingOpponents.js:361`, `render/asteroidMotionPresentation.js:532`, `render/feel.js:1147`, `render/shipMicroMotion.js:1850`, `render/vfx.js:2828`, `systems/aftermathWrecks.js:1343`, `systems/asteroidSites.js:1084`, `systems/collisionConsequences.js:209`, `systems/encounterDirector.js:402`, `systems/environmentMaterials.js:268`, `systems/environmentalMachinery.js:330`, `systems/fields.js:553`, `systems/flightV3.js:288`, `systems/fragileCargo.js:419`, `systems/gamepad.js:1165`, `systems/heistFacilities.js:326`, `systems/impulseCharges.js:270`, `systems/lootShards.js:706`, `systems/masslineImpactDamage.js:60`, `systems/missions.js:1234`, `systems/npcJobsRuntime.js:1282`, `systems/plants/busDoesntMove.js:147`, `systems/plants/doorstop.js:125`, `systems/plants/ducklings.js:94`, `systems/plants/oneYank.js:128`, `systems/plants/otherSide.js:134`, `systems/plants/snaggedPod.js:113`, `systems/plants/sweepingLine.js:122`, `systems/reactiveMatter.js:584`, `systems/roadRage.js:283`, `systems/roadRage.js:347`, `systems/runSession.js:291`, `systems/ships.js:2196`, `systems/survivalArena.js:1099`, `systems/survivalResults.js:634`, `systems/swarmArena.js:1000`, `systems/swarmDrops.js:89`, `systems/volatileExposure.js:216`, `testing/motionScenarios.js:1742` |
| `pickup:collected` | `core/physics.js:2541`, `systems/combat.js:793`, `systems/mining.js:1909`, `systems/mining.js:2983`, `systems/uniqueWrecks.js:1929` | `audio/audioSystem.js:3386`, `render/vfx.js:3035`, `save/saveSystem.js:597`, `systems/economy.js:1786`, `systems/encounterDirector.js:382`, `systems/faction_meridian.js:386`, `systems/lawSecurity.js:433`, `systems/mining.js:314`, `systems/missions.js:1120`, `systems/onboarding.js:878`, `systems/plants/busDoesntMove.js:148`, `systems/plants/litter.js:73`, `systems/plants/snaggedPod.js:114`, `systems/presentationOrchestrator.js:229`, `systems/scramblePlant.js:122`, `systems/swarmDrops.js:85`, `systems/swarmEvents.js:119`, `systems/swarmFloor.js:1170`, `systems/swarmSupply.js:119`, `systems/tetherGameplay.js:348`, `systems/traffic.js:2009`, `systems/traffic.js:2010`, `systems/traffic.js:2015`, `systems/traffic.js:2019`, `systems/traffic.js:2020`, `systems/traffic.js:2024`, `systems/world.js:854`, `systems/world.js:855`, `systems/world.js:858`, `systems/world.js:873`, `systems/world.js:972` |
| `pilot:comboDetonated` | `systems/fields.js:1427` | — |
| `pilot:levelUp` | — | `render/vfx.js:2989` |
| `pilot:nodeRequested` | — | `systems/runSession.js:309` |
| `pilot:nodeTaken` | — | `render/vfx.js:2990` |
| `pilot:respecRequested` | — | `systems/runSession.js:310` |
| `pilot:xpEarned` | `world/adventureXp.js:81` | `systems/runSession.js:308` |
| `pirateDisengage:surrenderOffer` | — | `ui/pirateParleyPrompt.js:221` |
| `pirateDisengage:triggered` | `data/encounters/344-opening-hauler-raid.js:120` | `systems/combatOutcome.js:323`, `systems/encounterDirector.js:377`, `testing/bots/adventureRoute.js:109` |
| `pirateDisengage:verdict` | `ui/pirateParleyPrompt.js:199` | — |
| `pirateDisengage:yieldResolved` | — | `ui/pirateParleyPrompt.js:222` |
| `pirateParley:choose` | `ui/pirateParleyPrompt.js:154` | `systems/pirateParley.js:59` |
| `pirateParley:demand` | `systems/scanner.js:1998` | `ui/pirateParleyPrompt.js:219` |
| `pirateParley:resolved` | — | `systems/combatOutcome.js:322`, `ui/pirateParleyPrompt.js:220` |
| `pirateParley:started` | — | `systems/combatOutcome.js:321` |
| `pitborn:ballastAccreted` | `systems/faction_pitborn.js:839` | — |
| `pitborn:ballastHorn` | `systems/faction_pitborn.js:886` | — |
| `pitborn:ballastNamed` | `systems/faction_pitborn.js:896` | — |
| `pitborn:ballastStart` | `systems/faction_pitborn.js:862` | — |
| `pitborn:blacklistLifted` | `systems/faction_pitborn.js:2085` | — |
| `pitborn:blacklisted` | `systems/faction_pitborn.js:2070` | — |
| `pitborn:claimExtracted` | `systems/faction_pitborn.js:1357` | — |
| `pitborn:claimFiled` | `systems/faction_pitborn.js:1108` | — |
| `pitborn:claimForeclosed` | `systems/faction_pitborn.js:1530` | — |
| `pitborn:claimJumped` | `systems/faction_pitborn.js:1344` | — |
| `pitborn:claimLapsed` | `systems/faction_pitborn.js:1192` | — |
| `pitborn:claimSold` | `systems/faction_pitborn.js:2006` | — |
| `pitborn:collectorDown` | `systems/faction_pitborn.js:2137` | — |
| `pitborn:collectorsOut` | `systems/faction_pitborn.js:1583` | — |
| `pitborn:crowdStyle` | `systems/faction_pitborn.js:772` | — |
| `pitborn:crowdTier` | `systems/faction_pitborn.js:780` | — |
| `pitborn:cullSettled` | `systems/faction_pitborn.js:810` | — |
| `pitborn:debtDueSoon` | `systems/faction_pitborn.js:1503` | — |
| `pitborn:debtEscalated` | `systems/faction_pitborn.js:1518` | — |
| `pitborn:debtPaid` | `systems/faction_pitborn.js:1485` | — |
| `pitborn:debtPosted` | `systems/faction_pitborn.js:1158` | — |
| `pitborn:debtSettled` | `systems/faction_pitborn.js:1687` | — |
| `pitborn:debtWrittenOff` | `systems/faction_pitborn.js:1707` | — |
| `pitborn:deed` | `systems/faction_pitborn.js:710` | — |
| `pitborn:dividend` | `systems/faction_pitborn.js:1785` | — |
| `pitborn:fined` | `systems/faction_pitborn.js:2048` | — |
| `pitborn:levyCollected` | `systems/faction_pitborn.js:1647` | — |
| `pitborn:marketBought` | `systems/faction_pitborn.js:1942` | — |
| `pitborn:marketDelisted` | `systems/faction_pitborn.js:1197`, `systems/faction_pitborn.js:1813`, `systems/faction_pitborn.js:1837`, `systems/faction_pitborn.js:1914`, `systems/faction_pitborn.js:1996` | — |
| `pitborn:marketListed` | `systems/faction_pitborn.js:1867`, `systems/faction_pitborn.js:1978` | — |
| `pitborn:quotaPosted` | `systems/faction_pitborn.js:1420` | — |
| `pitborn:quotaProgress` | `systems/faction_pitborn.js:1374` | — |
| `pitborn:quotaSettled` | `systems/faction_pitborn.js:1459` | — |
| `pitborn:refused` | `systems/faction_pitborn.js:733` | — |
| `pitborn:scoreboard` | `systems/faction_pitborn.js:783` | — |
| `pitborn:shareBought` | `systems/faction_pitborn.js:1753` | — |
| `pitborn:shareSold` | `systems/faction_pitborn.js:1768` | — |
| `pitborn:suspicionFiled` | `systems/faction_pitborn.js:2025` | — |
| `pitborn:suspicionWarned` | `systems/faction_pitborn.js:2043` | — |
| `pitborn:tier` | `systems/faction_pitborn.js:715` | — |
| `pitborn:yardmasterDown` | `systems/faction_pitborn.js:947` | — |
| `pitborn:yardmasterStripped` | `systems/faction_pitborn.js:942` | — |
| `planet:bandFirst` | `systems/planetRuntime.js:619` | `systems/onboarding.js:1106` |
| `planet:collector` | `systems/planetRuntime.js:834` | `audio/audioSystem.js:3470`, `render/authoredMotion.js:1328`, `systems/onboarding.js:1100` |
| `planet:harvest` | `systems/planetRuntime.js:1007` | `audio/audioSystem.js:3471`, `systems/missions.js:1249` |
| `planet:harvestDenied` | `systems/planetRuntime.js:1014` | `audio/audioSystem.js:3472` |
| `planet:npcHarvest` | `systems/planetRuntime.js:970` | — |
| `planet:plungeStage` | `systems/planetRuntime.js:712`, `systems/planetRuntime.js:725` | `audio/audioSystem.js:3473` |
| `planet:recoveryBurn` | `systems/planetRuntime.js:809` | `audio/audioSystem.js:3474` |
| `planet:registered` | `systems/planetRuntime.js:320` | — |
| `planet:unregistered` | `systems/planetRuntime.js:509` | — |
| `plants:stalledStringFlash` | `systems/plants/stalledStringPlant.js:309` | — |
| `plants:wrongWayStandDown` | `systems/plants/wrongWay.js:309` | — |
| `player:death` | `systems/combat.js:957`, `systems/combat.js:1131`, `systems/world.js:8158` | `audio/audioSystem.js:3286`, `features/stormChase/runtime.js:637`, `render/feel.js:1087`, `render/shipMicroMotion.js:1861`, `render/timeBeats.js:46`, `render/vfx.js:2933`, `save/saveSystem.js:604`, `sim/killcamTape.js:476`, `systems/aftermathWrecks.js:1340`, `systems/crew.js:125`, `systems/encounterDirector.js:440`, `systems/flightV3.js:293`, `systems/input.js:1689`, `systems/lawSecurity.js:432`, `systems/lossLedger.js:461`, `systems/masslineTelemetry.js:128`, `systems/missions.js:1310`, `systems/onboarding.js:729`, `systems/onboarding.js:785`, `systems/plants/pl88Crowd.js:35`, `systems/shieldPylons.js:252`, `systems/special500DeathBell.js:61`, `systems/special500ReadEverything.js:39`, `systems/surrenderRecovery.js:104`, `systems/survivalResults.js:646`, `systems/survivalRun.js:182`, `systems/survivorPod.js:744`, `systems/tetherGameplay.js:310`, `systems/world.js:828`, `ui/confirm.js:392`, `ui/impoundPayPrompt.js:87`, `ui/survivalHud.js:726` |
| `player:recoveryFailed` | `systems/combat.js:1184` | `ui/screens/gameOver.js:624` |
| `player:recoveryRequested` | `ui/screens/gameOver.js:537`, `ui/screens/gameOver.js:550` | `systems/combat.js:431` |
| `player:respawn` | `systems/combat.js:1273` | `audio/audioSystem.js:3287`, `render/shipMicroMotion.js:1860`, `save/saveSystem.js:605`, `save/saveSystem.js:700`, `sim/killcamTape.js:473`, `systems/flightV3.js:294`, `systems/input.js:1690`, `systems/missions.js:1311`, `systems/tetherGameplay.js:311`, `ui/screens/gameOver.js:616` |
| `player:scannedByPatrol` | `systems/economy.js:5738` | `render/authoredMotion.js:1307`, `render/vfx.js:2920`, `systems/lawSecurity.js:448`, `systems/missions.js:1300` |
| `poi:discovered` | `data/encounters/1310-tether-memorial-line.js:217`, `systems/world.js:1235`, `systems/world.js:7750`, `systems/world.js:7848`, `systems/world.js:8475`, `systems/world.js:8505` | `audio/audioSystem.js:3517`, `systems/encounterDirector.js:413`, `systems/world.js:913`, `world/adventureXp.js:125` |
| `poi:identified` | `systems/world.js:7855`, `systems/world.js:8506` | `systems/encounterDirector.js:414`, `systems/missions.js:1037`, `systems/world.js:914` |
| `postEndingReplay:cycleCompleted` | — | `systems/sectorSim.js:137`, `ui/screens/missionLog.js:2913` |
| `postEndingReplay:route` | `systems/postEndingReplay.js:288` | `ui/screens/missionLog.js:2912` |
| `presentation:audioCue` | `render/vfx.js:6109`, `systems/presentationAdapters.js:319`, `systems/presentationAdapters.js:712` | — |
| `presentation:cameraCue` | `systems/presentationAdapters.js:624` | — |
| `presentation:caption` | `audio/audioSystem.js:8779`, `features/breakwaterSpur/presentation.js:118`, `features/salvageTender/presentation.js:69`, `systems/asteroidSites.js:4183`, `systems/asteroidSites.js:4240`, `systems/factionPresence.js:1242`, `systems/factionPresence.js:1696`, `systems/factionPresence.js:1711`, `systems/factionPresence.js:1729`, `systems/factionPresence.js:1791`, `systems/presentationAdapters.js:812`, `systems/shipjack.js:92`, `systems/story.js:1243`, `systems/story.js:1495` | — |
| `presentation:cue` | `data/encounters/8301-the-shelf-drop.js:316`, `data/encounters/8303-the-blackout-courier.js:260`, `data/encounters/8303-the-blackout-courier.js:420`, `data/encounters/8303-the-blackout-courier.js:561`, `data/encounters/8305-countersign.js:121`, `data/encounters/8306-fourth-toll.js:219`, `data/encounters/8306-fourth-toll.js:449`, `features/derelictExpedition/runtime.js:600`, `systems/aftermathWrecks.js:1821`, `systems/cargo.js:1613`, `systems/planetRuntime.js:736`, `systems/salvageActions.js:274`, `systems/salvageActions.js:481` | `audio/audioSystem.js:3673`, `render/vfx.js:3029`, `render/vfx.js:3030`, `render/vfx.js:3031`, `systems/presentationAdapters.js:341` |
| `presentation:cueApplied` | `systems/presentationAdapters.js:605` | — |
| `presentation:uiCue` | `systems/presentationAdapters.js:516`, `systems/presentationAdapters.js:790` | — |
| `presentation:vfxCue` | `combat/kernel.js:423`, `data/encounters/1322-the-shadow-ring.js:171`, `features/towjaw/presentation.js:293`, `render/feel.js:1512`, `render/shipMicroMotion.js:1575`, `render/vfx.js:3054`, `systems/bombs.js:1414`, `systems/fields.js:2100`, `systems/fields.js:2387`, `systems/fields.js:3073`, `systems/fields.js:3126`, `systems/hullBurst.js:239`, `systems/hullBurst.js:351`, `systems/hullBurst.js:402`, `systems/hullBurst.js:433`, `systems/hullBurst.js:619`, `systems/massSeed.js:568`, `systems/massSeed.js:684`, `systems/massSeed.js:778`, `systems/massSeed.js:822`, `systems/masslineThrow.js:157`, `systems/missions.js:2067`, `systems/missions.js:5918`, `systems/planetRuntime.js:1037`, `systems/presentationAdapters.js:674`, `systems/special500DockLedger.js:205`, `systems/special500Spectacle.js:167`, `systems/special500Spectacle.js:180`, `systems/tumbleStates.js:759`, `systems/tumbleStates.js:869`, `systems/volatileExposure.js:483`, `systems/volatileExposure.js:557`, `systems/weapons.js:2816`, `systems/weapons.js:2932`, `systems/weapons.js:3066`, `systems/weapons.js:4737` | `render/vfx.js:3034` |
| `projectile:bank` | — | `render/vfx.js:2819` |
| `projectile:bounced` | `systems/weapons.js:2696` | `render/vfx.js:2818`, `systems/runSession.js:292`, `systems/survivalResults.js:611` |
| `projectile:hit` | `core/physics.js:1635`, `core/physics.js:1670`, `core/physics.js:2739`, `data/encounters/705-the-nest.js:402`, `systems/sectorSim.js:751` | `audio/audioSystem.js:3154`, `combat/tetherWebs.js:61`, `render/vfx.js:2813`, `runtime/laneSimulationService.js:3104`, `systems/bombs.js:700`, `systems/combat.js:423`, `systems/gamepad.js:1303`, `systems/missions.js:1254`, `systems/runSession.js:293` |
| `projectile:nearMiss` | `core/physics.js:2031` | `audio/audioSystem.js:3157`, `systems/presentationOrchestrator.js:186` |
| `projectile:pierced` | `systems/weapons.js:2653` | `systems/runSession.js:294`, `systems/survivalResults.js:612` |
| `projectile:ricochet` | — | `render/vfx.js:2820` |
| `quiet:routeSold` | `data/encounters/702-the-swap.js:52` | — |
| `quill:archiveRebound` | `systems/quill.js:777` | — |
| `quill:errandAnswered` | `systems/quill.js:766` | — |
| `quill:errandArmed` | `systems/quill.js:744` | — |
| `quill:folioBurned` | `systems/quill.js:710` | — |
| `quill:folioMinted` | `systems/quill.js:544` | — |
| `quill:folioSeized` | `systems/quill.js:865` | — |
| `quill:folioSold` | `systems/quill.js:677` | — |
| `quill:forgeryDetected` | `systems/quill.js:727` | — |
| `quill:redactorKilled` | `systems/quill.js:908` | — |
| `quill:redactorSpawned` | `systems/quill.js:799` | — |
| `quill:redactorWithdrew` | `systems/quill.js:839` | — |
| `race:abort` | — | `systems/missions.js:1335` |
| `race:ended` | `systems/missions.js:6258` | — |
| `race:launchFailed` | — | `save/saveSystem.js:658` |
| `race:reset` | — | `systems/missions.js:1333` |
| `race:restart` | `ui/input.js:866` | `systems/missions.js:1334` |
| `race:restarted` | `systems/missions.js:4367` | — |
| `race:toggleView` | `ui/input.js:858`, `ui/input.js:2012` | — |
| `range:opened` | `ui/screens/range.js:2716` | `systems/onboarding.js:772` |
| `ravel:cast` | `systems/ravel.js:176` | — |
| `ravel:destroyed` | `systems/ravel.js:211` | — |
| `ravel:hit` | `systems/ravel.js:190` | — |
| `ravel:pacified` | `systems/ravel.js:199` | — |
| `ravel:telegraph` | `systems/ravel.js:157` | — |
| `ravel:unthreaded` | `systems/ravel.js:196` | — |
| `ravel:voice` | `systems/ravel.js:130` | — |
| `reach:trophyHung` | `data/encounters/705-the-nest.js:269` | — |
| `recovery:choose` | `ui/recoveryEncounterPrompt.js:333` | — |
| `recovery:completed` | `systems/onboarding.js:3720` | `ui/recoveryEncounterPrompt.js:492` |
| `recovery:vent` | `ui/recoveryEncounterPrompt.js:291` | — |
| `redKite:aborted` | `systems/redKite.js:182` | — |
| `redKite:course` | `ui/redKitePrompt.js:18` | — |
| `redKite:finished` | `systems/redKite.js:208` | — |
| `redKite:offer` | `systems/redKite.js:160` | `ui/redKitePrompt.js:6` |
| `redKite:start` | `ui/redKitePrompt.js:19` | — |
| `redKite:started` | `systems/redKite.js:175` | — |
| `regionalEcology:applied` | — | `ui/sectorPostcard.js:280` |
| `regionalEcology:changed` | — | `ui/sectorPostcard.js:281` |
| `repair:canisterApplied` | `systems/combat.js:570` | — |
| `rescue:beat` | `systems/onboarding.js:3693`, `systems/onboarding.js:3749` | — |
| `rescue:complete` | `systems/onboarding.js:3701` | — |
| `rescue:started` | `systems/onboarding.js:3125` | `systems/onboarding.js:730` |
| `rescuedWorker:returned` | `systems/rescuedWorkerReturn.js:489` | — |
| `research:pointsChanged` | `systems/missionObjectiveOps.js:955`, `systems/missionObjectiveOps.js:1009`, `systems/missionObjectiveOps.js:1043`, `systems/missionObjectiveOps.js:1097`, `systems/missionStoryOps.js:2636`, `systems/missions.js:5817`, `systems/missions.js:5833` | `ui/alerts.js:717` |
| `resonance:patrolQueued` | `systems/encounterDirector.js:3679` | — |
| `resonance:scanCompleted` | `systems/scanner.js:1607` | `systems/encounterDirector.js:445` |
| `rhythm:phase` | `systems/encounterDirector.js:665` | — |
| `rigWorkshop:changed` | `features/rigWorkshop/runtime.js:346` | — |
| `rigWorkshop:delivered` | `features/rigWorkshop/jobs.js:293` | — |
| `rigWorkshop:feedback` | `features/rigWorkshop/runtime.js:351` | — |
| `rigWorkshop:prompt` | `features/rigWorkshop/runtime.js:364` | — |
| `rigWorkshop:promptClosed` | `features/rigWorkshop/runtime.js:369` | — |
| `rookWreck:appraised` | `systems/rookBooth.js:681` | — |
| `rookWreck:countered` | `systems/rookBooth.js:522` | — |
| `rookWreck:delivered` | `systems/rookBooth.js:586` | `systems/missions.js:1105` |
| `rookWreck:disputeFiled` | `systems/rookBooth.js:647` | — |
| `rookWreck:offerLapsed` | `systems/rookBooth.js:490` | — |
| `rookWreck:padRefused` | `systems/rookBooth.js:663` | — |
| `rubric:destroyed` | `systems/rubric.js:370` | — |
| `rubric:last` | `systems/rubric.js:525` | — |
| `rubric:marked` | `systems/rubric.js:454` | — |
| `rubric:voice` | `systems/rubric.js:270` | — |
| `ruckus:pulse` | `systems/ruckus.js:213` | — |
| `ruckus:retrieved` | `systems/ruckus.js:198` | — |
| `ruckus:state` | `systems/ruckus.js:147` | — |
| `ruckus:voice` | `systems/ruckus.js:141` | — |
| `rumor:ghostConvoy` | `systems/lossLedger.js:372` | `ui/station/barContacts.js:180` |
| `run:arenaIntroComplete` | — | `systems/survivalRun.js:154` |
| `run:awardRequested` | `systems/swarmBrood.js:4204`, `systems/swarmEvents.js:222`, `systems/swarmEvents.js:364`, `ui/sandbox/sandboxSetup.js:1481`, `ui/sandbox/sandboxSetup.js:1496` | `systems/runSession.js:298`, `systems/swarmDrops.js:90` |
| `run:awarded` | — | `runtime/laneSimulationService.js:2113`, `systems/survivalRun.js:167`, `systems/swarmFloor.js:1171`, `ui/survivalHud.js:656` |
| `run:beginRequested` | `ui/sandbox/sandboxSetup.js:1377`, `ui/sandbox/sandboxSetup.js:1434` | `systems/runSession.js:263` |
| `run:breathEndRequested` | — | `systems/survivalRun.js:173` |
| `run:circuitChoiceApplied` | — | `systems/survivalDraft.js:157` |
| `run:circuitChoiceRequested` | — | `systems/survivalRun.js:179` |
| `run:comboSeen` | — | `systems/swarmJuice.js:271` |
| `run:draftLockChanged` | — | `runtime/laneSimulationService.js:1865` |
| `run:draftLockRequested` | — | `systems/survivalDraft.js:165` |
| `run:draftPickRequested` | `ui/loadingPresenter.js:1160`, `ui/loadingPresenter.js:1168`, `ui/screens/crucibleDraft.js:1503`, `ui/screens/crucibleDraft.js:1763` | `systems/survivalDraft.js:154` |
| `run:draftRerollRequested` | — | `systems/survivalDraft.js:166` |
| `run:draftResolved` | — | `systems/survivalRun.js:170`, `ui/loadingPresenter.js:1485` |
| `run:endRequested` | `save/saveSystem.js:8110` | `systems/runSession.js:296` |
| `run:ended` | — | `audio/audioSystem.js:3440`, `render/feel.js:1000`, `systems/fields.js:530`, `systems/mines.js:128`, `systems/survivalAnnounce.js:499`, `systems/survivalArena.js:1107`, `systems/survivalDraft.js:181`, `systems/survivalResults.js:683`, `systems/survivalRun.js:151`, `systems/survivalWave.js:319`, `systems/swarmArena.js:1005`, `systems/swarmChain.js:178`, `systems/swarmDrops.js:94`, `systems/swarmElites.js:182`, `systems/swarmEvents.js:116`, `systems/swarmFortify.js:193`, `systems/swarmJuice.js:285`, `systems/swarmLegendaries.js:127`, `systems/swarmSupply.js:121`, `ui/contextWheel.js:398`, `ui/encounterChoicePrompt.js:157`, `ui/hud.js:5892`, `ui/loadingPresenter.js:1495`, `ui/stuntCallout.js:1074`, `ui/survivalHud.js:703`, `ui/swarmJuiceHud.js:400`, `ui/swarmTeaching.js:845` |
| `run:extractionRequested` | `systems/survivalExtraction.js:30` | `systems/survivalRun.js:174` |
| `run:levelUp` | — | `systems/survivalAnnounce.js:497`, `ui/survivalHud.js:657` |
| `run:loadoutReady` | `ui/sandbox/sandboxSetup.js:1528` | `systems/ships.js:2251`, `systems/survivalRun.js:152`, `systems/swarmSupply.js:114`, `systems/world.js:909` |
| `run:modifierChosen` | — | `systems/survivalRun.js:171` |
| `run:modifierRecordRequested` | `ui/sandbox/sandboxSetup.js:1156` | `systems/runSession.js:300` |
| `run:modifierRecorded` | — | `systems/survivalArena.js:1090` |
| `run:objectiveKill` | — | `ui/swarmJuiceHud.js:375` |
| `run:openingLessonReleased` | — | `systems/survivalAnnounce.js:495`, `systems/survivalArena.js:1102`, `systems/swarmArena.js:1001` |
| `run:openingPrepareRequested` | `ui/sandbox/sandboxSetup.js:1529` | `systems/survivalRun.js:153` |
| `run:partialBankRequested` | `systems/survivalExtraction.js:71` | `systems/survivalRun.js:175` |
| `run:pilotCardRequested` | — | `systems/runSession.js:303` |
| `run:pilotOffered` | — | `audio/audioSystem.js:3402` |
| `run:pilotRerollRequested` | — | `systems/runSession.js:304` |
| `run:primitiveRanked` | — | `audio/audioSystem.js:3416`, `systems/swarmJuice.js:268` |
| `run:refitChanged` | — | `ui/screens/crucibleDraft.js:2746` |
| `run:refitCloseRequested` | `ui/screens/crucibleDraft.js:3169`, `ui/screens/crucibleDraft.js:3172` | `systems/survivalDraft.js:158` |
| `run:refitClosed` | — | `systems/survivalRun.js:172` |
| `run:refitFitRequested` | — | `systems/survivalDraft.js:159` |
| `run:refitSellRequested` | — | `systems/survivalDraft.js:164` |
| `run:refitStripRequested` | — | `systems/survivalDraft.js:160` |
| `run:resultsReady` | — | `systems/achievements.js:1461`, `ui/stuntCallout.js:1085`, `ui/swarmTeaching.js:846`, `ui/uiRoot.js:1697` |
| `run:retireRequested` | — | `systems/runSession.js:297` |
| `run:roleProblemStamped` | `systems/survivalSwarm.js:248` | — |
| `run:spendRejected` | — | `runtime/laneSimulationService.js:2105`, `systems/survivalDraft.js:170`, `systems/swarmFloor.js:1173` |
| `run:spendRequested` | `systems/swarmCourseTwists.js:433` | `systems/runSession.js:299` |
| `run:spent` | — | `runtime/laneSimulationService.js:2124`, `systems/survivalDraft.js:169`, `systems/swarmFloor.js:1172` |
| `run:started` | — | `audio/audioSystem.js:3408`, `render/feel.js:999`, `runtime/laneSimulationService.js:1277`, `save/saveSystem.js:611`, `sim/killcamTape.js:469`, `systems/achievements.js:1464`, `systems/combatOutcome.js:311`, `systems/plants/pl70HadEnough.js:58`, `systems/survivalAnnounce.js:478`, `systems/survivalResults.js:599`, `systems/survivalRun.js:149`, `systems/swarmArena.js:1008`, `systems/swarmChain.js:181`, `systems/swarmDrops.js:97`, `systems/swarmElites.js:181`, `systems/swarmEvents.js:118`, `systems/swarmFortify.js:191`, `systems/swarmJuice.js:284`, `systems/swarmLegendaries.js:126`, `systems/swarmSupply.js:124`, `systems/travelLanes.js:554`, `ui/alerts.js:638`, `ui/contextWheel.js:397`, `ui/survivalHud.js:658`, `ui/swarmJuiceHud.js:399`, `ui/swarmTeaching.js:841`, `ui/uiRoot.js:1707` |
| `run:swarmDeepContinued` | — | `systems/survivalResults.js:684` |
| `run:swarmDeepRequested` | `ui/screens/crucible.js:4431`, `ui/screens/crucible.js:4751` | `systems/survivalRun.js:176` |
| `run:threatRequested` | — | `systems/runSession.js:305` |
| `run:transitionRequested` | `systems/survivalRun.js:1288` | `systems/runSession.js:264` |
| `run:transitioned` | — | `systems/fields.js:538`, `systems/mines.js:131`, `systems/runSession.js:269`, `systems/survivalAnnounce.js:498`, `systems/survivalDraft.js:153`, `systems/survivalResults.js:682`, `systems/survivalRun.js:150`, `systems/survivalWave.js:318`, `systems/swarmSupply.js:115` |
| `run:waveCleared` | `runtime/laneSimulationService.js:2696` | `systems/achievements.js:1440`, `systems/fields.js:529`, `systems/mines.js:127`, `systems/survivalAnnounce.js:496`, `systems/survivalArena.js:1101`, `systems/survivalResults.js:632`, `systems/swarmEvents.js:115`, `systems/swarmLegendaries.js:125`, `ui/encounterChoicePrompt.js:157` |
| `run:waveIntroComplete` | — | `systems/survivalRun.js:155` |
| `run:waveMaterialized` | — | `systems/survivalAnnounce.js:481` |
| `run:wavePlanFailed` | — | `systems/survivalResults.js:647` |
| `run:wavePlanned` | — | `systems/survivalAnnounce.js:479`, `systems/survivalArena.js:1091`, `systems/survivalWave.js:316`, `systems/swarmArena.js:996`, `systems/swarmFortify.js:192`, `systems/swarmJuice.js:240`, `systems/tetherGameplay.js:349`, `ui/survivalHud.js:706` |
| `run:waveProgress` | — | `ui/survivalHud.js:707` |
| `run:waveStarted` | — | `systems/survivalAnnounce.js:480`, `systems/survivalResults.js:629`, `systems/survivalWave.js:317`, `systems/swarmArena.js:997`, `systems/swarmEvents.js:114`, `systems/swarmJuice.js:241`, `ui/encounterChoicePrompt.js:157`, `ui/screens/pause.js:154`, `ui/swarmJuiceHud.js:398`, `ui/swarmTeaching.js:784` |
| `ruud:cut` | `systems/ruud.js:462` | — |
| `ruud:spared` | `systems/ruud.js:435` | — |
| `ruud:stamp` | `systems/ruud.js:379` | — |
| `ruud:voice` | `systems/ruud.js:326`, `systems/ruud.js:378` | — |
| `sable:demonstrated` | `ui/station/screens/shipworks.js:6111` | — |
| `salvage:actionRead` | `systems/salvageActions.js:220` | — |
| `salvage:bayCashedIn` | `systems/cargo.js:1654` | `systems/onboarding.js:887` |
| `salvage:changed` | `systems/cargo.js:731`, `systems/cargo.js:1657` | `systems/onboarding.js:883` |
| `salvage:claimJumped` | `systems/mining.js:2520` | `systems/missions.js:1356` |
| `salvage:communicatorFound` | `systems/salvage.js:1272` | `systems/encounterDirector.js:415`, `systems/story.js:302`, `ui/wreckChoicePrompt.js:50` |
| `salvage:completed` | `systems/gravedigger.js:1177`, `systems/mining.js:2334`, `systems/mining.js:2385`, `systems/rookBooth.js:600` | `render/vfx.js:2938`, `systems/aftermathWrecks.js:1363`, `systems/lawSecurity.js:440`, `systems/missions.js:1163`, `systems/missions.js:1357`, `systems/story.js:284`, `systems/world.js:926` |
| `salvage:cookerFlight` | `systems/salvageActions.js:476` | — |
| `salvage:coreDetonated` | `systems/salvageActions.js:624` | — |
| `salvage:coreEjected` | `systems/salvageActions.js:271` | `render/authoredMotion.js:1314` |
| `salvage:cutComplete` | `systems/mining.js:789` | `audio/audioSystem.js:3448`, `render/authoredMotion.js:1280`, `render/vfx.js:2937` |
| `salvage:fieldVulture` | `systems/e1EncounterRuntime.js:454` | `systems/salvage.js:175` |
| `salvage:npcExtraction` | `systems/trafficRoleOps.js:2534` | `render/authoredMotion.js:1279` |
| `salvage:npcUnload` | `features/salvageOutfits/physical.js:487`, `systems/trafficCausalChainOps.js:2525` | `systems/economy.js:1790` |
| `salvage:placed` | `systems/salvage.js:586` | `systems/lossInvestigation.js:126`, `systems/npcJobsRuntime.js:1253`, `systems/survivorPod.js:719` |
| `salvage:reactorBurst` | `systems/salvageActions.js:730` | — |
| `salvage:reactorTowedClear` | `systems/salvageActions.js:335` | `systems/salvage.js:171` |
| `salvage:reactorVented` | `systems/salvageActions.js:235` | — |
| `salvage:sortDelivered` | `systems/salvage.js:1092` | — |
| `salvage:sortImpact` | `systems/salvage.js:1026` | — |
| `salvage:sortLost` | `systems/salvage.js:1122` | — |
| `salvage:sortSeparated` | `systems/salvage.js:990` | — |
| `salvage:ventReactor` | — | `systems/salvageActions.js:132` |
| `salvageOutfits:agreement` | `features/salvageOutfits/index.js:504`, `features/salvageOutfits/index.js:541` | — |
| `salvageOutfits:choose` | `features/salvageOutfits/presentation.js:65` | — |
| `salvageOutfits:completed` | `features/salvageOutfits/index.js:216` | — |
| `salvageOutfits:delivered` | `features/salvageOutfits/index.js:390` | — |
| `salvageOutfits:mistake` | `features/salvageOutfits/index.js:319` | — |
| `salvageOutfits:offer` | `features/salvageOutfits/index.js:419`, `features/salvageOutfits/index.js:454`, `features/salvageOutfits/index.js:467` | — |
| `salvageOutfits:offerClosed` | `features/salvageOutfits/index.js:460` | — |
| `salvageOutfits:radio` | `features/salvageOutfits/index.js:70` | — |
| `salvageOutfits:started` | `features/salvageOutfits/index.js:125` | — |
| `salvageTender:action` | `features/salvageTender/prompts.js:32` | — |
| `salvageTender:close` | `features/salvageTender/runtime.js:102` | — |
| `salvageTender:cue` | `features/salvageTender/runtime.js:98` | `features/salvageTender/presentation.js:49` |
| `salvageTender:disabled` | `features/salvageTender/physical.js:635` | — |
| `salvageTender:discovered` | `features/salvageTender/runtime.js:117` | — |
| `salvageTender:offer` | `features/salvageTender/runtime.js:386` | — |
| `salvageTender:podPatched` | `features/salvageTender/physical.js:461` | — |
| `salvageTender:rackReleased` | `features/salvageTender/physical.js:595` | — |
| `salvageTender:reset` | `features/salvageTender/runtime.js:585`, `features/salvageTender/runtime.js:591` | — |
| `salvageWatch:repairWork` | `data/encounters/362-the-salvage-watch.js:471` | — |
| `save:backup` | `save/saveSystem.js:3139` | `ui/screens/saveLoad.js:1349` |
| `save:completed` | `save/saveSystem.js:3248` | `core/gameStartRecovery.js:237`, `main.js:455`, `runtime/laneSystemFacades.js:75`, `save/storageHealth.js:37`, `ui/screens/saveLoad.js:1335`, `ui/toasts.js:59`, `ui/uiRoot.js:677` |
| `save:deleted` | — | `core/gameStartRecovery.js:253`, `main.js:462`, `runtime/laneSystemFacades.js:76`, `ui/screens/saveLoad.js:1339` |
| `save:dirty` | `features/industrialDisasters/runtime.js:465`, `features/shipbreakingYard/runtime.js:124`, `features/shipbreakingYard/runtime.js:283`, `features/shipbreakingYard/runtime.js:444`, `shipjack/fleetOperations.js:72`, `shipjack/fleetOperations.js:152`, `shipjack/fleetOperations.js:170`, `systems/ruckus.js:91`, `systems/shipjack.js:81` | `save/saveSystem.js:581` |
| `save:durabilitySettled` | `runtime/laneSimulationService.js:2481`, `runtime/laneSimulationService.js:2483`, `runtime/laneSimulationService.js:2491`, `runtime/laneSimulationService.js:2493`, `runtime/laneSimulationService.js:2501`, `runtime/laneSimulationService.js:2503` | `runtime/laneSystemFacades.js:40` |
| `save:envelopePrepared` | `save/saveSystem.js:6783`, `save/saveSystem.js:6852`, `save/saveSystem.js:6900` | `main.js:537`, `ui/loadingPresenter.js:1583` |
| `save:envelopeSpecPrepared` | `save/saveSystem.js:3872` | `main.js:536`, `ui/screens/saveLoad.js:1363` |
| `save:error` | `main.js:554`, `main.js:1738`, `main.js:1800`, `runtime/laneSimulationService.js:2977`, `runtime/laneSimulationService.js:3240`, `save/saveSystem.js:2094`, `save/saveSystem.js:3353`, `save/saveSystem.js:6479`, `save/saveSystem.js:6500`, `save/saveSystem.js:6525`, `save/saveSystem.js:6565`, `save/saveSystem.js:6592`, `save/saveSystem.js:6609`, `save/saveSystem.js:6619`, `save/saveSystem.js:6672`, `save/saveSystem.js:6711`, `save/saveSystem.js:6842`, `save/saveSystem.js:6863`, `save/saveSystem.js:6882`, `save/saveSystem.js:6895`, `save/saveSystem.js:6932`, `save/saveSystem.js:7164`, `save/saveSystem.js:7187`, `save/saveSystem.js:7205`, `save/saveSystem.js:7416`, `save/saveSystem.js:7430`, `save/saveSystem.js:7538`, `save/saveSystem.js:7556`, `save/saveSystem.js:7594`, `save/saveSystem.js:7637`, `save/saveSystem.js:7675`, `save/saveSystem.js:7802`, `save/saveSystem.js:7880`, `save/saveSystem.js:7885`, `save/saveSystem.js:8087`, `save/saveSystem.js:8842`, `save/saveSystem.js:8854`, `save/saveSystem.js:8922`, `save/saveSystem.js:9956`, `save/saveSystem.js:9968`, `save/saveSystem.js:9974`, `save/saveSystem.js:9993`, `save/saveSystem.js:10003`, `save/saveSystem.js:10021`, `save/saveSystem.js:10125`, `save/saveSystem.js:10153`, `ui/screens/saveLoad.js:2185` | `core/gameStartRecovery.js:57`, `core/gameStartRecovery.js:247`, `features/derelictExpedition/runtime.js:149`, `features/stormChase/runtime.js:647`, `systems/aftermathWrecks.js:1378`, `systems/asteroidSites.js:1083`, `systems/automation.js:642`, `systems/encounterDirector.js:370`, `systems/faction_understory.js:757`, `systems/special500Confessional.js:141`, `systems/survivorPod.js:742`, `systems/traffic.js:2050`, `ui/loadingPresenter.js:1536`, `ui/screenManager.js:775`, `ui/screens/mainMenu.js:967`, `ui/screens/mainMenu.js:1479`, `ui/screens/saveLoad.js:1312`, `ui/screens/saveLoad.js:1350`, `ui/uiRoot.js:711` |
| `save:exportRecovery` | `save/saveSystem.js:9905`, `save/saveSystem.js:9937` | `ui/toasts.js:1178` |
| `save:failed` | `save/saveSystem.js:1652` | — |
| `save:loadSpeculationTarget` | `ui/screens/gameOver.js:885`, `ui/screens/pause.js:1409`, `ui/screens/saveLoad.js:1487`, `ui/screens/saveLoad.js:1646` | `save/saveSystem.js:514` |
| `save:loaded` | `save/saveSystem.js:8714` | `audio/audioSystem.js:3980`, `audio/bombAudio.js:690`, `audio/fieldAudio.js:319`, `combat/kernel.js:225`, `combat/tetherWebs.js:70`, `core/coreSystem.js:750`, `core/physics.js:280`, `features/breakwaterSpur/runtime.js:84`, `features/derelictExpedition/runtime.js:144`, `features/stormChase/runtime.js:642`, `features/towjaw/runtime.js:287`, `main.js:461`, `main.js:678`, `render/feel.js:989`, `render/shipMicroMotion.js:1843`, `render/vfx.js:2916`, `render/vfx.js:2927`, `render/vfx/hazardArcVfx.js:360`, `render/vfx/hazardFireVfx.js:361`, `render/vfx/hazardRadiationVfx.js:234`, `render/vfx/hazardShieldBellVfx.js:286`, `runtime/laneSimulationService.js:1278`, `runtime/laneSimulationService.js:1386`, `runtime/laneSimulationService.js:2163`, `save/saveSystem.js:607`, `save/saveSystem.js:645`, `sim/killcamTape.js:472`, `systems/aftermathWrecks.js:1377`, `systems/aiEncounter.js:135`, `systems/asteroidFormations.js:127`, `systems/asteroidSites.js:907`, `systems/asteroidSites.js:1073`, `systems/autoTargetAssist.js:159`, `systems/automation.js:629`, `systems/beacons.js:55`, `systems/bombs.js:699`, `systems/collisionConsequences.js:223`, `systems/combat.js:473`, `systems/combatOutcome.js:288`, `systems/contractClauses.js:391`, `systems/countermeasures.js:220`, `systems/difficultyDirector.js:159`, `systems/dockingCorridor.js:85`, `systems/economy.js:1855`, `systems/economyContracts.js:284`, `systems/encounterDirector.js:369`, `systems/environmentalMachinery.js:337`, `systems/factionPresence.js:508`, `systems/factionPresence.js:519`, `systems/faction_archive.js:622`, `systems/faction_frontier.js:507`, `systems/faction_helix.js:532`, `systems/faction_meridian.js:387`, `systems/faction_understory.js:745`, `systems/faction_vael.js:480`, `systems/fields.js:541`, `systems/flightV3.js:244`, `systems/gateControlDirector.js:79`, `systems/hazardTotems.js:976`, `systems/heat.js:426`, `systems/heistFacilities.js:338`, `systems/impoundGrudge.js:398`, `systems/impoundLot.js:1097`, `systems/impulseCharges.js:281`, `systems/lawSecurity.js:429`, `systems/lineProgression.js:47`, `systems/longBerth.js:67`, `systems/lossInvestigation.js:132`, `systems/massSeed.js:267`, `systems/massSeed.js:270`, `systems/masslineSnares.js:140`, `systems/masslineTelemetry.js:123`, `systems/mines.js:126`, `systems/mining.js:330`, `systems/missions.js:969`, `systems/npcJobsRuntime.js:1221`, `systems/npcJobsRuntime.js:1230`, `systems/npcJobsRuntime.js:1289`, `systems/npcJobsRuntime.js:1292`, `systems/onboarding.js:647`, `systems/pirateDisguise.js:441`, `systems/planetRuntime.js:212`, `systems/plants/busDoesntMove.js:150`, `systems/plants/deadLane.js:109`, `systems/plants/doorstop.js:127`, `systems/plants/farBerth.js:187`, `systems/plants/mooringAlarms.js:108`, `systems/plants/oneYank.js:130`, `systems/plants/orphanWreck.js:105`, `systems/plants/otherSide.js:142`, `systems/plants/snaggedPod.js:117`, `systems/plants/someonesCourse.js:129`, `systems/plants/theOtherName.js:94`, `systems/plants/twoNames.js:102`, `systems/plants/yourWake.js:106`, `systems/presentationAdapters.js:348`, `systems/presentationOrchestrator.js:299`, `systems/routeFollower.js:438`, `systems/rubberneckers.js:99`, `systems/runSession.js:328`, `systems/salvageActions.js:136`, `systems/scanner.js:1177`, `systems/scramblePlant.js:124`, `systems/sectorSim.js:131`, `systems/shieldPylons.js:251`, `systems/ships.js:2072`, `systems/stationContactLoadBoundary.js:91`, `systems/stationSideEventDirector.js:106`, `systems/story.js:170`, `systems/survivalArena.js:1119`, `systems/survivorPod.js:740`, `systems/swarmDrops.js:93`, `systems/swarmFortify.js:199`, `systems/swarmLegendaries.js:130`, `systems/tetherGameplay.js:307`, `systems/titles.js:602`, `systems/traffic.js:1953`, `systems/traffic.js:2005`, `systems/traffic.js:2068`, `systems/traffic.js:2094`, `systems/traffic.js:2104`, `systems/traffic.js:2107`, `systems/travelLanes.js:552`, `systems/tumbleStates.js:153`, `systems/uniqueLootAbilities.js:163`, `systems/wingmen.js:168`, `systems/world.js:894`, `ui/aftermathChoicePrompt.js:116`, `ui/alerts.js:712`, `ui/automationPayoff.js:100`, `ui/bandHud.js:160`, `ui/capitalBossOverlayMount.js:740`, `ui/cargoConscience.js:146`, `ui/hudLayout.js:123`, `ui/loadingPresenter.js:1591`, `ui/miningHud.js:276`, `ui/moralTrapPrompt.js:43`, `ui/screens/mainMenu.js:971`, `ui/uiRoot.js:685`, `ui/uiRoot.js:1723`, `ui/voiceArbiter.js:533`, `ui/wreckChoicePrompt.js:67` |
| `save:recovered` | `save/saveSystem.js:6419` | `ui/screens/saveLoad.js:1348`, `ui/uiRoot.js:697` |
| `save:restoreCommitted` | `save/saveSystem.js:8824` | `core/gameStartRecovery.js:225`, `runtime/presentationRegistry.js:109`, `runtime/workerContinueTransition.js:17` |
| `save:restoring` | `save/saveSystem.js:8115` | `core/coreSystem.js:741`, `features/breakwaterSpur/presentation.js:33`, `features/breakwaterSpur/presentation.js:249`, `features/breakwaterSpur/runtime.js:83`, `features/derelictExpedition/runtime.js:138`, `features/stormChase/runtime.js:639`, `main.js:679`, `render/feel.js:988`, `render/vfx.js:2754`, `render/vfx.js:2915`, `render/vfx.js:2926`, `runtime/presentationRegistry.js:107`, `save/saveSystem.js:654`, `systems/aftermathWrecks.js:1376`, `systems/asteroidSites.js:1064`, `systems/autoTargetAssist.js:156`, `systems/automation.js:622`, `systems/beacons.js:56`, `systems/cloak.js:104`, `systems/encounterDirector.js:362`, `systems/environmentalMachinery.js:336`, `systems/faction_understory.js:742`, `systems/input.js:1693`, `systems/lawSecurity.js:428`, `systems/masslineTelemetry.js:124`, `systems/missions.js:1003`, `systems/missions.js:1337`, `systems/npcJobsRuntime.js:1222`, `systems/plants/sweepingLine.js:126`, `systems/runSession.js:327`, `systems/salvage.js:165`, `systems/scanner.js:1176`, `systems/spawnBudget.js:74`, `systems/special500Spectacle.js:205`, `systems/stationContactLoadBoundary.js:90`, `systems/stationServices.js:336`, `systems/surrenderRecovery.js:105`, `systems/survivorPod.js:741`, `systems/swarmFloor.js:1174`, `systems/swarmFortify.js:198`, `systems/swarmLegendaries.js:129`, `systems/traffic.js:2036`, `systems/world.js:874`, `ui/hud.js:5894`, `ui/loadingPresenter.js:1588`, `ui/survivalHud.js:705`, `ui/uiRoot.js:1722` |
| `save:slotsValidated` | `save/saveSystem.js:3779` | `runtime/laneSystemFacades.js:71`, `ui/screens/saveLoad.js:1334` |
| `save:started` | `save/saveSystem.js:2379`, `save/saveSystem.js:2491`, `save/saveSystem.js:4786` | `ui/screenManager.js:787` |
| `save:worldNewsRestored` | `save/saveSystem.js:1974` | `runtime/presentationRegistry.js:108` |
| `scan:capabilityVerdicts` | `systems/scanReveal.js:136` | `ui/signalInvestigationPrompt.js:279` |
| `scan:completed` | `systems/scanner.js:1415`, `systems/world.js:7754` | `features/breakwaterSpur/runtime.js:70`, `systems/aftermathWrecks.js:1338`, `systems/asteroidFormations.js:153`, `systems/heistFacilities.js:333`, `systems/missions.js:1176`, `systems/presentationOrchestrator.js:203`, `systems/salvage.js:162`, `systems/salvageActions.js:131`, `systems/story.js:288`, `systems/story.js:289`, `systems/world.js:959` |
| `scan:debrisCache` | `systems/mining.js:2421`, `systems/scanReveal.js:275` | `systems/presentationOrchestrator.js:213` |
| `scan:pulse` | `systems/scanner.js:1323` | `render/authoredMotion.js:1255`, `render/shipMicroMotion.js:1870`, `systems/aftermathWrecks.js:1336`, `systems/asteroidSites.js:908`, `systems/buildIdentity.js:305`, `systems/cloak.js:121`, `systems/encounterDirector.js:392`, `systems/pirateDisguise.js:435`, `systems/presentationOrchestrator.js:202`, `systems/scanReveal.js:66`, `systems/world.js:960` |
| `scan:shipRevealed` | `systems/scanReveal.js:96` | `audio/audioSystem.js:3131`, `systems/buildIdentity.js:304` |
| `scan:weakPoint` | `systems/scanner.js:1405` | — |
| `scan:wreckInvestigated` | `systems/scanReveal.js:178` | `audio/audioSystem.js:3373` |
| `scan:wreckResolved` | `systems/scanner.js:1362` | `render/vfx.js:3012`, `runtime/laneSimulationService.js:1281`, `systems/aftermathWrecks.js:1337`, `systems/lawSecurity.js:439` |
| `scan:wreckRevealed` | `systems/scanReveal.js:169` | `audio/audioSystem.js:3132`, `systems/presentationOrchestrator.js:212` |
| `scanner:ghostEscaped` | `systems/scanner.js:1264` | `render/vfx.js:3018`, `systems/presentationOrchestrator.js:209` |
| `scanner:ghostRevealed` | `systems/scanner.js:1381` | `render/vfx.js:3017`, `runtime/laneSimulationService.js:1282` |
| `scenario:actorBindings` | `systems/scenarioRuntime.js:157` | — |
| `scenario:beatEntered` | `systems/scenarioRuntime.js:173` | `systems/presentationOrchestrator.js:102` |
| `scenario:branchResolved` | `systems/scenarioRuntime.js:623` | `systems/presentationOrchestrator.js:296` |
| `scenario:dialogueLine` | `systems/scenarioRuntime.js:389` | — |
| `scenario:factChanged` | `systems/scenarioRuntime.js:598` | — |
| `scenario:factsInitialized` | `systems/scenarioRuntime.js:152` | — |
| `scenario:loaded` | `systems/scenarioRuntime.js:142` | — |
| `scenario:safeOpeningDemand` | `systems/scenarioRuntime.js:207` | — |
| `scenario:scavengerResponse` | `ui/comms.js:1063`, `ui/comms.js:1064` | `systems/scenarioRuntime.js:39` |
| `sector:discovered` | `systems/world.js:1553` | `systems/presentationOrchestrator.js:199`, `world/adventureXp.js:151` |
| `sector:enter` | `systems/world.js:1608` | `audio/audioSystem.js:3612`, `audio/bombAudio.js:687`, `audio/fieldAudio.js:316`, `data/hazardLanguage.js:172`, `features/breakwaterSpur/runtime.js:82`, `features/derelictExpedition/runtime.js:135`, `features/towjaw/runtime.js:282`, `render/shipMicroMotion.js:1842`, `render/vfx.js:2911`, `render/vfx.js:2922`, `render/vfx.js:2947`, `systems/achievements.js:1447`, `systems/aftermathWrecks.js:1352`, `systems/aiEncounter.js:136`, `systems/asteroidFormations.js:126`, `systems/asteroidSites.js:1029`, `systems/automation.js:668`, `systems/bombs.js:691`, `systems/claims.js:374`, `systems/claims.js:376`, `systems/combatOutcome.js:305`, `systems/difficultyDirector.js:162`, `systems/dockingCorridor.js:83`, `systems/economy.js:1814`, `systems/encounterDirector.js:358`, `systems/factionPresence.js:499`, `systems/faction_archive.js:621`, `systems/faction_frontier.js:516`, `systems/faction_understory.js:731`, `systems/fields.js:527`, `systems/heistFacilities.js:305`, `systems/intervention.js:80`, `systems/lossInvestigation.js:127`, `systems/massSeed.js:265`, `systems/masslineSnares.js:136`, `systems/mines.js:124`, `systems/mining.js:329`, `systems/missions.js:1331`, `systems/moistureLoss.js:80`, `systems/moralTrap.js:187`, `systems/npcJobsRuntime.js:1210`, `systems/onboarding.js:913`, `systems/plants/deadLane.js:107`, `systems/plants/orphanWreck.js:100`, `systems/plants/someonesCourse.js:127`, `systems/presentationOrchestrator.js:249`, `systems/routeFollower.js:429`, `systems/salvage.js:136`, `systems/salvageActions.js:139`, `systems/scanner.js:1178`, `systems/sectorSim.js:128`, `systems/shieldPylons.js:249`, `systems/story.js:238`, `systems/story.js:287`, `systems/survivalArena.js:1117`, `systems/survivorPod.js:722`, `systems/swarmLegendaries.js:131`, `systems/tetherGameplay.js:314`, `systems/traffic.js:1951`, `systems/travelLanes.js:553`, `systems/wingmen.js:142`, `ui/causeLedger.js:232`, `ui/loadingPresenter.js:1599`, `ui/moralTrapPrompt.js:41`, `ui/priceForecast.js:84`, `ui/prompts/bulkHaulTag.js:150`, `ui/sectorArrivalPlate.js:69`, `ui/sectorPostcard.js:273`, `ui/securityReadout.js:155`, `ui/watchlistHud.js:91`, `ui/wreckChoicePrompt.js:65` |
| `sector:exit` | `systems/world.js:1448` | `audio/bombAudio.js:686`, `audio/fieldAudio.js:315`, `core/coreSystem.js:745`, `core/physics.js:285`, `features/breakwaterSpur/presentation.js:34`, `features/breakwaterSpur/presentation.js:250`, `features/breakwaterSpur/runtime.js:81`, `features/derelictExpedition/runtime.js:132`, `features/stormChase/runtime.js:636`, `render/vfx.js:2912`, `render/vfx.js:2923`, `systems/achievements.js:1453`, `systems/aftermathWrecks.js:1362`, `systems/asteroidSites.js:1054`, `systems/automation.js:656`, `systems/bombs.js:690`, `systems/dockingCorridor.js:82`, `systems/encounterDirector.js:360`, `systems/environmentalMachinery.js:334`, `systems/factionPresence.js:504`, `systems/factionPresence.js:507`, `systems/fields.js:526`, `systems/gateControlDirector.js:78`, `systems/hazardTotems.js:975`, `systems/heistFacilities.js:324`, `systems/impulseCharges.js:282`, `systems/lawSecurity.js:427`, `systems/massSeed.js:264`, `systems/massSeed.js:268`, `systems/masslineSnares.js:134`, `systems/masslineTelemetry.js:127`, `systems/mines.js:123`, `systems/mining.js:319`, `systems/missions.js:1332`, `systems/npcJobsRuntime.js:1209`, `systems/planetRuntime.js:213`, `systems/plants/busDoesntMove.js:149`, `systems/plants/deadLane.js:108`, `systems/plants/doorstop.js:126`, `systems/plants/farBerth.js:186`, `systems/plants/mooringAlarms.js:107`, `systems/plants/oneYank.js:129`, `systems/plants/orphanWreck.js:101`, `systems/plants/otherSide.js:141`, `systems/plants/snaggedPod.js:116`, `systems/plants/someonesCourse.js:128`, `systems/plants/sweepingLine.js:123`, `systems/plants/theOtherName.js:93`, `systems/plants/twoNames.js:101`, `systems/plants/witness.js:94`, `systems/plants/yourWake.js:105`, `systems/reactiveMatter.js:594`, `systems/rubberneckers.js:98`, `systems/scramblePlant.js:123`, `systems/sectorSim.js:127`, `systems/shieldPylons.js:248`, `systems/spawnBudget.js:70`, `systems/stationServices.js:335`, `systems/stationSideEventDirector.js:105`, `systems/surrenderRecovery.js:103`, `systems/survivalArena.js:1118`, `systems/survivorPod.js:748`, `systems/swarmLegendaries.js:132`, `systems/tetherGameplay.js:313`, `systems/traffic.js:1976`, `systems/wingmen.js:154`, `ui/aftermathChoicePrompt.js:116`, `ui/impoundPayPrompt.js:81`, `ui/impoundPayPrompt.js:91`, `ui/impoundPayPrompt.js:96`, `ui/impoundPayPrompt.js:102`, `ui/promptDeck.js:1396`, `ui/signalInvestigationPrompt.js:289`, `ui/voiceArbiter.js:534`, `ui/wreckChoicePrompt.js:60` |
| `sector:jumpRequest` | `systems/plants/pl18LostStop.js:139` | — |
| `sector:membershipCandidate` | `systems/world.js:3072` | — |
| `sector:physicalLaw` | `systems/environmentalMachinery.js:917` | — |
| `sectorWonder:secured` | — | `systems/environmentalMachinery.js:320` |
| `sectorsim:embodiment` | `systems/sectorSim.js:1027` | `systems/world.js:942` |
| `sectorsim:fieldAdvanced` | `systems/sectorSim.js:380` | — |
| `sectorsim:impulse` | `systems/aftermathWrecks.js:2764`, `systems/claims.js:2007`, `systems/encounterDirector.js:2958`, `systems/masslineImpacts.js:419`, `systems/mining.js:3162`, `systems/trafficRoleOps.js:1919`, `systems/worldPressure.js:192`, `systems/worldPressure.js:276`, `world/motionFossil.js:187` | `systems/sectorSim.js:136`, `systems/world.js:958` |
| `sectorsim:intel` | `systems/sectorSim.js:1081` | `systems/world.js:947` |
| `sectorsim:offlineSummary` | `systems/sectorSim.js:856` | `systems/economy.js:1869` |
| `sectorsim:reconcile` | `systems/sectorSim.js:810` | `systems/world.js:948` |
| `sectorsim:tick` | `systems/sectorSim.js:324` | — |
| `sectorsim:transitOutcome` | `systems/sectorSim.js:763` | — |
| `sensorGhost:swarm` | `systems/e1EncounterRuntime.js:656` | `systems/scanner.js:1183` |
| `sensors:playerLit` | `systems/massSignature.js:503` | — |
| `sensors:playerSignature` | `systems/massSignature.js:439` | — |
| `sensors:playerUnlit` | `systems/massSignature.js:484` | — |
| `sensors:quietCoast` | `systems/massSignature.js:415`, `systems/massSignature.js:421` | — |
| `sensors:signatureLost` | `systems/massSignature.js:313`, `systems/massSignature.js:325` | — |
| `sensors:signatureReport` | `systems/massSignature.js:611` | — |
| `sensors:signatureResolved` | `systems/massSignature.js:307` | — |
| `service:aborted` | `systems/stationServices.js:428` | `audio/audioSystem.js:3508`, `render/authoredMotion.js:1274`, `systems/economy.js:1820` |
| `service:completed` | `features/salvageTender/services.js:193`, `systems/blindWelderRuntime.js:142`, `systems/economy.js:5023`, `systems/economy.js:5262`, `systems/economy.js:5313`, `systems/economy.js:5345`, `systems/economy.js:5400`, `systems/economy.js:5441`, `systems/economy.js:5473`, `systems/economy.js:5511`, `systems/stationServices.js:799`, `systems/stationServices.js:818` | `audio/audioSystem.js:3509`, `render/authoredMotion.js:1273`, `render/authoredMotion.js:1277`, `systems/factionPresence.js:517`, `systems/ships.js:2204`, `systems/swarmJuice.js:261` |
| `service:decantRequest` | `ui/station/stationApp.js:1434` | `systems/stationServices.js:349` |
| `service:decanted` | `systems/stationServices.js:598` | `audio/audioSystem.js:3510` |
| `service:progress` | `systems/stationServices.js:717` | — |
| `service:queued` | `systems/stationServices.js:553` | `audio/audioSystem.js:3503` |
| `service:started` | `systems/stationServices.js:701` | `audio/audioSystem.js:3507`, `render/authoredMotion.js:1272` |
| `setPiece:staged` | `render/trailerStaging.js:40` | `ui/discoveryPlate.js:216` |
| `settings:changed` | `main.js:1210`, `render/slowFrameOffer.js:166`, `save/saveSystem.js:8864`, `save/saveSystem.js:8866`, `systems/onboarding.js:2471`, `ui/screens/pause.js:536`, `ui/screens/pause.js:544`, `ui/screens/pause.js:660`, `ui/screens/pause.js:694`, `ui/screens/raceBoard.js:135`, `ui/screens/settings.js:823`, `ui/screens/settings.js:1604`, `ui/screens/settings.js:1677`, `ui/screens/settings.js:1775`, `ui/titleEntry.js:208`, `ui/uiRoot.js:752`, `ui/uiRoot.js:1695` | `audio/audioSystem.js:3899`, `features/towjaw/presentation.js:459`, `main.js:367`, `main.js:677`, `render/vfx.js:2929`, `save/saveSystem.js:575`, `systems/missions.js:1338`, `systems/mobile/laneTouchSurface.js:52`, `systems/survivalResults.js:631`, `ui/loadingPresenter.js:1466`, `ui/titleEntry.js:129`, `ui/uiRoot.js:1196` |
| `settings:restored` | `save/saveSystem.js:9508` | — |
| `shieldPylon:active` | `systems/shieldPylons.js:490` | — |
| `shieldPylon:contact` | `systems/shieldPylons.js:462` | `render/vfx/hazardShieldBellVfx.js:262` |
| `shieldPylon:denied` | `systems/shieldPylons.js:381` | — |
| `shieldPylon:intercepted` | `core/physics.js:1604` | — |
| `shieldPylon:linking` | `systems/shieldPylons.js:368` | — |
| `shieldPylon:overloaded` | `systems/shieldPylons.js:536` | `render/vfx/hazardShieldBellVfx.js:279` |
| `shieldPylon:placed` | `systems/shieldPylons.js:351`, `systems/shieldPylons.js:367` | — |
| `shieldPylon:recovered` | `systems/shieldPylons.js:527` | `render/vfx/hazardShieldBellVfx.js:282` |
| `shieldPylon:retired` | `systems/shieldPylons.js:572` | — |
| `shieldPylon:strained` | `systems/shieldPylons.js:507` | — |
| `shieldPylon:warning` | `systems/shieldPylons.js:498` | — |
| `ship:appearanceChanged` | `systems/ships.js:2672`, `systems/ships.js:3328`, `systems/trafficJobOps.js:427` | `core/coreSystem.js:740`, `render/vfx.js:2917`, `systems/swarmFloor.js:1175` |
| `ship:appearanceSaved` | `systems/ships.js:3330` | `ui/station/screens/shipworks.js:1369` |
| `ship:berthSwitching` | `systems/ships.js:3228` | — |
| `ship:boostPreKick` | `systems/flightV3.js:2529` | `render/authoredMotion.js:1269`, `render/feel.js:1113` |
| `ship:boostStart` | — | `audio/audioSystem.js:3634`, `render/authoredMotion.js:1270`, `render/vfx.js:2978`, `systems/cruise.js:63`, `systems/onboarding.js:773` |
| `ship:boostStop` | — | `audio/audioSystem.js:3639`, `render/authoredMotion.js:1271`, `render/vfx.js:2979` |
| `ship:captured` | `systems/shipControlTransfer.js:98` | `data/encounters/362-the-salvage-watch.js:93`, `data/encounters/362-the-salvage-watch.js:187`, `data/encounters/367-the-salvage-tail.js:141`, `systems/encounterDirector.js:398` |
| `ship:cargoCapChanged` | `systems/ships.js:2665` | — |
| `ship:contactSquash` | `render/shipMicroMotion.js:793` | `render/feel.js:1184` |
| `ship:controlChanging` | `systems/shipControlTransfer.js:162` | `data/encounters/362-the-salvage-watch.js:98`, `data/encounters/362-the-salvage-watch.js:192`, `data/encounters/367-the-salvage-tail.js:136`, `systems/cruise.js:56`, `systems/flightV3.js:295`, `systems/tetherGameplay.js:312` |
| `ship:controlTransferred` | `systems/shipControlTransfer.js:208` | `systems/encounterDirector.js:399` |
| `ship:dash` | `systems/flightV3.js:1012` | `audio/audioSystem.js:3642`, `render/vfx.js:2980`, `systems/combat.js:435`, `systems/gamepad.js:1300`, `systems/uniqueLootAbilities.js:161` |
| `ship:deathPop` | `render/shipMicroMotion.js:2922` | `render/vfx.js:3045` |
| `ship:livingHullChanged` | `systems/ships.js:2325`, `systems/ships.js:2503`, `systems/story.js:2127` | — |
| `ship:loadoutPresetApplied` | `systems/ships.js:3849` | `ui/station/screens/shipworks.js:1400` |
| `ship:loadoutPresetApplyRejected` | `systems/ships.js:3680`, `systems/ships.js:3698`, `systems/ships.js:3727`, `systems/ships.js:3752`, `systems/ships.js:3819`, `systems/ships.js:3839` | `ui/station/screens/shipworks.js:1394` |
| `ship:loadoutPresetDeleted` | `systems/ships.js:3665` | — |
| `ship:loadoutPresetSaved` | `systems/ships.js:3636` | — |
| `ship:massChanged` | `systems/ships.js:2954` | — |
| `ship:nameChanged` | `systems/ships.js:3353` | `ui/orrery/hudAdapter.js:708` |
| `ship:parkedHoldSwap` | `systems/shipControlTransfer.js:147`, `systems/ships.js:3208` | — |
| `ship:phaseBlink` | `systems/phaseBlink.js:190`, `systems/phaseBlink.js:331` | `render/phaseBlinkPresentation.js:856` |
| `ship:purchased` | `systems/ships.js:3006`, `systems/ships.js:3046` | `audio/audioSystem.js:3569`, `save/saveSystem.js:677`, `systems/impoundLot.js:1098`, `systems/lawSecurity.js:447`, `systems/missions.js:1372` |
| `ship:rcsPulse` | `render/shipMicroMotion.js:1561`, `render/shipMicroMotion.js:2909` | `render/vfx.js:3044` |
| `ship:released` | `shipjack/ownedOperations.js:26` | — |
| `ship:roleContext` | `systems/ships.js:2561` | `systems/presentationAdapters.js:343` |
| `ship:slotsChanged` | `systems/ships.js:2666` | — |
| `ship:sold` | `systems/ships.js:3171` | — |
| `ship:statsChanged` | `systems/ships.js:2664` | `systems/stationServices.js:337`, `systems/world.js:846` |
| `ship:swingDash` | `systems/flightV3.js:1013` | `render/shipMicroMotion.js:1864` |
| `ship:thrust` | `systems/flightV3.js:2471` | `render/vfx.js:2977` |
| `shipbreakingYard:action` | `features/shipbreakingYard/presentation.js:79` | — |
| `shipbreakingYard:close` | `features/shipbreakingYard/runtime.js:131` | — |
| `shipbreakingYard:cue` | `features/shipbreakingYard/runtime.js:128` | `features/shipbreakingYard/audio.js:18` |
| `shipbreakingYard:delivered` | `features/shipbreakingYard/runtime.js:440` | — |
| `shipbreakingYard:offer` | `features/shipbreakingYard/runtime.js:215`, `features/shipbreakingYard/runtime.js:229`, `features/shipbreakingYard/runtime.js:259`, `features/shipbreakingYard/runtime.js:329`, `features/shipbreakingYard/runtime.js:532`, `features/shipbreakingYard/runtime.js:564` | — |
| `shipbreakingYard:receipt` | `features/shipbreakingYard/runtime.js:126` | — |
| `shipbreakingYard:view` | `features/shipbreakingYard/runtime.js:670` | — |
| `shipjack:actionCommitted` | `systems/shipjack.js:112` | — |
| `shipjack:claimResolved` | `shipjack/yardOperations.js:132`, `shipjack/yardOperations.js:197` | — |
| `shipjack:cue` | `systems/shipjack.js:88` | — |
| `shipjack:destroyed` | `systems/shipjack.js:439` | — |
| `shipjack:distress` | `systems/shipjack.js:141` | — |
| `shipjack:fleetArrived` | `shipjack/fleetOperations.js:183` | — |
| `shipjack:fleetDeparted` | `shipjack/fleetOperations.js:153` | — |
| `shipjack:fleetPickedUp` | `shipjack/fleetOperations.js:171` | — |
| `shipjack:fleetReceipt` | `shipjack/fleetOperations.js:73` | — |
| `shipjack:fleetStarted` | `shipjack/fleetOperations.js:118` | — |
| `shipjack:inspection` | `systems/shipjack.js:547` | — |
| `shipjack:opportunity` | `systems/shipjack.js:498` | — |
| `shipjack:result` | `systems/shipjack.js:109` | — |
| `shipjack:route` | `systems/shipjack.js:430` | — |
| `shipjack:settled` | `systems/shipjack.js:573` | — |
| `shipjack:yardCompleted` | `shipjack/yardOperations.js:131`, `shipjack/yardOperations.js:196` | — |
| `shipjack:yardReceipt` | `shipjack/yardOperations.js:93`, `shipjack/yardOperations.js:130` | — |
| `shipjack:yardStarted` | `shipjack/yardOperations.js:241` | — |
| `ships:grantModule` | `systems/fenceDesk.js:266`, `systems/plants/tumblerVaultHeist.js:148` | `systems/ships.js:2063` |
| `signal:investigate` | — | `systems/scanner.js:1165` |
| `signal:investigated` | `systems/scanner.js:2424` | `systems/missions.js:1212`, `systems/presentationOrchestrator.js:206`, `systems/story.js:175`, `systems/world.js:849`, `ui/signalInvestigationPrompt.js:282` |
| `signal:investigating` | `systems/scanner.js:1675`, `systems/spectrum/index.js:295` | `ui/signalInvestigationPrompt.js:281` |
| `signal:receipt` | `systems/scanner.js:2425` | — |
| `signal:scanResults` | `response/mercyService/live.js:144`, `systems/scanner.js:1416`, `systems/spectrum/index.js:140`, `systems/spectrum/index.js:284` | `systems/missions.js:1197`, `systems/presentationOrchestrator.js:204`, `systems/story.js:290`, `systems/story.js:293`, `ui/signalInvestigationPrompt.js:278` |
| `signal:surveyFiled` | `systems/v2FlavorRuntime.js:318` | `systems/scanner.js:1166` |
| `signal:track` | — | `systems/scanner.js:1164` |
| `signal:tracked` | `systems/scanner.js:1683`, `systems/scanner.js:1706` | `systems/presentationOrchestrator.js:205`, `ui/signalInvestigationPrompt.js:280` |
| `sim:laneFailed` | — | `core/gameStartRecovery.js:53`, `main.js:853` |
| `sim:pause` | `ui/screenManager.js:578` | `audio/audioSystem.js:3921`, `audio/bombAudio.js:693`, `audio/fieldAudio.js:321`, `audio/worldFeelSeams.js:246`, `render/feel.js:977`, `systems/autoTargetAssist.js:167`, `systems/heliosCuttingCourtesy.js:77`, `systems/input.js:1704`, `ui/masslineHud.js:1060` |
| `sim:resume` | `core/simLaneMain.js:709`, `ui/screenManager.js:586` | `audio/audioSystem.js:3922`, `ui/masslineHud.js:1063`, `ui/screenManager.js:780` |
| `site:anchored` | `systems/asteroidSites.js:1912` | — |
| `site:blueprintApplied` | `systems/asteroidSites.js:2915` | — |
| `site:chargePressed` | `systems/asteroidSites.js:3978` | — |
| `site:claimContested` | `systems/asteroidSites.js:4094` | — |
| `site:clusterBalanced` | `systems/asteroidSites.js:2940` | — |
| `site:commissioned` | `systems/asteroidSites.js:2683` | — |
| `site:courierDelivered` | `systems/asteroidSites.js:4511`, `systems/asteroidSites.js:5231` | `systems/missions.js:1246` |
| `site:courierLaunched` | `systems/asteroidSites.js:4399`, `systems/asteroidSites.js:5038` | `audio/audioSystem.js:3956` |
| `site:courierLost` | `systems/asteroidSites.js:4495`, `systems/asteroidSites.js:5098` | — |
| `site:created` | `systems/asteroidSites.js:1823`, `systems/asteroidSites.js:2879` | — |
| `site:defenseDeployed` | `systems/asteroidSites.js:2725` | `systems/missions.js:1248` |
| `site:directiveUpdated` | `systems/asteroidSites.js:2740` | — |
| `site:droneCommissioned` | `systems/asteroidSites.js:2786` | — |
| `site:laneSpilled` | `systems/asteroidSites.js:2262`, `systems/asteroidSites.js:2340` | — |
| `site:linkCreated` | `systems/asteroidSites.js:2507` | `systems/missions.js:1247` |
| `site:linkRemoved` | `systems/asteroidSites.js:2524` | — |
| `site:linkUpdated` | `systems/asteroidSites.js:2488` | — |
| `site:lost` | `systems/asteroidSites.js:3387` | `ui/alerts.js:702` |
| `site:machineInstalled` | `systems/asteroidSites.js:1880` | `audio/audioSystem.js:3955`, `systems/missions.js:1245`, `ui/alerts.js:701` |
| `site:machineMode` | `systems/asteroidSites.js:2367` | — |
| `site:machineRemoved` | `systems/asteroidSites.js:2279` | `render/authoredMotion.js:1289` |
| `site:machineStatus` | `systems/asteroidSites.js:4049` | `audio/audioSystem.js:3960`, `ui/alerts.js:697` |
| `site:podBuilt` | `systems/asteroidSites.js:3816` | — |
| `site:producing` | `systems/asteroidSites.js:2135` | `render/authoredMotion.js:1288`, `ui/asteroid/asteroidScreen.js:3031` |
| `site:rematerialized` | `systems/asteroidSites.js:3441` | — |
| `site:reserveUpdated` | `systems/asteroidSites.js:2441` | — |
| `site:shuttleDelivered` | `systems/asteroidSites.js:5221` | — |
| `site:shuttleLaunched` | `systems/asteroidSites.js:5024` | — |
| `site:shuttleLost` | `systems/asteroidSites.js:5090` | — |
| `site:shuttleReplaced` | `systems/asteroidSites.js:5124` | — |
| `site:shuttleReturned` | `systems/asteroidSites.js:5262` | — |
| `site:signatureBand` | `systems/asteroidSites.js:4086` | — |
| `site:surveyCommitted` | `systems/asteroidSites.js:2052` | `ui/asteroid/asteroidScreen.js:3016` |
| `site:surveyComplete` | `systems/asteroidSites.js:2003` | `ui/asteroid/asteroidScreen.js:3010` |
| `site:surveyDetected` | `systems/asteroidSites.js:1993` | `ui/asteroid/asteroidScreen.js:3003` |
| `siteEvidence:action` | `ui/physicalJobsPrompt.js:79`, `ui/physicalJobsPrompt.js:83` | `systems/asteroidSites.js:885` |
| `siteEvidence:closed` | `systems/machineWork.js:79`, `systems/machineWork.js:123`, `systems/machineWork.js:149`, `systems/machineWork.js:263`, `world/motionFossil.js:112`, `world/motionFossil.js:147`, `world/motionFossil.js:258` | — |
| `siteEvidence:offer` | `systems/alienEcology.js:1024`, `systems/machineWork.js:88`, `world/motionFossil.js:119` | — |
| `siteEvidence:result` | `systems/asteroidSites.js:891`, `systems/asteroidSites.js:897` | — |
| `slate:columnRead` | `systems/slateColumn.js:186` | — |
| `slate:spike` | `systems/slateColumn.js:162` | — |
| `solstice:bloom` | `systems/solstice.js:541` | — |
| `solstice:charged` | `systems/solstice.js:462` | — |
| `solstice:destroyed` | `systems/solstice.js:372` | — |
| `solstice:voice` | `systems/solstice.js:302` | — |
| `spawn:request` | `systems/automation.js:2045` | `systems/world.js:908` |
| `special500:confessional` | `systems/special500Confessional.js:172`, `systems/special500Confessional.js:186` | `ui/special500ConfessionalPrompt.js:84` |
| `special500:confessionalReceipt` | `systems/special500Confessional.js:160` | `ui/special500ConfessionalPrompt.js:95` |
| `special500:deathBell` | `systems/special500DeathBell.js:86` | `render/feel.js:1041` |
| `special500:invoice` | `systems/special500Invoice.js:132` | `ui/special500InvoicePrompt.js:70` |
| `special500:invoiceReceipt` | `systems/special500Invoice.js:164`, `systems/special500Invoice.js:170`, `systems/special500Invoice.js:190` | `ui/special500InvoicePrompt.js:76` |
| `special500:karaokeHeard` | `systems/special500ForgeKaraoke.js:88` | — |
| `special500:portraitCommission` | `systems/special500PortraitBuoys.js:208`, `systems/special500PortraitBuoys.js:218`, `systems/special500PortraitBuoys.js:225` | — |
| `special500:spectacle` | `systems/special500Director.js:305` | `systems/special500Spectacle.js:207` |
| `spectrum:focus` | `ui/signalInvestigationPrompt.js:198` | — |
| `spectrum:resolved` | `systems/spectrum/index.js:351` | — |
| `stageKiller:discovered` | `systems/stageKillers.js:279` | — |
| `stageKiller:kill` | `systems/stageKillers.js:114` | — |
| `station:berthAssigned` | `systems/stationServices.js:680` | — |
| `station:blockade` | `systems/economy.js:4870` | — |
| `station:boom` | `systems/economy.js:4837` | — |
| `station:broadcastTic` | `systems/stationBroadcast.js:415` | `render/vfx.js:2966` |
| `station:exitRequest` | `ui/screenManager.js:739`, `ui/uiRoot.js:1605` | `ui/station/stationApp.js:2006` |
| `station:grudge` | `systems/economy.js:4669` | — |
| `station:grudgeCleared` | `systems/economy.js:4707` | — |
| `station:holding` | `systems/stationServices.js:684` | — |
| `station:marketTradeIntentRetired` | `ui/station/screens/market.js:1205` | — |
| `station:marketTradeReceiptRecovered` | `ui/station/screens/market.js:1279` | — |
| `station:moduleGained` | `systems/claims.js:2598` | `systems/factions.js:622` |
| `station:navigate` | `ui/screens/automationPanel.js:2212`, `ui/station/screens/bar.js:1151`, `ui/station/screens/bar.js:1156`, `ui/station/screens/industry.js:731`, `ui/station/screens/industry.js:738`, `ui/station/starterWorkdayConversation.js:249` | — |
| `station:sideEvent` | `systems/plants/pl08Applause.js:64`, `systems/stationSideEventDirector.js:339` | `render/infrastructureMotion.js:317`, `render/vfx.js:2965` |
| `station:slammed` | `systems/economy.js:4610` | `systems/sectorSim.js:156` |
| `station:strike` | `systems/economy.js:4800` | — |
| `station:throughput` | `systems/claims.js:2559` | `render/authoredMotion.js:1312` |
| `station:yardChanged` | `systems/stationServices.js:875` | — |
| `stationContact:changed` | `systems/stationContacts.js:248`, `systems/stationContacts.js:453`, `systems/stationContacts.js:489`, `systems/stationContacts.js:803`, `systems/stationContacts.js:827` | — |
| `stationContact:counterChanged` | `systems/stationContacts.js:363`, `systems/stationContacts.js:844` | — |
| `stationContact:counterDelta` | `systems/missions.js:5439` | — |
| `stationContact:hailSpoken` | `systems/scanner.js:1867`, `systems/scanner.js:2120` | — |
| `stationContact:manifestWon` | `systems/manifestGame.js:16` | — |
| `stationLife:deedNoticed` | `systems/stationContacts.js:749` | — |
| `stationLife:trafficChanged` | `systems/stationContacts.js:477`, `systems/stationContacts.js:589`, `systems/stationContacts.js:620` | — |
| `storage:health` | `save/storageHealth.js:31` | `ui/screens/saveLoad.js:1336` |
| `story:beatAdvanced` | `systems/missionStoryOps.js:2662` | `save/saveSystem.js:683`, `systems/story.js:165`, `ui/screens/codex.js:1369` |
| `story:continuationAccess` | `systems/story.js:2615` | — |
| `story:elroyResolved` | `systems/missionObjectiveOps.js:1615` | `systems/story.js:166` |
| `story:kurtzLedger` | `systems/story.js:1800`, `systems/story.js:1811` | `systems/story.js:194` |
| `story:newGamePlusStarted` | `systems/story.js:2041` | `systems/titles.js:606` |
| `story:playerChoiceRecorded` | `systems/encounterDirector.js:2763` | `systems/story.js:192` |
| `story:postEndingContinuity` | `systems/story.js:1698` | `ui/screens/missionLog.js:2910` |
| `story:postEndingProgress` | `systems/story.js:1668` | `ui/screens/missionLog.js:2909` |
| `story:replayHookUnlocked` | `systems/story.js:1683` | `ui/screens/missionLog.js:2911` |
| `story:skimResolved` | `systems/missionStoryOps.js:2307` | `systems/missions.js:1092` |
| `story:stuntIncidentRecorded` | — | `systems/wingmen.js:166` |
| `story:stuntIncidentUpdated` | — | `systems/wingmen.js:167` |
| `story:varianceSeamFailed` | `systems/missionStoryOps.js:2982` | — |
| `story:vergeEvidenceRecorded` | `systems/story.js:1474` | `systems/story.js:193` |
| `story:vergeObserversRevealed` | `systems/story.js:1242` | — |
| `story:vergeValeGatesRevoked` | `systems/story.js:1494` | `systems/story.js:195` |
| `stunt:arenaLawBounty` | `systems/stuntGrammar.js:185` | — |
| `stunt:bridge` | `systems/stuntGrammar.js:299` | `ui/stuntCallout.js:886` |
| `stunt:lineContractCompleted` | `systems/stuntGrammar.js:284` | `ui/stuntCallout.js:885` |
| `stunt:salvageRights` | `systems/stuntGrammar.js:194` | `ui/stuntCallout.js:883` |
| `stunt:salvageRightsClaimed` | `systems/stuntGrammar.js:218` | `ui/stuntCallout.js:884` |
| `stunt:styleBanked` | `systems/stuntGrammar.js:167` | `audio/audioSystem.js:3394`, `ui/stuntCallout.js:876` |
| `stunt:trickAmended` | — | `systems/achievements.js:1424`, `systems/momentDetector.js:110`, `systems/survivalResults.js:641`, `systems/titles.js:605`, `ui/stuntCallout.js:875` |
| `stunt:trickDetected` | — | `audio/audioSystem.js:3393`, `systems/achievements.js:1422`, `systems/killReplay.js:373`, `systems/momentDetector.js:109`, `systems/survivalResults.js:640`, `systems/titles.js:604`, `ui/stuntCallout.js:874`, `ui/toasts.js:936` |
| `surrender:escaped` | — | `systems/combatOutcome.js:319` |
| `surrender:secured` | — | `systems/traffic.js:2002` |
| `surrender:tethered` | — | `systems/traffic.js:2001` |
| `survivalArena:installed` | — | `systems/hazardTotems.js:973`, `systems/survivalAnnounce.js:501`, `systems/swarmArena.js:1011` |
| `survivalArena:plateTheft` | `systems/foundryPlateTheft.js:79` | `systems/survivalAnnounce.js:502` |
| `survivalArena:released` | — | `systems/swarmArena.js:1012` |
| `survivalArena:stormPresented` | `render/renderer.js:16832` | — |
| `survivalWave:cohortJoined` | `systems/capitalBossRuntime.js:551` | `systems/survivalWave.js:330` |
| `survivorPod:boarded` | `systems/survivorPod.js:1346`, `systems/survivorPod.js:1464` | `systems/traffic.js:2030` |
| `survivorPod:choose` | `ui/wreckChoicePrompt.js:156` | `systems/survivorPod.js:736` |
| `survivorPod:delivered` | `systems/trafficRoleOps.js:1389` | `render/authoredMotion.js:1313`, `systems/survivorPod.js:747`, `systems/titles.js:607` |
| `survivorPod:ejected` | `systems/survivorPod.js:990`, `systems/survivorPod.js:1133` | `render/authoredMotion.js:1293`, `render/vfx.js:2963`, `systems/aftermathWrecks.js:1367`, `systems/lawSecurity.js:426`, `systems/survivorPod.js:746` |
| `survivorPod:heatCooled` | `systems/heat.js:868` | `systems/survivorPod.js:737` |
| `survivorPod:huntDispatched` | `ai/podHunt.js:177` | — |
| `survivorPod:huntEnded` | `ai/podHunt.js:233` | — |
| `survivorPod:promoted` | `systems/survivorPod.js:1870` | — |
| `survivorPod:ransomed` | — | `systems/fenceDesk.js:63` |
| `survivorPod:rescueBlocked` | `systems/survivorPod.js:2013`, `systems/survivorPod.js:2052` | `ui/wreckChoicePrompt.js:58` |
| `survivorPod:rescueSelected` | `systems/survivorPod.js:2028` | `render/authoredMotion.js:1294`, `systems/missions.js:1305` |
| `survivorPod:rescued` | — | `systems/heat.js:455`, `systems/titles.js:608` |
| `survivorPod:resolved` | `systems/survivorPod.js:1733` | — |
| `survivorPod:stripBlocked` | `systems/survivorPod.js:1990` | `ui/wreckChoicePrompt.js:59` |
| `survivorPod:stripped` | `systems/survivorPod.js:2089` | `systems/missions.js:1307`, `ui/wreckChoicePrompt.js:57` |
| `survivorpod:barrel` | — | `render/visualFactory.js:8114` |
| `survivorpod:crashcollar` | — | `render/visualFactory.js:8126` |
| `survivorpod:lamp` | — | `render/visualFactory.js:8139` |
| `survivorpod:mast` | — | `render/visualFactory.js:8133` |
| `survivorpod:nose` | — | `render/visualFactory.js:8116` |
| `survivorpod:retroblock` | — | `render/visualFactory.js:8129` |
| `survivorpod:viewportglass` | — | `render/visualFactory.js:8123` |
| `survivorpod:viewportring` | — | `render/visualFactory.js:8121` |
| `swarm:affix` | — | `runtime/laneSimulationService.js:1287`, `systems/survivalAnnounce.js:487` |
| `swarm:announce` | `systems/capitalBossRuntime.js:268`, `systems/swarmCourseTwists.js:134`, `systems/swarmCourseTwists.js:288`, `ui/stuntCallout.js:904`, `ui/stuntCallout.js:911` | `ui/swarmJuiceHud.js:374` |
| `swarm:arenaEntered` | `systems/world.js:1540` | `audio/audioSystem.js:3615` |
| `swarm:arenaLights` | `data/encounters/8303-the-blackout-courier.js:142`, `systems/swarmCourseTwists.js:948` | `render/sectorDimmer.js:32` |
| `swarm:bonusChip` | `systems/swarmCourseTwists.js:480` | — |
| `swarm:bossDown` | — | `audio/audioSystem.js:3429`, `audio/feelVerbCues.js:392`, `render/feel.js:1001`, `render/timeBeats.js:55`, `systems/runSession.js:286`, `systems/survivalResults.js:688`, `ui/swarmJuiceHud.js:384` |
| `swarm:bossHp` | — | `systems/survivalResults.js:687`, `ui/swarmJuiceHud.js:383` |
| `swarm:bossIntro` | — | `audio/audioSystem.js:3425`, `render/feel.js:1017`, `render/timeBeats.js:41`, `ui/swarmJuiceHud.js:382` |
| `swarm:bossMove` | `ui/capitalBossOverlayMount.js:478`, `ui/capitalBossOverlayMount.js:621`, `ui/toasts.js:1083` | `ui/swarmJuiceHud.js:385` |
| `swarm:broodAggression` | `systems/swarmBrood.js:4295` | — |
| `swarm:broodBurst` | `systems/swarmBrood.js:3746`, `systems/swarmBrood.js:3820` | `render/vfx.js:2957` |
| `swarm:broodCounter` | `systems/swarmBrood.js:2467`, `systems/swarmBrood.js:2538`, `systems/swarmBrood.js:3859` | `systems/swarmJuice.js:258` |
| `swarm:broodDeathPositions` | `systems/swarmBrood.js:4222` | `systems/swarmLegendaries.js:124` |
| `swarm:broodKills` | `systems/swarmBrood.js:4188` | `render/vfx.js:2960`, `systems/survivalResults.js:628`, `systems/swarmChain.js:177`, `systems/swarmDrops.js:80`, `systems/swarmJuice.js:239`, `systems/swarmSupply.js:113` |
| `swarm:broodProjectileHit` | `systems/swarmBrood.js:3431` | — |
| `swarm:broodRemains` | `systems/swarmBrood.js:3922` | — |
| `swarm:broodRemainsSpent` | `systems/swarmBrood.js:4038` | — |
| `swarm:broodReserve` | `systems/swarmBrood.js:4165` | `systems/survivalAnnounce.js:490` |
| `swarm:broodShielded` | `systems/swarmBrood.js:3597` | — |
| `swarm:broodTelegraph` | `systems/swarmBrood.js:2056` | `systems/survivalAnnounce.js:486` |
| `swarm:broodTeslaHit` | `systems/swarmBrood.js:3461` | — |
| `swarm:callinQueued` | — | `ui/contextWheel.js:394` |
| `swarm:chain` | — | `audio/audioSystem.js:3398`, `systems/survivalResults.js:650`, `systems/survivalRun.js:164`, `systems/swarmJuice.js:244`, `ui/survivalHud.js:720`, `ui/swarmJuiceHud.js:391` |
| `swarm:chainBest` | — | `systems/survivalResults.js:671` |
| `swarm:chainBroken` | — | `audio/audioSystem.js:3401`, `systems/swarmJuice.js:245`, `ui/survivalHud.js:721`, `ui/swarmJuiceHud.js:392` |
| `swarm:chainShatter` | — | `ui/swarmJuiceHud.js:394` |
| `swarm:chainTier` | — | `ui/swarmJuiceHud.js:393` |
| `swarm:cryoWeather` | — | `systems/swarmJuice.js:262` |
| `swarm:dropRequested` | `systems/swarmCourseTwists.js:810` | `systems/swarmDrops.js:83` |
| `swarm:event` | `systems/swarmEvents.js:384` | `ui/encounterChoicePrompt.js:206` |
| `swarm:eventTelegraphed` | `systems/swarmEvents.js:174` | `ui/encounterChoicePrompt.js:205` |
| `swarm:eventVerdict` | `ui/encounterChoicePrompt.js:153`, `ui/encounterChoicePrompt.js:180` | `systems/survivalRun.js:157`, `systems/swarmEvents.js:120` |
| `swarm:floorPadBought` | — | `systems/survivalArena.js:1092` |
| `swarm:floorSaleRequested` | `systems/swarmCourseTwists.js:756` | `systems/swarmFloor.js:1179` |
| `swarm:hiveSacKilled` | — | `systems/survivalAnnounce.js:489` |
| `swarm:hunt` | — | `ui/threatHalo.js:1104` |
| `swarm:killPopup` | — | `ui/stuntCallout.js:1073`, `ui/swarmJuiceHud.js:369` |
| `swarm:lineTechniqueNear` | — | `ui/swarmJuiceHud.js:373` |
| `swarm:masteryStamp` | — | `ui/swarmJuiceHud.js:371` |
| `swarm:openingBeatEnded` | — | `systems/swarmArena.js:1004` |
| `swarm:overdrive` | — | `systems/swarmJuice.js:249`, `ui/survivalHud.js:722`, `ui/swarmJuiceHud.js:397` |
| `swarm:pressureSpend` | — | `systems/survivalResults.js:635` |
| `swarm:pressureTelegraph` | — | `systems/survivalAnnounce.js:485` |
| `swarm:rankUp` | — | `render/vfx.js:3038` |
| `swarm:roundClear` | — | `ui/swarmJuiceHud.js:381` |
| `swarm:roundSlam` | — | `audio/audioSystem.js:3420`, `ui/swarmJuiceHud.js:380` |
| `swarm:scoreboardToggle` | `ui/input.js:844`, `ui/input.js:2022` | `ui/swarmJuiceHud.js:401` |
| `swarm:stallReleased` | — | `systems/survivalAnnounce.js:488` |
| `swarm:stormDischarge` | — | `systems/swarmJuice.js:253` |
| `swarm:supplyCollected` | — | `systems/swarmJuice.js:260` |
| `swarm:targetLocked` | `systems/survivalAnnounce.js:659` | `ui/swarmTeaching.js:726` |
| `swarm:teach` | `systems/survivalAnnounce.js:1233` | `ui/swarmTeaching.js:719` |
| `swarm:teachRetired` | — | `audio/audioSystem.js:3407` |
| `swarm:word` | — | `ui/swarmJuiceHud.js:368` |
| `swarmrepair:crossbar` | — | `render/visualFactory.js:4118`, `render/visualFactory.js:4119` |
| `swarmrepair:flange` | — | `render/visualFactory.js:4104` |
| `swarmrepair:litband` | — | `render/visualFactory.js:4111` |
| `swarmrepair:weldseam` | — | `render/visualFactory.js:4114` |
| `tallyho:betLost` | `systems/tallyho.js:786`, `systems/tallyho.js:803`, `systems/tallyho.js:819`, `systems/tallyho.js:831` | — |
| `tallyho:betPaid` | `systems/tallyho.js:780` | — |
| `tallyho:betPosted` | `systems/tallyho.js:1129` | — |
| `tallyho:bountyClaimed` | `systems/tallyho.js:1111` | — |
| `tallyho:bountyCold` | `systems/tallyho.js:1043` | — |
| `tallyho:bountyPosted` | `systems/tallyho.js:1073` | — |
| `tallyho:deed` | `systems/tallyho.js:679` | — |
| `tallyho:huntCold` | `systems/tallyho.js:836` | — |
| `tallyho:huntPoached` | `systems/tallyho.js:808` | — |
| `tallyho:huntPosted` | `systems/tallyho.js:734` | — |
| `tallyho:huntSlipped` | `systems/tallyho.js:824` | — |
| `tallyho:ledgerFiled` | `systems/tallyho.js:657` | — |
| `tallyho:quarryFleeing` | `systems/tallyho.js:1156` | — |
| `tallyho:rivalDowned` | `systems/tallyho.js:997` | — |
| `tallyho:rivalLeft` | `systems/tallyho.js:890`, `systems/tallyho.js:1236` | — |
| `tallyho:rivalPosted` | `systems/tallyho.js:933` | — |
| `tallyho:sightingFiled` | `systems/tallyho.js:615` | — |
| `tallyho:standing` | `systems/tallyho.js:684` | — |
| `tech:researched` | `systems/ships.js:2718` | `audio/audioSystem.js:3565`, `systems/onboarding.js:951`, `systems/ships.js:2069` |
| `telekinesis:cast` | `systems/telekinesis.js:487`, `systems/telekinesis.js:789` | `audio/feelVerbCues.js:387`, `render/camera.js:708`, `systems/gamepad.js:1183`, `systems/survivalRecords.js:1355`, `ui/swarmTeaching.js:748` |
| `telekinesis:end` | `systems/telekinesis.js:436`, `systems/telekinesis.js:824` | `audio/feelVerbCues.js:389` |
| `telekinesis:enter` | `systems/telekinesis.js:418` | `render/feel.js:1102` |
| `telekinesis:refused` | `systems/telekinesis.js:222`, `systems/telekinesis.js:558`, `systems/telekinesis.js:758` | `audio/feelVerbCues.js:388` |
| `terrainAnchors:replenished` | `systems/terrainAnchors.js:299`, `systems/terrainAnchors.js:385` | — |
| `tether:attached` | `combat/attachments.js:608` | `audio/audioSystem.js:3735`, `render/authoredMotion.js:1260`, `render/vfx.js:2803`, `systems/encounterDirector.js:397`, `systems/impulseCharges.js:271`, `systems/presentationOrchestrator.js:103`, `systems/scenarioRuntime.js:26`, `systems/surrenderRecovery.js:96`, `systems/swarmJuice.js:276`, `ui/masslineHud.js:1000`, `ui/prompts/bulkHaulTag.js:145` |
| `tether:broke` | `systems/tetherGameplay.js:503`, `systems/tetherGameplay.js:1574`, `systems/tetherGameplay.js:1595`, `systems/tetherGameplay.js:2634` | `audio/audioSystem.js:3765`, `render/shipMicroMotion.js:1872`, `systems/faction_understory.js:727`, `systems/lineProgression.js:46`, `systems/onboarding.js:712`, `systems/onboarding.js:723`, `systems/surrenderRecovery.js:100`, `systems/swarmJuice.js:281`, `ui/stuntCallout.js:994` |
| `tether:broken` | `combat/attachments.js:741` | `audio/audioSystem.js:3720`, `combat/kernel.js:221`, `render/vfx.js:2806`, `systems/encounterDirector.js:400`, `systems/impulseCharges.js:272`, `systems/missions.js:1228`, `systems/presentationOrchestrator.js:111`, `systems/runSession.js:295`, `systems/scenarioRuntime.js:37`, `systems/surrenderRecovery.js:97`, `systems/swarmJuice.js:280`, `systems/tetherGameplay.js:315`, `systems/volatileExposure.js:218`, `ui/masslineHud.js:1043`, `ui/swarmTeaching.js:737` |
| `tether:couplerLock` | `systems/tetherGameplay.js:3047` | — |
| `tether:cut` | `systems/tetherGameplay.js:2367` | `audio/audioSystem.js:3784`, `systems/gamepad.js:1168`, `systems/masslineThrow.js:80`, `systems/onboarding.js:722`, `systems/onboarding.js:782`, `systems/onboarding.js:789`, `ui/stuntCallout.js:988` |
| `tether:cutDenied` | `systems/tetherGameplay.js:2350` | — |
| `tether:detached` | — | `systems/missions.js:1227` |
| `tether:latchDenied` | `systems/masslineSnares.js:744`, `systems/tetherGameplay.js:409`, `systems/tetherGameplay.js:583`, `systems/tetherGameplay.js:606`, `systems/tetherGameplay.js:656`, `systems/tetherGameplay.js:662`, `systems/tetherGameplay.js:683`, `systems/tetherGameplay.js:715`, `systems/tetherGameplay.js:1113` | `render/authoredMotion.js:1266`, `systems/onboarding.js:984`, `testing/lab/proofSixtySeconds.js:1518`, `ui/masslineHud.js:960` |
| `tether:latched` | `systems/tetherGameplay.js:477`, `systems/tetherGameplay.js:710`, `systems/tetherGameplay.js:752` | `audio/audioSystem.js:3753`, `systems/fields.js:556`, `systems/flightV3.js:296`, `systems/flybyFocus.js:315`, `systems/gamepad.js:1167`, `systems/heistFacilities.js:337`, `systems/lawSecurity.js:434`, `systems/lineProgression.js:44`, `systems/longBerth.js:52`, `systems/missions.js:1226`, `systems/missions.js:1287`, `systems/missions.js:1358`, `systems/onboarding.js:707`, `systems/onboarding.js:719`, `systems/onboarding.js:771`, `systems/onboarding.js:780`, `systems/onboarding.js:990`, `systems/onboarding.js:993`, `systems/onboarding.js:1005`, `systems/onboarding.js:1027`, `systems/surrenderRecovery.js:95`, `systems/survivalAnnounce.js:482`, `systems/survivalRecords.js:1352`, `systems/survivorPod.js:745`, `systems/swarmArena.js:998`, `systems/swarmJuice.js:277`, `systems/tetherGameplay.js:316`, `testing/lab/proofSixtySeconds.js:1519`, `ui/masslineHud.js:995`, `ui/prompts/bulkHaulTag.js:144`, `ui/stuntCallout.js:1011`, `ui/swarmTeaching.js:729` |
| `tether:lineControlDenied` | `systems/tetherGameplay.js:1928` | — |
| `tether:massWeighed` | `systems/masslineTelemetry.js:338` | `systems/economyContracts.js:263` |
| `tether:nearBreak` | `combat/attachments.js:1165` | `audio/audioSystem.js:3749`, `systems/onboarding.js:713`, `systems/onboarding.js:1029`, `systems/presentationOrchestrator.js:104` |
| `tether:rebound` | `combat/attachments.js:1071` | `audio/audioSystem.js:3798`, `systems/impulseCharges.js:273` |
| `tether:reel` | `combat/attachments.js:666` | `audio/audioSystem.js:3718`, `systems/missions.js:1222`, `systems/onboarding.js:710`, `systems/onboarding.js:720`, `systems/surrenderRecovery.js:98`, `systems/swarmJuice.js:278` |
| `tether:reelPump` | `systems/masslineTelemetry.js:400` | `render/authoredMotion.js:1263`, `ui/stuntCallout.js:1017` |
| `tether:releaseRated` | `systems/tetherGameplay.js:504`, `systems/tetherGameplay.js:1570`, `systems/tetherGameplay.js:1575`, `systems/tetherGameplay.js:1597`, `systems/tetherGameplay.js:2369` | `audio/audioSystem.js:3719`, `render/feel.js:1156`, `render/vfx.js:2805`, `systems/economy.js:1776`, `systems/gamepad.js:1194`, `systems/missions.js:1229`, `systems/presentationOrchestrator.js:170`, `systems/swarmJuice.js:279`, `systems/tetherGameplay.js:327`, `systems/titles.js:609`, `ui/masslineHud.js:1010` |
| `tether:released` | `systems/tetherGameplay.js:1567`, `systems/tetherGameplay.js:1593`, `systems/tetherGameplay.js:2368` | `render/authoredMotion.js:1264`, `render/camera.js:716`, `render/shipMicroMotion.js:1871`, `render/vfx.js:2804`, `systems/faction_understory.js:726`, `systems/lineProgression.js:45`, `systems/onboarding.js:711`, `systems/onboarding.js:721`, `systems/onboarding.js:781`, `systems/onboarding.js:788`, `systems/rockCore.js:114`, `systems/surrenderRecovery.js:99`, `systems/tumbleStates.js:142`, `systems/world.js:965`, `ui/prompts/bulkHaulTag.js:146` |
| `tether:snagCleared` | `systems/tetherGameplay.js:2948` | `ui/stuntCallout.js:986` |
| `tether:snagged` | `systems/tetherGameplay.js:2802` | `audio/audioSystem.js:3791` |
| `tether:snapCatch` | `systems/masslineTelemetry.js:478` | `render/authoredMotion.js:1262`, `systems/plants/otherSide.js:135`, `systems/plants/towWatch.js:91`, `ui/stuntCallout.js:1016` |
| `tether:strain` | `systems/tetherGameplay.js:1992` | `audio/audioSystem.js:3739`, `render/authoredMotion.js:1268`, `systems/missions.js:1119`, `systems/onboarding.js:1030`, `systems/scenarioRuntime.js:34` |
| `tether:tractorCapture` | `systems/tetherGameplay.js:770` | — |
| `tether:whipImpact` | `systems/masslineImpacts.js:413` | `render/feel.js:1190`, `render/vfx.js:2908`, `systems/collisionConsequences.js:213`, `systems/combat.js:424`, `systems/lineHeads.js:186`, `systems/lineHeads.js:187`, `systems/masslineImpactDamage.js:58`, `systems/missions.js:1230`, `systems/onboarding.js:724`, `systems/onboarding.js:783`, `systems/onboarding.js:1031`, `systems/presentationOrchestrator.js:146`, `systems/survivalAnnounce.js:483`, `systems/survivalArena.js:1098`, `systems/swarmDrops.js:88`, `systems/swarmJuice.js:282`, `systems/tumbleStates.js:137`, `ui/stuntCallout.js:1018`, `ui/swarmTeaching.js:756` |
| `tether:whipSnap` | `systems/tetherGameplay.js:2495` | `systems/gamepad.js:1208` |
| `tethysSwitchyard:derailed` | `systems/environmentalMachinery.js:2502` | — |
| `tethysSwitchyard:rerailed` | `systems/environmentalMachinery.js:2845` | — |
| `title:arrivalGreeted` | `ui/station/stationArrival.js:215` | `systems/titles.js:611` |
| `title:holdResolved` | — | `systems/titles.js:598` |
| `touch:guide` | `ui/screens/pause.js:1131` | — |
| `touch:uiAction` | — | `ui/input.js:1490` |
| `towlineTable:assistAccepted` | `systems/towlineTable.js:203` | — |
| `towlineTable:assistFulfilled` | `systems/towlineTable.js:227` | — |
| `towlineTable:cleanupAccepted` | `systems/towlineTable.js:160` | — |
| `towlineTable:offer` | `systems/towlineTable.js:264` | `ui/towlineTablePrompt.js:7` |
| `traffic:anvilSpillReturned` | `systems/anvilWork.js:701` | — |
| `traffic:anvilTransfer` | `systems/anvilWork.js:802` | — |
| `traffic:ceresCausalChain` | — | `audio/audioSystem.js:3384` |
| `traffic:freightTallied` | `systems/trafficRoleOps.js:1088` | — |
| `traffic:haulerRegroup` | `systems/trafficRoleOps.js:1927` | — |
| `traffic:oreCollected` | `systems/trafficRoleOps.js:1163` | `render/authoredMotion.js:1308`, `render/npcJobSignatureVfx.js:677`, `render/npcJobSignatureVfx.js:897` |
| `traffic:passengerLinerReceipt` | `systems/trafficJobOps.js:980` | — |
| `traffic:passengerLinerSuspended` | `systems/trafficCausalChainOps.js:2685` | — |
| `traffic:richSeamHelpReserved` | `systems/trafficRecoveryOps.js:572` | — |
| `traffic:spillNoticed` | `systems/trafficRoleOps.js:1851` | — |
| `traffic:vesselRelinquished` | `systems/traffic.js:1844` | — |
| `travelLanes:slingRingPass` | — | `ui/toasts.js:946` |
| `tug:won` | `systems/missionStoryOps.js:2272` | — |
| `tumblerVault:clampPulled` | `systems/plants/tumblerVaultHeist.js:101` | — |
| `tumblerVault:sentriesAlerted` | `systems/plants/tumblerVaultHeist.js:121` | — |
| `tumblerVault:townNoticed` | `systems/plants/tumblerVaultHeist.js:81` | — |
| `tumblerVault:unsealed` | `systems/plants/tumblerVaultHeist.js:129` | — |
| `tutorial:finished` | `systems/onboarding.js:2494` | `save/saveSystem.js:691`, `systems/achievements.js:1471`, `systems/missions.js:948`, `systems/presentationAdapters.js:346`, `systems/story.js:188` |
| `tutorial:say` | `systems/onboarding.js:2026` | `audio/audioSystem.js:3857`, `systems/story.js:228` |
| `ui:abandonMission` | `ui/screens/missionLog.js:2749`, `ui/screens/missionLog.js:2758` | `systems/missions.js:1017` |
| `ui:acceptMission` | `testing/bots/adventureRoute.js:212`, `ui/adventureDecisions.js:446` | `systems/missions.js:1016` |
| `ui:applyLoadoutPreset` | `ui/station/screens/shipworks.js:5547` | `systems/ships.js:2164` |
| `ui:bulkHaulTag` | `ui/prompts/bulkHaulTag.js:185` | `ui/miningHud.js:274` |
| `ui:bulkHaulTagCleared` | `ui/prompts/bulkHaulTag.js:200` | `ui/miningHud.js:275` |
| `ui:buy` | — | `systems/economy.js:1724` |
| `ui:buyModule` | — | `systems/onboarding.js:946`, `systems/ships.js:2139` |
| `ui:buyPayload` | `ui/station/screens/shipworks.js:6121` | `systems/bombs.js:701` |
| `ui:buyShip` | `ui/station/screens/shipworks.js:5789` | `systems/ships.js:2102` |
| `ui:cancel` | `ui/input.js:1918`, `ui/input.js:1954` | `ui/screens/crucibleDraft.js:1656` |
| `ui:closeAll` | `main.js:1602`, `ui/loadingPresenter.js:1416`, `ui/screens/crucible.js:3936`, `ui/screens/crucible.js:4103`, `ui/screens/crucible.js:4480` | `ui/uiRoot.js:1392` |
| `ui:closeCargo` | `ui/input.js:694`, `ui/input.js:938`, `ui/input.js:1864` | — |
| `ui:closeComms` | `ui/input.js:932`, `ui/input.js:1811` | — |
| `ui:closeFieldBuild` | `ui/input.js:920` | `ui/uiRoot.js:1142` |
| `ui:closeScreen` | `ui/pilotCards.js:956` | `ui/uiRoot.js:1386` |
| `ui:confessionalChoose` | `ui/special500ConfessionalPrompt.js:76` | `systems/special500Confessional.js:135` |
| `ui:confessionalReady` | `ui/special500ConfessionalPrompt.js:101`, `ui/special500ConfessionalPrompt.js:118`, `ui/special500ConfessionalPrompt.js:122`, `ui/special500ConfessionalPrompt.js:124` | `systems/special500Confessional.js:136` |
| `ui:confirm` | `ui/input.js:1820`, `ui/input.js:1876`, `ui/input.js:1935` | `audio/audioSystem.js:3974` |
| `ui:contextWheelToggle` | `ui/orrery/hudAdapter.js:649` | `ui/contextWheel.js:385` |
| `ui:convoyShareBuy` | — | `systems/economy.js:1773` |
| `ui:cycleComponent` | `ui/targetPanel.js:1073`, `ui/targetPanel.js:1077` | `ui/uiRoot.js:1399` |
| `ui:deleteLoadoutPreset` | `ui/station/screens/shipworks.js:5593` | `systems/ships.js:2165` |
| `ui:endgameChoose` | `systems/missions.js:1955`, `ui/station/barContacts.js:1498` | `systems/story.js:244` |
| `ui:endgameConfirm` | — | `systems/story.js:245` |
| `ui:endgameDecline` | `ui/comms.js:1023` | `systems/story.js:246` |
| `ui:endgameDepartAshfall` | `ui/comms.js:1040` | `systems/story.js:255` |
| `ui:endgameSandbox` | `ui/screens/missionLog.js:2614` | `systems/story.js:252` |
| `ui:endgameStayAshfall` | `ui/comms.js:1041` | `systems/story.js:256` |
| `ui:endgameUnfiledJump` | `ui/screens/missionLog.js:2618` | `systems/story.js:253` |
| `ui:endgameUnfiledJumpConfirm` | — | `systems/story.js:254` |
| `ui:endingArchiveOpen` | `ui/screens/pause.js:1148` | `systems/story.js:248` |
| `ui:entityDrawer` | `ui/entityLinks.js:416`, `ui/entityLinks.js:434`, `ui/entityLinks.js:505` | `ui/globalFind.js:232` |
| `ui:entityRoute` | `ui/entityLinks.js:284` | `systems/routeFollower.js:411` |
| `ui:factionPresenceService` | `ui/station/serviceQuotes.js:87` | `systems/factionPresence.js:514` |
| `ui:fitModule` | — | `systems/onboarding.js:943`, `systems/ships.js:2141` |
| `ui:fitPayload` | `ui/station/screens/shipworks.js:6131` | `systems/bombs.js:702` |
| `ui:fleetOrder` | `ui/asteroid/asteroidScreen.js:607`, `ui/screens/automationPanel.js:2264` | `systems/automation.js:603`, `systems/wingmen.js:163` |
| `ui:forwardSlipBuy` | — | `systems/economy.js:1774` |
| `ui:globalFind` | `ui/input.js:754`, `ui/input.js:900` | `ui/globalFind.js:228` |
| `ui:heliosBay7Scan` | — | `systems/story.js:296` |
| `ui:kurtzInteract` | `ui/station/barContacts.js:257` | `systems/story.js:295` |
| `ui:loadingHidden` | `ui/loadingPresenter.js:1093` | `core/gameStartRecovery.js:50`, `main.js:792`, `ui/swarmTeaching.js:850`, `ui/uiRoot.js:670` |
| `ui:manifestAction` | `ui/screens/manifest.js:172` | — |
| `ui:manifestOpen` | `ui/screens/manifest.js:168` | — |
| `ui:manifestStart` | `ui/screens/manifest.js:65` | — |
| `ui:navigate` | `ui/input.js:1846`, `ui/input.js:1852`, `ui/input.js:1881`, `ui/input.js:1904`, `ui/input.js:1909`, `ui/input.js:1978`, `ui/input.js:2002` | — |
| `ui:popScreen` | `ui/chart/chartScreen.js:3502`, `ui/screens/achievements.js:273`, `ui/screens/automationPanel.js:1251`, `ui/screens/credits.js:220`, `ui/screens/crucible.js:2513`, `ui/screens/crucible.js:2632`, `ui/screens/crucible.js:4430`, `ui/screens/crucible.js:4750`, `ui/screens/crucibleDraft.js:3163`, `ui/screens/manifest.js:223`, `ui/screens/pilotTree.js:317`, `ui/screens/sandbox.js:254`, `ui/screens/statistics.js:261`, `ui/screens/techTree.js:348` | `ui/uiRoot.js:1382` |
| `ui:prepareBombRack` | `systems/ships.js:3837`, `ui/station/screens/shipworks.js:5652` | `systems/bombs.js:712` |
| `ui:previewBombRackPreparation` | `systems/ships.js:3748`, `ui/station/screens/shipworks.js:4484`, `ui/station/screens/shipworks.js:5608` | `systems/bombs.js:709` |
| `ui:purchaseFrontierRumor` | `ui/station/screens/bar.js:964` | `systems/world.js:911` |
| `ui:purchaseSurveyData` | `ui/station/screens/bar.js:1142` | `systems/world.js:910` |
| `ui:pushScreen` | `main.js:1081`, `systems/story.js:1454`, `ui/loadingPresenter.js:1175`, `ui/loadingPresenter.js:1417`, `ui/mapAuthority.js:146`, `ui/pilotCards.js:1098`, `ui/screens/crucible.js:3937`, `ui/screens/crucible.js:3938`, `ui/screens/crucible.js:4487`, `ui/screens/crucible.js:4703`, `ui/screens/crucibleDraft.js:1508`, `ui/screens/gameOver.js:563`, `ui/signalInvestigationPrompt.js:274`, `ui/station/barContacts.js:1008`, `ui/station/cinderDepartureConversation.js:117`, `ui/station/cinderReturnConversation.js:77`, `ui/station/furnaceDetailConversation.js:46`, `ui/station/heliosCampaignHandoff.js:173`, `ui/station/screens/bar.js:1031`, `ui/station/screens/bar.js:1136`, `ui/station/screens/industry.js:725`, `ui/station/stationApp.js:743` | `ui/uiRoot.js:1358` |
| `ui:replaceScreen` | `ui/screens/crucible.js:4435`, `ui/screens/crucible.js:4760` | `ui/uiRoot.js:1391` |
| `ui:restockBombRack` | — | `systems/bombs.js:705` |
| `ui:saveLoadoutPreset` | `ui/station/screens/shipworks.js:5519` | `systems/ships.js:2163` |
| `ui:screenLoadingDone` | `ui/screens/mainMenu.js:142`, `ui/screens/mainMenu.js:172` | `ui/loadingPresenter.js:1530` |
| `ui:screenTop` | `ui/screenManager.js:395` | `audio/audioSystem.js:3925`, `systems/onboarding.js:735`, `ui/bandHud.js:166`, `ui/comms.js:162`, `ui/kit/temperature.js:47`, `ui/uiRoot.js:1855`, `ui/wingmanRadial.js:361` |
| `ui:selectBreak` | `ui/input.js:1436` | `systems/input.js:1701` |
| `ui:sell` | `ui/station/screens/contracts.js:2026` | `systems/economy.js:1725` |
| `ui:sellModule` | — | `systems/ships.js:2140` |
| `ui:sellPayload` | `ui/station/screens/shipworks.js:6141` | `systems/bombs.js:704` |
| `ui:service` | `ui/adventureDecisions.js:567`, `ui/station/screens/market.js:2795`, `ui/station/stationApp.js:1409`, `ui/station/stationApp.js:1467`, `ui/station/stationApp.js:1508` | `systems/economy.js:1817` |
| `ui:setActiveShip` | `ui/station/screens/shipworks.js:5796`, `ui/station/screens/shipworks.js:5941` | `systems/ships.js:2138` |
| `ui:setCourse` | `data/encounters/1210-the-deadweight.js:284`, `features/breakwaterSpur/runtime.js:303`, `features/breakwaterSpur/runtime.js:306`, `features/breakwaterSpur/runtime.js:311`, `features/cinderglassJob/runtime.js:349`, `features/cinderglassJob/runtime.js:369`, `features/rigWorkshop/jobs.js:339`, `features/rigWorkshop/jobs.js:347`, `features/rigWorkshop/jobs.js:360`, `features/rigWorkshop/runtime.js:332`, `features/rigWorkshop/runtime.js:484`, `features/salvageTender/runtime.js:407`, `features/shipbreakingYard/runtime.js:519`, `features/shipbreakingYard/runtime.js:525`, `systems/borrowedSun.js:593`, `systems/economy.js:5070`, `systems/economy.js:5097`, `systems/factionPresence.js:1722`, `systems/ilexArk.js:44`, `systems/missions.js:2879`, `systems/missions.js:2964`, `systems/palletJack.js:291`, `systems/practiceYard.js:473`, `systems/redKite.js:61`, `systems/scanner.js:1705`, `systems/scanner.js:1737`, `systems/scanner.js:1850`, `systems/scanner.js:2143`, `systems/shipjack.js:429`, `systems/tallyThree.js:118`, `systems/towlineTable.js:35`, `testing/bots/adventureRoute.js:176`, `ui/chart/chartMinimap.js:2920`, `ui/chart/chartScreen.js:2976`, `ui/chart/chartScreen.js:3027`, `ui/chart/chartScreen.js:3053`, `ui/chart/chartScreen.js:9295`, `ui/contactHailPrompt.js:231`, `ui/input.js:504`, `ui/market/tradeLogic.js:587`, `ui/screens/footprint.js:1677`, `ui/screens/footprint.js:1688`, `ui/station/cinderDepartureConversation.js:109`, `ui/station/cinderReturnConversation.js:81`, `ui/station/heliosCampaignHandoff.js:175` | `systems/world.js:839` |
| `ui:setShipAppearance` | `ui/screens/raceBoard.js:433`, `ui/station/screens/shipworks.js:5446` | `systems/ships.js:2167` |
| `ui:setShipName` | `ui/station/screens/shipworks.js:5854` | `systems/ships.js:2170` |
| `ui:shipjack` | `ui/blackFlag.js:88`, `ui/blackFlag.js:121`, `ui/blackFlag.js:124`, `ui/blackFlag.js:131`, `ui/blackFlag.js:218`, `ui/blackFlagRegistry.js:142`, `ui/blackFlagRegistry.js:145`, `ui/blackFlagRegistry.js:154` | — |
| `ui:standbyFeeChoose` | `ui/special500InvoicePrompt.js:65` | `systems/special500Invoice.js:71` |
| `ui:talkContact` | `ui/station/screens/bar.js:303` | `systems/fenceDesk.js:61`, `systems/special500PortraitBuoys.js:121`, `systems/special500Sommelier.js:26`, `systems/story.js:297` |
| `ui:titleContinueSave` | `ui/screens/mainMenu.js:1160` | — |
| `ui:titleDoorIntent` | `ui/screens/mainMenu.js:824`, `ui/screens/mainMenu.js:990` | `main.js:968`, `ui/titleEntry.js:187` |
| `ui:toast` | `features/counterweightCircuit/runtime.js:507`, `features/counterweightCircuit/runtime.js:551`, `systems/scanner.js:2140`, `systems/scanner.js:2146` | — |
| `ui:toggleCargo` | `ui/input.js:1068`, `ui/input.js:1868`, `ui/input.js:2030` | — |
| `ui:toggleComms` | `ui/bandHud.js:245`, `ui/input.js:1093` | — |
| `ui:toggleFieldBuild` | `ui/input.js:873` | `ui/uiRoot.js:1141` |
| `ui:toggleOverview` | `ui/input.js:1076` | — |
| `ui:trackMission` | `ui/chart/chartScreen.js:4912`, `ui/chart/chartScreen.js:5071`, `ui/screens/missionLog.js:2610`, `ui/screens/missionLog.js:2682`, `ui/screens/missionLog.js:2743`, `ui/station/cinderDepartureConversation.js:116`, `ui/station/furnaceDetailConversation.js:45`, `ui/station/heliosCampaignHandoff.js:172`, `ui/station/screens/contracts.js:2142` | `systems/missions.js:1027` |
| `ui:transferParkedCargo` | `ui/station/screens/shipworks.js:5962` | — |
| `ui:undock` | — | `ui/input.js:1489` |
| `ui:unfitModule` | — | `systems/ships.js:2155` |
| `ui:unfitPayload` | `ui/station/screens/shipworks.js:6151` | `systems/bombs.js:703` |
| `ui:unlockTech` | `ui/screens/techTree.js:855` | `systems/ships.js:2166` |
| `ui:upgradeBombRack` | `ui/station/screens/shipworks.js:5775` | `systems/bombs.js:706` |
| `ui:wingOrder` | `ui/wingmanRadial.js:284` | `systems/automation.js:604` |
| `ui:wingmanRadial` | `ui/input.js:1084` | `ui/wingmanRadial.js:355` |
| `understory:accessTier` | `systems/faction_understory.js:1334` | — |
| `understory:blacklisted` | `systems/faction_understory.js:1943` | — |
| `understory:buyCover` | — | `systems/faction_understory.js:729` |
| `understory:compostRunComplete` | `systems/faction_understory.js:1248` | — |
| `understory:coverBurned` | `systems/faction_understory.js:2009` | — |
| `understory:coverIssued` | `systems/faction_understory.js:1998` | — |
| `understory:debtChanged` | `systems/faction_understory.js:1372`, `systems/faction_understory.js:1389`, `systems/faction_understory.js:2085` | — |
| `understory:debtSquared` | `systems/faction_understory.js:1395` | — |
| `understory:dropCracked` | `systems/faction_understory.js:1710` | — |
| `understory:dropDelivered` | `systems/faction_understory.js:1647` | — |
| `understory:dropLapsed` | `systems/faction_understory.js:1577`, `systems/faction_understory.js:1587`, `systems/faction_understory.js:1620`, `systems/faction_understory.js:1628`, `systems/faction_understory.js:1688` | — |
| `understory:dropReturned` | `systems/faction_understory.js:1661` | — |
| `understory:dropStashed` | `systems/faction_understory.js:1499` | — |
| `understory:favor` | `systems/faction_understory.js:1329` | — |
| `understory:gardenFed` | `systems/faction_understory.js:1197` | — |
| `understory:gardenSeeded` | `systems/faction_understory.js:1118` | — |
| `understory:gardenStage` | `systems/faction_understory.js:1200` | — |
| `understory:markedStash` | `systems/faction_understory.js:1859` | — |
| `understory:noticeChanged` | `systems/faction_understory.js:1914`, `systems/faction_understory.js:1966` | — |
| `understory:payDebt` | — | `systems/faction_understory.js:730` |
| `understory:playerGrowth` | `systems/faction_understory.js:1079`, `systems/faction_understory.js:1198` | `systems/missions.js:1096` |
| `understory:sporeSkin` | `systems/faction_understory.js:1316` | — |
| `understory:whisperPosted` | `systems/faction_understory.js:1732` | — |
| `understory:whisperVerified` | `systems/faction_understory.js:1805` | — |
| `uniqueLoot:choirBellPulse` | `systems/uniqueLootAbilities.js:395` | — |
| `uniqueLoot:nestbreakerSplit` | `systems/uniqueLootAbilities.js:333` | — |
| `uniqueLoot:paleCoilBlink` | `systems/uniqueLootAbilities.js:251` | — |
| `uniqueWreck:bearingFixed` | `systems/uniqueWrecks.js:1730` | `audio/audioSystem.js:3516`, `systems/missions.js:1324`, `ui/discoveryPlate.js:218` |
| `uniqueWreck:blackBoxRecovered` | `systems/uniqueWrecks.js:1764` | — |
| `uniqueWreck:choiceBlocked` | `systems/uniqueWrecks.js:1896` | — |
| `uniqueWreck:choose` | `systems/missionObjectiveOps.js:1260`, `systems/uniqueWreckEncounterScripts.js:128`, `ui/recoveryEncounterPrompt.js:353` | — |
| `uniqueWreck:complicationScheduled` | `systems/uniqueWrecks.js:996` | — |
| `uniqueWreck:complicationTriggered` | `systems/uniqueWrecks.js:1017`, `systems/uniqueWrecks.js:1191`, `systems/uniqueWrecks.js:1379` | `systems/missions.js:1325` |
| `uniqueWreck:decisionReady` | `systems/uniqueWrecks.js:1830` | `systems/missions.js:1327`, `ui/recoveryEncounterPrompt.js:493` |
| `uniqueWreck:encounterActivated` | `systems/uniqueWrecks.js:1238` | `systems/missions.js:1326` |
| `uniqueWreck:encounterCompleted` | `systems/uniqueWrecks.js:1268` | — |
| `uniqueWreck:encounterRequested` | `systems/uniqueWrecks.js:745`, `systems/uniqueWrecks.js:1193` | — |
| `uniqueWreck:resolved` | `systems/uniqueWrecks.js:2066` | `systems/missions.js:1328`, `systems/traffic.js:2029`, `ui/recoveryEncounterPrompt.js:494` |
| `uniqueWreck:rumorHeard` | `systems/trafficJobOps.js:1142`, `ui/station/screens/bar.js:1085` | — |
| `uniqueWreck:rumorRecorded` | `systems/uniqueWrecks.js:867` | `systems/missions.js:1323` |
| `uniqueWreck:salvaged` | `systems/uniqueWrecks.js:2067` | — |
| `uniqueWreck:scanBlocked` | `systems/uniqueWrecks.js:1709` | `systems/world.js:916` |
| `uniqueWreck:storyRewardDisposed` | `systems/uniqueWrecks.js:2158` | — |
| `uniqueWreck:storyRewardGranted` | `systems/uniqueWrecks.js:1995` | `systems/factions.js:426` |
| `v2:flavorPresented` | `systems/v2FlavorRuntime.js:388` | `systems/missions.js:1209`, `ui/bandHud.js:157` |
| `vael:clauseDone` | `systems/faction_vael.js:1729` | — |
| `vael:clauseFailed` | `systems/faction_vael.js:1756` | — |
| `vael:clauseLapsed` | `systems/faction_vael.js:1766` | — |
| `vael:clausePosted` | `systems/faction_vael.js:1694` | — |
| `vael:clauseSigned` | `systems/faction_vael.js:1708` | — |
| `vael:debtorCollected` | `systems/faction_vael.js:2002` | — |
| `vael:debtorPosted` | `systems/faction_vael.js:1958` | — |
| `vael:debtorSkipped` | `systems/faction_vael.js:1878`, `systems/faction_vael.js:1886` | — |
| `vael:debtorTransferred` | `systems/faction_vael.js:1902` | — |
| `vael:hullScriptRead` | `systems/faction_vael.js:1447` | — |
| `vael:invoiceFiled` | `systems/faction_vael.js:1091` | — |
| `vael:invoiceReminded` | `systems/faction_vael.js:1137` | — |
| `vael:invoiceSettled` | `systems/faction_vael.js:1116` | — |
| `vael:ledgerFiled` | `systems/faction_vael.js:561` | — |
| `vael:lienClamped` | `systems/faction_vael.js:756` | — |
| `vael:lienCut` | `systems/faction_vael.js:1000` | — |
| `vael:lienPaid` | `systems/faction_vael.js:969` | — |
| `vael:lienServed` | `systems/faction_vael.js:1821` | — |
| `vael:lienTelegraph` | `systems/faction_vael.js:706` | — |
| `vael:lienThrown` | `systems/faction_vael.js:794` | — |
| `vael:lienTransferred` | `systems/faction_vael.js:934` | — |
| `vael:marked` | `systems/faction_vael.js:1403` | — |
| `vael:milestone` | `systems/faction_vael.js:2016` | — |
| `vael:overrideThrust` | `systems/faction_vael.js:1038` | — |
| `vael:pageNineArmed` | `systems/faction_vael.js:538` | — |
| `vael:pageTurned` | `systems/faction_vael.js:2034` | — |
| `vael:paperTier` | `systems/faction_vael.js:1733`, `systems/faction_vael.js:1996` | — |
| `vael:patrolHail` | `systems/faction_vael.js:1392` | — |
| `vael:patrolPosted` | `systems/faction_vael.js:1532` | — |
| `vael:patrolWithdrew` | `systems/faction_vael.js:1412` | — |
| `vael:reading` | `systems/faction_vael.js:1432` | — |
| `vael:riderLeft` | `systems/faction_vael.js:1473` | — |
| `vael:riderOpened` | `systems/faction_vael.js:1488` | — |
| `vael:writClosed` | `systems/faction_vael.js:1230` | — |
| `vael:writHullKilled` | `systems/faction_vael.js:2098` | — |
| `vael:writPosted` | `systems/faction_vael.js:1204` | — |
| `vael:writRecalled` | `systems/faction_vael.js:1240` | — |
| `vael:writServed` | `systems/faction_vael.js:1302` | — |
| `vael:writTelegraph` | `systems/faction_vael.js:1278` | — |
| `verb:used` | `systems/onboarding.js:4593` | — |
| `verge:appealDenied` | `systems/faction_verge.js:1862` | — |
| `verge:appealGranted` | `systems/faction_verge.js:1853` | — |
| `verge:checkpointChallenged` | `systems/faction_verge.js:748` | — |
| `verge:checkpointCleared` | `systems/faction_verge.js:735` | — |
| `verge:checkpointScan` | `systems/faction_verge.js:804` | — |
| `verge:courtConvened` | `systems/faction_verge.js:1767` | — |
| `verge:directive` | `systems/faction_verge.js:598`, `systems/faction_verge.js:1706` | — |
| `verge:directiveViolated` | `systems/faction_verge.js:1755` | — |
| `verge:escortBroken` | `systems/faction_verge.js:1130`, `systems/faction_verge.js:1548`, `systems/faction_verge.js:1618` | — |
| `verge:escortDemanded` | `systems/faction_verge.js:1049` | — |
| `verge:escortReleased` | `systems/faction_verge.js:1112` | — |
| `verge:incident` | `systems/faction_verge.js:555` | — |
| `verge:jurorWoke` | `systems/faction_verge.js:1889` | — |
| `verge:lawWoke` | `systems/worldPressure.js:281` | — |
| `verge:lineTrialPassed` | `systems/faction_verge.js:1912` | — |
| `verge:manifestFined` | `systems/faction_verge.js:713` | — |
| `verge:massWeighed` | `systems/faction_verge.js:686`, `systems/faction_verge.js:1802`, `systems/tare.js:192` | — |
| `verge:permitDenied` | `systems/faction_verge.js:991` | — |
| `verge:permitGranted` | `systems/faction_verge.js:985` | — |
| `verge:permitLapsed` | `systems/faction_verge.js:899` | — |
| `verge:permitReinstated` | `systems/faction_verge.js:1849` | — |
| `verge:permitSuspended` | `systems/faction_verge.js:1748` | — |
| `verge:pursuitCold` | `systems/faction_verge.js:1472` | — |
| `verge:pursuitCrossed` | `systems/faction_verge.js:1417`, `systems/faction_verge.js:1583`, `systems/faction_verge.js:1678` | — |
| `verge:pursuitEscaped` | `systems/faction_verge.js:1467` | — |
| `verge:pursuitIntercepted` | `systems/faction_verge.js:1445` | — |
| `verge:pursuitOpened` | `systems/faction_verge.js:1176`, `systems/faction_verge.js:1644` | — |
| `verge:pursuitResumed` | `systems/faction_verge.js:1388` | — |
| `verge:pursuitSubmitted` | `systems/faction_verge.js:1496` | — |
| `verge:scanLogged` | `systems/faction_verge.js:830` | — |
| `verge:treatmentChanged` | `systems/faction_verge.js:643` | — |
| `vesper:met` | `systems/vesper.js:205` | — |
| `vesper:note` | `systems/vesper.js:247` | — |
| `vesper:performance` | `systems/vesper.js:271` | — |
| `vesper:phraseProgress` | `systems/vesper.js:263` | — |
| `vesper:voice` | `systems/vesper.js:103`, `systems/vesper.js:189` | — |
| `vestaOreCache:cargoChanged` | `systems/world.js:8723` | — |
| `vestaOreCache:choose` | `ui/recoveryEncounterPrompt.js:373` | `systems/world.js:852` |
| `vestaOreCache:clueRecovered` | `systems/world.js:8544` | — |
| `vestaOreCache:decisionReady` | `systems/world.js:8575` | `ui/recoveryEncounterPrompt.js:495` |
| `vestaOreCache:pickupReady` | `systems/world.js:8686` | — |
| `vestaOreCache:resolved` | `systems/world.js:8643` | `ui/recoveryEncounterPrompt.js:496` |
| `vfx:burst` | `systems/capitalBossRuntime.js:363`, `systems/plants/heistNinthMouthDoor.js:139`, `systems/plants/jobBellLoad.js:130`, `systems/plants/jobPlateWithYourName.js:112`, `systems/plants/jobWrongAddress.js:131`, `systems/plants/pl17OldRacer.js:105`, `systems/plants/pl21Lamplighter.js:111`, `systems/plants/pl27RejectedPlates.js:70`, `systems/plants/pl47HotContainer.js:119`, `systems/plants/pl49WeddingConvoy.js:90`, `systems/plants/pl64TheHeckler.js:119`, `systems/plants/pl68Leftovers.js:138`, `systems/plants/pl73RibStreetBall.js:82`, `systems/plants/pl74PaintPod.js:79`, `systems/plants/pl76LighthouseBeam.js:89`, `systems/plants/pl88Crowd.js:97`, `systems/plants/pl96SomethingBig.js:76`, `systems/plants/tumblerVaultHeist.js:103`, `systems/stageKillers.js:118`, `systems/stageKillers.js:198`, `systems/stageKillers.js:233` | — |
| `voice:cancel` | `ui/survivalHud.js:1449` | `ui/voiceArbiter.js:437` |
| `voice:clear` | `ui/survivalHud.js:1450`, `ui/voiceArbiter.js:943`, `ui/voiceArbiter.js:992` | `ui/alerts.js:636` |
| `voice:dismiss` | `ui/bindings.js:106`, `ui/input.js:910` | `ui/voiceArbiter.js:441` |
| `voice:say` | `audio/audioSystem.js:3375`, `audio/audioSystem.js:6979`, `features/breakwaterSpur/runtime.js:113`, `features/salvageOutfits/presentation.js:96`, `systems/achievements.js:1189`, `systems/mines.js:158`, `systems/mines.js:353`, `systems/mines.js:392`, `systems/mines.js:588`, `systems/plants/afterHoursCoach.js:398`, `systems/plants/anselsDish.js:164`, `systems/plants/badMagnetPlant.js:142`, `systems/plants/borrowedBoost.js:340`, `systems/plants/carriedWord.js:361`, `systems/plants/chasedThiefPlant.js:352`, `systems/plants/darkStretchPlant.js:336`, `systems/plants/kidMechanic.js:157`, `systems/plants/kindChecker.js:278`, `systems/plants/loanerGunPlant.js:107`, `systems/plants/movingHousePlant.js:326`, `systems/plants/onTheCallPlant.js:107`, `systems/plants/ownFaultPlant.js:396`, `systems/plants/pl107EmptySlot.js:117`, `systems/plants/pl129SomebodysCrate.js:110`, `systems/plants/pl171RattleInB.js:126`, `systems/plants/pl172ShadeMarket.js:216`, `systems/plants/pl179KesslersNumber.js:112`, `systems/plants/pl183TheWeather.js:139`, `systems/plants/pl192AgainMaybe.js:111`, `systems/plants/pl214PyrrhaBox.js:247`, `systems/plants/pl257GutterRun.js:250`, `systems/plants/pl260FiftiethVisit.js:111`, `systems/plants/pl333NoQuestionsShelf.js:279`, `systems/plants/pl334WindBreakChain.js:211`, `systems/plants/pl335DawnLine.js:244`, `systems/plants/pl336LampKeeper.js:165`, `systems/plants/pl337HonorUrn.js:182`, `systems/plants/pl338TowPost.js:175`, `systems/plants/pl339SignalMirror.js:187`, `systems/plants/pl340EchoCount.js:191`, `systems/plants/pl341RestringBuoys.js:210`, `systems/plants/pl342BleedVent.js:180`, `systems/plants/pl343LiftBell.js:194`, `systems/plants/pl344NeedsList.js:217`, `systems/plants/pl345KettleWindow.js:182`, `systems/plants/pl346FixedRope.js:210`, `systems/plants/pl347SmallHullDrum.js:216`, `systems/plants/pl348SeamKitchen.js:204`, `systems/plants/pl349MercyTug.js:210`, `systems/plants/pl350KeyWall.js:239`, `systems/plants/pl351SamplePad.js:243`, `systems/plants/pl352ChalkedName.js:227`, `systems/plants/pl353CleanStamp.js:202`, `systems/plants/pl355TheUnit.js:139`, `systems/plants/pl362NameOnPlate.js:208`, `systems/plants/pl362NameOnPlate.js:232`, `systems/plants/rescueDividend.js:456`, `systems/plants/reversedRobberyPlant.js:187`, `systems/plants/spareBed.js:378`, `systems/plants/sponsorshipPlant.js:191`, `systems/plants/umbrellaCrane.js:386`, `systems/plants/veteranTapPlant.js:131`, `systems/survivalAnnounce.js:586`, `systems/survivalAnnounce.js:1350`, `systems/world.js:1033`, `systems/world.js:1055`, `ui/alerts.js:483`, `ui/hud.js:784` | `ui/voiceArbiter.js:434` |
| `voice:surface` | `ui/voiceArbiter.js:948`, `ui/voiceArbiter.js:1002` | `audio/audioSystem.js:3852`, `systems/heliosCuttingCourtesy.js:84`, `systems/heliosSharedCut.js:57`, `systems/story.js:184`, `ui/alerts.js:635`, `ui/survivalHud.js:719`, `ui/voiceArbiter.js:532` |
| `warrant:acceptPayment` | `ui/warrantOfferPrompt.js:88` | — |
| `watch:changed` | `ui/entityLinks.js:331`, `ui/entityLinks.js:375` | `ui/watchlistHud.js:89` |
| `weapons:debrisOrbitClaimed` | `systems/weapons.js:3169` | — |
| `weapons:inertialShunt` | `systems/weapons.js:837` | `ui/stuntCallout.js:1023` |
| `weapons:mineArmed` | `systems/weapons.js:2856` | `audio/audioSystem.js:3345` |
| `weapons:mineDeployed` | `systems/weapons.js:2814` | `render/vfx.js:2904` |
| `weapons:mineDetonated` | `systems/weapons.js:2926` | — |
| `weapons:mineExpired` | `systems/weapons.js:2850` | `render/vfx.js:2905`, `systems/presentationOrchestrator.js:288` |
| `weapons:momentumSinkPlanted` | `systems/weapons.js:803` | `audio/audioSystem.js:3378` |
| `weapons:momentumSinkReleased` | `systems/weapons.js:2303` | `audio/audioSystem.js:3379` |
| `weapons:mortarDetonated` | `systems/weapons.js:3062` | — |
| `weapons:mortarLanded` | `systems/weapons.js:3000` | — |
| `weapons:vent` | `systems/weapons.js:1314`, `systems/weapons.js:1340`, `systems/weapons.js:1358` | `audio/audioSystem.js:3542`, `render/shipMicroMotion.js:1846`, `render/vfx.js:2964`, `systems/ships.js:2218` |
| `weather:ionBlackout` | `systems/environmentalMachinery.js:1751`, `systems/environmentalMachinery.js:2178` | — |
| `web:linked` | `combat/tetherWebs.js:199` | — |
| `weighing:overMass` | `data/encounters/700-the-weighing.js:232` | — |
| `well:capture` | `systems/fields.js:2954` | — |
| `well:fling` | `systems/fields.js:2879` | `systems/flightV3.js:274`, `ui/stuntCallout.js:1021` |
| `well:grind` | `systems/fields.js:2465` | `systems/impulseCharges.js:274` |
| `well:haulerDragged` | `systems/fields.js:2822` | `systems/traffic.js:2028` |
| `wexTicket:found` | `systems/wexTicket.js:125` | — |
| `wingMorale:broken` | `systems/wingMorale.js:289` | — |
| `wingMorale:enraged` | `systems/wingMorale.js:398` | — |
| `wingMorale:reinforcementBlocked` | `systems/wingMorale.js:426` | — |
| `wingOrder:accepted` | `systems/automation.js:2679` | `systems/wingmen.js:164` |
| `wingOrder:blocked` | `systems/automation.js:2680` | `ui/wingmanRadial.js:365` |
| `wingOrder:converted` | `systems/wingmen.js:787` | `ui/wingmanRadial.js:371` |
| `wingOrder:status` | `systems/automation.js:2681` | `ui/wingmanRadial.js:375` |
| `wingmen:gap` | `systems/wingmen.js:339` | — |
| `world:abortJumpCharge` | `systems/story.js:1003`, `ui/comms.js:1032` | `systems/world.js:836` |
| `world:ambientArrival` | `systems/world.js:5517` | — |
| `world:confirmUnfiledJump` | `systems/story.js:254` | `systems/world.js:835` |
| `world:courtRulingRecorded` | `systems/world.js:768` | — |
| `world:criticalSpawnDeferred` | `systems/world.js:2675`, `systems/world.js:5558` | — |
| `world:farActorRestored` | `world/farActorTable.js:1235` | `systems/npcJobsRuntime.js:1212`, `systems/traffic.js:1987` |
| `world:farActorShelved` | `world/farActorTable.js:1180` | `systems/npcJobsRuntime.js:1211`, `systems/traffic.js:1986` |
| `world:membership` | `systems/world.js:1561` | `systems/presentationOrchestrator.js:193` |
| `world:originShift` | `systems/world.js:7037` | — |
| `world:playerRelocated` | `systems/world.js:5719` | `core/coreSystem.js:758`, `core/physics.js:286`, `render/vfx.js:2928` |
| `world:requestJump` | `systems/story.js:987`, `ui/chart/chartScreen.js:2975`, `ui/chart/chartScreen.js:3026` | `systems/world.js:833` |
| `world:requestRoute` | `ui/chart/chartScreen.js:3051`, `ui/chart/chartScreen.js:5088`, `ui/chart/chartScreen.js:9293` | `systems/world.js:837` |
| `world:requestSectorScan` | `ui/chart/chartScreen.js:7529` | `systems/world.js:838` |
| `world:requestUnfiledJump` | `systems/story.js:955` | `systems/world.js:834` |
| `world:residency` | `systems/world.js:1784`, `systems/world.js:1852`, `systems/world.js:2919` | — |
| `world:spawnLimited` | `systems/world.js:5300` | — |
| `world:stuckCleared` | `systems/world.js:8252` | — |
| `world:stuckTowAccept` | `ui/stuckTowPrompt.js:53` | `systems/world.js:971` |
| `world:stuckTowOffer` | `systems/world.js:8285` | `ui/stuckTowPrompt.js:23` |
| `world:zoneEntered` | `systems/world.js:7064` | `data/hazardLanguage.js:175` |
| `world:zoneExited` | `systems/world.js:7078` | `data/hazardLanguage.js:176` |
| `worldPressure:auditAnnounced` | `systems/worldPressure.js:237` | `systems/missions.js:1117` |
| `worldPressure:auditDelayed` | `systems/worldPressure.js:352` | — |
| `worldPressure:colossusRemains` | `systems/worldPressure.js:381` | — |
| `worldPressure:gateClosed` | `systems/worldPressure.js:278` | `systems/missions.js:1118` |
| `worldPressure:scaffoldSpawned` | `systems/worldPressure.js:437` | — |
| `worldPressure:slowGray` | `systems/worldPressure.js:300` | — |
| `worldPressure:tideChanged` | `systems/worldPressure.js:208` | — |
| `worldSite:failureReceipt` | `systems/asteroidSites.js:1631` | `systems/presentationOrchestrator.js:302` |
| `worldSite:operationReceipt` | `systems/asteroidSites.js:1515` | `audio/worldFeelSeams.js:245`, `systems/economy.js:1709`, `systems/presentationOrchestrator.js:303`, `systems/traffic.js:2126` |
| `wreck:ruptureFired` | `render/visualFactory.js:381`, `render/visualFactory.js:400` | `systems/aftermathWrecks.js:1345` |
| `wreck:split` | `systems/hullFracture.js:867` | `audio/feelVerbCues.js:390` |
| `wreckCourt:action` | `ui/physicalJobsPrompt.js:33` | — |
| `wreckCourt:lawFact` | `systems/wreckCourt.js:1031` | `systems/heat.js:358` |
| `wreckCourt:opened` | `systems/wreckCourt.js:950` | — |
| `wreckCourt:result` | `systems/wreckCourt.js:894` | — |
| `wreckCourt:ruled` | `systems/wreckCourt.js:1032` | — |
| `wreckCourt:worldFact` | `systems/wreckCourt.js:1030` | `systems/world.js:761` |
| `wreckEcology:decayed` | `systems/aftermathWrecks.js:3803` | — |
| `wreckEcology:departed` | `systems/aftermathWrecks.js:1765` | — |
| `wreckEcology:rivalPressured` | `systems/aftermathWrecks.js:1726` | — |
| `wreckEcology:scavenged` | `systems/aftermathWrecks.js:1808` | — |
| `wreckEcology:seeded` | `systems/aftermathWrecks.js:3480` | — |
| `wreckEcology:spawned` | `systems/aftermathWrecks.js:3701` | `systems/npcJobsRuntime.js:1243` |
| `wreckField:source` | `systems/factionPresence.js:1170`, `systems/salvage.js:605`, `systems/uniqueWrecks.js:1598` | `systems/aftermathWrecks.js:1342` |
| `wreckMarket:rates` | `systems/rookBooth.js:460` | — |
| `wreckMission:choiceApplied` | `systems/missionObjectiveOps.js:1726` | — |
| `wreckMission:choose` | `ui/wreckChoicePrompt.js:165` | `systems/missions.js:1303` |

## Events with no statically indexed emitter

- `aceMemory:transition` — 3 subscriber(s)
- `achievement:unlocked` — 1 subscriber(s)
- `ai:stateChange` — 2 subscriber(s)
- `alienEcology:nurseryBloom` — 1 subscriber(s)
- `alienEcology:nurseryPowered` — 1 subscriber(s)
- `alienEcology:relaySevered` — 1 subscriber(s)
- `alienEcology:relocateSite` — 1 subscriber(s)
- `audio:foundryPress` — 1 subscriber(s)
- `barkDirector:silence` — 1 subscriber(s)
- `beacon:deploy` — 1 subscriber(s)
- `body:sled` — 1 subscriber(s)
- `capitalBoss:actChanged` — 2 subscriber(s)
- `capitalBoss:countered` — 1 subscriber(s)
- `capitalBoss:disarmed` — 1 subscriber(s)
- `capitalBoss:ended` — 2 subscriber(s)
- `capitalBoss:hit` — 1 subscriber(s)
- `capitalBoss:recovery` — 1 subscriber(s)
- `capitalBoss:started` — 1 subscriber(s)
- `chronicler:radio` — 1 subscriber(s)
- `chronicler:recall` — 1 subscriber(s)
- `claim:defenseDelegate` — 1 subscriber(s)
- `claim:defenseGo` — 1 subscriber(s)
- `claim:defenseIgnore` — 1 subscriber(s)
- `combat:bankShot` — 1 subscriber(s)
- `combat:chainKill` — 1 subscriber(s)
- `combat:crushed` — 3 subscriber(s)
- `combat:hitstunImpulse` — 2 subscriber(s)
- `combat:lockChanged` — 3 subscriber(s)
- `combat:lockSourceChanged` — 1 subscriber(s)
- `combat:requestAction` — 1 subscriber(s)
- `combat:shockwavePass` — 2 subscriber(s)
- `combat:subsystemDisabled` — 9 subscriber(s)
- `combat:surrendered` — 2 subscriber(s)
- `custody:aftermathChanged` — 1 subscriber(s)
- `custody:aftermathSettled` — 1 subscriber(s)
- `customs:massSlipFiled` — 1 subscriber(s)
- `customs:scanAborted` — 1 subscriber(s)
- `customs:scanWaived` — 1 subscriber(s)
- `customs:trustMarked` — 1 subscriber(s)
- `customs:weirBolt` — 2 subscriber(s)
- `deniable:fenceBurned` — 1 subscriber(s)
- `deniable:fenceEmboldened` — 1 subscriber(s)
- `drone:grindStop` — 1 subscriber(s)
- `encounter:castAnnounced` — 1 subscriber(s)
- `encounter:predationTelegraph` — 1 subscriber(s)
- `endgame:loopBack` — 1 subscriber(s)
- `entity:destroyedBatch` — 2 subscriber(s)
- `entity:spawnedBatch` — 2 subscriber(s)
- `environment:fractured` — 1 subscriber(s)
- `feat:earned` — 1 subscriber(s)
- `fence:routeLegDue` — 1 subscriber(s)
- `fence:scrubAsk` — 1 subscriber(s)
- `foundry:billetReclaimed` — 1 subscriber(s)
- `foundry:craneDrop` — 1 subscriber(s)
- `foundry:craneLoad` — 1 subscriber(s)
- `foundry:craneWarning` — 1 subscriber(s)
- `freight:clear` — 1 subscriber(s)
- `freight:departed` — 1 subscriber(s)
- `freight:recovery` — 2 subscriber(s)
- `freight:recoveryAbandoned` — 2 subscriber(s)
- `freight:warning` — 1 subscriber(s)
- `frontier:homesteadRaised` — 1 subscriber(s)
- `gyre:absorbTick` — 1 subscriber(s)
- `gyre:ballGrave` — 1 subscriber(s)
- `gyre:beamOn` — 1 subscriber(s)
- `gyre:caught` — 1 subscriber(s)
- `gyre:dropped` — 1 subscriber(s)
- `gyre:full` — 1 subscriber(s)
- `gyre:fuseLow` — 1 subscriber(s)
- `gyre:snagged` — 1 subscriber(s)
- `gyre:strained` — 1 subscriber(s)
- `gyre:thrown` — 1 subscriber(s)
- `gyre:windup` — 1 subscriber(s)
- `hazard:arcDischarge` — 2 subscriber(s)
- `hazard:doseTick` — 2 subscriber(s)
- `hazard:totemHum` — 1 subscriber(s)
- `hazard:totemMode` — 4 subscriber(s)
- `heat:clear` — 1 subscriber(s)
- `heist:requestLaunchSchedule` — 1 subscriber(s)
- `hero:beat` — 2 subscriber(s)
- `impoundLot:deskAnswered` — 2 subscriber(s)
- `lane:disrupted` — 1 subscriber(s)
- `lanternWard:serviceCommitted` — 1 subscriber(s)
- `law:audit` — 1 subscriber(s)
- `law:custodyTransfer` — 2 subscriber(s)
- `law:fineAssessed` — 2 subscriber(s)
- `law:fineRefused` — 1 subscriber(s)
- `law:impoundPayOffer` — 1 subscriber(s)
- `law:impoundPayRefused` — 1 subscriber(s)
- `law:impoundPosted` — 1 subscriber(s)
- `law:impoundRecovered` — 3 subscriber(s)
- `law:impoundReleased` — 1 subscriber(s)
- `law:impoundWorked` — 1 subscriber(s)
- `law:incidentOpened` — 3 subscriber(s)
- `law:killedAdjudicated` — 1 subscriber(s)
- `law:obligationNoted` — 1 subscriber(s)
- `law:obligationPaid` — 2 subscriber(s)
- `law:playerSurrender` — 1 subscriber(s)
- `law:reportIncidentReceipt` — 2 subscriber(s)
- `law:sponsorOffer` — 1 subscriber(s)
- `law:sponsorPayRefused` — 1 subscriber(s)
- `law:sponsorSettled` — 2 subscriber(s)
- `law:wantedCheckpointBroken` — 1 subscriber(s)
- `law:wantedSweepEscaped` — 1 subscriber(s)
- `law:witnessChoice` — 1 subscriber(s)
- `law:witnessedAssault` — 1 subscriber(s)
- `lawfulInspection:offered` — 1 subscriber(s)
- `lawfulInspection:resolved` — 1 subscriber(s)
- `lawfulInspection:scanning` — 1 subscriber(s)
- `massline:releaseCancelled` — 1 subscriber(s)
- `massline:releaseWindow` — 1 subscriber(s)
- `mission:abandoned` — 1 subscriber(s)
- `moment:holyShit` — 2 subscriber(s)
- `namedAce:fled` — 1 subscriber(s)
- `nav:abortRoute` — 1 subscriber(s)
- `nav:flyToBerth` — 1 subscriber(s)
- `nav:routeBrake` — 1 subscriber(s)
- `npcjobs:approach` — 1 subscriber(s)
- `npcjobs:arrived` — 1 subscriber(s)
- `npcjobs:complete` — 2 subscriber(s)
- `npcjobs:cycle` — 2 subscriber(s)
- `npcjobs:depart` — 1 subscriber(s)
- `npcjobs:hold` — 1 subscriber(s)
- `npcjobs:load` — 2 subscriber(s)
- `npcjobs:unload` — 2 subscriber(s)
- `npcjobs:work` — 1 subscriber(s)
- `optic:rekindled` — 1 subscriber(s)
- `physics:authorityStalled` — 1 subscriber(s)
- `physics:contactsCompleted` — 2 subscriber(s)
- `pilot:levelUp` — 1 subscriber(s)
- `pilot:nodeRequested` — 1 subscriber(s)
- `pilot:nodeTaken` — 1 subscriber(s)
- `pilot:respecRequested` — 1 subscriber(s)
- `pirateDisengage:surrenderOffer` — 1 subscriber(s)
- `pirateDisengage:yieldResolved` — 1 subscriber(s)
- `pirateParley:resolved` — 2 subscriber(s)
- `pirateParley:started` — 1 subscriber(s)
- `postEndingReplay:cycleCompleted` — 2 subscriber(s)
- `projectile:bank` — 1 subscriber(s)
- `projectile:ricochet` — 1 subscriber(s)
- `race:abort` — 1 subscriber(s)
- `race:launchFailed` — 1 subscriber(s)
- `race:reset` — 1 subscriber(s)
- `regionalEcology:applied` — 1 subscriber(s)
- `regionalEcology:changed` — 1 subscriber(s)
- `run:arenaIntroComplete` — 1 subscriber(s)
- `run:awarded` — 4 subscriber(s)
- `run:breathEndRequested` — 1 subscriber(s)
- `run:circuitChoiceApplied` — 1 subscriber(s)
- `run:circuitChoiceRequested` — 1 subscriber(s)
- `run:comboSeen` — 1 subscriber(s)
- `run:draftLockChanged` — 1 subscriber(s)
- `run:draftLockRequested` — 1 subscriber(s)
- `run:draftRerollRequested` — 1 subscriber(s)
- `run:draftResolved` — 2 subscriber(s)
- `run:ended` — 27 subscriber(s)
- `run:levelUp` — 2 subscriber(s)
- `run:modifierChosen` — 1 subscriber(s)
- `run:modifierRecorded` — 1 subscriber(s)
- `run:objectiveKill` — 1 subscriber(s)
- `run:openingLessonReleased` — 3 subscriber(s)
- `run:pilotCardRequested` — 1 subscriber(s)
- `run:pilotOffered` — 1 subscriber(s)
- `run:pilotRerollRequested` — 1 subscriber(s)
- `run:primitiveRanked` — 2 subscriber(s)
- `run:refitChanged` — 1 subscriber(s)
- `run:refitClosed` — 1 subscriber(s)
- `run:refitFitRequested` — 1 subscriber(s)
- `run:refitSellRequested` — 1 subscriber(s)
- `run:refitStripRequested` — 1 subscriber(s)
- `run:resultsReady` — 4 subscriber(s)
- `run:retireRequested` — 1 subscriber(s)
- `run:spendRejected` — 3 subscriber(s)
- `run:spent` — 3 subscriber(s)
- `run:started` — 27 subscriber(s)
- `run:swarmDeepContinued` — 1 subscriber(s)
- `run:threatRequested` — 1 subscriber(s)
- `run:transitioned` — 9 subscriber(s)
- `run:waveIntroComplete` — 1 subscriber(s)
- `run:waveMaterialized` — 1 subscriber(s)
- `run:wavePlanFailed` — 1 subscriber(s)
- `run:wavePlanned` — 8 subscriber(s)
- `run:waveProgress` — 1 subscriber(s)
- `run:waveStarted` — 10 subscriber(s)
- `salvage:ventReactor` — 1 subscriber(s)
- `save:deleted` — 4 subscriber(s)
- `sectorWonder:secured` — 1 subscriber(s)
- `ship:boostStart` — 5 subscriber(s)
- `ship:boostStop` — 3 subscriber(s)
- `signal:investigate` — 1 subscriber(s)
- `signal:track` — 1 subscriber(s)
- `sim:laneFailed` — 2 subscriber(s)
- `story:stuntIncidentRecorded` — 1 subscriber(s)
- `story:stuntIncidentUpdated` — 1 subscriber(s)
- `stunt:trickAmended` — 5 subscriber(s)
- `stunt:trickDetected` — 8 subscriber(s)
- `surrender:escaped` — 1 subscriber(s)
- `surrender:secured` — 1 subscriber(s)
- `surrender:tethered` — 1 subscriber(s)
- `survivalArena:installed` — 3 subscriber(s)
- `survivalArena:released` — 1 subscriber(s)
- `survivorPod:ransomed` — 1 subscriber(s)
- `survivorPod:rescued` — 2 subscriber(s)
- `survivorpod:barrel` — 1 subscriber(s)
- `survivorpod:crashcollar` — 1 subscriber(s)
- `survivorpod:lamp` — 1 subscriber(s)
- `survivorpod:mast` — 1 subscriber(s)
- `survivorpod:nose` — 1 subscriber(s)
- `survivorpod:retroblock` — 1 subscriber(s)
- `survivorpod:viewportglass` — 1 subscriber(s)
- `survivorpod:viewportring` — 1 subscriber(s)
- `swarm:affix` — 2 subscriber(s)
- `swarm:bossDown` — 7 subscriber(s)
- `swarm:bossHp` — 2 subscriber(s)
- `swarm:bossIntro` — 4 subscriber(s)
- `swarm:callinQueued` — 1 subscriber(s)
- `swarm:chain` — 6 subscriber(s)
- `swarm:chainBest` — 1 subscriber(s)
- `swarm:chainBroken` — 4 subscriber(s)
- `swarm:chainShatter` — 1 subscriber(s)
- `swarm:chainTier` — 1 subscriber(s)
- `swarm:cryoWeather` — 1 subscriber(s)
- `swarm:floorPadBought` — 1 subscriber(s)
- `swarm:hiveSacKilled` — 1 subscriber(s)
- `swarm:hunt` — 1 subscriber(s)
- `swarm:killPopup` — 2 subscriber(s)
- `swarm:lineTechniqueNear` — 1 subscriber(s)
- `swarm:masteryStamp` — 1 subscriber(s)
- `swarm:openingBeatEnded` — 1 subscriber(s)
- `swarm:overdrive` — 3 subscriber(s)
- `swarm:pressureSpend` — 1 subscriber(s)
- `swarm:pressureTelegraph` — 1 subscriber(s)
- `swarm:rankUp` — 1 subscriber(s)
- `swarm:roundClear` — 1 subscriber(s)
- `swarm:roundSlam` — 2 subscriber(s)
- `swarm:stallReleased` — 1 subscriber(s)
- `swarm:stormDischarge` — 1 subscriber(s)
- `swarm:supplyCollected` — 1 subscriber(s)
- `swarm:teachRetired` — 1 subscriber(s)
- `swarm:word` — 1 subscriber(s)
- `swarmrepair:crossbar` — 2 subscriber(s)
- `swarmrepair:flange` — 1 subscriber(s)
- `swarmrepair:litband` — 1 subscriber(s)
- `swarmrepair:weldseam` — 1 subscriber(s)
- `tether:detached` — 1 subscriber(s)
- `title:holdResolved` — 1 subscriber(s)
- `touch:uiAction` — 1 subscriber(s)
- `traffic:ceresCausalChain` — 1 subscriber(s)
- `travelLanes:slingRingPass` — 1 subscriber(s)
- `ui:buy` — 1 subscriber(s)
- `ui:buyModule` — 2 subscriber(s)
- `ui:convoyShareBuy` — 1 subscriber(s)
- `ui:endgameConfirm` — 1 subscriber(s)
- `ui:endgameUnfiledJumpConfirm` — 1 subscriber(s)
- `ui:fitModule` — 2 subscriber(s)
- `ui:forwardSlipBuy` — 1 subscriber(s)
- `ui:heliosBay7Scan` — 1 subscriber(s)
- `ui:restockBombRack` — 1 subscriber(s)
- `ui:sellModule` — 1 subscriber(s)
- `ui:undock` — 1 subscriber(s)
- `ui:unfitModule` — 1 subscriber(s)
- `understory:buyCover` — 1 subscriber(s)
- `understory:payDebt` — 1 subscriber(s)

## Events with no statically indexed subscriber

- `adventureArenaSite:arc` — 1 emitter(s)
- `adventureArenaSite:thermalShock` — 1 emitter(s)
- `aftermath:causeExhausted` — 1 emitter(s)
- `aftermath:causeRecorded` — 1 emitter(s)
- `aftermath:custodyFreight` — 1 emitter(s)
- `aftermath:custodySurvivor` — 1 emitter(s)
- `aftermath:remedied` — 1 emitter(s)
- `aftermathWreck:siteUnavailable` — 1 emitter(s)
- `ai:egressExit` — 2 emitter(s)
- `ai:encounterCommand` — 1 emitter(s)
- `ai:mayday` — 1 emitter(s)
- `ai:ventPress` — 1 emitter(s)
- `alienEcology:cystRupture` — 1 emitter(s)
- `alienEcology:vented` — 1 emitter(s)
- `ambush:clauseDecided` — 1 emitter(s)
- `ambush:clauseFired` — 1 emitter(s)
- `archive:amnesty` — 2 emitter(s)
- `archive:annotated` — 1 emitter(s)
- `archive:cited` — 1 emitter(s)
- `archive:copyPublished` — 1 emitter(s)
- `archive:copySuppressed` — 1 emitter(s)
- `archive:courierArrived` — 1 emitter(s)
- `archive:courierHail` — 1 emitter(s)
- `archive:courierSpawn` — 1 emitter(s)
- `archive:deskRefused` — 1 emitter(s)
- `archive:errandExpired` — 3 emitter(s)
- `archive:errandPosted` — 2 emitter(s)
- `archive:errandSettled` — 1 emitter(s)
- `archive:expunged` — 2 emitter(s)
- `archive:fieldCastSpawn` — 1 emitter(s)
- `archive:fileCirculated` — 2 emitter(s)
- `archive:folioBought` — 1 emitter(s)
- `archive:folioRecovered` — 1 emitter(s)
- `archive:indexFiled` — 1 emitter(s)
- `archive:indexRead` — 1 emitter(s)
- `archive:logCopied` — 1 emitter(s)
- `archive:markForgiven` — 1 emitter(s)
- `archive:marked` — 1 emitter(s)
- `archive:penance` — 1 emitter(s)
- `archive:redacted` — 1 emitter(s)
- `archive:redactionLifted` — 1 emitter(s)
- `archive:suppressOffered` — 1 emitter(s)
- `archive:tier` — 1 emitter(s)
- `audio:outputDeviceChanged` — 1 emitter(s)
- `audio:sfx` — 14 emitter(s)
- `automation:assetResumed` — 1 emitter(s)
- `automation:droneDistressed` — 1 emitter(s)
- `automation:droneRecovered` — 1 emitter(s)
- `automation:incomeCredited` — 4 emitter(s)
- `automation:interact` — 1 emitter(s)
- `automation:programInterrupted` — 3 emitter(s)
- `automation:reactionAssigned` — 1 emitter(s)
- `automation:reactionCleared` — 1 emitter(s)
- `band:bearingRequest` — 1 emitter(s)
- `band:cycle` — 1 emitter(s)
- `band:ghostArrived` — 1 emitter(s)
- `band:ghostOverheard` — 1 emitter(s)
- `band:ghostSpoof` — 1 emitter(s)
- `band:ghostSpoofRefused` — 1 emitter(s)
- `band:ghostSpoofSelect` — 1 emitter(s)
- `band:tune` — 1 emitter(s)
- `bark:triggered` — 2 emitter(s)
- `beam:repaired` — 2 emitter(s)
- `beam:transferred` — 1 emitter(s)
- `bombs:denied` — 8 emitter(s)
- `bombs:redirected` — 1 emitter(s)
- `bombs:stockChanged` — 3 emitter(s)
- `borrowedSun:charter` — 1 emitter(s)
- `borrowedSun:collectorsOut` — 1 emitter(s)
- `borrowedSun:contract` — 1 emitter(s)
- `borrowedSun:contractAccepted` — 1 emitter(s)
- `borrowedSun:contractClosed` — 2 emitter(s)
- `borrowedSun:debtEscalated` — 2 emitter(s)
- `borrowedSun:debtPosted` — 1 emitter(s)
- `borrowedSun:debtSettle` — 1 emitter(s)
- `borrowedSun:debtSettled` — 3 emitter(s)
- `borrowedSun:deed` — 1 emitter(s)
- `borrowedSun:freightPosted` — 1 emitter(s)
- `borrowedSun:leaseBeat` — 1 emitter(s)
- `borrowedSun:leaseBuy` — 1 emitter(s)
- `borrowedSun:leaseClosed` — 1 emitter(s)
- `borrowedSun:leaseSold` — 1 emitter(s)
- `borrowedSun:levy` — 1 emitter(s)
- `borrowedSun:lost` — 1 emitter(s)
- `borrowedSun:notice` — 1 emitter(s)
- `borrowedSun:record` — 1 emitter(s)
- `borrowedSun:regard` — 1 emitter(s)
- `borrowedSun:route` — 1 emitter(s)
- `borrowedSun:sailDeployed` — 1 emitter(s)
- `borrowedSun:sailLost` — 1 emitter(s)
- `borrowedSun:shadowFilled` — 1 emitter(s)
- `borrowedSun:shadowLapsed` — 2 emitter(s)
- `borrowedSun:shadowPosted` — 1 emitter(s)
- `borrowedSun:shadowProgress` — 1 emitter(s)
- `borrowedSun:wash` — 1 emitter(s)
- `borrowedVoice:disposition` — 1 emitter(s)
- `borrowedVoice:dispositionAccepted` — 1 emitter(s)
- `borrowedVoice:fragmentRecovered` — 1 emitter(s)
- `boss:plateDetached` — 1 emitter(s)
- `bouncer:banned` — 1 emitter(s)
- `bouncer:ejected` — 1 emitter(s)
- `bouncer:muscleHired` — 1 emitter(s)
- `bouncer:muscleShove` — 1 emitter(s)
- `bouncer:muscleStandDown` — 1 emitter(s)
- `bouncer:offense` — 1 emitter(s)
- `bouncer:vipDischarge` — 1 emitter(s)
- `bouncer:vipEarned` — 1 emitter(s)
- `bouncer:wanted` — 1 emitter(s)
- `bouncer:wantedCleared` — 1 emitter(s)
- `bouncer:warned` — 1 emitter(s)
- `bounty:cooled` — 1 emitter(s)
- `bracket:bank` — 1 emitter(s)
- `bracket:matchFinished` — 1 emitter(s)
- `bracket:matchStarted` — 1 emitter(s)
- `bracket:save` — 1 emitter(s)
- `bracket:shotResolved` — 1 emitter(s)
- `bracket:voice` — 1 emitter(s)
- `calendar:festival` — 1 emitter(s)
- `calendar:marketDay` — 1 emitter(s)
- `calendar:rushHour` — 1 emitter(s)
- `calendar:stormSeason` — 1 emitter(s)
- `callout:firstBeat` — 1 emitter(s)
- `camera:zoom` — 3 emitter(s)
- `capitalBoss:actRetried` — 1 emitter(s)
- `capitalBoss:detach` — 1 emitter(s)
- `capitalBoss:keelbreakerStun` — 1 emitter(s)
- `capitalBoss:mawDeath` — 1 emitter(s)
- `capitalBoss:mawFood` — 1 emitter(s)
- `capitalBoss:mawHullBite` — 1 emitter(s)
- `capitalBoss:mawSlugs` — 1 emitter(s)
- `capitalBoss:plateTorn` — 1 emitter(s)
- `capitalBoss:telegraphEnd` — 4 emitter(s)
- `captain:remembered` — 1 emitter(s)
- `cargo:breakwaterFreightAccepted` — 1 emitter(s)
- `cargo:cinderglassReceived` — 1 emitter(s)
- `cargo:hotDockSpill` — 1 emitter(s)
- `cargo:jettisonSealed` — 1 emitter(s)
- `cargo:jettisonStack` — 2 emitter(s)
- `cargo:mergeStacks` — 1 emitter(s)
- `cargo:moveStack` — 1 emitter(s)
- `cargo:parkedTransfer` — 1 emitter(s)
- `cargo:persistentAdded` — 1 emitter(s)
- `cargo:radiationCooked` — 1 emitter(s)
- `cargo:sortBag` — 1 emitter(s)
- `cargo:splitStack` — 1 emitter(s)
- `cargo:tallyThreeDelivered` — 1 emitter(s)
- `cargo:vesselFreightReleased` — 1 emitter(s)
- `cargo:volatileCorrosive` — 1 emitter(s)
- `cargo:volatileCryo` — 1 emitter(s)
- `cargo:volatileExposed` — 1 emitter(s)
- `cargo:volatileRupture` — 1 emitter(s)
- `cargo:volatileVent` — 1 emitter(s)
- `ceresNinthMouth:rescueCommitted` — 1 emitter(s)
- `ceresWorkfleet:interrupted` — 1 emitter(s)
- `chain:primeEnded` — 1 emitter(s)
- `chain:primed` — 1 emitter(s)
- `chain:tetherShare` — 2 emitter(s)
- `charge:armed` — 1 emitter(s)
- `choir:bellHeadRing` — 1 emitter(s)
- `choir:bellPulse` — 1 emitter(s)
- `choir:blessing` — 1 emitter(s)
- `choir:blessingEnded` — 1 emitter(s)
- `choir:circuitComplete` — 1 emitter(s)
- `choir:crystalShattered` — 1 emitter(s)
- `choir:devotionalYield` — 1 emitter(s)
- `choir:escortComplete` — 1 emitter(s)
- `choir:escortRequest` — 1 emitter(s)
- `choir:heresyLapsed` — 2 emitter(s)
- `choir:heresyMarked` — 1 emitter(s)
- `choir:heresyResolved` — 1 emitter(s)
- `choir:offering` — 1 emitter(s)
- `choir:pilgrimArrived` — 1 emitter(s)
- `choir:pilgrimLeg` — 1 emitter(s)
- `choir:pilgrimLost` — 1 emitter(s)
- `choir:pilgrimSpawn` — 1 emitter(s)
- `choir:pilgrimVisit` — 1 emitter(s)
- `choir:relicAlarm` — 1 emitter(s)
- `choir:relicCracked` — 1 emitter(s)
- `choir:relicPing` — 1 emitter(s)
- `choir:sacrilege` — 1 emitter(s)
- `choir:sanctuary` — 2 emitter(s)
- `choir:siteRaised` — 2 emitter(s)
- `choir:titheAssessed` — 1 emitter(s)
- `choir:tithePaid` — 1 emitter(s)
- `choir:tribute` — 1 emitter(s)
- `cinderglassJob:action` — 1 emitter(s)
- `cinderglassJob:close` — 1 emitter(s)
- `cinderglassJob:fact` — 2 emitter(s)
- `cinderglassJob:offer` — 1 emitter(s)
- `cinderglassJob:servicePrompt` — 2 emitter(s)
- `claim:defenseDelegateRefused` — 1 emitter(s)
- `claim:defenseEncounterRequested` — 1 emitter(s)
- `claim:depotPatrolRotation` — 1 emitter(s)
- `claim:depotPatrolSpent` — 1 emitter(s)
- `claim:depotSupport` — 2 emitter(s)
- `claim:freightDelivered` — 1 emitter(s)
- `claim:infrastructureConstructed` — 2 emitter(s)
- `claim:moduleBuilt` — 1 emitter(s)
- `claim:raidRepelled` — 1 emitter(s)
- `claim:receipt` — 1 emitter(s)
- `claim:specialized` — 1 emitter(s)
- `claim:trophyHeadGranted` — 1 emitter(s)
- `claims:migrated` — 1 emitter(s)
- `cloak:ambush` — 1 emitter(s)
- `cloak:vanished` — 1 emitter(s)
- `coldburnRey:playerDelivered` — 1 emitter(s)
- `coldburnRey:raceSettled` — 1 emitter(s)
- `collector:absorbed` — 1 emitter(s)
- `collector:freed` — 1 emitter(s)
- `collector:lost` — 1 emitter(s)
- `collector:released` — 1 emitter(s)
- `collector:snagged` — 1 emitter(s)
- `combat:actionCancelled` — 1 emitter(s)
- `combat:actionCompleted` — 1 emitter(s)
- `combat:actionPhase` — 1 emitter(s)
- `combat:emp` — 1 emitter(s)
- `combat:hullImpact` — 1 emitter(s)
- `combat:hullRepair` — 1 emitter(s)
- `combat:outcomeConsequence` — 1 emitter(s)
- `combat:ploughKill` — 1 emitter(s)
- `combat:shipjackPulse` — 1 emitter(s)
- `combat:shipjackShutdown` — 1 emitter(s)
- `combat:thrownWreck` — 1 emitter(s)
- `combat:tumbleRake` — 1 emitter(s)
- `comms:message` — 8 emitter(s)
- `concord:clampAttached` — 1 emitter(s)
- `concord:clampReleased` — 1 emitter(s)
- `concord:formationLocked` — 1 emitter(s)
- `concord:formationReformed` — 1 emitter(s)
- `conflict:frontAction` — 1 emitter(s)
- `conflict:warDeclared` — 1 emitter(s)
- `contactHail:availability` — 2 emitter(s)
- `contactHail:clear` — 6 emitter(s)
- `contactHail:handoff` — 1 emitter(s)
- `contactHail:offer` — 3 emitter(s)
- `convoyRaid:command` — 1 emitter(s)
- `countermeasure:denied` — 1 emitter(s)
- `counterweightCircuit:action` — 1 emitter(s)
- `counterweightCircuit:attemptStarted` — 1 emitter(s)
- `counterweightCircuit:discovered` — 1 emitter(s)
- `counterweightCircuit:offer` — 1 emitter(s)
- `craft:cancelled` — 1 emitter(s)
- `crew:demandSettled` — 1 emitter(s)
- `crew:hireDenied` — 2 emitter(s)
- `crew:hired` — 1 emitter(s)
- `crew:injured` — 1 emitter(s)
- `crew:lost` — 1 emitter(s)
- `crew:loyalty` — 1 emitter(s)
- `crew:promoted` — 1 emitter(s)
- `crew:quit` — 1 emitter(s)
- `crew:salvage` — 1 emitter(s)
- `crew:strike` — 1 emitter(s)
- `crew:strikeSettled` — 1 emitter(s)
- `crew:wagesPaid` — 1 emitter(s)
- `cruise:wrestleEscaped` — 1 emitter(s)
- `cruise:wrestleStarted` — 1 emitter(s)
- `derby:finished` — 1 emitter(s)
- `derby:slam` — 2 emitter(s)
- `difficulty:stanceChanged` — 1 emitter(s)
- `discovery:chartFiled` — 1 emitter(s)
- `docket:delivered` — 1 emitter(s)
- `docket:met` — 2 emitter(s)
- `docket:voice` — 1 emitter(s)
- `drift:claimContested` — 1 emitter(s)
- `drift:claimLifted` — 1 emitter(s)
- `drift:claimStaked` — 1 emitter(s)
- `drill:chargeArm` — 3 emitter(s)
- `ecology:claimCrew` — 1 emitter(s)
- `ecology:coherence` — 1 emitter(s)
- `ecology:collar` — 1 emitter(s)
- `ecology:fossilRecorded` — 1 emitter(s)
- `ecology:fossilSettled` — 1 emitter(s)
- `ecology:setpiece` — 3 emitter(s)
- `economy:auditorTally` — 1 emitter(s)
- `economy:automationIntake` — 1 emitter(s)
- `economy:coldChainArmed` — 1 emitter(s)
- `economy:coldChainSpoiled` — 1 emitter(s)
- `economy:convoyShareBought` — 1 emitter(s)
- `economy:convoyShareSettled` — 2 emitter(s)
- `economy:debtEscalated` — 1 emitter(s)
- `economy:demandShift` — 1 emitter(s)
- `economy:eventEnded` — 2 emitter(s)
- `economy:eventStarted` — 2 emitter(s)
- `economy:forwardSlipBought` — 1 emitter(s)
- `economy:forwardSlipSettled` — 2 emitter(s)
- `economy:marketContractExpired` — 2 emitter(s)
- `economy:podIntakeAccepted` — 2 emitter(s)
- `economy:shortageRepairRestored` — 1 emitter(s)
- `emergent:contact` — 1 emitter(s)
- `encounter:claimDefenseRoster` — 1 emitter(s)
- `encounter:convoyEscorted` — 1 emitter(s)
- `encounter:fingerprint` — 1 emitter(s)
- `encounter:hostileCommitted` — 4 emitter(s)
- `encounter:lootSweepCollected` — 1 emitter(s)
- `encounter:lootSweepDispatched` — 1 emitter(s)
- `encounter:lootSweepEnded` — 1 emitter(s)
- `encounter:namedCaptainDefeated` — 2 emitter(s)
- `encounter:patrolIntervened` — 1 emitter(s)
- `encounter:predationCleared` — 1 emitter(s)
- `encounter:scarcityRumor` — 1 emitter(s)
- `encounter:stale` — 1 emitter(s)
- `encounter:voice` — 1 emitter(s)
- `endgame:finaleCompleted` — 1 emitter(s)
- `endgame:finaleReady` — 1 emitter(s)
- `endgame:ineligible` — 4 emitter(s)
- `endgame:promptChoiceC` — 1 emitter(s)
- `endgame:promptChoiceD` — 1 emitter(s)
- `endgame:promptSandbox` — 1 emitter(s)
- `entity:retired` — 21 emitter(s)
- `episode:spawned` — 1 emitter(s)
- `erisChoir:drinkReceipt` — 1 emitter(s)
- `escalation:arrived` — 1 emitter(s)
- `escalation:seeded` — 1 emitter(s)
- `faction:repSpillover` — 1 emitter(s)
- `factionPresence:administrativeRouting` — 1 emitter(s)
- `factionPresence:berthGreeting` — 1 emitter(s)
- `factionPresence:berthReturned` — 1 emitter(s)
- `factionPresence:berthRobbed` — 1 emitter(s)
- `factionPresence:conduct` — 2 emitter(s)
- `factionPresence:fulfillmentProvoked` — 1 emitter(s)
- `factionPresence:service` — 1 emitter(s)
- `factionPresence:serviceAction` — 1 emitter(s)
- `factionPresence:spawned` — 3 emitter(s)
- `field:opportunity` — 1 emitter(s)
- `field:slotRestocked` — 1 emitter(s)
- `fields:deployDenied` — 1 emitter(s)
- `fields:hitchCut` — 1 emitter(s)
- `fields:hitchLatched` — 1 emitter(s)
- `fields:plowDropped` — 2 emitter(s)
- `fields:pullMarked` — 1 emitter(s)
- `fields:thermalCreated` — 1 emitter(s)
- `fields:thermalHit` — 1 emitter(s)
- `firsthour:sentence` — 1 emitter(s)
- `firsthour:sentenceOffer` — 1 emitter(s)
- `flight:modeChanged` — 1 emitter(s)
- `flight:sweptHull` — 1 emitter(s)
- `flybyFocus:start` — 1 emitter(s)
- `formation:discovered` — 1 emitter(s)
- `freight:custodyRebound` — 1 emitter(s)
- `freight:custodyReceipt` — 2 emitter(s)
- `freight:gratitudeGift` — 1 emitter(s)
- `freight:lootSweepStarted` — 1 emitter(s)
- `freight:raiderEscaped` — 1 emitter(s)
- `freight:sweeperEscaped` — 1 emitter(s)
- `frontier:debtLapsed` — 1 emitter(s)
- `frontier:debtPosted` — 1 emitter(s)
- `frontier:debtSettled` — 1 emitter(s)
- `frontier:deed` — 1 emitter(s)
- `frontier:defenseCalled` — 1 emitter(s)
- `frontier:defenseCleared` — 1 emitter(s)
- `frontier:defenseFailed` — 1 emitter(s)
- `frontier:disputeJumped` — 1 emitter(s)
- `frontier:disputeLapsed` — 1 emitter(s)
- `frontier:disputePosted` — 1 emitter(s)
- `frontier:disputeSettled` — 1 emitter(s)
- `frontier:homesteadLost` — 1 emitter(s)
- `frontier:jobTier` — 1 emitter(s)
- `frontier:justiceFiled` — 1 emitter(s)
- `frontier:leadPosted` — 1 emitter(s)
- `frontier:leadSoured` — 1 emitter(s)
- `frontier:leadVerified` — 1 emitter(s)
- `frontier:missionAttemptStarted` — 1 emitter(s)
- `frontier:moduleRestocked` — 1 emitter(s)
- `frontier:raidSpawned` — 1 emitter(s)
- `frontier:raiderRepelled` — 2 emitter(s)
- `frontier:steadStruck` — 1 emitter(s)
- `frontier:supplyDelivered` — 2 emitter(s)
- `frontier:supplyRunAsked` — 2 emitter(s)
- `frontier:trafficTick` — 1 emitter(s)
- `frontier:vendettaLapsed` — 1 emitter(s)
- `frontier:vendettaPaid` — 1 emitter(s)
- `frontier:vendettaPosted` — 1 emitter(s)
- `frontier:welded` — 1 emitter(s)
- `frontierRumor:acquired` — 1 emitter(s)
- `frontierRumor:blackMarketAccess` — 1 emitter(s)
- `frontierRumor:contacted` — 1 emitter(s)
- `frontierRumor:resolved` — 1 emitter(s)
- `fuel:changed` — 9 emitter(s)
- `fulfillment:boardingDocked` — 1 emitter(s)
- `fulfillment:boardingFlung` — 1 emitter(s)
- `fulfillment:cargoFiled` — 1 emitter(s)
- `fulfillment:derailed` — 1 emitter(s)
- `fulfillment:hitchhike` — 1 emitter(s)
- `fulfillment:orderOneClosed` — 1 emitter(s)
- `fulfillment:rerailed` — 1 emitter(s)
- `fulfillment:trainSpawned` — 1 emitter(s)
- `game:embarkSpeculation` — 3 emitter(s)
- `gamepad:connected` — 1 emitter(s)
- `gateThree:bondLapsed` — 1 emitter(s)
- `gateThree:bonded` — 1 emitter(s)
- `gateThree:contested` — 2 emitter(s)
- `gateThree:evaded` — 1 emitter(s)
- `gateThree:inspection` — 1 emitter(s)
- `gateThree:laneWeighed` — 1 emitter(s)
- `gateThree:logged` — 3 emitter(s)
- `gateThree:maintenance` — 1 emitter(s)
- `gateThree:weighed` — 2 emitter(s)
- `gratitude:parcel` — 1 emitter(s)
- `gravedigger:claimClosed` — 4 emitter(s)
- `gravedigger:claimLapsed` — 1 emitter(s)
- `gravedigger:claimPosted` — 1 emitter(s)
- `gravedigger:claimRobbed` — 1 emitter(s)
- `gravedigger:claimYielded` — 1 emitter(s)
- `gravedigger:forgiven` — 1 emitter(s)
- `gravedigger:graveDesecrated` — 1 emitter(s)
- `gravedigger:graveNamed` — 1 emitter(s)
- `gravedigger:grudged` — 1 emitter(s)
- `gravedigger:kinSlain` — 1 emitter(s)
- `gravedigger:offering` — 1 emitter(s)
- `gravedigger:pitRefused` — 1 emitter(s)
- `gravedigger:portionPaid` — 1 emitter(s)
- `gravedigger:standing` — 1 emitter(s)
- `gravedigger:verdictFiled` — 1 emitter(s)
- `gravedigger:vigilBegun` — 1 emitter(s)
- `gravedigger:vigilDeparting` — 1 emitter(s)
- `gravedigger:vigilInbound` — 1 emitter(s)
- `gravedigger:vigilPosted` — 1 emitter(s)
- `harasser:disengaged` — 1 emitter(s)
- `heat:searchLost` — 1 emitter(s)
- `heist:capsuleResumed` — 1 emitter(s)
- `heist:counterweightSceneReceipt` — 4 emitter(s)
- `heist:launchCue` — 2 emitter(s)
- `heist:launchScheduleReceipt` — 4 emitter(s)
- `heist:launchScheduleReleased` — 1 emitter(s)
- `heist:observed` — 1 emitter(s)
- `heist:receiverAborted` — 1 emitter(s)
- `heist:receiverPrepared` — 1 emitter(s)
- `heist:routineReceipt` — 1 emitter(s)
- `helix:appealHeard` — 2 emitter(s)
- `helix:auditBegun` — 1 emitter(s)
- `helix:auditEvaded` — 1 emitter(s)
- `helix:auditRuled` — 1 emitter(s)
- `helix:deed` — 1 emitter(s)
- `helix:deskFiled` — 1 emitter(s)
- `helix:deskLost` — 1 emitter(s)
- `helix:fineOverdue` — 1 emitter(s)
- `helix:finePaid` — 1 emitter(s)
- `helix:finePosted` — 1 emitter(s)
- `helix:flagsDropped` — 1 emitter(s)
- `helix:garnished` — 1 emitter(s)
- `helix:lienFiled` — 1 emitter(s)
- `helix:lienScraped` — 2 emitter(s)
- `helix:lienStuck` — 1 emitter(s)
- `helix:manifestFiled` — 1 emitter(s)
- `helix:noticeJumped` — 1 emitter(s)
- `helix:noticeLapsed` — 9 emitter(s)
- `helix:noticePosted` — 1 emitter(s)
- `helix:noticeVerified` — 1 emitter(s)
- `helix:precedent` — 1 emitter(s)
- `helix:tier` — 1 emitter(s)
- `helix:verdictFiled` — 1 emitter(s)
- `helix:warrantEscalated` — 1 emitter(s)
- `helix:warrantPosted` — 1 emitter(s)
- `helix:warrantSettled` — 1 emitter(s)
- `helix:writLevy` — 1 emitter(s)
- `helix:writSpawned` — 1 emitter(s)
- `history:deadNoted` — 1 emitter(s)
- `hud:phase` — 4 emitter(s)
- `hud:recallObjective` — 1 emitter(s)
- `hud:tagFlicker` — 1 emitter(s)
- `hull:plateDropped` — 1 emitter(s)
- `hullBurst:activated` — 1 emitter(s)
- `hullBurst:ended` — 1 emitter(s)
- `hullBurst:released` — 1 emitter(s)
- `ilexArk:accepted` — 1 emitter(s)
- `ilexArk:finished` — 1 emitter(s)
- `ilexArk:harvested` — 1 emitter(s)
- `ilexArk:vaultDelivered` — 1 emitter(s)
- `ilexArk:vaultReleased` — 1 emitter(s)
- `impoundGrudge:escalated` — 1 emitter(s)
- `impoundGrudge:offer` — 1 emitter(s)
- `impoundGrudge:offerRefused` — 1 emitter(s)
- `impoundGrudge:resolved` — 1 emitter(s)
- `impoundGrudge:sabotage` — 1 emitter(s)
- `impoundGrudge:settled` — 1 emitter(s)
- `impoundGrudge:surfaced` — 1 emitter(s)
- `impoundGrudge:surfacingEnded` — 1 emitter(s)
- `impoundGrudge:tracked` — 1 emitter(s)
- `industrialDisasters:commandRejected` — 1 emitter(s)
- `industrialDisasters:consequence` — 1 emitter(s)
- `industrialDisasters:discover` — 1 emitter(s)
- `industrialDisasters:event` — 1 emitter(s)
- `industrialDisasters:inspect` — 2 emitter(s)
- `industrialDisasters:poses` — 1 emitter(s)
- `industrialDisasters:signal` — 1 emitter(s)
- `industrialDisasters:status` — 1 emitter(s)
- `intervention:available` — 1 emitter(s)
- `intervention:closed` — 1 emitter(s)
- `intervention:jumperRipped` — 1 emitter(s)
- `intervention:logged` — 1 emitter(s)
- `jump:interdictionWarning` — 1 emitter(s)
- `kilnback:caskReleased` — 1 emitter(s)
- `kilnback:caskSalvaged` — 1 emitter(s)
- `kilnback:coolantReleased` — 1 emitter(s)
- `kilnback:phase` — 1 emitter(s)
- `lagrange:slingshot` — 1 emitter(s)
- `lamplighter:amends` — 1 emitter(s)
- `lamplighter:askLapsed` — 2 emitter(s)
- `lamplighter:askPosted` — 1 emitter(s)
- `lamplighter:askSoured` — 1 emitter(s)
- `lamplighter:askVerified` — 1 emitter(s)
- `lamplighter:favor` — 1 emitter(s)
- `lamplighter:forgiven` — 1 emitter(s)
- `lamplighter:grudge` — 1 emitter(s)
- `lamplighter:guttered` — 1 emitter(s)
- `lamplighter:keeperTier` — 1 emitter(s)
- `lamplighter:lampSiphoned` — 1 emitter(s)
- `lamplighter:lampTended` — 1 emitter(s)
- `lamplighter:logged` — 1 emitter(s)
- `lamplighter:oilPodDropped` — 1 emitter(s)
- `lamplighter:oilSold` — 1 emitter(s)
- `lamplighter:oiled` — 1 emitter(s)
- `lamplighter:planted` — 1 emitter(s)
- `lamplighter:rimPaid` — 1 emitter(s)
- `lamplighter:snufferDowned` — 1 emitter(s)
- `lamplighter:snufferInbound` — 1 emitter(s)
- `lamplighter:spurned` — 1 emitter(s)
- `lamplighter:wayfarerArrived` — 1 emitter(s)
- `lamplighter:wayfarerInbound` — 1 emitter(s)
- `lamplighter:wayfarerLost` — 1 emitter(s)
- `lamplighter:wayfarerTurned` — 1 emitter(s)
- `lane:facadeMiss` — 1 emitter(s)
- `lastShift:archive` — 2 emitter(s)
- `lastShift:archived` — 1 emitter(s)
- `lastShift:cancelRecovery` — 1 emitter(s)
- `lastShift:cueSurfaced` — 1 emitter(s)
- `lastShift:readRecovery` — 2 emitter(s)
- `lastShift:recorderReturned` — 1 emitter(s)
- `lastShift:recover` — 1 emitter(s)
- `lastShift:returnRecorder` — 1 emitter(s)
- `law:warrantIssued` — 1 emitter(s)
- `line:recordStamped` — 1 emitter(s)
- `lineHead:barbHooked` — 1 emitter(s)
- `lineHead:bellRing` — 1 emitter(s)
- `lineHead:breakerSplit` — 2 emitter(s)
- `lineHead:lawfulMarked` — 1 emitter(s)
- `lineHead:magnetAccrete` — 1 emitter(s)
- `lineHead:sealed` — 1 emitter(s)
- `lineHead:sporeTagged` — 1 emitter(s)
- `lineHead:stapled` — 1 emitter(s)
- `lineHead:sympathyTransfer` — 1 emitter(s)
- `lineHead:tieExpired` — 1 emitter(s)
- `lineHead:welded` — 1 emitter(s)
- `lossInvestigation:closed` — 1 emitter(s)
- `lossLedger:priceMove` — 1 emitter(s)
- `machine:appealAccepted` — 1 emitter(s)
- `machine:jurisdictionResolved` — 1 emitter(s)
- `machine:repairCompleted` — 2 emitter(s)
- `machine:tokenDelivered` — 2 emitter(s)
- `machine:workpiecePlaced` — 1 emitter(s)
- `mail:delivered` — 1 emitter(s)
- `manifest:completed` — 1 emitter(s)
- `massSeed:cleared` — 1 emitter(s)
- `massSeed:deployDenied` — 1 emitter(s)
- `massSeed:destroyed` — 1 emitter(s)
- `massline:bridleEndpointSelected` — 1 emitter(s)
- `massline:bridleLinked` — 1 emitter(s)
- `massline:bridleSetupEnded` — 1 emitter(s)
- `massline:cadenceChanged` — 1 emitter(s)
- `massline:npcCounterplay` — 1 emitter(s)
- `massline:npcLineCut` — 1 emitter(s)
- `mercyService:completed` — 1 emitter(s)
- `mercyService:failedForward` — 1 emitter(s)
- `mercyService:order` — 1 emitter(s)
- `mercyService:started` — 1 emitter(s)
- `mercyService:tool` — 1 emitter(s)
- `mercyService:toolResult` — 1 emitter(s)
- `meridian:accountCharged` — 1 emitter(s)
- `meridian:accountPaid` — 1 emitter(s)
- `meridian:accountWarned` — 1 emitter(s)
- `meridian:assessmentCharged` — 1 emitter(s)
- `meridian:blacklistLifted` — 1 emitter(s)
- `meridian:blacklisted` — 2 emitter(s)
- `meridian:claimPosted` — 1 emitter(s)
- `meridian:claimSettled` — 1 emitter(s)
- `meridian:claimStolen` — 1 emitter(s)
- `meridian:containerRecoupled` — 1 emitter(s)
- `meridian:containerSold` — 1 emitter(s)
- `meridian:contractDefaulted` — 1 emitter(s)
- `meridian:contractDelivered` — 1 emitter(s)
- `meridian:contractExpired` — 1 emitter(s)
- `meridian:contractPosted` — 1 emitter(s)
- `meridian:contractTaken` — 1 emitter(s)
- `meridian:convoyArrived` — 1 emitter(s)
- `meridian:convoyDeparted` — 1 emitter(s)
- `meridian:convoyLost` — 1 emitter(s)
- `meridian:convoyRaided` — 1 emitter(s)
- `meridian:couplerSnapped` — 1 emitter(s)
- `meridian:deed` — 1 emitter(s)
- `meridian:escortAsked` — 1 emitter(s)
- `meridian:escortSigned` — 1 emitter(s)
- `meridian:levyCollected` — 1 emitter(s)
- `meridian:raiderPlucked` — 1 emitter(s)
- `meridian:raiderRepelled` — 1 emitter(s)
- `meridian:refused` — 1 emitter(s)
- `meridian:repoFielded` — 1 emitter(s)
- `meridian:tickerFloor` — 1 emitter(s)
- `meridian:tier` — 1 emitter(s)
- `meridian:verdictFiled` — 1 emitter(s)
- `meridian:warrantLapsed` — 1 emitter(s)
- `meridian:warrantPaid` — 1 emitter(s)
- `meridian:warrantPosted` — 1 emitter(s)
- `meridian:writPosted` — 1 emitter(s)
- `meridian:writSettled` — 1 emitter(s)
- `mines:triggered` — 1 emitter(s)
- `mining:beamLocked` — 1 emitter(s)
- `mining:podSplit` — 1 emitter(s)
- `mining:volatileCracked` — 1 emitter(s)
- `mining:volatileRuptured` — 1 emitter(s)
- `missile:guidanceLost` — 1 emitter(s)
- `mission:conditionPending` — 1 emitter(s)
- `mission:conditionProgress` — 2 emitter(s)
- `mission:gateCleared` — 2 emitter(s)
- `mission:setPieceTravelLine` — 1 emitter(s)
- `mission:spawnDeferred` — 1 emitter(s)
- `mission:targetsProjected` — 1 emitter(s)
- `module:granted` — 3 emitter(s)
- `moisture:loss` — 1 emitter(s)
- `moment:amended` — 1 emitter(s)
- `morrow:launch` — 1 emitter(s)
- `morrow:met` — 1 emitter(s)
- `morrow:voice` — 1 emitter(s)
- `mothlight:lampReleased` — 1 emitter(s)
- `mothlight:phase` — 1 emitter(s)
- `namedAce:appeared` — 1 emitter(s)
- `nemesis:encounterRejected` — 1 emitter(s)
- `nemesis:encounterStarted` — 1 emitter(s)
- `nemesis:escaped` — 1 emitter(s)
- `nemesis:spare` — 1 emitter(s)
- `nest:waspsLaunched` — 1 emitter(s)
- `news:headline` — 9 emitter(s)
- `news:publish` — 49 emitter(s)
- `news:render` — 1 emitter(s)
- `npcjobs:closeCall` — 1 emitter(s)
- `npcjobs:crewResponse` — 1 emitter(s)
- `npcjobs:errand` — 1 emitter(s)
- `npcjobs:loadEmpty` — 2 emitter(s)
- `npcjobs:lotReplaced` — 1 emitter(s)
- `npcjobs:oncallTenderRetired` — 1 emitter(s)
- `npcjobs:resumed` — 1 emitter(s)
- `npcjobs:surveyMarked` — 1 emitter(s)
- `npcjobs:yardDispatchDone` — 1 emitter(s)
- `occupation:delivered` — 1 emitter(s)
- `occupation:licensed` — 1 emitter(s)
- `occupation:lost` — 2 emitter(s)
- `occupation:recommissioned` — 1 emitter(s)
- `occupation:settled` — 1 emitter(s)
- `occupation:switched` — 1 emitter(s)
- `onboarding:rangePrompt` — 3 emitter(s)
- `onboarding:rosterPrewarm` — 1 emitter(s)
- `onboarding:swingClinic` — 1 emitter(s)
- `optic:beamContact` — 1 emitter(s)
- `orrinWitness:evidenceRecovered` — 1 emitter(s)
- `orrinWitness:submitted` — 1 emitter(s)
- `pallas:shift` — 1 emitter(s)
- `pallasHiddenCache:cargoChanged` — 1 emitter(s)
- `pallasHiddenCache:clueRecovered` — 1 emitter(s)
- `pallasHiddenCache:pickupReady` — 1 emitter(s)
- `palletJack:drop` — 1 emitter(s)
- `palletJack:lost` — 1 emitter(s)
- `palletJack:phase` — 1 emitter(s)
- `palletJack:released` — 1 emitter(s)
- `palletJack:trail` — 1 emitter(s)
- `patrolBait:cleared` — 1 emitter(s)
- `patrolBait:opened` — 1 emitter(s)
- `patrolBait:voice` — 1 emitter(s)
- `pilot:comboDetonated` — 1 emitter(s)
- `pirateDisengage:verdict` — 1 emitter(s)
- `pitborn:ballastAccreted` — 1 emitter(s)
- `pitborn:ballastHorn` — 1 emitter(s)
- `pitborn:ballastNamed` — 1 emitter(s)
- `pitborn:ballastStart` — 1 emitter(s)
- `pitborn:blacklistLifted` — 1 emitter(s)
- `pitborn:blacklisted` — 1 emitter(s)
- `pitborn:claimExtracted` — 1 emitter(s)
- `pitborn:claimFiled` — 1 emitter(s)
- `pitborn:claimForeclosed` — 1 emitter(s)
- `pitborn:claimJumped` — 1 emitter(s)
- `pitborn:claimLapsed` — 1 emitter(s)
- `pitborn:claimSold` — 1 emitter(s)
- `pitborn:collectorDown` — 1 emitter(s)
- `pitborn:collectorsOut` — 1 emitter(s)
- `pitborn:crowdStyle` — 1 emitter(s)
- `pitborn:crowdTier` — 1 emitter(s)
- `pitborn:cullSettled` — 1 emitter(s)
- `pitborn:debtDueSoon` — 1 emitter(s)
- `pitborn:debtEscalated` — 1 emitter(s)
- `pitborn:debtPaid` — 1 emitter(s)
- `pitborn:debtPosted` — 1 emitter(s)
- `pitborn:debtSettled` — 1 emitter(s)
- `pitborn:debtWrittenOff` — 1 emitter(s)
- `pitborn:deed` — 1 emitter(s)
- `pitborn:dividend` — 1 emitter(s)
- `pitborn:fined` — 1 emitter(s)
- `pitborn:levyCollected` — 1 emitter(s)
- `pitborn:marketBought` — 1 emitter(s)
- `pitborn:marketDelisted` — 5 emitter(s)
- `pitborn:marketListed` — 2 emitter(s)
- `pitborn:quotaPosted` — 1 emitter(s)
- `pitborn:quotaProgress` — 1 emitter(s)
- `pitborn:quotaSettled` — 1 emitter(s)
- `pitborn:refused` — 1 emitter(s)
- `pitborn:scoreboard` — 1 emitter(s)
- `pitborn:shareBought` — 1 emitter(s)
- `pitborn:shareSold` — 1 emitter(s)
- `pitborn:suspicionFiled` — 1 emitter(s)
- `pitborn:suspicionWarned` — 1 emitter(s)
- `pitborn:tier` — 1 emitter(s)
- `pitborn:yardmasterDown` — 1 emitter(s)
- `pitborn:yardmasterStripped` — 1 emitter(s)
- `planet:npcHarvest` — 1 emitter(s)
- `planet:registered` — 1 emitter(s)
- `planet:unregistered` — 1 emitter(s)
- `plants:stalledStringFlash` — 1 emitter(s)
- `plants:wrongWayStandDown` — 1 emitter(s)
- `presentation:audioCue` — 3 emitter(s)
- `presentation:cameraCue` — 1 emitter(s)
- `presentation:caption` — 14 emitter(s)
- `presentation:cueApplied` — 1 emitter(s)
- `presentation:uiCue` — 2 emitter(s)
- `quiet:routeSold` — 1 emitter(s)
- `quill:archiveRebound` — 1 emitter(s)
- `quill:errandAnswered` — 1 emitter(s)
- `quill:errandArmed` — 1 emitter(s)
- `quill:folioBurned` — 1 emitter(s)
- `quill:folioMinted` — 1 emitter(s)
- `quill:folioSeized` — 1 emitter(s)
- `quill:folioSold` — 1 emitter(s)
- `quill:forgeryDetected` — 1 emitter(s)
- `quill:redactorKilled` — 1 emitter(s)
- `quill:redactorSpawned` — 1 emitter(s)
- `quill:redactorWithdrew` — 1 emitter(s)
- `race:ended` — 1 emitter(s)
- `race:restarted` — 1 emitter(s)
- `race:toggleView` — 2 emitter(s)
- `ravel:cast` — 1 emitter(s)
- `ravel:destroyed` — 1 emitter(s)
- `ravel:hit` — 1 emitter(s)
- `ravel:pacified` — 1 emitter(s)
- `ravel:telegraph` — 1 emitter(s)
- `ravel:unthreaded` — 1 emitter(s)
- `ravel:voice` — 1 emitter(s)
- `reach:trophyHung` — 1 emitter(s)
- `recovery:choose` — 1 emitter(s)
- `recovery:vent` — 1 emitter(s)
- `redKite:aborted` — 1 emitter(s)
- `redKite:course` — 1 emitter(s)
- `redKite:finished` — 1 emitter(s)
- `redKite:start` — 1 emitter(s)
- `redKite:started` — 1 emitter(s)
- `repair:canisterApplied` — 1 emitter(s)
- `rescue:beat` — 2 emitter(s)
- `rescue:complete` — 1 emitter(s)
- `rescuedWorker:returned` — 1 emitter(s)
- `resonance:patrolQueued` — 1 emitter(s)
- `rhythm:phase` — 1 emitter(s)
- `rigWorkshop:changed` — 1 emitter(s)
- `rigWorkshop:delivered` — 1 emitter(s)
- `rigWorkshop:feedback` — 1 emitter(s)
- `rigWorkshop:prompt` — 1 emitter(s)
- `rigWorkshop:promptClosed` — 1 emitter(s)
- `rookWreck:appraised` — 1 emitter(s)
- `rookWreck:countered` — 1 emitter(s)
- `rookWreck:disputeFiled` — 1 emitter(s)
- `rookWreck:offerLapsed` — 1 emitter(s)
- `rookWreck:padRefused` — 1 emitter(s)
- `rubric:destroyed` — 1 emitter(s)
- `rubric:last` — 1 emitter(s)
- `rubric:marked` — 1 emitter(s)
- `rubric:voice` — 1 emitter(s)
- `ruckus:pulse` — 1 emitter(s)
- `ruckus:retrieved` — 1 emitter(s)
- `ruckus:state` — 1 emitter(s)
- `ruckus:voice` — 1 emitter(s)
- `run:roleProblemStamped` — 1 emitter(s)
- `ruud:cut` — 1 emitter(s)
- `ruud:spared` — 1 emitter(s)
- `ruud:stamp` — 1 emitter(s)
- `ruud:voice` — 2 emitter(s)
- `sable:demonstrated` — 1 emitter(s)
- `salvage:actionRead` — 1 emitter(s)
- `salvage:cookerFlight` — 1 emitter(s)
- `salvage:coreDetonated` — 1 emitter(s)
- `salvage:reactorBurst` — 1 emitter(s)
- `salvage:reactorVented` — 1 emitter(s)
- `salvage:sortDelivered` — 1 emitter(s)
- `salvage:sortImpact` — 1 emitter(s)
- `salvage:sortLost` — 1 emitter(s)
- `salvage:sortSeparated` — 1 emitter(s)
- `salvageOutfits:agreement` — 2 emitter(s)
- `salvageOutfits:choose` — 1 emitter(s)
- `salvageOutfits:completed` — 1 emitter(s)
- `salvageOutfits:delivered` — 1 emitter(s)
- `salvageOutfits:mistake` — 1 emitter(s)
- `salvageOutfits:offer` — 3 emitter(s)
- `salvageOutfits:offerClosed` — 1 emitter(s)
- `salvageOutfits:radio` — 1 emitter(s)
- `salvageOutfits:started` — 1 emitter(s)
- `salvageTender:action` — 1 emitter(s)
- `salvageTender:close` — 1 emitter(s)
- `salvageTender:disabled` — 1 emitter(s)
- `salvageTender:discovered` — 1 emitter(s)
- `salvageTender:offer` — 1 emitter(s)
- `salvageTender:podPatched` — 1 emitter(s)
- `salvageTender:rackReleased` — 1 emitter(s)
- `salvageTender:reset` — 2 emitter(s)
- `salvageWatch:repairWork` — 1 emitter(s)
- `save:failed` — 1 emitter(s)
- `scan:weakPoint` — 1 emitter(s)
- `scenario:actorBindings` — 1 emitter(s)
- `scenario:dialogueLine` — 1 emitter(s)
- `scenario:factChanged` — 1 emitter(s)
- `scenario:factsInitialized` — 1 emitter(s)
- `scenario:loaded` — 1 emitter(s)
- `scenario:safeOpeningDemand` — 1 emitter(s)
- `sector:jumpRequest` — 1 emitter(s)
- `sector:membershipCandidate` — 1 emitter(s)
- `sector:physicalLaw` — 1 emitter(s)
- `sectorsim:fieldAdvanced` — 1 emitter(s)
- `sectorsim:tick` — 1 emitter(s)
- `sectorsim:transitOutcome` — 1 emitter(s)
- `sensors:playerLit` — 1 emitter(s)
- `sensors:playerSignature` — 1 emitter(s)
- `sensors:playerUnlit` — 1 emitter(s)
- `sensors:quietCoast` — 2 emitter(s)
- `sensors:signatureLost` — 2 emitter(s)
- `sensors:signatureReport` — 1 emitter(s)
- `sensors:signatureResolved` — 1 emitter(s)
- `service:progress` — 1 emitter(s)
- `settings:restored` — 1 emitter(s)
- `shieldPylon:active` — 1 emitter(s)
- `shieldPylon:denied` — 1 emitter(s)
- `shieldPylon:intercepted` — 1 emitter(s)
- `shieldPylon:linking` — 1 emitter(s)
- `shieldPylon:placed` — 2 emitter(s)
- `shieldPylon:retired` — 1 emitter(s)
- `shieldPylon:strained` — 1 emitter(s)
- `shieldPylon:warning` — 1 emitter(s)
- `ship:berthSwitching` — 1 emitter(s)
- `ship:cargoCapChanged` — 1 emitter(s)
- `ship:livingHullChanged` — 3 emitter(s)
- `ship:loadoutPresetDeleted` — 1 emitter(s)
- `ship:loadoutPresetSaved` — 1 emitter(s)
- `ship:massChanged` — 1 emitter(s)
- `ship:parkedHoldSwap` — 2 emitter(s)
- `ship:released` — 1 emitter(s)
- `ship:slotsChanged` — 1 emitter(s)
- `ship:sold` — 1 emitter(s)
- `shipbreakingYard:action` — 1 emitter(s)
- `shipbreakingYard:close` — 1 emitter(s)
- `shipbreakingYard:delivered` — 1 emitter(s)
- `shipbreakingYard:offer` — 6 emitter(s)
- `shipbreakingYard:receipt` — 1 emitter(s)
- `shipbreakingYard:view` — 1 emitter(s)
- `shipjack:actionCommitted` — 1 emitter(s)
- `shipjack:claimResolved` — 2 emitter(s)
- `shipjack:cue` — 1 emitter(s)
- `shipjack:destroyed` — 1 emitter(s)
- `shipjack:distress` — 1 emitter(s)
- `shipjack:fleetArrived` — 1 emitter(s)
- `shipjack:fleetDeparted` — 1 emitter(s)
- `shipjack:fleetPickedUp` — 1 emitter(s)
- `shipjack:fleetReceipt` — 1 emitter(s)
- `shipjack:fleetStarted` — 1 emitter(s)
- `shipjack:inspection` — 1 emitter(s)
- `shipjack:opportunity` — 1 emitter(s)
- `shipjack:result` — 1 emitter(s)
- `shipjack:route` — 1 emitter(s)
- `shipjack:settled` — 1 emitter(s)
- `shipjack:yardCompleted` — 2 emitter(s)
- `shipjack:yardReceipt` — 2 emitter(s)
- `shipjack:yardStarted` — 1 emitter(s)
- `signal:receipt` — 1 emitter(s)
- `site:anchored` — 1 emitter(s)
- `site:blueprintApplied` — 1 emitter(s)
- `site:chargePressed` — 1 emitter(s)
- `site:claimContested` — 1 emitter(s)
- `site:clusterBalanced` — 1 emitter(s)
- `site:commissioned` — 1 emitter(s)
- `site:courierLost` — 2 emitter(s)
- `site:created` — 2 emitter(s)
- `site:directiveUpdated` — 1 emitter(s)
- `site:droneCommissioned` — 1 emitter(s)
- `site:laneSpilled` — 2 emitter(s)
- `site:linkRemoved` — 1 emitter(s)
- `site:linkUpdated` — 1 emitter(s)
- `site:machineMode` — 1 emitter(s)
- `site:podBuilt` — 1 emitter(s)
- `site:rematerialized` — 1 emitter(s)
- `site:reserveUpdated` — 1 emitter(s)
- `site:shuttleDelivered` — 1 emitter(s)
- `site:shuttleLaunched` — 1 emitter(s)
- `site:shuttleLost` — 1 emitter(s)
- `site:shuttleReplaced` — 1 emitter(s)
- `site:shuttleReturned` — 1 emitter(s)
- `site:signatureBand` — 1 emitter(s)
- `siteEvidence:closed` — 7 emitter(s)
- `siteEvidence:offer` — 3 emitter(s)
- `siteEvidence:result` — 2 emitter(s)
- `slate:columnRead` — 1 emitter(s)
- `slate:spike` — 1 emitter(s)
- `solstice:bloom` — 1 emitter(s)
- `solstice:charged` — 1 emitter(s)
- `solstice:destroyed` — 1 emitter(s)
- `solstice:voice` — 1 emitter(s)
- `special500:karaokeHeard` — 1 emitter(s)
- `special500:portraitCommission` — 3 emitter(s)
- `spectrum:focus` — 1 emitter(s)
- `spectrum:resolved` — 1 emitter(s)
- `stageKiller:discovered` — 1 emitter(s)
- `stageKiller:kill` — 1 emitter(s)
- `station:berthAssigned` — 1 emitter(s)
- `station:blockade` — 1 emitter(s)
- `station:boom` — 1 emitter(s)
- `station:grudge` — 1 emitter(s)
- `station:grudgeCleared` — 1 emitter(s)
- `station:holding` — 1 emitter(s)
- `station:marketTradeIntentRetired` — 1 emitter(s)
- `station:marketTradeReceiptRecovered` — 1 emitter(s)
- `station:navigate` — 6 emitter(s)
- `station:strike` — 1 emitter(s)
- `station:yardChanged` — 1 emitter(s)
- `stationContact:changed` — 5 emitter(s)
- `stationContact:counterChanged` — 2 emitter(s)
- `stationContact:counterDelta` — 1 emitter(s)
- `stationContact:hailSpoken` — 2 emitter(s)
- `stationContact:manifestWon` — 1 emitter(s)
- `stationLife:deedNoticed` — 1 emitter(s)
- `stationLife:trafficChanged` — 3 emitter(s)
- `story:continuationAccess` — 1 emitter(s)
- `story:varianceSeamFailed` — 1 emitter(s)
- `story:vergeObserversRevealed` — 1 emitter(s)
- `stunt:arenaLawBounty` — 1 emitter(s)
- `survivalArena:stormPresented` — 1 emitter(s)
- `survivorPod:huntDispatched` — 1 emitter(s)
- `survivorPod:huntEnded` — 1 emitter(s)
- `survivorPod:promoted` — 1 emitter(s)
- `survivorPod:resolved` — 1 emitter(s)
- `swarm:bonusChip` — 1 emitter(s)
- `swarm:broodAggression` — 1 emitter(s)
- `swarm:broodProjectileHit` — 1 emitter(s)
- `swarm:broodRemains` — 1 emitter(s)
- `swarm:broodRemainsSpent` — 1 emitter(s)
- `swarm:broodShielded` — 1 emitter(s)
- `swarm:broodTeslaHit` — 1 emitter(s)
- `tallyho:betLost` — 4 emitter(s)
- `tallyho:betPaid` — 1 emitter(s)
- `tallyho:betPosted` — 1 emitter(s)
- `tallyho:bountyClaimed` — 1 emitter(s)
- `tallyho:bountyCold` — 1 emitter(s)
- `tallyho:bountyPosted` — 1 emitter(s)
- `tallyho:deed` — 1 emitter(s)
- `tallyho:huntCold` — 1 emitter(s)
- `tallyho:huntPoached` — 1 emitter(s)
- `tallyho:huntPosted` — 1 emitter(s)
- `tallyho:huntSlipped` — 1 emitter(s)
- `tallyho:ledgerFiled` — 1 emitter(s)
- `tallyho:quarryFleeing` — 1 emitter(s)
- `tallyho:rivalDowned` — 1 emitter(s)
- `tallyho:rivalLeft` — 2 emitter(s)
- `tallyho:rivalPosted` — 1 emitter(s)
- `tallyho:sightingFiled` — 1 emitter(s)
- `tallyho:standing` — 1 emitter(s)
- `terrainAnchors:replenished` — 2 emitter(s)
- `tether:couplerLock` — 1 emitter(s)
- `tether:cutDenied` — 1 emitter(s)
- `tether:lineControlDenied` — 1 emitter(s)
- `tether:tractorCapture` — 1 emitter(s)
- `tethysSwitchyard:derailed` — 1 emitter(s)
- `tethysSwitchyard:rerailed` — 1 emitter(s)
- `touch:guide` — 1 emitter(s)
- `towlineTable:assistAccepted` — 1 emitter(s)
- `towlineTable:assistFulfilled` — 1 emitter(s)
- `towlineTable:cleanupAccepted` — 1 emitter(s)
- `traffic:anvilSpillReturned` — 1 emitter(s)
- `traffic:anvilTransfer` — 1 emitter(s)
- `traffic:freightTallied` — 1 emitter(s)
- `traffic:haulerRegroup` — 1 emitter(s)
- `traffic:passengerLinerReceipt` — 1 emitter(s)
- `traffic:passengerLinerSuspended` — 1 emitter(s)
- `traffic:richSeamHelpReserved` — 1 emitter(s)
- `traffic:spillNoticed` — 1 emitter(s)
- `traffic:vesselRelinquished` — 1 emitter(s)
- `tug:won` — 1 emitter(s)
- `tumblerVault:clampPulled` — 1 emitter(s)
- `tumblerVault:sentriesAlerted` — 1 emitter(s)
- `tumblerVault:townNoticed` — 1 emitter(s)
- `tumblerVault:unsealed` — 1 emitter(s)
- `ui:closeCargo` — 3 emitter(s)
- `ui:closeComms` — 2 emitter(s)
- `ui:manifestAction` — 1 emitter(s)
- `ui:manifestOpen` — 1 emitter(s)
- `ui:manifestStart` — 1 emitter(s)
- `ui:navigate` — 7 emitter(s)
- `ui:shipjack` — 8 emitter(s)
- `ui:titleContinueSave` — 1 emitter(s)
- `ui:toast` — 4 emitter(s)
- `ui:toggleCargo` — 3 emitter(s)
- `ui:toggleComms` — 2 emitter(s)
- `ui:toggleOverview` — 1 emitter(s)
- `ui:transferParkedCargo` — 1 emitter(s)
- `understory:accessTier` — 1 emitter(s)
- `understory:blacklisted` — 1 emitter(s)
- `understory:compostRunComplete` — 1 emitter(s)
- `understory:coverBurned` — 1 emitter(s)
- `understory:coverIssued` — 1 emitter(s)
- `understory:debtChanged` — 3 emitter(s)
- `understory:debtSquared` — 1 emitter(s)
- `understory:dropCracked` — 1 emitter(s)
- `understory:dropDelivered` — 1 emitter(s)
- `understory:dropLapsed` — 5 emitter(s)
- `understory:dropReturned` — 1 emitter(s)
- `understory:dropStashed` — 1 emitter(s)
- `understory:favor` — 1 emitter(s)
- `understory:gardenFed` — 1 emitter(s)
- `understory:gardenSeeded` — 1 emitter(s)
- `understory:gardenStage` — 1 emitter(s)
- `understory:markedStash` — 1 emitter(s)
- `understory:noticeChanged` — 2 emitter(s)
- `understory:sporeSkin` — 1 emitter(s)
- `understory:whisperPosted` — 1 emitter(s)
- `understory:whisperVerified` — 1 emitter(s)
- `uniqueLoot:choirBellPulse` — 1 emitter(s)
- `uniqueLoot:nestbreakerSplit` — 1 emitter(s)
- `uniqueLoot:paleCoilBlink` — 1 emitter(s)
- `uniqueWreck:blackBoxRecovered` — 1 emitter(s)
- `uniqueWreck:choiceBlocked` — 1 emitter(s)
- `uniqueWreck:choose` — 3 emitter(s)
- `uniqueWreck:complicationScheduled` — 1 emitter(s)
- `uniqueWreck:encounterCompleted` — 1 emitter(s)
- `uniqueWreck:encounterRequested` — 2 emitter(s)
- `uniqueWreck:rumorHeard` — 2 emitter(s)
- `uniqueWreck:salvaged` — 1 emitter(s)
- `uniqueWreck:storyRewardDisposed` — 1 emitter(s)
- `vael:clauseDone` — 1 emitter(s)
- `vael:clauseFailed` — 1 emitter(s)
- `vael:clauseLapsed` — 1 emitter(s)
- `vael:clausePosted` — 1 emitter(s)
- `vael:clauseSigned` — 1 emitter(s)
- `vael:debtorCollected` — 1 emitter(s)
- `vael:debtorPosted` — 1 emitter(s)
- `vael:debtorSkipped` — 2 emitter(s)
- `vael:debtorTransferred` — 1 emitter(s)
- `vael:hullScriptRead` — 1 emitter(s)
- `vael:invoiceFiled` — 1 emitter(s)
- `vael:invoiceReminded` — 1 emitter(s)
- `vael:invoiceSettled` — 1 emitter(s)
- `vael:ledgerFiled` — 1 emitter(s)
- `vael:lienClamped` — 1 emitter(s)
- `vael:lienCut` — 1 emitter(s)
- `vael:lienPaid` — 1 emitter(s)
- `vael:lienServed` — 1 emitter(s)
- `vael:lienTelegraph` — 1 emitter(s)
- `vael:lienThrown` — 1 emitter(s)
- `vael:lienTransferred` — 1 emitter(s)
- `vael:marked` — 1 emitter(s)
- `vael:milestone` — 1 emitter(s)
- `vael:overrideThrust` — 1 emitter(s)
- `vael:pageNineArmed` — 1 emitter(s)
- `vael:pageTurned` — 1 emitter(s)
- `vael:paperTier` — 2 emitter(s)
- `vael:patrolHail` — 1 emitter(s)
- `vael:patrolPosted` — 1 emitter(s)
- `vael:patrolWithdrew` — 1 emitter(s)
- `vael:reading` — 1 emitter(s)
- `vael:riderLeft` — 1 emitter(s)
- `vael:riderOpened` — 1 emitter(s)
- `vael:writClosed` — 1 emitter(s)
- `vael:writHullKilled` — 1 emitter(s)
- `vael:writPosted` — 1 emitter(s)
- `vael:writRecalled` — 1 emitter(s)
- `vael:writServed` — 1 emitter(s)
- `vael:writTelegraph` — 1 emitter(s)
- `verb:used` — 1 emitter(s)
- `verge:appealDenied` — 1 emitter(s)
- `verge:appealGranted` — 1 emitter(s)
- `verge:checkpointChallenged` — 1 emitter(s)
- `verge:checkpointCleared` — 1 emitter(s)
- `verge:checkpointScan` — 1 emitter(s)
- `verge:courtConvened` — 1 emitter(s)
- `verge:directive` — 2 emitter(s)
- `verge:directiveViolated` — 1 emitter(s)
- `verge:escortBroken` — 3 emitter(s)
- `verge:escortDemanded` — 1 emitter(s)
- `verge:escortReleased` — 1 emitter(s)
- `verge:incident` — 1 emitter(s)
- `verge:jurorWoke` — 1 emitter(s)
- `verge:lawWoke` — 1 emitter(s)
- `verge:lineTrialPassed` — 1 emitter(s)
- `verge:manifestFined` — 1 emitter(s)
- `verge:massWeighed` — 3 emitter(s)
- `verge:permitDenied` — 1 emitter(s)
- `verge:permitGranted` — 1 emitter(s)
- `verge:permitLapsed` — 1 emitter(s)
- `verge:permitReinstated` — 1 emitter(s)
- `verge:permitSuspended` — 1 emitter(s)
- `verge:pursuitCold` — 1 emitter(s)
- `verge:pursuitCrossed` — 3 emitter(s)
- `verge:pursuitEscaped` — 1 emitter(s)
- `verge:pursuitIntercepted` — 1 emitter(s)
- `verge:pursuitOpened` — 2 emitter(s)
- `verge:pursuitResumed` — 1 emitter(s)
- `verge:pursuitSubmitted` — 1 emitter(s)
- `verge:scanLogged` — 1 emitter(s)
- `verge:treatmentChanged` — 1 emitter(s)
- `vesper:met` — 1 emitter(s)
- `vesper:note` — 1 emitter(s)
- `vesper:performance` — 1 emitter(s)
- `vesper:phraseProgress` — 1 emitter(s)
- `vesper:voice` — 2 emitter(s)
- `vestaOreCache:cargoChanged` — 1 emitter(s)
- `vestaOreCache:clueRecovered` — 1 emitter(s)
- `vestaOreCache:pickupReady` — 1 emitter(s)
- `vfx:burst` — 21 emitter(s)
- `warrant:acceptPayment` — 1 emitter(s)
- `weapons:debrisOrbitClaimed` — 1 emitter(s)
- `weapons:mineDetonated` — 1 emitter(s)
- `weapons:mortarDetonated` — 1 emitter(s)
- `weapons:mortarLanded` — 1 emitter(s)
- `weather:ionBlackout` — 2 emitter(s)
- `web:linked` — 1 emitter(s)
- `weighing:overMass` — 1 emitter(s)
- `well:capture` — 1 emitter(s)
- `wexTicket:found` — 1 emitter(s)
- `wingMorale:broken` — 1 emitter(s)
- `wingMorale:enraged` — 1 emitter(s)
- `wingMorale:reinforcementBlocked` — 1 emitter(s)
- `wingmen:gap` — 1 emitter(s)
- `world:ambientArrival` — 1 emitter(s)
- `world:courtRulingRecorded` — 1 emitter(s)
- `world:criticalSpawnDeferred` — 2 emitter(s)
- `world:originShift` — 1 emitter(s)
- `world:residency` — 3 emitter(s)
- `world:spawnLimited` — 1 emitter(s)
- `world:stuckCleared` — 1 emitter(s)
- `worldPressure:auditDelayed` — 1 emitter(s)
- `worldPressure:colossusRemains` — 1 emitter(s)
- `worldPressure:scaffoldSpawned` — 1 emitter(s)
- `worldPressure:slowGray` — 1 emitter(s)
- `worldPressure:tideChanged` — 1 emitter(s)
- `wreckCourt:action` — 1 emitter(s)
- `wreckCourt:opened` — 1 emitter(s)
- `wreckCourt:result` — 1 emitter(s)
- `wreckCourt:ruled` — 1 emitter(s)
- `wreckEcology:decayed` — 1 emitter(s)
- `wreckEcology:departed` — 1 emitter(s)
- `wreckEcology:rivalPressured` — 1 emitter(s)
- `wreckEcology:scavenged` — 1 emitter(s)
- `wreckEcology:seeded` — 1 emitter(s)
- `wreckMarket:rates` — 1 emitter(s)
- `wreckMission:choiceApplied` — 1 emitter(s)
