# Deterministic simulation work counters

## S1 baseline

Base: `7e6ff3e57efc596f02a633e0ce0fc6079825c501`. Instrumentation checkpoint: `5257d7068b6c6f0cbb2a427696aaf9cc568bc8c2`. All figures below are deterministic record-visit counts. VM elapsed timings are excluded from the performance evidence.

The required 47a input tape completed **7200 ticks**. Its runtime is the explicitly curated `legacy47a` profile, with 14 registered owners including core; it is not the complete Adventure runtime. A second run uses the production Adventure manifest through `bench-sim-fight.mjs` for **720 measured ticks**, seed 4242, no warm-up exclusion. Swarm uses the same benchmark for **720 measured ticks**, seed 73311, round 6, no warm-up exclusion. The bench's ordinary startup/physics preparation precedes these measured windows.

| Route | Ticks | Total record visits | Records/tick | Registered owners | State fingerprint |
|---|---:|---:|---:|---:|---|
| Required 47a tape | 7200 | 3126164 | 434.189 | 14 | Canonical hash in replay log |
| Production Adventure | 720 | 15152157 | 21044.662 | 267 | `c04d011f` (bench FNV) |
| Production Swarm 6 | 720 | 11676888 | 16217.900 | 267 | `f9801135` (bench FNV) |
| Empty-sector fixture | 720 | 1204788 | 1673.317 | 267 | Exact S1 source reference below |
| Multi-sector entry fixture | 720 | 45866683 | 63703.726 | 267 | 25 sectors / 149 stops / 74 directed edges |

Adventure's measured population averages 160 entities and 26 ships (maxima 177 and 27). All measured ticks are in `sector_helios_prime`.

### Scope and achievable reduction

The scope column records the initial S2 source audit used for candidate ordering. Rejected conversions are subsequently restored to global in `activityScheduler.js` and listed in the PR report. Unknown systems are global. A conservative global declaration preserves behavior where one system combines player state, physical interactions and remote state; it does not claim the owner cannot ever be optimized. The source audit specifically keeps input, flight, weapons, collisions, physics, the clock and saves global. Tactical AI and traffic already use entity-tier activity.

The initially eligible sector/near-player owners account for **75191 visits (104.432/tick), only 0.4962% of all measured Adventure work**. Eliminating every one of those visits would still fall far below the 40% target. This is an upper bound, not a claimed reduction. None of the selected scopes' busiest-sector medians is positive in this baseline.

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

Sorted by total Adventure work. Invocations count actual update/preStep/lifetime calls; core has two authority phases per tick. Init-only owners are retained with zero invocations. Swarm record counts are included to permit exact before/after comparison. Empty and multi-sector fixture columns use the additional source-pinned routes described below.

| System | Scope | Adventure total | Adventure records/tick | Adventure median/tick | Adventure invocations | Swarm records/tick | Empty fixture records/tick | Multi-sector records/tick |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| tacticalAI | entity-tier | 4045218 | 5618.358 | 6450 | 720 | 3785.069 | 65.854 | 7155.678 |
| titles | global | 1583409 | 2199.179 | 0 | 48 | 0.029 | 0.000 | 0.000 |
| physics | global | 1180185 | 1639.146 | 1363 | 720 | 2834.239 | 104.001 | 10919.410 |
| reactiveMatter | global | 763554 | 1060.492 | 1048 | 720 | 0.000 | 26.601 | 17236.550 |
| archiveRedaction | global | 571390 | 793.597 | 681 | 720 | 0.000 | 286.954 | 1284.333 |
| countermeasures | global | 562326 | 781.008 | 857 | 720 | 6.735 | 1.533 | 378.304 |
| plants | global | 501485 | 696.507 | 683 | 720 | 645.133 | 415.579 | 1404.013 |
| core | global | 465502 | 646.531 | 600 | 1440 | 807.024 | 38.733 | 6072.085 |
| weapons | global | 410532 | 570.183 | 558 | 720 | 603.176 | 14.601 | 532.153 |
| tetherGameplay | global | 400817 | 556.690 | 10 | 720 | 370.649 | 6.243 | 418.446 |
| vaelLiens | global | 392385 | 544.979 | 496 | 720 | 0.000 | 43.967 | 1047.036 |
| npcJobsRuntime | global | 381464 | 529.811 | 0 | 120 | 0.000 | 0.228 | 623.421 |
| faction_helix | global | 330715 | 459.326 | 501 | 720 | 0.000 | 58.779 | 851.142 |
| stuntGrammar | global | 301991 | 419.432 | 410 | 720 | 520.004 | 4.121 | 248.769 |
| killReplay | global | 262486 | 364.564 | 3 | 720 | 292.512 | 31.797 | 191.565 |
| faction_meridian | global | 260821 | 362.251 | 320 | 720 | 0.000 | 24.283 | 691.444 |
| choirResonance | global | 252326 | 350.453 | 0 | 120 | 0.000 | 75.208 | 663.717 |
| flight | global | 198394 | 275.547 | 297 | 720 | 183.374 | 9.610 | 182.885 |
| traffic | entity-tier | 181359 | 251.887 | 0 | 120 | 0.000 | 0.500 | 950.069 |
| world | global | 179021 | 248.640 | 229 | 720 | 0.000 | 27.758 | 5787.865 |
| fields | global | 165932 | 230.461 | 303 | 720 | 2193.994 | 1.033 | 903.760 |
| vergeCourt | global | 154040 | 213.944 | 0 | 120 | 0.000 | 76.354 | 346.144 |
| ruud | global | 118076 | 163.994 | 162 | 720 | 0.000 | 13.792 | 306.047 |
| lineHeads | global | 115922 | 161.003 | 159 | 720 | 332.843 | 10.792 | 308.146 |
| pitbornCull | global | 113270 | 157.319 | 207 | 720 | 0.000 | 57.188 | 255.554 |
| actions | global | 101701 | 141.251 | 3 | 720 | 338.324 | 3.415 | 312.840 |
| frontierHomesteads | global | 77212 | 107.239 | 0 | 120 | 0.000 | 7.167 | 251.662 |
| environmentalMachinery | global | 77032 | 106.989 | 77 | 720 | 0.000 | 8.000 | 156.200 |
| combat | global | 73381 | 101.918 | 101 | 720 | 57.193 | 8.568 | 329.593 |
| mining | global | 69424 | 96.422 | 93 | 720 | 107.893 | 9.533 | 698.671 |
| lawSecurity | global | 69175 | 96.076 | 0 | 120 | 0.000 | 0.967 | 78.544 |
| borrowedSun | global | 64728 | 89.900 | 0 | 120 | 0.000 | 14.746 | 172.515 |
| lootShards | global | 63230 | 87.819 | 80 | 720 | 0.000 | 3.133 | 202.703 |
| understoryGardens | global | 61530 | 85.458 | 0 | 120 | 0.000 | 10.400 | 166.040 |
| fulfillmentRoutes | global | 58278 | 80.942 | 0 | 120 | 0.000 | 5.875 | 160.185 |
| tumbleStates | global | 46598 | 64.719 | 66 | 720 | 14.407 | 1.067 | 75.426 |
| aiPorts | entity-tier | 39998 | 55.553 | 53 | 720 | 22.235 | 1.351 | 99.208 |
| faction_concord | global | 38620 | 53.639 | 0 | 120 | 0.000 | 3.600 | 104.071 |
| asteroidSites | sector | 35892 | 49.850 | 0 | 24 | 0.000 | 4.854 | 83.649 |
| barkDirector | entity-tier | 28029 | 38.929 | 0 | 24 | 21.151 | 0.267 | 73.961 |
| impulseCharges | global | 26869 | 37.318 | 37 | 720 | 8.278 | 1.000 | 47.661 |
| input | global | 25923 | 36.004 | 36 | 720 | 33.004 | 36.000 | 36.000 |
| uniqueLootAbilities | global | 24480 | 34.000 | 34 | 720 | 32.000 | 34.000 | 34.000 |
| kineticCatalysts | global | 22320 | 31.000 | 31 | 720 | 0.000 | 3.000 | 31.000 |
| economy | sector | 19793 | 27.490 | 0 | 24 | 0.000 | 29.549 | 7.721 |
| faction_drift | global | 19458 | 27.025 | 0 | 120 | 0.000 | 1.971 | 53.307 |
| massSignature | near-player | 19338 | 26.858 | 0 | 120 | 0.000 | 1.804 | 50.610 |
| dockingCorridor | global | 17280 | 24.000 | 24 | 720 | 0.000 | 0.000 | 14.497 |
| special500 | global | 16859 | 23.415 | 0 | 24 | 0.000 | 18.511 | 28.651 |
| lastShift | global | 15508 | 21.539 | 0 | 24 | 0.000 | 1.517 | 39.639 |
| environmentMaterials | global | 15088 | 20.956 | 0 | 720 | 14.819 | 0.358 | 31.244 |
| gyreSnare | global | 11520 | 16.000 | 16 | 720 | 16.000 | 16.000 | 16.000 |
| vesper | global | 10474 | 14.547 | 9 | 720 | 0.000 | 13.792 | 238.886 |
| encounterDirector | global | 9447 | 13.121 | 0 | 24 | 0.000 | 2.946 | 24.185 |
| latchNine | global | 8640 | 12.000 | 12 | 720 | 0.000 | 0.000 | 13.921 |
| ilexArk | global | 8119 | 11.276 | 6 | 720 | 0.000 | 6.181 | 216.304 |
| aiEncounter | global | 6964 | 9.672 | 0 | 120 | 2.900 | 0.265 | 12.783 |
| kilnback | global | 6421 | 8.918 | 2 | 720 | 0.000 | 2.358 | 198.667 |
| mothlight | global | 6421 | 8.918 | 2 | 720 | 0.000 | 2.358 | 198.667 |
| mail | global | 5372 | 7.461 | 0 | 24 | 0.000 | 5.153 | 5.742 |
| cloak | global | 5040 | 7.000 | 7 | 720 | 8.000 | 0.000 | 7.000 |
| morrow | global | 4624 | 6.422 | 1 | 720 | 0.000 | 0.097 | 4.333 |
| collisionConsequences | global | 4350 | 6.042 | 5 | 720 | 0.344 | 0.000 | 34.986 |
| bracket | global | 4344 | 6.033 | 6 | 720 | 0.000 | 0.000 | 1.306 |
| scissorwake | global | 3356 | 4.661 | 4 | 720 | 0.000 | 0.000 | 65.728 |
| factionPresence | global | 2937 | 4.079 | 0 | 24 | 0.000 | 0.175 | 4.435 |
| pirateDisengage | global | 2907 | 4.037 | 1 | 720 | 0.000 | 1.100 | 74.185 |
| special500Spectacle | global | 2260 | 3.139 | 0 | 24 | 0.000 | 0.903 | 0.240 |
| spectrum | global | 2160 | 3.000 | 3 | 720 | 0.000 | 0.000 | 72.967 |
| liveCareerLadderBranches | global | 1968 | 2.733 | 0 | 24 | 0.000 | 2.733 | 2.733 |
| ravel | global | 1931 | 2.682 | 0 | 720 | 0.000 | 0.183 | 5.069 |
| rubric | global | 1931 | 2.682 | 0 | 720 | 0.000 | 0.183 | 5.069 |
| solstice | global | 1931 | 2.682 | 0 | 720 | 0.000 | 0.183 | 5.069 |
| travelLanes | global | 1854 | 2.575 | 0 | 24 | 0.000 | 2.557 | 29.971 |
| masslineSnares | global | 1678 | 2.331 | 2 | 720 | 0.000 | 0.000 | 32.864 |
| rockCore | global | 1678 | 2.331 | 2 | 720 | 0.000 | 0.000 | 32.864 |
| longBerth | global | 1622 | 2.253 | 0 | 24 | 0.000 | 0.158 | 4.165 |
| salvageActions | global | 1292 | 1.794 | 0 | 24 | 0.000 | 0.167 | 2.438 |
| pirateParley | global | 1151 | 1.599 | 0 | 120 | 0.000 | 0.233 | 7.688 |
| scenarioRuntime | global | 1035 | 1.438 | 0 | 24 | 0.000 | 0.200 | 1.515 |
| docket | global | 976 | 1.356 | 0 | 720 | 0.000 | 0.097 | 4.314 |
| bountyHunt | global | 940 | 1.306 | 0 | 24 | 0.000 | 0.100 | 1.460 |
| survivorPod | global | 912 | 1.267 | 0 | 24 | 0.000 | 0.067 | 4.185 |
| volatileExposure | global | 911 | 1.265 | 0 | 720 | 0.000 | 0.067 | 3.710 |
| pirateDisguise | global | 902 | 1.253 | 0 | 720 | 0.000 | 0.096 | 1.507 |
| scanner | global | 893 | 1.240 | 0 | 720 | 0.000 | 0.375 | 8.644 |
| bombs | global | 720 | 1.000 | 1 | 720 | 1.000 | 1.000 | 1.000 |
| surrenderRecovery | global | 430 | 0.597 | 0 | 720 | 0.000 | 0.125 | 8.037 |
| bandRadio | global | 336 | 0.467 | 0 | 24 | 0.000 | 0.433 | 6.875 |
| careerOrigins | global | 216 | 0.300 | 0 | 24 | 0.000 | 0.300 | 0.300 |
| onboarding | global | 179 | 0.249 | 0 | 24 | 0.000 | 0.000 | 0.303 |
| ambushSignatures | sector | 168 | 0.233 | 0 | 24 | 0.000 | 0.000 | 0.196 |
| missions | global | 162 | 0.225 | 0 | 24 | 0.000 | 0.028 | 0.225 |
| difficultyDirector | global | 150 | 0.208 | 0 | 24 | 0.000 | 0.000 | 0.000 |
| aceMemory | global | 102 | 0.142 | 0 | 24 | 0.000 | 0.142 | 0.290 |
| moistureLoss | global | 96 | 0.133 | 0 | 24 | 0.000 | 0.000 | 0.089 |
| story | global | 76 | 0.106 | 0 | 24 | 0.000 | 0.094 | 3.663 |
| careerLadders | global | 72 | 0.100 | 0 | 24 | 0.000 | 0.100 | 0.100 |
| aftermathWrecks | global | 48 | 0.067 | 0 | 24 | 0.000 | 0.000 | 1.758 |
| chronicler | global | 27 | 0.037 | 0 | 720 | 0.000 | 0.000 | 0.453 |
| moralTrap | global | 24 | 0.033 | 0 | 24 | 0.000 | 0.000 | 0.033 |
| counterweightCircuit | global | 14 | 0.019 | 0 | 720 | 0.000 | 0.019 | 6.278 |
| voiceArbiter | global | 12 | 0.017 | 0 | 720 | 0.000 | 0.000 | 22.704 |
| asteroidFormations | global | 0 | 0.000 | 0 | 24 | 0.000 | 0.000 | 0.000 |
| automation | sector | 0 | 0.000 | 0 | 24 | 0.000 | 0.000 | 0.000 |
| autoTargetAssist | global | 0 | 0.000 | 0 | 720 | 0.000 | 0.000 | 0.000 |
| beacons | global | 0 | 0.000 | 0 | 24 | 0.000 | 0.000 | 0.000 |
| bellhop | global | 0 | 0.000 | 0 | 24 | 0.000 | 0.000 | 0.708 |
| borrowedVoice | global | 0 | 0.000 | 0 | 720 | 0.000 | 0.000 | 0.000 |
| bouncer | global | 0 | 0.000 | 0 | 24 | 0.000 | 0.000 | 0.000 |
| breakwaterSpur | global | 0 | 0.000 | 0 | 720 | 0.000 | 0.000 | 56.049 |
| buildIdentity | global | 0 | 0.000 | 0 | 0 | 0.000 | 0.000 | 0.000 |
| bulkHaulTag | global | 0 | 0.000 | 0 | 0 | 0.000 | 0.000 | 0.000 |
| bulletTime | global | 0 | 0.000 | 0 | 720 | 0.000 | 0.000 | 0.000 |
| capitalBossEncounters | global | 0 | 0.000 | 0 | 720 | 0.000 | 0.000 | 0.000 |
| careerContracts | global | 0 | 0.000 | 0 | 0 | 0.000 | 0.000 | 0.000 |
| cargo | global | 0 | 0.000 | 0 | 720 | 0.000 | 0.000 | 0.000 |
| cargoConscience | global | 0 | 0.000 | 0 | 0 | 0.000 | 0.000 | 0.000 |
| causeLedger | global | 0 | 0.000 | 0 | 0 | 0.000 | 0.000 | 0.000 |
| chainKills | global | 0 | 0.000 | 0 | 0 | 0.000 | 0.000 | 0.000 |
| cinderglassJob | global | 0 | 0.000 | 0 | 720 | 0.000 | 0.000 | 2.261 |
| claims | global | 0 | 0.000 | 0 | 24 | 0.000 | 0.000 | 0.000 |
| combatOutcome | global | 0 | 0.000 | 0 | 120 | 0.000 | 0.000 | 0.000 |
| contractClauses | global | 0 | 0.000 | 0 | 0 | 0.000 | 0.000 | 0.000 |
| convoyRaid | global | 0 | 0.000 | 0 | 720 | 0.000 | 0.000 | 0.000 |
| crafting | sector | 0 | 0.000 | 0 | 24 | 0.000 | 0.000 | 0.000 |
| crew | global | 0 | 0.000 | 0 | 24 | 0.000 | 0.000 | 0.000 |
| cruise | global | 0 | 0.000 | 0 | 720 | 0.000 | 0.000 | 0.000 |
| custodyConsequences | global | 0 | 0.000 | 0 | 0 | 0.000 | 0.000 | 0.000 |
| customsPrompt | global | 0 | 0.000 | 0 | 0 | 0.000 | 0.000 | 0.000 |
| dangerGradient | global | 0 | 0.000 | 0 | 0 | 0.000 | 0.000 | 0.000 |
| deedRecord | global | 0 | 0.000 | 0 | 0 | 0.000 | 0.000 | 0.000 |
| derelictExpedition | global | 0 | 0.000 | 0 | 720 | 0.000 | 0.000 | 0.000 |
| dockDenyBanner | global | 0 | 0.000 | 0 | 0 | 0.000 | 0.000 | 0.000 |
| drill | global | 0 | 0.000 | 0 | 24 | 0.000 | 0.000 | 0.000 |
| dyingHull | global | 0 | 0.000 | 0 | 720 | 2.115 | 0.000 | 0.000 |
| economyContracts | global | 0 | 0.000 | 0 | 0 | 0.000 | 0.000 | 0.000 |
| emergentPrimitives | global | 0 | 0.000 | 0 | 720 | 0.000 | 0.000 | 0.000 |
| factions | global | 0 | 0.000 | 0 | 24 | 0.000 | 0.000 | 0.000 |
| fieldDepletion | sector | 0 | 0.000 | 0 | 720 | 0.000 | 0.000 | 0.000 |
| flybyFocus | global | 0 | 0.000 | 0 | 720 | 0.000 | 1.067 | 31.674 |
| fragileCargo | global | 0 | 0.000 | 0 | 0 | 0.000 | 0.000 | 0.000 |
| furnaceIntake | global | 0 | 0.000 | 0 | 24 | 0.000 | 0.000 | 0.446 |
| gateControlDirector | global | 0 | 0.000 | 0 | 24 | 0.000 | 0.000 | 0.000 |
| gateThreeWeir | global | 0 | 0.000 | 0 | 24 | 0.000 | 0.000 | 0.906 |
| gravedigger | global | 0 | 0.000 | 0 | 24 | 0.000 | 0.000 | 0.000 |
| hazardHints | global | 0 | 0.000 | 0 | 0 | 0.000 | 0.000 | 0.000 |
| heat | global | 0 | 0.000 | 0 | 720 | 0.000 | 0.000 | 0.000 |
| heistFacilities | global | 0 | 0.000 | 0 | 24 | 0.000 | 0.000 | 0.849 |
| heroManeuvers | global | 0 | 0.000 | 0 | 720 | 0.000 | 0.000 | 0.000 |
| historyWear | global | 0 | 0.000 | 0 | 0 | 0.000 | 0.000 | 0.000 |
| holdfast | global | 0 | 0.000 | 0 | 24 | 0.000 | 0.000 | 2.249 |
| hullBurst | global | 0 | 0.000 | 0 | 720 | 0.000 | 0.000 | 0.000 |
| impoundPayPrompt | global | 0 | 0.000 | 0 | 0 | 0.000 | 0.000 | 0.000 |
| industrialDisasters | global | 0 | 0.000 | 0 | 720 | 0.000 | 0.000 | 0.000 |
| intervention | global | 0 | 0.000 | 0 | 24 | 0.000 | 0.000 | 0.000 |
| jettisonImpulse | global | 0 | 0.000 | 0 | 24 | 0.000 | 0.000 | 0.000 |
| kesslerScale | global | 0 | 0.000 | 0 | 24 | 0.000 | 0.000 | 0.821 |
| killcamRecorder | global | 0 | 0.000 | 0 | 0 | 295.536 | 0.000 | 0.000 |
| kineticLeague | global | 0 | 0.000 | 0 | 720 | 0.000 | 0.000 | 0.000 |
| lamplighter | global | 0 | 0.000 | 0 | 24 | 0.000 | 0.000 | 0.000 |
| lineProgression | global | 0 | 0.000 | 0 | 48 | 0.000 | 0.000 | 0.000 |
| livingPoiBehaviors | global | 0 | 0.000 | 0 | 24 | 0.000 | 0.000 | 0.000 |
| lossInvestigation | global | 0 | 0.000 | 0 | 0 | 0.000 | 0.000 | 0.000 |
| lossLedger | global | 0 | 0.000 | 0 | 0 | 0.000 | 0.000 | 0.000 |
| masslineImpactDamage | global | 0 | 0.000 | 0 | 24 | 0.000 | 0.000 | 0.000 |
| masslineImpacts | global | 0 | 0.000 | 0 | 720 | 0.000 | 0.000 | 0.000 |
| masslineTelemetry | global | 0 | 0.000 | 0 | 720 | 0.000 | 0.000 | 0.000 |
| masslineThreats | global | 0 | 0.000 | 0 | 720 | 0.000 | 0.000 | 0.000 |
| masslineThrow | global | 0 | 0.000 | 0 | 720 | 0.000 | 0.000 | 0.000 |
| massSeed | global | 0 | 0.000 | 0 | 720 | 0.000 | 0.000 | 0.000 |
| mercyService | global | 0 | 0.000 | 0 | 720 | 0.000 | 0.000 | 0.000 |
| mines | global | 0 | 0.000 | 0 | 720 | 0.000 | 0.000 | 1.533 |
| mop | global | 0 | 0.000 | 0 | 24 | 0.000 | 0.000 | 0.000 |
| moralMemory | global | 0 | 0.000 | 0 | 24 | 0.000 | 0.000 | 0.163 |
| moralTrapPrompt | global | 0 | 0.000 | 0 | 0 | 0.000 | 0.000 | 0.000 |
| nemesis | global | 0 | 0.000 | 0 | 720 | 0.000 | 0.000 | 0.000 |
| nemesisEncounter | global | 0 | 0.000 | 0 | 720 | 0.000 | 0.000 | 0.000 |
| nemesisSignals | global | 0 | 0.000 | 0 | 0 | 0.000 | 0.000 | 0.000 |
| noFireAdvisory | global | 0 | 0.000 | 0 | 24 | 0.000 | 0.000 | 0.000 |
| orbitalGallery | global | 0 | 0.000 | 0 | 720 | 0.000 | 0.000 | 0.000 |
| palletJack | global | 0 | 0.000 | 0 | 720 | 0.000 | 0.000 | 1.883 |
| pirateRumor | sector | 0 | 0.000 | 0 | 24 | 0.000 | 0.000 | 0.060 |
| planetRuntime | global | 0 | 0.000 | 0 | 720 | 0.000 | 0.000 | 22.153 |
| postEndingReplay | global | 0 | 0.000 | 0 | 0 | 0.000 | 0.000 | 0.000 |
| presentationAdapters | global | 0 | 0.000 | 0 | 0 | 0.000 | 0.000 | 0.000 |
| presentationOrchestrator | global | 0 | 0.000 | 0 | 0 | 0.000 | 0.000 | 0.000 |
| priceForecast | global | 0 | 0.000 | 0 | 0 | 0.000 | 0.000 | 0.000 |
| provenanceLedger | global | 0 | 0.000 | 0 | 0 | 0.000 | 0.000 | 0.000 |
| quill | global | 0 | 0.000 | 0 | 24 | 0.000 | 0.000 | 0.000 |
| receipt | global | 0 | 0.000 | 0 | 24 | 0.000 | 0.000 | 0.632 |
| recoveryEncounter | global | 0 | 0.000 | 0 | 24 | 0.000 | 0.000 | 0.000 |
| redKite | global | 0 | 0.000 | 0 | 720 | 0.000 | 0.000 | 39.510 |
| regionalEcology | global | 0 | 0.000 | 0 | 24 | 0.000 | 0.000 | 0.000 |
| rigWorkshop | global | 0 | 0.000 | 0 | 720 | 0.000 | 0.000 | 0.000 |
| rookBooth | global | 0 | 0.000 | 0 | 24 | 0.000 | 0.000 | 0.383 |
| routeFollower | global | 0 | 0.000 | 0 | 24 | 0.000 | 0.000 | 0.000 |
| ruckus | global | 0 | 0.000 | 0 | 720 | 0.000 | 0.000 | 0.000 |
| runSession | global | 0 | 0.000 | 0 | 0 | 0.000 | 0.000 | 0.000 |
| sableVenn | global | 0 | 0.000 | 0 | 24 | 0.000 | 0.000 | 0.000 |
| salvage | global | 0 | 0.000 | 0 | 24 | 0.000 | 0.000 | 0.015 |
| salvageOutfits | global | 0 | 0.000 | 0 | 120 | 0.000 | 0.000 | 0.013 |
| salvageTender | global | 0 | 0.000 | 0 | 720 | 0.000 | 0.000 | 0.000 |
| save | global | 0 | 0.000 | 0 | 24 | 0.000 | 0.000 | 0.000 |
| scanReveal | global | 0 | 0.000 | 0 | 0 | 0.000 | 0.000 | 0.000 |
| secondRinse | global | 0 | 0.000 | 0 | 120 | 0.000 | 1.800 | 39.819 |
| sectorPostcard | global | 0 | 0.000 | 0 | 0 | 0.000 | 0.000 | 0.000 |
| sectorSim | global | 0 | 0.000 | 0 | 24 | 0.000 | 0.000 | 0.000 |
| securityReadout | global | 0 | 0.000 | 0 | 0 | 0.000 | 0.000 | 0.000 |
| shepherd12 | global | 0 | 0.000 | 0 | 24 | 0.000 | 0.000 | 0.000 |
| shieldPylons | global | 0 | 0.000 | 0 | 720 | 0.000 | 0.000 | 0.000 |
| shipbreakingYard | global | 0 | 0.000 | 0 | 720 | 0.000 | 0.000 | 4.136 |
| shipjack | global | 0 | 0.000 | 0 | 720 | 0.000 | 0.000 | 0.000 |
| ships | global | 0 | 0.000 | 0 | 0 | 0.000 | 0.000 | 0.000 |
| slateColumn | global | 0 | 0.000 | 0 | 24 | 0.000 | 0.000 | 0.000 |
| spawnBudget | global | 0 | 0.000 | 0 | 0 | 0.000 | 0.000 | 0.000 |
| special500CollectiveHours | global | 0 | 0.000 | 0 | 24 | 0.000 | 0.000 | 0.000 |
| special500Confessional | global | 0 | 0.000 | 0 | 0 | 0.000 | 0.000 | 0.000 |
| special500DeathBell | global | 0 | 0.000 | 0 | 0 | 0.000 | 0.000 | 0.000 |
| special500DockLedger | global | 0 | 0.000 | 0 | 0 | 0.000 | 0.000 | 0.000 |
| special500ForgeKaraoke | global | 0 | 0.000 | 0 | 0 | 0.000 | 0.000 | 0.000 |
| special500HullLog | global | 0 | 0.000 | 0 | 0 | 0.000 | 0.000 | 0.000 |
| special500Invoice | global | 0 | 0.000 | 0 | 24 | 0.000 | 0.000 | 0.000 |
| special500PortraitBuoys | global | 0 | 0.000 | 0 | 24 | 0.000 | 0.000 | 2.418 |
| special500Question | global | 0 | 0.000 | 0 | 24 | 0.000 | 0.000 | 0.000 |
| special500ReadEverything | global | 0 | 0.000 | 0 | 0 | 0.000 | 0.000 | 0.000 |
| special500Sommelier | global | 0 | 0.000 | 0 | 0 | 0.000 | 0.000 | 0.000 |
| stationBroadcast | global | 0 | 0.000 | 0 | 0 | 0.000 | 0.000 | 0.000 |
| stationContactLoadBoundary | global | 0 | 0.000 | 0 | 0 | 0.000 | 0.000 | 0.000 |
| stationContacts | global | 0 | 0.000 | 0 | 0 | 0.000 | 0.000 | 0.000 |
| stationServices | global | 0 | 0.000 | 0 | 120 | 0.000 | 0.000 | 0.000 |
| stationSideEventDirector | global | 0 | 0.000 | 0 | 24 | 0.000 | 0.000 | 0.000 |
| stormChase | global | 0 | 0.000 | 0 | 720 | 0.000 | 0.000 | 0.000 |
| stuckTowPrompt | global | 0 | 0.000 | 0 | 0 | 0.000 | 0.000 | 0.000 |
| survivalAnnounce | global | 0 | 0.000 | 0 | 0 | 0.000 | 0.000 | 0.000 |
| survivalArena | global | 0 | 0.000 | 0 | 0 | 81.539 | 0.000 | 0.000 |
| survivalDraft | global | 0 | 0.000 | 0 | 0 | 0.000 | 0.000 | 0.000 |
| survivalResults | global | 0 | 0.000 | 0 | 0 | 0.000 | 0.000 | 0.000 |
| survivalRewards | global | 0 | 0.000 | 0 | 0 | 0.000 | 0.000 | 0.000 |
| survivalRun | global | 0 | 0.000 | 0 | 0 | 32.000 | 0.000 | 0.000 |
| survivalWave | global | 0 | 0.000 | 0 | 0 | 419.675 | 0.000 | 0.000 |
| swarmArena | global | 0 | 0.000 | 0 | 0 | 1602.085 | 0.000 | 0.000 |
| swarmChain | global | 0 | 0.000 | 0 | 0 | 12.000 | 0.000 | 0.000 |
| swarmCourseTwists | global | 0 | 0.000 | 0 | 0 | 0.000 | 0.000 | 0.000 |
| swarmDrops | global | 0 | 0.000 | 0 | 0 | 0.000 | 0.000 | 0.000 |
| swarmElites | global | 0 | 0.000 | 0 | 0 | 488.619 | 0.000 | 0.000 |
| swarmFortify | global | 0 | 0.000 | 0 | 0 | 0.000 | 0.000 | 0.000 |
| swarmJuice | global | 0 | 0.000 | 0 | 0 | 32.000 | 0.000 | 0.000 |
| swarmSupply | global | 0 | 0.000 | 0 | 0 | 0.000 | 0.000 | 0.000 |
| tallyho | global | 0 | 0.000 | 0 | 24 | 0.000 | 0.000 | 0.000 |
| tallyThree | global | 0 | 0.000 | 0 | 24 | 0.000 | 0.000 | 1.008 |
| tare | global | 0 | 0.000 | 0 | 24 | 0.000 | 0.000 | 0.000 |
| tensionDirector | global | 0 | 0.000 | 0 | 24 | 0.000 | 3.317 | 0.000 |
| terrainAnchors | global | 0 | 0.000 | 0 | 24 | 0.000 | 0.000 | 0.000 |
| towjaw | global | 0 | 0.000 | 0 | 720 | 0.000 | 0.000 | 0.000 |
| towlineTable | global | 0 | 0.000 | 0 | 720 | 0.000 | 0.000 | 0.000 |
| uniqueWrecks | global | 0 | 0.000 | 0 | 0 | 0.000 | 0.000 | 0.000 |
| v2Flavor | global | 0 | 0.000 | 0 | 0 | 0.000 | 0.000 | 0.000 |
| varianceAdjustmentBerth | global | 0 | 0.000 | 0 | 0 | 0.000 | 0.000 | 0.000 |
| warrantOfferPrompt | global | 0 | 0.000 | 0 | 0 | 0.000 | 0.000 | 0.000 |
| wexTicket | global | 0 | 0.000 | 0 | 0 | 0.000 | 0.000 | 0.000 |
| wingmen | global | 0 | 0.000 | 0 | 120 | 0.000 | 0.000 | 0.000 |
| wingMorale | global | 0 | 0.000 | 0 | 24 | 0.000 | 0.000 | 0.000 |
| worldClock | global | 0 | 0.000 | 0 | 24 | 0.000 | 0.000 | 0.000 |
| worldPressure | global | 0 | 0.000 | 0 | 24 | 0.000 | 0.000 | 0.000 |
| wreckChoicePrompt | global | 0 | 0.000 | 0 | 0 | 0.000 | 0.000 | 0.000 |
| wreckCourt | global | 0 | 0.000 | 0 | 720 | 0.000 | 0.000 | 0.000 |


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

`src/core/sg02DynamicBodyOwner.js` is excluded as required; physics counts its registered wrapper's collection work, not private native-body or WASM loops. Render/UI/audio are excluded and never rewritten. DOM-guarded owners that perform no Node work have explicit zero rows. The selection rules and exclusions stay identical between before and after runs; new eligible loops in changed owners are also counted.

Catch-up can be recorded through `counter.invoke(id, rule, owner, args, true)`; the same inserted loop visits then increment both total records and catch-up records. Maxima are per system per tick. Counters remain outside simulation state and saves.

## Commands and validation

Run each simulation command under `node scripts/fleet/game-lock.mjs run --`.

`node scripts/sf-sim.mjs run 47a --seed 47 --ticks 7200 --inputs test/47a.inputs.json --hash --work-counters .devshots/pro-sim-dormancy/47a-before-work.json` — exit 0.

`node scripts/bench-sim-fight.mjs --scene=adventure --steps=720 --warm=0 --hash --work-counters=.devshots/pro-sim-dormancy/adventure-before-work.json --out=.devshots/pro-sim-dormancy/adventure-before-bench.json` — exit 0.

`node scripts/bench-sim-fight.mjs --scene=swarm6 --steps=720 --warm=0 --hash --work-counters=.devshots/pro-sim-dormancy/swarm-before-work.json --out=.devshots/pro-sim-dormancy/swarm-before-bench.json` — exit 0.

`node --test test/pro-dormancy-work-counters.test.mjs` — 4 passed: exact control-flow preservation, early-exit collection counts, zero-work medians, nested attribution/catch-up, prohibited-file exclusions.

The initial profiled golden attempt omitted the expected envelope's mandatory repeat count and failed its repeat-count guard; no golden was changed. The complete 20-repeat profiled check with reload at tick 600 then passed (exit 0), retaining master SHA-256 `1abc1d302514cd8c1df1173019efa7911a930ffeb9d47995d17f1aee6635cd2b`.

## Additional routes and empty-sector baseline

The existing `scripts/check-m2b-galaxy-live.mjs` supplies the exact two pure graph functions used by `scripts/profile-dormancy-routes.mjs`. The headless adapter runs the same directed-edge covering walk: **25 sectors, 149 stops and all 74 directed neighbor edges**. It calls the existing world owner's `enterSector` API and steps the full production simulation at 60 Hz. It does not claim public-input travel or graphical acceptance. The measured window contains 720 ticks; the final stop receives the remaining ticks after four ticks per earlier stop. Entity population starts at 144 and finishes at 405.

All 25 authored sectors contain at least one station and field. The empty control therefore declares a synthetic sector with no authored stations, fields, traffic or enemies, retains a real player and the full production registry, and lets owners run normally. It is empty of authored content, not forced to remain empty of live records: the measured window starts with eight entities and finishes with 17 (one ship, ten beacons, four freighters, one payload and one debris record). No populated save or world is cleared to create it.

Both routes pin loaded simulation source to S1 commit `6f0e6c906d0e2931fe38c2d4f5023062c9797555` using the profiler's opt-in source-reference loader. All 2534 captured UTF-8 source-text hashes were checked against that commit. The loader reads committed bytes in memory and does not change the checkout. Excluded body/render/UI modules remain uninstrumented. Route adapter SHA-256 is `329a1ba9f01064089f51ab798ddaf3388458fdf36dadd241210b778e5bfe233c`; the existing galaxy-route source SHA-256 is `3e1258fe3becc538aacae6b64cf1746fbf98debb4f9eb84d6b99bc3aa715b86a`.

| Eligible owner | Multi-sector visits/tick | Its busiest sector | Median/tick in that sector | U |
|---|---:|---|---:|---:|
| asteroidSites | 83.649 | sector_ashfall_reach | 0 | 0 |
| massSignature | 50.610 | sector_eunomia_gulf | 0 | 0 |
| economy | 7.721 | sector_eris_margin | 0 | 0 |
| ambushSignatures | 0.196 | sector_phoebe_echo | 0 | 0 |
| pirateRumor | 0.060 | sector_orcus_shadow | 0 | 0 |
| automation | 0.000 | sector_ashfall_reach | 0 | 0 |
| crafting | 0.000 | sector_ashfall_reach | 0 | 0 |
| fieldDepletion | 0.000 | sector_ashfall_reach | 0 | 0 |

The additional routes leave every eligible owner's busiest-sector median at zero. The multi-sector route's complete eligible work is 102409 of 45866683 visits, an upper bound of **0.2233%** if all eligible work could be removed. The empty fixture's eligible work is 26069 of 1204788 visits (**2.1638%**). These are bounds, not achieved reductions.

Commands, each exit 0:

```sh
node scripts/fleet/game-lock.mjs run -- node scripts/profile-dormancy-routes.mjs --mode=multi --steps=720 --source-ref=6f0e6c906d0e2931fe38c2d4f5023062c9797555 --out=.devshots/pro-sim-dormancy/multi-before-work.json
node scripts/fleet/game-lock.mjs run -- node scripts/profile-dormancy-routes.mjs --mode=empty --steps=720 --source-ref=6f0e6c906d0e2931fe38c2d4f5023062c9797555 --out=.devshots/pro-sim-dormancy/empty-before-work.json
```

Synchronous sector-entry/materialization calls occur between measured fixed ticks and outside registered update invocations. Their work is outside this S1 unit; a zero per-tick catch-up counter must not be presented as zero total entry work. Forty-one preparation ticks precede each route's measured window. The normal browser/Electron route and real frame pacing remain unverified on this VM.

For after measurements, use the same adapter, seed, steps and route without `--source-ref`. Preserve the additional baseline source reference and fixture hashes. `SPACEFACE_SIM_WORK_SOURCE_REF=<commit>` also supports source-pinned runs through the existing opt-in profiler entry points.

Full numeric baseline tables are retained in `docs/SIM_WORK_COUNTERS_BASELINE.json`; additional route totals, owner summaries, busiest-sector medians, population census, commands and source provenance are in `docs/SIM_WORK_COUNTERS_ROUTES_BASELINE.json`. Raw per-tick/site evidence is reproducible with those commands.
