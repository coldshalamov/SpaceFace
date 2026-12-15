# System Registry — auto-generated

> **Do not edit by hand.** Regenerate with `npm run build:indexes`. Derives the system list,
> init/update order, and per-system event emissions/subscriptions by scanning `src/`.
> The init and update orders are projections of `src/sim/schedule.js`.
>
> The `flight` slot is always `flightV3` and the `ai` slot is always the tactical AI;
> defaults: `aiBackend:'sg06-tactical'`, `physicsBackend:'rapier-dynamic'`.

## Init order (registration order)

```
core → runSession → survivalWave → survivalRewards → survivalDraft → survivalResults → killReplay → chainKills → killcamRecorder → survivalAnnounce → survivalArena → swarmArena → swarmFortify → swarmSupply → swarmDrops → swarmChain → swarmJuice → swarmElites → swarmCourseTwists → survivalRun → voiceArbiter → input → autoTargetAssist → flybyFocus → telekinesis → cloak → scanner → spectrum → scanReveal → buildIdentity → lawSecurity → pirateDisguise → pirateParley → pirateDisengage → aceMemory → barkDirector → ai → dockingCorridor → physics → latchNine → aiPorts → reactiveMatter → orbitalGallery → kineticLeague → tumbleStates → collisionConsequences → stuntGrammar → aiEncounter → actions → heroManeuvers → flight → cruise → weapons → countermeasures → impulseCharges → hullBurst → mines → bombs → emergentPrimitives → environmentMaterials → massSeed → uniqueLootAbilities → fields → stormChase → gyreSnare → shieldPylons → environmentalMachinery → planetRuntime → combat → combatOutcome → aftermathWrecks → dyingHull → capitalBossEncounters → swarmBossTricks → uniqueWrecks → titles → wingMorale → tetherGameplay → heroBeat → surrenderRecovery → shipjack → custodyConsequences → mercyService → wreckCourt → masslineTelemetry → masslineThreats → masslineImpacts → masslineSnares → masslineThrow → masslineImpactDamage → lootShards → understoryGardens → fulfillmentRoutes → pitbornCull → vaelLiens → archiveRedaction → choirResonance → vergeCourt → frontierHomesteads → terrainAnchors → jettisonImpulse → volatileExposure → mining → fieldDepletion → cargo → fragileCargo → moistureLoss → economy → automation → asteroidSites → industrialDisasters → asteroidFormations → wingmen → intervention → lossLedger → provenanceLedger → chronicler → factionPresence → spawnBudget → world → heistFacilities → regionalEcology → tensionDirector → derelictExpedition → encounterDirector → convoyRaid → towjaw → kineticCatalysts → rockCore → scissorwake → nemesis → nemesisEncounter → nemesisSignals → routeFollower → travelLanes → livingPoiBehaviors → pirateRumor → ambushSignatures → bountyHunt → stationSideEventDirector → stationContacts → stationContactLoadBoundary → stationServices → stationParts → difficultyDirector → gateControlDirector → morrow → vesper → bracket → ravel → solstice → rubric → ruckus → ruud → docket → wexTicket → salvage → tallyThree → lastShift → lastShiftPrompt → redKite → redKitePrompt → sableVenn → ilexArk → ilexArkPrompt → kilnback → mothlight → mothlightPrompt → palletJack → palletJackPrompt → secondRinse → lossInvestigation → salvageActions → survivorPod → rookBooth → kesslerScale → furnaceIntake → gateThreeWeir → slateColumn → bouncer → receipt → mop → tallyho → tare → lamplighter → shepherd12 → quill → holdfast → bellhop → practiceYard → gravedigger → recoveryEncounter → factions → massSignature → faction_concord → faction_meridian → faction_helix → faction_drift → lineHeads → sectorSim → towlineTable → towlineTablePrompt → shipbreakingYard → shipbreakingYardBrowser → rigWorkshop → salvageTender → salvageTenderPrompt → cinderglassJob → cinderglassJobPrompt → counterweightCircuit → counterweightCircuitPrompt → breakwaterSpur → breakwaterSpurPrompt → borrowedSun → borrowedSunPrompt → borrowedVoice → borrowedVoicePrompt → salvageOutfits → salvageOutfitsPrompt → npcJobsRuntime → careerOrigins → careerLadders → liveCareerLadderBranches → missions → careerContracts → economyContracts → postEndingReplay → story → scenarioRuntime → presentationOrchestrator → presentationAdapters → ships → crafting → heat → traffic → varianceAdjustmentBerth → drill → claims → beacons → bandRadio → plants → v2FlavorRuntime → longBerth → crew → onboarding → masslineHud → massSeedHud → fieldHud → pylonHud → planetHud → miningHud → survivalHud → swarmJuiceHud → crucibleFocus → sectorPostcard → sectorArrivalPlate → dockDenyBanner → stationBroadcast → hazardHints → noFireAdvisory → bulkHaulTag → causeLedger → customsPrompt → impoundPayPrompt → warrantOfferPrompt → moralTrapPrompt → wreckChoicePrompt → stuckTowPrompt → deedRecord → historyWear → cargoConscience → securityReadoutSystem → priceForecastSystem → contractClausesSystem → moralTrapSystem → moralMemory → special500 → special500Spectacle → special500Question → special500Invoice → special500PortraitBuoys → special500Sommelier → special500DockLedger → special500HullLog → special500ReadEverything → special500CollectiveHours → special500Confessional → special500DeathBell → special500ForgeKaraoke → mail → worldClock → worldPressure → lineProgression → render → vfx → feel → audio → ui → save
```

## Update order (per-tick order)

```
input → autoTargetAssist → flybyFocus → telekinesis → cloak → lawSecurity → scanner → spectrum → scanReveal → buildIdentity → pirateDisguise → pirateParley → pirateDisengage → aceMemory → factionPresence → nemesis → nemesisEncounter → capitalBossEncounters → kilnback → mothlight → palletJack → secondRinse → ai → barkDirector → aiEncounter → actions → beacons → travelLanes → orbitalGallery → kineticLeague → heroManeuvers → flight → cruise → redKite → ilexArk → aiPorts → tumbleStates → collisionConsequences → stuntGrammar → weapons → countermeasures → bombs → emergentPrimitives → environmentMaterials → impulseCharges → hullBurst → mines → massSeed → uniqueLootAbilities → dockingCorridor → environmentalMachinery → survivalArena → swarmFortify → fields → stormChase → gyreSnare → shieldPylons → planetRuntime → morrow → vesper → bracket → ravel → solstice → rubric → ruckus → ruud → docket → industrialDisasters → salvageTender → convoyRaid → towjaw → derelictExpedition → kineticCatalysts → physics → reactiveMatter → latchNine → combat → combatOutcome → aftermathWrecks → dyingHull → titles → wingMorale → tetherGameplay → surrenderRecovery → shipjack → custodyConsequences → mercyService → wreckCourt → masslineTelemetry → masslineThreats → masslineImpacts → masslineSnares → masslineThrow → masslineImpactDamage → lootShards → terrainAnchors → jettisonImpulse → lineHeads → volatileExposure → mining → fieldDepletion → cargo → fragileCargo → moistureLoss → automation → asteroidSites → asteroidFormations → wingmen → crafting → economy → intervention → world → heistFacilities → regionalEcology → tensionDirector → encounterDirector → rockCore → scissorwake → routeFollower → livingPoiBehaviors → pirateRumor → ambushSignatures → bountyHunt → stationSideEventDirector → stationServices → stationParts → difficultyDirector → gateControlDirector → salvage → tallyThree → lastShift → sableVenn → lossInvestigation → salvageActions → survivorPod → rookBooth → kesslerScale → furnaceIntake → gateThreeWeir → slateColumn → bouncer → receipt → mop → tallyho → tare → lamplighter → shepherd12 → quill → holdfast → bellhop → practiceYard → gravedigger → recoveryEncounter → factions → massSignature → faction_concord → faction_meridian → faction_helix → faction_drift → understoryGardens → fulfillmentRoutes → pitbornCull → vaelLiens → archiveRedaction → choirResonance → vergeCourt → frontierHomesteads → sectorSim → towlineTable → shipbreakingYard → rigWorkshop → counterweightCircuit → breakwaterSpur → borrowedVoice → borrowedSun → salvageOutfits → npcJobsRuntime → cinderglassJob → missions → careerOrigins → careerLadders → liveCareerLadderBranches → story → scenarioRuntime → swarmArena → survivalWave → swarmCourseTwists → survivalRun → swarmBossTricks → swarmChain → killReplay → killcamRecorder → survivalResults → swarmJuice → heroBeat → swarmElites → swarmDrops → heat → traffic → drill → claims → chronicler → longBerth → crew → bandRadio → plants → onboarding → masslineHud → massSeedHud → fieldHud → pylonHud → planetHud → miningHud → survivalHud → swarmJuiceHud → crucibleFocus → noFireAdvisory → moralTrapSystem → moralMemory → special500 → special500Spectacle → special500Question → special500Invoice → special500PortraitBuoys → special500Sommelier → special500CollectiveHours → voiceArbiter → mail → worldClock → worldPressure → lineProgression → save
```

## Per-system detail

| Slot | Likely file | Lines | Emits (count) | Subscribes (count) | Top events |
|---|---|---|---|---|---|
| `input` | `systems/input.js` | 3010 | 1 | 6 | `drill:beginRejected`×1 |
| `autoTargetAssist` | `systems/autoTargetAssist.js` | 299 | 0 | 5 | — |
| `flybyFocus` | `systems/flybyFocus.js` | 545 | 4 | 2 | `audio:cue`×1, `flybyFocus:cancel`×1, `flybyFocus:end`×1 |
| `telekinesis` | `systems/telekinesis.js` | 828 | 13 | 2 | `telekinesis:refused`×3, `audio:cue`×2, `bulletTime:end`×2 |
| `cloak` | `systems/cloak.js` | 513 | 7 | 11 | `audio:cue`×2, `cloak:ambush`×1, `cloak:burned`×1 |
| `lawSecurity` | `systems/lawSecurity.js` | 9353 | 0 | 33 | — |
| `scanner` | `systems/scanner.js` | 2569 | 39 | 16 | `contactHail:clear`×6, `ui:setCourse`×4, `contactHail:offer`×3 |
| `spectrum` | `systems/spectrum/index.js` | 369 | 4 | 0 | `signal:scanResults`×2, `signal:investigating`×1, `spectrum:resolved`×1 |
| `scanReveal` | `systems/scanReveal.js` | 1624 | 8 | 3 | `economy:grantCredits`×2, `lossLedger:claimSurvey`×1, `scan:capabilityVerdicts`×1 |
| `buildIdentity` | `systems/buildIdentity.js` | 355 | 1 | 2 | `buildIdentity:revealed`×1 |
| `pirateDisguise` | `systems/pirateDisguise.js` | 1476 | 0 | 6 | — |
| `pirateParley` | `systems/pirateParley.js` | 1005 | 1 | 1 | `economy:chargeCredits`×1 |
| `pirateDisengage` | `systems/pirateDisengage.js` | 703 | 0 | 0 | — |
| `aceMemory` | `systems/aceMemory.js` | 2542 | 0 | 0 | — |
| `factionPresence` | `systems/factionPresence.js` | 1909 | 25 | 18 | `presentation:caption`×5, `comms:popup`×4, `factionPresence:spawned`×3 |
| `nemesis` | `systems/nemesis.js` | 568 | 0 | 0 | — |
| `nemesisEncounter` | `systems/nemesisEncounter.js` | 9 | 0 | 0 | — |
| `capitalBossEncounters` | `systems/capitalBossEncounters.js` | 1259 | 13 | 0 | `capitalBoss:telegraphEnd`×4, `capitalBoss:actRetried`×1, `capitalBoss:keelbreakerStun`×1 |
| `kilnback` | `systems/kilnback.js` | 453 | 4 | 0 | `kilnback:caskReleased`×1, `kilnback:caskSalvaged`×1, `kilnback:coolantReleased`×1 |
| `mothlight` | `systems/mothlight.js` | 374 | 3 | 0 | `mothlight:identified`×1, `mothlight:lampReleased`×1, `mothlight:phase`×1 |
| `palletJack` | `systems/palletJack.js` | 533 | 5 | 0 | `palletJack:lost`×1, `palletJack:offer`×1, `palletJack:phase`×1 |
| `secondRinse` | `systems/secondRinse.js` | 313 | 0 | 0 | — |
| `ai` | `systems/tacticalAI.js` (+ legacy) | 1741 | 4 | 0 | `ai:telegraph`×3, `audio:cue`×1 |
| `barkDirector` | `systems/barkDirector.js` | 4610 | 6 | 0 | `audio:cue`×3, `npc:hailed`×2, `barkDirector:voice`×1 |
| `aiEncounter` | `systems/aiEncounter.js` | 897 | 0 | 6 | — |
| `actions` | `systems/actions.js` | 14 | 0 | 0 | — |
| `beacons` | `systems/beacons.js` | 289 | 5 | 3 | `audio:cue`×3, `beacon:deployed`×1, `economy:chargeCredits`×1 |
| `travelLanes` | `systems/travelLanes.js` | 1657 | 0 | 3 | — |
| `orbitalGallery` | `gallery/orbital/system.js` | 151 | 0 | 0 | — |
| `kineticLeague` | `sports/kineticLeague/live.js` | 280 | 0 | 0 | — |
| `heroManeuvers` | `systems/heroManeuvers.js` | 793 | 4 | 0 | `audio:cue`×4 |
| `flight` | `systems/flightV3.js` (+ legacy) | 2564 | 9 | 12 | `nav:autopilot`×3, `flight:modeChanged`×1, `flight:sweptHull`×1 |
| `cruise` | `systems/cruise.js` | 356 | 6 | 6 | `cruise:charging`×1, `cruise:dropped`×1, `cruise:engaged`×1 |
| `redKite` | `systems/redKite.js` | 355 | 5 | 0 | `redKite:aborted`×1, `redKite:finished`×1, `redKite:offer`×1 |
| `ilexArk` | `systems/ilexArk.js` | 360 | 6 | 0 | `ilexArk:accepted`×1, `ilexArk:finished`×1, `ilexArk:offer`×1 |
| `aiPorts` | `systems/aiPorts.js` | 2495 | 2 | 0 | `ai:encounterCommand`×1, `cloak:faded`×1 |
| `tumbleStates` | `systems/tumbleStates.js` | 1429 | 11 | 8 | `audio:cue`×2, `presentation:vfxCue`×2, `combat:routeDamage`×1 |
| `collisionConsequences` | `systems/collisionConsequences.js` | 2010 | 2 | 9 | `combat:collisionConsequence`×1, `combat:collisionDebris`×1 |
| `stuntGrammar` | `systems/stuntGrammar.js` | 322 | 9 | 0 | `faction:repDelta`×2, `loot:drop`×1, `stunt:arenaLawBounty`×1 |
| `weapons` | `systems/weapons.js` | 4774 | 30 | 0 | `combat:fire`×4, `presentation:vfxCue`×4, `weapons:vent`×3 |
| `countermeasures` | `systems/countermeasures.js` | 894 | 5 | 3 | `audio:cue`×2, `countermeasure:denied`×1, `countermeasure:deployed`×1 |
| `bombs` | `systems/bombs.js` | 1879 | 33 | 14 | `bombs:denied`×8, `economy:chargeCredits`×4, `bombs:cycle`×3 |
| `emergentPrimitives` | `systems/emergentPrimitives.js` | 1278 | 2 | 0 | `emergent:audio`×1, `emergent:contact`×1 |
| `environmentMaterials` | `systems/environmentMaterials.js` | 674 | 2 | 1 | `asteroid:chunked`×1, `emergent:audio`×1 |
| `impulseCharges` | `systems/impulseCharges.js` | 2072 | 28 | 9 | `audio:cue`×6, `charge:detonated`×5, `chain:slam`×2 |
| `hullBurst` | `systems/hullBurst.js` | 627 | 17 | 0 | `audio:cue`×5, `presentation:vfxCue`×5, `hullBurst:hit`×3 |
| `mines` | `systems/mines.js` | 805 | 18 | 9 | `voice:say`×4, `mines:armed`×3, `mines:released`×2 |
| `massSeed` | `systems/massSeed.js` | 926 | 27 | 7 | `massSeed:collapsed`×4, `massSeed:collapsing`×4, `presentation:vfxCue`×4 |
| `uniqueLootAbilities` | `systems/uniqueLootAbilities.js` | 593 | 3 | 5 | `uniqueLoot:choirBellPulse`×1, `uniqueLoot:nestbreakerSplit`×1, `uniqueLoot:paleCoilBlink`×1 |
| `dockingCorridor` | `systems/dockingCorridor.js` | 411 | 0 | 4 | — |
| `environmentalMachinery` | `systems/environmentalMachinery.js` | 2959 | 15 | 10 | `environmentalMachinery:ensureAnvil`×2, `weather:ionBlackout`×2, `audio:cue`×1 |
| `survivalArena` | `systems/survivalArena.js` | 3153 | 3 | 14 | `encounter:resolved`×1, `encounter:telegraph`×1, `mines:placeRequest`×1 |
| `swarmFortify` | `systems/swarmFortify.js` | 1006 | 0 | 9 | — |
| `fields` | `systems/fields.js` | 3976 | 39 | 22 | `fields:deployed`×6, `fields:ended`×6, `audio:cue`×4 |
| `stormChase` | `features/stormChase/runtime.js` | 698 | 0 | 6 | — |
| `gyreSnare` | `systems/gyreSnare.js` | 3396 | 27 | 0 | `audio:cue`×25, `matter:refused`×2 |
| `shieldPylons` | `systems/shieldPylons.js` | 636 | 17 | 6 | `audio:cue`×3, `economy:grantCredits`×2, `shieldPylon:placed`×2 |
| `planetRuntime` | `systems/planetRuntime.js` | 1076 | 12 | 3 | `planet:plungeStage`×2, `planet:bandFirst`×1, `planet:collector`×1 |
| `morrow` | `systems/morrow.js` | 378 | 5 | 0 | `audio:cue`×1, `comms:log`×1, `morrow:launch`×1 |
| `vesper` | `systems/vesper.js` | 356 | 8 | 0 | `vesper:voice`×2, `audio:cue`×1, `comms:log`×1 |
| `bracket` | `systems/bracket.js` | 327 | 7 | 0 | `audio:cue`×1, `bracket:bank`×1, `bracket:matchFinished`×1 |
| `ravel` | `systems/ravel.js` | 288 | 8 | 0 | `audio:cue`×1, `ravel:cast`×1, `ravel:destroyed`×1 |
| `solstice` | `systems/solstice.js` | 618 | 5 | 0 | `audio:cue`×1, `solstice:bloom`×1, `solstice:charged`×1 |
| `rubric` | `systems/rubric.js` | 692 | 6 | 0 | `audio:cue`×1, `comms:log`×1, `rubric:destroyed`×1 |
| `ruckus` | `systems/ruckus.js` | 322 | 6 | 0 | `audio:cue`×1, `ruckus:pulse`×1, `ruckus:retrieved`×1 |
| `ruud` | `systems/ruud.js` | 586 | 7 | 0 | `audio:cue`×2, `ruud:voice`×2, `ruud:cut`×1 |
| `docket` | `systems/docket.js` | 310 | 7 | 0 | `comms:log`×2, `docket:met`×2, `audio:cue`×1 |
| `industrialDisasters` | `features/industrialDisasters/runtime.js` | 511 | 11 | 0 | `industrialDisasters:inspect`×2, `economy:grantCredits`×1, `faction:repDelta`×1 |
| `salvageTender` | `features/salvageTender/runtime.js` | 635 | 7 | 0 | `salvageTender:reset`×2, `salvageTender:close`×1, `salvageTender:cue`×1 |
| `convoyRaid` | `features/convoyRaid/runtime.js` | 615 | 0 | 0 | — |
| `towjaw` | `features/towjaw/runtime.js` | 652 | 0 | 5 | — |
| `derelictExpedition` | `runtime/laneSystemFacades.js` | 597 | 1 | 4 | `lane:facadeMiss`×1 |
| `kineticCatalysts` | `features/kineticCatalysts/runtime.js` | 516 | 0 | 0 | — |
| `physics` | `core/physics.js` | 2951 | 13 | 5 | `projectile:hit`×3, `dock:range`×2, `gate:range`×2 |
| `reactiveMatter` | `systems/reactiveMatter.js` | 774 | 0 | 3 | — |
| `latchNine` | `systems/latchNine.js` | 180 | 0 | 0 | — |
| `combat` | `systems/combat.js` | 1908 | 20 | 10 | `economy:grantCredits`×3, `game:over`×2, `player:death`×2 |
| `combatOutcome` | `systems/combatOutcome.js` | 716 | 6 | 22 | `combat:aftermathChoices`×3, `combat:aftermathChosen`×1, `combat:outcome`×1 |
| `aftermathWrecks` | `systems/aftermathWrecks.js` | 3866 | 27 | 27 | `aftermathWreck:retired`×3, `aftermathWreck:completed`×2, `news:headline`×2 |
| `dyingHull` | `systems/dyingHull.js` | 520 | 4 | 2 | `dyingHull:lost`×2, `dyingHull:begin`×1, `dyingHull:ruptured`×1 |
| `titles` | `systems/titles.js` | 1312 | 0 | 14 | — |
| `wingMorale` | `systems/wingMorale.js` | 442 | 5 | 3 | `ai:flee`×1, `ai:formationBroken`×1, `wingMorale:broken`×1 |
| `tetherGameplay` | `systems/tetherGameplay.js` | 5098 | 53 | 17 | `tether:latchDenied`×8, `tether:releaseRated`×5, `tether:broke`×4 |
| `surrenderRecovery` | `systems/surrenderRecovery.js` | 1699 | 0 | 16 | — |
| `shipjack` | `systems/shipjack.js` | 576 | 15 | 0 | `audio:cue`×1, `comms:log`×1, `economy:chargeCredits`×1 |
| `custodyConsequences` | `systems/custodyConsequences.js` | 637 | 0 | 5 | — |
| `mercyService` | `response/mercyService/live.js` | 335 | 8 | 0 | `mercyService:completed`×1, `mercyService:failedForward`×1, `mercyService:started`×1 |
| `wreckCourt` | `systems/wreckCourt.js` | 1081 | 8 | 0 | `economy:grantCredits`×1, `mission:venueFailure`×1, `mission:venueProof`×1 |
| `masslineTelemetry` | `systems/masslineTelemetry.js` | 694 | 3 | 6 | `tether:massWeighed`×1, `tether:reelPump`×1, `tether:snapCatch`×1 |
| `masslineThreats` | `systems/masslineThreats.js` | 397 | 1 | 0 | `massline:threat`×1 |
| `masslineImpacts` | `systems/masslineImpacts.js` | 650 | 3 | 0 | `massline:sweepImpact`×1, `sectorsim:impulse`×1, `tether:whipImpact`×1 |
| `masslineSnares` | `systems/masslineSnares.js` | 895 | 8 | 5 | `massline:snareDeployed`×2, `ai:telegraph`×1, `massline:snareArmed`×1 |
| `masslineThrow` | `systems/masslineThrow.js` | 234 | 6 | 1 | `audio:cue`×2, `massline:releaseValidated`×1, `massline:selfSling`×1 |
| `masslineImpactDamage` | `systems/masslineImpactDamage.js` | 159 | 0 | 3 | — |
| `lootShards` | `systems/lootShards.js` | 1497 | 8 | 4 | `cargo:volatileSlam`×2, `cargo:caughtByNet`×1, `cargo:volatileCorrosive`×1 |
| `terrainAnchors` | `systems/terrainAnchors.js` | 592 | 2 | 6 | `terrainAnchors:replenished`×2 |
| `jettisonImpulse` | `systems/jettisonImpulse.js` | 90 | 1 | 1 | `audio:cue`×1 |
| `lineHeads` | `systems/lineHeads.js` | 658 | 5 | 2 | `audio:cue`×1, `comms:log`×1, `lineHead:breakerSplit`×1 |
| `volatileExposure` | `systems/volatileExposure.js` | 576 | 7 | 4 | `audio:cue`×2, `presentation:vfxCue`×2, `cargo:volatileExposed`×1 |
| `mining` | `systems/mining.js` | 3869 | 57 | 10 | `beam:denied`×6, `mining:yield`×6, `mining:start`×5 |
| `fieldDepletion` | `systems/fieldDepletion.js` | 921 | 3 | 3 | `field:depletedChanged`×1, `field:richSeamMissed`×1, `fieldDepletion:changed`×1 |
| `cargo` | `systems/cargo.js` | 2068 | 21 | 0 | `audio:cue`×2, `cargo:freightLocationChanged`×2, `cargo:full`×2 |
| `fragileCargo` | `systems/fragileCargo.js` | 432 | 2 | 2 | `cargo:fragileLost`×1, `cargo:radiationCooked`×1 |
| `moistureLoss` | `systems/moistureLoss.js` | 242 | 2 | 3 | `comms:popup`×1, `moisture:loss`×1 |
| `automation` | `systems/automation.js` | 4515 | 65 | 10 | `automation:outpostsChanged`×11, `automation:fleetChanged`×8, `automation:offlineSummary`×5 |
| `asteroidSites` | `systems/asteroidSites.js` | 5523 | 53 | 21 | `economy:chargeCredits`×2, `presentation:caption`×2, `site:courierDelivered`×2 |
| `asteroidFormations` | `systems/asteroidFormations.js` | 356 | 1 | 5 | `formation:discovered`×1 |
| `wingmen` | `systems/wingmen.js` | 1012 | 6 | 10 | `comms:log`×3, `combat:hitAsset`×1, `wingOrder:converted`×1 |
| `crafting` | `systems/crafting.js` | 502 | 10 | 0 | `craft:queueChanged`×4, `audio:cue`×3, `craft:complete`×2 |
| `economy` | `systems/economy.js` | 6396 | 67 | 43 | `service:completed`×8, `credits:changed`×4, `faction:repDelta`×3 |
| `intervention` | `systems/intervention.js` | 603 | 4 | 2 | `intervention:available`×1, `intervention:closed`×1, `intervention:jumperRipped`×1 |
| `world` | `systems/world.js` | 9742 | 91 | 66 | `poi:discovered`×5, `discovery:plateUnlocked`×4, `jump:chargeAbort`×4 |
| `heistFacilities` | `systems/heistFacilities.js` | 3934 | 23 | 8 | `heist:counterweightSceneReceipt`×4, `heist:launchScheduleReceipt`×4, `heist:launchCue`×2 |
| `regionalEcology` | `systems/regionalEcology.js` | 461 | 0 | 0 | — |
| `tensionDirector` | `systems/tensionDirector.js` | 295 | 0 | 0 | — |
| `encounterDirector` | `systems/encounterDirector.js` | 5977 | 34 | 48 | `economy:applyTradePressure`×2, `encounter:resolved`×2, `nav:waypoint`×2 |
| `rockCore` | `systems/rockCore.js` | 307 | 0 | 5 | — |
| `scissorwake` | `systems/scissorwake.js` | 155 | 0 | 3 | — |
| `routeFollower` | `systems/routeFollower.js` | 1119 | 1 | 11 | `nav:engageRoute`×1 |
| `livingPoiBehaviors` | `systems/livingPoiBehaviors.js` | 1174 | 0 | 0 | — |
| `pirateRumor` | `systems/pirateRumor.js` | 678 | 0 | 0 | — |
| `ambushSignatures` | `systems/ambushSignatures.js` | 236 | 0 | 0 | — |
| `bountyHunt` | `systems/bountyHunt.js` | 1268 | 0 | 0 | — |
| `stationSideEventDirector` | `systems/stationSideEventDirector.js` | 605 | 1 | 4 | `station:sideEvent`×1 |
| `stationServices` | `systems/stationServices.js` | 984 | 17 | 6 | `fuel:changed`×3, `audio:cue`×2, `service:completed`×2 |
| `stationParts` | `systems/stationParts.js` | 615 | 0 | 0 | — |
| `difficultyDirector` | `systems/difficultyDirector.js` | 461 | 2 | 5 | `difficulty:pinReleased`×1, `difficulty:stanceChanged`×1 |
| `gateControlDirector` | `systems/gateControlDirector.js` | 366 | 2 | 8 | `economy:chargeCredits`×1, `gate:verdict`×1 |
| `salvage` | `systems/salvage.js` | 1588 | 16 | 7 | `comms:log`×5, `audio:cue`×3, `mission:offered`×1 |
| `tallyThree` | `systems/tallyThree.js` | 143 | 1 | 0 | `ui:setCourse`×1 |
| `lastShift` | `systems/lastShift.js` | 475 | 5 | 0 | `lastShift:archived`×1, `lastShift:cue`×1, `lastShift:offer`×1 |
| `sableVenn` | `systems/sableVenn.js` | 80 | 0 | 0 | — |
| `lossInvestigation` | `systems/lossInvestigation.js` | 408 | 3 | 7 | `lossInvestigation:closed`×1, `lossInvestigation:promoted`×1, `mission:offered`×1 |
| `salvageActions` | `systems/salvageActions.js` | 762 | 13 | 8 | `combat:hit`×2, `entity:spawnRequest`×2, `presentation:cue`×2 |
| `survivorPod` | `systems/survivorPod.js` | 2137 | 19 | 16 | `barkDirector:voice`×2, `economy:grantCredits`×2, `faction:repDelta`×2 |
| `rookBooth` | `systems/rookBooth.js` | 765 | 11 | 0 | `comms:popup`×2, `economy:grantCredits`×1, `rookWreck:appraised`×1 |
| `kesslerScale` | `systems/kesslerScale.js` | 387 | 4 | 0 | `comms:popup`×3, `kesslerPod:weighed`×1 |
| `furnaceIntake` | `systems/furnaceIntake.js` | 198 | 3 | 0 | `comms:popup`×2, `furnace:fed`×1 |
| `gateThreeWeir` | `systems/gateThreeWeir.js` | 748 | 25 | 0 | `economy:chargeCredits`×4, `faction:repDelta`×4, `gateThree:logged`×3 |
| `slateColumn` | `systems/slateColumn.js` | 195 | 5 | 0 | `comms:popup`×3, `slate:columnRead`×1, `slate:spike`×1 |
| `bouncer` | `systems/bouncer.js` | 977 | 18 | 0 | `comms:popup`×7, `bouncer:banned`×1, `bouncer:ejected`×1 |
| `receipt` | `systems/receipt.js` | 186 | 3 | 0 | `comms:popup`×3 |
| `mop` | `systems/mop.js` | 155 | 1 | 0 | `comms:popup`×1 |
| `tallyho` | `systems/tallyho.js` | 1330 | 30 | 0 | `tallyho:betLost`×4, `comms:popup`×3, `tallyho:rivalLeft`×2 |
| `tare` | `systems/tare.js` | 235 | 2 | 0 | `comms:popup`×1, `verge:massWeighed`×1 |
| `lamplighter` | `systems/lamplighter.js` | 1326 | 30 | 0 | `lamplighter:askLapsed`×2, `comms:log`×1, `comms:popup`×1 |
| `shepherd12` | `systems/shepherd12.js` | 324 | 1 | 0 | `comms:popup`×1 |
| `quill` | `systems/quill.js` | 973 | 21 | 0 | `economy:chargeCredits`×3, `economy:grantCredits`×3, `faction:repDelta`×2 |
| `holdfast` | `systems/holdfast.js` | 309 | 1 | 0 | `comms:popup`×1 |
| `bellhop` | `systems/bellhop.js` | 263 | 3 | 0 | `audio:cue`×1, `comms:popup`×1, `economy:grantCredits`×1 |
| `practiceYard` | `systems/practiceYard.js` | 507 | 1 | 0 | `ui:setCourse`×1 |
| `gravedigger` | `systems/gravedigger.js` | 1441 | 27 | 0 | `gravedigger:claimClosed`×4, `comms:popup`×1, `economy:chargeCredits`×1 |
| `recoveryEncounter` | `systems/recoveryEncounter.js` | 851 | 0 | 0 | — |
| `factions` | `systems/factions.js` | 1467 | 14 | 21 | `faction:aggro`×3, `faction:repChanged`×3, `news:publish`×2 |
| `massSignature` | `systems/massSignature.js` | 630 | 12 | 0 | `comms:log`×3, `sensors:quietCoast`×2, `sensors:signatureLost`×2 |
| `faction_concord` | `systems/faction_concord.js` | 307 | 5 | 0 | `comms:log`×1, `concord:clampAttached`×1, `concord:clampReleased`×1 |
| `faction_meridian` | `systems/faction_meridian.js` | 1877 | 42 | 3 | `comms:log`×2, `meridian:blacklisted`×2, `economy:chargeCredits`×1 |
| `faction_helix` | `systems/faction_helix.js` | 2126 | 45 | 6 | `helix:noticeLapsed`×9, `comms:log`×3, `helix:appealHeard`×2 |
| `faction_drift` | `systems/faction_drift.js` | 271 | 3 | 0 | `drift:claimContested`×1, `drift:claimLifted`×1, `drift:claimStaked`×1 |
| `understoryGardens` | `systems/faction_understory.js` | 2206 | 43 | 10 | `comms:log`×7, `understory:dropLapsed`×5, `understory:debtChanged`×3 |
| `fulfillmentRoutes` | `systems/faction_fulfillment.js` | 546 | 17 | 0 | `comms:log`×8, `economy:grantCredits`×1, `fulfillment:boardingDocked`×1 |
| `pitbornCull` | `systems/faction_pitborn.js` | 2179 | 58 | 2 | `comms:log`×7, `pitborn:marketDelisted`×5, `economy:grantCredits`×2 |
| `vaelLiens` | `systems/faction_vael.js` | 2206 | 53 | 2 | `comms:log`×7, `economy:chargeCredits`×2, `faction:repDelta`×2 |
| `archiveRedaction` | `systems/faction_archive.js` | 2076 | 45 | 3 | `comms:log`×5, `faction:repDelta`×4, `archive:errandExpired`×3 |
| `choirResonance` | `systems/faction_choir.js` | 1748 | 69 | 1 | `comms:log`×23, `faction:repDelta`×10, `economy:grantCredits`×5 |
| `vergeCourt` | `systems/faction_verge.js` | 2025 | 62 | 0 | `faction:repDelta`×11, `comms:log`×8, `economy:chargeCredits`×4 |
| `frontierHomesteads` | `systems/faction_frontier.js` | 2705 | 51 | 8 | `comms:log`×10, `frontier:missionAttemptLost`×2, `frontier:raiderRepelled`×2 |
| `sectorSim` | `systems/sectorSim.js` | 1241 | 10 | 17 | `economy:applyTradePressure`×1, `economy:oreFlood`×1, `projectile:hit`×1 |
| `towlineTable` | `systems/towlineTable.js` | 349 | 6 | 0 | `comms:log`×1, `towlineTable:assistAccepted`×1, `towlineTable:assistFulfilled`×1 |
| `shipbreakingYard` | `features/shipbreakingYard/runtime.js` | 731 | 17 | 0 | `shipbreakingYard:offer`×6, `save:dirty`×3, `ui:setCourse`×2 |
| `rigWorkshop` | `features/rigWorkshop/runtime.js` | 699 | 6 | 0 | `ui:setCourse`×2, `rigWorkshop:changed`×1, `rigWorkshop:feedback`×1 |
| `counterweightCircuit` | *(not found)* | — | — | — | — |
| `breakwaterSpur` | `features/breakwaterSpur/runtime.js` | 563 | 21 | 15 | `breakwaterSpur:receipt`×13, `ui:setCourse`×3, `breakwaterSpur:offer`×2 |
| `borrowedVoice` | `systems/borrowedVoice.js` | 292 | 3 | 0 | `borrowedVoice:dispositionAccepted`×1, `borrowedVoice:fragmentRecovered`×1, `borrowedVoice:offer`×1 |
| `borrowedSun` | `systems/borrowedSun.js` | 1544 | 37 | 0 | `borrowedSun:debtSettled`×3, `borrowedSun:contractClosed`×2, `borrowedSun:debtEscalated`×2 |
| `salvageOutfits` | `features/salvageOutfits/index.js` | 760 | 12 | 0 | `salvageOutfits:offer`×3, `salvageOutfits:agreement`×2, `comms:log`×1 |
| `npcJobsRuntime` | `systems/npcJobsRuntime.js` | 7751 | 27 | 21 | `npcJobs:towAssistLost`×3, `combat:repairSubsystem`×2, `economy:chargeCredits`×2 |
| `cinderglassJob` | `features/cinderglassJob/runtime.js` | 515 | 10 | 0 | `cinderglassJob:fact`×2, `cinderglassJob:servicePrompt`×2, `ui:setCourse`×2 |
| `missions` | `systems/missions.js` | 6638 | 93 | 122 | `mission:updated`×37, `comms:popup`×5, `economy:grantCredits`×5 |
| `careerOrigins` | `careers/origins/careerOrigins.js` | 1361 | 0 | 0 | — |
| `careerLadders` | `careers/ladders/careerLadders.js` | 381 | 0 | 0 | — |
| `liveCareerLadderBranches` | `careers/ladders/liveCareerLadderBranches.js` | 206 | 0 | 0 | — |
| `story` | `systems/story.js` | 2843 | 51 | 54 | `graffiti:show`×7, `endgame:ineligible`×4, `hud:phase`×4 |
| `scenarioRuntime` | `systems/scenarioRuntime.js` | 899 | 9 | 7 | `comms:popup`×1, `scenario:actorBindings`×1, `scenario:beatEntered`×1 |
| `swarmArena` | `systems/swarmArena.js` | 2843 | 1 | 12 | `lagrange:slingshot`×1 |
| `survivalWave` | `systems/survivalWave.js` | 2885 | 0 | 9 | — |
| `swarmCourseTwists` | `systems/swarmCourseTwists.js` | 965 | 9 | 0 | `swarm:announce`×2, `freight:reverseRequested`×1, `freight:rushRequested`×1 |
| `survivalRun` | `systems/survivalRun.js` | 1300 | 1 | 21 | `run:transitionRequested`×1 |
| `swarmBossTricks` | `systems/swarmBossTricks.js` | 914 | 0 | 0 | — |
| `swarmChain` | `systems/swarmChain.js` | 450 | 0 | 4 | — |
| `killReplay` | `systems/killReplay.js` | 422 | 0 | 5 | — |
| `killcamRecorder` | `sim/killcamTape.js` | 592 | 0 | 6 | — |
| `survivalResults` | `systems/survivalResults.js` | 1668 | 0 | 28 | — |
| `swarmJuice` | `systems/swarmJuice.js` | 1310 | 0 | 28 | — |
| `heroBeat` | `systems/heroBeat.js` | 170 | 0 | 0 | — |
| `swarmElites` | `systems/swarmElites.js` | 1004 | 0 | 7 | — |
| `swarmDrops` | `systems/swarmDrops.js` | 711 | 0 | 13 | — |
| `heat` | `systems/heat.js` | 1094 | 3 | 18 | `bounty:cooled`×1, `heat:changed`×1, `survivorPod:heatCooled`×1 |
| `traffic` | `systems/traffic.js` | 5307 | 5 | 61 | `barkDirector:voice`×1, `comms:popup`×1, `economy:chargeCredits`×1 |
| `drill` | `systems/drill.js` | 2226 | 43 | 0 | `drill:warn`×12, `drill:break`×4, `drill:rockDepleted`×4 |
| `claims` | `systems/claims.js` | 3509 | 51 | 14 | `audio:cue`×6, `economy:chargeCredits`×4, `news:publish`×4 |
| `chronicler` | `systems/chronicler.js` | 397 | 0 | 0 | — |
| `longBerth` | `systems/longBerth.js` | 321 | 5 | 4 | `economy:chargeCredits`×1, `longBerth:claimOffer`×1, `longBerth:restoreOffer`×1 |
| `crew` | `systems/crew.js` | 819 | 39 | 10 | `comms:popup`×19, `economy:chargeCredits`×4, `crew:hireDenied`×2 |
| `bandRadio` | `systems/bandRadio.js` | 1861 | 10 | 0 | `band:bearingReceipt`×1, `band:bearingRequest`×1, `band:bed`×1 |
| `plants` | `systems/plants/plantsRuntime.js` | 938 | 0 | 0 | — |
| `onboarding` | `systems/onboarding.js` | 5038 | 28 | 90 | `hud:firstUse`×5, `comms:popup`×3, `onboarding:rangePrompt`×3 |
| `masslineHud` | `ui/masslineHud.js` | 2441 | 0 | 9 | — |
| `massSeedHud` | `ui/massSeedHud.js` | 336 | 0 | 0 | — |
| `fieldHud` | `ui/fieldHud.js` | 282 | 0 | 0 | — |
| `pylonHud` | `ui/pylonHud.js` | 208 | 0 | 0 | — |
| `planetHud` | `ui/planetHud.js` | 198 | 0 | 0 | — |
| `miningHud` | `ui/miningHud.js` | 789 | 0 | 13 | — |
| `survivalHud` | `ui/survivalHud.js` | 1891 | 3 | 16 | `audio:cue`×1, `voice:cancel`×1, `voice:clear`×1 |
| `swarmJuiceHud` | `ui/swarmJuiceHud.js` | 1788 | 0 | 21 | — |
| `crucibleFocus` | `ui/crucibleFocus.js` | 160 | 0 | 0 | — |
| `noFireAdvisory` | `data/stationBubbles.js` | 249 | 0 | 1 | — |
| `moralTrapSystem` | *(not found)* | — | — | — | — |
| `moralMemory` | `systems/moralMemory.js` | 1315 | 0 | 0 | — |
| `special500` | `systems/special500Director.js` | 358 | 4 | 0 | `comms:log`×1, `comms:popup`×1, `news:publish`×1 |
| `special500Spectacle` | `systems/special500Spectacle.js` | 280 | 4 | 3 | `presentation:vfxCue`×2, `audio:cue`×1, `news:publish`×1 |
| `special500Question` | `systems/special500Question.js` | 182 | 2 | 2 | `comms:log`×1, `comms:popup`×1 |
| `special500Invoice` | `systems/special500Invoice.js` | 195 | 12 | 2 | `comms:log`×3, `special500:invoiceReceipt`×3, `economy:chargeCredits`×2 |
| `special500PortraitBuoys` | `systems/special500PortraitBuoys.js` | 238 | 4 | 1 | `special500:portraitCommission`×3, `comms:log`×1 |
| `special500Sommelier` | `systems/special500Sommelier.js` | 162 | 7 | 2 | `comms:log`×3, `economy:chargeCredits`×2, `erisChoir:drinkReceipt`×1 |
| `special500CollectiveHours` | `systems/special500CollectiveHours.js` | 90 | 1 | 1 | `comms:log`×1 |
| `voiceArbiter` | `ui/voiceArbiter.js` | 1033 | 5 | 7 | `voice:clear`×2, `voice:surface`×2, `barkDirector:voice`×1 |
| `mail` | `systems/mail.js` | 250 | 2 | 0 | `comms:popup`×1, `mail:delivered`×1 |
| `worldClock` | `systems/worldClock.js` | 270 | 8 | 0 | `audio:cue`×1, `calendar:festival`×1, `calendar:marketDay`×1 |
| `worldPressure` | `systems/worldPressure.js` | 454 | 13 | 0 | `comms:log`×2, `sectorsim:impulse`×2, `news:publish`×1 |
| `lineProgression` | `systems/lineProgression.js` | 214 | 2 | 4 | `line:classChanged`×1, `line:recordStamped`×1 |
| `save` | `save/saveSystem.js` | 11623 | 70 | 31 | `save:error`×41, `mode:changed`×4, `save:envelopePrepared`×3 |

## Render-phase order (every animation frame)

`render.prepareFrame` → `render.drawPreparedFrame` (or `render.renderFrame`) → `vfx.update` → `feel.frame` → `ui.frame`

See `src/runtime/presentationRegistry.js` `renderUpdate()` and root `AGENTS.md` §8 for rationale.
