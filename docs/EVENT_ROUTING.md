# Event Routing Map — auto-generated

> Regenerate with `npm run build:indexes`. Use `node scripts/sf.mjs where render:canvas-replaced` for lines and tests.
> Literal sends (including queue), subscriptions and local bus wrappers under `src/`. Dynamic names, imported
> helpers and table entries can be absent. A missing endpoint alone does not establish that an event is unused.
> [Page to worker](../src/core/mainToSimEventSurface.js) describes page bus forwarding. Direct `laneBusEmit` calls bypass it.
>
> 2407 events · 10970 routing sites.

## By event (alphabetical)

| Event | Emitters (file) | Subscribers (file) | Page to worker |
|---|---|---|---|
| `ace:defeated` | — | `systems/aceMemory.js` | unlisted |
| `aceMemory:transition` | — | `systems/claims.js`, `systems/deedRecord.js`, `systems/encounterDirector.js`, `ui/discoveryPlate.js` | unlisted |
| `achievement:unlocked` | — | `audio/audioSystem.js`, `systems/plants/radioObserverMercy.js` | forwarded |
| `adventureArenaSite:arc` | `systems/adventureArenaSites.js` | — | unlisted |
| `adventureArenaSite:entered` | `systems/adventureArenaSites.js` | `systems/hazardTotems.js` | unlisted |
| `adventureArenaSite:thermalShock` | `systems/adventureArenaSites.js` | — | unlisted |
| `aftermath:causeExhausted` | `systems/aftermathWrecks.js` | `systems/regionalEcology.js` | unlisted |
| `aftermath:causeRecorded` | `systems/aftermathWrecks.js` | `systems/regionalEcology.js` | unlisted |
| `aftermath:custodyFreight` | `systems/aftermathWrecks.js` | — | unlisted |
| `aftermath:custodySurvivor` | `systems/aftermathWrecks.js` | — | unlisted |
| `aftermath:remedied` | `systems/aftermathWrecks.js` | `systems/regionalEcology.js` | unlisted |
| `aftermathWreck:completed` | `systems/aftermathWrecks.js` ×2 | `systems/alienEcology.js`, `systems/asteroidSites.js`, `systems/combatOutcome.js`, `systems/missions.js`, `systems/stationContacts.js` ×2 | unlisted |
| `aftermathWreck:recorded` | `systems/aftermathWrecks.js` | `render/vfx.js`, `systems/missions.js`, `systems/salvage.js`, `systems/uniqueWrecks.js` | unlisted |
| `aftermathWreck:retired` | `systems/aftermathWrecks.js` ×2 | `systems/alienEcology.js`, `systems/asteroidSites.js`, `systems/combatOutcome.js`, `systems/missions.js` | unlisted |
| `aftermathWreck:siteUnavailable` | `systems/aftermathWrecks.js` | `systems/alienEcology.js` | unlisted |
| `aftermathWreck:spawned` | `systems/aftermathWrecks.js` | `systems/alienEcology.js`, `systems/dyingHull.js`, `systems/lawSecurity.js`, `systems/salvage.js` | unlisted |
| `ai:counterTether` | `ai/sg03ActionPort.js` | `systems/presentationOrchestrator.js` | unlisted |
| `ai:doctrinePhase` | `ai/core/brain.js`, `ai/core/effects.js` ×4 | `audio/audioSystem.js`, `audio/bombAudio.js`, `render/authoredMotion.js`, `render/shipMicroMotion.js`, `render/vfx.js`, `systems/presentationOrchestrator.js`, `systems/scissorwake.js`, `systems/tetherGameplay.js`, `ui/hud.js`, `ui/threatHalo.js` | unlisted |
| `ai:egressExit` | `ai/egressExit.js`, `systems/missionStoryOps.js` | — | unlisted |
| `ai:encounterCommand` | `systems/aiPorts.js` | — | unlisted |
| `ai:flee` | `ai/core/effects.js`, `systems/pirateDisengage.js`, `systems/trafficRoleOps.js`, `systems/wingMorale.js` | `render/authoredMotion.js`, `render/vfx.js`, `systems/barkDirector.js`, `systems/combatOutcome.js`, `systems/encounterDirector.js`, `systems/presentationOrchestrator.js` | unlisted |
| `ai:formationBroken` | `systems/wingMorale.js` | `render/vfx.js` | unlisted |
| `ai:mayday` | `ai/shovePanic.js` | — | unlisted |
| `ai:mind:decision` | — | `systems/presentationOrchestrator.js`, `ui/hud.js` | unlisted |
| `ai:mind:mistake` | — | `systems/presentationOrchestrator.js`, `ui/hud.js` | unlisted |
| `ai:reinforcementScheduled` | — | `systems/barkDirector.js` | unlisted |
| `ai:senseTransition` | `ai/adventureSenses.js` | `audio/audioSystem.js`, `systems/tacticalAI.js`, `ui/hud.js` | unlisted |
| `ai:stateChange` | — | `render/authoredMotion.js`, `systems/combatOutcome.js` | unlisted |
| `ai:telegraph` | `ai/core/effects.js` ×2, `ai/counterplay/live.js`, `ai/kinds/tug.js`, `systems/lawSecurity.js`, `systems/masslineSnares.js`, `systems/mines.js`, `systems/survivalWave.js`, `systems/tacticalAI.js` ×3 | `audio/audioSystem.js`, `audio/bombAudio.js`, `careers/origins/careerOrigins.js`, `render/authoredMotion.js`, `render/shipMicroMotion.js`, `render/vfx.js` ×2, `systems/barkDirector.js`, `systems/presentationOrchestrator.js`, `systems/scissorwake.js`, `systems/survivalResults.js`, `systems/telemetry.js`, `testing/bots/runner.js`, `ui/hud.js`, `ui/survivalHud.js`, `ui/threatHalo.js` | unlisted |
| `ai:ventPress` | `ai/ventPress.js` | — | unlisted |
| `aiTrader:requestTrade` | `systems/trafficEscortOps.js` | `systems/economy.js` | unlisted |
| `alienEcology:blackBoxRecovered` | `systems/world.js` | `systems/world.js` | unlisted |
| `alienEcology:cystRupture` | `systems/alienEcology.js` | — | unlisted |
| `alienEcology:lureDropped` | `systems/impulseCharges.js` | `systems/world.js` | unlisted |
| `alienEcology:nurseryBloom` | — | `systems/world.js` | unlisted |
| `alienEcology:nurseryPowered` | — | `systems/world.js` | unlisted |
| `alienEcology:relaySevered` | — | `systems/world.js` | unlisted |
| `alienEcology:relocateSite` | — | `systems/world.js` | unlisted |
| `alienEcology:vented` | `systems/alienEcology.js` | — | unlisted |
| `ambientComms:register` | `systems/economyContracts.js` | `systems/story.js` | unlisted |
| `ambientComms:toneChanged` | — | `systems/story.js` | unlisted |
| `ambush:clauseDecided` | `systems/encounterDirector.js` | — | unlisted |
| `ambush:clauseFired` | `systems/encounterDirector.js` | — | unlisted |
| `anomaly:bearing` | `systems/scanner.js` | `systems/presentationOrchestrator.js` | unlisted |
| `anomaly:triangulated` | `systems/scanner.js` | `systems/world.js` | unlisted |
| `archive:amnesty` | `systems/faction_archive.js` ×2 | — | unlisted |
| `archive:annotated` | `systems/faction_archive.js` | — | unlisted |
| `archive:cited` | `systems/faction_archive.js` | — | unlisted |
| `archive:copyPublished` | `systems/faction_archive.js` | — | unlisted |
| `archive:copySuppressed` | `systems/faction_archive.js` | — | unlisted |
| `archive:courierArrived` | `systems/faction_archive.js` | — | unlisted |
| `archive:courierHail` | `systems/faction_archive.js` | — | unlisted |
| `archive:courierSpawn` | `systems/faction_archive.js` | — | unlisted |
| `archive:deskRefused` | `systems/faction_archive.js` | — | unlisted |
| `archive:errandExpired` | `systems/faction_archive.js` ×3 | — | unlisted |
| `archive:errandPosted` | `systems/faction_archive.js` ×2 | — | unlisted |
| `archive:errandSettled` | `systems/faction_archive.js` | — | unlisted |
| `archive:expunged` | `systems/faction_archive.js` ×2 | — | unlisted |
| `archive:fieldCastSpawn` | `systems/faction_archive.js` | — | unlisted |
| `archive:fileCirculated` | `systems/faction_archive.js` ×2 | — | unlisted |
| `archive:folioBought` | `systems/faction_archive.js` | — | unlisted |
| `archive:folioRecovered` | `systems/faction_archive.js` | — | unlisted |
| `archive:indexFiled` | `systems/faction_archive.js` | — | unlisted |
| `archive:indexRead` | `systems/faction_archive.js` | — | unlisted |
| `archive:logCopied` | `systems/faction_archive.js` | — | unlisted |
| `archive:markForgiven` | `systems/faction_archive.js` | — | unlisted |
| `archive:marked` | `systems/faction_archive.js` | — | unlisted |
| `archive:penance` | `systems/faction_archive.js` | — | unlisted |
| `archive:redacted` | `systems/faction_archive.js` | — | unlisted |
| `archive:redactionLifted` | `systems/faction_archive.js` | — | unlisted |
| `archive:suppressOffered` | `systems/faction_archive.js` | — | unlisted |
| `archive:tier` | `systems/faction_archive.js` | — | unlisted |
| `asset:deployed` | `systems/automation.js` ×4, `systems/claims.js` | `systems/missions.js`, `systems/onboarding.js`, `systems/story.js` | unlisted |
| `asteroid:chunked` | `systems/environmentMaterials.js`, `systems/mining.js`, `systems/swarmArena.js` | `audio/audioSystem.js`, `render/asteroidMotionPresentation.js`, `render/authoredMotion.js`, `render/vfx.js`, `systems/presentationOrchestrator.js` | unlisted |
| `asteroid:destroyed` | `systems/swarmArena.js`, `world/rockExtraction.js` | `audio/audioSystem.js`, `render/authoredMotion.js`, `render/vfx.js`, `systems/asteroidFormations.js`, `systems/environmentalMachinery.js`, `systems/fieldDepletion.js`, `systems/missions.js`, `ui/prompts/bulkHaulTag.js` | unlisted |
| `audio:cue` | `audio/commissionCues.js`, `combat/kernel.js`, `combat/passageTraps.js` ×2, `features/breakwaterSpur/presentation.js`, `features/industrialDisasters/presentation.js`, `features/rigWorkshop/presentation.js`, `features/salvageTender/presentation.js`, `features/shipbreakingYard/audio.js`, `features/towjaw/presentation.js`, `matter/collectorKnot.js` ×4, `render/feel.js`, `render/scrapClearFlight.js`, `render/trailerStaging.js`, `render/vfx.js` ×2, `render/vfx/handlers/shipDeathHandlers.js` ×2, `render/vfx/handlers/worldHandlers.js`, `render/vfx/tetherCableEventMethods.js`, `render/vfx/updates/trailUpdates.js`, `render/vfx/updates/worldUpdates.js`, `systems/alienEcology.js`, `systems/asteroidSites.js`, `systems/barkDirector.js` ×3, `systems/beacons.js` ×3, `systems/bellhop.js`, `systems/bombs.js`, `systems/bracket.js`, `systems/cargo.js` ×2, `systems/claims.js` ×6, `systems/cloak.js` ×2, `systems/combat.js`, `systems/countermeasures.js` ×2, `systems/crafting.js` ×3, `systems/discoverySound.js`, `systems/docket.js`, `systems/environmentalMachinery.js`, `systems/fields.js` ×3, `systems/flybyFocus.js`, `systems/foundryGateLamp.js`, `systems/foundrySafeRoom.js`, `systems/freightLane.js` ×3, `systems/friendHold.js` ×2, `systems/gyreSnare.js` ×25, `systems/hazardTotems.js`, `systems/heroManeuvers.js` ×4, `systems/hullBurst.js` ×5, `systems/hullFracture.js` ×2, `systems/impulseCharges.js` ×6, `systems/jettisonImpulse.js`, `systems/keplerDeck.js`, `systems/launchTotem.js` ×5, `systems/lineHeads.js`, `systems/machineWork.js` ×5, `systems/massSeed.js` ×2, `systems/masslineThrow.js` ×2, `systems/mining.js` ×2, `systems/momentDetector.js`, `systems/morrow.js`, `systems/phaseBlink.js` ×2, `systems/plantSupport.js` ×2, `systems/plants/anselsDish.js`, `systems/plants/badMagnetPlant.js`, `systems/plants/busDoesntMove.js`, `systems/plants/crowdCoinPlant.js` ×4, `systems/plants/deadLane.js`, `systems/plants/doorstop.js` ×2, `systems/plants/dutchAfterYou.js` ×2, `systems/plants/farBerth.js`, `systems/plants/figureheadPlant.js`, `systems/plants/freeForgePlant.js` ×2, `systems/plants/funnelReturn.js`, `systems/plants/gateGawkerPlant.js`, `systems/plants/glassPays.js` ×3, `systems/plants/goodPatch.js` ×2, `systems/plants/gullDrone.js`, `systems/plants/litter.js`, `systems/plants/loanerGunPlant.js`, `systems/plants/magpieReads.js`, `systems/plants/mascotPlant.js`, `systems/plants/medicMulePlant.js` ×2, `systems/plants/mercies/pl269KindnessLocker.js`, `systems/plants/mercies/pl270StashedMedal.js` ×2, `systems/plants/mercies/pl271MapInTheLid.js` ×2, `systems/plants/mercies/pl272ForwardBeacon.js` ×2, `systems/plants/mercies/pl364KindnessLedger.js`, `systems/plants/mercies/pl365LampGarden.js` ×2, `systems/plants/mercies/pl366RegistryHatch.js` ×2, `systems/plants/mercies/pl367LingeringLift.js`, `systems/plants/mercies/pl368ThankYouSlate.js` ×2, `systems/plants/mercies/pl369LastAllowance.js` ×3, `systems/plants/mercies/pl370HousewarmingPart.js` ×2, `systems/plants/mercies/pl371LaneTithe.js`, `systems/plants/mercies/pl372WreckersCourtesy.js` ×2, `systems/plants/mercies/pl373HearthLamp.js`, `systems/plants/mistaken.js`, `systems/plants/mooringAlarms.js`, `systems/plants/nightBell.js`, `systems/plants/nightlyGhostPlant.js`, `systems/plants/onTheCallPlant.js`, `systems/plants/oneShotShortPlant.js`, `systems/plants/oneYank.js` ×4, `systems/plants/openDoorPlant.js`, `systems/plants/orphanWreck.js`, `systems/plants/otherSide.js` ×2, `systems/plants/paperTrail.js`, `systems/plants/passageWork.js` ×3, `systems/plants/perspective.js`, `systems/plants/pipsCounts.js`, `systems/plants/pl02FenderBender.js`, `systems/plants/pl08Applause.js`, `systems/plants/pl104Inventory.js` ×2, `systems/plants/pl105Standoff.js`, `systems/plants/pl106PartsSled.js`, `systems/plants/pl107EmptySlot.js`, `systems/plants/pl11TheFridge.js`, `systems/plants/pl125UnderPaint.js`, `systems/plants/pl128TheSurge.js`, `systems/plants/pl129SomebodysCrate.js`, `systems/plants/pl12TheSofa.js`, `systems/plants/pl130TheStamp.js`, `systems/plants/pl146FirstCaller.js` ×2, `systems/plants/pl148TheCount.js` ×2, `systems/plants/pl149SeedlingLean.js`, `systems/plants/pl14DoNotTilt.js` ×2, `systems/plants/pl151NoPapers.js` ×2, `systems/plants/pl152TheTally.js`, `systems/plants/pl153TheMinute.js` ×3, `systems/plants/pl155FairTrade.js`, `systems/plants/pl15BoxSeat.js`, `systems/plants/pl171RattleInB.js` ×2, `systems/plants/pl172ShadeMarket.js`, `systems/plants/pl173HesperLight.js` ×2, `systems/plants/pl175First.js`, `systems/plants/pl178SlingshotHour.js`, `systems/plants/pl180ChalkThief.js`, `systems/plants/pl181HotCargo.js`, `systems/plants/pl182FlagTruce.js`, `systems/plants/pl183TheWeather.js`, `systems/plants/pl190DroneRange.js` ×2, `systems/plants/pl191StormLamps.js` ×2, `systems/plants/pl193OneShort.js`, `systems/plants/pl196MirrorRock.js`, `systems/plants/pl199TheJug.js`, `systems/plants/pl19BellsTwin.js`, `systems/plants/pl200TwoTaps.js` ×3, `systems/plants/pl201OddQueue.js` ×2, `systems/plants/pl202KeptBerth.js` ×2, `systems/plants/pl203TheTour.js` ×3, `systems/plants/pl204TheHook.js` ×2, `systems/plants/pl214PyrrhaBox.js`, `systems/plants/pl215SomebodysStall.js` ×2, `systems/plants/pl216BlueMinute.js`, `systems/plants/pl232TheValidInstruction.js` ×4, `systems/plants/pl233TheFreshMark.js` ×2, `systems/plants/pl234TheMiddleSeat.js` ×2, `systems/plants/pl235CleanWeld.js`, `systems/plants/pl236IvesMinute.js`, `systems/plants/pl237HonkAtHeat.js`, `systems/plants/pl238SeeHim.js`, `systems/plants/pl239RowansTap.js`, `systems/plants/pl23AnselsQueue.js`, `systems/plants/pl246WallTime.js` ×4, `systems/plants/pl247TheScandal.js` ×2, `systems/plants/pl252RegularsHour.js` ×2, `systems/plants/pl253WallDent.js`, `systems/plants/pl257GutterRun.js`, `systems/plants/pl258TowAlong.js`, `systems/plants/pl259SpareAndShare.js` ×3, `systems/plants/pl260FiftiethVisit.js` ×2, `systems/plants/pl261OpenTank.js` ×2, `systems/plants/pl262GatheredPile.js`, `systems/plants/pl263LessonAlongside.js` ×2, `systems/plants/pl264LaneLight.js`, `systems/plants/pl266SomebodysSpare.js` ×2, `systems/plants/pl267QueuePass.js` ×2, `systems/plants/pl268WakeGift.js`, `systems/plants/pl333NoQuestionsShelf.js` ×2, `systems/plants/pl334WindBreakChain.js` ×3, `systems/plants/pl335DawnLine.js` ×4, `systems/plants/pl336LampKeeper.js` ×2, `systems/plants/pl337HonorUrn.js` ×3, `systems/plants/pl338TowPost.js` ×3, `systems/plants/pl339SignalMirror.js` ×3, `systems/plants/pl340EchoCount.js` ×3, `systems/plants/pl341RestringBuoys.js` ×2, `systems/plants/pl342BleedVent.js` ×3, `systems/plants/pl343LiftBell.js` ×4, `systems/plants/pl344NeedsList.js` ×3, `systems/plants/pl345KettleWindow.js` ×4, `systems/plants/pl346FixedRope.js` ×2, `systems/plants/pl347SmallHullDrum.js` ×4, `systems/plants/pl348SeamKitchen.js` ×4, `systems/plants/pl349MercyTug.js` ×3, `systems/plants/pl350KeyWall.js` ×4, `systems/plants/pl351SamplePad.js` ×2, `systems/plants/pl352ChalkedName.js` ×2, `systems/plants/pl353CleanStamp.js` ×3, `systems/plants/pl354GoodHullRate.js`, `systems/plants/pl355TheUnit.js` ×2, `systems/plants/pl356ParadeBerth.js`, `systems/plants/pl357WarmGrid.js` ×2, `systems/plants/pl358ApprenticesReturn.js` ×2, `systems/plants/pl359EscortsGift.js` ×2, `systems/plants/pl360RainCheck.js` ×2, `systems/plants/pl361SecondStart.js`, `systems/plants/pl362NameOnPlate.js` ×2, `systems/plants/pl363FamilyRate.js`, `systems/plants/pl63CrowdPleaser.js`, `systems/plants/pl66RedBarrels.js` ×2, `systems/plants/pl67TheGong.js`, `systems/plants/pl68Leftovers.js`, `systems/plants/pl69KilnsTip.js`, `systems/plants/ratRun.js` ×2, `systems/plants/redAtHome.js`, `systems/plants/redMinute.js` ×2, `systems/plants/reversedRobberyPlant.js`, `systems/plants/rungPlant.js`, `systems/plants/ruthsKnock.js` ×3, `systems/plants/sennaReads.js`, `systems/plants/snaggedPod.js`, `systems/plants/sponsorshipPlant.js`, `systems/plants/surrenderDoorPlant.js` ×2, `systems/plants/sweepingLine.js`, `systems/plants/tapCheerPlant.js` ×2, `systems/plants/theArch.js` ×2, `systems/plants/theBrightOne.js` ×3, `systems/plants/theOldTrail.js`, `systems/plants/theShelf.js` ×2, `systems/plants/theWindowThatDoesnt.js` ×2, `systems/plants/threeCount.js` ×3, `systems/plants/tipJar.js`, `systems/plants/twice.js` ×3, `systems/plants/twoRopes.js` ×4, `systems/plants/veteranSeatPlant.js` ×2, `systems/plants/veteranTapPlant.js` ×2, `systems/plants/waveBackPlant.js`, `systems/plants/wrongWay.js`, `systems/pointerBond.js`, `systems/powerVerbs.js`, `systems/practiceYard.js`, `systems/precursorMachines.js` ×5, `systems/presentationAdapters.js` ×2, `systems/presentationOrchestrator.js`, `systems/ravel.js`, `systems/rubric.js`, `systems/ruckus.js`, `systems/ruud.js` ×2, `systems/salvage.js` ×3, `systems/secondRinse.js`, `systems/seekerReturn.js`, `systems/shieldPylons.js` ×3, `systems/shipjack.js`, `systems/solstice.js`, `systems/special500DeathBell.js`, `systems/special500ForgeKaraoke.js`, `systems/special500Spectacle.js`, `systems/stationParts.js`, `systems/stationServices.js` ×2, `systems/strangeCargo.js` ×3, `systems/survivalAnnounce.js`, `systems/survivalArena.js`, `systems/survivorPod.js`, `systems/swarmArena.js`, `systems/swarmChain.js`, `systems/swarmDrops.js` ×2, `systems/swarmElites.js`, `systems/swarmFloor.js` ×9, `systems/swarmJuice.js` ×10, `systems/swarmLegendaries.js` ×2, `systems/swarmSupply.js`, `systems/tacticalAI.js`, `systems/tailgater.js`, `systems/telekinesis.js` ×2, `systems/theBolus.js`, `systems/tumbleStates.js` ×2, `systems/vesper.js`, `systems/volatileExposure.js` ×2, `systems/weapons.js` ×2, `systems/worldClock.js`, `systems/worldEvents/kit.js`, `ui/calloutVoice.js` ×2, `ui/cargoBag.js` ×2, `ui/commsRadial.js` ×4, `ui/contextWheel.js` ×3, `ui/fieldBuild/fieldBuildMode.js`, `ui/hud.js` ×2, `ui/input.js` ×31, `ui/kit/sound.js` ×2, `ui/lineClassMoment.js`, `ui/market/tradeLogic.js`, `ui/pilotCards.js` ×2, `ui/screens/base.js` ×2, `ui/screens/crucible.js` ×2, `ui/screens/missionLog.js` ×16, `ui/shipLedgerPanel.js` ×3, `ui/station/screens/bar.js` ×11, `ui/station/screens/contracts.js` ×4, `ui/station/screens/factions.js`, `ui/station/screens/industry.js` ×7, `ui/station/screens/market.js` ×8, `ui/station/screens/shipworks.js` ×32, `ui/station/stationApp.js` ×6, `ui/station/stationArrival.js`, `ui/station/stationLife.js`, `ui/survivalHud.js`, `ui/swarmJuiceHud.js`, `ui/toasts.js`, `ui/uiFeel.js`, `ui/uiRoot.js` ×4, `ui/wingmanRadial.js` ×5, `world/motionFossil.js` | `audio/audioSystem.js`, `audio/commissionCues.js` | known-unforwarded |
| `audio:foundryPress` | — | `audio/audioSystem.js`, `render/renderer.js` | unlisted |
| `audio:outputDeviceChanged` | `audio/audioSystem.js` | — | known-unforwarded |
| `audio:sfx` | `systems/capitalBossRuntime.js`, `systems/plants/pl35PhoebeQuiet.js`, `systems/plants/pl47HotContainer.js`, `systems/plants/pl49WeddingConvoy.js`, `systems/plants/pl64TheHeckler.js`, `systems/plants/pl65LooseContainer.js`, `systems/plants/pl68Leftovers.js`, `systems/plants/pl96SomethingBig.js`, `systems/plants/tumblerVaultHeist.js`, `systems/stageKillers.js` | — | unlisted |
| `automation:assetDistressed` | `systems/automation.js` | `ui/automationPayoff.js` | unlisted |
| `automation:assetLost` | `systems/automation.js` | `systems/intervention.js`, `systems/lossLedger.js`, `systems/missions.js` | unlisted |
| `automation:assetRepossessed` | `systems/automation.js` | `ui/automationPayoff.js` | unlisted |
| `automation:assetResumed` | `systems/automation.js` | — | unlisted |
| `automation:droneDistressed` | `systems/automation.js` | — | unlisted |
| `automation:droneRecovered` | `systems/automation.js` | — | unlisted |
| `automation:fleetChanged` | `systems/automation.js` ×8, `systems/ships.js` ×2 | `runtime/laneSimulationService.js`, `ui/screens/automationPanel.js` | unlisted |
| `automation:incomeCredited` | `systems/automation.js` ×4 | — | unlisted |
| `automation:offlineSummary` | `systems/automation.js` ×5 | `ui/automationPayoff.js`, `ui/dockArrival.js` | unlisted |
| `automation:outpostRaided` | `systems/automation.js` ×2 | `systems/lossLedger.js` | unlisted |
| `automation:outpostsChanged` | `systems/automation.js` ×11 | `runtime/laneSimulationService.js` | unlisted |
| `automation:programAssigned` | `systems/automation.js` | `systems/missions.js`, `ui/screens/automationPanel.js` | unlisted |
| `automation:programInterrupted` | `systems/alphabet.js` ×3 | — | unlisted |
| `automation:programRejected` | `systems/automation.js` ×2 | `ui/screens/automationPanel.js` | unlisted |
| `automation:reactionAssigned` | `systems/automation.js` | — | unlisted |
| `automation:reactionCleared` | `systems/automation.js` | — | unlisted |
| `automation:traderCycleCompleted` | `systems/automation.js` | `systems/story.js`, `ui/screens/automationPanel.js` | unlisted |
| `band:bearingReceipt` | `systems/bandRadio.js` | `systems/presentationOrchestrator.js` | unlisted |
| `band:bearingRequest` | `systems/bandRadio.js` | `systems/uniqueWrecks.js` | unlisted |
| `band:bearingResolved` | `systems/uniqueWrecks.js` ×2 | `render/authoredMotion.js`, `systems/bandRadio.js` | unlisted |
| `band:bearingUnavailable` | `systems/uniqueWrecks.js` ×3 | `systems/bandRadio.js`, `ui/bandHud.js` | unlisted |
| `band:bed` | `systems/bandRadio.js` | `audio/audioSystem.js` | unlisted |
| `band:cycle` | `ui/input.js` | `systems/bandRadio.js` | forwarded |
| `band:ghostArrived` | `systems/bandRadio.js` | — | unlisted |
| `band:ghostOverheard` | `systems/bandRadio.js` | — | unlisted |
| `band:ghostSpoof` | `ui/bandHud.js` | `systems/bandRadio.js` | forwarded |
| `band:ghostSpoofRefused` | `systems/bandRadio.js` | — | unlisted |
| `band:ghostSpoofSelect` | `ui/bandHud.js` | `systems/bandRadio.js` | forwarded |
| `band:ghostSpoofed` | `systems/bandRadio.js` | `systems/cloak.js` | unlisted |
| `band:lostWantedSearch` | `systems/heat.js` | `systems/bandRadio.js` | unlisted |
| `band:sourceProximity` | — | `systems/bandRadio.js` | unlisted |
| `band:status` | `systems/bandRadio.js` | `ui/bandHud.js`, `ui/chart/chartScreen.js` | unlisted |
| `band:swarmBuildAnnounced` | `systems/bandRadio.js` | `ui/uiRoot.js` | unlisted |
| `band:tune` | `ui/bandHud.js` | `systems/bandRadio.js` | forwarded |
| `bark:triggered` | `systems/nearMissPlant.js`, `systems/scramblePlant.js` | — | unlisted |
| `barkDirector:bodyNearMiss` | `systems/barkDirector.js` | — | unlisted |
| `barkDirector:hullRecognition` | `systems/barkDirector.js` | — | unlisted |
| `barkDirector:silence` | `systems/barkDirector.js` | `audio/audioSystem.js` | unlisted |
| `barkDirector:stuntRecognition` | `systems/barkDirector.js` | — | unlisted |
| `barkDirector:voice` | `features/salvageOutfits/presentation.js`, `systems/bandRadio.js`, `systems/barkDirector.js` ×23, `systems/npcJobsRuntime.js`, `systems/survivorPod.js` ×2, `systems/traffic.js`, `systems/uniqueWrecks.js`, `ui/station/stationArrival.js`, `ui/station/stationLife.js`, `ui/voiceArbiter.js` | `audio/audioSystem.js`, `ui/station/stationArrival.js`, `ui/station/stationLife.js` | known-unforwarded |
| `beacon:deploy` | — | `systems/beacons.js` | unlisted |
| `beacon:deployed` | `systems/beacons.js` | `render/shipMicroMotion.js` | unlisted |
| `beam:denied` | `systems/mining.js` ×6 | `render/authoredMotion.js`, `systems/telemetry.js` | unlisted |
| `beam:repaired` | `systems/combat.js`, `systems/mining.js` | `features/salvageOutfits/index.js` | unlisted |
| `beam:transferred` | `systems/mining.js` | — | unlisted |
| `blade:struck` | `systems/battle.js`, `systems/collisionConsequences.js` | `audio/feelVerbCues.js`, `render/authoredMotion.js`, `render/timeBeats.js`, `render/vfx.js`, `systems/flightV3.js`, `systems/gamepad.js`, `systems/mobile/bridge.js` | unlisted |
| `bombs:armed` | `systems/bombs.js` | `audio/bombAudio.js`, `ui/hud.js` | unlisted |
| `bombs:commanded` | `systems/bombs.js` | — | unlisted |
| `bombs:cycle` | `systems/bombs.js` ×3 | `audio/bombAudio.js`, `ui/hud.js` | unlisted |
| `bombs:denied` | `systems/bombs.js` ×7 | `systems/telemetry.js`, `ui/hud.js` | unlisted |
| `bombs:destroyed` | `systems/bombs.js` | `audio/bombAudio.js`, `render/vfx.js` | unlisted |
| `bombs:detonated` | `systems/bombs.js` | `audio/bombAudio.js`, `render/floorMarks.js`, `render/vfx.js`, `systems/fields.js`, `systems/survivalRecords.js`, `ui/hud.js` | unlisted |
| `bombs:dropped` | `systems/bombs.js` | `audio/bombAudio.js`, `features/kineticCatalysts/runtime.js`, `render/ordnanceMotionPresentation.js`, `systems/nemesis.js`, `systems/onboarding.js`, `systems/telemetry.js`, `ui/hud.js` | unlisted |
| `bombs:fieldEnded` | `systems/bombs.js` | `audio/bombAudio.js`, `render/vfx.js`, `ui/hud.js` | unlisted |
| `bombs:preparationQuoted` | `systems/bombs.js` | `ui/station/screens/shipworks.js` ×2 | unlisted |
| `bombs:preparationSettled` | `systems/bombs.js` | `ui/station/screens/shipworks.js` | unlisted |
| `bombs:primed` | `systems/bombs.js` | `audio/bombAudio.js`, `ui/hud.js`, `ui/stuntCallout.js` | unlisted |
| `bombs:rackChanged` | `systems/bombs.js` | `audio/bombAudio.js`, `ui/hud.js` | unlisted |
| `bombs:redirected` | `systems/bombs.js` | — | unlisted |
| `bombs:released` | `systems/bombs.js` | `audio/bombAudio.js`, `ui/hud.js` | unlisted |
| `bombs:stockChanged` | `systems/bombs.js` ×3, `systems/missionStoryOps.js` | `ui/hud.js` | unlisted |
| `borrowedSun:charter` | `ui/borrowedSunPrompt.js` | `systems/borrowedSun.js` | forwarded |
| `borrowedSun:debtSettle` | `ui/borrowedSunPrompt.js` | `systems/borrowedSun.js` | forwarded |
| `borrowedSun:leaseBuy` | `ui/borrowedSunPrompt.js` | `systems/borrowedSun.js` | forwarded |
| `borrowedSun:lost` | `systems/borrowedSun.js` | `ui/borrowedSunPrompt.js` | unlisted |
| `borrowedSun:offer` | `systems/borrowedSun.js` | `ui/borrowedSunPrompt.js` | unlisted |
| `borrowedSun:phase` | `systems/borrowedSun.js` | `ui/borrowedSunPrompt.js` | unlisted |
| `borrowedSun:route` | `ui/borrowedSunPrompt.js` | `systems/borrowedSun.js` | forwarded |
| `borrowedVoice:disposition` | `ui/borrowedVoicePrompt.js` | `systems/borrowedVoice.js` | forwarded |
| `borrowedVoice:dispositionAccepted` | `systems/borrowedVoice.js` | — | unlisted |
| `borrowedVoice:fragmentRecovered` | `systems/borrowedVoice.js` | — | unlisted |
| `borrowedVoice:offer` | `systems/borrowedVoice.js` | `ui/borrowedVoicePrompt.js` | unlisted |
| `boss:defeated` | `systems/world.js` | `systems/survivalAnnounce.js` | unlisted |
| `boss:plateDetached` | `systems/capitalBossRuntime.js` | — | unlisted |
| `bouncer:banned` | `systems/bouncer.js` | — | unlisted |
| `bouncer:ejected` | `systems/bouncer.js` | — | unlisted |
| `bouncer:muscleHired` | `systems/bouncer.js` | — | unlisted |
| `bouncer:muscleShove` | `systems/bouncer.js` | — | unlisted |
| `bouncer:muscleStandDown` | `systems/bouncer.js` | — | unlisted |
| `bouncer:offense` | `systems/bouncer.js` | — | unlisted |
| `bouncer:vipDischarge` | `systems/bouncer.js` | — | unlisted |
| `bouncer:vipEarned` | `systems/bouncer.js` | — | unlisted |
| `bouncer:wanted` | `systems/bouncer.js` | — | unlisted |
| `bouncer:wantedCleared` | `systems/bouncer.js` | — | unlisted |
| `bouncer:warned` | `systems/bouncer.js` | — | unlisted |
| `bounty:cleared` | `systems/economy.js` | `systems/deedRecord.js`, `systems/heat.js`, `systems/provenanceLedger.js` | unlisted |
| `bounty:cooled` | `systems/heat.js` | `systems/barkDirector.js` | unlisted |
| `bracket:bank` | `systems/bracket.js` | — | unlisted |
| `bracket:matchFinished` | `systems/bracket.js` | — | unlisted |
| `bracket:matchStarted` | `systems/bracket.js` | — | unlisted |
| `bracket:save` | `systems/bracket.js` | — | unlisted |
| `bracket:shotResolved` | `systems/bracket.js` | — | unlisted |
| `bracket:voice` | `systems/bracket.js` | — | unlisted |
| `breakwaterSpur:action` | `features/breakwaterSpur/presentation.js` | `features/breakwaterSpur/runtime.js` | forwarded |
| `breakwaterSpur:close` | `features/breakwaterSpur/runtime.js` | `features/breakwaterSpur/presentation.js` | unlisted |
| `breakwaterSpur:cue` | `features/breakwaterSpur/freight.js`, `features/breakwaterSpur/runtime.js` | `features/breakwaterSpur/presentation.js` | unlisted |
| `breakwaterSpur:offer` | `features/breakwaterSpur/runtime.js` ×2 | `features/breakwaterSpur/presentation.js`, `features/proExperiencesBrowser.js`, `ui/screens/missionLog.js` | unlisted |
| `breakwaterSpur:receipt` | `features/breakwaterSpur/runtime.js` ×13 | `features/breakwaterSpur/presentation.js`, `ui/screens/missionLog.js` | unlisted |
| `buildIdentity:revealed` | `systems/buildIdentity.js` | `audio/audioSystem.js` | unlisted |
| `bulletTime:end` | `systems/telekinesis.js` ×2 | `audio/audioSystem.js` | unlisted |
| `bulletTime:start` | `systems/telekinesis.js` | `audio/audioSystem.js`, `ui/swarmTeaching.js` | unlisted |
| `calendar:festival` | `systems/worldClock.js` | — | unlisted |
| `calendar:marketDay` | `systems/worldClock.js` | — | unlisted |
| `calendar:rushHour` | `systems/worldClock.js` | — | unlisted |
| `calendar:shiftChanged` | `systems/worldClock.js` | — | unlisted |
| `calendar:stormSeason` | `systems/worldClock.js` | — | unlisted |
| `callout:firstBeat` | `ui/stuntCallout.js` | — | known-unforwarded |
| `camera:zoom` | `ui/input.js` ×3 | `render/renderer.js` | known-unforwarded |
| `capitalBoss:actChanged` | — | `audio/audioSystem.js`, `systems/capitalBossRuntime.js`, `systems/swarmBossTricks.js`, `ui/toasts.js` | unlisted |
| `capitalBoss:actRetried` | `systems/capitalBossEncounters.js` | `audio/ironKrakenAudio.js` | unlisted |
| `capitalBoss:attack` | — | `audio/ironKrakenAudio.js`, `presentation/capitalBossPresentation.js`, `ui/threatHalo.js` | unlisted |
| `capitalBoss:countered` | — | `audio/ironKrakenAudio.js`, `ui/toasts.js` | unlisted |
| `capitalBoss:detach` | `systems/missions.js`, `systems/survivalWave.js` ×4 | `audio/ironKrakenAudio.js`, `systems/capitalBossEncounters.js`, `systems/capitalBossRuntime.js` | unlisted |
| `capitalBoss:disarmed` | — | `ui/toasts.js` | unlisted |
| `capitalBoss:ended` | — | `audio/audioSystem.js`, `audio/ironKrakenAudio.js`, `ui/alerts.js`, `ui/toasts.js` | unlisted |
| `capitalBoss:hit` | — | `ui/toasts.js` | unlisted |
| `capitalBoss:keelbreakerStun` | `systems/capitalBossEncounters.js` | — | unlisted |
| `capitalBoss:mawDeath` | `systems/capitalBossRuntime.js` | `presentation/capitalBossPresentation.js`, `render/renderer.js` | unlisted |
| `capitalBoss:mawFood` | `systems/capitalBossEncounters.js` | — | unlisted |
| `capitalBoss:mawHullBite` | `systems/capitalBossEncounters.js` | — | unlisted |
| `capitalBoss:mawSlugs` | `systems/capitalBossEncounters.js` | — | unlisted |
| `capitalBoss:mawSwallowed` | `systems/capitalBossEncounters.js` | `presentation/capitalBossPresentation.js`, `render/feel.js`, `systems/swarmCourseTwists.js`, `testing/bots/runner.js` | unlisted |
| `capitalBoss:plateTorn` | `systems/capitalBossEncounters.js` | — | unlisted |
| `capitalBoss:recovery` | — | `audio/ironKrakenAudio.js`, `ui/toasts.js` | unlisted |
| `capitalBoss:start` | `systems/missionObjectiveOps.js`, `systems/survivalWave.js` ×2 | `render/shipMicroMotion.js`, `systems/capitalBossEncounters.js`, `systems/swarmJuice.js`, `testing/bots/runner.js` | unlisted |
| `capitalBoss:started` | — | `ui/toasts.js` | unlisted |
| `capitalBoss:suspended` | — | `audio/ironKrakenAudio.js` | unlisted |
| `capitalBoss:telegraph` | `systems/capitalBossEncounters.js`, `systems/swarmBossTricks.js` | `audio/ironKrakenAudio.js`, `presentation/capitalBossPresentation.js`, `render/authoredMotion.js`, `ui/threatHalo.js`, `ui/toasts.js` | unlisted |
| `capitalBoss:telegraphEnd` | `systems/capitalBossEncounters.js` ×4 | `audio/ironKrakenAudio.js`, `presentation/capitalBossPresentation.js`, `ui/threatHalo.js` | unlisted |
| `captain:remembered` | `systems/captainMemory.js` | `systems/coldburnRey.js`, `systems/stationContacts.js` | unlisted |
| `career:ladder:abandon` | `ui/screens/missionLog.js` | — | forwarded |
| `career:ladder:choiceResolved` | — | `systems/story.js`, `ui/screens/missionLog.js` | unlisted |
| `career:ladder:choose` | `ui/screens/missionLog.js` | `systems/story.js` | forwarded |
| `career:ladder:completed` | — | `audio/audioSystem.js`, `systems/bandRadio.js`, `systems/story.js`, `ui/screens/missionLog.js` | unlisted |
| `career:ladder:offered` | — | `systems/story.js` | unlisted |
| `career:ladder:progress` | — | `systems/story.js`, `ui/screens/missionLog.js` | unlisted |
| `career:ladder:recover` | `ui/screens/missionLog.js` | — | forwarded |
| `career:ladder:stepActive` | — | `systems/story.js`, `ui/screens/missionLog.js` | unlisted |
| `career:ladder:stepDone` | — | `systems/story.js`, `ui/screens/missionLog.js` | unlisted |
| `career:ladder:stepFailed` | — | `ui/screens/missionLog.js` | unlisted |
| `career:ladder:stepRecovered` | — | `systems/story.js`, `ui/screens/missionLog.js` | unlisted |
| `career:origin:accept` | `ui/screens/missionLog.js` | — | forwarded |
| `career:origin:choose` | `ui/screens/missionLog.js` | — | forwarded |
| `career:origin:completed` | — | `careers/ladders/haulerLadderFsm.js`, `careers/origins/careerOrigins.js` | unlisted |
| `career:origin:decline` | `ui/screens/missionLog.js`, `ui/station/stationApp.js` | — | forwarded |
| `career:origin:declined` | — | `systems/story.js` | unlisted |
| `career:origin:offered` | — | `systems/story.js` | unlisted |
| `career:origin:reoffer` | `ui/screens/missionLog.js` | — | forwarded |
| `career:origins:abandoned` | — | `systems/story.js` | unlisted |
| `career:origins:accepted` | — | `systems/story.js`, `ui/screens/missionLog.js` | unlisted |
| `career:origins:declined` | — | `systems/story.js`, `ui/screens/missionLog.js` | unlisted |
| `career:origins:offered` | — | `systems/story.js`, `ui/screens/missionLog.js` | unlisted |
| `career:origins:progress` | — | `ui/screens/missionLog.js` | unlisted |
| `careerContract:completed` | `systems/careerContracts.js` | — | unlisted |
| `careerContract:consequence` | `systems/careerContracts.js` | — | unlisted |
| `cargo:breakwaterFreightAccepted` | `systems/cargo.js` | — | unlisted |
| `cargo:caughtByNet` | `systems/lootShards.js` | `systems/world.js` | unlisted |
| `cargo:changed` | `features/salvageTender/physical.js`, `systems/cargo.js`, `systems/mining.js` ×2 | `audio/audioSystem.js`, `systems/cargo.js`, `systems/livingPoiBehaviors.js`, `systems/moistureLoss.js`, `systems/onboarding.js`, `systems/ships.js`, `ui/alerts.js`, `ui/cargoBag.js`, `ui/cargoConscience.js`, `ui/hud.js` ×3, `ui/hudMeta.js` | unlisted |
| `cargo:cinderglassReceived` | `features/cinderglassJob/ownerSeams.js` | — | unlisted |
| `cargo:delivered` | `systems/asteroidSites.js`, `systems/missions.js` ×4 | `systems/economy.js`, `systems/kesslerScale.js`, `ui/hud.js` ×2, `world/adventureXp.js` | unlisted |
| `cargo:fragileLost` | `systems/fragileCargo.js` | `careers/ladders/haulerLadderFsm.js`, `systems/survivalResults.js` | unlisted |
| `cargo:freightLocationChanged` | `systems/cargo.js` ×2 | `systems/missions.js` | unlisted |
| `cargo:full` | `systems/cargo.js` ×2, `systems/mining.js` | `audio/audioSystem.js`, `careers/origins/careerOrigins.js`, `systems/onboarding.js`, `systems/presentationOrchestrator.js`, `ui/alerts.js`, `ui/hud.js` | unlisted |
| `cargo:hotDockSpill` | `systems/cargo.js` | — | unlisted |
| `cargo:jettisonSealed` | `systems/cargo.js` | `ui/cargoBag.js` | unlisted |
| `cargo:jettisonStack` | `ui/cargoBag.js` ×2 | `systems/cargo.js` | forwarded |
| `cargo:jettisoned` | `systems/cargo.js` | `audio/audioSystem.js`, `render/authoredMotion.js`, `render/shipMicroMotion.js`, `systems/barkDirector.js`, `systems/cloak.js`, `systems/jettisonImpulse.js`, `systems/lawSecurity.js`, `systems/onboarding.js`, `systems/palletJack.js`, `systems/pirateParley.js`, `ui/cargoBag.js` | unlisted |
| `cargo:launderQuoted` | `systems/pirateDisguise.js` | `ui/station/launderService.js` | unlisted |
| `cargo:laundered` | `systems/pirateDisguise.js` | `ui/station/launderService.js` | unlisted |
| `cargo:massSettled` | `systems/cargo.js` | `systems/presentationOrchestrator.js`, `systems/ships.js`, `ui/cargoBag.js` | unlisted |
| `cargo:mergeStacks` | `ui/cargoBag.js` | `systems/cargo.js` | forwarded |
| `cargo:moveStack` | `ui/cargoBag.js` | `systems/cargo.js` | forwarded |
| `cargo:parkedHoldSwapped` | `systems/cargo.js` | `systems/shipControlTransfer.js` | unlisted |
| `cargo:parkedTransfer` | `systems/cargo.js` | — | unlisted |
| `cargo:persistentAdded` | — | `systems/cargo.js` | unlisted |
| `cargo:podIntake` | `systems/economy.js` | `systems/economy.js` | unlisted |
| `cargo:radiationCooked` | `systems/fragileCargo.js` | — | unlisted |
| `cargo:sealedFreightJettisoned` | `systems/cargo.js` | `systems/missions.js` | unlisted |
| `cargo:sortBag` | `ui/cargoBag.js` | `systems/cargo.js`, `ui/hud.js` | forwarded |
| `cargo:splitStack` | `ui/cargoBag.js` | `systems/cargo.js`, `ui/hud.js` | forwarded |
| `cargo:tallyThreeDelivered` | `systems/economy.js` | `systems/tallyThree.js`, `systems/towlineTable.js` | unlisted |
| `cargo:vesselFreightReleased` | `systems/cargo.js` | — | unlisted |
| `cargo:volatileCorrosive` | `systems/lootShards.js` | — | unlisted |
| `cargo:volatileCryo` | `systems/lootShards.js` | — | unlisted |
| `cargo:volatileExposed` | `systems/volatileExposure.js` | — | unlisted |
| `cargo:volatileRupture` | `systems/volatileExposure.js` | — | unlisted |
| `cargo:volatileSlam` | `systems/lootShards.js` ×2 | `systems/volatileExposure.js` | unlisted |
| `cargo:volatileVent` | `systems/volatileExposure.js` | — | unlisted |
| `cast:barLines` | `systems/castNotices.js` | `runtime/laneSimulationService.js` | unlisted |
| `ceresNinthMouth:action` | `ui/ceresNinthMouthPrompt.js` | `systems/ceresNinthMouth.js` | forwarded |
| `ceresNinthMouth:rescueCommitted` | `systems/ceresNinthMouth.js` | — | unlisted |
| `ceresWinching:action` | `ui/ceresWinchingPrompt.js` | `systems/ceresAnchorWinching.js` | forwarded |
| `ceresWorkfleet:interrupted` | `systems/ceresWorkfleet.js` | `save/sections/combat.js` | unlisted |
| `chain:detonated` | `systems/impulseCharges.js` | `systems/fields.js` | unlisted |
| `chain:primeEnded` | `systems/impulseCharges.js` | — | unlisted |
| `chain:primed` | `systems/impulseCharges.js` | — | unlisted |
| `chain:slam` | `systems/impulseCharges.js` ×2 | `systems/fields.js` | unlisted |
| `chain:tetherShare` | `systems/tetherGameplay.js` ×2 | — | unlisted |
| `charge:aftDropped` | `systems/impulseCharges.js` | `systems/onboarding.js`, `ui/hud.js` | unlisted |
| `charge:armed` | `systems/impulseCharges.js` | `ui/hud.js` | unlisted |
| `charge:combo` | `systems/impulseCharges.js` ×2 | `systems/tetherGameplay.js` | unlisted |
| `charge:detonated` | `systems/impulseCharges.js` ×5, `systems/swarmCardTricks.js`, `systems/swarmElites.js` ×2 | `audio/audioSystem.js`, `render/floorMarks.js`, `render/vfx.js`, `systems/fields.js` ×2, `systems/flightV3.js`, `systems/gamepad.js`, `systems/mobile/bridge.js`, `systems/survivalRecords.js`, `systems/swarmCourseTwists.js`, `ui/hud.js` | unlisted |
| `charge:stuck` | `systems/impulseCharges.js` | `render/ordnanceMotionPresentation.js`, `render/shipMicroMotion.js`, `ui/hud.js` | unlisted |
| `charge:thrown` | `systems/impulseCharges.js` ×2 | `features/kineticCatalysts/runtime.js`, `render/ordnanceMotionPresentation.js`, `ui/hud.js` | unlisted |
| `choir:bellHeadRing` | `systems/faction_choir.js` | — | unlisted |
| `choir:bellPulse` | `systems/faction_choir.js` | — | unlisted |
| `choir:crystalShattered` | `systems/faction_choir.js` | — | unlisted |
| `chronicler:radio` | `systems/chronicler.js` | `chronicler/voiceBridge.js` | unlisted |
| `chronicler:recall` | `systems/chronicler.js` | `chronicler/voiceBridge.js` | unlisted |
| `chronicler:story` | `systems/chronicler.js` | — | unlisted |
| `cinderglassJob:action` | `features/cinderglassJob/integration.js`, `features/cinderglassJob/presentation.js` | `features/cinderglassJob/runtime.js` | forwarded |
| `cinderglassJob:close` | `features/cinderglassJob/runtime.js` | `features/cinderglassJob/integration.js`, `features/cinderglassJob/presentation.js` | unlisted |
| `cinderglassJob:fact` | `features/cinderglassJob/runtime.js` ×2 | `features/cinderglassJob/presentation.js` | unlisted |
| `cinderglassJob:offer` | `features/cinderglassJob/runtime.js` | `features/cinderglassJob/integration.js`, `features/cinderglassJob/presentation.js` | unlisted |
| `cinderglassJob:presentationReady` | `features/cinderglassJob/presentation.js` | `features/cinderglassJob/runtime.js` | forwarded |
| `cinderglassJob:refused` | `features/cinderglassJob/runtime.js` | `features/cinderglassJob/integration.js`, `features/cinderglassJob/presentation.js`, `ui/screens/missionLog.js` | unlisted |
| `cinderglassJob:serviceEnd` | — | `features/cinderglassJob/presentation.js` | unlisted |
| `cinderglassJob:servicePrompt` | `features/cinderglassJob/runtime.js` ×2 | `features/cinderglassJob/presentation.js` | unlisted |
| `cinderglassJob:view` | `features/cinderglassJob/runtime.js` | `features/cinderglassJob/integration.js`, `ui/screens/missionLog.js` | unlisted |
| `claim:claimed` | `systems/claims.js` | `systems/castNotices.js`, `systems/onboarding.js`, `systems/story.js`, `systems/traffic.js` | unlisted |
| `claim:convoyAbandoned` | `systems/claims.js` | `systems/traffic.js` | unlisted |
| `claim:convoyDocked` | `systems/trafficConvoyOps.js` | `systems/claims.js` | unlisted |
| `claim:convoyManifested` | `systems/trafficConvoyOps.js` | `systems/claims.js` | unlisted |
| `claim:defenseDelegate` | — | `systems/claims.js` | forwarded |
| `claim:defenseDelegateRefused` | `systems/claims.js` | — | unlisted |
| `claim:defenseEncounterRequested` | `systems/claims.js` | — | unlisted |
| `claim:defenseGo` | — | `systems/claims.js` | forwarded |
| `claim:defenseIgnore` | — | `systems/claims.js` | forwarded |
| `claim:defenseResolved` | `systems/claims.js` | `systems/bandRadio.js`, `systems/provenanceLedger.js`, `ui/encounterChoicePrompt.js` | unlisted |
| `claim:defenseStarted` | `systems/claims.js` | `ui/encounterChoicePrompt.js` | unlisted |
| `claim:defenseWarning` | `systems/claims.js` ×2 | `systems/encounterDirector.js`, `ui/encounterChoicePrompt.js` | unlisted |
| `claim:depotPatrolCompleted` | `systems/claims.js` | `systems/factions.js` | unlisted |
| `claim:depotPatrolRotation` | `systems/claims.js` | — | unlisted |
| `claim:depotPatrolSpent` | `systems/claims.js` | — | unlisted |
| `claim:depotSupport` | `systems/claims.js` ×2 | — | unlisted |
| `claim:freightDelivered` | `systems/trafficConvoyOps.js` | `ui/marketNews.js` | unlisted |
| `claim:infrastructureActive` | `systems/claims.js` ×2 | `systems/traffic.js` | unlisted |
| `claim:infrastructureConstructed` | `systems/claims.js` ×2 | — | unlisted |
| `claim:infrastructureStatus` | `systems/claims.js` | `systems/traffic.js` | unlisted |
| `claim:moduleBuilt` | `systems/claims.js` | — | unlisted |
| `claim:raidRepelled` | `systems/claims.js` | `systems/bandRadio.js`, `systems/provenanceLedger.js` | unlisted |
| `claim:raidWarning` | `systems/claims.js` | `audio/audioSystem.js`, `ui/chart/chartScreen.js` | unlisted |
| `claim:raided` | — | `systems/provenanceLedger.js` | unlisted |
| `claim:receipt` | `systems/claims.js` | — | unlisted |
| `claim:sensorPostRumor` | `systems/claims.js` | `systems/world.js` | unlisted |
| `claim:specialized` | `systems/claims.js` | — | unlisted |
| `claim:trophyHeadGranted` | `systems/claims.js` | — | unlisted |
| `claims:migrated` | `systems/claims.js` | — | unlisted |
| `cloak:ambush` | `systems/cloak.js` | — | unlisted |
| `cloak:burned` | `systems/cloak.js` | `audio/audioSystem.js` | unlisted |
| `cloak:dropped` | `systems/cloak.js` | `audio/audioSystem.js`, `render/authoredMotion.js`, `render/phaseBlinkPresentation.js`, `render/shipMicroMotion.js` | unlisted |
| `cloak:engaged` | `systems/cloak.js` | `render/authoredMotion.js`, `render/shipMicroMotion.js`, `systems/fields.js`, `systems/gamepad.js`, `systems/mobile/bridge.js`, `systems/onboarding.js` | unlisted |
| `cloak:faded` | `systems/aiPorts.js` | `audio/audioSystem.js` | unlisted |
| `cloak:vanished` | `systems/cloak.js` | — | unlisted |
| `coldburnRey:playerDelivered` | `systems/missions.js` | `systems/coldburnRey.js` | unlisted |
| `coldburnRey:raceSettled` | `systems/coldburnRey.js` | `ui/marketNews.js` | unlisted |
| `collector:absorbed` | `matter/collectorKnot.js` | — | unlisted |
| `collector:freed` | `matter/collectorKnot.js` | — | unlisted |
| `collector:lost` | `matter/collectorKnot.js` | — | unlisted |
| `collector:released` | `matter/collectorKnot.js` | — | unlisted |
| `collector:snagged` | `matter/collectorKnot.js` | — | unlisted |
| `collision:tearOff` | `systems/hullFracture.js` | `render/vfx.js` | unlisted |
| `combat:actionCancelled` | `combat/actions.js` | — | unlisted |
| `combat:actionCompleted` | `combat/actions.js` | — | unlisted |
| `combat:actionPhase` | `combat/actions.js` | — | unlisted |
| `combat:actionRejected` | `combat/actions.js` | `ui/toasts.js` | unlisted |
| `combat:actionStarted` | `combat/actions.js` | `systems/presentationOrchestrator.js`, `systems/scenarioRuntime.js` | unlisted |
| `combat:aftermathChoices` | `systems/combatOutcome.js` ×3 | `ui/aftermathChoicePrompt.js` | unlisted |
| `combat:aftermathChoose` | `ui/aftermathChoicePrompt.js` | `systems/combatOutcome.js` | forwarded |
| `combat:aftermathChosen` | `systems/combatOutcome.js` | `ui/aftermathChoicePrompt.js` | unlisted |
| `combat:baseDestroyed` | `systems/combat.js` | `systems/deedRecord.js`, `systems/economy.js`, `systems/gamepad.js`, `systems/mobile/bridge.js` | unlisted |
| `combat:beamStop` | `systems/swarmFortifyEffects.js`, `systems/weapons.js` ×2 | `audio/audioSystem.js`, `render/asteroidMotionPresentation.js`, `render/vfx.js` | unlisted |
| `combat:bounceContinued` | `combat/attackHit.js` | `render/vfx.js`, `systems/presentationOrchestrator.js` | unlisted |
| `combat:caromKill` | `systems/collisionConsequences.js` | `systems/heroBeat.js` | unlisted |
| `combat:chainKill` | `combat/chainKills.js` | `systems/killReplay.js` | unlisted |
| `combat:collisionConsequence` | `systems/collisionConsequences.js` | `render/floorMarks.js`, `render/timeBeats.js`, `render/vfx.js`, `runtime/laneSimulationService.js`, `systems/economy.js`, `systems/fields.js`, `systems/gamepad.js`, `systems/lawSecurity.js`, `systems/ships.js`, `systems/stuntGrammar.js`, `systems/survivalAnnounce.js`, `systems/survivalRecords.js`, `systems/swarmJuice.js`, `systems/swarmLegendaries.js`, `ui/swarmTeaching.js` | unlisted |
| `combat:collisionDebris` | `systems/collisionConsequences.js` | `render/vfx.js` | unlisted |
| `combat:crushed` | `systems/survivalArena.js` | `audio/audioSystem.js`, `render/floorMarks.js`, `render/vfx.js`, `systems/swarmCourseTwists.js`, `systems/swarmJuice.js` | unlisted |
| `combat:damage` | `combat/damage.js` | `audio/audioSystem.js`, `careers/origins/careerOrigins.js`, `data/encounters/367-the-salvage-tail.js`, `data/encounters/8305-countersign.js`, `features/convoyRaid/runtime.js`, `features/salvageOutfits/index.js`, `features/salvageTender/runtime.js`, `render/asteroidMotionPresentation.js`, `render/authoredMotion.js`, `render/camera.js`, `render/feel.js`, `render/phaseBlinkPresentation.js`, `render/shipMicroMotion.js`, `render/vfx.js` ×2, `runtime/entityVitals.js`, `systems/achievements.js`, `systems/aiEncounter.js`, `systems/asteroidSites.js`, `systems/barkDirector.js`, `systems/battle.js`, `systems/bountyHunt.js`, `systems/bracket.js`, `systems/capitalBossEncounters.js` ×2, `systems/cloak.js`, `systems/collisionConsequences.js`, `systems/combatOutcome.js`, `systems/cruise.js`, `systems/difficultyDirector.js`, `systems/emergentPrimitives.js`, `systems/encounterDirector.js`, `systems/environmentalMachinery.js`, `systems/factionPresence.js`, `systems/gamepad.js`, `systems/heat.js`, `systems/ilexArk.js`, `systems/killReplay.js`, `systems/kilnback.js`, `systems/lawSecurity.js`, `systems/missions.js` ×2, `systems/mothlight.js`, `systems/nemesis.js`, `systems/npcJobsRuntime.js` ×2, `systems/onboarding.js` ×3, `systems/palletJack.js`, `systems/presentationOrchestrator.js`, `systems/redKite.js`, `systems/routeFollower.js`, `systems/ruckus.js`, `systems/ruud.js`, `systems/salvageActions.js`, `systems/scenarioRuntime.js`, `systems/sectorCast.js` ×2, `systems/ships.js`, `systems/special500HullLog.js`, `systems/stationBroadcast.js`, `systems/stationParts.js`, `systems/stuntGrammar.js`, `systems/survivalResults.js`, `systems/survivalRun.js`, `systems/survivalWave.js`, `systems/swarmArena.js`, `systems/swarmBossTricks.js`, `systems/swarmCardTricks.js`, `systems/swarmCourseTwists.js`, `systems/swarmDares.js`, `systems/swarmElites.js` ×3, `systems/swarmJuice.js`, `systems/tensionDirector.js`, `systems/titles.js`, `systems/towlineTable.js`, `systems/traffic.js`, `systems/vesper.js`, `systems/volatileExposure.js`, `systems/weapons.js`, `systems/world.js` ×2, `systems/wreckCourt.js`, `testing/bots/runner.js`, `ui/alerts.js`, `ui/floatingText.js`, `ui/hud.js` ×2, `ui/hudCombatLock.js` | unlisted |
| `combat:emp` | `combat/damage.js` | — | unlisted |
| `combat:fire` | `systems/combat.js`, `systems/impulseCharges.js`, `systems/swarmCallins.js`, `systems/swarmDrops.js`, `systems/swarmFortifyEffects.js` ×2, `systems/weapons.js` ×3 | `ai/playerAwareness.js`, `audio/audioSystem.js`, `data/stationBubbles.js`, `missions/adventureSpeedSetPieces.js`, `render/farPlaneLife.js`, `render/shipMicroMotion.js`, `render/vfx.js`, `runtime/laneSimulationService.js`, `systems/asteroidSites.js`, `systems/bouncer.js`, `systems/cloak.js`, `systems/collisionConsequences.js`, `systems/cruise.js`, `systems/gamepad.js`, `systems/lawSecurity.js`, `systems/missions.js`, `systems/mothlight.js`, `systems/nemesis.js`, `systems/presentationOrchestrator.js`, `systems/redKite.js`, `systems/story.js`, `systems/survivalResults.js`, `systems/swarmCourseTwists.js`, `systems/swarmDares.js`, `systems/telemetry.js`, `systems/traffic.js`, `systems/world.js`, `ui/hudCombatLock.js` | unlisted |
| `combat:hit` | `systems/salvageActions.js` ×2 | `render/farPlaneLife.js`, `systems/routeFollower.js`, `systems/story.js` | unlisted |
| `combat:hitAsset` | `systems/wingmen.js` | `systems/automation.js` | unlisted |
| `combat:hitstunImpulse` | — | `systems/rubberneckers.js`, `systems/scramblePlant.js` | unlisted |
| `combat:hullImpact` | `systems/plants/pl68Leftovers.js` | — | unlisted |
| `combat:hullRepair` | `combat/kernel.js` | — | unlisted |
| `combat:kill` | `systems/world.js` | `core/simSnapshot.js`, `systems/aceMemory.js` ×3, `systems/factionPresence.js`, `systems/nemesis.js`, `systems/stuntGrammar.js` | unlisted |
| `combat:lockChanged` | — | `features/shipbreakingYard/runtime.js`, `systems/onboarding.js`, `systems/world.js`, `ui/alerts.js` | unlisted |
| `combat:lockSourceChanged` | — | `ui/alerts.js` | unlisted |
| `combat:nonlethalResolution` | `systems/pirateDisengage.js`, `systems/surrenderRecovery.js` | `systems/provenanceLedger.js` | unlisted |
| `combat:outcome` | `systems/combatOutcome.js` | `systems/barkDirector.js`, `ui/aftermathChoicePrompt.js` | unlisted |
| `combat:outcomeConsequence` | `systems/combatOutcome.js` | — | unlisted |
| `combat:ploughKill` | `combat/ploughFlight.js` | `systems/heroBeat.js` | unlisted |
| `combat:projectileConsequence` | `combat/stuntProjectileEvidence.js` | `systems/stuntGrammar.js` | unlisted |
| `combat:repairSubsystem` | `systems/npcJobsRuntime.js` ×2 | `combat/kernel.js` | unlisted |
| `combat:requestAction` | — | `combat/kernel.js` | unlisted |
| `combat:rewardPaid` | `combat/killPayout.js` | `render/vfx.js`, `ui/swarmTeaching.js` | unlisted |
| `combat:routeDamage` | `systems/bombs.js`, `systems/capitalBossEncounters.js`, `systems/drill.js`, `systems/foldAberrant.js`, `systems/hullBurst.js`, `systems/impulseCharges.js`, `systems/mines.js`, `systems/missionObjectiveOps.js`, `systems/stationParts.js`, `systems/swarmBossTricks.js`, `systems/theBolus.js`, `systems/tumbleStates.js` | `combat/kernel.js`, `systems/routeFollower.js` | unlisted |
| `combat:shattered` | `systems/collisionConsequences.js`, `systems/hullFracture.js` | `render/feel.js`, `render/floorMarks.js`, `render/renderer.js`, `render/vfx.js` | unlisted |
| `combat:shipjackPulse` | `combat/kernel.js` | — | unlisted |
| `combat:shipjackShutdown` | `combat/kernel.js` | — | unlisted |
| `combat:shockwavePass` | — | `render/asteroidMotionPresentation.js`, `render/floorMarks.js`, `render/vfx.js` | unlisted |
| `combat:shove` | — | `audio/audioSystem.js`, `systems/telemetry.js` | unlisted |
| `combat:statusApplied` | `combat/statuses.js` | `audio/bombAudio.js`, `render/feel.js`, `render/floorMarks.js`, `render/vfx.js`, `systems/survivalResults.js`, `systems/tumbleStates.js`, `ui/stuntCallout.js` | unlisted |
| `combat:statusExpired` | `combat/statuses.js`, `systems/bombs.js` | `audio/bombAudio.js`, `render/feel.js`, `render/floorMarks.js`, `systems/tumbleStates.js`, `ui/stuntCallout.js` | unlisted |
| `combat:subsystemDisabled` | — | `systems/barkDirector.js`, `systems/combatOutcome.js`, `systems/encounterDirector.js`, `systems/factionPresence.js`, `systems/npcJobsRuntime.js`, `systems/presentationOrchestrator.js`, `systems/surrenderRecovery.js`, `systems/tacticalAI.js`, `systems/tumbleStates.js`, `systems/uniqueWrecks.js`, `systems/wingMorale.js`, `ui/alerts.js`, `world/anvilOrchardShiftEncounter.js` | unlisted |
| `combat:subsystemEnabled` | `combat/latchRepair.js` | `render/shipMicroMotion.js`, `systems/factionPresence.js`, `systems/npcJobsRuntime.js`, `systems/presentationOrchestrator.js`, `systems/surrenderRecovery.js`, `systems/uniqueWrecks.js`, `ui/alerts.js`, `world/anvilOrchardShiftEncounter.js` | unlisted |
| `combat:surrendered` | `systems/lawSecurity.js`, `systems/pirateDisengage.js` ×2 | `systems/combatOutcome.js`, `systems/shipjack.js`, `systems/surrenderRecovery.js` | unlisted |
| `combat:throwKillHeavy` | `systems/collisionConsequences.js` | `systems/heroBeat.js` | unlisted |
| `combat:thrownWreck` | `systems/deedRecord.js` | `systems/barkDirector.js` | unlisted |
| `combat:tumbleRake` | `systems/tumbleStates.js` | `systems/barkDirector.js`, `systems/deedRecord.js` | unlisted |
| `combat:tumbled` | `systems/tumbleStates.js` | `render/shipMicroMotion.js`, `render/vfx.js`, `systems/fields.js`, `systems/missions.js`, `systems/tacticalAI.js`, `systems/tetherGameplay.js` | unlisted |
| `combat:wallBank` | `systems/collisionConsequences.js`, `systems/launchTotem.js`, `systems/survivalArena.js` | `audio/audioSystem.js`, `render/floorMarks.js`, `render/vfx.js` | unlisted |
| `combat:warded` | `combat/damage.js` | `audio/audioSystem.js` | unlisted |
| `combat:weakPointHit` | `combat/damage.js`, `systems/combat.js` | `render/vfx.js`, `ui/floatingText.js` | unlisted |
| `comms:log` | `combat/chainKills.js`, `data/boundaryField.js`, `data/curlField.js`, `data/laneField.js` ×2, `data/velocityPlane.js`, `features/derelictExpedition/runtime.js`, `features/industrialDisasters/presentation.js`, `features/salvageOutfits/index.js`, `systems/aftermathWrecks.js`, `systems/alienEcology.js` ×31, `systems/alphabet.js`, `systems/asteroidSites.js`, `systems/barkDirector.js` ×2, `systems/borrowedSun.js`, `systems/contractClauses.js`, `systems/custodyConsequences.js`, `systems/docket.js` ×2, `systems/economy.js`, `systems/encounterDirector.js`, `systems/factionLedger.js`, `systems/faction_archive.js` ×5, `systems/faction_choir.js` ×24, `systems/faction_concord.js`, `systems/faction_frontier.js` ×9, `systems/faction_fulfillment.js` ×8, `systems/faction_helix.js` ×3, `systems/faction_meridian.js` ×2, `systems/faction_pitborn.js`, `systems/faction_understory.js` ×6, `systems/faction_vael.js` ×6, `systems/faction_verge.js` ×2, `systems/factions.js`, `systems/foldAberrant.js`, `systems/lamplighter.js`, `systems/lawSecurity.js`, `systems/lineHeads.js`, `systems/lineProgression.js`, `systems/machineWork.js`, `systems/massSignature.js` ×3, `systems/missionObjectiveOps.js`, `systems/morrow.js`, `systems/patrolBait.js`, `systems/pirateDisguise.js` ×3, `systems/plants/passageWork.js`, `systems/plants/pl216BlueMinute.js`, `systems/precursorMachines.js` ×32, `systems/quill.js`, `systems/rubric.js`, `systems/salvage.js` ×5, `systems/shipjack.js`, `systems/special500CollectiveHours.js`, `systems/special500Confessional.js` ×2, `systems/special500DeathBell.js`, `systems/special500Director.js`, `systems/special500DockLedger.js` ×5, `systems/special500ForgeKaraoke.js`, `systems/special500HullLog.js` ×2, `systems/special500Invoice.js` ×3, `systems/special500PortraitBuoys.js`, `systems/special500Question.js`, `systems/special500Sommelier.js` ×3, `systems/stationContacts.js`, `systems/towlineTable.js`, `systems/uniqueWrecks.js`, `systems/vesper.js`, `systems/wingmen.js` ×3, `systems/worldClock.js`, `systems/worldPressure.js` ×2, `world/motionFossil.js`, `world/playerHullEcho.js` ×3, `world/vestaWinnowRecovery.js` ×3 | `ui/comms.js`, `ui/floatingText.js`, `ui/station/screens/bar.js` ×2 | known-unforwarded |
| `comms:message` | `systems/ceresAnchorWinching.js`, `systems/ceresNinthMouth.js`, `systems/ceresWorkfleetStagecraft.js`, `systems/economy.js`, `systems/precursorMachines.js`, `systems/trafficRoleOps.js` ×3 | `ui/comms.js` | unlisted |
| `comms:popup` | `missions/cinderReceivingScene.js`, `missions/compostArrivalScene.js`, `missions/furnaceArrivalScene.js`, `missions/furnaceCapstan.js` ×2, `missions/furnaceCasingReturn.js`, `missions/furnaceReceivingLane.js`, `missions/furnaceWorksiteRuntime.js`, `missions/lanternWardConversation.js` ×2, `missions/starterWaspRoute.js`, `missions/starterWorkday.js`, `missions/weighingWorksite.js`, `missions/worksContractRuntime.js`, `systems/alienEcology.js` ×2, `systems/barkDirector.js` ×5, `systems/bellhop.js`, `systems/bouncer.js` ×7, `systems/careerContracts.js` ×3, `systems/castNotices.js`, `systems/coldburnRey.js`, `systems/crew.js` ×18, `systems/factionPresence.js` ×4, `systems/furnaceIntake.js` ×2, `systems/gateThreeWeir.js` ×2, `systems/gravedigger.js`, `systems/haul.js`, `systems/heat.js` ×2, `systems/holdfast.js`, `systems/impoundLot.js`, `systems/kesslerScale.js` ×3, `systems/lamplighter.js`, `systems/mail.js`, `systems/memorialThief.js`, `systems/missionObjectiveOps.js` ×6, `systems/missionSpawningOps.js` ×8, `systems/missionStoryOps.js` ×32, `systems/missions.js` ×5, `systems/moistureLoss.js`, `systems/mop.js`, `systems/onboarding.js` ×2, `systems/plantSupport.js` ×3, `systems/plants/afterHoursCoach.js`, `systems/plants/borrowedBoost.js`, `systems/plants/busDoesntMove.js` ×2, `systems/plants/doorstop.js` ×4, `systems/plants/ducklings.js`, `systems/plants/dutchAfterYou.js`, `systems/plants/farBerth.js`, `systems/plants/glassPays.js`, `systems/plants/goodPatch.js`, `systems/plants/kindChecker.js`, `systems/plants/litter.js`, `systems/plants/magpieReads.js`, `systems/plants/mercies/pl269KindnessLocker.js`, `systems/plants/mercies/pl270StashedMedal.js` ×2, `systems/plants/mercies/pl271MapInTheLid.js` ×3, `systems/plants/mercies/pl272ForwardBeacon.js` ×3, `systems/plants/mercies/pl364KindnessLedger.js` ×2, `systems/plants/mercies/pl365LampGarden.js` ×3, `systems/plants/mercies/pl366RegistryHatch.js` ×3, `systems/plants/mercies/pl367LingeringLift.js` ×3, `systems/plants/mercies/pl368ThankYouSlate.js` ×3, `systems/plants/mercies/pl369LastAllowance.js` ×5, `systems/plants/mercies/pl370HousewarmingPart.js` ×2, `systems/plants/mercies/pl371LaneTithe.js` ×2, `systems/plants/mercies/pl372WreckersCourtesy.js` ×2, `systems/plants/mercies/pl373HearthLamp.js` ×2, `systems/plants/mistaken.js`, `systems/plants/orphanWreck.js` ×2, `systems/plants/otherSide.js` ×2, `systems/plants/paperTrail.js` ×2, `systems/plants/pipsCounts.js`, `systems/plants/pl02FenderBender.js` ×2, `systems/plants/pl07Witness.js`, `systems/plants/pl104Inventory.js`, `systems/plants/pl105Standoff.js`, `systems/plants/pl106PartsSled.js`, `systems/plants/pl107EmptySlot.js`, `systems/plants/pl125UnderPaint.js` ×2, `systems/plants/pl128TheSurge.js`, `systems/plants/pl129SomebodysCrate.js`, `systems/plants/pl130TheStamp.js`, `systems/plants/pl146FirstCaller.js`, `systems/plants/pl147FirstPart.js`, `systems/plants/pl148TheCount.js` ×2, `systems/plants/pl149SeedlingLean.js`, `systems/plants/pl150ItsSpot.js`, `systems/plants/pl151NoPapers.js` ×2, `systems/plants/pl152TheTally.js` ×2, `systems/plants/pl153TheMinute.js`, `systems/plants/pl15BoxSeat.js`, `systems/plants/pl172ShadeMarket.js`, `systems/plants/pl175First.js` ×2, `systems/plants/pl178SlingshotHour.js`, `systems/plants/pl179KesslersNumber.js`, `systems/plants/pl180ChalkThief.js`, `systems/plants/pl181HotCargo.js`, `systems/plants/pl182FlagTruce.js`, `systems/plants/pl183TheWeather.js`, `systems/plants/pl190DroneRange.js`, `systems/plants/pl192AgainMaybe.js`, `systems/plants/pl193OneShort.js`, `systems/plants/pl195FixedX.js`, `systems/plants/pl196MirrorRock.js` ×2, `systems/plants/pl199TheJug.js`, `systems/plants/pl200TwoTaps.js`, `systems/plants/pl201OddQueue.js`, `systems/plants/pl203TheTour.js`, `systems/plants/pl204TheHook.js`, `systems/plants/pl214PyrrhaBox.js` ×2, `systems/plants/pl215SomebodysStall.js`, `systems/plants/pl216BlueMinute.js`, `systems/plants/pl232TheValidInstruction.js` ×2, `systems/plants/pl233TheFreshMark.js`, `systems/plants/pl247TheScandal.js` ×2, `systems/plants/pl252RegularsHour.js` ×2, `systems/plants/pl253WallDent.js` ×2, `systems/plants/pl257GutterRun.js`, `systems/plants/pl259SpareAndShare.js` ×2, `systems/plants/pl260FiftiethVisit.js`, `systems/plants/pl261OpenTank.js`, `systems/plants/pl262GatheredPile.js`, `systems/plants/pl267QueuePass.js`, `systems/plants/pl354GoodHullRate.js`, `systems/plants/pl355TheUnit.js` ×2, `systems/plants/pl356ParadeBerth.js`, `systems/plants/pl357WarmGrid.js` ×2, `systems/plants/pl358ApprenticesReturn.js` ×4, `systems/plants/pl359EscortsGift.js`, `systems/plants/pl360RainCheck.js` ×4, `systems/plants/pl361SecondStart.js` ×2, `systems/plants/pl362NameOnPlate.js` ×2, `systems/plants/pl363FamilyRate.js` ×2, `systems/plants/pl62TheJanitor.js`, `systems/plants/pl69KilnsTip.js` ×2, `systems/plants/ratRun.js`, `systems/plants/redAtHome.js`, `systems/plants/redMinute.js`, `systems/plants/rescueDividend.js`, `systems/plants/sennaReads.js`, `systems/plants/spareBed.js`, `systems/plants/sweepingLine.js`, `systems/plants/theArch.js`, `systems/plants/theBrightOne.js`, `systems/plants/theOldTrail.js`, `systems/plants/theOtherName.js` ×2, `systems/plants/theWindowThatDoesnt.js`, `systems/plants/threeCount.js`, `systems/plants/twoNames.js`, `systems/plants/twoRopes.js`, `systems/plants/umbrellaCrane.js`, `systems/plants/witness.js`, `systems/plants/yourBerth.js` ×2, `systems/plants/yourWake.js`, `systems/practiceYard.js`, `systems/quill.js`, `systems/receipt.js` ×3, `systems/recoveryEncounter.js`, `systems/roadMeeting.js`, `systems/rookBooth.js` ×2, `systems/scenarioRuntime.js`, `systems/shepherd12.js`, `systems/slateColumn.js` ×3, `systems/special500Director.js`, `systems/special500Invoice.js`, `systems/special500Question.js`, `systems/special500ReadEverything.js`, `systems/stationParts.js`, `systems/story.js` ×3, `systems/tallyho.js` ×3, `systems/tare.js`, `systems/traffic.js` ×2, `systems/uniqueWrecks.js` ×2, `systems/varianceAdjustmentBerth.js`, `systems/wexTicket.js`, `systems/worldClock.js`, `systems/worldEvents/kit.js`, `ui/station/screens/bar.js` | `audio/audioSystem.js`, `ui/comms.js`, `ui/screens/codex.js`, `ui/station/stationArrival.js` | known-unforwarded |
| `concord:clampAttached` | `systems/faction_concord.js` | — | unlisted |
| `concord:clampReleased` | `systems/faction_concord.js` | — | unlisted |
| `concord:formationLocked` | `systems/faction_concord.js` | — | unlisted |
| `concord:formationReformed` | `systems/faction_concord.js` | — | unlisted |
| `conflict:flip` | `systems/factions.js` | `systems/factionPresence.js`, `systems/gateControlDirector.js`, `systems/sectorSim.js`, `systems/story.js` | unlisted |
| `conflict:frontAction` | `systems/factions.js` | `systems/aceMemory.js` | unlisted |
| `conflict:warDeclared` | `systems/factions.js` | — | unlisted |
| `contactHail:availability` | `systems/scanner.js` ×2 | — | unlisted |
| `contactHail:cancel` | `ui/contactHailPrompt.js` | `systems/scanner.js` | forwarded |
| `contactHail:choice` | `ui/commsRadial.js`, `ui/contactHailPrompt.js` | `systems/scanner.js`, `systems/special500Question.js` | forwarded |
| `contactHail:clear` | `systems/scanner.js` ×6 | `ui/commsRadial.js` | unlisted |
| `contactHail:deck:open` | `ui/contactHailPrompt.js` | `ui/commsRadial.js` | known-unforwarded |
| `contactHail:handoff` | `systems/scanner.js` | `ui/commsRadial.js` | unlisted |
| `contactHail:offer` | `systems/scanner.js` ×3 | `systems/uniqueWrecks.js`, `systems/v2FlavorRuntime.js`, `ui/commsRadial.js` | unlisted |
| `contactHail:request` | `ui/commsRadial.js`, `ui/contactHailPrompt.js` | `systems/scanner.js`, `systems/special500Question.js` | forwarded |
| `contactHail:response` | `systems/scanner.js` ×3 | `systems/traffic.js`, `ui/commsRadial.js` | unlisted |
| `contraband:bribe` | `systems/lawSecurity.js` | `systems/economy.js` | unlisted |
| `contraband:scanned` | `systems/economy.js`, `systems/lawSecurity.js` | `systems/encounterDirector.js`, `systems/faction_verge.js`, `systems/factions.js`, `systems/heat.js`, `systems/lawSecurity.js` ×2, `systems/livingPoiBehaviors.js`, `ui/customsPrompt.js` | unlisted |
| `contract:clauseBroken` | `systems/contractClauses.js` | `systems/missions.js` | unlisted |
| `contract:clauseHonored` | `systems/contractClauses.js`, `systems/missions.js` | `systems/contractClauses.js` | unlisted |
| `contract:clauseSettledKill` | `systems/contractClauses.js` | `systems/missions.js` | unlisted |
| `convoyRaid:command` | `features/convoyRaid/interactions.js` | `features/convoyRaid/runtime.js` | forwarded |
| `convoyRaid:couplerSevered` | `features/convoyRaid/runtime.js` | — | unlisted |
| `convoyRaid:physics` | `features/convoyRaid/runtime.js` | — | unlisted |
| `convoyRaid:settled` | `features/convoyRaid/runtime.js` | — | unlisted |
| `convoyRaid:started` | `features/convoyRaid/runtime.js` | — | unlisted |
| `countermeasure:denied` | `systems/countermeasures.js` | `systems/telemetry.js` | unlisted |
| `countermeasure:deployed` | `systems/countermeasures.js` | `render/shipMicroMotion.js`, `runtime/entityVitals.js` | unlisted |
| `counterplay:encountered` | `ai/counterplay/adventure.js` | `systems/tacticalAI.js`, `ui/toasts.js` | unlisted |
| `counterweightCircuit:action` | `features/counterweightCircuit/prompts.js` | `features/counterweightCircuit/runtime.js` | forwarded |
| `counterweightCircuit:attemptStarted` | `features/counterweightCircuit/runtime.js` | — | unlisted |
| `counterweightCircuit:close` | `features/counterweightCircuit/runtime.js` | `features/counterweightCircuit/prompts.js`, `ui/screens/missionLog.js` | unlisted |
| `counterweightCircuit:discovered` | `features/counterweightCircuit/runtime.js` | — | unlisted |
| `counterweightCircuit:inspect` | — | `features/counterweightCircuit/runtime.js` | unlisted |
| `counterweightCircuit:offer` | `features/counterweightCircuit/runtime.js` | `features/counterweightCircuit/prompts.js`, `features/proExperiencesBrowser.js` | unlisted |
| `counterweightCircuit:presentationReady` | `features/counterweightCircuit/presentation.js` | `features/counterweightCircuit/runtime.js` | forwarded |
| `counterweightCircuit:view` | `features/counterweightCircuit/runtime.js` | `ui/screens/missionLog.js` | unlisted |
| `craft:cancelled` | `systems/crafting.js` | — | unlisted |
| `craft:complete` | `systems/crafting.js` ×2 | `runtime/laneSimulationService.js`, `ui/station/screens/industry.js` | unlisted |
| `craft:queueChanged` | `systems/crafting.js` ×4 | `render/authoredMotion.js`, `systems/onboarding.js`, `ui/station/screens/industry.js` | unlisted |
| `credits:changed` | `systems/economy.js` ×4 | `audio/audioSystem.js`, `features/cinderglassJob/runtime.js`, `features/counterweightCircuit/runtime.js`, `systems/telemetry.js`, `ui/station/lawFineDesk.js`, `ui/station/stationApp.js` | unlisted |
| `crew:decide` | `ui/crewPrompt.js` | `systems/crew.js` | forwarded |
| `crew:decisionOffer` | `systems/crew.js` | `ui/crewPrompt.js` | unlisted |
| `crew:decline` | `ui/crewPrompt.js` | `systems/crew.js` | forwarded |
| `crew:demandSettled` | `systems/crew.js` | — | unlisted |
| `crew:hire` | `ui/crewPrompt.js` | `systems/crew.js` | forwarded |
| `crew:hired` | `systems/crew.js` | — | unlisted |
| `crew:injured` | `systems/crew.js` | — | unlisted |
| `crew:lost` | `systems/crew.js` | — | unlisted |
| `crew:loyalty` | `systems/crew.js` | — | unlisted |
| `crew:promoted` | `systems/crew.js` | — | unlisted |
| `crew:quit` | `systems/crew.js` | — | unlisted |
| `crew:recruitOffer` | `systems/crew.js` | `ui/crewPrompt.js` | unlisted |
| `crew:salvage` | `systems/crew.js` | — | unlisted |
| `crew:strike` | `systems/crew.js` | — | unlisted |
| `crew:strikeSettled` | `systems/crew.js` | — | unlisted |
| `crew:wagesPaid` | `systems/crew.js` | — | unlisted |
| `cruise:charging` | `systems/cruise.js` | `render/vfx.js`, `systems/presentationOrchestrator.js` | unlisted |
| `cruise:dropped` | `systems/cruise.js` | `audio/audioSystem.js`, `render/authoredMotion.js`, `render/vfx.js`, `systems/presentationOrchestrator.js` | unlisted |
| `cruise:engaged` | `systems/cruise.js` | `audio/audioSystem.js`, `render/vfx.js`, `systems/presentationOrchestrator.js` | unlisted |
| `cruise:snareRequest` | — | `render/authoredMotion.js`, `systems/cruise.js` | unlisted |
| `cruise:snared` | `systems/cruise.js` | `audio/audioSystem.js` | unlisted |
| `cruise:wrestleEscaped` | `systems/cruise.js` | — | unlisted |
| `cruise:wrestleStarted` | `systems/cruise.js` | — | unlisted |
| `custody:aftermathChanged` | `systems/custodyConsequences.js` | `systems/combatOutcome.js` | unlisted |
| `custody:aftermathSettled` | `systems/custodyConsequences.js` | `systems/aftermathWrecks.js` | unlisted |
| `custody:recorded` | `systems/custodyConsequences.js` | `systems/provenanceLedger.js` | unlisted |
| `customs:breakScan` | — | `render/authoredMotion.js` | unlisted |
| `customs:massSlipFiled` | `systems/lawSecurity.js` | `systems/economyContracts.js` | unlisted |
| `customs:scanAborted` | `systems/lawSecurity.js` ×2 | `ui/customsPrompt.js` | unlisted |
| `customs:scanWaived` | `systems/lawSecurity.js` | `ui/customsPrompt.js` | unlisted |
| `customs:submit` | — | `render/authoredMotion.js`, `systems/lawSecurity.js` | unlisted |
| `customs:trustMarked` | `systems/lawSecurity.js` | `ui/customsPrompt.js` | unlisted |
| `customs:weirBolt` | `systems/lawSecurity.js` | `systems/economy.js`, `systems/heat.js` | unlisted |
| `customs:weirPresence` | `systems/lawSecurity.js` ×3 | — | unlisted |
| `danger:miningNoise` | `systems/mining.js` | `audio/audioSystem.js` | unlisted |
| `day:tick` | `core/coreSystem.js` | `systems/crew.js`, `systems/custodyConsequences.js`, `systems/economy.js`, `systems/encounterDirector.js`, `systems/factions.js`, `systems/impoundLot.js`, `systems/regionalEcology.js`, `systems/sectorSim.js` | unlisted |
| `debug:invulnerable` | `ui/screens/crucibleLabControls.js` | `systems/combat.js` | forwarded |
| `debug:refillPlayer` | `ui/screens/crucibleLabControls.js` | `systems/combat.js`, `systems/weapons.js` | forwarded |
| `deniable:fenceBurned` | — | `systems/deedRecord.js`, `systems/fenceDesk.js` | unlisted |
| `deniable:fenceEmboldened` | — | `systems/deedRecord.js`, `systems/fenceDesk.js` | unlisted |
| `deniable:fenceThanked` | `systems/encounterDirector.js` | `systems/deedRecord.js`, `systems/fenceDesk.js`, `systems/heat.js` | unlisted |
| `detonator:detonated` | `systems/impulseCharges.js` | `audio/bombAudio.js`, `render/vfx.js`, `systems/nemesis.js`, `systems/survivalArena.js` | unlisted |
| `detonator:lineFuse` | `systems/impulseCharges.js` | `audio/bombAudio.js`, `render/vfx.js` | unlisted |
| `difficulty:pinReleased` | `systems/difficultyDirector.js` | `systems/combatOutcome.js` | unlisted |
| `difficulty:stanceChanged` | `systems/difficultyDirector.js` | — | unlisted |
| `discovery:chartFiled` | `systems/world.js` | — | unlisted |
| `discovery:plateUnlocked` | `systems/world.js` ×4 | `audio/audioSystem.js`, `audio/bandScore.js`, `systems/stationContacts.js`, `ui/discoveryPlate.js`, `ui/screens/codex.js` | unlisted |
| `distress:call` | `systems/trafficRoleOps.js` ×2 | `audio/audioSystem.js` | unlisted |
| `distress:rescued` | — | `systems/aceMemory.js`, `systems/factions.js` | unlisted |
| `dock:attempt` | `testing/bots/adventureRoute.js`, `ui/input.js` | `ui/dockDenyBanner.js` | known-unforwarded |
| `dock:committed` | `ui/dockStateCommit.js` | `systems/encounterDirector.js`, `systems/latchNine.js`, `systems/shipjack.js`, `systems/special500Confessional.js`, `testing/bots/adventureRoute.js`, `ui/alerts.js`, `ui/floatingText.js`, `ui/station/stationArrival.js` | forwarded |
| `dock:denied` | `ui/dockDenyBanner.js` | `render/authoredMotion.js`, `systems/latchNine.js`, `ui/voiceArbiter.js` | forwarded |
| `dock:docked` | `systems/world.js`, `testing/bots/adventureRoute.js`, `ui/input.js` | `audio/audioSystem.js`, `careers/ladders/haulerLadderFsm.js`, `careers/origins/careerOrigins.js`, `careers/origins/hunterOrigin.js`, `features/cinderglassJob/presentation.js`, `features/counterweightCircuit/prompts.js`, `features/counterweightCircuit/runtime.js`, `features/kineticCatalysts/runtime.js`, `features/salvageTender/prompts.js`, `features/salvageTender/runtime.js`, `features/shipbreakingYard/browser.js`, `features/shipbreakingYard/presentation.js`, `features/shipbreakingYard/runtime.js`, `main.js`, `missions/blackFlagMissions.js`, `render/authoredMotion.js`, `render/infrastructureMotion.js`, `render/renderer.js`, `render/shipMicroMotion.js`, `save/saveSystem.js`, `systems/achievements.js`, `systems/aftermathWrecks.js`, `systems/asteroidSites.js`, `systems/autoTargetAssist.js`, `systems/bandRadio.js` ×2, `systems/barkDirector.js`, `systems/bouncer.js`, `systems/careerContracts.js`, `systems/cargo.js` ×2, `systems/castNotices.js`, `systems/ceresAnchorWinching.js`, `systems/chronicler.js`, `systems/cloak.js`, `systems/combat.js`, `systems/crew.js`, `systems/economy.js`, `systems/economyContracts.js`, `systems/encounterDirector.js`, `systems/factionPresence.js`, `systems/fenceDesk.js`, `systems/flightV3.js`, `systems/flybyFocus.js`, `systems/gyreSnare.js`, `systems/haul.js`, `systems/historyWear.js`, `systems/hullBurst.js`, `systems/impoundLot.js`, `systems/lawSecurity.js` ×2, `systems/livingPoiBehaviors.js`, `systems/mining.js` ×2, `systems/missions.js`, `systems/momentDetector.js`, `systems/onboarding.js` ×2, `systems/pirateDisguise.js`, `systems/plants/radioObserver.js`, `systems/plants/radioObserverMercy.js`, `systems/plants/tumblerVaultHeist.js`, `systems/postEndingReplay.js`, `systems/runSession.js`, `systems/scanner.js`, `systems/shieldPylons.js`, `systems/shipjack.js`, `systems/special500CollectiveHours.js`, `systems/special500DockLedger.js`, `systems/special500ForgeKaraoke.js`, `systems/special500HullLog.js`, `systems/special500Invoice.js`, `systems/stationServices.js`, `systems/story.js`, `systems/telekinesis.js`, `systems/telemetry.js`, `systems/uniqueWrecks.js` ×2, `systems/world.js` ×2, `ui/borrowedSunPrompt.js`, `ui/borrowedVoicePrompt.js`, `ui/cargoConscience.js`, `ui/causeLedger.js`, `ui/comms.js`, `ui/commsRadial.js`, `ui/contextWheel.js`, `ui/crewPrompt.js`, `ui/dockDenyBanner.js`, `ui/floatingText.js`, `ui/ilexArkPrompt.js`, `ui/impoundPayPrompt.js` ×3, `ui/input.js`, `ui/lastShiftPrompt.js`, `ui/longBerthPrompt.js`, `ui/marketNews.js` ×2, `ui/mothlightPrompt.js`, `ui/palletJackPrompt.js`, `ui/priceForecast.js`, `ui/promptDeck.js`, `ui/redKitePrompt.js`, `ui/securityReadout.js`, `ui/station/screens/bar.js`, `ui/station/stationArrival.js`, `ui/stuckTowPrompt.js`, `ui/towlineTablePrompt.js`, `ui/uiRoot.js` ×2, `ui/watchlistHud.js`, `ui/wingmanRadial.js`, `ui/worldObjectInteraction.js`, `ui/wreckChoicePrompt.js` | forwarded |
| `dock:launder` | `ui/station/launderService.js` ×3 | `systems/pirateDisguise.js` | forwarded |
| `dock:range` | `core/physics.js` ×3, `ui/input.js` | `render/authoredMotion.js`, `systems/mobile/bridge.js`, `systems/onboarding.js`, `systems/plants/doorstop.js`, `systems/plants/litter.js`, `systems/plants/paperTrail.js`, `systems/plants/radioObserverMercy.js`, `systems/plants/redAtHome.js`, `systems/plants/theOtherName.js`, `systems/plants/twoNames.js`, `systems/plants/yourBerth.js`, `testing/bots/adventureRoute.js`, `ui/alerts.js`, `ui/floatingText.js`, `ui/input.js` | forwarded |
| `dock:undocked` | `ui/input.js`, `ui/station/screens/contracts.js`, `ui/station/stationApp.js`, `ui/uiRoot.js` | `audio/audioSystem.js`, `features/salvageOutfits/integration.js`, `main.js`, `render/authoredMotion.js`, `render/infrastructureMotion.js`, `render/renderer.js`, `render/shipMicroMotion.js`, `render/vfx.js`, `save/saveSystem.js`, `systems/cargo.js`, `systems/castNotices.js`, `systems/combat.js`, `systems/economy.js`, `systems/economyContracts.js`, `systems/factionPresence.js`, `systems/faction_pitborn.js`, `systems/manifestGame.js`, `systems/missions.js`, `systems/moralTrap.js`, `systems/onboarding.js`, `systems/pirateDisguise.js`, `systems/plants/radioObserverMercy.js`, `systems/practiceYard.js`, `systems/presentationAdapters.js`, `systems/scenarioRuntime.js`, `systems/special500Sommelier.js`, `systems/stationServices.js`, `systems/wingmen.js`, `systems/world.js`, `ui/comms.js`, `ui/hud.js`, `ui/impoundPayPrompt.js` ×3, `ui/moralTrapPrompt.js`, `ui/special500ConfessionalPrompt.js`, `ui/special500InvoicePrompt.js`, `ui/station/lawFineDesk.js`, `ui/station/screens/bar.js`, `ui/station/stationApp.js`, `ui/station/stationArrival.js`, `ui/station/stationLife.js`, `ui/uiRoot.js`, `ui/wreckChoicePrompt.js` | forwarded |
| `docket:delivered` | `systems/docket.js` | — | unlisted |
| `docket:met` | `systems/docket.js` ×2 | — | unlisted |
| `docket:voice` | `systems/docket.js` | — | unlisted |
| `drift:claimContested` | `systems/faction_drift.js` | — | unlisted |
| `drift:claimLifted` | `systems/faction_drift.js` | — | unlisted |
| `drift:claimStaked` | `systems/faction_drift.js` | — | unlisted |
| `drill:approachCancelled` | `systems/tetherGameplay.js` | `ui/uiRoot.js` | unlisted |
| `drill:approachCompleted` | `systems/tetherGameplay.js`, `ui/sandbox/sandboxSetup.js` | `ui/uiRoot.js` | known-unforwarded |
| `drill:approachRequested` | `ui/fieldBuild/fieldBuildMode.js`, `ui/input.js` ×2 | `systems/tetherGameplay.js` | forwarded |
| `drill:approachStarted` | `systems/tetherGameplay.js`, `ui/sandbox/sandboxSetup.js` | `ui/asteroid/asteroidScreen.js`, `ui/uiRoot.js` | known-unforwarded |
| `drill:backblast` | `systems/drill.js` | `systems/missions.js`, `ui/asteroid/asteroidScreen.js` | unlisted |
| `drill:beginRejected` | `systems/input.js` | `ui/asteroid/asteroidScreen.js` | unlisted |
| `drill:break` | `systems/asteroidSites.js`, `systems/drill.js` ×4 | `audio/audioSystem.js`, `render/authoredMotion.js`, `systems/asteroidSites.js`, `systems/cargo.js`, `systems/missions.js`, `systems/presentationOrchestrator.js`, `ui/asteroid/asteroidScreen.js` | unlisted |
| `drill:cargoFull` | `systems/drill.js` ×2 | `audio/audioSystem.js`, `systems/presentationOrchestrator.js`, `ui/asteroid/asteroidScreen.js` | unlisted |
| `drill:caveIn` | `systems/drill.js` | `audio/audioSystem.js`, `systems/asteroidSites.js`, `ui/asteroid/asteroidScreen.js` | unlisted |
| `drill:chargeArm` | `systems/drill.js` ×3 | — | unlisted |
| `drill:chargeBlast` | `systems/drill.js` | `audio/audioSystem.js`, `systems/asteroidSites.js`, `ui/asteroid/asteroidScreen.js` | unlisted |
| `drill:chargePlanted` | `systems/drill.js` | `audio/audioSystem.js`, `systems/asteroidSites.js`, `ui/asteroid/asteroidScreen.js` | unlisted |
| `drill:chargeTick` | `systems/drill.js` | `audio/audioSystem.js` | unlisted |
| `drill:end` | `systems/drill.js` | `audio/audioSystem.js`, `render/authoredMotion.js`, `systems/asteroidSites.js`, `systems/missions.js`, `systems/presentationOrchestrator.js`, `ui/asteroid/asteroidScreen.js`, `ui/sectorLawPresenter.js` | unlisted |
| `drill:fill` | `systems/asteroidSites.js` | `audio/audioSystem.js`, `ui/asteroid/asteroidScreen.js` | unlisted |
| `drill:gasHit` | `systems/drill.js` ×2 | `audio/audioSystem.js`, `systems/missions.js`, `systems/presentationOrchestrator.js`, `ui/asteroid/asteroidScreen.js` | unlisted |
| `drill:gasVent` | `systems/drill.js` | `audio/audioSystem.js`, `systems/asteroidSites.js`, `ui/asteroid/asteroidScreen.js` | unlisted |
| `drill:retry` | `systems/drill.js` | `systems/presentationOrchestrator.js` | unlisted |
| `drill:rockCreak` | `systems/drill.js` | `audio/audioSystem.js`, `ui/asteroid/asteroidScreen.js` | unlisted |
| `drill:rockDepleted` | `systems/drill.js` ×4 | `audio/audioSystem.js` | unlisted |
| `drill:scanPulse` | `systems/drill.js` | `audio/audioSystem.js`, `systems/asteroidSites.js`, `systems/presentationOrchestrator.js`, `ui/asteroid/asteroidScreen.js` | unlisted |
| `drill:spark` | `systems/drill.js` | `audio/audioSystem.js`, `systems/presentationOrchestrator.js`, `ui/asteroid/asteroidScreen.js` | unlisted |
| `drill:start` | `systems/drill.js` | `audio/audioSystem.js`, `render/authoredMotion.js`, `systems/asteroidSites.js`, `systems/onboarding.js`, `systems/presentationOrchestrator.js`, `ui/asteroid/asteroidScreen.js`, `ui/sectorLawPresenter.js` | unlisted |
| `drill:warn` | `systems/drill.js` ×12 | `audio/audioSystem.js`, `systems/presentationOrchestrator.js`, `ui/asteroid/asteroidRenderer3d.js`, `ui/asteroid/asteroidScreen.js` | unlisted |
| `drill:yield` | `systems/drill.js` ×2 | `audio/audioSystem.js`, `systems/missions.js` ×2, `systems/presentationOrchestrator.js`, `ui/asteroid/asteroidScreen.js` | unlisted |
| `drone:grindStart` | `systems/automation.js` | `render/authoredMotion.js` | unlisted |
| `drone:grindStop` | — | `render/authoredMotion.js` | unlisted |
| `dyingHull:begin` | `systems/dyingHull.js` | `render/vfx.js` | unlisted |
| `dyingHull:lost` | `systems/dyingHull.js` ×2 | `render/vfx.js` | unlisted |
| `dyingHull:ruptured` | `systems/dyingHull.js` | `render/vfx.js` | unlisted |
| `ecology:claimCrew` | `systems/alienEcology.js` | — | unlisted |
| `ecology:coherence` | `systems/alienEcology.js` | — | unlisted |
| `ecology:collar` | `systems/alienEcology.js` | — | unlisted |
| `ecology:evidence` | `systems/precursorMachines.js` ×6, `world/motionFossil.js`, `world/veilRayNursery.js` | `systems/world.js` | unlisted |
| `ecology:factionOutcome` | `systems/economy.js` ×2 | `systems/world.js` | unlisted |
| `ecology:fossilRecorded` | `world/motionFossil.js` | — | unlisted |
| `ecology:fossilSettled` | `world/motionFossil.js` | — | unlisted |
| `ecology:quarantinePulse` | `systems/precursorMachines.js` | `systems/world.js` | unlisted |
| `ecology:relayPulse` | `systems/alienEcology.js` | `audio/audioSystem.js` | unlisted |
| `ecology:setpiece` | `systems/alienEcology.js` ×3 | — | unlisted |
| `economy:applyTradePressure` | `systems/automation.js` ×3, `systems/claims.js`, `systems/encounterDirector.js` ×2, `systems/livingPoiBehaviors.js` ×2, `systems/lossLedger.js`, `systems/scavengerOccupationSwitch.js`, `systems/sectorSim.js`, `systems/surrenderRecovery.js`, `systems/trafficCausalChainOps.js`, `systems/trafficRecoveryOps.js` | `systems/economy.js` | unlisted |
| `economy:auditorTally` | `systems/economy.js` | — | unlisted |
| `economy:automationIntake` | `systems/economy.js` | — | unlisted |
| `economy:cargoKillOpportunity` | `systems/economy.js` | `systems/missions.js` | unlisted |
| `economy:chargeCredits` | `features/breakwaterSpur/services.js`, `features/cinderglassJob/negotiation.js`, `features/salvageTender/services.js`, `features/shipbreakingYard/runtime.js`, `missions/worksContractRuntime.js`, `shipjack/fleetOperations.js`, `shipjack/yardOperations.js` ×4, `systems/asteroidSites.js` ×3, `systems/automation.js` ×5, `systems/beacons.js`, `systems/beamRepairResources.js`, `systems/bombs.js` ×3, `systems/borrowedSun.js` ×2, `systems/claims.js` ×4, `systems/combat.js`, `systems/crew.js` ×4, `systems/drill.js`, `systems/economy.js`, `systems/encounterDirector.js`, `systems/factionLedger.js`, `systems/faction_archive.js`, `systems/faction_choir.js`, `systems/faction_helix.js`, `systems/faction_meridian.js`, `systems/faction_understory.js`, `systems/faction_vael.js`, `systems/faction_verge.js` ×4, `systems/factions.js`, `systems/fenceDesk.js`, `systems/gateControlDirector.js`, `systems/gateThreeWeir.js` ×4, `systems/gravedigger.js`, `systems/impoundLot.js` ×3, `systems/lawSecurity.js` ×4, `systems/longBerth.js`, `systems/manifestGame.js`, `systems/missions.js` ×3, `systems/npcJobsRuntime.js` ×2, `systems/pirateDisguise.js` ×4, `systems/pirateParley.js`, `systems/plants/jobBorrowedAccordingToYou.js`, `systems/plants/jobFreeLunch.js`, `systems/plants/jobSecondOwnerHull.js`, `systems/plants/litter.js`, `systems/plants/pl07Witness.js`, `systems/plants/pl215SomebodysStall.js`, `systems/plants/pl30TheDoorToll.js`, `systems/plants/pl86Itemised.js`, `systems/quill.js` ×3, `systems/runSession.js`, `systems/shieldPylons.js`, `systems/shipjack.js`, `systems/ships.js` ×4, `systems/special500Confessional.js`, `systems/special500Invoice.js` ×2, `systems/special500Sommelier.js` ×2, `systems/tallyho.js`, `systems/traffic.js`, `systems/world.js` ×3 | `systems/economy.js` | unlisted |
| `economy:coldChainArmed` | `systems/economy.js` | — | unlisted |
| `economy:coldChainSpoiled` | `systems/economy.js` | — | unlisted |
| `economy:debtEscalated` | `systems/economy.js` | `ui/marketNews.js` | unlisted |
| `economy:demandShift` | `systems/economyReadModel.js` | — | unlisted |
| `economy:eventEnded` | `systems/economy.js` ×2 | `ui/marketNews.js` | unlisted |
| `economy:eventStarted` | `systems/economy.js` ×2 | `ui/floatingText.js`, `ui/marketNews.js` | unlisted |
| `economy:freightAccepted` | `systems/economy.js` ×2 | `systems/claims.js`, `systems/economyContracts.js`, `systems/missions.js` | unlisted |
| `economy:grantCredits` | `features/convoyRaid/runtime.js`, `features/industrialDisasters/runtime.js`, `features/rigWorkshop/jobs.js`, `missions/lanternWardStory.js`, `shipjack/fleetOperations.js` ×2, `shipjack/yardOperations.js` ×2, `systems/alienEcology.js`, `systems/automation.js` ×2, `systems/bellhop.js`, `systems/beltEmpireSystem.js`, `systems/bombs.js`, `systems/borrowedSun.js`, `systems/cargo.js`, `systems/claims.js` ×2, `systems/combat.js` ×3, `systems/crew.js`, `systems/encounterDirector.js`, `systems/factionLedger.js`, `systems/faction_archive.js` ×2, `systems/faction_choir.js` ×6, `systems/faction_fulfillment.js`, `systems/faction_helix.js`, `systems/faction_meridian.js`, `systems/faction_pitborn.js` ×2, `systems/faction_understory.js`, `systems/faction_verge.js`, `systems/fenceDesk.js` ×2, `systems/gateThreeWeir.js` ×2, `systems/gravedigger.js`, `systems/haul.js`, `systems/impoundLot.js` ×2, `systems/lamplighter.js`, `systems/lootShards.js` ×2, `systems/manifestGame.js`, `systems/mining.js` ×3, `systems/missionStoryOps.js`, `systems/missions.js` ×5, `systems/moralTrap.js`, `systems/npcJobsRuntime.js` ×2, `systems/pirateDisguise.js`, `systems/plants/glassPays.js` ×2, `systems/plants/heistNinthMouthDoor.js`, `systems/plants/heistVanesOwnHull.js` ×2, `systems/plants/heistWarshipPourPlate.js`, `systems/plants/heistWholeString.js`, `systems/plants/jobBellLoad.js`, `systems/plants/jobBorrowedAccordingToYou.js`, `systems/plants/jobColdSideFurnace.js`, `systems/plants/jobFiveMinutesLate.js`, `systems/plants/jobFreeLunch.js`, `systems/plants/jobPlateWithYourName.js`, `systems/plants/jobSecondOwnerHull.js` ×2, `systems/plants/jobWrongAddress.js`, `systems/plants/pl13NumberStation.js`, `systems/plants/pl14DoNotTilt.js`, `systems/plants/pl151NoPapers.js`, `systems/plants/pl19BellsTwin.js`, `systems/plants/pl24LeakingContainer.js` ×2, `systems/plants/pl36EscapePod.js` ×2, `systems/plants/pl37SlippingLoad.js`, `systems/plants/pl38TugOfWar.js`, `systems/plants/pl39HoldThis.js` ×2, `systems/plants/pl40TailInRock.js`, `systems/plants/pl41GateRacer.js`, `systems/plants/pl42TolliverTow.js` ×2, `systems/plants/pl43JunoHeavyLoad.js`, `systems/plants/pl44HeavyTrapPod.js`, `systems/plants/pl45LooseWasps.js`, `systems/plants/pl46WreckArgument.js`, `systems/plants/pl71StalledCadet.js`, `systems/plants/pl72RangeDrone.js`, `systems/plants/pl75SnaggedTender.js`, `systems/plants/pl78FoldingStall.js`, `systems/plants/pl79SwingingLoad.js`, `systems/plants/pl80ScaleCheater.js`, `systems/plants/pl81WarmBuoy.js`, `systems/plants/pl90WrongTurn.js`, `systems/quill.js` ×3, `systems/recoveryEncounter.js`, `systems/roadMeeting.js`, `systems/rookBooth.js`, `systems/runSession.js` ×2, `systems/scanReveal.js` ×2, `systems/scavengerOccupationSwitch.js`, `systems/shieldPylons.js` ×2, `systems/ships.js` ×2, `systems/stageKillers.js`, `systems/stationServices.js`, `systems/strangeCargo.js`, `systems/surrenderRecovery.js` ×2, `systems/survivorPod.js` ×2, `systems/tallyho.js`, `systems/uniqueWrecks.js` ×2, `systems/world.js`, `systems/worldEvents/kit.js`, `systems/wreckCourt.js` | `systems/economy.js`, `systems/onboarding.js`, `systems/story.js` | unlisted |
| `economy:marketOpened` | `ui/station/screens/market.js` | `systems/economy.js` | forwarded |
| `economy:oreFlood` | `systems/sectorSim.js` | `systems/barkDirector.js`, `systems/deedRecord.js`, `systems/economy.js` | unlisted |
| `economy:payBounty` | `ui/screens/footprint.js` | `systems/economy.js` | forwarded |
| `economy:podIntakeAccepted` | `systems/economy.js` ×2 | — | unlisted |
| `economy:releaseDebt` | `systems/stationServices.js` | `systems/economy.js` | unlisted |
| `economy:resourceWork:cancel` | `systems/world.js` | — | unlisted |
| `economy:resourceWork:reserve` | `systems/world.js` | — | unlisted |
| `economy:resourceWork:settle` | `systems/world.js` | — | unlisted |
| `economy:salvageIntakeApplied` | `systems/economy.js` | `ui/alerts.js` | unlisted |
| `economy:shortageRelieved` | `systems/economy.js` | `systems/missions.js` | unlisted |
| `economy:shortageRepairRestored` | `systems/economyContracts.js` | — | unlisted |
| `economy:sinkCharged` | `systems/economy.js` | `systems/telemetry.js`, `ui/alerts.js` | unlisted |
| `economy:tick` | `systems/economy.js` | `systems/achievements.js`, `systems/economyContracts.js`, `systems/stationBroadcast.js`, `systems/uniqueWrecks.js` | unlisted |
| `economy:towCharge` | `systems/world.js` | `systems/economy.js` | unlisted |
| `economy:tradeCompleted` | `systems/economy.js` | `audio/audioSystem.js` ×2, `careers/ladders/haulerLadderFsm.js`, `careers/origins/careerOrigins.js`, `save/saveSystem.js`, `systems/borrowedSun.js`, `systems/claims.js`, `systems/factions.js`, `systems/missions.js` ×2, `systems/onboarding.js`, `systems/sectorSim.js`, `systems/stationContacts.js`, `systems/story.js`, `systems/telemetry.js`, `systems/v2FlavorRuntime.js`, `ui/adventureDecisions.js`, `ui/station/screens/market.js`, `ui/station/stationApp.js`, `world/adventureXp.js` | unlisted |
| `economy:tradeFailed` | `systems/economy.js` ×2 | `audio/audioSystem.js`, `ui/adventureDecisions.js`, `ui/station/screens/market.js`, `ui/station/stationApp.js` | unlisted |
| `emergent:audio` | `combat/barrelSpin.js`, `systems/emergentPrimitives.js`, `systems/environmentMaterials.js`, `systems/survivalArena.js` | `audio/audioSystem.js` | unlisted |
| `emergent:contact` | `systems/emergentPrimitives.js` | `render/floorMarks.js` | unlisted |
| `encounter:ambientPredationCleared` | — | `systems/barkDirector.js` | unlisted |
| `encounter:ambientPredationTelegraph` | — | `systems/barkDirector.js` | unlisted |
| `encounter:castAnnounced` | `systems/survivalWave.js` | `ui/survivalHud.js` | unlisted |
| `encounter:choiceOffered` | `features/industrialDisasters/presentation.js` ×2, `systems/encounterDirector.js` | `ui/encounterChoicePrompt.js` | known-unforwarded |
| `encounter:choose` | `ui/encounterChoicePrompt.js` | `features/industrialDisasters/presentation.js`, `systems/encounterDirector.js` | forwarded |
| `encounter:claimDefenseRoster` | `systems/encounterDirector.js` | — | unlisted |
| `encounter:convoyEscorted` | — | `systems/stationContacts.js` | unlisted |
| `encounter:distressBroadcast` | — | `systems/encounterDirector.js` | unlisted |
| `encounter:fingerprint` | `systems/encounterDirector.js` | — | unlisted |
| `encounter:hostileCommitted` | `systems/encounterDirector.js` | — | unlisted |
| `encounter:lootSweepCollected` | `ai/lootSweep.js` | — | unlisted |
| `encounter:lootSweepDispatched` | `ai/lootSweep.js` | — | unlisted |
| `encounter:lootSweepEnded` | `ai/lootSweep.js` | — | unlisted |
| `encounter:namedCaptainBound` | `systems/missionSpawningOps.js` | `systems/encounterDirector.js` | unlisted |
| `encounter:namedCaptainDefeated` | `systems/encounterDirector.js` | `systems/provenanceLedger.js` | unlisted |
| `encounter:patrolIntervened` | `systems/encounterDirector.js` | `systems/barkDirector.js` | unlisted |
| `encounter:predationEngaged` | — | `render/authoredMotion.js` | unlisted |
| `encounter:predationTelegraph` | — | `render/authoredMotion.js` | unlisted |
| `encounter:receipt` | `systems/encounterDirector.js`, `systems/lawSecurity.js`, `systems/surrenderRecovery.js` ×3 | `systems/aceMemory.js`, `ui/recoveryEncounterPrompt.js` | unlisted |
| `encounter:resolved` | `features/industrialDisasters/presentation.js`, `systems/encounterDirector.js` ×2, `systems/survivalArena.js` | `audio/audioSystem.js`, `data/encounters/362-the-salvage-watch.js`, `data/encounters/367-the-salvage-tail.js`, `data/encounters/8305-countersign.js`, `features/towjaw/runtime.js`, `systems/aceMemory.js`, `systems/aftermathWrecks.js`, `systems/captainMemory.js`, `systems/claims.js` ×2, `systems/encounterDirector.js` ×2, `systems/lastArgument.js`, `systems/livingPoiBehaviors.js`, `systems/missions.js`, `systems/pirateRumor.js`, `systems/stationContacts.js` ×2, `systems/story.js`, `systems/struckBellRuntime.js`, `systems/tensionDirector.js`, `systems/terrainAnchors.js`, `systems/traffic.js` ×2, `systems/uniqueLootAbilities.js`, `systems/uniqueWrecks.js`, `systems/v2FlavorRuntime.js`, `testing/bots/adventureRoute.js`, `ui/encounterChoicePrompt.js` | forwarded |
| `encounter:scarcityRumor` | `systems/encounterDirector.js` | — | unlisted |
| `encounter:spawned` | `systems/encounterDirector.js` | `systems/pirateRumor.js`, `systems/tensionDirector.js`, `systems/uniqueLootAbilities.js`, `systems/v2FlavorRuntime.js`, `ui/chart/chartScreen.js` | unlisted |
| `encounter:stale` | `systems/encounterDirector.js` | — | unlisted |
| `encounter:telegraph` | `systems/encounterDirector.js`, `systems/survivalArena.js` | `audio/audioSystem.js`, `render/authoredMotion.js`, `systems/barkDirector.js`, `systems/onboarding.js`, `systems/survivalResults.js`, `systems/telemetry.js`, `systems/tensionDirector.js`, `systems/terrainAnchors.js`, `systems/world.js` | unlisted |
| `encounter:voice` | `systems/encounterDirector.js` | — | unlisted |
| `encounter:waitStarted` | — | `ui/encounterChoicePrompt.js` | unlisted |
| `encounter:winnerHostile` | — | `systems/story.js` | unlisted |
| `endgame:archive` | `systems/story.js` ×2 | `ui/screens/codex.js` | unlisted |
| `endgame:chosen` | `systems/story.js` | `systems/routeFollower.js`, `systems/traffic.js`, `ui/screens/missionLog.js`, `ui/station/screens/bar.js` | unlisted |
| `endgame:confirmRequired` | `systems/story.js` | `ui/comms.js`, `ui/screens/missionLog.js` | unlisted |
| `endgame:eligibility` | `systems/story.js` | `ui/screens/missionLog.js` | unlisted |
| `endgame:finaleCompleted` | `systems/story.js` | — | unlisted |
| `endgame:finaleReady` | `systems/story.js` | — | unlisted |
| `endgame:ineligible` | `systems/story.js` ×4 | — | unlisted |
| `endgame:loopBack` | — | `systems/story.js` | unlisted |
| `endgame:promptChoiceC` | `systems/story.js` | `ui/comms.js` | unlisted |
| `endgame:promptChoiceD` | `systems/story.js` | `ui/comms.js` | unlisted |
| `endgame:promptSandbox` | `systems/story.js` | `ui/comms.js` | unlisted |
| `endgame:pullCompleted` | `systems/claims.js` | `systems/factions.js` | unlisted |
| `endgame:sandboxContinued` | `systems/story.js` | `ui/screens/missionLog.js` | unlisted |
| `entity:destroyed` | `core/coreSystem.js`, `core/newGameBoot.js`, `main.js`, `save/saveSystem.js`, `systems/survivorPod.js`, `systems/trafficTugOps.js` | `audio/audioSystem.js` ×2, `combat/kernel.js`, `core/physics.js`, `data/encounters/362-the-salvage-watch.js`, `features/breakwaterSpur/runtime.js`, `features/cinderglassJob/runtime.js`, `features/convoyRaid/runtime.js`, `features/counterweightCircuit/runtime.js`, `features/salvageOutfits/index.js`, `features/salvageOutfits/physical.js`, `features/salvageTender/physical.js`, `nemesis/encounterHost.js`, `render/authoredMotion.js`, `render/phaseBlinkPresentation.js`, `render/renderer.js`, `render/vfx.js`, `runtime/entityVitals.js`, `runtime/laneSimulationService.js` ×2, `save/sections/combat.js`, `save/sections/entities.js`, `systems/aceMemory.js`, `systems/asteroidFormations.js`, `systems/asteroidSites.js`, `systems/automation.js`, `systems/borrowedSun.js` ×2, `systems/borrowedVoice.js`, `systems/cloak.js`, `systems/collisionConsequences.js`, `systems/combatOutcome.js`, `systems/encounterDirector.js`, `systems/environmentalMachinery.js`, `systems/gateControlDirector.js`, `systems/heistFacilities.js`, `systems/ilexArk.js`, `systems/kilnback.js`, `systems/lastShift.js`, `systems/lawSecurity.js`, `systems/missions.js` ×3, `systems/mothlight.js`, `systems/npcJobsRuntime.js`, `systems/palletJack.js`, `systems/plants/snaggedPod.js`, `systems/presentationOrchestrator.js`, `systems/recoveryEncounter.js`, `systems/scramblePlant.js`, `systems/secondRinse.js`, `systems/spawnBudget.js`, `systems/stationSideEventDirector.js`, `systems/survivalWave.js`, `systems/swarmArena.js`, `systems/swarmBossTricks.js`, `systems/swarmCourseTwists.js`, `systems/swarmDrops.js`, `systems/swarmFortify.js`, `systems/swarmSupply.js`, `systems/tacticalAI.js`, `systems/tallyThree.js`, `systems/theBolus.js` ×2, `systems/towlineTable.js`, `systems/traffic.js` ×4, `systems/uniqueWrecks.js`, `systems/varianceAdjustmentBerth.js`, `systems/weapons.js`, `systems/world.js` ×2, `ui/prompts/bulkHaulTag.js` | forwarded |
| `entity:destroyedBatch` | — | `core/hitchRecorder.js`, `systems/aftermathWrecks.js` | unlisted |
| `entity:kill` | `systems/tallyho.js` | `core/coreSystem.js` | forwarded |
| `entity:killed` | `combat/damage.js`, `combat/kernel.js`, `systems/combat.js`, `systems/foundryEndings.js`, `systems/survivalWave.js`, `systems/tallyho.js` | `audio/audioSystem.js`, `careers/ladders/haulerLadderFsm.js`, `careers/origins/careerOrigins.js`, `careers/origins/hunterOrigin.js`, `combat/chainKills.js`, `core/simSnapshot.js`, `features/breakwaterSpur/runtime.js`, `features/cinderglassJob/runtime.js`, `features/convoyRaid/runtime.js`, `features/rigWorkshop/runtime.js`, `features/salvageOutfits/index.js`, `features/towjaw/runtime.js`, `missions/adventureSpeedSetPieces.js`, `render/authoredMotion.js`, `render/floorMarks.js`, `render/phaseBlinkPresentation.js`, `render/renderer.js`, `render/shipMicroMotion.js`, `render/timeBeats.js`, `render/vfx.js` ×3, `save/sections/combat.js`, `save/sections/entities.js`, `systems/aceMemory.js` ×3, `systems/aftermathWrecks.js`, `systems/asteroidSites.js`, `systems/bandRadio.js`, `systems/barkDirector.js` ×3, `systems/bellhop.js`, `systems/borrowedSun.js` ×2, `systems/borrowedVoice.js`, `systems/bountyHunt.js`, `systems/bracket.js`, `systems/capitalBossEncounters.js`, `systems/capitalBossRuntime.js`, `systems/captainMemory.js`, `systems/cloak.js`, `systems/combat.js`, `systems/combatOutcome.js`, `systems/crew.js`, `systems/deedRecord.js`, `systems/dyingHull.js`, `systems/economy.js` ×2, `systems/encounterDirector.js`, `systems/environmentalMachinery.js`, `systems/faction_archive.js`, `systems/faction_choir.js`, `systems/faction_frontier.js`, `systems/faction_helix.js`, `systems/faction_meridian.js`, `systems/faction_pitborn.js`, `systems/faction_understory.js`, `systems/faction_vael.js`, `systems/faction_verge.js`, `systems/factions.js` ×3, `systems/gamepad.js`, `systems/gravedigger.js`, `systems/haul.js`, `systems/holdfast.js`, `systems/ilexArk.js`, `systems/impoundGrudge.js`, `systems/impulseCharges.js`, `systems/killReplay.js`, `systems/kilnback.js`, `systems/lamplighter.js`, `systems/lastArgument.js`, `systems/lastShift.js`, `systems/latchNine.js`, `systems/lawSecurity.js` ×3, `systems/livingPoiBehaviors.js`, `systems/lootShards.js`, `systems/lossLedger.js`, `systems/mining.js`, `systems/missions.js` ×3, `systems/mobile/bridge.js`, `systems/mothlight.js`, `systems/nemesis.js`, `systems/npcJobsRuntime.js`, `systems/onboarding.js` ×2, `systems/palletJack.js`, `systems/pirateDisengage.js`, `systems/pirateDisguise.js`, `systems/pirateRumor.js`, `systems/plants/pl266SomebodysSpare.js`, `systems/plants/radioObserver.js`, `systems/plants/theOtherName.js`, `systems/plants/twoNames.js`, `systems/practiceYard.js`, `systems/presentationOrchestrator.js`, `systems/provenanceLedger.js`, `systems/quill.js`, `systems/receipt.js`, `systems/redKite.js`, `systems/rockCore.js`, `systems/rubberneckers.js`, `systems/ruckus.js`, `systems/ruud.js`, `systems/sableVenn.js`, `systems/scramblePlant.js`, `systems/secondRinse.js`, `systems/sectorCast.js` ×2, `systems/sectorSim.js`, `systems/shepherd12.js`, `systems/shipjack.js`, `systems/stationParts.js`, `systems/stuntGrammar.js`, `systems/surrenderRecovery.js`, `systems/survivalResults.js`, `systems/survivalRun.js`, `systems/survivalWave.js`, `systems/survivorPod.js`, `systems/swarmBossTricks.js`, `systems/swarmCardTricks.js`, `systems/swarmChain.js`, `systems/swarmCourseTwists.js`, `systems/swarmDrops.js`, `systems/swarmElites.js`, `systems/swarmJuice.js`, `systems/swarmLegendaries.js`, `systems/swarmSupply.js`, `systems/tallyThree.js`, `systems/tallyho.js`, `systems/tare.js`, `systems/telemetry.js`, `systems/tensionDirector.js`, `systems/titles.js`, `systems/towlineTable.js`, `systems/traffic.js` ×2, `systems/uniqueWrecks.js`, `systems/varianceAdjustmentBerth.js`, `systems/vesper.js`, `systems/weapons.js`, `systems/wingMorale.js`, `systems/wingmen.js`, `systems/world.js`, `systems/worldPressure.js`, `testing/bots/runner.js`, `testing/playerTruth/reader.js`, `ui/chart/chartScreen.js`, `ui/floatingText.js`, `ui/killFeed.js`, `ui/stuntCallout.js`, `ui/survivalHud.js`, `ui/swarmTeaching.js`, `world/adventureXp.js` | known-unforwarded |
| `entity:retired` | `systems/freightLane.js` ×2, `systems/plants/pl100TheSeedling.js`, `systems/plants/pl13NumberStation.js`, `systems/plants/pl19BellsTwin.js`, `systems/plants/pl24LeakingContainer.js`, `systems/plants/pl27RejectedPlates.js`, `systems/plants/pl32MailbagChutes.js`, `systems/plants/pl36EscapePod.js` ×2, `systems/plants/pl39HoldThis.js` ×3, `systems/plants/pl44HeavyTrapPod.js`, `systems/plants/pl46WreckArgument.js`, `systems/plants/pl62TheJanitor.js`, `systems/plants/pl64TheHeckler.js`, `systems/plants/pl66RedBarrels.js`, `systems/plants/pl70HadEnough.js`, `systems/plants/pl73RibStreetBall.js`, `systems/plants/pl74PaintPod.js`, `systems/plants/pl82VigilLight.js`, `systems/survivalArena.js`, `systems/swarmFloor.js` | `systems/swarmCourseTwists.js` | unlisted |
| `entity:spawnRequest` | `data/scanReveal.js`, `systems/salvageActions.js` ×2 | `core/coreSystem.js` | forwarded |
| `entity:spawned` | `core/coreSystem.js` ×2 | `audio/audioSystem.js`, `combat/kernel.js`, `core/entityQuery.js`, `features/salvageOutfits/physical.js`, `render/asteroidMotionPresentation.js`, `render/ordnanceMotionPresentation.js`, `render/pickupMotionPresentation.js`, `render/renderer.js`, `render/shipMicroMotion.js`, `render/vfx.js` ×3, `runtime/entityVitals.js`, `runtime/laneSimulationService.js` ×3, `save/sections/combat.js`, `save/sections/entities.js`, `systems/barkDirector.js` ×2, `systems/ceresAnchorWinching.js`, `systems/ceresNinthMouth.js`, `systems/collisionConsequences.js`, `systems/combatOutcome.js`, `systems/factionPresence.js`, `systems/faction_understory.js`, `systems/fields.js`, `systems/flybyFocus.js`, `systems/foundryPlateTheft.js`, `systems/kesslerScale.js`, `systems/lawSecurity.js`, `systems/lootShards.js`, `systems/lossLedger.js`, `systems/npcJobsRuntime.js`, `systems/plants/litter.js`, `systems/recoveryEncounter.js`, `systems/salvageActions.js`, `systems/scanReveal.js`, `systems/stuntGrammar.js`, `systems/survivalArena.js`, `systems/survivalSwarm.js`, `systems/swarmBossTricks.js`, `systems/swarmCourseTwists.js`, `systems/swarmDrops.js`, `systems/swarmElites.js`, `systems/swarmFortify.js`, `systems/swarmFortifyEffects.js`, `systems/swarmSupply.js`, `systems/tacticalAI.js`, `systems/tallyThree.js`, `systems/titles.js`, `systems/uniqueLootAbilities.js`, `systems/varianceAdjustmentBerth.js`, `testing/playerTruth/impulseObserver.js` | unlisted |
| `entity:spawnedBatch` | — | `core/hitchRecorder.js`, `render/renderer.js`, `systems/bountyHunt.js`, `systems/tallyho.js` | unlisted |
| `environment:detonated` | `systems/missionStoryOps.js` | `render/floorMarks.js`, `render/vfx.js` | unlisted |
| `environment:fractured` | — | `systems/sectorSim.js` | unlisted |
| `environmentalMachinery:ensureAnvil` | `systems/environmentalMachinery.js` ×2 | `systems/terrainAnchors.js` | unlisted |
| `environmentalMachinery:ensureAperturePlug` | `systems/environmentalMachinery.js` | `systems/terrainAnchors.js` | unlisted |
| `environmentalMachinery:ensureReef` | `systems/environmentalMachinery.js` | `systems/terrainAnchors.js` | unlisted |
| `environmentalMachinery:phaseChanged` | `systems/environmentalMachinery.js` | `data/hazardLanguage.js` | unlisted |
| `environmentalMachinery:releaseAperturePlug` | `systems/environmentalMachinery.js` | `systems/terrainAnchors.js` | unlisted |
| `episode:cleared` | `systems/adventureEpisodes.js` | `systems/missions.js`, `systems/runSession.js` | unlisted |
| `episode:spawned` | `systems/adventureEpisodes.js` | — | unlisted |
| `erisChoir:drinkReceipt` | `systems/special500Sommelier.js` | — | unlisted |
| `escalation:arrived` | `systems/encounterDirector.js` | `systems/telemetry.js` | unlisted |
| `escalation:seeded` | `systems/encounterDirector.js` | `systems/telemetry.js` | unlisted |
| `faction:aggro` | `systems/factions.js` ×3 | `systems/heat.js`, `systems/provenanceLedger.js`, `ui/chart/chartScreen.js` | unlisted |
| `faction:bribe` | `ui/screens/footprint.js` | `systems/factions.js` | forwarded |
| `faction:repChanged` | `systems/factions.js` ×3 | `audio/audioSystem.js`, `runtime/laneSimulationService.js`, `systems/factionPresence.js`, `systems/missions.js`, `systems/provenanceLedger.js`, `systems/telemetry.js`, `ui/floatingText.js`, `ui/progressionReceipts.js`, `ui/station/screens/factions.js` | unlisted |
| `faction:repDelta` | `features/convoyRaid/runtime.js`, `features/industrialDisasters/runtime.js`, `missions/tenderHaul.js` ×2, `systems/borrowedSun.js`, `systems/choirReliefBerth.js` ×3, `systems/claims.js`, `systems/economy.js` ×3, `systems/encounterDirector.js`, `systems/factionLedger.js`, `systems/faction_archive.js` ×4, `systems/faction_choir.js` ×11, `systems/faction_helix.js`, `systems/faction_meridian.js`, `systems/faction_pitborn.js`, `systems/faction_understory.js`, `systems/faction_vael.js`, `systems/faction_verge.js` ×9, `systems/fenceDesk.js`, `systems/gateThreeWeir.js` ×4, `systems/gravedigger.js`, `systems/impoundLot.js`, `systems/lamplighter.js`, `systems/lawSecurity.js` ×5, `systems/livingPoiBehaviors.js` ×2, `systems/missionStoryOps.js` ×3, `systems/missions.js` ×2, `systems/moralTrap.js`, `systems/pirateDisguise.js` ×4, `systems/plants/passageWork.js`, `systems/quill.js` ×2, `systems/recoveryEncounter.js`, `systems/scavengerOccupationSwitch.js` ×2, `systems/special500Confessional.js`, `systems/special500ForgeKaraoke.js`, `systems/special500Invoice.js` ×2, `systems/special500Sommelier.js`, `systems/stuntGrammar.js` ×2, `systems/surrenderRecovery.js` ×2, `systems/survivorPod.js` ×2, `systems/tallyho.js`, `systems/uniqueWrecks.js` ×2, `systems/world.js`, `systems/worldCacheRecovery.js`, `systems/worldEvents/kit.js` | `systems/factions.js` | unlisted |
| `faction:repSpillover` | `systems/factions.js` | `systems/provenanceLedger.js` | unlisted |
| `faction:tradePosture` | — | `systems/factions.js` | unlisted |
| `factionDesk:act` | `ui/station/screens/bar.js` | `systems/factionPresence.js` | forwarded |
| `factionPresence:administrativeRouting` | `systems/factionPresence.js` | `systems/barkDirector.js` | unlisted |
| `factionPresence:archiveEvidenceRead` | `systems/factionPresence.js` | `systems/story.js` | unlisted |
| `factionPresence:berthGreeting` | `systems/factionPresence.js` | — | unlisted |
| `factionPresence:berthReturned` | `systems/factionPresence.js` | — | unlisted |
| `factionPresence:berthRobbed` | `systems/factionPresence.js` | — | unlisted |
| `factionPresence:boardingPhase` | `systems/factionPresence.js` | `ui/uiRoot.js` | unlisted |
| `factionPresence:conduct` | `systems/factionPresence.js` ×2 | — | unlisted |
| `factionPresence:fulfillmentProvoked` | `systems/factionPresence.js` | `systems/barkDirector.js` | unlisted |
| `factionPresence:service` | `systems/factionPresence.js` | — | unlisted |
| `factionPresence:serviceAction` | `systems/factionPresence.js` | — | unlisted |
| `factionPresence:spawned` | `systems/factionPresence.js` ×3 | — | unlisted |
| `feat:earned` | — | `systems/swarmJuice.js`, `ui/screens/crucible.js` | forwarded |
| `fence:met` | `systems/fenceDesk.js` | — | unlisted |
| `fence:ransomed` | `systems/fenceDesk.js` | — | unlisted |
| `fence:routeCompleted` | `systems/fenceDesk.js` | `systems/deedRecord.js` | unlisted |
| `fence:routeLegDue` | `systems/fenceDesk.js` | `systems/economyContracts.js` | unlisted |
| `fence:routeOpened` | `systems/fenceDesk.js` | — | unlisted |
| `fence:scrubAnswered` | `systems/fenceDesk.js` | `ui/station/screens/bar.js` | unlisted |
| `fence:scrubbed` | `systems/fenceDesk.js` | `systems/deedRecord.js` | unlisted |
| `fence:trustChanged` | `systems/fenceDesk.js` | — | unlisted |
| `field:depletedChanged` | `systems/fieldDepletion.js` | `systems/world.js` | unlisted |
| `field:opportunity` | `systems/world.js` | — | unlisted |
| `field:regrown` | `systems/world.js` | `systems/presentationOrchestrator.js` | unlisted |
| `field:repulsor` | — | `systems/telemetry.js` | unlisted |
| `field:richSeamMissed` | `systems/fieldDepletion.js`, `systems/traffic.js`, `systems/trafficCausalChainOps.js` | `systems/presentationOrchestrator.js` | unlisted |
| `field:richSeamOpened` | `systems/heliosClaimOpening.js`, `systems/trafficCausalChainOps.js` | `systems/traffic.js` | unlisted |
| `field:richSeamVisible` | `systems/heliosClaimOpening.js` | `systems/presentationOrchestrator.js` | unlisted |
| `field:richSeamWorked` | `systems/mining.js`, `systems/trafficRecoveryOps.js` | `systems/traffic.js` | unlisted |
| `field:slotRestocked` | `systems/world.js` | — | unlisted |
| `field:well` | — | `systems/telemetry.js` | unlisted |
| `fieldDepletion:changed` | `systems/fieldDepletion.js` | `systems/npcJobsRuntime.js`, `systems/presentationOrchestrator.js` | unlisted |
| `fields:anchorRegistered` | `systems/fields.js` | `audio/audioSystem.js`, `render/forceLanguage/fieldForcePresentation.js` | unlisted |
| `fields:cleared` | `systems/fields.js` | `audio/fieldAudio.js`, `render/forceLanguage/fieldForcePresentation.js` | unlisted |
| `fields:clusterDetonate` | `systems/fields.js` | `systems/presentationOrchestrator.js` | unlisted |
| `fields:coneToggled` | `systems/fields.js` ×4 | `features/kineticCatalysts/runtime.js`, `systems/onboarding.js` | unlisted |
| `fields:contacts` | `core/fields/fieldStepAccelerator.js`, `systems/battle.js` | `render/vfx.js`, `systems/fields.js` | unlisted |
| `fields:deployDenied` | `systems/fields.js`, `systems/friendHold.js` | — | unlisted |
| `fields:deployed` | `systems/fields.js` ×6 | `audio/audioSystem.js`, `features/kineticCatalysts/runtime.js`, `render/vfx.js`, `systems/fields.js`, `systems/nemesis.js`, `systems/onboarding.js`, `systems/swarmCardTricks.js`, `systems/swarmDares.js`, `systems/telemetry.js` | unlisted |
| `fields:ended` | `systems/fields.js` ×6 | `audio/fieldAudio.js` | unlisted |
| `fields:hitchCut` | `systems/fields.js` | — | unlisted |
| `fields:hitchLatched` | `systems/fields.js` | `features/convoyRaid/runtime.js`, `features/kineticCatalysts/runtime.js` | unlisted |
| `fields:plowCaptured` | `systems/plow.js` | `systems/telemetry.js` | unlisted |
| `fields:plowDropped` | `systems/fields.js`, `systems/plow.js` | — | unlisted |
| `fields:plowLaunched` | `systems/plow.js` | `render/vfx.js`, `systems/survivalRecords.js` | unlisted |
| `fields:pullMarked` | `systems/fields.js` | `features/convoyRaid/runtime.js` | unlisted |
| `fields:specialistDisrupt` | `systems/fields.js` | `audio/fieldAudio.js` | unlisted |
| `fields:thermalCreated` | `systems/fields.js` | — | unlisted |
| `fields:thermalHit` | `core/fields/thermalFields.js` | `systems/kilnback.js` | unlisted |
| `firsthour:milestone` | `systems/onboarding.js` | `audio/audioSystem.js`, `testing/playerTruth/reader.js` | unlisted |
| `firsthour:sentence` | `systems/onboarding.js` | — | unlisted |
| `firsthour:sentenceOffer` | `systems/onboarding.js` | `ui/station/stationApp.js` | unlisted |
| `firsthour:sentencePresented` | `ui/station/stationApp.js` | `systems/onboarding.js` | forwarded |
| `flight:modeChanged` | `systems/flightV3.js` | `systems/telemetry.js` | unlisted |
| `flight:passage` | `world/flightPassageRun.js` | `systems/combat.js`, `systems/flightV3.js` | unlisted |
| `flight:racePrecision` | `systems/missions.js` | `systems/flightV3.js` | unlisted |
| `flight:sweptHull` | `systems/flightV3.js` | — | unlisted |
| `flybyFocus:cancel` | `systems/flybyFocus.js` | `render/cameraDirector.js` | unlisted |
| `flybyFocus:end` | `systems/flybyFocus.js` | `render/cameraDirector.js` | unlisted |
| `flybyFocus:start` | `systems/flybyFocus.js` | — | unlisted |
| `formation:discovered` | `systems/asteroidFormations.js` | — | unlisted |
| `foundry:billetReclaimed` | `systems/survivalArena.js` | `audio/audioSystem.js`, `render/renderer.js` | unlisted |
| `foundry:craneDrop` | `systems/survivalArena.js` | `audio/audioSystem.js` | unlisted |
| `foundry:craneLoad` | `systems/survivalArena.js` | `audio/audioSystem.js`, `render/renderer.js` | unlisted |
| `foundry:craneRelease` | `systems/survivalArena.js` ×2 | `render/renderer.js` | unlisted |
| `foundry:craneWarning` | `systems/survivalArena.js` | `audio/audioSystem.js`, `render/renderer.js` | unlisted |
| `foundry:gate` | `systems/foundryGate.js` | `audio/audioSystem.js` | unlisted |
| `foundry:gateRung` | `systems/foundryGateLamp.js` | `systems/survivalWave.js` | unlisted |
| `foundry:lateArrived` | `systems/foundryLateShips.js` | `systems/swarmCourseTwists.js` | unlisted |
| `foundry:lateShips` | `systems/foundryLevel.js` | `systems/swarmCourseTwists.js` | unlisted |
| `foundry:machineClock` | `systems/survivalArena.js` ×2 | `render/renderer.js` | unlisted |
| `foundry:strap` | `systems/foundryLevel.js` ×2 | `render/renderer.js` | unlisted |
| `foundry:wall` | `systems/foundryLevel.js` | `render/renderer.js` | unlisted |
| `foundry:wayOpen` | `systems/foundryLevel.js` | — | unlisted |
| `freight:arrival` | `systems/trafficEscortOps.js` | `render/authoredMotion.js`, `systems/stationContacts.js`, `systems/traffic.js`, `ui/marketNews.js` | unlisted |
| `freight:cargoSpilled` | `systems/trafficRoleOps.js` | `systems/barkDirector.js`, `systems/captainMemory.js`, `systems/economy.js`, `systems/encounterDirector.js`, `systems/lootShards.js`, `systems/plants/radioObserverMercy.js`, `systems/plants/sweepingLine.js`, `systems/presentationOrchestrator.js`, `systems/scramblePlant.js`, `systems/sectorSim.js`, `systems/traffic.js` ×4 | unlisted |
| `freight:clear` | `systems/freightLane.js` ×2 | `render/vfx.js`, `systems/swarmCourseTwists.js` | unlisted |
| `freight:contact` | `systems/freightLane.js` | `systems/swarmCourseTwists.js` | unlisted |
| `freight:custodyChanged` | `systems/cargoCustody.js` | `render/authoredMotion.js`, `systems/aftermathWrecks.js` | unlisted |
| `freight:custodyRebound` | `systems/encounterDirector.js` | — | unlisted |
| `freight:custodyReceipt` | — | `systems/stationContacts.js` | unlisted |
| `freight:departed` | `systems/freightLane.js` | `systems/survivalWave.js`, `systems/swarmCourseTwists.js` | unlisted |
| `freight:gratitudeGift` | `systems/missions.js` | — | unlisted |
| `freight:loss` | `systems/encounterDirector.js`, `systems/trafficCausalChainOps.js`, `systems/trafficRecoveryOps.js` | `systems/bandRadio.js`, `systems/claims.js`, `systems/economy.js`, `systems/encounterDirector.js`, `systems/sectorSim.js`, `systems/stationContacts.js`, `ui/marketNews.js` | unlisted |
| `freight:manifestRemaining` | — | `systems/surrenderRecovery.js` | unlisted |
| `freight:raiderEscaped` | — | `systems/barkDirector.js` | unlisted |
| `freight:recovery` | `systems/surrenderRecovery.js` | `systems/captainMemory.js`, `systems/encounterDirector.js`, `systems/provenanceLedger.js`, `systems/traffic.js` | unlisted |
| `freight:recoveryAbandoned` | `systems/surrenderRecovery.js` | `systems/encounterDirector.js`, `systems/provenanceLedger.js`, `systems/traffic.js` | unlisted |
| `freight:released` | `systems/freightLane.js` | `systems/swarmCourseTwists.js` | unlisted |
| `freight:reverseRequested` | `systems/swarmCourseTwists.js` | `systems/freightLane.js`, `systems/swarmBossTricks.js` | unlisted |
| `freight:rushRequested` | `systems/swarmCourseTwists.js` | `systems/freightLane.js` | unlisted |
| `freight:train` | `systems/freightLane.js` | `render/renderer.js` | unlisted |
| `freight:trainSend` | `systems/foundryEndings.js` | `systems/freightLane.js` | unlisted |
| `freight:trainStand` | `systems/freightLane.js` | `systems/freightLane.js` | unlisted |
| `freight:warning` | `systems/freightLane.js` ×2 | `render/vfx.js`, `systems/swarmCourseTwists.js` | unlisted |
| `frontier:barnRetry` | `systems/faction_frontier.js` | `systems/missions.js` | unlisted |
| `frontier:debtLapsed` | `systems/faction_frontier.js` | — | unlisted |
| `frontier:debtPosted` | `systems/faction_frontier.js` | — | unlisted |
| `frontier:debtSettled` | `systems/faction_frontier.js` | — | unlisted |
| `frontier:deed` | `systems/faction_frontier.js` | — | unlisted |
| `frontier:defenseCalled` | `systems/faction_frontier.js` | — | unlisted |
| `frontier:defenseCleared` | `systems/faction_frontier.js` | — | unlisted |
| `frontier:defenseFailed` | `systems/faction_frontier.js` | — | unlisted |
| `frontier:disputeJumped` | `systems/faction_frontier.js` | — | unlisted |
| `frontier:disputeLapsed` | `systems/faction_frontier.js` | — | unlisted |
| `frontier:disputePosted` | `systems/faction_frontier.js` | — | unlisted |
| `frontier:disputeSettled` | `systems/faction_frontier.js` | — | unlisted |
| `frontier:homesteadLost` | `systems/faction_frontier.js` | — | unlisted |
| `frontier:homesteadRaised` | — | `systems/missions.js` | unlisted |
| `frontier:jobTier` | `systems/faction_frontier.js` | — | unlisted |
| `frontier:justiceFiled` | `systems/faction_frontier.js` | — | unlisted |
| `frontier:leadPosted` | `systems/faction_frontier.js` | — | unlisted |
| `frontier:leadSoured` | `systems/faction_frontier.js` | — | unlisted |
| `frontier:leadVerified` | `systems/faction_frontier.js` | — | unlisted |
| `frontier:missionAttemptLost` | `systems/faction_frontier.js` ×2 | `systems/missions.js` | unlisted |
| `frontier:missionAttemptStarted` | `systems/faction_frontier.js` | — | unlisted |
| `frontier:missionAttemptUnavailable` | `systems/faction_frontier.js` | `systems/missions.js` | unlisted |
| `frontier:moduleRestocked` | `systems/faction_frontier.js` | — | unlisted |
| `frontier:moduleSnapped` | `systems/faction_frontier.js` | `systems/missions.js` | unlisted |
| `frontier:raidSpawned` | `systems/faction_frontier.js` | — | unlisted |
| `frontier:raiderRepelled` | `systems/faction_frontier.js` ×2 | — | unlisted |
| `frontier:sitePlanted` | `systems/faction_frontier.js` ×2 | `systems/missions.js` | unlisted |
| `frontier:steadStruck` | `systems/faction_frontier.js` | — | unlisted |
| `frontier:supplyDelivered` | `systems/faction_frontier.js` ×2 | — | unlisted |
| `frontier:supplyRunAsked` | `systems/faction_frontier.js` ×2 | — | unlisted |
| `frontier:trafficTick` | `systems/faction_frontier.js` | — | unlisted |
| `frontier:vendettaLapsed` | `systems/faction_frontier.js` | — | unlisted |
| `frontier:vendettaPaid` | `systems/faction_frontier.js` | — | unlisted |
| `frontier:vendettaPosted` | `systems/faction_frontier.js` | — | unlisted |
| `frontier:welded` | `systems/faction_frontier.js` | — | unlisted |
| `frontierRumor:acquired` | `systems/world.js` | — | unlisted |
| `frontierRumor:blackMarketAccess` | `systems/world.js` | — | unlisted |
| `frontierRumor:contacted` | `systems/world.js` | — | unlisted |
| `frontierRumor:resolved` | `systems/world.js` | `ui/marketNews.js` | unlisted |
| `fuel:changed` | `features/salvageTender/services.js`, `systems/economy.js` ×3, `systems/stationServices.js` ×3, `systems/world.js` ×2 | — | unlisted |
| `fuel:crackCell` | `ui/cargoBag.js` | `systems/world.js` | forwarded |
| `fuel:empty` | `systems/world.js` | `audio/audioSystem.js`, `systems/economy.js`, `ui/alerts.js` | unlisted |
| `fulfillment:boardingDocked` | `systems/faction_fulfillment.js` | — | unlisted |
| `fulfillment:boardingFlung` | `systems/faction_fulfillment.js` | — | unlisted |
| `fulfillment:cargoFiled` | `systems/faction_fulfillment.js` | — | unlisted |
| `fulfillment:derailed` | `systems/faction_fulfillment.js` | — | unlisted |
| `fulfillment:hitchhike` | `systems/faction_fulfillment.js` | — | unlisted |
| `fulfillment:orderOneClosed` | `systems/faction_fulfillment.js` | — | unlisted |
| `fulfillment:rerailed` | `systems/faction_fulfillment.js` | — | unlisted |
| `fulfillment:trainSpawned` | `systems/faction_fulfillment.js` | — | unlisted |
| `furnace:fed` | `systems/furnaceIntake.js` | `systems/missions.js` | unlisted |
| `game:embarkSpeculation` | `ui/sandbox/sandboxSetup.js`, `ui/screens/gameOver.js`, `ui/screens/newGame.js` | `render/renderer.js` | known-unforwarded |
| `game:exitToMenu` | `ui/loadingPresenter.js`, `ui/racingLaunch.js`, `ui/screens/crucible.js`, `ui/screens/gameOver.js`, `ui/screens/pause.js` | `audio/commissionCues.js`, `audio/ironKrakenAudio.js`, `audio/replayAudioTape.js`, `core/coreSystem.js`, `core/gameStartRecovery.js` ×2, `core/hitchRecorder.js`, `core/startupJournal.js`, `data/encounters/362-the-salvage-watch.js` ×2, `data/encounters/367-the-salvage-tail.js`, `main.js` ×2, `render/renderer.js`, `render/vfx.js` ×8, `runtime/workerContinueTransition.js`, `save/saveSystem.js`, `systems/achievements.js`, `systems/asteroidSites.js`, `systems/ceresAnchorWinching.js`, `systems/missions.js`, `systems/runSession.js`, `systems/swarmFortify.js`, `systems/telekinesis.js`, `systems/telemetry.js`, `ui/alerts.js`, `ui/blackFlag.js`, `ui/confirm.js`, `ui/hud.js` ×3, `ui/input.js`, `ui/loadingPresenter.js`, `ui/logbookRecap.js`, `ui/masslineHud.js`, `ui/physicalJobsPrompt.js`, `ui/promptDeck.js`, `ui/racingHud.js`, `ui/sandbox/sandboxSetup.js`, `ui/screens/crucibleLabControls.js` ×2, `ui/screens/flightFootageCapture.js`, `ui/survivalHud.js`, `ui/swarmJuiceHud.js`, `ui/swarmTeaching.js`, `ui/uiDoors.js`, `ui/uiRoot.js` ×3 | forwarded |
| `game:load` | `main.js`, `ui/input.js` ×2, `ui/screens/mainMenu.js`, `ui/screens/saveLoad.js` ×2 | `core/gameStartRecovery.js` ×2, `core/hitchRecorder.js`, `core/startupJournal.js`, `features/industrialDisasters/presentation.js`, `features/rigWorkshop/presentation.js`, `features/rigWorkshop/view.js`, `main.js`, `save/saveSystem.js`, `systems/asteroidSites.js`, `systems/scanner.js`, `ui/blackFlag.js`, `ui/commsRadial.js`, `ui/hud.js`, `ui/ilexArkPrompt.js`, `ui/input.js`, `ui/lastShiftPrompt.js`, `ui/loadingPresenter.js` ×2, `ui/logbookRecap.js`, `ui/physicalJobsPrompt.js`, `ui/promptDeck.js`, `ui/racingHud.js`, `ui/screens/flightFootageCapture.js`, `ui/screens/mainMenu.js`, `ui/sectorLawPresenter.js`, `ui/special500ConfessionalPrompt.js`, `ui/towlineTablePrompt.js`, `ui/uiDoors.js`, `ui/uiRoot.js` ×2 | forwarded (bespoke) |
| `game:loaded` | — | `ui/screens/flightFootageCapture.js` | unlisted |
| `game:loadingProgress` | `main.js` ×11, `runtime/laneSimulationService.js`, `save/saveSystem.js`, `ui/screens/mainMenu.js` | `core/startupJournal.js`, `ui/gameGraphWaves.js`, `ui/loadingPresenter.js`, `ui/screens/newGame.js`, `ui/screens/saveLoad.js` | known-unforwarded |
| `game:new` | `main.js` ×2, `systems/devSectorJump.js`, `ui/sandbox/sandboxSetup.js`, `ui/screens/gameOver.js`, `ui/screens/newGame.js`, `ui/screens/raceBoard.js` | `audio/bombAudio.js`, `audio/commissionCues.js`, `audio/fieldAudio.js`, `audio/ironKrakenAudio.js`, `audio/replayAudioTape.js`, `audio/trailerScore.js`, `careers/ladders/haulerLadderFsm.js`, `combat/chainKills.js`, `combat/tetherWebs.js`, `core/catchupPolicy.js`, `core/coreSystem.js`, `core/gameStartRecovery.js` ×2, `core/hitchRecorder.js`, `core/startupJournal.js`, `data/encounters/362-the-salvage-watch.js` ×2, `data/encounters/367-the-salvage-tail.js`, `features/breakwaterSpur/presentation.js`, `features/cinderglassJob/presentation.js` ×2, `features/convoyRaid/runtime.js`, `features/industrialDisasters/presentation.js`, `features/industrialDisasters/render.js`, `features/industrialDisasters/runtime.js`, `features/industrialDisasters/workerAdapter.js`, `features/kineticCatalysts/runtime.js`, `features/proExperiencesBrowser.js`, `features/rigWorkshop/presentation.js`, `features/rigWorkshop/view.js`, `features/salvageOutfits/presentation.js`, `features/shipbreakingYard/browser.js`, `features/shipbreakingYard/runtime.js`, `features/stormChase/runtime.js`, `features/towjaw/presentation.js`, `features/towjaw/runtime.js`, `main.js`, `missions/adventureSpeedSetPieces.js`, `render/feel.js`, `render/floorMarks.js`, `render/phaseBlinkPresentation.js`, `render/renderer.js` ×2, `render/trailerStaging.js`, `render/vfx.js` ×11, `save/saveSystem.js`, `sim/killcamTape.js`, `systems/aftermathWrecks.js`, `systems/aiEncounter.js`, `systems/asteroidSites.js`, `systems/bombs.js`, `systems/cargo.js`, `systems/ceresNinthMouth.js`, `systems/chronicler.js`, `systems/cloak.js`, `systems/combat.js`, `systems/combatOutcome.js`, `systems/countermeasures.js`, `systems/difficultyDirector.js`, `systems/dockingCorridor.js`, `systems/dyingHull.js`, `systems/encounterDirector.js`, `systems/environmentalMachinery.js`, `systems/faction_frontier.js`, `systems/faction_helix.js`, `systems/fields.js`, `systems/haul.js`, `systems/heldShield.js`, `systems/heroManeuvers.js`, `systems/hullBurst.js`, `systems/impulseCharges.js`, `systems/killReplay.js`, `systems/lastArgument.js`, `systems/lootShards.js`, `systems/manifestGame.js`, `systems/massSeed.js` ×2, `systems/massSignature.js`, `systems/masslineImpacts.js`, `systems/masslineSnares.js`, `systems/masslineTelemetry.js`, `systems/masslineThrow.js`, `systems/mines.js`, `systems/mining.js` ×2, `systems/planetRuntime.js`, `systems/pointerBond.js`, `systems/practiceYard.js`, `systems/presentationOrchestrator.js`, `systems/provenanceLedger.js`, `systems/reactiveMatter.js`, `systems/rockCore.js`, `systems/salvageActions.js`, `systems/scanner.js`, `systems/scissorwake.js`, `systems/shieldPylons.js`, `systems/shipjack.js`, `systems/ships.js`, `systems/special500Spectacle.js`, `systems/strangeCargo.js`, `systems/struckBellRuntime.js`, `systems/surrenderRecovery.js`, `systems/survivorPod.js`, `systems/swarmFortify.js`, `systems/swarmLegendaries.js`, `systems/tacticalAI.js`, `systems/tallyThree.js`, `systems/telemetry.js`, `systems/tensionDirector.js`, `systems/tetherGameplay.js`, `systems/titles.js`, `systems/tumbleStates.js`, `systems/weapons.js`, `ui/aftermathChoicePrompt.js`, `ui/alerts.js`, `ui/blackFlag.js`, `ui/capitalBossOverlayMount.js`, `ui/commsRadial.js`, `ui/crewPrompt.js` ×2, `ui/floatingText.js`, `ui/hud.js` ×3, `ui/hudLayout.js`, `ui/ilexArkPrompt.js`, `ui/input.js`, `ui/lastShiftPrompt.js`, `ui/loadingPresenter.js` ×2, `ui/logbookRecap.js`, `ui/longBerthPrompt.js`, `ui/masslineHud.js`, `ui/moralTrapPrompt.js`, `ui/physicalJobsPrompt.js`, `ui/promptDeck.js`, `ui/racingHud.js`, `ui/screens/crucibleLabControls.js`, `ui/screens/flightFootageCapture.js`, `ui/sectorLawPresenter.js`, `ui/station/stationApp.js` ×2, `ui/station/stationArrival.js`, `ui/station/stationLife.js`, `ui/stuckTowPrompt.js`, `ui/swarmTeaching.js`, `ui/toasts.js`, `ui/towlineTablePrompt.js`, `ui/uiDoors.js`, `ui/uiRoot.js` ×5, `ui/voiceArbiter.js`, `ui/worldObjectInteraction.js`, `ui/wreckChoicePrompt.js` | forwarded |
| `game:newGame` | `core/newGameBoot.js` | `audio/bombAudio.js`, `audio/commissionCues.js`, `audio/fieldAudio.js`, `audio/ironKrakenAudio.js`, `audio/trailerScore.js`, `combat/chainKills.js`, `core/coreSystem.js`, `core/physics.js`, `features/cinderglassJob/presentation.js` ×2, `features/derelictExpedition/runtime.js`, `features/industrialDisasters/presentation.js`, `features/industrialDisasters/render.js`, `features/industrialDisasters/runtime.js`, `features/industrialDisasters/workerAdapter.js`, `features/kineticCatalysts/runtime.js`, `features/proExperiencesBrowser.js`, `features/rigWorkshop/presentation.js`, `features/rigWorkshop/runtime.js`, `features/rigWorkshop/view.js`, `features/towjaw/presentation.js`, `nemesis/encounterHost.js`, `presentation/worldFeel.js`, `render/floorMarks.js`, `render/npcJobSignatureVfx.js`, `render/phaseBlinkPresentation.js`, `render/shipMicroMotion.js`, `render/vfx.js` ×13, `response/mercyService/live.js`, `runtime/entityVitals.js`, `save/saveSystem.js`, `systems/aftermathWrecks.js`, `systems/bellhop.js`, `systems/bombs.js`, `systems/bouncer.js`, `systems/bracket.js`, `systems/capitalBossEncounters.js`, `systems/careerContracts.js`, `systems/cargo.js`, `systems/castNotices.js`, `systems/ceresNinthMouth.js`, `systems/chronicler.js`, `systems/cloak.js`, `systems/collisionConsequences.js`, `systems/combat.js`, `systems/combatOutcome.js`, `systems/countermeasures.js`, `systems/difficultyDirector.js`, `systems/dyingHull.js`, `systems/faction_frontier.js`, `systems/faction_helix.js`, `systems/fieldDepletion.js`, `systems/fields.js`, `systems/fragileCargo.js`, `systems/furnaceIntake.js`, `systems/gamepad.js`, `systems/gateThreeWeir.js`, `systems/gravedigger.js`, `systems/gyreSnare.js`, `systems/heroManeuvers.js`, `systems/holdfast.js`, `systems/kesslerScale.js`, `systems/lamplighter.js`, `systems/lootShards.js`, `systems/lossInvestigation.js`, `systems/lossLedger.js`, `systems/massSignature.js`, `systems/masslineTelemetry.js`, `systems/mining.js`, `systems/moistureLoss.js`, `systems/momentDetector.js`, `systems/mop.js`, `systems/nemesis.js`, `systems/onboarding.js`, `systems/plants/radioObserverMercy.js`, `systems/pointerBond.js`, `systems/practiceYard.js`, `systems/quill.js`, `systems/receipt.js`, `systems/rookBooth.js`, `systems/ruckus.js`, `systems/sableVenn.js`, `systems/salvageActions.js`, `systems/scanReveal.js`, `systems/secondRinse.js`, `systems/sectorCast.js` ×2, `systems/shepherd12.js`, `systems/slateColumn.js`, `systems/stationBroadcast.js` ×2, `systems/stationParts.js`, `systems/strangeCargo.js`, `systems/struckBellRuntime.js`, `systems/stuntGrammar.js`, `systems/survivorPod.js`, `systems/tallyThree.js`, `systems/tallyho.js`, `systems/tare.js`, `systems/telekinesis.js`, `systems/theBolus.js` ×2, `systems/tumbleStates.js`, `systems/uniqueWrecks.js`, `systems/varianceAdjustmentBerth.js`, `systems/weapons.js`, `systems/wexTicket.js`, `systems/wingMorale.js`, `systems/wreckCourt.js`, `ui/alerts.js`, `ui/capitalBossOverlayMount.js`, `ui/cargoConscience.js`, `ui/discoveryPlate.js`, `ui/firstHourFelt.js`, `ui/floatingText.js`, `ui/hud.js` ×2, `ui/ilexArkPrompt.js`, `ui/lastShiftPrompt.js`, `ui/marketNews.js`, `ui/nemesisComms.js`, `ui/promptDeck.js`, `ui/station/stationApp.js` ×2, `ui/station/stationArrival.js`, `ui/station/stationLife.js`, `ui/stuntCallout.js` ×2, `ui/toasts.js`, `ui/towlineTablePrompt.js`, `world/adventureXp.js` | unlisted |
| `game:over` | `systems/combat.js` ×2 | `ui/confirm.js`, `ui/input.js`, `ui/uiRoot.js` ×2 | unlisted |
| `game:over:dismissed` | `ui/screens/crucible.js`, `ui/screens/gameOver.js` ×3 | `render/feel.js`, `ui/uiRoot.js` | known-unforwarded |
| `game:retryStart` | `main.js`, `ui/loadingPresenter.js` | `core/gameStartRecovery.js`, `core/hitchRecorder.js`, `core/startupJournal.js`, `ui/uiDoors.js` | known-unforwarded |
| `game:save` | `ui/input.js` ×2, `ui/saveFeedback.js`, `ui/screens/saveLoad.js` | `save/saveSystem.js` | forwarded (bespoke) |
| `game:scenePrepared` | `core/newGameBoot.js` | `render/renderer.js`, `systems/missions.js`, `systems/onboarding.js`, `ui/loadingPresenter.js`, `ui/sandbox/sandboxSetup.js` | unlisted |
| `game:sessionNoteSaved` | `ui/screens/pause.js` | `systems/telemetry.js` | known-unforwarded |
| `game:startFailed` | `core/gameStartRecovery.js` ×2, `main.js`, `ui/loadingPresenter.js` ×2 | `core/coreSystem.js`, `core/gameStartRecovery.js`, `core/hitchRecorder.js`, `core/startupJournal.js`, `main.js` ×3, `render/renderer.js`, `systems/telemetry.js`, `ui/loadingPresenter.js`, `ui/sandbox/sandboxSetup.js` ×2, `ui/screens/crucibleLabControls.js`, `ui/screens/newGame.js`, `ui/screens/saveLoad.js`, `ui/swarmTeaching.js`, `ui/uiDoors.js`, `ui/uiRoot.js` | forwarded |
| `game:started` | `main.js`, `runtime/laneSimulationService.js` | `audio/audioSystem.js`, `audio/commissionCues.js`, `careers/ladders/haulerLadderFsm.js`, `careers/origins/careerOrigins.js`, `core/coreSystem.js`, `features/towjaw/runtime.js`, `main.js`, `render/camera.js`, `render/renderer.js`, `render/vfx/hazardArcVfx.js`, `render/vfx/hazardFireVfx.js`, `render/vfx/hazardRadiationVfx.js`, `render/vfx/hazardShieldBellVfx.js`, `render/vfx/launchTotemVfx.js`, `save/saveSystem.js` ×2, `sim/killcamTape.js`, `systems/achievements.js`, `systems/automation.js`, `systems/chronicler.js`, `systems/cloak.js`, `systems/collisionConsequences.js`, `systems/combat.js` ×2, `systems/dyingHull.js`, `systems/economyContracts.js`, `systems/factionPresence.js`, `systems/faction_helix.js`, `systems/factions.js`, `systems/flightV3.js`, `systems/flybyFocus.js`, `systems/heat.js`, `systems/lootShards.js`, `systems/masslineImpacts.js`, `systems/masslineSnares.js`, `systems/masslineThrow.js`, `systems/missions.js`, `systems/momentDetector.js`, `systems/onboarding.js`, `systems/presentationAdapters.js`, `systems/presentationOrchestrator.js`, `systems/sectorSim.js`, `systems/shipjack.js`, `systems/ships.js`, `systems/story.js`, `systems/struckBellRuntime.js`, `systems/stuntGrammar.js`, `systems/surrenderRecovery.js`, `systems/survivalRecords.js`, `systems/tacticalAI.js`, `systems/telekinesis.js`, `systems/telemetry.js`, `systems/tetherGameplay.js`, `systems/uniqueWrecks.js`, `systems/weapons.js`, `systems/wingmen.js`, `ui/alerts.js`, `ui/comms.js`, `ui/masslineHud.js`, `ui/miningHud.js`, `ui/sandbox/sandboxSetup.js` ×2, `ui/screens/crucibleLabControls.js` ×2, `ui/sectorLawPresenter.js`, `ui/special500ConfessionalPrompt.js`, `ui/uiDoors.js`, `ui/uiRoot.js` ×4, `ui/worldObjectInteraction.js`, `world/passageActivity.js` | unlisted |
| `gamepad:connected` | `systems/gamepad.js` | — | unlisted |
| `gamepad:disconnected` | `systems/gamepad.js` | `ui/input.js` | unlisted |
| `gate:range` | `core/physics.js` ×2 | `render/authoredMotion.js`, `render/vfx.js`, `systems/onboarding.js`, `systems/presentationOrchestrator.js`, `ui/alerts.js` | unlisted |
| `gate:verdict` | `systems/gateControlDirector.js` | `render/infrastructureMotion.js` | unlisted |
| `gateThree:bondLapsed` | `systems/gateThreeWeir.js` | — | unlisted |
| `gateThree:bonded` | `systems/gateThreeWeir.js` | — | unlisted |
| `gateThree:contested` | `systems/gateThreeWeir.js` ×2 | — | unlisted |
| `gateThree:evaded` | `systems/gateThreeWeir.js` | — | unlisted |
| `gateThree:inspection` | `systems/gateThreeWeir.js` | — | unlisted |
| `gateThree:laneWeighed` | `systems/gateThreeWeir.js` | — | unlisted |
| `gateThree:logged` | `systems/gateThreeWeir.js` ×3 | `systems/castNotices.js` | unlisted |
| `gateThree:maintenance` | `systems/gateThreeWeir.js` | — | unlisted |
| `gateThree:weighed` | `systems/gateThreeWeir.js` ×2 | — | unlisted |
| `graffiti:show` | `systems/historyWear.js`, `systems/missionStoryOps.js`, `systems/special500DockLedger.js`, `systems/story.js` ×8, `systems/uniqueWrecks.js` | `systems/ships.js`, `ui/comms.js`, `ui/screens/codex.js` | unlisted |
| `gratitude:parcel` | `world/gratitudeParcel.js` | `systems/barkDirector.js` | unlisted |
| `gravedigger:claimClosed` | `systems/gravedigger.js` ×4 | — | unlisted |
| `gravedigger:claimLapsed` | `systems/gravedigger.js` | — | unlisted |
| `gravedigger:claimPosted` | `systems/gravedigger.js` | — | unlisted |
| `gravedigger:claimRobbed` | `systems/gravedigger.js` | — | unlisted |
| `gravedigger:claimYielded` | `systems/gravedigger.js` | — | unlisted |
| `gravedigger:forgiven` | `systems/gravedigger.js` | — | unlisted |
| `gravedigger:graveDesecrated` | `systems/gravedigger.js` | — | unlisted |
| `gravedigger:graveNamed` | `systems/gravedigger.js` | — | unlisted |
| `gravedigger:grudged` | `systems/gravedigger.js` | — | unlisted |
| `gravedigger:kinSlain` | `systems/gravedigger.js` | — | unlisted |
| `gravedigger:offering` | `systems/gravedigger.js` | — | unlisted |
| `gravedigger:pitRefused` | `systems/gravedigger.js` | — | unlisted |
| `gravedigger:portionPaid` | `systems/gravedigger.js` | — | unlisted |
| `gravedigger:standing` | `systems/gravedigger.js` | — | unlisted |
| `gravedigger:verdictFiled` | `systems/gravedigger.js` | — | unlisted |
| `gravedigger:vigilBegun` | `systems/gravedigger.js` | — | unlisted |
| `gravedigger:vigilDeparting` | `systems/gravedigger.js` | — | unlisted |
| `gravedigger:vigilInbound` | `systems/gravedigger.js` | — | unlisted |
| `gravedigger:vigilPosted` | `systems/gravedigger.js` | — | unlisted |
| `gyre:absorbTick` | — | `systems/gamepad.js` | unlisted |
| `gyre:ballGrave` | — | `systems/gamepad.js` | unlisted |
| `gyre:beamOn` | — | `systems/gamepad.js` | unlisted |
| `gyre:caught` | — | `systems/gamepad.js` | unlisted |
| `gyre:dropped` | — | `systems/gamepad.js` | unlisted |
| `gyre:full` | — | `systems/gamepad.js` | unlisted |
| `gyre:fuseLow` | — | `systems/gamepad.js` | unlisted |
| `gyre:snagged` | — | `systems/gamepad.js` | unlisted |
| `gyre:strained` | — | `systems/gamepad.js` | unlisted |
| `gyre:thrown` | — | `systems/gamepad.js` | unlisted |
| `gyre:windup` | — | `systems/gamepad.js` | unlisted |
| `harasser:disengaged` | `systems/encounterDirector.js` | `systems/barkDirector.js` ×2 | unlisted |
| `haul:burst` | `systems/haul.js` | `audio/bandScore.js`, `render/camera.js`, `render/floorMarks.js`, `render/vfx.js` ×2, `systems/gamepad.js`, `systems/heroBeat.js`, `systems/impulseCharges.js`, `systems/survivalAnnounce.js`, `systems/swarmJuice.js`, `ui/freightTalk.js`, `ui/swarmJuiceHud.js`, `ui/swarmTeaching.js` | unlisted |
| `haul:caught` | `systems/haul.js` | `render/camera.js`, `render/vfx.js`, `ui/freightTalk.js`, `ui/swarmTeaching.js` | unlisted |
| `haul:dropped` | `systems/haul.js` | `render/camera.js`, `render/vfx.js`, `systems/aftermathWrecks.js`, `ui/freightTalk.js`, `ui/swarmJuiceHud.js` ×2, `ui/swarmTeaching.js` | unlisted |
| `haul:grew` | `systems/haul.js` | `render/camera.js`, `render/floorMarks.js`, `render/vfx.js`, `systems/gamepad.js`, `systems/survivalRecords.js`, `systems/survivalResults.js`, `systems/telemetry.js`, `ui/freightTalk.js`, `ui/swarmJuiceHud.js` ×2, `ui/swarmTeaching.js` | unlisted |
| `haul:landed` | `systems/haul.js` | `audio/bandScore.js`, `systems/gamepad.js`, `systems/heroBeat.js`, `ui/swarmJuiceHud.js` | unlisted |
| `haul:launched` | `systems/haul.js` | `render/camera.js`, `render/vfx.js`, `systems/survivalRecords.js`, `ui/freightTalk.js`, `ui/swarmJuiceHud.js`, `ui/swarmTeaching.js` | unlisted |
| `haul:lost` | `systems/haul.js` | — | unlisted |
| `haul:machine` | `systems/survivalArena.js` | `systems/haul.js` | unlisted |
| `haul:shed` | `systems/haul.js` | `render/camera.js`, `systems/aftermathWrecks.js`, `systems/gamepad.js`, `systems/survivalRecords.js`, `ui/freightTalk.js`, `ui/swarmJuiceHud.js`, `ui/swarmTeaching.js` | unlisted |
| `haul:sold` | `systems/haul.js` | `systems/missions.js`, `systems/onboarding.js`, `ui/station/stationApp.js` | unlisted |
| `haul:swallowed` | — | `systems/haul.js` | unlisted |
| `hazard:arcDischarge` | — | `audio/audioSystem.js`, `render/vfx/hazardArcVfx.js` | unlisted |
| `hazard:changed` | `systems/world.js` ×2 | — | unlisted |
| `hazard:doseTick` | — | `render/vfx/hazardRadiationVfx.js`, `render/vfx/hazardShieldBellVfx.js` | unlisted |
| `hazard:enter` | `systems/environmentalMachinery.js`, `systems/world.js` | `data/hazardLanguage.js`, `render/shipMicroMotion.js`, `render/vfx.js`, `ui/alerts.js` | unlisted |
| `hazard:exit` | `systems/environmentalMachinery.js`, `systems/world.js` | `data/hazardLanguage.js`, `render/shipMicroMotion.js`, `render/vfx.js`, `ui/alerts.js` | unlisted |
| `hazard:fireWake` | `combat/statuses.js`, `systems/swarmCardTricks.js` ×2 | `render/vfx/hazardFireVfx.js` | unlisted |
| `hazard:totemHum` | — | `audio/audioSystem.js` | unlisted |
| `hazard:totemMode` | — | `render/vfx/hazardArcVfx.js`, `render/vfx/hazardFireVfx.js`, `render/vfx/hazardRadiationVfx.js`, `render/vfx/hazardShieldBellVfx.js` | unlisted |
| `heat:add` | `systems/plants/heistVanesOwnHull.js`, `systems/plants/heistWarshipPourPlate.js`, `systems/plants/heistWholeString.js`, `systems/plants/jobBorrowedAccordingToYou.js`, `systems/worldEvents/kit.js` | `systems/heat.js` | unlisted |
| `heat:changed` | `systems/heat.js` | `audio/audioSystem.js`, `careers/ladders/haulerLadderFsm.js`, `careers/origins/careerOrigins.js`, `careers/origins/hunterOrigin.js`, `render/vfx.js`, `systems/bandRadio.js`, `systems/barkDirector.js`, `systems/castNotices.js`, `systems/deedRecord.js`, `systems/lawSecurity.js`, `systems/onboarding.js`, `systems/plants/pl92Clean.js`, `systems/telemetry.js`, `systems/titles.js`, `ui/hud.js` | unlisted |
| `heat:clear` | `systems/lawSecurity.js` ×2 | `systems/heat.js` | unlisted |
| `heat:escaped` | `systems/heat.js` | — | unlisted |
| `heat:scrubRequested` | `systems/fenceDesk.js` | `systems/heat.js` | unlisted |
| `heat:searchLost` | `systems/plants/pl10Getaway.js` | — | unlisted |
| `heist:capsuleLaunched` | `systems/heistFacilities.js` | `systems/missions.js` | unlisted |
| `heist:capsuleResumed` | `systems/heistFacilities.js` | — | unlisted |
| `heist:captureFork` | `systems/heistFacilities.js` | `systems/missions.js` | unlisted |
| `heist:counterweight` | `systems/heistFacilities.js` | `systems/missions.js` | unlisted |
| `heist:counterweightSceneReceipt` | `systems/heistFacilities.js` ×4 | — | unlisted |
| `heist:facilityCandidate` | `systems/heistFacilities.js` | `systems/missions.js` | unlisted |
| `heist:launchCue` | `systems/heistFacilities.js` ×2 | — | unlisted |
| `heist:launchScheduleReceipt` | `systems/heistFacilities.js` ×4 | — | unlisted |
| `heist:launchScheduleReleased` | `systems/heistFacilities.js` | — | unlisted |
| `heist:missionCue` | `missions/heistMissionRuntime.js` ×2 | `render/renderer.js` | unlisted |
| `heist:monitorScan` | `systems/heistFacilities.js` | `systems/missions.js` | unlisted |
| `heist:observed` | `systems/heistFacilities.js` | — | unlisted |
| `heist:receiverAborted` | `systems/heistFacilities.js` | — | unlisted |
| `heist:receiverCommitted` | `systems/heistFacilities.js` | `systems/npcJobsRuntime.js` | unlisted |
| `heist:receiverPrepared` | `systems/heistFacilities.js` | — | unlisted |
| `heist:requestLaunchSchedule` | `missions/heistMissionRuntime.js` | `systems/heistFacilities.js` | unlisted |
| `heist:routineReceipt` | `systems/heistFacilities.js` | — | unlisted |
| `heist:shipmentUnit` | `systems/heistFacilities.js` | `systems/missions.js` | unlisted |
| `helix:docketChoice` | `ui/impoundPayPrompt.js` | `systems/faction_helix.js` | forwarded |
| `helix:finePaid` | `systems/faction_helix.js` | — | unlisted |
| `helix:lienFiled` | `systems/faction_helix.js` | — | unlisted |
| `helix:lienStuck` | `systems/faction_helix.js` | — | unlisted |
| `helix:manifestFiled` | `systems/faction_helix.js` | — | unlisted |
| `helix:serviceOffer` | `systems/faction_helix.js` | `ui/impoundPayPrompt.js` | unlisted |
| `hero:beat` | — | `audio/feelVerbCues.js`, `render/vfx.js`, `systems/gamepad.js` | unlisted |
| `history:deadNoted` | `systems/historyWear.js` | — | unlisted |
| `history:decal` | `systems/historyWear.js` | `systems/ships.js` | unlisted |
| `history:trinket` | `systems/historyWear.js`, `systems/worldEvents/kit.js` | `systems/ships.js` | unlisted |
| `hud:firstUse` | `onboarding/firstUse.js`, `systems/onboarding.js` ×2 | `ui/hud.js`, `ui/swarmTeaching.js` | unlisted |
| `hud:layoutChanged` | `ui/hudLayout.js` ×2, `ui/racingHud.js` | `save/saveSystem.js`, `ui/hud.js`, `ui/stuntCallout.js` | forwarded |
| `hud:phase` | `systems/story.js` ×4 | `ui/hud.js`, `ui/hudMeta.js` | unlisted |
| `hud:recallObjective` | `ui/input.js` | `ui/hud.js` | known-unforwarded |
| `hud:receiptGeometryChanged` | `ui/promptDeck.js` ×2, `ui/toasts.js` | `ui/hud.js` | known-unforwarded |
| `hud:tagFlicker` | `systems/story.js` | `ui/hudMeta.js` | unlisted |
| `hull:fractured` | `systems/hullFracture.js` | `audio/audioSystem.js`, `render/authoredMotion.js` | unlisted |
| `hull:plateDropped` | `systems/hullFracture.js` | — | unlisted |
| `hull:trick` | `systems/collisionConsequences.js` | `audio/feelVerbCues.js`, `render/vfx.js`, `systems/gamepad.js`, `systems/mobile/bridge.js` | unlisted |
| `hullBurst:activated` | `systems/hullBurst.js` | — | unlisted |
| `hullBurst:ended` | `systems/hullBurst.js` | — | unlisted |
| `hullBurst:hit` | `systems/hullBurst.js` ×3 | `render/authoredMotion.js` | unlisted |
| `hullBurst:released` | `systems/hullBurst.js` | — | unlisted |
| `ilexArk:accept` | — | `systems/ilexArk.js` | forwarded |
| `ilexArk:accepted` | `systems/ilexArk.js` | — | unlisted |
| `ilexArk:course` | — | `systems/ilexArk.js` | forwarded |
| `ilexArk:deliver` | — | `systems/ilexArk.js` | forwarded |
| `ilexArk:finish` | — | `systems/ilexArk.js` | forwarded |
| `ilexArk:finished` | `systems/ilexArk.js` | — | unlisted |
| `ilexArk:harvested` | `systems/economy.js` | — | unlisted |
| `ilexArk:offer` | `systems/ilexArk.js` | `ui/ilexArkPrompt.js` | unlisted |
| `ilexArk:vaultDelivered` | `systems/ilexArk.js` | — | unlisted |
| `ilexArk:vaultReleased` | `systems/ilexArk.js` | — | unlisted |
| `impoundLot:auctionOpened` | `systems/impoundLot.js` | — | unlisted |
| `impoundLot:auctionWon` | `systems/impoundLot.js` ×2 | — | unlisted |
| `impoundLot:bidLost` | `systems/impoundLot.js` | — | unlisted |
| `impoundLot:closed` | `systems/impoundLot.js` | — | unlisted |
| `impoundLot:deskAnswered` | `systems/impoundLot.js` | `runtime/laneSimulationService.js`, `ui/station/screens/shipworks.js` | unlisted |
| `impoundLot:deskIntent` | `ui/station/screens/shipworks.js` | `systems/impoundLot.js` | forwarded |
| `impoundLot:disputeQuieted` | `systems/impoundLot.js` | — | unlisted |
| `impoundLot:disputeResolved` | `systems/impoundLot.js` ×2 | — | unlisted |
| `impoundLot:feesAccrued` | `systems/impoundLot.js` | — | unlisted |
| `impoundLot:greeted` | `systems/impoundLot.js` | — | unlisted |
| `impoundLot:haggleRefused` | `systems/impoundLot.js` | — | unlisted |
| `impoundLot:haggled` | `systems/impoundLot.js` | — | unlisted |
| `impoundLot:held` | `systems/impoundLot.js` | — | unlisted |
| `impoundLot:holdLapsed` | `systems/impoundLot.js` | — | unlisted |
| `impoundLot:markdown` | `systems/impoundLot.js` | — | unlisted |
| `impoundLot:raided` | `systems/impoundLot.js` | — | unlisted |
| `impoundLot:ransomDeclined` | `systems/impoundLot.js` | — | unlisted |
| `impoundLot:ransomLapsed` | `systems/impoundLot.js` ×3 | — | unlisted |
| `impoundLot:ransomOffer` | `systems/impoundLot.js` ×2 | — | unlisted |
| `impoundLot:ransomPaid` | `systems/impoundLot.js` | — | unlisted |
| `impoundLot:reclaimed` | `systems/impoundLot.js` | — | unlisted |
| `impoundLot:redeemed` | `systems/impoundLot.js` | — | unlisted |
| `impoundLot:sold` | `systems/impoundLot.js` | — | unlisted |
| `impoundLot:tip` | `systems/impoundLot.js` | — | unlisted |
| `impoundLot:watched` | `systems/impoundLot.js` | — | unlisted |
| `impoundLot:writtenOff` | `systems/impoundLot.js` | — | unlisted |
| `industrialDisasters:command` | — | `features/industrialDisasters/runtime.js` | forwarded |
| `industrialDisasters:commandRejected` | `features/industrialDisasters/runtime.js` | `features/industrialDisasters/presentation.js` | unlisted |
| `industrialDisasters:consequence` | `features/industrialDisasters/runtime.js` | `features/industrialDisasters/presentation.js` | unlisted |
| `industrialDisasters:discover` | — | `features/industrialDisasters/runtime.js` | unlisted |
| `industrialDisasters:event` | `features/industrialDisasters/runtime.js` | `features/industrialDisasters/presentation.js` | unlisted |
| `industrialDisasters:inspect` | `features/industrialDisasters/runtime.js` ×2 | `features/industrialDisasters/presentation.js` | unlisted |
| `industrialDisasters:poses` | `features/industrialDisasters/workerAdapter.js` | `features/industrialDisasters/workerAdapter.js` | unlisted |
| `industrialDisasters:presentationReady` | — | `features/industrialDisasters/runtime.js` | forwarded |
| `industrialDisasters:requirePresentation` | `features/industrialDisasters/workerAdapter.js` | `features/industrialDisasters/runtime.js` | forwarded |
| `industrialDisasters:signal` | `features/industrialDisasters/runtime.js` | `features/industrialDisasters/presentation.js` | unlisted |
| `industrialDisasters:status` | `features/industrialDisasters/runtime.js` | `features/industrialDisasters/presentation.js`, `features/industrialDisasters/render.js`, `features/industrialDisasters/workerAdapter.js` | unlisted |
| `industry:haulRequested` | `systems/environmentalMachinery.js` | `systems/traffic.js` | unlisted |
| `interdiction:triggered` | `systems/world.js` | `render/authoredMotion.js`, `systems/presentationOrchestrator.js`, `systems/sectorSim.js` | unlisted |
| `intervention:available` | `systems/intervention.js` | — | unlisted |
| `intervention:closed` | `systems/intervention.js` | — | unlisted |
| `intervention:jumperRipped` | `systems/intervention.js` | — | unlisted |
| `intervention:logged` | `systems/intervention.js` | — | unlisted |
| `jobs13:borrowed:hailed` | `systems/plants/jobBorrowedAccordingToYou.js` | — | unlisted |
| `jobs13:borrowed:lineCut` | `systems/plants/jobBorrowedAccordingToYou.js` | — | unlisted |
| `jobs13:borrowed:payDebt` | `ui/physicalJobsPrompt.js` | — | forwarded |
| `jobs13:coldSide:haulerWavedOff` | `systems/plants/jobColdSideFurnace.js` | — | unlisted |
| `jobs13:fiveMinutesLate:hireTug` | `ui/physicalJobsPrompt.js` | — | forwarded |
| `jobs13:fiveMinutesLate:shiftHorn` | `systems/plants/jobFiveMinutesLate.js` | — | unlisted |
| `jobs13:freeLunch:sidingThrown` | `systems/plants/jobFreeLunch.js` | — | unlisted |
| `jobs13:freeLunch:useSiding` | `ui/physicalJobsPrompt.js` | — | forwarded |
| `jobs13:ninthDoor:opened` | `systems/plants/heistNinthMouthDoor.js` | — | unlisted |
| `jobs13:offer` | `systems/plants/plantOffer.js` | `ui/physicalJobsPrompt.js` | unlisted |
| `jobs13:offerClosed` | `systems/plants/plantOffer.js` | `ui/physicalJobsPrompt.js` | unlisted |
| `jobs13:secondOwner:buyParts` | `ui/physicalJobsPrompt.js` | — | forwarded |
| `jobs13:secondOwner:vaneNoticed` | `systems/plants/jobSecondOwnerHull.js` | — | unlisted |
| `jobs13:vanesHull:claimSeat` | `ui/physicalJobsPrompt.js` | — | forwarded |
| `jobs13:vanesHull:lifted` | `systems/plants/heistVanesOwnHull.js` | — | unlisted |
| `jobs13:vestaPlate:cooled` | `systems/plants/jobPlateWithYourName.js` | — | unlisted |
| `jobs13:vestaPlate:hailed` | `systems/plants/jobPlateWithYourName.js` | — | unlisted |
| `jobs13:vestaPlate:quenched` | `systems/plants/jobPlateWithYourName.js` | — | unlisted |
| `jobs13:warshipPlate:yardAlarm` | `systems/plants/heistWarshipPourPlate.js` | — | unlisted |
| `jobs13:wholeString:pursuit` | `systems/plants/heistWholeString.js` | — | unlisted |
| `jobs13:wrongAddress:arrivedDamaged` | `systems/plants/jobWrongAddress.js` | — | unlisted |
| `jobs13:wrongAddress:damaged` | `systems/plants/jobWrongAddress.js` | — | unlisted |
| `jobs13:wrongAddress:hailed` | `systems/plants/jobWrongAddress.js` | — | unlisted |
| `jobs13:wrongAddress:switchThrown` | `systems/plants/jobWrongAddress.js` | — | unlisted |
| `jump:arrive` | `systems/world.js` | `render/authoredMotion.js`, `render/feel.js`, `render/infrastructureMotion.js`, `render/renderer.js`, `render/shipMicroMotion.js`, `render/vfx.js`, `save/saveSystem.js`, `systems/gateControlDirector.js`, `systems/onboarding.js`, `systems/presentationOrchestrator.js`, `systems/sectorSim.js`, `systems/telemetry.js`, `ui/marketNews.js` | unlisted |
| `jump:chargeAbort` | `systems/world.js` ×4 | `audio/audioSystem.js`, `render/authoredMotion.js`, `render/renderer.js`, `render/shipMicroMotion.js`, `systems/gateControlDirector.js`, `systems/presentationOrchestrator.js`, `systems/routeFollower.js`, `ui/alerts.js`, `ui/chart/chartScreen.js`, `ui/toasts.js` | unlisted |
| `jump:chargeStart` | `systems/world.js` ×2 | `audio/audioSystem.js`, `render/authoredMotion.js`, `render/feel.js`, `render/phaseBlinkPresentation.js`, `render/renderer.js`, `render/shipMicroMotion.js`, `systems/cloak.js`, `systems/cruise.js`, `systems/gateControlDirector.js`, `systems/missions.js`, `systems/presentationOrchestrator.js`, `systems/story.js`, `systems/telekinesis.js`, `ui/alerts.js`, `ui/chart/chartScreen.js` | unlisted |
| `jump:chargeTick` | `systems/world.js` | `render/authoredMotion.js`, `render/shipMicroMotion.js`, `systems/presentationOrchestrator.js` | unlisted |
| `jump:departurePreflight` | `systems/world.js` | `systems/story.js` | unlisted |
| `jump:interdictionWarning` | `systems/world.js` | — | unlisted |
| `jump:start` | `systems/world.js` | `audio/audioSystem.js`, `render/authoredMotion.js`, `render/feel.js`, `render/infrastructureMotion.js`, `render/shipMicroMotion.js`, `systems/economy.js`, `systems/faction_verge.js`, `systems/gateControlDirector.js`, `systems/hullBurst.js`, `systems/mining.js`, `systems/presentationOrchestrator.js`, `systems/sectorSim.js`, `ui/alerts.js` | unlisted |
| `jump:unfiledConfirmed` | `systems/world.js` | `systems/story.js` | unlisted |
| `kesslerPod:weighed` | `systems/kesslerScale.js` | `systems/missions.js` | unlisted |
| `kilnback:caskReleased` | `systems/kilnback.js` | — | unlisted |
| `kilnback:caskSalvaged` | `systems/kilnback.js` | — | unlisted |
| `kilnback:coolantReleased` | `systems/kilnback.js` | — | unlisted |
| `kilnback:phase` | `systems/kilnback.js` | — | unlisted |
| `lagrange:fed` | — | `systems/swarmJuice.js` | unlisted |
| `lagrange:ride` | `systems/swarmArena.js` | `render/renderer.js` | unlisted |
| `lagrange:slingshot` | `systems/swarmArena.js` | `render/renderer.js` | unlisted |
| `lagrange:starBurst` | — | `render/renderer.js` | unlisted |
| `lagrange:swallowed` | `systems/survivalArena.js` | `render/renderer.js`, `systems/swarmCourseTwists.js` | unlisted |
| `landmark:artifactRecovered` | `systems/missionObjectiveOps.js`, `systems/recoveryEncounter.js` | `systems/world.js` | unlisted |
| `lane:ambushArmed` | `systems/travelLanes.js` | — | unlisted |
| `lane:disrupted` | `systems/travelLanes.js` | `testing/bots/adventureRoute.js` | unlisted |
| `lane:facadeMiss` | `runtime/laneSystemFacades.js` | — | known-unforwarded |
| `lane:slingPass` | `systems/travelLanes.js` | — | unlisted |
| `lane:spineComplete` | `systems/travelLanes.js` | — | unlisted |
| `lanternWard:serviceCommitted` | `systems/lanternWardWork.js` | `systems/missions.js` | unlisted |
| `lastShift:archive` | `ui/lastShiftPrompt.js` ×2 | `systems/lastShift.js` | forwarded |
| `lastShift:archived` | `systems/lastShift.js` | `systems/stationContacts.js` | unlisted |
| `lastShift:cancelRecovery` | `ui/lastShiftPrompt.js` | `systems/lastShift.js` | forwarded |
| `lastShift:cue` | `systems/lastShift.js` | `ui/lastShiftPrompt.js` | unlisted |
| `lastShift:cueSurfaced` | `ui/lastShiftPrompt.js` | `systems/lastShift.js` | forwarded |
| `lastShift:offer` | `systems/lastShift.js` | `ui/lastShiftPrompt.js` | unlisted |
| `lastShift:readRecovery` | `ui/lastShiftPrompt.js` ×2 | `systems/lastShift.js` | forwarded |
| `lastShift:recorderReturned` | `systems/lastShift.js` | — | unlisted |
| `lastShift:recover` | `ui/lastShiftPrompt.js` | `systems/lastShift.js` | forwarded |
| `lastShift:returnRecorder` | `ui/lastShiftPrompt.js` | `systems/lastShift.js` | forwarded |
| `launchTotem:caught` | `systems/launchTotem.js` | — | unlisted |
| `launchTotem:dark` | `systems/launchTotem.js` | `render/vfx/launchTotemVfx.js` | unlisted |
| `launchTotem:fired` | `systems/launchTotem.js` | — | unlisted |
| `launchTotem:landed` | `systems/launchTotem.js` | — | unlisted |
| `launchTotem:spent` | `systems/launchTotem.js` | — | unlisted |
| `launchTotem:struck` | `systems/launchTotem.js` | — | unlisted |
| `launchTotem:swept` | `systems/launchTotem.js` | — | unlisted |
| `law:audit` | — | `systems/lawSecurity.js` | unlisted |
| `law:custodyAcknowledged` | `systems/custodyConsequences.js` | `systems/barkDirector.js` | unlisted |
| `law:custodyTransfer` | `systems/surrenderRecovery.js` | `systems/custodyConsequences.js`, `systems/lossLedger.js`, `systems/provenanceLedger.js` | unlisted |
| `law:dispatchStarted` | `systems/lawSecurity.js` | `systems/barkDirector.js`, `ui/sectorLawPresenter.js` | unlisted |
| `law:distressRaised` | `systems/lawSecurity.js` ×2 | `systems/barkDirector.js`, `ui/sectorLawPresenter.js` | unlisted |
| `law:fenceTip` | `systems/fenceDesk.js` | — | unlisted |
| `law:fineAssessed` | `systems/lawSecurity.js` ×8 | `systems/bandRadio.js`, `systems/barkDirector.js`, `systems/plants/paperTrail.js`, `ui/impoundPayPrompt.js`, `ui/station/lawFineDesk.js` | unlisted |
| `law:fineChoice` | `ui/impoundPayPrompt.js` ×2, `ui/station/lawFineDesk.js` | `systems/lawSecurity.js` | forwarded |
| `law:fineRefused` | `systems/lawSecurity.js` ×4 | `ui/impoundPayPrompt.js`, `ui/station/lawFineDesk.js` | unlisted |
| `law:heatChallenge` | `systems/lawSecurity.js` | — | unlisted |
| `law:highSecWarrantPosted` | `systems/lawSecurity.js` | `systems/barkDirector.js` | unlisted |
| `law:impoundPay` | `ui/impoundPayPrompt.js` | `systems/lawSecurity.js` | forwarded |
| `law:impoundPayOffer` | `systems/lawSecurity.js` | `ui/impoundPayPrompt.js` | unlisted |
| `law:impoundPayRefused` | `systems/lawSecurity.js` ×2 | `ui/impoundPayPrompt.js` | unlisted |
| `law:impoundPosted` | `systems/lawSecurity.js` | `systems/custodyConsequences.js` | unlisted |
| `law:impoundRecovered` | `systems/lawSecurity.js` | `systems/custodyConsequences.js`, `systems/heat.js`, `ui/impoundPayPrompt.js` | unlisted |
| `law:impoundReleased` | `systems/lawSecurity.js` | `ui/impoundPayPrompt.js` | unlisted |
| `law:impoundWorked` | `systems/lawSecurity.js` | `systems/custodyConsequences.js` | unlisted |
| `law:incidentOpened` | `systems/lawSecurity.js` | `systems/latchNine.js`, `systems/plants/paperTrail.js`, `systems/plants/radioObserverMercy.js`, `systems/plants/witness.js`, `systems/traffic.js` | unlisted |
| `law:incidentReceipt` | `systems/lawSecurity.js` | `systems/provenanceLedger.js`, `ui/sectorLawPresenter.js` | unlisted |
| `law:incidentResolved` | `systems/lawSecurity.js` | `systems/barkDirector.js`, `ui/sectorLawPresenter.js` | unlisted |
| `law:killedAdjudicated` | `systems/law/witness.js`, `systems/lawSecurity.js` ×2 | `systems/factions.js`, `systems/provenanceLedger.js`, `ui/marketNews.js`, `ui/sectorLawPresenter.js` | unlisted |
| `law:ladderFineOffer` | `systems/heat.js` | `systems/lawSecurity.js` | unlisted |
| `law:memorialDestroyed` | `systems/lawSecurity.js` | — | unlisted |
| `law:obligationNoted` | `systems/lawSecurity.js` | `ui/impoundPayPrompt.js` | unlisted |
| `law:obligationPaid` | `systems/lawSecurity.js` ×3 | `systems/bandRadio.js`, `systems/factions.js`, `ui/impoundPayPrompt.js` | unlisted |
| `law:playerSurrender` | `ui/impoundPayPrompt.js` | `systems/lawSecurity.js` | forwarded |
| `law:recordAudit` | `systems/lawSecurity.js` | — | unlisted |
| `law:reportIncidentReceipt` | `systems/law/witness.js` ×2, `systems/lawSecurity.js` ×8 | `systems/barkDirector.js`, `systems/factions.js`, `systems/heat.js` | unlisted |
| `law:response` | `systems/lawSecurity.js` | `systems/barkDirector.js` | unlisted |
| `law:responseDeferred` | `systems/lawSecurity.js` | `systems/barkDirector.js` | unlisted |
| `law:sanctuaryWithdrawal` | `systems/lawSecurity.js` | `systems/barkDirector.js` | unlisted |
| `law:sponsorOffer` | `systems/lawSecurity.js` | `ui/impoundPayPrompt.js` | unlisted |
| `law:sponsorPay` | `ui/impoundPayPrompt.js` | `systems/lawSecurity.js` | forwarded |
| `law:sponsorPayRefused` | `systems/lawSecurity.js` ×3 | `ui/impoundPayPrompt.js` | unlisted |
| `law:sponsorPosted` | `systems/lawSecurity.js` | — | unlisted |
| `law:sponsorSettled` | `systems/lawSecurity.js` | `systems/heat.js`, `ui/impoundPayPrompt.js` | unlisted |
| `law:surrenderAccepted` | `systems/lawSecurity.js` | — | unlisted |
| `law:surrenderHold` | `systems/lawSecurity.js` | — | unlisted |
| `law:surrenderOffer` | `systems/lawSecurity.js` | `ui/impoundPayPrompt.js` | unlisted |
| `law:surrenderOfferClosed` | `systems/lawSecurity.js` | — | unlisted |
| `law:surrenderRefused` | `systems/lawSecurity.js` ×2 | — | unlisted |
| `law:voice` | `systems/lawSecurity.js` | `ui/lawfulInspectionPrompt.js` | unlisted |
| `law:wantedCheckpointBroken` | `systems/lawSecurity.js` | `systems/heat.js` | unlisted |
| `law:wantedCheckpointPosted` | `systems/lawSecurity.js` | `systems/barkDirector.js` | unlisted |
| `law:wantedCheckpointReleased` | `systems/lawSecurity.js` | — | unlisted |
| `law:wantedSweepEscaped` | `systems/lawSecurity.js` ×2 | `systems/heat.js` | unlisted |
| `law:wantedSweepPosted` | `systems/lawSecurity.js` | `systems/barkDirector.js` | unlisted |
| `law:wantedSweepReleased` | `systems/lawSecurity.js` | — | unlisted |
| `law:wantedWarrantPosted` | `systems/lawSecurity.js` | `systems/barkDirector.js` | unlisted |
| `law:wantedWarrantReleased` | — | `systems/barkDirector.js` | unlisted |
| `law:witnessChoice` | `systems/lawSecurity.js` | `systems/encounterDirector.js` | unlisted |
| `law:witnessReportFiled` | `systems/law/witness.js` | — | unlisted |
| `law:witnessReportLost` | `systems/law/witness.js` ×2 | — | unlisted |
| `law:witnessReportQueued` | `systems/law/witness.js` | — | unlisted |
| `law:witnessedAssault` | `systems/lawSecurity.js` ×2 | `systems/heat.js` | unlisted |
| `lawfulInspection:choose` | `ui/lawfulInspectionPrompt.js` | `render/authoredMotion.js`, `systems/lawSecurity.js` | forwarded |
| `lawfulInspection:offered` | `systems/lawSecurity.js` ×3 | `ui/lawfulInspectionPrompt.js` | unlisted |
| `lawfulInspection:resolved` | `systems/lawSecurity.js` | `ui/lawfulInspectionPrompt.js` | unlisted |
| `lawfulInspection:scanning` | `systems/lawSecurity.js` | `ui/lawfulInspectionPrompt.js` | unlisted |
| `ledger:evidenceLinked` | `runtime/laneSimulationService.js`, `ui/shipLedgerPanel.js` | `systems/story.js` | forwarded |
| `light:blast` | `systems/battle.js` | `audio/audioSystem.js`, `render/floorMarks.js`, `render/vfx.js` | unlisted |
| `light:hurt` | `systems/battle.js` | `ui/floatingText.js` | unlisted |
| `light:killed` | `systems/battle.js` | `render/vfx.js`, `systems/factions.js`, `systems/lootShards.js`, `systems/stuntGrammar.js`, `systems/survivalResults.js`, `systems/survivalWave.js`, `systems/swarmCardTricks.js`, `systems/swarmChain.js`, `systems/swarmCourseTwists.js`, `systems/swarmDrops.js`, `systems/swarmElites.js`, `systems/swarmJuice.js`, `systems/swarmSupply.js`, `world/adventureXp.js` | unlisted |
| `light:planned` | `systems/survivalWave.js` | `systems/swarmDrops.js` | unlisted |
| `line:classChanged` | `systems/lineProgression.js` | `systems/bandRadio.js`, `systems/plants/pl263LessonAlongside.js`, `ui/lineClassMoment.js` | unlisted |
| `line:recordStamped` | `systems/lineProgression.js` | — | unlisted |
| `lineHead:bellRing` | `systems/lineHeads.js` | `systems/faction_choir.js` | unlisted |
| `lineHead:breakerSplit` | `systems/lineHeads.js` | — | unlisted |
| `logbook:stillReady` | `ui/logbookMedia.js` ×2 | `ui/logbookRecap.js`, `ui/screens/codex.js` | known-unforwarded |
| `longBerth:claim` | `ui/longBerthPrompt.js` | `systems/longBerth.js` | forwarded |
| `longBerth:claimOffer` | `systems/longBerth.js` | `ui/longBerthPrompt.js` | unlisted |
| `longBerth:restore` | `ui/longBerthPrompt.js` | `systems/longBerth.js` | forwarded |
| `longBerth:restoreOffer` | `systems/longBerth.js` | `ui/longBerthPrompt.js` | unlisted |
| `longBerth:stage` | `systems/longBerth.js` | `systems/crew.js` | unlisted |
| `longBerth:trophy` | `systems/longBerth.js` | `systems/crew.js` | unlisted |
| `loot:drop` | `systems/combat.js`, `systems/plants/pl62TheJanitor.js`, `systems/survivalRewards.js` | `systems/mining.js`, `ui/floatingText.js` ×2 | unlisted |
| `loot:magnetCaptured` | `systems/lootShards.js` | `audio/audioSystem.js` | unlisted |
| `loot:manifestPayload` | `systems/lootShards.js` | `systems/missions.js`, `systems/traffic.js` ×2 | unlisted |
| `loot:overflowConverted` | `systems/mining.js` | `audio/audioSystem.js`, `ui/floatingText.js` | unlisted |
| `lossInvestigation:authoredRead` | `systems/uniqueWrecks.js` | — | unlisted |
| `lossInvestigation:closed` | `systems/lossInvestigation.js` | — | unlisted |
| `lossInvestigation:promoted` | `systems/lossInvestigation.js` | `systems/lossInvestigation.js`, `systems/uniqueWrecks.js` | unlisted |
| `lossLedger:claimSurvey` | `systems/scanReveal.js` | `systems/lossLedger.js` | unlisted |
| `lossLedger:priceMove` | `systems/lossLedger.js` | `ui/marketNews.js` | unlisted |
| `lossLedger:recorded` | `systems/lossLedger.js` | `systems/factionPresence.js`, `systems/historyWear.js`, `systems/provenanceLedger.js`, `systems/ships.js` | unlisted |
| `machine:appealAccepted` | `systems/precursorMachines.js` | `systems/stationContacts.js` | unlisted |
| `machine:jurisdictionResolved` | `systems/machineWork.js` | — | unlisted |
| `machine:repairCompleted` | `systems/machineWork.js` ×2 | — | unlisted |
| `machine:tokenDelivered` | `systems/precursorMachines.js` ×2 | — | unlisted |
| `machine:workpiecePlaced` | `systems/machineWork.js` | — | unlisted |
| `mail:delivered` | `systems/mail.js` | — | unlisted |
| `manifest:changed` | `systems/manifestGame.js` | `ui/screens/manifest.js` | unlisted |
| `manifest:completed` | `systems/manifestGame.js` | — | unlisted |
| `map:sectorCharted` | `systems/world.js` | `systems/economy.js` | unlisted |
| `massSeed:cleared` | `systems/massSeed.js` | `render/vfx.js` | unlisted |
| `massSeed:collapsed` | `systems/massSeed.js` ×4 | `render/authoredMotion.js`, `render/vfx.js` | unlisted |
| `massSeed:collapsing` | `systems/massSeed.js` ×4 | `audio/audioSystem.js` | unlisted |
| `massSeed:deployDenied` | `systems/massSeed.js` | `systems/telemetry.js` | unlisted |
| `massSeed:deployed` | `systems/massSeed.js` | `audio/audioSystem.js`, `render/authoredMotion.js`, `render/vfx.js`, `systems/onboarding.js` | unlisted |
| `massSeed:destroyed` | `systems/massSeed.js` | `render/vfx.js` | unlisted |
| `massSeed:locked` | `systems/massSeed.js` | `audio/audioSystem.js`, `features/kineticCatalysts/runtime.js`, `render/authoredMotion.js`, `render/vfx.js` | unlisted |
| `massSeed:locking` | `systems/massSeed.js` | `audio/audioSystem.js`, `render/vfx.js` | unlisted |
| `massSeed:stakeCast` | `systems/massSeed.js` | `render/vfx.js`, `systems/telemetry.js` | unlisted |
| `massSeed:stakeReleased` | `systems/massSeed.js` ×2 | `render/shipMicroMotion.js`, `render/vfx.js`, `systems/heldShield.js` | unlisted |
| `massSeed:staked` | `systems/massSeed.js` | `render/shipMicroMotion.js`, `render/vfx.js`, `systems/heldShield.js` | unlisted |
| `massSeed:tetherCut` | `systems/massSeed.js` | `audio/audioSystem.js`, `render/authoredMotion.js` | unlisted |
| `massSeed:warning` | `systems/massSeed.js` | `audio/audioSystem.js` | unlisted |
| `massline:bridleCut` | `systems/tetherGameplay.js` | `systems/stuntGrammar.js`, `ui/stuntCallout.js` | unlisted |
| `massline:bridleEnded` | `systems/tetherGameplay.js` ×3 | `systems/stuntGrammar.js`, `ui/masslineHud.js` | unlisted |
| `massline:bridleEndpointSelected` | `systems/tetherGameplay.js` | — | unlisted |
| `massline:bridleLinked` | `systems/tetherGameplay.js` | `systems/stuntGrammar.js` | unlisted |
| `massline:bridleSetupEnded` | `systems/tetherGameplay.js` | — | unlisted |
| `massline:cadenceChanged` | `systems/tetherGameplay.js` | — | unlisted |
| `massline:npcCounterplay` | `systems/tetherGameplay.js` | `systems/barkDirector.js` | unlisted |
| `massline:npcLineCut` | `systems/tetherGameplay.js` | `systems/bandRadio.js` | unlisted |
| `massline:playerLineCut` | `systems/tetherGameplay.js` | `systems/gamepad.js`, `systems/mobile/bridge.js` | unlisted |
| `massline:recovered` | `systems/tumbleStates.js` | `render/vfx.js` | unlisted |
| `massline:recovering` | `systems/tumbleStates.js` | `render/vfx.js` | unlisted |
| `massline:releaseCancelled` | — | `audio/audioSystem.js` | unlisted |
| `massline:releaseValidated` | `systems/masslineThrow.js` | `systems/plants/otherSide.js`, `systems/plants/radioObserverMercy.js`, `systems/plants/towWatch.js`, `systems/presentationOrchestrator.js` | unlisted |
| `massline:releaseWindow` | — | `ui/stuntCallout.js` | unlisted |
| `massline:rideStarted` | `systems/tetherGameplay.js` | `ui/stuntCallout.js` | unlisted |
| `massline:selfSling` | `systems/masslineThrow.js` | `render/renderer.js`, `systems/flightV3.js`, `systems/onboarding.js`, `systems/telemetry.js`, `ui/stuntCallout.js` | unlisted |
| `massline:sling` | `core/flight/kick.js` | `audio/audioSystem.js`, `render/camera.js`, `render/vfx.js`, `systems/gamepad.js`, `systems/mobile/bridge.js` | unlisted |
| `massline:snareArmed` | `systems/masslineSnares.js` | `audio/audioSystem.js`, `render/authoredMotion.js` | unlisted |
| `massline:snareCaught` | `systems/masslineSnares.js` | `systems/gamepad.js`, `systems/mobile/bridge.js` | unlisted |
| `massline:snareCut` | `systems/masslineSnares.js` | `audio/audioSystem.js` | unlisted |
| `massline:snareDeployed` | `systems/masslineSnares.js` ×2 | `render/authoredMotion.js` | unlisted |
| `massline:snareEnded` | `systems/masslineSnares.js` | `render/authoredMotion.js` | unlisted |
| `massline:sweepImpact` | `systems/masslineImpacts.js` | `render/vfx.js`, `systems/masslineImpactDamage.js`, `systems/presentationOrchestrator.js` | unlisted |
| `massline:threat` | `systems/masslineThreats.js` | `systems/presentationOrchestrator.js` | unlisted |
| `massline:throw` | `systems/masslineThrow.js` | `render/camera.js`, `render/floorMarks.js`, `render/renderer.js`, `systems/capitalBossEncounters.js`, `systems/combat.js`, `systems/gamepad.js`, `systems/hazardTotems.js`, `systems/lootShards.js`, `systems/mines.js`, `systems/missions.js`, `systems/onboarding.js`, `systems/survivalRecords.js`, `systems/swarmDrops.js`, `systems/tumbleStates.js`, `testing/bots/runner.js`, `ui/stuntCallout.js`, `ui/swarmTeaching.js` | unlisted |
| `massline:tumbleEnd` | `systems/tumbleStates.js` | `render/feel.js`, `render/shipMicroMotion.js` | unlisted |
| `massline:tumbled` | `systems/tumbleStates.js` | `render/feel.js`, `systems/aceMemory.js`, `systems/nemesis.js`, `systems/provenanceLedger.js` | unlisted |
| `matter:refused` | `matter/collectorKnot.js`, `systems/gyreSnare.js` ×2 | `ui/arsenalDenials.js` | unlisted |
| `mercyService:completed` | `response/mercyService/live.js` | `ui/physicalJobsPrompt.js` | unlisted |
| `mercyService:failedForward` | `response/mercyService/live.js` | — | unlisted |
| `mercyService:order` | `ui/physicalJobsPrompt.js` | `response/mercyService/live.js` | forwarded |
| `mercyService:started` | `response/mercyService/live.js` | `ui/physicalJobsPrompt.js` | unlisted |
| `mercyService:tool` | `ui/physicalJobsPrompt.js` | `response/mercyService/live.js` | forwarded |
| `mercyService:toolResult` | `response/mercyService/live.js` | `ui/physicalJobsPrompt.js` | unlisted |
| `meridian:convoyLost` | `systems/faction_meridian.js` | — | unlisted |
| `meridian:convoyRaided` | `systems/faction_meridian.js` | — | unlisted |
| `mill:grinding` | `systems/environmentalMachinery.js` | — | unlisted |
| `mill:ground` | `systems/environmentalMachinery.js` | — | unlisted |
| `mines:armed` | `systems/mines.js` ×3 | `audio/audioSystem.js`, `render/ordnanceMotionPresentation.js` | unlisted |
| `mines:capReached` | `systems/mines.js` | `audio/audioSystem.js` | unlisted |
| `mines:detonated` | `systems/mines.js` ×2 | `audio/audioSystem.js` | unlisted |
| `mines:expired` | `systems/mines.js` | `systems/survivalAnnounce.js` | unlisted |
| `mines:placeRequest` | `systems/survivalArena.js`, `systems/swarmEvents.js` | `systems/mines.js` | unlisted |
| `mines:placed` | `systems/mines.js` | `systems/nemesis.js`, `systems/survivalArena.js` | unlisted |
| `mines:released` | `systems/mines.js` ×2 | `systems/survivalAnnounce.js` | unlisted |
| `mines:struck` | `systems/mines.js` ×2 | `render/vfx.js`, `systems/swarmCourseTwists.js` | unlisted |
| `mines:triggered` | `systems/mines.js` ×2 | — | unlisted |
| `mines:turned` | `systems/mines.js` | `render/vfx.js` | unlisted |
| `mining:beamLocked` | `systems/mining.js` | — | unlisted |
| `mining:bulkHaulDelivered` | `systems/mining.js` | `careers/ladders/haulerLadderFsm.js`, `systems/missions.js`, `ui/prompts/bulkHaulTag.js` | unlisted |
| `mining:bulkRequiresTether` | `systems/mining.js` | `systems/presentationOrchestrator.js`, `ui/prompts/bulkHaulTag.js` | unlisted |
| `mining:heatChanged` | `systems/mining.js` | `ui/miningHud.js` | unlisted |
| `mining:npcExtraction` | `systems/trafficRecoveryOps.js` | `systems/fieldDepletion.js` | unlisted |
| `mining:podSplit` | `systems/mining.js` | — | unlisted |
| `mining:richCoreChargeStart` | `systems/mining.js` | `render/asteroidMotionPresentation.js`, `systems/presentationOrchestrator.js`, `ui/miningHud.js` | unlisted |
| `mining:richCoreCompleted` | `systems/mining.js` | `render/asteroidMotionPresentation.js`, `systems/presentationOrchestrator.js`, `ui/miningHud.js` | unlisted |
| `mining:richCoreExposed` | `systems/mining.js` | `render/asteroidMotionPresentation.js`, `systems/presentationOrchestrator.js`, `ui/miningHud.js` | unlisted |
| `mining:richCoreFizzle` | `systems/mining.js` | `render/asteroidMotionPresentation.js`, `systems/presentationOrchestrator.js`, `ui/miningHud.js` | unlisted |
| `mining:rockSpent` | `world/rockExtraction.js` | `systems/world.js` | unlisted |
| `mining:seamHit` | `systems/mining.js` | `systems/presentationOrchestrator.js` | unlisted |
| `mining:start` | `systems/mining.js` ×5 | `audio/audioSystem.js`, `render/asteroidMotionPresentation.js`, `render/authoredMotion.js` ×2, `render/vfx.js`, `systems/missions.js`, `systems/onboarding.js`, `systems/presentationOrchestrator.js`, `ui/miningHud.js`, `ui/worldObjectInteraction.js` | unlisted |
| `mining:stop` | `systems/mining.js` | `audio/audioSystem.js`, `render/asteroidMotionPresentation.js`, `render/authoredMotion.js` ×2, `render/vfx.js`, `systems/presentationOrchestrator.js`, `ui/miningHud.js` | unlisted |
| `mining:tick` | `systems/automation.js`, `systems/mining.js` | `audio/audioSystem.js`, `render/vfx.js`, `systems/heliosSharedCut.js`, `systems/presentationOrchestrator.js`, `ui/miningHud.js` | unlisted |
| `mining:ventBonus` | `systems/mining.js` | `systems/onboarding.js`, `ui/miningHud.js` | unlisted |
| `mining:ventReady` | `systems/mining.js` | `systems/presentationOrchestrator.js` | unlisted |
| `mining:volatileCracked` | `systems/mining.js` | — | unlisted |
| `mining:volatileRuptured` | `systems/mining.js` | — | unlisted |
| `mining:yield` | `systems/mining.js` ×6 | `careers/origins/careerOrigins.js`, `features/salvageOutfits/index.js`, `render/authoredMotion.js`, `render/vfx.js`, `systems/encounterDirector.js`, `systems/livingPoiBehaviors.js`, `systems/missions.js`, `systems/presentationOrchestrator.js`, `systems/telemetry.js`, `systems/tensionDirector.js`, `ui/floatingText.js`, `world/adventureXp.js` | unlisted |
| `missile:guidanceLost` | `systems/weapons.js` | — | unlisted |
| `mission:abandon` | `systems/moralTrap.js`, `world/racingGridArrival.js` | `systems/missions.js` | unlisted |
| `mission:abandoned` | — | `missions/adventureSpeedSetPieces.js`, `systems/contractClauses.js` | unlisted |
| `mission:accepted` | `systems/missions.js` | `audio/audioSystem.js`, `missions/blackFlagMissions.js`, `response/mercyService/live.js`, `runtime/laneSimulationService.js`, `systems/aftermathWrecks.js`, `systems/careerContracts.js`, `systems/coldburnRey.js`, `systems/contractClauses.js` ×2, `systems/economy.js`, `systems/encounterDirector.js`, `systems/faction_frontier.js`, `systems/fenceDesk.js`, `systems/furnaceIntake.js`, `systems/moralTrap.js`, `systems/onboarding.js`, `systems/postEndingReplay.js`, `systems/telemetry.js`, `systems/wreckCourt.js`, `testing/bots/adventureRoute.js`, `ui/hud.js`, `ui/screens/missionLog.js`, `ui/station/stationApp.js`, `ui/wreckChoicePrompt.js` | unlisted |
| `mission:completed` | `missions/lanternWardStory.js`, `systems/missions.js` ×3 | `audio/audioSystem.js`, `careers/ladders/haulerLadderFsm.js`, `careers/ladders/hunterLadderFsm.js`, `careers/origins/careerOrigins.js`, `features/cinderglassJob/runtime.js`, `missions/adventureSpeedSetPieces.js`, `missions/blackFlagMissions.js`, `save/saveSystem.js`, `systems/aceMemory.js`, `systems/aftermathWrecks.js`, `systems/bandRadio.js`, `systems/careerContracts.js`, `systems/claims.js`, `systems/contractClauses.js` ×2, `systems/crew.js`, `systems/economyContracts.js`, `systems/encounterDirector.js`, `systems/faction_frontier.js`, `systems/factions.js`, `systems/fenceDesk.js`, `systems/furnaceIntake.js`, `systems/ilexArk.js`, `systems/lossLedger.js`, `systems/onboarding.js`, `systems/plants/radioObserver.js`, `systems/postEndingReplay.js`, `systems/stationContacts.js`, `systems/story.js`, `systems/telemetry.js`, `systems/towlineTable.js`, `testing/bots/adventureRoute.js`, `ui/asteroid/asteroidScreen.js`, `ui/hud.js` ×2, `ui/moralTrapPrompt.js`, `ui/racingHud.js`, `ui/screens/missionLog.js`, `ui/station/stationApp.js`, `world/adventureXp.js` | unlisted |
| `mission:conditionBroken` | `systems/contractClauses.js`, `systems/missions.js` ×2 | `systems/missions.js`, `ui/hud.js` | unlisted |
| `mission:conditionPending` | `systems/missions.js` | `ui/hud.js` | unlisted |
| `mission:conditionProgress` | `systems/contractClauses.js`, `systems/missions.js` | `ui/hud.js` | unlisted |
| `mission:conditionSatisfied` | `systems/contractClauses.js`, `systems/missions.js` ×2 | `systems/missions.js`, `ui/hud.js` | unlisted |
| `mission:expired` | `systems/missions.js` | `audio/audioSystem.js`, `careers/ladders/haulerLadderFsm.js`, `missions/adventureSpeedSetPieces.js`, `missions/blackFlagMissions.js`, `save/saveSystem.js`, `systems/aftermathWrecks.js`, `systems/careerContracts.js`, `systems/coldburnRey.js`, `systems/contractClauses.js` ×2, `systems/encounterDirector.js`, `systems/factions.js`, `systems/fenceDesk.js`, `systems/postEndingReplay.js`, `systems/telemetry.js`, `ui/screens/missionLog.js` | unlisted |
| `mission:failed` | `systems/missions.js` | `audio/audioSystem.js`, `careers/ladders/haulerLadderFsm.js`, `careers/origins/careerOrigins.js`, `missions/adventureSpeedSetPieces.js`, `missions/blackFlagMissions.js`, `save/saveSystem.js`, `systems/aftermathWrecks.js`, `systems/careerContracts.js`, `systems/coldburnRey.js`, `systems/contractClauses.js`, `systems/encounterDirector.js`, `systems/faction_frontier.js`, `systems/factions.js`, `systems/fenceDesk.js`, `systems/furnaceIntake.js`, `systems/postEndingReplay.js`, `systems/story.js`, `systems/telemetry.js`, `ui/hud.js`, `ui/moralTrapPrompt.js`, `ui/screens/missionLog.js` | unlisted |
| `mission:forceEvent` | `systems/economyContracts.js`, `systems/worldEvents/kit.js` | `systems/economy.js` | unlisted |
| `mission:gateCleared` | `systems/missions.js` ×2 | `ui/racingHud.js` | unlisted |
| `mission:offerBoarded` | `systems/missionBoardOps.js` | `systems/aftermathWrecks.js`, `systems/careerContracts.js`, `systems/economyContracts.js`, `systems/postEndingReplay.js` | unlisted |
| `mission:offered` | `response/mercyService/live.js`, `systems/aftermathWrecks.js`, `systems/alienEcology.js`, `systems/careerContracts.js`, `systems/custodyConsequences.js`, `systems/economyContracts.js`, `systems/livingPoiBehaviors.js`, `systems/lossInvestigation.js`, `systems/lossLedger.js`, `systems/postEndingReplay.js`, `systems/salvage.js`, `systems/uniqueWrecks.js` | `systems/economy.js`, `systems/lossInvestigation.js`, `systems/missions.js`, `systems/survivorPod.js` | unlisted |
| `mission:setPieceTransition` | `systems/missions.js` | `systems/lossInvestigation.js` | unlisted |
| `mission:spawnDeferred` | `systems/missionSpawningOps.js` | — | unlisted |
| `mission:targetsProjected` | `systems/missionSpawningOps.js` | `render/renderer.js` | unlisted |
| `mission:updated` | `core/simLaneMain.js`, `missions/blackFlagMissions.js`, `missions/cinderRoute.js` ×2, `missions/furnaceWorksiteRuntime.js`, `missions/worksContractRuntime.js`, `systems/contractClauses.js` ×3, `systems/missionBoardOps.js` ×10, `systems/missionObjectiveOps.js` ×36, `systems/missionSpawningOps.js` ×9, `systems/missionStoryOps.js` ×16, `systems/missions.js` ×37, `systems/wakeHandoffRuntime.js`, `systems/workingBattlefieldRuntime.js` | `runtime/laneSimulationService.js`, `systems/contractClauses.js`, `systems/furnaceIntake.js`, `ui/hud.js`, `ui/racingHud.js`, `ui/screens/missionLog.js`, `ui/station/screens/contracts.js`, `ui/station/stationApp.js` | known-unforwarded |
| `mission:venueFailure` | `response/mercyService/live.js`, `systems/wreckCourt.js` | `systems/missions.js` | unlisted |
| `mission:venueProof` | `response/mercyService/live.js`, `systems/wreckCourt.js` | `systems/missions.js` | unlisted |
| `mode:changed` | `core/simLaneCommands.js`, `main.js` ×4, `save/saveSystem.js` ×4 | `careers/origins/careerOrigins.js`, `core/startupJournal.js`, `features/counterweightCircuit/runtime.js`, `main.js` ×4, `render/feel.js`, `render/renderer.js`, `systems/autoTargetAssist.js`, `systems/input.js`, `systems/presentationAdapters.js`, `systems/scanner.js`, `systems/telekinesis.js`, `ui/comms.js`, `ui/commsRadial.js`, `ui/contextWheel.js`, `ui/loadingPresenter.js`, `ui/masslineHud.js`, `ui/screenManager.js`, `ui/screens/mainMenu.js`, `ui/special500ConfessionalPrompt.js`, `ui/special500InvoicePrompt.js`, `ui/startupReportControl.js`, `ui/uiRoot.js` ×4, `ui/wingmanRadial.js` | forwarded |
| `module:equipped` | `systems/ships.js` | `features/kineticCatalysts/runtime.js`, `systems/onboarding.js` ×3, `systems/ships.js`, `systems/survivalDraft.js`, `systems/telemetry.js`, `systems/world.js`, `ui/progressionReceipts.js`, `ui/station/stationApp.js` | unlisted |
| `module:fitRefused` | `systems/ships.js` ×6 | `ui/station/screens/shipworks.js` ×2, `ui/station/stationApp.js` | unlisted |
| `module:granted` | `systems/ships.js` ×3 | — | unlisted |
| `module:purchased` | `systems/ships.js` | `save/saveSystem.js`, `systems/onboarding.js`, `systems/sableVenn.js`, `systems/stationContacts.js`, `systems/survivalResults.js`, `ui/progressionReceipts.js`, `ui/station/stationApp.js` | unlisted |
| `module:sold` | `systems/ships.js` | `runtime/laneSimulationService.js` | unlisted |
| `module:unequipped` | `systems/shipFitRepair.js`, `systems/ships.js` | `features/kineticCatalysts/runtime.js`, `systems/ships.js`, `systems/survivalDraft.js`, `systems/world.js`, `ui/station/stationApp.js` | unlisted |
| `moisture:loss` | `systems/moistureLoss.js` | — | unlisted |
| `moment:amended` | `systems/momentDetector.js` | — | unlisted |
| `moment:holyShit` | — | `render/feel.js`, `systems/gamepad.js` | unlisted |
| `moralMemory:forgive` | — | `systems/moralMemory.js` | unlisted |
| `moralMemory:news` | — | `systems/moralMemory.js` | unlisted |
| `moralMemory:offer` | — | `systems/moralMemory.js` | unlisted |
| `moralMemory:propagate` | — | `systems/moralMemory.js` | unlisted |
| `moralMemory:remember` | `data/encounters/1211-the-forecastle-vote.js` ×2 | `systems/encounterDirector.js` | unlisted |
| `moralMemory:settle` | — | `systems/moralMemory.js` | unlisted |
| `moralMemory:testify` | — | `systems/moralMemory.js` | unlisted |
| `moralMemory:vengefulReturn` | — | `systems/aceMemory.js`, `systems/encounterDirector.js` | unlisted |
| `moralMemory:witness` | — | `systems/moralMemory.js` | unlisted |
| `moralTrap:choose` | `ui/moralTrapPrompt.js` | `systems/moralTrap.js` | forwarded |
| `moralTrap:resolved` | `systems/moralTrap.js` | `ui/moralTrapPrompt.js` | unlisted |
| `moralTrap:revealed` | `systems/moralTrap.js` | `ui/moralTrapPrompt.js` | unlisted |
| `morrow:launch` | `systems/morrow.js` | — | unlisted |
| `morrow:met` | `systems/morrow.js` | — | unlisted |
| `morrow:voice` | `systems/morrow.js` | — | unlisted |
| `mothlight:identified` | `systems/mothlight.js` | `ui/mothlightPrompt.js` | unlisted |
| `mothlight:lampReleased` | `systems/mothlight.js` | — | unlisted |
| `mothlight:phase` | `systems/mothlight.js` | — | unlisted |
| `namedAce:appeared` | `systems/nemesis.js` | `systems/aceMemory.js`, `systems/provenanceLedger.js` | unlisted |
| `namedAce:defeated` | `systems/nemesis.js` ×2 | `systems/aceMemory.js`, `systems/provenanceLedger.js` | unlisted |
| `namedAce:fled` | `systems/nemesis.js` | `systems/aceMemory.js`, `systems/encounterDirector.js`, `systems/provenanceLedger.js` | unlisted |
| `nav:abortRoute` | — | `systems/routeFollower.js` | forwarded |
| `nav:autopilot` | `systems/flightV3.js` ×3, `systems/missions.js` ×3, `systems/routeFollower.js` ×3, `systems/world.js` | `systems/routeFollower.js`, `ui/hud.js`, `ui/input.js` | unlisted |
| `nav:engageRoute` | `systems/routeFollower.js` | `systems/routeFollower.js` | forwarded |
| `nav:flyToBerth` | `ui/chart/chartScreen.js` | `ui/input.js` | known-unforwarded |
| `nav:laneStatus` | `systems/travelLanes.js` | `ui/toasts.js` | unlisted |
| `nav:routeBrake` | `systems/routeFollower.js` | `audio/audioSystem.js` | unlisted |
| `nav:routeChanged` | `systems/world.js` ×2 | `ui/chart/chartScreen.js` | unlisted |
| `nav:routeExecutor` | `systems/routeFollower.js` | `ui/chart/chartScreen.js` | unlisted |
| `nav:routeExecutorDenied` | `systems/routeFollower.js` ×4 | — | unlisted |
| `nav:routeInvalidated` | `systems/routeFollower.js` | `ui/chart/chartScreen.js` | unlisted |
| `nav:waypoint` | `features/industrialDisasters/runtime.js`, `save/sections/nav.js`, `systems/claims.js` ×2, `systems/encounterDirector.js` ×2, `systems/missionObjectiveOps.js` ×2, `systems/missionStoryOps.js`, `systems/missions.js` ×5, `systems/onboarding.js` ×2, `systems/routeFollower.js` ×4, `systems/world.js`, `ui/market/tradeLogic.js` | `render/authoredMotion.js`, `ui/chart/chartScreen.js`, `ui/hud.js` | known-unforwarded |
| `nemesis:actChanged` | `systems/nemesis.js` | `ui/nemesisComms.js` | unlisted |
| `nemesis:announced` | `systems/nemesis.js` | `systems/nemesisSignals.js`, `ui/nemesisComms.js` | unlisted |
| `nemesis:encounterEnded` | `systems/nemesis.js` | `nemesis/encounterHost.js`, `ui/nemesisComms.js` | unlisted |
| `nemesis:encounterRejected` | `nemesis/encounterHost.js` | `systems/nemesis.js` | unlisted |
| `nemesis:encounterRequested` | `systems/nemesis.js` | `nemesis/encounterHost.js` | unlisted |
| `nemesis:encounterStarted` | `nemesis/encounterHost.js` | `systems/nemesis.js` | unlisted |
| `nemesis:engaged` | `systems/nemesis.js` | `ui/nemesisComms.js` | unlisted |
| `nemesis:escaped` | `nemesis/encounterHost.js` | `systems/nemesis.js` | unlisted |
| `nemesis:observation` | `systems/nemesis.js` ×2 | `systems/nemesis.js` | unlisted |
| `nemesis:requestCancelled` | `systems/nemesis.js` | `nemesis/encounterHost.js`, `ui/nemesisComms.js` | unlisted |
| `nemesis:resolved` | `systems/nemesis.js` ×2 | `systems/nemesisSignals.js` | unlisted |
| `nemesis:retreatRequested` | `systems/nemesis.js` | — | unlisted |
| `nemesis:spare` | `ui/nemesisComms.js` | `systems/nemesis.js` | forwarded |
| `nemesis:surrenderOffered` | `systems/nemesis.js` | `systems/nemesisSignals.js`, `ui/nemesisComms.js` | unlisted |
| `nemesis:voice` | `systems/nemesis.js` | `systems/nemesisSignals.js`, `ui/nemesisComms.js` | unlisted |
| `news:headline` | `systems/aftermathWrecks.js` ×2, `systems/custodyConsequences.js`, `systems/lastShift.js`, `systems/nemesisSignals.js`, `systems/presentationOrchestrator.js`, `systems/trafficCausalChainOps.js`, `systems/trafficRecoveryOps.js`, `ui/marketNews.js` | — | known-unforwarded |
| `news:publish` | `systems/aftermathWrecks.js` ×2, `systems/choirReliefBerth.js` ×2, `systems/chronicler.js` ×2, `systems/claims.js` ×4, `systems/factions.js` ×2, `systems/heliosClaimOpening.js` ×2, `systems/impoundLot.js` ×2, `systems/memorialThief.js`, `systems/npcJobsRuntime.js`, `systems/presentationOrchestrator.js`, `systems/special500Director.js`, `systems/special500Spectacle.js`, `systems/trafficCausalChainOps.js`, `systems/trafficJobOps.js`, `systems/travelLanes.js`, `systems/uniqueWrecks.js` ×3, `systems/world.js` ×2, `systems/worldClock.js`, `systems/worldPressure.js`, `ui/watchlistHud.js` | `ui/marketNews.js` | known-unforwarded |
| `news:render` | `ui/hud.js` | `ui/marketNews.js` | known-unforwarded |
| `npc:hailed` | `systems/barkDirector.js` ×2 | `render/authoredMotion.js` | unlisted |
| `npcJobs:towAssistComplete` | `systems/npcJobsRuntime.js` | `systems/scanner.js`, `systems/towlineTable.js` | unlisted |
| `npcJobs:towAssistLost` | `systems/npcJobsRuntime.js` ×3 | `systems/missions.js`, `systems/scanner.js`, `systems/towlineTable.js` | unlisted |
| `npcjobs:approach` | — | `features/breakwaterSpur/runtime.js` | unlisted |
| `npcjobs:arrived` | — | `features/breakwaterSpur/runtime.js` | unlisted |
| `npcjobs:closeCall` | `systems/npcJobsRuntime.js` | — | unlisted |
| `npcjobs:complete` | — | `features/breakwaterSpur/runtime.js`, `features/cinderglassJob/runtime.js`, `systems/traffic.js`, `systems/uniqueWrecks.js` | unlisted |
| `npcjobs:crewResponse` | `systems/npcJobsRuntime.js` | `systems/tacticalAI.js` | unlisted |
| `npcjobs:cycle` | — | `systems/traffic.js` ×2 | unlisted |
| `npcjobs:depart` | — | `features/breakwaterSpur/runtime.js` | unlisted |
| `npcjobs:distress` | `systems/npcJobsRuntime.js` | `systems/traffic.js` | unlisted |
| `npcjobs:errand` | `systems/laneErrands.js` | — | unlisted |
| `npcjobs:hold` | — | `systems/traffic.js` | unlisted |
| `npcjobs:load` | — | `features/breakwaterSpur/runtime.js`, `systems/traffic.js` | unlisted |
| `npcjobs:loadEmpty` | `systems/npcJobsRuntime.js` ×2 | `systems/barkDirector.js` | unlisted |
| `npcjobs:lotClaimed` | `systems/npcJobsRuntime.js` | `ui/station/barContacts.js` | unlisted |
| `npcjobs:lotPosted` | `systems/npcJobsRuntime.js` | `ui/station/barContacts.js` | unlisted |
| `npcjobs:lotReplaced` | `systems/npcJobsRuntime.js` | — | unlisted |
| `npcjobs:minerRelocated` | `systems/npcJobsRuntime.js` | `render/authoredMotion.js`, `systems/barkDirector.js`, `ui/marketNews.js` | unlisted |
| `npcjobs:oncallTenderRetired` | `systems/npcJobsRuntime.js` | — | unlisted |
| `npcjobs:resumed` | `systems/npcJobsRuntime.js` | — | unlisted |
| `npcjobs:surveyMarked` | `systems/npcJobsRuntime.js` | — | unlisted |
| `npcjobs:threatened` | `systems/npcJobsRuntime.js` | `render/npcJobSignatureVfx.js` | unlisted |
| `npcjobs:unload` | — | `features/breakwaterSpur/runtime.js`, `systems/traffic.js` | unlisted |
| `npcjobs:work` | — | `systems/traffic.js`, `systems/uniqueWrecks.js` | unlisted |
| `npcjobs:yardDispatch` | `systems/npcJobsRuntime.js` | `systems/stationSideEventDirector.js` | unlisted |
| `npcjobs:yardDispatchDone` | `systems/npcJobsRuntime.js` | — | unlisted |
| `objective:rope_delivered` | `systems/missionObjectiveOps.js` ×2 | `systems/achievements.js` | unlisted |
| `occupation:delivered` | `systems/scavengerOccupationSwitch.js` | — | unlisted |
| `occupation:licensed` | `systems/scavengerOccupationSwitch.js` | — | unlisted |
| `occupation:lost` | `systems/scavengerOccupationSwitch.js` ×2 | — | unlisted |
| `occupation:recommissioned` | `systems/scavengerOccupationSwitch.js` | — | unlisted |
| `occupation:settled` | `systems/scavengerOccupationSwitch.js` | — | unlisted |
| `occupation:switched` | `systems/scavengerOccupationSwitch.js` | — | unlisted |
| `onboarding:rangePrompt` | `systems/onboarding.js` ×3 | — | unlisted |
| `onboarding:rosterPrewarm` | `systems/onboarding.js` | `render/renderer.js` | unlisted |
| `onboarding:swingClinic` | `systems/onboarding.js` | — | unlisted |
| `optic:beamContact` | `systems/combat.js` | `systems/weapons.js` | unlisted |
| `optic:contact` | `systems/weapons.js` | `audio/audioSystem.js` | unlisted |
| `optic:rekindled` | — | `audio/audioSystem.js` | unlisted |
| `origin:prospector:completed` | — | `careers/ladders/prospectorLadderFsm.js` | unlisted |
| `orrinWitness:ensureEvidence` | `systems/story.js` | `systems/world.js` | unlisted |
| `orrinWitness:evidenceEnsured` | `systems/world.js` | `systems/story.js` | unlisted |
| `orrinWitness:evidenceRecovered` | `systems/story.js` | — | unlisted |
| `orrinWitness:submitted` | `systems/story.js` | `systems/stationContacts.js` | unlisted |
| `pallas:shift` | `systems/pallasWorkLoop.js` | — | unlisted |
| `pallasHiddenCache:choose` | `ui/recoveryEncounterPrompt.js` | `systems/world.js` | forwarded |
| `pallasHiddenCache:decisionReady` | `systems/worldCacheRecovery.js` | `ui/recoveryEncounterPrompt.js` | unlisted |
| `pallasHiddenCache:resolved` | — | `ui/recoveryEncounterPrompt.js` | unlisted |
| `palletJack:drop` | `ui/palletJackPrompt.js` | `systems/palletJack.js` | forwarded |
| `palletJack:lost` | `systems/palletJack.js` | `ui/palletJackPrompt.js` | unlisted |
| `palletJack:offer` | `systems/palletJack.js` | `ui/palletJackPrompt.js` | unlisted |
| `palletJack:phase` | `systems/palletJack.js` | — | unlisted |
| `palletJack:released` | `systems/palletJack.js` | `ui/palletJackPrompt.js` | unlisted |
| `palletJack:trail` | `ui/palletJackPrompt.js` | `systems/palletJack.js` | forwarded |
| `patrol:proximity` | `systems/faction_verge.js`, `systems/lawSecurity.js` | `systems/economy.js`, `systems/moralTrap.js` | unlisted |
| `patrolBait:cleared` | `systems/patrolBait.js` | — | unlisted |
| `patrolBait:opened` | `systems/patrolBait.js` | — | unlisted |
| `pds:intercept` | `systems/countermeasures.js` | `audio/audioSystem.js` | unlisted |
| `physics:authorityRecovered` | `core/physics.js` | — | unlisted |
| `physics:authorityStalled` | `core/physics.js` | `ui/toasts.js` | unlisted |
| `physics:contactsCompleted` | `core/physics.js` | `systems/collisionConsequences.js`, `systems/survivalArena.js` | unlisted |
| `physics:floorLanding` | `core/physics.js` | `audio/audioSystem.js`, `render/floorMarks.js`, `render/vfx.js`, `systems/survivalArena.js` | unlisted |
| `physics:impact` | `core/physics.js` ×2 | `ai/playerAwareness.js`, `audio/audioSystem.js`, `combat/kernel.js`, `features/breakwaterSpur/runtime.js`, `features/counterweightCircuit/physical.js`, `features/industrialDisasters/physicalSite.js`, `features/kineticCatalysts/runtime.js`, `features/rigWorkshop/cargoImpact.js`, `features/shipbreakingYard/physics.js`, `missions/racingOpponents.js`, `render/asteroidMotionPresentation.js`, `render/feel.js`, `render/floorMarks.js`, `render/shipMicroMotion.js`, `render/vfx.js`, `systems/aftermathWrecks.js`, `systems/asteroidSites.js`, `systems/bandRadio.js`, `systems/barkDirector.js`, `systems/bellhop.js`, `systems/bracket.js`, `systems/capitalBossEncounters.js` ×2, `systems/collisionConsequences.js`, `systems/combat.js`, `systems/encounterDirector.js`, `systems/environmentMaterials.js`, `systems/environmentalMachinery.js`, `systems/fields.js`, `systems/flightV3.js`, `systems/fragileCargo.js`, `systems/gamepad.js`, `systems/gyreSnare.js`, `systems/haul.js`, `systems/heistFacilities.js`, `systems/heroManeuvers.js`, `systems/ilexArk.js`, `systems/impulseCharges.js`, `systems/lineHeads.js`, `systems/lootShards.js`, `systems/masslineImpactDamage.js`, `systems/masslineImpacts.js`, `systems/missions.js`, `systems/npcJobsRuntime.js`, `systems/plants/busDoesntMove.js`, `systems/plants/doorstop.js`, `systems/plants/ducklings.js`, `systems/plants/oneYank.js`, `systems/plants/otherSide.js`, `systems/plants/pl263LessonAlongside.js`, `systems/plants/radioObserver.js`, `systems/plants/radioObserverMercy.js`, `systems/plants/snaggedPod.js`, `systems/plants/sweepingLine.js`, `systems/pressTrials.js`, `systems/reactiveMatter.js`, `systems/redKite.js`, `systems/roadRage.js` ×2, `systems/ruckus.js`, `systems/ruud.js`, `systems/ships.js`, `systems/struckBellRuntime.js`, `systems/stuntGrammar.js`, `systems/survivalArena.js`, `systems/survivalResults.js`, `systems/swarmArena.js`, `systems/swarmBossTricks.js`, `systems/swarmCardTricks.js`, `systems/swarmCourseTwists.js`, `systems/swarmDrops.js`, `systems/traffic.js`, `systems/vesper.js`, `systems/volatileExposure.js`, `systems/weapons.js`, `systems/yardSlag.js`, `testing/motionScenarios.js`, `ui/hud.js` | unlisted |
| `pickup:collected` | `core/physics.js`, `systems/combat.js`, `systems/mining.js` ×2, `systems/uniqueWrecks.js` | `audio/audioSystem.js`, `render/renderer.js`, `render/vfx.js`, `systems/cargo.js`, `systems/combat.js`, `systems/economy.js`, `systems/encounterDirector.js`, `systems/faction_meridian.js`, `systems/furnaceIntake.js`, `systems/kilnback.js`, `systems/lawSecurity.js`, `systems/mining.js`, `systems/missions.js`, `systems/onboarding.js`, `systems/palletJack.js`, `systems/plants/litter.js`, `systems/plants/pl257GutterRun.js`, `systems/plants/pl266SomebodysSpare.js`, `systems/plants/radioObserverMercy.js`, `systems/presentationOrchestrator.js`, `systems/scramblePlant.js`, `systems/stuntGrammar.js`, `systems/swarmDrops.js`, `systems/swarmEvents.js`, `systems/swarmFloor.js`, `systems/swarmSupply.js`, `systems/tensionDirector.js`, `systems/tetherGameplay.js`, `systems/traffic.js` ×6, `systems/wexTicket.js`, `systems/world.js` ×4, `ui/floatingText.js`, `ui/hud.js`, `ui/swarmTeaching.js`, `world/anvilOrchardHarvestEncounter.js` | unlisted |
| `pilot:comboDetonated` | `systems/fields.js` | — | unlisted |
| `pilot:levelUp` | `systems/runSession.js` ×2 | `render/vfx.js` | unlisted |
| `pilot:nodeRejected` | `systems/runSession.js` ×2 | — | unlisted |
| `pilot:nodeRequested` | — | `systems/runSession.js` | forwarded |
| `pilot:nodeTaken` | `systems/runSession.js` ×2 | `render/vfx.js` | unlisted |
| `pilot:respecRejected` | `systems/runSession.js` ×3 | `ui/screens/pilotTree.js` | unlisted |
| `pilot:respecRequested` | — | `systems/runSession.js` | forwarded |
| `pilot:respecced` | `systems/runSession.js` | — | unlisted |
| `pilot:xpAwarded` | `systems/runSession.js` | — | unlisted |
| `pilot:xpEarned` | `world/adventureXp.js` | `systems/runSession.js` | unlisted |
| `pirateDisengage:surrenderOffer` | `systems/pirateDisengage.js` | `ui/pirateParleyPrompt.js` | unlisted |
| `pirateDisengage:triggered` | `systems/pirateDisengage.js` ×2 | `systems/aceMemory.js`, `systems/combatOutcome.js`, `systems/encounterDirector.js`, `testing/bots/adventureRoute.js` | unlisted |
| `pirateDisengage:verdict` | `ui/pirateParleyPrompt.js` | `systems/pirateDisengage.js` | forwarded |
| `pirateDisengage:voice` | `systems/pirateDisengage.js` | — | unlisted |
| `pirateDisengage:yieldResolved` | `systems/pirateDisengage.js` ×3 | `ui/pirateParleyPrompt.js` | unlisted |
| `pirateParley:choose` | `systems/lawSecurity.js`, `ui/pirateParleyPrompt.js` | `systems/pirateParley.js` | forwarded |
| `pirateParley:demand` | `systems/pirateParley.js`, `systems/scanner.js` | `ui/pirateParleyPrompt.js`, `ui/sectorLawPresenter.js` | unlisted |
| `pirateParley:resolved` | `systems/pirateParley.js` ×7 | `systems/combatOutcome.js`, `ui/pirateParleyPrompt.js` | unlisted |
| `pirateParley:started` | `systems/pirateParley.js` | `systems/combatOutcome.js` | unlisted |
| `pirateRumor:counterIntel` | `systems/custodyConsequences.js` | `systems/pirateRumor.js` | unlisted |
| `pirateRumor:headline` | — | `ui/marketNews.js` | unlisted |
| `pitborn:cullSettled` | `systems/faction_pitborn.js` | `systems/bandRadio.js` | unlisted |
| `planet:bandFirst` | `systems/planetRuntime.js` | `systems/onboarding.js` | unlisted |
| `planet:collector` | `systems/planetRuntime.js` | `audio/audioSystem.js`, `features/kineticCatalysts/runtime.js`, `render/authoredMotion.js` | unlisted |
| `planet:harvest` | `systems/planetRuntime.js` | `audio/audioSystem.js`, `systems/missions.js` | unlisted |
| `planet:harvestDenied` | `systems/planetRuntime.js` | `audio/audioSystem.js` | unlisted |
| `planet:npcHarvest` | `systems/planetRuntime.js` | — | unlisted |
| `planet:plungeStage` | `systems/planetRuntime.js` ×2 | `audio/audioSystem.js` | unlisted |
| `planet:recoveryBurn` | `systems/planetRuntime.js` | `audio/audioSystem.js` | unlisted |
| `planet:registered` | `systems/planetRuntime.js` | — | unlisted |
| `planet:unregistered` | `systems/planetRuntime.js` | — | unlisted |
| `plants:chasedThief` | `systems/plants/chasedThiefPlant.js` | `systems/bandRadio.js` | unlisted |
| `plants:deadLaneRelit` | — | `systems/bandRadio.js` | unlisted |
| `plants:deadLaneThanks` | — | `systems/bandRadio.js` | unlisted |
| `plants:figurehead` | — | `systems/bandRadio.js` | unlisted |
| `plants:mistakenTow` | — | `systems/bandRadio.js` | unlisted |
| `plants:pl10:freightStowaway` | — | `systems/bandRadio.js` | unlisted |
| `plants:pl111:beatTug` | — | `systems/bandRadio.js` | unlisted |
| `plants:pl135:bellCracked` | `systems/plants/jobBellLoad.js` | `systems/bandRadio.js` | unlisted |
| `plants:pl146:call` | — | `systems/bandRadio.js` | unlisted |
| `plants:pl181:quenched` | — | `systems/bandRadio.js` | unlisted |
| `plants:pl185:lineCut` | — | `systems/bandRadio.js` | unlisted |
| `plants:pl211:kidWonRace` | — | `systems/bandRadio.js` | unlisted |
| `plants:pl245:ring` | — | `systems/plants/radioObserver.js` | unlisted |
| `plants:pl246:taken` | — | `systems/bandRadio.js` | unlisted |
| `plants:pl247:scandal` | — | `systems/bandRadio.js` | unlisted |
| `plants:pl260:fifty` | — | `systems/bandRadio.js` | unlisted |
| `plants:pl285:rescueDue` | — | `systems/combat.js` | unlisted |
| `plants:pl57:fridgeMoved` | — | `systems/bandRadio.js` | unlisted |
| `plants:pl87:applaud` | `ui/physicalJobsPrompt.js` | — | forwarded |
| `plants:radio:beatTugToWreck` | — | `systems/bandRadio.js` | unlisted |
| `plants:radio:bellCracked` | — | `systems/bandRadio.js` | unlisted |
| `plants:radio:ceresBellTwice` | — | `systems/bandRadio.js` | unlisted |
| `plants:radio:fiveTownsOneDay` | — | `systems/bandRadio.js` | unlisted |
| `plants:radio:markAllTowns` | — | `systems/bandRadio.js` | unlisted |
| `plants:radio:threeRaceWins` | — | `systems/bandRadio.js` | unlisted |
| `plants:radioMercy:berthGifted` | — | `systems/bandRadio.js` | unlisted |
| `plants:radioMercy:chalkSeatThreeDays` | — | `systems/bandRadio.js` | unlisted |
| `plants:radioMercy:cleanTakeoffCoached` | — | `systems/bandRadio.js` | unlisted |
| `plants:radioMercy:convoyPacedHome` | — | `systems/bandRadio.js` | unlisted |
| `plants:radioMercy:darkDockClean` | — | `systems/bandRadio.js` | unlisted |
| `plants:radioMercy:dawnWatchHeld` | — | `systems/bandRadio.js` | unlisted |
| `plants:radioMercy:kindnessChalks` | — | `systems/bandRadio.js` | unlisted |
| `plants:radioMercy:leakTowedHome` | — | `systems/bandRadio.js` | unlisted |
| `plants:radioMercy:medalLeftNote` | — | `systems/bandRadio.js` | unlisted |
| `plants:radioMercy:repairWashed` | — | `systems/bandRadio.js` | unlisted |
| `plants:radioMercy:skiffTowedHome` | — | `systems/bandRadio.js` | unlisted |
| `plants:radioMercy:spareLeft` | — | `systems/bandRadio.js` | unlisted |
| `plants:radioMercy:threeYieldsOneShift` | — | `systems/bandRadio.js` | unlisted |
| `plants:strangerDelivered` | — | `systems/bandRadio.js` | unlisted |
| `plants:theArch` | — | `systems/bandRadio.js` | unlisted |
| `plants:weldersSparks` | — | `systems/bandRadio.js` | unlisted |
| `plants:wrongWayStandDown` | `systems/plants/wrongWay.js` | — | unlisted |
| `player:death` | `systems/combat.js` ×2, `systems/world.js` | `audio/audioSystem.js`, `audio/bandScore.js`, `combat/chainKills.js`, `core/simSnapshot.js`, `features/cinderglassJob/runtime.js`, `features/kineticCatalysts/runtime.js`, `features/stormChase/runtime.js`, `render/feel.js`, `render/floorMarks.js`, `render/shipMicroMotion.js`, `render/timeBeats.js`, `render/vfx.js`, `save/saveSystem.js`, `sim/killcamTape.js`, `systems/aceMemory.js`, `systems/aftermathWrecks.js`, `systems/asteroidSites.js`, `systems/bandRadio.js`, `systems/castNotices.js`, `systems/cloak.js`, `systems/crew.js`, `systems/encounterDirector.js`, `systems/flightV3.js`, `systems/flybyFocus.js`, `systems/heldShield.js`, `systems/heroManeuvers.js`, `systems/hullBurst.js`, `systems/input.js`, `systems/launchTotem.js`, `systems/lawSecurity.js`, `systems/lossLedger.js`, `systems/masslineImpacts.js`, `systems/masslineTelemetry.js`, `systems/missions.js`, `systems/momentDetector.js`, `systems/onboarding.js`, `systems/plants/pl88Crowd.js`, `systems/shieldPylons.js`, `systems/shipjack.js`, `systems/special500DeathBell.js`, `systems/special500ReadEverything.js`, `systems/stuntGrammar.js`, `systems/surrenderRecovery.js`, `systems/survivalResults.js`, `systems/survivalRun.js`, `systems/survivorPod.js`, `systems/telekinesis.js`, `systems/telemetry.js`, `systems/tetherGameplay.js`, `systems/world.js`, `systems/yardRaid.js`, `testing/bots/runner.js`, `ui/blackFlag.js`, `ui/confirm.js`, `ui/hud.js`, `ui/impoundPayPrompt.js`, `ui/input.js`, `ui/logbookRecap.js`, `ui/stuckTowPrompt.js`, `ui/survivalHud.js` | unlisted |
| `player:died` | — | `systems/stuntGrammar.js` | unlisted |
| `player:docked` | — | `features/rigWorkshop/presentation.js`, `features/rigWorkshop/runtime.js` | unlisted |
| `player:recoveryFailed` | `systems/combat.js` | `ui/screens/gameOver.js` | unlisted |
| `player:recoveryRequested` | `ui/screens/gameOver.js` ×2 | `systems/combat.js` | forwarded |
| `player:respawn` | `systems/combat.js` | `audio/audioSystem.js`, `features/cinderglassJob/runtime.js`, `render/renderer.js`, `render/shipMicroMotion.js`, `save/saveSystem.js` ×2, `sim/killcamTape.js`, `systems/capitalBossEncounters.js`, `systems/flightV3.js`, `systems/heroManeuvers.js`, `systems/input.js`, `systems/masslineImpacts.js`, `systems/missions.js`, `systems/telemetry.js`, `systems/tetherGameplay.js`, `ui/hud.js`, `ui/screens/gameOver.js` | unlisted |
| `player:scannedByPatrol` | `systems/economy.js` | `render/authoredMotion.js`, `render/vfx.js`, `systems/faction_verge.js`, `systems/lawSecurity.js`, `systems/missions.js` | unlisted |
| `player:verb` | — | `systems/telemetry.js` | unlisted |
| `poi:behaviorGuidance` | `systems/livingPoiBehaviors.js` | — | unlisted |
| `poi:behaviorOutcome` | `systems/livingPoiBehaviors.js` | `systems/regionalEcology.js` | unlisted |
| `poi:behaviorPlanned` | `systems/livingPoiBehaviors.js` | — | unlisted |
| `poi:behaviorProgress` | `systems/livingPoiBehaviors.js` | — | unlisted |
| `poi:behaviorReadout` | `systems/livingPoiBehaviors.js` ×2 | — | unlisted |
| `poi:cargoObserved` | `systems/livingPoiBehaviors.js` | — | unlisted |
| `poi:discovered` | `systems/world.js` ×5 | `audio/audioSystem.js`, `systems/encounterDirector.js`, `systems/tensionDirector.js`, `systems/world.js`, `world/adventureXp.js` | unlisted |
| `poi:identified` | `systems/world.js` ×2 | `systems/encounterDirector.js`, `systems/missions.js`, `systems/v2FlavorRuntime.js`, `systems/world.js` | unlisted |
| `poi:interact` | — | `systems/livingPoiBehaviors.js` | unlisted |
| `postEndingReplay:available` | `systems/postEndingReplay.js` | — | unlisted |
| `postEndingReplay:choiceAvailable` | `systems/postEndingReplay.js` | — | unlisted |
| `postEndingReplay:cycleCompleted` | `systems/postEndingReplay.js` | `systems/sectorSim.js`, `ui/screens/missionLog.js` | unlisted |
| `postEndingReplay:route` | `systems/postEndingReplay.js` | `ui/screens/missionLog.js` | unlisted |
| `postEndingReplay:stageSettled` | `systems/postEndingReplay.js` | — | unlisted |
| `presentation:audioCue` | `render/vfx.js`, `systems/presentationAdapters.js` ×2 | — | known-unforwarded |
| `presentation:cameraCue` | `systems/presentationAdapters.js` | — | unlisted |
| `presentation:caption` | `audio/audioSystem.js`, `features/breakwaterSpur/presentation.js`, `features/salvageTender/presentation.js`, `systems/asteroidSites.js` ×2, `systems/factionPresence.js` ×5, `systems/presentationAdapters.js`, `systems/shipjack.js`, `systems/story.js` ×2 | `ui/hud.js`, `ui/station/stationArrival.js`, `ui/station/stationLife.js` | known-unforwarded |
| `presentation:cue` | `features/derelictExpedition/runtime.js`, `systems/aftermathWrecks.js`, `systems/cargo.js`, `systems/planetRuntime.js`, `systems/presentationOrchestrator.js` ×2, `systems/salvageActions.js` ×2 | `audio/audioSystem.js`, `render/vfx.js` ×2, `systems/presentationAdapters.js` | unlisted |
| `presentation:cueApplied` | `systems/presentationAdapters.js` | — | unlisted |
| `presentation:cueSuppressed` | `systems/presentationOrchestrator.js` ×2 | — | unlisted |
| `presentation:powerOutcome` | `systems/powerVerbs.js` | `render/vfx.js`, `systems/survivalRecords.js` ×2, `ui/orrery/hudAdapter.js` | unlisted |
| `presentation:rewardLanded` | `render/vfx/updates/worldUpdates.js` | `audio/audioSystem.js`, `ui/floatingText.js` | known-unforwarded |
| `presentation:uiCue` | `systems/presentationAdapters.js` ×2 | — | unlisted |
| `presentation:vfxCue` | `combat/kernel.js`, `combat/passageTraps.js`, `features/towjaw/presentation.js`, `render/feel.js`, `render/vfx/handlers/shipDeathHandlers.js`, `systems/adventureArenaSites.js`, `systems/bombs.js`, `systems/capitalBossRuntime.js`, `systems/fields.js` ×4, `systems/hullBurst.js` ×5, `systems/massSeed.js` ×4, `systems/masslineThrow.js`, `systems/missions.js` ×2, `systems/planetRuntime.js`, `systems/plants/heistNinthMouthDoor.js`, `systems/plants/jobBellLoad.js`, `systems/plants/jobPlateWithYourName.js`, `systems/plants/jobWrongAddress.js`, `systems/plants/pl17OldRacer.js`, `systems/plants/pl21Lamplighter.js`, `systems/plants/pl27RejectedPlates.js`, `systems/plants/pl47HotContainer.js`, `systems/plants/pl49WeddingConvoy.js`, `systems/plants/pl64TheHeckler.js`, `systems/plants/pl68Leftovers.js`, `systems/plants/pl73RibStreetBall.js`, `systems/plants/pl76LighthouseBeam.js`, `systems/plants/pl88Crowd.js`, `systems/plants/tumblerVaultHeist.js`, `systems/presentationAdapters.js`, `systems/special500DockLedger.js`, `systems/special500Spectacle.js` ×2, `systems/stageKillers.js` ×2, `systems/stationParts.js`, `systems/swarmFloor.js`, `systems/swarmJuice.js`, `systems/tumbleStates.js` ×2, `systems/volatileExposure.js` ×2, `systems/weapons.js` ×4 | `render/vfx.js` | known-unforwarded |
| `projectile:bounced` | `systems/weapons.js` | `render/vfx.js`, `systems/survivalResults.js` | unlisted |
| `projectile:hit` | `core/physics.js` ×2, `systems/sectorSim.js` | `audio/audioSystem.js`, `combat/tetherWebs.js`, `render/vfx.js`, `runtime/laneSimulationService.js`, `systems/bombs.js`, `systems/combat.js`, `systems/gamepad.js`, `systems/missions.js`, `systems/mobile/bridge.js`, `systems/plants/passageWork.js`, `systems/tacticalAI.js`, `systems/weapons.js` | unlisted |
| `projectile:nearMiss` | `core/physics.js` | `audio/audioSystem.js`, `systems/deedRecord.js`, `systems/presentationOrchestrator.js`, `ui/hud.js` | unlisted |
| `projectile:pierced` | `systems/weapons.js` | `systems/survivalResults.js`, `systems/swarmCardTricks.js` | unlisted |
| `projectile:spent` | `systems/weapons.js` | `systems/swarmCardTricks.js` | unlisted |
| `quill:archiveRebound` | `systems/quill.js` | — | unlisted |
| `quill:errandAnswered` | `systems/quill.js` | — | unlisted |
| `quill:errandArmed` | `systems/quill.js` | — | unlisted |
| `quill:folioBurned` | `systems/quill.js` | — | unlisted |
| `quill:folioMinted` | `systems/quill.js` | — | unlisted |
| `quill:folioSeized` | `systems/quill.js` | — | unlisted |
| `quill:folioSold` | `systems/quill.js` | — | unlisted |
| `quill:forgeryDetected` | `systems/quill.js` | — | unlisted |
| `quill:redactorKilled` | `systems/quill.js` | — | unlisted |
| `quill:redactorSpawned` | `systems/quill.js` | — | unlisted |
| `quill:redactorWithdrew` | `systems/quill.js` | — | unlisted |
| `race:abort` | `ui/racingHud.js` | `systems/missions.js` | forwarded |
| `race:armed` | `ui/racingLaunch.js` | `ui/racingHud.js` | known-unforwarded |
| `race:ended` | `systems/missions.js` | `ui/racingHud.js` | unlisted |
| `race:launchFailed` | `ui/racingLaunch.js` | `save/saveSystem.js`, `ui/racingHud.js` | forwarded |
| `race:reset` | `ui/racingHud.js` | `systems/missions.js` | forwarded |
| `race:restart` | `ui/input.js`, `ui/racingHud.js` | `systems/missions.js` | forwarded |
| `race:restarted` | `systems/missions.js` | `ui/racingHud.js` | unlisted |
| `race:rivalAnchorUsed` | `missions/racingOpponents.js` | — | unlisted |
| `race:rivalFinished` | `missions/racingOpponents.js` | — | unlisted |
| `race:setPieceWarning` | `missions/racingSetPieces.js` ×2 | — | unlisted |
| `race:takedown` | `missions/racingOpponents.js` ×2 | `ui/racingHud.js` | unlisted |
| `race:toggleView` | `ui/input.js` ×3 | `ui/racingHud.js` | known-unforwarded |
| `range:opened` | `ui/screens/range.js` | `systems/onboarding.js` | forwarded |
| `ravel:cast` | `systems/ravel.js` | — | unlisted |
| `ravel:destroyed` | `systems/ravel.js` | — | unlisted |
| `ravel:hit` | `systems/ravel.js` | — | unlisted |
| `ravel:pacified` | `systems/ravel.js` | — | unlisted |
| `ravel:telegraph` | `systems/ravel.js` | — | unlisted |
| `ravel:unthreaded` | `systems/ravel.js` | — | unlisted |
| `ravel:voice` | `systems/ravel.js` | — | unlisted |
| `reactiveMatter:cues` | `systems/reactiveMatter.js` | — | unlisted |
| `recovery:choose` | `ui/recoveryEncounterPrompt.js` | `systems/recoveryEncounter.js` | forwarded |
| `recovery:completed` | `systems/recoveryEncounter.js` | `systems/stationContacts.js`, `ui/recoveryEncounterPrompt.js` | unlisted |
| `recovery:decisionReady` | `systems/recoveryEncounter.js` | `ui/recoveryEncounterPrompt.js` | unlisted |
| `recovery:defenseAwake` | `systems/recoveryEncounter.js` | `ui/recoveryEncounterPrompt.js` | unlisted |
| `recovery:hazardCleared` | `systems/recoveryEncounter.js` | `ui/recoveryEncounterPrompt.js` | unlisted |
| `recovery:identified` | `systems/recoveryEncounter.js` | `ui/recoveryEncounterPrompt.js` | unlisted |
| `recovery:readout` | `systems/recoveryEncounter.js` | `ui/recoveryEncounterPrompt.js` | unlisted |
| `recovery:receipt` | `systems/recoveryEncounter.js` ×2 | — | unlisted |
| `recovery:retryAvailable` | `systems/recoveryEncounter.js` ×3 | `ui/recoveryEncounterPrompt.js` | unlisted |
| `recovery:started` | `systems/recoveryEncounter.js` | `ui/recoveryEncounterPrompt.js`, `ui/sectorLawPresenter.js` | unlisted |
| `recovery:vent` | `ui/recoveryEncounterPrompt.js` | `systems/recoveryEncounter.js` | forwarded |
| `redKite:aborted` | `systems/redKite.js` | `ui/redKitePrompt.js` | unlisted |
| `redKite:course` | `ui/redKitePrompt.js` | `systems/redKite.js` | forwarded |
| `redKite:finished` | `systems/redKite.js` | — | unlisted |
| `redKite:offer` | `systems/redKite.js` | `ui/redKitePrompt.js` | unlisted |
| `redKite:start` | `ui/redKitePrompt.js` | `systems/redKite.js` | forwarded |
| `redKite:started` | `systems/redKite.js` | `ui/redKitePrompt.js` | unlisted |
| `regionalEcology:applied` | `systems/regionalEcology.js` | `ui/sectorPostcard.js` | unlisted |
| `regionalEcology:changed` | `systems/regionalEcology.js` ×4 | `ui/sectorPostcard.js` | unlisted |
| `relic:fitted` | `data/relics.js` | `systems/castNotices.js` | unlisted |
| `render:canvas-replaced` | `render/renderer.js` | `core/inputCapture.js`, `ui/worldObjectInteraction.js` | known-unforwarded |
| `render:sectorArrivalFailed` | `render/renderer.js` | `ui/loadingPresenter.js` | known-unforwarded |
| `repair:canisterApplied` | `systems/combat.js` | — | unlisted |
| `rescuedWorker:returned` | `systems/rescuedWorkerReturn.js` | — | unlisted |
| `research:pointsChanged` | `systems/missionObjectiveOps.js` ×4, `systems/missionStoryOps.js`, `systems/missions.js` ×2 | `ui/alerts.js` | unlisted |
| `resonance:patrolQueued` | `systems/encounterDirector.js` | — | unlisted |
| `resonance:scanCompleted` | `systems/scanner.js` | `systems/encounterDirector.js` | unlisted |
| `rhythm:phase` | `systems/encounterDirector.js` | `systems/telemetry.js` | unlisted |
| `rigWorkshop:cargoCaptured` | `features/rigWorkshop/physics.js` | — | unlisted |
| `rigWorkshop:changed` | `features/rigWorkshop/runtime.js` | — | unlisted |
| `rigWorkshop:choose` | `features/rigWorkshop/presentation.js` | `features/rigWorkshop/runtime.js` | forwarded |
| `rigWorkshop:delivered` | `features/rigWorkshop/jobs.js` | — | unlisted |
| `rigWorkshop:edited` | `features/rigWorkshop/physics.js` | `features/rigWorkshop/runtime.js` | unlisted |
| `rigWorkshop:failed` | `features/rigWorkshop/physics.js` ×2 | `features/rigWorkshop/runtime.js` | unlisted |
| `rigWorkshop:feedback` | `features/rigWorkshop/runtime.js` | `features/rigWorkshop/presentation.js` | unlisted |
| `rigWorkshop:jointBroken` | `features/rigWorkshop/physics.js` ×2 | `features/rigWorkshop/runtime.js` | unlisted |
| `rigWorkshop:power` | `features/rigWorkshop/physics.js` | — | unlisted |
| `rigWorkshop:prompt` | `features/rigWorkshop/runtime.js` | `features/rigWorkshop/presentation.js`, `features/rigWorkshop/view.js` | unlisted |
| `rigWorkshop:promptClosed` | `features/rigWorkshop/runtime.js` | `features/rigWorkshop/presentation.js` | unlisted |
| `rigWorkshop:repaired` | `features/rigWorkshop/physics.js` ×2 | — | unlisted |
| `rigWorkshop:strain` | `features/rigWorkshop/physics.js` | `features/rigWorkshop/runtime.js` | unlisted |
| `rigWorkshop:undo` | `features/rigWorkshop/physics.js` | — | unlisted |
| `rookWreck:appraised` | `systems/rookBooth.js` | — | unlisted |
| `rookWreck:countered` | `systems/rookBooth.js` | — | unlisted |
| `rookWreck:delivered` | `systems/rookBooth.js` | `systems/missions.js` | unlisted |
| `rookWreck:disputeFiled` | `systems/rookBooth.js` | — | unlisted |
| `rookWreck:offerLapsed` | `systems/rookBooth.js` | — | unlisted |
| `rookWreck:padRefused` | `systems/rookBooth.js` | — | unlisted |
| `rubric:destroyed` | `systems/rubric.js` | — | unlisted |
| `rubric:last` | `systems/rubric.js` | — | unlisted |
| `rubric:marked` | `systems/rubric.js` | — | unlisted |
| `ruckus:pulse` | `systems/ruckus.js` | — | unlisted |
| `ruckus:retrieved` | `systems/ruckus.js` | — | unlisted |
| `ruckus:state` | `systems/ruckus.js` | — | unlisted |
| `ruckus:voice` | `systems/ruckus.js` | — | unlisted |
| `rumor:ghostConvoy` | `systems/lossLedger.js` | `ui/station/barContacts.js` | unlisted |
| `run:arenaIntroComplete` | `systems/survivalAnnounce.js` | `systems/survivalRun.js` | unlisted |
| `run:awardRequested` | `systems/battle.js`, `systems/survivalDraft.js` ×6, `systems/survivalRewards.js` ×9, `systems/survivalRun.js` ×5, `systems/swarmChain.js` ×2, `systems/swarmDrops.js`, `systems/swarmEvents.js` ×2, `systems/swarmFloor.js` ×3, `ui/sandbox/sandboxSetup.js` ×2 | `systems/runSession.js`, `systems/swarmDrops.js` | forwarded |
| `run:awarded` | `systems/runSession.js` | `runtime/laneSimulationService.js`, `systems/survivalResults.js`, `systems/survivalRun.js`, `systems/swarmFloor.js`, `ui/floatingText.js`, `ui/survivalHud.js`, `ui/swarmJuiceHud.js` | unlisted |
| `run:beginRequested` | `ui/sandbox/sandboxSetup.js` ×2 | `systems/runSession.js` | forwarded |
| `run:breathEndRequested` | `systems/foundrySafeRoom.js` | `systems/survivalRun.js` | forwarded |
| `run:circuitChoiceApplied` | `systems/survivalRun.js` ×38 | `systems/runSession.js`, `systems/survivalDraft.js` | unlisted |
| `run:circuitChoiceRequested` | `systems/survivalDraft.js` ×2 | `systems/survivalRun.js` | unlisted |
| `run:comboSeen` | `systems/swarmCardTricks.js` ×2 | `systems/swarmJuice.js` | unlisted |
| `run:draftOffered` | `systems/survivalDraft.js` ×4 | `ui/pilotCards.js` | unlisted |
| `run:draftPickRejected` | `systems/survivalDraft.js` ×5 | `ui/screens/crucibleDraft.js` | unlisted |
| `run:draftPickRequested` | `ui/screens/crucibleDraft.js` ×3 | `systems/survivalDraft.js` | forwarded |
| `run:draftRerollRejected` | `systems/survivalDraft.js` ×3 | — | unlisted |
| `run:draftRerollRequested` | `ui/screens/crucibleDraft.js` | `systems/survivalDraft.js` | forwarded |
| `run:draftRerolled` | `systems/survivalDraft.js` | — | unlisted |
| `run:draftResolved` | `systems/survivalDraft.js` | `core/hitchRecorder.js`, `systems/castNotices.js`, `systems/survivalAnnounce.js`, `systems/survivalRun.js`, `ui/freightTalk.js` | unlisted |
| `run:endRequested` | `save/saveSystem.js`, `systems/survivalResults.js` ×2, `systems/survivalRun.js` ×3 | `systems/runSession.js` | unlisted |
| `run:ended` | `systems/runSession.js` | `audio/audioSystem.js`, `audio/bandScore.js`, `combat/tetherWebs.js`, `core/hitchRecorder.js`, `features/shipbreakingYard/browser.js`, `features/shipbreakingYard/presentation.js`, `render/feel.js`, `render/renderer.js` ×3, `systems/capitalBossEncounters.js`, `systems/combat.js` ×2, `systems/fields.js`, `systems/gyreSnare.js`, `systems/haul.js`, `systems/heroManeuvers.js`, `systems/mines.js`, `systems/survivalAnnounce.js`, `systems/survivalArena.js`, `systems/survivalDraft.js`, `systems/survivalResults.js`, `systems/survivalRun.js`, `systems/survivalWave.js`, `systems/swarmArena.js`, `systems/swarmBossTricks.js`, `systems/swarmCardTricks.js`, `systems/swarmChain.js`, `systems/swarmCourseTwists.js`, `systems/swarmDares.js`, `systems/swarmDrops.js`, `systems/swarmElites.js`, `systems/swarmEvents.js`, `systems/swarmFortify.js`, `systems/swarmJuice.js`, `systems/swarmLegendaries.js`, `systems/swarmSupply.js`, `systems/telekinesis.js`, `ui/alerts.js`, `ui/capitalBossOverlayMount.js`, `ui/contextWheel.js`, `ui/hud.js` ×4, `ui/loadingPresenter.js`, `ui/pilotCards.js`, `ui/stuntCallout.js`, `ui/survivalHud.js`, `ui/swarmJuiceHud.js`, `ui/swarmTeaching.js` | unlisted |
| `run:extractionRequested` | `systems/survivalExtraction.js` | `systems/survivalRun.js` | forwarded |
| `run:launchDarkChanged` | `systems/runSession.js` | — | unlisted |
| `run:launchDarkRequested` | `systems/launchTotem.js` | `systems/runSession.js` | unlisted |
| `run:levelUp` | `systems/runSession.js` | `audio/bandScore.js`, `ui/survivalHud.js` | unlisted |
| `run:loadoutReady` | `ui/sandbox/sandboxSetup.js` | `systems/ships.js`, `systems/survivalRun.js`, `systems/swarmSupply.js`, `systems/world.js` | forwarded |
| `run:modifierChosen` | `systems/survivalDraft.js` | `systems/survivalRun.js` | unlisted |
| `run:modifierRecordRequested` | `systems/survivalDraft.js` ×4, `systems/survivalRun.js`, `systems/swarmFloor.js` ×2, `ui/sandbox/sandboxSetup.js` | `systems/runSession.js` | forwarded |
| `run:modifierRecorded` | `systems/runSession.js` | — | unlisted |
| `run:objectiveKill` | `systems/survivalWave.js` | `ui/swarmJuiceHud.js` | unlisted |
| `run:openingLessonReleased` | `systems/survivalWave.js` | `systems/survivalAnnounce.js`, `systems/survivalArena.js`, `systems/swarmArena.js` | unlisted |
| `run:openingPrepareRequested` | `ui/sandbox/sandboxSetup.js` | `systems/survivalRun.js` | forwarded |
| `run:pilotCardChosen` | `systems/runSession.js` ×2 | `systems/survivalRecords.js`, `systems/swarmDares.js`, `ui/pilotCards.js` | unlisted |
| `run:pilotCardRejected` | `systems/runSession.js` ×4 | `ui/pilotCards.js` | unlisted |
| `run:pilotCardRequested` | — | `systems/runSession.js` | forwarded |
| `run:pilotOfferRerolled` | `systems/runSession.js` | — | unlisted |
| `run:pilotOffered` | `systems/runSession.js` ×3 | `audio/audioSystem.js` | unlisted |
| `run:pilotRerollRejected` | `systems/runSession.js` ×3 | `ui/pilotCards.js` | unlisted |
| `run:pilotRerollRequested` | — | `systems/runSession.js` | forwarded |
| `run:primitiveRanked` | `systems/runSession.js` | `systems/swarmJuice.js` | unlisted |
| `run:purchaseResolved` | `systems/runSession.js` ×2 | — | unlisted |
| `run:refitChanged` | `systems/survivalDraft.js` | `ui/screens/crucibleDraft.js` | unlisted |
| `run:refitCloseRequested` | `ui/screens/crucibleDraft.js` ×2 | `systems/survivalDraft.js` | forwarded |
| `run:refitClosed` | `systems/survivalDraft.js` | `systems/survivalRun.js` | unlisted |
| `run:refitFitRequested` | — | `systems/survivalDraft.js` | forwarded |
| `run:refitOffered` | `systems/survivalDraft.js` ×2 | — | unlisted |
| `run:refitSellRequested` | `ui/screens/crucibleDraft.js` | `systems/survivalDraft.js` | forwarded |
| `run:refitStripRequested` | — | `systems/survivalDraft.js` | forwarded |
| `run:resultsReady` | `systems/survivalResults.js` ×2 | `systems/achievements.js`, `ui/alerts.js`, `ui/capitalBossOverlayMount.js`, `ui/hud.js` ×2, `ui/stuntCallout.js`, `ui/swarmTeaching.js`, `ui/uiRoot.js` | unlisted |
| `run:retireRequested` | `ui/screens/pause.js` | `systems/runSession.js` | forwarded |
| `run:roleProblemStamped` | `systems/survivalSwarm.js` | — | unlisted |
| `run:shopPurchased` | `systems/survivalDraft.js` ×7 | `ui/screens/crucibleDraft.js` | unlisted |
| `run:spendRejected` | `systems/runSession.js` | `runtime/laneSimulationService.js`, `systems/survivalDraft.js`, `systems/swarmFloor.js`, `ui/screens/crucibleDraft.js` | unlisted |
| `run:spendRequested` | `systems/survivalDraft.js` ×2, `systems/survivalRun.js` ×4, `systems/survivalWave.js`, `systems/swarmCourseTwists.js`, `systems/swarmFloor.js` ×5 | `systems/runSession.js` | unlisted |
| `run:spent` | `systems/runSession.js` ×2 | `systems/survivalDraft.js`, `systems/swarmFloor.js` | unlisted |
| `run:starChanged` | `systems/runSession.js` | — | unlisted |
| `run:starRequested` | — | `systems/runSession.js` | unlisted |
| `run:started` | `systems/runSession.js` | `audio/audioSystem.js`, `audio/bandScore.js`, `render/feel.js`, `render/floorMarks.js`, `render/renderer.js`, `render/shipMicroMotion.js`, `render/vfx.js` ×3, `runtime/entityVitals.js`, `save/saveSystem.js`, `sim/killcamTape.js`, `systems/achievements.js`, `systems/castNotices.js`, `systems/combatOutcome.js`, `systems/freightLane.js`, `systems/gamepad.js`, `systems/haul.js`, `systems/momentDetector.js`, `systems/plants/pl70HadEnough.js`, `systems/stuntGrammar.js`, `systems/survivalAnnounce.js`, `systems/survivalRecords.js`, `systems/survivalResults.js`, `systems/survivalRun.js`, `systems/swarmArena.js`, `systems/swarmBossTricks.js`, `systems/swarmCardTricks.js`, `systems/swarmChain.js`, `systems/swarmCourseTwists.js`, `systems/swarmDares.js`, `systems/swarmDrops.js`, `systems/swarmElites.js`, `systems/swarmEvents.js`, `systems/swarmFortify.js`, `systems/swarmJuice.js`, `systems/swarmLegendaries.js`, `systems/swarmSupply.js`, `systems/telekinesis.js`, `systems/travelLanes.js`, `ui/alerts.js`, `ui/contextWheel.js`, `ui/freightTalk.js`, `ui/masslineHud.js`, `ui/orrery/hudAdapter.js`, `ui/pilotCards.js`, `ui/screens/crucible.js`, `ui/stuntCallout.js`, `ui/survivalHud.js`, `ui/swarmJuiceHud.js`, `ui/swarmTeaching.js`, `ui/uiRoot.js` | unlisted |
| `run:swarmDeepContinued` | `systems/survivalRun.js` | `systems/survivalResults.js`, `ui/loadingPresenter.js`, `ui/uiRoot.js` | unlisted |
| `run:swarmDeepRequested` | `ui/screens/crucible.js` ×2 | `systems/survivalRun.js` | forwarded |
| `run:systemEvent` | `systems/survivalRun.js` | — | unlisted |
| `run:threatRequested` | `systems/survivalWave.js` | `systems/runSession.js` | unlisted |
| `run:transitionRequested` | `systems/survivalRun.js` ×4 | `systems/runSession.js` | unlisted |
| `run:transitioned` | `systems/runSession.js` | `audio/bandScore.js`, `core/hitchRecorder.js`, `systems/combat.js` ×2, `systems/fields.js`, `systems/mines.js`, `systems/runSession.js`, `systems/survivalAnnounce.js`, `systems/survivalDraft.js`, `systems/survivalResults.js`, `systems/survivalRun.js`, `systems/survivalWave.js`, `systems/swarmCourseTwists.js`, `systems/swarmDrops.js`, `systems/swarmSupply.js`, `systems/telekinesis.js`, `ui/loadingPresenter.js` | unlisted |
| `run:waveCleared` | `runtime/laneSimulationService.js` | `render/renderer.js`, `systems/achievements.js`, `systems/fields.js`, `systems/mines.js`, `systems/stuntGrammar.js`, `systems/survivalAnnounce.js`, `systems/survivalArena.js`, `systems/survivalResults.js`, `systems/swarmBossTricks.js`, `systems/swarmCardTricks.js`, `systems/swarmCourseTwists.js`, `systems/swarmEvents.js`, `systems/swarmLegendaries.js`, `systems/telemetry.js`, `testing/bots/runner.js` | unlisted |
| `run:waveIntroComplete` | `systems/survivalAnnounce.js` | `systems/survivalRun.js` | unlisted |
| `run:waveMaterialized` | `systems/survivalWave.js` ×2 | `systems/capitalBossEncounters.js`, `systems/survivalAnnounce.js` | unlisted |
| `run:wavePlanFailed` | `systems/survivalRun.js` ×2 | `systems/survivalResults.js` | unlisted |
| `run:wavePlanned` | `systems/survivalRun.js` | `render/renderer.js` ×2, `systems/capitalBossEncounters.js`, `systems/combat.js` ×2, `systems/stuntGrammar.js`, `systems/survivalAnnounce.js`, `systems/survivalArena.js`, `systems/survivalWave.js`, `systems/swarmArena.js`, `systems/swarmBossTricks.js`, `systems/swarmCourseTwists.js`, `systems/swarmFortify.js`, `systems/swarmJuice.js`, `systems/telemetry.js`, `systems/tetherGameplay.js`, `ui/alerts.js`, `ui/survivalHud.js` | unlisted |
| `run:waveProgress` | `systems/survivalWave.js` ×3 | `audio/bandScore.js`, `render/renderer.js`, `systems/survivalArena.js`, `systems/swarmCourseTwists.js`, `ui/hud.js`, `ui/survivalHud.js` | unlisted |
| `run:waveStarted` | `systems/survivalRun.js` | `audio/bandScore.js`, `systems/survivalAnnounce.js`, `systems/survivalRecords.js`, `systems/survivalResults.js`, `systems/survivalWave.js`, `systems/swarmArena.js`, `systems/swarmBossTricks.js`, `systems/swarmCourseTwists.js`, `systems/swarmEvents.js`, `systems/swarmJuice.js`, `ui/floatingText.js`, `ui/screens/pause.js`, `ui/swarmTeaching.js` | unlisted |
| `ruud:cut` | `systems/ruud.js` | — | unlisted |
| `ruud:spared` | `systems/ruud.js` | — | unlisted |
| `ruud:stamp` | `systems/ruud.js` | — | unlisted |
| `ruud:voice` | `systems/ruud.js` ×2 | — | unlisted |
| `sable:demonstrated` | `ui/station/screens/shipworks.js` | `systems/sableVenn.js` | forwarded |
| `salvage:actionRead` | `systems/salvageActions.js` | — | unlisted |
| `salvage:bayCashedIn` | `systems/cargo.js` | `systems/onboarding.js` | unlisted |
| `salvage:changed` | `systems/cargo.js` ×2 | `systems/onboarding.js`, `ui/cargoBag.js` | unlisted |
| `salvage:claimJumped` | `systems/mining.js` | `systems/missions.js`, `systems/provenanceLedger.js` | unlisted |
| `salvage:communicatorFound` | `systems/salvage.js` | `systems/encounterDirector.js`, `systems/story.js`, `ui/wreckChoicePrompt.js` | unlisted |
| `salvage:completed` | `systems/gravedigger.js`, `systems/haul.js`, `systems/mining.js` ×2, `systems/rookBooth.js`, `systems/yardWinch.js` | `features/salvageOutfits/index.js`, `render/vfx.js`, `systems/aftermathWrecks.js`, `systems/gravedigger.js`, `systems/lastShift.js`, `systems/lawSecurity.js`, `systems/livingPoiBehaviors.js`, `systems/missions.js` ×2, `systems/recoveryEncounter.js`, `systems/story.js`, `systems/uniqueWrecks.js`, `systems/world.js`, `systems/worldPressure.js` | unlisted |
| `salvage:cookerFlight` | `systems/salvageActions.js` | — | unlisted |
| `salvage:coreDetonated` | `systems/salvageActions.js` | — | unlisted |
| `salvage:coreEjected` | `systems/salvageActions.js` | `render/authoredMotion.js` | unlisted |
| `salvage:cutComplete` | `systems/mining.js` | `audio/audioSystem.js`, `audio/bandScore.js`, `render/authoredMotion.js`, `render/vfx.js` | unlisted |
| `salvage:fieldVulture` | — | `systems/salvage.js` | unlisted |
| `salvage:npcExtraction` | `systems/trafficRoleOps.js` | `render/authoredMotion.js` | unlisted |
| `salvage:npcUnload` | `features/salvageOutfits/physical.js`, `systems/trafficCausalChainOps.js` | `systems/economy.js` | unlisted |
| `salvage:placed` | `systems/salvage.js` | `systems/lossInvestigation.js`, `systems/npcJobsRuntime.js`, `systems/recoveryEncounter.js`, `systems/survivorPod.js` | unlisted |
| `salvage:reactorBurst` | `systems/salvageActions.js` | `systems/recoveryEncounter.js` | unlisted |
| `salvage:reactorTowedClear` | `systems/salvageActions.js` | `systems/recoveryEncounter.js`, `systems/salvage.js` | unlisted |
| `salvage:reactorVented` | `systems/salvageActions.js` | `systems/recoveryEncounter.js` | forwarded |
| `salvage:sortDelivered` | `systems/salvage.js` | — | unlisted |
| `salvage:sortImpact` | `systems/salvage.js` | — | unlisted |
| `salvage:sortLost` | `systems/salvage.js` | — | unlisted |
| `salvage:sortSeparated` | `systems/salvage.js` | — | unlisted |
| `salvage:ventReactor` | `systems/recoveryEncounter.js` | `systems/salvageActions.js` | unlisted |
| `salvageOutfits:agreement` | `features/salvageOutfits/index.js` ×2 | — | unlisted |
| `salvageOutfits:choose` | `features/salvageOutfits/presentation.js` | `features/salvageOutfits/index.js` | forwarded |
| `salvageOutfits:completed` | `features/salvageOutfits/index.js` | — | unlisted |
| `salvageOutfits:delivered` | `features/salvageOutfits/index.js` | — | unlisted |
| `salvageOutfits:mistake` | `features/salvageOutfits/index.js` | — | unlisted |
| `salvageOutfits:offer` | `features/salvageOutfits/index.js` ×3 | `features/salvageOutfits/presentation.js` | unlisted |
| `salvageOutfits:offerClosed` | `features/salvageOutfits/index.js` | `features/salvageOutfits/presentation.js` | unlisted |
| `salvageOutfits:radio` | `features/salvageOutfits/index.js` | `features/salvageOutfits/presentation.js`, `ui/voiceArbiter.js` | unlisted |
| `salvageTender:action` | `features/salvageTender/prompts.js` | `features/salvageTender/runtime.js` | forwarded |
| `salvageTender:close` | `features/salvageTender/runtime.js` | `features/salvageTender/prompts.js` | unlisted |
| `salvageTender:cue` | `features/salvageTender/runtime.js` | `features/salvageTender/presentation.js` | unlisted |
| `salvageTender:disabled` | `features/salvageTender/physical.js` | `features/salvageTender/runtime.js` | unlisted |
| `salvageTender:discovered` | `features/salvageTender/runtime.js` | — | unlisted |
| `salvageTender:inspect` | — | `features/salvageTender/runtime.js` | forwarded |
| `salvageTender:offer` | `features/salvageTender/runtime.js` | `features/proExperiencesBrowser.js`, `features/salvageTender/prompts.js` | unlisted |
| `salvageTender:podPatched` | `features/salvageTender/physical.js` | — | unlisted |
| `salvageTender:rackReleased` | `features/salvageTender/physical.js` | `features/salvageTender/runtime.js` | unlisted |
| `salvageTender:reset` | `features/salvageTender/runtime.js` ×2 | `features/salvageTender/presentation.js` | unlisted |
| `save:backup` | `save/writer.js` | `ui/screens/saveLoad.js` | unlisted |
| `save:completed` | `save/writer.js` | `core/gameStartRecovery.js`, `save/storageHealth.js` ×2, `ui/screens/saveLoad.js`, `ui/toasts.js`, `ui/uiRoot.js` | unlisted |
| `save:deleted` | `runtime/laneSystemFacades.js`, `save/saveSystem.js` ×2 | `core/gameStartRecovery.js`, `ui/screens/saveLoad.js` | known-unforwarded |
| `save:dirty` | `features/industrialDisasters/runtime.js`, `features/shipbreakingYard/runtime.js` ×3, `shipjack/fleetOperations.js` ×3, `systems/ruckus.js`, `systems/shipjack.js` | `save/saveSystem.js` | unlisted |
| `save:durabilitySettled` | `runtime/laneSimulationService.js` ×6 | `runtime/laneSystemFacades.js` | unlisted |
| `save:envelopePrepared` | `save/saveSystem.js` | `main.js`, `render/renderer.js`, `ui/loadingPresenter.js` | unlisted |
| `save:error` | `main.js` ×3, `runtime/laneSimulationService.js` ×4, `save/saveSystem.js` ×23, `save/writer.js` ×2, `ui/screens/saveLoad.js` | `audio/commissionCues.js`, `core/gameStartRecovery.js` ×2, `features/convoyRaid/runtime.js`, `features/counterweightCircuit/runtime.js`, `features/derelictExpedition/runtime.js`, `features/stormChase/runtime.js`, `systems/achievements.js`, `systems/aftermathWrecks.js`, `systems/asteroidSites.js`, `systems/automation.js`, `systems/chronicler.js`, `systems/encounterDirector.js`, `systems/faction_understory.js`, `systems/special500Confessional.js`, `systems/stationBroadcast.js`, `systems/survivorPod.js`, `systems/tensionDirector.js`, `systems/traffic.js`, `ui/loadingPresenter.js`, `ui/screenManager.js`, `ui/screens/mainMenu.js` ×2, `ui/screens/saveLoad.js` ×2, `ui/uiDoors.js`, `ui/uiRoot.js` | forwarded |
| `save:exportRecovery` | `save/saveSystem.js` | `ui/toasts.js` | unlisted |
| `save:failed` | `save/saveSystem.js` | — | unlisted |
| `save:loaded` | `runtime/simWorkerChannel.js` ×2, `save/saveSystem.js` | `audio/audioSystem.js`, `audio/bombAudio.js`, `audio/commissionCues.js`, `audio/fieldAudio.js`, `audio/ironKrakenAudio.js`, `audio/replayAudioTape.js`, `careers/ladders/haulerLadderFsm.js`, `careers/ladders/prospectorLadderFsm.js`, `careers/origins/careerOrigins.js`, `combat/chainKills.js`, `combat/kernel.js`, `combat/tetherWebs.js`, `core/catchupPolicy.js`, `core/coreSystem.js`, `core/physics.js`, `features/breakwaterSpur/runtime.js`, `features/cinderglassJob/runtime.js`, `features/convoyRaid/runtime.js`, `features/counterweightCircuit/runtime.js`, `features/derelictExpedition/runtime.js`, `features/industrialDisasters/presentation.js`, `features/industrialDisasters/render.js`, `features/industrialDisasters/runtime.js`, `features/industrialDisasters/workerAdapter.js`, `features/kineticCatalysts/runtime.js`, `features/rigWorkshop/presentation.js`, `features/rigWorkshop/runtime.js`, `features/rigWorkshop/view.js`, `features/salvageOutfits/index.js`, `features/salvageOutfits/integration.js`, `features/salvageOutfits/physical.js`, `features/salvageTender/runtime.js`, `features/shipbreakingYard/runtime.js`, `features/stormChase/runtime.js`, `features/towjaw/runtime.js`, `main.js`, `missions/adventureSpeedSetPieces.js`, `missions/blackFlagMissions.js`, `nemesis/encounterHost.js`, `presentation/worldFeel.js`, `render/camera.js`, `render/feel.js`, `render/floorMarks.js`, `render/phaseBlinkPresentation.js`, `render/renderer.js` ×3, `render/shipMicroMotion.js`, `render/vfx.js` ×12, `render/vfx/hazardArcVfx.js`, `render/vfx/hazardFireVfx.js`, `render/vfx/hazardRadiationVfx.js`, `render/vfx/hazardShieldBellVfx.js`, `render/vfx/launchTotemVfx.js`, `runtime/entityVitals.js`, `runtime/laneSimulationService.js` ×2, `save/saveSystem.js` ×2, `save/sections/combat.js`, `save/sections/entities.js`, `sim/killcamTape.js`, `systems/aceMemory.js`, `systems/aftermathWrecks.js`, `systems/aiEncounter.js`, `systems/asteroidFormations.js`, `systems/asteroidSites.js` ×2, `systems/autoTargetAssist.js`, `systems/automation.js`, `systems/beacons.js`, `systems/bellhop.js`, `systems/bombs.js`, `systems/borrowedSun.js`, `systems/borrowedVoice.js`, `systems/bouncer.js`, `systems/bracket.js`, `systems/capitalBossEncounters.js` ×2, `systems/careerContracts.js`, `systems/cargo.js`, `systems/castNotices.js`, `systems/ceresNinthMouth.js`, `systems/chronicler.js`, `systems/claims.js`, `systems/coldburnRey.js`, `systems/collisionConsequences.js`, `systems/combat.js` ×2, `systems/combatOutcome.js`, `systems/contractClauses.js`, `systems/countermeasures.js`, `systems/difficultyDirector.js`, `systems/dockingCorridor.js`, `systems/dyingHull.js`, `systems/economy.js`, `systems/economyContracts.js`, `systems/encounterDirector.js`, `systems/environmentalMachinery.js`, `systems/factionPresence.js` ×2, `systems/faction_archive.js`, `systems/faction_frontier.js`, `systems/faction_helix.js`, `systems/faction_meridian.js`, `systems/faction_pitborn.js`, `systems/faction_understory.js`, `systems/faction_vael.js`, `systems/faction_verge.js`, `systems/fields.js`, `systems/flightV3.js`, `systems/flybyFocus.js`, `systems/furnaceIntake.js`, `systems/gateControlDirector.js`, `systems/gateThreeWeir.js`, `systems/gravedigger.js`, `systems/gyreSnare.js`, `systems/hazardTotems.js`, `systems/heat.js`, `systems/heistFacilities.js`, `systems/heldShield.js`, `systems/heroManeuvers.js`, `systems/holdfast.js`, `systems/hullBurst.js`, `systems/ilexArk.js`, `systems/impoundGrudge.js`, `systems/impoundLot.js`, `systems/impulseCharges.js`, `systems/kesslerScale.js`, `systems/kilnback.js`, `systems/lamplighter.js`, `systems/lastArgument.js`, `systems/lastShift.js`, `systems/latchNine.js`, `systems/launchTotem.js`, `systems/lawSecurity.js`, `systems/lineProgression.js`, `systems/longBerth.js`, `systems/lootShards.js`, `systems/lossInvestigation.js`, `systems/massSeed.js` ×2, `systems/masslineImpacts.js`, `systems/masslineSnares.js`, `systems/masslineTelemetry.js`, `systems/masslineThrow.js`, `systems/mines.js`, `systems/mining.js` ×3, `systems/missions.js`, `systems/momentDetector.js`, `systems/mop.js`, `systems/mothlight.js`, `systems/nemesis.js`, `systems/npcJobsRuntime.js` ×4, `systems/onboarding.js` ×2, `systems/palletJack.js`, `systems/pirateDisguise.js`, `systems/planetRuntime.js`, `systems/pointerBond.js`, `systems/postEndingReplay.js`, `systems/practiceYard.js`, `systems/presentationAdapters.js`, `systems/presentationOrchestrator.js`, `systems/quill.js`, `systems/reactiveMatter.js`, `systems/receipt.js`, `systems/redKite.js`, `systems/rookBooth.js`, `systems/routeFollower.js`, `systems/rubberneckers.js`, `systems/ruckus.js`, `systems/runSession.js`, `systems/salvageActions.js`, `systems/scanner.js` ×2, `systems/secondRinse.js`, `systems/sectorCast.js` ×2, `systems/sectorSim.js`, `systems/shepherd12.js`, `systems/shieldPylons.js`, `systems/shipjack.js`, `systems/ships.js`, `systems/slateColumn.js`, `systems/special500PortraitBuoys.js`, `systems/stationBroadcast.js`, `systems/stationContactLoadBoundary.js`, `systems/stationContacts.js`, `systems/stationParts.js`, `systems/stationSideEventDirector.js`, `systems/story.js`, `systems/strangeCargo.js`, `systems/struckBellRuntime.js`, `systems/stuntGrammar.js`, `systems/survivalArena.js`, `systems/survivorPod.js`, `systems/swarmBossTricks.js`, `systems/swarmCardTricks.js`, `systems/swarmCourseTwists.js`, `systems/swarmDrops.js`, `systems/swarmFortify.js`, `systems/swarmLegendaries.js`, `systems/swarmSupply.js`, `systems/tacticalAI.js`, `systems/tallyho.js`, `systems/tare.js`, `systems/telekinesis.js`, `systems/telemetry.js`, `systems/tensionDirector.js`, `systems/tetherGameplay.js`, `systems/titles.js`, `systems/towlineTable.js`, `systems/traffic.js` ×5, `systems/travelLanes.js`, `systems/tumbleStates.js`, `systems/uniqueLootAbilities.js`, `systems/uniqueWrecks.js`, `systems/varianceAdjustmentBerth.js`, `systems/weapons.js`, `systems/wexTicket.js`, `systems/wingmen.js`, `systems/world.js`, `systems/wreckCourt.js`, `ui/aftermathChoicePrompt.js`, `ui/alerts.js` ×2, `ui/automationPayoff.js`, `ui/bandHud.js`, `ui/blackFlag.js`, `ui/capitalBossOverlayMount.js`, `ui/cargoConscience.js`, `ui/discoveryPlate.js`, `ui/firstHourFelt.js`, `ui/floatingText.js`, `ui/hud.js` ×3, `ui/hudLayout.js`, `ui/ilexArkPrompt.js`, `ui/input.js`, `ui/lastShiftPrompt.js`, `ui/loadingPresenter.js`, `ui/logbookRecap.js`, `ui/marketNews.js`, `ui/masslineHud.js`, `ui/miningHud.js`, `ui/moralTrapPrompt.js`, `ui/nemesisComms.js`, `ui/promptDeck.js`, `ui/screens/flightFootageCapture.js`, `ui/screens/mainMenu.js`, `ui/special500ConfessionalPrompt.js`, `ui/station/lawFineDesk.js`, `ui/station/stationApp.js` ×2, `ui/stuckTowPrompt.js`, `ui/stuntCallout.js` ×2, `ui/toasts.js`, `ui/towlineTablePrompt.js`, `ui/uiDoors.js`, `ui/uiRoot.js` ×4, `ui/voiceArbiter.js`, `ui/worldObjectInteraction.js`, `ui/wreckChoicePrompt.js`, `world/anvilOrchardEncounter.js`, `world/anvilOrchardHarvestEncounter.js`, `world/anvilOrchardShiftEncounter.js`, `world/passageActivity.js` | forwarded |
| `save:profile-imported` | `save/saveSystem.js` | `ui/screens/saveLoad.js` | unlisted |
| `save:recovered` | `save/writer.js` | `ui/screens/saveLoad.js`, `ui/uiRoot.js` | unlisted |
| `save:restoreCommitted` | `save/saveSystem.js` | `core/gameStartRecovery.js`, `render/phaseBlinkPresentation.js`, `runtime/presentationRegistry.js`, `runtime/workerContinueTransition.js`, `systems/achievements.js`, `systems/ilexArk.js`, `systems/world.js`, `ui/comms.js` | unlisted |
| `save:restoring` | `save/saveSystem.js` | `audio/commissionCues.js`, `audio/ironKrakenAudio.js`, `audio/trailerScore.js`, `combat/chainKills.js`, `core/catchupPolicy.js`, `core/coreSystem.js`, `data/encounters/362-the-salvage-watch.js` ×2, `data/encounters/367-the-salvage-tail.js`, `features/breakwaterSpur/presentation.js` ×2, `features/breakwaterSpur/runtime.js`, `features/cinderglassJob/presentation.js` ×2, `features/cinderglassJob/runtime.js`, `features/convoyRaid/runtime.js`, `features/counterweightCircuit/prompts.js`, `features/counterweightCircuit/runtime.js`, `features/derelictExpedition/runtime.js`, `features/industrialDisasters/runtime.js`, `features/kineticCatalysts/runtime.js`, `features/proExperiencesBrowser.js`, `features/rigWorkshop/presentation.js`, `features/rigWorkshop/runtime.js`, `features/rigWorkshop/view.js`, `features/salvageOutfits/index.js`, `features/salvageOutfits/physical.js`, `features/salvageOutfits/presentation.js`, `features/salvageTender/physical.js`, `features/salvageTender/presentation.js`, `features/salvageTender/prompts.js`, `features/salvageTender/runtime.js`, `features/shipbreakingYard/browser.js`, `features/shipbreakingYard/presentation.js`, `features/shipbreakingYard/runtime.js`, `features/stormChase/runtime.js`, `features/towjaw/presentation.js`, `missions/adventureSpeedSetPieces.js`, `render/feel.js`, `render/phaseBlinkPresentation.js`, `render/renderer.js` ×3, `render/vfx.js` ×11, `runtime/plantRuntime.js`, `runtime/presentationRegistry.js`, `save/saveSystem.js`, `systems/achievements.js`, `systems/aftermathWrecks.js`, `systems/asteroidSites.js` ×2, `systems/autoTargetAssist.js`, `systems/automation.js`, `systems/beacons.js`, `systems/borrowedSun.js`, `systems/borrowedVoice.js`, `systems/bracket.js`, `systems/ceresNinthMouth.js`, `systems/chronicler.js`, `systems/cloak.js`, `systems/encounterDirector.js`, `systems/environmentalMachinery.js`, `systems/faction_understory.js`, `systems/flybyFocus.js`, `systems/furnaceIntake.js`, `systems/gamepad.js`, `systems/haul.js`, `systems/hullBurst.js`, `systems/ilexArk.js`, `systems/input.js`, `systems/kilnback.js`, `systems/lastArgument.js`, `systems/lastShift.js`, `systems/lawSecurity.js`, `systems/manifestGame.js`, `systems/massSignature.js`, `systems/masslineTelemetry.js`, `systems/missions.js` ×2, `systems/momentDetector.js`, `systems/mothlight.js`, `systems/npcJobsRuntime.js`, `systems/palletJack.js`, `systems/pointerBond.js`, `systems/practiceYard.js`, `systems/redKite.js`, `systems/ruckus.js`, `systems/runSession.js`, `systems/sableVenn.js`, `systems/salvage.js`, `systems/scanner.js`, `systems/secondRinse.js`, `systems/sectorCast.js` ×2, `systems/shipjack.js`, `systems/spawnBudget.js`, `systems/special500Spectacle.js`, `systems/stationBroadcast.js` ×2, `systems/stationContactLoadBoundary.js`, `systems/stationContacts.js`, `systems/stationServices.js`, `systems/strangeCargo.js`, `systems/struckBellRuntime.js`, `systems/stuntGrammar.js`, `systems/surrenderRecovery.js`, `systems/survivorPod.js`, `systems/swarmCardTricks.js`, `systems/swarmChain.js`, `systems/swarmFloor.js`, `systems/swarmFortify.js`, `systems/swarmLegendaries.js`, `systems/swarmSupply.js`, `systems/tallyThree.js`, `systems/telekinesis.js`, `systems/tensionDirector.js`, `systems/theBolus.js` ×2, `systems/towlineTable.js`, `systems/traffic.js`, `systems/uniqueWrecks.js`, `systems/varianceAdjustmentBerth.js`, `systems/world.js`, `systems/wreckCourt.js`, `ui/blackFlag.js`, `ui/borrowedSunPrompt.js`, `ui/borrowedVoicePrompt.js`, `ui/crewPrompt.js` ×2, `ui/hud.js` ×4, `ui/ilexArkPrompt.js`, `ui/lastShiftPrompt.js`, `ui/loadingPresenter.js`, `ui/logbookRecap.js`, `ui/longBerthPrompt.js`, `ui/masslineHud.js`, `ui/mothlightPrompt.js`, `ui/palletJackPrompt.js`, `ui/physicalJobsPrompt.js`, `ui/racingHud.js`, `ui/redKitePrompt.js`, `ui/station/stationArrival.js`, `ui/station/stationLife.js`, `ui/survivalHud.js`, `ui/swarmJuiceHud.js`, `ui/towlineTablePrompt.js`, `ui/uiDoors.js`, `ui/uiRoot.js` ×3 | forwarded |
| `save:started` | `save/writer.js` ×2 | `ui/screenManager.js` | unlisted |
| `save:store-synced` | `save/saveSystem.js` | `systems/achievements.js`, `ui/uiRoot.js` | unlisted |
| `save:worldNewsRestored` | `save/sections/worldNews.js` | `runtime/presentationRegistry.js` | unlisted |
| `scan:capabilityVerdicts` | `systems/scanReveal.js` | `ui/signalInvestigationPrompt.js` | unlisted |
| `scan:completed` | `systems/scanner.js`, `systems/world.js` | `careers/origins/careerOrigins.js`, `features/breakwaterSpur/runtime.js`, `features/salvageOutfits/index.js`, `features/salvageTender/runtime.js`, `features/shipbreakingYard/runtime.js`, `systems/aftermathWrecks.js`, `systems/asteroidFormations.js`, `systems/borrowedVoice.js`, `systems/heistFacilities.js`, `systems/ilexArk.js`, `systems/lastShift.js`, `systems/missions.js`, `systems/presentationOrchestrator.js`, `systems/salvage.js`, `systems/salvageActions.js`, `systems/story.js` ×2, `systems/tallyThree.js`, `systems/towlineTable.js`, `systems/world.js`, `ui/hud.js` | unlisted |
| `scan:debrisCache` | `systems/mining.js`, `systems/scanReveal.js` | `systems/presentationOrchestrator.js` | unlisted |
| `scan:pulse` | `systems/scanReveal.js` | `features/cinderglassJob/runtime.js`, `features/salvageOutfits/index.js`, `render/authoredMotion.js`, `render/shipMicroMotion.js`, `response/mercyService/live.js`, `systems/aftermathWrecks.js`, `systems/ambushSignatures.js`, `systems/asteroidSites.js`, `systems/borrowedSun.js`, `systems/borrowedVoice.js`, `systems/bracket.js`, `systems/buildIdentity.js`, `systems/cloak.js`, `systems/encounterDirector.js`, `systems/environmentalMachinery.js`, `systems/lastShift.js`, `systems/livingPoiBehaviors.js` ×2, `systems/massSignature.js`, `systems/mothlight.js`, `systems/palletJack.js`, `systems/passagePursuit.js`, `systems/pirateDisguise.js`, `systems/presentationOrchestrator.js`, `systems/pressTrials.js`, `systems/recoveryEncounter.js`, `systems/redKite.js`, `systems/ruckus.js`, `systems/ruud.js`, `systems/scanReveal.js`, `systems/sectorCast.js` ×2, `systems/shipjack.js`, `systems/uniqueWrecks.js`, `systems/vesper.js`, `systems/world.js`, `systems/wreckCourt.js`, `ui/blackFlag.js` | unlisted |
| `scan:shipRevealed` | `systems/scanReveal.js` | `audio/audioSystem.js`, `systems/buildIdentity.js` | unlisted |
| `scan:weakPoint` | `systems/scanner.js` | `ui/hud.js` | unlisted |
| `scan:wreckInvestigated` | `systems/scanReveal.js` | `audio/audioSystem.js` | unlisted |
| `scan:wreckResolved` | `systems/scanner.js` | `render/vfx.js`, `runtime/entityVitals.js`, `systems/aftermathWrecks.js`, `systems/lawSecurity.js` | unlisted |
| `scan:wreckRevealed` | `systems/scanReveal.js` | `audio/audioSystem.js`, `systems/presentationOrchestrator.js` | unlisted |
| `scanner:ghostEscaped` | `systems/scanner.js` | `render/vfx.js`, `systems/presentationOrchestrator.js` | unlisted |
| `scanner:ghostRevealed` | `systems/scanner.js` | `render/vfx.js`, `runtime/entityVitals.js` | unlisted |
| `scenario:actorBindings` | `systems/scenarioRuntime.js` | — | unlisted |
| `scenario:beatEntered` | `systems/scenarioRuntime.js` | `systems/presentationOrchestrator.js` | unlisted |
| `scenario:branchResolved` | `systems/scenarioRuntime.js` | `systems/presentationOrchestrator.js`, `ui/comms.js` | unlisted |
| `scenario:dialogueLine` | `systems/scenarioRuntime.js` | `ui/comms.js` | unlisted |
| `scenario:factChanged` | `systems/scenarioRuntime.js` | — | unlisted |
| `scenario:factsInitialized` | `systems/scenarioRuntime.js` | — | unlisted |
| `scenario:loaded` | `systems/scenarioRuntime.js` | — | unlisted |
| `scenario:safeOpeningDemand` | `systems/scenarioRuntime.js` | `ui/comms.js` | unlisted |
| `scenario:scavengerResponse` | `ui/comms.js` ×2 | `systems/scenarioRuntime.js` | forwarded |
| `sector:demoted` | `systems/world.js` | `runtime/plantRuntime.js`, `systems/salvage.js` | unlisted |
| `sector:discovered` | `systems/world.js` | `systems/presentationOrchestrator.js`, `world/adventureXp.js` | unlisted |
| `sector:enter` | `systems/world.js` | `audio/audioSystem.js`, `audio/bandScore.js`, `audio/bombAudio.js`, `audio/commissionCues.js`, `audio/fieldAudio.js`, `data/hazardLanguage.js`, `features/breakwaterSpur/runtime.js`, `features/cinderglassJob/runtime.js`, `features/derelictExpedition/runtime.js`, `features/salvageOutfits/index.js`, `features/salvageOutfits/integration.js`, `features/salvageTender/runtime.js`, `features/shipbreakingYard/runtime.js`, `features/towjaw/runtime.js`, `presentation/worldFeel.js`, `render/floorMarks.js`, `render/infrastructureMotion.js`, `render/phaseBlinkPresentation.js`, `render/renderer.js`, `render/shipMicroMotion.js`, `render/vfx.js` ×13, `runtime/plantRuntime.js`, `systems/aceMemory.js`, `systems/achievements.js`, `systems/aftermathWrecks.js`, `systems/aiEncounter.js`, `systems/asteroidFormations.js`, `systems/asteroidSites.js`, `systems/automation.js`, `systems/bandRadio.js`, `systems/bellhop.js`, `systems/bombs.js`, `systems/borrowedVoice.js`, `systems/bouncer.js`, `systems/bracket.js`, `systems/ceresNinthMouth.js`, `systems/chronicler.js`, `systems/claims.js` ×2, `systems/combatOutcome.js`, `systems/difficultyDirector.js`, `systems/dockingCorridor.js`, `systems/dyingHull.js`, `systems/economy.js`, `systems/encounterDirector.js`, `systems/factionPresence.js`, `systems/faction_archive.js`, `systems/faction_frontier.js`, `systems/faction_understory.js`, `systems/faction_verge.js`, `systems/fields.js`, `systems/furnaceIntake.js`, `systems/gateThreeWeir.js`, `systems/gravedigger.js`, `systems/haul.js`, `systems/heistFacilities.js`, `systems/holdfast.js`, `systems/ilexArk.js`, `systems/intervention.js`, `systems/kesslerScale.js`, `systems/lamplighter.js`, `systems/lastShift.js`, `systems/latchNine.js`, `systems/livingPoiBehaviors.js`, `systems/lootShards.js`, `systems/lossInvestigation.js`, `systems/massSeed.js`, `systems/masslineSnares.js`, `systems/masslineThrow.js`, `systems/mines.js`, `systems/mining.js` ×2, `systems/missions.js`, `systems/moistureLoss.js`, `systems/mop.js`, `systems/moralTrap.js`, `systems/nemesis.js`, `systems/npcJobsRuntime.js`, `systems/onboarding.js`, `systems/plants/orphanWreck.js`, `systems/plants/radioObserverMercy.js`, `systems/pointerBond.js`, `systems/practiceYard.js`, `systems/presentationOrchestrator.js`, `systems/quill.js`, `systems/receipt.js`, `systems/recoveryEncounter.js`, `systems/regionalEcology.js`, `systems/rookBooth.js`, `systems/routeFollower.js`, `systems/ruckus.js`, `systems/sableVenn.js`, `systems/salvage.js`, `systems/salvageActions.js`, `systems/scanner.js`, `systems/secondRinse.js`, `systems/sectorCast.js` ×2, `systems/sectorSim.js`, `systems/shepherd12.js`, `systems/shieldPylons.js`, `systems/shipjack.js`, `systems/slateColumn.js`, `systems/stationParts.js`, `systems/story.js` ×2, `systems/survivalArena.js`, `systems/survivorPod.js`, `systems/swarmLegendaries.js`, `systems/tallyThree.js`, `systems/tallyho.js`, `systems/tare.js`, `systems/tensionDirector.js`, `systems/tetherGameplay.js`, `systems/towlineTable.js`, `systems/traffic.js`, `systems/travelLanes.js`, `systems/uniqueWrecks.js`, `systems/varianceAdjustmentBerth.js`, `systems/weapons.js`, `systems/wexTicket.js`, `systems/wingmen.js`, `ui/causeLedger.js`, `ui/chart/chartScreen.js`, `ui/loadingPresenter.js`, `ui/moralTrapPrompt.js`, `ui/priceForecast.js`, `ui/prompts/bulkHaulTag.js`, `ui/sectorArrivalPlate.js`, `ui/sectorLawPresenter.js`, `ui/sectorPostcard.js`, `ui/securityReadout.js`, `ui/stuckTowPrompt.js`, `ui/watchlistHud.js`, `ui/worldObjectInteraction.js`, `ui/wreckChoicePrompt.js` | unlisted |
| `sector:exit` | `systems/world.js` | `audio/bombAudio.js`, `audio/commissionCues.js`, `audio/fieldAudio.js`, `combat/tetherWebs.js`, `core/coreSystem.js`, `core/physics.js`, `data/encounters/362-the-salvage-watch.js` ×2, `data/encounters/367-the-salvage-tail.js`, `features/breakwaterSpur/presentation.js` ×2, `features/breakwaterSpur/runtime.js`, `features/cinderglassJob/presentation.js` ×2, `features/cinderglassJob/runtime.js`, `features/convoyRaid/runtime.js`, `features/counterweightCircuit/prompts.js`, `features/counterweightCircuit/runtime.js`, `features/derelictExpedition/runtime.js`, `features/industrialDisasters/presentation.js`, `features/industrialDisasters/render.js`, `features/industrialDisasters/runtime.js`, `features/industrialDisasters/workerAdapter.js`, `features/kineticCatalysts/runtime.js`, `features/proExperiencesBrowser.js`, `features/rigWorkshop/presentation.js`, `features/rigWorkshop/runtime.js`, `features/salvageOutfits/index.js`, `features/salvageOutfits/physical.js`, `features/salvageOutfits/presentation.js`, `features/salvageTender/presentation.js`, `features/salvageTender/prompts.js`, `features/salvageTender/runtime.js`, `features/shipbreakingYard/browser.js`, `features/shipbreakingYard/presentation.js`, `features/shipbreakingYard/runtime.js`, `features/stormChase/runtime.js`, `features/towjaw/presentation.js`, `render/floorMarks.js`, `render/phaseBlinkPresentation.js`, `render/renderer.js` ×2, `render/vfx.js` ×10, `render/vfx/hazardArcVfx.js`, `render/vfx/hazardFireVfx.js`, `render/vfx/hazardRadiationVfx.js`, `render/vfx/launchTotemVfx.js`, `response/mercyService/live.js`, `systems/achievements.js`, `systems/aftermathWrecks.js`, `systems/ambushSignatures.js`, `systems/asteroidSites.js` ×2, `systems/automation.js`, `systems/bombs.js`, `systems/borrowedSun.js`, `systems/borrowedVoice.js`, `systems/bracket.js`, `systems/ceresAnchorWinching.js`, `systems/ceresNinthMouth.js`, `systems/dockingCorridor.js`, `systems/dyingHull.js`, `systems/encounterDirector.js`, `systems/environmentalMachinery.js`, `systems/factionPresence.js` ×2, `systems/faction_pitborn.js`, `systems/fields.js`, `systems/gateControlDirector.js`, `systems/gyreSnare.js`, `systems/hazardTotems.js`, `systems/heistFacilities.js`, `systems/heldShield.js`, `systems/hullBurst.js`, `systems/impulseCharges.js`, `systems/lastShift.js`, `systems/latchNine.js`, `systems/lawSecurity.js`, `systems/livingPoiBehaviors.js`, `systems/massSeed.js` ×2, `systems/masslineImpacts.js`, `systems/masslineSnares.js`, `systems/masslineTelemetry.js`, `systems/masslineThrow.js`, `systems/mines.js`, `systems/mining.js`, `systems/missions.js`, `systems/npcJobsRuntime.js`, `systems/palletJack.js`, `systems/planetRuntime.js`, `systems/plants/busDoesntMove.js`, `systems/plants/doorstop.js`, `systems/plants/farBerth.js`, `systems/plants/mooringAlarms.js`, `systems/plants/oneYank.js`, `systems/plants/orphanWreck.js`, `systems/plants/otherSide.js`, `systems/plants/pl257GutterRun.js`, `systems/plants/pl263LessonAlongside.js`, `systems/plants/pl265Umbrella.js`, `systems/plants/pl266SomebodysSpare.js`, `systems/plants/pl268WakeGift.js`, `systems/plants/radioObserver.js`, `systems/plants/radioObserverMercy.js`, `systems/plants/snaggedPod.js`, `systems/plants/sweepingLine.js`, `systems/plants/theOtherName.js`, `systems/plants/twoNames.js`, `systems/plants/yourWake.js`, `systems/pointerBond.js`, `systems/practiceYard.js`, `systems/reactiveMatter.js`, `systems/recoveryEncounter.js`, `systems/redKite.js`, `systems/rubberneckers.js`, `systems/ruckus.js`, `systems/sableVenn.js`, `systems/scramblePlant.js`, `systems/secondRinse.js`, `systems/sectorSim.js`, `systems/shieldPylons.js`, `systems/shipjack.js`, `systems/spawnBudget.js`, `systems/stationServices.js`, `systems/stationSideEventDirector.js`, `systems/struckBellRuntime.js`, `systems/surrenderRecovery.js`, `systems/survivalArena.js`, `systems/survivorPod.js`, `systems/swarmCardTricks.js`, `systems/swarmLegendaries.js`, `systems/tallyThree.js`, `systems/telekinesis.js`, `systems/tetherGameplay.js`, `systems/theBolus.js`, `systems/towlineTable.js`, `systems/traffic.js`, `systems/varianceAdjustmentBerth.js`, `systems/wingmen.js`, `systems/wreckCourt.js`, `ui/aftermathChoicePrompt.js`, `ui/blackFlag.js`, `ui/borrowedSunPrompt.js`, `ui/borrowedVoicePrompt.js`, `ui/crewPrompt.js` ×2, `ui/ilexArkPrompt.js`, `ui/impoundPayPrompt.js` ×4, `ui/input.js`, `ui/lastShiftPrompt.js`, `ui/longBerthPrompt.js`, `ui/mothlightPrompt.js`, `ui/palletJackPrompt.js`, `ui/physicalJobsPrompt.js`, `ui/promptDeck.js`, `ui/redKitePrompt.js`, `ui/signalInvestigationPrompt.js`, `ui/towlineTablePrompt.js`, `ui/voiceArbiter.js`, `ui/worldObjectInteraction.js`, `ui/wreckChoicePrompt.js` | unlisted |
| `sector:jumpRequest` | `systems/plants/pl18LostStop.js` | — | unlisted |
| `sector:membershipCandidate` | `systems/world.js` | `render/renderer.js` | unlisted |
| `sector:physicalLaw` | `systems/environmentalMachinery.js` | — | unlisted |
| `sectorWonder:secured` | — | `systems/environmentalMachinery.js` | unlisted |
| `sectorsim:embodiment` | `systems/sectorSim.js` | `systems/world.js` | unlisted |
| `sectorsim:fieldAdvanced` | `systems/sectorSim.js` | — | unlisted |
| `sectorsim:impulse` | `systems/aftermathWrecks.js`, `systems/careerContracts.js`, `systems/claims.js`, `systems/custodyConsequences.js` ×2, `systems/encounterDirector.js`, `systems/masslineImpacts.js`, `systems/mining.js`, `systems/postEndingReplay.js`, `systems/regionalEcology.js`, `systems/trafficRoleOps.js`, `systems/worldPressure.js` ×2, `world/motionFossil.js` | `systems/sectorSim.js`, `systems/world.js` | unlisted |
| `sectorsim:intel` | `systems/sectorSim.js` | `systems/world.js` | unlisted |
| `sectorsim:offlineSummary` | `systems/sectorSim.js` | `systems/economy.js` | unlisted |
| `sectorsim:reconcile` | `systems/sectorSim.js` | `systems/world.js` | unlisted |
| `sectorsim:tick` | `systems/sectorSim.js` | — | unlisted |
| `sectorsim:transitOutcome` | `systems/sectorSim.js` | — | unlisted |
| `seeker:intercepted` | `core/physics.js` | `systems/swarmCourseTwists.js` | unlisted |
| `seeker:turned` | `systems/seekerReturn.js` | `systems/swarmCourseTwists.js` | unlisted |
| `sensorGhost:swarm` | — | `systems/scanner.js` | unlisted |
| `sensors:playerLit` | `systems/massSignature.js` | — | unlisted |
| `sensors:playerSignature` | `systems/massSignature.js` | — | unlisted |
| `sensors:playerUnlit` | `systems/massSignature.js` | — | unlisted |
| `sensors:quietCoast` | `systems/massSignature.js` ×2 | — | unlisted |
| `sensors:signatureLost` | `systems/massSignature.js` ×2 | — | unlisted |
| `sensors:signatureReport` | `systems/massSignature.js` | — | unlisted |
| `sensors:signatureResolved` | `systems/massSignature.js` | — | unlisted |
| `service:aborted` | `systems/stationServices.js` | `audio/audioSystem.js`, `render/authoredMotion.js`, `systems/economy.js` | unlisted |
| `service:completed` | `features/salvageTender/services.js`, `systems/economy.js` ×8, `systems/stationServices.js` ×2, `systems/survivalDraft.js` | `audio/audioSystem.js`, `render/authoredMotion.js` ×2, `systems/factionPresence.js`, `systems/plants/radioObserverMercy.js`, `systems/ships.js`, `systems/slateColumn.js` | unlisted |
| `service:decantRequest` | `ui/station/stationApp.js` | `systems/stationServices.js` | forwarded |
| `service:decanted` | `systems/stationServices.js` | `audio/audioSystem.js`, `ui/station/stationApp.js` | unlisted |
| `service:progress` | `systems/stationServices.js` | — | unlisted |
| `service:queued` | `systems/stationServices.js` | `audio/audioSystem.js` | unlisted |
| `service:started` | `systems/stationServices.js` | `audio/audioSystem.js`, `render/authoredMotion.js` | unlisted |
| `session:started` | `runtime/simWorkerChannel.js` ×2 | — | known-unforwarded |
| `setPiece:staged` | `render/trailerStaging.js` | `audio/trailerScore.js`, `ui/clipCaptureRuntime.js`, `ui/discoveryPlate.js` | known-unforwarded |
| `settings:changed` | `core/graphicsProfileBootstrap.js`, `main.js`, `render/slowFrameOffer.js`, `save/saveSystem.js` ×2, `systems/mobile/bridge.js`, `systems/onboarding.js`, `ui/hud.js`, `ui/hudLayout.js`, `ui/racingControls.js` ×2, `ui/screens/pause.js` ×4, `ui/screens/raceBoard.js`, `ui/screens/settings.js` ×4, `ui/titleEntry.js`, `ui/uiRoot.js` ×2 | `audio/audioSystem.js`, `features/towjaw/presentation.js`, `main.js` ×2, `render/camera.js`, `render/renderer.js`, `render/vfx.js`, `save/saveSystem.js`, `systems/missions.js`, `systems/mobile/laneTouchSurface.js`, `systems/survivalResults.js`, `ui/hud.js` ×2, `ui/hudLayout.js`, `ui/loadingPresenter.js`, `ui/marketNews.js`, `ui/pilotCards.js`, `ui/racingHud.js`, `ui/swarmTeaching.js`, `ui/titleEntry.js`, `ui/uiRoot.js` | forwarded |
| `settings:restored` | `save/sections/settings.js` | — | unlisted |
| `shieldPylon:active` | `systems/shieldPylons.js` | — | unlisted |
| `shieldPylon:contact` | `systems/hazardTotems.js`, `systems/shieldPylons.js` | `render/vfx/hazardShieldBellVfx.js` | unlisted |
| `shieldPylon:denied` | `systems/shieldPylons.js` | — | unlisted |
| `shieldPylon:intercepted` | `core/physics.js` | `systems/weapons.js` | unlisted |
| `shieldPylon:linking` | `systems/shieldPylons.js` | — | unlisted |
| `shieldPylon:overloaded` | `systems/hazardTotems.js`, `systems/shieldPylons.js` | `render/vfx/hazardShieldBellVfx.js`, `ui/swarmTeaching.js` | unlisted |
| `shieldPylon:placed` | `systems/shieldPylons.js` ×2 | — | unlisted |
| `shieldPylon:recovered` | `systems/hazardTotems.js`, `systems/shieldPylons.js` | `render/vfx/hazardShieldBellVfx.js`, `ui/swarmTeaching.js` | unlisted |
| `shieldPylon:retired` | `systems/shieldPylons.js` | — | unlisted |
| `shieldPylon:strained` | `systems/hazardTotems.js`, `systems/shieldPylons.js` | — | unlisted |
| `shieldPylon:warning` | `systems/shieldPylons.js` | — | unlisted |
| `ship:appearanceChanged` | `systems/ships.js` ×2, `systems/trafficJobOps.js` | `core/coreSystem.js`, `render/renderer.js`, `render/vfx.js`, `systems/swarmFloor.js` | forwarded |
| `ship:appearanceSaved` | `systems/ships.js` | `ui/station/screens/shipworks.js` | unlisted |
| `ship:berthSwitching` | `systems/ships.js` | `systems/shipjack.js` | unlisted |
| `ship:boostPreKick` | `systems/flightV3.js` | `render/authoredMotion.js` | unlisted |
| `ship:boostStart` | `systems/flightV3.js` | `audio/audioSystem.js`, `render/authoredMotion.js`, `render/camera.js`, `render/feel.js`, `render/vfx.js`, `systems/cruise.js`, `systems/onboarding.js`, `systems/plants/pl265Umbrella.js`, `systems/plants/pl268WakeGift.js`, `systems/telemetry.js` | unlisted |
| `ship:boostStop` | `systems/flightV3.js` ×2 | `audio/audioSystem.js`, `render/authoredMotion.js` | unlisted |
| `ship:breakDenied` | `systems/flightV3.js` | `render/shipMicroMotion.js` | unlisted |
| `ship:breakRoll` | `systems/flightV3.js` | `render/shipMicroMotion.js`, `systems/combat.js` | unlisted |
| `ship:captured` | `systems/shipControlTransfer.js` | `data/encounters/362-the-salvage-watch.js` ×2, `data/encounters/367-the-salvage-tail.js`, `systems/encounterDirector.js` | unlisted |
| `ship:cargoCapChanged` | `systems/ships.js` | `systems/cargo.js` | unlisted |
| `ship:contactSquash` | — | `render/feel.js` | known-unforwarded |
| `ship:controlChanging` | `systems/shipControlTransfer.js` | `data/encounters/362-the-salvage-watch.js` ×2, `data/encounters/367-the-salvage-tail.js`, `systems/cruise.js`, `systems/flightV3.js`, `systems/heroManeuvers.js`, `systems/masslineImpacts.js`, `systems/tetherGameplay.js` | unlisted |
| `ship:controlTransferred` | `systems/shipControlTransfer.js` | `missions/blackFlagMissions.js`, `systems/encounterDirector.js`, `systems/shipjack.js`, `ui/blackFlag.js` | unlisted |
| `ship:dash` | `systems/flightV3.js` | `audio/audioSystem.js`, `render/authoredMotion.js`, `render/camera.js`, `render/feel.js`, `render/vfx.js`, `systems/collisionConsequences.js`, `systems/gamepad.js`, `systems/mobile/bridge.js`, `systems/telemetry.js`, `systems/uniqueLootAbilities.js` | unlisted |
| `ship:deathPop` | — | `render/vfx.js` | known-unforwarded |
| `ship:livingHullChanged` | `systems/ships.js` ×2, `systems/story.js` | `render/renderer.js`, `systems/barkDirector.js` | unlisted |
| `ship:loadoutPresetApplied` | `systems/ships.js` | `ui/station/screens/shipworks.js` | unlisted |
| `ship:loadoutPresetApplyRejected` | `systems/ships.js` ×6 | `ui/station/screens/shipworks.js` | unlisted |
| `ship:loadoutPresetDeleted` | `systems/ships.js` | — | unlisted |
| `ship:loadoutPresetSaved` | `systems/ships.js` | — | unlisted |
| `ship:massChanged` | `systems/ships.js` | — | unlisted |
| `ship:nameChanged` | `systems/ships.js` | `ui/hud.js`, `ui/orrery/hudAdapter.js` | unlisted |
| `ship:parkedHoldSwap` | `systems/shipControlTransfer.js`, `systems/ships.js` | `systems/cargo.js` | unlisted |
| `ship:phaseBlink` | `systems/phaseBlink.js` ×2 | `render/phaseBlinkPresentation.js` | unlisted |
| `ship:purchased` | `systems/ships.js` ×2 | `audio/audioSystem.js`, `careers/ladders/haulerLadderFsm.js`, `save/saveSystem.js`, `systems/castNotices.js`, `systems/impoundLot.js`, `systems/lawSecurity.js`, `systems/missions.js`, `ui/progressionReceipts.js`, `ui/station/stationApp.js` | unlisted |
| `ship:rcsPulse` | — | `render/vfx.js` | known-unforwarded |
| `ship:released` | `shipjack/ownedOperations.js` | — | unlisted |
| `ship:roleContext` | `systems/ships.js` | `systems/presentationAdapters.js`, `ui/station/screens/shipworks.js` | unlisted |
| `ship:slotsChanged` | `systems/ships.js` | `systems/cargo.js` | unlisted |
| `ship:sold` | `systems/ships.js` | — | unlisted |
| `ship:statsChanged` | `systems/ships.js` | `features/kineticCatalysts/runtime.js`, `systems/cargo.js`, `systems/stationServices.js`, `systems/world.js` | unlisted |
| `ship:swingDash` | `systems/flightV3.js` | `render/shipMicroMotion.js` | unlisted |
| `ship:thrust` | `systems/flightV3.js` | `render/vfx.js`, `systems/telemetry.js` | unlisted |
| `ship:untouchable` | `systems/launchTotem.js` | `systems/combat.js` | unlisted |
| `shipbreakingYard:action` | `features/shipbreakingYard/presentation.js` | `features/shipbreakingYard/runtime.js` | forwarded |
| `shipbreakingYard:close` | `features/shipbreakingYard/runtime.js` | `features/shipbreakingYard/presentation.js` | unlisted |
| `shipbreakingYard:cue` | `features/shipbreakingYard/runtime.js` | `features/shipbreakingYard/audio.js` | unlisted |
| `shipbreakingYard:delivered` | `features/shipbreakingYard/runtime.js` | — | unlisted |
| `shipbreakingYard:offer` | `features/shipbreakingYard/runtime.js` | `features/shipbreakingYard/presentation.js` | unlisted |
| `shipbreakingYard:receipt` | `features/shipbreakingYard/runtime.js` | `features/shipbreakingYard/presentation.js` | unlisted |
| `shipbreakingYard:view` | `features/shipbreakingYard/runtime.js` | `features/shipbreakingYard/browser.js` | unlisted |
| `shipjack:actionCommitted` | `systems/shipjack.js` | `missions/blackFlagMissions.js` | unlisted |
| `shipjack:claimResolved` | `shipjack/yardOperations.js` ×2 | — | unlisted |
| `shipjack:cue` | `systems/shipjack.js` | — | unlisted |
| `shipjack:destroyed` | `systems/shipjack.js` | `missions/blackFlagMissions.js` | unlisted |
| `shipjack:distress` | `systems/shipjack.js` | — | unlisted |
| `shipjack:fleetArrived` | `shipjack/fleetOperations.js` | `ui/blackFlagRegistry.js` | unlisted |
| `shipjack:fleetDeparted` | `shipjack/fleetOperations.js` | — | unlisted |
| `shipjack:fleetPickedUp` | `shipjack/fleetOperations.js` | — | unlisted |
| `shipjack:fleetReceipt` | `shipjack/fleetOperations.js` | `missions/blackFlagMissions.js`, `ui/blackFlagRegistry.js` | unlisted |
| `shipjack:fleetStarted` | `shipjack/fleetOperations.js` | — | unlisted |
| `shipjack:inspection` | `systems/shipjack.js` | `missions/blackFlagMissions.js` | unlisted |
| `shipjack:opportunity` | `systems/shipjack.js` | `missions/blackFlagMissions.js`, `ui/blackFlag.js` | unlisted |
| `shipjack:result` | `systems/shipjack.js` | `ui/blackFlag.js`, `ui/blackFlagRegistry.js` | unlisted |
| `shipjack:route` | `systems/shipjack.js` | — | unlisted |
| `shipjack:settled` | `systems/shipjack.js` | `missions/blackFlagMissions.js` | unlisted |
| `shipjack:yardReceipt` | `shipjack/yardOperations.js` ×2 | `systems/shipjack.js`, `ui/blackFlagRegistry.js` | unlisted |
| `shipjack:yardStarted` | `shipjack/yardOperations.js` | — | unlisted |
| `ships:grantModule` | `systems/fenceDesk.js`, `systems/missionStoryOps.js`, `systems/plants/pl359EscortsGift.js`, `systems/plants/tumblerVaultHeist.js` | `systems/ships.js` | unlisted |
| `shopGoal:changed` | `systems/ships.js` ×3 | `ui/station/screens/shipworks.js` | unlisted |
| `signal:investigate` | — | `response/mercyService/live.js`, `systems/scanner.js` | forwarded |
| `signal:investigated` | `systems/scanner.js` | `systems/missions.js`, `systems/presentationOrchestrator.js`, `systems/recoveryEncounter.js`, `systems/story.js`, `systems/world.js`, `ui/signalInvestigationPrompt.js` | unlisted |
| `signal:investigating` | `systems/scanner.js`, `systems/spectrum/index.js` | `ui/signalInvestigationPrompt.js` | unlisted |
| `signal:receipt` | `systems/scanner.js` | — | unlisted |
| `signal:scanResults` | `response/mercyService/live.js`, `systems/scanner.js`, `systems/spectrum/index.js` ×2 | `systems/missions.js`, `systems/presentationOrchestrator.js`, `systems/story.js` ×2, `systems/v2FlavorRuntime.js`, `ui/sectorLawPresenter.js`, `ui/signalInvestigationPrompt.js` | unlisted |
| `signal:surveyFiled` | `systems/v2FlavorRuntime.js` | `systems/scanner.js` | unlisted |
| `signal:track` | — | `systems/scanner.js` | forwarded |
| `signal:tracked` | `systems/scanner.js` ×2 | `systems/presentationOrchestrator.js`, `ui/signalInvestigationPrompt.js` | unlisted |
| `sim:laneFailed` | `core/simLaneMain.js` | `core/gameStartRecovery.js`, `main.js`, `runtime/laneSystemFacades.js` ×3 | known-unforwarded |
| `sim:pause` | `ui/screenManager.js` | `audio/audioSystem.js`, `audio/bombAudio.js`, `audio/fieldAudio.js`, `audio/ironKrakenAudio.js`, `audio/worldFeelSeams.js`, `features/counterweightCircuit/runtime.js`, `render/feel.js`, `systems/heliosCuttingCourtesy.js`, `systems/input.js`, `ui/alerts.js`, `ui/masslineHud.js`, `ui/screens/crucibleLabControls.js`, `ui/uiRoot.js` | forwarded |
| `sim:resume` | `core/simLaneMain.js`, `ui/screenManager.js` | `audio/audioSystem.js`, `ui/alerts.js`, `ui/masslineHud.js`, `ui/screenManager.js`, `ui/screens/crucibleLabControls.js` | known-unforwarded |
| `site:anchored` | `systems/asteroidSites.js` | `systems/missions.js`, `ui/asteroid/asteroidScreen.js` | unlisted |
| `site:blueprintApplied` | `systems/asteroidSites.js` | `systems/missions.js` | unlisted |
| `site:chargePressed` | `systems/asteroidSites.js` | — | unlisted |
| `site:charterAccepted` | `systems/asteroidSites.js` | — | unlisted |
| `site:charterCompleted` | `systems/beltEmpireSystem.js` | — | unlisted |
| `site:claimContested` | `systems/asteroidSites.js` | — | unlisted |
| `site:clusterBalanced` | `systems/asteroidSites.js` | — | unlisted |
| `site:commissioned` | `systems/asteroidSites.js` | — | unlisted |
| `site:courierDelivered` | `systems/asteroidSites.js` ×2 | `systems/missions.js`, `ui/asteroid/asteroidScreen.js` | unlisted |
| `site:courierLaunched` | `systems/asteroidSites.js` ×2 | `audio/audioSystem.js`, `ui/asteroid/asteroidScreen.js` | unlisted |
| `site:courierLost` | `systems/asteroidSites.js` ×2 | `ui/asteroid/asteroidScreen.js` | unlisted |
| `site:created` | `systems/asteroidSites.js` ×2 | — | unlisted |
| `site:defenseDeployed` | `systems/asteroidSites.js` | `systems/missions.js` ×2 | unlisted |
| `site:directiveUpdated` | `systems/asteroidSites.js` | — | unlisted |
| `site:doctrineUnlocked` | `systems/asteroidSites.js` | — | unlisted |
| `site:droneCommissioned` | `systems/asteroidSites.js` | — | unlisted |
| `site:laneSpilled` | `systems/asteroidSites.js` ×2 | — | unlisted |
| `site:linkCreated` | `systems/asteroidSites.js` | `systems/missions.js` ×2 | unlisted |
| `site:linkRemoved` | `systems/asteroidSites.js` | `systems/missions.js` | unlisted |
| `site:linkUpdated` | `systems/asteroidSites.js` | — | unlisted |
| `site:lost` | `systems/asteroidSites.js` | `systems/missions.js`, `ui/alerts.js` | unlisted |
| `site:machineInstalled` | `systems/asteroidSites.js` | `audio/audioSystem.js`, `systems/missions.js` ×2, `ui/alerts.js` | unlisted |
| `site:machineMode` | `systems/asteroidSites.js` | `systems/missions.js` | unlisted |
| `site:machineRemoved` | `systems/asteroidSites.js` | `render/authoredMotion.js`, `systems/missions.js` | unlisted |
| `site:machineStatus` | `systems/asteroidSites.js` | `audio/audioSystem.js`, `ui/alerts.js` | unlisted |
| `site:podBuilt` | `systems/asteroidSites.js` | `ui/asteroid/asteroidScreen.js` | unlisted |
| `site:producing` | `systems/asteroidSites.js` | `render/authoredMotion.js`, `ui/asteroid/asteroidScreen.js` | unlisted |
| `site:rematerialized` | `systems/asteroidSites.js` | — | unlisted |
| `site:reserveUpdated` | `systems/asteroidSites.js` | — | unlisted |
| `site:shuttleDelivered` | `systems/asteroidSites.js` | — | unlisted |
| `site:shuttleLaunched` | `systems/asteroidSites.js` | — | unlisted |
| `site:shuttleLost` | `systems/asteroidSites.js` | — | unlisted |
| `site:shuttleReplaced` | `systems/asteroidSites.js` | — | unlisted |
| `site:shuttleReturned` | `systems/asteroidSites.js` | — | unlisted |
| `site:signatureBand` | `systems/asteroidSites.js` | — | unlisted |
| `site:surveyCommitted` | `systems/asteroidSites.js` | `ui/asteroid/asteroidScreen.js` | unlisted |
| `site:surveyComplete` | `systems/asteroidSites.js` | `ui/asteroid/asteroidScreen.js` | unlisted |
| `site:surveyDetected` | `systems/asteroidSites.js` | `ui/asteroid/asteroidScreen.js` | unlisted |
| `site:weatherChanged` | `systems/beltEmpireSystem.js` | — | unlisted |
| `siteEvidence:action` | `ui/physicalJobsPrompt.js` ×2 | `systems/asteroidSites.js` | forwarded |
| `siteEvidence:closed` | `systems/machineWork.js` ×4, `world/motionFossil.js` ×3 | `ui/physicalJobsPrompt.js` | unlisted |
| `siteEvidence:offer` | `systems/alienEcology.js`, `systems/machineWork.js`, `world/motionFossil.js` | `ui/physicalJobsPrompt.js` | unlisted |
| `siteEvidence:result` | `systems/asteroidSites.js` ×2 | `ui/physicalJobsPrompt.js` | unlisted |
| `slate:columnRead` | `systems/slateColumn.js` | — | unlisted |
| `slate:spike` | `systems/slateColumn.js` | — | unlisted |
| `solstice:beam_enter` | `systems/solstice.js` | — | unlisted |
| `solstice:bloom` | `systems/solstice.js` | — | unlisted |
| `solstice:charged` | `systems/solstice.js` | — | unlisted |
| `solstice:destroyed` | `systems/solstice.js` | — | unlisted |
| `solstice:voice` | `systems/solstice.js` | — | unlisted |
| `solstice:wisp_toggle` | `systems/solstice.js` | — | unlisted |
| `spawn:request` | `systems/automation.js`, `systems/recoveryEncounter.js` | `systems/world.js` | unlisted |
| `special500:confessional` | `systems/special500Confessional.js` ×2 | `ui/special500ConfessionalPrompt.js` | unlisted |
| `special500:confessionalReceipt` | `systems/special500Confessional.js` | `ui/special500ConfessionalPrompt.js` | unlisted |
| `special500:deathBell` | `systems/special500DeathBell.js` | `render/feel.js` | unlisted |
| `special500:invoice` | `systems/special500Invoice.js` | `ui/special500InvoicePrompt.js` | unlisted |
| `special500:invoiceReceipt` | `systems/special500Invoice.js` ×3 | `ui/special500InvoicePrompt.js` | unlisted |
| `special500:karaokeHeard` | `systems/special500ForgeKaraoke.js` | — | unlisted |
| `special500:portraitCommission` | `systems/special500PortraitBuoys.js` ×3 | — | unlisted |
| `special500:spectacle` | `systems/special500Director.js` | `systems/special500Spectacle.js` | unlisted |
| `spectrum:focus` | `ui/signalInvestigationPrompt.js` | — | forwarded |
| `spectrum:resolved` | `systems/spectrum/index.js` | — | unlisted |
| `stageKiller:discovered` | `systems/stageKillers.js` | — | unlisted |
| `stageKiller:kill` | `systems/stageKillers.js` | `render/floorMarks.js` | unlisted |
| `station:berthAssigned` | `systems/stationServices.js` | — | unlisted |
| `station:blockade` | `systems/economy.js` | — | unlisted |
| `station:boom` | `systems/economy.js` | — | unlisted |
| `station:broadcastTic` | `systems/stationBroadcast.js` | `render/vfx.js` | unlisted |
| `station:exitRequest` | `ui/screenManager.js`, `ui/uiRoot.js` | `ui/station/stationApp.js` | known-unforwarded |
| `station:grudge` | `systems/economy.js` | `systems/deedRecord.js` | unlisted |
| `station:grudgeCleared` | `systems/economy.js` | — | unlisted |
| `station:holding` | `systems/stationServices.js` | — | unlisted |
| `station:marketTradeIntentRetired` | `ui/station/screens/market.js` | `ui/station/stationApp.js` | known-unforwarded |
| `station:marketTradeReceiptRecovered` | `ui/station/screens/market.js` | `ui/station/stationApp.js` | known-unforwarded |
| `station:moduleGained` | `systems/claims.js` | `systems/factions.js` | unlisted |
| `station:navigate` | `ui/screens/automationPanel.js`, `ui/station/screens/bar.js` ×3, `ui/station/screens/industry.js` ×2, `ui/station/screens/ledger.js`, `ui/station/starterWorkdayConversation.js` | `ui/station/stationApp.js` | known-unforwarded |
| `station:sideEvent` | `systems/plants/pl08Applause.js`, `systems/stationSideEventDirector.js` | `render/infrastructureMotion.js`, `render/vfx.js`, `systems/barkDirector.js` | unlisted |
| `station:slammed` | `systems/economy.js` | `systems/deedRecord.js`, `systems/sectorSim.js` | unlisted |
| `station:strike` | `systems/economy.js` | `systems/deedRecord.js` | unlisted |
| `station:throughput` | `systems/claims.js` | `render/authoredMotion.js` | unlisted |
| `station:yardChanged` | `systems/stationServices.js` | — | unlisted |
| `stationContact:changed` | `systems/stationContacts.js` ×5 | — | unlisted |
| `stationContact:counterChanged` | `systems/stationContacts.js` ×2 | — | unlisted |
| `stationContact:counterDelta` | `systems/missions.js` | `systems/stationContacts.js` | unlisted |
| `stationContact:hailSpoken` | `systems/scanner.js` ×2 | `systems/stationContacts.js` | unlisted |
| `stationContact:manifestWon` | `systems/manifestGame.js` | `systems/stationContacts.js` | unlisted |
| `stationLife:deedNoticed` | `systems/stationContacts.js` | — | unlisted |
| `stationLife:trafficChanged` | `systems/stationContacts.js` ×3 | — | unlisted |
| `storage:health` | `save/storageHealth.js` | `ui/screens/saveLoad.js` | known-unforwarded |
| `story:beatAdvanced` | `systems/missionStoryOps.js` | `save/saveSystem.js`, `systems/story.js`, `ui/screens/codex.js` | unlisted |
| `story:continuationAccess` | `systems/story.js` | — | unlisted |
| `story:elroyResolved` | `systems/missionObjectiveOps.js` | `systems/story.js` | unlisted |
| `story:kurtzLedger` | `systems/story.js` ×2 | `systems/story.js` | unlisted |
| `story:newGamePlusStarted` | `systems/story.js` | `systems/titles.js`, `ui/hudMeta.js` | unlisted |
| `story:partGranted` | `systems/missionStoryOps.js` | `ui/discoveryPlate.js` | unlisted |
| `story:playerChoiceRecorded` | `systems/encounterDirector.js` | `systems/story.js` | unlisted |
| `story:postEndingContinuity` | `systems/story.js` | `ui/screens/missionLog.js` | unlisted |
| `story:postEndingProgress` | `systems/story.js` | `ui/screens/missionLog.js` | unlisted |
| `story:replayHookUnlocked` | `systems/story.js` | `systems/postEndingReplay.js`, `ui/screens/missionLog.js` | unlisted |
| `story:skimResolved` | `systems/missionStoryOps.js` | `systems/missions.js` | unlisted |
| `story:stuntIncidentRecorded` | — | `systems/barkDirector.js`, `systems/wingmen.js` | unlisted |
| `story:stuntIncidentUpdated` | `combat/stuntWitnesses.js` | `systems/barkDirector.js`, `systems/wingmen.js` | unlisted |
| `story:varianceSeamFailed` | `systems/missionStoryOps.js` | — | unlisted |
| `story:vergeEvidenceRecorded` | `systems/story.js` | `systems/story.js` | unlisted |
| `story:vergeObserversRevealed` | `systems/story.js` | — | unlisted |
| `story:vergeValeGatesRevoked` | `systems/story.js` | `systems/story.js` | unlisted |
| `stunt:arenaLawBounty` | `systems/stuntGrammar.js` | — | unlisted |
| `stunt:bridge` | `systems/stuntGrammar.js` | `ui/stuntCallout.js` | unlisted |
| `stunt:lineContractCompleted` | `systems/stuntGrammar.js` | `ui/stuntCallout.js` | unlisted |
| `stunt:reportDelivered` | `combat/stuntWitnesses.js` | — | unlisted |
| `stunt:reportSent` | `combat/stuntWitnesses.js` | — | unlisted |
| `stunt:salvageRights` | `systems/stuntGrammar.js` | `systems/deedRecord.js`, `ui/stuntCallout.js` | unlisted |
| `stunt:salvageRightsClaimed` | `systems/stuntGrammar.js` | `ui/stuntCallout.js` | unlisted |
| `stunt:styleBanked` | `systems/stuntGrammar.js` | `audio/audioSystem.js`, `ui/stuntCallout.js` | unlisted |
| `stunt:trickAmended` | — | `systems/achievements.js`, `systems/momentDetector.js`, `systems/survivalResults.js`, `systems/titles.js`, `ui/stuntCallout.js` | unlisted |
| `stunt:trickDetected` | — | `audio/audioSystem.js`, `core/simSnapshot.js`, `systems/achievements.js`, `systems/killReplay.js`, `systems/momentDetector.js`, `systems/survivalResults.js`, `systems/titles.js`, `ui/marketNews.js`, `ui/stuntCallout.js`, `ui/toasts.js` | unlisted |
| `surrender:contestResolved` | `systems/surrenderRecovery.js` ×2 | — | unlisted |
| `surrender:contested` | `systems/surrenderRecovery.js` | — | unlisted |
| `surrender:escaped` | `systems/surrenderRecovery.js` | `systems/combatOutcome.js`, `systems/provenanceLedger.js`, `ui/recoveryEncounterPrompt.js` | unlisted |
| `surrender:option` | `systems/surrenderRecovery.js` | `ui/recoveryEncounterPrompt.js` | unlisted |
| `surrender:recoveryLost` | `systems/surrenderRecovery.js` ×4 | `systems/provenanceLedger.js`, `ui/recoveryEncounterPrompt.js` | unlisted |
| `surrender:secured` | `systems/surrenderRecovery.js` | `systems/provenanceLedger.js`, `systems/traffic.js`, `ui/recoveryEncounterPrompt.js` | unlisted |
| `surrender:tethered` | `systems/surrenderRecovery.js` | `systems/plants/radioObserverMercy.js`, `systems/traffic.js`, `ui/recoveryEncounterPrompt.js` | unlisted |
| `surrender:updated` | `systems/surrenderRecovery.js` | `ui/recoveryEncounterPrompt.js` | unlisted |
| `survival:contentIssues` | `systems/survivalWave.js` | — | unlisted |
| `survivalArena:breach` | `systems/survivalArena.js` | — | unlisted |
| `survivalArena:hallBuilt` | `systems/survivalArena.js` | `render/renderer.js`, `ui/freightTalk.js` | unlisted |
| `survivalArena:hallReleased` | `systems/survivalArena.js` | `render/renderer.js`, `ui/freightTalk.js` | unlisted |
| `survivalArena:installed` | `systems/survivalArena.js` | `render/renderer.js`, `systems/hazardTotems.js`, `systems/launchTotem.js`, `systems/survivalAnnounce.js`, `systems/swarmArena.js` | unlisted |
| `survivalArena:plateTheft` | `systems/foundryPlateTheft.js` | `systems/survivalAnnounce.js` | unlisted |
| `survivalArena:released` | `systems/survivalArena.js` | `render/renderer.js`, `systems/swarmArena.js` | unlisted |
| `survivalArena:rosterPrewarm` | — | `render/renderer.js` | unlisted |
| `survivalArena:spaceLevelBuilt` | `systems/survivalArena.js` | — | unlisted |
| `survivalArena:spaceLevelReleased` | `systems/survivalArena.js` | — | unlisted |
| `survivalWave:cohortJoined` | `systems/capitalBossRuntime.js`, `systems/foundryLateShips.js` | `systems/survivalWave.js` | unlisted |
| `survivorPod:abandoned` | — | `systems/deedRecord.js` | unlisted |
| `survivorPod:boarded` | `systems/survivorPod.js` ×2 | `systems/traffic.js` | unlisted |
| `survivorPod:captured` | — | `systems/deedRecord.js` | unlisted |
| `survivorPod:choose` | `ui/wreckChoicePrompt.js` | `systems/survivorPod.js` | forwarded |
| `survivorPod:delivered` | `systems/trafficRoleOps.js` | `render/authoredMotion.js`, `systems/stationContacts.js`, `systems/survivorPod.js`, `systems/titles.js` | unlisted |
| `survivorPod:ejected` | `systems/survivorPod.js` ×2 | `render/authoredMotion.js`, `render/vfx.js`, `systems/aftermathWrecks.js`, `systems/captainMemory.js`, `systems/lawSecurity.js`, `systems/survivorPod.js`, `systems/uniqueWrecks.js` | unlisted |
| `survivorPod:heatCooled` | `systems/heat.js` | `systems/survivorPod.js` | unlisted |
| `survivorPod:huntDispatched` | `ai/podHunt.js` | — | unlisted |
| `survivorPod:huntEnded` | `ai/podHunt.js` | — | unlisted |
| `survivorPod:promoted` | `systems/survivorPod.js` | `systems/stationContacts.js` | unlisted |
| `survivorPod:ransomed` | — | `systems/deedRecord.js`, `systems/fenceDesk.js` | unlisted |
| `survivorPod:rescueBlocked` | `systems/survivorPod.js` ×2 | `ui/wreckChoicePrompt.js` | unlisted |
| `survivorPod:rescueSelected` | `systems/survivorPod.js` | `render/authoredMotion.js`, `systems/missions.js` | unlisted |
| `survivorPod:rescued` | — | `systems/captainMemory.js`, `systems/deedRecord.js`, `systems/heat.js`, `systems/stationContacts.js`, `systems/titles.js` | unlisted |
| `survivorPod:resolved` | `systems/survivorPod.js` | `systems/uniqueWrecks.js` | unlisted |
| `survivorPod:stripBlocked` | `systems/survivorPod.js` | `ui/wreckChoicePrompt.js` | unlisted |
| `survivorPod:stripped` | `systems/survivorPod.js` | `systems/missions.js`, `ui/wreckChoicePrompt.js` | unlisted |
| `swarm:affix` | `systems/swarmElites.js` | `runtime/entityVitals.js`, `systems/survivalAnnounce.js` | unlisted |
| `swarm:announce` | `ai/kinds/tug.js`, `systems/capitalBossRuntime.js`, `systems/survivalRun.js` ×2, `systems/survivalWave.js`, `systems/swarmCallins.js`, `systems/swarmCourseTwists.js` ×2, `systems/swarmJuice.js` ×7 | `ui/swarmJuiceHud.js` | unlisted |
| `swarm:arenaEntered` | `systems/world.js` | `audio/audioSystem.js`, `render/renderer.js` | unlisted |
| `swarm:arenaLights` | `systems/swarmCourseTwists.js` | `render/sectorDimmer.js` | unlisted |
| `swarm:bonusChip` | `systems/plants/pl63CrowdPleaser.js`, `systems/plants/reversedRobberyPlant.js`, `systems/swarmCourseTwists.js` | — | unlisted |
| `swarm:bossDown` | `systems/swarmJuice.js` | `audio/audioSystem.js`, `audio/bandScore.js`, `audio/feelVerbCues.js`, `render/feel.js`, `render/timeBeats.js`, `systems/castNotices.js`, `systems/heroBeat.js`, `systems/runSession.js`, `systems/survivalResults.js`, `ui/floatingText.js`, `ui/swarmJuiceHud.js` | unlisted |
| `swarm:bossHp` | `systems/swarmJuice.js` | `audio/bandScore.js`, `systems/survivalAnnounce.js`, `systems/survivalResults.js`, `systems/swarmCourseTwists.js`, `ui/floatingText.js`, `ui/swarmJuiceHud.js` | unlisted |
| `swarm:bossIntro` | `systems/swarmJuice.js` ×2 | `audio/bandScore.js`, `render/feel.js`, `render/timeBeats.js`, `ui/swarmJuiceHud.js` | unlisted |
| `swarm:bossMove` | `ui/capitalBossOverlayMount.js` ×2, `ui/toasts.js` | `ui/swarmJuiceHud.js` | known-unforwarded |
| `swarm:broodBurst` | `systems/battle.js` | `render/floorMarks.js`, `render/vfx.js` | unlisted |
| `swarm:broodDeathPositions` | `systems/battle.js` ×2 | `systems/swarmLegendaries.js` | unlisted |
| `swarm:broodKills` | `systems/battle.js` | `render/vfx.js`, `systems/survivalResults.js`, `systems/swarmCardTricks.js`, `systems/swarmChain.js`, `systems/swarmDrops.js`, `systems/swarmElites.js`, `systems/swarmJuice.js`, `systems/swarmSupply.js` | unlisted |
| `swarm:broodRemains` | `systems/battle.js` | `systems/combat.js` | unlisted |
| `swarm:broodRemainsSpent` | `systems/battle.js` ×2 | `systems/combat.js` | unlisted |
| `swarm:broodReserve` | — | `systems/survivalAnnounce.js` | unlisted |
| `swarm:broodShielded` | `systems/battle.js` | — | unlisted |
| `swarm:broodTelegraph` | `systems/battle.js` | `systems/survivalAnnounce.js` | unlisted |
| `swarm:callinDeployed` | `systems/swarmCallins.js` ×4 | — | unlisted |
| `swarm:callinQueued` | `systems/swarmCallins.js` | `ui/contextWheel.js` | unlisted |
| `swarm:callinStrike` | `systems/swarmCallins.js` | `audio/audioSystem.js`, `render/floorMarks.js`, `render/vfx.js` | unlisted |
| `swarm:callinTelegraph` | `systems/swarmCallins.js` | `audio/audioSystem.js`, `render/vfx.js` | unlisted |
| `swarm:chain` | `systems/swarmChain.js` ×3 | `audio/audioSystem.js`, `render/renderer.js`, `systems/survivalResults.js`, `systems/survivalRun.js`, `systems/swarmJuice.js`, `ui/survivalHud.js`, `ui/swarmJuiceHud.js` | unlisted |
| `swarm:chainBest` | `systems/swarmChain.js` | `systems/survivalResults.js` | unlisted |
| `swarm:chainBroken` | `systems/swarmChain.js` | `audio/audioSystem.js`, `systems/swarmJuice.js`, `ui/survivalHud.js` | unlisted |
| `swarm:chainShatter` | `systems/swarmJuice.js` | — | unlisted |
| `swarm:chainTier` | `systems/swarmJuice.js` | — | unlisted |
| `swarm:chipStolen` | `systems/swarmElites.js` | — | unlisted |
| `swarm:cryoWeather` | `systems/survivalArena.js` ×2 | `systems/swarmJuice.js` | unlisted |
| `swarm:dareBroken` | — | `systems/survivalAnnounce.js` | unlisted |
| `swarm:dareKept` | — | `systems/survivalAnnounce.js` | unlisted |
| `swarm:dropCollected` | `systems/swarmDrops.js` | — | unlisted |
| `swarm:dropDropped` | `systems/swarmDrops.js` | — | unlisted |
| `swarm:dropRequested` | `systems/swarmCourseTwists.js` | `systems/swarmDrops.js` | unlisted |
| `swarm:event` | `systems/swarmEvents.js` | `render/renderer.js`, `ui/swarmWagerPrompt.js` | unlisted |
| `swarm:eventTelegraphed` | `systems/swarmEvents.js` | `ui/swarmWagerPrompt.js` | unlisted |
| `swarm:eventVerdict` | `ui/swarmWagerPrompt.js` | `systems/survivalRun.js`, `systems/swarmEvents.js` | forwarded |
| `swarm:floorArmed` | `systems/swarmFloor.js` | — | unlisted |
| `swarm:floorCrateMoved` | `systems/swarmFloor.js` | — | unlisted |
| `swarm:floorPadBought` | `systems/swarmFloor.js` ×5 | `systems/survivalArena.js`, `systems/swarmCourseTwists.js`, `systems/swarmDares.js`, `ui/floatingText.js` | unlisted |
| `swarm:floorPadRefused` | `systems/swarmFloor.js` ×2 | — | unlisted |
| `swarm:floorRepriced` | `systems/swarmFloor.js` | `systems/swarmCourseTwists.js` | unlisted |
| `swarm:floorSaleRequested` | `systems/swarmCourseTwists.js` | `systems/swarmFloor.js` | unlisted |
| `swarm:freightRiders` | `systems/survivalWave.js` | `systems/swarmCourseTwists.js` | unlisted |
| `swarm:hunt` | `systems/survivalWave.js` | `ui/threatHalo.js` | unlisted |
| `swarm:killPopup` | `systems/swarmJuice.js` ×5 | `ui/swarmJuiceHud.js` | unlisted |
| `swarm:lastThree` | `systems/survivalWave.js` | `ui/threatHalo.js` | unlisted |
| `swarm:masteryStamp` | `systems/swarmJuice.js` | `ui/swarmJuiceHud.js` | unlisted |
| `swarm:openingBeatEnded` | `systems/survivalWave.js` | `systems/swarmArena.js` | unlisted |
| `swarm:overdrive` | `systems/swarmChain.js` ×2 | `systems/swarmJuice.js`, `ui/survivalHud.js` | unlisted |
| `swarm:pair` | `systems/collisionConsequences.js`, `systems/swarmCardTricks.js`, `systems/telekinesis.js` ×2, `systems/volleyPairs.js`, `systems/weapons.js` ×3 | `systems/swarmCardTricks.js` | unlisted |
| `swarm:pressureSpend` | `systems/swarmArena.js` | `systems/survivalResults.js` | unlisted |
| `swarm:pressureTelegraph` | `systems/swarmArena.js` | `systems/survivalAnnounce.js` | unlisted |
| `swarm:rankUp` | `systems/swarmJuice.js` | `render/vfx.js` | unlisted |
| `swarm:returnToSender` | `systems/weapons.js` | `systems/swarmCourseTwists.js` | unlisted |
| `swarm:roundClear` | `systems/swarmJuice.js` | `audio/bandScore.js`, `audio/feelVerbCues.js`, `render/renderer.js`, `render/timeBeats.js`, `ui/swarmJuiceHud.js` | unlisted |
| `swarm:roundFacts` | `systems/swarmCourseTwists.js` | `systems/swarmDares.js` | unlisted |
| `swarm:roundSlam` | `systems/swarmJuice.js` | `audio/bandScore.js`, `render/renderer.js`, `ui/swarmJuiceHud.js` | unlisted |
| `swarm:roundTurn` | `systems/swarmCourseTwists.js` | `audio/bandScore.js`, `systems/survivalAnnounce.js` | unlisted |
| `swarm:scoreboardToggle` | `ui/input.js` ×2 | `ui/swarmJuiceHud.js` | known-unforwarded |
| `swarm:scrapSwept` | `systems/survivalRewards.js` | `render/renderer.js` | unlisted |
| `swarm:smartBomb` | `systems/swarmCallins.js` | `audio/audioSystem.js`, `render/floorMarks.js`, `render/vfx.js` | unlisted |
| `swarm:stallReleased` | `systems/survivalWave.js` | `systems/survivalAnnounce.js` | unlisted |
| `swarm:stragglerPulled` | `systems/survivalWave.js` | — | unlisted |
| `swarm:supplyCollected` | `systems/swarmSupply.js` | — | unlisted |
| `swarm:supplyDropped` | `systems/swarmSupply.js` | — | unlisted |
| `swarm:targetLocked` | `systems/survivalAnnounce.js` | `systems/survivalRecords.js`, `ui/swarmTeaching.js` | unlisted |
| `swarm:teach` | `systems/hazardTotems.js`, `systems/survivalAnnounce.js`, `systems/swarmCallins.js` | `ui/swarmTeaching.js` | unlisted |
| `swarm:teachRetired` | `ui/swarmTeaching.js` | `audio/audioSystem.js` | known-unforwarded |
| `swarm:teachShown` | `ui/swarmTeaching.js` | `systems/onboarding.js` | forwarded |
| `swarm:word` | `systems/swarmJuice.js` ×3 | `ui/swarmJuiceHud.js` | unlisted |
| `swarmArena:capacity` | `systems/swarmArena.js` | — | unlisted |
| `swarmArena:debris` | `systems/swarmArena.js` ×4 | — | unlisted |
| `swarmArena:debrisCarried` | `systems/swarmArena.js` | — | unlisted |
| `swarmArena:debrisFractured` | `systems/swarmArena.js` | — | unlisted |
| `swarmArena:lawPhase` | `systems/swarmArena.js` ×2 | — | unlisted |
| `swarmArena:massGapWall` | `systems/swarmArena.js` | — | unlisted |
| `swarmArena:optic` | `systems/swarmArena.js` | — | unlisted |
| `swarmArena:released` | `systems/swarmArena.js` | — | unlisted |
| `swarmArena:slalom` | `systems/swarmArena.js` | — | unlisted |
| `swarmArena:wrecksReleased` | `systems/swarmArena.js` | — | unlisted |
| `swarmBoss:act` | `systems/swarmBossTricks.js` | — | unlisted |
| `swarmBoss:anvilHit` | `systems/swarmBossTricks.js` | `systems/swarmCourseTwists.js` | unlisted |
| `swarmBoss:chunks` | `systems/swarmBossTricks.js` | `systems/capitalBossRuntime.js` | unlisted |
| `swarmBoss:crack` | `systems/swarmBossTricks.js` | — | unlisted |
| `swarmBoss:crackClosed` | `systems/swarmBossTricks.js` | — | unlisted |
| `swarmBoss:craneDirection` | `systems/swarmBossTricks.js` | — | unlisted |
| `swarmBoss:drag` | `systems/swarmBossTricks.js` | — | unlisted |
| `swarmBoss:formationBroken` | `systems/swarmBossTricks.js` | `systems/heroBeat.js` | unlisted |
| `swarmBoss:formationReformed` | `systems/swarmBossTricks.js` | — | unlisted |
| `swarmBoss:mirrorCopied` | `systems/swarmBossTricks.js` | — | unlisted |
| `swarmBoss:stage` | `systems/swarmBossTricks.js` ×2 | — | unlisted |
| `swarmBoss:stagger` | `systems/swarmBossTricks.js` | `systems/swarmCourseTwists.js` | unlisted |
| `swarmBoss:staggerEnded` | `systems/swarmBossTricks.js` | — | unlisted |
| `swarmBoss:trickArmed` | `systems/swarmBossTricks.js` | — | unlisted |
| `swarmBoss:wingCleared` | `systems/swarmBossTricks.js` | — | unlisted |
| `tallyho:betLost` | `systems/tallyho.js` ×4 | — | unlisted |
| `tallyho:betPaid` | `systems/tallyho.js` | — | unlisted |
| `tallyho:betPosted` | `systems/tallyho.js` | — | unlisted |
| `tallyho:bountyClaimed` | `systems/tallyho.js` | — | unlisted |
| `tallyho:bountyCold` | `systems/tallyho.js` | — | unlisted |
| `tallyho:bountyPosted` | `systems/tallyho.js` | — | unlisted |
| `tallyho:deed` | `systems/tallyho.js` | — | unlisted |
| `tallyho:huntCold` | `systems/tallyho.js` | — | unlisted |
| `tallyho:huntPoached` | `systems/tallyho.js` | — | unlisted |
| `tallyho:huntPosted` | `systems/tallyho.js` | — | unlisted |
| `tallyho:huntSlipped` | `systems/tallyho.js` | — | unlisted |
| `tallyho:ledgerFiled` | `systems/tallyho.js` | — | unlisted |
| `tallyho:quarryFleeing` | `systems/tallyho.js` | — | unlisted |
| `tallyho:rivalDowned` | `systems/tallyho.js` | — | unlisted |
| `tallyho:rivalLeft` | `systems/tallyho.js` ×2 | — | unlisted |
| `tallyho:rivalPosted` | `systems/tallyho.js` | — | unlisted |
| `tallyho:sightingFiled` | `systems/tallyho.js` | — | unlisted |
| `tallyho:standing` | `systems/tallyho.js` | — | unlisted |
| `target:noneInReach` | `systems/autoTargetAssist.js` | `ui/hud.js` | unlisted |
| `tech:researched` | `systems/ships.js` | `audio/audioSystem.js`, `systems/onboarding.js`, `systems/ships.js`, `systems/telemetry.js` | unlisted |
| `telekinesis:cast` | `systems/telekinesis.js` ×2 | `audio/feelVerbCues.js`, `render/camera.js`, `systems/gamepad.js`, `systems/survivalRecords.js`, `systems/swarmDares.js`, `systems/telemetry.js`, `ui/swarmTeaching.js` | unlisted |
| `telekinesis:end` | `systems/telekinesis.js` ×2 | `audio/feelVerbCues.js` | unlisted |
| `telekinesis:enter` | `systems/telekinesis.js` | `render/feel.js`, `systems/survivalRecords.js` | unlisted |
| `telekinesis:haulThrown` | `systems/telekinesis.js` | `systems/haul.js` | unlisted |
| `telekinesis:refused` | `systems/telekinesis.js` ×3 | `audio/feelVerbCues.js`, `systems/telemetry.js` | unlisted |
| `terrainAnchors:replenished` | `systems/terrainAnchors.js` | — | unlisted |
| `tether:attached` | `combat/attachments.js` | `audio/audioSystem.js`, `features/convoyRaid/runtime.js`, `render/authoredMotion.js`, `render/shipMicroMotion.js`, `render/vfx.js`, `save/sections/combat.js`, `systems/bracket.js`, `systems/encounterDirector.js`, `systems/impulseCharges.js`, `systems/nemesis.js`, `systems/presentationOrchestrator.js`, `systems/redKite.js`, `systems/scenarioRuntime.js`, `systems/surrenderRecovery.js`, `systems/tacticalAI.js`, `systems/telemetry.js`, `systems/tensionDirector.js`, `ui/masslineHud.js`, `ui/prompts/bulkHaulTag.js` | unlisted |
| `tether:broke` | `systems/tetherGameplay.js` ×3 | `audio/audioSystem.js`, `careers/origins/careerOrigins.js`, `render/authoredMotion.js`, `render/shipMicroMotion.js`, `systems/faction_understory.js`, `systems/holdfast.js`, `systems/lineProgression.js`, `systems/masslineTelemetry.js`, `systems/missions.js`, `systems/onboarding.js`, `systems/shepherd12.js`, `systems/surrenderRecovery.js`, `systems/telemetry.js`, `ui/stuntCallout.js` | unlisted |
| `tether:broken` | `combat/attachments.js` | `audio/audioSystem.js`, `combat/kernel.js`, `features/counterweightCircuit/physical.js`, `render/vfx.js`, `systems/capitalBossEncounters.js`, `systems/encounterDirector.js`, `systems/ilexArk.js`, `systems/impulseCharges.js`, `systems/masslineTelemetry.js`, `systems/missions.js`, `systems/presentationOrchestrator.js`, `systems/ruud.js`, `systems/scenarioRuntime.js`, `systems/surrenderRecovery.js`, `systems/tacticalAI.js`, `systems/tetherGameplay.js`, `systems/vesper.js`, `systems/volatileExposure.js`, `ui/masslineHud.js`, `ui/swarmTeaching.js` | unlisted |
| `tether:couplerLock` | `systems/tetherGameplay.js` | — | unlisted |
| `tether:cut` | `systems/tetherGameplay.js` | `audio/audioSystem.js`, `render/camera.js`, `render/vfx.js`, `systems/environmentalMachinery.js`, `systems/flightV3.js`, `systems/gamepad.js`, `systems/holdfast.js`, `systems/masslineThrow.js`, `systems/mining.js`, `systems/missions.js`, `systems/mobile/bridge.js`, `systems/onboarding.js` ×2, `systems/ruud.js`, `systems/shepherd12.js`, `systems/telemetry.js`, `systems/vesper.js`, `ui/stuntCallout.js` | unlisted |
| `tether:cutDenied` | `systems/tetherGameplay.js` | — | unlisted |
| `tether:detached` | — | `systems/missions.js` | unlisted |
| `tether:latchDenied` | `systems/masslineSnares.js`, `systems/tetherGameplay.js` ×9 | `render/authoredMotion.js`, `systems/onboarding.js`, `testing/lab/proofSixtySeconds.js`, `ui/masslineHud.js` | unlisted |
| `tether:latched` | `systems/tetherGameplay.js` | `audio/audioSystem.js`, `careers/origins/careerOrigins.js`, `render/vfx.js`, `systems/fields.js`, `systems/flightV3.js`, `systems/flybyFocus.js`, `systems/gamepad.js`, `systems/heistFacilities.js`, `systems/holdfast.js`, `systems/lawSecurity.js`, `systems/lineHeads.js`, `systems/lineProgression.js`, `systems/longBerth.js`, `systems/missions.js` ×3, `systems/mobile/bridge.js`, `systems/onboarding.js` ×7, `systems/passagePursuit.js`, `systems/pressTrials.js`, `systems/ruud.js`, `systems/shepherd12.js`, `systems/struckBellRuntime.js`, `systems/surrenderRecovery.js`, `systems/survivalRecords.js`, `systems/survivorPod.js`, `systems/swarmArena.js`, `systems/swarmBossTricks.js`, `systems/swarmCardTricks.js`, `systems/swarmDares.js`, `systems/swarmJuice.js`, `systems/telemetry.js`, `systems/vesper.js`, `testing/bots/runner.js`, `testing/lab/proofSixtySeconds.js`, `ui/hud.js`, `ui/masslineHud.js`, `ui/prompts/bulkHaulTag.js`, `ui/stuntCallout.js`, `ui/swarmTeaching.js` | unlisted |
| `tether:lineControlDenied` | `systems/tetherGameplay.js` | — | unlisted |
| `tether:massWeighed` | `systems/masslineTelemetry.js` | `systems/economyContracts.js` | unlisted |
| `tether:nearBreak` | `combat/attachments.js` | `audio/audioSystem.js`, `systems/onboarding.js` ×2, `systems/presentationOrchestrator.js` | unlisted |
| `tether:rebound` | `combat/attachments.js` | `audio/audioSystem.js`, `systems/haul.js`, `systems/impulseCharges.js`, `ui/freightTalk.js`, `ui/swarmJuiceHud.js` | unlisted |
| `tether:reel` | `combat/attachments.js` | `audio/audioSystem.js`, `systems/missions.js`, `systems/onboarding.js`, `systems/surrenderRecovery.js`, `systems/telemetry.js` | unlisted |
| `tether:reelPump` | `systems/masslineTelemetry.js` | `render/authoredMotion.js`, `ui/stuntCallout.js` | unlisted |
| `tether:releaseRated` | `systems/tetherGameplay.js` ×4 | `audio/audioSystem.js`, `render/feel.js`, `render/vfx.js`, `systems/capitalBossRuntime.js`, `systems/economy.js`, `systems/gamepad.js`, `systems/haul.js`, `systems/heroBeat.js`, `systems/lineHeads.js`, `systems/missions.js`, `systems/plants/tumblerVaultHeist.js`, `systems/presentationOrchestrator.js`, `systems/struckBellRuntime.js`, `systems/stuntGrammar.js`, `systems/swarmJuice.js`, `systems/telemetry.js`, `systems/tetherGameplay.js`, `systems/titles.js`, `testing/bots/runner.js`, `ui/masslineHud.js` | unlisted |
| `tether:released` | `systems/tetherGameplay.js` ×3 | `render/authoredMotion.js`, `render/camera.js`, `render/floorMarks.js`, `render/renderer.js`, `render/shipMicroMotion.js`, `render/vfx.js`, `systems/asteroidSites.js`, `systems/barkDirector.js`, `systems/collisionConsequences.js`, `systems/combat.js`, `systems/faction_understory.js`, `systems/holdfast.js`, `systems/lineProgression.js`, `systems/masslineTelemetry.js`, `systems/missions.js`, `systems/onboarding.js` ×3, `systems/pressTrials.js`, `systems/ruud.js`, `systems/shepherd12.js`, `systems/surrenderRecovery.js`, `systems/telemetry.js`, `systems/tumbleStates.js`, `systems/vesper.js`, `systems/world.js`, `ui/hud.js`, `ui/prompts/bulkHaulTag.js` | unlisted |
| `tether:snagCleared` | `systems/tetherGameplay.js` | `ui/stuntCallout.js` | unlisted |
| `tether:snagged` | `systems/tetherGameplay.js` | `audio/audioSystem.js` | unlisted |
| `tether:snapCatch` | `systems/masslineTelemetry.js` | `render/authoredMotion.js`, `systems/bandRadio.js`, `systems/plants/otherSide.js`, `systems/plants/radioObserverMercy.js`, `systems/plants/towWatch.js`, `ui/stuntCallout.js` | unlisted |
| `tether:strain` | `systems/tetherGameplay.js` | `audio/audioSystem.js`, `render/authoredMotion.js`, `systems/missions.js`, `systems/onboarding.js`, `systems/scenarioRuntime.js` | unlisted |
| `tether:tractorCapture` | `systems/tetherGameplay.js` | — | unlisted |
| `tether:whipImpact` | `systems/masslineImpacts.js` | `render/feel.js`, `render/floorMarks.js`, `render/vfx.js`, `systems/capitalBossEncounters.js`, `systems/capitalBossRuntime.js`, `systems/collisionConsequences.js`, `systems/combat.js`, `systems/lineHeads.js`, `systems/masslineImpactDamage.js`, `systems/missions.js`, `systems/onboarding.js` ×3, `systems/plants/tumblerVaultHeist.js`, `systems/presentationOrchestrator.js`, `systems/survivalArena.js`, `systems/swarmDrops.js`, `systems/telemetry.js`, `systems/tumbleStates.js`, `testing/bots/runner.js`, `ui/swarmTeaching.js` | unlisted |
| `tether:whipSnap` | `systems/tetherGameplay.js` | `systems/gamepad.js`, `systems/mobile/bridge.js` | unlisted |
| `tethysSwitchyard:derailed` | `systems/environmentalMachinery.js` | — | unlisted |
| `tethysSwitchyard:rerailed` | `systems/environmentalMachinery.js` | — | unlisted |
| `title:arrivalGreeted` | `ui/station/stationArrival.js` | `systems/titles.js` | forwarded |
| `title:earned` | `combat/stuntWitnesses.js` | — | unlisted |
| `title:holdResolved` | — | `systems/titles.js` | unlisted |
| `touch:guide` | `ui/screens/pause.js` | `systems/mobile/bridge.js` | known-unforwarded |
| `touch:uiAction` | `systems/mobile/bridge.js`, `ui/hud.js` | `ui/input.js` | known-unforwarded |
| `towlineTable:assistAccepted` | `systems/towlineTable.js` | — | unlisted |
| `towlineTable:assistFulfilled` | `systems/towlineTable.js` | — | unlisted |
| `towlineTable:cleanupAccepted` | `systems/towlineTable.js` | — | unlisted |
| `towlineTable:course` | — | `systems/towlineTable.js` | forwarded |
| `towlineTable:offer` | `systems/towlineTable.js` | `ui/towlineTablePrompt.js` | unlisted |
| `traffic:anvilSpillReturned` | `systems/anvilWork.js` | — | unlisted |
| `traffic:anvilTransfer` | `systems/anvilWork.js` | — | unlisted |
| `traffic:ceresCausalChain` | — | `audio/audioSystem.js`, `systems/stationContacts.js` | unlisted |
| `traffic:freightTallied` | `systems/trafficRoleOps.js` | — | unlisted |
| `traffic:haulerRegroup` | `systems/trafficRoleOps.js` | `systems/barkDirector.js` | unlisted |
| `traffic:nearMiss` | — | `systems/bandRadio.js`, `systems/barkDirector.js` | unlisted |
| `traffic:nearMissFlash` | — | `render/renderer.js` | unlisted |
| `traffic:nearMissPlant` | — | `systems/bandRadio.js` | unlisted |
| `traffic:oreCollected` | `systems/trafficRoleOps.js` | `render/authoredMotion.js`, `render/npcJobSignatureVfx.js` | unlisted |
| `traffic:passengerLinerReceipt` | `systems/trafficJobOps.js` | `ui/marketNews.js` | unlisted |
| `traffic:passengerLinerSuspended` | `systems/trafficCausalChainOps.js` | `ui/marketNews.js` | unlisted |
| `traffic:richSeamHelpReserved` | `systems/trafficRecoveryOps.js` | `systems/barkDirector.js` | unlisted |
| `traffic:spillNoticed` | `systems/trafficRoleOps.js` | `systems/barkDirector.js` | unlisted |
| `traffic:vesselRelinquished` | `systems/traffic.js` | — | unlisted |
| `travel:release` | `systems/routeFollower.js` | — | unlisted |
| `travel:request` | `systems/routeFollower.js` | — | unlisted |
| `travelLanes:slingRingPass` | `systems/travelLanes.js` | `ui/toasts.js` | unlisted |
| `tug:won` | `systems/missionStoryOps.js` | — | unlisted |
| `tumblerVault:clampPulled` | `systems/plants/tumblerVaultHeist.js` | — | unlisted |
| `tumblerVault:sentriesAlerted` | `systems/plants/tumblerVaultHeist.js` | — | unlisted |
| `tumblerVault:townNoticed` | `systems/plants/tumblerVaultHeist.js` | — | unlisted |
| `tumblerVault:unsealed` | `systems/plants/tumblerVaultHeist.js` | — | unlisted |
| `tutorial:finished` | `systems/onboarding.js` | `save/saveSystem.js`, `systems/achievements.js`, `systems/livingPoiBehaviors.js`, `systems/missions.js`, `systems/presentationAdapters.js`, `systems/story.js`, `ui/hud.js`, `ui/marketNews.js` | unlisted |
| `tutorial:say` | `systems/onboarding.js` | `audio/audioSystem.js`, `systems/story.js`, `ui/hud.js`, `ui/marketNews.js`, `ui/station/stationArrival.js`, `ui/station/stationLife.js` | unlisted |
| `ui:abandonMission` | `ui/screens/missionLog.js` ×2 | `systems/missions.js` | forwarded |
| `ui:acceptMission` | `testing/bots/adventureRoute.js`, `ui/adventureDecisions.js` | `systems/missions.js` | forwarded |
| `ui:applyLoadoutPreset` | `ui/station/screens/shipworks.js` | `systems/ships.js` | forwarded |
| `ui:bulkHaulTag` | `ui/prompts/bulkHaulTag.js` | `ui/miningHud.js` | known-unforwarded |
| `ui:bulkHaulTagCleared` | `ui/prompts/bulkHaulTag.js` | `ui/miningHud.js` | known-unforwarded |
| `ui:buy` | — | `systems/economy.js` | forwarded |
| `ui:buyModule` | `ui/station/screens/shipworks.js` | `systems/onboarding.js`, `systems/ships.js`, `systems/telemetry.js` | forwarded |
| `ui:buyPayload` | `ui/station/screens/shipworks.js` | `systems/bombs.js` | forwarded |
| `ui:buyShip` | `ui/station/screens/shipworks.js` | `systems/ships.js` | forwarded |
| `ui:cancel` | `ui/input.js` ×2 | `ui/screens/crucibleDraft.js` | known-unforwarded |
| `ui:closeAll` | `main.js`, `ui/loadingPresenter.js`, `ui/screens/crucible.js` ×3 | `ui/uiRoot.js` | known-unforwarded |
| `ui:closeCargo` | `ui/input.js` ×3 | `ui/hud.js` | known-unforwarded |
| `ui:closeComms` | `ui/input.js` ×2 | `ui/comms.js` | known-unforwarded |
| `ui:closeFieldBuild` | `ui/input.js` | `ui/fieldBuild/fieldBuildMode.js` | known-unforwarded |
| `ui:closeScreen` | `systems/survivalDraft.js`, `ui/pilotCards.js` | `ui/uiRoot.js` | known-unforwarded |
| `ui:confessionalChoose` | `ui/special500ConfessionalPrompt.js` | `systems/special500Confessional.js` | forwarded |
| `ui:confessionalReady` | `ui/special500ConfessionalPrompt.js` ×4 | `systems/special500Confessional.js` | forwarded |
| `ui:confirm` | `ui/input.js` ×3 | `audio/audioSystem.js` | known-unforwarded |
| `ui:contextWheelToggle` | `ui/orrery/hudAdapter.js` | `ui/contextWheel.js` | known-unforwarded |
| `ui:cycleComponent` | `ui/targetPanel.js` ×2 | `ui/uiRoot.js` | known-unforwarded |
| `ui:deleteLoadoutPreset` | `ui/station/screens/shipworks.js` | `systems/ships.js` | forwarded |
| `ui:endgameChoose` | `systems/missions.js`, `ui/comms.js`, `ui/station/barContacts.js` | `systems/story.js` | forwarded |
| `ui:endgameConfirm` | — | `systems/story.js` | known-unforwarded |
| `ui:endgameDecline` | `ui/comms.js` | `systems/story.js` | forwarded |
| `ui:endgameDepartAshfall` | `ui/comms.js` | `systems/story.js` | forwarded |
| `ui:endgameSandbox` | `ui/comms.js`, `ui/screens/missionLog.js` | `systems/story.js` | forwarded |
| `ui:endgameStayAshfall` | `ui/comms.js` | `systems/story.js` | forwarded |
| `ui:endgameUnfiledJump` | `ui/screens/missionLog.js` | `systems/story.js` | forwarded |
| `ui:endgameUnfiledJumpConfirm` | `ui/comms.js` | `systems/story.js` | forwarded |
| `ui:endingArchiveOpen` | `ui/screens/pause.js` | `systems/story.js` | forwarded |
| `ui:entityDrawer` | `ui/entityLinks.js` ×3 | `ui/commsRadial.js`, `ui/globalFind.js` | known-unforwarded |
| `ui:entityRoute` | `ui/entityLinks.js` | `systems/routeFollower.js`, `ui/globalFind.js` | forwarded |
| `ui:factionPresenceService` | `ui/station/serviceQuotes.js` | `systems/factionPresence.js` | forwarded |
| `ui:firstRunSplash:active` | `ui/screens/newGame.js` | `audio/audioSystem.js`, `systems/onboarding.js` | forwarded |
| `ui:firstRunSplash:done` | `ui/screens/newGame.js` ×2 | `systems/onboarding.js` | forwarded |
| `ui:fitModule` | `ui/station/screens/shipworks.js` | `systems/onboarding.js`, `systems/ships.js` | forwarded |
| `ui:fitPayload` | `ui/station/screens/shipworks.js` | `systems/bombs.js` | forwarded |
| `ui:fleetOrder` | `ui/asteroid/asteroidScreen.js`, `ui/screens/automationPanel.js` | `systems/automation.js`, `systems/wingmen.js` | forwarded |
| `ui:globalFind` | `ui/input.js` ×2, `ui/screens/pause.js` ×2 | `ui/globalFind.js` | known-unforwarded |
| `ui:heliosBay7Scan` | — | `systems/story.js` | known-unforwarded |
| `ui:kurtzInteract` | `ui/station/barContacts.js` | `systems/story.js` | forwarded |
| `ui:loadingHidden` | `ui/loadingPresenter.js` | `core/gameStartRecovery.js`, `core/hitchRecorder.js`, `core/startupJournal.js`, `main.js`, `render/trailerStaging.js`, `ui/swarmJuiceHud.js`, `ui/swarmTeaching.js`, `ui/uiRoot.js` | known-unforwarded |
| `ui:loadingHoldReleased` | `ui/loadingPresenter.js` | `main.js` | known-unforwarded |
| `ui:manifestAction` | `ui/screens/manifest.js` | `systems/manifestGame.js` | forwarded |
| `ui:manifestOpen` | `ui/screens/manifest.js` | `systems/manifestGame.js` | forwarded |
| `ui:manifestStart` | `ui/screens/manifest.js` | `systems/manifestGame.js` | forwarded |
| `ui:nextPracticeShip` | `ui/input.js` ×2 | `ui/swarmHudLayer.js` | known-unforwarded |
| `ui:popScreen` | `ui/chart/chartScreen.js`, `ui/screenNavigation.js`, `ui/screens/automationPanel.js`, `ui/screens/crucible.js` ×4, `ui/screens/manifest.js`, `ui/screens/pilotTree.js`, `ui/screens/sandbox.js`, `ui/screens/statistics.js`, `ui/screens/techTree.js` | `ui/uiRoot.js` | known-unforwarded |
| `ui:prepareBombRack` | `systems/ships.js`, `ui/station/screens/shipworks.js` | `systems/bombs.js` | forwarded |
| `ui:previewBombRackPreparation` | `systems/ships.js`, `ui/station/screens/shipworks.js` ×2 | `systems/bombs.js` | forwarded |
| `ui:purchaseFrontierRumor` | `ui/station/screens/bar.js` | `systems/world.js` | forwarded |
| `ui:purchaseSurveyData` | `ui/station/screens/bar.js` | `systems/world.js` | forwarded |
| `ui:pushScreen` | `main.js`, `systems/story.js`, `systems/survivalDraft.js`, `ui/loadingPresenter.js`, `ui/mapAuthority.js`, `ui/pilotCards.js`, `ui/screenNavigation.js`, `ui/screens/automationPanel.js`, `ui/screens/crucible.js` ×2, `ui/screens/gameOver.js`, `ui/signalInvestigationPrompt.js`, `ui/station/cinderDepartureConversation.js`, `ui/station/cinderReturnConversation.js`, `ui/station/furnaceDetailConversation.js`, `ui/station/heliosCampaignHandoff.js`, `ui/station/screens/bar.js` ×2, `ui/station/screens/industry.js`, `ui/station/stationApp.js` | `ui/pilotCards.js`, `ui/uiRoot.js` | known-unforwarded |
| `ui:replaceScreen` | `ui/screenNavigation.js` | `ui/uiRoot.js` | known-unforwarded |
| `ui:saveLoadoutPreset` | `ui/station/screens/shipworks.js` | `systems/ships.js` | forwarded |
| `ui:screenLoadingDone` | `ui/screens/mainMenu.js` ×2 | `ui/loadingPresenter.js` | known-unforwarded |
| `ui:screenTop` | `ui/screenManager.js` | `audio/audioSystem.js`, `core/inputCapture.js`, `main.js` ×2, `render/renderer.js`, `systems/onboarding.js`, `ui/bandHud.js`, `ui/comms.js`, `ui/contextWheel.js`, `ui/entityLinks.js`, `ui/kit/temperature.js`, `ui/uiRoot.js` ×3, `ui/wingmanRadial.js` | forwarded |
| `ui:selectBreak` | `ui/input.js` | `systems/input.js` | forwarded |
| `ui:sell` | `ui/station/screens/contracts.js` | `systems/economy.js` | forwarded |
| `ui:sellModule` | `ui/station/screens/shipworks.js` | `systems/ships.js` | forwarded |
| `ui:sellPayload` | `ui/station/screens/shipworks.js` | `systems/bombs.js` | forwarded |
| `ui:service` | `ui/adventureDecisions.js`, `ui/station/screens/market.js`, `ui/station/stationApp.js` ×3 | `systems/economy.js` | forwarded |
| `ui:setActiveShip` | `ui/station/screens/shipworks.js` | `systems/ships.js` | forwarded |
| `ui:setCourse` | `data/encounters/1210-the-deadweight.js`, `features/breakwaterSpur/runtime.js` ×3, `features/cinderglassJob/runtime.js` ×2, `features/rigWorkshop/jobs.js` ×3, `features/rigWorkshop/runtime.js` ×2, `features/salvageTender/runtime.js`, `features/shipbreakingYard/runtime.js` ×2, `systems/borrowedSun.js`, `systems/economy.js` ×2, `systems/factionPresence.js`, `systems/faction_choir.js`, `systems/faction_helix.js`, `systems/faction_meridian.js`, `systems/faction_understory.js`, `systems/ilexArk.js`, `systems/lamplighter.js`, `systems/missions.js` ×3, `systems/palletJack.js`, `systems/practiceYard.js`, `systems/redKite.js`, `systems/scanner.js` ×4, `systems/shipjack.js`, `systems/tallyThree.js`, `systems/towlineTable.js`, `testing/bots/adventureRoute.js`, `ui/chart/chartMinimap.js`, `ui/chart/chartScreen.js` ×4, `ui/contactHailPrompt.js`, `ui/input.js`, `ui/market/tradeLogic.js`, `ui/screens/footprint.js` ×2, `ui/station/barContacts.js`, `ui/station/cinderDepartureConversation.js`, `ui/station/cinderReturnConversation.js`, `ui/station/heliosCampaignHandoff.js`, `ui/station/screens/bar.js` | `systems/world.js` | forwarded |
| `ui:setShipAppearance` | `ui/screens/raceBoard.js`, `ui/station/screens/shipworks.js` | `systems/ships.js` | forwarded |
| `ui:setShipName` | `ui/station/screens/shipworks.js` | `systems/ships.js` | forwarded |
| `ui:setShopGoal` | `ui/station/screens/shipworks.js` ×2 | `systems/ships.js` | forwarded |
| `ui:ship:range` | `ui/station/screens/shipworks.js` | `ui/station/screens/shipworks.js` | known-unforwarded |
| `ui:shipjack` | `ui/blackFlag.js` ×5, `ui/blackFlagRegistry.js` ×3 | `systems/shipjack.js` | forwarded |
| `ui:standbyFeeChoose` | `ui/special500InvoicePrompt.js` | `systems/special500Invoice.js` | forwarded |
| `ui:talkContact` | `ui/station/screens/bar.js` | `systems/faction_understory.js`, `systems/fenceDesk.js`, `systems/special500PortraitBuoys.js`, `systems/special500Sommelier.js`, `systems/stationContacts.js`, `systems/story.js`, `systems/uniqueWrecks.js` | forwarded |
| `ui:titleContinueSave` | `ui/screens/mainMenu.js` | `render/renderer.js` | known-unforwarded |
| `ui:titleDoorIntent` | `ui/screens/mainMenu.js` ×2 | `main.js`, `ui/titleEntry.js` | known-unforwarded |
| `ui:toggleCargo` | `ui/input.js` ×3 | `ui/hud.js` | known-unforwarded |
| `ui:toggleComms` | `ui/bandHud.js`, `ui/input.js` | `ui/comms.js` | known-unforwarded |
| `ui:toggleFieldBuild` | `ui/input.js` | `ui/fieldBuild/fieldBuildMode.js` | known-unforwarded |
| `ui:toggleOverview` | `ui/input.js` | `ui/hud.js` | known-unforwarded |
| `ui:trackMission` | `ui/chart/chartScreen.js` ×2, `ui/screens/missionLog.js` ×3, `ui/station/cinderDepartureConversation.js`, `ui/station/furnaceDetailConversation.js`, `ui/station/heliosCampaignHandoff.js`, `ui/station/screens/contracts.js` ×2 | `systems/missions.js`, `systems/onboarding.js` | forwarded |
| `ui:transferParkedCargo` | `ui/station/screens/shipworks.js` | `systems/cargo.js` | forwarded |
| `ui:undock` | — | `ui/input.js` | unlisted |
| `ui:unfitModule` | `ui/station/screens/shipworks.js` | `systems/ships.js` | forwarded |
| `ui:unfitPayload` | `ui/station/screens/shipworks.js` | `systems/bombs.js` | forwarded |
| `ui:unlockTech` | `ui/screens/techTree.js` | `systems/ships.js` | forwarded |
| `ui:upgradeBombRack` | `ui/station/screens/shipworks.js` | `systems/bombs.js` | forwarded |
| `ui:wingOrder` | `ui/wingmanRadial.js` | `systems/automation.js` | forwarded |
| `ui:wingmanRadial` | `ui/input.js` | `ui/wingmanRadial.js` | known-unforwarded |
| `understory:compostRunComplete` | `systems/faction_understory.js` | — | unlisted |
| `understory:gardenFed` | `systems/faction_understory.js` | — | unlisted |
| `understory:gardenSeeded` | `systems/faction_understory.js` | — | unlisted |
| `understory:gardenStage` | `systems/faction_understory.js` | — | unlisted |
| `understory:playerGrowth` | `systems/faction_understory.js` ×2 | `systems/missions.js` | unlisted |
| `uniqueLoot:choirBellPulse` | `systems/uniqueLootAbilities.js` | — | unlisted |
| `uniqueLoot:nestbreakerSplit` | `systems/uniqueLootAbilities.js` | — | unlisted |
| `uniqueLoot:paleCoilBlink` | `systems/uniqueLootAbilities.js` | — | unlisted |
| `uniqueWreck:bearingFixed` | `systems/uniqueWrecks.js` | `audio/audioSystem.js`, `systems/missions.js`, `ui/discoveryPlate.js` | unlisted |
| `uniqueWreck:blackBoxRecovered` | `systems/uniqueWrecks.js` | — | unlisted |
| `uniqueWreck:choiceBlocked` | `systems/uniqueWrecks.js` | — | unlisted |
| `uniqueWreck:choose` | `systems/missionObjectiveOps.js`, `ui/recoveryEncounterPrompt.js` | `systems/uniqueWrecks.js` | forwarded |
| `uniqueWreck:complicationScheduled` | `systems/uniqueWrecks.js` | `ui/marketNews.js` | unlisted |
| `uniqueWreck:complicationTriggered` | `systems/uniqueWrecks.js` ×3 | `systems/missions.js` | unlisted |
| `uniqueWreck:decisionReady` | `systems/uniqueWrecks.js` | `systems/missions.js`, `ui/recoveryEncounterPrompt.js` | unlisted |
| `uniqueWreck:decisionRequest` | — | `systems/uniqueWrecks.js` | unlisted |
| `uniqueWreck:encounterActivated` | `systems/uniqueWrecks.js` | `systems/missions.js` | unlisted |
| `uniqueWreck:encounterCompleted` | `systems/uniqueWrecks.js` | — | unlisted |
| `uniqueWreck:encounterRequested` | `systems/uniqueWrecks.js` ×2 | — | unlisted |
| `uniqueWreck:resolved` | `systems/uniqueWrecks.js` | `systems/missions.js`, `systems/stationContacts.js`, `systems/traffic.js`, `ui/recoveryEncounterPrompt.js` | unlisted |
| `uniqueWreck:rumorHeard` | `systems/trafficJobOps.js`, `ui/station/screens/bar.js` | — | forwarded |
| `uniqueWreck:rumorRecorded` | `systems/uniqueWrecks.js` | `systems/missions.js` | unlisted |
| `uniqueWreck:salvaged` | `systems/uniqueWrecks.js` | — | unlisted |
| `uniqueWreck:scanBlocked` | `systems/uniqueWrecks.js` | `systems/world.js` | unlisted |
| `uniqueWreck:storyRewardDisposed` | `systems/uniqueWrecks.js` | — | unlisted |
| `uniqueWreck:storyRewardGranted` | `systems/uniqueWrecks.js` | `systems/factions.js` | unlisted |
| `v2:flavorPresented` | `systems/v2FlavorRuntime.js` | `systems/missions.js`, `ui/bandHud.js` | unlisted |
| `vael:clauseDone` | `systems/faction_vael.js` | — | unlisted |
| `vael:clauseFailed` | `systems/faction_vael.js` | — | unlisted |
| `vael:clauseLapsed` | `systems/faction_vael.js` | — | unlisted |
| `vael:clausePosted` | `systems/faction_vael.js` | — | unlisted |
| `vael:clauseSigned` | `systems/faction_vael.js` | — | unlisted |
| `vael:debtorCollected` | `systems/faction_vael.js` | — | unlisted |
| `vael:debtorPosted` | `systems/faction_vael.js` | — | unlisted |
| `vael:debtorSkipped` | `systems/faction_vael.js` ×2 | — | unlisted |
| `vael:debtorTransferred` | `systems/faction_vael.js` | — | unlisted |
| `vael:hullScriptRead` | `systems/faction_vael.js` | — | unlisted |
| `vael:invoiceFiled` | `systems/faction_vael.js` | — | unlisted |
| `vael:invoiceReminded` | `systems/faction_vael.js` | — | unlisted |
| `vael:invoiceSettled` | `systems/faction_vael.js` | — | unlisted |
| `vael:ledgerFiled` | `systems/faction_vael.js` | — | unlisted |
| `vael:lienClamped` | `systems/faction_vael.js` | — | unlisted |
| `vael:lienCut` | `systems/faction_vael.js` | — | unlisted |
| `vael:lienPaid` | `systems/faction_vael.js` | — | unlisted |
| `vael:lienServed` | `systems/faction_vael.js` | — | unlisted |
| `vael:lienTelegraph` | `systems/faction_vael.js` | — | unlisted |
| `vael:lienThrown` | `systems/faction_vael.js` | — | unlisted |
| `vael:lienTransferred` | `systems/faction_vael.js` | — | unlisted |
| `vael:marked` | `systems/faction_vael.js` | — | unlisted |
| `vael:milestone` | `systems/faction_vael.js` | — | unlisted |
| `vael:pageNineArmed` | `systems/faction_vael.js` | — | unlisted |
| `vael:pageTurned` | `systems/faction_vael.js` | — | unlisted |
| `vael:paperTier` | `systems/faction_vael.js` ×2 | — | unlisted |
| `vael:patrolHail` | `systems/faction_vael.js` | — | unlisted |
| `vael:patrolPosted` | `systems/faction_vael.js` | — | unlisted |
| `vael:patrolWithdrew` | `systems/faction_vael.js` | — | unlisted |
| `vael:reading` | `systems/faction_vael.js` | — | unlisted |
| `vael:riderLeft` | `systems/faction_vael.js` | — | unlisted |
| `vael:riderOpened` | `systems/faction_vael.js` | — | unlisted |
| `vael:writClosed` | `systems/faction_vael.js` | — | unlisted |
| `vael:writHullKilled` | `systems/faction_vael.js` | — | unlisted |
| `vael:writPosted` | `systems/faction_vael.js` | — | unlisted |
| `vael:writRecalled` | `systems/faction_vael.js` | — | unlisted |
| `vael:writServed` | `systems/faction_vael.js` | — | unlisted |
| `vael:writTelegraph` | `systems/faction_vael.js` | — | unlisted |
| `verb:used` | `systems/onboarding.js` | `systems/telemetry.js` | unlisted |
| `verge:checkpointCleared` | `systems/faction_verge.js` | — | unlisted |
| `verge:lawWoke` | `systems/worldPressure.js` | — | unlisted |
| `vesper:met` | `systems/vesper.js` | — | unlisted |
| `vesper:note` | `systems/vesper.js` | — | unlisted |
| `vesper:performance` | `systems/vesper.js` | — | unlisted |
| `vesper:phraseProgress` | `systems/vesper.js` | — | unlisted |
| `vesper:voice` | `systems/vesper.js` ×2 | — | unlisted |
| `vestaOreCache:choose` | `ui/recoveryEncounterPrompt.js` | `systems/world.js` | forwarded |
| `vestaOreCache:decisionReady` | `systems/worldCacheRecovery.js` | `ui/recoveryEncounterPrompt.js` | unlisted |
| `vestaOreCache:resolved` | — | `systems/stationContacts.js`, `ui/recoveryEncounterPrompt.js` | unlisted |
| `voice:cancel` | `ui/alerts.js` ×3, `ui/survivalHud.js` | `ui/voiceArbiter.js` | forwarded |
| `voice:centre` | `systems/survivalAnnounce.js` | `ui/voiceArbiter.js` | forwarded |
| `voice:clear` | `ui/survivalHud.js`, `ui/voiceArbiter.js` ×4 | `ui/alerts.js`, `ui/freightTalk.js` | known-unforwarded |
| `voice:dismiss` | `ui/bindings.js`, `ui/input.js` | `ui/voiceArbiter.js` | forwarded |
| `voice:floor` | `ui/voiceArbiter.js` | — | known-unforwarded |
| `voice:say` | `audio/audioSystem.js`, `audio/handlers/world.js`, `features/breakwaterSpur/runtime.js`, `systems/achievements.js`, `systems/barkDirector.js`, `systems/castNotices.js`, `systems/mines.js` ×4, `systems/plantSupport.js` ×2, `systems/plants/afterHoursCoach.js`, `systems/plants/anselsDish.js`, `systems/plants/badMagnetPlant.js`, `systems/plants/borrowedBoost.js`, `systems/plants/kidMechanic.js`, `systems/plants/kindChecker.js`, `systems/plants/loanerGunPlant.js`, `systems/plants/onTheCallPlant.js`, `systems/plants/pl107EmptySlot.js`, `systems/plants/pl129SomebodysCrate.js`, `systems/plants/pl172ShadeMarket.js`, `systems/plants/pl179KesslersNumber.js`, `systems/plants/pl183TheWeather.js`, `systems/plants/pl192AgainMaybe.js`, `systems/plants/pl214PyrrhaBox.js`, `systems/plants/pl257GutterRun.js`, `systems/plants/pl260FiftiethVisit.js`, `systems/plants/pl336LampKeeper.js`, `systems/plants/pl355TheUnit.js`, `systems/plants/pl362NameOnPlate.js` ×2, `systems/plants/rescueDividend.js`, `systems/plants/reversedRobberyPlant.js`, `systems/plants/spareBed.js`, `systems/plants/sponsorshipPlant.js`, `systems/plants/umbrellaCrane.js`, `systems/plants/veteranTapPlant.js`, `systems/survivalAnnounce.js` ×4, `systems/survivalArena.js` ×2, `systems/world.js` ×2, `ui/alerts.js`, `ui/hud.js` | `ui/voiceArbiter.js` | known-unforwarded |
| `voice:surface` | `ui/voiceArbiter.js` ×2 | `audio/audioSystem.js`, `features/salvageOutfits/presentation.js`, `systems/barkDirector.js`, `systems/heliosCuttingCourtesy.js`, `systems/heliosSharedCut.js`, `systems/livingPoiBehaviors.js`, `systems/sectorCast.js`, `systems/stationBroadcast.js`, `systems/story.js`, `systems/vesper.js`, `ui/alerts.js`, `ui/freightTalk.js`, `ui/survivalHud.js`, `ui/voiceArbiter.js`, `world/anvilOrchardEncounter.js`, `world/anvilOrchardHarvestEncounter.js`, `world/anvilOrchardShiftEncounter.js` | forwarded |
| `vultures:claimed` | `world/spillVultures.js` | — | unlisted |
| `vultures:departed` | `world/spillVultures.js` ×2 | `systems/barkDirector.js` | unlisted |
| `vultures:dispatch` | `world/spillVultures.js` | `systems/barkDirector.js` | unlisted |
| `vultures:race` | `world/spillVultures.js` | `systems/barkDirector.js` | unlisted |
| `warrant:acceptPayment` | `ui/warrantOfferPrompt.js` | — | forwarded |
| `warrant:hunterDisabled` | — | `systems/bandRadio.js`, `systems/deedRecord.js` | unlisted |
| `warrant:hunterEscaped` | — | `systems/deedRecord.js` | unlisted |
| `watch:changed` | `ui/entityLinks.js` ×2 | `ui/watchlistHud.js` | known-unforwarded |
| `weapons:debrisOrbitClaimed` | `systems/weapons.js` | — | unlisted |
| `weapons:inertialShunt` | `systems/weapons.js` | `ui/stuntCallout.js` | unlisted |
| `weapons:mineArmed` | `systems/weapons.js` | `audio/audioSystem.js` | unlisted |
| `weapons:mineDeployed` | `systems/weapons.js` | `render/vfx.js` | unlisted |
| `weapons:mineDetonated` | `systems/weapons.js` | `systems/telemetry.js` | unlisted |
| `weapons:mineExpired` | `systems/weapons.js` | `render/vfx.js`, `systems/presentationOrchestrator.js` | unlisted |
| `weapons:momentumSinkPlanted` | `systems/weapons.js` | `audio/audioSystem.js` | unlisted |
| `weapons:momentumSinkReleased` | `systems/weapons.js` | `audio/audioSystem.js` | unlisted |
| `weapons:mortarDetonated` | `systems/weapons.js` | — | unlisted |
| `weapons:mortarLanded` | `systems/weapons.js` | — | unlisted |
| `weapons:vent` | `systems/weapons.js` | `audio/audioSystem.js`, `render/shipMicroMotion.js`, `render/vfx.js`, `systems/ships.js`, `systems/tacticalAI.js` | unlisted |
| `weather:ionBlackout` | `systems/environmentalMachinery.js` ×2 | — | unlisted |
| `web:linked` | `combat/tetherWebs.js` | — | unlisted |
| `well:capture` | `systems/fields.js` | — | unlisted |
| `well:fling` | `systems/fields.js` | `systems/flightV3.js`, `ui/stuntCallout.js` | unlisted |
| `well:grind` | `systems/fields.js` | `systems/impulseCharges.js` | unlisted |
| `well:haulerDragged` | `systems/fields.js` | `systems/deedRecord.js`, `systems/traffic.js` | unlisted |
| `wexTicket:found` | `systems/wexTicket.js` | — | unlisted |
| `wingMorale:broken` | `systems/wingMorale.js` | — | unlisted |
| `wingMorale:enraged` | `systems/wingMorale.js` | — | unlisted |
| `wingMorale:reinforcementBlocked` | `systems/wingMorale.js` | — | unlisted |
| `wingOrder:accepted` | `systems/automation.js` | `systems/wingmen.js` | unlisted |
| `wingOrder:blocked` | `systems/automation.js` | `ui/wingmanRadial.js` | unlisted |
| `wingOrder:converted` | `systems/wingmen.js` | `ui/wingmanRadial.js` | unlisted |
| `wingOrder:status` | `systems/automation.js` | `ui/wingmanRadial.js` | unlisted |
| `wingmen:gap` | `systems/wingmen.js` | — | unlisted |
| `world:abortJumpCharge` | `systems/story.js`, `ui/comms.js` | `systems/world.js` | forwarded |
| `world:ambientArrival` | `systems/world.js` | — | unlisted |
| `world:confirmUnfiledJump` | `systems/story.js` | `systems/world.js` | unlisted |
| `world:courtRulingRecorded` | `systems/world.js` | — | unlisted |
| `world:criticalSpawnDeferred` | `systems/world.js` ×2 | — | unlisted |
| `world:farActorRestored` | `systems/world.js`, `world/farActorTable.js` | `systems/npcJobsRuntime.js`, `systems/traffic.js` | unlisted |
| `world:farActorShelved` | `world/farActorTable.js` | `systems/npcJobsRuntime.js`, `systems/traffic.js` | unlisted |
| `world:membership` | `systems/world.js` | `systems/presentationOrchestrator.js` | unlisted |
| `world:originShift` | `systems/world.js` | — | unlisted |
| `world:playerRelocated` | `systems/world.js` | `core/coreSystem.js`, `core/physics.js`, `render/renderer.js`, `render/vfx.js`, `systems/secondRinse.js` | forwarded |
| `world:requestJump` | `systems/routeFollower.js`, `systems/story.js`, `ui/chart/chartScreen.js` ×2 | `systems/world.js` | forwarded |
| `world:requestRoute` | `ui/chart/chartScreen.js` ×3 | `systems/world.js` | forwarded |
| `world:requestSectorScan` | `ui/chart/chartScreen.js` | `systems/world.js` | forwarded |
| `world:requestUnfiledJump` | `systems/story.js` | `systems/world.js` | unlisted |
| `world:residency` | `systems/world.js` ×3 | `render/renderer.js` | unlisted |
| `world:spawnLimited` | `systems/world.js` | — | unlisted |
| `world:stuckCleared` | `systems/world.js` | `ui/stuckTowPrompt.js` | unlisted |
| `world:stuckTowAccept` | `ui/stuckTowPrompt.js` | `systems/world.js` | forwarded |
| `world:stuckTowOffer` | `systems/world.js` | `ui/stuckTowPrompt.js` | unlisted |
| `world:zoneEntered` | `systems/world.js` | `data/hazardLanguage.js`, `systems/livingPoiBehaviors.js` | unlisted |
| `world:zoneExited` | `systems/world.js` | `data/hazardLanguage.js` | unlisted |
| `worldPressure:auditAnnounced` | `systems/worldPressure.js` | `systems/missions.js` | unlisted |
| `worldPressure:auditDelayed` | `systems/worldPressure.js` | — | unlisted |
| `worldPressure:colossusRemains` | `systems/worldPressure.js` | — | unlisted |
| `worldPressure:gateClosed` | `systems/worldPressure.js` | `systems/missions.js` | unlisted |
| `worldPressure:scaffoldSpawned` | `systems/worldPressure.js` | — | unlisted |
| `worldPressure:slowGray` | `systems/worldPressure.js` | — | unlisted |
| `worldPressure:tideChanged` | `systems/worldPressure.js` | — | unlisted |
| `worldSite:failureReceipt` | `systems/asteroidSites.js` | `systems/presentationOrchestrator.js` | unlisted |
| `worldSite:operationReceipt` | `systems/asteroidSites.js` | `audio/worldFeelSeams.js`, `systems/economy.js`, `systems/presentationOrchestrator.js`, `systems/traffic.js` | unlisted |
| `wreck:ruptureFired` | `render/visualFactory.js` ×2 | `systems/aftermathWrecks.js` | forwarded |
| `wreck:settled` | `combat/haulState.js` | `systems/collisionConsequences.js`, `systems/haul.js`, `systems/survivalArena.js` | unlisted |
| `wreck:split` | `systems/hullFracture.js` | `audio/feelVerbCues.js` | unlisted |
| `wreckCourt:action` | `ui/physicalJobsPrompt.js` | `systems/wreckCourt.js` | forwarded |
| `wreckCourt:lawFact` | `systems/wreckCourt.js` | `systems/heat.js` | unlisted |
| `wreckCourt:opened` | `systems/wreckCourt.js` | `ui/physicalJobsPrompt.js` | unlisted |
| `wreckCourt:result` | `systems/wreckCourt.js` | `ui/physicalJobsPrompt.js` | unlisted |
| `wreckCourt:ruled` | `systems/wreckCourt.js` | `systems/deedRecord.js`, `ui/physicalJobsPrompt.js` | unlisted |
| `wreckCourt:worldFact` | `systems/wreckCourt.js` | `systems/world.js` | unlisted |
| `wreckEcology:decayed` | `systems/aftermathWrecks.js` | — | unlisted |
| `wreckEcology:departed` | `systems/aftermathWrecks.js` | `systems/barkDirector.js`, `systems/uniqueWrecks.js` | unlisted |
| `wreckEcology:rivalPressured` | `systems/aftermathWrecks.js` | `systems/barkDirector.js` | unlisted |
| `wreckEcology:scavenged` | `systems/aftermathWrecks.js` | `systems/barkDirector.js` | unlisted |
| `wreckEcology:seeded` | `systems/aftermathWrecks.js` | — | unlisted |
| `wreckEcology:spawned` | `systems/aftermathWrecks.js` | `systems/npcJobsRuntime.js` | unlisted |
| `wreckField:source` | `systems/factionPresence.js`, `systems/salvage.js`, `systems/uniqueWrecks.js` | `systems/aftermathWrecks.js` | unlisted |
| `wreckMarket:rates` | `systems/rookBooth.js` | — | unlisted |
| `wreckMission:choiceApplied` | `systems/missionObjectiveOps.js` | — | unlisted |
| `wreckMission:choose` | `ui/wreckChoicePrompt.js` | `systems/missions.js` | forwarded |
| `yard:haulLanded` | `systems/yardWinch.js` | — | unlisted |
| `yard:raidLost` | `systems/yardAlarm.js` | `systems/asteroidSites.js` | unlisted |
| `yard:slagPoured` | `systems/yardSlag.js` | — | unlisted |
| `yard:winchReel` | `systems/yardWinch.js` | — | unlisted |
| `yard:winchTook` | `systems/yardWinch.js` | — | unlisted |

