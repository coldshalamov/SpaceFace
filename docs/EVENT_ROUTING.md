# Event Routing Map — auto-generated

> **Do not edit by hand.** Regenerate with `npm run build:indexes`. Scans `src/**/*.js` for
> `bus.emit`/`.on`/`add('event', ...)` sites. Use this to trace any event end-to-end:
> who emits it, who subscribes. Companion to `docs/MODULE_MAP.md` and
> `design/EVENT_TAXONOMY.md` (which covers only the telemetry-sink subset).
> This is a static source index: dynamic names, bus taps, and consumers in scripts or tests
> are not listed. A missing endpoint does not establish that an event is unused.
>
> 2260 events · 8114 routing sites.

## By event (alphabetical)

| Event | Emitters (file) | Subscribers (file) |
|---|---|---|
| `aceMemory:transition` | — | `systems/claims.js`, `systems/encounterDirector.js`, `ui/discoveryPlate.js` |
| `achievement:unlocked` | — | `audio/audioSystem.js` |
| `adventureArenaSite:arc` | `systems/adventureArenaSites.js` | — |
| `adventureArenaSite:entered` | `systems/adventureArenaSites.js` | `systems/hazardTotems.js` |
| `adventureArenaSite:thermalShock` | `systems/adventureArenaSites.js` | — |
| `aftermath:causeExhausted` | `systems/aftermathWrecks.js` | — |
| `aftermath:causeRecorded` | `systems/aftermathWrecks.js` | — |
| `aftermath:custodyFreight` | `systems/aftermathWrecks.js` | — |
| `aftermath:custodySurvivor` | `systems/aftermathWrecks.js` | — |
| `aftermath:remedied` | `systems/aftermathWrecks.js` | — |
| `aftermathWreck:completed` | `systems/aftermathWrecks.js` ×2 | `systems/combatOutcome.js`, `systems/missions.js` |
| `aftermathWreck:recorded` | `systems/aftermathWrecks.js` | `render/vfx.js`, `systems/missions.js`, `systems/salvage.js` |
| `aftermathWreck:retired` | `systems/aftermathWrecks.js` ×3 | `systems/combatOutcome.js`, `systems/missions.js` |
| `aftermathWreck:siteUnavailable` | `systems/aftermathWrecks.js` | — |
| `aftermathWreck:spawned` | `systems/aftermathWrecks.js` | `systems/alienEcology.js`, `systems/dyingHull.js`, `systems/lawSecurity.js`, `systems/salvage.js` |
| `ai:counterTether` | `ai/sg03ActionPort.js` | `systems/presentationOrchestrator.js` |
| `ai:doctrinePhase` | `ai/core/brain.js`, `ai/core/effects.js` ×3 | `audio/audioSystem.js`, `audio/bombAudio.js`, `render/authoredMotion.js`, `render/vfx.js`, `systems/presentationOrchestrator.js`, `systems/scissorwake.js`, `systems/tetherGameplay.js`, `ui/threatHalo.js` |
| `ai:egressExit` | `ai/egressExit.js`, `systems/missionStoryOps.js` | — |
| `ai:encounterCommand` | `systems/aiPorts.js` | — |
| `ai:flee` | `ai/core/effects.js`, `systems/trafficRoleOps.js`, `systems/wingMorale.js` | `render/authoredMotion.js`, `render/vfx.js`, `systems/combatOutcome.js`, `systems/encounterDirector.js`, `systems/presentationOrchestrator.js` |
| `ai:formationBroken` | `systems/wingMorale.js` | `render/vfx.js` |
| `ai:mayday` | `ai/shovePanic.js` | — |
| `ai:senseTransition` | `ai/adventureSenses.js` | `audio/audioSystem.js` |
| `ai:stateChange` | — | `render/authoredMotion.js`, `systems/combatOutcome.js` |
| `ai:telegraph` | `ai/core/effects.js` ×2, `ai/counterplay/live.js`, `systems/encounterScripts.js` ×2, `systems/encounterScripts/weirAmbush.js`, `systems/masslineSnares.js`, `systems/mines.js`, `systems/tacticalAI.js` ×3 | `audio/audioSystem.js`, `audio/bombAudio.js`, `render/authoredMotion.js`, `render/vfx.js` ×2, `systems/presentationOrchestrator.js`, `systems/scissorwake.js`, `systems/survivalResults.js`, `systems/swarmJuice.js`, `ui/survivalHud.js`, `ui/threatHalo.js` |
| `ai:ventPress` | `ai/ventPress.js` | — |
| `aiTrader:requestTrade` | `systems/trafficEscortOps.js` | `systems/economy.js` |
| `alienEcology:blackBoxRecovered` | `systems/world.js` | `systems/world.js` |
| `alienEcology:cystRupture` | `systems/alienEcology.js` | — |
| `alienEcology:lureDropped` | `systems/impulseCharges.js` | `systems/world.js` |
| `alienEcology:nurseryBloom` | — | `systems/world.js` |
| `alienEcology:nurseryPowered` | — | `systems/world.js` |
| `alienEcology:relaySevered` | — | `systems/world.js` |
| `alienEcology:relocateSite` | — | `systems/world.js` |
| `alienEcology:vented` | `systems/alienEcology.js` | — |
| `ambientComms:register` | `systems/e1EncounterRuntime.js`, `systems/economyContracts.js` | `systems/story.js` |
| `ambientComms:toneChanged` | `systems/e1EncounterRuntime.js` | `systems/story.js` |
| `ambush:clauseDecided` | `systems/encounterDirector.js` | — |
| `ambush:clauseFired` | `systems/encounterDirector.js` | — |
| `anomaly:bearing` | `systems/scanner.js` | `systems/presentationOrchestrator.js` |
| `anomaly:triangulated` | `systems/scanner.js` | `systems/world.js` |
| `archive:amnesty` | `systems/faction_archive.js` ×2 | — |
| `archive:annotated` | `systems/faction_archive.js` | — |
| `archive:cited` | `systems/faction_archive.js` | — |
| `archive:copyPublished` | `systems/faction_archive.js` | — |
| `archive:copySuppressed` | `systems/faction_archive.js` | — |
| `archive:courierArrived` | `systems/faction_archive.js` | — |
| `archive:courierHail` | `systems/faction_archive.js` | — |
| `archive:courierSpawn` | `systems/faction_archive.js` | — |
| `archive:deskRefused` | `systems/faction_archive.js` | — |
| `archive:errandExpired` | `systems/faction_archive.js` ×3 | — |
| `archive:errandPosted` | `systems/faction_archive.js` ×2 | — |
| `archive:errandSettled` | `systems/faction_archive.js` | — |
| `archive:expunged` | `systems/faction_archive.js` ×2 | — |
| `archive:fieldCastSpawn` | `systems/faction_archive.js` | — |
| `archive:fileCirculated` | `systems/faction_archive.js` ×2 | — |
| `archive:folioBought` | `systems/faction_archive.js` | — |
| `archive:folioRecovered` | `systems/faction_archive.js` | — |
| `archive:indexFiled` | `systems/faction_archive.js` | — |
| `archive:indexRead` | `systems/faction_archive.js` | — |
| `archive:logCopied` | `systems/faction_archive.js` | — |
| `archive:markForgiven` | `systems/faction_archive.js` | — |
| `archive:marked` | `systems/faction_archive.js` | — |
| `archive:penance` | `systems/faction_archive.js` | — |
| `archive:redacted` | `systems/faction_archive.js` | — |
| `archive:redactionLifted` | `systems/faction_archive.js` | — |
| `archive:suppressOffered` | `systems/faction_archive.js` | — |
| `archive:tier` | `systems/faction_archive.js` | — |
| `asset:deployed` | `systems/automation.js` ×4, `systems/claims.js` | `systems/missions.js`, `systems/onboarding.js`, `systems/story.js` |
| `asteroid:chunked` | `systems/environmentMaterials.js`, `systems/mining.js` | `audio/audioSystem.js`, `render/asteroidMotionPresentation.js`, `render/authoredMotion.js`, `render/vfx.js`, `systems/presentationOrchestrator.js` |
| `asteroid:destroyed` | `systems/automation.js`, `systems/mining.js` | `audio/audioSystem.js`, `render/authoredMotion.js`, `render/vfx.js`, `systems/asteroidFormations.js`, `systems/environmentalMachinery.js`, `systems/fieldDepletion.js`, `ui/prompts/bulkHaulTag.js` |
| `audio:cue` | `combat/kernel.js`, `features/breakwaterSpur/presentation.js`, `features/industrialDisasters/presentation.js`, `features/salvageTender/presentation.js`, `features/shipbreakingYard/audio.js`, `features/towjaw/presentation.js`, `matter/collectorKnot.js` ×4, `render/feel.js`, `render/scrapClearFlight.js`, `render/trailerStaging.js`, `render/vfx.js` ×6, `render/vfx/tetherCableEventMethods.js`, `systems/alienEcology.js`, `systems/asteroidSites.js`, `systems/barkDirector.js` ×3, `systems/beacons.js` ×3, `systems/bellhop.js`, `systems/blindWelderRuntime.js`, `systems/bombs.js`, `systems/bracket.js`, `systems/cargo.js` ×2, `systems/claims.js` ×6, `systems/cloak.js` ×2, `systems/combat.js`, `systems/countermeasures.js` ×2, `systems/crafting.js` ×3, `systems/discoverySound.js`, `systems/docket.js`, `systems/eighthBellRuntime.js` ×2, `systems/environmentalMachinery.js`, `systems/fields.js` ×3, `systems/flybyFocus.js`, `systems/glueMeetMassRuntime.js`, `systems/gyreSnare.js` ×25, `systems/heroManeuvers.js` ×4, `systems/hullBurst.js` ×5, `systems/hullFracture.js` ×2, `systems/impulseCharges.js` ×6, `systems/jettisonImpulse.js`, `systems/lineHeads.js`, `systems/machineWork.js` ×5, `systems/massSeed.js` ×2, `systems/masslineThrow.js` ×2, `systems/mining.js` ×2, `systems/momentDetector.js`, `systems/morrow.js`, `systems/phaseBlink.js` ×2, `systems/plants/afterHoursCoach.js`, `systems/plants/anselsDish.js`, `systems/plants/badMagnetPlant.js`, `systems/plants/borrowedBoost.js`, `systems/plants/borrowedLadder.js`, `systems/plants/brokenTollPlant.js`, `systems/plants/broodShortcutPlant.js`, `systems/plants/busDoesntMove.js`, `systems/plants/carriedWord.js`, `systems/plants/chalkSeat.js`, `systems/plants/chasedThiefPlant.js`, `systems/plants/coatRack.js`, `systems/plants/coffeeHatch.js`, `systems/plants/convoyGodmother.js`, `systems/plants/coveredWindow.js`, `systems/plants/crowdCoinPlant.js` ×4, `systems/plants/darkStretchPlant.js`, `systems/plants/deadLane.js`, `systems/plants/deadStickPlant.js`, `systems/plants/dingPlant.js`, `systems/plants/doorstop.js` ×2, `systems/plants/dutchAfterYou.js` ×2, `systems/plants/emptyBerthPlant.js`, `systems/plants/farBerth.js`, `systems/plants/farePool.js`, `systems/plants/figureheadPlant.js`, `systems/plants/firstLight.js`, `systems/plants/freeForgePlant.js` ×2, `systems/plants/gateGawkerPlant.js`, `systems/plants/glassPays.js` ×3, `systems/plants/goodPatch.js` ×2, `systems/plants/goodWord.js`, `systems/plants/gullDrone.js`, `systems/plants/kidMechanic.js`, `systems/plants/lanternLoan.js`, `systems/plants/litter.js`, `systems/plants/loanerGunPlant.js`, `systems/plants/looseBolts.js`, `systems/plants/magpieReads.js`, `systems/plants/mascotPlant.js`, `systems/plants/medicMulePlant.js` ×2, `systems/plants/mercies/pl269KindnessLocker.js`, `systems/plants/mercies/pl270StashedMedal.js` ×2, `systems/plants/mercies/pl271MapInTheLid.js` ×2, `systems/plants/mercies/pl272ForwardBeacon.js` ×2, `systems/plants/mercies/pl364KindnessLedger.js`, `systems/plants/mercies/pl365LampGarden.js` ×2, `systems/plants/mercies/pl366RegistryHatch.js` ×2, `systems/plants/mercies/pl367LingeringLift.js`, `systems/plants/mercies/pl368ThankYouSlate.js` ×2, `systems/plants/mercies/pl369LastAllowance.js` ×3, `systems/plants/mercies/pl370HousewarmingPart.js` ×2, `systems/plants/mercies/pl371LaneTithe.js`, `systems/plants/mercies/pl372WreckersCourtesy.js` ×2, `systems/plants/mercies/pl373HearthLamp.js`, `systems/plants/mistaken.js`, `systems/plants/mooringAlarms.js`, `systems/plants/movingHousePlant.js`, `systems/plants/nightBell.js`, `systems/plants/nightlyGhostPlant.js`, `systems/plants/onTheCallPlant.js`, `systems/plants/oneShotShortPlant.js`, `systems/plants/oneYank.js` ×4, `systems/plants/openDoorPlant.js`, `systems/plants/openHatch.js`, `systems/plants/orphanWreck.js`, `systems/plants/otherSide.js` ×2, `systems/plants/outriderPlant.js`, `systems/plants/overtimeMug.js`, `systems/plants/ownFaultPlant.js`, `systems/plants/paperTrail.js`, `systems/plants/perspective.js`, `systems/plants/pipsCounts.js`, `systems/plants/pl02FenderBender.js`, `systems/plants/pl08Applause.js`, `systems/plants/pl104Inventory.js` ×2, `systems/plants/pl105Standoff.js`, `systems/plants/pl106PartsSled.js`, `systems/plants/pl107EmptySlot.js`, `systems/plants/pl11TheFridge.js`, `systems/plants/pl124ParkedLight.js`, `systems/plants/pl125UnderPaint.js`, `systems/plants/pl126KeepingIt.js`, `systems/plants/pl128TheSurge.js`, `systems/plants/pl129SomebodysCrate.js`, `systems/plants/pl12TheSofa.js`, `systems/plants/pl130TheStamp.js`, `systems/plants/pl146FirstCaller.js` ×2, `systems/plants/pl148TheCount.js` ×2, `systems/plants/pl149SeedlingLean.js`, `systems/plants/pl151NoPapers.js` ×2, `systems/plants/pl152TheTally.js`, `systems/plants/pl153TheMinute.js` ×3, `systems/plants/pl155FairTrade.js`, `systems/plants/pl15BoxSeat.js`, `systems/plants/pl171RattleInB.js` ×2, `systems/plants/pl172ShadeMarket.js`, `systems/plants/pl173HesperLight.js` ×2, `systems/plants/pl175First.js`, `systems/plants/pl178SlingshotHour.js`, `systems/plants/pl180ChalkThief.js`, `systems/plants/pl181HotCargo.js`, `systems/plants/pl182FlagTruce.js`, `systems/plants/pl183TheWeather.js`, `systems/plants/pl190DroneRange.js` ×2, `systems/plants/pl191StormLamps.js` ×2, `systems/plants/pl193OneShort.js`, `systems/plants/pl196MirrorRock.js`, `systems/plants/pl199TheJug.js`, `systems/plants/pl200TwoTaps.js` ×3, `systems/plants/pl201OddQueue.js` ×2, `systems/plants/pl202KeptBerth.js` ×2, `systems/plants/pl203TheTour.js` ×3, `systems/plants/pl204TheHook.js` ×2, `systems/plants/pl205TheLitHull.js` ×3, `systems/plants/pl214PyrrhaBox.js`, `systems/plants/pl215SomebodysStall.js` ×2, `systems/plants/pl216BlueMinute.js`, `systems/plants/pl230VennsWindow.js`, `systems/plants/pl231MarshsLine.js` ×2, `systems/plants/pl232TheValidInstruction.js` ×4, `systems/plants/pl233TheFreshMark.js` ×2, `systems/plants/pl234TheMiddleSeat.js` ×2, `systems/plants/pl235CleanWeld.js`, `systems/plants/pl236IvesMinute.js`, `systems/plants/pl237HonkAtHeat.js`, `systems/plants/pl238SeeHim.js`, `systems/plants/pl239RowansTap.js`, `systems/plants/pl245TheBellsHush.js` ×3, `systems/plants/pl246WallTime.js` ×4, `systems/plants/pl247TheScandal.js` ×2, `systems/plants/pl252RegularsHour.js` ×2, `systems/plants/pl253WallDent.js`, `systems/plants/pl257GutterRun.js`, `systems/plants/pl258TowAlong.js`, `systems/plants/pl259SpareAndShare.js` ×3, `systems/plants/pl260FiftiethVisit.js` ×2, `systems/plants/pl261OpenTank.js` ×2, `systems/plants/pl262GatheredPile.js`, `systems/plants/pl263LessonAlongside.js` ×2, `systems/plants/pl264LaneLight.js`, `systems/plants/pl266SomebodysSpare.js` ×2, `systems/plants/pl267QueuePass.js` ×2, `systems/plants/pl268WakeGift.js`, `systems/plants/pl333NoQuestionsShelf.js` ×2, `systems/plants/pl334WindBreakChain.js` ×3, `systems/plants/pl335DawnLine.js` ×4, `systems/plants/pl336LampKeeper.js` ×2, `systems/plants/pl337HonorUrn.js` ×3, `systems/plants/pl338TowPost.js` ×3, `systems/plants/pl339SignalMirror.js` ×3, `systems/plants/pl340EchoCount.js` ×3, `systems/plants/pl341RestringBuoys.js` ×2, `systems/plants/pl342BleedVent.js` ×3, `systems/plants/pl343LiftBell.js` ×4, `systems/plants/pl344NeedsList.js` ×3, `systems/plants/pl345KettleWindow.js` ×4, `systems/plants/pl346FixedRope.js` ×2, `systems/plants/pl347SmallHullDrum.js` ×4, `systems/plants/pl348SeamKitchen.js` ×4, `systems/plants/pl349MercyTug.js` ×3, `systems/plants/pl350KeyWall.js` ×4, `systems/plants/pl351SamplePad.js` ×2, `systems/plants/pl352ChalkedName.js` ×2, `systems/plants/pl353CleanStamp.js` ×3, `systems/plants/pl354GoodHullRate.js`, `systems/plants/pl355TheUnit.js` ×2, `systems/plants/pl356ParadeBerth.js`, `systems/plants/pl357WarmGrid.js` ×2, `systems/plants/pl358ApprenticesReturn.js` ×2, `systems/plants/pl359EscortsGift.js` ×2, `systems/plants/pl360RainCheck.js` ×2, `systems/plants/pl361SecondStart.js`, `systems/plants/pl362NameOnPlate.js` ×2, `systems/plants/pl363FamilyRate.js`, `systems/plants/pl63CrowdPleaser.js`, `systems/plants/pl66RedBarrels.js`, `systems/plants/pl67TheGong.js`, `systems/plants/pl69KilnsTip.js`, `systems/plants/ratRun.js` ×2, `systems/plants/redAtHome.js`, `systems/plants/redMinute.js` ×2, `systems/plants/reversedRobberyPlant.js`, `systems/plants/rungPlant.js`, `systems/plants/ruthsKnock.js` ×3, `systems/plants/sameTimeTomorrowPlant.js`, `systems/plants/secondChair.js`, `systems/plants/seen.js`, `systems/plants/sennaReads.js`, `systems/plants/shadowPilotPlant.js`, `systems/plants/snaggedPod.js`, `systems/plants/someonesCourse.js`, `systems/plants/spareBed.js`, `systems/plants/sponsorshipPlant.js`, `systems/plants/stalledStringPlant.js`, `systems/plants/stillEvenPlant.js`, `systems/plants/surrenderDoorPlant.js` ×2, `systems/plants/sweepingLine.js`, `systems/plants/tapCheerPlant.js` ×2, `systems/plants/theArch.js` ×2, `systems/plants/theBrightOne.js` ×3, `systems/plants/theOldTrail.js`, `systems/plants/theSampler.js`, `systems/plants/theShelf.js` ×2, `systems/plants/theWindowThatDoesnt.js` ×2, `systems/plants/threeCount.js` ×3, `systems/plants/tickingCratePlant.js`, `systems/plants/tipJar.js`, `systems/plants/tipLine.js`, `systems/plants/twice.js` ×3, `systems/plants/twoRopes.js` ×4, `systems/plants/umbrellaCrane.js`, `systems/plants/veteranSeatPlant.js` ×2, `systems/plants/veteranTapPlant.js` ×2, `systems/plants/waitingLinePlant.js`, `systems/plants/walkingLunch.js`, `systems/plants/waveBackPlant.js`, `systems/plants/weldersSparksPlant.js`, `systems/plants/windowWarmer.js`, `systems/plants/wrongWay.js`, `systems/powerVerbs.js`, `systems/precursorMachines.js` ×5, `systems/presentationAdapters.js` ×2, `systems/presentationOrchestrator.js`, `systems/ravel.js`, `systems/rubric.js`, `systems/ruckus.js`, `systems/runawayKilnRuntime.js` ×2, `systems/ruud.js` ×2, `systems/salvage.js` ×3, `systems/shieldPylons.js` ×3, `systems/shipjack.js`, `systems/solstice.js`, `systems/special500DeathBell.js`, `systems/special500ForgeKaraoke.js`, `systems/special500Spectacle.js`, `systems/stationServices.js` ×2, `systems/survivorPod.js`, `systems/tacticalAI.js`, `systems/tailgater.js` ×2, `systems/telekinesis.js` ×2, `systems/theBolus.js`, `systems/tumbleStates.js` ×2, `systems/twoShipsOneMistakeRuntime.js`, `systems/vesper.js`, `systems/volatileExposure.js` ×2, `systems/weapons.js` ×2, `systems/worldClock.js`, `systems/worldEvents/kit.js`, `ui/calloutVoice.js` ×2, `ui/cargoBag.js` ×2, `ui/commsRadial.js` ×4, `ui/contextWheel.js` ×3, `ui/hud.js` ×2, `ui/input.js` ×31, `ui/kit/sound.js`, `ui/lineClassMoment.js`, `ui/market/tradeLogic.js`, `ui/screens/base.js` ×2, `ui/screens/missionLog.js` ×16, `ui/shipLedgerPanel.js` ×3, `ui/station/screens/bar.js` ×10, `ui/station/screens/contracts.js` ×4, `ui/station/screens/factions.js`, `ui/station/screens/industry.js` ×7, `ui/station/screens/market.js` ×8, `ui/station/screens/shipworks.js` ×40, `ui/station/stationApp.js` ×6, `ui/station/stationArrival.js`, `ui/station/stationLife.js`, `ui/survivalHud.js`, `ui/toasts.js`, `ui/uiRoot.js`, `ui/wingmanRadial.js` ×5, `world/motionFossil.js` | `audio/audioSystem.js` |
| `audio:foundryPress` | — | `audio/audioSystem.js` |
| `audio:outputDeviceChanged` | `audio/audioSystem.js` | — |
| `audio:sfx` | `systems/capitalBossRuntime.js`, `systems/plants/pl14DoNotTilt.js` ×2, `systems/plants/pl19BellsTwin.js`, `systems/plants/pl23AnselsQueue.js`, `systems/plants/pl35PhoebeQuiet.js`, `systems/plants/pl47HotContainer.js`, `systems/plants/pl49WeddingConvoy.js`, `systems/plants/pl64TheHeckler.js`, `systems/plants/pl65LooseContainer.js`, `systems/plants/pl68Leftovers.js`, `systems/plants/pl96SomethingBig.js`, `systems/plants/tumblerVaultHeist.js`, `systems/stageKillers.js` | — |
| `automation:assetDistressed` | `systems/automation.js` | `ui/automationPayoff.js` |
| `automation:assetLost` | `systems/automation.js` | `systems/intervention.js`, `systems/lossLedger.js`, `systems/missions.js` |
| `automation:assetRepossessed` | `systems/automation.js` | `ui/automationPayoff.js` |
| `automation:assetResumed` | `systems/automation.js` | — |
| `automation:droneDistressed` | `systems/automation.js` | — |
| `automation:droneRecovered` | `systems/automation.js` | — |
| `automation:fleetChanged` | `systems/automation.js` ×8, `systems/ships.js` ×2 | `runtime/laneSimulationService.js` |
| `automation:incomeCredited` | `systems/automation.js` ×4 | — |
| `automation:interact` | `systems/automation.js` | — |
| `automation:offlineSummary` | `systems/automation.js` ×5 | `ui/automationPayoff.js`, `ui/dockArrival.js` |
| `automation:outpostRaided` | `systems/automation.js` ×2 | `systems/lossLedger.js` |
| `automation:outpostsChanged` | `systems/automation.js` ×11 | `runtime/laneSimulationService.js` |
| `automation:programAssigned` | `systems/automation.js` | `systems/missions.js`, `ui/screens/automationPanel.js` |
| `automation:programInterrupted` | `systems/alphabet.js` ×3 | — |
| `automation:programRejected` | `systems/automation.js` ×2 | `ui/screens/automationPanel.js` |
| `automation:reactionAssigned` | `systems/automation.js` | — |
| `automation:reactionCleared` | `systems/automation.js` | — |
| `automation:traderCycleCompleted` | `systems/automation.js` | `systems/story.js`, `ui/screens/automationPanel.js` |
| `band:bearingReceipt` | `systems/bandRadio.js` | `systems/presentationOrchestrator.js` |
| `band:bearingRequest` | `systems/bandRadio.js` | — |
| `band:bearingResolved` | `systems/uniqueWrecks.js` ×2 | `render/authoredMotion.js` |
| `band:bearingUnavailable` | `systems/uniqueWrecks.js` ×3 | `ui/bandHud.js` |
| `band:bed` | `systems/bandRadio.js` | `audio/audioSystem.js` |
| `band:cycle` | `ui/input.js` | — |
| `band:ghostArrived` | `systems/bandRadio.js` | — |
| `band:ghostOverheard` | `systems/bandRadio.js` | — |
| `band:ghostSpoof` | `ui/bandHud.js` | — |
| `band:ghostSpoofRefused` | `systems/bandRadio.js` | — |
| `band:ghostSpoofSelect` | `ui/bandHud.js` | — |
| `band:ghostSpoofed` | `systems/bandRadio.js` | `systems/cloak.js` |
| `band:status` | `systems/bandRadio.js` | `ui/bandHud.js` |
| `band:swarmBuildAnnounced` | `systems/bandRadio.js` | `ui/uiRoot.js` |
| `band:tune` | `ui/bandHud.js` | — |
| `bark:triggered` | `systems/nearMissPlant.js`, `systems/scramblePlant.js` | — |
| `barkDirector:silence` | — | `audio/audioSystem.js` |
| `barkDirector:voice` | `features/salvageOutfits/presentation.js`, `systems/bandRadio.js`, `systems/barkDirector.js`, `systems/npcJobsRuntime.js`, `systems/survivorPod.js` ×2, `systems/traffic.js`, `ui/station/stationArrival.js`, `ui/station/stationLife.js`, `ui/voiceArbiter.js` | `audio/audioSystem.js` |
| `beacon:deploy` | — | `systems/beacons.js` |
| `beacon:deployed` | `systems/beacons.js` | `render/shipMicroMotion.js`, `systems/onboarding.js` |
| `beam:denied` | `systems/mining.js` ×6 | `render/authoredMotion.js` |
| `beam:repaired` | `systems/combat.js`, `systems/mining.js` | — |
| `beam:transferred` | `systems/mining.js` | — |
| `body:sled` | — | `data/spectrum/liveBodies.js` |
| `bombs:armed` | `systems/bombs.js` | `audio/bombAudio.js` |
| `bombs:commanded` | `systems/bombs.js` | — |
| `bombs:cycle` | `systems/bombs.js` ×3 | `audio/bombAudio.js` |
| `bombs:denied` | `systems/bombs.js` ×8 | — |
| `bombs:destroyed` | `systems/bombs.js` | `audio/bombAudio.js`, `render/vfx.js` |
| `bombs:detonated` | `systems/bombs.js` | `audio/bombAudio.js`, `render/vfx.js`, `systems/fields.js`, `systems/survivalRecords.js`, `ui/swarmTeaching.js` |
| `bombs:dropped` | `systems/bombs.js` | `audio/bombAudio.js`, `render/ordnanceMotionPresentation.js`, `systems/onboarding.js` |
| `bombs:fieldEnded` | `systems/bombs.js` | `audio/bombAudio.js`, `render/vfx.js` |
| `bombs:primed` | `systems/bombs.js` | `audio/bombAudio.js`, `ui/stuntCallout.js` |
| `bombs:rackChanged` | `systems/bombs.js` | `audio/bombAudio.js` |
| `bombs:redirected` | `systems/bombs.js` | — |
| `bombs:released` | `systems/bombs.js` | `audio/bombAudio.js` |
| `bombs:stockChanged` | `systems/bombs.js` ×3, `systems/missionStoryOps.js` | — |
| `borrowedSun:charter` | `ui/borrowedSunPrompt.js` | — |
| `borrowedSun:collectorsOut` | `systems/borrowedSun.js` | — |
| `borrowedSun:contract` | `systems/borrowedSun.js` | — |
| `borrowedSun:contractAccepted` | `systems/borrowedSun.js` | — |
| `borrowedSun:contractClosed` | `systems/borrowedSun.js` ×2 | — |
| `borrowedSun:debtEscalated` | `systems/borrowedSun.js` ×2 | — |
| `borrowedSun:debtPosted` | `systems/borrowedSun.js` | — |
| `borrowedSun:debtSettle` | `ui/borrowedSunPrompt.js` | — |
| `borrowedSun:debtSettled` | `systems/borrowedSun.js` ×3 | — |
| `borrowedSun:deed` | `systems/borrowedSun.js` | — |
| `borrowedSun:freightPosted` | `systems/borrowedSun.js` | — |
| `borrowedSun:leaseBeat` | `systems/borrowedSun.js` | — |
| `borrowedSun:leaseBuy` | `ui/borrowedSunPrompt.js` | — |
| `borrowedSun:leaseClosed` | `systems/borrowedSun.js` | — |
| `borrowedSun:leaseSold` | `systems/borrowedSun.js` | — |
| `borrowedSun:levy` | `systems/borrowedSun.js` | — |
| `borrowedSun:lost` | `systems/borrowedSun.js` | — |
| `borrowedSun:notice` | `systems/borrowedSun.js` | — |
| `borrowedSun:offer` | `systems/borrowedSun.js` | `ui/borrowedSunPrompt.js` |
| `borrowedSun:phase` | `systems/borrowedSun.js` | `ui/borrowedSunPrompt.js` |
| `borrowedSun:record` | `systems/borrowedSun.js` | — |
| `borrowedSun:regard` | `systems/borrowedSun.js` | — |
| `borrowedSun:route` | `ui/borrowedSunPrompt.js` | — |
| `borrowedSun:sailDeployed` | `systems/borrowedSun.js` | — |
| `borrowedSun:sailLost` | `systems/borrowedSun.js` | — |
| `borrowedSun:shadowFilled` | `systems/borrowedSun.js` | — |
| `borrowedSun:shadowLapsed` | `systems/borrowedSun.js` ×2 | — |
| `borrowedSun:shadowPosted` | `systems/borrowedSun.js` | — |
| `borrowedSun:shadowProgress` | `systems/borrowedSun.js` | — |
| `borrowedSun:wash` | `systems/borrowedSun.js` | — |
| `borrowedVoice:disposition` | `ui/borrowedVoicePrompt.js` | — |
| `borrowedVoice:dispositionAccepted` | `systems/borrowedVoice.js` | — |
| `borrowedVoice:fragmentRecovered` | `systems/borrowedVoice.js` | — |
| `borrowedVoice:offer` | `systems/borrowedVoice.js` | `ui/borrowedVoicePrompt.js` |
| `boss:defeated` | `systems/world.js` | `systems/survivalAnnounce.js` |
| `boss:plateDetached` | `systems/capitalBossRuntime.js` | — |
| `bouncer:banned` | `systems/bouncer.js` | — |
| `bouncer:ejected` | `systems/bouncer.js` | — |
| `bouncer:muscleHired` | `systems/bouncer.js` | — |
| `bouncer:muscleShove` | `systems/bouncer.js` | — |
| `bouncer:muscleStandDown` | `systems/bouncer.js` | — |
| `bouncer:offense` | `systems/bouncer.js` | — |
| `bouncer:vipDischarge` | `systems/bouncer.js` | — |
| `bouncer:vipEarned` | `systems/bouncer.js` | — |
| `bouncer:wanted` | `systems/bouncer.js` | — |
| `bouncer:wantedCleared` | `systems/bouncer.js` | — |
| `bouncer:warned` | `systems/bouncer.js` | — |
| `bounty:cleared` | `systems/economy.js` | `systems/heat.js` |
| `bounty:cooled` | `systems/heat.js` | — |
| `bracket:bank` | `systems/bracket.js` | — |
| `bracket:matchFinished` | `systems/bracket.js` | — |
| `bracket:matchStarted` | `systems/bracket.js` | — |
| `bracket:save` | `systems/bracket.js` | — |
| `bracket:shotResolved` | `systems/bracket.js` | — |
| `bracket:voice` | `systems/bracket.js` | — |
| `breakwaterSpur:action` | `features/breakwaterSpur/presentation.js` | `features/breakwaterSpur/runtime.js` |
| `breakwaterSpur:close` | `features/breakwaterSpur/runtime.js` | `features/breakwaterSpur/presentation.js` |
| `breakwaterSpur:cue` | `features/breakwaterSpur/freight.js`, `features/breakwaterSpur/runtime.js` | `features/breakwaterSpur/presentation.js` |
| `breakwaterSpur:offer` | `features/breakwaterSpur/runtime.js` ×2 | `features/breakwaterSpur/presentation.js`, `ui/screens/missionLog.js` |
| `breakwaterSpur:receipt` | `features/breakwaterSpur/runtime.js` ×13 | `features/breakwaterSpur/presentation.js`, `ui/screens/missionLog.js` |
| `buildIdentity:revealed` | `systems/buildIdentity.js` | `audio/audioSystem.js` |
| `bulletTime:end` | `systems/telekinesis.js` ×2 | `audio/audioSystem.js` |
| `bulletTime:start` | `systems/telekinesis.js` | `audio/audioSystem.js`, `ui/swarmTeaching.js` |
| `calendar:festival` | `systems/worldClock.js` | — |
| `calendar:marketDay` | `systems/worldClock.js` | — |
| `calendar:rushHour` | `systems/worldClock.js` | — |
| `calendar:stormSeason` | `systems/worldClock.js` | — |
| `callout:firstBeat` | `ui/stuntCallout.js` | — |
| `camera:zoom` | `ui/input.js` ×3 | — |
| `capitalBoss:actChanged` | — | `audio/audioSystem.js`, `ui/toasts.js` |
| `capitalBoss:actRetried` | `systems/capitalBossEncounters.js` | — |
| `capitalBoss:countered` | — | `ui/toasts.js` |
| `capitalBoss:detach` | `systems/missions.js` | — |
| `capitalBoss:disarmed` | — | `ui/toasts.js` |
| `capitalBoss:ended` | — | `audio/audioSystem.js`, `ui/alerts.js`, `ui/toasts.js` |
| `capitalBoss:hit` | — | `ui/toasts.js` |
| `capitalBoss:keelbreakerStun` | `systems/capitalBossEncounters.js` | — |
| `capitalBoss:mawDeath` | `systems/capitalBossRuntime.js` | — |
| `capitalBoss:mawFood` | `systems/capitalBossEncounters.js` | — |
| `capitalBoss:mawHullBite` | `systems/capitalBossEncounters.js` | — |
| `capitalBoss:mawSlugs` | `systems/capitalBossEncounters.js` | — |
| `capitalBoss:mawSwallowed` | `systems/capitalBossEncounters.js` | `render/feel.js` |
| `capitalBoss:plateTorn` | `systems/capitalBossEncounters.js` | — |
| `capitalBoss:recovery` | — | `ui/toasts.js` |
| `capitalBoss:start` | `systems/missionObjectiveOps.js` | `systems/swarmJuice.js` |
| `capitalBoss:started` | — | `ui/toasts.js` |
| `capitalBoss:telegraph` | `systems/capitalBossEncounters.js` | `render/authoredMotion.js`, `ui/toasts.js` |
| `capitalBoss:telegraphEnd` | `systems/capitalBossEncounters.js` ×4 | — |
| `captain:remembered` | `systems/captainMemory.js` | — |
| `cargo:breakwaterFreightAccepted` | `systems/cargo.js` | — |
| `cargo:caughtByNet` | `systems/lootShards.js` | `systems/world.js` |
| `cargo:changed` | `features/salvageTender/physical.js`, `systems/cargo.js`, `systems/mining.js` | `audio/audioSystem.js`, `systems/moistureLoss.js`, `systems/onboarding.js`, `systems/ships.js`, `ui/cargoConscience.js` |
| `cargo:cinderglassReceived` | `features/cinderglassJob/ownerSeams.js` | — |
| `cargo:delivered` | `systems/asteroidSites.js`, `systems/missions.js` ×4 | `systems/economy.js`, `world/adventureXp.js` |
| `cargo:fragileLost` | `systems/fragileCargo.js` | `systems/survivalResults.js` |
| `cargo:freightLocationChanged` | `systems/cargo.js` ×2 | `systems/missions.js` |
| `cargo:full` | `systems/cargo.js` ×2, `systems/mining.js` ×2 | `audio/audioSystem.js`, `systems/onboarding.js`, `systems/presentationOrchestrator.js`, `ui/alerts.js` |
| `cargo:hotDockSpill` | `systems/cargo.js` | — |
| `cargo:jettisonSealed` | `systems/cargo.js` | — |
| `cargo:jettisonStack` | `ui/cargoBag.js` ×2 | — |
| `cargo:jettisoned` | `systems/cargo.js` | `audio/audioSystem.js`, `render/authoredMotion.js`, `render/shipMicroMotion.js`, `systems/cloak.js`, `systems/jettisonImpulse.js`, `systems/lawSecurity.js`, `systems/onboarding.js` ×2 |
| `cargo:massSettled` | `systems/cargo.js` | `systems/presentationOrchestrator.js`, `systems/ships.js` |
| `cargo:mergeStacks` | `ui/cargoBag.js` | — |
| `cargo:moveStack` | `ui/cargoBag.js` | — |
| `cargo:parkedHoldSwapped` | `systems/cargo.js` | `systems/shipControlTransfer.js` |
| `cargo:parkedTransfer` | `systems/cargo.js` | — |
| `cargo:persistentAdded` | `systems/e1EncounterRuntime.js` | — |
| `cargo:podIntake` | `systems/economy.js` | `systems/economy.js` |
| `cargo:radiationCooked` | `systems/fragileCargo.js` | — |
| `cargo:sealedFreightJettisoned` | `systems/cargo.js` | `systems/missions.js` |
| `cargo:sortBag` | `ui/cargoBag.js` | — |
| `cargo:splitStack` | `ui/cargoBag.js` | — |
| `cargo:tallyThreeDelivered` | `systems/economy.js` | — |
| `cargo:vesselFreightReleased` | `systems/cargo.js` | — |
| `cargo:volatileCorrosive` | `systems/lootShards.js` | — |
| `cargo:volatileCryo` | `systems/lootShards.js` | — |
| `cargo:volatileExposed` | `systems/volatileExposure.js` | — |
| `cargo:volatileRupture` | `systems/volatileExposure.js` | — |
| `cargo:volatileSlam` | `systems/lootShards.js` ×2 | `systems/volatileExposure.js` |
| `cargo:volatileVent` | `systems/volatileExposure.js` | — |
| `ceresNinthMouth:action` | `ui/ceresNinthMouthPrompt.js` | `systems/ceresNinthMouth.js` |
| `ceresNinthMouth:rescueCommitted` | `systems/ceresNinthMouth.js` | — |
| `ceresWinching:action` | `ui/ceresWinchingPrompt.js` | `systems/ceresAnchorWinching.js` |
| `ceresWorkfleet:interrupted` | `systems/ceresWorkfleet.js` | — |
| `chain:detonated` | `systems/impulseCharges.js` | `systems/fields.js` |
| `chain:primeEnded` | `systems/impulseCharges.js` | — |
| `chain:primed` | `systems/impulseCharges.js` | — |
| `chain:slam` | `systems/impulseCharges.js` ×2 | `systems/fields.js` |
| `chain:tetherShare` | `systems/tetherGameplay.js` ×2 | — |
| `charge:aftDropped` | `systems/impulseCharges.js` | `systems/onboarding.js` |
| `charge:armed` | `systems/impulseCharges.js` | — |
| `charge:combo` | `systems/impulseCharges.js` ×2 | `systems/tetherGameplay.js` |
| `charge:detonated` | `systems/impulseCharges.js` ×5 | `audio/audioSystem.js`, `render/vfx.js`, `systems/fields.js` ×2, `systems/flightV3.js`, `systems/gamepad.js`, `systems/survivalRecords.js`, `ui/swarmTeaching.js` |
| `charge:stuck` | `systems/impulseCharges.js` | `render/ordnanceMotionPresentation.js`, `render/shipMicroMotion.js` |
| `charge:thrown` | `systems/impulseCharges.js` ×2 | `render/ordnanceMotionPresentation.js` |
| `choir:bellHeadRing` | `systems/faction_choir.js` | — |
| `choir:bellPulse` | `systems/faction_choir.js` | — |
| `choir:blessing` | `systems/faction_choir.js` | — |
| `choir:blessingEnded` | `systems/faction_choir.js` | — |
| `choir:circuitComplete` | `systems/faction_choir.js` | — |
| `choir:crystalShattered` | `systems/faction_choir.js` | — |
| `choir:devotionalYield` | `systems/faction_choir.js` | — |
| `choir:escortComplete` | `systems/faction_choir.js` | — |
| `choir:escortRequest` | `systems/faction_choir.js` | — |
| `choir:heresyLapsed` | `systems/faction_choir.js` ×2 | — |
| `choir:heresyMarked` | `systems/faction_choir.js` | — |
| `choir:heresyResolved` | `systems/faction_choir.js` | — |
| `choir:offering` | `systems/faction_choir.js` | — |
| `choir:pilgrimArrived` | `systems/faction_choir.js` | — |
| `choir:pilgrimLeg` | `systems/faction_choir.js` | — |
| `choir:pilgrimLost` | `systems/faction_choir.js` | — |
| `choir:pilgrimSpawn` | `systems/faction_choir.js` | — |
| `choir:pilgrimVisit` | `systems/faction_choir.js` | — |
| `choir:relicAlarm` | `systems/faction_choir.js` | — |
| `choir:relicCracked` | `systems/faction_choir.js` | — |
| `choir:relicPing` | `systems/faction_choir.js` | — |
| `choir:sacrilege` | `systems/faction_choir.js` | — |
| `choir:sanctuary` | `systems/faction_choir.js` ×2 | — |
| `choir:siteRaised` | `systems/faction_choir.js` ×2 | — |
| `choir:titheAssessed` | `systems/faction_choir.js` | — |
| `choir:tithePaid` | `systems/faction_choir.js` | — |
| `choir:tribute` | `systems/faction_choir.js` | — |
| `chronicler:radio` | — | `chronicler/voiceBridge.js` |
| `chronicler:recall` | — | `chronicler/voiceBridge.js` |
| `cinderglassJob:action` | `features/cinderglassJob/integration.js` | — |
| `cinderglassJob:close` | `features/cinderglassJob/runtime.js` | — |
| `cinderglassJob:fact` | `features/cinderglassJob/runtime.js` ×2 | — |
| `cinderglassJob:offer` | `features/cinderglassJob/runtime.js` | — |
| `cinderglassJob:refused` | `features/cinderglassJob/runtime.js` | `ui/screens/missionLog.js` |
| `cinderglassJob:servicePrompt` | `features/cinderglassJob/runtime.js` ×2 | — |
| `cinderglassJob:view` | `features/cinderglassJob/runtime.js` | `features/cinderglassJob/integration.js`, `ui/screens/missionLog.js` |
| `claim:claimed` | `systems/claims.js` | `systems/onboarding.js`, `systems/story.js`, `systems/traffic.js` |
| `claim:convoyAbandoned` | `systems/claims.js` | `systems/traffic.js` |
| `claim:convoyDocked` | `systems/trafficConvoyOps.js` | `systems/claims.js` |
| `claim:convoyManifested` | `systems/trafficConvoyOps.js` | `systems/claims.js` |
| `claim:defenseDelegate` | — | `systems/claims.js` |
| `claim:defenseDelegateRefused` | `systems/claims.js` | — |
| `claim:defenseEncounterRequested` | `systems/claims.js` | — |
| `claim:defenseGo` | — | `systems/claims.js` |
| `claim:defenseIgnore` | — | `systems/claims.js` |
| `claim:defenseResolved` | `systems/claims.js` | `ui/encounterChoicePrompt.js` |
| `claim:defenseStarted` | `systems/claims.js` | `ui/encounterChoicePrompt.js` |
| `claim:defenseWarning` | `systems/claims.js` ×2 | `systems/encounterDirector.js`, `ui/encounterChoicePrompt.js` |
| `claim:depotPatrolCompleted` | `systems/claims.js` | `systems/factions.js` |
| `claim:depotPatrolRotation` | `systems/claims.js` | — |
| `claim:depotPatrolSpent` | `systems/claims.js` | — |
| `claim:depotSupport` | `systems/claims.js` ×2 | — |
| `claim:freightDelivered` | `systems/trafficConvoyOps.js` | — |
| `claim:infrastructureActive` | `systems/claims.js` ×2 | `systems/traffic.js` |
| `claim:infrastructureConstructed` | `systems/claims.js` ×2 | — |
| `claim:infrastructureStatus` | `systems/claims.js` | `systems/traffic.js` |
| `claim:moduleBuilt` | `systems/claims.js` | — |
| `claim:raidRepelled` | `systems/claims.js` | — |
| `claim:raidWarning` | `systems/claims.js` | `audio/audioSystem.js` |
| `claim:receipt` | `systems/claims.js` | — |
| `claim:sensorPostRumor` | `systems/claims.js` | `systems/world.js` |
| `claim:specialized` | `systems/claims.js` | — |
| `claim:trophyHeadGranted` | `systems/claims.js` | — |
| `claims:migrated` | `systems/claims.js` | — |
| `cloak:ambush` | `systems/cloak.js` | — |
| `cloak:burned` | `systems/cloak.js` | `audio/audioSystem.js` |
| `cloak:dropped` | `systems/cloak.js` | `audio/audioSystem.js`, `render/authoredMotion.js`, `render/shipMicroMotion.js` |
| `cloak:engaged` | `systems/cloak.js` | `render/authoredMotion.js`, `render/shipMicroMotion.js`, `systems/fields.js`, `systems/gamepad.js`, `systems/onboarding.js` |
| `cloak:faded` | `systems/aiPorts.js` | `audio/audioSystem.js` |
| `cloak:vanished` | `systems/cloak.js` | — |
| `coldburnRey:playerDelivered` | `systems/missions.js` | — |
| `coldburnRey:raceSettled` | `systems/coldburnRey.js` | — |
| `collector:absorbed` | `matter/collectorKnot.js` | — |
| `collector:freed` | `matter/collectorKnot.js` | — |
| `collector:lost` | `matter/collectorKnot.js` | — |
| `collector:released` | `matter/collectorKnot.js` | — |
| `collector:snagged` | `matter/collectorKnot.js` | — |
| `collision:tearOff` | `systems/hullFracture.js` | `render/vfx.js` |
| `combat:actionCancelled` | `combat/actions.js` | — |
| `combat:actionCompleted` | `combat/actions.js` | — |
| `combat:actionPhase` | `combat/actions.js` | — |
| `combat:actionRejected` | `combat/actions.js` | `ui/toasts.js` |
| `combat:actionStarted` | `combat/actions.js` | `systems/presentationOrchestrator.js`, `systems/scenarioRuntime.js` |
| `combat:aftermathChoices` | `systems/combatOutcome.js` ×3 | `ui/aftermathChoicePrompt.js` |
| `combat:aftermathChoose` | `ui/aftermathChoicePrompt.js` | `systems/combatOutcome.js` |
| `combat:aftermathChosen` | `systems/combatOutcome.js` | `ui/aftermathChoicePrompt.js` |
| `combat:bankShot` | — | `render/vfx.js` |
| `combat:baseDestroyed` | `systems/combat.js` | `systems/economy.js`, `systems/gamepad.js` |
| `combat:beamStop` | `systems/swarmFortifyEffects.js`, `systems/weapons.js` ×2 | `audio/audioSystem.js`, `render/asteroidMotionPresentation.js`, `render/vfx.js` |
| `combat:bounceContinued` | `combat/attackHit.js` | `render/vfx.js`, `systems/presentationOrchestrator.js` |
| `combat:chainKill` | — | `systems/killReplay.js` |
| `combat:collisionConsequence` | `systems/collisionConsequences.js` | `render/vfx.js`, `runtime/laneSimulationService.js`, `systems/economy.js`, `systems/fields.js`, `systems/gamepad.js`, `systems/lawSecurity.js`, `systems/ships.js`, `systems/survivalAnnounce.js`, `systems/survivalRecords.js`, `systems/swarmLegendaries.js`, `ui/swarmTeaching.js` |
| `combat:collisionDebris` | `systems/collisionConsequences.js` | `render/vfx.js` |
| `combat:crushed` | `systems/collisionConsequences.js` | `audio/audioSystem.js`, `render/vfx.js`, `systems/swarmJuice.js` |
| `combat:damage` | `combat/damage.js` | `audio/audioSystem.js`, `data/encounters/367-the-salvage-tail.js`, `data/encounters/8305-countersign.js`, `render/asteroidMotionPresentation.js`, `render/authoredMotion.js`, `render/camera.js`, `render/feel.js`, `render/shipMicroMotion.js`, `render/vfx.js` ×2, `runtime/laneSimulationService.js`, `systems/achievements.js`, `systems/aiEncounter.js`, `systems/asteroidSites.js`, `systems/cloak.js`, `systems/collisionConsequences.js`, `systems/combatOutcome.js`, `systems/cruise.js`, `systems/difficultyDirector.js`, `systems/encounterDirector.js`, `systems/environmentalMachinery.js`, `systems/factionPresence.js`, `systems/gamepad.js`, `systems/heat.js`, `systems/killReplay.js`, `systems/lawSecurity.js`, `systems/missions.js` ×2, `systems/npcJobsRuntime.js` ×2, `systems/onboarding.js` ×3, `systems/presentationOrchestrator.js`, `systems/routeFollower.js`, `systems/salvageActions.js`, `systems/scenarioRuntime.js`, `systems/ships.js`, `systems/special500HullLog.js`, `systems/stationBroadcast.js`, `systems/survivalResults.js`, `systems/survivalRun.js`, `systems/survivalWave.js`, `systems/swarmArena.js`, `systems/swarmElites.js` ×3, `systems/swarmJuice.js`, `systems/titles.js`, `systems/traffic.js`, `systems/volatileExposure.js`, `systems/world.js` ×2, `ui/alerts.js` |
| `combat:emp` | `combat/damage.js` | — |
| `combat:fire` | `data/encounters/8305-countersign.js`, `systems/combat.js`, `systems/impulseCharges.js`, `systems/swarmFortifyEffects.js` ×2, `systems/weapons.js` ×4 | `audio/audioSystem.js`, `data/stationBubbles.js`, `render/farPlaneLife.js`, `render/shipMicroMotion.js`, `render/vfx.js`, `runtime/laneSimulationService.js`, `systems/asteroidSites.js`, `systems/cloak.js`, `systems/cruise.js`, `systems/gamepad.js`, `systems/lawSecurity.js`, `systems/missions.js`, `systems/presentationOrchestrator.js`, `systems/story.js`, `systems/survivalResults.js`, `systems/traffic.js`, `systems/world.js` |
| `combat:hit` | `systems/salvageActions.js` ×2 | `render/farPlaneLife.js`, `systems/routeFollower.js`, `systems/story.js` |
| `combat:hitAsset` | `systems/wingmen.js` | `systems/automation.js` |
| `combat:hitstunImpulse` | — | `systems/rubberneckers.js`, `systems/scramblePlant.js` |
| `combat:hullImpact` | `systems/plants/pl68Leftovers.js` | — |
| `combat:hullRepair` | `combat/kernel.js` | — |
| `combat:kill` | `systems/world.js` | `systems/factionPresence.js` |
| `combat:lockChanged` | — | `systems/onboarding.js`, `systems/world.js`, `ui/alerts.js` |
| `combat:lockSourceChanged` | — | `ui/alerts.js` |
| `combat:outcome` | `systems/combatOutcome.js` | `ui/aftermathChoicePrompt.js` |
| `combat:outcomeConsequence` | `systems/combatOutcome.js` | — |
| `combat:ploughKill` | `combat/ploughFlight.js` | — |
| `combat:repairSubsystem` | `systems/npcJobsRuntime.js` ×2 | `combat/kernel.js` |
| `combat:requestAction` | — | `combat/kernel.js` |
| `combat:routeDamage` | `systems/bombs.js`, `systems/capitalBossEncounters.js`, `systems/drill.js`, `systems/foldAberrant.js`, `systems/hullBurst.js`, `systems/impulseCharges.js`, `systems/mines.js`, `systems/missionObjectiveOps.js`, `systems/theBolus.js`, `systems/tumbleStates.js` | `combat/kernel.js`, `systems/routeFollower.js` |
| `combat:shattered` | `systems/hullFracture.js` | `render/feel.js`, `render/vfx.js` |
| `combat:shipjackPulse` | `combat/kernel.js` | — |
| `combat:shipjackShutdown` | `combat/kernel.js` | — |
| `combat:shockwavePass` | — | `render/asteroidMotionPresentation.js`, `render/vfx.js` |
| `combat:shove` | — | `audio/audioSystem.js` |
| `combat:statusApplied` | `combat/statuses.js` | `audio/bombAudio.js`, `render/feel.js`, `render/vfx.js`, `systems/runSession.js`, `systems/survivalResults.js`, `ui/stuntCallout.js` |
| `combat:statusExpired` | `combat/statuses.js`, `systems/bombs.js` | `audio/bombAudio.js`, `render/feel.js`, `systems/tumbleStates.js`, `ui/stuntCallout.js` |
| `combat:subsystemDisabled` | — | `systems/combatOutcome.js`, `systems/encounterDirector.js`, `systems/factionPresence.js`, `systems/npcJobsRuntime.js`, `systems/presentationOrchestrator.js`, `systems/surrenderRecovery.js`, `systems/tumbleStates.js`, `systems/wingMorale.js`, `ui/alerts.js` |
| `combat:subsystemEnabled` | `combat/latchRepair.js` | `render/shipMicroMotion.js`, `systems/factionPresence.js`, `systems/npcJobsRuntime.js`, `systems/presentationOrchestrator.js`, `systems/surrenderRecovery.js`, `ui/alerts.js` |
| `combat:surrendered` | — | `systems/combatOutcome.js`, `systems/surrenderRecovery.js` |
| `combat:thrownWreck` | `systems/deedRecord.js` | — |
| `combat:tumbleRake` | `systems/tumbleStates.js` | — |
| `combat:tumbled` | `systems/tumbleStates.js` | `render/shipMicroMotion.js`, `render/vfx.js`, `systems/fields.js`, `systems/missions.js`, `systems/tetherGameplay.js` |
| `combat:warded` | `combat/damage.js` | `audio/audioSystem.js` |
| `combat:weakPointHit` | `combat/damage.js`, `systems/combat.js` | `render/vfx.js` |
| `comms:log` | `data/boundaryField.js`, `data/curlField.js`, `data/encounters/344-opening-hauler-raid.js` ×3, `data/encounters/350-the-long-tail.js` ×3, `data/encounters/351-the-chord.js` ×2, `data/encounters/352-the-slot.js` ×2, `data/encounters/353-the-wake.js` ×3, `data/encounters/354-the-sweep.js` ×3, `data/encounters/355-the-winnow-throw.js` ×4, `data/encounters/356-the-surge-line.js` ×4, `data/encounters/357-the-handoff.js` ×6, `data/encounters/358-the-press-camp.js` ×6, `data/encounters/362-the-salvage-watch.js`, `data/encounters/367-the-salvage-tail.js`, `data/encounters/700-the-weighing.js` ×2, `data/encounters/701-spine-break.js` ×4, `data/encounters/702-the-swap.js` ×3, `data/encounters/703-too-perfect-pack.js` ×2, `data/encounters/704-claim-jump.js` ×2, `data/encounters/705-the-nest.js` ×5, `data/laneField.js` ×2, `data/velocityPlane.js`, `features/derelictExpedition/runtime.js`, `features/industrialDisasters/presentation.js`, `features/salvageOutfits/index.js`, `systems/aftermathWrecks.js`, `systems/alienEcology.js` ×31, `systems/alphabet.js`, `systems/asteroidSites.js`, `systems/automation.js`, `systems/borrowedSun.js`, `systems/contractClauses.js`, `systems/docket.js` ×2, `systems/economy.js`, `systems/encounterDirector.js`, `systems/encounterScripts.js` ×3, `systems/faction_archive.js` ×5, `systems/faction_choir.js` ×23, `systems/faction_concord.js`, `systems/faction_frontier.js` ×10, `systems/faction_fulfillment.js` ×8, `systems/faction_helix.js` ×3, `systems/faction_meridian.js` ×2, `systems/faction_pitborn.js` ×7, `systems/faction_understory.js` ×7, `systems/faction_vael.js` ×7, `systems/faction_verge.js` ×8, `systems/factions.js`, `systems/foldAberrant.js`, `systems/impoundGrudge.js`, `systems/lamplighter.js`, `systems/lineHeads.js`, `systems/machineWork.js`, `systems/massSignature.js` ×3, `systems/missionObjectiveOps.js`, `systems/morrow.js`, `systems/nestVisit.js` ×2, `systems/patrolBait.js`, `systems/plants/pl216BlueMinute.js`, `systems/precursorMachines.js` ×32, `systems/quill.js`, `systems/rubric.js`, `systems/salvage.js` ×5, `systems/shipjack.js`, `systems/special500CollectiveHours.js`, `systems/special500Confessional.js` ×2, `systems/special500DeathBell.js`, `systems/special500Director.js`, `systems/special500DockLedger.js` ×5, `systems/special500ForgeKaraoke.js`, `systems/special500HullLog.js` ×2, `systems/special500Invoice.js` ×3, `systems/special500PortraitBuoys.js`, `systems/special500Question.js`, `systems/special500Sommelier.js` ×3, `systems/stationContacts.js`, `systems/towlineTable.js`, `systems/uniqueWrecks.js`, `systems/vesper.js`, `systems/wingmen.js` ×3, `systems/worldClock.js`, `systems/worldPressure.js` ×2, `world/motionFossil.js`, `world/playerHullEcho.js` ×3, `world/vestaWinnowRecovery.js` ×3 | `ui/floatingText.js` |
| `comms:message` | `systems/ceresAnchorWinching.js`, `systems/ceresNinthMouth.js`, `systems/ceresWorkfleetStagecraft.js`, `systems/economy.js`, `systems/precursorMachines.js`, `systems/trafficRoleOps.js` ×3 | — |
| `comms:popup` | `missions/cinderReceivingScene.js`, `missions/compostArrivalScene.js`, `missions/furnaceArrivalScene.js`, `missions/furnaceCapstan.js` ×2, `missions/furnaceCasingReturn.js`, `missions/furnaceReceivingLane.js`, `missions/furnaceWorksiteRuntime.js`, `missions/lanternWardConversation.js` ×2, `missions/starterWaspRoute.js`, `missions/starterWorkday.js`, `missions/weighingWorksite.js`, `systems/alienEcology.js` ×2, `systems/bellhop.js`, `systems/bouncer.js` ×7, `systems/careerContracts.js` ×3, `systems/coldburnRey.js`, `systems/crew.js` ×19, `systems/factionPresence.js` ×4, `systems/furnaceIntake.js` ×2, `systems/gateThreeWeir.js` ×2, `systems/gravedigger.js`, `systems/heat.js`, `systems/holdfast.js`, `systems/impoundGrudge.js`, `systems/kesslerScale.js` ×3, `systems/lamplighter.js`, `systems/mail.js`, `systems/memorialThief.js`, `systems/missionObjectiveOps.js` ×5, `systems/missionSpawningOps.js` ×8, `systems/missionStoryOps.js` ×32, `systems/missions.js` ×5, `systems/moistureLoss.js`, `systems/mop.js`, `systems/onboarding.js` ×3, `systems/plants/afterHoursCoach.js`, `systems/plants/anselsDish.js`, `systems/plants/borrowedBoost.js`, `systems/plants/borrowedLadder.js`, `systems/plants/brokenTollPlant.js`, `systems/plants/busDoesntMove.js` ×2, `systems/plants/carriedWord.js` ×2, `systems/plants/chalkSeat.js`, `systems/plants/chasedThiefPlant.js`, `systems/plants/coatRack.js`, `systems/plants/coffeeHatch.js`, `systems/plants/convoyGodmother.js`, `systems/plants/coveredWindow.js`, `systems/plants/darkStretchPlant.js`, `systems/plants/deadStickPlant.js`, `systems/plants/doorstop.js` ×4, `systems/plants/ducklings.js`, `systems/plants/dutchAfterYou.js`, `systems/plants/farBerth.js`, `systems/plants/farePool.js`, `systems/plants/firstLight.js`, `systems/plants/glassPays.js`, `systems/plants/goodPatch.js`, `systems/plants/goodWord.js`, `systems/plants/gullDrone.js`, `systems/plants/kidMechanic.js`, `systems/plants/kindChecker.js`, `systems/plants/lanternLoan.js`, `systems/plants/litter.js`, `systems/plants/looseBolts.js`, `systems/plants/magpieReads.js`, `systems/plants/measuringHullPlant.js`, `systems/plants/mercies/pl269KindnessLocker.js`, `systems/plants/mercies/pl270StashedMedal.js` ×2, `systems/plants/mercies/pl271MapInTheLid.js` ×3, `systems/plants/mercies/pl272ForwardBeacon.js` ×3, `systems/plants/mercies/pl364KindnessLedger.js` ×2, `systems/plants/mercies/pl365LampGarden.js` ×3, `systems/plants/mercies/pl366RegistryHatch.js` ×3, `systems/plants/mercies/pl367LingeringLift.js` ×3, `systems/plants/mercies/pl368ThankYouSlate.js` ×3, `systems/plants/mercies/pl369LastAllowance.js` ×5, `systems/plants/mercies/pl370HousewarmingPart.js` ×2, `systems/plants/mercies/pl371LaneTithe.js` ×2, `systems/plants/mercies/pl372WreckersCourtesy.js` ×2, `systems/plants/mercies/pl373HearthLamp.js` ×2, `systems/plants/mistaken.js`, `systems/plants/movingHousePlant.js`, `systems/plants/nightBell.js`, `systems/plants/orphanWreck.js` ×2, `systems/plants/otherSide.js` ×2, `systems/plants/overtimeMug.js`, `systems/plants/ownFaultPlant.js`, `systems/plants/paperTrail.js` ×2, `systems/plants/pipsCounts.js`, `systems/plants/pl02FenderBender.js` ×2, `systems/plants/pl07Witness.js`, `systems/plants/pl104Inventory.js`, `systems/plants/pl105Standoff.js`, `systems/plants/pl106PartsSled.js`, `systems/plants/pl107EmptySlot.js`, `systems/plants/pl124ParkedLight.js` ×2, `systems/plants/pl125UnderPaint.js` ×2, `systems/plants/pl126KeepingIt.js` ×2, `systems/plants/pl128TheSurge.js`, `systems/plants/pl129SomebodysCrate.js`, `systems/plants/pl130TheStamp.js`, `systems/plants/pl146FirstCaller.js`, `systems/plants/pl147FirstPart.js`, `systems/plants/pl148TheCount.js` ×2, `systems/plants/pl149SeedlingLean.js`, `systems/plants/pl150ItsSpot.js`, `systems/plants/pl151NoPapers.js` ×2, `systems/plants/pl152TheTally.js` ×2, `systems/plants/pl153TheMinute.js`, `systems/plants/pl15BoxSeat.js`, `systems/plants/pl171RattleInB.js`, `systems/plants/pl172ShadeMarket.js`, `systems/plants/pl175First.js` ×2, `systems/plants/pl178SlingshotHour.js`, `systems/plants/pl179KesslersNumber.js`, `systems/plants/pl180ChalkThief.js`, `systems/plants/pl181HotCargo.js`, `systems/plants/pl182FlagTruce.js`, `systems/plants/pl183TheWeather.js`, `systems/plants/pl190DroneRange.js`, `systems/plants/pl192AgainMaybe.js`, `systems/plants/pl193OneShort.js`, `systems/plants/pl195FixedX.js`, `systems/plants/pl196MirrorRock.js` ×2, `systems/plants/pl199TheJug.js`, `systems/plants/pl200TwoTaps.js`, `systems/plants/pl201OddQueue.js`, `systems/plants/pl203TheTour.js`, `systems/plants/pl204TheHook.js`, `systems/plants/pl214PyrrhaBox.js` ×2, `systems/plants/pl215SomebodysStall.js` ×2, `systems/plants/pl216BlueMinute.js`, `systems/plants/pl231MarshsLine.js`, `systems/plants/pl232TheValidInstruction.js` ×2, `systems/plants/pl233TheFreshMark.js`, `systems/plants/pl247TheScandal.js` ×2, `systems/plants/pl252RegularsHour.js` ×2, `systems/plants/pl253WallDent.js` ×2, `systems/plants/pl257GutterRun.js`, `systems/plants/pl259SpareAndShare.js` ×2, `systems/plants/pl260FiftiethVisit.js`, `systems/plants/pl261OpenTank.js`, `systems/plants/pl262GatheredPile.js`, `systems/plants/pl267QueuePass.js`, `systems/plants/pl333NoQuestionsShelf.js`, `systems/plants/pl334WindBreakChain.js`, `systems/plants/pl335DawnLine.js`, `systems/plants/pl336LampKeeper.js`, `systems/plants/pl337HonorUrn.js`, `systems/plants/pl338TowPost.js`, `systems/plants/pl339SignalMirror.js`, `systems/plants/pl340EchoCount.js`, `systems/plants/pl341RestringBuoys.js`, `systems/plants/pl342BleedVent.js`, `systems/plants/pl343LiftBell.js`, `systems/plants/pl344NeedsList.js`, `systems/plants/pl345KettleWindow.js`, `systems/plants/pl346FixedRope.js`, `systems/plants/pl347SmallHullDrum.js`, `systems/plants/pl348SeamKitchen.js`, `systems/plants/pl349MercyTug.js`, `systems/plants/pl350KeyWall.js`, `systems/plants/pl351SamplePad.js`, `systems/plants/pl352ChalkedName.js`, `systems/plants/pl353CleanStamp.js`, `systems/plants/pl354GoodHullRate.js`, `systems/plants/pl355TheUnit.js` ×2, `systems/plants/pl356ParadeBerth.js`, `systems/plants/pl357WarmGrid.js` ×2, `systems/plants/pl358ApprenticesReturn.js` ×4, `systems/plants/pl359EscortsGift.js` ×3, `systems/plants/pl360RainCheck.js` ×4, `systems/plants/pl361SecondStart.js` ×2, `systems/plants/pl362NameOnPlate.js` ×2, `systems/plants/pl363FamilyRate.js` ×2, `systems/plants/pl62TheJanitor.js`, `systems/plants/pl69KilnsTip.js` ×2, `systems/plants/ratRun.js`, `systems/plants/redAtHome.js`, `systems/plants/redMinute.js`, `systems/plants/rescueDividend.js`, `systems/plants/sameTimeTomorrowPlant.js`, `systems/plants/secondChair.js`, `systems/plants/sennaReads.js`, `systems/plants/shadowPilotPlant.js`, `systems/plants/sharedCab.js`, `systems/plants/someonesCourse.js`, `systems/plants/spareBed.js`, `systems/plants/stillEvenPlant.js`, `systems/plants/sweepingLine.js`, `systems/plants/theArch.js`, `systems/plants/theBrightOne.js`, `systems/plants/theOldTrail.js`, `systems/plants/theOtherName.js` ×2, `systems/plants/theSampler.js`, `systems/plants/theWindowThatDoesnt.js`, `systems/plants/threeCount.js`, `systems/plants/tickingCratePlant.js`, `systems/plants/tipJar.js`, `systems/plants/tipLine.js`, `systems/plants/twoNames.js`, `systems/plants/twoRopes.js`, `systems/plants/umbrellaCrane.js`, `systems/plants/walkingLunch.js`, `systems/plants/weldersSparksPlant.js`, `systems/plants/windowWarmer.js`, `systems/plants/witness.js`, `systems/plants/yourBerth.js` ×2, `systems/plants/yourWake.js`, `systems/quill.js`, `systems/receipt.js` ×3, `systems/rookBooth.js` ×2, `systems/scenarioRuntime.js`, `systems/shepherd12.js`, `systems/slateColumn.js` ×3, `systems/special500Director.js`, `systems/special500Invoice.js`, `systems/special500Question.js`, `systems/special500ReadEverything.js`, `systems/story.js` ×3, `systems/tallyho.js` ×3, `systems/tare.js`, `systems/traffic.js`, `systems/wexTicket.js`, `systems/worldClock.js`, `systems/worldEvents/kit.js`, `ui/station/screens/bar.js` | `audio/audioSystem.js`, `ui/screens/codex.js` |
| `concord:clampAttached` | `systems/faction_concord.js` | — |
| `concord:clampReleased` | `systems/faction_concord.js` | — |
| `concord:formationLocked` | `systems/faction_concord.js` | — |
| `concord:formationReformed` | `systems/faction_concord.js` | — |
| `conflict:flip` | `systems/factions.js` | `systems/factionPresence.js`, `systems/gateControlDirector.js`, `systems/sectorSim.js`, `systems/story.js` |
| `conflict:frontAction` | `systems/factions.js` | — |
| `conflict:warDeclared` | `systems/factions.js` | — |
| `contactHail:availability` | `systems/scanner.js` ×2 | — |
| `contactHail:cancel` | `ui/contactHailPrompt.js` | `systems/scanner.js` |
| `contactHail:choice` | `ui/commsRadial.js`, `ui/contactHailPrompt.js` | `systems/scanner.js`, `systems/special500Question.js` |
| `contactHail:clear` | `systems/scanner.js` ×6 | — |
| `contactHail:handoff` | `systems/scanner.js` | — |
| `contactHail:offer` | `systems/scanner.js` ×3 | — |
| `contactHail:request` | `ui/commsRadial.js`, `ui/contactHailPrompt.js` | `systems/scanner.js`, `systems/special500Question.js` |
| `contactHail:response` | `systems/scanner.js` ×3 | `systems/traffic.js` |
| `contraband:bribe` | `systems/encounterScripts.js` | `systems/economy.js` |
| `contraband:scanned` | `systems/economy.js` | `systems/encounterDirector.js`, `systems/factions.js`, `systems/heat.js`, `systems/lawSecurity.js` ×2, `ui/customsPrompt.js` |
| `contract:clauseBroken` | `systems/contractClauses.js` | `systems/missions.js` |
| `contract:clauseHonored` | `systems/contractClauses.js`, `systems/missions.js` | `systems/contractClauses.js` |
| `contract:clauseSettledKill` | `systems/contractClauses.js` | `systems/missions.js` |
| `convoyRaid:command` | `features/convoyRaid/interactions.js` | — |
| `countermeasure:denied` | `systems/countermeasures.js` | — |
| `countermeasure:deployed` | `systems/countermeasures.js` | `render/shipMicroMotion.js`, `runtime/laneSimulationService.js` |
| `counterplay:encountered` | `ai/counterplay/adventure.js` | `ui/toasts.js` |
| `counterweightCircuit:action` | `features/counterweightCircuit/prompts.js` | — |
| `counterweightCircuit:attemptStarted` | `features/counterweightCircuit/runtime.js` | — |
| `counterweightCircuit:close` | `features/counterweightCircuit/runtime.js` | `ui/screens/missionLog.js` |
| `counterweightCircuit:discovered` | `features/counterweightCircuit/runtime.js` | — |
| `counterweightCircuit:offer` | `features/counterweightCircuit/runtime.js` | — |
| `counterweightCircuit:view` | `features/counterweightCircuit/runtime.js` | `ui/screens/missionLog.js` |
| `craft:cancelled` | `systems/crafting.js` | — |
| `craft:complete` | `systems/crafting.js` ×2 | `runtime/laneSimulationService.js`, `ui/station/screens/industry.js` |
| `craft:queueChanged` | `systems/crafting.js` ×4 | `render/authoredMotion.js`, `systems/onboarding.js`, `ui/station/screens/industry.js` |
| `credits:changed` | `systems/economy.js` ×4 | `audio/audioSystem.js` |
| `crew:decide` | `ui/crewPrompt.js` | `systems/crew.js` |
| `crew:decisionOffer` | `systems/crew.js` | `ui/crewPrompt.js` |
| `crew:decline` | `ui/crewPrompt.js` | `systems/crew.js` |
| `crew:demandSettled` | `systems/crew.js` | — |
| `crew:hire` | `ui/crewPrompt.js` | `systems/crew.js` |
| `crew:hireDenied` | `systems/crew.js` ×2 | — |
| `crew:hired` | `systems/crew.js` | — |
| `crew:injured` | `systems/crew.js` | — |
| `crew:lost` | `systems/crew.js` | — |
| `crew:loyalty` | `systems/crew.js` | — |
| `crew:promoted` | `systems/crew.js` | — |
| `crew:quit` | `systems/crew.js` | — |
| `crew:recruitOffer` | `systems/crew.js` | `ui/crewPrompt.js` |
| `crew:salvage` | `systems/crew.js` | — |
| `crew:strike` | `systems/crew.js` | — |
| `crew:strikeSettled` | `systems/crew.js` | — |
| `crew:wagesPaid` | `systems/crew.js` | — |
| `cruise:charging` | `systems/cruise.js` | `render/vfx.js`, `systems/presentationOrchestrator.js` |
| `cruise:dropped` | `systems/cruise.js` | `audio/audioSystem.js`, `render/authoredMotion.js`, `render/vfx.js`, `systems/presentationOrchestrator.js` |
| `cruise:engaged` | `systems/cruise.js` | `audio/audioSystem.js`, `render/vfx.js`, `systems/presentationOrchestrator.js` |
| `cruise:snareRequest` | `systems/encounterScripts.js` | `render/authoredMotion.js`, `systems/cruise.js` |
| `cruise:snared` | `systems/cruise.js` | `audio/audioSystem.js` |
| `cruise:wrestleEscaped` | `systems/cruise.js` | — |
| `cruise:wrestleStarted` | `systems/cruise.js` | — |
| `custody:aftermathChanged` | — | `systems/combatOutcome.js` |
| `custody:aftermathSettled` | — | `systems/aftermathWrecks.js` |
| `customs:breakScan` | `systems/encounterScripts.js` | `render/authoredMotion.js` |
| `customs:massSlipFiled` | — | `systems/economyContracts.js` |
| `customs:scanAborted` | — | `ui/customsPrompt.js` |
| `customs:scanWaived` | — | `ui/customsPrompt.js` |
| `customs:submit` | `systems/encounterScripts.js` | `render/authoredMotion.js`, `systems/lawSecurity.js` |
| `customs:trustMarked` | — | `ui/customsPrompt.js` |
| `customs:weirBolt` | — | `systems/economy.js`, `systems/heat.js` |
| `danger:miningNoise` | `systems/mining.js` | `audio/audioSystem.js` |
| `day:tick` | `core/coreSystem.js` | `systems/crew.js`, `systems/custodyConsequences.js`, `systems/economy.js`, `systems/encounterDirector.js`, `systems/factions.js`, `systems/impoundLot.js`, `systems/sectorSim.js` |
| `debug:invulnerable` | `ui/screens/crucibleLabControls.js` | `systems/combat.js` |
| `debug:refillPlayer` | `ui/screens/crucibleLabControls.js` | `systems/combat.js` |
| `deniable:fenceBurned` | — | `systems/fenceDesk.js` |
| `deniable:fenceEmboldened` | — | `systems/fenceDesk.js` |
| `deniable:fenceThanked` | `systems/encounterDirector.js` | `systems/fenceDesk.js`, `systems/heat.js` |
| `derby:finished` | `data/encounters/706-breaker-derby.js` | — |
| `derby:slam` | `data/encounters/706-breaker-derby.js` ×2 | — |
| `detonator:detonated` | `systems/impulseCharges.js` | `audio/bombAudio.js`, `render/vfx.js` |
| `detonator:lineFuse` | `systems/impulseCharges.js` | `audio/bombAudio.js`, `render/vfx.js` |
| `difficulty:pinReleased` | `systems/difficultyDirector.js` | `systems/combatOutcome.js` |
| `difficulty:stanceChanged` | `systems/difficultyDirector.js` | — |
| `discovery:chartFiled` | `systems/world.js` | — |
| `discovery:plateUnlocked` | `systems/world.js` ×4 | `audio/audioSystem.js`, `ui/discoveryPlate.js`, `ui/screens/codex.js` |
| `distress:call` | `systems/trafficRoleOps.js` ×2 | `audio/audioSystem.js` |
| `distress:rescued` | `systems/encounterScripts.js` | `systems/factions.js` |
| `dock:attempt` | `testing/bots/adventureRoute.js`, `ui/input.js` | `ui/dockDenyBanner.js` |
| `dock:committed` | `ui/dockStateCommit.js` | `systems/encounterDirector.js`, `systems/special500Confessional.js`, `testing/bots/adventureRoute.js`, `ui/alerts.js` |
| `dock:denied` | `ui/dockDenyBanner.js` | `render/authoredMotion.js` |
| `dock:docked` | `systems/world.js`, `testing/bots/adventureRoute.js`, `ui/input.js` | `audio/audioSystem.js`, `render/authoredMotion.js`, `render/infrastructureMotion.js`, `render/shipMicroMotion.js`, `save/saveSystem.js`, `systems/achievements.js`, `systems/aftermathWrecks.js`, `systems/autoTargetAssist.js`, `systems/combat.js`, `systems/crew.js`, `systems/economy.js`, `systems/economyContracts.js`, `systems/encounterDirector.js`, `systems/factionPresence.js`, `systems/fenceDesk.js`, `systems/flightV3.js`, `systems/impoundLot.js`, `systems/lawSecurity.js` ×2, `systems/mining.js` ×2, `systems/missions.js`, `systems/onboarding.js` ×2, `systems/pirateDisguise.js`, `systems/runSession.js`, `systems/scanner.js`, `systems/shieldPylons.js`, `systems/special500CollectiveHours.js`, `systems/special500DockLedger.js`, `systems/special500ForgeKaraoke.js`, `systems/special500HullLog.js`, `systems/special500Invoice.js`, `systems/stationServices.js`, `systems/story.js`, `systems/world.js` ×2, `ui/cargoConscience.js`, `ui/causeLedger.js`, `ui/comms.js`, `ui/contextWheel.js`, `ui/dockDenyBanner.js`, `ui/impoundPayPrompt.js` ×3, `ui/input.js`, `ui/priceForecast.js`, `ui/promptDeck.js`, `ui/securityReadout.js`, `ui/station/screens/bar.js`, `ui/uiRoot.js`, `ui/watchlistHud.js`, `ui/worldObjectInteraction.js`, `ui/wreckChoicePrompt.js` |
| `dock:launder` | `ui/station/launderService.js` ×2 | `systems/pirateDisguise.js` |
| `dock:range` | `core/physics.js` ×3, `ui/input.js` | `render/authoredMotion.js`, `systems/onboarding.js`, `systems/plants/doorstop.js`, `systems/plants/litter.js`, `systems/plants/paperTrail.js`, `systems/plants/redAtHome.js`, `systems/plants/theOtherName.js`, `systems/plants/twoNames.js`, `systems/plants/witness.js`, `systems/plants/yourBerth.js`, `testing/bots/adventureRoute.js`, `ui/alerts.js`, `ui/input.js` |
| `dock:undocked` | `ui/input.js`, `ui/station/stationApp.js` | `audio/audioSystem.js`, `render/authoredMotion.js`, `render/infrastructureMotion.js`, `render/shipMicroMotion.js`, `render/vfx.js`, `save/saveSystem.js`, `systems/combat.js`, `systems/economy.js`, `systems/economyContracts.js`, `systems/factionPresence.js`, `systems/missions.js`, `systems/moralTrap.js`, `systems/onboarding.js`, `systems/pirateDisguise.js`, `systems/presentationAdapters.js`, `systems/scenarioRuntime.js`, `systems/special500Sommelier.js`, `systems/stationServices.js`, `systems/wingmen.js`, `systems/world.js`, `ui/comms.js`, `ui/impoundPayPrompt.js` ×3, `ui/moralTrapPrompt.js`, `ui/uiRoot.js`, `ui/wreckChoicePrompt.js` |
| `docket:delivered` | `systems/docket.js` | — |
| `docket:met` | `systems/docket.js` ×2 | — |
| `docket:voice` | `systems/docket.js` | — |
| `drift:claimContested` | `systems/faction_drift.js` | — |
| `drift:claimLifted` | `systems/faction_drift.js` | — |
| `drift:claimStaked` | `systems/faction_drift.js` | — |
| `drill:approachCancelled` | `systems/tetherGameplay.js` | `ui/uiRoot.js` |
| `drill:approachCompleted` | `systems/tetherGameplay.js`, `ui/sandbox/sandboxSetup.js` | `ui/uiRoot.js` |
| `drill:approachRequested` | `ui/fieldBuild/fieldBuildMode.js`, `ui/input.js` ×2 | `systems/tetherGameplay.js` |
| `drill:approachStarted` | `systems/tetherGameplay.js`, `ui/sandbox/sandboxSetup.js` | `ui/asteroid/asteroidScreen.js`, `ui/uiRoot.js` |
| `drill:backblast` | `systems/drill.js` | `systems/missions.js`, `ui/asteroid/asteroidScreen.js` |
| `drill:beginRejected` | `systems/input.js` | `ui/asteroid/asteroidScreen.js` |
| `drill:break` | `systems/asteroidSites.js`, `systems/drill.js` ×4 | `audio/audioSystem.js`, `render/authoredMotion.js`, `systems/asteroidSites.js`, `systems/missions.js`, `systems/presentationOrchestrator.js`, `ui/asteroid/asteroidScreen.js` |
| `drill:cargoFull` | `systems/drill.js` ×2 | `audio/audioSystem.js`, `systems/presentationOrchestrator.js`, `ui/asteroid/asteroidScreen.js` |
| `drill:caveIn` | `systems/drill.js` | `audio/audioSystem.js`, `systems/asteroidSites.js`, `ui/asteroid/asteroidScreen.js` |
| `drill:chargeArm` | `systems/drill.js` ×3 | — |
| `drill:chargeBlast` | `systems/drill.js` | `audio/audioSystem.js`, `systems/asteroidSites.js`, `ui/asteroid/asteroidScreen.js` |
| `drill:chargePlanted` | `systems/drill.js` | `audio/audioSystem.js`, `systems/asteroidSites.js`, `ui/asteroid/asteroidScreen.js` |
| `drill:chargeTick` | `systems/drill.js` | `audio/audioSystem.js` |
| `drill:end` | `systems/drill.js` | `audio/audioSystem.js`, `render/authoredMotion.js`, `systems/asteroidSites.js`, `systems/faction_pitborn.js`, `systems/presentationOrchestrator.js` |
| `drill:fill` | `systems/asteroidSites.js` | `audio/audioSystem.js`, `ui/asteroid/asteroidScreen.js` |
| `drill:gasHit` | `systems/drill.js` ×2 | `audio/audioSystem.js`, `systems/missions.js`, `systems/presentationOrchestrator.js`, `ui/asteroid/asteroidScreen.js` |
| `drill:gasVent` | `systems/drill.js` | `audio/audioSystem.js`, `systems/asteroidSites.js`, `ui/asteroid/asteroidScreen.js` |
| `drill:retry` | `systems/drill.js` | `systems/presentationOrchestrator.js` |
| `drill:rockCreak` | `systems/drill.js` | `audio/audioSystem.js`, `ui/asteroid/asteroidScreen.js` |
| `drill:rockDepleted` | `systems/drill.js` ×4 | `audio/audioSystem.js`, `ui/asteroid/asteroidScreen.js` |
| `drill:scanPulse` | `systems/drill.js` | `audio/audioSystem.js`, `systems/asteroidSites.js`, `systems/presentationOrchestrator.js`, `ui/asteroid/asteroidScreen.js` |
| `drill:spark` | `systems/drill.js` | `audio/audioSystem.js`, `systems/presentationOrchestrator.js`, `ui/asteroid/asteroidScreen.js` |
| `drill:start` | `systems/drill.js` | `audio/audioSystem.js`, `render/authoredMotion.js`, `systems/asteroidSites.js`, `systems/onboarding.js`, `systems/presentationOrchestrator.js`, `ui/asteroid/asteroidScreen.js` |
| `drill:warn` | `systems/drill.js` ×12 | `audio/audioSystem.js`, `systems/presentationOrchestrator.js`, `ui/asteroid/asteroidRenderer3d.js`, `ui/asteroid/asteroidScreen.js` |
| `drill:yield` | `systems/drill.js` ×2 | `audio/audioSystem.js`, `systems/missions.js` ×2, `systems/presentationOrchestrator.js`, `ui/asteroid/asteroidScreen.js` |
| `drone:grindStart` | `systems/automation.js` | `render/authoredMotion.js` |
| `drone:grindStop` | — | `render/authoredMotion.js` |
| `dyingHull:begin` | `systems/dyingHull.js` | `render/vfx.js` |
| `dyingHull:lost` | `systems/dyingHull.js` ×2 | `render/vfx.js` |
| `dyingHull:ruptured` | `systems/dyingHull.js` | `render/vfx.js` |
| `ecology:claimCrew` | `systems/alienEcology.js` | — |
| `ecology:coherence` | `systems/alienEcology.js` | — |
| `ecology:collar` | `systems/alienEcology.js` | — |
| `ecology:evidence` | `systems/precursorMachines.js` ×6, `world/motionFossil.js`, `world/veilRayNursery.js` | `systems/world.js` |
| `ecology:factionOutcome` | `systems/economy.js` ×2 | `systems/world.js` |
| `ecology:fossilRecorded` | `world/motionFossil.js` | — |
| `ecology:fossilSettled` | `world/motionFossil.js` | — |
| `ecology:quarantinePulse` | `systems/precursorMachines.js` | `systems/world.js` |
| `ecology:relayPulse` | `systems/alienEcology.js` | `audio/audioSystem.js` |
| `ecology:setpiece` | `systems/alienEcology.js` ×3 | — |
| `economy:applyTradePressure` | `systems/automation.js` ×3, `systems/claims.js`, `systems/encounterDirector.js` ×2, `systems/lossLedger.js`, `systems/scavengerOccupationSwitch.js`, `systems/sectorSim.js`, `systems/trafficCausalChainOps.js`, `systems/trafficRecoveryOps.js` | `systems/economy.js` |
| `economy:auditorTally` | `systems/economy.js` | — |
| `economy:automationIntake` | `systems/economy.js` | — |
| `economy:cargoKillOpportunity` | `systems/economy.js` | `systems/missions.js` |
| `economy:chargeCredits` | `data/encounters/1206-the-fire-sale.js`, `data/encounters/1208-the-vetting.js`, `data/encounters/1212-the-clean-sheet.js`, `features/breakwaterSpur/services.js`, `features/salvageTender/services.js`, `features/shipbreakingYard/runtime.js`, `shipjack/fleetOperations.js`, `shipjack/yardOperations.js` ×4, `systems/asteroidSites.js` ×2, `systems/automation.js` ×5, `systems/beacons.js`, `systems/beamRepairResources.js`, `systems/bombs.js` ×4, `systems/borrowedSun.js` ×2, `systems/claims.js` ×4, `systems/combat.js`, `systems/crew.js` ×4, `systems/drill.js`, `systems/economy.js`, `systems/eighthBellRuntime.js`, `systems/encounterDirector.js`, `systems/faction_archive.js`, `systems/faction_choir.js`, `systems/faction_helix.js`, `systems/faction_meridian.js`, `systems/faction_pitborn.js`, `systems/faction_understory.js` ×2, `systems/faction_vael.js` ×2, `systems/faction_verge.js` ×4, `systems/factions.js`, `systems/fenceDesk.js`, `systems/gateControlDirector.js`, `systems/gateThreeWeir.js` ×4, `systems/gravedigger.js`, `systems/impoundGrudge.js` ×2, `systems/longBerth.js`, `systems/manifestGame.js`, `systems/missions.js` ×3, `systems/npcJobsRuntime.js` ×2, `systems/pirateParley.js`, `systems/plants/jobBorrowedAccordingToYou.js`, `systems/plants/jobFreeLunch.js`, `systems/plants/jobSecondOwnerHull.js`, `systems/plants/litter.js`, `systems/plants/pl07Witness.js`, `systems/plants/pl215SomebodysStall.js`, `systems/plants/pl30TheDoorToll.js`, `systems/plants/pl86Itemised.js`, `systems/quill.js` ×3, `systems/runSession.js`, `systems/shieldPylons.js`, `systems/shipjack.js`, `systems/ships.js` ×4, `systems/special500Confessional.js`, `systems/special500Invoice.js` ×2, `systems/special500Sommelier.js` ×2, `systems/tallyho.js`, `systems/traffic.js`, `systems/world.js` ×3 | `systems/economy.js` |
| `economy:coldChainArmed` | `systems/economy.js` | — |
| `economy:coldChainSpoiled` | `systems/economy.js` | — |
| `economy:convoyShareBought` | `systems/economy.js` | — |
| `economy:convoyShareSettled` | `systems/economy.js` ×2 | — |
| `economy:debtEscalated` | `systems/economy.js` | — |
| `economy:demandShift` | `systems/economy.js` | — |
| `economy:eventEnded` | `systems/economy.js` ×2 | — |
| `economy:eventStarted` | `systems/economy.js` ×2 | — |
| `economy:forwardSlipBought` | `systems/economy.js` | — |
| `economy:forwardSlipSettled` | `systems/economy.js` ×2 | — |
| `economy:freightAccepted` | `systems/economy.js` ×2 | `systems/claims.js`, `systems/economyContracts.js`, `systems/missions.js` |
| `economy:grantCredits` | `features/industrialDisasters/runtime.js`, `features/rigWorkshop/jobs.js`, `missions/lanternWardStory.js`, `shipjack/fleetOperations.js` ×2, `shipjack/yardOperations.js` ×2, `systems/alienEcology.js`, `systems/automation.js` ×2, `systems/bellhop.js`, `systems/bombs.js`, `systems/borrowedSun.js`, `systems/cargo.js`, `systems/claims.js` ×2, `systems/combat.js` ×3, `systems/crew.js`, `systems/encounterDirector.js`, `systems/faction_archive.js` ×2, `systems/faction_choir.js` ×5, `systems/faction_frontier.js`, `systems/faction_fulfillment.js`, `systems/faction_helix.js`, `systems/faction_meridian.js`, `systems/faction_pitborn.js` ×2, `systems/faction_understory.js` ×2, `systems/faction_vael.js`, `systems/faction_verge.js`, `systems/fenceDesk.js` ×2, `systems/gateThreeWeir.js` ×2, `systems/gravedigger.js`, `systems/impoundGrudge.js`, `systems/lamplighter.js`, `systems/manifestGame.js`, `systems/mining.js` ×3, `systems/missionStoryOps.js`, `systems/missions.js` ×5, `systems/moralTrap.js`, `systems/npcJobsRuntime.js` ×2, `systems/plants/glassPays.js` ×2, `systems/plants/heistNinthMouthDoor.js`, `systems/plants/heistVanesOwnHull.js` ×2, `systems/plants/heistWarshipPourPlate.js`, `systems/plants/heistWholeString.js`, `systems/plants/jobBellLoad.js`, `systems/plants/jobBorrowedAccordingToYou.js`, `systems/plants/jobColdSideFurnace.js`, `systems/plants/jobFiveMinutesLate.js`, `systems/plants/jobFreeLunch.js`, `systems/plants/jobPlateWithYourName.js`, `systems/plants/jobSecondOwnerHull.js` ×2, `systems/plants/jobVanesFavor.js`, `systems/plants/jobWrongAddress.js`, `systems/plants/pl13NumberStation.js`, `systems/plants/pl14DoNotTilt.js`, `systems/plants/pl151NoPapers.js`, `systems/plants/pl19BellsTwin.js`, `systems/plants/pl24LeakingContainer.js` ×2, `systems/plants/pl36EscapePod.js` ×2, `systems/plants/pl37SlippingLoad.js`, `systems/plants/pl38TugOfWar.js`, `systems/plants/pl39HoldThis.js` ×2, `systems/plants/pl40TailInRock.js`, `systems/plants/pl41GateRacer.js`, `systems/plants/pl42TolliverTow.js` ×2, `systems/plants/pl43JunoHeavyLoad.js`, `systems/plants/pl44HeavyTrapPod.js`, `systems/plants/pl45LooseWasps.js`, `systems/plants/pl46WreckArgument.js`, `systems/plants/pl50LostDrone.js`, `systems/plants/pl71StalledCadet.js`, `systems/plants/pl72RangeDrone.js`, `systems/plants/pl75SnaggedTender.js`, `systems/plants/pl78FoldingStall.js`, `systems/plants/pl79SwingingLoad.js`, `systems/plants/pl80ScaleCheater.js`, `systems/plants/pl81WarmBuoy.js`, `systems/plants/pl90WrongTurn.js`, `systems/quill.js` ×3, `systems/rookBooth.js`, `systems/scanReveal.js` ×2, `systems/scavengerOccupationSwitch.js`, `systems/shieldPylons.js` ×2, `systems/ships.js` ×2, `systems/stageKillers.js`, `systems/stationServices.js`, `systems/survivorPod.js` ×2, `systems/tallyho.js`, `systems/uniqueWrecks.js` ×2, `systems/world.js`, `systems/worldEvents/kit.js`, `systems/wreckCourt.js` | `systems/economy.js`, `systems/onboarding.js`, `systems/story.js` |
| `economy:marketContractExpired` | `systems/economy.js` ×2 | — |
| `economy:marketOpened` | `ui/station/screens/market.js` | `systems/economy.js` |
| `economy:oreFlood` | `systems/sectorSim.js` | `systems/economy.js` |
| `economy:payBounty` | `ui/screens/footprint.js` | `systems/economy.js` |
| `economy:podIntakeAccepted` | `systems/economy.js` ×2 | — |
| `economy:releaseDebt` | `systems/stationServices.js` | `systems/economy.js` |
| `economy:salvageIntakeApplied` | `systems/economy.js` | `ui/alerts.js` |
| `economy:shortageRelieved` | `systems/economy.js` | `systems/missions.js` |
| `economy:shortageRepairRestored` | `systems/economyContracts.js` | — |
| `economy:sinkCharged` | `systems/economy.js` | `ui/alerts.js` |
| `economy:tick` | `systems/economy.js` | `systems/achievements.js`, `systems/economyContracts.js` |
| `economy:towCharge` | `systems/world.js` | `systems/economy.js` |
| `economy:tradeCompleted` | `systems/economy.js` | `audio/audioSystem.js` ×2, `save/saveSystem.js`, `systems/claims.js`, `systems/factions.js`, `systems/missions.js` ×2, `systems/onboarding.js`, `systems/sectorSim.js`, `systems/story.js`, `ui/adventureDecisions.js`, `ui/station/screens/market.js`, `world/adventureXp.js` |
| `economy:tradeFailed` | `systems/economy.js` ×2 | `audio/audioSystem.js`, `ui/adventureDecisions.js`, `ui/station/screens/market.js` |
| `emergent:audio` | `systems/emergentPrimitives.js`, `systems/environmentMaterials.js` | `audio/audioSystem.js` |
| `emergent:contact` | `systems/emergentPrimitives.js` | — |
| `encounter:castAnnounced` | — | `ui/survivalHud.js` |
| `encounter:choiceOffered` | `features/industrialDisasters/presentation.js` ×2, `systems/encounterDirector.js` | `ui/encounterChoicePrompt.js` |
| `encounter:choose` | `ui/encounterChoicePrompt.js` | `systems/encounterDirector.js` |
| `encounter:claimDefenseRoster` | `systems/encounterDirector.js` | — |
| `encounter:convoyEscorted` | `systems/encounterScripts.js` | — |
| `encounter:distressBroadcast` | `systems/encounterScripts.js` | `systems/encounterDirector.js` |
| `encounter:fingerprint` | `systems/encounterDirector.js` | — |
| `encounter:hostileCommitted` | `data/encounters/353-the-wake.js`, `data/encounters/354-the-sweep.js`, `data/encounters/586-the-blank-page.js`, `systems/encounterDirector.js` | — |
| `encounter:lootSweepCollected` | `ai/lootSweep.js` | — |
| `encounter:lootSweepDispatched` | `ai/lootSweep.js` | — |
| `encounter:lootSweepEnded` | `ai/lootSweep.js` | — |
| `encounter:namedCaptainBound` | `systems/missionSpawningOps.js` | `systems/encounterDirector.js` |
| `encounter:namedCaptainDefeated` | `systems/encounterDirector.js`, `systems/encounterScripts.js` | — |
| `encounter:patrolIntervened` | `systems/encounterDirector.js` | — |
| `encounter:predationCleared` | `systems/encounterScripts.js` | — |
| `encounter:predationEngaged` | `systems/encounterScripts.js` ×2 | `render/authoredMotion.js` |
| `encounter:predationTelegraph` | — | `render/authoredMotion.js` |
| `encounter:receipt` | `systems/encounterDirector.js` | `ui/recoveryEncounterPrompt.js` |
| `encounter:resolved` | `features/industrialDisasters/presentation.js`, `systems/encounterDirector.js` ×2, `systems/survivalArena.js` | `audio/audioSystem.js`, `data/encounters/362-the-salvage-watch.js`, `data/encounters/367-the-salvage-tail.js`, `data/encounters/8305-countersign.js`, `features/towjaw/runtime.js`, `systems/aftermathWrecks.js`, `systems/claims.js` ×2, `systems/encounterDirector.js` ×2, `systems/missions.js`, `systems/story.js`, `systems/terrainAnchors.js`, `systems/traffic.js` ×2, `systems/uniqueLootAbilities.js`, `testing/bots/adventureRoute.js`, `ui/encounterChoicePrompt.js` |
| `encounter:scarcityRumor` | `systems/encounterDirector.js` | — |
| `encounter:spawned` | `systems/encounterDirector.js` | `systems/uniqueLootAbilities.js` |
| `encounter:stale` | `systems/encounterDirector.js` | — |
| `encounter:telegraph` | `systems/encounterDirector.js`, `systems/survivalArena.js` | `audio/audioSystem.js`, `render/authoredMotion.js`, `systems/onboarding.js`, `systems/survivalResults.js`, `systems/terrainAnchors.js`, `systems/world.js` |
| `encounter:voice` | `systems/encounterDirector.js` | — |
| `encounter:waitStarted` | `data/encounters/367-the-salvage-tail.js` ×2, `systems/e1EncounterRuntime.js` | `ui/encounterChoicePrompt.js` |
| `encounter:winnerHostile` | `systems/e1EncounterRuntime.js` | `systems/story.js` |
| `endgame:archive` | `systems/story.js` ×2 | `ui/screens/codex.js` |
| `endgame:chosen` | `systems/story.js` | `systems/routeFollower.js`, `systems/traffic.js`, `ui/screens/missionLog.js` |
| `endgame:confirmRequired` | `systems/story.js` | `ui/screens/missionLog.js` |
| `endgame:eligibility` | `systems/story.js` | `ui/screens/missionLog.js` |
| `endgame:finaleCompleted` | `systems/story.js` | — |
| `endgame:finaleReady` | `systems/story.js` | — |
| `endgame:ineligible` | `systems/story.js` ×4 | — |
| `endgame:loopBack` | — | `systems/story.js` |
| `endgame:promptChoiceC` | `systems/story.js` | — |
| `endgame:promptChoiceD` | `systems/story.js` | — |
| `endgame:promptSandbox` | `systems/story.js` | — |
| `endgame:pullCompleted` | `systems/claims.js` | `systems/factions.js` |
| `endgame:sandboxContinued` | `systems/story.js` | `ui/screens/missionLog.js` |
| `entity:destroyed` | `core/newGameBoot.js`, `main.js`, `save/saveSystem.js`, `systems/survivorPod.js`, `systems/trafficTugOps.js` | `audio/audioSystem.js` ×2, `combat/kernel.js`, `core/physics.js`, `data/encounters/362-the-salvage-watch.js`, `features/breakwaterSpur/runtime.js`, `render/authoredMotion.js`, `render/vfx.js`, `runtime/laneSimulationService.js` ×3, `systems/aiEncounter.js`, `systems/asteroidFormations.js`, `systems/asteroidSites.js`, `systems/automation.js`, `systems/cloak.js`, `systems/collisionConsequences.js`, `systems/combatOutcome.js`, `systems/encounterDirector.js`, `systems/environmentalMachinery.js`, `systems/gateControlDirector.js`, `systems/heistFacilities.js`, `systems/lawSecurity.js`, `systems/missions.js` ×3, `systems/npcJobsRuntime.js`, `systems/plants/snaggedPod.js`, `systems/plants/someonesCourse.js`, `systems/presentationOrchestrator.js`, `systems/scramblePlant.js`, `systems/spawnBudget.js`, `systems/stationSideEventDirector.js`, `systems/survivalWave.js`, `systems/swarmArena.js`, `systems/swarmDrops.js`, `systems/swarmFortify.js`, `systems/swarmSupply.js`, `systems/traffic.js` ×4, `systems/world.js` ×2, `ui/prompts/bulkHaulTag.js` |
| `entity:destroyedBatch` | — | `core/hitchRecorder.js`, `systems/aftermathWrecks.js` |
| `entity:kill` | `systems/tallyho.js` | `core/coreSystem.js` |
| `entity:killed` | `combat/damage.js`, `combat/kernel.js`, `systems/combat.js`, `systems/tallyho.js` | `audio/audioSystem.js`, `combat/chainKills.js`, `features/breakwaterSpur/runtime.js`, `features/towjaw/runtime.js`, `render/authoredMotion.js`, `render/shipMicroMotion.js`, `render/timeBeats.js`, `render/vfx.js` ×3, `systems/aftermathWrecks.js`, `systems/asteroidSites.js`, `systems/cloak.js`, `systems/combatOutcome.js`, `systems/crew.js`, `systems/dyingHull.js`, `systems/economy.js` ×2, `systems/encounterDirector.js`, `systems/environmentalMachinery.js`, `systems/faction_archive.js`, `systems/faction_choir.js`, `systems/faction_frontier.js`, `systems/faction_helix.js`, `systems/faction_meridian.js`, `systems/faction_pitborn.js`, `systems/faction_understory.js`, `systems/faction_vael.js`, `systems/factions.js` ×3, `systems/gamepad.js`, `systems/impoundGrudge.js`, `systems/impulseCharges.js`, `systems/killReplay.js`, `systems/lawSecurity.js` ×3, `systems/lootShards.js`, `systems/lossLedger.js`, `systems/mining.js`, `systems/missions.js` ×3, `systems/npcJobsRuntime.js`, `systems/onboarding.js` ×2, `systems/pirateDisguise.js`, `systems/plants/theOtherName.js`, `systems/plants/twoNames.js`, `systems/presentationOrchestrator.js`, `systems/rockCore.js`, `systems/rubberneckers.js`, `systems/scramblePlant.js`, `systems/sectorSim.js`, `systems/surrenderRecovery.js`, `systems/survivalResults.js`, `systems/survivalRun.js`, `systems/survivalWave.js`, `systems/survivorPod.js`, `systems/swarmChain.js`, `systems/swarmDrops.js`, `systems/swarmElites.js`, `systems/swarmJuice.js`, `systems/swarmLegendaries.js`, `systems/swarmSupply.js`, `systems/titles.js`, `systems/traffic.js` ×2, `systems/wingMorale.js`, `systems/wingmen.js`, `systems/world.js`, `testing/playerTruth/reader.js`, `ui/killFeed.js`, `ui/stuntCallout.js`, `ui/survivalHud.js`, `ui/swarmTeaching.js`, `world/adventureXp.js` |
| `entity:retired` | `systems/plants/pl100TheSeedling.js`, `systems/plants/pl13NumberStation.js`, `systems/plants/pl19BellsTwin.js`, `systems/plants/pl24LeakingContainer.js`, `systems/plants/pl27RejectedPlates.js`, `systems/plants/pl32MailbagChutes.js`, `systems/plants/pl36EscapePod.js` ×2, `systems/plants/pl39HoldThis.js` ×3, `systems/plants/pl44HeavyTrapPod.js`, `systems/plants/pl46WreckArgument.js`, `systems/plants/pl50LostDrone.js`, `systems/plants/pl62TheJanitor.js`, `systems/plants/pl64TheHeckler.js`, `systems/plants/pl66RedBarrels.js`, `systems/plants/pl70HadEnough.js`, `systems/plants/pl73RibStreetBall.js`, `systems/plants/pl74PaintPod.js`, `systems/plants/pl82VigilLight.js` | — |
| `entity:spawnRequest` | `data/scanReveal.js`, `systems/salvageActions.js` ×2 | `core/coreSystem.js` |
| `entity:spawned` | `core/coreSystem.js` ×2 | `audio/audioSystem.js`, `combat/kernel.js`, `core/entityQuery.js`, `render/asteroidMotionPresentation.js`, `render/ordnanceMotionPresentation.js`, `render/pickupMotionPresentation.js`, `render/shipMicroMotion.js`, `render/vfx.js` ×2, `runtime/laneSimulationService.js` ×4, `systems/ceresAnchorWinching.js`, `systems/ceresNinthMouth.js`, `systems/collisionConsequences.js`, `systems/combatOutcome.js`, `systems/factionPresence.js`, `systems/faction_understory.js`, `systems/fields.js`, `systems/flybyFocus.js`, `systems/foundryPlateTheft.js`, `systems/lawSecurity.js`, `systems/lootShards.js`, `systems/lossLedger.js`, `systems/npcJobsRuntime.js`, `systems/plants/litter.js`, `systems/salvageActions.js`, `systems/scanReveal.js`, `systems/survivalSwarm.js`, `systems/swarmDrops.js`, `systems/swarmElites.js`, `systems/swarmFortify.js`, `systems/swarmSupply.js`, `systems/titles.js`, `systems/uniqueLootAbilities.js`, `testing/playerTruth/impulseObserver.js` |
| `entity:spawnedBatch` | — | `core/hitchRecorder.js`, `systems/aiEncounter.js` |
| `environment:detonated` | `systems/missionStoryOps.js` | `render/vfx.js` |
| `environment:fractured` | — | `systems/sectorSim.js` |
| `environmentalMachinery:ensureAnvil` | `systems/environmentalMachinery.js` ×2 | `systems/terrainAnchors.js` |
| `environmentalMachinery:ensureAperturePlug` | `systems/environmentalMachinery.js` | `systems/terrainAnchors.js` |
| `environmentalMachinery:ensureReef` | `systems/environmentalMachinery.js` | `systems/terrainAnchors.js` |
| `environmentalMachinery:phaseChanged` | `systems/environmentalMachinery.js` | `data/hazardLanguage.js` |
| `environmentalMachinery:releaseAperturePlug` | `systems/environmentalMachinery.js` | `systems/terrainAnchors.js` |
| `episode:cleared` | `systems/adventureEpisodes.js` | `systems/missions.js`, `systems/runSession.js` |
| `episode:spawned` | `systems/adventureEpisodes.js` | — |
| `erisChoir:drinkReceipt` | `systems/special500Sommelier.js` | — |
| `escalation:arrived` | `systems/encounterDirector.js` | — |
| `escalation:seeded` | `systems/encounterDirector.js` | — |
| `faction:aggro` | `systems/e1EncounterRuntime.js` ×2, `systems/factions.js` ×3 | `systems/heat.js` |
| `faction:bribe` | `data/encounters/1208-the-vetting.js`, `ui/screens/footprint.js` | `systems/factions.js` |
| `faction:repChanged` | `systems/factions.js` ×3 | `audio/audioSystem.js`, `runtime/laneSimulationService.js`, `systems/factionPresence.js`, `systems/missions.js`, `ui/station/screens/factions.js` |
| `faction:repDelta` | `features/industrialDisasters/runtime.js`, `missions/tenderHaul.js` ×2, `systems/borrowedSun.js`, `systems/choirReliefBerth.js` ×3, `systems/claims.js`, `systems/economy.js` ×3, `systems/encounterDirector.js`, `systems/faction_archive.js` ×4, `systems/faction_choir.js` ×10, `systems/faction_frontier.js`, `systems/faction_helix.js`, `systems/faction_meridian.js`, `systems/faction_pitborn.js`, `systems/faction_understory.js` ×2, `systems/faction_vael.js` ×2, `systems/faction_verge.js` ×11, `systems/fenceDesk.js`, `systems/gateThreeWeir.js` ×4, `systems/gravedigger.js`, `systems/lamplighter.js`, `systems/missionStoryOps.js` ×3, `systems/missions.js` ×2, `systems/moralTrap.js`, `systems/quill.js` ×2, `systems/scavengerOccupationSwitch.js` ×2, `systems/special500Confessional.js`, `systems/special500ForgeKaraoke.js`, `systems/special500Invoice.js` ×2, `systems/special500Sommelier.js`, `systems/stuntGrammar.js` ×2, `systems/survivorPod.js` ×2, `systems/tallyho.js`, `systems/uniqueWrecks.js` ×2, `systems/world.js` ×3, `systems/worldEvents/kit.js` | `systems/factions.js` |
| `faction:repSpillover` | `systems/factions.js` | — |
| `faction:tradePosture` | `systems/e1EncounterRuntime.js` ×3 | `systems/factions.js` |
| `factionPresence:administrativeRouting` | `systems/factionPresence.js` | — |
| `factionPresence:archiveEvidenceRead` | `systems/factionPresence.js` | `systems/story.js` |
| `factionPresence:berthGreeting` | `systems/factionPresence.js` | — |
| `factionPresence:berthReturned` | `systems/factionPresence.js` | — |
| `factionPresence:berthRobbed` | `systems/factionPresence.js` | — |
| `factionPresence:boardingPhase` | `systems/factionPresence.js` | `ui/uiRoot.js` |
| `factionPresence:conduct` | `systems/factionPresence.js` ×2 | — |
| `factionPresence:fulfillmentProvoked` | `systems/factionPresence.js` | — |
| `factionPresence:service` | `systems/factionPresence.js` | — |
| `factionPresence:serviceAction` | `systems/factionPresence.js` | — |
| `factionPresence:spawned` | `systems/factionPresence.js` ×3 | — |
| `feat:earned` | — | `systems/swarmJuice.js` |
| `fence:routeLegDue` | — | `systems/economyContracts.js` |
| `fence:scrubAsk` | — | `systems/fenceDesk.js` |
| `field:depletedChanged` | `systems/fieldDepletion.js` | `systems/world.js` |
| `field:opportunity` | `systems/world.js` | — |
| `field:regrown` | `systems/world.js` | `systems/presentationOrchestrator.js` |
| `field:richSeamMissed` | `systems/fieldDepletion.js`, `systems/traffic.js`, `systems/trafficCausalChainOps.js` | `systems/presentationOrchestrator.js` |
| `field:richSeamOpened` | `systems/heliosClaimOpening.js`, `systems/trafficCausalChainOps.js` | `systems/traffic.js` |
| `field:richSeamVisible` | `systems/heliosClaimOpening.js` | `systems/presentationOrchestrator.js` |
| `field:richSeamWorked` | `systems/mining.js`, `systems/trafficRecoveryOps.js` | `systems/traffic.js` |
| `field:slotRestocked` | `systems/world.js` | — |
| `fieldDepletion:changed` | `systems/fieldDepletion.js` | `systems/npcJobsRuntime.js`, `systems/presentationOrchestrator.js` |
| `fields:anchorRegistered` | `systems/fields.js` | `audio/audioSystem.js`, `render/forceLanguage/fieldForcePresentation.js` |
| `fields:cleared` | `systems/fields.js` | `audio/fieldAudio.js`, `render/forceLanguage/fieldForcePresentation.js` |
| `fields:clusterDetonate` | `systems/fields.js` | `systems/presentationOrchestrator.js` |
| `fields:coneToggled` | `systems/fields.js` ×4 | `systems/onboarding.js` |
| `fields:contacts` | `core/fields/fieldStepAccelerator.js`, `systems/swarmBrood.js` | `render/vfx.js`, `systems/fields.js` |
| `fields:deployDenied` | `systems/fields.js` | — |
| `fields:deployed` | `systems/fields.js` ×6 | `audio/audioSystem.js`, `render/vfx.js`, `systems/fields.js`, `systems/onboarding.js`, `systems/survivalRecords.js`, `ui/swarmTeaching.js` |
| `fields:ended` | `systems/fields.js` ×6 | `audio/fieldAudio.js` |
| `fields:hitchCut` | `systems/fields.js` | — |
| `fields:hitchLatched` | `systems/fields.js` | — |
| `fields:plowCaptured` | `systems/plow.js` | `systems/rockCore.js` |
| `fields:plowDropped` | `systems/fields.js`, `systems/plow.js` | — |
| `fields:plowLaunched` | `systems/plow.js` | `render/vfx.js`, `systems/survivalRecords.js`, `ui/swarmTeaching.js` |
| `fields:pullMarked` | `systems/fields.js` | `render/vfx.js` |
| `fields:specialistDisrupt` | `systems/fields.js` | `audio/fieldAudio.js` |
| `fields:thermalCreated` | `systems/fields.js` | — |
| `fields:thermalHit` | `core/fields/thermalFields.js` | — |
| `firsthour:milestone` | `systems/onboarding.js` | `audio/audioSystem.js`, `testing/playerTruth/reader.js` |
| `firsthour:sentence` | `systems/onboarding.js` | — |
| `firsthour:sentenceOffer` | `systems/onboarding.js` | — |
| `firsthour:sentencePresented` | `ui/station/stationApp.js` | `systems/onboarding.js` |
| `flight:modeChanged` | `systems/flightV3.js` | — |
| `flight:racePrecision` | `systems/missions.js` | `systems/flightV3.js` |
| `flight:sweptHull` | `systems/flightV3.js` | — |
| `flybyFocus:cancel` | `systems/flybyFocus.js` | `render/cameraDirector.js` |
| `flybyFocus:end` | `systems/flybyFocus.js` | `render/cameraDirector.js` |
| `flybyFocus:start` | `systems/flybyFocus.js` | — |
| `formation:discovered` | `systems/asteroidFormations.js` | — |
| `foundry:billetReclaimed` | — | `audio/audioSystem.js` |
| `foundry:craneDrop` | — | `audio/audioSystem.js` |
| `foundry:craneLoad` | — | `audio/audioSystem.js` |
| `foundry:craneWarning` | — | `audio/audioSystem.js` |
| `foundry:gate` | `systems/foundryGate.js` | `audio/audioSystem.js` |
| `freight:arrival` | `systems/trafficEscortOps.js` | `render/authoredMotion.js`, `systems/economy.js`, `systems/traffic.js` |
| `freight:cargoSpilled` | `systems/encounterScripts.js` ×2, `systems/trafficRoleOps.js` | `systems/economy.js`, `systems/encounterDirector.js`, `systems/lootShards.js`, `systems/plants/sweepingLine.js`, `systems/presentationOrchestrator.js`, `systems/scramblePlant.js`, `systems/sectorSim.js`, `systems/traffic.js` ×4 |
| `freight:clear` | — | `render/vfx.js` |
| `freight:custodyChanged` | `systems/cargoCustody.js`, `systems/encounterScripts.js` | `render/authoredMotion.js`, `systems/aftermathWrecks.js` |
| `freight:custodyRebound` | `systems/encounterDirector.js` | — |
| `freight:custodyReceipt` | `systems/encounterScripts.js` ×2 | — |
| `freight:departed` | — | `systems/survivalWave.js` |
| `freight:gratitudeGift` | `systems/missions.js` | — |
| `freight:lootSweepStarted` | `systems/encounterScripts.js` | — |
| `freight:loss` | `systems/encounterDirector.js`, `systems/trafficCausalChainOps.js`, `systems/trafficRecoveryOps.js` | `systems/claims.js`, `systems/economy.js`, `systems/encounterDirector.js`, `systems/sectorSim.js` |
| `freight:manifestRemaining` | `systems/encounterScripts.js` | `systems/surrenderRecovery.js` |
| `freight:raiderEscaped` | `systems/encounterScripts.js` | — |
| `freight:recovery` | — | `systems/encounterDirector.js`, `systems/traffic.js` |
| `freight:recoveryAbandoned` | — | `systems/encounterDirector.js`, `systems/traffic.js` |
| `freight:reverseRequested` | `systems/swarmCourseTwists.js` | `systems/freightLane.js` |
| `freight:rushRequested` | `systems/swarmCourseTwists.js` | `systems/freightLane.js` |
| `freight:sweeperEscaped` | `systems/encounterScripts.js` | — |
| `freight:warning` | — | `render/vfx.js` |
| `frontier:barnRetry` | `systems/faction_frontier.js` | `systems/missions.js` |
| `frontier:debtLapsed` | `systems/faction_frontier.js` | — |
| `frontier:debtPosted` | `systems/faction_frontier.js` | — |
| `frontier:debtSettled` | `systems/faction_frontier.js` | — |
| `frontier:deed` | `systems/faction_frontier.js` | — |
| `frontier:defenseCalled` | `systems/faction_frontier.js` | — |
| `frontier:defenseCleared` | `systems/faction_frontier.js` | — |
| `frontier:defenseFailed` | `systems/faction_frontier.js` | — |
| `frontier:disputeJumped` | `systems/faction_frontier.js` | — |
| `frontier:disputeLapsed` | `systems/faction_frontier.js` | — |
| `frontier:disputePosted` | `systems/faction_frontier.js` | — |
| `frontier:disputeSettled` | `systems/faction_frontier.js` | — |
| `frontier:homesteadLost` | `systems/faction_frontier.js` | — |
| `frontier:homesteadRaised` | — | `systems/missions.js` |
| `frontier:jobTier` | `systems/faction_frontier.js` | — |
| `frontier:justiceFiled` | `systems/faction_frontier.js` | — |
| `frontier:leadPosted` | `systems/faction_frontier.js` | — |
| `frontier:leadSoured` | `systems/faction_frontier.js` | — |
| `frontier:leadVerified` | `systems/faction_frontier.js` | — |
| `frontier:missionAttemptLost` | `systems/faction_frontier.js` ×2 | `systems/missions.js` |
| `frontier:missionAttemptStarted` | `systems/faction_frontier.js` | — |
| `frontier:missionAttemptUnavailable` | `systems/faction_frontier.js` | `systems/missions.js` |
| `frontier:moduleRestocked` | `systems/faction_frontier.js` | — |
| `frontier:moduleSnapped` | `systems/faction_frontier.js` | `systems/missions.js` |
| `frontier:raidSpawned` | `systems/faction_frontier.js` | — |
| `frontier:raiderRepelled` | `systems/faction_frontier.js` ×2 | — |
| `frontier:sitePlanted` | `systems/faction_frontier.js` ×2 | `systems/missions.js` |
| `frontier:steadStruck` | `systems/faction_frontier.js` | — |
| `frontier:supplyDelivered` | `systems/faction_frontier.js` ×2 | — |
| `frontier:supplyRunAsked` | `systems/faction_frontier.js` ×2 | — |
| `frontier:trafficTick` | `systems/faction_frontier.js` | — |
| `frontier:vendettaLapsed` | `systems/faction_frontier.js` | — |
| `frontier:vendettaPaid` | `systems/faction_frontier.js` | — |
| `frontier:vendettaPosted` | `systems/faction_frontier.js` | — |
| `frontier:welded` | `systems/faction_frontier.js` | — |
| `frontierRumor:acquired` | `systems/world.js` | — |
| `frontierRumor:blackMarketAccess` | `systems/world.js` | — |
| `frontierRumor:contacted` | `systems/world.js` | — |
| `frontierRumor:resolved` | `systems/world.js` | — |
| `fuel:changed` | `features/salvageTender/services.js`, `systems/economy.js` ×3, `systems/stationServices.js` ×3, `systems/world.js` ×2 | — |
| `fuel:crackCell` | `ui/cargoBag.js` | `systems/world.js` |
| `fuel:empty` | `systems/world.js` | `audio/audioSystem.js`, `systems/economy.js`, `ui/alerts.js` |
| `fulfillment:boardingDocked` | `systems/faction_fulfillment.js` | — |
| `fulfillment:boardingFlung` | `systems/faction_fulfillment.js` | — |
| `fulfillment:cargoFiled` | `systems/faction_fulfillment.js` | — |
| `fulfillment:derailed` | `systems/faction_fulfillment.js` | — |
| `fulfillment:hitchhike` | `systems/faction_fulfillment.js` | — |
| `fulfillment:orderOneClosed` | `systems/faction_fulfillment.js` | — |
| `fulfillment:rerailed` | `systems/faction_fulfillment.js` | — |
| `fulfillment:trainSpawned` | `systems/faction_fulfillment.js` | — |
| `furnace:fed` | `systems/furnaceIntake.js` | `systems/missions.js` |
| `game:embarkSpeculation` | `ui/sandbox/sandboxSetup.js`, `ui/screens/gameOver.js`, `ui/screens/newGame.js` | — |
| `game:exitToMenu` | `ui/loadingPresenter.js`, `ui/screens/crucible.js`, `ui/screens/gameOver.js`, `ui/screens/pause.js` | `core/gameStartRecovery.js` ×2, `main.js` ×2, `runtime/workerContinueTransition.js`, `save/saveSystem.js`, `systems/achievements.js`, `systems/missions.js`, `systems/runSession.js`, `systems/swarmFortify.js`, `ui/confirm.js`, `ui/hud.js`, `ui/loadingPresenter.js`, `ui/promptDeck.js`, `ui/sandbox/sandboxSetup.js`, `ui/screens/crucibleLabControls.js`, `ui/survivalHud.js`, `ui/swarmJuiceHud.js`, `ui/swarmTeaching.js`, `ui/uiRoot.js` |
| `game:load` | `main.js`, `ui/input.js` ×2, `ui/screens/mainMenu.js`, `ui/screens/saveLoad.js` ×2 | `core/gameStartRecovery.js` ×2, `main.js`, `save/saveSystem.js`, `systems/scanner.js`, `ui/loadingPresenter.js` ×2, `ui/promptDeck.js`, `ui/screens/mainMenu.js` |
| `game:loadingProgress` | `main.js` ×11, `runtime/laneSimulationService.js`, `save/saveSystem.js`, `ui/screens/mainMenu.js` | `ui/gameGraphWaves.js`, `ui/loadingPresenter.js`, `ui/screens/newGame.js`, `ui/screens/saveLoad.js` |
| `game:new` | `main.js` ×2, `systems/devSectorJump.js`, `ui/physicsVenues.js`, `ui/sandbox/sandboxSetup.js`, `ui/screens/gameOver.js`, `ui/screens/newGame.js`, `ui/screens/raceBoard.js` | `audio/bombAudio.js`, `audio/fieldAudio.js`, `core/coreSystem.js`, `core/gameStartRecovery.js` ×2, `features/breakwaterSpur/presentation.js`, `features/stormChase/runtime.js`, `main.js`, `render/feel.js`, `render/vfx.js` ×2, `save/saveSystem.js`, `sim/killcamTape.js`, `systems/aftermathWrecks.js`, `systems/aiEncounter.js`, `systems/bombs.js`, `systems/cloak.js`, `systems/combatOutcome.js`, `systems/countermeasures.js`, `systems/difficultyDirector.js`, `systems/dockingCorridor.js`, `systems/encounterDirector.js`, `systems/environmentalMachinery.js`, `systems/faction_frontier.js`, `systems/faction_helix.js`, `systems/fields.js`, `systems/impulseCharges.js`, `systems/killReplay.js`, `systems/massSeed.js` ×2, `systems/masslineSnares.js`, `systems/masslineTelemetry.js`, `systems/mines.js`, `systems/mining.js` ×2, `systems/planetRuntime.js`, `systems/presentationOrchestrator.js`, `systems/reactiveMatter.js`, `systems/rockCore.js`, `systems/salvageActions.js`, `systems/scanner.js`, `systems/scissorwake.js`, `systems/shieldPylons.js`, `systems/ships.js`, `systems/special500Spectacle.js`, `systems/surrenderRecovery.js`, `systems/survivorPod.js`, `systems/swarmFortify.js`, `systems/swarmLegendaries.js`, `systems/tetherGameplay.js`, `systems/titles.js`, `systems/tumbleStates.js`, `ui/aftermathChoicePrompt.js`, `ui/capitalBossOverlayMount.js`, `ui/hudLayout.js`, `ui/loadingPresenter.js` ×2, `ui/moralTrapPrompt.js`, `ui/promptDeck.js`, `ui/screens/crucibleLabControls.js`, `ui/swarmTeaching.js`, `ui/uiRoot.js` ×2, `ui/voiceArbiter.js`, `ui/wreckChoicePrompt.js` |
| `game:newGame` | `core/newGameBoot.js` | `audio/bombAudio.js`, `audio/fieldAudio.js`, `core/coreSystem.js`, `core/physics.js`, `features/derelictExpedition/runtime.js`, `render/npcJobSignatureVfx.js`, `render/shipMicroMotion.js`, `render/vfx.js` ×3, `runtime/laneSimulationService.js`, `save/saveSystem.js`, `systems/aftermathWrecks.js`, `systems/bombs.js`, `systems/cloak.js`, `systems/collisionConsequences.js`, `systems/combatOutcome.js`, `systems/countermeasures.js`, `systems/difficultyDirector.js`, `systems/faction_frontier.js`, `systems/faction_helix.js`, `systems/fieldDepletion.js`, `systems/fields.js`, `systems/fragileCargo.js`, `systems/lossInvestigation.js`, `systems/lossLedger.js`, `systems/masslineTelemetry.js`, `systems/mining.js`, `systems/moistureLoss.js`, `systems/onboarding.js`, `systems/plants/orphanWreck.js`, `systems/plants/snaggedPod.js`, `systems/plants/yourWake.js`, `systems/salvageActions.js`, `systems/scanReveal.js`, `systems/survivorPod.js`, `systems/tumbleStates.js`, `systems/wingMorale.js`, `ui/capitalBossOverlayMount.js`, `ui/cargoConscience.js`, `ui/promptDeck.js`, `ui/uiRoot.js`, `world/adventureXp.js` |
| `game:over` | `systems/combat.js` ×2 | `ui/confirm.js`, `ui/uiRoot.js` |
| `game:retryStart` | `main.js`, `ui/loadingPresenter.js` | `core/gameStartRecovery.js` |
| `game:save` | `ui/input.js` ×2, `ui/saveFeedback.js`, `ui/screens/saveLoad.js` | `save/saveSystem.js` |
| `game:scenePrepared` | `core/newGameBoot.js` | `systems/missions.js`, `systems/onboarding.js`, `ui/loadingPresenter.js`, `ui/sandbox/sandboxSetup.js` |
| `game:startFailed` | `core/gameStartRecovery.js` ×2, `main.js`, `ui/loadingPresenter.js` ×2 | `core/gameStartRecovery.js`, `main.js` ×3, `ui/loadingPresenter.js`, `ui/sandbox/sandboxSetup.js` ×2, `ui/screens/crucibleLabControls.js`, `ui/screens/newGame.js`, `ui/screens/saveLoad.js`, `ui/swarmTeaching.js` |
| `game:started` | `main.js`, `runtime/laneSimulationService.js`, `testing/bots/harness.js` | `audio/audioSystem.js`, `core/coreSystem.js`, `features/towjaw/runtime.js`, `main.js`, `render/vfx/hazardArcVfx.js`, `render/vfx/hazardFireVfx.js`, `render/vfx/hazardRadiationVfx.js`, `render/vfx/hazardShieldBellVfx.js`, `save/saveSystem.js` ×2, `sim/killcamTape.js`, `systems/achievements.js`, `systems/automation.js`, `systems/collisionConsequences.js`, `systems/combat.js`, `systems/economyContracts.js`, `systems/factionPresence.js`, `systems/faction_helix.js`, `systems/factions.js`, `systems/flightV3.js`, `systems/heat.js`, `systems/masslineSnares.js`, `systems/missions.js`, `systems/onboarding.js`, `systems/presentationAdapters.js`, `systems/presentationOrchestrator.js`, `systems/sectorSim.js`, `systems/ships.js`, `systems/story.js`, `systems/surrenderRecovery.js`, `systems/survivalDraft.js`, `systems/survivalRecords.js`, `systems/tetherGameplay.js`, `systems/wingmen.js`, `ui/alerts.js`, `ui/miningHud.js`, `ui/sandbox/sandboxSetup.js` ×2, `ui/screens/crucibleLabControls.js`, `ui/uiRoot.js` ×4 |
| `gamepad:connected` | `systems/gamepad.js` | — |
| `gamepad:disconnected` | `systems/gamepad.js` | `ui/input.js` |
| `gate:range` | `core/physics.js` ×2 | `render/authoredMotion.js`, `systems/onboarding.js`, `systems/presentationOrchestrator.js`, `ui/alerts.js` |
| `gate:verdict` | `systems/gateControlDirector.js` | `render/infrastructureMotion.js` |
| `gateThree:bondLapsed` | `systems/gateThreeWeir.js` | — |
| `gateThree:bonded` | `systems/gateThreeWeir.js` | — |
| `gateThree:contested` | `systems/gateThreeWeir.js` ×2 | — |
| `gateThree:evaded` | `systems/gateThreeWeir.js` | — |
| `gateThree:inspection` | `systems/gateThreeWeir.js` | — |
| `gateThree:laneWeighed` | `systems/gateThreeWeir.js` | — |
| `gateThree:logged` | `systems/gateThreeWeir.js` ×3 | — |
| `gateThree:maintenance` | `systems/gateThreeWeir.js` | — |
| `gateThree:weighed` | `systems/gateThreeWeir.js` ×2 | — |
| `graffiti:show` | `data/encounters/366-the-counting-relay.js` ×2, `systems/blindWelderRuntime.js`, `systems/e1EncounterRuntime.js` ×4, `systems/historyWear.js`, `systems/missionStoryOps.js`, `systems/special500DockLedger.js`, `systems/story.js` ×7, `systems/uniqueWrecks.js` | `systems/ships.js`, `ui/comms.js`, `ui/screens/codex.js` |
| `gratitude:parcel` | `world/gratitudeParcel.js` | — |
| `gravedigger:claimClosed` | `systems/gravedigger.js` ×4 | — |
| `gravedigger:claimLapsed` | `systems/gravedigger.js` | — |
| `gravedigger:claimPosted` | `systems/gravedigger.js` | — |
| `gravedigger:claimRobbed` | `systems/gravedigger.js` | — |
| `gravedigger:claimYielded` | `systems/gravedigger.js` | — |
| `gravedigger:forgiven` | `systems/gravedigger.js` | — |
| `gravedigger:graveDesecrated` | `systems/gravedigger.js` | — |
| `gravedigger:graveNamed` | `systems/gravedigger.js` | — |
| `gravedigger:grudged` | `systems/gravedigger.js` | — |
| `gravedigger:kinSlain` | `systems/gravedigger.js` | — |
| `gravedigger:offering` | `systems/gravedigger.js` | — |
| `gravedigger:pitRefused` | `systems/gravedigger.js` | — |
| `gravedigger:portionPaid` | `systems/gravedigger.js` | — |
| `gravedigger:standing` | `systems/gravedigger.js` | — |
| `gravedigger:verdictFiled` | `systems/gravedigger.js` | — |
| `gravedigger:vigilBegun` | `systems/gravedigger.js` | — |
| `gravedigger:vigilDeparting` | `systems/gravedigger.js` | — |
| `gravedigger:vigilInbound` | `systems/gravedigger.js` | — |
| `gravedigger:vigilPosted` | `systems/gravedigger.js` | — |
| `gyre:absorbTick` | — | `systems/gamepad.js` |
| `gyre:ballGrave` | — | `systems/gamepad.js` |
| `gyre:beamOn` | — | `systems/gamepad.js` |
| `gyre:caught` | — | `systems/gamepad.js` |
| `gyre:dropped` | — | `systems/gamepad.js` |
| `gyre:full` | — | `systems/gamepad.js` |
| `gyre:fuseLow` | — | `systems/gamepad.js` |
| `gyre:snagged` | — | `systems/gamepad.js` |
| `gyre:strained` | — | `systems/gamepad.js` |
| `gyre:thrown` | — | `systems/gamepad.js` |
| `gyre:windup` | — | `systems/gamepad.js` |
| `harasser:disengaged` | `systems/encounterDirector.js` | — |
| `hazard:arcDischarge` | — | `audio/audioSystem.js`, `render/vfx/hazardArcVfx.js` |
| `hazard:changed` | `systems/world.js` ×2 | `ui/alerts.js` |
| `hazard:doseTick` | — | `render/vfx/hazardRadiationVfx.js`, `render/vfx/hazardShieldBellVfx.js` |
| `hazard:enter` | `systems/environmentalMachinery.js`, `systems/world.js` | `data/hazardLanguage.js`, `render/shipMicroMotion.js`, `render/vfx.js`, `ui/alerts.js` |
| `hazard:exit` | `systems/environmentalMachinery.js`, `systems/world.js` | `data/hazardLanguage.js`, `render/shipMicroMotion.js`, `render/vfx.js`, `ui/alerts.js` |
| `hazard:fireWake` | `combat/statuses.js` | `render/vfx/hazardFireVfx.js` |
| `hazard:totemHum` | — | `audio/audioSystem.js` |
| `hazard:totemMode` | — | `render/vfx/hazardArcVfx.js`, `render/vfx/hazardFireVfx.js`, `render/vfx/hazardRadiationVfx.js`, `render/vfx/hazardShieldBellVfx.js` |
| `heat:add` | `systems/plants/heistVanesOwnHull.js`, `systems/plants/heistWarshipPourPlate.js`, `systems/plants/heistWholeString.js`, `systems/plants/jobBorrowedAccordingToYou.js`, `systems/worldEvents/kit.js` | `systems/heat.js` |
| `heat:changed` | `systems/heat.js` | `audio/audioSystem.js`, `render/vfx.js`, `systems/lawSecurity.js`, `systems/onboarding.js`, `systems/plants/pl92Clean.js`, `systems/titles.js` |
| `heat:clear` | — | `systems/heat.js` |
| `heat:escaped` | `systems/heat.js` | — |
| `heat:scrubRequested` | `data/encounters/1212-the-clean-sheet.js`, `systems/fenceDesk.js` | `systems/heat.js` |
| `heat:searchLost` | `systems/plants/pl10Getaway.js` | — |
| `heist:capsuleLaunched` | `systems/heistFacilities.js` | `systems/missions.js` |
| `heist:capsuleResumed` | `systems/heistFacilities.js` | — |
| `heist:captureFork` | `systems/heistFacilities.js` | `systems/missions.js` |
| `heist:counterweight` | `systems/heistFacilities.js` | `systems/missions.js` |
| `heist:counterweightSceneReceipt` | `systems/heistFacilities.js` ×4 | — |
| `heist:facilityCandidate` | `systems/heistFacilities.js` | `systems/missions.js` |
| `heist:launchCue` | `systems/heistFacilities.js` ×2 | — |
| `heist:launchScheduleReceipt` | `systems/heistFacilities.js` ×4 | — |
| `heist:launchScheduleReleased` | `systems/heistFacilities.js` | — |
| `heist:monitorScan` | `systems/heistFacilities.js` | `systems/missions.js` |
| `heist:observed` | `systems/heistFacilities.js` | — |
| `heist:receiverAborted` | `systems/heistFacilities.js` | — |
| `heist:receiverCommitted` | `systems/heistFacilities.js` | `systems/npcJobsRuntime.js` |
| `heist:receiverPrepared` | `systems/heistFacilities.js` | — |
| `heist:requestLaunchSchedule` | — | `systems/heistFacilities.js` |
| `heist:routineReceipt` | `systems/heistFacilities.js` | — |
| `heist:shipmentUnit` | `systems/heistFacilities.js` | `systems/missions.js` |
| `helix:appealHeard` | `systems/faction_helix.js` ×2 | — |
| `helix:auditBegun` | `systems/faction_helix.js` | — |
| `helix:auditEvaded` | `systems/faction_helix.js` | — |
| `helix:auditRuled` | `systems/faction_helix.js` | — |
| `helix:deed` | `systems/faction_helix.js` | — |
| `helix:deskFiled` | `systems/faction_helix.js` | — |
| `helix:deskLost` | `systems/faction_helix.js` | — |
| `helix:docketChoice` | `ui/impoundPayPrompt.js` | `systems/faction_helix.js` |
| `helix:fineOverdue` | `systems/faction_helix.js` | — |
| `helix:finePaid` | `systems/faction_helix.js` | — |
| `helix:finePosted` | `systems/faction_helix.js` | — |
| `helix:flagsDropped` | `systems/faction_helix.js` | — |
| `helix:garnished` | `systems/faction_helix.js` | — |
| `helix:lienFiled` | `systems/faction_helix.js` | — |
| `helix:lienScraped` | `systems/faction_helix.js` ×2 | — |
| `helix:lienStuck` | `systems/faction_helix.js` | — |
| `helix:manifestFiled` | `systems/faction_helix.js` | — |
| `helix:noticeJumped` | `systems/faction_helix.js` | — |
| `helix:noticeLapsed` | `systems/faction_helix.js` ×9 | — |
| `helix:noticePosted` | `systems/faction_helix.js` | — |
| `helix:noticeVerified` | `systems/faction_helix.js` | — |
| `helix:precedent` | `systems/faction_helix.js` | — |
| `helix:serviceOffer` | `systems/faction_helix.js` | `ui/impoundPayPrompt.js` |
| `helix:tier` | `systems/faction_helix.js` | — |
| `helix:verdictFiled` | `systems/faction_helix.js` | — |
| `helix:warrantEscalated` | `systems/faction_helix.js` | — |
| `helix:warrantPosted` | `systems/faction_helix.js` | — |
| `helix:warrantSettled` | `systems/faction_helix.js` | — |
| `helix:writLevy` | `systems/faction_helix.js` | — |
| `helix:writSpawned` | `systems/faction_helix.js` | — |
| `hero:beat` | — | `audio/feelVerbCues.js`, `systems/gamepad.js` |
| `history:deadNoted` | `systems/historyWear.js` | — |
| `history:decal` | `systems/historyWear.js` | `systems/ships.js` |
| `history:trinket` | `systems/historyWear.js`, `systems/worldEvents/kit.js` | `systems/ships.js` |
| `hud:firstUse` | `systems/onboarding.js` ×5, `systems/tetherGameplay.js` ×2 | `ui/swarmTeaching.js` |
| `hud:layoutChanged` | `ui/hudLayout.js` | `save/saveSystem.js`, `ui/stuntCallout.js` |
| `hud:phase` | `systems/story.js` ×4 | — |
| `hud:recallObjective` | `ui/input.js` | — |
| `hud:tagFlicker` | `systems/story.js` | — |
| `hull:fractured` | `systems/hullFracture.js` | `audio/audioSystem.js`, `render/authoredMotion.js` |
| `hull:plateDropped` | `systems/hullFracture.js` | — |
| `hullBurst:activated` | `systems/hullBurst.js` | — |
| `hullBurst:ended` | `systems/hullBurst.js` | — |
| `hullBurst:hit` | `systems/hullBurst.js` ×3 | `render/authoredMotion.js` |
| `hullBurst:released` | `systems/hullBurst.js` | — |
| `ilexArk:accepted` | `systems/ilexArk.js` | — |
| `ilexArk:finished` | `systems/ilexArk.js` | — |
| `ilexArk:harvested` | `systems/economy.js` | — |
| `ilexArk:offer` | `systems/ilexArk.js` | `ui/ilexArkPrompt.js` |
| `ilexArk:vaultDelivered` | `systems/ilexArk.js` | — |
| `ilexArk:vaultReleased` | `systems/ilexArk.js` | — |
| `impoundGrudge:escalated` | `systems/impoundGrudge.js` | — |
| `impoundGrudge:offer` | `systems/impoundGrudge.js` | — |
| `impoundGrudge:offerRefused` | `systems/impoundGrudge.js` | — |
| `impoundGrudge:resolved` | `systems/impoundGrudge.js` | — |
| `impoundGrudge:sabotage` | `systems/impoundGrudge.js` | — |
| `impoundGrudge:settled` | `systems/impoundGrudge.js` | — |
| `impoundGrudge:surfaced` | `systems/impoundGrudge.js` | — |
| `impoundGrudge:surfacingEnded` | `systems/impoundGrudge.js` | — |
| `impoundGrudge:tracked` | `systems/impoundGrudge.js` | — |
| `impoundLot:deskAnswered` | — | `runtime/laneSimulationService.js`, `ui/station/screens/shipworks.js` |
| `impoundLot:deskIntent` | `ui/station/screens/shipworks.js` | `systems/impoundLot.js` |
| `industrialDisasters:commandRejected` | `features/industrialDisasters/runtime.js` | — |
| `industrialDisasters:consequence` | `features/industrialDisasters/runtime.js` | — |
| `industrialDisasters:discover` | `features/industrialDisasters/encounter.js` | — |
| `industrialDisasters:event` | `features/industrialDisasters/runtime.js` | — |
| `industrialDisasters:inspect` | `features/industrialDisasters/runtime.js` ×2 | — |
| `industrialDisasters:poses` | `features/industrialDisasters/workerAdapter.js` | — |
| `industrialDisasters:signal` | `features/industrialDisasters/runtime.js` | — |
| `industrialDisasters:status` | `features/industrialDisasters/runtime.js` | — |
| `industry:haulRequested` | `systems/environmentalMachinery.js` | `systems/traffic.js` |
| `interdiction:triggered` | `systems/encounterScripts.js`, `systems/world.js` | `render/authoredMotion.js`, `systems/presentationOrchestrator.js`, `systems/sectorSim.js` |
| `intervention:available` | `systems/intervention.js` | — |
| `intervention:closed` | `systems/intervention.js` | — |
| `intervention:jumperRipped` | `systems/intervention.js` | — |
| `intervention:logged` | `systems/intervention.js` | — |
| `jump:arrive` | `systems/world.js` | `render/authoredMotion.js`, `render/feel.js`, `render/infrastructureMotion.js`, `render/shipMicroMotion.js`, `render/vfx.js`, `save/saveSystem.js`, `systems/gateControlDirector.js`, `systems/onboarding.js`, `systems/presentationOrchestrator.js`, `systems/sectorSim.js` |
| `jump:chargeAbort` | `systems/world.js` ×4 | `audio/audioSystem.js`, `render/authoredMotion.js`, `render/shipMicroMotion.js`, `systems/gateControlDirector.js`, `systems/presentationOrchestrator.js`, `systems/routeFollower.js`, `ui/chart/chartScreen.js`, `ui/toasts.js` |
| `jump:chargeStart` | `systems/world.js` ×2 | `audio/audioSystem.js`, `render/authoredMotion.js`, `render/feel.js`, `render/shipMicroMotion.js`, `systems/cloak.js`, `systems/cruise.js`, `systems/gateControlDirector.js`, `systems/missions.js`, `systems/presentationOrchestrator.js`, `systems/story.js`, `ui/chart/chartScreen.js` |
| `jump:chargeTick` | `systems/world.js` | `render/authoredMotion.js`, `render/shipMicroMotion.js`, `systems/presentationOrchestrator.js` |
| `jump:departurePreflight` | `systems/world.js` | `systems/story.js` |
| `jump:interdictionWarning` | `systems/world.js` | — |
| `jump:start` | `systems/world.js` | `audio/audioSystem.js`, `render/authoredMotion.js`, `render/feel.js`, `render/infrastructureMotion.js`, `render/shipMicroMotion.js`, `systems/economy.js`, `systems/gateControlDirector.js`, `systems/mining.js`, `systems/presentationOrchestrator.js`, `systems/sectorSim.js` |
| `jump:unfiledConfirmed` | `systems/world.js` | `systems/story.js` |
| `kesslerPod:weighed` | `systems/kesslerScale.js` | `systems/missions.js` |
| `kilnback:caskReleased` | `systems/kilnback.js` | — |
| `kilnback:caskSalvaged` | `systems/kilnback.js` | — |
| `kilnback:coolantReleased` | `systems/kilnback.js` | — |
| `kilnback:phase` | `systems/kilnback.js` | — |
| `lagrange:slingshot` | `systems/swarmArena.js` | — |
| `lamplighter:amends` | `systems/lamplighter.js` | — |
| `lamplighter:askLapsed` | `systems/lamplighter.js` ×2 | — |
| `lamplighter:askPosted` | `systems/lamplighter.js` | — |
| `lamplighter:askSoured` | `systems/lamplighter.js` | — |
| `lamplighter:askVerified` | `systems/lamplighter.js` | — |
| `lamplighter:favor` | `systems/lamplighter.js` | — |
| `lamplighter:forgiven` | `systems/lamplighter.js` | — |
| `lamplighter:grudge` | `systems/lamplighter.js` | — |
| `lamplighter:guttered` | `systems/lamplighter.js` | — |
| `lamplighter:keeperTier` | `systems/lamplighter.js` | — |
| `lamplighter:lampSiphoned` | `systems/lamplighter.js` | — |
| `lamplighter:lampTended` | `systems/lamplighter.js` | — |
| `lamplighter:logged` | `systems/lamplighter.js` | — |
| `lamplighter:oilPodDropped` | `systems/lamplighter.js` | — |
| `lamplighter:oilSold` | `systems/lamplighter.js` | — |
| `lamplighter:oiled` | `systems/lamplighter.js` | — |
| `lamplighter:planted` | `systems/lamplighter.js` | — |
| `lamplighter:rimPaid` | `systems/lamplighter.js` | — |
| `lamplighter:snufferDowned` | `systems/lamplighter.js` | — |
| `lamplighter:snufferInbound` | `systems/lamplighter.js` | — |
| `lamplighter:spurned` | `systems/lamplighter.js` | — |
| `lamplighter:wayfarerArrived` | `systems/lamplighter.js` | — |
| `lamplighter:wayfarerInbound` | `systems/lamplighter.js` | — |
| `lamplighter:wayfarerLost` | `systems/lamplighter.js` | — |
| `lamplighter:wayfarerTurned` | `systems/lamplighter.js` | — |
| `landmark:artifactRecovered` | `systems/missionObjectiveOps.js` | `systems/world.js` |
| `lane:disrupted` | — | `testing/bots/adventureRoute.js` |
| `lane:facadeMiss` | `runtime/laneSystemFacades.js` | — |
| `lanternWard:serviceCommitted` | — | `systems/missions.js` |
| `lastShift:archive` | `ui/lastShiftPrompt.js` ×2 | — |
| `lastShift:archived` | `systems/lastShift.js` | — |
| `lastShift:cancelRecovery` | `ui/lastShiftPrompt.js` | — |
| `lastShift:cue` | `systems/lastShift.js` | `ui/lastShiftPrompt.js` |
| `lastShift:cueSurfaced` | `ui/lastShiftPrompt.js` | — |
| `lastShift:offer` | `systems/lastShift.js` | `ui/lastShiftPrompt.js` |
| `lastShift:readRecovery` | `ui/lastShiftPrompt.js` ×2 | — |
| `lastShift:recorderReturned` | `systems/lastShift.js` | — |
| `lastShift:recover` | `ui/lastShiftPrompt.js` | — |
| `lastShift:returnRecorder` | `ui/lastShiftPrompt.js` | — |
| `law:audit` | — | `systems/lawSecurity.js` |
| `law:custodyTransfer` | — | `systems/custodyConsequences.js`, `systems/lossLedger.js` |
| `law:fineAssessed` | — | `systems/plants/paperTrail.js`, `ui/impoundPayPrompt.js` |
| `law:fineChoice` | `ui/impoundPayPrompt.js` ×2, `ui/station/lawFineDesk.js` | `systems/lawSecurity.js` |
| `law:fineRefused` | — | `ui/impoundPayPrompt.js` |
| `law:impoundPay` | `ui/impoundPayPrompt.js` | `systems/lawSecurity.js` |
| `law:impoundPayOffer` | — | `ui/impoundPayPrompt.js` |
| `law:impoundPayRefused` | — | `ui/impoundPayPrompt.js` |
| `law:impoundPosted` | — | `systems/custodyConsequences.js` |
| `law:impoundRecovered` | — | `systems/custodyConsequences.js`, `systems/heat.js`, `ui/impoundPayPrompt.js` |
| `law:impoundReleased` | — | `ui/impoundPayPrompt.js` |
| `law:impoundWorked` | — | `systems/custodyConsequences.js` |
| `law:incidentOpened` | — | `systems/plants/paperTrail.js`, `systems/plants/witness.js`, `systems/traffic.js` |
| `law:killedAdjudicated` | — | `systems/factions.js` |
| `law:ladderFineOffer` | `systems/heat.js` | `systems/lawSecurity.js` |
| `law:obligationNoted` | — | `ui/impoundPayPrompt.js` |
| `law:obligationPaid` | — | `systems/factions.js`, `ui/impoundPayPrompt.js` |
| `law:playerSurrender` | — | `systems/lawSecurity.js` |
| `law:reportIncidentReceipt` | — | `systems/factions.js`, `systems/heat.js` |
| `law:sponsorOffer` | — | `ui/impoundPayPrompt.js` |
| `law:sponsorPay` | `ui/impoundPayPrompt.js` | `systems/lawSecurity.js` |
| `law:sponsorPayRefused` | — | `ui/impoundPayPrompt.js` |
| `law:sponsorSettled` | — | `systems/heat.js`, `ui/impoundPayPrompt.js` |
| `law:wantedCheckpointBroken` | — | `systems/heat.js` |
| `law:wantedSweepEscaped` | — | `systems/heat.js` |
| `law:warrantIssued` | `data/encounters/700-the-weighing.js` | — |
| `law:witnessChoice` | — | `systems/encounterDirector.js` |
| `law:witnessedAssault` | — | `systems/heat.js` |
| `lawfulInspection:choose` | `ui/lawfulInspectionPrompt.js` | `render/authoredMotion.js`, `systems/lawSecurity.js` |
| `lawfulInspection:offered` | — | `ui/lawfulInspectionPrompt.js` |
| `lawfulInspection:resolved` | — | `ui/lawfulInspectionPrompt.js` |
| `lawfulInspection:scanning` | — | `ui/lawfulInspectionPrompt.js` |
| `ledger:evidenceLinked` | `runtime/laneSimulationService.js`, `ui/shipLedgerPanel.js` | `systems/story.js` |
| `line:classChanged` | `systems/lineProgression.js` | `ui/lineClassMoment.js` |
| `line:recordStamped` | `systems/lineProgression.js` | — |
| `lineHead:barbHooked` | `combat/lineHeadBehaviors.js` | — |
| `lineHead:bellRing` | `combat/lineHeadBehaviors.js` | — |
| `lineHead:breakerSplit` | `combat/lineHeadBehaviors.js`, `systems/lineHeads.js` | — |
| `lineHead:lawfulMarked` | `combat/lineHeadBehaviors.js` | — |
| `lineHead:magnetAccrete` | `combat/lineHeadBehaviors.js` | — |
| `lineHead:sealed` | `systems/lineHeads.js` | — |
| `lineHead:sporeTagged` | `combat/lineHeadBehaviors.js` | — |
| `lineHead:stapled` | `systems/lineHeads.js` | — |
| `lineHead:sympathyTransfer` | `combat/lineHeadBehaviors.js` | — |
| `lineHead:tieExpired` | `combat/lineHeadBehaviors.js` | — |
| `lineHead:welded` | `combat/lineHeadBehaviors.js` | — |
| `longBerth:claim` | `ui/longBerthPrompt.js` | `systems/longBerth.js` |
| `longBerth:claimOffer` | `systems/longBerth.js` | `ui/longBerthPrompt.js` |
| `longBerth:restore` | `ui/longBerthPrompt.js` | `systems/longBerth.js` |
| `longBerth:restoreOffer` | `systems/longBerth.js` | `ui/longBerthPrompt.js` |
| `longBerth:stage` | `systems/longBerth.js` | `systems/crew.js` |
| `longBerth:trophy` | `systems/longBerth.js` | `systems/crew.js` |
| `loot:drop` | `systems/combat.js`, `systems/lootShards.js`, `systems/plants/pl62TheJanitor.js`, `systems/plants/pl63CrowdPleaser.js`, `systems/stuntGrammar.js` | `systems/mining.js` |
| `loot:magnetCaptured` | `systems/lootShards.js` | `audio/audioSystem.js` |
| `loot:manifestPayload` | `systems/lootShards.js` | `systems/missions.js`, `systems/traffic.js` ×2 |
| `loot:overflowConverted` | `systems/mining.js` | `audio/audioSystem.js` |
| `lossInvestigation:closed` | `systems/lossInvestigation.js` | — |
| `lossInvestigation:promoted` | `systems/lossInvestigation.js` | `systems/lossInvestigation.js` |
| `lossLedger:claimSurvey` | `systems/scanReveal.js` | `systems/lossLedger.js` |
| `lossLedger:priceMove` | `systems/lossLedger.js` | — |
| `lossLedger:recorded` | `systems/lossLedger.js` | `systems/factionPresence.js`, `systems/ships.js` |
| `machine:appealAccepted` | `systems/precursorMachines.js` | — |
| `machine:jurisdictionResolved` | `systems/machineWork.js` | — |
| `machine:repairCompleted` | `systems/machineWork.js` ×2 | — |
| `machine:tokenDelivered` | `systems/precursorMachines.js` ×2 | — |
| `machine:workpiecePlaced` | `systems/machineWork.js` | — |
| `mail:delivered` | `systems/mail.js` | — |
| `manifest:changed` | `systems/manifestGame.js` | `ui/screens/manifest.js` |
| `manifest:completed` | `systems/manifestGame.js` | — |
| `map:sectorCharted` | `systems/world.js` | `systems/economy.js` |
| `massSeed:cleared` | `systems/massSeed.js` | — |
| `massSeed:collapsed` | `systems/massSeed.js` ×4 | `render/authoredMotion.js` |
| `massSeed:collapsing` | `systems/massSeed.js` ×4 | `audio/audioSystem.js` |
| `massSeed:deployDenied` | `systems/massSeed.js` | — |
| `massSeed:deployed` | `systems/massSeed.js` | `audio/audioSystem.js`, `render/authoredMotion.js`, `render/vfx.js`, `systems/onboarding.js`, `systems/survivalRecords.js`, `ui/swarmTeaching.js` |
| `massSeed:destroyed` | `systems/massSeed.js` | — |
| `massSeed:locked` | `systems/massSeed.js` | `audio/audioSystem.js`, `render/authoredMotion.js`, `render/vfx.js` |
| `massSeed:locking` | `systems/massSeed.js` | `audio/audioSystem.js`, `render/vfx.js` |
| `massSeed:stakeCast` | `systems/massSeed.js` | `render/vfx.js` |
| `massSeed:stakeReleased` | `systems/massSeed.js` ×2 | `render/vfx.js` |
| `massSeed:staked` | `systems/massSeed.js` | `render/vfx.js` |
| `massSeed:tetherCut` | `systems/massSeed.js` | `audio/audioSystem.js`, `render/authoredMotion.js` |
| `massSeed:warning` | `systems/massSeed.js` | `audio/audioSystem.js` |
| `massline:bridleCut` | `systems/tetherGameplay.js` | `ui/stuntCallout.js` |
| `massline:bridleEnded` | `systems/tetherGameplay.js` ×3 | `ui/masslineHud.js` |
| `massline:bridleEndpointSelected` | `systems/tetherGameplay.js` | — |
| `massline:bridleLinked` | `systems/tetherGameplay.js` | — |
| `massline:bridleSetupEnded` | `systems/tetherGameplay.js` | — |
| `massline:cadenceChanged` | `systems/tetherGameplay.js` | — |
| `massline:flailOffer` | `systems/tetherGameplay.js` | `systems/rockCore.js` |
| `massline:npcCounterplay` | `systems/tetherGameplay.js` | — |
| `massline:npcLineCut` | `systems/tetherGameplay.js` | — |
| `massline:playerLineCut` | `systems/tetherGameplay.js` | `systems/gamepad.js` |
| `massline:recovered` | `systems/tumbleStates.js` | `render/vfx.js` |
| `massline:recovering` | `systems/tumbleStates.js` | `render/vfx.js` |
| `massline:releaseCancelled` | — | `audio/audioSystem.js` |
| `massline:releaseValidated` | `systems/masslineThrow.js` | `systems/plants/otherSide.js`, `systems/plants/towWatch.js`, `systems/presentationOrchestrator.js` |
| `massline:releaseWindow` | — | `ui/stuntCallout.js` |
| `massline:rideStarted` | `systems/tetherGameplay.js` | `ui/stuntCallout.js` |
| `massline:selfSling` | `systems/masslineThrow.js` | `systems/flightV3.js`, `systems/onboarding.js`, `ui/stuntCallout.js` |
| `massline:snareArmed` | `systems/masslineSnares.js` | `audio/audioSystem.js`, `render/authoredMotion.js` |
| `massline:snareCaught` | `systems/masslineSnares.js` | `systems/gamepad.js` |
| `massline:snareCut` | `systems/masslineSnares.js` | `audio/audioSystem.js` |
| `massline:snareDeployed` | `systems/masslineSnares.js` ×2 | `render/authoredMotion.js` |
| `massline:snareEnded` | `systems/masslineSnares.js` | `render/authoredMotion.js` |
| `massline:sweepImpact` | `systems/masslineImpacts.js` | `render/vfx.js`, `systems/masslineImpactDamage.js`, `systems/presentationOrchestrator.js`, `ui/stuntCallout.js` |
| `massline:threat` | `systems/masslineThreats.js` | `systems/presentationOrchestrator.js` |
| `massline:throw` | `systems/masslineThrow.js` | `render/camera.js`, `systems/gamepad.js`, `systems/lootShards.js`, `systems/mines.js`, `systems/missions.js`, `systems/onboarding.js`, `systems/swarmDrops.js`, `systems/tumbleStates.js`, `ui/stuntCallout.js`, `ui/swarmTeaching.js` |
| `massline:tumbleEnd` | `systems/tumbleStates.js` | `render/feel.js`, `render/shipMicroMotion.js` |
| `massline:tumbled` | `systems/tumbleStates.js` | `render/feel.js` |
| `matter:refused` | `matter/collectorKnot.js`, `systems/gyreSnare.js` ×2 | `ui/arsenalDenials.js` |
| `mercyService:completed` | `response/mercyService/live.js` | — |
| `mercyService:failedForward` | `response/mercyService/live.js` | — |
| `mercyService:order` | `ui/physicalJobsPrompt.js` | — |
| `mercyService:started` | `response/mercyService/live.js` | — |
| `mercyService:tool` | `ui/physicalJobsPrompt.js` | — |
| `mercyService:toolResult` | `response/mercyService/live.js` | — |
| `meridian:accountCharged` | `systems/faction_meridian.js` | — |
| `meridian:accountPaid` | `systems/faction_meridian.js` | — |
| `meridian:accountWarned` | `systems/faction_meridian.js` | — |
| `meridian:assessmentCharged` | `systems/faction_meridian.js` | — |
| `meridian:blacklistLifted` | `systems/faction_meridian.js` | — |
| `meridian:blacklisted` | `systems/faction_meridian.js` ×2 | — |
| `meridian:claimPosted` | `systems/faction_meridian.js` | — |
| `meridian:claimSettled` | `systems/faction_meridian.js` | — |
| `meridian:claimStolen` | `systems/faction_meridian.js` | — |
| `meridian:containerRecoupled` | `systems/faction_meridian.js` | — |
| `meridian:containerSold` | `data/encounters/701-spine-break.js` | — |
| `meridian:contractDefaulted` | `systems/faction_meridian.js` | — |
| `meridian:contractDelivered` | `systems/faction_meridian.js` | — |
| `meridian:contractExpired` | `systems/faction_meridian.js` | — |
| `meridian:contractPosted` | `systems/faction_meridian.js` | — |
| `meridian:contractTaken` | `systems/faction_meridian.js` | — |
| `meridian:convoyArrived` | `systems/faction_meridian.js` | — |
| `meridian:convoyDeparted` | `systems/faction_meridian.js` | — |
| `meridian:convoyLost` | `systems/faction_meridian.js` | — |
| `meridian:convoyRaided` | `systems/faction_meridian.js` | — |
| `meridian:couplerSnapped` | `systems/faction_meridian.js` | — |
| `meridian:deed` | `systems/faction_meridian.js` | — |
| `meridian:escortAsked` | `systems/faction_meridian.js` | — |
| `meridian:escortSigned` | `systems/faction_meridian.js` | — |
| `meridian:levyCollected` | `systems/faction_meridian.js` | — |
| `meridian:raiderPlucked` | `systems/faction_meridian.js` | — |
| `meridian:raiderRepelled` | `systems/faction_meridian.js` | — |
| `meridian:refused` | `systems/faction_meridian.js` | — |
| `meridian:repoFielded` | `systems/faction_meridian.js` | — |
| `meridian:tickerFloor` | `systems/faction_meridian.js` | — |
| `meridian:tier` | `systems/faction_meridian.js` | — |
| `meridian:verdictFiled` | `systems/faction_meridian.js` | — |
| `meridian:warrantLapsed` | `systems/faction_meridian.js` | — |
| `meridian:warrantPaid` | `systems/faction_meridian.js` | — |
| `meridian:warrantPosted` | `systems/faction_meridian.js` | — |
| `meridian:writPosted` | `systems/faction_meridian.js` | — |
| `meridian:writSettled` | `systems/faction_meridian.js` | — |
| `mines:armed` | `systems/mines.js` ×3 | `audio/audioSystem.js`, `render/ordnanceMotionPresentation.js` |
| `mines:capReached` | `systems/mines.js` | `audio/audioSystem.js` |
| `mines:detonated` | `systems/mines.js` | `audio/audioSystem.js` |
| `mines:expired` | `systems/mines.js` | `systems/survivalAnnounce.js` |
| `mines:placeRequest` | `systems/encounterScripts.js`, `systems/encounterScripts/weirAmbush.js`, `systems/impoundGrudge.js`, `systems/survivalArena.js`, `systems/swarmEvents.js` | `systems/mines.js` |
| `mines:placed` | `systems/mines.js` | `systems/survivalArena.js` |
| `mines:released` | `systems/mines.js` ×2 | `systems/survivalAnnounce.js` |
| `mines:struck` | `systems/mines.js` | `render/vfx.js` |
| `mines:triggered` | `systems/mines.js` | — |
| `mines:turned` | `systems/mines.js` | `render/vfx.js` |
| `mining:beamLocked` | `systems/mining.js` | — |
| `mining:bulkHaulDelivered` | `systems/mining.js` | `systems/missions.js`, `ui/prompts/bulkHaulTag.js` |
| `mining:bulkRequiresTether` | `systems/mining.js` | `systems/presentationOrchestrator.js`, `ui/prompts/bulkHaulTag.js` |
| `mining:heatChanged` | `systems/mining.js` | `ui/miningHud.js` |
| `mining:npcExtraction` | `systems/trafficRecoveryOps.js` | `systems/fieldDepletion.js` |
| `mining:podSplit` | `systems/mining.js` | — |
| `mining:richCoreChargeStart` | `systems/mining.js` | `render/asteroidMotionPresentation.js`, `systems/presentationOrchestrator.js`, `ui/miningHud.js` |
| `mining:richCoreCompleted` | `systems/mining.js` | `render/asteroidMotionPresentation.js`, `systems/presentationOrchestrator.js`, `ui/miningHud.js` |
| `mining:richCoreExposed` | `systems/mining.js` | `render/asteroidMotionPresentation.js`, `systems/presentationOrchestrator.js`, `ui/miningHud.js` |
| `mining:richCoreFizzle` | `systems/mining.js` | `render/asteroidMotionPresentation.js`, `systems/presentationOrchestrator.js`, `ui/miningHud.js` |
| `mining:rockSpent` | `systems/mining.js` | `systems/world.js` |
| `mining:seamHit` | `systems/mining.js` | `systems/presentationOrchestrator.js` |
| `mining:start` | `systems/mining.js` ×5 | `audio/audioSystem.js`, `render/asteroidMotionPresentation.js`, `render/authoredMotion.js` ×2, `render/vfx.js`, `systems/missions.js`, `systems/onboarding.js`, `systems/presentationOrchestrator.js`, `ui/miningHud.js`, `ui/worldObjectInteraction.js` |
| `mining:stop` | `systems/mining.js` | `audio/audioSystem.js`, `render/asteroidMotionPresentation.js`, `render/authoredMotion.js` ×2, `render/vfx.js`, `systems/presentationOrchestrator.js`, `ui/miningHud.js` |
| `mining:tick` | `systems/automation.js`, `systems/mining.js` | `audio/audioSystem.js`, `render/vfx.js`, `systems/heliosSharedCut.js`, `systems/presentationOrchestrator.js`, `ui/miningHud.js` |
| `mining:ventBonus` | `systems/mining.js` | `systems/onboarding.js`, `ui/miningHud.js` |
| `mining:ventReady` | `systems/mining.js` | `systems/presentationOrchestrator.js` |
| `mining:volatileCracked` | `systems/mining.js` | — |
| `mining:volatileRuptured` | `systems/mining.js` | — |
| `mining:yield` | `systems/mining.js` ×6 | `render/authoredMotion.js`, `render/vfx.js`, `systems/encounterDirector.js`, `systems/missions.js`, `systems/presentationOrchestrator.js`, `world/adventureXp.js` |
| `missile:guidanceLost` | `systems/weapons.js` | — |
| `mission:abandon` | `systems/moralTrap.js` | `systems/missions.js` |
| `mission:abandoned` | — | `systems/contractClauses.js` |
| `mission:accepted` | `systems/missions.js` | `audio/audioSystem.js`, `runtime/laneSimulationService.js`, `systems/aftermathWrecks.js`, `systems/contractClauses.js` ×2, `systems/economy.js`, `systems/encounterDirector.js`, `systems/faction_frontier.js`, `systems/fenceDesk.js`, `systems/moralTrap.js`, `systems/onboarding.js`, `testing/bots/adventureRoute.js`, `ui/screens/missionLog.js`, `ui/wreckChoicePrompt.js` |
| `mission:completed` | `missions/lanternWardStory.js`, `systems/missions.js` ×3 | `audio/audioSystem.js`, `save/saveSystem.js`, `systems/aftermathWrecks.js`, `systems/claims.js`, `systems/contractClauses.js` ×2, `systems/crew.js`, `systems/economyContracts.js`, `systems/encounterDirector.js`, `systems/faction_frontier.js`, `systems/factions.js`, `systems/fenceDesk.js`, `systems/lossLedger.js`, `systems/onboarding.js`, `systems/story.js`, `testing/bots/adventureRoute.js`, `ui/asteroid/asteroidScreen.js`, `ui/moralTrapPrompt.js`, `ui/screens/missionLog.js`, `world/adventureXp.js` |
| `mission:conditionBroken` | `systems/contractClauses.js`, `systems/missions.js` ×2 | `systems/missions.js` |
| `mission:conditionPending` | `systems/missions.js` | — |
| `mission:conditionProgress` | `systems/contractClauses.js`, `systems/missions.js` | — |
| `mission:conditionSatisfied` | `systems/contractClauses.js`, `systems/missions.js` ×2 | `systems/missions.js` |
| `mission:expired` | `systems/missions.js` | `audio/audioSystem.js`, `save/saveSystem.js`, `systems/aftermathWrecks.js`, `systems/contractClauses.js` ×2, `systems/encounterDirector.js`, `systems/factions.js`, `systems/fenceDesk.js`, `ui/screens/missionLog.js` |
| `mission:failed` | `systems/missions.js` | `audio/audioSystem.js`, `save/saveSystem.js`, `systems/aftermathWrecks.js`, `systems/contractClauses.js`, `systems/encounterDirector.js`, `systems/faction_frontier.js`, `systems/factions.js`, `systems/fenceDesk.js`, `systems/story.js`, `ui/moralTrapPrompt.js`, `ui/screens/missionLog.js` |
| `mission:forceEvent` | `data/encounters/1206-the-fire-sale.js`, `systems/economyContracts.js`, `systems/worldEvents/kit.js` | `systems/economy.js` |
| `mission:gateCleared` | `systems/missions.js` ×2 | — |
| `mission:offerBoarded` | `systems/missionBoardOps.js` | `systems/aftermathWrecks.js`, `systems/economyContracts.js` |
| `mission:offered` | `response/mercyService/live.js`, `systems/aftermathWrecks.js`, `systems/alienEcology.js`, `systems/careerContracts.js`, `systems/e1EncounterRuntime.js`, `systems/economyContracts.js`, `systems/lossInvestigation.js`, `systems/lossLedger.js`, `systems/postEndingReplay.js`, `systems/salvage.js`, `systems/uniqueWrecks.js` | `systems/economy.js`, `systems/lossInvestigation.js`, `systems/missions.js`, `systems/survivorPod.js` |
| `mission:setPieceTransition` | `systems/missions.js` | `systems/lossInvestigation.js` |
| `mission:setPieceTravelLine` | `systems/missionStoryOps.js` | — |
| `mission:spawnDeferred` | `systems/missionSpawningOps.js` | — |
| `mission:targetsProjected` | `systems/missionSpawningOps.js` | — |
| `mission:updated` | `missions/blackFlagMissions.js`, `missions/cinderRoute.js` ×2, `missions/furnaceWorksiteRuntime.js`, `missions/worksContractRuntime.js`, `systems/contractClauses.js` ×3, `systems/missionBoardOps.js` ×10, `systems/missionObjectiveOps.js` ×35, `systems/missionSpawningOps.js` ×9, `systems/missionStoryOps.js` ×16, `systems/missions.js` ×37, `systems/wakeHandoffRuntime.js`, `systems/workingBattlefieldRuntime.js` | `runtime/laneSimulationService.js`, `systems/contractClauses.js`, `ui/screens/missionLog.js`, `ui/station/screens/contracts.js` |
| `mission:venueFailure` | `response/mercyService/live.js`, `systems/wreckCourt.js` | `systems/missions.js` |
| `mission:venueProof` | `response/mercyService/live.js`, `systems/wreckCourt.js` | `systems/missions.js` |
| `mode:changed` | `core/simLaneCommands.js`, `main.js` ×4, `save/saveSystem.js` ×4 | `main.js` ×3, `render/feel.js`, `systems/autoTargetAssist.js`, `systems/input.js`, `systems/presentationAdapters.js`, `systems/scanner.js`, `systems/telekinesis.js`, `ui/contextWheel.js`, `ui/loadingPresenter.js`, `ui/masslineHud.js`, `ui/screenManager.js`, `ui/screens/mainMenu.js`, `ui/uiRoot.js` ×2 |
| `module:equipped` | `systems/ships.js` | `runtime/laneSimulationService.js`, `systems/onboarding.js` ×3, `systems/ships.js`, `systems/survivalDraft.js`, `systems/world.js` |
| `module:fitRefused` | `systems/ships.js` ×6 | `ui/station/screens/shipworks.js` ×2 |
| `module:granted` | `systems/ships.js` ×3 | — |
| `module:purchased` | `systems/ships.js` | `save/saveSystem.js`, `systems/onboarding.js`, `systems/survivalResults.js` |
| `module:sold` | `systems/ships.js` | `runtime/laneSimulationService.js` |
| `module:unequipped` | `systems/shipFitRepair.js`, `systems/ships.js` | `runtime/laneSimulationService.js`, `systems/ships.js`, `systems/survivalDraft.js`, `systems/world.js` |
| `moisture:loss` | `systems/moistureLoss.js` | — |
| `moment:amended` | `systems/momentDetector.js` | — |
| `moment:holyShit` | — | `render/feel.js`, `systems/gamepad.js` |
| `moralMemory:remember` | `data/encounters/1211-the-forecastle-vote.js` ×2 | `systems/encounterDirector.js` |
| `moralMemory:vengefulReturn` | `systems/e1EncounterRuntime.js` | `systems/encounterDirector.js` |
| `moralTrap:choose` | `ui/moralTrapPrompt.js` | `systems/moralTrap.js` |
| `moralTrap:resolved` | `systems/moralTrap.js` | `ui/moralTrapPrompt.js` |
| `moralTrap:revealed` | `systems/moralTrap.js` | `ui/moralTrapPrompt.js` |
| `morrow:launch` | `systems/morrow.js` | — |
| `morrow:met` | `systems/morrow.js` | — |
| `morrow:voice` | `systems/morrow.js` | — |
| `mothlight:identified` | `systems/mothlight.js` | `ui/mothlightPrompt.js` |
| `mothlight:lampReleased` | `systems/mothlight.js` | — |
| `mothlight:phase` | `systems/mothlight.js` | — |
| `namedAce:appeared` | `systems/encounterScripts.js` | — |
| `namedAce:fled` | — | `systems/encounterDirector.js` |
| `nav:abortRoute` | — | `systems/routeFollower.js` |
| `nav:autopilot` | `systems/flightV3.js` ×3, `systems/missions.js` ×2, `systems/world.js` | `systems/routeFollower.js`, `ui/input.js` |
| `nav:engageRoute` | `systems/routeFollower.js` | `systems/routeFollower.js` |
| `nav:flyToBerth` | — | `ui/input.js` |
| `nav:routeBrake` | — | `audio/audioSystem.js` |
| `nav:waypoint` | `features/industrialDisasters/runtime.js`, `save/saveSystem.js`, `systems/claims.js` ×2, `systems/encounterDirector.js` ×2, `systems/missionObjectiveOps.js` ×2, `systems/missionStoryOps.js`, `systems/missions.js` ×5, `systems/onboarding.js` ×2, `systems/world.js`, `ui/market/tradeLogic.js` | `render/authoredMotion.js` |
| `nemesis:encounterRejected` | `nemesis/encounterHost.js` | — |
| `nemesis:encounterStarted` | `nemesis/encounterHost.js` | — |
| `nemesis:escaped` | `nemesis/encounterHost.js` | — |
| `nemesis:spare` | `ui/nemesisComms.js` | — |
| `nest:waspsLaunched` | `data/encounters/705-the-nest.js` | — |
| `news:headline` | `systems/aftermathWrecks.js` ×2, `systems/e1EncounterRuntime.js`, `systems/lastShift.js`, `systems/nemesisSignals.js`, `systems/presentationOrchestrator.js`, `systems/trafficCausalChainOps.js`, `systems/trafficRecoveryOps.js`, `ui/marketNews.js` | — |
| `news:publish` | `data/encounters/1311-eris-last-pod.js` ×2, `data/encounters/362-the-salvage-watch.js` ×3, `data/encounters/365-the-grandee.js` ×3, `data/encounters/367-the-salvage-tail.js` ×3, `systems/aftermathWrecks.js` ×2, `systems/blindWelderRuntime.js`, `systems/choirReliefBerth.js` ×2, `systems/claims.js` ×4, `systems/crSituationKit.js`, `systems/driftAuctionRuntime.js` ×3, `systems/eighthBellRuntime.js`, `systems/factions.js` ×2, `systems/glueMeetMassRuntime.js`, `systems/heliosClaimOpening.js` ×2, `systems/impoundGrudge.js`, `systems/impoundLot.js`, `systems/memorialThief.js`, `systems/npcJobsRuntime.js`, `systems/presentationOrchestrator.js`, `systems/runawayKilnRuntime.js` ×2, `systems/special500Director.js`, `systems/special500Spectacle.js`, `systems/trafficCausalChainOps.js`, `systems/trafficJobOps.js`, `systems/uniqueWrecks.js` ×3, `systems/world.js` ×2, `systems/worldClock.js`, `systems/worldPressure.js`, `ui/watchlistHud.js` | — |
| `news:render` | `ui/hud.js` | — |
| `npc:hailed` | `systems/barkDirector.js` ×2 | `render/authoredMotion.js` |
| `npcJobs:towAssistComplete` | `systems/npcJobsRuntime.js` | `systems/scanner.js` |
| `npcJobs:towAssistLost` | `systems/npcJobsRuntime.js` ×3 | `systems/missions.js`, `systems/scanner.js` |
| `npcjobs:approach` | — | `features/breakwaterSpur/runtime.js` |
| `npcjobs:arrived` | — | `features/breakwaterSpur/runtime.js` |
| `npcjobs:closeCall` | `systems/npcJobsRuntime.js` | — |
| `npcjobs:complete` | — | `features/breakwaterSpur/runtime.js`, `systems/traffic.js` |
| `npcjobs:crewResponse` | `systems/npcJobsRuntime.js` | — |
| `npcjobs:cycle` | — | `systems/traffic.js` ×2 |
| `npcjobs:depart` | — | `features/breakwaterSpur/runtime.js` |
| `npcjobs:distress` | `systems/npcJobsRuntime.js` | `systems/traffic.js` |
| `npcjobs:errand` | `systems/laneErrands.js` | — |
| `npcjobs:hold` | — | `systems/traffic.js` |
| `npcjobs:load` | — | `features/breakwaterSpur/runtime.js`, `systems/traffic.js` |
| `npcjobs:loadEmpty` | `systems/npcJobsRuntime.js` ×2 | — |
| `npcjobs:lotClaimed` | `systems/npcJobsRuntime.js` | `ui/station/barContacts.js` |
| `npcjobs:lotPosted` | `systems/npcJobsRuntime.js` | `ui/station/barContacts.js` |
| `npcjobs:lotReplaced` | `systems/npcJobsRuntime.js` | — |
| `npcjobs:minerRelocated` | `systems/npcJobsRuntime.js` | `render/authoredMotion.js` |
| `npcjobs:oncallTenderRetired` | `systems/npcJobsRuntime.js` | — |
| `npcjobs:resumed` | `systems/npcJobsRuntime.js` | — |
| `npcjobs:surveyMarked` | `systems/npcJobsRuntime.js` | — |
| `npcjobs:threatened` | `systems/npcJobsRuntime.js` | `render/npcJobSignatureVfx.js` ×2 |
| `npcjobs:unload` | — | `features/breakwaterSpur/runtime.js`, `systems/traffic.js` |
| `npcjobs:work` | — | `systems/traffic.js` |
| `npcjobs:yardDispatch` | `systems/npcJobsRuntime.js` | `systems/stationSideEventDirector.js` |
| `npcjobs:yardDispatchDone` | `systems/npcJobsRuntime.js` | — |
| `occupation:delivered` | `systems/scavengerOccupationSwitch.js` | — |
| `occupation:licensed` | `systems/scavengerOccupationSwitch.js` | — |
| `occupation:lost` | `systems/scavengerOccupationSwitch.js` ×2 | — |
| `occupation:recommissioned` | `systems/scavengerOccupationSwitch.js` | — |
| `occupation:settled` | `systems/scavengerOccupationSwitch.js` | — |
| `occupation:switched` | `systems/scavengerOccupationSwitch.js` | — |
| `onboarding:rangePrompt` | `systems/onboarding.js` ×3 | — |
| `onboarding:rosterPrewarm` | `systems/onboarding.js` | — |
| `onboarding:swingClinic` | `systems/onboarding.js` | — |
| `optic:beamContact` | `systems/combat.js` | — |
| `optic:contact` | `systems/weapons.js` ×2 | `audio/audioSystem.js` |
| `optic:rekindled` | — | `audio/audioSystem.js` |
| `orrinWitness:ensureEvidence` | `systems/story.js` | `systems/world.js` |
| `orrinWitness:evidenceEnsured` | `systems/world.js` | `systems/story.js` |
| `orrinWitness:evidenceRecovered` | `systems/story.js` | — |
| `orrinWitness:submitted` | `systems/story.js` | — |
| `pallas:shift` | `systems/pallasWorkLoop.js` | — |
| `pallasHiddenCache:cargoChanged` | `systems/world.js` | — |
| `pallasHiddenCache:choose` | `ui/recoveryEncounterPrompt.js` | `systems/world.js` |
| `pallasHiddenCache:clueRecovered` | `systems/world.js` | — |
| `pallasHiddenCache:decisionReady` | `systems/world.js` | `ui/recoveryEncounterPrompt.js` |
| `pallasHiddenCache:pickupReady` | `systems/world.js` | — |
| `pallasHiddenCache:resolved` | `systems/world.js` | `ui/recoveryEncounterPrompt.js` |
| `palletJack:drop` | `ui/palletJackPrompt.js` | — |
| `palletJack:lost` | `systems/palletJack.js` | — |
| `palletJack:offer` | `systems/palletJack.js` | `ui/palletJackPrompt.js` |
| `palletJack:phase` | `systems/palletJack.js` | — |
| `palletJack:released` | `systems/palletJack.js` | — |
| `palletJack:trail` | `ui/palletJackPrompt.js` | — |
| `patrol:proximity` | `systems/encounterScripts.js`, `systems/faction_verge.js` | `systems/economy.js`, `systems/moralTrap.js` |
| `patrolBait:cleared` | `systems/patrolBait.js` | — |
| `patrolBait:opened` | `systems/patrolBait.js` | — |
| `patrolBait:voice` | `systems/patrolBait.js` | — |
| `pds:intercept` | `systems/countermeasures.js` | `audio/audioSystem.js` |
| `physics:authorityStalled` | — | `ui/toasts.js` |
| `physics:contactsCompleted` | — | `systems/collisionConsequences.js`, `systems/survivalArena.js` |
| `physics:floorLanding` | `core/physics.js` | `audio/audioSystem.js`, `render/vfx.js`, `systems/survivalArena.js` |
| `physics:impact` | `core/physics.js` ×2 | `audio/audioSystem.js`, `combat/kernel.js`, `features/breakwaterSpur/runtime.js`, `features/industrialDisasters/physicalSite.js`, `features/rigWorkshop/cargoImpact.js`, `missions/racingOpponents.js`, `render/asteroidMotionPresentation.js`, `render/feel.js`, `render/shipMicroMotion.js`, `render/vfx.js`, `systems/aftermathWrecks.js`, `systems/asteroidSites.js`, `systems/collisionConsequences.js`, `systems/encounterDirector.js`, `systems/environmentMaterials.js`, `systems/environmentalMachinery.js`, `systems/fields.js`, `systems/flightV3.js`, `systems/fragileCargo.js`, `systems/gamepad.js`, `systems/heistFacilities.js`, `systems/impulseCharges.js`, `systems/lootShards.js`, `systems/masslineImpactDamage.js`, `systems/masslineImpacts.js`, `systems/missions.js`, `systems/npcJobsRuntime.js`, `systems/plants/busDoesntMove.js`, `systems/plants/doorstop.js`, `systems/plants/ducklings.js`, `systems/plants/oneYank.js`, `systems/plants/otherSide.js`, `systems/plants/snaggedPod.js`, `systems/plants/sweepingLine.js`, `systems/reactiveMatter.js`, `systems/roadRage.js` ×2, `systems/runSession.js`, `systems/ships.js`, `systems/survivalArena.js`, `systems/survivalResults.js`, `systems/swarmArena.js`, `systems/swarmDrops.js`, `systems/volatileExposure.js`, `testing/motionScenarios.js` |
| `pickup:collected` | `core/physics.js`, `systems/combat.js`, `systems/mining.js` ×2, `systems/uniqueWrecks.js` | `audio/audioSystem.js`, `render/vfx.js`, `systems/economy.js`, `systems/encounterDirector.js`, `systems/faction_meridian.js`, `systems/lawSecurity.js`, `systems/mining.js`, `systems/missions.js`, `systems/onboarding.js`, `systems/plants/busDoesntMove.js`, `systems/plants/litter.js`, `systems/plants/snaggedPod.js`, `systems/presentationOrchestrator.js`, `systems/scramblePlant.js`, `systems/swarmDrops.js`, `systems/swarmEvents.js`, `systems/swarmFloor.js`, `systems/swarmSupply.js`, `systems/tetherGameplay.js`, `systems/traffic.js` ×6, `systems/world.js` ×5, `ui/swarmTeaching.js` |
| `pilot:comboDetonated` | `systems/fields.js` | — |
| `pilot:levelUp` | — | `render/vfx.js` |
| `pilot:nodeRequested` | — | `systems/runSession.js` |
| `pilot:nodeTaken` | — | `render/vfx.js` |
| `pilot:respecRequested` | — | `systems/runSession.js` |
| `pilot:xpEarned` | `world/adventureXp.js` | `systems/runSession.js` |
| `pirateDisengage:surrenderOffer` | — | `ui/pirateParleyPrompt.js` |
| `pirateDisengage:triggered` | `data/encounters/344-opening-hauler-raid.js` | `systems/combatOutcome.js`, `systems/encounterDirector.js`, `testing/bots/adventureRoute.js` |
| `pirateDisengage:verdict` | `ui/pirateParleyPrompt.js` | — |
| `pirateDisengage:yieldResolved` | — | `ui/pirateParleyPrompt.js` |
| `pirateParley:choose` | `ui/pirateParleyPrompt.js` | `systems/pirateParley.js` |
| `pirateParley:demand` | `systems/scanner.js` | `ui/pirateParleyPrompt.js` |
| `pirateParley:resolved` | — | `systems/combatOutcome.js`, `ui/pirateParleyPrompt.js` |
| `pirateParley:started` | — | `systems/combatOutcome.js` |
| `pitborn:ballastAccreted` | `systems/faction_pitborn.js` | — |
| `pitborn:ballastHorn` | `systems/faction_pitborn.js` | — |
| `pitborn:ballastNamed` | `systems/faction_pitborn.js` | — |
| `pitborn:ballastStart` | `systems/faction_pitborn.js` | — |
| `pitborn:blacklistLifted` | `systems/faction_pitborn.js` | — |
| `pitborn:blacklisted` | `systems/faction_pitborn.js` | — |
| `pitborn:claimExtracted` | `systems/faction_pitborn.js` | — |
| `pitborn:claimFiled` | `systems/faction_pitborn.js` | — |
| `pitborn:claimForeclosed` | `systems/faction_pitborn.js` | — |
| `pitborn:claimJumped` | `systems/faction_pitborn.js` | — |
| `pitborn:claimLapsed` | `systems/faction_pitborn.js` | — |
| `pitborn:claimSold` | `systems/faction_pitborn.js` | — |
| `pitborn:collectorDown` | `systems/faction_pitborn.js` | — |
| `pitborn:collectorsOut` | `systems/faction_pitborn.js` | — |
| `pitborn:crowdStyle` | `systems/faction_pitborn.js` | — |
| `pitborn:crowdTier` | `systems/faction_pitborn.js` | — |
| `pitborn:cullSettled` | `systems/faction_pitborn.js` | — |
| `pitborn:debtDueSoon` | `systems/faction_pitborn.js` | — |
| `pitborn:debtEscalated` | `systems/faction_pitborn.js` | — |
| `pitborn:debtPaid` | `systems/faction_pitborn.js` | — |
| `pitborn:debtPosted` | `systems/faction_pitborn.js` | — |
| `pitborn:debtSettled` | `systems/faction_pitborn.js` | — |
| `pitborn:debtWrittenOff` | `systems/faction_pitborn.js` | — |
| `pitborn:deed` | `systems/faction_pitborn.js` | — |
| `pitborn:dividend` | `systems/faction_pitborn.js` | — |
| `pitborn:fined` | `systems/faction_pitborn.js` | — |
| `pitborn:levyCollected` | `systems/faction_pitborn.js` | — |
| `pitborn:marketBought` | `systems/faction_pitborn.js` | — |
| `pitborn:marketDelisted` | `systems/faction_pitborn.js` ×5 | — |
| `pitborn:marketListed` | `systems/faction_pitborn.js` ×2 | — |
| `pitborn:quotaPosted` | `systems/faction_pitborn.js` | — |
| `pitborn:quotaProgress` | `systems/faction_pitborn.js` | — |
| `pitborn:quotaSettled` | `systems/faction_pitborn.js` | — |
| `pitborn:refused` | `systems/faction_pitborn.js` | — |
| `pitborn:scoreboard` | `systems/faction_pitborn.js` | — |
| `pitborn:shareBought` | `systems/faction_pitborn.js` | — |
| `pitborn:shareSold` | `systems/faction_pitborn.js` | — |
| `pitborn:suspicionFiled` | `systems/faction_pitborn.js` | — |
| `pitborn:suspicionWarned` | `systems/faction_pitborn.js` | — |
| `pitborn:tier` | `systems/faction_pitborn.js` | — |
| `pitborn:yardmasterDown` | `systems/faction_pitborn.js` | — |
| `pitborn:yardmasterStripped` | `systems/faction_pitborn.js` | — |
| `planet:bandFirst` | `systems/planetRuntime.js` | `systems/onboarding.js` |
| `planet:collector` | `systems/planetRuntime.js` | `audio/audioSystem.js`, `render/authoredMotion.js`, `systems/onboarding.js` |
| `planet:harvest` | `systems/planetRuntime.js` | `audio/audioSystem.js`, `systems/missions.js` |
| `planet:harvestDenied` | `systems/planetRuntime.js` | `audio/audioSystem.js` |
| `planet:npcHarvest` | `systems/planetRuntime.js` | — |
| `planet:plungeStage` | `systems/planetRuntime.js` ×2 | `audio/audioSystem.js` |
| `planet:recoveryBurn` | `systems/planetRuntime.js` | `audio/audioSystem.js` |
| `planet:registered` | `systems/planetRuntime.js` | — |
| `planet:unregistered` | `systems/planetRuntime.js` | — |
| `plants:stalledStringFlash` | `systems/plants/stalledStringPlant.js` | — |
| `plants:wrongWayStandDown` | `systems/plants/wrongWay.js` | — |
| `player:death` | `systems/combat.js` ×2, `systems/world.js` | `audio/audioSystem.js`, `features/stormChase/runtime.js`, `render/feel.js`, `render/shipMicroMotion.js`, `render/timeBeats.js`, `render/vfx.js`, `save/saveSystem.js`, `sim/killcamTape.js`, `systems/aftermathWrecks.js`, `systems/crew.js`, `systems/encounterDirector.js`, `systems/flightV3.js`, `systems/input.js`, `systems/lawSecurity.js`, `systems/lossLedger.js`, `systems/masslineTelemetry.js`, `systems/missions.js`, `systems/onboarding.js`, `systems/plants/pl88Crowd.js`, `systems/shieldPylons.js`, `systems/special500DeathBell.js`, `systems/special500ReadEverything.js`, `systems/surrenderRecovery.js`, `systems/survivalResults.js`, `systems/survivalRun.js`, `systems/survivorPod.js`, `systems/tetherGameplay.js`, `systems/world.js`, `systems/yardRaid.js`, `ui/confirm.js`, `ui/impoundPayPrompt.js`, `ui/survivalHud.js` |
| `player:recoveryFailed` | `systems/combat.js` | `ui/screens/gameOver.js` |
| `player:recoveryRequested` | `ui/screens/gameOver.js` ×2 | `systems/combat.js` |
| `player:respawn` | `systems/combat.js` | `audio/audioSystem.js`, `render/shipMicroMotion.js`, `save/saveSystem.js` ×2, `sim/killcamTape.js`, `systems/flightV3.js`, `systems/input.js`, `systems/missions.js`, `systems/tetherGameplay.js`, `ui/screens/gameOver.js` |
| `player:scannedByPatrol` | `systems/economy.js` | `render/authoredMotion.js`, `render/vfx.js`, `systems/lawSecurity.js`, `systems/missions.js` |
| `poi:discovered` | `data/encounters/1310-tether-memorial-line.js`, `systems/world.js` ×5 | `audio/audioSystem.js`, `systems/encounterDirector.js`, `systems/world.js`, `world/adventureXp.js` |
| `poi:identified` | `systems/world.js` ×2 | `systems/encounterDirector.js`, `systems/missions.js`, `systems/world.js` |
| `postEndingReplay:cycleCompleted` | — | `systems/sectorSim.js`, `ui/screens/missionLog.js` |
| `postEndingReplay:route` | `systems/postEndingReplay.js` | `ui/screens/missionLog.js` |
| `presentation:audioCue` | `render/vfx.js`, `systems/presentationAdapters.js` ×2 | — |
| `presentation:cameraCue` | `systems/presentationAdapters.js` | — |
| `presentation:caption` | `audio/audioSystem.js`, `features/breakwaterSpur/presentation.js`, `features/salvageTender/presentation.js`, `systems/asteroidSites.js` ×2, `systems/factionPresence.js` ×5, `systems/presentationAdapters.js`, `systems/shipjack.js`, `systems/story.js` ×2 | — |
| `presentation:cue` | `data/encounters/8301-the-shelf-drop.js`, `data/encounters/8303-the-blackout-courier.js` ×3, `data/encounters/8305-countersign.js`, `data/encounters/8306-fourth-toll.js` ×2, `features/derelictExpedition/runtime.js`, `systems/aftermathWrecks.js`, `systems/cargo.js`, `systems/planetRuntime.js`, `systems/salvageActions.js` ×2 | `audio/audioSystem.js`, `render/vfx.js` ×3, `systems/presentationAdapters.js` |
| `presentation:cueApplied` | `systems/presentationAdapters.js` | — |
| `presentation:powerOutcome` | `systems/powerVerbs.js` | `render/vfx.js` |
| `presentation:uiCue` | `systems/presentationAdapters.js` ×2 | — |
| `presentation:vfxCue` | `combat/kernel.js`, `data/encounters/1322-the-shadow-ring.js`, `features/towjaw/presentation.js`, `render/feel.js`, `render/shipMicroMotion.js`, `render/vfx.js`, `systems/bombs.js`, `systems/fields.js` ×4, `systems/hullBurst.js` ×5, `systems/massSeed.js` ×4, `systems/masslineThrow.js`, `systems/missions.js` ×2, `systems/planetRuntime.js`, `systems/presentationAdapters.js`, `systems/special500DockLedger.js`, `systems/special500Spectacle.js` ×2, `systems/tumbleStates.js` ×2, `systems/volatileExposure.js` ×2, `systems/weapons.js` ×4 | `render/vfx.js` |
| `projectile:bank` | — | `render/vfx.js` |
| `projectile:bounced` | `systems/weapons.js` | `render/vfx.js`, `systems/runSession.js`, `systems/survivalResults.js` |
| `projectile:hit` | `core/physics.js` ×2, `data/encounters/705-the-nest.js`, `systems/sectorSim.js` | `audio/audioSystem.js`, `combat/tetherWebs.js`, `render/vfx.js`, `runtime/laneSimulationService.js`, `systems/bombs.js`, `systems/combat.js`, `systems/gamepad.js`, `systems/missions.js`, `systems/runSession.js` |
| `projectile:nearMiss` | `core/physics.js` | `audio/audioSystem.js`, `systems/presentationOrchestrator.js` |
| `projectile:pierced` | `systems/weapons.js` | `systems/runSession.js`, `systems/survivalResults.js` |
| `projectile:ricochet` | — | `render/vfx.js` |
| `quiet:routeSold` | `data/encounters/702-the-swap.js` | — |
| `quill:archiveRebound` | `systems/quill.js` | — |
| `quill:errandAnswered` | `systems/quill.js` | — |
| `quill:errandArmed` | `systems/quill.js` | — |
| `quill:folioBurned` | `systems/quill.js` | — |
| `quill:folioMinted` | `systems/quill.js` | — |
| `quill:folioSeized` | `systems/quill.js` | — |
| `quill:folioSold` | `systems/quill.js` | — |
| `quill:forgeryDetected` | `systems/quill.js` | — |
| `quill:redactorKilled` | `systems/quill.js` | — |
| `quill:redactorSpawned` | `systems/quill.js` | — |
| `quill:redactorWithdrew` | `systems/quill.js` | — |
| `race:abort` | — | `systems/missions.js` |
| `race:ended` | `systems/missions.js` | — |
| `race:launchFailed` | — | `save/saveSystem.js` |
| `race:reset` | — | `systems/missions.js` |
| `race:restart` | `ui/input.js` | `systems/missions.js` |
| `race:restarted` | `systems/missions.js` | — |
| `race:toggleView` | `ui/input.js` ×2 | — |
| `range:opened` | `ui/screens/range.js` | `systems/onboarding.js` |
| `ravel:cast` | `systems/ravel.js` | — |
| `ravel:destroyed` | `systems/ravel.js` | — |
| `ravel:hit` | `systems/ravel.js` | — |
| `ravel:pacified` | `systems/ravel.js` | — |
| `ravel:telegraph` | `systems/ravel.js` | — |
| `ravel:unthreaded` | `systems/ravel.js` | — |
| `ravel:voice` | `systems/ravel.js` | — |
| `reach:trophyHung` | `data/encounters/705-the-nest.js` | — |
| `recovery:choose` | `ui/recoveryEncounterPrompt.js` | — |
| `recovery:completed` | — | `ui/recoveryEncounterPrompt.js` |
| `recovery:vent` | `ui/recoveryEncounterPrompt.js` | — |
| `redKite:aborted` | `systems/redKite.js` | — |
| `redKite:course` | `ui/redKitePrompt.js` | — |
| `redKite:finished` | `systems/redKite.js` | — |
| `redKite:offer` | `systems/redKite.js` | `ui/redKitePrompt.js` |
| `redKite:start` | `ui/redKitePrompt.js` | — |
| `redKite:started` | `systems/redKite.js` | — |
| `regionalEcology:applied` | — | `ui/sectorPostcard.js` |
| `regionalEcology:changed` | — | `ui/sectorPostcard.js` |
| `relic:fitted` | `data/relics.js` | — |
| `repair:canisterApplied` | `systems/combat.js` | — |
| `rescuedWorker:returned` | `systems/rescuedWorkerReturn.js` | — |
| `research:pointsChanged` | `systems/missionObjectiveOps.js` ×4, `systems/missionStoryOps.js`, `systems/missions.js` ×2 | `ui/alerts.js` |
| `resonance:patrolQueued` | `systems/encounterDirector.js` | — |
| `resonance:scanCompleted` | `systems/scanner.js` | `systems/encounterDirector.js` |
| `rhythm:phase` | `systems/encounterDirector.js` | — |
| `rigWorkshop:changed` | `features/rigWorkshop/runtime.js` | — |
| `rigWorkshop:delivered` | `features/rigWorkshop/jobs.js` | — |
| `rigWorkshop:feedback` | `features/rigWorkshop/runtime.js` | — |
| `rigWorkshop:prompt` | `features/rigWorkshop/runtime.js` | — |
| `rigWorkshop:promptClosed` | `features/rigWorkshop/runtime.js` | — |
| `rookWreck:appraised` | `systems/rookBooth.js` | — |
| `rookWreck:countered` | `systems/rookBooth.js` | — |
| `rookWreck:delivered` | `systems/rookBooth.js` | `systems/missions.js` |
| `rookWreck:disputeFiled` | `systems/rookBooth.js` | — |
| `rookWreck:offerLapsed` | `systems/rookBooth.js` | — |
| `rookWreck:padRefused` | `systems/rookBooth.js` | — |
| `rubric:destroyed` | `systems/rubric.js` | — |
| `rubric:last` | `systems/rubric.js` | — |
| `rubric:marked` | `systems/rubric.js` | — |
| `rubric:voice` | `systems/rubric.js` | — |
| `ruckus:pulse` | `systems/ruckus.js` | — |
| `ruckus:retrieved` | `systems/ruckus.js` | — |
| `ruckus:state` | `systems/ruckus.js` | — |
| `ruckus:voice` | `systems/ruckus.js` | — |
| `rumor:ghostConvoy` | `systems/lossLedger.js` | `ui/station/barContacts.js` |
| `run:arenaIntroComplete` | — | `systems/survivalRun.js` |
| `run:awardRequested` | `systems/swarmBrood.js`, `systems/swarmEvents.js` ×2, `ui/sandbox/sandboxSetup.js` ×2 | `systems/runSession.js`, `systems/swarmDrops.js` |
| `run:awarded` | — | `runtime/laneSimulationService.js`, `systems/survivalRun.js`, `systems/swarmFloor.js`, `ui/survivalHud.js` |
| `run:beginRequested` | `ui/sandbox/sandboxSetup.js` ×2 | `systems/runSession.js` |
| `run:breathEndRequested` | — | `systems/survivalRun.js` |
| `run:circuitChoiceApplied` | — | `systems/survivalDraft.js` |
| `run:circuitChoiceRequested` | — | `systems/survivalRun.js` |
| `run:comboSeen` | — | `systems/swarmJuice.js` |
| `run:draftLockChanged` | — | `runtime/laneSimulationService.js` |
| `run:draftLockRequested` | — | `systems/survivalDraft.js` |
| `run:draftPickRequested` | `ui/loadingPresenter.js` ×2, `ui/screens/crucibleDraft.js` ×2 | `systems/survivalDraft.js` |
| `run:draftRerollRequested` | — | `systems/survivalDraft.js` |
| `run:draftResolved` | — | `systems/survivalRun.js`, `ui/loadingPresenter.js` |
| `run:endRequested` | `save/saveSystem.js` | `systems/runSession.js` |
| `run:ended` | — | `audio/audioSystem.js`, `render/feel.js`, `systems/fields.js`, `systems/mines.js`, `systems/survivalAnnounce.js`, `systems/survivalArena.js`, `systems/survivalDraft.js`, `systems/survivalResults.js`, `systems/survivalRun.js`, `systems/survivalWave.js`, `systems/swarmArena.js`, `systems/swarmChain.js`, `systems/swarmDrops.js`, `systems/swarmElites.js`, `systems/swarmEvents.js`, `systems/swarmFortify.js`, `systems/swarmJuice.js`, `systems/swarmLegendaries.js`, `systems/swarmSupply.js`, `ui/capitalBossOverlayMount.js`, `ui/contextWheel.js`, `ui/hud.js`, `ui/loadingPresenter.js`, `ui/stuntCallout.js`, `ui/survivalHud.js`, `ui/swarmJuiceHud.js`, `ui/swarmTeaching.js` |
| `run:extractionRequested` | `systems/survivalExtraction.js` | `systems/survivalRun.js` |
| `run:levelUp` | — | `systems/survivalAnnounce.js`, `ui/survivalHud.js` |
| `run:loadoutReady` | `ui/sandbox/sandboxSetup.js` | `systems/ships.js`, `systems/survivalRun.js`, `systems/swarmSupply.js`, `systems/world.js` |
| `run:modifierChosen` | — | `systems/survivalRun.js` |
| `run:modifierRecordRequested` | `ui/sandbox/sandboxSetup.js` | `systems/runSession.js` |
| `run:modifierRecorded` | — | `systems/survivalArena.js` |
| `run:objectiveKill` | — | `ui/swarmJuiceHud.js` |
| `run:openingLessonReleased` | — | `systems/survivalAnnounce.js`, `systems/survivalArena.js`, `systems/swarmArena.js` |
| `run:openingPrepareRequested` | `ui/sandbox/sandboxSetup.js` | `systems/survivalRun.js` |
| `run:partialBankRequested` | `systems/survivalExtraction.js` | `systems/survivalRun.js` |
| `run:pilotCardRequested` | — | `systems/runSession.js` |
| `run:pilotOffered` | — | `audio/audioSystem.js` |
| `run:pilotRerollRequested` | — | `systems/runSession.js` |
| `run:primitiveRanked` | — | `audio/audioSystem.js`, `systems/swarmJuice.js` |
| `run:refitChanged` | — | `ui/screens/crucibleDraft.js` |
| `run:refitCloseRequested` | `ui/screens/crucibleDraft.js` ×2 | `systems/survivalDraft.js` |
| `run:refitClosed` | — | `systems/survivalRun.js` |
| `run:refitFitRequested` | — | `systems/survivalDraft.js` |
| `run:refitSellRequested` | — | `systems/survivalDraft.js` |
| `run:refitStripRequested` | — | `systems/survivalDraft.js` |
| `run:resultsReady` | — | `systems/achievements.js`, `ui/capitalBossOverlayMount.js`, `ui/stuntCallout.js`, `ui/swarmTeaching.js`, `ui/uiRoot.js` |
| `run:retireRequested` | — | `systems/runSession.js` |
| `run:roleProblemStamped` | `systems/survivalSwarm.js` | — |
| `run:spendRejected` | — | `runtime/laneSimulationService.js`, `systems/survivalDraft.js`, `systems/swarmFloor.js` |
| `run:spendRequested` | `systems/swarmCourseTwists.js` | `systems/runSession.js` |
| `run:spent` | — | `runtime/laneSimulationService.js`, `systems/survivalDraft.js`, `systems/swarmFloor.js` |
| `run:started` | — | `audio/audioSystem.js`, `render/camera.js`, `render/feel.js`, `runtime/laneSimulationService.js`, `save/saveSystem.js`, `sim/killcamTape.js`, `systems/achievements.js`, `systems/combatOutcome.js`, `systems/plants/pl70HadEnough.js`, `systems/survivalAnnounce.js`, `systems/survivalResults.js`, `systems/survivalRun.js`, `systems/swarmArena.js`, `systems/swarmChain.js`, `systems/swarmDrops.js`, `systems/swarmElites.js`, `systems/swarmEvents.js`, `systems/swarmFortify.js`, `systems/swarmJuice.js`, `systems/swarmLegendaries.js`, `systems/swarmSupply.js`, `systems/travelLanes.js`, `ui/alerts.js`, `ui/contextWheel.js`, `ui/survivalHud.js`, `ui/swarmJuiceHud.js`, `ui/swarmTeaching.js`, `ui/uiRoot.js` |
| `run:swarmDeepContinued` | — | `systems/survivalResults.js`, `ui/uiRoot.js` |
| `run:swarmDeepRequested` | `ui/screens/crucible.js` ×2 | `systems/survivalRun.js` |
| `run:threatRequested` | — | `systems/runSession.js` |
| `run:transitionRequested` | `systems/survivalRun.js` | `systems/runSession.js` |
| `run:transitioned` | — | `systems/fields.js`, `systems/mines.js`, `systems/runSession.js`, `systems/survivalAnnounce.js`, `systems/survivalDraft.js`, `systems/survivalResults.js`, `systems/survivalRun.js`, `systems/survivalWave.js`, `systems/swarmSupply.js` |
| `run:waveCleared` | `runtime/laneSimulationService.js` | `systems/achievements.js`, `systems/fields.js`, `systems/mines.js`, `systems/survivalAnnounce.js`, `systems/survivalArena.js`, `systems/survivalResults.js`, `systems/swarmEvents.js`, `systems/swarmLegendaries.js` |
| `run:waveIntroComplete` | — | `systems/survivalRun.js` |
| `run:waveMaterialized` | — | `systems/survivalAnnounce.js` |
| `run:wavePlanFailed` | — | `systems/survivalResults.js` |
| `run:wavePlanned` | — | `systems/survivalAnnounce.js`, `systems/survivalArena.js`, `systems/survivalWave.js`, `systems/swarmArena.js`, `systems/swarmFortify.js`, `systems/swarmJuice.js`, `systems/tetherGameplay.js`, `ui/alerts.js`, `ui/survivalHud.js` |
| `run:waveProgress` | — | `ui/survivalHud.js` |
| `run:waveStarted` | — | `systems/survivalAnnounce.js`, `systems/survivalResults.js`, `systems/survivalWave.js`, `systems/swarmArena.js`, `systems/swarmEvents.js`, `systems/swarmJuice.js`, `ui/screens/pause.js`, `ui/swarmJuiceHud.js`, `ui/swarmTeaching.js` |
| `ruud:cut` | `systems/ruud.js` | — |
| `ruud:spared` | `systems/ruud.js` | — |
| `ruud:stamp` | `systems/ruud.js` | — |
| `ruud:voice` | `systems/ruud.js` ×2 | — |
| `sable:demonstrated` | `ui/station/screens/shipworks.js` | — |
| `salvage:actionRead` | `systems/salvageActions.js` | — |
| `salvage:bayCashedIn` | `systems/cargo.js` | `systems/onboarding.js` |
| `salvage:changed` | `systems/cargo.js` ×2 | `systems/onboarding.js` |
| `salvage:claimJumped` | `systems/mining.js` | `systems/missions.js` |
| `salvage:communicatorFound` | `systems/salvage.js` | `systems/encounterDirector.js`, `systems/story.js`, `ui/wreckChoicePrompt.js` |
| `salvage:completed` | `systems/gravedigger.js`, `systems/mining.js` ×2, `systems/rookBooth.js`, `systems/yardWinch.js` | `render/vfx.js`, `systems/aftermathWrecks.js`, `systems/lawSecurity.js`, `systems/missions.js` ×2, `systems/story.js`, `systems/world.js` |
| `salvage:cookerFlight` | `systems/salvageActions.js` | — |
| `salvage:coreDetonated` | `systems/salvageActions.js` | — |
| `salvage:coreEjected` | `systems/salvageActions.js` | `render/authoredMotion.js` |
| `salvage:cutComplete` | `systems/mining.js` | `audio/audioSystem.js`, `render/authoredMotion.js`, `render/vfx.js` |
| `salvage:fieldVulture` | `systems/e1EncounterRuntime.js` | `systems/salvage.js` |
| `salvage:npcExtraction` | `systems/trafficRoleOps.js` | `render/authoredMotion.js` |
| `salvage:npcUnload` | `features/salvageOutfits/physical.js`, `systems/trafficCausalChainOps.js` | `systems/economy.js` |
| `salvage:placed` | `systems/salvage.js` | `systems/lossInvestigation.js`, `systems/npcJobsRuntime.js`, `systems/survivorPod.js` |
| `salvage:reactorBurst` | `systems/salvageActions.js` | — |
| `salvage:reactorTowedClear` | `systems/salvageActions.js` | `systems/salvage.js` |
| `salvage:reactorVented` | `systems/salvageActions.js` | — |
| `salvage:sortDelivered` | `systems/salvage.js` | — |
| `salvage:sortImpact` | `systems/salvage.js` | — |
| `salvage:sortLost` | `systems/salvage.js` | — |
| `salvage:sortSeparated` | `systems/salvage.js` | — |
| `salvage:ventReactor` | — | `systems/salvageActions.js` |
| `salvageOutfits:agreement` | `features/salvageOutfits/index.js` ×2 | — |
| `salvageOutfits:choose` | `features/salvageOutfits/presentation.js` | — |
| `salvageOutfits:completed` | `features/salvageOutfits/index.js` | — |
| `salvageOutfits:delivered` | `features/salvageOutfits/index.js` | — |
| `salvageOutfits:mistake` | `features/salvageOutfits/index.js` | — |
| `salvageOutfits:offer` | `features/salvageOutfits/index.js` ×3 | — |
| `salvageOutfits:offerClosed` | `features/salvageOutfits/index.js` | — |
| `salvageOutfits:radio` | `features/salvageOutfits/index.js` | — |
| `salvageOutfits:started` | `features/salvageOutfits/index.js` | — |
| `salvageTender:action` | `features/salvageTender/prompts.js` | — |
| `salvageTender:close` | `features/salvageTender/runtime.js` | — |
| `salvageTender:cue` | `features/salvageTender/runtime.js` | `features/salvageTender/presentation.js` |
| `salvageTender:disabled` | `features/salvageTender/physical.js` | — |
| `salvageTender:discovered` | `features/salvageTender/runtime.js` | — |
| `salvageTender:offer` | `features/salvageTender/runtime.js` | — |
| `salvageTender:podPatched` | `features/salvageTender/physical.js` | — |
| `salvageTender:rackReleased` | `features/salvageTender/physical.js` | — |
| `salvageTender:reset` | `features/salvageTender/runtime.js` ×2 | — |
| `salvageWatch:repairWork` | `data/encounters/362-the-salvage-watch.js` | — |
| `save:backup` | `save/saveSystem.js` | `ui/screens/saveLoad.js` |
| `save:completed` | `save/saveSystem.js` | `core/gameStartRecovery.js`, `save/storageHealth.js` ×2, `ui/screens/saveLoad.js`, `ui/toasts.js`, `ui/uiRoot.js` |
| `save:deleted` | `runtime/laneSystemFacades.js`, `save/saveSystem.js` ×2 | `core/gameStartRecovery.js`, `ui/screens/saveLoad.js` |
| `save:dirty` | `features/industrialDisasters/runtime.js`, `features/shipbreakingYard/runtime.js` ×3, `shipjack/fleetOperations.js` ×3, `systems/ruckus.js`, `systems/shipjack.js` | `save/saveSystem.js` |
| `save:durabilitySettled` | `runtime/laneSimulationService.js` ×6 | `runtime/laneSystemFacades.js` |
| `save:envelopePrepared` | `save/saveSystem.js` | `main.js`, `ui/loadingPresenter.js` |
| `save:error` | `main.js` ×3, `runtime/laneSimulationService.js` ×3, `save/saveSystem.js` ×25, `ui/screens/saveLoad.js` | `core/gameStartRecovery.js` ×2, `features/derelictExpedition/runtime.js`, `features/stormChase/runtime.js`, `systems/achievements.js`, `systems/aftermathWrecks.js`, `systems/asteroidSites.js`, `systems/automation.js`, `systems/encounterDirector.js`, `systems/faction_understory.js`, `systems/special500Confessional.js`, `systems/survivorPod.js`, `systems/traffic.js`, `ui/loadingPresenter.js`, `ui/screenManager.js`, `ui/screens/mainMenu.js` ×2, `ui/screens/saveLoad.js` ×2, `ui/uiRoot.js` |
| `save:exportRecovery` | — | `ui/toasts.js` |
| `save:failed` | `save/saveSystem.js` | — |
| `save:loaded` | `runtime/simWorkerChannel.js` ×2, `save/saveSystem.js` | `audio/audioSystem.js`, `audio/bombAudio.js`, `audio/fieldAudio.js`, `combat/kernel.js`, `combat/tetherWebs.js`, `core/coreSystem.js`, `core/physics.js`, `features/breakwaterSpur/runtime.js`, `features/derelictExpedition/runtime.js`, `features/stormChase/runtime.js`, `features/towjaw/runtime.js`, `main.js`, `render/feel.js`, `render/shipMicroMotion.js`, `render/vfx.js` ×2, `render/vfx/hazardArcVfx.js`, `render/vfx/hazardFireVfx.js`, `render/vfx/hazardRadiationVfx.js`, `render/vfx/hazardShieldBellVfx.js`, `runtime/laneSimulationService.js` ×3, `save/saveSystem.js` ×2, `sim/killcamTape.js`, `systems/aftermathWrecks.js`, `systems/aiEncounter.js`, `systems/asteroidFormations.js`, `systems/asteroidSites.js` ×2, `systems/autoTargetAssist.js`, `systems/automation.js`, `systems/beacons.js`, `systems/bombs.js`, `systems/claims.js`, `systems/collisionConsequences.js`, `systems/combat.js`, `systems/combatOutcome.js`, `systems/contractClauses.js`, `systems/countermeasures.js`, `systems/difficultyDirector.js`, `systems/dockingCorridor.js`, `systems/economy.js`, `systems/economyContracts.js`, `systems/encounterDirector.js`, `systems/environmentalMachinery.js`, `systems/factionPresence.js` ×2, `systems/faction_archive.js`, `systems/faction_frontier.js`, `systems/faction_helix.js`, `systems/faction_meridian.js`, `systems/faction_understory.js`, `systems/faction_vael.js`, `systems/fields.js`, `systems/flightV3.js`, `systems/gateControlDirector.js`, `systems/hazardTotems.js`, `systems/heat.js`, `systems/heistFacilities.js`, `systems/impoundGrudge.js`, `systems/impoundLot.js`, `systems/impulseCharges.js`, `systems/lawSecurity.js`, `systems/lineProgression.js`, `systems/longBerth.js`, `systems/lossInvestigation.js`, `systems/massSeed.js` ×2, `systems/masslineSnares.js`, `systems/masslineTelemetry.js`, `systems/mines.js`, `systems/mining.js` ×2, `systems/missions.js`, `systems/npcJobsRuntime.js` ×4, `systems/onboarding.js` ×2, `systems/pirateDisguise.js`, `systems/planetRuntime.js`, `systems/plants/busDoesntMove.js`, `systems/plants/deadLane.js`, `systems/plants/doorstop.js`, `systems/plants/farBerth.js`, `systems/plants/mooringAlarms.js`, `systems/plants/oneYank.js`, `systems/plants/orphanWreck.js`, `systems/plants/otherSide.js`, `systems/plants/snaggedPod.js`, `systems/plants/someonesCourse.js`, `systems/plants/theOtherName.js`, `systems/plants/twoNames.js`, `systems/plants/yourWake.js`, `systems/presentationAdapters.js`, `systems/presentationOrchestrator.js`, `systems/routeFollower.js`, `systems/rubberneckers.js`, `systems/runSession.js`, `systems/salvageActions.js`, `systems/scanner.js` ×2, `systems/scramblePlant.js`, `systems/sectorSim.js`, `systems/shieldPylons.js`, `systems/ships.js`, `systems/stationContactLoadBoundary.js`, `systems/stationSideEventDirector.js`, `systems/story.js`, `systems/survivalArena.js`, `systems/survivorPod.js`, `systems/swarmDrops.js`, `systems/swarmFortify.js`, `systems/swarmLegendaries.js`, `systems/swarmSupply.js`, `systems/tetherGameplay.js`, `systems/titles.js`, `systems/traffic.js` ×5, `systems/travelLanes.js`, `systems/tumbleStates.js`, `systems/uniqueLootAbilities.js`, `systems/wingmen.js`, `systems/world.js`, `ui/aftermathChoicePrompt.js`, `ui/alerts.js`, `ui/automationPayoff.js`, `ui/bandHud.js`, `ui/capitalBossOverlayMount.js`, `ui/cargoConscience.js`, `ui/hudLayout.js`, `ui/loadingPresenter.js`, `ui/miningHud.js`, `ui/moralTrapPrompt.js`, `ui/promptDeck.js`, `ui/screens/mainMenu.js`, `ui/uiRoot.js` ×2, `ui/voiceArbiter.js`, `ui/wreckChoicePrompt.js` |
| `save:recovered` | `save/saveSystem.js` | `ui/screens/saveLoad.js`, `ui/uiRoot.js` |
| `save:restoreCommitted` | `save/saveSystem.js` | `core/gameStartRecovery.js`, `runtime/presentationRegistry.js`, `runtime/workerContinueTransition.js`, `systems/achievements.js` |
| `save:restoring` | `save/saveSystem.js` | `core/coreSystem.js`, `features/breakwaterSpur/presentation.js` ×2, `features/breakwaterSpur/runtime.js`, `features/derelictExpedition/runtime.js`, `features/stormChase/runtime.js`, `render/feel.js`, `render/vfx.js` ×3, `runtime/presentationRegistry.js`, `save/saveSystem.js`, `systems/achievements.js`, `systems/aftermathWrecks.js`, `systems/asteroidSites.js`, `systems/autoTargetAssist.js`, `systems/automation.js`, `systems/beacons.js`, `systems/cloak.js`, `systems/encounterDirector.js`, `systems/environmentalMachinery.js`, `systems/faction_understory.js`, `systems/input.js`, `systems/lawSecurity.js`, `systems/masslineTelemetry.js`, `systems/missions.js` ×2, `systems/npcJobsRuntime.js`, `systems/plants/sweepingLine.js`, `systems/runSession.js`, `systems/salvage.js`, `systems/scanner.js`, `systems/spawnBudget.js`, `systems/special500Spectacle.js`, `systems/stationContactLoadBoundary.js`, `systems/stationServices.js`, `systems/surrenderRecovery.js`, `systems/survivorPod.js`, `systems/swarmChain.js`, `systems/swarmFloor.js`, `systems/swarmFortify.js`, `systems/swarmLegendaries.js`, `systems/swarmSupply.js`, `systems/traffic.js`, `systems/world.js`, `ui/hud.js`, `ui/loadingPresenter.js`, `ui/survivalHud.js`, `ui/swarmJuiceHud.js`, `ui/uiRoot.js` |
| `save:started` | `save/saveSystem.js` ×2 | `ui/screenManager.js` |
| `save:worldNewsRestored` | `save/saveSystem.js` | `runtime/presentationRegistry.js` |
| `scan:capabilityVerdicts` | `systems/scanReveal.js` | `ui/signalInvestigationPrompt.js` |
| `scan:completed` | `systems/scanner.js`, `systems/world.js` | `features/breakwaterSpur/runtime.js`, `systems/aftermathWrecks.js`, `systems/asteroidFormations.js`, `systems/heistFacilities.js`, `systems/missions.js`, `systems/presentationOrchestrator.js`, `systems/salvage.js`, `systems/salvageActions.js`, `systems/story.js` ×2, `systems/world.js` |
| `scan:debrisCache` | `systems/mining.js`, `systems/scanReveal.js` | `systems/presentationOrchestrator.js` |
| `scan:pulse` | `systems/scanReveal.js` | `render/authoredMotion.js`, `render/shipMicroMotion.js`, `systems/aftermathWrecks.js`, `systems/asteroidSites.js`, `systems/buildIdentity.js`, `systems/cloak.js`, `systems/encounterDirector.js`, `systems/pirateDisguise.js`, `systems/presentationOrchestrator.js`, `systems/scanReveal.js`, `systems/world.js` |
| `scan:shipRevealed` | `systems/scanReveal.js` | `audio/audioSystem.js`, `systems/buildIdentity.js` |
| `scan:weakPoint` | `systems/scanner.js` | — |
| `scan:wreckInvestigated` | `systems/scanReveal.js` | `audio/audioSystem.js` |
| `scan:wreckResolved` | `systems/scanner.js` | `render/vfx.js`, `runtime/laneSimulationService.js`, `systems/aftermathWrecks.js`, `systems/lawSecurity.js` |
| `scan:wreckRevealed` | `systems/scanReveal.js` | `audio/audioSystem.js`, `systems/presentationOrchestrator.js` |
| `scanner:ghostEscaped` | `systems/scanner.js` | `render/vfx.js`, `systems/presentationOrchestrator.js` |
| `scanner:ghostRevealed` | `systems/scanner.js` | `render/vfx.js`, `runtime/laneSimulationService.js` |
| `scenario:actorBindings` | `systems/scenarioRuntime.js` | — |
| `scenario:beatEntered` | `systems/scenarioRuntime.js` | `systems/presentationOrchestrator.js` |
| `scenario:branchResolved` | `systems/scenarioRuntime.js` | `systems/presentationOrchestrator.js` |
| `scenario:dialogueLine` | `systems/heat.js`, `systems/scenarioRuntime.js` | — |
| `scenario:factChanged` | `systems/scenarioRuntime.js` | — |
| `scenario:factsInitialized` | `systems/scenarioRuntime.js` | — |
| `scenario:loaded` | `systems/scenarioRuntime.js` | — |
| `scenario:safeOpeningDemand` | `systems/scenarioRuntime.js` | — |
| `scenario:scavengerResponse` | `ui/comms.js` ×2 | `systems/scenarioRuntime.js` |
| `sector:discovered` | `systems/world.js` | `systems/presentationOrchestrator.js`, `world/adventureXp.js` |
| `sector:enter` | `systems/world.js` | `audio/audioSystem.js`, `audio/bombAudio.js`, `audio/fieldAudio.js`, `data/hazardLanguage.js`, `features/breakwaterSpur/runtime.js`, `features/derelictExpedition/runtime.js`, `features/towjaw/runtime.js`, `render/infrastructureMotion.js`, `render/shipMicroMotion.js`, `render/vfx.js` ×3, `systems/achievements.js`, `systems/aftermathWrecks.js`, `systems/aiEncounter.js`, `systems/asteroidFormations.js`, `systems/asteroidSites.js`, `systems/automation.js`, `systems/bombs.js`, `systems/claims.js` ×2, `systems/combatOutcome.js`, `systems/difficultyDirector.js`, `systems/dockingCorridor.js`, `systems/economy.js`, `systems/encounterDirector.js`, `systems/factionPresence.js`, `systems/faction_archive.js`, `systems/faction_frontier.js`, `systems/faction_understory.js`, `systems/fields.js`, `systems/heistFacilities.js`, `systems/intervention.js`, `systems/lossInvestigation.js`, `systems/massSeed.js`, `systems/masslineSnares.js`, `systems/mines.js`, `systems/mining.js` ×2, `systems/missions.js`, `systems/moistureLoss.js`, `systems/moralTrap.js`, `systems/npcJobsRuntime.js`, `systems/onboarding.js`, `systems/plants/deadLane.js`, `systems/plants/orphanWreck.js`, `systems/plants/someonesCourse.js`, `systems/presentationOrchestrator.js`, `systems/routeFollower.js`, `systems/salvage.js`, `systems/salvageActions.js`, `systems/scanner.js`, `systems/sectorSim.js`, `systems/shieldPylons.js`, `systems/story.js` ×2, `systems/survivalArena.js`, `systems/survivorPod.js`, `systems/swarmLegendaries.js`, `systems/tetherGameplay.js`, `systems/traffic.js`, `systems/travelLanes.js`, `systems/wingmen.js`, `ui/causeLedger.js`, `ui/loadingPresenter.js`, `ui/moralTrapPrompt.js`, `ui/priceForecast.js`, `ui/prompts/bulkHaulTag.js`, `ui/sectorArrivalPlate.js`, `ui/sectorPostcard.js`, `ui/securityReadout.js`, `ui/watchlistHud.js`, `ui/wreckChoicePrompt.js` |
| `sector:exit` | `systems/world.js` | `audio/bombAudio.js`, `audio/fieldAudio.js`, `core/coreSystem.js`, `core/physics.js`, `features/breakwaterSpur/presentation.js` ×2, `features/breakwaterSpur/runtime.js`, `features/derelictExpedition/runtime.js`, `features/stormChase/runtime.js`, `render/vfx.js` ×2, `render/vfx/hazardArcVfx.js`, `render/vfx/hazardFireVfx.js`, `render/vfx/hazardRadiationVfx.js`, `systems/achievements.js`, `systems/aftermathWrecks.js`, `systems/asteroidSites.js`, `systems/automation.js`, `systems/bombs.js`, `systems/dockingCorridor.js`, `systems/encounterDirector.js`, `systems/environmentalMachinery.js`, `systems/factionPresence.js` ×2, `systems/fields.js`, `systems/gateControlDirector.js`, `systems/hazardTotems.js`, `systems/heistFacilities.js`, `systems/impulseCharges.js`, `systems/lawSecurity.js`, `systems/massSeed.js` ×2, `systems/masslineSnares.js`, `systems/masslineTelemetry.js`, `systems/mines.js`, `systems/mining.js`, `systems/missions.js`, `systems/npcJobsRuntime.js`, `systems/planetRuntime.js`, `systems/plants/busDoesntMove.js`, `systems/plants/deadLane.js`, `systems/plants/doorstop.js`, `systems/plants/farBerth.js`, `systems/plants/mooringAlarms.js`, `systems/plants/oneYank.js`, `systems/plants/orphanWreck.js`, `systems/plants/otherSide.js`, `systems/plants/snaggedPod.js`, `systems/plants/someonesCourse.js`, `systems/plants/sweepingLine.js`, `systems/plants/theOtherName.js`, `systems/plants/twoNames.js`, `systems/plants/witness.js`, `systems/plants/yourWake.js`, `systems/reactiveMatter.js`, `systems/rubberneckers.js`, `systems/scramblePlant.js`, `systems/sectorSim.js`, `systems/shieldPylons.js`, `systems/spawnBudget.js`, `systems/stationServices.js`, `systems/stationSideEventDirector.js`, `systems/surrenderRecovery.js`, `systems/survivalArena.js`, `systems/survivorPod.js`, `systems/swarmLegendaries.js`, `systems/tetherGameplay.js`, `systems/traffic.js`, `systems/wingmen.js`, `ui/aftermathChoicePrompt.js`, `ui/impoundPayPrompt.js` ×4, `ui/promptDeck.js`, `ui/signalInvestigationPrompt.js`, `ui/voiceArbiter.js`, `ui/wreckChoicePrompt.js` |
| `sector:jumpRequest` | `systems/plants/pl18LostStop.js` | — |
| `sector:membershipCandidate` | `systems/world.js` | — |
| `sector:physicalLaw` | `systems/environmentalMachinery.js` | — |
| `sectorWonder:secured` | — | `systems/environmentalMachinery.js` |
| `sectorsim:embodiment` | `systems/sectorSim.js` | `systems/world.js` |
| `sectorsim:fieldAdvanced` | `systems/sectorSim.js` | — |
| `sectorsim:impulse` | `systems/aftermathWrecks.js`, `systems/claims.js`, `systems/encounterDirector.js`, `systems/masslineImpacts.js`, `systems/mining.js`, `systems/trafficRoleOps.js`, `systems/worldPressure.js` ×2, `world/motionFossil.js` | `systems/sectorSim.js`, `systems/world.js` |
| `sectorsim:intel` | `systems/sectorSim.js` | `systems/world.js` |
| `sectorsim:offlineSummary` | `systems/sectorSim.js` | `systems/economy.js` |
| `sectorsim:reconcile` | `systems/sectorSim.js` | `systems/world.js` |
| `sectorsim:tick` | `systems/sectorSim.js` | — |
| `sectorsim:transitOutcome` | `systems/sectorSim.js` | — |
| `sensorGhost:swarm` | `systems/e1EncounterRuntime.js` | `systems/scanner.js` |
| `sensors:playerLit` | `systems/massSignature.js` | — |
| `sensors:playerSignature` | `systems/massSignature.js` | — |
| `sensors:playerUnlit` | `systems/massSignature.js` | — |
| `sensors:quietCoast` | `systems/massSignature.js` ×2 | — |
| `sensors:signatureLost` | `systems/massSignature.js` ×2 | — |
| `sensors:signatureReport` | `systems/massSignature.js` | — |
| `sensors:signatureResolved` | `systems/massSignature.js` | — |
| `service:aborted` | `systems/stationServices.js` | `audio/audioSystem.js`, `render/authoredMotion.js`, `systems/economy.js` |
| `service:completed` | `features/salvageTender/services.js`, `systems/blindWelderRuntime.js`, `systems/economy.js` ×8, `systems/stationServices.js` ×2 | `audio/audioSystem.js`, `render/authoredMotion.js` ×2, `systems/factionPresence.js`, `systems/ships.js`, `systems/swarmJuice.js` |
| `service:decantRequest` | `ui/station/stationApp.js` | `systems/stationServices.js` |
| `service:decanted` | `systems/stationServices.js` | `audio/audioSystem.js` |
| `service:progress` | `systems/stationServices.js` | — |
| `service:queued` | `systems/stationServices.js` | `audio/audioSystem.js` |
| `service:started` | `systems/stationServices.js` | `audio/audioSystem.js`, `render/authoredMotion.js` |
| `session:started` | `runtime/simWorkerChannel.js` ×2 | — |
| `setPiece:staged` | `render/trailerStaging.js` | `ui/discoveryPlate.js` |
| `settings:changed` | `main.js`, `render/slowFrameOffer.js`, `save/saveSystem.js` ×2, `systems/onboarding.js`, `ui/hud.js`, `ui/screens/pause.js` ×4, `ui/screens/raceBoard.js`, `ui/screens/settings.js` ×4, `ui/titleEntry.js`, `ui/uiRoot.js` ×2 | `audio/audioSystem.js`, `features/towjaw/presentation.js`, `main.js` ×2, `render/camera.js`, `render/vfx.js`, `save/saveSystem.js`, `systems/missions.js`, `systems/mobile/laneTouchSurface.js`, `systems/survivalResults.js`, `ui/loadingPresenter.js`, `ui/titleEntry.js`, `ui/uiRoot.js` |
| `settings:restored` | `save/saveSystem.js` | — |
| `shieldPylon:active` | `systems/shieldPylons.js` | — |
| `shieldPylon:contact` | `systems/shieldPylons.js` | `render/vfx/hazardShieldBellVfx.js` |
| `shieldPylon:denied` | `systems/shieldPylons.js` | — |
| `shieldPylon:intercepted` | `core/physics.js` | — |
| `shieldPylon:linking` | `systems/shieldPylons.js` | — |
| `shieldPylon:overloaded` | `systems/shieldPylons.js` | `render/vfx/hazardShieldBellVfx.js` |
| `shieldPylon:placed` | `systems/shieldPylons.js` ×2 | — |
| `shieldPylon:recovered` | `systems/shieldPylons.js` | `render/vfx/hazardShieldBellVfx.js` |
| `shieldPylon:retired` | `systems/shieldPylons.js` | — |
| `shieldPylon:strained` | `systems/shieldPylons.js` | — |
| `shieldPylon:warning` | `systems/shieldPylons.js` | — |
| `ship:appearanceChanged` | `systems/ships.js` ×2, `systems/trafficJobOps.js` | `core/coreSystem.js`, `render/vfx.js`, `systems/swarmFloor.js` |
| `ship:appearanceSaved` | `systems/ships.js` | `ui/station/screens/shipworks.js` |
| `ship:berthSwitching` | `systems/ships.js` | — |
| `ship:boostPreKick` | `systems/flightV3.js` | `render/authoredMotion.js`, `render/feel.js` |
| `ship:boostStart` | — | `audio/audioSystem.js`, `render/authoredMotion.js`, `render/vfx.js`, `systems/cruise.js`, `systems/onboarding.js` |
| `ship:boostStop` | — | `audio/audioSystem.js`, `render/authoredMotion.js`, `render/vfx.js` |
| `ship:breakDenied` | `systems/flightV3.js` | `render/shipMicroMotion.js` |
| `ship:breakRoll` | `systems/flightV3.js` | `render/shipMicroMotion.js` |
| `ship:captured` | `systems/shipControlTransfer.js` | `data/encounters/362-the-salvage-watch.js` ×2, `data/encounters/367-the-salvage-tail.js`, `systems/encounterDirector.js` |
| `ship:cargoCapChanged` | `systems/ships.js` | — |
| `ship:contactSquash` | `render/shipMicroMotion.js` | `render/feel.js` |
| `ship:controlChanging` | `systems/shipControlTransfer.js` | `data/encounters/362-the-salvage-watch.js` ×2, `data/encounters/367-the-salvage-tail.js`, `systems/cruise.js`, `systems/flightV3.js`, `systems/tetherGameplay.js` |
| `ship:controlTransferred` | `systems/shipControlTransfer.js` | `systems/encounterDirector.js` |
| `ship:dash` | `systems/flightV3.js` | `audio/audioSystem.js`, `render/vfx.js`, `systems/combat.js`, `systems/gamepad.js`, `systems/uniqueLootAbilities.js` |
| `ship:deathPop` | `render/shipMicroMotion.js` | `render/vfx.js` |
| `ship:livingHullChanged` | `systems/ships.js` ×2, `systems/story.js` | — |
| `ship:loadoutPresetApplied` | `systems/ships.js` | `ui/station/screens/shipworks.js` |
| `ship:loadoutPresetApplyRejected` | `systems/ships.js` ×6 | `ui/station/screens/shipworks.js` |
| `ship:loadoutPresetDeleted` | `systems/ships.js` | — |
| `ship:loadoutPresetSaved` | `systems/ships.js` | — |
| `ship:massChanged` | `systems/ships.js` | — |
| `ship:nameChanged` | `systems/ships.js` | `ui/orrery/hudAdapter.js` |
| `ship:parkedHoldSwap` | `systems/shipControlTransfer.js`, `systems/ships.js` | — |
| `ship:phaseBlink` | `systems/phaseBlink.js` ×2 | — |
| `ship:purchased` | `systems/ships.js` ×2 | `audio/audioSystem.js`, `save/saveSystem.js`, `systems/impoundLot.js`, `systems/lawSecurity.js`, `systems/missions.js` |
| `ship:rcsPulse` | `render/shipMicroMotion.js` ×2 | `render/vfx.js` |
| `ship:released` | `shipjack/ownedOperations.js` | — |
| `ship:roleContext` | `systems/ships.js` | `systems/presentationAdapters.js` |
| `ship:slotsChanged` | `systems/ships.js` | — |
| `ship:sold` | `systems/ships.js` | — |
| `ship:statsChanged` | `systems/ships.js` | `systems/stationServices.js`, `systems/world.js` |
| `ship:swingDash` | `systems/flightV3.js` | `render/shipMicroMotion.js` |
| `ship:thrust` | `systems/flightV3.js` | `render/vfx.js` |
| `shipbreakingYard:action` | `features/shipbreakingYard/presentation.js` | — |
| `shipbreakingYard:close` | `features/shipbreakingYard/runtime.js` | — |
| `shipbreakingYard:cue` | `features/shipbreakingYard/runtime.js` | `features/shipbreakingYard/audio.js` |
| `shipbreakingYard:delivered` | `features/shipbreakingYard/runtime.js` | — |
| `shipbreakingYard:offer` | `features/shipbreakingYard/runtime.js` ×6 | — |
| `shipbreakingYard:receipt` | `features/shipbreakingYard/runtime.js` | — |
| `shipbreakingYard:view` | `features/shipbreakingYard/runtime.js` | — |
| `shipjack:actionCommitted` | `systems/shipjack.js` | — |
| `shipjack:claimResolved` | `shipjack/yardOperations.js` ×2 | — |
| `shipjack:cue` | `systems/shipjack.js` | — |
| `shipjack:destroyed` | `systems/shipjack.js` | — |
| `shipjack:distress` | `systems/shipjack.js` | — |
| `shipjack:fleetArrived` | `shipjack/fleetOperations.js` | — |
| `shipjack:fleetDeparted` | `shipjack/fleetOperations.js` | — |
| `shipjack:fleetPickedUp` | `shipjack/fleetOperations.js` | — |
| `shipjack:fleetReceipt` | `shipjack/fleetOperations.js` | — |
| `shipjack:fleetStarted` | `shipjack/fleetOperations.js` | — |
| `shipjack:inspection` | `systems/shipjack.js` | — |
| `shipjack:opportunity` | `systems/shipjack.js` | — |
| `shipjack:result` | `systems/shipjack.js` | — |
| `shipjack:route` | `systems/shipjack.js` | — |
| `shipjack:settled` | `systems/shipjack.js` | — |
| `shipjack:yardCompleted` | `shipjack/yardOperations.js` ×2 | — |
| `shipjack:yardReceipt` | `shipjack/yardOperations.js` ×2 | — |
| `shipjack:yardStarted` | `shipjack/yardOperations.js` | — |
| `ships:grantModule` | `systems/fenceDesk.js`, `systems/missionStoryOps.js`, `systems/plants/tumblerVaultHeist.js` | `systems/ships.js` |
| `signal:investigate` | — | `systems/scanner.js` |
| `signal:investigated` | `systems/scanner.js` | `systems/missions.js`, `systems/presentationOrchestrator.js`, `systems/story.js`, `systems/world.js`, `ui/signalInvestigationPrompt.js` |
| `signal:investigating` | `systems/scanner.js`, `systems/spectrum/index.js` | `ui/signalInvestigationPrompt.js` |
| `signal:receipt` | `systems/scanner.js` | — |
| `signal:scanResults` | `response/mercyService/live.js`, `systems/scanner.js`, `systems/spectrum/index.js` ×2 | `systems/missions.js`, `systems/presentationOrchestrator.js`, `systems/story.js` ×2, `ui/signalInvestigationPrompt.js` |
| `signal:surveyFiled` | `systems/v2FlavorRuntime.js` | `systems/scanner.js` |
| `signal:track` | — | `systems/scanner.js` |
| `signal:tracked` | `systems/scanner.js` ×2 | `systems/presentationOrchestrator.js`, `ui/signalInvestigationPrompt.js` |
| `sim:laneFailed` | — | `core/gameStartRecovery.js`, `main.js`, `runtime/laneSystemFacades.js` ×3 |
| `sim:pause` | `ui/screenManager.js` | `audio/audioSystem.js`, `audio/bombAudio.js`, `audio/fieldAudio.js`, `audio/worldFeelSeams.js`, `render/feel.js`, `systems/heliosCuttingCourtesy.js`, `systems/input.js`, `ui/masslineHud.js` |
| `sim:resume` | `core/simLaneMain.js`, `ui/screenManager.js` | `audio/audioSystem.js`, `ui/masslineHud.js`, `ui/screenManager.js` |
| `site:anchored` | `systems/asteroidSites.js` | — |
| `site:blueprintApplied` | `systems/asteroidSites.js` | — |
| `site:chargePressed` | `systems/asteroidSites.js` | — |
| `site:claimContested` | `systems/asteroidSites.js` | — |
| `site:clusterBalanced` | `systems/asteroidSites.js` | — |
| `site:commissioned` | `systems/asteroidSites.js` | — |
| `site:courierDelivered` | `systems/asteroidSites.js` ×2 | `systems/missions.js` |
| `site:courierLaunched` | `systems/asteroidSites.js` ×2 | `audio/audioSystem.js` |
| `site:courierLost` | `systems/asteroidSites.js` ×2 | — |
| `site:created` | `systems/asteroidSites.js` ×2 | — |
| `site:defenseDeployed` | `systems/asteroidSites.js` | `systems/missions.js` |
| `site:directiveUpdated` | `systems/asteroidSites.js` | — |
| `site:droneCommissioned` | `systems/asteroidSites.js` | — |
| `site:laneSpilled` | `systems/asteroidSites.js` ×2 | — |
| `site:linkCreated` | `systems/asteroidSites.js` | `systems/missions.js` |
| `site:linkRemoved` | `systems/asteroidSites.js` | — |
| `site:linkUpdated` | `systems/asteroidSites.js` | — |
| `site:lost` | `systems/asteroidSites.js` | `ui/alerts.js` |
| `site:machineInstalled` | `systems/asteroidSites.js` | `audio/audioSystem.js`, `systems/missions.js`, `ui/alerts.js` |
| `site:machineMode` | `systems/asteroidSites.js` | — |
| `site:machineRemoved` | `systems/asteroidSites.js` | `render/authoredMotion.js` |
| `site:machineStatus` | `systems/asteroidSites.js` | `audio/audioSystem.js`, `ui/alerts.js` |
| `site:podBuilt` | `systems/asteroidSites.js` | — |
| `site:producing` | `systems/asteroidSites.js` | `render/authoredMotion.js`, `ui/asteroid/asteroidScreen.js` |
| `site:rematerialized` | `systems/asteroidSites.js` | — |
| `site:reserveUpdated` | `systems/asteroidSites.js` | — |
| `site:shuttleDelivered` | `systems/asteroidSites.js` | — |
| `site:shuttleLaunched` | `systems/asteroidSites.js` | — |
| `site:shuttleLost` | `systems/asteroidSites.js` | — |
| `site:shuttleReplaced` | `systems/asteroidSites.js` | — |
| `site:shuttleReturned` | `systems/asteroidSites.js` | — |
| `site:signatureBand` | `systems/asteroidSites.js` | — |
| `site:surveyCommitted` | `systems/asteroidSites.js` | `ui/asteroid/asteroidScreen.js` |
| `site:surveyComplete` | `systems/asteroidSites.js` | `ui/asteroid/asteroidScreen.js` |
| `site:surveyDetected` | `systems/asteroidSites.js` | `ui/asteroid/asteroidScreen.js` |
| `siteEvidence:action` | `ui/physicalJobsPrompt.js` ×2 | `systems/asteroidSites.js` |
| `siteEvidence:closed` | `systems/machineWork.js` ×4, `world/motionFossil.js` ×3 | — |
| `siteEvidence:offer` | `systems/alienEcology.js`, `systems/machineWork.js`, `world/motionFossil.js` | — |
| `siteEvidence:result` | `systems/asteroidSites.js` ×2 | — |
| `slate:columnRead` | `systems/slateColumn.js` | — |
| `slate:spike` | `systems/slateColumn.js` | — |
| `solstice:bloom` | `systems/solstice.js` | — |
| `solstice:charged` | `systems/solstice.js` | — |
| `solstice:destroyed` | `systems/solstice.js` | — |
| `solstice:voice` | `systems/solstice.js` | — |
| `spawn:request` | `systems/automation.js` | `systems/world.js` |
| `special500:confessional` | `systems/special500Confessional.js` ×2 | `ui/special500ConfessionalPrompt.js` |
| `special500:confessionalReceipt` | `systems/special500Confessional.js` | `ui/special500ConfessionalPrompt.js` |
| `special500:deathBell` | `systems/special500DeathBell.js` | `render/feel.js` |
| `special500:invoice` | `systems/special500Invoice.js` | `ui/special500InvoicePrompt.js` |
| `special500:invoiceReceipt` | `systems/special500Invoice.js` ×3 | `ui/special500InvoicePrompt.js` |
| `special500:karaokeHeard` | `systems/special500ForgeKaraoke.js` | — |
| `special500:portraitCommission` | `systems/special500PortraitBuoys.js` ×3 | — |
| `special500:spectacle` | `systems/special500Director.js` | `systems/special500Spectacle.js` |
| `spectrum:focus` | `ui/signalInvestigationPrompt.js` | — |
| `spectrum:resolved` | `systems/spectrum/index.js` | — |
| `stageKiller:discovered` | `systems/stageKillers.js` | — |
| `stageKiller:kill` | `systems/stageKillers.js` | — |
| `station:berthAssigned` | `systems/stationServices.js` | — |
| `station:blockade` | `systems/economy.js` | — |
| `station:boom` | `systems/economy.js` | — |
| `station:broadcastTic` | `systems/stationBroadcast.js` | `render/vfx.js` |
| `station:exitRequest` | `ui/screenManager.js`, `ui/uiRoot.js` | `ui/station/stationApp.js` |
| `station:grudge` | `systems/economy.js` | — |
| `station:grudgeCleared` | `systems/economy.js` | — |
| `station:holding` | `systems/stationServices.js` | — |
| `station:marketTradeIntentRetired` | `ui/station/screens/market.js` | — |
| `station:marketTradeReceiptRecovered` | `ui/station/screens/market.js` | — |
| `station:moduleGained` | `systems/claims.js` | `systems/factions.js` |
| `station:navigate` | `ui/screens/automationPanel.js`, `ui/station/screens/bar.js` ×2, `ui/station/screens/industry.js` ×2, `ui/station/starterWorkdayConversation.js` | — |
| `station:sideEvent` | `systems/plants/pl08Applause.js`, `systems/stationSideEventDirector.js` | `render/infrastructureMotion.js`, `render/vfx.js` |
| `station:slammed` | `systems/economy.js` | `systems/sectorSim.js` |
| `station:strike` | `systems/economy.js` | — |
| `station:throughput` | `systems/claims.js` | `render/authoredMotion.js` |
| `station:yardChanged` | `systems/stationServices.js` | — |
| `stationContact:changed` | `systems/stationContacts.js` ×5 | — |
| `stationContact:counterChanged` | `systems/stationContacts.js` ×2 | — |
| `stationContact:counterDelta` | `systems/missions.js` | — |
| `stationContact:hailSpoken` | `systems/scanner.js` ×2 | — |
| `stationContact:manifestWon` | `systems/manifestGame.js` | — |
| `stationLife:deedNoticed` | `systems/stationContacts.js` | — |
| `stationLife:trafficChanged` | `systems/stationContacts.js` ×3 | — |
| `storage:health` | `save/storageHealth.js` | `ui/screens/saveLoad.js` |
| `story:beatAdvanced` | `systems/missionStoryOps.js` | `save/saveSystem.js`, `systems/story.js`, `ui/screens/codex.js` |
| `story:continuationAccess` | `systems/story.js` | — |
| `story:elroyResolved` | `systems/missionObjectiveOps.js` | `systems/story.js` |
| `story:kurtzLedger` | `systems/story.js` ×2 | `systems/story.js` |
| `story:newGamePlusStarted` | `systems/story.js` | `systems/titles.js` |
| `story:partGranted` | `systems/missionStoryOps.js` | `ui/discoveryPlate.js` |
| `story:playerChoiceRecorded` | `systems/encounterDirector.js` | `systems/story.js` |
| `story:postEndingContinuity` | `systems/story.js` | `ui/screens/missionLog.js` |
| `story:postEndingProgress` | `systems/story.js` | `ui/screens/missionLog.js` |
| `story:replayHookUnlocked` | `systems/story.js` | `ui/screens/missionLog.js` |
| `story:skimResolved` | `systems/missionStoryOps.js` | `systems/missions.js` |
| `story:stuntIncidentRecorded` | — | `systems/wingmen.js` |
| `story:stuntIncidentUpdated` | — | `systems/wingmen.js` |
| `story:varianceSeamFailed` | `systems/missionStoryOps.js` | — |
| `story:vergeEvidenceRecorded` | `systems/story.js` | `systems/story.js` |
| `story:vergeObserversRevealed` | `systems/story.js` | — |
| `story:vergeValeGatesRevoked` | `systems/story.js` | `systems/story.js` |
| `stunt:arenaLawBounty` | `systems/stuntGrammar.js` | — |
| `stunt:bridge` | `systems/stuntGrammar.js` | `ui/stuntCallout.js` |
| `stunt:lineContractCompleted` | `systems/stuntGrammar.js` | `ui/stuntCallout.js` |
| `stunt:salvageRights` | `systems/stuntGrammar.js` | `ui/stuntCallout.js` |
| `stunt:salvageRightsClaimed` | `systems/stuntGrammar.js` | `ui/stuntCallout.js` |
| `stunt:styleBanked` | `systems/stuntGrammar.js` | `audio/audioSystem.js`, `ui/stuntCallout.js` |
| `stunt:trickAmended` | — | `systems/achievements.js`, `systems/momentDetector.js`, `systems/survivalResults.js`, `systems/titles.js`, `ui/stuntCallout.js` |
| `stunt:trickDetected` | — | `audio/audioSystem.js`, `systems/achievements.js`, `systems/killReplay.js`, `systems/momentDetector.js`, `systems/survivalResults.js`, `systems/titles.js`, `ui/stuntCallout.js`, `ui/toasts.js` |
| `surrender:escaped` | — | `systems/combatOutcome.js` |
| `surrender:secured` | — | `systems/traffic.js` |
| `surrender:tethered` | — | `systems/traffic.js` |
| `survivalArena:installed` | — | `systems/hazardTotems.js`, `systems/survivalAnnounce.js`, `systems/swarmArena.js` |
| `survivalArena:plateTheft` | `systems/foundryPlateTheft.js` | `systems/survivalAnnounce.js` |
| `survivalArena:released` | — | `systems/swarmArena.js` |
| `survivalArena:stormPresented` | `render/renderer.js` | — |
| `survivalWave:cohortJoined` | `systems/capitalBossRuntime.js` | `systems/survivalWave.js` |
| `survivorPod:boarded` | `systems/survivorPod.js` ×2 | `systems/traffic.js` |
| `survivorPod:choose` | `ui/wreckChoicePrompt.js` | `systems/survivorPod.js` |
| `survivorPod:delivered` | `systems/trafficRoleOps.js` | `render/authoredMotion.js`, `systems/survivorPod.js`, `systems/titles.js` |
| `survivorPod:ejected` | `systems/survivorPod.js` ×2 | `render/authoredMotion.js`, `render/vfx.js`, `systems/aftermathWrecks.js`, `systems/lawSecurity.js`, `systems/survivorPod.js` |
| `survivorPod:heatCooled` | `systems/heat.js` | `systems/survivorPod.js` |
| `survivorPod:huntDispatched` | `ai/podHunt.js` | — |
| `survivorPod:huntEnded` | `ai/podHunt.js` | — |
| `survivorPod:promoted` | `systems/survivorPod.js` | — |
| `survivorPod:ransomed` | — | `systems/fenceDesk.js` |
| `survivorPod:rescueBlocked` | `systems/survivorPod.js` ×2 | `ui/wreckChoicePrompt.js` |
| `survivorPod:rescueSelected` | `systems/survivorPod.js` | `render/authoredMotion.js`, `systems/missions.js` |
| `survivorPod:rescued` | — | `systems/heat.js`, `systems/titles.js` |
| `survivorPod:resolved` | `systems/survivorPod.js` | — |
| `survivorPod:stripBlocked` | `systems/survivorPod.js` | `ui/wreckChoicePrompt.js` |
| `survivorPod:stripped` | `systems/survivorPod.js` | `systems/missions.js`, `ui/wreckChoicePrompt.js` |
| `survivorpod:barrel` | — | `render/visualFactory.js` |
| `survivorpod:crashcollar` | — | `render/visualFactory.js` |
| `survivorpod:lamp` | — | `render/visualFactory.js` |
| `survivorpod:mast` | — | `render/visualFactory.js` |
| `survivorpod:nose` | — | `render/visualFactory.js` |
| `survivorpod:retroblock` | — | `render/visualFactory.js` |
| `survivorpod:viewportglass` | — | `render/visualFactory.js` |
| `survivorpod:viewportring` | — | `render/visualFactory.js` |
| `swarm:affix` | — | `runtime/laneSimulationService.js`, `systems/survivalAnnounce.js` |
| `swarm:announce` | `systems/capitalBossRuntime.js`, `systems/swarmCourseTwists.js` ×2, `ui/stuntCallout.js` ×2 | `ui/swarmJuiceHud.js` |
| `swarm:arenaEntered` | `systems/world.js` | `audio/audioSystem.js` |
| `swarm:arenaLights` | `data/encounters/8303-the-blackout-courier.js`, `systems/swarmCourseTwists.js` | `render/sectorDimmer.js` |
| `swarm:bonusChip` | `systems/swarmCourseTwists.js` | — |
| `swarm:bossDown` | — | `audio/audioSystem.js`, `audio/feelVerbCues.js`, `render/feel.js`, `render/timeBeats.js`, `systems/runSession.js`, `systems/survivalResults.js`, `ui/swarmJuiceHud.js` |
| `swarm:bossHp` | — | `systems/survivalResults.js`, `ui/swarmJuiceHud.js` |
| `swarm:bossIntro` | — | `audio/audioSystem.js`, `render/feel.js`, `render/timeBeats.js`, `ui/swarmJuiceHud.js` |
| `swarm:bossMove` | `ui/capitalBossOverlayMount.js` ×2, `ui/toasts.js` | `ui/swarmJuiceHud.js` |
| `swarm:broodAggression` | `systems/swarmBrood.js` | — |
| `swarm:broodBurst` | `systems/swarmBrood.js` ×2 | `render/vfx.js` |
| `swarm:broodCounter` | `systems/swarmBrood.js` ×3 | `systems/swarmJuice.js` |
| `swarm:broodDeathPositions` | `systems/swarmBrood.js` | `systems/swarmLegendaries.js` |
| `swarm:broodKills` | `systems/swarmBrood.js` | `render/vfx.js`, `systems/survivalResults.js`, `systems/swarmChain.js`, `systems/swarmDrops.js`, `systems/swarmJuice.js`, `systems/swarmSupply.js` |
| `swarm:broodProjectileHit` | `systems/swarmBrood.js` | — |
| `swarm:broodRemains` | `systems/swarmBrood.js` | — |
| `swarm:broodRemainsSpent` | `systems/swarmBrood.js` | — |
| `swarm:broodReserve` | `systems/swarmBrood.js` | `systems/survivalAnnounce.js` |
| `swarm:broodShielded` | `systems/swarmBrood.js` | — |
| `swarm:broodTelegraph` | `systems/swarmBrood.js` | `systems/survivalAnnounce.js` |
| `swarm:broodTeslaHit` | `systems/swarmBrood.js` | — |
| `swarm:callinQueued` | — | `ui/contextWheel.js` |
| `swarm:chain` | — | `audio/audioSystem.js`, `systems/survivalResults.js`, `systems/survivalRun.js`, `systems/swarmJuice.js`, `ui/survivalHud.js`, `ui/swarmJuiceHud.js` |
| `swarm:chainBest` | — | `systems/survivalResults.js` |
| `swarm:chainBroken` | — | `audio/audioSystem.js`, `systems/swarmJuice.js`, `ui/survivalHud.js`, `ui/swarmJuiceHud.js` |
| `swarm:chainShatter` | — | `ui/swarmJuiceHud.js` |
| `swarm:chainTier` | — | `ui/swarmJuiceHud.js` |
| `swarm:cryoWeather` | — | `systems/swarmJuice.js` |
| `swarm:dropRequested` | `systems/swarmCourseTwists.js` | `systems/swarmDrops.js` |
| `swarm:event` | `systems/swarmEvents.js` | `ui/encounterChoicePrompt.js` |
| `swarm:eventTelegraphed` | `systems/swarmEvents.js` | `ui/encounterChoicePrompt.js` |
| `swarm:eventVerdict` | `ui/encounterChoicePrompt.js` | `systems/survivalRun.js`, `systems/swarmEvents.js` |
| `swarm:floorPadBought` | — | `systems/survivalArena.js` |
| `swarm:floorSaleRequested` | `systems/swarmCourseTwists.js` | `systems/swarmFloor.js` |
| `swarm:hiveSacKilled` | — | `systems/survivalAnnounce.js` |
| `swarm:hunt` | — | `ui/threatHalo.js` |
| `swarm:killPopup` | — | `ui/stuntCallout.js`, `ui/swarmJuiceHud.js` |
| `swarm:lineTechniqueNear` | — | `ui/swarmJuiceHud.js` |
| `swarm:masteryStamp` | — | `ui/swarmJuiceHud.js` |
| `swarm:openingBeatEnded` | — | `systems/swarmArena.js` |
| `swarm:overdrive` | — | `systems/swarmJuice.js`, `ui/survivalHud.js`, `ui/swarmJuiceHud.js` |
| `swarm:pressureSpend` | — | `systems/survivalResults.js` |
| `swarm:pressureTelegraph` | — | `systems/survivalAnnounce.js` |
| `swarm:rankUp` | — | `render/vfx.js` |
| `swarm:roundClear` | — | `audio/audioSystem.js`, `ui/swarmJuiceHud.js` |
| `swarm:roundSlam` | — | `audio/audioSystem.js`, `ui/swarmJuiceHud.js` |
| `swarm:scoreboardToggle` | `ui/input.js` ×2 | `ui/swarmJuiceHud.js` |
| `swarm:stallReleased` | — | `systems/survivalAnnounce.js` |
| `swarm:stormDischarge` | — | `systems/swarmJuice.js` |
| `swarm:supplyCollected` | — | `systems/swarmJuice.js` |
| `swarm:targetLocked` | `systems/survivalAnnounce.js` | `systems/survivalRecords.js`, `ui/swarmTeaching.js` |
| `swarm:teach` | `systems/survivalAnnounce.js` | `ui/swarmTeaching.js` |
| `swarm:teachRetired` | — | `audio/audioSystem.js` |
| `swarm:teachShown` | — | `systems/onboarding.js` |
| `swarm:word` | — | `ui/swarmJuiceHud.js` |
| `swarmrepair:crossbar` | — | `render/visualFactory.js` ×2 |
| `swarmrepair:flange` | — | `render/visualFactory.js` |
| `swarmrepair:litband` | — | `render/visualFactory.js` |
| `swarmrepair:weldseam` | — | `render/visualFactory.js` |
| `tallyho:betLost` | `systems/tallyho.js` ×4 | — |
| `tallyho:betPaid` | `systems/tallyho.js` | — |
| `tallyho:betPosted` | `systems/tallyho.js` | — |
| `tallyho:bountyClaimed` | `systems/tallyho.js` | — |
| `tallyho:bountyCold` | `systems/tallyho.js` | — |
| `tallyho:bountyPosted` | `systems/tallyho.js` | — |
| `tallyho:deed` | `systems/tallyho.js` | — |
| `tallyho:huntCold` | `systems/tallyho.js` | — |
| `tallyho:huntPoached` | `systems/tallyho.js` | — |
| `tallyho:huntPosted` | `systems/tallyho.js` | — |
| `tallyho:huntSlipped` | `systems/tallyho.js` | — |
| `tallyho:ledgerFiled` | `systems/tallyho.js` | — |
| `tallyho:quarryFleeing` | `systems/tallyho.js` | — |
| `tallyho:rivalDowned` | `systems/tallyho.js` | — |
| `tallyho:rivalLeft` | `systems/tallyho.js` ×2 | — |
| `tallyho:rivalPosted` | `systems/tallyho.js` | — |
| `tallyho:sightingFiled` | `systems/tallyho.js` | — |
| `tallyho:standing` | `systems/tallyho.js` | — |
| `tech:researched` | `systems/ships.js` | `audio/audioSystem.js`, `systems/onboarding.js`, `systems/ships.js` |
| `telekinesis:cast` | `systems/telekinesis.js` ×2 | `audio/feelVerbCues.js`, `render/camera.js`, `systems/gamepad.js`, `systems/survivalRecords.js`, `ui/swarmTeaching.js` |
| `telekinesis:end` | `systems/telekinesis.js` ×2 | `audio/feelVerbCues.js` |
| `telekinesis:enter` | `systems/telekinesis.js` | `render/feel.js` |
| `telekinesis:refused` | `systems/telekinesis.js` ×3 | `audio/feelVerbCues.js` |
| `terrainAnchors:replenished` | `systems/terrainAnchors.js` ×2 | — |
| `tether:attached` | `combat/attachments.js` | `audio/audioSystem.js`, `render/authoredMotion.js`, `render/vfx.js`, `systems/encounterDirector.js`, `systems/impulseCharges.js`, `systems/presentationOrchestrator.js`, `systems/scenarioRuntime.js`, `systems/surrenderRecovery.js`, `systems/swarmJuice.js`, `ui/masslineHud.js`, `ui/prompts/bulkHaulTag.js` |
| `tether:broke` | `systems/tetherGameplay.js` ×3 | `audio/audioSystem.js`, `render/shipMicroMotion.js`, `systems/faction_understory.js`, `systems/lineProgression.js`, `systems/onboarding.js`, `systems/surrenderRecovery.js`, `systems/swarmJuice.js`, `ui/stuntCallout.js` |
| `tether:broken` | `combat/attachments.js` | `audio/audioSystem.js`, `combat/kernel.js`, `render/vfx.js`, `systems/encounterDirector.js`, `systems/impulseCharges.js`, `systems/missions.js`, `systems/presentationOrchestrator.js`, `systems/runSession.js`, `systems/scenarioRuntime.js`, `systems/surrenderRecovery.js`, `systems/swarmJuice.js`, `systems/tetherGameplay.js`, `systems/volatileExposure.js`, `ui/masslineHud.js`, `ui/swarmTeaching.js` |
| `tether:couplerLock` | `systems/tetherGameplay.js` | — |
| `tether:cut` | `systems/tetherGameplay.js` | `audio/audioSystem.js`, `render/vfx.js`, `systems/gamepad.js`, `systems/masslineThrow.js`, `systems/mining.js`, `systems/onboarding.js` ×2, `ui/stuntCallout.js` |
| `tether:cutDenied` | `systems/tetherGameplay.js` | — |
| `tether:detached` | — | `systems/missions.js` |
| `tether:latchDenied` | `systems/masslineSnares.js`, `systems/tetherGameplay.js` ×8 | `render/authoredMotion.js`, `systems/onboarding.js`, `testing/lab/proofSixtySeconds.js`, `ui/masslineHud.js` |
| `tether:latched` | `systems/tetherGameplay.js` ×2 | `audio/audioSystem.js`, `systems/fields.js`, `systems/flightV3.js`, `systems/flybyFocus.js`, `systems/gamepad.js`, `systems/heistFacilities.js`, `systems/lawSecurity.js`, `systems/lineProgression.js`, `systems/longBerth.js`, `systems/missions.js` ×3, `systems/onboarding.js` ×7, `systems/surrenderRecovery.js`, `systems/survivalAnnounce.js`, `systems/survivalRecords.js`, `systems/survivorPod.js`, `systems/swarmArena.js`, `systems/swarmJuice.js`, `systems/tetherGameplay.js`, `testing/lab/proofSixtySeconds.js`, `ui/masslineHud.js`, `ui/prompts/bulkHaulTag.js`, `ui/stuntCallout.js`, `ui/swarmTeaching.js` |
| `tether:lineControlDenied` | `systems/tetherGameplay.js` | — |
| `tether:massWeighed` | `systems/masslineTelemetry.js` | `systems/economyContracts.js` |
| `tether:nearBreak` | `combat/attachments.js` | `audio/audioSystem.js`, `systems/onboarding.js` ×2, `systems/presentationOrchestrator.js` |
| `tether:rebound` | `combat/attachments.js` | `audio/audioSystem.js`, `systems/impulseCharges.js` |
| `tether:reel` | `combat/attachments.js` | `audio/audioSystem.js`, `systems/missions.js`, `systems/onboarding.js`, `systems/surrenderRecovery.js`, `systems/swarmJuice.js` |
| `tether:reelPump` | `systems/masslineTelemetry.js` | `render/authoredMotion.js`, `ui/stuntCallout.js` |
| `tether:releaseRated` | `systems/tetherGameplay.js` ×4 | `audio/audioSystem.js`, `render/feel.js`, `render/vfx.js`, `systems/economy.js`, `systems/gamepad.js`, `systems/missions.js`, `systems/presentationOrchestrator.js`, `systems/swarmJuice.js`, `systems/tetherGameplay.js`, `systems/titles.js`, `ui/masslineHud.js` |
| `tether:released` | `systems/tetherGameplay.js` ×3 | `render/authoredMotion.js`, `render/camera.js`, `render/shipMicroMotion.js`, `render/vfx.js`, `systems/faction_understory.js`, `systems/lineProgression.js`, `systems/onboarding.js` ×3, `systems/rockCore.js`, `systems/surrenderRecovery.js`, `systems/tumbleStates.js`, `systems/world.js`, `ui/prompts/bulkHaulTag.js` |
| `tether:snagCleared` | `systems/tetherGameplay.js` | `ui/stuntCallout.js` |
| `tether:snagged` | `systems/tetherGameplay.js` | `audio/audioSystem.js` |
| `tether:snapCatch` | `systems/masslineTelemetry.js` | `render/authoredMotion.js`, `systems/plants/otherSide.js`, `systems/plants/towWatch.js`, `ui/stuntCallout.js` |
| `tether:strain` | `systems/tetherGameplay.js` | `audio/audioSystem.js`, `render/authoredMotion.js`, `systems/missions.js`, `systems/onboarding.js`, `systems/scenarioRuntime.js` |
| `tether:tractorCapture` | `systems/tetherGameplay.js` | — |
| `tether:whipImpact` | `systems/masslineImpacts.js` | `render/feel.js`, `render/vfx.js`, `systems/collisionConsequences.js`, `systems/combat.js`, `systems/lineHeads.js` ×2, `systems/masslineImpactDamage.js`, `systems/missions.js`, `systems/onboarding.js` ×3, `systems/presentationOrchestrator.js`, `systems/survivalAnnounce.js`, `systems/survivalArena.js`, `systems/swarmDrops.js`, `systems/swarmJuice.js`, `systems/tumbleStates.js`, `ui/stuntCallout.js`, `ui/swarmTeaching.js` |
| `tether:whipSnap` | `systems/tetherGameplay.js` | `systems/gamepad.js` |
| `tethysSwitchyard:derailed` | `systems/environmentalMachinery.js` | — |
| `tethysSwitchyard:rerailed` | `systems/environmentalMachinery.js` | — |
| `title:arrivalGreeted` | `ui/station/stationArrival.js` | `systems/titles.js` |
| `title:holdResolved` | — | `systems/titles.js` |
| `touch:guide` | `ui/screens/pause.js` | — |
| `touch:uiAction` | `ui/hud.js` | `ui/input.js` |
| `towlineTable:assistAccepted` | `systems/towlineTable.js` | — |
| `towlineTable:assistFulfilled` | `systems/towlineTable.js` | — |
| `towlineTable:cleanupAccepted` | `systems/towlineTable.js` | — |
| `towlineTable:offer` | `systems/towlineTable.js` | `ui/towlineTablePrompt.js` |
| `traffic:anvilSpillReturned` | `systems/anvilWork.js` | — |
| `traffic:anvilTransfer` | `systems/anvilWork.js` | — |
| `traffic:ceresCausalChain` | — | `audio/audioSystem.js` |
| `traffic:freightTallied` | `systems/trafficRoleOps.js` | — |
| `traffic:haulerRegroup` | `systems/trafficRoleOps.js` | — |
| `traffic:oreCollected` | `systems/trafficRoleOps.js` | `render/authoredMotion.js`, `render/npcJobSignatureVfx.js` ×2 |
| `traffic:passengerLinerReceipt` | `systems/trafficJobOps.js` | — |
| `traffic:passengerLinerSuspended` | `systems/trafficCausalChainOps.js` | — |
| `traffic:richSeamHelpReserved` | `systems/trafficRecoveryOps.js` | — |
| `traffic:spillNoticed` | `systems/trafficRoleOps.js` | — |
| `traffic:vesselRelinquished` | `systems/traffic.js` | — |
| `travelLanes:slingRingPass` | — | `ui/toasts.js` |
| `tug:won` | `systems/missionStoryOps.js` | — |
| `tumblerVault:clampPulled` | `systems/plants/tumblerVaultHeist.js` | — |
| `tumblerVault:sentriesAlerted` | `systems/plants/tumblerVaultHeist.js` | — |
| `tumblerVault:townNoticed` | `systems/plants/tumblerVaultHeist.js` | — |
| `tumblerVault:unsealed` | `systems/plants/tumblerVaultHeist.js` | — |
| `tutorial:finished` | `systems/onboarding.js` | `save/saveSystem.js`, `systems/achievements.js`, `systems/missions.js`, `systems/presentationAdapters.js`, `systems/story.js` |
| `tutorial:say` | `systems/onboarding.js` | `audio/audioSystem.js`, `systems/story.js` |
| `ui:abandonMission` | `ui/screens/missionLog.js` ×2 | `systems/missions.js` |
| `ui:acceptMission` | `testing/bots/adventureRoute.js`, `ui/adventureDecisions.js` | `systems/missions.js` |
| `ui:applyLoadoutPreset` | `ui/station/screens/shipworks.js` | `systems/ships.js` |
| `ui:bulkHaulTag` | `ui/prompts/bulkHaulTag.js` | `ui/miningHud.js` |
| `ui:bulkHaulTagCleared` | `ui/prompts/bulkHaulTag.js` | `ui/miningHud.js` |
| `ui:buy` | — | `systems/economy.js` |
| `ui:buyModule` | — | `systems/onboarding.js`, `systems/ships.js` |
| `ui:buyPayload` | `ui/station/screens/shipworks.js` | `systems/bombs.js` |
| `ui:buyShip` | `ui/station/screens/shipworks.js` | `systems/ships.js` |
| `ui:cancel` | `ui/input.js` ×2 | `ui/screens/crucibleDraft.js` |
| `ui:closeAll` | `main.js`, `ui/loadingPresenter.js`, `ui/screens/crucible.js` ×3 | `ui/uiRoot.js` |
| `ui:closeCargo` | `ui/input.js` ×3 | — |
| `ui:closeComms` | `ui/input.js` ×2 | — |
| `ui:closeFieldBuild` | `ui/input.js` | `ui/uiRoot.js` |
| `ui:closeScreen` | `ui/pilotCards.js` | `ui/uiRoot.js` |
| `ui:confessionalChoose` | `ui/special500ConfessionalPrompt.js` | `systems/special500Confessional.js` |
| `ui:confessionalReady` | `ui/special500ConfessionalPrompt.js` ×4 | `systems/special500Confessional.js` |
| `ui:confirm` | `ui/input.js` ×3 | `audio/audioSystem.js` |
| `ui:contextWheelToggle` | `ui/orrery/hudAdapter.js` | `ui/contextWheel.js` |
| `ui:convoyShareBuy` | — | `systems/economy.js` |
| `ui:cycleComponent` | `ui/targetPanel.js` ×2 | `ui/uiRoot.js` |
| `ui:deleteLoadoutPreset` | `ui/station/screens/shipworks.js` | `systems/ships.js` |
| `ui:endgameChoose` | `systems/missions.js`, `ui/station/barContacts.js` | `systems/story.js` |
| `ui:endgameConfirm` | — | `systems/story.js` |
| `ui:endgameDecline` | `ui/comms.js` | `systems/story.js` |
| `ui:endgameDepartAshfall` | `ui/comms.js` | `systems/story.js` |
| `ui:endgameSandbox` | `ui/screens/missionLog.js` | `systems/story.js` |
| `ui:endgameStayAshfall` | `ui/comms.js` | `systems/story.js` |
| `ui:endgameUnfiledJump` | `ui/screens/missionLog.js` | `systems/story.js` |
| `ui:endgameUnfiledJumpConfirm` | — | `systems/story.js` |
| `ui:endingArchiveOpen` | `ui/screens/pause.js` | `systems/story.js` |
| `ui:entityDrawer` | `ui/entityLinks.js` ×3 | `ui/globalFind.js` |
| `ui:entityRoute` | `ui/entityLinks.js` | `systems/routeFollower.js` |
| `ui:factionPresenceService` | `ui/station/serviceQuotes.js` | `systems/factionPresence.js` |
| `ui:fitModule` | — | `systems/onboarding.js`, `systems/ships.js` |
| `ui:fitPayload` | `ui/station/screens/shipworks.js` | `systems/bombs.js` |
| `ui:fleetOrder` | `ui/asteroid/asteroidScreen.js`, `ui/screens/automationPanel.js` | `systems/automation.js`, `systems/wingmen.js` |
| `ui:forwardSlipBuy` | — | `systems/economy.js` |
| `ui:globalFind` | `ui/input.js` ×2, `ui/screens/pause.js` | `ui/globalFind.js` |
| `ui:heliosBay7Scan` | — | `systems/story.js` |
| `ui:kurtzInteract` | `ui/station/barContacts.js` | `systems/story.js` |
| `ui:loadingHidden` | `ui/loadingPresenter.js` | `core/gameStartRecovery.js`, `main.js`, `ui/swarmTeaching.js`, `ui/uiRoot.js` |
| `ui:loadingHoldReleased` | `ui/loadingPresenter.js` | `main.js` |
| `ui:manifestAction` | `ui/screens/manifest.js` | — |
| `ui:manifestOpen` | `ui/screens/manifest.js` | — |
| `ui:manifestStart` | `ui/screens/manifest.js` | — |
| `ui:navigate` | `ui/input.js` ×7 | — |
| `ui:popScreen` | `ui/chart/chartScreen.js`, `ui/screens/achievements.js`, `ui/screens/automationPanel.js`, `ui/screens/credits.js`, `ui/screens/crucible.js` ×4, `ui/screens/crucibleDraft.js`, `ui/screens/manifest.js`, `ui/screens/pilotTree.js`, `ui/screens/sandbox.js`, `ui/screens/statistics.js`, `ui/screens/techTree.js` | `ui/uiRoot.js` |
| `ui:prepareBombRack` | `systems/ships.js`, `ui/station/screens/shipworks.js` | `systems/bombs.js` |
| `ui:previewBombRackPreparation` | `systems/ships.js`, `ui/station/screens/shipworks.js` ×2 | `systems/bombs.js` |
| `ui:purchaseFrontierRumor` | `ui/station/screens/bar.js` | `systems/world.js` |
| `ui:purchaseSurveyData` | `ui/station/screens/bar.js` | `systems/world.js` |
| `ui:pushScreen` | `main.js`, `systems/story.js`, `ui/loadingPresenter.js` ×2, `ui/mapAuthority.js`, `ui/pilotCards.js`, `ui/screens/crucible.js` ×2, `ui/screens/crucibleDraft.js`, `ui/screens/gameOver.js`, `ui/signalInvestigationPrompt.js`, `ui/station/barContacts.js`, `ui/station/cinderDepartureConversation.js`, `ui/station/cinderReturnConversation.js`, `ui/station/furnaceDetailConversation.js`, `ui/station/heliosCampaignHandoff.js`, `ui/station/screens/bar.js` ×2, `ui/station/screens/industry.js`, `ui/station/stationApp.js` | `ui/uiRoot.js` |
| `ui:replaceScreen` | — | `ui/uiRoot.js` |
| `ui:restockBombRack` | — | `systems/bombs.js` |
| `ui:saveLoadoutPreset` | `ui/station/screens/shipworks.js` | `systems/ships.js` |
| `ui:screenLoadingDone` | `ui/screens/mainMenu.js` ×2 | `ui/loadingPresenter.js` |
| `ui:screenTop` | `ui/screenManager.js` | `audio/audioSystem.js`, `systems/onboarding.js`, `ui/bandHud.js`, `ui/comms.js`, `ui/kit/temperature.js`, `ui/uiRoot.js` |
| `ui:selectBreak` | `ui/input.js` | `systems/input.js` |
| `ui:sell` | `ui/station/screens/contracts.js` | `systems/economy.js` |
| `ui:sellModule` | — | `systems/ships.js` |
| `ui:sellPayload` | `ui/station/screens/shipworks.js` | `systems/bombs.js` |
| `ui:service` | `ui/adventureDecisions.js`, `ui/station/screens/market.js`, `ui/station/stationApp.js` ×3 | `systems/economy.js` |
| `ui:setActiveShip` | `ui/station/screens/shipworks.js` ×2 | `systems/ships.js` |
| `ui:setCourse` | `data/encounters/1210-the-deadweight.js`, `features/breakwaterSpur/runtime.js` ×3, `features/cinderglassJob/runtime.js` ×2, `features/rigWorkshop/jobs.js` ×3, `features/rigWorkshop/runtime.js` ×2, `features/salvageTender/runtime.js`, `features/shipbreakingYard/runtime.js` ×2, `systems/borrowedSun.js`, `systems/economy.js` ×2, `systems/factionPresence.js`, `systems/ilexArk.js`, `systems/missions.js` ×2, `systems/palletJack.js`, `systems/practiceYard.js`, `systems/redKite.js`, `systems/scanner.js` ×4, `systems/shipjack.js`, `systems/tallyThree.js`, `systems/towlineTable.js`, `testing/bots/adventureRoute.js`, `ui/chart/chartMinimap.js`, `ui/chart/chartScreen.js` ×4, `ui/contactHailPrompt.js`, `ui/input.js`, `ui/market/tradeLogic.js`, `ui/screens/footprint.js` ×2, `ui/station/cinderDepartureConversation.js`, `ui/station/cinderReturnConversation.js`, `ui/station/heliosCampaignHandoff.js` | `systems/world.js` |
| `ui:setShipAppearance` | `ui/screens/raceBoard.js`, `ui/station/screens/shipworks.js` | `systems/ships.js` |
| `ui:setShipName` | `ui/station/screens/shipworks.js` | `systems/ships.js` |
| `ui:shipjack` | `ui/blackFlag.js` ×5, `ui/blackFlagRegistry.js` ×3 | — |
| `ui:standbyFeeChoose` | `ui/special500InvoicePrompt.js` | `systems/special500Invoice.js` |
| `ui:talkContact` | `ui/station/screens/bar.js` | `systems/fenceDesk.js`, `systems/special500PortraitBuoys.js`, `systems/special500Sommelier.js`, `systems/story.js` |
| `ui:titleContinueSave` | `ui/screens/mainMenu.js` | — |
| `ui:titleDoorIntent` | `ui/screens/mainMenu.js` ×2 | `main.js`, `ui/titleEntry.js` |
| `ui:toast` | `features/counterweightCircuit/runtime.js` ×2, `systems/scanner.js` ×2 | — |
| `ui:toggleCargo` | `ui/input.js` ×3 | — |
| `ui:toggleComms` | `ui/bandHud.js`, `ui/input.js` | — |
| `ui:toggleFieldBuild` | `ui/input.js` | `ui/uiRoot.js` |
| `ui:toggleOverview` | `ui/input.js` | — |
| `ui:trackMission` | `ui/chart/chartScreen.js` ×2, `ui/screens/missionLog.js` ×3, `ui/station/cinderDepartureConversation.js`, `ui/station/furnaceDetailConversation.js`, `ui/station/heliosCampaignHandoff.js`, `ui/station/screens/contracts.js` | `systems/missions.js` |
| `ui:transferParkedCargo` | `ui/station/screens/shipworks.js` | — |
| `ui:undock` | — | `ui/input.js` |
| `ui:unfitModule` | — | `systems/ships.js` |
| `ui:unfitPayload` | `ui/station/screens/shipworks.js` | `systems/bombs.js` |
| `ui:unlockTech` | `ui/screens/techTree.js` | `systems/ships.js` |
| `ui:upgradeBombRack` | `ui/station/screens/shipworks.js` | `systems/bombs.js` |
| `ui:wingOrder` | `ui/wingmanRadial.js` | `systems/automation.js` |
| `ui:wingmanRadial` | `ui/input.js` | — |
| `understory:accessTier` | `systems/faction_understory.js` | — |
| `understory:blacklisted` | `systems/faction_understory.js` | — |
| `understory:buyCover` | — | `systems/faction_understory.js` |
| `understory:compostRunComplete` | `systems/faction_understory.js` | — |
| `understory:coverBurned` | `systems/faction_understory.js` | — |
| `understory:coverIssued` | `systems/faction_understory.js` | — |
| `understory:debtChanged` | `systems/faction_understory.js` ×3 | — |
| `understory:debtSquared` | `systems/faction_understory.js` | — |
| `understory:dropCracked` | `systems/faction_understory.js` | — |
| `understory:dropDelivered` | `systems/faction_understory.js` | — |
| `understory:dropLapsed` | `systems/faction_understory.js` ×5 | — |
| `understory:dropReturned` | `systems/faction_understory.js` | — |
| `understory:dropStashed` | `systems/faction_understory.js` | — |
| `understory:favor` | `systems/faction_understory.js` | — |
| `understory:gardenFed` | `systems/faction_understory.js` | — |
| `understory:gardenSeeded` | `systems/faction_understory.js` | — |
| `understory:gardenStage` | `systems/faction_understory.js` | — |
| `understory:markedStash` | `systems/faction_understory.js` | — |
| `understory:noticeChanged` | `systems/faction_understory.js` ×2 | — |
| `understory:payDebt` | — | `systems/faction_understory.js` |
| `understory:playerGrowth` | `systems/faction_understory.js` ×2 | `systems/missions.js` |
| `understory:sporeSkin` | `systems/faction_understory.js` | — |
| `understory:whisperPosted` | `systems/faction_understory.js` | — |
| `understory:whisperVerified` | `systems/faction_understory.js` | — |
| `uniqueLoot:choirBellPulse` | `systems/uniqueLootAbilities.js` | — |
| `uniqueLoot:nestbreakerSplit` | `systems/uniqueLootAbilities.js` | — |
| `uniqueLoot:paleCoilBlink` | `systems/uniqueLootAbilities.js` | — |
| `uniqueWreck:bearingFixed` | `systems/uniqueWrecks.js` | `audio/audioSystem.js`, `systems/missions.js`, `ui/discoveryPlate.js` |
| `uniqueWreck:blackBoxRecovered` | `systems/uniqueWrecks.js` | — |
| `uniqueWreck:choiceBlocked` | `systems/uniqueWrecks.js` | — |
| `uniqueWreck:choose` | `systems/missionObjectiveOps.js`, `systems/uniqueWreckEncounterScripts.js`, `ui/recoveryEncounterPrompt.js` | — |
| `uniqueWreck:complicationScheduled` | `systems/uniqueWrecks.js` | — |
| `uniqueWreck:complicationTriggered` | `systems/uniqueWrecks.js` ×3 | `systems/missions.js` |
| `uniqueWreck:decisionReady` | `systems/uniqueWrecks.js` | `systems/missions.js`, `ui/recoveryEncounterPrompt.js` |
| `uniqueWreck:encounterActivated` | `systems/uniqueWrecks.js` | `systems/missions.js` |
| `uniqueWreck:encounterCompleted` | `systems/uniqueWrecks.js` | — |
| `uniqueWreck:encounterRequested` | `systems/uniqueWrecks.js` ×2 | — |
| `uniqueWreck:resolved` | `systems/uniqueWrecks.js` | `systems/missions.js`, `systems/traffic.js`, `ui/recoveryEncounterPrompt.js` |
| `uniqueWreck:rumorHeard` | `systems/trafficJobOps.js`, `ui/station/screens/bar.js` | — |
| `uniqueWreck:rumorRecorded` | `systems/uniqueWrecks.js` | `systems/missions.js` |
| `uniqueWreck:salvaged` | `systems/uniqueWrecks.js` | — |
| `uniqueWreck:scanBlocked` | `systems/uniqueWrecks.js` | `systems/world.js` |
| `uniqueWreck:storyRewardDisposed` | `systems/uniqueWrecks.js` | — |
| `uniqueWreck:storyRewardGranted` | `systems/uniqueWrecks.js` | `systems/factions.js` |
| `v2:flavorPresented` | `systems/v2FlavorRuntime.js` | `systems/missions.js`, `ui/bandHud.js` |
| `vael:clauseDone` | `systems/faction_vael.js` | — |
| `vael:clauseFailed` | `systems/faction_vael.js` | — |
| `vael:clauseLapsed` | `systems/faction_vael.js` | — |
| `vael:clausePosted` | `systems/faction_vael.js` | — |
| `vael:clauseSigned` | `systems/faction_vael.js` | — |
| `vael:debtorCollected` | `systems/faction_vael.js` | — |
| `vael:debtorPosted` | `systems/faction_vael.js` | — |
| `vael:debtorSkipped` | `systems/faction_vael.js` ×2 | — |
| `vael:debtorTransferred` | `systems/faction_vael.js` | — |
| `vael:hullScriptRead` | `systems/faction_vael.js` | — |
| `vael:invoiceFiled` | `systems/faction_vael.js` | — |
| `vael:invoiceReminded` | `systems/faction_vael.js` | — |
| `vael:invoiceSettled` | `systems/faction_vael.js` | — |
| `vael:ledgerFiled` | `systems/faction_vael.js` | — |
| `vael:lienClamped` | `systems/faction_vael.js` | — |
| `vael:lienCut` | `systems/faction_vael.js` | — |
| `vael:lienPaid` | `systems/faction_vael.js` | — |
| `vael:lienServed` | `systems/faction_vael.js` | — |
| `vael:lienTelegraph` | `systems/faction_vael.js` | — |
| `vael:lienThrown` | `systems/faction_vael.js` | — |
| `vael:lienTransferred` | `systems/faction_vael.js` | — |
| `vael:marked` | `systems/faction_vael.js` | — |
| `vael:milestone` | `systems/faction_vael.js` | — |
| `vael:overrideThrust` | `systems/faction_vael.js` | — |
| `vael:pageNineArmed` | `systems/faction_vael.js` | — |
| `vael:pageTurned` | `systems/faction_vael.js` | — |
| `vael:paperTier` | `systems/faction_vael.js` ×2 | — |
| `vael:patrolHail` | `systems/faction_vael.js` | — |
| `vael:patrolPosted` | `systems/faction_vael.js` | — |
| `vael:patrolWithdrew` | `systems/faction_vael.js` | — |
| `vael:reading` | `systems/faction_vael.js` | — |
| `vael:riderLeft` | `systems/faction_vael.js` | — |
| `vael:riderOpened` | `systems/faction_vael.js` | — |
| `vael:writClosed` | `systems/faction_vael.js` | — |
| `vael:writHullKilled` | `systems/faction_vael.js` | — |
| `vael:writPosted` | `systems/faction_vael.js` | — |
| `vael:writRecalled` | `systems/faction_vael.js` | — |
| `vael:writServed` | `systems/faction_vael.js` | — |
| `vael:writTelegraph` | `systems/faction_vael.js` | — |
| `verb:used` | `systems/onboarding.js` | — |
| `verge:appealDenied` | `systems/faction_verge.js` | — |
| `verge:appealGranted` | `systems/faction_verge.js` | — |
| `verge:checkpointChallenged` | `systems/faction_verge.js` | — |
| `verge:checkpointCleared` | `systems/faction_verge.js` | — |
| `verge:checkpointScan` | `systems/faction_verge.js` | — |
| `verge:courtConvened` | `systems/faction_verge.js` | — |
| `verge:directive` | `systems/faction_verge.js` ×2 | — |
| `verge:directiveViolated` | `systems/faction_verge.js` | — |
| `verge:escortBroken` | `systems/faction_verge.js` ×3 | — |
| `verge:escortDemanded` | `systems/faction_verge.js` | — |
| `verge:escortReleased` | `systems/faction_verge.js` | — |
| `verge:incident` | `systems/faction_verge.js` | — |
| `verge:jurorWoke` | `systems/faction_verge.js` | — |
| `verge:lawWoke` | `systems/worldPressure.js` | — |
| `verge:lineTrialPassed` | `systems/faction_verge.js` | — |
| `verge:manifestFined` | `systems/faction_verge.js` | — |
| `verge:massWeighed` | `systems/faction_verge.js` ×2, `systems/tare.js` | — |
| `verge:permitDenied` | `systems/faction_verge.js` | — |
| `verge:permitGranted` | `systems/faction_verge.js` | — |
| `verge:permitLapsed` | `systems/faction_verge.js` | — |
| `verge:permitReinstated` | `systems/faction_verge.js` | — |
| `verge:permitSuspended` | `systems/faction_verge.js` | — |
| `verge:pursuitCold` | `systems/faction_verge.js` | — |
| `verge:pursuitCrossed` | `systems/faction_verge.js` ×3 | — |
| `verge:pursuitEscaped` | `systems/faction_verge.js` | — |
| `verge:pursuitIntercepted` | `systems/faction_verge.js` | — |
| `verge:pursuitOpened` | `systems/faction_verge.js` ×2 | — |
| `verge:pursuitResumed` | `systems/faction_verge.js` | — |
| `verge:pursuitSubmitted` | `systems/faction_verge.js` | — |
| `verge:scanLogged` | `systems/faction_verge.js` | — |
| `verge:treatmentChanged` | `systems/faction_verge.js` | — |
| `vesper:met` | `systems/vesper.js` | — |
| `vesper:note` | `systems/vesper.js` | — |
| `vesper:performance` | `systems/vesper.js` | — |
| `vesper:phraseProgress` | `systems/vesper.js` | — |
| `vesper:voice` | `systems/vesper.js` ×2 | — |
| `vestaOreCache:cargoChanged` | `systems/world.js` | — |
| `vestaOreCache:choose` | `ui/recoveryEncounterPrompt.js` | `systems/world.js` |
| `vestaOreCache:clueRecovered` | `systems/world.js` | — |
| `vestaOreCache:decisionReady` | `systems/world.js` | `ui/recoveryEncounterPrompt.js` |
| `vestaOreCache:pickupReady` | `systems/world.js` | — |
| `vestaOreCache:resolved` | `systems/world.js` | `ui/recoveryEncounterPrompt.js` |
| `vfx:burst` | `systems/capitalBossRuntime.js`, `systems/plants/heistNinthMouthDoor.js`, `systems/plants/jobBellLoad.js`, `systems/plants/jobPlateWithYourName.js`, `systems/plants/jobWrongAddress.js`, `systems/plants/pl17OldRacer.js`, `systems/plants/pl21Lamplighter.js`, `systems/plants/pl27RejectedPlates.js`, `systems/plants/pl47HotContainer.js`, `systems/plants/pl49WeddingConvoy.js`, `systems/plants/pl64TheHeckler.js`, `systems/plants/pl68Leftovers.js`, `systems/plants/pl73RibStreetBall.js`, `systems/plants/pl74PaintPod.js`, `systems/plants/pl76LighthouseBeam.js`, `systems/plants/pl88Crowd.js`, `systems/plants/pl96SomethingBig.js`, `systems/plants/tumblerVaultHeist.js`, `systems/stageKillers.js` ×3 | — |
| `voice:cancel` | `ui/alerts.js` ×2, `ui/survivalHud.js` | `ui/voiceArbiter.js` |
| `voice:clear` | `ui/survivalHud.js`, `ui/voiceArbiter.js` ×3 | `ui/alerts.js` |
| `voice:dismiss` | `ui/bindings.js`, `ui/input.js` | `ui/voiceArbiter.js` |
| `voice:say` | `audio/audioSystem.js`, `audio/handlers/world.js`, `features/breakwaterSpur/runtime.js`, `features/salvageOutfits/presentation.js`, `systems/achievements.js`, `systems/mines.js` ×4, `systems/plants/afterHoursCoach.js`, `systems/plants/anselsDish.js`, `systems/plants/badMagnetPlant.js`, `systems/plants/borrowedBoost.js`, `systems/plants/carriedWord.js`, `systems/plants/chasedThiefPlant.js`, `systems/plants/darkStretchPlant.js`, `systems/plants/kidMechanic.js`, `systems/plants/kindChecker.js`, `systems/plants/loanerGunPlant.js`, `systems/plants/movingHousePlant.js`, `systems/plants/onTheCallPlant.js`, `systems/plants/ownFaultPlant.js`, `systems/plants/pl107EmptySlot.js`, `systems/plants/pl129SomebodysCrate.js`, `systems/plants/pl171RattleInB.js`, `systems/plants/pl172ShadeMarket.js`, `systems/plants/pl179KesslersNumber.js`, `systems/plants/pl183TheWeather.js`, `systems/plants/pl192AgainMaybe.js`, `systems/plants/pl214PyrrhaBox.js`, `systems/plants/pl257GutterRun.js`, `systems/plants/pl260FiftiethVisit.js`, `systems/plants/pl333NoQuestionsShelf.js`, `systems/plants/pl334WindBreakChain.js`, `systems/plants/pl335DawnLine.js`, `systems/plants/pl336LampKeeper.js`, `systems/plants/pl337HonorUrn.js`, `systems/plants/pl338TowPost.js`, `systems/plants/pl339SignalMirror.js`, `systems/plants/pl340EchoCount.js`, `systems/plants/pl341RestringBuoys.js`, `systems/plants/pl342BleedVent.js`, `systems/plants/pl343LiftBell.js`, `systems/plants/pl344NeedsList.js`, `systems/plants/pl345KettleWindow.js`, `systems/plants/pl346FixedRope.js`, `systems/plants/pl347SmallHullDrum.js`, `systems/plants/pl348SeamKitchen.js`, `systems/plants/pl349MercyTug.js`, `systems/plants/pl350KeyWall.js`, `systems/plants/pl351SamplePad.js`, `systems/plants/pl352ChalkedName.js`, `systems/plants/pl353CleanStamp.js`, `systems/plants/pl355TheUnit.js`, `systems/plants/pl362NameOnPlate.js` ×2, `systems/plants/rescueDividend.js`, `systems/plants/reversedRobberyPlant.js`, `systems/plants/spareBed.js`, `systems/plants/sponsorshipPlant.js`, `systems/plants/umbrellaCrane.js`, `systems/plants/veteranTapPlant.js`, `systems/survivalAnnounce.js` ×2, `systems/world.js` ×2, `ui/alerts.js`, `ui/hud.js` | `ui/voiceArbiter.js` |
| `voice:surface` | `ui/voiceArbiter.js` ×2 | `audio/audioSystem.js`, `systems/heliosCuttingCourtesy.js`, `systems/heliosSharedCut.js`, `systems/story.js`, `ui/alerts.js`, `ui/survivalHud.js`, `ui/voiceArbiter.js` |
| `warrant:acceptPayment` | `ui/warrantOfferPrompt.js` | — |
| `watch:changed` | `ui/entityLinks.js` ×2 | `ui/watchlistHud.js` |
| `weapons:debrisOrbitClaimed` | `systems/weapons.js` | — |
| `weapons:inertialShunt` | `systems/weapons.js` | `ui/stuntCallout.js` |
| `weapons:mineArmed` | `systems/weapons.js` | `audio/audioSystem.js` |
| `weapons:mineDeployed` | `systems/weapons.js` | `render/vfx.js` |
| `weapons:mineDetonated` | `systems/weapons.js` | — |
| `weapons:mineExpired` | `systems/weapons.js` | `render/vfx.js`, `systems/presentationOrchestrator.js` |
| `weapons:momentumSinkPlanted` | `systems/weapons.js` | `audio/audioSystem.js` |
| `weapons:momentumSinkReleased` | `systems/weapons.js` | `audio/audioSystem.js` |
| `weapons:mortarDetonated` | `systems/weapons.js` | — |
| `weapons:mortarLanded` | `systems/weapons.js` | — |
| `weapons:vent` | — | `audio/audioSystem.js`, `render/shipMicroMotion.js`, `render/vfx.js`, `systems/ships.js` |
| `weather:ionBlackout` | `systems/environmentalMachinery.js` ×2 | — |
| `web:linked` | `combat/tetherWebs.js` | — |
| `weighing:overMass` | `data/encounters/700-the-weighing.js` | — |
| `well:capture` | `systems/fields.js` | — |
| `well:fling` | `systems/fields.js` | `systems/flightV3.js`, `ui/stuntCallout.js` |
| `well:grind` | `systems/fields.js` | `systems/impulseCharges.js` |
| `well:haulerDragged` | `systems/fields.js` | `systems/traffic.js` |
| `wexTicket:found` | `systems/wexTicket.js` | — |
| `wingMorale:broken` | `systems/wingMorale.js` | — |
| `wingMorale:enraged` | `systems/wingMorale.js` | — |
| `wingMorale:reinforcementBlocked` | `systems/wingMorale.js` | — |
| `wingOrder:accepted` | `systems/automation.js` | `systems/wingmen.js` |
| `wingOrder:blocked` | `systems/automation.js` | — |
| `wingOrder:converted` | `systems/wingmen.js` | — |
| `wingOrder:status` | `systems/automation.js` | — |
| `wingmen:gap` | `systems/wingmen.js` | — |
| `world:abortJumpCharge` | `systems/story.js`, `ui/comms.js` | `systems/world.js` |
| `world:ambientArrival` | `systems/world.js` | — |
| `world:confirmUnfiledJump` | `systems/story.js` | `systems/world.js` |
| `world:courtRulingRecorded` | `systems/world.js` | — |
| `world:criticalSpawnDeferred` | `systems/world.js` ×2 | — |
| `world:farActorRestored` | `world/farActorTable.js` | `systems/npcJobsRuntime.js`, `systems/traffic.js` |
| `world:farActorShelved` | `world/farActorTable.js` | `systems/npcJobsRuntime.js`, `systems/traffic.js` |
| `world:membership` | `systems/world.js` | `systems/presentationOrchestrator.js` |
| `world:originShift` | `systems/world.js` | — |
| `world:playerRelocated` | `systems/world.js` | `core/coreSystem.js`, `core/physics.js`, `render/vfx.js` |
| `world:requestJump` | `systems/story.js`, `ui/chart/chartScreen.js` ×2 | `systems/world.js` |
| `world:requestRoute` | `ui/chart/chartScreen.js` ×3 | `systems/world.js` |
| `world:requestSectorScan` | `ui/chart/chartScreen.js` | `systems/world.js` |
| `world:requestUnfiledJump` | `systems/story.js` | `systems/world.js` |
| `world:residency` | `systems/world.js` ×3 | — |
| `world:spawnLimited` | `systems/world.js` | — |
| `world:stuckCleared` | `systems/world.js` | — |
| `world:stuckTowAccept` | `ui/stuckTowPrompt.js` | `systems/world.js` |
| `world:stuckTowOffer` | `systems/world.js` | `ui/stuckTowPrompt.js` |
| `world:zoneEntered` | `systems/world.js` | `data/hazardLanguage.js` |
| `world:zoneExited` | `systems/world.js` | `data/hazardLanguage.js` |
| `worldPressure:auditAnnounced` | `systems/worldPressure.js` | `systems/missions.js` |
| `worldPressure:auditDelayed` | `systems/worldPressure.js` | — |
| `worldPressure:colossusRemains` | `systems/worldPressure.js` | — |
| `worldPressure:gateClosed` | `systems/worldPressure.js` | `systems/missions.js` |
| `worldPressure:scaffoldSpawned` | `systems/worldPressure.js` | — |
| `worldPressure:slowGray` | `systems/worldPressure.js` | — |
| `worldPressure:tideChanged` | `systems/worldPressure.js` | — |
| `worldSite:failureReceipt` | `systems/asteroidSites.js` | `systems/presentationOrchestrator.js` |
| `worldSite:operationReceipt` | `systems/asteroidSites.js` | `audio/worldFeelSeams.js`, `systems/economy.js`, `systems/presentationOrchestrator.js`, `systems/traffic.js` |
| `wreck:ruptureFired` | `render/visualFactory.js` ×2 | `systems/aftermathWrecks.js` |
| `wreck:split` | `systems/hullFracture.js` | `audio/feelVerbCues.js` |
| `wreckCourt:action` | `ui/physicalJobsPrompt.js` | — |
| `wreckCourt:lawFact` | `systems/wreckCourt.js` | `systems/heat.js` |
| `wreckCourt:opened` | `systems/wreckCourt.js` | — |
| `wreckCourt:result` | `systems/wreckCourt.js` | — |
| `wreckCourt:ruled` | `systems/wreckCourt.js` | — |
| `wreckCourt:worldFact` | `systems/wreckCourt.js` | `systems/world.js` |
| `wreckEcology:decayed` | `systems/aftermathWrecks.js` | — |
| `wreckEcology:departed` | `systems/aftermathWrecks.js` | — |
| `wreckEcology:rivalPressured` | `systems/aftermathWrecks.js` | — |
| `wreckEcology:scavenged` | `systems/aftermathWrecks.js` | — |
| `wreckEcology:seeded` | `systems/aftermathWrecks.js` | — |
| `wreckEcology:spawned` | `systems/aftermathWrecks.js` | `systems/npcJobsRuntime.js` |
| `wreckField:source` | `systems/factionPresence.js`, `systems/salvage.js`, `systems/uniqueWrecks.js` | `systems/aftermathWrecks.js` |
| `wreckMarket:rates` | `systems/rookBooth.js` | — |
| `wreckMission:choiceApplied` | `systems/missionObjectiveOps.js` | — |
| `wreckMission:choose` | `ui/wreckChoicePrompt.js` | `systems/missions.js` |
| `yard:winchReel` | `systems/yardWinch.js` | — |
| `yard:winchTook` | `systems/yardWinch.js` | — |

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
- `capitalBoss:ended` — 3 subscriber(s)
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
- `combat:hitstunImpulse` — 2 subscriber(s)
- `combat:lockChanged` — 3 subscriber(s)
- `combat:lockSourceChanged` — 1 subscriber(s)
- `combat:requestAction` — 1 subscriber(s)
- `combat:shockwavePass` — 2 subscriber(s)
- `combat:shove` — 1 subscriber(s)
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
- `recovery:completed` — 1 subscriber(s)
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
- `run:resultsReady` — 5 subscriber(s)
- `run:retireRequested` — 1 subscriber(s)
- `run:spendRejected` — 3 subscriber(s)
- `run:spent` — 3 subscriber(s)
- `run:started` — 28 subscriber(s)
- `run:swarmDeepContinued` — 2 subscriber(s)
- `run:threatRequested` — 1 subscriber(s)
- `run:transitioned` — 9 subscriber(s)
- `run:waveIntroComplete` — 1 subscriber(s)
- `run:waveMaterialized` — 1 subscriber(s)
- `run:wavePlanFailed` — 1 subscriber(s)
- `run:wavePlanned` — 9 subscriber(s)
- `run:waveProgress` — 1 subscriber(s)
- `run:waveStarted` — 9 subscriber(s)
- `salvage:ventReactor` — 1 subscriber(s)
- `save:exportRecovery` — 1 subscriber(s)
- `sectorWonder:secured` — 1 subscriber(s)
- `ship:boostStart` — 5 subscriber(s)
- `ship:boostStop` — 3 subscriber(s)
- `signal:investigate` — 1 subscriber(s)
- `signal:track` — 1 subscriber(s)
- `sim:laneFailed` — 5 subscriber(s)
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
- `swarm:roundClear` — 2 subscriber(s)
- `swarm:roundSlam` — 2 subscriber(s)
- `swarm:stallReleased` — 1 subscriber(s)
- `swarm:stormDischarge` — 1 subscriber(s)
- `swarm:supplyCollected` — 1 subscriber(s)
- `swarm:teachRetired` — 1 subscriber(s)
- `swarm:teachShown` — 1 subscriber(s)
- `swarm:word` — 1 subscriber(s)
- `swarmrepair:crossbar` — 2 subscriber(s)
- `swarmrepair:flange` — 1 subscriber(s)
- `swarmrepair:litband` — 1 subscriber(s)
- `swarmrepair:weldseam` — 1 subscriber(s)
- `tether:detached` — 1 subscriber(s)
- `title:holdResolved` — 1 subscriber(s)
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
- `ui:replaceScreen` — 1 subscriber(s)
- `ui:restockBombRack` — 1 subscriber(s)
- `ui:sellModule` — 1 subscriber(s)
- `ui:undock` — 1 subscriber(s)
- `ui:unfitModule` — 1 subscriber(s)
- `understory:buyCover` — 1 subscriber(s)
- `understory:payDebt` — 1 subscriber(s)
- `weapons:vent` — 4 subscriber(s)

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
- `bombs:commanded` — 1 emitter(s)
- `bombs:denied` — 8 emitter(s)
- `bombs:redirected` — 1 emitter(s)
- `bombs:stockChanged` — 4 emitter(s)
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
- `heat:escaped` — 1 emitter(s)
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
- `relic:fitted` — 1 emitter(s)
- `repair:canisterApplied` — 1 emitter(s)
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
- `scenario:dialogueLine` — 2 emitter(s)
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
- `session:started` — 2 emitter(s)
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
- `ship:phaseBlink` — 2 emitter(s)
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
- `ui:wingmanRadial` — 1 emitter(s)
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
- `wingOrder:blocked` — 1 emitter(s)
- `wingOrder:converted` — 1 emitter(s)
- `wingOrder:status` — 1 emitter(s)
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
- `yard:winchReel` — 1 emitter(s)
- `yard:winchTook` — 1 emitter(s)
