# System Registry — auto-generated

> **Do not edit by hand.** Regenerate with `npm run build:indexes`. Derives the system list,
> init/update order, and per-system event emissions/subscriptions by scanning `src/`.
> The init and update orders are projections of `src/sim/schedule.js`.
>
> The `flight` slot is always `flightV3` and the `ai` slot is always the tactical AI;
> defaults: `aiBackend:'sg06-tactical'`, `physicsBackend:'rapier-dynamic'`.

## Init order (registration order)

```
core → runSession → survivalWave → survivalRewards → survivalDraft → survivalResults → killReplay → chainKills → killcamRecorder → survivalAnnounce → survivalArena → swarmArena → swarmFortify → swarmSupply → swarmDrops → swarmChain → swarmJuice → swarmElites → swarmCourseTwists → survivalRun → voiceArbiter → input → autoTargetAssist → flybyFocus → telekinesis → cloak → scanner → spectrum → scanReveal → buildIdentity → lawSecurity → pirateDisguise → pirateParley → pirateDisengage → aceMemory → barkDirector → ai → dockingCorridor → physics → latchNine → aiPorts → reactiveMatter → orbitalGallery → kineticLeague → tumbleStates → collisionConsequences → stuntGrammar → aiEncounter → actions → heroManeuvers → flight → cruise → weapons → countermeasures → impulseCharges → hullBurst → mines → bombs → emergentPrimitives → environmentMaterials → massSeed → uniqueLootAbilities → fields → stormChase → gyreSnare → shieldPylons → heldShield → environmentalMachinery → planetRuntime → combat → combatOutcome → aftermathWrecks → dyingHull → capitalBossEncounters → swarmBossTricks → uniqueWrecks → titles → wingMorale → tetherGameplay → heroBeat → surrenderRecovery → shipjack → custodyConsequences → mercyService → wreckCourt → masslineTelemetry → masslineThreats → masslineImpacts → masslineSnares → masslineThrow → masslineImpactDamage → lootShards → understoryGardens → fulfillmentRoutes → pitbornCull → vaelLiens → archiveRedaction → choirResonance → vergeCourt → frontierHomesteads → terrainAnchors → jettisonImpulse → volatileExposure → mining → fieldDepletion → cargo → fragileCargo → moistureLoss → economy → automation → asteroidSites → industrialDisasters → asteroidFormations → wingmen → intervention → lossLedger → provenanceLedger → chronicler → factionPresence → spawnBudget → world → heistFacilities → regionalEcology → tensionDirector → derelictExpedition → encounterDirector → convoyRaid → towjaw → kineticCatalysts → rockCore → scissorwake → nemesis → nemesisEncounter → nemesisSignals → routeFollower → travelLanes → livingPoiBehaviors → pirateRumor → ambushSignatures → bountyHunt → stationSideEventDirector → stationContacts → stationContactLoadBoundary → stationServices → stationParts → difficultyDirector → gateControlDirector → morrow → vesper → bracket → ravel → solstice → rubric → ruckus → ruud → docket → wexTicket → salvage → tallyThree → lastShift → lastShiftPrompt → redKite → redKitePrompt → sableVenn → ilexArk → ilexArkPrompt → kilnback → mothlight → mothlightPrompt → palletJack → palletJackPrompt → secondRinse → lossInvestigation → salvageActions → survivorPod → rookBooth → kesslerScale → furnaceIntake → gateThreeWeir → slateColumn → bouncer → receipt → mop → tallyho → tare → lamplighter → shepherd12 → quill → holdfast → bellhop → practiceYard → pointerBond → strangeCargo → castNotices → gravedigger → recoveryEncounter → factions → massSignature → faction_concord → faction_meridian → faction_helix → faction_drift → lineHeads → sectorSim → towlineTable → towlineTablePrompt → shipbreakingYard → shipbreakingYardBrowser → rigWorkshop → salvageTender → salvageTenderPrompt → cinderglassJob → cinderglassJobPrompt → counterweightCircuit → counterweightCircuitPrompt → breakwaterSpur → breakwaterSpurPrompt → borrowedSun → borrowedSunPrompt → borrowedVoice → borrowedVoicePrompt → salvageOutfits → salvageOutfitsPrompt → npcJobsRuntime → careerOrigins → careerLadders → liveCareerLadderBranches → missions → careerContracts → economyContracts → postEndingReplay → story → scenarioRuntime → presentationOrchestrator → presentationAdapters → ships → crafting → heat → traffic → varianceAdjustmentBerth → drill → claims → beacons → bandRadio → plants → v2FlavorRuntime → longBerth → crew → onboarding → masslineHud → massSeedHud → fieldHud → pylonHud → planetHud → miningHud → survivalHud → swarmJuiceHud → crucibleFocus → sectorPostcard → sectorArrivalPlate → dockDenyBanner → stationBroadcast → hazardHints → noFireAdvisory → bulkHaulTag → causeLedger → customsPrompt → impoundPayPrompt → warrantOfferPrompt → moralTrapPrompt → wreckChoicePrompt → stuckTowPrompt → deedRecord → historyWear → cargoConscience → securityReadoutSystem → priceForecastSystem → contractClausesSystem → moralTrapSystem → moralMemory → special500 → special500Spectacle → special500Question → special500Invoice → special500PortraitBuoys → special500Sommelier → special500DockLedger → special500HullLog → special500ReadEverything → special500CollectiveHours → special500Confessional → special500DeathBell → special500ForgeKaraoke → mail → worldClock → worldPressure → lineProgression → render → vfx → feel → audio → ui → save → haul
```

## Update order (per-tick order)

```
input → autoTargetAssist → flybyFocus → telekinesis → cloak → lawSecurity → scanner → spectrum → scanReveal → buildIdentity → pirateDisguise → pirateParley → pirateDisengage → aceMemory → factionPresence → nemesis → nemesisEncounter → capitalBossEncounters → kilnback → mothlight → palletJack → secondRinse → ai → barkDirector → aiEncounter → actions → beacons → travelLanes → orbitalGallery → kineticLeague → heroManeuvers → flight → cruise → redKite → ilexArk → aiPorts → tumbleStates → collisionConsequences → stuntGrammar → weapons → countermeasures → bombs → emergentPrimitives → environmentMaterials → impulseCharges → hullBurst → mines → massSeed → uniqueLootAbilities → dockingCorridor → environmentalMachinery → survivalArena → swarmFortify → fields → stormChase → gyreSnare → shieldPylons → heldShield → planetRuntime → morrow → vesper → bracket → ravel → solstice → rubric → ruckus → ruud → docket → industrialDisasters → salvageTender → convoyRaid → towjaw → derelictExpedition → kineticCatalysts → physics → reactiveMatter → latchNine → combat → combatOutcome → aftermathWrecks → dyingHull → titles → wingMorale → tetherGameplay → haul → surrenderRecovery → shipjack → custodyConsequences → mercyService → wreckCourt → masslineTelemetry → masslineThreats → masslineImpacts → masslineSnares → masslineThrow → masslineImpactDamage → lootShards → terrainAnchors → jettisonImpulse → lineHeads → volatileExposure → mining → fieldDepletion → cargo → fragileCargo → moistureLoss → automation → asteroidSites → asteroidFormations → wingmen → crafting → economy → intervention → world → heistFacilities → regionalEcology → tensionDirector → encounterDirector → rockCore → scissorwake → routeFollower → livingPoiBehaviors → pirateRumor → ambushSignatures → bountyHunt → stationSideEventDirector → stationServices → stationParts → difficultyDirector → gateControlDirector → salvage → tallyThree → lastShift → sableVenn → lossInvestigation → salvageActions → survivorPod → rookBooth → kesslerScale → furnaceIntake → gateThreeWeir → slateColumn → bouncer → receipt → mop → tallyho → tare → lamplighter → shepherd12 → quill → holdfast → bellhop → practiceYard → pointerBond → strangeCargo → castNotices → gravedigger → recoveryEncounter → factions → massSignature → faction_concord → faction_meridian → faction_helix → faction_drift → understoryGardens → fulfillmentRoutes → pitbornCull → vaelLiens → archiveRedaction → choirResonance → vergeCourt → frontierHomesteads → sectorSim → towlineTable → shipbreakingYard → rigWorkshop → counterweightCircuit → breakwaterSpur → borrowedVoice → borrowedSun → salvageOutfits → npcJobsRuntime → cinderglassJob → missions → careerOrigins → careerLadders → liveCareerLadderBranches → story → scenarioRuntime → swarmArena → survivalWave → swarmCourseTwists → survivalRun → swarmBossTricks → swarmChain → killReplay → killcamRecorder → survivalResults → swarmJuice → heroBeat → swarmElites → swarmDrops → heat → traffic → drill → claims → chronicler → longBerth → crew → bandRadio → plants → onboarding → masslineHud → massSeedHud → fieldHud → pylonHud → planetHud → miningHud → survivalHud → swarmJuiceHud → crucibleFocus → noFireAdvisory → moralTrapSystem → moralMemory → special500 → special500Spectacle → special500Question → special500Invoice → special500PortraitBuoys → special500Sommelier → special500CollectiveHours → voiceArbiter → mail → worldClock → worldPressure → lineProgression → save
```

## Per-system detail

| Slot | Likely file | Emits (count) | Subscribes (count) | Top events |
|---|---|---|---|---|
| `input` | `systems/input.js` | 1 | 6 | `drill:beginRejected`×1 |
| `autoTargetAssist` | `systems/autoTargetAssist.js` | 0 | 4 | — |
| `flybyFocus` | `systems/flybyFocus.js` | 4 | 2 | `audio:cue`×1, `flybyFocus:cancel`×1, `flybyFocus:end`×1 |
| `telekinesis` | `systems/telekinesis.js` | 15 | 1 | `telekinesis:refused`×3, `audio:cue`×2, `bulletTime:end`×2 |
| `cloak` | `systems/cloak.js` | 7 | 11 | `audio:cue`×2, `cloak:ambush`×1, `cloak:burned`×1 |
| `lawSecurity` | `systems/lawSecurity.js` | 0 | 34 | — |
| `scanner` | `systems/scanner.js` | 38 | 17 | `contactHail:clear`×6, `ui:setCourse`×4, `contactHail:offer`×3 |
| `spectrum` | `systems/spectrum/index.js` | 4 | 0 | `signal:scanResults`×2, `signal:investigating`×1, `spectrum:resolved`×1 |
| `scanReveal` | `systems/scanReveal.js` | 9 | 3 | `economy:grantCredits`×2, `lossLedger:claimSurvey`×1, `scan:capabilityVerdicts`×1 |
| `buildIdentity` | `systems/buildIdentity.js` | 1 | 2 | `buildIdentity:revealed`×1 |
| `pirateDisguise` | `systems/pirateDisguise.js` | 0 | 6 | — |
| `pirateParley` | `systems/pirateParley.js` | 1 | 1 | `economy:chargeCredits`×1 |
| `pirateDisengage` | `systems/pirateDisengage.js` | 0 | 0 | — |
| `aceMemory` | `systems/aceMemory.js` | 0 | 0 | — |
| `factionPresence` | `systems/factionPresence.js` | 25 | 19 | `presentation:caption`×5, `comms:popup`×4, `factionPresence:spawned`×3 |
| `nemesis` | `systems/nemesis.js` | 0 | 0 | — |
| `nemesisEncounter` | `systems/nemesisEncounter.js` | 0 | 0 | — |
| `capitalBossEncounters` | `systems/capitalBossEncounters.js` | 13 | 0 | `capitalBoss:telegraphEnd`×4, `capitalBoss:actRetried`×1, `capitalBoss:keelbreakerStun`×1 |
| `kilnback` | `systems/kilnback.js` | 4 | 0 | `kilnback:caskReleased`×1, `kilnback:caskSalvaged`×1, `kilnback:coolantReleased`×1 |
| `mothlight` | `systems/mothlight.js` | 3 | 0 | `mothlight:identified`×1, `mothlight:lampReleased`×1, `mothlight:phase`×1 |
| `palletJack` | `systems/palletJack.js` | 5 | 0 | `palletJack:lost`×1, `palletJack:offer`×1, `palletJack:phase`×1 |
| `secondRinse` | `systems/secondRinse.js` | 0 | 0 | — |
| `ai` | `systems/tacticalAI.js` (+ legacy) | 4 | 0 | `ai:telegraph`×3, `audio:cue`×1 |
| `barkDirector` | `systems/barkDirector.js` | 6 | 0 | `audio:cue`×3, `npc:hailed`×2, `barkDirector:voice`×1 |
| `aiEncounter` | `systems/aiEncounter.js` | 0 | 6 | — |
| `actions` | `systems/actions.js` | 0 | 0 | — |
| `beacons` | `systems/beacons.js` | 5 | 3 | `audio:cue`×3, `beacon:deployed`×1, `economy:chargeCredits`×1 |
| `travelLanes` | `systems/travelLanes.js` | 0 | 3 | — |
| `orbitalGallery` | `gallery/orbital/system.js` | 0 | 0 | — |
| `kineticLeague` | `sports/kineticLeague/live.js` | 0 | 0 | — |
| `heroManeuvers` | `systems/heroManeuvers.js` | 4 | 0 | `audio:cue`×4 |
| `flight` | `systems/flightV3.js` (+ legacy) | 11 | 13 | `nav:autopilot`×3, `flight:modeChanged`×1, `flight:sweptHull`×1 |
| `cruise` | `systems/cruise.js` | 6 | 6 | `cruise:charging`×1, `cruise:dropped`×1, `cruise:engaged`×1 |
| `redKite` | `systems/redKite.js` | 5 | 0 | `redKite:aborted`×1, `redKite:finished`×1, `redKite:offer`×1 |
| `ilexArk` | `systems/ilexArk.js` | 6 | 0 | `ilexArk:accepted`×1, `ilexArk:finished`×1, `ilexArk:offer`×1 |
| `aiPorts` | `systems/aiPorts.js` | 2 | 0 | `ai:encounterCommand`×1, `cloak:faded`×1 |
| `tumbleStates` | `systems/tumbleStates.js` | 11 | 8 | `audio:cue`×2, `presentation:vfxCue`×2, `combat:routeDamage`×1 |
| `collisionConsequences` | `systems/collisionConsequences.js` | 3 | 13 | `combat:collisionConsequence`×1, `combat:collisionDebris`×1, `combat:crushed`×1 |
| `stuntGrammar` | `systems/stuntGrammar.js` | 9 | 0 | `faction:repDelta`×2, `loot:drop`×1, `stunt:arenaLawBounty`×1 |
| `weapons` | `systems/weapons.js` | 30 | 0 | `combat:fire`×4, `presentation:vfxCue`×4, `audio:cue`×2 |
| `countermeasures` | `systems/countermeasures.js` | 5 | 3 | `audio:cue`×2, `countermeasure:denied`×1, `countermeasure:deployed`×1 |
| `bombs` | `systems/bombs.js` | 33 | 14 | `bombs:denied`×8, `economy:chargeCredits`×4, `bombs:cycle`×3 |
| `emergentPrimitives` | `systems/emergentPrimitives.js` | 2 | 0 | `emergent:audio`×1, `emergent:contact`×1 |
| `environmentMaterials` | `systems/environmentMaterials.js` | 2 | 1 | `asteroid:chunked`×1, `emergent:audio`×1 |
| `impulseCharges` | `systems/impulseCharges.js` | 28 | 10 | `audio:cue`×6, `charge:detonated`×5, `chain:slam`×2 |
| `hullBurst` | `systems/hullBurst.js` | 17 | 0 | `audio:cue`×5, `presentation:vfxCue`×5, `hullBurst:hit`×3 |
| `mines` | `systems/mines.js` | 18 | 9 | `voice:say`×4, `mines:armed`×3, `mines:released`×2 |
| `massSeed` | `systems/massSeed.js` | 26 | 7 | `massSeed:collapsed`×4, `massSeed:collapsing`×4, `presentation:vfxCue`×4 |
| `uniqueLootAbilities` | `systems/uniqueLootAbilities.js` | 3 | 5 | `uniqueLoot:choirBellPulse`×1, `uniqueLoot:nestbreakerSplit`×1, `uniqueLoot:paleCoilBlink`×1 |
| `dockingCorridor` | `systems/dockingCorridor.js` | 0 | 4 | — |
| `environmentalMachinery` | `systems/environmentalMachinery.js` | 17 | 10 | `environmentalMachinery:ensureAnvil`×2, `weather:ionBlackout`×2, `audio:cue`×1 |
| `survivalArena` | `systems/survivalArena.js` | 3 | 13 | `encounter:resolved`×1, `encounter:telegraph`×1, `mines:placeRequest`×1 |
| `swarmFortify` | `systems/swarmFortify.js` | 0 | 9 | — |
| `fields` | `systems/fields.js` | 38 | 21 | `fields:deployed`×6, `fields:ended`×6, `fields:coneToggled`×4 |
| `stormChase` | `features/stormChase/runtime.js` | 0 | 6 | — |
| `gyreSnare` | `systems/gyreSnare.js` | 27 | 0 | `audio:cue`×25, `matter:refused`×2 |
| `shieldPylons` | `systems/shieldPylons.js` | 17 | 6 | `audio:cue`×3, `economy:grantCredits`×2, `shieldPylon:placed`×2 |
| `heldShield` | `systems/heldShield.js` | 0 | 6 | — |
| `planetRuntime` | `systems/planetRuntime.js` | 12 | 3 | `planet:plungeStage`×2, `planet:bandFirst`×1, `planet:collector`×1 |
| `morrow` | `systems/morrow.js` | 5 | 0 | `audio:cue`×1, `comms:log`×1, `morrow:launch`×1 |
| `vesper` | `systems/vesper.js` | 8 | 0 | `vesper:voice`×2, `audio:cue`×1, `comms:log`×1 |
| `bracket` | `systems/bracket.js` | 7 | 0 | `audio:cue`×1, `bracket:bank`×1, `bracket:matchFinished`×1 |
| `ravel` | `systems/ravel.js` | 8 | 0 | `audio:cue`×1, `ravel:cast`×1, `ravel:destroyed`×1 |
| `solstice` | `systems/solstice.js` | 5 | 0 | `audio:cue`×1, `solstice:bloom`×1, `solstice:charged`×1 |
| `rubric` | `systems/rubric.js` | 6 | 0 | `audio:cue`×1, `comms:log`×1, `rubric:destroyed`×1 |
| `ruckus` | `systems/ruckus.js` | 6 | 0 | `audio:cue`×1, `ruckus:pulse`×1, `ruckus:retrieved`×1 |
| `ruud` | `systems/ruud.js` | 7 | 0 | `audio:cue`×2, `ruud:voice`×2, `ruud:cut`×1 |
| `docket` | `systems/docket.js` | 7 | 0 | `comms:log`×2, `docket:met`×2, `audio:cue`×1 |
| `industrialDisasters` | `features/industrialDisasters/runtime.js` | 11 | 0 | `industrialDisasters:inspect`×2, `economy:grantCredits`×1, `faction:repDelta`×1 |
| `salvageTender` | `features/salvageTender/runtime.js` | 7 | 0 | `salvageTender:reset`×2, `salvageTender:close`×1, `salvageTender:cue`×1 |
| `convoyRaid` | `features/convoyRaid/runtime.js` | 0 | 0 | — |
| `towjaw` | `features/towjaw/runtime.js` | 0 | 5 | — |
| `derelictExpedition` | `runtime/laneSystemFacades.js` | 2 | 4 | `lane:facadeMiss`×1, `save:deleted`×1 |
| `kineticCatalysts` | `features/kineticCatalysts/runtime.js` | 0 | 0 | — |
| `physics` | `core/physics.js` | 13 | 5 | `dock:range`×3, `gate:range`×2, `physics:impact`×2 |
| `reactiveMatter` | `systems/reactiveMatter.js` | 0 | 3 | — |
| `latchNine` | `systems/latchNine.js` | 0 | 0 | — |
| `combat` | `systems/combat.js` | 20 | 11 | `economy:grantCredits`×3, `game:over`×2, `player:death`×2 |
| `combatOutcome` | `systems/combatOutcome.js` | 6 | 22 | `combat:aftermathChoices`×3, `combat:aftermathChosen`×1, `combat:outcome`×1 |
| `aftermathWrecks` | `systems/aftermathWrecks.js` | 27 | 27 | `aftermathWreck:retired`×3, `aftermathWreck:completed`×2, `news:headline`×2 |
| `dyingHull` | `systems/dyingHull.js` | 4 | 2 | `dyingHull:lost`×2, `dyingHull:begin`×1, `dyingHull:ruptured`×1 |
| `titles` | `systems/titles.js` | 0 | 14 | — |
| `wingMorale` | `systems/wingMorale.js` | 5 | 3 | `ai:flee`×1, `ai:formationBroken`×1, `wingMorale:broken`×1 |
| `tetherGameplay` | `systems/tetherGameplay.js` | 47 | 17 | `tether:latchDenied`×8, `tether:releaseRated`×4, `massline:bridleEnded`×3 |
| `haul` | `systems/haul.js` | 12 | 0 | `comms:popup`×1, `economy:grantCredits`×1, `haul:burst`×1 |
| `surrenderRecovery` | `systems/surrenderRecovery.js` | 0 | 16 | — |
| `shipjack` | `systems/shipjack.js` | 15 | 0 | `audio:cue`×1, `comms:log`×1, `economy:chargeCredits`×1 |
| `custodyConsequences` | `systems/custodyConsequences.js` | 0 | 5 | — |
| `mercyService` | `response/mercyService/live.js` | 8 | 0 | `mercyService:completed`×1, `mercyService:failedForward`×1, `mercyService:started`×1 |
| `wreckCourt` | `systems/wreckCourt.js` | 8 | 0 | `economy:grantCredits`×1, `mission:venueFailure`×1, `mission:venueProof`×1 |
| `masslineTelemetry` | `systems/masslineTelemetry.js` | 3 | 6 | `tether:massWeighed`×1, `tether:reelPump`×1, `tether:snapCatch`×1 |
| `masslineThreats` | `systems/masslineThreats.js` | 1 | 0 | `massline:threat`×1 |
| `masslineImpacts` | `systems/masslineImpacts.js` | 3 | 1 | `massline:sweepImpact`×1, `sectorsim:impulse`×1, `tether:whipImpact`×1 |
| `masslineSnares` | `systems/masslineSnares.js` | 8 | 5 | `massline:snareDeployed`×2, `ai:telegraph`×1, `massline:snareArmed`×1 |
| `masslineThrow` | `systems/masslineThrow.js` | 6 | 1 | `audio:cue`×2, `massline:releaseValidated`×1, `massline:selfSling`×1 |
| `masslineImpactDamage` | `systems/masslineImpactDamage.js` | 0 | 3 | — |
| `lootShards` | `systems/lootShards.js` | 8 | 5 | `cargo:volatileSlam`×2, `cargo:caughtByNet`×1, `cargo:volatileCorrosive`×1 |
| `terrainAnchors` | `systems/terrainAnchors.js` | 2 | 6 | `terrainAnchors:replenished`×2 |
| `jettisonImpulse` | `systems/jettisonImpulse.js` | 1 | 1 | `audio:cue`×1 |
| `lineHeads` | `systems/lineHeads.js` | 5 | 2 | `audio:cue`×1, `comms:log`×1, `lineHead:breakerSplit`×1 |
| `volatileExposure` | `systems/volatileExposure.js` | 7 | 4 | `audio:cue`×2, `presentation:vfxCue`×2, `cargo:volatileExposed`×1 |
| `mining` | `systems/mining.js` | 57 | 15 | `beam:denied`×6, `mining:yield`×6, `mining:start`×5 |
| `fieldDepletion` | `systems/fieldDepletion.js` | 3 | 3 | `field:depletedChanged`×1, `field:richSeamMissed`×1, `fieldDepletion:changed`×1 |
| `cargo` | `systems/cargo.js` | 21 | 0 | `audio:cue`×2, `cargo:freightLocationChanged`×2, `cargo:full`×2 |
| `fragileCargo` | `systems/fragileCargo.js` | 2 | 2 | `cargo:fragileLost`×1, `cargo:radiationCooked`×1 |
| `moistureLoss` | `systems/moistureLoss.js` | 2 | 3 | `comms:popup`×1, `moisture:loss`×1 |
| `automation` | `systems/automation.js` | 65 | 10 | `automation:outpostsChanged`×11, `automation:fleetChanged`×8, `automation:offlineSummary`×5 |
| `asteroidSites` | `systems/asteroidSites.js` | 53 | 23 | `economy:chargeCredits`×2, `presentation:caption`×2, `site:courierDelivered`×2 |
| `asteroidFormations` | `systems/asteroidFormations.js` | 1 | 5 | `formation:discovered`×1 |
| `wingmen` | `systems/wingmen.js` | 6 | 10 | `comms:log`×3, `combat:hitAsset`×1, `wingOrder:converted`×1 |
| `crafting` | `systems/crafting.js` | 10 | 0 | `craft:queueChanged`×4, `audio:cue`×3, `craft:complete`×2 |
| `economy` | `systems/economy.js` | 59 | 40 | `service:completed`×8, `credits:changed`×4, `faction:repDelta`×3 |
| `intervention` | `systems/intervention.js` | 4 | 2 | `intervention:available`×1, `intervention:closed`×1, `intervention:jumperRipped`×1 |
| `world` | `systems/world.js` | 91 | 66 | `poi:discovered`×5, `discovery:plateUnlocked`×4, `jump:chargeAbort`×4 |
| `heistFacilities` | `systems/heistFacilities.js` | 23 | 8 | `heist:counterweightSceneReceipt`×4, `heist:launchScheduleReceipt`×4, `heist:launchCue`×2 |
| `regionalEcology` | `systems/regionalEcology.js` | 0 | 0 | — |
| `tensionDirector` | `systems/tensionDirector.js` | 0 | 0 | — |
| `encounterDirector` | `systems/encounterDirector.js` | 34 | 48 | `economy:applyTradePressure`×2, `encounter:resolved`×2, `nav:waypoint`×2 |
| `rockCore` | `systems/rockCore.js` | 0 | 2 | — |
| `scissorwake` | `systems/scissorwake.js` | 0 | 3 | — |
| `routeFollower` | `systems/routeFollower.js` | 1 | 11 | `nav:engageRoute`×1 |
| `livingPoiBehaviors` | `systems/livingPoiBehaviors.js` | 0 | 0 | — |
| `pirateRumor` | `systems/pirateRumor.js` | 0 | 0 | — |
| `ambushSignatures` | `systems/ambushSignatures.js` | 0 | 0 | — |
| `bountyHunt` | `systems/bountyHunt.js` | 0 | 0 | — |
| `stationSideEventDirector` | `systems/stationSideEventDirector.js` | 1 | 4 | `station:sideEvent`×1 |
| `stationServices` | `systems/stationServices.js` | 17 | 6 | `fuel:changed`×3, `audio:cue`×2, `service:completed`×2 |
| `stationParts` | `systems/stationParts.js` | 0 | 0 | — |
| `difficultyDirector` | `systems/difficultyDirector.js` | 2 | 5 | `difficulty:pinReleased`×1, `difficulty:stanceChanged`×1 |
| `gateControlDirector` | `systems/gateControlDirector.js` | 2 | 8 | `economy:chargeCredits`×1, `gate:verdict`×1 |
| `salvage` | `systems/salvage.js` | 16 | 7 | `comms:log`×5, `audio:cue`×3, `mission:offered`×1 |
| `tallyThree` | `systems/tallyThree.js` | 1 | 0 | `ui:setCourse`×1 |
| `lastShift` | `systems/lastShift.js` | 5 | 0 | `lastShift:archived`×1, `lastShift:cue`×1, `lastShift:offer`×1 |
| `sableVenn` | `systems/sableVenn.js` | 0 | 0 | — |
| `lossInvestigation` | `systems/lossInvestigation.js` | 3 | 7 | `lossInvestigation:closed`×1, `lossInvestigation:promoted`×1, `mission:offered`×1 |
| `salvageActions` | `systems/salvageActions.js` | 13 | 8 | `combat:hit`×2, `entity:spawnRequest`×2, `presentation:cue`×2 |
| `survivorPod` | `systems/survivorPod.js` | 19 | 16 | `barkDirector:voice`×2, `economy:grantCredits`×2, `faction:repDelta`×2 |
| `rookBooth` | `systems/rookBooth.js` | 11 | 0 | `comms:popup`×2, `economy:grantCredits`×1, `rookWreck:appraised`×1 |
| `kesslerScale` | `systems/kesslerScale.js` | 4 | 0 | `comms:popup`×3, `kesslerPod:weighed`×1 |
| `furnaceIntake` | `systems/furnaceIntake.js` | 3 | 0 | `comms:popup`×2, `furnace:fed`×1 |
| `gateThreeWeir` | `systems/gateThreeWeir.js` | 25 | 0 | `economy:chargeCredits`×4, `faction:repDelta`×4, `gateThree:logged`×3 |
| `slateColumn` | `systems/slateColumn.js` | 5 | 0 | `comms:popup`×3, `slate:columnRead`×1, `slate:spike`×1 |
| `bouncer` | `systems/bouncer.js` | 18 | 0 | `comms:popup`×7, `bouncer:banned`×1, `bouncer:ejected`×1 |
| `receipt` | `systems/receipt.js` | 3 | 0 | `comms:popup`×3 |
| `mop` | `systems/mop.js` | 1 | 0 | `comms:popup`×1 |
| `tallyho` | `systems/tallyho.js` | 30 | 0 | `tallyho:betLost`×4, `comms:popup`×3, `tallyho:rivalLeft`×2 |
| `tare` | `systems/tare.js` | 1 | 0 | `comms:popup`×1 |
| `lamplighter` | `systems/lamplighter.js` | 5 | 0 | `comms:log`×1, `comms:popup`×1, `economy:grantCredits`×1 |
| `shepherd12` | `systems/shepherd12.js` | 1 | 0 | `comms:popup`×1 |
| `quill` | `systems/quill.js` | 21 | 0 | `economy:chargeCredits`×3, `economy:grantCredits`×3, `faction:repDelta`×2 |
| `holdfast` | `systems/holdfast.js` | 1 | 0 | `comms:popup`×1 |
| `bellhop` | `systems/bellhop.js` | 3 | 0 | `audio:cue`×1, `comms:popup`×1, `economy:grantCredits`×1 |
| `practiceYard` | `systems/practiceYard.js` | 1 | 0 | `ui:setCourse`×1 |
| `pointerBond` | `systems/pointerBond.js` | 0 | 0 | — |
| `strangeCargo` | `systems/strangeCargo.js` | 0 | 0 | — |
| `castNotices` | `systems/castNotices.js` | 3 | 0 | `cast:barLines`×1, `comms:popup`×1, `voice:say`×1 |
| `gravedigger` | `systems/gravedigger.js` | 27 | 0 | `gravedigger:claimClosed`×4, `comms:popup`×1, `economy:chargeCredits`×1 |
| `recoveryEncounter` | `systems/recoveryEncounter.js` | 0 | 0 | — |
| `factions` | `systems/factions.js` | 14 | 21 | `faction:aggro`×3, `faction:repChanged`×3, `news:publish`×2 |
| `massSignature` | `systems/massSignature.js` | 12 | 0 | `comms:log`×3, `sensors:quietCoast`×2, `sensors:signatureLost`×2 |
| `faction_concord` | `systems/faction_concord.js` | 5 | 0 | `comms:log`×1, `concord:clampAttached`×1, `concord:clampReleased`×1 |
| `faction_meridian` | `systems/faction_meridian.js` | 8 | 3 | `comms:log`×2, `economy:chargeCredits`×1, `economy:grantCredits`×1 |
| `faction_helix` | `systems/faction_helix.js` | 12 | 6 | `comms:log`×3, `economy:chargeCredits`×1, `economy:grantCredits`×1 |
| `faction_drift` | `systems/faction_drift.js` | 3 | 0 | `drift:claimContested`×1, `drift:claimLifted`×1, `drift:claimStaked`×1 |
| `understoryGardens` | `systems/faction_understory.js` | 19 | 9 | `comms:log`×7, `economy:grantCredits`×2, `faction:repDelta`×2 |
| `fulfillmentRoutes` | `systems/faction_fulfillment.js` | 17 | 0 | `comms:log`×8, `economy:grantCredits`×1, `fulfillment:boardingDocked`×1 |
| `pitbornCull` | `systems/faction_pitborn.js` | 5 | 4 | `economy:grantCredits`×2, `comms:log`×1, `faction:repDelta`×1 |
| `vaelLiens` | `systems/faction_vael.js` | 53 | 2 | `comms:log`×7, `economy:chargeCredits`×2, `faction:repDelta`×2 |
| `archiveRedaction` | `systems/faction_archive.js` | 45 | 3 | `comms:log`×5, `faction:repDelta`×4, `archive:errandExpired`×3 |
| `choirResonance` | `systems/faction_choir.js` | 46 | 1 | `comms:log`×24, `faction:repDelta`×11, `economy:grantCredits`×6 |
| `vergeCourt` | `systems/faction_verge.js` | 18 | 0 | `faction:repDelta`×9, `economy:chargeCredits`×4, `comms:log`×2 |
| `frontierHomesteads` | `systems/faction_frontier.js` | 51 | 8 | `comms:log`×10, `frontier:missionAttemptLost`×2, `frontier:raiderRepelled`×2 |
| `sectorSim` | `systems/sectorSim.js` | 10 | 17 | `economy:applyTradePressure`×1, `economy:oreFlood`×1, `projectile:hit`×1 |
| `towlineTable` | `systems/towlineTable.js` | 6 | 0 | `comms:log`×1, `towlineTable:assistAccepted`×1, `towlineTable:assistFulfilled`×1 |
| `shipbreakingYard` | `features/shipbreakingYard/runtime.js` | 17 | 0 | `shipbreakingYard:offer`×6, `save:dirty`×3, `ui:setCourse`×2 |
| `rigWorkshop` | `features/rigWorkshop/runtime.js` | 6 | 0 | `ui:setCourse`×2, `rigWorkshop:changed`×1, `rigWorkshop:feedback`×1 |
| `counterweightCircuit` | *(not found)* | — | — | — |
| `breakwaterSpur` | `features/breakwaterSpur/runtime.js` | 21 | 15 | `breakwaterSpur:receipt`×13, `ui:setCourse`×3, `breakwaterSpur:offer`×2 |
| `borrowedVoice` | `systems/borrowedVoice.js` | 3 | 0 | `borrowedVoice:dispositionAccepted`×1, `borrowedVoice:fragmentRecovered`×1, `borrowedVoice:offer`×1 |
| `borrowedSun` | `systems/borrowedSun.js` | 9 | 0 | `economy:chargeCredits`×2, `borrowedSun:lost`×1, `borrowedSun:offer`×1 |
| `salvageOutfits` | `features/salvageOutfits/index.js` | 11 | 0 | `salvageOutfits:offer`×3, `salvageOutfits:agreement`×2, `comms:log`×1 |
| `npcJobsRuntime` | `systems/npcJobsRuntime.js` | 27 | 21 | `npcJobs:towAssistLost`×3, `combat:repairSubsystem`×2, `economy:chargeCredits`×2 |
| `cinderglassJob` | `features/cinderglassJob/runtime.js` | 10 | 0 | `cinderglassJob:fact`×2, `cinderglassJob:servicePrompt`×2, `ui:setCourse`×2 |
| `missions` | `systems/missions.js` | 94 | 123 | `mission:updated`×37, `comms:popup`×5, `economy:grantCredits`×5 |
| `careerOrigins` | `careers/origins/careerOrigins.js` | 0 | 0 | — |
| `careerLadders` | `careers/ladders/careerLadders.js` | 0 | 0 | — |
| `liveCareerLadderBranches` | `careers/ladders/liveCareerLadderBranches.js` | 0 | 0 | — |
| `story` | `systems/story.js` | 52 | 54 | `graffiti:show`×8, `endgame:ineligible`×4, `hud:phase`×4 |
| `scenarioRuntime` | `systems/scenarioRuntime.js` | 9 | 7 | `comms:popup`×1, `scenario:actorBindings`×1, `scenario:beatEntered`×1 |
| `swarmArena` | `systems/swarmArena.js` | 3 | 12 | `audio:cue`×1, `lagrange:ride`×1, `lagrange:slingshot`×1 |
| `survivalWave` | `systems/survivalWave.js` | 0 | 9 | — |
| `swarmCourseTwists` | `systems/swarmCourseTwists.js` | 11 | 0 | `swarm:announce`×2, `freight:reverseRequested`×1, `freight:rushRequested`×1 |
| `survivalRun` | `systems/survivalRun.js` | 1 | 20 | `run:transitionRequested`×1 |
| `swarmBossTricks` | `systems/swarmBossTricks.js` | 0 | 0 | — |
| `swarmChain` | `systems/swarmChain.js` | 0 | 5 | — |
| `killReplay` | `systems/killReplay.js` | 0 | 5 | — |
| `killcamRecorder` | `sim/killcamTape.js` | 0 | 6 | — |
| `survivalResults` | `systems/survivalResults.js` | 0 | 30 | — |
| `swarmJuice` | `systems/swarmJuice.js` | 0 | 20 | — |
| `heroBeat` | `systems/heroBeat.js` | 0 | 0 | — |
| `swarmElites` | `systems/swarmElites.js` | 0 | 8 | — |
| `swarmDrops` | `systems/swarmDrops.js` | 0 | 13 | — |
| `heat` | `systems/heat.js` | 8 | 19 | `comms:popup`×2, `band:lostWantedSearch`×1, `bounty:cooled`×1 |
| `traffic` | `systems/traffic.js` | 5 | 60 | `barkDirector:voice`×1, `comms:popup`×1, `economy:chargeCredits`×1 |
| `drill` | `systems/drill.js` | 43 | 0 | `drill:warn`×12, `drill:break`×4, `drill:rockDepleted`×4 |
| `claims` | `systems/claims.js` | 51 | 15 | `audio:cue`×6, `economy:chargeCredits`×4, `news:publish`×4 |
| `chronicler` | `systems/chronicler.js` | 0 | 0 | — |
| `longBerth` | `systems/longBerth.js` | 5 | 4 | `economy:chargeCredits`×1, `longBerth:claimOffer`×1, `longBerth:restoreOffer`×1 |
| `crew` | `systems/crew.js` | 39 | 10 | `comms:popup`×19, `economy:chargeCredits`×4, `crew:hireDenied`×2 |
| `bandRadio` | `systems/bandRadio.js` | 10 | 0 | `band:bearingReceipt`×1, `band:bearingRequest`×1, `band:bed`×1 |
| `plants` | `runtime/plantRuntime.js` | 0 | 0 | — |
| `onboarding` | `systems/onboarding.js` | 22 | 84 | `hud:firstUse`×5, `comms:popup`×3, `onboarding:rangePrompt`×3 |
| `masslineHud` | `ui/masslineHud.js` | 0 | 10 | — |
| `massSeedHud` | `ui/massSeedHud.js` | 0 | 0 | — |
| `fieldHud` | `ui/fieldHud.js` | 0 | 0 | — |
| `pylonHud` | `ui/pylonHud.js` | 0 | 0 | — |
| `planetHud` | `ui/planetHud.js` | 0 | 0 | — |
| `miningHud` | `ui/miningHud.js` | 0 | 13 | — |
| `survivalHud` | `ui/survivalHud.js` | 3 | 16 | `audio:cue`×1, `voice:cancel`×1, `voice:clear`×1 |
| `swarmJuiceHud` | `ui/swarmJuiceHud.js` | 0 | 24 | — |
| `crucibleFocus` | `ui/crucibleFocus.js` | 0 | 0 | — |
| `noFireAdvisory` | `data/stationBubbles.js` | 0 | 1 | — |
| `moralTrapSystem` | *(not found)* | — | — | — |
| `moralMemory` | `systems/moralMemory.js` | 0 | 0 | — |
| `special500` | `systems/special500Director.js` | 4 | 0 | `comms:log`×1, `comms:popup`×1, `news:publish`×1 |
| `special500Spectacle` | `systems/special500Spectacle.js` | 4 | 3 | `presentation:vfxCue`×2, `audio:cue`×1, `news:publish`×1 |
| `special500Question` | `systems/special500Question.js` | 2 | 2 | `comms:log`×1, `comms:popup`×1 |
| `special500Invoice` | `systems/special500Invoice.js` | 12 | 2 | `comms:log`×3, `special500:invoiceReceipt`×3, `economy:chargeCredits`×2 |
| `special500PortraitBuoys` | `systems/special500PortraitBuoys.js` | 4 | 1 | `special500:portraitCommission`×3, `comms:log`×1 |
| `special500Sommelier` | `systems/special500Sommelier.js` | 7 | 2 | `comms:log`×3, `economy:chargeCredits`×2, `erisChoir:drinkReceipt`×1 |
| `special500CollectiveHours` | `systems/special500CollectiveHours.js` | 1 | 1 | `comms:log`×1 |
| `voiceArbiter` | `ui/voiceArbiter.js` | 7 | 8 | `voice:clear`×3, `voice:surface`×2, `barkDirector:voice`×1 |
| `mail` | `systems/mail.js` | 2 | 0 | `comms:popup`×1, `mail:delivered`×1 |
| `worldClock` | `systems/worldClock.js` | 8 | 0 | `audio:cue`×1, `calendar:festival`×1, `calendar:marketDay`×1 |
| `worldPressure` | `systems/worldPressure.js` | 13 | 0 | `comms:log`×2, `sectorsim:impulse`×2, `news:publish`×1 |
| `lineProgression` | `systems/lineProgression.js` | 3 | 4 | `comms:log`×1, `line:classChanged`×1, `line:recordStamped`×1 |
| `save` | `save/saveSystem.js` | 49 | 29 | `save:error`×25, `mode:changed`×4, `save:deleted`×2 |

## Render-phase order (every animation frame)

`render.prepareFrame` → `render.drawPreparedFrame` (or `render.renderFrame`) → `vfx.update` → `feel.frame` → `ui.frame`

See `src/runtime/presentationRegistry.js` `renderUpdate()` for rationale.
