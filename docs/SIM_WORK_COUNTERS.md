# Deterministic simulation work counters

## S1 baseline

Base: `7e6ff3e57efc596f02a633e0ce0fc6079825c501`. Instrumentation checkpoint: `5257d7068b6c6f0cbb2a427696aaf9cc568bc8c2`. All figures below are deterministic record-visit counts. VM elapsed timings are excluded from the performance evidence.

The required 47a input tape completed **7200 ticks**. Its runtime is the explicitly curated `legacy47a` profile, with 14 registered owners including core; it is not the complete Adventure runtime. A second run uses the production Adventure manifest through `bench-sim-fight.mjs` for **720 measured ticks**, seed 4242, no warm-up exclusion. Swarm uses the same benchmark for **720 measured ticks**, seed 73311, round 6, no warm-up exclusion. The bench's ordinary startup/physics preparation precedes these measured windows.

| Route | Ticks | Total record visits | Records/tick | Registered owners | State fingerprint |
|---|---:|---:|---:|---:|---|
| Required 47a tape | 7200 | 3126164 | 434.189 | 14 | Canonical hash in replay log |
| Production Adventure | 720 | 15152157 | 21044.662 | 267 | `c04d011f` (bench FNV) |
| Production Swarm 6 | 720 | 11676888 | 16217.900 | 267 | `f9801135` (bench FNV) |

Adventure's measured population averages 160 entities and 26 ships (maxima 177 and 27). All measured ticks are in `sector_helios_prime`.

### Scope and achievable reduction

The scope column is the declaration in `activityScheduler.js`, reviewed against the owners' live code. Unknown systems are global. A conservative global declaration preserves behavior where one system combines player state, physical interactions and remote state; it does not claim the owner cannot ever be optimized. The source audit specifically keeps input, flight, weapons, collisions, physics, the clock and saves global. Tactical AI and traffic already use entity-tier activity.

The currently eligible sector/near-player owners account for **75191 visits (104.432/tick), only 0.4962% of all measured Adventure work**. Eliminating every one of those visits would still fall far below the 40% target. This is an upper bound, not a claimed reduction. None of the selected scopes' busiest-sector medians is positive in this baseline.

| Eligible owner, descending work | Scope | Records/tick | Busiest-sector median | U = 0.10 × median |
|---|---|---:|---:|---:|
| asteroidSites | sector | 49.850 | 0 | 0 |
| economy | sector | 27.490 | 0 | 0 |
| massSignature | near-player | 26.858 | 0 | 0 |
| ambushSignatures | sector | 0.233 | 0 | 0 |
| automation | sector | 0.000 | 0 | 0 |
| crafting | sector | 0.000 | 0 | 0 |
| fieldDepletion | sector | 0.000 | 0 | 0 |
| pirateRumor | sector | 0.000 | 0 | 0 |

Zero-work ticks are included in every median. Calendar/stride owners may have substantial work on their due ticks and still have a zero median at 60 Hz. U is not rounded upward or derived from only nonzero invocations. A system with U=0 cannot make progress through positive-work catch-up under the requested rule; it needs an exact closed form or must remain global.

### Source decisions affecting high-work owners

| Owner | Scope reason from code |
|---|---|
| tacticalAI / aiSlot | Already obeys activity tiers and near-work slots; entity-tier. |
| titles | Stunt witnesses read moving bodies, line of sight and ordered targets; delayed reports and globally unique hold/title outcomes also belong here. Historical visibility cannot be reconstructed from current poses. |
| reactiveMatter | Synchronizes bodies/machines/fields and resolves contact impulses, hitches, writes and spawns; required physical consequences. |
| archiveRedaction | Moves page drones using the current player pose and maintains global player marks, royalties and errands alongside nearby desks. |
| countermeasures | Updates decoy kinematics, missile homing and state RNG chaff decisions; weapons authority. |
| plants | One registered owner dispatches hundreds of heterogeneous children, including physical/event work. A single spatial scope would suppress unrelated children. |
| vaelLiens | Moves attached anchors, transfers mass after physical contacts and maintains the player's invoice/contract state. |
| faction_helix / faction_meridian | Physical pack/coupler/convoy motion and global notices/accounts/contracts share each owner. Whole-owner replay with current external state is not exact. |
| world | Owns player travel, residency and materialization plus remote state; cannot sleep its whole update. |
| sectorSim | Diffuses state across the sector graph and consumes cross-sector impulses; sector records are coupled. |
| asteroidSites | Sector-indexed machine-site/production records; physical bodies and external input/event effects require explicit equivalence proof. |
| economy | Station/sector market records, with fixed cadence; cross-system credit/trade events must stay live. |
| massSignature | Per-entity sensing/heat histories with moving external inputs; near-player candidate only with exact history proof. |
| fieldDepletion | Field/sector depletion and opportunity records with simulation-time recovery; integer rounding and notification timing require exact proof. |
| automation / crafting | Sector/station queues, but completion may mutate shared cargo/credits; require exact event and save proof. |
| pirateRumor / ambushSignatures | Sector-local heat/rumor/tell records; event and player observation timing must be retained. |

## Complete production table

Sorted by total Adventure work. Invocations count actual update/preStep/lifetime calls; core has two authority phases per tick. Init-only owners are retained with zero invocations. Swarm record counts are included to permit exact before/after comparison.

| System | Scope | Adventure total | Adventure records/tick | Adventure median/tick | Adventure invocations | Swarm records/tick |
|---|---|---:|---:|---:|---:|---:|
| tacticalAI | entity-tier | 4045218 | 5618.358 | 6450 | 720 | 3785.069 |
| titles | global | 1583409 | 2199.179 | 0 | 48 | 0.029 |
| physics | global | 1180185 | 1639.146 | 1363 | 720 | 2834.239 |
| reactiveMatter | global | 763554 | 1060.492 | 1048 | 720 | 0.000 |
| archiveRedaction | global | 571390 | 793.597 | 681 | 720 | 0.000 |
| countermeasures | global | 562326 | 781.008 | 857 | 720 | 6.735 |
| plants | global | 501485 | 696.507 | 683 | 720 | 645.133 |
| core | global | 465502 | 646.531 | 600 | 1440 | 807.024 |
| weapons | global | 410532 | 570.183 | 558 | 720 | 603.176 |
| tetherGameplay | global | 400817 | 556.690 | 10 | 720 | 370.649 |
| vaelLiens | global | 392385 | 544.979 | 496 | 720 | 0.000 |
| npcJobsRuntime | global | 381464 | 529.811 | 0 | 120 | 0.000 |
| faction_helix | global | 330715 | 459.326 | 501 | 720 | 0.000 |
| stuntGrammar | global | 301991 | 419.432 | 410 | 720 | 520.004 |
| killReplay | global | 262486 | 364.564 | 3 | 720 | 292.512 |
| faction_meridian | global | 260821 | 362.251 | 320 | 720 | 0.000 |
| choirResonance | global | 252326 | 350.453 | 0 | 120 | 0.000 |
| flight | global | 198394 | 275.547 | 297 | 720 | 183.374 |
| traffic | entity-tier | 181359 | 251.887 | 0 | 120 | 0.000 |
| world | global | 179021 | 248.640 | 229 | 720 | 0.000 |
| fields | global | 165932 | 230.461 | 303 | 720 | 2193.994 |
| vergeCourt | global | 154040 | 213.944 | 0 | 120 | 0.000 |
| ruud | global | 118076 | 163.994 | 162 | 720 | 0.000 |
| lineHeads | global | 115922 | 161.003 | 159 | 720 | 332.843 |
| pitbornCull | global | 113270 | 157.319 | 207 | 720 | 0.000 |
| actions | global | 101701 | 141.251 | 3 | 720 | 338.324 |
| frontierHomesteads | global | 77212 | 107.239 | 0 | 120 | 0.000 |
| environmentalMachinery | global | 77032 | 106.989 | 77 | 720 | 0.000 |
| combat | global | 73381 | 101.918 | 101 | 720 | 57.193 |
| mining | global | 69424 | 96.422 | 93 | 720 | 107.893 |
| lawSecurity | global | 69175 | 96.076 | 0 | 120 | 0.000 |
| borrowedSun | global | 64728 | 89.900 | 0 | 120 | 0.000 |
| lootShards | global | 63230 | 87.819 | 80 | 720 | 0.000 |
| understoryGardens | global | 61530 | 85.458 | 0 | 120 | 0.000 |
| fulfillmentRoutes | global | 58278 | 80.942 | 0 | 120 | 0.000 |
| tumbleStates | global | 46598 | 64.719 | 66 | 720 | 14.407 |
| aiPorts | entity-tier | 39998 | 55.553 | 53 | 720 | 22.235 |
| faction_concord | global | 38620 | 53.639 | 0 | 120 | 0.000 |
| asteroidSites | sector | 35892 | 49.850 | 0 | 24 | 0.000 |
| barkDirector | entity-tier | 28029 | 38.929 | 0 | 24 | 21.151 |
| impulseCharges | global | 26869 | 37.318 | 37 | 720 | 8.278 |
| input | global | 25923 | 36.004 | 36 | 720 | 33.004 |
| uniqueLootAbilities | global | 24480 | 34.000 | 34 | 720 | 32.000 |
| kineticCatalysts | global | 22320 | 31.000 | 31 | 720 | 0.000 |
| economy | sector | 19793 | 27.490 | 0 | 24 | 0.000 |
| faction_drift | global | 19458 | 27.025 | 0 | 120 | 0.000 |
| massSignature | near-player | 19338 | 26.858 | 0 | 120 | 0.000 |
| dockingCorridor | global | 17280 | 24.000 | 24 | 720 | 0.000 |
| special500 | global | 16859 | 23.415 | 0 | 24 | 0.000 |
| lastShift | global | 15508 | 21.539 | 0 | 24 | 0.000 |
| environmentMaterials | global | 15088 | 20.956 | 0 | 720 | 14.819 |
| gyreSnare | global | 11520 | 16.000 | 16 | 720 | 16.000 |
| vesper | global | 10474 | 14.547 | 9 | 720 | 0.000 |
| encounterDirector | global | 9447 | 13.121 | 0 | 24 | 0.000 |
| latchNine | global | 8640 | 12.000 | 12 | 720 | 0.000 |
| ilexArk | global | 8119 | 11.276 | 6 | 720 | 0.000 |
| aiEncounter | global | 6964 | 9.672 | 0 | 120 | 2.900 |
| kilnback | global | 6421 | 8.918 | 2 | 720 | 0.000 |
| mothlight | global | 6421 | 8.918 | 2 | 720 | 0.000 |
| mail | global | 5372 | 7.461 | 0 | 24 | 0.000 |
| cloak | global | 5040 | 7.000 | 7 | 720 | 8.000 |
| morrow | global | 4624 | 6.422 | 1 | 720 | 0.000 |
| collisionConsequences | global | 4350 | 6.042 | 5 | 720 | 0.344 |
| bracket | global | 4344 | 6.033 | 6 | 720 | 0.000 |
| scissorwake | global | 3356 | 4.661 | 4 | 720 | 0.000 |
| factionPresence | global | 2937 | 4.079 | 0 | 24 | 0.000 |
| pirateDisengage | global | 2907 | 4.037 | 1 | 720 | 0.000 |
| special500Spectacle | global | 2260 | 3.139 | 0 | 24 | 0.000 |
| spectrum | global | 2160 | 3.000 | 3 | 720 | 0.000 |
| liveCareerLadderBranches | global | 1968 | 2.733 | 0 | 24 | 0.000 |
| ravel | global | 1931 | 2.682 | 0 | 720 | 0.000 |
| rubric | global | 1931 | 2.682 | 0 | 720 | 0.000 |
| solstice | global | 1931 | 2.682 | 0 | 720 | 0.000 |
| travelLanes | global | 1854 | 2.575 | 0 | 24 | 0.000 |
| masslineSnares | global | 1678 | 2.331 | 2 | 720 | 0.000 |
| rockCore | global | 1678 | 2.331 | 2 | 720 | 0.000 |
| longBerth | global | 1622 | 2.253 | 0 | 24 | 0.000 |
| salvageActions | global | 1292 | 1.794 | 0 | 24 | 0.000 |
| pirateParley | global | 1151 | 1.599 | 0 | 120 | 0.000 |
| scenarioRuntime | global | 1035 | 1.438 | 0 | 24 | 0.000 |
| docket | global | 976 | 1.356 | 0 | 720 | 0.000 |
| bountyHunt | global | 940 | 1.306 | 0 | 24 | 0.000 |
| survivorPod | global | 912 | 1.267 | 0 | 24 | 0.000 |
| volatileExposure | global | 911 | 1.265 | 0 | 720 | 0.000 |
| pirateDisguise | global | 902 | 1.253 | 0 | 720 | 0.000 |
| scanner | global | 893 | 1.240 | 0 | 720 | 0.000 |
| bombs | global | 720 | 1.000 | 1 | 720 | 1.000 |
| surrenderRecovery | global | 430 | 0.597 | 0 | 720 | 0.000 |
| bandRadio | global | 336 | 0.467 | 0 | 24 | 0.000 |
| careerOrigins | global | 216 | 0.300 | 0 | 24 | 0.000 |
| onboarding | global | 179 | 0.249 | 0 | 24 | 0.000 |
| ambushSignatures | sector | 168 | 0.233 | 0 | 24 | 0.000 |
| missions | global | 162 | 0.225 | 0 | 24 | 0.000 |
| difficultyDirector | global | 150 | 0.208 | 0 | 24 | 0.000 |
| aceMemory | global | 102 | 0.142 | 0 | 24 | 0.000 |
| moistureLoss | global | 96 | 0.133 | 0 | 24 | 0.000 |
| story | global | 76 | 0.106 | 0 | 24 | 0.000 |
| careerLadders | global | 72 | 0.100 | 0 | 24 | 0.000 |
| aftermathWrecks | global | 48 | 0.067 | 0 | 24 | 0.000 |
| chronicler | global | 27 | 0.037 | 0 | 720 | 0.000 |
| moralTrap | global | 24 | 0.033 | 0 | 24 | 0.000 |
| counterweightCircuit | global | 14 | 0.019 | 0 | 720 | 0.000 |
| voiceArbiter | global | 12 | 0.017 | 0 | 720 | 0.000 |
| asteroidFormations | global | 0 | 0.000 | 0 | 24 | 0.000 |
| automation | sector | 0 | 0.000 | 0 | 24 | 0.000 |
| autoTargetAssist | global | 0 | 0.000 | 0 | 720 | 0.000 |
| beacons | global | 0 | 0.000 | 0 | 24 | 0.000 |
| bellhop | global | 0 | 0.000 | 0 | 24 | 0.000 |
| borrowedVoice | global | 0 | 0.000 | 0 | 720 | 0.000 |
| bouncer | global | 0 | 0.000 | 0 | 24 | 0.000 |
| breakwaterSpur | global | 0 | 0.000 | 0 | 720 | 0.000 |
| buildIdentity | global | 0 | 0.000 | 0 | 0 | 0.000 |
| bulkHaulTag | global | 0 | 0.000 | 0 | 0 | 0.000 |
| bulletTime | global | 0 | 0.000 | 0 | 720 | 0.000 |
| capitalBossEncounters | global | 0 | 0.000 | 0 | 720 | 0.000 |
| careerContracts | global | 0 | 0.000 | 0 | 0 | 0.000 |
| cargo | global | 0 | 0.000 | 0 | 720 | 0.000 |
| cargoConscience | global | 0 | 0.000 | 0 | 0 | 0.000 |
| causeLedger | global | 0 | 0.000 | 0 | 0 | 0.000 |
| chainKills | global | 0 | 0.000 | 0 | 0 | 0.000 |
| cinderglassJob | global | 0 | 0.000 | 0 | 720 | 0.000 |
| claims | global | 0 | 0.000 | 0 | 24 | 0.000 |
| combatOutcome | global | 0 | 0.000 | 0 | 120 | 0.000 |
| contractClauses | global | 0 | 0.000 | 0 | 0 | 0.000 |
| convoyRaid | global | 0 | 0.000 | 0 | 720 | 0.000 |
| crafting | sector | 0 | 0.000 | 0 | 24 | 0.000 |
| crew | global | 0 | 0.000 | 0 | 24 | 0.000 |
| cruise | global | 0 | 0.000 | 0 | 720 | 0.000 |
| custodyConsequences | global | 0 | 0.000 | 0 | 0 | 0.000 |
| customsPrompt | global | 0 | 0.000 | 0 | 0 | 0.000 |
| dangerGradient | global | 0 | 0.000 | 0 | 0 | 0.000 |
| deedRecord | global | 0 | 0.000 | 0 | 0 | 0.000 |
| derelictExpedition | global | 0 | 0.000 | 0 | 720 | 0.000 |
| dockDenyBanner | global | 0 | 0.000 | 0 | 0 | 0.000 |
| drill | global | 0 | 0.000 | 0 | 24 | 0.000 |
| dyingHull | global | 0 | 0.000 | 0 | 720 | 2.115 |
| economyContracts | global | 0 | 0.000 | 0 | 0 | 0.000 |
| emergentPrimitives | global | 0 | 0.000 | 0 | 720 | 0.000 |
| factions | global | 0 | 0.000 | 0 | 24 | 0.000 |
| fieldDepletion | sector | 0 | 0.000 | 0 | 720 | 0.000 |
| flybyFocus | global | 0 | 0.000 | 0 | 720 | 0.000 |
| fragileCargo | global | 0 | 0.000 | 0 | 0 | 0.000 |
| furnaceIntake | global | 0 | 0.000 | 0 | 24 | 0.000 |
| gateControlDirector | global | 0 | 0.000 | 0 | 24 | 0.000 |
| gateThreeWeir | global | 0 | 0.000 | 0 | 24 | 0.000 |
| gravedigger | global | 0 | 0.000 | 0 | 24 | 0.000 |
| hazardHints | global | 0 | 0.000 | 0 | 0 | 0.000 |
| heat | global | 0 | 0.000 | 0 | 720 | 0.000 |
| heistFacilities | global | 0 | 0.000 | 0 | 24 | 0.000 |
| heroManeuvers | global | 0 | 0.000 | 0 | 720 | 0.000 |
| historyWear | global | 0 | 0.000 | 0 | 0 | 0.000 |
| holdfast | global | 0 | 0.000 | 0 | 24 | 0.000 |
| hullBurst | global | 0 | 0.000 | 0 | 720 | 0.000 |
| impoundPayPrompt | global | 0 | 0.000 | 0 | 0 | 0.000 |
| industrialDisasters | global | 0 | 0.000 | 0 | 720 | 0.000 |
| intervention | global | 0 | 0.000 | 0 | 24 | 0.000 |
| jettisonImpulse | global | 0 | 0.000 | 0 | 24 | 0.000 |
| kesslerScale | global | 0 | 0.000 | 0 | 24 | 0.000 |
| killcamRecorder | global | 0 | 0.000 | 0 | 0 | 295.536 |
| kineticLeague | global | 0 | 0.000 | 0 | 720 | 0.000 |
| lamplighter | global | 0 | 0.000 | 0 | 24 | 0.000 |
| lineProgression | global | 0 | 0.000 | 0 | 48 | 0.000 |
| livingPoiBehaviors | global | 0 | 0.000 | 0 | 24 | 0.000 |
| lossInvestigation | global | 0 | 0.000 | 0 | 0 | 0.000 |
| lossLedger | global | 0 | 0.000 | 0 | 0 | 0.000 |
| masslineImpactDamage | global | 0 | 0.000 | 0 | 24 | 0.000 |
| masslineImpacts | global | 0 | 0.000 | 0 | 720 | 0.000 |
| masslineTelemetry | global | 0 | 0.000 | 0 | 720 | 0.000 |
| masslineThreats | global | 0 | 0.000 | 0 | 720 | 0.000 |
| masslineThrow | global | 0 | 0.000 | 0 | 720 | 0.000 |
| massSeed | global | 0 | 0.000 | 0 | 720 | 0.000 |
| mercyService | global | 0 | 0.000 | 0 | 720 | 0.000 |
| mines | global | 0 | 0.000 | 0 | 720 | 0.000 |
| mop | global | 0 | 0.000 | 0 | 24 | 0.000 |
| moralMemory | global | 0 | 0.000 | 0 | 24 | 0.000 |
| moralTrapPrompt | global | 0 | 0.000 | 0 | 0 | 0.000 |
| nemesis | global | 0 | 0.000 | 0 | 720 | 0.000 |
| nemesisEncounter | global | 0 | 0.000 | 0 | 720 | 0.000 |
| nemesisSignals | global | 0 | 0.000 | 0 | 0 | 0.000 |
| noFireAdvisory | global | 0 | 0.000 | 0 | 24 | 0.000 |
| orbitalGallery | global | 0 | 0.000 | 0 | 720 | 0.000 |
| palletJack | global | 0 | 0.000 | 0 | 720 | 0.000 |
| pirateRumor | sector | 0 | 0.000 | 0 | 24 | 0.000 |
| planetRuntime | global | 0 | 0.000 | 0 | 720 | 0.000 |
| postEndingReplay | global | 0 | 0.000 | 0 | 0 | 0.000 |
| presentationAdapters | global | 0 | 0.000 | 0 | 0 | 0.000 |
| presentationOrchestrator | global | 0 | 0.000 | 0 | 0 | 0.000 |
| priceForecast | global | 0 | 0.000 | 0 | 0 | 0.000 |
| provenanceLedger | global | 0 | 0.000 | 0 | 0 | 0.000 |
| quill | global | 0 | 0.000 | 0 | 24 | 0.000 |
| receipt | global | 0 | 0.000 | 0 | 24 | 0.000 |
| recoveryEncounter | global | 0 | 0.000 | 0 | 24 | 0.000 |
| redKite | global | 0 | 0.000 | 0 | 720 | 0.000 |
| regionalEcology | global | 0 | 0.000 | 0 | 24 | 0.000 |
| rigWorkshop | global | 0 | 0.000 | 0 | 720 | 0.000 |
| rookBooth | global | 0 | 0.000 | 0 | 24 | 0.000 |
| routeFollower | global | 0 | 0.000 | 0 | 24 | 0.000 |
| ruckus | global | 0 | 0.000 | 0 | 720 | 0.000 |
| runSession | global | 0 | 0.000 | 0 | 0 | 0.000 |
| sableVenn | global | 0 | 0.000 | 0 | 24 | 0.000 |
| salvage | global | 0 | 0.000 | 0 | 24 | 0.000 |
| salvageOutfits | global | 0 | 0.000 | 0 | 120 | 0.000 |
| salvageTender | global | 0 | 0.000 | 0 | 720 | 0.000 |
| save | global | 0 | 0.000 | 0 | 24 | 0.000 |
| scanReveal | global | 0 | 0.000 | 0 | 0 | 0.000 |
| secondRinse | global | 0 | 0.000 | 0 | 120 | 0.000 |
| sectorPostcard | global | 0 | 0.000 | 0 | 0 | 0.000 |
| sectorSim | global | 0 | 0.000 | 0 | 24 | 0.000 |
| securityReadout | global | 0 | 0.000 | 0 | 0 | 0.000 |
| shepherd12 | global | 0 | 0.000 | 0 | 24 | 0.000 |
| shieldPylons | global | 0 | 0.000 | 0 | 720 | 0.000 |
| shipbreakingYard | global | 0 | 0.000 | 0 | 720 | 0.000 |
| shipjack | global | 0 | 0.000 | 0 | 720 | 0.000 |
| ships | global | 0 | 0.000 | 0 | 0 | 0.000 |
| slateColumn | global | 0 | 0.000 | 0 | 24 | 0.000 |
| spawnBudget | global | 0 | 0.000 | 0 | 0 | 0.000 |
| special500CollectiveHours | global | 0 | 0.000 | 0 | 24 | 0.000 |
| special500Confessional | global | 0 | 0.000 | 0 | 0 | 0.000 |
| special500DeathBell | global | 0 | 0.000 | 0 | 0 | 0.000 |
| special500DockLedger | global | 0 | 0.000 | 0 | 0 | 0.000 |
| special500ForgeKaraoke | global | 0 | 0.000 | 0 | 0 | 0.000 |
| special500HullLog | global | 0 | 0.000 | 0 | 0 | 0.000 |
| special500Invoice | global | 0 | 0.000 | 0 | 24 | 0.000 |
| special500PortraitBuoys | global | 0 | 0.000 | 0 | 24 | 0.000 |
| special500Question | global | 0 | 0.000 | 0 | 24 | 0.000 |
| special500ReadEverything | global | 0 | 0.000 | 0 | 0 | 0.000 |
| special500Sommelier | global | 0 | 0.000 | 0 | 0 | 0.000 |
| stationBroadcast | global | 0 | 0.000 | 0 | 0 | 0.000 |
| stationContactLoadBoundary | global | 0 | 0.000 | 0 | 0 | 0.000 |
| stationContacts | global | 0 | 0.000 | 0 | 0 | 0.000 |
| stationServices | global | 0 | 0.000 | 0 | 120 | 0.000 |
| stationSideEventDirector | global | 0 | 0.000 | 0 | 24 | 0.000 |
| stormChase | global | 0 | 0.000 | 0 | 720 | 0.000 |
| stuckTowPrompt | global | 0 | 0.000 | 0 | 0 | 0.000 |
| survivalAnnounce | global | 0 | 0.000 | 0 | 0 | 0.000 |
| survivalArena | global | 0 | 0.000 | 0 | 0 | 81.539 |
| survivalDraft | global | 0 | 0.000 | 0 | 0 | 0.000 |
| survivalResults | global | 0 | 0.000 | 0 | 0 | 0.000 |
| survivalRewards | global | 0 | 0.000 | 0 | 0 | 0.000 |
| survivalRun | global | 0 | 0.000 | 0 | 0 | 32.000 |
| survivalWave | global | 0 | 0.000 | 0 | 0 | 419.675 |
| swarmArena | global | 0 | 0.000 | 0 | 0 | 1602.085 |
| swarmChain | global | 0 | 0.000 | 0 | 0 | 12.000 |
| swarmCourseTwists | global | 0 | 0.000 | 0 | 0 | 0.000 |
| swarmDrops | global | 0 | 0.000 | 0 | 0 | 0.000 |
| swarmElites | global | 0 | 0.000 | 0 | 0 | 488.619 |
| swarmFortify | global | 0 | 0.000 | 0 | 0 | 0.000 |
| swarmJuice | global | 0 | 0.000 | 0 | 0 | 32.000 |
| swarmSupply | global | 0 | 0.000 | 0 | 0 | 0.000 |
| tallyho | global | 0 | 0.000 | 0 | 24 | 0.000 |
| tallyThree | global | 0 | 0.000 | 0 | 24 | 0.000 |
| tare | global | 0 | 0.000 | 0 | 24 | 0.000 |
| tensionDirector | global | 0 | 0.000 | 0 | 24 | 0.000 |
| terrainAnchors | global | 0 | 0.000 | 0 | 24 | 0.000 |
| towjaw | global | 0 | 0.000 | 0 | 720 | 0.000 |
| towlineTable | global | 0 | 0.000 | 0 | 720 | 0.000 |
| uniqueWrecks | global | 0 | 0.000 | 0 | 0 | 0.000 |
| v2Flavor | global | 0 | 0.000 | 0 | 0 | 0.000 |
| varianceAdjustmentBerth | global | 0 | 0.000 | 0 | 0 | 0.000 |
| warrantOfferPrompt | global | 0 | 0.000 | 0 | 0 | 0.000 |
| wexTicket | global | 0 | 0.000 | 0 | 0 | 0.000 |
| wingmen | global | 0 | 0.000 | 0 | 120 | 0.000 |
| wingMorale | global | 0 | 0.000 | 0 | 24 | 0.000 |
| worldClock | global | 0 | 0.000 | 0 | 24 | 0.000 |
| worldPressure | global | 0 | 0.000 | 0 | 24 | 0.000 |
| wreckChoicePrompt | global | 0 | 0.000 | 0 | 0 | 0.000 |
| wreckCourt | global | 0 | 0.000 | 0 | 720 | 0.000 |

## Required 47a trace

| System | Scope | Total visits | Visits/tick | Invocations |
|---|---|---:|---:|---:|
| physics | global | 1598871 | 222.065 | 7200 |
| weapons | global | 635706 | 88.293 | 7200 |
| core | global | 489204 | 67.945 | 14400 |
| combat | global | 158583 | 22.025 | 7200 |
| scenarioRuntime | global | 88542 | 12.297 | 7200 |
| flight | global | 44165 | 6.134 | 7200 |
| missions | global | 37920 | 5.267 | 7200 |
| actions | global | 35418 | 4.919 | 7200 |
| economy | sector | 23065 | 3.203 | 7200 |
| story | global | 14689 | 2.040 | 7200 |
| cargo | global | 1 | 0.000 | 7200 |
| presentationAdapters | global | 0 | 0.000 | 0 |
| presentationOrchestrator | global | 0 | 0.000 | 0 |
| save | global | 0 | 0.000 | 7200 |

## Instrumentation contract and coverage

`--work-counters <path>` on `scripts/sf-sim.mjs`, `--work-counters=<path>` on the fight benchmark, or `SPACEFACE_SIM_WORK_COUNTERS=<path>` enables a Node-only loader. It inserts record-visit probes into collection loop bodies in memory. No source file is rewritten. With the flag absent the loader is never installed and the simulation collector is null.

Selected sites are finite collection traversals: for-of, for-in, indexed collection access, queue shift/pop loops, and inline collection callbacks such as map/filter/find. Hash character loops, fixed arithmetic loops, byte/matrix walks and presentation/data modules are excluded. The raw output includes the full selected-site inventory (source path, line, expression and selection rule), per-site owner totals, and every tick's invocation/record counts. These are loop visits, including rejected candidates and repeated passes, not a count inferred from population size. Shared helper visits are attributed to the registered invocation that performed them. Work is not a CPU instruction count and does not measure native solver internals.

`src/core/sg02DynamicBodyOwner.js` is excluded as required; physics counts its registered wrapper's collection work, not private native-body or WASM loops. Render/UI/audio are excluded and never rewritten. DOM-guarded owners that perform no Node work have explicit zero rows. This coverage stays identical between before and after runs.

Catch-up can be recorded through `counter.invoke(id, rule, owner, args, true)`; the same inserted loop visits then increment both total records and catch-up records. Maxima are per system per tick. Counters remain outside simulation state and saves.

## Commands and validation

Run each simulation command under `node scripts/fleet/game-lock.mjs run --`.

`node scripts/sf-sim.mjs run 47a --seed 47 --ticks 7200 --inputs test/47a.inputs.json --hash --work-counters .devshots/pro-sim-dormancy/47a-before-work.json` — exit 0.

`node scripts/bench-sim-fight.mjs --scene=adventure --steps=720 --warm=0 --hash --work-counters=.devshots/pro-sim-dormancy/adventure-before-work.json --out=.devshots/pro-sim-dormancy/adventure-before-bench.json` — exit 0.

`node scripts/bench-sim-fight.mjs --scene=swarm6 --steps=720 --warm=0 --hash --work-counters=.devshots/pro-sim-dormancy/swarm-before-work.json --out=.devshots/pro-sim-dormancy/swarm-before-bench.json` — exit 0.

`node --test test/pro-dormancy-work-counters.test.mjs` — 4 passed: exact control-flow preservation, early-exit collection counts, zero-work medians, nested attribution/catch-up, prohibited-file exclusions.

The initial profiled golden attempt omitted the expected envelope's mandatory repeat count and failed its repeat-count guard; no golden was changed. The complete 20-repeat profiled check with reload at tick 600 then passed (exit 0), retaining master SHA-256 `1abc1d302514cd8c1df1173019efa7911a930ffeb9d47995d17f1aee6635cd2b`.

## Additional routes and outstanding measurements

An existing complete multi-sector route is `scripts/check-m2b-galaxy-live.mjs`, whose pure directed-edge tour visits the authored graph. Its ordinary route requires browser/Electron graphics and authored assets. A headless adaptation and an explicitly described empty-sector control remain outstanding at this S1 checkpoint; neither is claimed as measured here. All 25 authored sectors contain at least one station and field, so an empty-sector control must be labeled as a fixture rather than misrepresenting a populated sector. Real frame pacing is unverified on this VM.

Full numeric tables are retained in `docs/SIM_WORK_COUNTERS_BASELINE.json`.
