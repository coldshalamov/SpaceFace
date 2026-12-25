# Event Routing Map — auto-generated

> **Do not edit by hand.** Regenerate with `npm run build:indexes`. Scans `src/**/*.js` for
> `bus.emit`/`.on`/`add('event', ...)` sites and calls to a file's own `.on` helpers.
> Use this to trace any event end-to-end:
> who emits it, who subscribes. Companion to `docs/MODULE_MAP.md` and
> `design/EVENT_TAXONOMY.md` (which covers only the telemetry-sink subset).
> This is a static source index: dynamic names, loops over event lists, imported helpers,
> emits through a helper such as `this._emit`, bus taps, and consumers in scripts or tests
> are not listed. A missing endpoint does not establish that an event is unused.
>
> 2178 events · 9439 routing sites.

## By event (alphabetical)

| Event | Emitters (file) | Subscribers (file) |
|---|---|---|
| `ace:defeated` | — | `systems/aceMemory.js` |
| `aceMemory:transition` | — | `systems/claims.js`, `systems/deedRecord.js`, `systems/encounterDirector.js`, `ui/discoveryPlate.js` |
| `achievement:unlocked` | — | `audio/audioSystem.js`, `systems/plants/radioObserverMercy.js` |
| `adventureArenaSite:arc` | `systems/adventureArenaSites.js` | — |
| `adventureArenaSite:entered` | `systems/adventureArenaSites.js` | `systems/hazardTotems.js` |
| `adventureArenaSite:thermalShock` | `systems/adventureArenaSites.js` | — |
| `aftermath:causeExhausted` | `systems/aftermathWrecks.js` | `systems/regionalEcology.js` |
| `aftermath:causeRecorded` | `systems/aftermathWrecks.js` | `systems/regionalEcology.js` |
| `aftermath:custodyFreight` | `systems/aftermathWrecks.js` | — |
| `aftermath:custodySurvivor` | `systems/aftermathWrecks.js` | — |
| `aftermath:remedied` | `systems/aftermathWrecks.js` | `systems/regionalEcology.js` |
| `aftermathWreck:completed` | `systems/aftermathWrecks.js` ×2 | `systems/combatOutcome.js`, `systems/missions.js`, `systems/stationContacts.js` ×2 |
| `aftermathWreck:recorded` | `systems/aftermathWrecks.js` | `render/vfx.js`, `systems/missions.js`, `systems/salvage.js`, `systems/uniqueWrecks.js` |
| `aftermathWreck:retired` | `systems/aftermathWrecks.js` ×3 | `systems/combatOutcome.js`, `systems/missions.js` |
| `aftermathWreck:siteUnavailable` | `systems/aftermathWrecks.js` | — |
| `aftermathWreck:spawned` | `systems/aftermathWrecks.js` | `systems/alienEcology.js`, `systems/dyingHull.js`, `systems/lawSecurity.js`, `systems/salvage.js` |
| `ai:counterTether` | `ai/sg03ActionPort.js` | `systems/presentationOrchestrator.js` |
| `ai:doctrinePhase` | `ai/core/brain.js`, `ai/core/effects.js` ×3 | `audio/audioSystem.js`, `audio/bombAudio.js`, `render/authoredMotion.js`, `render/shipMicroMotion.js`, `render/vfx.js`, `systems/presentationOrchestrator.js`, `systems/scissorwake.js`, `systems/tetherGameplay.js`, `ui/hud.js`, `ui/threatHalo.js` |
| `ai:egressExit` | `ai/egressExit.js`, `systems/missionStoryOps.js` | — |
| `ai:encounterCommand` | `systems/aiPorts.js` | — |
| `ai:flee` | `ai/core/effects.js`, `systems/trafficRoleOps.js`, `systems/wingMorale.js` | `render/authoredMotion.js`, `render/vfx.js`, `systems/barkDirector.js`, `systems/combatOutcome.js`, `systems/encounterDirector.js`, `systems/presentationOrchestrator.js` |
| `ai:formationBroken` | `systems/wingMorale.js` | `render/vfx.js` |
| `ai:mayday` | `ai/shovePanic.js` | — |
| `ai:reinforcementScheduled` | — | `systems/barkDirector.js` |
| `ai:senseTransition` | `ai/adventureSenses.js` | `audio/audioSystem.js`, `ui/hud.js` |
| `ai:stateChange` | — | `render/authoredMotion.js`, `systems/combatOutcome.js` |
| `ai:telegraph` | `ai/core/effects.js` ×2, `ai/counterplay/live.js`, `ai/kinds/tug.js`, `systems/encounterScripts.js` ×2, `systems/encounterScripts/weirAmbush.js`, `systems/masslineSnares.js`, `systems/mines.js`, `systems/tacticalAI.js` ×3 | `audio/audioSystem.js`, `audio/bombAudio.js`, `careers/origins/careerOrigins.js`, `render/authoredMotion.js`, `render/shipMicroMotion.js`, `render/vfx.js` ×2, `systems/barkDirector.js`, `systems/presentationOrchestrator.js`, `systems/scissorwake.js`, `systems/survivalResults.js`, `systems/telemetry.js`, `testing/bots/runner.js`, `ui/hud.js`, `ui/survivalHud.js`, `ui/threatHalo.js` |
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
| `audio:cue` | `combat/kernel.js`, `features/breakwaterSpur/presentation.js`, `features/industrialDisasters/presentation.js`, `features/salvageTender/presentation.js`, `features/shipbreakingYard/audio.js`, `features/towjaw/presentation.js`, `matter/collectorKnot.js` ×4, `render/feel.js`, `render/scrapClearFlight.js`, `render/shipMicroMotion.js`, `render/trailerStaging.js`, `render/vfx.js` ×7, `render/vfx/tetherCableEventMethods.js`, `systems/alienEcology.js`, `systems/asteroidSites.js`, `systems/barkDirector.js` ×3, `systems/beacons.js` ×3, `systems/bellhop.js`, `systems/blindWelderRuntime.js`, `systems/bombs.js`, `systems/bracket.js`, `systems/cargo.js` ×2, `systems/claims.js` ×6, `systems/cloak.js` ×2, `systems/combat.js`, `systems/countermeasures.js` ×2, `systems/crafting.js` ×3, `systems/discoverySound.js`, `systems/docket.js`, `systems/eighthBellRuntime.js` ×2, `systems/environmentalMachinery.js`, `systems/fields.js` ×3, `systems/flybyFocus.js`, `systems/glueMeetMassRuntime.js`, `systems/gyreSnare.js` ×25, `systems/heroManeuvers.js` ×4, `systems/hullBurst.js` ×5, `systems/hullFracture.js` ×2, `systems/impulseCharges.js` ×6, `systems/jettisonImpulse.js`, `systems/lineHeads.js`, `systems/machineWork.js` ×5, `systems/massSeed.js` ×2, `systems/masslineThrow.js` ×2, `systems/mining.js` ×2, `systems/momentDetector.js`, `systems/morrow.js`, `systems/phaseBlink.js` ×2, `systems/plantSupport.js` ×2, `systems/plants/anselsDish.js`, `systems/plants/badMagnetPlant.js`, `systems/plants/broodShortcutPlant.js`, `systems/plants/busDoesntMove.js`, `systems/plants/crowdCoinPlant.js` ×4, `systems/plants/deadLane.js`, `systems/plants/dingPlant.js`, `systems/plants/doorstop.js` ×2, `systems/plants/dutchAfterYou.js` ×2, `systems/plants/farBerth.js`, `systems/plants/figureheadPlant.js`, `systems/plants/freeForgePlant.js` ×2, `systems/plants/gateGawkerPlant.js`, `systems/plants/glassPays.js` ×3, `systems/plants/goodPatch.js` ×2, `systems/plants/gullDrone.js`, `systems/plants/litter.js`, `systems/plants/loanerGunPlant.js`, `systems/plants/magpieReads.js`, `systems/plants/mascotPlant.js`, `systems/plants/medicMulePlant.js` ×2, `systems/plants/mercies/pl269KindnessLocker.js`, `systems/plants/mercies/pl270StashedMedal.js` ×2, `systems/plants/mercies/pl271MapInTheLid.js` ×2, `systems/plants/mercies/pl272ForwardBeacon.js` ×2, `systems/plants/mercies/pl364KindnessLedger.js`, `systems/plants/mercies/pl365LampGarden.js` ×2, `systems/plants/mercies/pl366RegistryHatch.js` ×2, `systems/plants/mercies/pl367LingeringLift.js`, `systems/plants/mercies/pl368ThankYouSlate.js` ×2, `systems/plants/mercies/pl369LastAllowance.js` ×3, `systems/plants/mercies/pl370HousewarmingPart.js` ×2, `systems/plants/mercies/pl371LaneTithe.js`, `systems/plants/mercies/pl372WreckersCourtesy.js` ×2, `systems/plants/mercies/pl373HearthLamp.js`, `systems/plants/mistaken.js`, `systems/plants/mooringAlarms.js`, `systems/plants/nightBell.js`, `systems/plants/nightlyGhostPlant.js`, `systems/plants/onTheCallPlant.js`, `systems/plants/oneShotShortPlant.js`, `systems/plants/oneYank.js` ×4, `systems/plants/openDoorPlant.js`, `systems/plants/orphanWreck.js`, `systems/plants/otherSide.js` ×2, `systems/plants/paperTrail.js`, `systems/plants/perspective.js`, `systems/plants/pipsCounts.js`, `systems/plants/pl02FenderBender.js`, `systems/plants/pl08Applause.js`, `systems/plants/pl104Inventory.js` ×2, `systems/plants/pl105Standoff.js`, `systems/plants/pl106PartsSled.js`, `systems/plants/pl107EmptySlot.js`, `systems/plants/pl11TheFridge.js`, `systems/plants/pl124ParkedLight.js`, `systems/plants/pl125UnderPaint.js`, `systems/plants/pl126KeepingIt.js`, `systems/plants/pl128TheSurge.js`, `systems/plants/pl129SomebodysCrate.js`, `systems/plants/pl12TheSofa.js`, `systems/plants/pl130TheStamp.js`, `systems/plants/pl146FirstCaller.js` ×2, `systems/plants/pl148TheCount.js` ×2, `systems/plants/pl149SeedlingLean.js`, `systems/plants/pl151NoPapers.js` ×2, `systems/plants/pl152TheTally.js`, `systems/plants/pl153TheMinute.js` ×3, `systems/plants/pl155FairTrade.js`, `systems/plants/pl15BoxSeat.js`, `systems/plants/pl171RattleInB.js` ×2, `systems/plants/pl172ShadeMarket.js`, `systems/plants/pl173HesperLight.js` ×2, `systems/plants/pl175First.js`, `systems/plants/pl178SlingshotHour.js`, `systems/plants/pl180ChalkThief.js`, `systems/plants/pl181HotCargo.js`, `systems/plants/pl182FlagTruce.js`, `systems/plants/pl183TheWeather.js`, `systems/plants/pl190DroneRange.js` ×2, `systems/plants/pl191StormLamps.js` ×2, `systems/plants/pl193OneShort.js`, `systems/plants/pl196MirrorRock.js`, `systems/plants/pl199TheJug.js`, `systems/plants/pl200TwoTaps.js` ×3, `systems/plants/pl201OddQueue.js` ×2, `systems/plants/pl202KeptBerth.js` ×2, `systems/plants/pl203TheTour.js` ×3, `systems/plants/pl204TheHook.js` ×2, `systems/plants/pl205TheLitHull.js` ×3, `systems/plants/pl214PyrrhaBox.js`, `systems/plants/pl215SomebodysStall.js` ×2, `systems/plants/pl216BlueMinute.js`, `systems/plants/pl230VennsWindow.js`, `systems/plants/pl231MarshsLine.js` ×2, `systems/plants/pl232TheValidInstruction.js` ×4, `systems/plants/pl233TheFreshMark.js` ×2, `systems/plants/pl234TheMiddleSeat.js` ×2, `systems/plants/pl235CleanWeld.js`, `systems/plants/pl236IvesMinute.js`, `systems/plants/pl237HonkAtHeat.js`, `systems/plants/pl238SeeHim.js`, `systems/plants/pl239RowansTap.js`, `systems/plants/pl245TheBellsHush.js` ×3, `systems/plants/pl246WallTime.js` ×4, `systems/plants/pl247TheScandal.js` ×2, `systems/plants/pl252RegularsHour.js` ×2, `systems/plants/pl253WallDent.js`, `systems/plants/pl257GutterRun.js`, `systems/plants/pl258TowAlong.js`, `systems/plants/pl259SpareAndShare.js` ×3, `systems/plants/pl260FiftiethVisit.js` ×2, `systems/plants/pl261OpenTank.js` ×2, `systems/plants/pl262GatheredPile.js`, `systems/plants/pl263LessonAlongside.js` ×2, `systems/plants/pl264LaneLight.js`, `systems/plants/pl266SomebodysSpare.js` ×2, `systems/plants/pl267QueuePass.js` ×2, `systems/plants/pl268WakeGift.js`, `systems/plants/pl333NoQuestionsShelf.js` ×2, `systems/plants/pl334WindBreakChain.js` ×3, `systems/plants/pl335DawnLine.js` ×4, `systems/plants/pl336LampKeeper.js` ×2, `systems/plants/pl337HonorUrn.js` ×3, `systems/plants/pl338TowPost.js` ×3, `systems/plants/pl339SignalMirror.js` ×3, `systems/plants/pl340EchoCount.js` ×3, `systems/plants/pl341RestringBuoys.js` ×2, `systems/plants/pl342BleedVent.js` ×3, `systems/plants/pl343LiftBell.js` ×4, `systems/plants/pl344NeedsList.js` ×3, `systems/plants/pl345KettleWindow.js` ×4, `systems/plants/pl346FixedRope.js` ×2, `systems/plants/pl347SmallHullDrum.js` ×4, `systems/plants/pl348SeamKitchen.js` ×4, `systems/plants/pl349MercyTug.js` ×3, `systems/plants/pl350KeyWall.js` ×4, `systems/plants/pl351SamplePad.js` ×2, `systems/plants/pl352ChalkedName.js` ×2, `systems/plants/pl353CleanStamp.js` ×3, `systems/plants/pl354GoodHullRate.js`, `systems/plants/pl355TheUnit.js` ×2, `systems/plants/pl356ParadeBerth.js`, `systems/plants/pl357WarmGrid.js` ×2, `systems/plants/pl358ApprenticesReturn.js` ×2, `systems/plants/pl359EscortsGift.js` ×2, `systems/plants/pl360RainCheck.js` ×2, `systems/plants/pl361SecondStart.js`, `systems/plants/pl362NameOnPlate.js` ×2, `systems/plants/pl363FamilyRate.js`, `systems/plants/pl63CrowdPleaser.js`, `systems/plants/pl66RedBarrels.js`, `systems/plants/pl67TheGong.js`, `systems/plants/pl69KilnsTip.js`, `systems/plants/ratRun.js` ×2, `systems/plants/redAtHome.js`, `systems/plants/redMinute.js` ×2, `systems/plants/reversedRobberyPlant.js`, `systems/plants/rungPlant.js`, `systems/plants/ruthsKnock.js` ×3, `systems/plants/seen.js`, `systems/plants/sennaReads.js`, `systems/plants/snaggedPod.js`, `systems/plants/someonesCourse.js`, `systems/plants/sponsorshipPlant.js`, `systems/plants/surrenderDoorPlant.js` ×2, `systems/plants/sweepingLine.js`, `systems/plants/tapCheerPlant.js` ×2, `systems/plants/theArch.js` ×2, `systems/plants/theBrightOne.js` ×3, `systems/plants/theOldTrail.js`, `systems/plants/theShelf.js` ×2, `systems/plants/theWindowThatDoesnt.js` ×2, `systems/plants/threeCount.js` ×3, `systems/plants/tipJar.js`, `systems/plants/twice.js` ×3, `systems/plants/twoRopes.js` ×4, `systems/plants/veteranSeatPlant.js` ×2, `systems/plants/veteranTapPlant.js` ×2, `systems/plants/waveBackPlant.js`, `systems/plants/windowWarmer.js`, `systems/plants/wrongWay.js`, `systems/powerVerbs.js`, `systems/precursorMachines.js` ×5, `systems/presentationAdapters.js` ×2, `systems/presentationOrchestrator.js`, `systems/ravel.js`, `systems/rubric.js`, `systems/ruckus.js`, `systems/runawayKilnRuntime.js` ×2, `systems/ruud.js` ×2, `systems/salvage.js` ×3, `systems/shieldPylons.js` ×3, `systems/shipjack.js`, `systems/solstice.js`, `systems/special500DeathBell.js`, `systems/special500ForgeKaraoke.js`, `systems/special500Spectacle.js`, `systems/stationServices.js` ×2, `systems/survivalAnnounce.js`, `systems/survivorPod.js`, `systems/swarmArena.js`, `systems/tacticalAI.js`, `systems/tailgater.js`, `systems/telekinesis.js` ×2, `systems/theBolus.js`, `systems/tumbleStates.js` ×2, `systems/twoShipsOneMistakeRuntime.js`, `systems/vesper.js`, `systems/volatileExposure.js` ×2, `systems/weapons.js` ×2, `systems/worldClock.js`, `systems/worldEvents/kit.js`, `ui/calloutVoice.js` ×2, `ui/cargoBag.js` ×2, `ui/commsRadial.js` ×4, `ui/contextWheel.js` ×3, `ui/hud.js` ×2, `ui/input.js` ×31, `ui/kit/sound.js` ×2, `ui/lineClassMoment.js`, `ui/market/tradeLogic.js`, `ui/screens/base.js` ×2, `ui/screens/crucible.js`, `ui/screens/missionLog.js` ×16, `ui/shipLedgerPanel.js` ×3, `ui/station/screens/bar.js` ×11, `ui/station/screens/contracts.js` ×4, `ui/station/screens/factions.js`, `ui/station/screens/industry.js` ×7, `ui/station/screens/market.js` ×8, `ui/station/screens/shipworks.js` ×37, `ui/station/stationApp.js` ×6, `ui/station/stationArrival.js`, `ui/station/stationLife.js`, `ui/survivalHud.js`, `ui/toasts.js`, `ui/uiRoot.js`, `ui/wingmanRadial.js` ×5, `world/motionFossil.js` | `audio/audioSystem.js`, `audio/commissionCues.js` |
| `audio:foundryPress` | — | `audio/audioSystem.js`, `render/renderer.js` |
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
| `band:bearingRequest` | `systems/bandRadio.js` | `systems/uniqueWrecks.js` |
| `band:bearingResolved` | `systems/uniqueWrecks.js` ×2 | `render/authoredMotion.js`, `systems/bandRadio.js` |
| `band:bearingUnavailable` | `systems/uniqueWrecks.js` ×3 | `systems/bandRadio.js`, `ui/bandHud.js` |
| `band:bed` | `systems/bandRadio.js` | `audio/audioSystem.js` |
| `band:cycle` | `ui/input.js` | `systems/bandRadio.js` |
| `band:ghostArrived` | `systems/bandRadio.js` | — |
| `band:ghostOverheard` | `systems/bandRadio.js` | — |
| `band:ghostSpoof` | `ui/bandHud.js` | `systems/bandRadio.js` |
| `band:ghostSpoofRefused` | `systems/bandRadio.js` | — |
| `band:ghostSpoofSelect` | `ui/bandHud.js` | `systems/bandRadio.js` |
| `band:ghostSpoofed` | `systems/bandRadio.js` | `systems/cloak.js` |
| `band:lostWantedSearch` | `systems/heat.js` | — |
| `band:sourceProximity` | — | `systems/bandRadio.js` |
| `band:status` | `systems/bandRadio.js` | `ui/bandHud.js`, `ui/chart/chartScreen.js` |
| `band:swarmBuildAnnounced` | `systems/bandRadio.js` | `ui/uiRoot.js` |
| `band:tune` | `ui/bandHud.js` | `systems/bandRadio.js` |
| `bark:triggered` | `systems/nearMissPlant.js`, `systems/scramblePlant.js` | — |
| `barkDirector:silence` | — | `audio/audioSystem.js` |
| `barkDirector:voice` | `features/salvageOutfits/presentation.js`, `systems/bandRadio.js`, `systems/barkDirector.js`, `systems/npcJobsRuntime.js`, `systems/survivorPod.js` ×2, `systems/traffic.js`, `ui/station/stationArrival.js`, `ui/station/stationLife.js`, `ui/voiceArbiter.js` | `audio/audioSystem.js`, `ui/station/stationArrival.js`, `ui/station/stationLife.js` |
| `beacon:deploy` | — | `systems/beacons.js` |
| `beacon:deployed` | `systems/beacons.js` | `render/shipMicroMotion.js`, `systems/onboarding.js` |
| `beam:denied` | `systems/mining.js` ×6 | `render/authoredMotion.js`, `systems/telemetry.js` |
| `beam:repaired` | `systems/combat.js`, `systems/mining.js` | `features/salvageOutfits/index.js` |
| `beam:transferred` | `systems/mining.js` | — |
| `blade:struck` | — | `audio/feelVerbCues.js`, `render/authoredMotion.js`, `render/timeBeats.js`, `render/vfx.js`, `systems/gamepad.js`, `systems/mobile/bridge.js` |
| `body:sled` | — | `data/spectrum/liveBodies.js` |
| `bombs:armed` | `systems/bombs.js` | `audio/bombAudio.js` |
| `bombs:commanded` | `systems/bombs.js` | — |
| `bombs:cycle` | `systems/bombs.js` ×3 | `audio/bombAudio.js` |
| `bombs:denied` | `systems/bombs.js` ×7 | `systems/telemetry.js` |
| `bombs:destroyed` | `systems/bombs.js` | `audio/bombAudio.js`, `render/vfx.js` |
| `bombs:detonated` | `systems/bombs.js` | `audio/bombAudio.js`, `render/floorMarks.js`, `render/vfx.js`, `systems/fields.js`, `systems/survivalRecords.js` |
| `bombs:dropped` | `systems/bombs.js` | `audio/bombAudio.js`, `features/kineticCatalysts/runtime.js`, `render/ordnanceMotionPresentation.js`, `systems/nemesis.js`, `systems/onboarding.js`, `systems/telemetry.js` |
| `bombs:fieldEnded` | `systems/bombs.js` | `audio/bombAudio.js`, `render/vfx.js` |
| `bombs:preparationQuoted` | `systems/bombs.js` | `ui/station/screens/shipworks.js` ×2 |
| `bombs:preparationSettled` | `systems/bombs.js` | `ui/station/screens/shipworks.js` |
| `bombs:primed` | `systems/bombs.js` | `audio/bombAudio.js`, `ui/stuntCallout.js` |
| `bombs:rackChanged` | `systems/bombs.js` | `audio/bombAudio.js` |
| `bombs:redirected` | `systems/bombs.js` | — |
| `bombs:released` | `systems/bombs.js` | `audio/bombAudio.js` |
| `bombs:stockChanged` | `systems/bombs.js` ×3, `systems/missionStoryOps.js` | — |
| `borrowedSun:charter` | `ui/borrowedSunPrompt.js` | `systems/borrowedSun.js` |
| `borrowedSun:debtSettle` | `ui/borrowedSunPrompt.js` | `systems/borrowedSun.js` |
| `borrowedSun:leaseBuy` | `ui/borrowedSunPrompt.js` | `systems/borrowedSun.js` |
| `borrowedSun:lost` | `systems/borrowedSun.js` | — |
| `borrowedSun:offer` | `systems/borrowedSun.js` | `ui/borrowedSunPrompt.js` |
| `borrowedSun:phase` | `systems/borrowedSun.js` | `ui/borrowedSunPrompt.js` |
| `borrowedSun:route` | `ui/borrowedSunPrompt.js` | `systems/borrowedSun.js` |
| `borrowedVoice:disposition` | `ui/borrowedVoicePrompt.js` | `systems/borrowedVoice.js` |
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
| `bounty:cleared` | `systems/economy.js` | `systems/deedRecord.js`, `systems/heat.js`, `systems/provenanceLedger.js`, `systems/warrantHunterWaves.js` |
| `bounty:cooled` | `systems/heat.js` | `systems/barkDirector.js` |
| `bracket:bank` | `systems/bracket.js` | — |
| `bracket:matchFinished` | `systems/bracket.js` | `sports/kineticLeague/live.js` |
| `bracket:matchStarted` | `systems/bracket.js` | `sports/kineticLeague/live.js` |
| `bracket:save` | `systems/bracket.js` | — |
| `bracket:shotResolved` | `systems/bracket.js` | — |
| `bracket:voice` | `systems/bracket.js` | — |
| `breakwaterSpur:action` | `features/breakwaterSpur/presentation.js` | `features/breakwaterSpur/runtime.js` |
| `breakwaterSpur:close` | `features/breakwaterSpur/runtime.js` | `features/breakwaterSpur/presentation.js` |
| `breakwaterSpur:cue` | `features/breakwaterSpur/freight.js`, `features/breakwaterSpur/runtime.js` | `features/breakwaterSpur/presentation.js` |
| `breakwaterSpur:offer` | `features/breakwaterSpur/runtime.js` ×2 | `features/breakwaterSpur/presentation.js`, `features/proExperiencesBrowser.js`, `ui/screens/missionLog.js` |
| `breakwaterSpur:receipt` | `features/breakwaterSpur/runtime.js` ×13 | `features/breakwaterSpur/presentation.js`, `ui/screens/missionLog.js` |
| `buildIdentity:revealed` | `systems/buildIdentity.js` | `audio/audioSystem.js` |
| `bulletTime:end` | `systems/telekinesis.js` ×2 | `audio/audioSystem.js` |
| `bulletTime:start` | `systems/telekinesis.js` | `audio/audioSystem.js`, `ui/swarmTeaching.js` |
| `calendar:festival` | `systems/worldClock.js` | — |
| `calendar:marketDay` | `systems/worldClock.js` | — |
| `calendar:rushHour` | `systems/worldClock.js` | — |
| `calendar:stormSeason` | `systems/worldClock.js` | — |
| `callout:firstBeat` | `ui/stuntCallout.js` | — |
| `camera:zoom` | `ui/input.js` ×3 | `render/renderer.js` |
| `capitalBoss:actChanged` | — | `audio/audioSystem.js`, `systems/capitalBossRuntime.js`, `systems/swarmBossTricks.js`, `ui/toasts.js` |
| `capitalBoss:actRetried` | `systems/capitalBossEncounters.js` | `audio/ironKrakenAudio.js` |
| `capitalBoss:attack` | — | `presentation/capitalBossPresentation.js`, `ui/threatHalo.js` |
| `capitalBoss:countered` | — | `ui/toasts.js` |
| `capitalBoss:detach` | `systems/missions.js` | `systems/capitalBossEncounters.js`, `systems/capitalBossRuntime.js` |
| `capitalBoss:disarmed` | — | `ui/toasts.js` |
| `capitalBoss:ended` | — | `audio/audioSystem.js`, `ui/alerts.js`, `ui/toasts.js` |
| `capitalBoss:hit` | — | `ui/toasts.js` |
| `capitalBoss:keelbreakerStun` | `systems/capitalBossEncounters.js` | — |
| `capitalBoss:mawDeath` | `systems/capitalBossRuntime.js` | `presentation/capitalBossPresentation.js`, `render/renderer.js` |
| `capitalBoss:mawFood` | `systems/capitalBossEncounters.js` | — |
| `capitalBoss:mawHullBite` | `systems/capitalBossEncounters.js` | — |
| `capitalBoss:mawSlugs` | `systems/capitalBossEncounters.js` | — |
| `capitalBoss:mawSwallowed` | `systems/capitalBossEncounters.js` | `presentation/capitalBossPresentation.js`, `render/feel.js`, `testing/bots/runner.js` |
| `capitalBoss:plateTorn` | `systems/capitalBossEncounters.js` | — |
| `capitalBoss:recovery` | — | `ui/toasts.js` |
| `capitalBoss:start` | `systems/missionObjectiveOps.js` | `render/shipMicroMotion.js`, `systems/capitalBossEncounters.js`, `systems/swarmJuice.js`, `testing/bots/runner.js` |
| `capitalBoss:started` | — | `ui/toasts.js` |
| `capitalBoss:telegraph` | `systems/capitalBossEncounters.js` | `presentation/capitalBossPresentation.js`, `render/authoredMotion.js`, `ui/threatHalo.js`, `ui/toasts.js` |
| `capitalBoss:telegraphEnd` | `systems/capitalBossEncounters.js` ×4 | `audio/ironKrakenAudio.js`, `presentation/capitalBossPresentation.js`, `ui/threatHalo.js` |
| `captain:remembered` | `systems/captainMemory.js` | `systems/coldburnRey.js`, `systems/stationContacts.js` |
| `cargo:breakwaterFreightAccepted` | `systems/cargo.js` | — |
| `cargo:caughtByNet` | `systems/lootShards.js` | `systems/world.js` |
| `cargo:changed` | `features/salvageTender/physical.js`, `systems/cargo.js`, `systems/mining.js` | `audio/audioSystem.js`, `systems/cargo.js`, `systems/livingPoiBehaviors.js`, `systems/moistureLoss.js`, `systems/onboarding.js`, `systems/ships.js`, `ui/cargoBag.js`, `ui/cargoConscience.js`, `ui/hud.js`, `ui/hudMeta.js` |
| `cargo:cinderglassReceived` | `features/cinderglassJob/ownerSeams.js` | — |
| `cargo:delivered` | `systems/asteroidSites.js`, `systems/missions.js` ×4 | `systems/economy.js`, `systems/kesslerScale.js`, `world/adventureXp.js` |
| `cargo:fragileLost` | `systems/fragileCargo.js` | `careers/ladders/haulerLadderFsm.js`, `systems/survivalResults.js` |
| `cargo:freightLocationChanged` | `systems/cargo.js` ×2 | `systems/missions.js` |
| `cargo:full` | `systems/cargo.js` ×2, `systems/mining.js` ×2 | `audio/audioSystem.js`, `careers/origins/careerOrigins.js`, `systems/onboarding.js`, `systems/presentationOrchestrator.js`, `ui/alerts.js`, `ui/floatingText.js` |
| `cargo:hotDockSpill` | `systems/cargo.js` | — |
| `cargo:jettisonSealed` | `systems/cargo.js` | `ui/cargoBag.js` |
| `cargo:jettisonStack` | `ui/cargoBag.js` ×2 | `systems/cargo.js` |
| `cargo:jettisoned` | `systems/cargo.js` | `audio/audioSystem.js`, `render/authoredMotion.js`, `render/shipMicroMotion.js`, `systems/barkDirector.js`, `systems/cloak.js`, `systems/jettisonImpulse.js`, `systems/lawSecurity.js`, `systems/onboarding.js` ×2, `systems/palletJack.js`, `systems/pirateParley.js`, `ui/cargoBag.js` |
| `cargo:massSettled` | `systems/cargo.js` | `systems/presentationOrchestrator.js`, `systems/ships.js`, `ui/cargoBag.js` |
| `cargo:mergeStacks` | `ui/cargoBag.js` | `systems/cargo.js` |
| `cargo:moveStack` | `ui/cargoBag.js` | `systems/cargo.js` |
| `cargo:parkedHoldSwapped` | `systems/cargo.js` | `systems/shipControlTransfer.js` |
| `cargo:parkedTransfer` | `systems/cargo.js` | — |
| `cargo:persistentAdded` | `systems/e1EncounterRuntime.js` | `systems/cargo.js` |
| `cargo:podIntake` | `systems/economy.js` | `systems/economy.js` |
| `cargo:radiationCooked` | `systems/fragileCargo.js` | — |
| `cargo:sealedFreightJettisoned` | `systems/cargo.js` | `systems/missions.js` |
| `cargo:sortBag` | `ui/cargoBag.js` | `systems/cargo.js` |
| `cargo:splitStack` | `ui/cargoBag.js` | `systems/cargo.js` |
| `cargo:tallyThreeDelivered` | `systems/economy.js` | `systems/tallyThree.js`, `systems/towlineTable.js` |
| `cargo:vesselFreightReleased` | `systems/cargo.js` | — |
| `cargo:volatileCorrosive` | `systems/lootShards.js` | — |
| `cargo:volatileCryo` | `systems/lootShards.js` | — |
| `cargo:volatileExposed` | `systems/volatileExposure.js` | — |
| `cargo:volatileRupture` | `systems/volatileExposure.js` | — |
| `cargo:volatileSlam` | `systems/lootShards.js` ×2 | `systems/volatileExposure.js` |
| `cargo:volatileVent` | `systems/volatileExposure.js` | — |
| `cast:barLines` | `systems/castNotices.js` | `runtime/laneSimulationService.js` |
| `ceresNinthMouth:action` | `ui/ceresNinthMouthPrompt.js` | `systems/ceresNinthMouth.js` |
| `ceresNinthMouth:rescueCommitted` | `systems/ceresNinthMouth.js` | — |
| `ceresWinching:action` | `ui/ceresWinchingPrompt.js` | `systems/ceresAnchorWinching.js` |
| `ceresWorkfleet:interrupted` | `systems/ceresWorkfleet.js` | — |
| `chain:detonated` | `systems/impulseCharges.js` | `render/floorMarks.js`, `systems/fields.js` |
| `chain:primeEnded` | `systems/impulseCharges.js` | — |
| `chain:primed` | `systems/impulseCharges.js` | — |
| `chain:slam` | `systems/impulseCharges.js` ×2 | `systems/fields.js` |
| `chain:tetherShare` | `systems/tetherGameplay.js` ×2 | — |
| `charge:aftDropped` | `systems/impulseCharges.js` | `systems/onboarding.js` |
| `charge:armed` | `systems/impulseCharges.js` | — |
| `charge:combo` | `systems/impulseCharges.js` ×2 | `systems/tetherGameplay.js` |
| `charge:detonated` | `systems/impulseCharges.js` ×5, `systems/swarmCardTricks.js` | `audio/audioSystem.js`, `render/floorMarks.js`, `render/vfx.js`, `systems/fields.js` ×2, `systems/flightV3.js`, `systems/gamepad.js`, `systems/mobile/bridge.js`, `systems/survivalRecords.js`, `systems/swarmCourseTwists.js` |
| `charge:stuck` | `systems/impulseCharges.js` | `render/ordnanceMotionPresentation.js`, `render/shipMicroMotion.js` |
| `charge:thrown` | `systems/impulseCharges.js` ×2 | `features/kineticCatalysts/runtime.js`, `render/ordnanceMotionPresentation.js` |
| `choir:bellHeadRing` | `systems/faction_choir.js` | — |
| `choir:bellPulse` | `systems/faction_choir.js` | — |
| `choir:crystalShattered` | `systems/faction_choir.js` | — |
| `chronicler:radio` | — | `chronicler/voiceBridge.js` |
| `chronicler:recall` | — | `chronicler/voiceBridge.js` |
| `cinderglassJob:action` | `features/cinderglassJob/integration.js` | `features/cinderglassJob/runtime.js` |
| `cinderglassJob:close` | `features/cinderglassJob/runtime.js` | `features/cinderglassJob/presentation.js` |
| `cinderglassJob:fact` | `features/cinderglassJob/runtime.js` ×2 | `features/cinderglassJob/presentation.js` |
| `cinderglassJob:offer` | `features/cinderglassJob/runtime.js` | `features/cinderglassJob/presentation.js` |
| `cinderglassJob:presentationReady` | — | `features/cinderglassJob/runtime.js` |
| `cinderglassJob:refused` | `features/cinderglassJob/runtime.js` | `features/cinderglassJob/presentation.js`, `ui/screens/missionLog.js` |
| `cinderglassJob:serviceEnd` | — | `features/cinderglassJob/presentation.js` |
| `cinderglassJob:servicePrompt` | `features/cinderglassJob/runtime.js` ×2 | `features/cinderglassJob/presentation.js` |
| `cinderglassJob:view` | `features/cinderglassJob/runtime.js` | `features/cinderglassJob/integration.js`, `ui/screens/missionLog.js` |
| `claim:claimed` | `systems/claims.js` | `systems/castNotices.js`, `systems/onboarding.js`, `systems/story.js`, `systems/traffic.js` |
| `claim:convoyAbandoned` | `systems/claims.js` | `systems/traffic.js` |
| `claim:convoyDocked` | `systems/trafficConvoyOps.js` | `systems/claims.js` |
| `claim:convoyManifested` | `systems/trafficConvoyOps.js` | `systems/claims.js` |
| `claim:defenseDelegate` | — | `systems/claims.js` |
| `claim:defenseDelegateRefused` | `systems/claims.js` | — |
| `claim:defenseEncounterRequested` | `systems/claims.js` | — |
| `claim:defenseGo` | — | `systems/claims.js` |
| `claim:defenseIgnore` | — | `systems/claims.js` |
| `claim:defenseResolved` | `systems/claims.js` | `systems/provenanceLedger.js`, `ui/encounterChoicePrompt.js` |
| `claim:defenseStarted` | `systems/claims.js` | `ui/encounterChoicePrompt.js` |
| `claim:defenseWarning` | `systems/claims.js` ×2 | `systems/encounterDirector.js`, `ui/encounterChoicePrompt.js` |
| `claim:depotPatrolCompleted` | `systems/claims.js` | `systems/factions.js` |
| `claim:depotPatrolRotation` | `systems/claims.js` | — |
| `claim:depotPatrolSpent` | `systems/claims.js` | — |
| `claim:depotSupport` | `systems/claims.js` ×2 | — |
| `claim:freightDelivered` | `systems/trafficConvoyOps.js` | `ui/marketNews.js` |
| `claim:infrastructureActive` | `systems/claims.js` ×2 | `systems/traffic.js` |
| `claim:infrastructureConstructed` | `systems/claims.js` ×2 | — |
| `claim:infrastructureStatus` | `systems/claims.js` | `systems/traffic.js` |
| `claim:moduleBuilt` | `systems/claims.js` | — |
| `claim:raidRepelled` | `systems/claims.js` | `systems/provenanceLedger.js` |
| `claim:raidWarning` | `systems/claims.js` | `audio/audioSystem.js` |
| `claim:raided` | — | `systems/provenanceLedger.js` |
| `claim:receipt` | `systems/claims.js` | — |
| `claim:sensorPostRumor` | `systems/claims.js` | `systems/world.js` |
| `claim:specialized` | `systems/claims.js` | — |
| `claim:trophyHeadGranted` | `systems/claims.js` | — |
| `claims:migrated` | `systems/claims.js` | — |
| `cloak:ambush` | `systems/cloak.js` | — |
| `cloak:burned` | `systems/cloak.js` | `audio/audioSystem.js` |
| `cloak:dropped` | `systems/cloak.js` | `audio/audioSystem.js`, `render/authoredMotion.js`, `render/phaseBlinkPresentation.js`, `render/shipMicroMotion.js` |
| `cloak:engaged` | `systems/cloak.js` | `render/authoredMotion.js`, `render/shipMicroMotion.js`, `systems/fields.js`, `systems/gamepad.js`, `systems/onboarding.js` |
| `cloak:faded` | `systems/aiPorts.js` | `audio/audioSystem.js` |
| `cloak:vanished` | `systems/cloak.js` | — |
| `coldburnRey:playerDelivered` | `systems/missions.js` | `systems/coldburnRey.js` |
| `coldburnRey:raceSettled` | `systems/coldburnRey.js` | `ui/marketNews.js` |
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
| `combat:baseDestroyed` | `systems/combat.js` | `systems/deedRecord.js`, `systems/economy.js`, `systems/gamepad.js`, `systems/mobile/bridge.js` |
| `combat:beamStop` | `systems/swarmFortifyEffects.js`, `systems/weapons.js` ×2 | `audio/audioSystem.js`, `render/asteroidMotionPresentation.js`, `render/vfx.js` |
| `combat:bounceContinued` | `combat/attackHit.js` | `render/vfx.js`, `systems/presentationOrchestrator.js` |
| `combat:caromKill` | — | `systems/heroBeat.js` |
| `combat:chainKill` | — | `systems/killReplay.js` |
| `combat:collisionConsequence` | `systems/collisionConsequences.js` | `render/floorMarks.js`, `render/vfx.js`, `runtime/laneSimulationService.js`, `systems/economy.js`, `systems/fields.js`, `systems/gamepad.js`, `systems/lawSecurity.js`, `systems/ships.js`, `systems/survivalAnnounce.js`, `systems/survivalRecords.js`, `systems/swarmJuice.js`, `systems/swarmLegendaries.js`, `ui/swarmTeaching.js` |
| `combat:collisionDebris` | `systems/collisionConsequences.js` | `render/vfx.js` |
| `combat:crushed` | `systems/collisionConsequences.js` | `audio/audioSystem.js`, `render/floorMarks.js`, `render/vfx.js`, `systems/swarmCourseTwists.js`, `systems/swarmJuice.js` |
| `combat:damage` | `combat/damage.js` | `audio/audioSystem.js`, `careers/origins/careerOrigins.js`, `data/encounters/367-the-salvage-tail.js`, `data/encounters/8305-countersign.js`, `features/convoyRaid/runtime.js`, `features/salvageOutfits/index.js`, `features/salvageTender/runtime.js`, `render/asteroidMotionPresentation.js`, `render/authoredMotion.js`, `render/camera.js`, `render/feel.js`, `render/phaseBlinkPresentation.js`, `render/shipMicroMotion.js`, `render/vfx.js` ×2, `runtime/entityVitals.js`, `systems/achievements.js`, `systems/aiEncounter.js`, `systems/asteroidSites.js`, `systems/barkDirector.js`, `systems/bountyHunt.js`, `systems/bracket.js`, `systems/capitalBossEncounters.js` ×2, `systems/cloak.js`, `systems/collisionConsequences.js`, `systems/combatOutcome.js`, `systems/cruise.js`, `systems/difficultyDirector.js`, `systems/emergentPrimitives.js`, `systems/encounterDirector.js`, `systems/environmentalMachinery.js`, `systems/factionPresence.js`, `systems/gamepad.js`, `systems/heat.js`, `systems/ilexArk.js`, `systems/killReplay.js`, `systems/kilnback.js`, `systems/lawSecurity.js`, `systems/missions.js` ×2, `systems/mothlight.js`, `systems/nemesis.js`, `systems/npcJobsRuntime.js` ×2, `systems/onboarding.js` ×3, `systems/palletJack.js`, `systems/presentationOrchestrator.js`, `systems/redKite.js`, `systems/routeFollower.js`, `systems/ruckus.js`, `systems/ruud.js`, `systems/salvageActions.js`, `systems/scenarioRuntime.js`, `systems/sectorCast.js` ×2, `systems/ships.js`, `systems/special500HullLog.js`, `systems/stationBroadcast.js`, `systems/stationParts.js`, `systems/survivalResults.js`, `systems/survivalRun.js`, `systems/survivalWave.js`, `systems/swarmArena.js`, `systems/swarmBossTricks.js`, `systems/swarmCardTricks.js`, `systems/swarmCourseTwists.js`, `systems/swarmDares.js`, `systems/swarmElites.js` ×3, `systems/swarmJuice.js`, `systems/tensionDirector.js`, `systems/titles.js`, `systems/towlineTable.js`, `systems/traffic.js`, `systems/vesper.js`, `systems/volatileExposure.js`, `systems/weapons.js`, `systems/world.js` ×2, `systems/wreckCourt.js`, `testing/bots/runner.js`, `ui/alerts.js`, `ui/floatingText.js`, `ui/hud.js` ×2, `ui/hudCombatLock.js` |
| `combat:emp` | `combat/damage.js` | — |
| `combat:fire` | `data/encounters/8305-countersign.js`, `systems/combat.js`, `systems/impulseCharges.js`, `systems/swarmFortifyEffects.js` ×2, `systems/weapons.js` ×4 | `ai/playerAwareness.js`, `audio/audioSystem.js`, `data/stationBubbles.js`, `missions/adventureSpeedSetPieces.js`, `render/farPlaneLife.js`, `render/shipMicroMotion.js`, `render/vfx.js`, `runtime/laneSimulationService.js`, `systems/asteroidSites.js`, `systems/bouncer.js`, `systems/cloak.js`, `systems/collisionConsequences.js`, `systems/cruise.js`, `systems/gamepad.js`, `systems/lawSecurity.js`, `systems/missions.js`, `systems/mothlight.js`, `systems/nemesis.js`, `systems/presentationOrchestrator.js`, `systems/redKite.js`, `systems/story.js`, `systems/survivalResults.js`, `systems/swarmDares.js`, `systems/telemetry.js`, `systems/traffic.js`, `systems/world.js`, `ui/hudCombatLock.js` |
| `combat:hit` | `systems/salvageActions.js` ×2 | `render/farPlaneLife.js`, `systems/routeFollower.js`, `systems/story.js` |
| `combat:hitAsset` | `systems/wingmen.js` | `systems/automation.js` |
| `combat:hitstunImpulse` | — | `systems/rubberneckers.js`, `systems/scramblePlant.js` |
| `combat:hullImpact` | `systems/plants/pl68Leftovers.js` | — |
| `combat:hullRepair` | `combat/kernel.js` | — |
| `combat:kill` | `systems/world.js` | `core/simSnapshot.js`, `systems/aceMemory.js` ×3, `systems/factionPresence.js`, `systems/nemesis.js` |
| `combat:lockChanged` | — | `systems/onboarding.js`, `systems/world.js`, `ui/alerts.js` |
| `combat:lockSourceChanged` | — | `ui/alerts.js` |
| `combat:nonlethalResolution` | — | `systems/provenanceLedger.js` |
| `combat:outcome` | `systems/combatOutcome.js` | `systems/barkDirector.js`, `ui/aftermathChoicePrompt.js` |
| `combat:outcomeConsequence` | `systems/combatOutcome.js` | — |
| `combat:ploughKill` | `combat/ploughFlight.js` | `systems/heroBeat.js` |
| `combat:repairSubsystem` | `systems/npcJobsRuntime.js` ×2 | `combat/kernel.js` |
| `combat:requestAction` | — | `combat/kernel.js` |
| `combat:routeDamage` | `systems/bombs.js`, `systems/capitalBossEncounters.js`, `systems/drill.js`, `systems/foldAberrant.js`, `systems/hullBurst.js`, `systems/impulseCharges.js`, `systems/mines.js`, `systems/missionObjectiveOps.js`, `systems/theBolus.js`, `systems/tumbleStates.js` | `combat/kernel.js`, `systems/routeFollower.js` |
| `combat:shattered` | `systems/hullFracture.js` | `render/feel.js`, `render/floorMarks.js`, `render/renderer.js`, `render/vfx.js` |
| `combat:shipjackPulse` | `combat/kernel.js` | — |
| `combat:shipjackShutdown` | `combat/kernel.js` | — |
| `combat:shockwavePass` | — | `render/asteroidMotionPresentation.js`, `render/floorMarks.js`, `render/vfx.js` |
| `combat:shove` | — | `audio/audioSystem.js` |
| `combat:statusApplied` | `combat/statuses.js` | `audio/bombAudio.js`, `render/feel.js`, `render/floorMarks.js`, `render/vfx.js`, `systems/survivalResults.js`, `ui/stuntCallout.js` |
| `combat:statusExpired` | `combat/statuses.js`, `systems/bombs.js` | `audio/bombAudio.js`, `render/feel.js`, `render/floorMarks.js`, `systems/tumbleStates.js`, `ui/stuntCallout.js` |
| `combat:subsystemDisabled` | — | `systems/barkDirector.js`, `systems/combatOutcome.js`, `systems/encounterDirector.js`, `systems/factionPresence.js`, `systems/npcJobsRuntime.js`, `systems/presentationOrchestrator.js`, `systems/surrenderRecovery.js`, `systems/tumbleStates.js`, `systems/uniqueWrecks.js`, `systems/wingMorale.js`, `ui/alerts.js` |
| `combat:subsystemEnabled` | `combat/latchRepair.js` | `render/shipMicroMotion.js`, `systems/factionPresence.js`, `systems/npcJobsRuntime.js`, `systems/presentationOrchestrator.js`, `systems/surrenderRecovery.js`, `systems/uniqueWrecks.js`, `ui/alerts.js` |
| `combat:surrendered` | — | `systems/combatOutcome.js`, `systems/shipjack.js`, `systems/surrenderRecovery.js` |
| `combat:throwKillHeavy` | — | `systems/heroBeat.js` |
| `combat:thrownWreck` | `systems/deedRecord.js` | `systems/barkDirector.js` |
| `combat:tumbleRake` | `systems/tumbleStates.js` | `systems/barkDirector.js`, `systems/deedRecord.js` |
| `combat:tumbled` | `systems/tumbleStates.js` | `render/shipMicroMotion.js`, `render/vfx.js`, `systems/fields.js`, `systems/missions.js`, `systems/tacticalAI.js`, `systems/tetherGameplay.js` |
| `combat:wallBank` | — | `audio/audioSystem.js`, `render/floorMarks.js`, `render/vfx.js` |
| `combat:warded` | `combat/damage.js` | `audio/audioSystem.js` |
| `combat:weakPointHit` | `combat/damage.js`, `systems/combat.js` | `render/vfx.js`, `ui/floatingText.js` |
| `comms:log` | `data/boundaryField.js`, `data/curlField.js`, `data/encounters/344-opening-hauler-raid.js` ×3, `data/encounters/350-the-long-tail.js` ×3, `data/encounters/351-the-chord.js` ×2, `data/encounters/352-the-slot.js` ×2, `data/encounters/353-the-wake.js` ×3, `data/encounters/354-the-sweep.js` ×3, `data/encounters/355-the-winnow-throw.js` ×4, `data/encounters/356-the-surge-line.js` ×4, `data/encounters/357-the-handoff.js` ×6, `data/encounters/358-the-press-camp.js` ×6, `data/encounters/362-the-salvage-watch.js`, `data/encounters/367-the-salvage-tail.js`, `data/encounters/700-the-weighing.js` ×2, `data/encounters/701-spine-break.js` ×4, `data/encounters/702-the-swap.js` ×3, `data/encounters/703-too-perfect-pack.js` ×2, `data/encounters/704-claim-jump.js` ×2, `data/encounters/705-the-nest.js` ×5, `data/laneField.js` ×2, `data/velocityPlane.js`, `features/derelictExpedition/runtime.js`, `features/industrialDisasters/presentation.js`, `features/salvageOutfits/index.js`, `systems/aftermathWrecks.js`, `systems/alienEcology.js` ×31, `systems/alphabet.js`, `systems/asteroidSites.js`, `systems/automation.js`, `systems/borrowedSun.js`, `systems/contractClauses.js`, `systems/docket.js` ×2, `systems/economy.js`, `systems/encounterDirector.js`, `systems/encounterScripts.js` ×3, `systems/factionLedger.js`, `systems/faction_archive.js` ×5, `systems/faction_choir.js` ×24, `systems/faction_concord.js`, `systems/faction_frontier.js` ×9, `systems/faction_fulfillment.js` ×8, `systems/faction_helix.js` ×3, `systems/faction_meridian.js` ×2, `systems/faction_pitborn.js`, `systems/faction_understory.js` ×6, `systems/faction_vael.js` ×6, `systems/faction_verge.js` ×2, `systems/factions.js`, `systems/foldAberrant.js`, `systems/impoundGrudge.js`, `systems/lamplighter.js`, `systems/lineHeads.js`, `systems/lineProgression.js`, `systems/machineWork.js`, `systems/massSignature.js` ×3, `systems/missionObjectiveOps.js`, `systems/morrow.js`, `systems/nestVisit.js` ×2, `systems/patrolBait.js`, `systems/plants/pl216BlueMinute.js`, `systems/precursorMachines.js` ×32, `systems/quill.js`, `systems/rubric.js`, `systems/salvage.js` ×5, `systems/shipjack.js`, `systems/special500CollectiveHours.js`, `systems/special500Confessional.js` ×2, `systems/special500DeathBell.js`, `systems/special500Director.js`, `systems/special500DockLedger.js` ×5, `systems/special500ForgeKaraoke.js`, `systems/special500HullLog.js` ×2, `systems/special500Invoice.js` ×3, `systems/special500PortraitBuoys.js`, `systems/special500Question.js`, `systems/special500Sommelier.js` ×3, `systems/stationContacts.js`, `systems/towlineTable.js`, `systems/uniqueWrecks.js`, `systems/vesper.js`, `systems/wingmen.js` ×3, `systems/worldClock.js`, `systems/worldPressure.js` ×2, `world/motionFossil.js`, `world/playerHullEcho.js` ×3, `world/vestaWinnowRecovery.js` ×3 | `ui/comms.js`, `ui/floatingText.js` |
| `comms:message` | `systems/ceresAnchorWinching.js`, `systems/ceresNinthMouth.js`, `systems/ceresWorkfleetStagecraft.js`, `systems/economy.js`, `systems/precursorMachines.js`, `systems/trafficRoleOps.js` ×3 | `ui/comms.js` |
| `comms:popup` | `missions/cinderReceivingScene.js`, `missions/compostArrivalScene.js`, `missions/furnaceArrivalScene.js`, `missions/furnaceCapstan.js` ×2, `missions/furnaceCasingReturn.js`, `missions/furnaceReceivingLane.js`, `missions/furnaceWorksiteRuntime.js`, `missions/lanternWardConversation.js` ×2, `missions/starterWaspRoute.js`, `missions/starterWorkday.js`, `missions/weighingWorksite.js`, `missions/worksContractRuntime.js`, `systems/alienEcology.js` ×2, `systems/bellhop.js`, `systems/bouncer.js` ×7, `systems/careerContracts.js` ×3, `systems/castNotices.js`, `systems/coldburnRey.js`, `systems/crew.js` ×19, `systems/factionPresence.js` ×4, `systems/furnaceIntake.js` ×2, `systems/gateThreeWeir.js` ×2, `systems/gravedigger.js`, `systems/haul.js`, `systems/heat.js` ×2, `systems/holdfast.js`, `systems/impoundGrudge.js`, `systems/kesslerScale.js` ×3, `systems/lamplighter.js`, `systems/mail.js`, `systems/memorialThief.js`, `systems/missionObjectiveOps.js` ×5, `systems/missionSpawningOps.js` ×8, `systems/missionStoryOps.js` ×32, `systems/missions.js` ×5, `systems/moistureLoss.js`, `systems/mop.js`, `systems/onboarding.js` ×3, `systems/plantSupport.js` ×3, `systems/plants/afterHoursCoach.js`, `systems/plants/borrowedBoost.js`, `systems/plants/busDoesntMove.js` ×2, `systems/plants/carriedWord.js`, `systems/plants/doorstop.js` ×4, `systems/plants/ducklings.js`, `systems/plants/dutchAfterYou.js`, `systems/plants/farBerth.js`, `systems/plants/glassPays.js`, `systems/plants/goodPatch.js`, `systems/plants/kindChecker.js`, `systems/plants/litter.js`, `systems/plants/magpieReads.js`, `systems/plants/mercies/pl269KindnessLocker.js`, `systems/plants/mercies/pl270StashedMedal.js` ×2, `systems/plants/mercies/pl271MapInTheLid.js` ×3, `systems/plants/mercies/pl272ForwardBeacon.js` ×3, `systems/plants/mercies/pl364KindnessLedger.js` ×2, `systems/plants/mercies/pl365LampGarden.js` ×3, `systems/plants/mercies/pl366RegistryHatch.js` ×3, `systems/plants/mercies/pl367LingeringLift.js` ×3, `systems/plants/mercies/pl368ThankYouSlate.js` ×3, `systems/plants/mercies/pl369LastAllowance.js` ×5, `systems/plants/mercies/pl370HousewarmingPart.js` ×2, `systems/plants/mercies/pl371LaneTithe.js` ×2, `systems/plants/mercies/pl372WreckersCourtesy.js` ×2, `systems/plants/mercies/pl373HearthLamp.js` ×2, `systems/plants/mistaken.js`, `systems/plants/orphanWreck.js` ×2, `systems/plants/otherSide.js` ×2, `systems/plants/paperTrail.js` ×2, `systems/plants/pipsCounts.js`, `systems/plants/pl02FenderBender.js` ×2, `systems/plants/pl07Witness.js`, `systems/plants/pl104Inventory.js`, `systems/plants/pl105Standoff.js`, `systems/plants/pl106PartsSled.js`, `systems/plants/pl107EmptySlot.js`, `systems/plants/pl124ParkedLight.js` ×2, `systems/plants/pl125UnderPaint.js` ×2, `systems/plants/pl126KeepingIt.js` ×2, `systems/plants/pl128TheSurge.js`, `systems/plants/pl129SomebodysCrate.js`, `systems/plants/pl130TheStamp.js`, `systems/plants/pl146FirstCaller.js`, `systems/plants/pl147FirstPart.js`, `systems/plants/pl148TheCount.js` ×2, `systems/plants/pl149SeedlingLean.js`, `systems/plants/pl150ItsSpot.js`, `systems/plants/pl151NoPapers.js` ×2, `systems/plants/pl152TheTally.js` ×2, `systems/plants/pl153TheMinute.js`, `systems/plants/pl15BoxSeat.js`, `systems/plants/pl172ShadeMarket.js`, `systems/plants/pl175First.js` ×2, `systems/plants/pl178SlingshotHour.js`, `systems/plants/pl179KesslersNumber.js`, `systems/plants/pl180ChalkThief.js`, `systems/plants/pl181HotCargo.js`, `systems/plants/pl182FlagTruce.js`, `systems/plants/pl183TheWeather.js`, `systems/plants/pl190DroneRange.js`, `systems/plants/pl192AgainMaybe.js`, `systems/plants/pl193OneShort.js`, `systems/plants/pl195FixedX.js`, `systems/plants/pl196MirrorRock.js` ×2, `systems/plants/pl199TheJug.js`, `systems/plants/pl200TwoTaps.js`, `systems/plants/pl201OddQueue.js`, `systems/plants/pl203TheTour.js`, `systems/plants/pl204TheHook.js`, `systems/plants/pl214PyrrhaBox.js` ×2, `systems/plants/pl215SomebodysStall.js` ×2, `systems/plants/pl216BlueMinute.js`, `systems/plants/pl231MarshsLine.js`, `systems/plants/pl232TheValidInstruction.js` ×2, `systems/plants/pl233TheFreshMark.js`, `systems/plants/pl247TheScandal.js` ×2, `systems/plants/pl252RegularsHour.js` ×2, `systems/plants/pl253WallDent.js` ×2, `systems/plants/pl257GutterRun.js`, `systems/plants/pl259SpareAndShare.js` ×2, `systems/plants/pl260FiftiethVisit.js`, `systems/plants/pl261OpenTank.js`, `systems/plants/pl262GatheredPile.js`, `systems/plants/pl267QueuePass.js`, `systems/plants/pl354GoodHullRate.js`, `systems/plants/pl355TheUnit.js` ×2, `systems/plants/pl356ParadeBerth.js`, `systems/plants/pl357WarmGrid.js` ×2, `systems/plants/pl358ApprenticesReturn.js` ×4, `systems/plants/pl359EscortsGift.js` ×3, `systems/plants/pl360RainCheck.js` ×4, `systems/plants/pl361SecondStart.js` ×2, `systems/plants/pl362NameOnPlate.js` ×2, `systems/plants/pl363FamilyRate.js` ×2, `systems/plants/pl62TheJanitor.js`, `systems/plants/pl69KilnsTip.js` ×2, `systems/plants/ratRun.js`, `systems/plants/redAtHome.js`, `systems/plants/redMinute.js`, `systems/plants/rescueDividend.js`, `systems/plants/sennaReads.js`, `systems/plants/someonesCourse.js`, `systems/plants/spareBed.js`, `systems/plants/sweepingLine.js`, `systems/plants/theArch.js`, `systems/plants/theBrightOne.js`, `systems/plants/theOldTrail.js`, `systems/plants/theOtherName.js` ×2, `systems/plants/theWindowThatDoesnt.js`, `systems/plants/threeCount.js`, `systems/plants/twoNames.js`, `systems/plants/twoRopes.js`, `systems/plants/umbrellaCrane.js`, `systems/plants/witness.js`, `systems/plants/yourBerth.js` ×2, `systems/plants/yourWake.js`, `systems/quill.js`, `systems/receipt.js` ×3, `systems/rookBooth.js` ×2, `systems/scenarioRuntime.js`, `systems/shepherd12.js`, `systems/slateColumn.js` ×3, `systems/special500Director.js`, `systems/special500Invoice.js`, `systems/special500Question.js`, `systems/special500ReadEverything.js`, `systems/story.js` ×3, `systems/tallyho.js` ×3, `systems/tare.js`, `systems/traffic.js`, `systems/wexTicket.js`, `systems/worldClock.js`, `systems/worldEvents/kit.js`, `ui/station/screens/bar.js` | `audio/audioSystem.js`, `ui/comms.js`, `ui/screens/codex.js`, `ui/station/stationArrival.js` |
| `concord:clampAttached` | `systems/faction_concord.js` | — |
| `concord:clampReleased` | `systems/faction_concord.js` | — |
| `concord:formationLocked` | `systems/faction_concord.js` | — |
| `concord:formationReformed` | `systems/faction_concord.js` | — |
| `conflict:flip` | `systems/factions.js` | `systems/factionPresence.js`, `systems/gateControlDirector.js`, `systems/sectorSim.js`, `systems/story.js` |
| `conflict:frontAction` | `systems/factions.js` | `systems/aceMemory.js` |
| `conflict:warDeclared` | `systems/factions.js` | — |
| `contactHail:availability` | `systems/scanner.js` ×2 | — |
| `contactHail:cancel` | `ui/contactHailPrompt.js` | `systems/scanner.js` |
| `contactHail:choice` | `ui/commsRadial.js`, `ui/contactHailPrompt.js` | `systems/scanner.js`, `systems/special500Question.js` |
| `contactHail:clear` | `systems/scanner.js` ×6 | `ui/commsRadial.js` |
| `contactHail:handoff` | `systems/scanner.js` | `ui/commsRadial.js` |
| `contactHail:offer` | `systems/scanner.js` ×3 | `systems/uniqueWrecks.js`, `systems/v2FlavorRuntime.js`, `ui/commsRadial.js` |
| `contactHail:request` | `ui/commsRadial.js`, `ui/contactHailPrompt.js` | `systems/scanner.js`, `systems/special500Question.js` |
| `contactHail:response` | `systems/scanner.js` ×3 | `systems/traffic.js`, `ui/commsRadial.js` |
| `contraband:bribe` | `systems/encounterScripts.js` | `systems/economy.js` |
| `contraband:scanned` | `systems/economy.js` | `systems/encounterDirector.js`, `systems/faction_verge.js`, `systems/factions.js`, `systems/heat.js`, `systems/lawSecurity.js` ×2, `systems/livingPoiBehaviors.js`, `ui/customsPrompt.js` |
| `contract:clauseBroken` | `systems/contractClauses.js` | `systems/missions.js` |
| `contract:clauseHonored` | `systems/contractClauses.js`, `systems/missions.js` | `systems/contractClauses.js` |
| `contract:clauseSettledKill` | `systems/contractClauses.js` | `systems/missions.js` |
| `convoyRaid:command` | `features/convoyRaid/interactions.js` | `features/convoyRaid/runtime.js` |
| `countermeasure:denied` | `systems/countermeasures.js` | `systems/telemetry.js` |
| `countermeasure:deployed` | `systems/countermeasures.js` | `render/shipMicroMotion.js`, `runtime/entityVitals.js` |
| `counterplay:encountered` | `ai/counterplay/adventure.js` | `ui/toasts.js` |
| `counterweightCircuit:action` | `features/counterweightCircuit/prompts.js` | `features/counterweightCircuit/runtime.js` |
| `counterweightCircuit:attemptStarted` | `features/counterweightCircuit/runtime.js` | — |
| `counterweightCircuit:close` | `features/counterweightCircuit/runtime.js` | `ui/screens/missionLog.js` |
| `counterweightCircuit:discovered` | `features/counterweightCircuit/runtime.js` | — |
| `counterweightCircuit:inspect` | — | `features/counterweightCircuit/runtime.js` |
| `counterweightCircuit:offer` | `features/counterweightCircuit/runtime.js` | `features/counterweightCircuit/prompts.js`, `features/proExperiencesBrowser.js` |
| `counterweightCircuit:presentationReady` | — | `features/counterweightCircuit/runtime.js` |
| `counterweightCircuit:view` | `features/counterweightCircuit/runtime.js` | `ui/screens/missionLog.js` |
| `craft:cancelled` | `systems/crafting.js` | — |
| `craft:complete` | `systems/crafting.js` ×2 | `runtime/laneSimulationService.js`, `ui/station/screens/industry.js` |
| `craft:queueChanged` | `systems/crafting.js` ×4 | `render/authoredMotion.js`, `systems/onboarding.js`, `ui/station/screens/industry.js` |
| `credits:changed` | `systems/economy.js` ×4 | `audio/audioSystem.js`, `features/cinderglassJob/runtime.js`, `features/counterweightCircuit/runtime.js`, `systems/telemetry.js`, `ui/station/lawFineDesk.js`, `ui/station/stationApp.js` |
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
| `custody:recorded` | — | `systems/provenanceLedger.js` |
| `customs:breakScan` | `systems/encounterScripts.js` | `render/authoredMotion.js` |
| `customs:massSlipFiled` | — | `systems/economyContracts.js` |
| `customs:scanAborted` | — | `ui/customsPrompt.js` |
| `customs:scanWaived` | — | `ui/customsPrompt.js` |
| `customs:submit` | `systems/encounterScripts.js` | `render/authoredMotion.js`, `systems/lawSecurity.js` |
| `customs:trustMarked` | — | `ui/customsPrompt.js` |
| `customs:weirBolt` | — | `systems/economy.js`, `systems/heat.js` |
| `danger:miningNoise` | `systems/mining.js` | `audio/audioSystem.js` |
| `day:tick` | `core/coreSystem.js` | `systems/crew.js`, `systems/custodyConsequences.js`, `systems/economy.js`, `systems/encounterDirector.js`, `systems/factions.js`, `systems/impoundLot.js`, `systems/regionalEcology.js`, `systems/sectorSim.js` |
| `debug:invulnerable` | `ui/screens/crucibleLabControls.js` | `systems/combat.js` |
| `debug:refillPlayer` | `ui/screens/crucibleLabControls.js` | `systems/combat.js`, `systems/weapons.js` |
| `deniable:fenceBurned` | — | `systems/deedRecord.js`, `systems/fenceDesk.js` |
| `deniable:fenceEmboldened` | — | `systems/deedRecord.js`, `systems/fenceDesk.js` |
| `deniable:fenceThanked` | `systems/encounterDirector.js` | `systems/deedRecord.js`, `systems/fenceDesk.js`, `systems/heat.js` |
| `derby:finished` | `data/encounters/706-breaker-derby.js` | — |
| `derby:slam` | `data/encounters/706-breaker-derby.js` ×2 | — |
| `detonator:detonated` | `systems/impulseCharges.js` | `audio/bombAudio.js`, `render/vfx.js`, `systems/nemesis.js` |
| `detonator:lineFuse` | `systems/impulseCharges.js` | `audio/bombAudio.js`, `render/vfx.js` |
| `difficulty:pinReleased` | `systems/difficultyDirector.js` | `systems/combatOutcome.js` |
| `difficulty:stanceChanged` | `systems/difficultyDirector.js` | — |
| `discovery:chartFiled` | `systems/world.js` | — |
| `discovery:plateUnlocked` | `systems/world.js` ×4 | `audio/audioSystem.js`, `systems/stationContacts.js`, `ui/discoveryPlate.js`, `ui/screens/codex.js` |
| `distress:call` | `systems/trafficRoleOps.js` ×2 | `audio/audioSystem.js` |
| `distress:rescued` | `systems/encounterScripts.js` | `systems/aceMemory.js`, `systems/factions.js` |
| `dock:attempt` | `testing/bots/adventureRoute.js`, `ui/input.js` | `ui/dockDenyBanner.js` |
| `dock:committed` | `ui/dockStateCommit.js` | `systems/encounterDirector.js`, `systems/latchNine.js`, `systems/shipjack.js`, `systems/special500Confessional.js`, `testing/bots/adventureRoute.js`, `ui/alerts.js`, `ui/floatingText.js`, `ui/station/stationArrival.js` |
| `dock:denied` | `ui/dockDenyBanner.js` | `render/authoredMotion.js`, `systems/latchNine.js` |
| `dock:docked` | `systems/world.js`, `testing/bots/adventureRoute.js`, `ui/input.js` | `audio/audioSystem.js`, `careers/ladders/haulerLadderFsm.js`, `careers/origins/careerOrigins.js`, `careers/origins/hunterOrigin.js`, `features/kineticCatalysts/runtime.js`, `features/salvageTender/runtime.js`, `features/shipbreakingYard/runtime.js`, `missions/blackFlagMissions.js`, `render/authoredMotion.js`, `render/infrastructureMotion.js`, `render/renderer.js`, `render/shipMicroMotion.js`, `save/saveSystem.js`, `systems/achievements.js`, `systems/aftermathWrecks.js`, `systems/autoTargetAssist.js`, `systems/bandRadio.js`, `systems/barkDirector.js`, `systems/bouncer.js`, `systems/careerContracts.js`, `systems/cargo.js` ×2, `systems/castNotices.js`, `systems/chronicler.js`, `systems/combat.js`, `systems/crew.js`, `systems/economy.js`, `systems/economyContracts.js`, `systems/encounterDirector.js`, `systems/factionPresence.js`, `systems/fenceDesk.js`, `systems/flightV3.js`, `systems/flybyFocus.js`, `systems/historyWear.js`, `systems/impoundLot.js`, `systems/lawSecurity.js` ×2, `systems/livingPoiBehaviors.js`, `systems/mining.js` ×2, `systems/missions.js`, `systems/momentDetector.js`, `systems/onboarding.js` ×2, `systems/pirateDisguise.js`, `systems/plants/radioObserver.js`, `systems/plants/radioObserverMercy.js`, `systems/plants/tumblerVaultHeist.js`, `systems/postEndingReplay.js`, `systems/runSession.js`, `systems/scanner.js`, `systems/shieldPylons.js`, `systems/shipjack.js`, `systems/special500CollectiveHours.js`, `systems/special500DockLedger.js`, `systems/special500ForgeKaraoke.js`, `systems/special500HullLog.js`, `systems/special500Invoice.js`, `systems/stationServices.js`, `systems/story.js`, `systems/telemetry.js`, `systems/uniqueWrecks.js` ×2, `systems/warrantHunterWaves.js`, `systems/world.js` ×2, `ui/cargoConscience.js`, `ui/causeLedger.js`, `ui/comms.js`, `ui/contextWheel.js`, `ui/dockDenyBanner.js`, `ui/floatingText.js`, `ui/impoundPayPrompt.js` ×3, `ui/input.js`, `ui/marketNews.js` ×2, `ui/priceForecast.js`, `ui/promptDeck.js`, `ui/securityReadout.js`, `ui/station/screens/bar.js`, `ui/station/stationArrival.js`, `ui/uiRoot.js` ×2, `ui/watchlistHud.js`, `ui/wingmanRadial.js`, `ui/worldObjectInteraction.js`, `ui/wreckChoicePrompt.js` |
| `dock:launder` | `ui/station/launderService.js` ×2 | `systems/pirateDisguise.js` |
| `dock:range` | `core/physics.js` ×3, `ui/input.js` | `render/authoredMotion.js`, `systems/onboarding.js`, `systems/plants/doorstop.js`, `systems/plants/litter.js`, `systems/plants/paperTrail.js`, `systems/plants/radioObserverMercy.js`, `systems/plants/redAtHome.js`, `systems/plants/theOtherName.js`, `systems/plants/twoNames.js`, `systems/plants/witness.js`, `systems/plants/yourBerth.js`, `testing/bots/adventureRoute.js`, `ui/alerts.js`, `ui/floatingText.js`, `ui/input.js` |
| `dock:undocked` | `ui/input.js`, `ui/station/screens/contracts.js`, `ui/station/stationApp.js` | `audio/audioSystem.js`, `render/authoredMotion.js`, `render/infrastructureMotion.js`, `render/renderer.js`, `render/shipMicroMotion.js`, `render/vfx.js`, `save/saveSystem.js`, `systems/cargo.js`, `systems/castNotices.js`, `systems/combat.js`, `systems/economy.js`, `systems/economyContracts.js`, `systems/factionPresence.js`, `systems/faction_pitborn.js`, `systems/manifestGame.js`, `systems/missions.js`, `systems/moralTrap.js`, `systems/onboarding.js`, `systems/pirateDisguise.js`, `systems/plants/radioObserverMercy.js`, `systems/practiceYard.js`, `systems/presentationAdapters.js`, `systems/scenarioRuntime.js`, `systems/special500Sommelier.js`, `systems/stationServices.js`, `systems/warrantHunterWaves.js`, `systems/wingmen.js`, `systems/world.js`, `ui/comms.js`, `ui/hud.js`, `ui/impoundPayPrompt.js` ×3, `ui/moralTrapPrompt.js`, `ui/station/stationApp.js`, `ui/uiRoot.js`, `ui/wreckChoicePrompt.js` |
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
| `drill:break` | `systems/asteroidSites.js`, `systems/drill.js` ×4 | `audio/audioSystem.js`, `render/authoredMotion.js`, `systems/asteroidSites.js`, `systems/cargo.js`, `systems/missions.js`, `systems/presentationOrchestrator.js`, `ui/asteroid/asteroidScreen.js` |
| `drill:cargoFull` | `systems/drill.js` ×2 | `audio/audioSystem.js`, `systems/presentationOrchestrator.js`, `ui/asteroid/asteroidScreen.js` |
| `drill:caveIn` | `systems/drill.js` | `audio/audioSystem.js`, `systems/asteroidSites.js`, `ui/asteroid/asteroidScreen.js` |
| `drill:chargeArm` | `systems/drill.js` ×3 | — |
| `drill:chargeBlast` | `systems/drill.js` | `audio/audioSystem.js`, `systems/asteroidSites.js`, `ui/asteroid/asteroidScreen.js` |
| `drill:chargePlanted` | `systems/drill.js` | `audio/audioSystem.js`, `systems/asteroidSites.js`, `ui/asteroid/asteroidScreen.js` |
| `drill:chargeTick` | `systems/drill.js` | `audio/audioSystem.js` |
| `drill:end` | `systems/drill.js` | `audio/audioSystem.js`, `render/authoredMotion.js`, `systems/asteroidSites.js`, `systems/presentationOrchestrator.js`, `ui/sectorLawPresenter.js` |
| `drill:fill` | `systems/asteroidSites.js` | `audio/audioSystem.js`, `ui/asteroid/asteroidScreen.js` |
| `drill:gasHit` | `systems/drill.js` ×2 | `audio/audioSystem.js`, `systems/missions.js`, `systems/presentationOrchestrator.js`, `ui/asteroid/asteroidScreen.js` |
| `drill:gasVent` | `systems/drill.js` | `audio/audioSystem.js`, `systems/asteroidSites.js`, `ui/asteroid/asteroidScreen.js` |
| `drill:retry` | `systems/drill.js` | `systems/presentationOrchestrator.js` |
| `drill:rockCreak` | `systems/drill.js` | `audio/audioSystem.js`, `ui/asteroid/asteroidScreen.js` |
| `drill:rockDepleted` | `systems/drill.js` ×4 | `audio/audioSystem.js`, `ui/asteroid/asteroidScreen.js` |
| `drill:scanPulse` | `systems/drill.js` | `audio/audioSystem.js`, `systems/asteroidSites.js`, `systems/presentationOrchestrator.js`, `ui/asteroid/asteroidScreen.js` |
| `drill:spark` | `systems/drill.js` | `audio/audioSystem.js`, `systems/presentationOrchestrator.js`, `ui/asteroid/asteroidScreen.js` |
| `drill:start` | `systems/drill.js` | `audio/audioSystem.js`, `render/authoredMotion.js`, `systems/asteroidSites.js`, `systems/onboarding.js`, `systems/presentationOrchestrator.js`, `ui/asteroid/asteroidScreen.js`, `ui/sectorLawPresenter.js` |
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
| `economy:chargeCredits` | `data/encounters/1206-the-fire-sale.js`, `data/encounters/1208-the-vetting.js`, `data/encounters/1212-the-clean-sheet.js`, `features/breakwaterSpur/services.js`, `features/salvageTender/services.js`, `features/shipbreakingYard/runtime.js`, `missions/worksContractRuntime.js`, `shipjack/fleetOperations.js`, `shipjack/yardOperations.js` ×4, `systems/asteroidSites.js` ×2, `systems/automation.js` ×5, `systems/beacons.js`, `systems/beamRepairResources.js`, `systems/bombs.js` ×3, `systems/borrowedSun.js` ×2, `systems/claims.js` ×4, `systems/combat.js`, `systems/crew.js` ×4, `systems/drill.js`, `systems/economy.js`, `systems/eighthBellRuntime.js`, `systems/encounterDirector.js`, `systems/factionLedger.js`, `systems/faction_archive.js`, `systems/faction_choir.js`, `systems/faction_helix.js`, `systems/faction_meridian.js`, `systems/faction_understory.js`, `systems/faction_vael.js`, `systems/faction_verge.js` ×4, `systems/factions.js`, `systems/fenceDesk.js`, `systems/gateControlDirector.js`, `systems/gateThreeWeir.js` ×4, `systems/gravedigger.js`, `systems/impoundGrudge.js` ×2, `systems/longBerth.js`, `systems/manifestGame.js`, `systems/missions.js` ×3, `systems/npcJobsRuntime.js` ×2, `systems/pirateParley.js`, `systems/plants/jobBorrowedAccordingToYou.js`, `systems/plants/jobFreeLunch.js`, `systems/plants/jobSecondOwnerHull.js`, `systems/plants/litter.js`, `systems/plants/pl07Witness.js`, `systems/plants/pl215SomebodysStall.js`, `systems/plants/pl30TheDoorToll.js`, `systems/plants/pl86Itemised.js`, `systems/quill.js` ×3, `systems/runSession.js`, `systems/shieldPylons.js`, `systems/shipjack.js`, `systems/ships.js` ×4, `systems/special500Confessional.js`, `systems/special500Invoice.js` ×2, `systems/special500Sommelier.js` ×2, `systems/tallyho.js`, `systems/traffic.js`, `systems/world.js` ×3 | `systems/economy.js` |
| `economy:coldChainArmed` | `systems/economy.js` | — |
| `economy:coldChainSpoiled` | `systems/economy.js` | — |
| `economy:debtEscalated` | `systems/economy.js` | `ui/marketNews.js` |
| `economy:demandShift` | `systems/economyReadModel.js` | — |
| `economy:eventEnded` | `systems/economy.js` ×2 | `ui/marketNews.js` |
| `economy:eventStarted` | `systems/economy.js` ×2 | `ui/floatingText.js`, `ui/marketNews.js` |
| `economy:freightAccepted` | `systems/economy.js` ×2 | `systems/claims.js`, `systems/economyContracts.js`, `systems/missions.js` |
| `economy:grantCredits` | `features/industrialDisasters/runtime.js`, `features/rigWorkshop/jobs.js`, `missions/lanternWardStory.js`, `shipjack/fleetOperations.js` ×2, `shipjack/yardOperations.js` ×2, `systems/alienEcology.js`, `systems/automation.js` ×2, `systems/bellhop.js`, `systems/bombs.js`, `systems/borrowedSun.js`, `systems/cargo.js`, `systems/claims.js` ×2, `systems/combat.js` ×3, `systems/crew.js`, `systems/encounterDirector.js`, `systems/factionLedger.js`, `systems/faction_archive.js` ×2, `systems/faction_choir.js` ×6, `systems/faction_fulfillment.js`, `systems/faction_helix.js`, `systems/faction_meridian.js`, `systems/faction_pitborn.js` ×2, `systems/faction_understory.js`, `systems/faction_verge.js`, `systems/fenceDesk.js` ×2, `systems/gateThreeWeir.js` ×2, `systems/gravedigger.js`, `systems/haul.js`, `systems/impoundGrudge.js`, `systems/lamplighter.js`, `systems/manifestGame.js`, `systems/mining.js` ×3, `systems/missionStoryOps.js`, `systems/missions.js` ×5, `systems/moralTrap.js`, `systems/npcJobsRuntime.js` ×2, `systems/plants/glassPays.js` ×2, `systems/plants/heistNinthMouthDoor.js`, `systems/plants/heistVanesOwnHull.js` ×2, `systems/plants/heistWarshipPourPlate.js`, `systems/plants/heistWholeString.js`, `systems/plants/jobBellLoad.js`, `systems/plants/jobBorrowedAccordingToYou.js`, `systems/plants/jobColdSideFurnace.js`, `systems/plants/jobFiveMinutesLate.js`, `systems/plants/jobFreeLunch.js`, `systems/plants/jobPlateWithYourName.js`, `systems/plants/jobSecondOwnerHull.js` ×2, `systems/plants/jobWrongAddress.js`, `systems/plants/pl13NumberStation.js`, `systems/plants/pl14DoNotTilt.js`, `systems/plants/pl151NoPapers.js`, `systems/plants/pl19BellsTwin.js`, `systems/plants/pl24LeakingContainer.js` ×2, `systems/plants/pl36EscapePod.js` ×2, `systems/plants/pl37SlippingLoad.js`, `systems/plants/pl38TugOfWar.js`, `systems/plants/pl39HoldThis.js` ×2, `systems/plants/pl40TailInRock.js`, `systems/plants/pl41GateRacer.js`, `systems/plants/pl42TolliverTow.js` ×2, `systems/plants/pl43JunoHeavyLoad.js`, `systems/plants/pl44HeavyTrapPod.js`, `systems/plants/pl45LooseWasps.js`, `systems/plants/pl46WreckArgument.js`, `systems/plants/pl50LostDrone.js`, `systems/plants/pl71StalledCadet.js`, `systems/plants/pl72RangeDrone.js`, `systems/plants/pl75SnaggedTender.js`, `systems/plants/pl78FoldingStall.js`, `systems/plants/pl79SwingingLoad.js`, `systems/plants/pl80ScaleCheater.js`, `systems/plants/pl81WarmBuoy.js`, `systems/plants/pl90WrongTurn.js`, `systems/quill.js` ×3, `systems/rookBooth.js`, `systems/scanReveal.js` ×2, `systems/scavengerOccupationSwitch.js`, `systems/shieldPylons.js` ×2, `systems/ships.js` ×2, `systems/stageKillers.js`, `systems/stationServices.js`, `systems/survivorPod.js` ×2, `systems/tallyho.js`, `systems/uniqueWrecks.js` ×2, `systems/world.js`, `systems/worldEvents/kit.js`, `systems/wreckCourt.js` | `systems/economy.js`, `systems/onboarding.js`, `systems/story.js` |
| `economy:marketOpened` | `ui/station/screens/market.js` | `systems/economy.js` |
| `economy:oreFlood` | `systems/sectorSim.js` | `systems/barkDirector.js`, `systems/deedRecord.js`, `systems/economy.js` |
| `economy:payBounty` | `ui/screens/footprint.js` | `systems/economy.js` |
| `economy:podIntakeAccepted` | `systems/economy.js` ×2 | — |
| `economy:releaseDebt` | `systems/stationServices.js` | `systems/economy.js` |
| `economy:salvageIntakeApplied` | `systems/economy.js` | `ui/alerts.js` |
| `economy:shortageRelieved` | `systems/economy.js` | `systems/missions.js` |
| `economy:shortageRepairRestored` | `systems/economyContracts.js` | — |
| `economy:sinkCharged` | `systems/economy.js` | `systems/telemetry.js`, `ui/alerts.js` |
| `economy:tick` | `systems/economy.js` | `systems/achievements.js`, `systems/economyContracts.js`, `systems/uniqueWrecks.js` |
| `economy:towCharge` | `systems/world.js` | `systems/economy.js` |
| `economy:tradeCompleted` | `systems/economy.js` | `audio/audioSystem.js` ×2, `careers/ladders/haulerLadderFsm.js`, `careers/origins/careerOrigins.js`, `save/saveSystem.js`, `systems/borrowedSun.js`, `systems/claims.js`, `systems/factions.js`, `systems/missions.js` ×2, `systems/onboarding.js`, `systems/sectorSim.js`, `systems/stationContacts.js`, `systems/story.js`, `systems/telemetry.js`, `systems/v2FlavorRuntime.js`, `ui/adventureDecisions.js`, `ui/station/screens/market.js`, `ui/station/stationApp.js`, `world/adventureXp.js` |
| `economy:tradeFailed` | `systems/economy.js` ×2 | `audio/audioSystem.js`, `ui/adventureDecisions.js`, `ui/station/screens/market.js`, `ui/station/stationApp.js` |
| `emergent:audio` | `systems/emergentPrimitives.js`, `systems/environmentMaterials.js` | `audio/audioSystem.js` |
| `emergent:contact` | `systems/emergentPrimitives.js` | `render/floorMarks.js` |
| `encounter:ambientPredationCleared` | — | `systems/barkDirector.js` |
| `encounter:ambientPredationTelegraph` | — | `systems/barkDirector.js` |
| `encounter:castAnnounced` | — | `ui/survivalHud.js` |
| `encounter:choiceOffered` | `features/industrialDisasters/presentation.js` ×2, `systems/encounterDirector.js` | `ui/encounterChoicePrompt.js` |
| `encounter:choose` | `ui/encounterChoicePrompt.js` | `features/industrialDisasters/presentation.js`, `systems/encounterDirector.js` |
| `encounter:claimDefenseRoster` | `systems/encounterDirector.js` | — |
| `encounter:convoyEscorted` | `systems/encounterScripts.js` | `systems/stationContacts.js` |
| `encounter:distressBroadcast` | `systems/encounterScripts.js` | `systems/encounterDirector.js` |
| `encounter:fingerprint` | `systems/encounterDirector.js` | — |
| `encounter:hostileCommitted` | `data/encounters/353-the-wake.js`, `data/encounters/354-the-sweep.js`, `data/encounters/586-the-blank-page.js`, `systems/encounterDirector.js` | — |
| `encounter:lootSweepCollected` | `ai/lootSweep.js` | — |
| `encounter:lootSweepDispatched` | `ai/lootSweep.js` | — |
| `encounter:lootSweepEnded` | `ai/lootSweep.js` | — |
| `encounter:namedCaptainBound` | `systems/missionSpawningOps.js` | `systems/encounterDirector.js` |
| `encounter:namedCaptainDefeated` | `systems/encounterDirector.js`, `systems/encounterScripts.js` | `systems/provenanceLedger.js` |
| `encounter:patrolIntervened` | `systems/encounterDirector.js` | `systems/barkDirector.js` |
| `encounter:predationCleared` | `systems/encounterScripts.js` | — |
| `encounter:predationEngaged` | `systems/encounterScripts.js` ×2 | `render/authoredMotion.js` |
| `encounter:predationTelegraph` | — | `render/authoredMotion.js` |
| `encounter:receipt` | `systems/encounterDirector.js` | `systems/aceMemory.js`, `ui/recoveryEncounterPrompt.js` |
| `encounter:resolved` | `features/industrialDisasters/presentation.js`, `systems/encounterDirector.js` ×2, `systems/survivalArena.js` | `audio/audioSystem.js`, `data/encounters/362-the-salvage-watch.js`, `data/encounters/367-the-salvage-tail.js`, `data/encounters/8305-countersign.js`, `features/towjaw/runtime.js`, `systems/aceMemory.js`, `systems/aftermathWrecks.js`, `systems/captainMemory.js`, `systems/claims.js` ×2, `systems/encounterDirector.js` ×2, `systems/lastArgument.js`, `systems/livingPoiBehaviors.js`, `systems/missions.js`, `systems/pirateRumor.js`, `systems/stationContacts.js` ×2, `systems/story.js`, `systems/struckBellRuntime.js`, `systems/tensionDirector.js`, `systems/terrainAnchors.js`, `systems/traffic.js` ×2, `systems/uniqueLootAbilities.js`, `systems/uniqueWrecks.js`, `systems/v2FlavorRuntime.js`, `testing/bots/adventureRoute.js`, `ui/encounterChoicePrompt.js` |
| `encounter:scarcityRumor` | `systems/encounterDirector.js` | — |
| `encounter:spawned` | `systems/encounterDirector.js` | `systems/pirateRumor.js`, `systems/tensionDirector.js`, `systems/uniqueLootAbilities.js`, `systems/v2FlavorRuntime.js` |
| `encounter:stale` | `systems/encounterDirector.js` | — |
| `encounter:telegraph` | `systems/encounterDirector.js`, `systems/survivalArena.js` | `audio/audioSystem.js`, `render/authoredMotion.js`, `systems/barkDirector.js`, `systems/onboarding.js`, `systems/survivalResults.js`, `systems/telemetry.js`, `systems/tensionDirector.js`, `systems/terrainAnchors.js`, `systems/world.js` |
| `encounter:voice` | `systems/encounterDirector.js` | — |
| `encounter:waitStarted` | `data/encounters/367-the-salvage-tail.js` ×2, `systems/e1EncounterRuntime.js` | `ui/encounterChoicePrompt.js` |
| `encounter:winnerHostile` | `systems/e1EncounterRuntime.js` | `systems/story.js` |
| `endgame:archive` | `systems/story.js` ×2 | `ui/screens/codex.js` |
| `endgame:chosen` | `systems/story.js` | `systems/routeFollower.js`, `systems/traffic.js`, `ui/screens/missionLog.js` |
| `endgame:confirmRequired` | `systems/story.js` | `ui/comms.js`, `ui/screens/missionLog.js` |
| `endgame:eligibility` | `systems/story.js` | `ui/screens/missionLog.js` |
| `endgame:finaleCompleted` | `systems/story.js` | — |
| `endgame:finaleReady` | `systems/story.js` | — |
| `endgame:ineligible` | `systems/story.js` ×4 | — |
| `endgame:loopBack` | — | `systems/story.js` |
| `endgame:promptChoiceC` | `systems/story.js` | `ui/comms.js` |
| `endgame:promptChoiceD` | `systems/story.js` | `ui/comms.js` |
| `endgame:promptSandbox` | `systems/story.js` | `ui/comms.js` |
| `endgame:pullCompleted` | `systems/claims.js` | `systems/factions.js` |
| `endgame:sandboxContinued` | `systems/story.js` | `ui/screens/missionLog.js` |
| `entity:destroyed` | `core/newGameBoot.js`, `main.js`, `save/saveSystem.js`, `systems/survivorPod.js`, `systems/trafficTugOps.js` | `audio/audioSystem.js` ×2, `combat/kernel.js`, `core/physics.js`, `data/encounters/362-the-salvage-watch.js`, `features/breakwaterSpur/runtime.js`, `features/convoyRaid/runtime.js`, `features/counterweightCircuit/runtime.js`, `features/salvageOutfits/index.js`, `features/salvageOutfits/physical.js`, `features/salvageTender/physical.js`, `nemesis/encounterHost.js`, `render/authoredMotion.js`, `render/renderer.js`, `render/vfx.js`, `runtime/entityVitals.js`, `runtime/laneSimulationService.js` ×2, `systems/aceMemory.js`, `systems/aiEncounter.js`, `systems/asteroidFormations.js`, `systems/asteroidSites.js`, `systems/automation.js`, `systems/borrowedSun.js` ×2, `systems/borrowedVoice.js`, `systems/cloak.js`, `systems/collisionConsequences.js`, `systems/combatOutcome.js`, `systems/encounterDirector.js`, `systems/environmentalMachinery.js`, `systems/gateControlDirector.js`, `systems/heistFacilities.js`, `systems/ilexArk.js`, `systems/kilnback.js`, `systems/lastShift.js`, `systems/lawSecurity.js`, `systems/missions.js` ×3, `systems/mothlight.js`, `systems/npcJobsRuntime.js`, `systems/palletJack.js`, `systems/plants/snaggedPod.js`, `systems/plants/someonesCourse.js`, `systems/presentationOrchestrator.js`, `systems/recoveryEncounter.js`, `systems/scramblePlant.js`, `systems/secondRinse.js`, `systems/spawnBudget.js`, `systems/stationSideEventDirector.js`, `systems/survivalWave.js`, `systems/swarmArena.js`, `systems/swarmBossTricks.js`, `systems/swarmCourseTwists.js`, `systems/swarmDrops.js`, `systems/swarmFortify.js`, `systems/swarmSupply.js`, `systems/tacticalAI.js`, `systems/tallyThree.js`, `systems/towlineTable.js`, `systems/traffic.js` ×4, `systems/uniqueWrecks.js`, `systems/varianceAdjustmentBerth.js`, `systems/warrantHunterWaves.js`, `systems/weapons.js`, `systems/world.js` ×2, `ui/prompts/bulkHaulTag.js` |
| `entity:destroyedBatch` | — | `core/hitchRecorder.js`, `systems/aftermathWrecks.js` |
| `entity:kill` | `systems/tallyho.js` | `core/coreSystem.js` |
| `entity:killed` | `combat/damage.js`, `combat/kernel.js`, `systems/combat.js`, `systems/tallyho.js` | `audio/audioSystem.js`, `careers/ladders/haulerLadderFsm.js`, `careers/origins/careerOrigins.js`, `careers/origins/hunterOrigin.js`, `combat/chainKills.js`, `core/simSnapshot.js`, `features/breakwaterSpur/runtime.js`, `features/convoyRaid/runtime.js`, `features/rigWorkshop/runtime.js`, `features/salvageOutfits/index.js`, `features/towjaw/runtime.js`, `missions/adventureSpeedSetPieces.js`, `render/authoredMotion.js`, `render/floorMarks.js`, `render/renderer.js`, `render/shipMicroMotion.js`, `render/timeBeats.js`, `render/vfx.js` ×3, `systems/aceMemory.js` ×3, `systems/aftermathWrecks.js`, `systems/asteroidSites.js`, `systems/barkDirector.js` ×3, `systems/bellhop.js`, `systems/borrowedSun.js` ×2, `systems/borrowedVoice.js`, `systems/bountyHunt.js`, `systems/bracket.js`, `systems/capitalBossEncounters.js`, `systems/capitalBossRuntime.js`, `systems/captainMemory.js`, `systems/cloak.js`, `systems/combat.js`, `systems/combatOutcome.js`, `systems/crew.js`, `systems/deedRecord.js`, `systems/dyingHull.js`, `systems/economy.js` ×2, `systems/encounterDirector.js`, `systems/environmentalMachinery.js`, `systems/faction_archive.js`, `systems/faction_choir.js`, `systems/faction_frontier.js`, `systems/faction_helix.js`, `systems/faction_meridian.js`, `systems/faction_pitborn.js`, `systems/faction_understory.js`, `systems/faction_vael.js`, `systems/faction_verge.js`, `systems/factions.js` ×3, `systems/gamepad.js`, `systems/gravedigger.js`, `systems/haul.js`, `systems/holdfast.js`, `systems/ilexArk.js`, `systems/impoundGrudge.js`, `systems/impulseCharges.js`, `systems/killReplay.js`, `systems/kilnback.js`, `systems/lamplighter.js`, `systems/lastArgument.js`, `systems/lastShift.js`, `systems/latchNine.js`, `systems/lawSecurity.js` ×3, `systems/livingPoiBehaviors.js`, `systems/lootShards.js`, `systems/lossLedger.js`, `systems/mining.js`, `systems/missions.js` ×3, `systems/mobile/bridge.js`, `systems/mothlight.js`, `systems/nemesis.js`, `systems/npcJobsRuntime.js`, `systems/onboarding.js` ×2, `systems/palletJack.js`, `systems/pirateDisengage.js`, `systems/pirateDisguise.js`, `systems/pirateRumor.js`, `systems/plants/pl266SomebodysSpare.js`, `systems/plants/radioObserver.js`, `systems/plants/theOtherName.js`, `systems/plants/twoNames.js`, `systems/practiceYard.js`, `systems/presentationOrchestrator.js`, `systems/provenanceLedger.js`, `systems/quill.js`, `systems/receipt.js`, `systems/redKite.js`, `systems/rockCore.js`, `systems/rubberneckers.js`, `systems/ruckus.js`, `systems/ruud.js`, `systems/sableVenn.js`, `systems/scramblePlant.js`, `systems/secondRinse.js`, `systems/sectorCast.js` ×2, `systems/sectorSim.js`, `systems/shepherd12.js`, `systems/shipjack.js`, `systems/stationParts.js`, `systems/surrenderRecovery.js`, `systems/survivalResults.js`, `systems/survivalRun.js`, `systems/survivalWave.js`, `systems/survivorPod.js`, `systems/swarmBossTricks.js`, `systems/swarmCardTricks.js`, `systems/swarmChain.js`, `systems/swarmCourseTwists.js`, `systems/swarmDrops.js`, `systems/swarmElites.js`, `systems/swarmJuice.js`, `systems/swarmLegendaries.js`, `systems/swarmSupply.js`, `systems/tallyThree.js`, `systems/tallyho.js`, `systems/tare.js`, `systems/telemetry.js`, `systems/tensionDirector.js`, `systems/titles.js`, `systems/towlineTable.js`, `systems/traffic.js` ×2, `systems/uniqueWrecks.js`, `systems/varianceAdjustmentBerth.js`, `systems/vesper.js`, `systems/warrantHunterWaves.js`, `systems/weapons.js`, `systems/wingMorale.js`, `systems/wingmen.js`, `systems/world.js`, `systems/worldPressure.js`, `testing/bots/runner.js`, `testing/playerTruth/reader.js`, `ui/chart/chartScreen.js`, `ui/floatingText.js`, `ui/killFeed.js`, `ui/stuntCallout.js`, `ui/survivalHud.js`, `ui/swarmTeaching.js`, `world/adventureXp.js` |
| `entity:retired` | `systems/plants/pl100TheSeedling.js`, `systems/plants/pl13NumberStation.js`, `systems/plants/pl19BellsTwin.js`, `systems/plants/pl24LeakingContainer.js`, `systems/plants/pl27RejectedPlates.js`, `systems/plants/pl32MailbagChutes.js`, `systems/plants/pl36EscapePod.js` ×2, `systems/plants/pl39HoldThis.js` ×3, `systems/plants/pl44HeavyTrapPod.js`, `systems/plants/pl46WreckArgument.js`, `systems/plants/pl50LostDrone.js`, `systems/plants/pl62TheJanitor.js`, `systems/plants/pl64TheHeckler.js`, `systems/plants/pl66RedBarrels.js`, `systems/plants/pl70HadEnough.js`, `systems/plants/pl73RibStreetBall.js`, `systems/plants/pl74PaintPod.js`, `systems/plants/pl82VigilLight.js` | `systems/swarmCourseTwists.js` |
| `entity:spawnRequest` | `data/scanReveal.js`, `systems/salvageActions.js` ×2 | `core/coreSystem.js` |
| `entity:spawned` | `core/coreSystem.js` ×2 | `audio/audioSystem.js`, `combat/kernel.js`, `core/entityQuery.js`, `features/salvageOutfits/physical.js`, `render/asteroidMotionPresentation.js`, `render/ordnanceMotionPresentation.js`, `render/pickupMotionPresentation.js`, `render/renderer.js`, `render/shipMicroMotion.js`, `render/vfx.js` ×3, `runtime/entityVitals.js`, `runtime/laneSimulationService.js` ×3, `systems/barkDirector.js` ×2, `systems/ceresAnchorWinching.js`, `systems/ceresNinthMouth.js`, `systems/collisionConsequences.js`, `systems/combatOutcome.js`, `systems/factionPresence.js`, `systems/faction_understory.js`, `systems/fields.js`, `systems/flybyFocus.js`, `systems/foundryPlateTheft.js`, `systems/kesslerScale.js`, `systems/lawSecurity.js`, `systems/lootShards.js`, `systems/lossLedger.js`, `systems/npcJobsRuntime.js`, `systems/plants/litter.js`, `systems/recoveryEncounter.js`, `systems/salvageActions.js`, `systems/scanReveal.js`, `systems/survivalSwarm.js`, `systems/swarmBossTricks.js`, `systems/swarmCourseTwists.js`, `systems/swarmDrops.js`, `systems/swarmElites.js`, `systems/swarmFortify.js`, `systems/swarmSupply.js`, `systems/tacticalAI.js`, `systems/tallyThree.js`, `systems/titles.js`, `systems/uniqueLootAbilities.js`, `systems/varianceAdjustmentBerth.js`, `testing/playerTruth/impulseObserver.js` |
| `entity:spawnedBatch` | — | `core/hitchRecorder.js`, `render/renderer.js`, `systems/aiEncounter.js`, `systems/bountyHunt.js`, `systems/tallyho.js` |
| `environment:detonated` | `systems/missionStoryOps.js` | `render/floorMarks.js`, `render/vfx.js` |
| `environment:fractured` | — | `systems/sectorSim.js` |
| `environmentalMachinery:ensureAnvil` | `systems/environmentalMachinery.js` ×2 | `systems/terrainAnchors.js` |
| `environmentalMachinery:ensureAperturePlug` | `systems/environmentalMachinery.js` | `systems/terrainAnchors.js` |
| `environmentalMachinery:ensureReef` | `systems/environmentalMachinery.js` | `systems/terrainAnchors.js` |
| `environmentalMachinery:phaseChanged` | `systems/environmentalMachinery.js` | `data/hazardLanguage.js` |
| `environmentalMachinery:releaseAperturePlug` | `systems/environmentalMachinery.js` | `systems/terrainAnchors.js` |
| `episode:cleared` | `systems/adventureEpisodes.js` | `systems/missions.js`, `systems/runSession.js` |
| `episode:spawned` | `systems/adventureEpisodes.js` | — |
| `erisChoir:drinkReceipt` | `systems/special500Sommelier.js` | — |
| `escalation:arrived` | `systems/encounterDirector.js` | `systems/telemetry.js` |
| `escalation:seeded` | `systems/encounterDirector.js` | `systems/telemetry.js` |
| `faction:aggro` | `systems/e1EncounterRuntime.js` ×2, `systems/factions.js` ×3 | `systems/heat.js`, `systems/provenanceLedger.js` |
| `faction:bribe` | `data/encounters/1208-the-vetting.js`, `ui/screens/footprint.js` | `systems/factions.js` |
| `faction:repChanged` | `systems/factions.js` ×3 | `audio/audioSystem.js`, `runtime/laneSimulationService.js`, `systems/factionPresence.js`, `systems/missions.js`, `systems/provenanceLedger.js`, `systems/telemetry.js`, `ui/floatingText.js`, `ui/progressionReceipts.js`, `ui/station/screens/factions.js` |
| `faction:repDelta` | `features/industrialDisasters/runtime.js`, `missions/tenderHaul.js` ×2, `systems/borrowedSun.js`, `systems/choirReliefBerth.js` ×3, `systems/claims.js`, `systems/economy.js` ×3, `systems/encounterDirector.js`, `systems/factionLedger.js`, `systems/faction_archive.js` ×4, `systems/faction_choir.js` ×11, `systems/faction_helix.js`, `systems/faction_meridian.js`, `systems/faction_pitborn.js`, `systems/faction_understory.js`, `systems/faction_vael.js`, `systems/faction_verge.js` ×9, `systems/fenceDesk.js`, `systems/gateThreeWeir.js` ×4, `systems/gravedigger.js`, `systems/lamplighter.js`, `systems/missionStoryOps.js` ×3, `systems/missions.js` ×2, `systems/moralTrap.js`, `systems/quill.js` ×2, `systems/scavengerOccupationSwitch.js` ×2, `systems/special500Confessional.js`, `systems/special500ForgeKaraoke.js`, `systems/special500Invoice.js` ×2, `systems/special500Sommelier.js`, `systems/stuntGrammar.js` ×2, `systems/survivorPod.js` ×2, `systems/tallyho.js`, `systems/uniqueWrecks.js` ×2, `systems/world.js`, `systems/worldCacheRecovery.js`, `systems/worldEvents/kit.js` | `systems/factions.js` |
| `faction:repSpillover` | `systems/factions.js` | `systems/provenanceLedger.js` |
| `faction:tradePosture` | `systems/e1EncounterRuntime.js` ×3 | `systems/factions.js` |
| `factionDesk:act` | `ui/station/screens/bar.js` | `systems/factionPresence.js` |
| `factionPresence:administrativeRouting` | `systems/factionPresence.js` | `systems/barkDirector.js` |
| `factionPresence:archiveEvidenceRead` | `systems/factionPresence.js` | `systems/story.js` |
| `factionPresence:berthGreeting` | `systems/factionPresence.js` | — |
| `factionPresence:berthReturned` | `systems/factionPresence.js` | — |
| `factionPresence:berthRobbed` | `systems/factionPresence.js` | — |
| `factionPresence:boardingPhase` | `systems/factionPresence.js` | `ui/uiRoot.js` |
| `factionPresence:conduct` | `systems/factionPresence.js` ×2 | — |
| `factionPresence:fulfillmentProvoked` | `systems/factionPresence.js` | `systems/barkDirector.js` |
| `factionPresence:service` | `systems/factionPresence.js` | — |
| `factionPresence:serviceAction` | `systems/factionPresence.js` | — |
| `factionPresence:spawned` | `systems/factionPresence.js` ×3 | — |
| `feat:earned` | — | `systems/swarmJuice.js`, `ui/screens/crucible.js` |
| `fence:routeCompleted` | — | `systems/deedRecord.js` |
| `fence:routeLegDue` | — | `systems/economyContracts.js` |
| `fence:scrubbed` | — | `systems/deedRecord.js` |
| `field:depletedChanged` | `systems/fieldDepletion.js` | `systems/world.js` |
| `field:opportunity` | `systems/world.js` | — |
| `field:regrown` | `systems/world.js` | `systems/presentationOrchestrator.js` |
| `field:richSeamMissed` | `systems/fieldDepletion.js`, `systems/traffic.js`, `systems/trafficCausalChainOps.js` | `systems/presentationOrchestrator.js` |
| `field:richSeamOpened` | `systems/heliosClaimOpening.js`, `systems/trafficCausalChainOps.js` | `systems/traffic.js` |
| `field:richSeamVisible` | `systems/heliosClaimOpening.js` | `systems/presentationOrchestrator.js` |
| `field:richSeamWorked` | `systems/mining.js`, `systems/trafficRecoveryOps.js` | `systems/traffic.js` |
| `field:slotRestocked` | `systems/world.js` | — |
| `field:well` | — | `systems/telemetry.js` |
| `fieldDepletion:changed` | `systems/fieldDepletion.js` | `systems/npcJobsRuntime.js`, `systems/presentationOrchestrator.js` |
| `fields:anchorRegistered` | `systems/fields.js` | `audio/audioSystem.js`, `render/forceLanguage/fieldForcePresentation.js` |
| `fields:cleared` | `systems/fields.js` | `audio/fieldAudio.js`, `render/forceLanguage/fieldForcePresentation.js` |
| `fields:clusterDetonate` | `systems/fields.js` | `systems/presentationOrchestrator.js` |
| `fields:coneToggled` | `systems/fields.js` ×4 | `features/kineticCatalysts/runtime.js`, `systems/onboarding.js` |
| `fields:contacts` | `core/fields/fieldStepAccelerator.js`, `systems/swarmBrood.js` | `render/vfx.js`, `systems/fields.js` |
| `fields:deployDenied` | `systems/fields.js` | — |
| `fields:deployed` | `systems/fields.js` ×6 | `audio/audioSystem.js`, `features/kineticCatalysts/runtime.js`, `render/vfx.js`, `systems/fields.js`, `systems/nemesis.js`, `systems/onboarding.js`, `systems/swarmCardTricks.js`, `systems/swarmDares.js`, `systems/telemetry.js` |
| `fields:ended` | `systems/fields.js` ×6 | `audio/fieldAudio.js` |
| `fields:hitchCut` | `systems/fields.js` | — |
| `fields:hitchLatched` | `systems/fields.js` | `features/convoyRaid/runtime.js`, `features/kineticCatalysts/runtime.js` |
| `fields:plowCaptured` | `systems/plow.js` | `systems/telemetry.js` |
| `fields:plowDropped` | `systems/fields.js`, `systems/plow.js` | — |
| `fields:plowLaunched` | `systems/plow.js` | `render/vfx.js`, `systems/survivalRecords.js` |
| `fields:pullMarked` | `systems/fields.js` | `features/convoyRaid/runtime.js`, `render/vfx.js` |
| `fields:specialistDisrupt` | `systems/fields.js` | `audio/fieldAudio.js` |
| `fields:thermalCreated` | `systems/fields.js` | — |
| `fields:thermalHit` | `core/fields/thermalFields.js` | `systems/kilnback.js` |
| `firsthour:milestone` | `systems/onboarding.js` | `audio/audioSystem.js`, `testing/playerTruth/reader.js` |
| `firsthour:sentence` | `systems/onboarding.js` | — |
| `firsthour:sentenceOffer` | `systems/onboarding.js` | `ui/station/stationApp.js` |
| `firsthour:sentencePresented` | `ui/station/stationApp.js` | `systems/onboarding.js` |
| `flight:modeChanged` | `systems/flightV3.js` | `systems/telemetry.js` |
| `flight:racePrecision` | `systems/missions.js` | `systems/flightV3.js` |
| `flight:sweptHull` | `systems/flightV3.js` | — |
| `flybyFocus:cancel` | `systems/flybyFocus.js` | `render/cameraDirector.js` |
| `flybyFocus:end` | `systems/flybyFocus.js` | `render/cameraDirector.js` |
| `flybyFocus:start` | `systems/flybyFocus.js` | — |
| `formation:discovered` | `systems/asteroidFormations.js` | — |
| `foundry:billetReclaimed` | — | `audio/audioSystem.js`, `render/renderer.js` |
| `foundry:craneDrop` | — | `audio/audioSystem.js` |
| `foundry:craneLoad` | — | `audio/audioSystem.js`, `render/renderer.js` |
| `foundry:craneRelease` | — | `render/renderer.js` |
| `foundry:craneWarning` | — | `audio/audioSystem.js`, `render/renderer.js` |
| `foundry:gate` | `systems/foundryGate.js` | `audio/audioSystem.js` |
| `foundry:machineClock` | — | `render/renderer.js` |
| `freight:arrival` | `systems/trafficEscortOps.js` | `render/authoredMotion.js`, `systems/stationContacts.js`, `systems/traffic.js`, `ui/marketNews.js` |
| `freight:cargoSpilled` | `systems/encounterScripts.js` ×2, `systems/trafficRoleOps.js` | `systems/barkDirector.js`, `systems/captainMemory.js`, `systems/economy.js`, `systems/encounterDirector.js`, `systems/lootShards.js`, `systems/plants/radioObserverMercy.js`, `systems/plants/sweepingLine.js`, `systems/presentationOrchestrator.js`, `systems/scramblePlant.js`, `systems/sectorSim.js`, `systems/traffic.js` ×4 |
| `freight:clear` | — | `render/vfx.js`, `systems/swarmCourseTwists.js` |
| `freight:contact` | — | `systems/swarmCourseTwists.js` |
| `freight:custodyChanged` | `systems/cargoCustody.js`, `systems/encounterScripts.js` | `render/authoredMotion.js`, `systems/aftermathWrecks.js` |
| `freight:custodyRebound` | `systems/encounterDirector.js` | — |
| `freight:custodyReceipt` | `systems/encounterScripts.js` ×2 | `systems/stationContacts.js` |
| `freight:departed` | — | `systems/survivalWave.js`, `systems/swarmCourseTwists.js` |
| `freight:gratitudeGift` | `systems/missions.js` | — |
| `freight:lootSweepStarted` | `systems/encounterScripts.js` | — |
| `freight:loss` | `systems/encounterDirector.js`, `systems/trafficCausalChainOps.js`, `systems/trafficRecoveryOps.js` | `systems/claims.js`, `systems/economy.js`, `systems/encounterDirector.js`, `systems/sectorSim.js`, `systems/stationContacts.js`, `ui/marketNews.js` |
| `freight:manifestRemaining` | `systems/encounterScripts.js` | `systems/surrenderRecovery.js` |
| `freight:raiderEscaped` | `systems/encounterScripts.js` | `systems/barkDirector.js` |
| `freight:recovery` | — | `systems/captainMemory.js`, `systems/encounterDirector.js`, `systems/provenanceLedger.js`, `systems/traffic.js` |
| `freight:recoveryAbandoned` | — | `systems/encounterDirector.js`, `systems/provenanceLedger.js`, `systems/traffic.js` |
| `freight:released` | — | `systems/swarmCourseTwists.js` |
| `freight:reverseRequested` | `systems/swarmCourseTwists.js` | `systems/freightLane.js`, `systems/swarmBossTricks.js` |
| `freight:rushRequested` | `systems/swarmCourseTwists.js` | `systems/freightLane.js` |
| `freight:sweeperEscaped` | `systems/encounterScripts.js` | — |
| `freight:warning` | — | `render/vfx.js`, `systems/swarmCourseTwists.js` |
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
| `frontierRumor:resolved` | `systems/world.js` | `ui/marketNews.js` |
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
| `game:embarkSpeculation` | `ui/sandbox/sandboxSetup.js`, `ui/screens/gameOver.js`, `ui/screens/newGame.js` | `render/renderer.js` |
| `game:exitToMenu` | `ui/loadingPresenter.js`, `ui/screens/crucible.js`, `ui/screens/gameOver.js`, `ui/screens/pause.js` | `core/gameStartRecovery.js` ×2, `core/hitchRecorder.js`, `main.js` ×2, `render/renderer.js`, `runtime/workerContinueTransition.js`, `save/saveSystem.js`, `systems/achievements.js`, `systems/missions.js`, `systems/runSession.js`, `systems/swarmFortify.js`, `systems/telemetry.js`, `ui/confirm.js`, `ui/hud.js`, `ui/loadingPresenter.js`, `ui/physicsVenues.js`, `ui/promptDeck.js`, `ui/sandbox/sandboxSetup.js`, `ui/screens/crucibleLabControls.js`, `ui/survivalHud.js`, `ui/swarmJuiceHud.js`, `ui/swarmTeaching.js`, `ui/uiDoors.js`, `ui/uiRoot.js` |
| `game:load` | `main.js`, `ui/input.js` ×2, `ui/screens/mainMenu.js`, `ui/screens/saveLoad.js` ×2 | `core/gameStartRecovery.js` ×2, `core/hitchRecorder.js`, `features/industrialDisasters/presentation.js`, `main.js`, `save/saveSystem.js`, `systems/scanner.js`, `ui/loadingPresenter.js` ×2, `ui/physicsVenues.js`, `ui/promptDeck.js`, `ui/screens/mainMenu.js`, `ui/sectorLawPresenter.js`, `ui/uiDoors.js`, `ui/uiRoot.js` |
| `game:loadingProgress` | `main.js` ×11, `runtime/laneSimulationService.js`, `save/saveSystem.js`, `ui/screens/mainMenu.js` | `ui/gameGraphWaves.js`, `ui/loadingPresenter.js`, `ui/screens/newGame.js`, `ui/screens/saveLoad.js` |
| `game:new` | `main.js` ×2, `systems/devSectorJump.js`, `ui/physicsVenues.js`, `ui/sandbox/sandboxSetup.js`, `ui/screens/gameOver.js`, `ui/screens/newGame.js`, `ui/screens/raceBoard.js` | `audio/bombAudio.js`, `audio/fieldAudio.js`, `careers/ladders/haulerLadderFsm.js`, `core/coreSystem.js`, `core/gameStartRecovery.js` ×2, `core/hitchRecorder.js`, `features/breakwaterSpur/presentation.js`, `features/convoyRaid/runtime.js`, `features/industrialDisasters/presentation.js`, `features/industrialDisasters/runtime.js`, `features/kineticCatalysts/runtime.js`, `features/shipbreakingYard/browser.js`, `features/shipbreakingYard/runtime.js`, `features/stormChase/runtime.js`, `main.js`, `missions/adventureSpeedSetPieces.js`, `render/feel.js`, `render/renderer.js`, `render/vfx.js` ×2, `save/saveSystem.js`, `sim/killcamTape.js`, `systems/aftermathWrecks.js`, `systems/aiEncounter.js`, `systems/bombs.js`, `systems/cargo.js`, `systems/chronicler.js`, `systems/cloak.js`, `systems/combatOutcome.js`, `systems/countermeasures.js`, `systems/difficultyDirector.js`, `systems/dockingCorridor.js`, `systems/encounterDirector.js`, `systems/environmentalMachinery.js`, `systems/faction_frontier.js`, `systems/faction_helix.js`, `systems/fields.js`, `systems/heldShield.js`, `systems/impulseCharges.js`, `systems/killReplay.js`, `systems/lastArgument.js`, `systems/manifestGame.js`, `systems/massSeed.js` ×2, `systems/massSignature.js`, `systems/masslineSnares.js`, `systems/masslineTelemetry.js`, `systems/mines.js`, `systems/mining.js` ×2, `systems/planetRuntime.js`, `systems/plants/pl257GutterRun.js`, `systems/plants/pl263LessonAlongside.js`, `systems/plants/pl265Umbrella.js`, `systems/plants/pl266SomebodysSpare.js`, `systems/plants/pl268WakeGift.js`, `systems/practiceYard.js`, `systems/presentationOrchestrator.js`, `systems/provenanceLedger.js`, `systems/reactiveMatter.js`, `systems/rockCore.js`, `systems/salvageActions.js`, `systems/scanner.js`, `systems/scissorwake.js`, `systems/shieldPylons.js`, `systems/shipjack.js`, `systems/ships.js`, `systems/special500Spectacle.js`, `systems/surrenderRecovery.js`, `systems/survivorPod.js`, `systems/swarmFortify.js`, `systems/swarmLegendaries.js`, `systems/tacticalAI.js`, `systems/tallyThree.js`, `systems/telemetry.js`, `systems/tensionDirector.js`, `systems/tetherGameplay.js`, `systems/titles.js`, `systems/tumbleStates.js`, `systems/weapons.js`, `ui/aftermathChoicePrompt.js`, `ui/capitalBossOverlayMount.js`, `ui/hud.js`, `ui/hudLayout.js`, `ui/loadingPresenter.js` ×2, `ui/moralTrapPrompt.js`, `ui/physicsVenues.js`, `ui/promptDeck.js`, `ui/racingHud.js`, `ui/screens/crucibleLabControls.js`, `ui/sectorLawPresenter.js`, `ui/swarmTeaching.js`, `ui/uiDoors.js`, `ui/uiRoot.js` ×3, `ui/voiceArbiter.js`, `ui/wreckChoicePrompt.js` |
| `game:newGame` | `core/newGameBoot.js` | `audio/bombAudio.js`, `audio/fieldAudio.js`, `core/coreSystem.js`, `core/physics.js`, `features/derelictExpedition/runtime.js`, `features/industrialDisasters/presentation.js`, `features/industrialDisasters/runtime.js`, `features/kineticCatalysts/runtime.js`, `features/rigWorkshop/runtime.js`, `gallery/orbital/system.js`, `nemesis/encounterHost.js`, `render/npcJobSignatureVfx.js`, `render/shipMicroMotion.js`, `render/vfx.js` ×3, `response/mercyService/live.js`, `runtime/entityVitals.js`, `save/saveSystem.js`, `sports/kineticLeague/live.js`, `systems/aftermathWrecks.js`, `systems/bellhop.js`, `systems/bombs.js`, `systems/bouncer.js`, `systems/bracket.js`, `systems/capitalBossEncounters.js`, `systems/careerContracts.js`, `systems/cargo.js`, `systems/chronicler.js`, `systems/cloak.js`, `systems/collisionConsequences.js`, `systems/combatOutcome.js`, `systems/countermeasures.js`, `systems/difficultyDirector.js`, `systems/faction_frontier.js`, `systems/faction_helix.js`, `systems/fieldDepletion.js`, `systems/fields.js`, `systems/fragileCargo.js`, `systems/furnaceIntake.js`, `systems/gateThreeWeir.js`, `systems/gravedigger.js`, `systems/gyreSnare.js`, `systems/holdfast.js`, `systems/kesslerScale.js`, `systems/lamplighter.js`, `systems/lossInvestigation.js`, `systems/lossLedger.js`, `systems/massSignature.js`, `systems/masslineTelemetry.js`, `systems/mining.js`, `systems/moistureLoss.js`, `systems/momentDetector.js`, `systems/mop.js`, `systems/nemesis.js`, `systems/onboarding.js`, `systems/plants/orphanWreck.js`, `systems/plants/pl257GutterRun.js`, `systems/plants/pl263LessonAlongside.js`, `systems/plants/pl265Umbrella.js`, `systems/plants/pl266SomebodysSpare.js`, `systems/plants/pl268WakeGift.js`, `systems/plants/radioObserver.js`, `systems/plants/radioObserverMercy.js`, `systems/plants/snaggedPod.js`, `systems/plants/yourWake.js`, `systems/practiceYard.js`, `systems/quill.js`, `systems/receipt.js`, `systems/rookBooth.js`, `systems/ruckus.js`, `systems/sableVenn.js`, `systems/salvageActions.js`, `systems/scanReveal.js`, `systems/secondRinse.js`, `systems/sectorCast.js` ×3, `systems/shepherd12.js`, `systems/slateColumn.js`, `systems/stationParts.js`, `systems/survivorPod.js`, `systems/tallyThree.js`, `systems/tallyho.js`, `systems/tare.js`, `systems/tumbleStates.js`, `systems/uniqueWrecks.js`, `systems/varianceAdjustmentBerth.js`, `systems/weapons.js`, `systems/wexTicket.js`, `systems/wingMorale.js`, `systems/wreckCourt.js`, `ui/capitalBossOverlayMount.js`, `ui/cargoConscience.js`, `ui/discoveryPlate.js`, `ui/marketNews.js`, `ui/nemesisComms.js`, `ui/promptDeck.js`, `world/adventureXp.js` |
| `game:over` | `systems/combat.js` ×2 | `ui/confirm.js`, `ui/uiRoot.js` |
| `game:retryStart` | `main.js`, `ui/loadingPresenter.js` | `core/gameStartRecovery.js`, `core/hitchRecorder.js`, `ui/uiDoors.js` |
| `game:save` | `ui/input.js` ×2, `ui/saveFeedback.js`, `ui/screens/saveLoad.js` | `save/saveSystem.js` |
| `game:scenePrepared` | `core/newGameBoot.js` | `render/renderer.js`, `systems/missions.js`, `systems/onboarding.js`, `ui/loadingPresenter.js`, `ui/sandbox/sandboxSetup.js` |
| `game:sessionNoteSaved` | `ui/screens/pause.js` | `systems/telemetry.js` |
| `game:startFailed` | `core/gameStartRecovery.js` ×2, `main.js`, `ui/loadingPresenter.js` ×2 | `core/gameStartRecovery.js`, `core/hitchRecorder.js`, `main.js` ×3, `render/renderer.js`, `systems/telemetry.js`, `ui/loadingPresenter.js`, `ui/sandbox/sandboxSetup.js` ×2, `ui/screens/crucibleLabControls.js`, `ui/screens/newGame.js`, `ui/screens/saveLoad.js`, `ui/swarmTeaching.js`, `ui/uiDoors.js` |
| `game:started` | `main.js`, `runtime/laneSimulationService.js`, `testing/bots/harness.js` | `audio/audioSystem.js`, `audio/commissionCues.js`, `careers/ladders/haulerLadderFsm.js`, `careers/origins/careerOrigins.js`, `core/coreSystem.js`, `features/towjaw/runtime.js`, `main.js`, `render/renderer.js` ×2, `render/vfx/hazardArcVfx.js`, `render/vfx/hazardFireVfx.js`, `render/vfx/hazardRadiationVfx.js`, `render/vfx/hazardShieldBellVfx.js`, `render/vfx/launchTotemVfx.js`, `save/saveSystem.js` ×2, `sim/killcamTape.js`, `systems/achievements.js`, `systems/automation.js`, `systems/chronicler.js`, `systems/collisionConsequences.js`, `systems/combat.js`, `systems/economyContracts.js`, `systems/factionPresence.js`, `systems/faction_helix.js`, `systems/factions.js`, `systems/flightV3.js`, `systems/flybyFocus.js`, `systems/heat.js`, `systems/masslineSnares.js`, `systems/missions.js`, `systems/momentDetector.js`, `systems/onboarding.js`, `systems/presentationAdapters.js`, `systems/presentationOrchestrator.js`, `systems/sectorSim.js`, `systems/shipjack.js`, `systems/ships.js`, `systems/story.js`, `systems/surrenderRecovery.js`, `systems/survivalRecords.js`, `systems/tacticalAI.js`, `systems/telemetry.js`, `systems/tetherGameplay.js`, `systems/uniqueWrecks.js`, `systems/weapons.js`, `systems/wingmen.js`, `ui/alerts.js`, `ui/miningHud.js`, `ui/physicsVenues.js`, `ui/sandbox/sandboxSetup.js` ×2, `ui/screens/crucibleLabControls.js`, `ui/sectorLawPresenter.js`, `ui/uiDoors.js`, `ui/uiRoot.js` ×4 |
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
| `gateThree:logged` | `systems/gateThreeWeir.js` ×3 | `systems/castNotices.js` |
| `gateThree:maintenance` | `systems/gateThreeWeir.js` | — |
| `gateThree:weighed` | `systems/gateThreeWeir.js` ×2 | — |
| `graffiti:show` | `data/encounters/366-the-counting-relay.js` ×2, `systems/blindWelderRuntime.js`, `systems/e1EncounterRuntime.js` ×4, `systems/historyWear.js`, `systems/missionStoryOps.js`, `systems/special500DockLedger.js`, `systems/story.js` ×8, `systems/uniqueWrecks.js` | `systems/ships.js`, `ui/comms.js`, `ui/screens/codex.js` |
| `gratitude:parcel` | `world/gratitudeParcel.js` | `systems/barkDirector.js` |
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
| `harasser:disengaged` | `systems/encounterDirector.js` | `systems/barkDirector.js` ×2 |
| `haul:burst` | `systems/haul.js` | `render/camera.js`, `render/floorMarks.js`, `render/vfx.js`, `systems/impulseCharges.js`, `systems/survivalAnnounce.js`, `systems/swarmJuice.js`, `ui/swarmJuiceHud.js`, `ui/swarmTeaching.js` |
| `haul:caught` | `systems/haul.js` | `render/camera.js`, `ui/freightTalk.js`, `ui/swarmTeaching.js` |
| `haul:dropped` | `systems/haul.js` | `render/camera.js`, `ui/swarmJuiceHud.js`, `ui/swarmTeaching.js` |
| `haul:grew` | `systems/haul.js` | `render/camera.js`, `render/floorMarks.js`, `render/vfx.js`, `systems/gamepad.js`, `systems/survivalRecords.js`, `systems/survivalResults.js`, `systems/telemetry.js`, `ui/freightTalk.js`, `ui/swarmJuiceHud.js`, `ui/swarmTeaching.js` |
| `haul:landed` | `systems/haul.js` | `ui/swarmJuiceHud.js` |
| `haul:launched` | `systems/haul.js` | `render/camera.js`, `render/vfx.js`, `systems/survivalRecords.js`, `ui/freightTalk.js`, `ui/swarmTeaching.js` |
| `haul:lost` | `systems/haul.js` | — |
| `haul:machine` | — | `systems/haul.js` |
| `haul:shed` | `systems/haul.js` | `render/camera.js`, `systems/gamepad.js`, `systems/survivalRecords.js`, `ui/freightTalk.js`, `ui/swarmTeaching.js` |
| `haul:sold` | `systems/haul.js` | `systems/missions.js`, `systems/onboarding.js`, `ui/station/stationApp.js` |
| `haul:swallowed` | — | `systems/haul.js` |
| `hazard:arcDischarge` | — | `audio/audioSystem.js`, `render/vfx/hazardArcVfx.js` |
| `hazard:changed` | `systems/world.js` ×2 | — |
| `hazard:doseTick` | — | `render/vfx/hazardRadiationVfx.js`, `render/vfx/hazardShieldBellVfx.js` |
| `hazard:enter` | `systems/environmentalMachinery.js`, `systems/world.js` | `data/hazardLanguage.js`, `render/shipMicroMotion.js`, `render/vfx.js`, `ui/alerts.js` |
| `hazard:exit` | `systems/environmentalMachinery.js`, `systems/world.js` | `data/hazardLanguage.js`, `render/shipMicroMotion.js`, `render/vfx.js`, `ui/alerts.js` |
| `hazard:fireWake` | `combat/statuses.js`, `systems/swarmCardTricks.js` ×2 | `render/vfx/hazardFireVfx.js` |
| `hazard:totemHum` | — | `audio/audioSystem.js` |
| `hazard:totemMode` | — | `render/vfx/hazardArcVfx.js`, `render/vfx/hazardFireVfx.js`, `render/vfx/hazardRadiationVfx.js`, `render/vfx/hazardShieldBellVfx.js` |
| `heat:add` | `systems/plants/heistVanesOwnHull.js`, `systems/plants/heistWarshipPourPlate.js`, `systems/plants/heistWholeString.js`, `systems/plants/jobBorrowedAccordingToYou.js`, `systems/worldEvents/kit.js` | `systems/heat.js` |
| `heat:changed` | `systems/heat.js` | `audio/audioSystem.js`, `careers/ladders/haulerLadderFsm.js`, `careers/origins/careerOrigins.js`, `careers/origins/hunterOrigin.js`, `render/vfx.js`, `systems/barkDirector.js`, `systems/castNotices.js`, `systems/deedRecord.js`, `systems/lawSecurity.js`, `systems/onboarding.js`, `systems/plants/pl92Clean.js`, `systems/telemetry.js`, `systems/titles.js`, `systems/warrantHunterWaves.js`, `ui/hud.js` |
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
| `heist:missionCue` | — | `render/renderer.js` |
| `heist:monitorScan` | `systems/heistFacilities.js` | `systems/missions.js` |
| `heist:observed` | `systems/heistFacilities.js` | — |
| `heist:receiverAborted` | `systems/heistFacilities.js` | — |
| `heist:receiverCommitted` | `systems/heistFacilities.js` | `systems/npcJobsRuntime.js` |
| `heist:receiverPrepared` | `systems/heistFacilities.js` | — |
| `heist:requestLaunchSchedule` | — | `systems/heistFacilities.js` |
| `heist:routineReceipt` | `systems/heistFacilities.js` | — |
| `heist:shipmentUnit` | `systems/heistFacilities.js` | `systems/missions.js` |
| `helix:docketChoice` | `ui/impoundPayPrompt.js` | `systems/faction_helix.js` |
| `helix:finePaid` | `systems/faction_helix.js` | — |
| `helix:lienFiled` | `systems/faction_helix.js` | — |
| `helix:lienStuck` | `systems/faction_helix.js` | — |
| `helix:manifestFiled` | `systems/faction_helix.js` | — |
| `helix:serviceOffer` | `systems/faction_helix.js` | `ui/impoundPayPrompt.js` |
| `hero:beat` | — | `audio/feelVerbCues.js`, `systems/gamepad.js` |
| `history:deadNoted` | `systems/historyWear.js` | — |
| `history:decal` | `systems/historyWear.js` | `systems/ships.js` |
| `history:trinket` | `systems/historyWear.js`, `systems/worldEvents/kit.js` | `systems/ships.js` |
| `hud:firstUse` | `systems/onboarding.js` ×5, `systems/tetherGameplay.js` ×2 | `ui/swarmTeaching.js` |
| `hud:layoutChanged` | `ui/hudLayout.js` | `save/saveSystem.js`, `ui/hud.js`, `ui/stuntCallout.js` |
| `hud:phase` | `systems/story.js` ×4 | `ui/hudMeta.js` |
| `hud:recallObjective` | `ui/input.js` | `ui/hud.js` |
| `hud:receiptGeometryChanged` | — | `ui/hud.js` |
| `hud:tagFlicker` | `systems/story.js` | `ui/hudMeta.js` |
| `hull:fractured` | `systems/hullFracture.js` | `audio/audioSystem.js`, `render/authoredMotion.js` |
| `hull:plateDropped` | `systems/hullFracture.js` | — |
| `hull:trick` | — | `audio/feelVerbCues.js`, `render/vfx.js`, `systems/gamepad.js`, `systems/mobile/bridge.js` |
| `hullBurst:activated` | `systems/hullBurst.js` | — |
| `hullBurst:ended` | `systems/hullBurst.js` | — |
| `hullBurst:hit` | `systems/hullBurst.js` ×3 | `render/authoredMotion.js` |
| `hullBurst:released` | `systems/hullBurst.js` | — |
| `ilexArk:accept` | — | `systems/ilexArk.js` |
| `ilexArk:accepted` | `systems/ilexArk.js` | — |
| `ilexArk:course` | — | `systems/ilexArk.js` |
| `ilexArk:deliver` | — | `systems/ilexArk.js` |
| `ilexArk:finish` | — | `systems/ilexArk.js` |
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
| `industrialDisasters:command` | — | `features/industrialDisasters/runtime.js` |
| `industrialDisasters:commandRejected` | `features/industrialDisasters/runtime.js` | `features/industrialDisasters/presentation.js` |
| `industrialDisasters:consequence` | `features/industrialDisasters/runtime.js` | `features/industrialDisasters/presentation.js` |
| `industrialDisasters:discover` | `features/industrialDisasters/encounter.js` | `features/industrialDisasters/runtime.js` |
| `industrialDisasters:event` | `features/industrialDisasters/runtime.js` | `features/industrialDisasters/presentation.js` |
| `industrialDisasters:inspect` | `features/industrialDisasters/runtime.js` ×2 | `features/industrialDisasters/presentation.js` |
| `industrialDisasters:poses` | `features/industrialDisasters/workerAdapter.js` | — |
| `industrialDisasters:presentationReady` | — | `features/industrialDisasters/runtime.js` |
| `industrialDisasters:requirePresentation` | — | `features/industrialDisasters/runtime.js` |
| `industrialDisasters:signal` | `features/industrialDisasters/runtime.js` | `features/industrialDisasters/presentation.js` |
| `industrialDisasters:status` | `features/industrialDisasters/runtime.js` | `features/industrialDisasters/presentation.js` |
| `industry:haulRequested` | `systems/environmentalMachinery.js` | `systems/traffic.js` |
| `interdiction:triggered` | `systems/encounterScripts.js`, `systems/world.js` | `render/authoredMotion.js`, `systems/presentationOrchestrator.js`, `systems/sectorSim.js` |
| `intervention:available` | `systems/intervention.js` | — |
| `intervention:closed` | `systems/intervention.js` | — |
| `intervention:jumperRipped` | `systems/intervention.js` | — |
| `intervention:logged` | `systems/intervention.js` | — |
| `jobs13:offer` | `systems/plants/plantOffer.js` | `ui/physicalJobsPrompt.js` |
| `jobs13:offerClosed` | `systems/plants/plantOffer.js` | `ui/physicalJobsPrompt.js` |
| `jump:arrive` | `systems/world.js` | `render/authoredMotion.js`, `render/feel.js`, `render/infrastructureMotion.js`, `render/renderer.js`, `render/shipMicroMotion.js`, `render/vfx.js`, `save/saveSystem.js`, `systems/gateControlDirector.js`, `systems/onboarding.js`, `systems/presentationOrchestrator.js`, `systems/sectorSim.js`, `systems/telemetry.js`, `systems/warrantHunterWaves.js`, `ui/marketNews.js` |
| `jump:chargeAbort` | `systems/world.js` ×4 | `audio/audioSystem.js`, `render/authoredMotion.js`, `render/renderer.js`, `render/shipMicroMotion.js`, `systems/gateControlDirector.js`, `systems/presentationOrchestrator.js`, `systems/routeFollower.js`, `ui/chart/chartScreen.js`, `ui/toasts.js` |
| `jump:chargeStart` | `systems/world.js` ×2 | `audio/audioSystem.js`, `render/authoredMotion.js`, `render/feel.js`, `render/phaseBlinkPresentation.js`, `render/renderer.js`, `render/shipMicroMotion.js`, `systems/cloak.js`, `systems/cruise.js`, `systems/gateControlDirector.js`, `systems/missions.js`, `systems/presentationOrchestrator.js`, `systems/story.js`, `ui/chart/chartScreen.js` |
| `jump:chargeTick` | `systems/world.js` | `render/authoredMotion.js`, `render/shipMicroMotion.js`, `systems/presentationOrchestrator.js` |
| `jump:departurePreflight` | `systems/world.js` | `systems/story.js` |
| `jump:interdictionWarning` | `systems/world.js` | — |
| `jump:start` | `systems/world.js` | `audio/audioSystem.js`, `render/authoredMotion.js`, `render/feel.js`, `render/infrastructureMotion.js`, `render/shipMicroMotion.js`, `systems/economy.js`, `systems/faction_verge.js`, `systems/gateControlDirector.js`, `systems/mining.js`, `systems/presentationOrchestrator.js`, `systems/sectorSim.js` |
| `jump:unfiledConfirmed` | `systems/world.js` | `systems/story.js` |
| `kesslerPod:weighed` | `systems/kesslerScale.js` | `systems/missions.js` |
| `kilnback:caskReleased` | `systems/kilnback.js` | — |
| `kilnback:caskSalvaged` | `systems/kilnback.js` | — |
| `kilnback:coolantReleased` | `systems/kilnback.js` | — |
| `kilnback:phase` | `systems/kilnback.js` | — |
| `lagrange:fed` | — | `systems/swarmJuice.js` |
| `lagrange:ride` | `systems/swarmArena.js` | `render/renderer.js` |
| `lagrange:slingshot` | `systems/swarmArena.js` | `render/renderer.js` |
| `lagrange:starBurst` | — | `render/renderer.js` |
| `lagrange:swallowed` | — | `render/renderer.js`, `systems/swarmCourseTwists.js` |
| `landmark:artifactRecovered` | `systems/missionObjectiveOps.js` | `systems/world.js` |
| `lane:disrupted` | — | `testing/bots/adventureRoute.js` |
| `lane:facadeMiss` | `runtime/laneSystemFacades.js` | — |
| `lanternWard:serviceCommitted` | — | `systems/missions.js` |
| `lastShift:archive` | `ui/lastShiftPrompt.js` ×2 | `systems/lastShift.js` |
| `lastShift:archived` | `systems/lastShift.js` | `systems/stationContacts.js` |
| `lastShift:cancelRecovery` | `ui/lastShiftPrompt.js` | `systems/lastShift.js` |
| `lastShift:cue` | `systems/lastShift.js` | `ui/lastShiftPrompt.js` |
| `lastShift:cueSurfaced` | `ui/lastShiftPrompt.js` | `systems/lastShift.js` |
| `lastShift:offer` | `systems/lastShift.js` | `ui/lastShiftPrompt.js` |
| `lastShift:readRecovery` | `ui/lastShiftPrompt.js` ×2 | `systems/lastShift.js` |
| `lastShift:recorderReturned` | `systems/lastShift.js` | — |
| `lastShift:recover` | `ui/lastShiftPrompt.js` | `systems/lastShift.js` |
| `lastShift:returnRecorder` | `ui/lastShiftPrompt.js` | `systems/lastShift.js` |
| `launchTotem:dark` | — | `render/vfx/launchTotemVfx.js` |
| `law:audit` | — | `systems/lawSecurity.js` |
| `law:custodyAcknowledged` | — | `systems/barkDirector.js` |
| `law:custodyTransfer` | — | `systems/custodyConsequences.js`, `systems/lossLedger.js`, `systems/provenanceLedger.js` |
| `law:dispatchStarted` | — | `systems/barkDirector.js`, `ui/sectorLawPresenter.js` |
| `law:distressRaised` | — | `systems/barkDirector.js`, `ui/sectorLawPresenter.js` |
| `law:fenceTip` | — | `systems/warrantHunterWaves.js` |
| `law:fineAssessed` | — | `systems/barkDirector.js`, `systems/plants/paperTrail.js`, `ui/impoundPayPrompt.js` |
| `law:fineChoice` | `ui/impoundPayPrompt.js` ×2, `ui/station/lawFineDesk.js` | `systems/lawSecurity.js` |
| `law:fineRefused` | — | `ui/impoundPayPrompt.js` |
| `law:impoundPay` | `ui/impoundPayPrompt.js` | `systems/lawSecurity.js` |
| `law:impoundPayOffer` | — | `ui/impoundPayPrompt.js` |
| `law:impoundPayRefused` | — | `ui/impoundPayPrompt.js` |
| `law:impoundPosted` | — | `systems/custodyConsequences.js` |
| `law:impoundRecovered` | — | `systems/custodyConsequences.js`, `systems/heat.js`, `ui/impoundPayPrompt.js` |
| `law:impoundReleased` | — | `ui/impoundPayPrompt.js` |
| `law:impoundWorked` | — | `systems/custodyConsequences.js` |
| `law:incidentOpened` | — | `systems/latchNine.js`, `systems/plants/paperTrail.js`, `systems/plants/radioObserverMercy.js`, `systems/plants/witness.js`, `systems/traffic.js` |
| `law:incidentReceipt` | — | `systems/provenanceLedger.js`, `ui/sectorLawPresenter.js` |
| `law:incidentResolved` | — | `systems/barkDirector.js`, `ui/sectorLawPresenter.js` |
| `law:killedAdjudicated` | — | `systems/factions.js`, `systems/provenanceLedger.js`, `systems/warrantHunterWaves.js`, `ui/marketNews.js`, `ui/sectorLawPresenter.js` |
| `law:ladderFineOffer` | `systems/heat.js` | `systems/lawSecurity.js` |
| `law:obligationNoted` | — | `ui/impoundPayPrompt.js` |
| `law:obligationPaid` | — | `systems/factions.js`, `ui/impoundPayPrompt.js` |
| `law:playerSurrender` | `ui/impoundPayPrompt.js` | `systems/lawSecurity.js` |
| `law:reportIncidentReceipt` | — | `systems/barkDirector.js`, `systems/factions.js`, `systems/heat.js` |
| `law:response` | — | `systems/barkDirector.js` |
| `law:responseDeferred` | — | `systems/barkDirector.js` |
| `law:sanctuaryWithdrawal` | — | `systems/barkDirector.js` |
| `law:sponsorOffer` | — | `ui/impoundPayPrompt.js` |
| `law:sponsorPay` | `ui/impoundPayPrompt.js` | `systems/lawSecurity.js` |
| `law:sponsorPayRefused` | — | `ui/impoundPayPrompt.js` |
| `law:sponsorSettled` | — | `systems/heat.js`, `ui/impoundPayPrompt.js` |
| `law:surrenderOffer` | — | `ui/impoundPayPrompt.js` |
| `law:wantedCheckpointBroken` | — | `systems/heat.js` |
| `law:wantedCheckpointPosted` | — | `systems/barkDirector.js` |
| `law:wantedSweepEscaped` | — | `systems/heat.js` |
| `law:wantedWarrantPosted` | — | `systems/barkDirector.js` |
| `law:wantedWarrantReleased` | — | `systems/barkDirector.js` |
| `law:warrantIssued` | `data/encounters/700-the-weighing.js` | — |
| `law:witnessChoice` | — | `systems/encounterDirector.js` |
| `law:witnessedAssault` | — | `systems/heat.js` |
| `lawfulInspection:choose` | `ui/lawfulInspectionPrompt.js` | `render/authoredMotion.js`, `systems/lawSecurity.js` |
| `lawfulInspection:offered` | — | `ui/lawfulInspectionPrompt.js` |
| `lawfulInspection:resolved` | — | `ui/lawfulInspectionPrompt.js` |
| `lawfulInspection:scanning` | — | `ui/lawfulInspectionPrompt.js` |
| `ledger:evidenceLinked` | `runtime/laneSimulationService.js`, `ui/shipLedgerPanel.js` | `systems/story.js` |
| `line:classChanged` | `systems/lineProgression.js` | `systems/plants/pl263LessonAlongside.js`, `ui/lineClassMoment.js` |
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
| `logbook:stillReady` | — | `ui/logbookRecap.js` |
| `longBerth:claim` | `ui/longBerthPrompt.js` | `systems/longBerth.js` |
| `longBerth:claimOffer` | `systems/longBerth.js` | `ui/longBerthPrompt.js` |
| `longBerth:restore` | `ui/longBerthPrompt.js` | `systems/longBerth.js` |
| `longBerth:restoreOffer` | `systems/longBerth.js` | `ui/longBerthPrompt.js` |
| `longBerth:stage` | `systems/longBerth.js` | `systems/crew.js` |
| `longBerth:trophy` | `systems/longBerth.js` | `systems/crew.js` |
| `loot:drop` | `systems/combat.js`, `systems/lootShards.js`, `systems/plants/pl62TheJanitor.js`, `systems/plants/pl63CrowdPleaser.js`, `systems/stuntGrammar.js` | `systems/mining.js`, `ui/floatingText.js` ×2 |
| `loot:magnetCaptured` | `systems/lootShards.js` | `audio/audioSystem.js` |
| `loot:manifestPayload` | `systems/lootShards.js` | `systems/missions.js`, `systems/traffic.js` ×2 |
| `loot:overflowConverted` | `systems/mining.js` | `audio/audioSystem.js`, `ui/floatingText.js` |
| `lossInvestigation:closed` | `systems/lossInvestigation.js` | — |
| `lossInvestigation:promoted` | `systems/lossInvestigation.js` | `systems/lossInvestigation.js`, `systems/uniqueWrecks.js` |
| `lossLedger:claimSurvey` | `systems/scanReveal.js` | `systems/lossLedger.js` |
| `lossLedger:priceMove` | `systems/lossLedger.js` | `ui/marketNews.js` |
| `lossLedger:recorded` | `systems/lossLedger.js` | `systems/factionPresence.js`, `systems/historyWear.js`, `systems/provenanceLedger.js`, `systems/ships.js` |
| `machine:appealAccepted` | `systems/precursorMachines.js` | `systems/stationContacts.js` |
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
| `massSeed:deployDenied` | `systems/massSeed.js` | `systems/telemetry.js` |
| `massSeed:deployed` | `systems/massSeed.js` | `audio/audioSystem.js`, `render/authoredMotion.js`, `render/vfx.js`, `systems/onboarding.js` |
| `massSeed:destroyed` | `systems/massSeed.js` | — |
| `massSeed:locked` | `systems/massSeed.js` | `audio/audioSystem.js`, `features/kineticCatalysts/runtime.js`, `render/authoredMotion.js`, `render/vfx.js` |
| `massSeed:locking` | `systems/massSeed.js` | `audio/audioSystem.js`, `render/vfx.js` |
| `massSeed:stakeCast` | `systems/massSeed.js` | `render/vfx.js`, `systems/telemetry.js` |
| `massSeed:stakeReleased` | `systems/massSeed.js` ×2 | `render/shipMicroMotion.js`, `render/vfx.js`, `systems/heldShield.js` |
| `massSeed:staked` | `systems/massSeed.js` | `render/shipMicroMotion.js`, `render/vfx.js`, `systems/heldShield.js` |
| `massSeed:tetherCut` | `systems/massSeed.js` | `audio/audioSystem.js`, `render/authoredMotion.js` |
| `massSeed:warning` | `systems/massSeed.js` | `audio/audioSystem.js` |
| `massline:bridleCut` | `systems/tetherGameplay.js` | `ui/stuntCallout.js` |
| `massline:bridleEnded` | `systems/tetherGameplay.js` ×3 | `ui/masslineHud.js` |
| `massline:bridleEndpointSelected` | `systems/tetherGameplay.js` | — |
| `massline:bridleLinked` | `systems/tetherGameplay.js` | — |
| `massline:bridleSetupEnded` | `systems/tetherGameplay.js` | — |
| `massline:cadenceChanged` | `systems/tetherGameplay.js` | — |
| `massline:npcCounterplay` | `systems/tetherGameplay.js` | `systems/barkDirector.js` |
| `massline:npcLineCut` | `systems/tetherGameplay.js` | — |
| `massline:playerLineCut` | `systems/tetherGameplay.js` | `systems/gamepad.js` |
| `massline:recovered` | `systems/tumbleStates.js` | `render/vfx.js` |
| `massline:recovering` | `systems/tumbleStates.js` | `render/vfx.js` |
| `massline:releaseCancelled` | — | `audio/audioSystem.js` |
| `massline:releaseValidated` | `systems/masslineThrow.js` | `systems/plants/otherSide.js`, `systems/plants/radioObserverMercy.js`, `systems/plants/towWatch.js`, `systems/presentationOrchestrator.js` |
| `massline:releaseWindow` | — | `ui/stuntCallout.js` |
| `massline:rideStarted` | `systems/tetherGameplay.js` | `ui/stuntCallout.js` |
| `massline:selfSling` | `systems/masslineThrow.js` | `render/renderer.js`, `systems/flightV3.js`, `systems/onboarding.js`, `systems/telemetry.js`, `ui/stuntCallout.js` |
| `massline:snareArmed` | `systems/masslineSnares.js` | `audio/audioSystem.js`, `render/authoredMotion.js` |
| `massline:snareCaught` | `systems/masslineSnares.js` | `systems/gamepad.js` |
| `massline:snareCut` | `systems/masslineSnares.js` | `audio/audioSystem.js` |
| `massline:snareDeployed` | `systems/masslineSnares.js` ×2 | `render/authoredMotion.js` |
| `massline:snareEnded` | `systems/masslineSnares.js` | `render/authoredMotion.js` |
| `massline:sweepImpact` | `systems/masslineImpacts.js` | `render/vfx.js`, `systems/masslineImpactDamage.js`, `systems/presentationOrchestrator.js` |
| `massline:threat` | `systems/masslineThreats.js` | `systems/presentationOrchestrator.js` |
| `massline:throw` | `systems/masslineThrow.js` | `render/camera.js`, `render/floorMarks.js`, `render/renderer.js`, `systems/capitalBossEncounters.js`, `systems/combat.js`, `systems/gamepad.js`, `systems/lootShards.js`, `systems/mines.js`, `systems/missions.js`, `systems/onboarding.js`, `systems/survivalRecords.js`, `systems/swarmDrops.js`, `systems/tumbleStates.js`, `testing/bots/runner.js`, `ui/stuntCallout.js`, `ui/swarmTeaching.js` |
| `massline:tumbleEnd` | `systems/tumbleStates.js` | `render/feel.js`, `render/shipMicroMotion.js` |
| `massline:tumbled` | `systems/tumbleStates.js` | `render/feel.js`, `systems/aceMemory.js`, `systems/nemesis.js`, `systems/provenanceLedger.js` |
| `matter:refused` | `matter/collectorKnot.js`, `systems/gyreSnare.js` ×2 | `ui/arsenalDenials.js` |
| `mercyService:completed` | `response/mercyService/live.js` | — |
| `mercyService:failedForward` | `response/mercyService/live.js` | — |
| `mercyService:order` | `ui/physicalJobsPrompt.js` | `response/mercyService/live.js` |
| `mercyService:started` | `response/mercyService/live.js` | `ui/physicalJobsPrompt.js` |
| `mercyService:tool` | `ui/physicalJobsPrompt.js` | `response/mercyService/live.js` |
| `mercyService:toolResult` | `response/mercyService/live.js` | `ui/physicalJobsPrompt.js` |
| `meridian:containerSold` | `data/encounters/701-spine-break.js` | — |
| `meridian:convoyLost` | `systems/faction_meridian.js` | — |
| `meridian:convoyRaided` | `systems/faction_meridian.js` | — |
| `mill:grinding` | `systems/environmentalMachinery.js` | — |
| `mill:ground` | `systems/environmentalMachinery.js` | — |
| `mines:armed` | `systems/mines.js` ×3 | `audio/audioSystem.js`, `render/ordnanceMotionPresentation.js` |
| `mines:capReached` | `systems/mines.js` | `audio/audioSystem.js` |
| `mines:detonated` | `systems/mines.js` | `audio/audioSystem.js` |
| `mines:expired` | `systems/mines.js` | `systems/survivalAnnounce.js` |
| `mines:placeRequest` | `systems/encounterScripts.js`, `systems/encounterScripts/weirAmbush.js`, `systems/impoundGrudge.js`, `systems/survivalArena.js`, `systems/swarmEvents.js` | `systems/mines.js` |
| `mines:placed` | `systems/mines.js` | `systems/nemesis.js`, `systems/survivalArena.js` |
| `mines:released` | `systems/mines.js` ×2 | `systems/survivalAnnounce.js` |
| `mines:struck` | `systems/mines.js` | `render/vfx.js` |
| `mines:triggered` | `systems/mines.js` | — |
| `mines:turned` | `systems/mines.js` | `render/vfx.js` |
| `mining:beamLocked` | `systems/mining.js` | — |
| `mining:bulkHaulDelivered` | `systems/mining.js` | `careers/ladders/haulerLadderFsm.js`, `systems/missions.js`, `ui/prompts/bulkHaulTag.js` |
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
| `mining:yield` | `systems/mining.js` ×6 | `careers/origins/careerOrigins.js`, `features/salvageOutfits/index.js`, `render/authoredMotion.js`, `render/vfx.js`, `systems/encounterDirector.js`, `systems/livingPoiBehaviors.js`, `systems/missions.js`, `systems/presentationOrchestrator.js`, `systems/telemetry.js`, `systems/tensionDirector.js`, `ui/floatingText.js`, `world/adventureXp.js` |
| `missile:guidanceLost` | `systems/weapons.js` | — |
| `mission:abandon` | `systems/moralTrap.js` | `systems/missions.js` |
| `mission:abandoned` | — | `systems/contractClauses.js` |
| `mission:accepted` | `systems/missions.js` | `audio/audioSystem.js`, `missions/blackFlagMissions.js`, `response/mercyService/live.js`, `runtime/laneSimulationService.js`, `systems/aftermathWrecks.js`, `systems/careerContracts.js`, `systems/coldburnRey.js`, `systems/contractClauses.js` ×2, `systems/economy.js`, `systems/encounterDirector.js`, `systems/faction_frontier.js`, `systems/fenceDesk.js`, `systems/furnaceIntake.js`, `systems/moralTrap.js`, `systems/onboarding.js`, `systems/postEndingReplay.js`, `systems/telemetry.js`, `systems/wreckCourt.js`, `testing/bots/adventureRoute.js`, `ui/screens/missionLog.js`, `ui/station/stationApp.js`, `ui/wreckChoicePrompt.js` |
| `mission:completed` | `missions/lanternWardStory.js`, `systems/missions.js` ×3 | `audio/audioSystem.js`, `careers/ladders/haulerLadderFsm.js`, `careers/ladders/hunterLadderFsm.js`, `careers/origins/careerOrigins.js`, `features/cinderglassJob/runtime.js`, `save/saveSystem.js`, `systems/aceMemory.js`, `systems/aftermathWrecks.js`, `systems/careerContracts.js`, `systems/claims.js`, `systems/contractClauses.js` ×2, `systems/crew.js`, `systems/economyContracts.js`, `systems/encounterDirector.js`, `systems/faction_frontier.js`, `systems/factions.js`, `systems/fenceDesk.js`, `systems/furnaceIntake.js`, `systems/ilexArk.js`, `systems/lossLedger.js`, `systems/onboarding.js`, `systems/plants/radioObserver.js`, `systems/postEndingReplay.js`, `systems/stationContacts.js`, `systems/story.js`, `systems/telemetry.js`, `systems/towlineTable.js`, `testing/bots/adventureRoute.js`, `ui/asteroid/asteroidScreen.js`, `ui/hud.js`, `ui/moralTrapPrompt.js`, `ui/racingHud.js`, `ui/screens/missionLog.js`, `ui/station/stationApp.js`, `world/adventureXp.js` |
| `mission:conditionBroken` | `systems/contractClauses.js`, `systems/missions.js` ×2 | `systems/missions.js`, `ui/hud.js` |
| `mission:conditionPending` | `systems/missions.js` | `ui/hud.js` |
| `mission:conditionProgress` | `systems/contractClauses.js`, `systems/missions.js` | `ui/hud.js` |
| `mission:conditionSatisfied` | `systems/contractClauses.js`, `systems/missions.js` ×2 | `systems/missions.js`, `ui/hud.js` |
| `mission:expired` | `systems/missions.js` | `audio/audioSystem.js`, `careers/ladders/haulerLadderFsm.js`, `save/saveSystem.js`, `systems/aftermathWrecks.js`, `systems/careerContracts.js`, `systems/coldburnRey.js`, `systems/contractClauses.js` ×2, `systems/encounterDirector.js`, `systems/factions.js`, `systems/fenceDesk.js`, `systems/postEndingReplay.js`, `systems/telemetry.js`, `ui/screens/missionLog.js` |
| `mission:failed` | `systems/missions.js` | `audio/audioSystem.js`, `careers/ladders/haulerLadderFsm.js`, `careers/origins/careerOrigins.js`, `save/saveSystem.js`, `systems/aftermathWrecks.js`, `systems/careerContracts.js`, `systems/coldburnRey.js`, `systems/contractClauses.js`, `systems/encounterDirector.js`, `systems/faction_frontier.js`, `systems/factions.js`, `systems/fenceDesk.js`, `systems/furnaceIntake.js`, `systems/postEndingReplay.js`, `systems/story.js`, `systems/telemetry.js`, `ui/hud.js`, `ui/moralTrapPrompt.js`, `ui/screens/missionLog.js` |
| `mission:forceEvent` | `data/encounters/1206-the-fire-sale.js`, `systems/economyContracts.js`, `systems/worldEvents/kit.js` | `systems/economy.js` |
| `mission:gateCleared` | `systems/missions.js` ×2 | `ui/racingHud.js` |
| `mission:offerBoarded` | `systems/missionBoardOps.js` | `systems/aftermathWrecks.js`, `systems/careerContracts.js`, `systems/economyContracts.js`, `systems/postEndingReplay.js` |
| `mission:offered` | `response/mercyService/live.js`, `systems/aftermathWrecks.js`, `systems/alienEcology.js`, `systems/careerContracts.js`, `systems/e1EncounterRuntime.js`, `systems/economyContracts.js`, `systems/lossInvestigation.js`, `systems/lossLedger.js`, `systems/postEndingReplay.js`, `systems/salvage.js`, `systems/uniqueWrecks.js` | `systems/economy.js`, `systems/lossInvestigation.js`, `systems/missions.js`, `systems/survivorPod.js` |
| `mission:setPieceTransition` | `systems/missions.js` | `systems/lossInvestigation.js` |
| `mission:setPieceTravelLine` | `systems/missionStoryOps.js` | — |
| `mission:spawnDeferred` | `systems/missionSpawningOps.js` | — |
| `mission:targetsProjected` | `systems/missionSpawningOps.js` | `render/renderer.js` |
| `mission:updated` | `core/simLaneMain.js`, `missions/blackFlagMissions.js`, `missions/cinderRoute.js` ×2, `missions/furnaceWorksiteRuntime.js`, `missions/worksContractRuntime.js`, `systems/contractClauses.js` ×3, `systems/missionBoardOps.js` ×10, `systems/missionObjectiveOps.js` ×35, `systems/missionSpawningOps.js` ×9, `systems/missionStoryOps.js` ×16, `systems/missions.js` ×37, `systems/wakeHandoffRuntime.js`, `systems/workingBattlefieldRuntime.js` | `runtime/laneSimulationService.js`, `systems/contractClauses.js`, `systems/furnaceIntake.js`, `ui/racingHud.js`, `ui/screens/missionLog.js`, `ui/station/screens/contracts.js`, `ui/station/stationApp.js` |
| `mission:venueFailure` | `response/mercyService/live.js`, `systems/wreckCourt.js` | `systems/missions.js` |
| `mission:venueProof` | `response/mercyService/live.js`, `systems/wreckCourt.js` | `systems/missions.js` |
| `mode:changed` | `core/simLaneCommands.js`, `main.js` ×4, `save/saveSystem.js` ×4 | `careers/origins/careerOrigins.js`, `main.js` ×3, `render/feel.js`, `render/renderer.js`, `systems/autoTargetAssist.js`, `systems/input.js`, `systems/presentationAdapters.js`, `systems/scanner.js`, `systems/telekinesis.js`, `ui/comms.js`, `ui/contextWheel.js`, `ui/loadingPresenter.js`, `ui/masslineHud.js`, `ui/physicsVenues.js`, `ui/screenManager.js`, `ui/screens/mainMenu.js`, `ui/uiRoot.js` ×3, `ui/wingmanRadial.js` |
| `module:equipped` | `systems/ships.js` | `features/kineticCatalysts/runtime.js`, `runtime/laneSimulationService.js`, `systems/onboarding.js` ×3, `systems/ships.js`, `systems/survivalDraft.js`, `systems/telemetry.js`, `systems/world.js`, `ui/progressionReceipts.js`, `ui/station/stationApp.js` |
| `module:fitRefused` | `systems/ships.js` ×6 | `ui/station/screens/shipworks.js` ×2, `ui/station/stationApp.js` |
| `module:granted` | `systems/ships.js` ×3 | — |
| `module:purchased` | `systems/ships.js` | `save/saveSystem.js`, `systems/onboarding.js`, `systems/sableVenn.js`, `systems/stationContacts.js`, `systems/survivalResults.js`, `ui/progressionReceipts.js`, `ui/station/stationApp.js` |
| `module:sold` | `systems/ships.js` | `runtime/laneSimulationService.js` |
| `module:unequipped` | `systems/shipFitRepair.js`, `systems/ships.js` | `features/kineticCatalysts/runtime.js`, `runtime/laneSimulationService.js`, `systems/ships.js`, `systems/survivalDraft.js`, `systems/world.js`, `ui/station/stationApp.js` |
| `moisture:loss` | `systems/moistureLoss.js` | — |
| `moment:amended` | `systems/momentDetector.js` | — |
| `moment:holyShit` | — | `render/feel.js`, `systems/gamepad.js` |
| `moralMemory:forgive` | — | `systems/moralMemory.js` |
| `moralMemory:news` | — | `systems/moralMemory.js` |
| `moralMemory:offer` | — | `systems/moralMemory.js` |
| `moralMemory:propagate` | — | `systems/moralMemory.js` |
| `moralMemory:remember` | `data/encounters/1211-the-forecastle-vote.js` ×2 | `systems/encounterDirector.js` |
| `moralMemory:settle` | — | `systems/moralMemory.js` |
| `moralMemory:testify` | — | `systems/moralMemory.js` |
| `moralMemory:vengefulReturn` | `systems/e1EncounterRuntime.js` | `systems/aceMemory.js`, `systems/encounterDirector.js` |
| `moralMemory:witness` | — | `systems/moralMemory.js` |
| `moralTrap:choose` | `ui/moralTrapPrompt.js` | `systems/moralTrap.js` |
| `moralTrap:resolved` | `systems/moralTrap.js` | `ui/moralTrapPrompt.js` |
| `moralTrap:revealed` | `systems/moralTrap.js` | `ui/moralTrapPrompt.js` |
| `morrow:launch` | `systems/morrow.js` | — |
| `morrow:met` | `systems/morrow.js` | — |
| `morrow:voice` | `systems/morrow.js` | — |
| `mothlight:identified` | `systems/mothlight.js` | `ui/mothlightPrompt.js` |
| `mothlight:lampReleased` | `systems/mothlight.js` | — |
| `mothlight:phase` | `systems/mothlight.js` | — |
| `namedAce:appeared` | `systems/encounterScripts.js` | `systems/aceMemory.js`, `systems/provenanceLedger.js` |
| `namedAce:defeated` | — | `systems/aceMemory.js`, `systems/provenanceLedger.js` |
| `namedAce:fled` | — | `systems/aceMemory.js`, `systems/encounterDirector.js`, `systems/provenanceLedger.js` |
| `nav:abortRoute` | — | `systems/routeFollower.js` |
| `nav:autopilot` | `systems/flightV3.js` ×3, `systems/missions.js` ×2, `systems/world.js` | `systems/routeFollower.js`, `ui/input.js` |
| `nav:engageRoute` | `systems/routeFollower.js` | `systems/routeFollower.js` |
| `nav:flyToBerth` | `ui/chart/chartScreen.js` | `ui/input.js` |
| `nav:routeBrake` | — | `audio/audioSystem.js` |
| `nav:waypoint` | `features/industrialDisasters/runtime.js`, `save/saveSystem.js`, `systems/claims.js` ×2, `systems/encounterDirector.js` ×2, `systems/missionObjectiveOps.js` ×2, `systems/missionStoryOps.js`, `systems/missions.js` ×5, `systems/onboarding.js` ×2, `systems/world.js`, `ui/market/tradeLogic.js` | `render/authoredMotion.js` |
| `navigation:cleared` | — | `ui/hud.js` |
| `navigation:waypoint` | — | `ui/hud.js` |
| `nemesis:actChanged` | — | `ui/nemesisComms.js` |
| `nemesis:announced` | — | `systems/nemesisSignals.js`, `ui/nemesisComms.js` |
| `nemesis:encounterEnded` | — | `nemesis/encounterHost.js`, `ui/nemesisComms.js` |
| `nemesis:encounterRejected` | `nemesis/encounterHost.js` | `systems/nemesis.js` |
| `nemesis:encounterRequested` | — | `nemesis/encounterHost.js` |
| `nemesis:encounterStarted` | `nemesis/encounterHost.js` | `systems/nemesis.js` |
| `nemesis:engaged` | — | `ui/nemesisComms.js` |
| `nemesis:escaped` | `nemesis/encounterHost.js` | `systems/nemesis.js` |
| `nemesis:observation` | — | `systems/nemesis.js` |
| `nemesis:requestCancelled` | — | `nemesis/encounterHost.js`, `ui/nemesisComms.js` |
| `nemesis:resolved` | — | `systems/nemesisSignals.js` |
| `nemesis:spare` | `ui/nemesisComms.js` | `systems/nemesis.js` |
| `nemesis:surrenderOffered` | — | `systems/nemesisSignals.js`, `ui/nemesisComms.js` |
| `nemesis:voice` | — | `systems/nemesisSignals.js`, `ui/nemesisComms.js` |
| `nest:waspsLaunched` | `data/encounters/705-the-nest.js` | — |
| `news:headline` | `systems/aftermathWrecks.js` ×2, `systems/e1EncounterRuntime.js`, `systems/lastShift.js`, `systems/nemesisSignals.js`, `systems/presentationOrchestrator.js`, `systems/trafficCausalChainOps.js`, `systems/trafficRecoveryOps.js`, `ui/marketNews.js` | — |
| `news:publish` | `data/encounters/1311-eris-last-pod.js` ×2, `data/encounters/362-the-salvage-watch.js` ×3, `data/encounters/365-the-grandee.js` ×3, `data/encounters/367-the-salvage-tail.js` ×3, `systems/aftermathWrecks.js` ×2, `systems/blindWelderRuntime.js`, `systems/choirReliefBerth.js` ×2, `systems/claims.js` ×4, `systems/crSituationKit.js`, `systems/driftAuctionRuntime.js` ×3, `systems/eighthBellRuntime.js`, `systems/factions.js` ×2, `systems/glueMeetMassRuntime.js`, `systems/heliosClaimOpening.js` ×2, `systems/impoundGrudge.js`, `systems/impoundLot.js`, `systems/memorialThief.js`, `systems/npcJobsRuntime.js`, `systems/presentationOrchestrator.js`, `systems/runawayKilnRuntime.js` ×2, `systems/special500Director.js`, `systems/special500Spectacle.js`, `systems/trafficCausalChainOps.js`, `systems/trafficJobOps.js`, `systems/uniqueWrecks.js` ×3, `systems/world.js` ×2, `systems/worldClock.js`, `systems/worldPressure.js`, `ui/watchlistHud.js` | `ui/marketNews.js` |
| `news:render` | `ui/hud.js` | `ui/marketNews.js` |
| `npc:hailed` | `systems/barkDirector.js` ×2 | `render/authoredMotion.js` |
| `npcJobs:towAssistComplete` | `systems/npcJobsRuntime.js` | `systems/scanner.js`, `systems/towlineTable.js` |
| `npcJobs:towAssistLost` | `systems/npcJobsRuntime.js` ×3 | `systems/missions.js`, `systems/scanner.js`, `systems/towlineTable.js` |
| `npcjobs:approach` | — | `features/breakwaterSpur/runtime.js` |
| `npcjobs:arrived` | — | `features/breakwaterSpur/runtime.js` |
| `npcjobs:closeCall` | `systems/npcJobsRuntime.js` | — |
| `npcjobs:complete` | — | `features/breakwaterSpur/runtime.js`, `features/cinderglassJob/runtime.js`, `systems/traffic.js`, `systems/uniqueWrecks.js` |
| `npcjobs:crewResponse` | `systems/npcJobsRuntime.js` | `systems/tacticalAI.js` |
| `npcjobs:cycle` | — | `systems/traffic.js` ×2 |
| `npcjobs:depart` | — | `features/breakwaterSpur/runtime.js` |
| `npcjobs:distress` | `systems/npcJobsRuntime.js` | `systems/traffic.js` |
| `npcjobs:errand` | `systems/laneErrands.js` | — |
| `npcjobs:hold` | — | `systems/traffic.js` |
| `npcjobs:load` | — | `features/breakwaterSpur/runtime.js`, `systems/traffic.js` |
| `npcjobs:loadEmpty` | `systems/npcJobsRuntime.js` ×2 | `systems/barkDirector.js` |
| `npcjobs:lotClaimed` | `systems/npcJobsRuntime.js` | `ui/station/barContacts.js` |
| `npcjobs:lotPosted` | `systems/npcJobsRuntime.js` | `ui/station/barContacts.js` |
| `npcjobs:lotReplaced` | `systems/npcJobsRuntime.js` | — |
| `npcjobs:minerRelocated` | `systems/npcJobsRuntime.js` | `render/authoredMotion.js`, `systems/barkDirector.js`, `ui/marketNews.js` |
| `npcjobs:oncallTenderRetired` | `systems/npcJobsRuntime.js` | — |
| `npcjobs:resumed` | `systems/npcJobsRuntime.js` | — |
| `npcjobs:surveyMarked` | `systems/npcJobsRuntime.js` | — |
| `npcjobs:threatened` | `systems/npcJobsRuntime.js` | `render/npcJobSignatureVfx.js` |
| `npcjobs:unload` | — | `features/breakwaterSpur/runtime.js`, `systems/traffic.js` |
| `npcjobs:work` | — | `systems/traffic.js`, `systems/uniqueWrecks.js` |
| `npcjobs:yardDispatch` | `systems/npcJobsRuntime.js` | `systems/stationSideEventDirector.js` |
| `npcjobs:yardDispatchDone` | `systems/npcJobsRuntime.js` | — |
| `occupation:delivered` | `systems/scavengerOccupationSwitch.js` | — |
| `occupation:licensed` | `systems/scavengerOccupationSwitch.js` | — |
| `occupation:lost` | `systems/scavengerOccupationSwitch.js` ×2 | — |
| `occupation:recommissioned` | `systems/scavengerOccupationSwitch.js` | — |
| `occupation:settled` | `systems/scavengerOccupationSwitch.js` | — |
| `occupation:switched` | `systems/scavengerOccupationSwitch.js` | — |
| `onboarding:rangePrompt` | `systems/onboarding.js` ×3 | — |
| `onboarding:rosterPrewarm` | `systems/onboarding.js` | `render/renderer.js` |
| `onboarding:swingClinic` | `systems/onboarding.js` | — |
| `optic:beamContact` | `systems/combat.js` | `systems/weapons.js` |
| `optic:contact` | `systems/weapons.js` ×2 | `audio/audioSystem.js` |
| `optic:rekindled` | — | `audio/audioSystem.js` |
| `orrinWitness:ensureEvidence` | `systems/story.js` | `systems/world.js` |
| `orrinWitness:evidenceEnsured` | `systems/world.js` | `systems/story.js` |
| `orrinWitness:evidenceRecovered` | `systems/story.js` | — |
| `orrinWitness:submitted` | `systems/story.js` | `systems/stationContacts.js` |
| `pallas:shift` | `systems/pallasWorkLoop.js` | — |
| `pallasHiddenCache:choose` | `ui/recoveryEncounterPrompt.js` | `systems/world.js` |
| `pallasHiddenCache:decisionReady` | `systems/worldCacheRecovery.js` | `ui/recoveryEncounterPrompt.js` |
| `pallasHiddenCache:resolved` | — | `ui/recoveryEncounterPrompt.js` |
| `palletJack:drop` | `ui/palletJackPrompt.js` | `systems/palletJack.js` |
| `palletJack:lost` | `systems/palletJack.js` | — |
| `palletJack:offer` | `systems/palletJack.js` | `ui/palletJackPrompt.js` |
| `palletJack:phase` | `systems/palletJack.js` | — |
| `palletJack:released` | `systems/palletJack.js` | — |
| `palletJack:trail` | `ui/palletJackPrompt.js` | `systems/palletJack.js` |
| `patrol:proximity` | `systems/encounterScripts.js`, `systems/faction_verge.js` | `systems/economy.js`, `systems/moralTrap.js` |
| `patrolBait:cleared` | `systems/patrolBait.js` | — |
| `patrolBait:opened` | `systems/patrolBait.js` | — |
| `patrolBait:voice` | `systems/patrolBait.js` | — |
| `pds:intercept` | `systems/countermeasures.js` | `audio/audioSystem.js` |
| `physics:authorityStalled` | — | `ui/toasts.js` |
| `physics:contactsCompleted` | — | `systems/collisionConsequences.js`, `systems/survivalArena.js` |
| `physics:floorLanding` | `core/physics.js` | `audio/audioSystem.js`, `render/floorMarks.js`, `render/vfx.js`, `systems/survivalArena.js` |
| `physics:impact` | `core/physics.js` ×2 | `ai/playerAwareness.js`, `audio/audioSystem.js`, `combat/kernel.js`, `features/breakwaterSpur/runtime.js`, `features/counterweightCircuit/physical.js`, `features/industrialDisasters/physicalSite.js`, `features/kineticCatalysts/runtime.js`, `features/rigWorkshop/cargoImpact.js`, `gallery/orbital/system.js`, `missions/racingOpponents.js`, `render/asteroidMotionPresentation.js`, `render/feel.js`, `render/floorMarks.js`, `render/shipMicroMotion.js`, `render/vfx.js`, `sports/kineticLeague/live.js`, `systems/aftermathWrecks.js`, `systems/asteroidSites.js`, `systems/bandRadio.js`, `systems/barkDirector.js`, `systems/bellhop.js`, `systems/bracket.js`, `systems/capitalBossEncounters.js` ×2, `systems/collisionConsequences.js`, `systems/combat.js`, `systems/encounterDirector.js`, `systems/environmentMaterials.js`, `systems/environmentalMachinery.js`, `systems/fields.js`, `systems/flightV3.js`, `systems/fragileCargo.js`, `systems/gamepad.js`, `systems/gyreSnare.js`, `systems/haul.js`, `systems/heistFacilities.js`, `systems/heroManeuvers.js`, `systems/ilexArk.js`, `systems/impulseCharges.js`, `systems/lootShards.js`, `systems/masslineImpactDamage.js`, `systems/masslineImpacts.js`, `systems/missions.js`, `systems/npcJobsRuntime.js`, `systems/plants/busDoesntMove.js`, `systems/plants/doorstop.js`, `systems/plants/ducklings.js`, `systems/plants/oneYank.js`, `systems/plants/otherSide.js`, `systems/plants/pl263LessonAlongside.js`, `systems/plants/radioObserver.js`, `systems/plants/radioObserverMercy.js`, `systems/plants/snaggedPod.js`, `systems/plants/sweepingLine.js`, `systems/reactiveMatter.js`, `systems/redKite.js`, `systems/roadRage.js` ×2, `systems/ruckus.js`, `systems/ruud.js`, `systems/ships.js`, `systems/struckBellRuntime.js`, `systems/survivalArena.js`, `systems/survivalResults.js`, `systems/swarmArena.js`, `systems/swarmBossTricks.js`, `systems/swarmCardTricks.js`, `systems/swarmCourseTwists.js`, `systems/swarmDrops.js`, `systems/vesper.js`, `systems/volatileExposure.js`, `systems/weapons.js`, `systems/yardSlag.js`, `testing/motionScenarios.js`, `ui/hud.js` |
| `pickup:collected` | `core/physics.js`, `systems/combat.js`, `systems/mining.js` ×2, `systems/uniqueWrecks.js` | `audio/audioSystem.js`, `render/renderer.js`, `render/vfx.js`, `systems/cargo.js`, `systems/combat.js`, `systems/economy.js`, `systems/encounterDirector.js`, `systems/faction_meridian.js`, `systems/furnaceIntake.js`, `systems/kilnback.js`, `systems/lawSecurity.js`, `systems/mining.js`, `systems/missions.js`, `systems/onboarding.js`, `systems/palletJack.js`, `systems/plants/busDoesntMove.js`, `systems/plants/litter.js`, `systems/plants/pl257GutterRun.js`, `systems/plants/pl266SomebodysSpare.js`, `systems/plants/radioObserverMercy.js`, `systems/plants/snaggedPod.js`, `systems/presentationOrchestrator.js`, `systems/scramblePlant.js`, `systems/swarmDrops.js`, `systems/swarmEvents.js`, `systems/swarmFloor.js`, `systems/swarmSupply.js`, `systems/tensionDirector.js`, `systems/tetherGameplay.js`, `systems/traffic.js` ×6, `systems/wexTicket.js`, `systems/world.js` ×4, `ui/floatingText.js`, `ui/hud.js`, `ui/swarmTeaching.js` |
| `pilot:comboDetonated` | `systems/fields.js` | — |
| `pilot:levelUp` | — | `render/vfx.js` |
| `pilot:nodeRequested` | — | `systems/runSession.js` |
| `pilot:nodeTaken` | — | `render/vfx.js` |
| `pilot:respecRequested` | — | `systems/runSession.js` |
| `pilot:xpEarned` | `world/adventureXp.js` | `systems/runSession.js` |
| `pin:applied` | — | `systems/plants/jobColdSideFurnace.js` |
| `pirateDisengage:surrenderOffer` | — | `ui/pirateParleyPrompt.js` |
| `pirateDisengage:triggered` | `data/encounters/344-opening-hauler-raid.js` | `systems/aceMemory.js`, `systems/combatOutcome.js`, `systems/encounterDirector.js`, `testing/bots/adventureRoute.js` |
| `pirateDisengage:verdict` | `ui/pirateParleyPrompt.js` | `systems/pirateDisengage.js` |
| `pirateDisengage:yieldResolved` | — | `ui/pirateParleyPrompt.js` |
| `pirateParley:choose` | `ui/pirateParleyPrompt.js` | `systems/pirateParley.js` |
| `pirateParley:demand` | `systems/scanner.js` | `ui/pirateParleyPrompt.js`, `ui/sectorLawPresenter.js` |
| `pirateParley:resolved` | — | `systems/combatOutcome.js`, `ui/pirateParleyPrompt.js` |
| `pirateParley:started` | — | `systems/combatOutcome.js` |
| `pirateRumor:counterIntel` | — | `systems/pirateRumor.js` |
| `pirateRumor:headline` | — | `ui/marketNews.js` |
| `pitborn:cullSettled` | `systems/faction_pitborn.js` | — |
| `planet:bandFirst` | `systems/planetRuntime.js` | `systems/onboarding.js` |
| `planet:collector` | `systems/planetRuntime.js` | `audio/audioSystem.js`, `features/kineticCatalysts/runtime.js`, `render/authoredMotion.js`, `systems/onboarding.js` |
| `planet:harvest` | `systems/planetRuntime.js` | `audio/audioSystem.js`, `systems/missions.js` |
| `planet:harvestDenied` | `systems/planetRuntime.js` | `audio/audioSystem.js` |
| `planet:npcHarvest` | `systems/planetRuntime.js` | — |
| `planet:plungeStage` | `systems/planetRuntime.js` ×2 | `audio/audioSystem.js` |
| `planet:recoveryBurn` | `systems/planetRuntime.js` | `audio/audioSystem.js` |
| `planet:registered` | `systems/planetRuntime.js` | — |
| `planet:unregistered` | `systems/planetRuntime.js` | — |
| `plants:stalledStringFlash` | `systems/plants/stalledStringPlant.js` | — |
| `plants:wrongWayStandDown` | `systems/plants/wrongWay.js` | — |
| `player:death` | `systems/combat.js` ×2, `systems/world.js` | `audio/audioSystem.js`, `audio/bandScore.js`, `core/simSnapshot.js`, `features/kineticCatalysts/runtime.js`, `features/stormChase/runtime.js`, `render/feel.js`, `render/floorMarks.js`, `render/shipMicroMotion.js`, `render/timeBeats.js`, `render/vfx.js`, `save/saveSystem.js`, `sim/killcamTape.js`, `systems/aceMemory.js`, `systems/aftermathWrecks.js`, `systems/castNotices.js`, `systems/crew.js`, `systems/encounterDirector.js`, `systems/flightV3.js`, `systems/flybyFocus.js`, `systems/heldShield.js`, `systems/input.js`, `systems/launchTotem.js`, `systems/lawSecurity.js`, `systems/lossLedger.js`, `systems/masslineTelemetry.js`, `systems/missions.js`, `systems/momentDetector.js`, `systems/onboarding.js`, `systems/plants/pl88Crowd.js`, `systems/shieldPylons.js`, `systems/shipjack.js`, `systems/special500DeathBell.js`, `systems/special500ReadEverything.js`, `systems/surrenderRecovery.js`, `systems/survivalResults.js`, `systems/survivalRun.js`, `systems/survivorPod.js`, `systems/telemetry.js`, `systems/tetherGameplay.js`, `systems/world.js`, `systems/yardRaid.js`, `testing/bots/runner.js`, `ui/confirm.js`, `ui/hud.js`, `ui/impoundPayPrompt.js`, `ui/survivalHud.js` |
| `player:docked` | — | `features/rigWorkshop/runtime.js` |
| `player:recoveryFailed` | `systems/combat.js` | `ui/screens/gameOver.js` |
| `player:recoveryRequested` | `ui/screens/gameOver.js` ×2 | `systems/combat.js` |
| `player:respawn` | `systems/combat.js` | `audio/audioSystem.js`, `render/renderer.js`, `render/shipMicroMotion.js`, `save/saveSystem.js` ×2, `sim/killcamTape.js`, `systems/capitalBossEncounters.js`, `systems/flightV3.js`, `systems/input.js`, `systems/missions.js`, `systems/telemetry.js`, `systems/tetherGameplay.js`, `ui/hud.js`, `ui/screens/gameOver.js` |
| `player:scannedByPatrol` | `systems/economy.js` | `render/authoredMotion.js`, `render/vfx.js`, `systems/faction_verge.js`, `systems/lawSecurity.js`, `systems/missions.js` |
| `player:verb` | — | `systems/telemetry.js` |
| `poi:behaviorOutcome` | — | `systems/regionalEcology.js` |
| `poi:discovered` | `data/encounters/1310-tether-memorial-line.js`, `systems/world.js` ×5 | `audio/audioSystem.js`, `systems/encounterDirector.js`, `systems/tensionDirector.js`, `systems/world.js`, `world/adventureXp.js` |
| `poi:identified` | `systems/world.js` ×2 | `systems/encounterDirector.js`, `systems/missions.js`, `systems/v2FlavorRuntime.js`, `systems/world.js` |
| `poi:interact` | — | `systems/livingPoiBehaviors.js` |
| `postEndingReplay:cycleCompleted` | — | `systems/sectorSim.js`, `ui/screens/missionLog.js` |
| `postEndingReplay:route` | `systems/postEndingReplay.js` | `ui/screens/missionLog.js` |
| `presentation:audioCue` | `render/vfx.js`, `systems/presentationAdapters.js` ×2 | — |
| `presentation:cameraCue` | `systems/presentationAdapters.js` | — |
| `presentation:caption` | `audio/audioSystem.js`, `features/breakwaterSpur/presentation.js`, `features/salvageTender/presentation.js`, `systems/asteroidSites.js` ×2, `systems/factionPresence.js` ×5, `systems/presentationAdapters.js`, `systems/shipjack.js`, `systems/story.js` ×2 | `ui/hud.js`, `ui/station/stationArrival.js`, `ui/station/stationLife.js` |
| `presentation:cue` | `data/encounters/8301-the-shelf-drop.js`, `data/encounters/8303-the-blackout-courier.js` ×3, `data/encounters/8305-countersign.js`, `data/encounters/8306-fourth-toll.js` ×2, `features/derelictExpedition/runtime.js`, `systems/aftermathWrecks.js`, `systems/cargo.js`, `systems/planetRuntime.js`, `systems/salvageActions.js` ×2 | `audio/audioSystem.js`, `render/vfx.js` ×3, `systems/presentationAdapters.js` |
| `presentation:cueApplied` | `systems/presentationAdapters.js` | — |
| `presentation:powerOutcome` | `systems/powerVerbs.js` | `render/vfx.js`, `systems/survivalRecords.js` ×2 |
| `presentation:uiCue` | `systems/presentationAdapters.js` ×2 | — |
| `presentation:vfxCue` | `combat/kernel.js`, `data/encounters/1322-the-shadow-ring.js`, `features/towjaw/presentation.js`, `render/feel.js`, `render/shipMicroMotion.js`, `render/vfx.js`, `systems/bombs.js`, `systems/fields.js` ×4, `systems/hullBurst.js` ×5, `systems/massSeed.js` ×4, `systems/masslineThrow.js`, `systems/missions.js` ×2, `systems/planetRuntime.js`, `systems/presentationAdapters.js`, `systems/special500DockLedger.js`, `systems/special500Spectacle.js` ×2, `systems/tumbleStates.js` ×2, `systems/volatileExposure.js` ×2, `systems/weapons.js` ×4 | `render/vfx.js` |
| `projectile:bank` | — | `render/vfx.js` |
| `projectile:bounced` | `systems/weapons.js` | `render/vfx.js`, `systems/survivalResults.js` |
| `projectile:hit` | `core/physics.js` ×2, `data/encounters/705-the-nest.js`, `systems/sectorSim.js` | `audio/audioSystem.js`, `combat/tetherWebs.js`, `render/vfx.js`, `runtime/laneSimulationService.js`, `systems/bombs.js`, `systems/combat.js`, `systems/gamepad.js`, `systems/missions.js`, `systems/mobile/bridge.js`, `systems/tacticalAI.js`, `systems/weapons.js` |
| `projectile:nearMiss` | `core/physics.js` | `audio/audioSystem.js`, `systems/deedRecord.js`, `systems/presentationOrchestrator.js`, `ui/hud.js` |
| `projectile:pierced` | `systems/weapons.js` | `systems/survivalResults.js`, `systems/swarmCardTricks.js` |
| `projectile:ricochet` | — | `render/vfx.js` |
| `projectile:spent` | `systems/weapons.js` | `systems/swarmCardTricks.js` |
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
| `race:armed` | — | `ui/racingHud.js` |
| `race:ended` | `systems/missions.js` | `ui/racingHud.js` |
| `race:launchFailed` | — | `save/saveSystem.js`, `ui/racingHud.js` |
| `race:reset` | — | `systems/missions.js` |
| `race:restart` | `ui/input.js` | `systems/missions.js` |
| `race:restarted` | `systems/missions.js` | `ui/racingHud.js` |
| `race:takedown` | — | `ui/racingHud.js` |
| `race:toggleView` | `ui/input.js` ×2 | `ui/racingHud.js` |
| `range:opened` | `ui/screens/range.js` | `systems/onboarding.js` |
| `ravel:cast` | `systems/ravel.js` | — |
| `ravel:destroyed` | `systems/ravel.js` | — |
| `ravel:hit` | `systems/ravel.js` | — |
| `ravel:pacified` | `systems/ravel.js` | — |
| `ravel:telegraph` | `systems/ravel.js` | — |
| `ravel:unthreaded` | `systems/ravel.js` | — |
| `ravel:voice` | `systems/ravel.js` | — |
| `reach:trophyHung` | `data/encounters/705-the-nest.js` | — |
| `recovery:choose` | `ui/recoveryEncounterPrompt.js` | `systems/recoveryEncounter.js` |
| `recovery:completed` | — | `systems/stationContacts.js`, `ui/recoveryEncounterPrompt.js` |
| `recovery:started` | — | `ui/sectorLawPresenter.js` |
| `recovery:vent` | `ui/recoveryEncounterPrompt.js` | `systems/recoveryEncounter.js` |
| `redKite:aborted` | `systems/redKite.js` | — |
| `redKite:course` | `ui/redKitePrompt.js` | `systems/redKite.js` |
| `redKite:finished` | `systems/redKite.js` | — |
| `redKite:offer` | `systems/redKite.js` | `ui/redKitePrompt.js` |
| `redKite:start` | `ui/redKitePrompt.js` | `systems/redKite.js` |
| `redKite:started` | `systems/redKite.js` | — |
| `regionalEcology:applied` | — | `ui/sectorPostcard.js` |
| `regionalEcology:changed` | — | `ui/sectorPostcard.js` |
| `relic:fitted` | `data/relics.js` | `systems/castNotices.js` |
| `repair:canisterApplied` | `systems/combat.js` | — |
| `rescuedWorker:returned` | `systems/rescuedWorkerReturn.js` | — |
| `research:pointsChanged` | `systems/missionObjectiveOps.js` ×4, `systems/missionStoryOps.js`, `systems/missions.js` ×2 | `ui/alerts.js` |
| `resonance:patrolQueued` | `systems/encounterDirector.js` | — |
| `resonance:scanCompleted` | `systems/scanner.js` | `systems/encounterDirector.js` |
| `rhythm:phase` | `systems/encounterDirector.js` | `systems/telemetry.js` |
| `rigWorkshop:changed` | `features/rigWorkshop/runtime.js` | — |
| `rigWorkshop:choose` | — | `features/rigWorkshop/runtime.js` |
| `rigWorkshop:delivered` | `features/rigWorkshop/jobs.js` | — |
| `rigWorkshop:edited` | — | `features/rigWorkshop/runtime.js` |
| `rigWorkshop:failed` | — | `features/rigWorkshop/runtime.js` |
| `rigWorkshop:feedback` | `features/rigWorkshop/runtime.js` | `features/rigWorkshop/presentation.js` |
| `rigWorkshop:jointBroken` | — | `features/rigWorkshop/runtime.js` |
| `rigWorkshop:prompt` | `features/rigWorkshop/runtime.js` | `features/rigWorkshop/presentation.js`, `features/rigWorkshop/view.js` |
| `rigWorkshop:promptClosed` | `features/rigWorkshop/runtime.js` | `features/rigWorkshop/presentation.js` |
| `rigWorkshop:strain` | — | `features/rigWorkshop/runtime.js` |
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
| `run:awarded` | — | `runtime/laneSimulationService.js`, `systems/survivalResults.js`, `systems/survivalRun.js`, `systems/swarmFloor.js`, `ui/floatingText.js`, `ui/survivalHud.js`, `ui/swarmJuiceHud.js` |
| `run:beginRequested` | `ui/sandbox/sandboxSetup.js` ×2 | `systems/runSession.js` |
| `run:breathEndRequested` | — | `systems/survivalRun.js` |
| `run:circuitChoiceApplied` | — | `systems/survivalDraft.js` |
| `run:circuitChoiceRequested` | — | `systems/survivalRun.js` |
| `run:comboSeen` | `systems/swarmCardTricks.js` ×2 | `systems/swarmJuice.js` |
| `run:draftOffered` | — | `ui/pilotCards.js` |
| `run:draftPickRejected` | — | `ui/screens/crucibleDraft.js` |
| `run:draftPickRequested` | `ui/screens/crucibleDraft.js` | `systems/survivalDraft.js` |
| `run:draftRerollRequested` | — | `systems/survivalDraft.js` |
| `run:draftResolved` | — | `core/hitchRecorder.js`, `systems/castNotices.js`, `systems/survivalAnnounce.js`, `systems/survivalRun.js`, `ui/freightTalk.js` |
| `run:endRequested` | `save/saveSystem.js` | `systems/runSession.js` |
| `run:ended` | — | `audio/audioSystem.js`, `audio/bandScore.js`, `core/hitchRecorder.js`, `render/feel.js`, `render/renderer.js` ×2, `systems/capitalBossEncounters.js`, `systems/combat.js` ×2, `systems/fields.js`, `systems/gyreSnare.js`, `systems/mines.js`, `systems/survivalAnnounce.js`, `systems/survivalArena.js`, `systems/survivalDraft.js`, `systems/survivalResults.js`, `systems/survivalRun.js`, `systems/survivalWave.js`, `systems/swarmArena.js`, `systems/swarmBossTricks.js`, `systems/swarmChain.js`, `systems/swarmCourseTwists.js`, `systems/swarmDares.js`, `systems/swarmDrops.js`, `systems/swarmElites.js`, `systems/swarmEvents.js`, `systems/swarmFortify.js`, `systems/swarmJuice.js`, `systems/swarmLegendaries.js`, `systems/swarmSupply.js`, `ui/capitalBossOverlayMount.js`, `ui/contextWheel.js`, `ui/hud.js` ×3, `ui/loadingPresenter.js`, `ui/pilotCards.js`, `ui/stuntCallout.js`, `ui/survivalHud.js`, `ui/swarmJuiceHud.js`, `ui/swarmTeaching.js` |
| `run:extractionRequested` | `systems/survivalExtraction.js` | `systems/survivalRun.js` |
| `run:launchDarkRequested` | — | `systems/runSession.js` |
| `run:levelUp` | — | `audio/bandScore.js`, `ui/survivalHud.js` |
| `run:loadoutReady` | `ui/sandbox/sandboxSetup.js` | `systems/ships.js`, `systems/survivalRun.js`, `systems/swarmSupply.js`, `systems/world.js` |
| `run:modifierChosen` | — | `systems/survivalRun.js` |
| `run:modifierRecordRequested` | `ui/sandbox/sandboxSetup.js` | `systems/runSession.js` |
| `run:objectiveKill` | — | `ui/swarmJuiceHud.js` |
| `run:openingLessonReleased` | — | `systems/survivalAnnounce.js`, `systems/survivalArena.js`, `systems/swarmArena.js` |
| `run:openingPrepareRequested` | `ui/sandbox/sandboxSetup.js` | `systems/survivalRun.js` |
| `run:pilotCardChosen` | — | `systems/survivalRecords.js`, `systems/swarmDares.js` |
| `run:pilotCardRejected` | — | `ui/pilotCards.js` |
| `run:pilotCardRequested` | — | `systems/runSession.js` |
| `run:pilotOffered` | — | `audio/audioSystem.js` |
| `run:pilotRerollRejected` | — | `ui/pilotCards.js` |
| `run:pilotRerollRequested` | — | `systems/runSession.js` |
| `run:primitiveRanked` | — | `systems/swarmJuice.js` |
| `run:refitChanged` | — | `ui/screens/crucibleDraft.js` |
| `run:refitCloseRequested` | `ui/screens/crucibleDraft.js` ×2 | `systems/survivalDraft.js` |
| `run:refitClosed` | — | `systems/survivalRun.js` |
| `run:refitFitRequested` | — | `systems/survivalDraft.js` |
| `run:refitSellRequested` | — | `systems/survivalDraft.js` |
| `run:refitStripRequested` | — | `systems/survivalDraft.js` |
| `run:resultsReady` | — | `systems/achievements.js`, `ui/capitalBossOverlayMount.js`, `ui/hud.js` ×2, `ui/stuntCallout.js`, `ui/swarmTeaching.js`, `ui/uiRoot.js` |
| `run:retireRequested` | — | `systems/runSession.js` |
| `run:roleProblemStamped` | `systems/survivalSwarm.js` | — |
| `run:shopPurchased` | — | `ui/screens/crucibleDraft.js` |
| `run:spendRejected` | — | `runtime/laneSimulationService.js`, `systems/survivalDraft.js`, `systems/swarmFloor.js`, `ui/screens/crucibleDraft.js` |
| `run:spendRequested` | `systems/swarmCourseTwists.js` | `systems/runSession.js` |
| `run:spent` | — | `runtime/laneSimulationService.js`, `systems/survivalDraft.js`, `systems/swarmFloor.js` |
| `run:starRequested` | — | `systems/runSession.js` |
| `run:started` | — | `audio/audioSystem.js`, `audio/bandScore.js`, `render/feel.js`, `render/shipMicroMotion.js`, `render/vfx.js`, `runtime/entityVitals.js`, `save/saveSystem.js`, `sim/killcamTape.js`, `systems/achievements.js`, `systems/combatOutcome.js`, `systems/momentDetector.js`, `systems/plants/pl70HadEnough.js`, `systems/survivalAnnounce.js`, `systems/survivalRecords.js`, `systems/survivalResults.js`, `systems/survivalRun.js`, `systems/swarmArena.js`, `systems/swarmBossTricks.js`, `systems/swarmChain.js`, `systems/swarmCourseTwists.js`, `systems/swarmDares.js`, `systems/swarmDrops.js`, `systems/swarmElites.js`, `systems/swarmEvents.js`, `systems/swarmFortify.js`, `systems/swarmJuice.js`, `systems/swarmLegendaries.js`, `systems/swarmSupply.js`, `systems/travelLanes.js`, `ui/alerts.js`, `ui/contextWheel.js`, `ui/freightTalk.js`, `ui/masslineHud.js`, `ui/pilotCards.js`, `ui/screens/crucible.js`, `ui/survivalHud.js`, `ui/swarmJuiceHud.js`, `ui/swarmTeaching.js`, `ui/uiRoot.js` |
| `run:swarmDeepContinued` | — | `systems/survivalResults.js`, `ui/uiRoot.js` |
| `run:swarmDeepRequested` | `ui/screens/crucible.js` ×2 | `systems/survivalRun.js` |
| `run:threatRequested` | — | `systems/runSession.js` |
| `run:transitionRequested` | `systems/survivalRun.js` | `systems/runSession.js` |
| `run:transitioned` | — | `audio/bandScore.js`, `core/hitchRecorder.js`, `systems/combat.js` ×2, `systems/fields.js`, `systems/mines.js`, `systems/runSession.js`, `systems/survivalAnnounce.js`, `systems/survivalDraft.js`, `systems/survivalResults.js`, `systems/survivalRun.js`, `systems/survivalWave.js`, `systems/swarmCourseTwists.js`, `systems/swarmSupply.js` |
| `run:waveCleared` | `runtime/laneSimulationService.js` | `render/renderer.js`, `systems/achievements.js`, `systems/fields.js`, `systems/mines.js`, `systems/survivalAnnounce.js`, `systems/survivalArena.js`, `systems/survivalResults.js`, `systems/swarmBossTricks.js`, `systems/swarmCourseTwists.js`, `systems/swarmEvents.js`, `systems/swarmLegendaries.js`, `systems/telemetry.js`, `testing/bots/runner.js` |
| `run:waveIntroComplete` | — | `systems/survivalRun.js` |
| `run:waveMaterialized` | — | `systems/capitalBossEncounters.js`, `systems/survivalAnnounce.js` |
| `run:wavePlanFailed` | — | `systems/survivalResults.js` |
| `run:wavePlanned` | — | `render/renderer.js` ×2, `systems/capitalBossEncounters.js`, `systems/combat.js` ×2, `systems/survivalAnnounce.js`, `systems/survivalArena.js`, `systems/survivalWave.js`, `systems/swarmArena.js`, `systems/swarmBossTricks.js`, `systems/swarmCourseTwists.js`, `systems/swarmFortify.js`, `systems/swarmJuice.js`, `systems/telemetry.js`, `systems/tetherGameplay.js`, `ui/alerts.js`, `ui/survivalHud.js` |
| `run:waveProgress` | — | `audio/bandScore.js`, `render/renderer.js`, `ui/survivalHud.js` |
| `run:waveStarted` | — | `audio/bandScore.js`, `systems/survivalAnnounce.js`, `systems/survivalRecords.js`, `systems/survivalResults.js`, `systems/survivalWave.js`, `systems/swarmArena.js`, `systems/swarmBossTricks.js`, `systems/swarmCourseTwists.js`, `systems/swarmEvents.js`, `systems/swarmJuice.js`, `ui/floatingText.js`, `ui/screens/pause.js`, `ui/swarmTeaching.js` |
| `ruud:cut` | `systems/ruud.js` | — |
| `ruud:spared` | `systems/ruud.js` | — |
| `ruud:stamp` | `systems/ruud.js` | — |
| `ruud:voice` | `systems/ruud.js` ×2 | — |
| `sable:demonstrated` | `ui/station/screens/shipworks.js` | `systems/sableVenn.js` |
| `salvage:actionRead` | `systems/salvageActions.js` | — |
| `salvage:bayCashedIn` | `systems/cargo.js` | `systems/onboarding.js` |
| `salvage:changed` | `systems/cargo.js` ×2 | `systems/onboarding.js`, `ui/cargoBag.js` |
| `salvage:claimJumped` | `systems/mining.js` | `systems/missions.js`, `systems/provenanceLedger.js` |
| `salvage:communicatorFound` | `systems/salvage.js` | `systems/encounterDirector.js`, `systems/story.js`, `ui/wreckChoicePrompt.js` |
| `salvage:completed` | `systems/gravedigger.js`, `systems/haul.js`, `systems/mining.js` ×2, `systems/rookBooth.js`, `systems/yardWinch.js` | `features/salvageOutfits/index.js`, `render/vfx.js`, `systems/aftermathWrecks.js`, `systems/gravedigger.js`, `systems/lastShift.js`, `systems/lawSecurity.js`, `systems/livingPoiBehaviors.js`, `systems/missions.js` ×2, `systems/recoveryEncounter.js`, `systems/story.js`, `systems/uniqueWrecks.js`, `systems/world.js`, `systems/worldPressure.js` |
| `salvage:cookerFlight` | `systems/salvageActions.js` | — |
| `salvage:coreDetonated` | `systems/salvageActions.js` | — |
| `salvage:coreEjected` | `systems/salvageActions.js` | `render/authoredMotion.js` |
| `salvage:cutComplete` | `systems/mining.js` | `audio/audioSystem.js`, `render/authoredMotion.js`, `render/vfx.js` |
| `salvage:fieldVulture` | `systems/e1EncounterRuntime.js` | `systems/salvage.js` |
| `salvage:npcExtraction` | `systems/trafficRoleOps.js` | `render/authoredMotion.js` |
| `salvage:npcUnload` | `features/salvageOutfits/physical.js`, `systems/trafficCausalChainOps.js` | `systems/economy.js` |
| `salvage:placed` | `systems/salvage.js` | `systems/lossInvestigation.js`, `systems/npcJobsRuntime.js`, `systems/recoveryEncounter.js`, `systems/survivorPod.js` |
| `salvage:reactorBurst` | `systems/salvageActions.js` | `systems/recoveryEncounter.js` |
| `salvage:reactorTowedClear` | `systems/salvageActions.js` | `systems/recoveryEncounter.js`, `systems/salvage.js` |
| `salvage:reactorVented` | `systems/salvageActions.js` | `systems/recoveryEncounter.js` |
| `salvage:sortDelivered` | `systems/salvage.js` | — |
| `salvage:sortImpact` | `systems/salvage.js` | — |
| `salvage:sortLost` | `systems/salvage.js` | — |
| `salvage:sortSeparated` | `systems/salvage.js` | — |
| `salvage:ventReactor` | — | `systems/salvageActions.js` |
| `salvageOutfits:agreement` | `features/salvageOutfits/index.js` ×2 | — |
| `salvageOutfits:choose` | `features/salvageOutfits/presentation.js` | `features/salvageOutfits/index.js` |
| `salvageOutfits:completed` | `features/salvageOutfits/index.js` | — |
| `salvageOutfits:delivered` | `features/salvageOutfits/index.js` | — |
| `salvageOutfits:mistake` | `features/salvageOutfits/index.js` | — |
| `salvageOutfits:offer` | `features/salvageOutfits/index.js` ×3 | `features/salvageOutfits/presentation.js` |
| `salvageOutfits:offerClosed` | `features/salvageOutfits/index.js` | `features/salvageOutfits/presentation.js` |
| `salvageOutfits:radio` | `features/salvageOutfits/index.js` | `features/salvageOutfits/presentation.js` |
| `salvageTender:action` | `features/salvageTender/prompts.js` | `features/salvageTender/runtime.js` |
| `salvageTender:close` | `features/salvageTender/runtime.js` | — |
| `salvageTender:cue` | `features/salvageTender/runtime.js` | `features/salvageTender/presentation.js` |
| `salvageTender:disabled` | `features/salvageTender/physical.js` | `features/salvageTender/runtime.js` |
| `salvageTender:discovered` | `features/salvageTender/runtime.js` | — |
| `salvageTender:inspect` | — | `features/salvageTender/runtime.js` |
| `salvageTender:offer` | `features/salvageTender/runtime.js` | `features/proExperiencesBrowser.js`, `features/salvageTender/prompts.js` |
| `salvageTender:podPatched` | `features/salvageTender/physical.js` | — |
| `salvageTender:rackReleased` | `features/salvageTender/physical.js` | `features/salvageTender/runtime.js` |
| `salvageTender:reset` | `features/salvageTender/runtime.js` ×2 | — |
| `salvageWatch:repairWork` | `data/encounters/362-the-salvage-watch.js` | — |
| `save:backup` | `save/saveSystem.js` | `ui/screens/saveLoad.js` |
| `save:completed` | `save/saveSystem.js` | `core/gameStartRecovery.js`, `save/storageHealth.js` ×2, `ui/screens/saveLoad.js`, `ui/toasts.js`, `ui/uiRoot.js` |
| `save:deleted` | `runtime/laneSystemFacades.js`, `save/saveSystem.js` ×2 | `core/gameStartRecovery.js`, `ui/screens/saveLoad.js` |
| `save:dirty` | `features/industrialDisasters/runtime.js`, `features/shipbreakingYard/runtime.js` ×3, `shipjack/fleetOperations.js` ×3, `systems/ruckus.js`, `systems/shipjack.js` | `save/saveSystem.js` |
| `save:durabilitySettled` | `runtime/laneSimulationService.js` ×6 | `runtime/laneSystemFacades.js` |
| `save:envelopePrepared` | `save/saveSystem.js` | `main.js`, `render/renderer.js`, `ui/loadingPresenter.js` |
| `save:error` | `main.js` ×3, `runtime/laneSimulationService.js` ×3, `save/saveSystem.js` ×25, `ui/screens/saveLoad.js` | `audio/commissionCues.js`, `core/gameStartRecovery.js` ×2, `features/convoyRaid/runtime.js`, `features/counterweightCircuit/runtime.js`, `features/derelictExpedition/runtime.js`, `features/stormChase/runtime.js`, `systems/achievements.js`, `systems/aftermathWrecks.js`, `systems/asteroidSites.js`, `systems/automation.js`, `systems/chronicler.js`, `systems/encounterDirector.js`, `systems/faction_understory.js`, `systems/special500Confessional.js`, `systems/survivorPod.js`, `systems/tensionDirector.js`, `systems/traffic.js`, `ui/loadingPresenter.js`, `ui/screenManager.js`, `ui/screens/mainMenu.js` ×2, `ui/screens/saveLoad.js` ×2, `ui/uiDoors.js`, `ui/uiRoot.js` |
| `save:exportRecovery` | `save/saveSystem.js` | `ui/toasts.js` |
| `save:failed` | `save/saveSystem.js` | — |
| `save:loaded` | `runtime/simWorkerChannel.js` ×2, `save/saveSystem.js` | `audio/audioSystem.js`, `audio/bombAudio.js`, `audio/commissionCues.js`, `audio/fieldAudio.js`, `careers/ladders/haulerLadderFsm.js`, `careers/ladders/prospectorLadderFsm.js`, `careers/origins/careerOrigins.js`, `combat/kernel.js`, `combat/tetherWebs.js`, `core/coreSystem.js`, `core/physics.js`, `features/breakwaterSpur/runtime.js`, `features/cinderglassJob/runtime.js`, `features/convoyRaid/runtime.js`, `features/counterweightCircuit/runtime.js`, `features/derelictExpedition/runtime.js`, `features/industrialDisasters/presentation.js`, `features/industrialDisasters/runtime.js`, `features/kineticCatalysts/runtime.js`, `features/rigWorkshop/runtime.js`, `features/salvageOutfits/index.js`, `features/salvageOutfits/physical.js`, `features/salvageTender/runtime.js`, `features/shipbreakingYard/runtime.js`, `features/stormChase/runtime.js`, `features/towjaw/runtime.js`, `main.js`, `missions/adventureSpeedSetPieces.js`, `missions/blackFlagMissions.js`, `nemesis/encounterHost.js`, `render/feel.js`, `render/renderer.js` ×3, `render/shipMicroMotion.js`, `render/vfx.js` ×2, `render/vfx/hazardArcVfx.js`, `render/vfx/hazardFireVfx.js`, `render/vfx/hazardRadiationVfx.js`, `render/vfx/hazardShieldBellVfx.js`, `render/vfx/launchTotemVfx.js`, `runtime/entityVitals.js`, `runtime/laneSimulationService.js` ×2, `save/saveSystem.js` ×2, `sim/killcamTape.js`, `systems/aceMemory.js`, `systems/aftermathWrecks.js`, `systems/aiEncounter.js`, `systems/asteroidFormations.js`, `systems/asteroidSites.js` ×2, `systems/autoTargetAssist.js`, `systems/automation.js`, `systems/beacons.js`, `systems/bellhop.js`, `systems/bombs.js`, `systems/borrowedSun.js`, `systems/borrowedVoice.js`, `systems/bouncer.js`, `systems/bracket.js`, `systems/capitalBossEncounters.js` ×2, `systems/careerContracts.js`, `systems/cargo.js`, `systems/chronicler.js`, `systems/claims.js`, `systems/coldburnRey.js`, `systems/collisionConsequences.js`, `systems/combat.js` ×2, `systems/combatOutcome.js`, `systems/contractClauses.js`, `systems/countermeasures.js`, `systems/difficultyDirector.js`, `systems/dockingCorridor.js`, `systems/economy.js`, `systems/economyContracts.js`, `systems/encounterDirector.js`, `systems/environmentalMachinery.js`, `systems/factionPresence.js` ×2, `systems/faction_archive.js`, `systems/faction_frontier.js`, `systems/faction_helix.js`, `systems/faction_meridian.js`, `systems/faction_pitborn.js`, `systems/faction_understory.js`, `systems/faction_vael.js`, `systems/faction_verge.js`, `systems/fields.js`, `systems/flightV3.js`, `systems/flybyFocus.js`, `systems/furnaceIntake.js`, `systems/gateControlDirector.js`, `systems/gateThreeWeir.js`, `systems/gravedigger.js`, `systems/gyreSnare.js`, `systems/hazardTotems.js`, `systems/heat.js`, `systems/heistFacilities.js`, `systems/heldShield.js`, `systems/holdfast.js`, `systems/ilexArk.js`, `systems/impoundGrudge.js`, `systems/impoundLot.js`, `systems/impulseCharges.js`, `systems/kesslerScale.js`, `systems/kilnback.js`, `systems/lamplighter.js`, `systems/lastArgument.js`, `systems/lastShift.js`, `systems/latchNine.js`, `systems/launchTotem.js`, `systems/lawSecurity.js`, `systems/lineProgression.js`, `systems/longBerth.js`, `systems/lossInvestigation.js`, `systems/massSeed.js` ×2, `systems/masslineSnares.js`, `systems/masslineTelemetry.js`, `systems/mines.js`, `systems/mining.js` ×2, `systems/missions.js`, `systems/momentDetector.js`, `systems/mop.js`, `systems/mothlight.js`, `systems/nemesis.js`, `systems/npcJobsRuntime.js` ×4, `systems/onboarding.js` ×2, `systems/palletJack.js`, `systems/pirateDisguise.js`, `systems/planetRuntime.js`, `systems/plants/busDoesntMove.js`, `systems/plants/deadLane.js`, `systems/plants/doorstop.js`, `systems/plants/farBerth.js`, `systems/plants/mooringAlarms.js`, `systems/plants/oneYank.js`, `systems/plants/orphanWreck.js`, `systems/plants/otherSide.js`, `systems/plants/pl257GutterRun.js`, `systems/plants/pl263LessonAlongside.js`, `systems/plants/pl265Umbrella.js`, `systems/plants/pl266SomebodysSpare.js`, `systems/plants/pl268WakeGift.js`, `systems/plants/snaggedPod.js`, `systems/plants/someonesCourse.js`, `systems/plants/theOtherName.js`, `systems/plants/twoNames.js`, `systems/plants/yourWake.js`, `systems/pointerBond.js`, `systems/postEndingReplay.js`, `systems/practiceYard.js`, `systems/presentationAdapters.js`, `systems/presentationOrchestrator.js`, `systems/quill.js`, `systems/receipt.js`, `systems/redKite.js`, `systems/rookBooth.js`, `systems/routeFollower.js`, `systems/rubberneckers.js`, `systems/ruckus.js`, `systems/runSession.js`, `systems/salvageActions.js`, `systems/scanner.js` ×2, `systems/scramblePlant.js`, `systems/secondRinse.js`, `systems/sectorCast.js` ×3, `systems/sectorSim.js`, `systems/shepherd12.js`, `systems/shieldPylons.js`, `systems/shipjack.js`, `systems/ships.js`, `systems/slateColumn.js`, `systems/stationContactLoadBoundary.js`, `systems/stationContacts.js`, `systems/stationParts.js`, `systems/stationSideEventDirector.js`, `systems/story.js`, `systems/survivalArena.js`, `systems/survivorPod.js`, `systems/swarmBossTricks.js`, `systems/swarmCourseTwists.js`, `systems/swarmDrops.js`, `systems/swarmFortify.js`, `systems/swarmLegendaries.js`, `systems/swarmSupply.js`, `systems/tacticalAI.js`, `systems/tallyho.js`, `systems/tare.js`, `systems/telemetry.js`, `systems/tensionDirector.js`, `systems/tetherGameplay.js`, `systems/titles.js`, `systems/towlineTable.js`, `systems/traffic.js` ×5, `systems/travelLanes.js`, `systems/tumbleStates.js`, `systems/uniqueLootAbilities.js`, `systems/uniqueWrecks.js`, `systems/varianceAdjustmentBerth.js`, `systems/warrantHunterWaves.js`, `systems/weapons.js`, `systems/wexTicket.js`, `systems/wingmen.js`, `systems/world.js`, `systems/wreckCourt.js`, `ui/aftermathChoicePrompt.js`, `ui/alerts.js`, `ui/automationPayoff.js`, `ui/bandHud.js`, `ui/capitalBossOverlayMount.js`, `ui/cargoConscience.js`, `ui/discoveryPlate.js`, `ui/hud.js`, `ui/hudLayout.js`, `ui/loadingPresenter.js`, `ui/logbookRecap.js`, `ui/marketNews.js`, `ui/miningHud.js`, `ui/moralTrapPrompt.js`, `ui/nemesisComms.js`, `ui/promptDeck.js`, `ui/screens/mainMenu.js`, `ui/uiDoors.js`, `ui/uiRoot.js` ×3, `ui/voiceArbiter.js`, `ui/wreckChoicePrompt.js` |
| `save:recovered` | `save/saveSystem.js` | `ui/screens/saveLoad.js`, `ui/uiRoot.js` |
| `save:restoreCommitted` | `save/saveSystem.js` | `core/gameStartRecovery.js`, `runtime/presentationRegistry.js`, `runtime/workerContinueTransition.js`, `systems/achievements.js`, `systems/ilexArk.js` |
| `save:restoring` | `save/saveSystem.js` | `audio/commissionCues.js`, `core/coreSystem.js`, `features/breakwaterSpur/presentation.js` ×2, `features/breakwaterSpur/runtime.js`, `features/cinderglassJob/runtime.js`, `features/convoyRaid/runtime.js`, `features/counterweightCircuit/runtime.js`, `features/derelictExpedition/runtime.js`, `features/industrialDisasters/runtime.js`, `features/kineticCatalysts/runtime.js`, `features/rigWorkshop/runtime.js`, `features/salvageOutfits/index.js`, `features/salvageOutfits/physical.js`, `features/salvageTender/physical.js`, `features/salvageTender/runtime.js`, `features/shipbreakingYard/runtime.js`, `features/stormChase/runtime.js`, `missions/adventureSpeedSetPieces.js`, `render/feel.js`, `render/renderer.js` ×2, `render/vfx.js` ×3, `runtime/presentationRegistry.js`, `save/saveSystem.js`, `systems/achievements.js`, `systems/aftermathWrecks.js`, `systems/asteroidSites.js`, `systems/autoTargetAssist.js`, `systems/automation.js`, `systems/beacons.js`, `systems/borrowedSun.js`, `systems/borrowedVoice.js`, `systems/bracket.js`, `systems/chronicler.js`, `systems/cloak.js`, `systems/encounterDirector.js`, `systems/environmentalMachinery.js`, `systems/faction_understory.js`, `systems/flybyFocus.js`, `systems/furnaceIntake.js`, `systems/ilexArk.js`, `systems/input.js`, `systems/kilnback.js`, `systems/lastArgument.js`, `systems/lastShift.js`, `systems/lawSecurity.js`, `systems/manifestGame.js`, `systems/massSignature.js`, `systems/masslineTelemetry.js`, `systems/missions.js` ×2, `systems/momentDetector.js`, `systems/mothlight.js`, `systems/npcJobsRuntime.js`, `systems/palletJack.js`, `systems/plants/sweepingLine.js`, `systems/practiceYard.js`, `systems/redKite.js`, `systems/ruckus.js`, `systems/runSession.js`, `systems/sableVenn.js`, `systems/salvage.js`, `systems/scanner.js`, `systems/secondRinse.js`, `systems/sectorCast.js` ×3, `systems/shipjack.js`, `systems/spawnBudget.js`, `systems/special500Spectacle.js`, `systems/stationContactLoadBoundary.js`, `systems/stationContacts.js`, `systems/stationServices.js`, `systems/surrenderRecovery.js`, `systems/survivorPod.js`, `systems/swarmChain.js`, `systems/swarmFloor.js`, `systems/swarmFortify.js`, `systems/swarmLegendaries.js`, `systems/swarmSupply.js`, `systems/tallyThree.js`, `systems/tensionDirector.js`, `systems/towlineTable.js`, `systems/traffic.js`, `systems/uniqueWrecks.js`, `systems/varianceAdjustmentBerth.js`, `systems/warrantHunterWaves.js`, `systems/world.js`, `systems/wreckCourt.js`, `ui/hud.js`, `ui/loadingPresenter.js`, `ui/survivalHud.js`, `ui/swarmJuiceHud.js`, `ui/uiDoors.js`, `ui/uiRoot.js` ×2 |
| `save:started` | `save/saveSystem.js` ×2 | `ui/screenManager.js` |
| `save:worldNewsRestored` | `save/saveSystem.js` | `runtime/presentationRegistry.js` |
| `scan:capabilityVerdicts` | `systems/scanReveal.js` | `ui/signalInvestigationPrompt.js` |
| `scan:completed` | `systems/scanner.js`, `systems/world.js` | `careers/origins/careerOrigins.js`, `features/breakwaterSpur/runtime.js`, `features/salvageOutfits/index.js`, `features/salvageTender/runtime.js`, `features/shipbreakingYard/runtime.js`, `systems/aftermathWrecks.js`, `systems/asteroidFormations.js`, `systems/borrowedVoice.js`, `systems/heistFacilities.js`, `systems/ilexArk.js`, `systems/lastShift.js`, `systems/missions.js`, `systems/presentationOrchestrator.js`, `systems/salvage.js`, `systems/salvageActions.js`, `systems/story.js` ×2, `systems/tallyThree.js`, `systems/towlineTable.js`, `systems/world.js`, `ui/hud.js` |
| `scan:debrisCache` | `systems/mining.js`, `systems/scanReveal.js` | `systems/presentationOrchestrator.js` |
| `scan:pulse` | `systems/scanReveal.js` | `features/cinderglassJob/runtime.js`, `features/salvageOutfits/index.js`, `render/authoredMotion.js`, `render/shipMicroMotion.js`, `response/mercyService/live.js`, `systems/aftermathWrecks.js`, `systems/ambushSignatures.js`, `systems/asteroidSites.js`, `systems/borrowedSun.js`, `systems/borrowedVoice.js`, `systems/bracket.js`, `systems/buildIdentity.js`, `systems/cloak.js`, `systems/encounterDirector.js`, `systems/lastShift.js`, `systems/livingPoiBehaviors.js` ×2, `systems/massSignature.js`, `systems/mothlight.js`, `systems/palletJack.js`, `systems/pirateDisguise.js`, `systems/presentationOrchestrator.js`, `systems/recoveryEncounter.js`, `systems/redKite.js`, `systems/ruckus.js`, `systems/ruud.js`, `systems/scanReveal.js`, `systems/sectorCast.js` ×2, `systems/shipjack.js`, `systems/uniqueWrecks.js`, `systems/vesper.js`, `systems/world.js`, `systems/wreckCourt.js`, `ui/blackFlag.js` |
| `scan:shipRevealed` | `systems/scanReveal.js` | `audio/audioSystem.js`, `systems/buildIdentity.js` |
| `scan:weakPoint` | `systems/scanner.js` | `ui/hud.js` |
| `scan:wreckInvestigated` | `systems/scanReveal.js` | `audio/audioSystem.js` |
| `scan:wreckResolved` | `systems/scanner.js` | `render/vfx.js`, `runtime/entityVitals.js`, `systems/aftermathWrecks.js`, `systems/lawSecurity.js` |
| `scan:wreckRevealed` | `systems/scanReveal.js` | `audio/audioSystem.js`, `systems/presentationOrchestrator.js` |
| `scanner:ghostEscaped` | `systems/scanner.js` | `render/vfx.js`, `systems/presentationOrchestrator.js` |
| `scanner:ghostRevealed` | `systems/scanner.js` | `render/vfx.js`, `runtime/entityVitals.js` |
| `scenario:actorBindings` | `systems/scenarioRuntime.js` | — |
| `scenario:beatEntered` | `systems/scenarioRuntime.js` | `systems/presentationOrchestrator.js` |
| `scenario:branchResolved` | `systems/scenarioRuntime.js` | `systems/presentationOrchestrator.js`, `ui/comms.js` |
| `scenario:dialogueLine` | `systems/scenarioRuntime.js` | `ui/comms.js` |
| `scenario:factChanged` | `systems/scenarioRuntime.js` | — |
| `scenario:factsInitialized` | `systems/scenarioRuntime.js` | — |
| `scenario:loaded` | `systems/scenarioRuntime.js` | — |
| `scenario:safeOpeningDemand` | `systems/scenarioRuntime.js` | `ui/comms.js` |
| `scenario:scavengerResponse` | `ui/comms.js` ×2 | `systems/scenarioRuntime.js` |
| `sector:discovered` | `systems/world.js` | `systems/presentationOrchestrator.js`, `world/adventureXp.js` |
| `sector:enter` | `systems/world.js` | `audio/audioSystem.js`, `audio/bombAudio.js`, `audio/commissionCues.js`, `audio/fieldAudio.js`, `data/hazardLanguage.js`, `features/breakwaterSpur/runtime.js`, `features/cinderglassJob/runtime.js`, `features/derelictExpedition/runtime.js`, `features/salvageOutfits/index.js`, `features/salvageTender/runtime.js`, `features/shipbreakingYard/runtime.js`, `features/towjaw/runtime.js`, `render/infrastructureMotion.js`, `render/renderer.js`, `render/shipMicroMotion.js`, `render/vfx.js` ×3, `systems/aceMemory.js`, `systems/achievements.js`, `systems/aftermathWrecks.js`, `systems/aiEncounter.js`, `systems/asteroidFormations.js`, `systems/asteroidSites.js`, `systems/automation.js`, `systems/bandRadio.js`, `systems/bellhop.js`, `systems/bombs.js`, `systems/borrowedVoice.js`, `systems/bouncer.js`, `systems/bracket.js`, `systems/chronicler.js`, `systems/claims.js` ×2, `systems/combatOutcome.js`, `systems/difficultyDirector.js`, `systems/dockingCorridor.js`, `systems/economy.js`, `systems/encounterDirector.js`, `systems/factionPresence.js`, `systems/faction_archive.js`, `systems/faction_frontier.js`, `systems/faction_understory.js`, `systems/faction_verge.js`, `systems/fields.js`, `systems/furnaceIntake.js`, `systems/gateThreeWeir.js`, `systems/gravedigger.js`, `systems/heistFacilities.js`, `systems/holdfast.js`, `systems/ilexArk.js`, `systems/intervention.js`, `systems/kesslerScale.js`, `systems/lamplighter.js`, `systems/lastShift.js`, `systems/latchNine.js`, `systems/livingPoiBehaviors.js`, `systems/lossInvestigation.js`, `systems/massSeed.js`, `systems/masslineSnares.js`, `systems/mines.js`, `systems/mining.js` ×2, `systems/missions.js`, `systems/moistureLoss.js`, `systems/mop.js`, `systems/moralTrap.js`, `systems/nemesis.js`, `systems/npcJobsRuntime.js`, `systems/onboarding.js`, `systems/plants/deadLane.js`, `systems/plants/orphanWreck.js`, `systems/plants/radioObserverMercy.js`, `systems/plants/someonesCourse.js`, `systems/practiceYard.js`, `systems/presentationOrchestrator.js`, `systems/quill.js`, `systems/receipt.js`, `systems/recoveryEncounter.js`, `systems/regionalEcology.js`, `systems/rookBooth.js`, `systems/routeFollower.js`, `systems/ruckus.js`, `systems/sableVenn.js`, `systems/salvage.js`, `systems/salvageActions.js`, `systems/scanner.js`, `systems/secondRinse.js`, `systems/sectorCast.js` ×3, `systems/sectorSim.js`, `systems/shepherd12.js`, `systems/shieldPylons.js`, `systems/shipjack.js`, `systems/slateColumn.js`, `systems/stationParts.js`, `systems/story.js` ×2, `systems/survivalArena.js`, `systems/survivorPod.js`, `systems/swarmLegendaries.js`, `systems/tallyThree.js`, `systems/tallyho.js`, `systems/tare.js`, `systems/tensionDirector.js`, `systems/tetherGameplay.js`, `systems/towlineTable.js`, `systems/traffic.js`, `systems/travelLanes.js`, `systems/uniqueWrecks.js`, `systems/varianceAdjustmentBerth.js`, `systems/weapons.js`, `systems/wexTicket.js`, `systems/wingmen.js`, `ui/causeLedger.js`, `ui/loadingPresenter.js`, `ui/moralTrapPrompt.js`, `ui/priceForecast.js`, `ui/prompts/bulkHaulTag.js`, `ui/sectorArrivalPlate.js`, `ui/sectorLawPresenter.js`, `ui/sectorPostcard.js`, `ui/securityReadout.js`, `ui/watchlistHud.js`, `ui/wreckChoicePrompt.js` |
| `sector:exit` | `systems/world.js` | `audio/bombAudio.js`, `audio/commissionCues.js`, `audio/fieldAudio.js`, `core/coreSystem.js`, `core/physics.js`, `features/breakwaterSpur/presentation.js` ×2, `features/breakwaterSpur/runtime.js`, `features/cinderglassJob/runtime.js`, `features/convoyRaid/runtime.js`, `features/counterweightCircuit/runtime.js`, `features/derelictExpedition/runtime.js`, `features/industrialDisasters/presentation.js`, `features/industrialDisasters/runtime.js`, `features/kineticCatalysts/runtime.js`, `features/rigWorkshop/runtime.js`, `features/salvageOutfits/index.js`, `features/salvageOutfits/physical.js`, `features/salvageTender/runtime.js`, `features/shipbreakingYard/runtime.js`, `features/stormChase/runtime.js`, `render/renderer.js`, `render/vfx.js` ×2, `render/vfx/hazardArcVfx.js`, `render/vfx/hazardFireVfx.js`, `render/vfx/hazardRadiationVfx.js`, `render/vfx/launchTotemVfx.js`, `response/mercyService/live.js`, `systems/achievements.js`, `systems/aftermathWrecks.js`, `systems/ambushSignatures.js`, `systems/asteroidSites.js`, `systems/automation.js`, `systems/bombs.js`, `systems/borrowedSun.js`, `systems/borrowedVoice.js`, `systems/bracket.js`, `systems/dockingCorridor.js`, `systems/encounterDirector.js`, `systems/environmentalMachinery.js`, `systems/factionPresence.js` ×2, `systems/faction_pitborn.js`, `systems/fields.js`, `systems/gateControlDirector.js`, `systems/gyreSnare.js`, `systems/hazardTotems.js`, `systems/heistFacilities.js`, `systems/heldShield.js`, `systems/impulseCharges.js`, `systems/lastShift.js`, `systems/latchNine.js`, `systems/lawSecurity.js`, `systems/livingPoiBehaviors.js`, `systems/massSeed.js` ×2, `systems/masslineSnares.js`, `systems/masslineTelemetry.js`, `systems/mines.js`, `systems/mining.js`, `systems/missions.js`, `systems/npcJobsRuntime.js`, `systems/palletJack.js`, `systems/planetRuntime.js`, `systems/plants/busDoesntMove.js`, `systems/plants/deadLane.js`, `systems/plants/doorstop.js`, `systems/plants/farBerth.js`, `systems/plants/mooringAlarms.js`, `systems/plants/oneYank.js`, `systems/plants/orphanWreck.js`, `systems/plants/otherSide.js`, `systems/plants/pl257GutterRun.js`, `systems/plants/pl263LessonAlongside.js`, `systems/plants/pl265Umbrella.js`, `systems/plants/pl266SomebodysSpare.js`, `systems/plants/pl268WakeGift.js`, `systems/plants/radioObserver.js`, `systems/plants/radioObserverMercy.js`, `systems/plants/snaggedPod.js`, `systems/plants/someonesCourse.js`, `systems/plants/sweepingLine.js`, `systems/plants/theOtherName.js`, `systems/plants/twoNames.js`, `systems/plants/witness.js`, `systems/plants/yourWake.js`, `systems/practiceYard.js`, `systems/reactiveMatter.js`, `systems/recoveryEncounter.js`, `systems/redKite.js`, `systems/rubberneckers.js`, `systems/ruckus.js`, `systems/sableVenn.js`, `systems/scramblePlant.js`, `systems/secondRinse.js`, `systems/sectorCast.js`, `systems/sectorSim.js`, `systems/shieldPylons.js`, `systems/shipjack.js`, `systems/spawnBudget.js`, `systems/stationServices.js`, `systems/stationSideEventDirector.js`, `systems/surrenderRecovery.js`, `systems/survivalArena.js`, `systems/survivorPod.js`, `systems/swarmLegendaries.js`, `systems/tallyThree.js`, `systems/tetherGameplay.js`, `systems/towlineTable.js`, `systems/traffic.js`, `systems/varianceAdjustmentBerth.js`, `systems/warrantHunterWaves.js`, `systems/wingmen.js`, `systems/wreckCourt.js`, `ui/aftermathChoicePrompt.js`, `ui/impoundPayPrompt.js` ×4, `ui/promptDeck.js`, `ui/signalInvestigationPrompt.js`, `ui/voiceArbiter.js`, `ui/wreckChoicePrompt.js` |
| `sector:jumpRequest` | `systems/plants/pl18LostStop.js` | — |
| `sector:membershipCandidate` | `systems/world.js` | `render/renderer.js` |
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
| `service:completed` | `features/salvageTender/services.js`, `systems/blindWelderRuntime.js`, `systems/economy.js` ×8, `systems/stationServices.js` ×2 | `audio/audioSystem.js`, `render/authoredMotion.js` ×2, `systems/factionPresence.js`, `systems/plants/radioObserverMercy.js`, `systems/ships.js`, `systems/slateColumn.js` |
| `service:decantRequest` | `ui/station/stationApp.js` | `systems/stationServices.js` |
| `service:decanted` | `systems/stationServices.js` | `audio/audioSystem.js`, `ui/station/stationApp.js` |
| `service:progress` | `systems/stationServices.js` | — |
| `service:queued` | `systems/stationServices.js` | `audio/audioSystem.js` |
| `service:started` | `systems/stationServices.js` | `audio/audioSystem.js`, `render/authoredMotion.js` |
| `session:started` | `runtime/simWorkerChannel.js` ×2 | — |
| `setPiece:staged` | `render/trailerStaging.js` | `audio/trailerScore.js`, `ui/discoveryPlate.js` |
| `settings:changed` | `main.js`, `render/slowFrameOffer.js`, `save/saveSystem.js` ×2, `systems/onboarding.js`, `ui/hud.js`, `ui/screens/pause.js` ×4, `ui/screens/raceBoard.js`, `ui/screens/settings.js` ×4, `ui/titleEntry.js`, `ui/uiRoot.js` ×2 | `audio/audioSystem.js`, `features/towjaw/presentation.js`, `main.js` ×2, `render/camera.js`, `render/renderer.js`, `render/vfx.js`, `save/saveSystem.js`, `systems/missions.js`, `systems/mobile/laneTouchSurface.js`, `systems/survivalResults.js`, `ui/hud.js`, `ui/loadingPresenter.js`, `ui/marketNews.js`, `ui/racingHud.js`, `ui/titleEntry.js`, `ui/uiRoot.js` |
| `settings:restored` | `save/saveSystem.js` | — |
| `shieldPylon:active` | `systems/shieldPylons.js` | — |
| `shieldPylon:contact` | `systems/shieldPylons.js` | `render/vfx/hazardShieldBellVfx.js` |
| `shieldPylon:denied` | `systems/shieldPylons.js` | — |
| `shieldPylon:intercepted` | `core/physics.js` | `systems/weapons.js` |
| `shieldPylon:linking` | `systems/shieldPylons.js` | — |
| `shieldPylon:overloaded` | `systems/shieldPylons.js` | `render/vfx/hazardShieldBellVfx.js` |
| `shieldPylon:placed` | `systems/shieldPylons.js` ×2 | — |
| `shieldPylon:recovered` | `systems/shieldPylons.js` | `render/vfx/hazardShieldBellVfx.js` |
| `shieldPylon:retired` | `systems/shieldPylons.js` | — |
| `shieldPylon:strained` | `systems/shieldPylons.js` | — |
| `shieldPylon:warning` | `systems/shieldPylons.js` | — |
| `ship:appearanceChanged` | `systems/ships.js` ×2, `systems/trafficJobOps.js` | `core/coreSystem.js`, `render/renderer.js`, `render/vfx.js`, `systems/swarmFloor.js` |
| `ship:appearanceSaved` | `systems/ships.js` | `ui/station/screens/shipworks.js` |
| `ship:berthSwitching` | `systems/ships.js` | `systems/shipjack.js` |
| `ship:boostPreKick` | `systems/flightV3.js` | `render/authoredMotion.js`, `render/feel.js` |
| `ship:boostStart` | — | `audio/audioSystem.js`, `render/authoredMotion.js`, `render/vfx.js`, `systems/cruise.js`, `systems/onboarding.js`, `systems/plants/pl265Umbrella.js`, `systems/plants/pl268WakeGift.js`, `systems/telemetry.js` |
| `ship:boostStop` | — | `audio/audioSystem.js`, `render/authoredMotion.js`, `render/vfx.js` |
| `ship:breakDenied` | `systems/flightV3.js` | `render/shipMicroMotion.js` |
| `ship:breakRoll` | `systems/flightV3.js` | `render/shipMicroMotion.js`, `systems/combat.js` |
| `ship:captured` | `systems/shipControlTransfer.js` | `data/encounters/362-the-salvage-watch.js` ×2, `data/encounters/367-the-salvage-tail.js`, `systems/encounterDirector.js` |
| `ship:cargoCapChanged` | `systems/ships.js` | `systems/cargo.js` |
| `ship:contactSquash` | `render/shipMicroMotion.js` | `render/feel.js` |
| `ship:controlChanging` | `systems/shipControlTransfer.js` | `data/encounters/362-the-salvage-watch.js` ×2, `data/encounters/367-the-salvage-tail.js`, `systems/cruise.js`, `systems/flightV3.js`, `systems/heroManeuvers.js`, `systems/tetherGameplay.js` |
| `ship:controlTransferred` | `systems/shipControlTransfer.js` | `missions/blackFlagMissions.js`, `systems/encounterDirector.js`, `systems/shipjack.js`, `ui/blackFlag.js` |
| `ship:dash` | `systems/flightV3.js` | `audio/audioSystem.js`, `render/authoredMotion.js`, `render/vfx.js`, `systems/collisionConsequences.js`, `systems/gamepad.js`, `systems/mobile/bridge.js`, `systems/telemetry.js`, `systems/uniqueLootAbilities.js` |
| `ship:deathPop` | `render/shipMicroMotion.js` | `render/vfx.js` |
| `ship:livingHullChanged` | `systems/ships.js` ×2, `systems/story.js` | `render/renderer.js`, `systems/barkDirector.js` |
| `ship:loadoutPresetApplied` | `systems/ships.js` | `ui/station/screens/shipworks.js` |
| `ship:loadoutPresetApplyRejected` | `systems/ships.js` ×6 | `ui/station/screens/shipworks.js` |
| `ship:loadoutPresetDeleted` | `systems/ships.js` | — |
| `ship:loadoutPresetSaved` | `systems/ships.js` | — |
| `ship:massChanged` | `systems/ships.js` | — |
| `ship:nameChanged` | `systems/ships.js` | `ui/orrery/hudAdapter.js` |
| `ship:parkedHoldSwap` | `systems/shipControlTransfer.js`, `systems/ships.js` | `systems/cargo.js` |
| `ship:phaseBlink` | `systems/phaseBlink.js` ×2 | `render/phaseBlinkPresentation.js` |
| `ship:purchased` | `systems/ships.js` ×2 | `audio/audioSystem.js`, `careers/ladders/haulerLadderFsm.js`, `save/saveSystem.js`, `systems/castNotices.js`, `systems/impoundLot.js`, `systems/lawSecurity.js`, `systems/missions.js`, `ui/progressionReceipts.js`, `ui/station/stationApp.js` |
| `ship:rcsPulse` | `render/shipMicroMotion.js` ×2 | `render/vfx.js` |
| `ship:released` | `shipjack/ownedOperations.js` | — |
| `ship:roleContext` | `systems/ships.js` | `systems/presentationAdapters.js` |
| `ship:slotsChanged` | `systems/ships.js` | `systems/cargo.js` |
| `ship:sold` | `systems/ships.js` | — |
| `ship:statsChanged` | `systems/ships.js` | `features/kineticCatalysts/runtime.js`, `systems/cargo.js`, `systems/stationServices.js`, `systems/world.js` |
| `ship:swingDash` | `systems/flightV3.js` | `render/shipMicroMotion.js` |
| `ship:thrust` | `systems/flightV3.js` | `render/vfx.js`, `systems/telemetry.js` |
| `ship:untouchable` | — | `systems/combat.js` |
| `shipbreakingYard:action` | `features/shipbreakingYard/presentation.js` | `features/shipbreakingYard/runtime.js` |
| `shipbreakingYard:close` | `features/shipbreakingYard/runtime.js` | `features/shipbreakingYard/presentation.js` |
| `shipbreakingYard:cue` | `features/shipbreakingYard/runtime.js` | `features/shipbreakingYard/audio.js` |
| `shipbreakingYard:delivered` | `features/shipbreakingYard/runtime.js` | — |
| `shipbreakingYard:offer` | `features/shipbreakingYard/runtime.js` ×6 | `features/shipbreakingYard/presentation.js` |
| `shipbreakingYard:receipt` | `features/shipbreakingYard/runtime.js` | `features/shipbreakingYard/presentation.js` |
| `shipbreakingYard:view` | `features/shipbreakingYard/runtime.js` | `features/shipbreakingYard/browser.js` |
| `shipjack:actionCommitted` | `systems/shipjack.js` | `missions/blackFlagMissions.js` |
| `shipjack:claimResolved` | `shipjack/yardOperations.js` ×2 | — |
| `shipjack:cue` | `systems/shipjack.js` | — |
| `shipjack:destroyed` | `systems/shipjack.js` | `missions/blackFlagMissions.js` |
| `shipjack:distress` | `systems/shipjack.js` | — |
| `shipjack:fleetArrived` | `shipjack/fleetOperations.js` | — |
| `shipjack:fleetDeparted` | `shipjack/fleetOperations.js` | — |
| `shipjack:fleetPickedUp` | `shipjack/fleetOperations.js` | — |
| `shipjack:fleetReceipt` | `shipjack/fleetOperations.js` | `missions/blackFlagMissions.js` |
| `shipjack:fleetStarted` | `shipjack/fleetOperations.js` | — |
| `shipjack:inspection` | `systems/shipjack.js` | `missions/blackFlagMissions.js` |
| `shipjack:opportunity` | `systems/shipjack.js` | `missions/blackFlagMissions.js`, `ui/blackFlag.js` |
| `shipjack:result` | `systems/shipjack.js` | `ui/blackFlag.js` |
| `shipjack:route` | `systems/shipjack.js` | — |
| `shipjack:settled` | `systems/shipjack.js` | `missions/blackFlagMissions.js` |
| `shipjack:yardCompleted` | `shipjack/yardOperations.js` ×2 | — |
| `shipjack:yardReceipt` | `shipjack/yardOperations.js` ×2 | `systems/shipjack.js` |
| `shipjack:yardStarted` | `shipjack/yardOperations.js` | — |
| `ships:grantModule` | `systems/fenceDesk.js`, `systems/missionStoryOps.js`, `systems/plants/tumblerVaultHeist.js` | `systems/ships.js` |
| `shopGoal:changed` | `systems/ships.js` ×3 | `ui/station/screens/shipworks.js` |
| `signal:investigate` | — | `response/mercyService/live.js`, `systems/scanner.js` |
| `signal:investigated` | `systems/scanner.js` | `systems/missions.js`, `systems/presentationOrchestrator.js`, `systems/recoveryEncounter.js`, `systems/story.js`, `systems/world.js`, `ui/signalInvestigationPrompt.js` |
| `signal:investigating` | `systems/scanner.js`, `systems/spectrum/index.js` | `ui/signalInvestigationPrompt.js` |
| `signal:receipt` | `systems/scanner.js` | — |
| `signal:scanResults` | `response/mercyService/live.js`, `systems/scanner.js`, `systems/spectrum/index.js` ×2 | `systems/missions.js`, `systems/presentationOrchestrator.js`, `systems/story.js` ×2, `systems/v2FlavorRuntime.js`, `ui/sectorLawPresenter.js`, `ui/signalInvestigationPrompt.js` |
| `signal:surveyFiled` | `systems/v2FlavorRuntime.js` | `systems/scanner.js` |
| `signal:track` | — | `systems/scanner.js` |
| `signal:tracked` | `systems/scanner.js` ×2 | `systems/presentationOrchestrator.js`, `ui/signalInvestigationPrompt.js` |
| `sim:laneFailed` | — | `core/gameStartRecovery.js`, `main.js`, `runtime/laneSystemFacades.js` ×3 |
| `sim:pause` | `ui/screenManager.js` | `audio/audioSystem.js`, `audio/bombAudio.js`, `audio/fieldAudio.js`, `audio/ironKrakenAudio.js`, `audio/worldFeelSeams.js`, `render/feel.js`, `systems/heliosCuttingCourtesy.js`, `systems/input.js`, `ui/alerts.js`, `ui/masslineHud.js`, `ui/uiRoot.js` |
| `sim:resume` | `core/simLaneMain.js`, `ui/screenManager.js` | `audio/audioSystem.js`, `ui/alerts.js`, `ui/masslineHud.js`, `ui/screenManager.js` |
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
| `siteEvidence:closed` | `systems/machineWork.js` ×4, `world/motionFossil.js` ×3 | `ui/physicalJobsPrompt.js` |
| `siteEvidence:offer` | `systems/alienEcology.js`, `systems/machineWork.js`, `world/motionFossil.js` | `ui/physicalJobsPrompt.js` |
| `siteEvidence:result` | `systems/asteroidSites.js` ×2 | `ui/physicalJobsPrompt.js` |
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
| `stageKiller:kill` | `systems/stageKillers.js` | `render/floorMarks.js` |
| `station:berthAssigned` | `systems/stationServices.js` | — |
| `station:blockade` | `systems/economy.js` | — |
| `station:boom` | `systems/economy.js` | — |
| `station:broadcastTic` | `systems/stationBroadcast.js` | `render/vfx.js` |
| `station:exitRequest` | `ui/screenManager.js`, `ui/uiRoot.js` | `ui/station/stationApp.js` |
| `station:grudge` | `systems/economy.js` | `systems/deedRecord.js` |
| `station:grudgeCleared` | `systems/economy.js` | — |
| `station:holding` | `systems/stationServices.js` | — |
| `station:marketTradeIntentRetired` | `ui/station/screens/market.js` | `ui/station/stationApp.js` |
| `station:marketTradeReceiptRecovered` | `ui/station/screens/market.js` | `ui/station/stationApp.js` |
| `station:moduleGained` | `systems/claims.js` | `systems/factions.js` |
| `station:navigate` | `ui/screens/automationPanel.js`, `ui/station/screens/bar.js` ×3, `ui/station/screens/industry.js` ×2, `ui/station/screens/ledger.js`, `ui/station/starterWorkdayConversation.js` | `ui/station/stationApp.js` |
| `station:sideEvent` | `systems/plants/pl08Applause.js`, `systems/stationSideEventDirector.js` | `render/infrastructureMotion.js`, `render/vfx.js`, `systems/barkDirector.js` |
| `station:slammed` | `systems/economy.js` | `systems/deedRecord.js`, `systems/sectorSim.js` |
| `station:strike` | `systems/economy.js` | `systems/deedRecord.js` |
| `station:throughput` | `systems/claims.js` | `render/authoredMotion.js` |
| `station:yardChanged` | `systems/stationServices.js` | — |
| `stationContact:changed` | `systems/stationContacts.js` ×5 | — |
| `stationContact:counterChanged` | `systems/stationContacts.js` ×2 | — |
| `stationContact:counterDelta` | `systems/missions.js` | `systems/stationContacts.js` |
| `stationContact:hailSpoken` | `systems/scanner.js` ×2 | `systems/stationContacts.js` |
| `stationContact:manifestWon` | `systems/manifestGame.js` | `systems/stationContacts.js` |
| `stationLife:deedNoticed` | `systems/stationContacts.js` | — |
| `stationLife:trafficChanged` | `systems/stationContacts.js` ×3 | — |
| `storage:health` | `save/storageHealth.js` | `ui/screens/saveLoad.js` |
| `story:beatAdvanced` | `systems/missionStoryOps.js` | `save/saveSystem.js`, `systems/story.js`, `ui/screens/codex.js` |
| `story:continuationAccess` | `systems/story.js` | — |
| `story:elroyResolved` | `systems/missionObjectiveOps.js` | `systems/story.js` |
| `story:kurtzLedger` | `systems/story.js` ×2 | `systems/story.js` |
| `story:newGamePlusStarted` | `systems/story.js` | `systems/titles.js`, `ui/hudMeta.js` |
| `story:partGranted` | `systems/missionStoryOps.js` | `ui/discoveryPlate.js` |
| `story:playerChoiceRecorded` | `systems/encounterDirector.js` | `systems/story.js` |
| `story:postEndingContinuity` | `systems/story.js` | `ui/screens/missionLog.js` |
| `story:postEndingProgress` | `systems/story.js` | `ui/screens/missionLog.js` |
| `story:replayHookUnlocked` | `systems/story.js` | `systems/postEndingReplay.js`, `ui/screens/missionLog.js` |
| `story:skimResolved` | `systems/missionStoryOps.js` | `systems/missions.js` |
| `story:stuntIncidentRecorded` | — | `systems/barkDirector.js`, `systems/wingmen.js` |
| `story:stuntIncidentUpdated` | — | `systems/barkDirector.js`, `systems/wingmen.js` |
| `story:varianceSeamFailed` | `systems/missionStoryOps.js` | — |
| `story:vergeEvidenceRecorded` | `systems/story.js` | `systems/story.js` |
| `story:vergeObserversRevealed` | `systems/story.js` | — |
| `story:vergeValeGatesRevoked` | `systems/story.js` | `systems/story.js` |
| `stunt:arenaLawBounty` | `systems/stuntGrammar.js` | — |
| `stunt:bridge` | `systems/stuntGrammar.js` | `ui/stuntCallout.js` |
| `stunt:lineContractCompleted` | `systems/stuntGrammar.js` | `ui/stuntCallout.js` |
| `stunt:salvageRights` | `systems/stuntGrammar.js` | `systems/deedRecord.js`, `ui/stuntCallout.js` |
| `stunt:salvageRightsClaimed` | `systems/stuntGrammar.js` | `ui/stuntCallout.js` |
| `stunt:styleBanked` | `systems/stuntGrammar.js` | `audio/audioSystem.js`, `ui/stuntCallout.js` |
| `stunt:trickAmended` | — | `systems/achievements.js`, `systems/momentDetector.js`, `systems/survivalResults.js`, `systems/titles.js`, `ui/stuntCallout.js` |
| `stunt:trickDetected` | — | `audio/audioSystem.js`, `core/simSnapshot.js`, `systems/achievements.js`, `systems/killReplay.js`, `systems/momentDetector.js`, `systems/survivalResults.js`, `systems/titles.js`, `ui/marketNews.js`, `ui/stuntCallout.js`, `ui/toasts.js` |
| `surrender:escaped` | — | `systems/combatOutcome.js`, `systems/provenanceLedger.js` |
| `surrender:recoveryLost` | — | `systems/provenanceLedger.js` |
| `surrender:secured` | — | `systems/provenanceLedger.js`, `systems/traffic.js` |
| `surrender:tethered` | — | `systems/plants/radioObserverMercy.js`, `systems/traffic.js` |
| `survivalArena:hallBuilt` | — | `render/renderer.js`, `ui/freightTalk.js` |
| `survivalArena:hallReleased` | — | `render/renderer.js`, `ui/freightTalk.js` |
| `survivalArena:installed` | — | `render/renderer.js`, `systems/hazardTotems.js`, `systems/launchTotem.js`, `systems/survivalAnnounce.js`, `systems/swarmArena.js` |
| `survivalArena:plateTheft` | `systems/foundryPlateTheft.js` | `systems/survivalAnnounce.js` |
| `survivalArena:released` | — | `render/renderer.js`, `systems/swarmArena.js` |
| `survivalArena:rosterPrewarm` | — | `render/renderer.js` |
| `survivalArena:stormCancel` | — | `render/renderer.js` |
| `survivalArena:stormPresented` | `render/renderer.js` | — |
| `survivalArena:stormResolve` | — | `render/renderer.js` |
| `survivalArena:stormWarning` | — | `render/renderer.js` |
| `survivalWave:cohortJoined` | `systems/capitalBossRuntime.js` | `systems/survivalWave.js` |
| `survivorPod:abandoned` | — | `systems/deedRecord.js` |
| `survivorPod:boarded` | `systems/survivorPod.js` ×2 | `systems/traffic.js` |
| `survivorPod:captured` | — | `systems/deedRecord.js` |
| `survivorPod:choose` | `ui/wreckChoicePrompt.js` | `systems/survivorPod.js` |
| `survivorPod:delivered` | `systems/trafficRoleOps.js` | `render/authoredMotion.js`, `systems/stationContacts.js`, `systems/survivorPod.js`, `systems/titles.js` |
| `survivorPod:ejected` | `systems/survivorPod.js` ×2 | `render/authoredMotion.js`, `render/vfx.js`, `systems/aftermathWrecks.js`, `systems/captainMemory.js`, `systems/lawSecurity.js`, `systems/survivorPod.js`, `systems/uniqueWrecks.js` |
| `survivorPod:heatCooled` | `systems/heat.js` | `systems/survivorPod.js` |
| `survivorPod:huntDispatched` | `ai/podHunt.js` | — |
| `survivorPod:huntEnded` | `ai/podHunt.js` | — |
| `survivorPod:promoted` | `systems/survivorPod.js` | `systems/stationContacts.js` |
| `survivorPod:ransomed` | — | `systems/deedRecord.js`, `systems/fenceDesk.js` |
| `survivorPod:rescueBlocked` | `systems/survivorPod.js` ×2 | `ui/wreckChoicePrompt.js` |
| `survivorPod:rescueSelected` | `systems/survivorPod.js` | `render/authoredMotion.js`, `systems/missions.js` |
| `survivorPod:rescued` | — | `systems/captainMemory.js`, `systems/deedRecord.js`, `systems/heat.js`, `systems/stationContacts.js`, `systems/titles.js` |
| `survivorPod:resolved` | `systems/survivorPod.js` | `systems/uniqueWrecks.js` |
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
| `swarm:affix` | — | `runtime/entityVitals.js`, `systems/survivalAnnounce.js` |
| `swarm:announce` | `ai/kinds/tug.js`, `systems/capitalBossRuntime.js`, `systems/swarmCourseTwists.js` ×2 | `ui/swarmJuiceHud.js` |
| `swarm:arenaEntered` | `systems/world.js` | `audio/audioSystem.js`, `render/renderer.js` |
| `swarm:arenaLights` | `data/encounters/8303-the-blackout-courier.js`, `systems/swarmCourseTwists.js` | `render/sectorDimmer.js` |
| `swarm:bonusChip` | `systems/swarmCourseTwists.js` | — |
| `swarm:bossDown` | — | `audio/audioSystem.js`, `audio/bandScore.js`, `audio/feelVerbCues.js`, `render/feel.js`, `render/timeBeats.js`, `systems/castNotices.js`, `systems/heroBeat.js`, `systems/runSession.js`, `systems/survivalResults.js`, `ui/floatingText.js`, `ui/swarmJuiceHud.js` |
| `swarm:bossHp` | — | `audio/bandScore.js`, `systems/survivalAnnounce.js`, `systems/survivalResults.js`, `systems/swarmCourseTwists.js`, `ui/floatingText.js`, `ui/swarmJuiceHud.js` |
| `swarm:bossIntro` | — | `audio/bandScore.js`, `render/feel.js`, `render/timeBeats.js`, `ui/swarmJuiceHud.js` |
| `swarm:bossMove` | `ui/capitalBossOverlayMount.js` ×2, `ui/toasts.js` | `ui/swarmJuiceHud.js` |
| `swarm:broodAggression` | `systems/swarmBrood.js` | — |
| `swarm:broodBurst` | `systems/swarmBrood.js` ×2 | `render/floorMarks.js`, `render/vfx.js` |
| `swarm:broodCounter` | `systems/swarmBrood.js` ×3 | — |
| `swarm:broodDeathPositions` | `systems/swarmBrood.js` | `systems/swarmLegendaries.js` |
| `swarm:broodKills` | `systems/swarmBrood.js` | `render/vfx.js`, `systems/survivalResults.js`, `systems/swarmCardTricks.js`, `systems/swarmChain.js`, `systems/swarmDrops.js`, `systems/swarmElites.js`, `systems/swarmJuice.js`, `systems/swarmSupply.js` |
| `swarm:broodProjectileHit` | `systems/swarmBrood.js` | — |
| `swarm:broodRemains` | `systems/swarmBrood.js` | `systems/combat.js` |
| `swarm:broodRemainsSpent` | `systems/swarmBrood.js` | `systems/combat.js` |
| `swarm:broodReserve` | `systems/swarmBrood.js` | `systems/survivalAnnounce.js` |
| `swarm:broodShielded` | `systems/swarmBrood.js` | — |
| `swarm:broodTelegraph` | `systems/swarmBrood.js` | `systems/survivalAnnounce.js` |
| `swarm:broodTeslaHit` | `systems/swarmBrood.js` | — |
| `swarm:callinQueued` | — | `ui/contextWheel.js` |
| `swarm:callinStrike` | — | `audio/audioSystem.js`, `render/floorMarks.js`, `render/vfx.js` |
| `swarm:callinTelegraph` | — | `audio/audioSystem.js`, `render/vfx.js` |
| `swarm:chain` | — | `audio/audioSystem.js`, `render/renderer.js`, `systems/survivalResults.js`, `systems/survivalRun.js`, `systems/swarmJuice.js`, `ui/survivalHud.js`, `ui/swarmJuiceHud.js` |
| `swarm:chainBest` | — | `systems/survivalResults.js` |
| `swarm:chainBroken` | — | `audio/audioSystem.js`, `systems/swarmJuice.js`, `ui/survivalHud.js` |
| `swarm:cryoWeather` | — | `systems/swarmJuice.js` |
| `swarm:dareBroken` | — | `systems/survivalAnnounce.js` |
| `swarm:dareKept` | — | `systems/survivalAnnounce.js` |
| `swarm:dropRequested` | `systems/swarmCourseTwists.js` | `systems/swarmDrops.js` |
| `swarm:event` | `systems/swarmEvents.js` | `render/renderer.js`, `ui/swarmWagerPrompt.js` |
| `swarm:eventTelegraphed` | `systems/swarmEvents.js` | `ui/swarmWagerPrompt.js` |
| `swarm:eventVerdict` | `ui/swarmWagerPrompt.js` | `systems/survivalRun.js`, `systems/swarmEvents.js` |
| `swarm:floorPadBought` | — | `systems/survivalArena.js`, `systems/swarmCourseTwists.js`, `systems/swarmDares.js`, `ui/floatingText.js` |
| `swarm:floorSaleRequested` | `systems/swarmCourseTwists.js` | `systems/swarmFloor.js` |
| `swarm:freightRiders` | — | `systems/swarmCourseTwists.js` |
| `swarm:hiveSacKilled` | — | `systems/survivalAnnounce.js` |
| `swarm:hunt` | — | `ui/threatHalo.js` |
| `swarm:killPopup` | — | `ui/swarmJuiceHud.js` |
| `swarm:masteryStamp` | — | `ui/swarmJuiceHud.js` |
| `swarm:openingBeatEnded` | — | `systems/swarmArena.js` |
| `swarm:overdrive` | — | `systems/swarmJuice.js`, `ui/survivalHud.js` |
| `swarm:pair` | `systems/swarmCardTricks.js`, `systems/telekinesis.js`, `systems/weapons.js` ×2 | `systems/swarmCardTricks.js` |
| `swarm:pressureSpend` | — | `systems/survivalResults.js` |
| `swarm:pressureTelegraph` | — | `systems/survivalAnnounce.js` |
| `swarm:rankUp` | — | `render/vfx.js` |
| `swarm:returnToSender` | — | `systems/swarmCourseTwists.js` |
| `swarm:roundClear` | — | `audio/bandScore.js`, `audio/feelVerbCues.js`, `render/renderer.js`, `render/timeBeats.js`, `ui/swarmJuiceHud.js` |
| `swarm:roundFacts` | `systems/swarmCourseTwists.js` | `systems/swarmDares.js` |
| `swarm:roundSlam` | — | `audio/bandScore.js`, `render/renderer.js`, `ui/swarmJuiceHud.js` |
| `swarm:roundTurn` | `systems/swarmCourseTwists.js` | `audio/bandScore.js` |
| `swarm:scoreboardToggle` | `ui/input.js` ×2 | `ui/swarmJuiceHud.js` |
| `swarm:scrapSwept` | — | `render/renderer.js` |
| `swarm:smartBomb` | — | `audio/audioSystem.js`, `render/floorMarks.js`, `render/vfx.js` |
| `swarm:stallReleased` | — | `systems/survivalAnnounce.js` |
| `swarm:targetLocked` | `systems/survivalAnnounce.js` | `systems/survivalRecords.js`, `ui/swarmTeaching.js` |
| `swarm:teach` | `systems/survivalAnnounce.js` | `ui/swarmTeaching.js` |
| `swarm:teachRetired` | — | `audio/audioSystem.js` |
| `swarm:teachShown` | — | `systems/onboarding.js` |
| `swarm:word` | — | `ui/swarmJuiceHud.js` |
| `swarmBoss:chunks` | — | `systems/capitalBossRuntime.js` |
| `swarmBoss:formationBroken` | — | `systems/heroBeat.js` |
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
| `target:noneInReach` | — | `ui/hud.js` |
| `tech:researched` | `systems/ships.js` | `audio/audioSystem.js`, `systems/onboarding.js`, `systems/ships.js`, `systems/telemetry.js` |
| `telekinesis:cast` | `systems/telekinesis.js` ×2 | `audio/feelVerbCues.js`, `render/camera.js`, `systems/gamepad.js`, `systems/survivalRecords.js`, `systems/swarmDares.js`, `systems/telemetry.js`, `ui/swarmTeaching.js` |
| `telekinesis:end` | `systems/telekinesis.js` ×2 | `audio/feelVerbCues.js` |
| `telekinesis:enter` | `systems/telekinesis.js` | `render/feel.js`, `systems/survivalRecords.js` |
| `telekinesis:haulThrown` | `systems/telekinesis.js` | `systems/haul.js` |
| `telekinesis:refused` | `systems/telekinesis.js` ×3 | `audio/feelVerbCues.js`, `systems/telemetry.js` |
| `terrainAnchors:replenished` | `systems/terrainAnchors.js` | — |
| `tether:attached` | `combat/attachments.js` | `audio/audioSystem.js`, `features/convoyRaid/runtime.js`, `render/authoredMotion.js`, `render/shipMicroMotion.js`, `render/vfx.js`, `sports/kineticLeague/live.js`, `systems/bracket.js`, `systems/encounterDirector.js`, `systems/impulseCharges.js`, `systems/nemesis.js`, `systems/presentationOrchestrator.js`, `systems/redKite.js`, `systems/scenarioRuntime.js`, `systems/surrenderRecovery.js`, `systems/tacticalAI.js`, `systems/telemetry.js`, `systems/tensionDirector.js`, `ui/masslineHud.js`, `ui/prompts/bulkHaulTag.js` |
| `tether:broke` | `systems/tetherGameplay.js` ×3 | `audio/audioSystem.js`, `careers/origins/careerOrigins.js`, `render/shipMicroMotion.js`, `systems/faction_understory.js`, `systems/lineProgression.js`, `systems/onboarding.js`, `systems/surrenderRecovery.js`, `ui/stuntCallout.js` |
| `tether:broken` | `combat/attachments.js` | `audio/audioSystem.js`, `combat/kernel.js`, `features/counterweightCircuit/physical.js`, `gallery/orbital/system.js`, `render/renderer.js`, `render/vfx.js`, `sports/kineticLeague/live.js`, `systems/capitalBossEncounters.js`, `systems/encounterDirector.js`, `systems/ilexArk.js`, `systems/impulseCharges.js`, `systems/missions.js`, `systems/plants/jobBorrowedAccordingToYou.js`, `systems/presentationOrchestrator.js`, `systems/ruud.js`, `systems/scenarioRuntime.js`, `systems/surrenderRecovery.js`, `systems/tacticalAI.js`, `systems/tetherGameplay.js`, `systems/vesper.js`, `systems/volatileExposure.js`, `ui/masslineHud.js`, `ui/swarmTeaching.js` |
| `tether:couplerLock` | `systems/tetherGameplay.js` | — |
| `tether:cut` | `systems/tetherGameplay.js` | `audio/audioSystem.js`, `render/vfx.js`, `systems/flightV3.js`, `systems/gamepad.js`, `systems/masslineThrow.js`, `systems/mining.js`, `systems/onboarding.js` ×2, `systems/plants/jobBorrowedAccordingToYou.js`, `systems/ruud.js`, `systems/vesper.js`, `ui/stuntCallout.js` |
| `tether:cutDenied` | `systems/tetherGameplay.js` | — |
| `tether:detached` | — | `systems/missions.js` |
| `tether:latchDenied` | `systems/masslineSnares.js`, `systems/tetherGameplay.js` ×8 | `render/authoredMotion.js`, `systems/onboarding.js`, `testing/lab/proofSixtySeconds.js`, `ui/masslineHud.js` |
| `tether:latched` | `systems/tetherGameplay.js` | `audio/audioSystem.js`, `careers/origins/careerOrigins.js`, `render/vfx.js`, `systems/fields.js`, `systems/flightV3.js`, `systems/flybyFocus.js`, `systems/gamepad.js`, `systems/heistFacilities.js`, `systems/lawSecurity.js`, `systems/lineProgression.js`, `systems/longBerth.js`, `systems/missions.js` ×3, `systems/onboarding.js` ×7, `systems/ruud.js`, `systems/struckBellRuntime.js`, `systems/surrenderRecovery.js`, `systems/survivalRecords.js`, `systems/survivorPod.js`, `systems/swarmArena.js`, `systems/swarmBossTricks.js`, `systems/swarmCardTricks.js`, `systems/swarmDares.js`, `systems/telemetry.js`, `systems/tetherGameplay.js`, `systems/vesper.js`, `testing/bots/runner.js`, `testing/lab/proofSixtySeconds.js`, `ui/hud.js`, `ui/masslineHud.js`, `ui/prompts/bulkHaulTag.js`, `ui/stuntCallout.js`, `ui/swarmTeaching.js` |
| `tether:lineControlDenied` | `systems/tetherGameplay.js` | — |
| `tether:massWeighed` | `systems/masslineTelemetry.js` | `systems/economyContracts.js` |
| `tether:nearBreak` | `combat/attachments.js` | `audio/audioSystem.js`, `systems/onboarding.js` ×2, `systems/presentationOrchestrator.js` |
| `tether:rebound` | `combat/attachments.js` | `audio/audioSystem.js`, `systems/haul.js`, `systems/impulseCharges.js`, `ui/freightTalk.js`, `ui/swarmJuiceHud.js` |
| `tether:reel` | `combat/attachments.js` | `audio/audioSystem.js`, `systems/missions.js`, `systems/onboarding.js`, `systems/surrenderRecovery.js`, `systems/telemetry.js` |
| `tether:reelPump` | `systems/masslineTelemetry.js` | `render/authoredMotion.js`, `ui/stuntCallout.js` |
| `tether:releaseRated` | `systems/tetherGameplay.js` ×4 | `audio/audioSystem.js`, `render/feel.js`, `render/vfx.js`, `systems/capitalBossRuntime.js`, `systems/economy.js`, `systems/gamepad.js`, `systems/haul.js`, `systems/heroBeat.js`, `systems/missions.js`, `systems/plants/jobFreeLunch.js`, `systems/plants/tumblerVaultHeist.js`, `systems/presentationOrchestrator.js`, `systems/struckBellRuntime.js`, `systems/swarmJuice.js`, `systems/telemetry.js`, `systems/tetherGameplay.js`, `systems/titles.js`, `testing/bots/runner.js`, `ui/masslineHud.js` |
| `tether:released` | `systems/tetherGameplay.js` ×3 | `render/authoredMotion.js`, `render/camera.js`, `render/floorMarks.js`, `render/renderer.js`, `render/shipMicroMotion.js`, `render/vfx.js`, `systems/asteroidSites.js`, `systems/barkDirector.js`, `systems/collisionConsequences.js`, `systems/combat.js`, `systems/faction_understory.js`, `systems/lineProgression.js`, `systems/onboarding.js` ×3, `systems/ruud.js`, `systems/surrenderRecovery.js`, `systems/tumbleStates.js`, `systems/vesper.js`, `systems/world.js`, `ui/hud.js`, `ui/prompts/bulkHaulTag.js` |
| `tether:snagCleared` | `systems/tetherGameplay.js` | `ui/stuntCallout.js` |
| `tether:snagged` | `systems/tetherGameplay.js` | `audio/audioSystem.js` |
| `tether:snapCatch` | `systems/masslineTelemetry.js` | `render/authoredMotion.js`, `systems/plants/otherSide.js`, `systems/plants/radioObserverMercy.js`, `systems/plants/towWatch.js`, `ui/stuntCallout.js` |
| `tether:strain` | `systems/tetherGameplay.js` | `audio/audioSystem.js`, `render/authoredMotion.js`, `systems/missions.js`, `systems/onboarding.js`, `systems/scenarioRuntime.js` |
| `tether:tractorCapture` | `systems/tetherGameplay.js` | — |
| `tether:whipImpact` | `systems/masslineImpacts.js` | `render/feel.js`, `render/floorMarks.js`, `render/vfx.js`, `systems/capitalBossEncounters.js`, `systems/capitalBossRuntime.js`, `systems/collisionConsequences.js`, `systems/combat.js`, `systems/lineHeads.js` ×2, `systems/masslineImpactDamage.js`, `systems/missions.js`, `systems/onboarding.js` ×3, `systems/plants/tumblerVaultHeist.js`, `systems/presentationOrchestrator.js`, `systems/survivalArena.js`, `systems/swarmDrops.js`, `systems/tumbleStates.js`, `testing/bots/runner.js`, `ui/swarmTeaching.js` |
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
| `towlineTable:course` | — | `systems/towlineTable.js` |
| `towlineTable:offer` | `systems/towlineTable.js` | `ui/towlineTablePrompt.js` |
| `traffic:anvilSpillReturned` | `systems/anvilWork.js` | — |
| `traffic:anvilTransfer` | `systems/anvilWork.js` | — |
| `traffic:ceresCausalChain` | — | `audio/audioSystem.js`, `systems/stationContacts.js` |
| `traffic:freightTallied` | `systems/trafficRoleOps.js` | — |
| `traffic:haulerRegroup` | `systems/trafficRoleOps.js` | `systems/barkDirector.js` |
| `traffic:nearMiss` | — | `systems/bandRadio.js`, `systems/barkDirector.js` |
| `traffic:nearMissFlash` | — | `render/renderer.js` |
| `traffic:nearMissPlant` | — | `systems/bandRadio.js` |
| `traffic:oreCollected` | `systems/trafficRoleOps.js` | `render/authoredMotion.js`, `render/npcJobSignatureVfx.js` |
| `traffic:passengerLinerReceipt` | `systems/trafficJobOps.js` | `ui/marketNews.js` |
| `traffic:passengerLinerSuspended` | `systems/trafficCausalChainOps.js` | `ui/marketNews.js` |
| `traffic:richSeamHelpReserved` | `systems/trafficRecoveryOps.js` | `systems/barkDirector.js` |
| `traffic:spillNoticed` | `systems/trafficRoleOps.js` | `systems/barkDirector.js` |
| `traffic:vesselRelinquished` | `systems/traffic.js` | — |
| `travelLanes:slingRingPass` | — | `ui/toasts.js` |
| `tug:won` | `systems/missionStoryOps.js` | — |
| `tumblerVault:clampPulled` | `systems/plants/tumblerVaultHeist.js` | — |
| `tumblerVault:sentriesAlerted` | `systems/plants/tumblerVaultHeist.js` | — |
| `tumblerVault:townNoticed` | `systems/plants/tumblerVaultHeist.js` | — |
| `tumblerVault:unsealed` | `systems/plants/tumblerVaultHeist.js` | — |
| `tutorial:finished` | `systems/onboarding.js` | `save/saveSystem.js`, `systems/achievements.js`, `systems/livingPoiBehaviors.js`, `systems/missions.js`, `systems/presentationAdapters.js`, `systems/story.js`, `ui/marketNews.js` |
| `tutorial:say` | `systems/onboarding.js` | `audio/audioSystem.js`, `systems/story.js`, `ui/marketNews.js`, `ui/station/stationArrival.js`, `ui/station/stationLife.js` |
| `ui:abandonMission` | `ui/screens/missionLog.js` ×2 | `systems/missions.js` |
| `ui:acceptMission` | `testing/bots/adventureRoute.js`, `ui/adventureDecisions.js` | `systems/missions.js` |
| `ui:applyLoadoutPreset` | `ui/station/screens/shipworks.js` | `systems/ships.js` |
| `ui:bulkHaulTag` | `ui/prompts/bulkHaulTag.js` | `ui/miningHud.js` |
| `ui:bulkHaulTagCleared` | `ui/prompts/bulkHaulTag.js` | `ui/miningHud.js` |
| `ui:buy` | — | `systems/economy.js` |
| `ui:buyModule` | — | `systems/onboarding.js`, `systems/ships.js`, `systems/telemetry.js` |
| `ui:buyPayload` | `ui/station/screens/shipworks.js` | `systems/bombs.js` |
| `ui:buyShip` | `ui/station/screens/shipworks.js` | `systems/ships.js` |
| `ui:cancel` | `ui/input.js` ×2 | `ui/screens/crucibleDraft.js` |
| `ui:closeAll` | `main.js`, `ui/loadingPresenter.js`, `ui/screens/crucible.js` ×3 | `ui/uiRoot.js` |
| `ui:closeCargo` | `ui/input.js` ×3 | `ui/hud.js` |
| `ui:closeComms` | `ui/input.js` ×2 | `ui/comms.js` |
| `ui:closeFieldBuild` | `ui/input.js` | — |
| `ui:closeScreen` | `ui/pilotCards.js` | `ui/uiRoot.js` |
| `ui:confessionalChoose` | `ui/special500ConfessionalPrompt.js` | `systems/special500Confessional.js` |
| `ui:confessionalReady` | `ui/special500ConfessionalPrompt.js` ×4 | `systems/special500Confessional.js` |
| `ui:confirm` | `ui/input.js` ×3 | `audio/audioSystem.js` |
| `ui:contextWheelToggle` | `ui/orrery/hudAdapter.js` | `ui/contextWheel.js` |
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
| `ui:entityDrawer` | `ui/entityLinks.js` ×3 | `ui/commsRadial.js`, `ui/globalFind.js` |
| `ui:entityRoute` | `ui/entityLinks.js` | `systems/routeFollower.js` |
| `ui:factionPresenceService` | `ui/station/serviceQuotes.js` | `systems/factionPresence.js` |
| `ui:fitModule` | — | `systems/onboarding.js`, `systems/ships.js` |
| `ui:fitPayload` | `ui/station/screens/shipworks.js` | `systems/bombs.js` |
| `ui:fleetOrder` | `ui/asteroid/asteroidScreen.js`, `ui/screens/automationPanel.js` | `systems/automation.js`, `systems/wingmen.js` |
| `ui:globalFind` | `ui/input.js` ×2, `ui/screens/pause.js` ×2 | `ui/globalFind.js` |
| `ui:heliosBay7Scan` | — | `systems/story.js` |
| `ui:kurtzInteract` | `ui/station/barContacts.js` | `systems/story.js` |
| `ui:loadingHidden` | `ui/loadingPresenter.js` | `core/gameStartRecovery.js`, `core/hitchRecorder.js`, `main.js`, `ui/swarmJuiceHud.js`, `ui/swarmTeaching.js`, `ui/uiRoot.js` |
| `ui:loadingHoldReleased` | `ui/loadingPresenter.js` | `main.js` |
| `ui:manifestAction` | `ui/screens/manifest.js` | `systems/manifestGame.js` |
| `ui:manifestOpen` | `ui/screens/manifest.js` | `systems/manifestGame.js` |
| `ui:manifestStart` | `ui/screens/manifest.js` | `systems/manifestGame.js` |
| `ui:navigate` | `ui/input.js` ×7 | — |
| `ui:nextPracticeShip` | `ui/input.js` ×2 | — |
| `ui:popScreen` | `ui/chart/chartScreen.js`, `ui/screens/achievements.js`, `ui/screens/automationPanel.js`, `ui/screens/credits.js`, `ui/screens/crucible.js` ×4, `ui/screens/manifest.js`, `ui/screens/pilotTree.js`, `ui/screens/sandbox.js`, `ui/screens/statistics.js`, `ui/screens/techTree.js` | `ui/uiRoot.js` |
| `ui:prepareBombRack` | `systems/ships.js` | `systems/bombs.js` |
| `ui:previewBombRackPreparation` | `systems/ships.js`, `ui/station/screens/shipworks.js` | `systems/bombs.js` |
| `ui:purchaseFrontierRumor` | `ui/station/screens/bar.js` | `systems/world.js` |
| `ui:purchaseSurveyData` | `ui/station/screens/bar.js` | `systems/world.js` |
| `ui:pushScreen` | `main.js`, `systems/story.js`, `ui/loadingPresenter.js`, `ui/mapAuthority.js`, `ui/pilotCards.js`, `ui/screens/crucible.js` ×2, `ui/screens/gameOver.js`, `ui/signalInvestigationPrompt.js`, `ui/station/cinderDepartureConversation.js`, `ui/station/cinderReturnConversation.js`, `ui/station/furnaceDetailConversation.js`, `ui/station/heliosCampaignHandoff.js`, `ui/station/screens/bar.js` ×2, `ui/station/screens/industry.js`, `ui/station/stationApp.js` | `ui/pilotCards.js`, `ui/uiRoot.js` |
| `ui:replaceScreen` | — | `ui/uiRoot.js` |
| `ui:saveLoadoutPreset` | `ui/station/screens/shipworks.js` | `systems/ships.js` |
| `ui:screenLoadingDone` | `ui/screens/mainMenu.js` ×2 | `ui/loadingPresenter.js` |
| `ui:screenTop` | `ui/screenManager.js` | `audio/audioSystem.js`, `render/renderer.js`, `systems/onboarding.js`, `ui/bandHud.js`, `ui/comms.js`, `ui/kit/temperature.js`, `ui/uiRoot.js` ×2, `ui/wingmanRadial.js` |
| `ui:selectBreak` | `ui/input.js` | `systems/input.js` |
| `ui:sell` | `ui/station/screens/contracts.js` | `systems/economy.js` |
| `ui:sellModule` | `ui/station/screens/shipworks.js` | `systems/ships.js` |
| `ui:sellPayload` | `ui/station/screens/shipworks.js` | `systems/bombs.js` |
| `ui:service` | `ui/adventureDecisions.js`, `ui/station/screens/market.js`, `ui/station/stationApp.js` ×3 | `systems/economy.js` |
| `ui:setActiveShip` | `ui/station/screens/shipworks.js` ×2 | `systems/ships.js` |
| `ui:setCourse` | `data/encounters/1210-the-deadweight.js`, `features/breakwaterSpur/runtime.js` ×3, `features/cinderglassJob/runtime.js` ×2, `features/rigWorkshop/jobs.js` ×3, `features/rigWorkshop/runtime.js` ×2, `features/salvageTender/runtime.js`, `features/shipbreakingYard/runtime.js` ×2, `systems/borrowedSun.js`, `systems/economy.js` ×2, `systems/factionPresence.js`, `systems/faction_choir.js`, `systems/faction_helix.js`, `systems/faction_meridian.js`, `systems/faction_understory.js`, `systems/ilexArk.js`, `systems/lamplighter.js`, `systems/missions.js` ×3, `systems/palletJack.js`, `systems/practiceYard.js`, `systems/redKite.js`, `systems/scanner.js` ×4, `systems/shipjack.js`, `systems/tallyThree.js`, `systems/towlineTable.js`, `testing/bots/adventureRoute.js`, `ui/chart/chartMinimap.js`, `ui/chart/chartScreen.js` ×4, `ui/contactHailPrompt.js`, `ui/input.js`, `ui/market/tradeLogic.js`, `ui/screens/footprint.js` ×2, `ui/station/cinderDepartureConversation.js`, `ui/station/cinderReturnConversation.js`, `ui/station/heliosCampaignHandoff.js`, `ui/station/screens/bar.js` | `systems/world.js` |
| `ui:setShipAppearance` | `ui/screens/raceBoard.js`, `ui/station/screens/shipworks.js` | `systems/ships.js` |
| `ui:setShipName` | `ui/station/screens/shipworks.js` | `systems/ships.js` |
| `ui:setShopGoal` | `ui/station/screens/shipworks.js` ×2 | `systems/ships.js` |
| `ui:shipjack` | `ui/blackFlag.js` ×5, `ui/blackFlagRegistry.js` ×3 | `systems/shipjack.js` |
| `ui:standbyFeeChoose` | `ui/special500InvoicePrompt.js` | `systems/special500Invoice.js` |
| `ui:talkContact` | `ui/station/screens/bar.js` | `systems/faction_understory.js`, `systems/fenceDesk.js`, `systems/special500PortraitBuoys.js`, `systems/special500Sommelier.js`, `systems/stationContacts.js`, `systems/story.js`, `systems/uniqueWrecks.js` |
| `ui:titleContinueSave` | `ui/screens/mainMenu.js` | `render/renderer.js` |
| `ui:titleDoorIntent` | `ui/screens/mainMenu.js` ×2 | `main.js`, `ui/titleEntry.js` |
| `ui:toast` | `features/counterweightCircuit/runtime.js` ×2, `systems/scanner.js` ×2, `ui/screens/pause.js` | — |
| `ui:toggleCargo` | `ui/input.js` ×3 | `ui/hud.js` |
| `ui:toggleComms` | `ui/bandHud.js`, `ui/input.js` | `ui/comms.js` |
| `ui:toggleFieldBuild` | `ui/input.js` | — |
| `ui:toggleOverview` | `ui/input.js` | `ui/hud.js` |
| `ui:trackMission` | `ui/chart/chartScreen.js` ×2, `ui/screens/missionLog.js` ×3, `ui/station/cinderDepartureConversation.js`, `ui/station/furnaceDetailConversation.js`, `ui/station/heliosCampaignHandoff.js`, `ui/station/screens/contracts.js` ×2 | `systems/missions.js`, `systems/onboarding.js` |
| `ui:transferParkedCargo` | `ui/station/screens/shipworks.js` | `systems/cargo.js` |
| `ui:undock` | — | `ui/input.js` |
| `ui:unfitModule` | — | `systems/ships.js` |
| `ui:unfitPayload` | `ui/station/screens/shipworks.js` | `systems/bombs.js` |
| `ui:unlockTech` | `ui/screens/techTree.js` | `systems/ships.js` |
| `ui:upgradeBombRack` | `ui/station/screens/shipworks.js` | `systems/bombs.js` |
| `ui:wingOrder` | `ui/wingmanRadial.js` | `systems/automation.js` |
| `ui:wingmanRadial` | `ui/input.js` | `ui/wingmanRadial.js` |
| `understory:compostRunComplete` | `systems/faction_understory.js` | — |
| `understory:gardenFed` | `systems/faction_understory.js` | — |
| `understory:gardenSeeded` | `systems/faction_understory.js` | — |
| `understory:gardenStage` | `systems/faction_understory.js` | — |
| `understory:playerGrowth` | `systems/faction_understory.js` ×2 | `systems/missions.js` |
| `uniqueLoot:choirBellPulse` | `systems/uniqueLootAbilities.js` | — |
| `uniqueLoot:nestbreakerSplit` | `systems/uniqueLootAbilities.js` | — |
| `uniqueLoot:paleCoilBlink` | `systems/uniqueLootAbilities.js` | — |
| `uniqueWreck:bearingFixed` | `systems/uniqueWrecks.js` | `audio/audioSystem.js`, `systems/missions.js`, `ui/discoveryPlate.js` |
| `uniqueWreck:blackBoxRecovered` | `systems/uniqueWrecks.js` | — |
| `uniqueWreck:choiceBlocked` | `systems/uniqueWrecks.js` | — |
| `uniqueWreck:choose` | `systems/missionObjectiveOps.js`, `systems/uniqueWreckEncounterScripts.js`, `ui/recoveryEncounterPrompt.js` | `systems/uniqueWrecks.js` |
| `uniqueWreck:complicationScheduled` | `systems/uniqueWrecks.js` | `ui/marketNews.js` |
| `uniqueWreck:complicationTriggered` | `systems/uniqueWrecks.js` ×3 | `systems/missions.js` |
| `uniqueWreck:decisionReady` | `systems/uniqueWrecks.js` | `systems/missions.js`, `ui/recoveryEncounterPrompt.js` |
| `uniqueWreck:decisionRequest` | — | `systems/uniqueWrecks.js` |
| `uniqueWreck:encounterActivated` | `systems/uniqueWrecks.js` | `systems/missions.js` |
| `uniqueWreck:encounterCompleted` | `systems/uniqueWrecks.js` | — |
| `uniqueWreck:encounterRequested` | `systems/uniqueWrecks.js` ×2 | — |
| `uniqueWreck:resolved` | `systems/uniqueWrecks.js` | `systems/missions.js`, `systems/stationContacts.js`, `systems/traffic.js`, `ui/recoveryEncounterPrompt.js` |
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
| `verb:used` | `systems/onboarding.js` | `systems/telemetry.js` |
| `verge:checkpointCleared` | `systems/faction_verge.js` | — |
| `verge:lawWoke` | `systems/worldPressure.js` | — |
| `vesper:met` | `systems/vesper.js` | — |
| `vesper:note` | `systems/vesper.js` | — |
| `vesper:performance` | `systems/vesper.js` | — |
| `vesper:phraseProgress` | `systems/vesper.js` | — |
| `vesper:voice` | `systems/vesper.js` ×2 | — |
| `vestaOreCache:choose` | `ui/recoveryEncounterPrompt.js` | `systems/world.js` |
| `vestaOreCache:decisionReady` | `systems/worldCacheRecovery.js` | `ui/recoveryEncounterPrompt.js` |
| `vestaOreCache:resolved` | — | `systems/stationContacts.js`, `ui/recoveryEncounterPrompt.js` |
| `vfx:burst` | `systems/capitalBossRuntime.js`, `systems/plants/heistNinthMouthDoor.js`, `systems/plants/jobBellLoad.js`, `systems/plants/jobPlateWithYourName.js`, `systems/plants/jobWrongAddress.js`, `systems/plants/pl17OldRacer.js`, `systems/plants/pl21Lamplighter.js`, `systems/plants/pl27RejectedPlates.js`, `systems/plants/pl47HotContainer.js`, `systems/plants/pl49WeddingConvoy.js`, `systems/plants/pl64TheHeckler.js`, `systems/plants/pl68Leftovers.js`, `systems/plants/pl73RibStreetBall.js`, `systems/plants/pl74PaintPod.js`, `systems/plants/pl76LighthouseBeam.js`, `systems/plants/pl88Crowd.js`, `systems/plants/pl96SomethingBig.js`, `systems/plants/tumblerVaultHeist.js`, `systems/stageKillers.js` ×3 | — |
| `voice:cancel` | `ui/alerts.js` ×2, `ui/survivalHud.js` | `ui/voiceArbiter.js` |
| `voice:centre` | `systems/survivalAnnounce.js`, `ui/calloutVoice.js` | `ui/voiceArbiter.js` |
| `voice:clear` | `ui/survivalHud.js`, `ui/voiceArbiter.js` ×3 | `ui/alerts.js`, `ui/freightTalk.js` |
| `voice:dismiss` | `ui/bindings.js`, `ui/input.js` | `ui/voiceArbiter.js` |
| `voice:floor` | `ui/voiceArbiter.js` | `ui/calloutVoice.js` |
| `voice:say` | `audio/audioSystem.js`, `audio/handlers/world.js`, `features/breakwaterSpur/runtime.js`, `features/salvageOutfits/presentation.js`, `systems/achievements.js`, `systems/castNotices.js`, `systems/mines.js` ×4, `systems/plantSupport.js` ×2, `systems/plants/afterHoursCoach.js`, `systems/plants/anselsDish.js`, `systems/plants/badMagnetPlant.js`, `systems/plants/borrowedBoost.js`, `systems/plants/carriedWord.js`, `systems/plants/kidMechanic.js`, `systems/plants/kindChecker.js`, `systems/plants/loanerGunPlant.js`, `systems/plants/onTheCallPlant.js`, `systems/plants/pl107EmptySlot.js`, `systems/plants/pl129SomebodysCrate.js`, `systems/plants/pl172ShadeMarket.js`, `systems/plants/pl179KesslersNumber.js`, `systems/plants/pl183TheWeather.js`, `systems/plants/pl192AgainMaybe.js`, `systems/plants/pl214PyrrhaBox.js`, `systems/plants/pl257GutterRun.js`, `systems/plants/pl260FiftiethVisit.js`, `systems/plants/pl336LampKeeper.js`, `systems/plants/pl355TheUnit.js`, `systems/plants/pl362NameOnPlate.js` ×2, `systems/plants/rescueDividend.js`, `systems/plants/reversedRobberyPlant.js`, `systems/plants/spareBed.js`, `systems/plants/sponsorshipPlant.js`, `systems/plants/umbrellaCrane.js`, `systems/plants/veteranTapPlant.js`, `systems/survivalAnnounce.js` ×4, `systems/world.js` ×2, `ui/alerts.js`, `ui/hud.js` | `ui/voiceArbiter.js` |
| `voice:surface` | `ui/voiceArbiter.js` ×2 | `audio/audioSystem.js`, `features/salvageOutfits/presentation.js`, `systems/barkDirector.js`, `systems/heliosCuttingCourtesy.js`, `systems/heliosSharedCut.js`, `systems/livingPoiBehaviors.js`, `systems/sectorCast.js`, `systems/story.js`, `systems/vesper.js`, `ui/alerts.js`, `ui/calloutVoice.js`, `ui/freightTalk.js`, `ui/survivalHud.js`, `ui/voiceArbiter.js` |
| `vultures:departed` | — | `systems/barkDirector.js` |
| `vultures:dispatch` | — | `systems/barkDirector.js` |
| `vultures:race` | — | `systems/barkDirector.js` |
| `warrant:acceptPayment` | `ui/warrantOfferPrompt.js` | `systems/warrantHunterWaves.js` |
| `warrant:hunterDisabled` | — | `systems/deedRecord.js` |
| `warrant:hunterEscaped` | — | `systems/deedRecord.js` |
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
| `weapons:vent` | — | `audio/audioSystem.js`, `render/shipMicroMotion.js`, `render/vfx.js`, `systems/ships.js`, `systems/tacticalAI.js` |
| `weather:ionBlackout` | `systems/environmentalMachinery.js` ×2 | — |
| `web:linked` | `combat/tetherWebs.js` | — |
| `weighing:overMass` | `data/encounters/700-the-weighing.js` | — |
| `well:capture` | `systems/fields.js` | — |
| `well:fling` | `systems/fields.js` | `systems/flightV3.js`, `ui/stuntCallout.js` |
| `well:grind` | `systems/fields.js` | `systems/impulseCharges.js` |
| `well:haulerDragged` | `systems/fields.js` | `systems/deedRecord.js`, `systems/traffic.js` |
| `wexTicket:found` | `systems/wexTicket.js` | — |
| `wingMorale:broken` | `systems/wingMorale.js` | — |
| `wingMorale:enraged` | `systems/wingMorale.js` | — |
| `wingMorale:reinforcementBlocked` | `systems/wingMorale.js` | — |
| `wingOrder:accepted` | `systems/automation.js` | `systems/wingmen.js` |
| `wingOrder:blocked` | `systems/automation.js` | `ui/wingmanRadial.js` |
| `wingOrder:converted` | `systems/wingmen.js` | `ui/wingmanRadial.js` |
| `wingOrder:status` | `systems/automation.js` | `ui/wingmanRadial.js` |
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
| `world:playerRelocated` | `systems/world.js` | `core/coreSystem.js`, `core/physics.js`, `render/renderer.js`, `render/vfx.js`, `systems/secondRinse.js` |
| `world:requestJump` | `systems/story.js`, `ui/chart/chartScreen.js` ×2 | `systems/world.js` |
| `world:requestRoute` | `ui/chart/chartScreen.js` ×3 | `systems/world.js` |
| `world:requestSectorScan` | `ui/chart/chartScreen.js` | `systems/world.js` |
| `world:requestUnfiledJump` | `systems/story.js` | `systems/world.js` |
| `world:residency` | `systems/world.js` ×3 | `render/renderer.js` |
| `world:spawnLimited` | `systems/world.js` | — |
| `world:stuckCleared` | `systems/world.js` | — |
| `world:stuckTowAccept` | `ui/stuckTowPrompt.js` | `systems/world.js` |
| `world:stuckTowOffer` | `systems/world.js` | `ui/stuckTowPrompt.js` |
| `world:zoneEntered` | `systems/world.js` | `data/hazardLanguage.js`, `systems/livingPoiBehaviors.js` |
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
| `wreck:settled` | `combat/haulState.js` | `systems/collisionConsequences.js`, `systems/haul.js` |
| `wreck:split` | `systems/hullFracture.js` | `audio/feelVerbCues.js` |
| `wreckCourt:action` | `ui/physicalJobsPrompt.js` | `systems/wreckCourt.js` |
| `wreckCourt:lawFact` | `systems/wreckCourt.js` | `systems/heat.js` |
| `wreckCourt:opened` | `systems/wreckCourt.js` | `ui/physicalJobsPrompt.js` |
| `wreckCourt:result` | `systems/wreckCourt.js` | `ui/physicalJobsPrompt.js` |
| `wreckCourt:ruled` | `systems/wreckCourt.js` | `systems/deedRecord.js`, `systems/warrantHunterWaves.js` |
| `wreckCourt:worldFact` | `systems/wreckCourt.js` | `systems/world.js` |
| `wreckEcology:decayed` | `systems/aftermathWrecks.js` | — |
| `wreckEcology:departed` | `systems/aftermathWrecks.js` | `systems/barkDirector.js`, `systems/uniqueWrecks.js` |
| `wreckEcology:rivalPressured` | `systems/aftermathWrecks.js` | `systems/barkDirector.js` |
| `wreckEcology:scavenged` | `systems/aftermathWrecks.js` | `systems/barkDirector.js` |
| `wreckEcology:seeded` | `systems/aftermathWrecks.js` | — |
| `wreckEcology:spawned` | `systems/aftermathWrecks.js` | `systems/npcJobsRuntime.js` |
| `wreckField:source` | `systems/factionPresence.js`, `systems/salvage.js`, `systems/uniqueWrecks.js` | `systems/aftermathWrecks.js` |
| `wreckMarket:rates` | `systems/rookBooth.js` | — |
| `wreckMission:choiceApplied` | `systems/missionObjectiveOps.js` | — |
| `wreckMission:choose` | `ui/wreckChoicePrompt.js` | `systems/missions.js` |
| `yard:haulLanded` | `systems/yardWinch.js` | — |
| `yard:raidLost` | — | `systems/asteroidSites.js` |
| `yard:slagPoured` | `systems/yardSlag.js` | — |
| `yard:winchReel` | `systems/yardWinch.js` | — |
| `yard:winchTook` | `systems/yardWinch.js` | — |

