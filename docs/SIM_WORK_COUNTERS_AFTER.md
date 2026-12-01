# S6 — matched deterministic system work

The busy Adventure route changed from **21,044.662** to **21,044.429 visits per tick**, a **0.0011% reduction**. The requested 40% reduction **does not pass**. Swarm work and state-hash equality **passes**. The observed historical replay maximum is **0 records per owner per tick**; every eligible baseline budget is zero.

These are deterministic work counts. No wall-clock benchmark timing is used as performance evidence.

## Matched routes

| Route | Seed | Ticks | Owners | Before visits | After visits | Before/tick | After/tick | Reduction |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Busy Adventure | 4242 | 720 | 267 | 15,152,157 | 15,151,989 | 21,044.662 | 21,044.429 | 0.0011% |
| Empty Adventure fixture | 4242 | 720 | 267 | 1,204,788 | 1,204,788 | 1,673.317 | 1,673.317 | 0.0000% |
| Multi-sector fixture | 4242 | 720 | 267 | 45,866,683 | 45,866,766 | 63,703.726 | 63,703.842 | -0.0002% |
| Required 47a replay | 47 | 7200 | 14 | 3,126,164 | 3,126,164 | 434.189 | 434.189 | 0.0000% |
| Swarm round 6 | 73311 | 720 | 267 | 11,676,888 | 11,676,888 | 16,217.900 | 16,217.900 | 0.0000% |

A negative reduction means more measured work. The 47a route registers a small legacy owner set; the production rows use all 267 registered owners. Invocation counts are separate from record visits and are retained for every owner in the machine-readable report.

Busy Adventure FNV: `c04d011f` → `c04d011f`. Mean/max entities: 160/177 → 160/177; mean/max ships: 26/27 → 26/27. The JSON retains births, deaths and final population censuses.

## What the counters establish

The original eligible sector/near-player owners account for 75,191 of 15,152,157 busy-sector visits (0.4962%). Even removing all of that work would not reach 40%. Rejected history-dependent conversions retain global scope; their workload stays visible in these totals.

The selected-site rules and route adapter are unchanged. New selected loops in converted owners and the shared authority are counted using those same rules. Closed-form reconstruction visits performed during registered updates are ordinary system work; they are included in the after totals. A helper called by another registered owner is attributed to the calling owner.

**The small busy-sector saving comes from cached filtering.** All 168 original `ambushSignatures` visits are at the old `pendingPlans` traversal (`src/systems/ambushSignatures.js:123:3`): seven records on each of 24 scheduled calls. No old tell-iteration or zone-resolution site was visited, so the measured window contained no produced tell. After conversion, the partition cache built during preparation remains empty and is reused across the same 24 calls. Every new relevant loop is instrumented. The encounter director still visits its pending gameplay queue 84 times in each arm, so this is not loss of that queue. This saving is removed inspection of non-tell-producing pending plans; it is not measured work saved by sleeping a populated remote tell partition. Exact pending-plan shape names were not captured.

The multi-sector route increases `ambushSignatures` work from 141 to 224 visits. Its after breakdown is 105 pending-plan partition visits, 105 implicit-sector inspections, three partition visits, three live-pending visits, three tell visits and five zone-search visits. Rebuilding on repeated entry costs 83 additional visits in this fixture. The JSON retains both arms' exact site attributions.

`fieldDepletion` has zero record visits in every measured production arm. These routes do not populate its persistent depletion-memory workload. Its nonempty 3,600-tick equivalence and real save/reload tests establish the reconstruction behavior; zero workload rows establish no throughput saving.

## Changed production owners

Only owners with a changed total, invocation count, median, maximum or replay maximum appear here. The full 267-owner table follows.

| Owner | Route | Before/tick | After/tick | Delta visits | Invocations before → after |
|---|---|---:|---:|---:|---:|
| ambushSignatures | Busy Adventure | 0.233 | 0.000 | -168 | 24 → 24 |
| ambushSignatures | Multi-sector fixture | 0.196 | 0.311 | +83 | 24 → 24 |

## All production owners: busy, empty and multi-sector

Sorted by S1 busy-sector work. Values are visits per measured tick, rounded here to three decimals; exact totals, invocations, medians and maxima for all four production routes are retained in [the compact JSON](SIM_WORK_COUNTERS_AFTER.json). Scope is the final declaration. Initial scopes remain in the JSON and [S1 report](SIM_WORK_COUNTERS.md).

| Owner | Final scope | Busy before | Busy after | Empty before | Empty after | Multi before | Multi after |
|---|---|---:|---:|---:|---:|---:|---:|
| tacticalAI | entity-tier | 5,618.358 | 5,618.358 | 65.854 | 65.854 | 7,155.678 | 7,155.678 |
| titles | global | 2,199.179 | 2,199.179 | 0.000 | 0.000 | 0.000 | 0.000 |
| physics | global | 1,639.146 | 1,639.146 | 104.001 | 104.001 | 10,919.410 | 10,919.410 |
| reactiveMatter | global | 1,060.492 | 1,060.492 | 26.601 | 26.601 | 17,236.550 | 17,236.550 |
| archiveRedaction | global | 793.597 | 793.597 | 286.954 | 286.954 | 1,284.333 | 1,284.333 |
| countermeasures | global | 781.008 | 781.008 | 1.533 | 1.533 | 378.304 | 378.304 |
| plants | global | 696.507 | 696.507 | 415.579 | 415.579 | 1,404.013 | 1,404.013 |
| core | global | 646.531 | 646.531 | 38.733 | 38.733 | 6,072.085 | 6,072.085 |
| weapons | global | 570.183 | 570.183 | 14.601 | 14.601 | 532.153 | 532.153 |
| tetherGameplay | global | 556.690 | 556.690 | 6.243 | 6.243 | 418.446 | 418.446 |
| vaelLiens | global | 544.979 | 544.979 | 43.967 | 43.967 | 1,047.036 | 1,047.036 |
| npcJobsRuntime | global | 529.811 | 529.811 | 0.228 | 0.228 | 623.421 | 623.421 |
| faction_helix | global | 459.326 | 459.326 | 58.779 | 58.779 | 851.142 | 851.142 |
| stuntGrammar | global | 419.432 | 419.432 | 4.121 | 4.121 | 248.769 | 248.769 |
| killReplay | global | 364.564 | 364.564 | 31.797 | 31.797 | 191.565 | 191.565 |
| faction_meridian | global | 362.251 | 362.251 | 24.283 | 24.283 | 691.444 | 691.444 |
| choirResonance | global | 350.453 | 350.453 | 75.208 | 75.208 | 663.717 | 663.717 |
| flight | global | 275.547 | 275.547 | 9.610 | 9.610 | 182.885 | 182.885 |
| traffic | entity-tier | 251.887 | 251.887 | 0.500 | 0.500 | 950.069 | 950.069 |
| world | global | 248.640 | 248.640 | 27.758 | 27.758 | 5,787.865 | 5,787.865 |
| fields | global | 230.461 | 230.461 | 1.033 | 1.033 | 903.760 | 903.760 |
| vergeCourt | global | 213.944 | 213.944 | 76.354 | 76.354 | 346.144 | 346.144 |
| ruud | global | 163.994 | 163.994 | 13.792 | 13.792 | 306.047 | 306.047 |
| lineHeads | global | 161.003 | 161.003 | 10.792 | 10.792 | 308.146 | 308.146 |
| pitbornCull | global | 157.319 | 157.319 | 57.188 | 57.188 | 255.554 | 255.554 |
| actions | global | 141.251 | 141.251 | 3.415 | 3.415 | 312.840 | 312.840 |
| frontierHomesteads | global | 107.239 | 107.239 | 7.167 | 7.167 | 251.662 | 251.662 |
| environmentalMachinery | global | 106.989 | 106.989 | 8.000 | 8.000 | 156.200 | 156.200 |
| combat | global | 101.918 | 101.918 | 8.568 | 8.568 | 329.593 | 329.593 |
| mining | global | 96.422 | 96.422 | 9.533 | 9.533 | 698.671 | 698.671 |
| lawSecurity | global | 96.076 | 96.076 | 0.967 | 0.967 | 78.544 | 78.544 |
| borrowedSun | global | 89.900 | 89.900 | 14.746 | 14.746 | 172.515 | 172.515 |
| lootShards | global | 87.819 | 87.819 | 3.133 | 3.133 | 202.703 | 202.703 |
| understoryGardens | global | 85.458 | 85.458 | 10.400 | 10.400 | 166.040 | 166.040 |
| fulfillmentRoutes | global | 80.942 | 80.942 | 5.875 | 5.875 | 160.185 | 160.185 |
| tumbleStates | global | 64.719 | 64.719 | 1.067 | 1.067 | 75.426 | 75.426 |
| aiPorts | entity-tier | 55.553 | 55.553 | 1.351 | 1.351 | 99.208 | 99.208 |
| faction_concord | global | 53.639 | 53.639 | 3.600 | 3.600 | 104.071 | 104.071 |
| asteroidSites | global | 49.850 | 49.850 | 4.854 | 4.854 | 83.649 | 83.649 |
| barkDirector | entity-tier | 38.929 | 38.929 | 0.267 | 0.267 | 73.961 | 73.961 |
| impulseCharges | global | 37.318 | 37.318 | 1.000 | 1.000 | 47.661 | 47.661 |
| input | global | 36.004 | 36.004 | 36.000 | 36.000 | 36.000 | 36.000 |
| uniqueLootAbilities | global | 34.000 | 34.000 | 34.000 | 34.000 | 34.000 | 34.000 |
| kineticCatalysts | global | 31.000 | 31.000 | 3.000 | 3.000 | 31.000 | 31.000 |
| economy | global | 27.490 | 27.490 | 29.549 | 29.549 | 7.721 | 7.721 |
| faction_drift | global | 27.025 | 27.025 | 1.971 | 1.971 | 53.307 | 53.307 |
| massSignature | global | 26.858 | 26.858 | 1.804 | 1.804 | 50.610 | 50.610 |
| dockingCorridor | global | 24.000 | 24.000 | 0.000 | 0.000 | 14.497 | 14.497 |
| special500 | global | 23.415 | 23.415 | 18.511 | 18.511 | 28.651 | 28.651 |
| lastShift | global | 21.539 | 21.539 | 1.517 | 1.517 | 39.639 | 39.639 |
| environmentMaterials | global | 20.956 | 20.956 | 0.358 | 0.358 | 31.244 | 31.244 |
| gyreSnare | global | 16.000 | 16.000 | 16.000 | 16.000 | 16.000 | 16.000 |
| vesper | global | 14.547 | 14.547 | 13.792 | 13.792 | 238.886 | 238.886 |
| encounterDirector | global | 13.121 | 13.121 | 2.946 | 2.946 | 24.185 | 24.185 |
| latchNine | global | 12.000 | 12.000 | 0.000 | 0.000 | 13.921 | 13.921 |
| ilexArk | global | 11.276 | 11.276 | 6.181 | 6.181 | 216.304 | 216.304 |
| aiEncounter | global | 9.672 | 9.672 | 0.265 | 0.265 | 12.783 | 12.783 |
| kilnback | global | 8.918 | 8.918 | 2.358 | 2.358 | 198.667 | 198.667 |
| mothlight | global | 8.918 | 8.918 | 2.358 | 2.358 | 198.667 | 198.667 |
| mail | global | 7.461 | 7.461 | 5.153 | 5.153 | 5.742 | 5.742 |
| cloak | global | 7.000 | 7.000 | 0.000 | 0.000 | 7.000 | 7.000 |
| morrow | global | 6.422 | 6.422 | 0.097 | 0.097 | 4.333 | 4.333 |
| collisionConsequences | global | 6.042 | 6.042 | 0.000 | 0.000 | 34.986 | 34.986 |
| bracket | global | 6.033 | 6.033 | 0.000 | 0.000 | 1.306 | 1.306 |
| scissorwake | global | 4.661 | 4.661 | 0.000 | 0.000 | 65.728 | 65.728 |
| factionPresence | global | 4.079 | 4.079 | 0.175 | 0.175 | 4.435 | 4.435 |
| pirateDisengage | global | 4.037 | 4.037 | 1.100 | 1.100 | 74.185 | 74.185 |
| special500Spectacle | global | 3.139 | 3.139 | 0.903 | 0.903 | 0.240 | 0.240 |
| spectrum | global | 3.000 | 3.000 | 0.000 | 0.000 | 72.967 | 72.967 |
| liveCareerLadderBranches | global | 2.733 | 2.733 | 2.733 | 2.733 | 2.733 | 2.733 |
| ravel | global | 2.682 | 2.682 | 0.183 | 0.183 | 5.069 | 5.069 |
| rubric | global | 2.682 | 2.682 | 0.183 | 0.183 | 5.069 | 5.069 |
| solstice | global | 2.682 | 2.682 | 0.183 | 0.183 | 5.069 | 5.069 |
| travelLanes | global | 2.575 | 2.575 | 2.557 | 2.557 | 29.971 | 29.971 |
| masslineSnares | global | 2.331 | 2.331 | 0.000 | 0.000 | 32.864 | 32.864 |
| rockCore | global | 2.331 | 2.331 | 0.000 | 0.000 | 32.864 | 32.864 |
| longBerth | global | 2.253 | 2.253 | 0.158 | 0.158 | 4.165 | 4.165 |
| salvageActions | global | 1.794 | 1.794 | 0.167 | 0.167 | 2.438 | 2.438 |
| pirateParley | global | 1.599 | 1.599 | 0.233 | 0.233 | 7.688 | 7.688 |
| scenarioRuntime | global | 1.438 | 1.438 | 0.200 | 0.200 | 1.515 | 1.515 |
| docket | global | 1.356 | 1.356 | 0.097 | 0.097 | 4.314 | 4.314 |
| bountyHunt | global | 1.306 | 1.306 | 0.100 | 0.100 | 1.460 | 1.460 |
| survivorPod | global | 1.267 | 1.267 | 0.067 | 0.067 | 4.185 | 4.185 |
| volatileExposure | global | 1.265 | 1.265 | 0.067 | 0.067 | 3.710 | 3.710 |
| pirateDisguise | global | 1.253 | 1.253 | 0.096 | 0.096 | 1.507 | 1.507 |
| scanner | global | 1.240 | 1.240 | 0.375 | 0.375 | 8.644 | 8.644 |
| bombs | global | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 |
| surrenderRecovery | global | 0.597 | 0.597 | 0.125 | 0.125 | 8.037 | 8.037 |
| bandRadio | global | 0.467 | 0.467 | 0.433 | 0.433 | 6.875 | 6.875 |
| careerOrigins | global | 0.300 | 0.300 | 0.300 | 0.300 | 0.300 | 0.300 |
| onboarding | global | 0.249 | 0.249 | 0.000 | 0.000 | 0.303 | 0.303 |
| ambushSignatures | sector | 0.233 | 0.000 | 0.000 | 0.000 | 0.196 | 0.311 |
| missions | global | 0.225 | 0.225 | 0.028 | 0.028 | 0.225 | 0.225 |
| difficultyDirector | global | 0.208 | 0.208 | 0.000 | 0.000 | 0.000 | 0.000 |
| aceMemory | global | 0.142 | 0.142 | 0.142 | 0.142 | 0.290 | 0.290 |
| moistureLoss | global | 0.133 | 0.133 | 0.000 | 0.000 | 0.089 | 0.089 |
| story | global | 0.106 | 0.106 | 0.094 | 0.094 | 3.663 | 3.663 |
| careerLadders | global | 0.100 | 0.100 | 0.100 | 0.100 | 0.100 | 0.100 |
| aftermathWrecks | global | 0.067 | 0.067 | 0.000 | 0.000 | 1.758 | 1.758 |
| chronicler | global | 0.037 | 0.037 | 0.000 | 0.000 | 0.453 | 0.453 |
| moralTrap | global | 0.033 | 0.033 | 0.000 | 0.000 | 0.033 | 0.033 |
| counterweightCircuit | global | 0.019 | 0.019 | 0.019 | 0.019 | 6.278 | 6.278 |
| voiceArbiter | global | 0.017 | 0.017 | 0.000 | 0.000 | 22.704 | 22.704 |
| asteroidFormations | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| automation | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| autoTargetAssist | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| beacons | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| bellhop | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.708 | 0.708 |
| borrowedVoice | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| bouncer | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| breakwaterSpur | global | 0.000 | 0.000 | 0.000 | 0.000 | 56.049 | 56.049 |
| buildIdentity | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| bulkHaulTag | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| bulletTime | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| capitalBossEncounters | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| careerContracts | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| cargo | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| cargoConscience | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| causeLedger | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| chainKills | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| cinderglassJob | global | 0.000 | 0.000 | 0.000 | 0.000 | 2.261 | 2.261 |
| claims | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| combatOutcome | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| contractClauses | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| convoyRaid | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| crafting | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| crew | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| cruise | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| custodyConsequences | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| customsPrompt | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| dangerGradient | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| deedRecord | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| derelictExpedition | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| dockDenyBanner | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| drill | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| dyingHull | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| economyContracts | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| emergentPrimitives | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| factions | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| fieldDepletion | sector | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| flybyFocus | global | 0.000 | 0.000 | 1.067 | 1.067 | 31.674 | 31.674 |
| fragileCargo | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| furnaceIntake | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.446 | 0.446 |
| gateControlDirector | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| gateThreeWeir | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.906 | 0.906 |
| gravedigger | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| hazardHints | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| heat | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| heistFacilities | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.849 | 0.849 |
| heroManeuvers | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| historyWear | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| holdfast | global | 0.000 | 0.000 | 0.000 | 0.000 | 2.249 | 2.249 |
| hullBurst | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| impoundPayPrompt | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| industrialDisasters | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| intervention | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| jettisonImpulse | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| kesslerScale | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.821 | 0.821 |
| killcamRecorder | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| kineticLeague | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| lamplighter | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| lineProgression | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| livingPoiBehaviors | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| lossInvestigation | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| lossLedger | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| masslineImpactDamage | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| masslineImpacts | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| masslineTelemetry | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| masslineThreats | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| masslineThrow | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| massSeed | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| mercyService | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| mines | global | 0.000 | 0.000 | 0.000 | 0.000 | 1.533 | 1.533 |
| mop | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| moralMemory | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.163 | 0.163 |
| moralTrapPrompt | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| nemesis | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| nemesisEncounter | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| nemesisSignals | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| noFireAdvisory | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| orbitalGallery | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| palletJack | global | 0.000 | 0.000 | 0.000 | 0.000 | 1.883 | 1.883 |
| pirateRumor | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.060 | 0.060 |
| planetRuntime | global | 0.000 | 0.000 | 0.000 | 0.000 | 22.153 | 22.153 |
| postEndingReplay | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| presentationAdapters | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| presentationOrchestrator | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| priceForecast | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| provenanceLedger | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| quill | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| receipt | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.632 | 0.632 |
| recoveryEncounter | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| redKite | global | 0.000 | 0.000 | 0.000 | 0.000 | 39.510 | 39.510 |
| regionalEcology | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| rigWorkshop | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| rookBooth | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.383 | 0.383 |
| routeFollower | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| ruckus | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| runSession | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| sableVenn | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| salvage | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.015 | 0.015 |
| salvageOutfits | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.013 | 0.013 |
| salvageTender | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| save | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| scanReveal | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| secondRinse | global | 0.000 | 0.000 | 1.800 | 1.800 | 39.819 | 39.819 |
| sectorPostcard | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| sectorSim | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| securityReadout | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| shepherd12 | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| shieldPylons | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| shipbreakingYard | global | 0.000 | 0.000 | 0.000 | 0.000 | 4.136 | 4.136 |
| shipjack | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| ships | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| slateColumn | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| spawnBudget | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| special500CollectiveHours | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| special500Confessional | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| special500DeathBell | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| special500DockLedger | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| special500ForgeKaraoke | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| special500HullLog | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| special500Invoice | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| special500PortraitBuoys | global | 0.000 | 0.000 | 0.000 | 0.000 | 2.418 | 2.418 |
| special500Question | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| special500ReadEverything | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| special500Sommelier | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| stationBroadcast | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| stationContactLoadBoundary | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| stationContacts | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| stationServices | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| stationSideEventDirector | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| stormChase | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| stuckTowPrompt | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| survivalAnnounce | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| survivalArena | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| survivalDraft | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| survivalResults | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| survivalRewards | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| survivalRun | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| survivalWave | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| swarmArena | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| swarmChain | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| swarmCourseTwists | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| swarmDrops | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| swarmElites | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| swarmFortify | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| swarmJuice | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| swarmSupply | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| tallyho | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| tallyThree | global | 0.000 | 0.000 | 0.000 | 0.000 | 1.008 | 1.008 |
| tare | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| tensionDirector | global | 0.000 | 0.000 | 3.317 | 3.317 | 0.000 | 0.000 |
| terrainAnchors | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| towjaw | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| towlineTable | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| uniqueWrecks | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| v2Flavor | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| varianceAdjustmentBerth | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| warrantOfferPrompt | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| wexTicket | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| wingmen | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| wingMorale | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| worldClock | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| worldPressure | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| wreckChoicePrompt | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| wreckCourt | global | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |

## Required 47a replay: every registered owner

The 7,200-tick replay SHA-256 is `5bb5e69eb90c8e7ba1c69c1e48f0001ac35af274f4ded7cd0aca13227e8649e0` → `5bb5e69eb90c8e7ba1c69c1e48f0001ac35af274f4ded7cd0aca13227e8649e0`. This route hash is separate from the acceptance command's 3,600-tick, repeated save/reload golden.

| Owner | Final scope | Before/tick | After/tick | Invocations before | Invocations after |
|---|---|---:|---:|---:|---:|
| physics | global | 222.065 | 222.065 | 7200 | 7200 |
| weapons | global | 88.293 | 88.293 | 7200 | 7200 |
| core | global | 67.945 | 67.945 | 14400 | 14400 |
| combat | global | 22.025 | 22.025 | 7200 | 7200 |
| scenarioRuntime | global | 12.297 | 12.297 | 7200 | 7200 |
| flight | global | 6.134 | 6.134 | 7200 | 7200 |
| missions | global | 5.267 | 5.267 | 7200 | 7200 |
| actions | global | 4.919 | 4.919 | 7200 | 7200 |
| economy | global | 3.203 | 3.203 | 7200 | 7200 |
| story | global | 2.040 | 2.040 | 7200 | 7200 |
| cargo | global | 0.000 | 0.000 | 7200 | 7200 |
| presentationAdapters | global | 0.000 | 0.000 | 0 | 0 |
| presentationOrchestrator | global | 0.000 | 0.000 | 0 | 0 |
| save | global | 0.000 | 0.000 | 7200 | 7200 |

## Replay budgets and sector entry

For each initial candidate, `U = 0.10 × S1 median records per fixed tick in its busiest sector`. The median includes ticks when that owner is not due. Neither the budget nor a zero median is rounded upward. The additional multi-sector baseline also has a zero busiest-sector median for every candidate.

| Owner | Final scope | Busy median | Multi busiest-sector median | U | Largest observed replay/tick |
|---|---|---:|---:|---:|---:|
| asteroidSites | global | 0 | 0 | 0 | 0 |
| economy | global | 0 | 0 | 0 | 0 |
| massSignature | global | 0 | 0 | 0 | 0 |
| ambushSignatures | sector | 0 | 0 | 0 | 0 |
| automation | global | 0 | 0 | 0 | 0 |
| crafting | global | 0 | 0 | 0 | 0 |
| fieldDepletion | sector | 0 | 0 | 0 | 0 |
| pirateRumor | global | 0 | 0 | 0 | 0 |

| Entry fixture | Entries | Sectors | First-tick replay maximum, per owner | First-tick replay maximum, all owners | Initial entities before → after | Final entities before → after |
|---|---:|---:|---:|---:|---:|---:|
| empty | 1 | 1 | 0 | 0 | 8 → 8 | 17 → 17 |
| multi | 149 | 25 | 0 | 0 | 144 → 144 | 405 → 405 |

The JSON retains the entry maxima for all 267 owners, including ordinary visits on the first fixed tick after entry. Direct `world.enterSector` calls occur between measured ticks, so their synchronous materialization work has no S1 owner attribution. **Zero historical replay is not a measurement of zero entry work, a bound on closed-form materialization work, or proof of a hitch-free arrival.** The converted owners use direct reconstruction and do not enqueue positive replay work; the focused S5 tests carry their nonempty-state equivalence evidence.

## Swarm comparison

The matched round-six benchmark retains FNV state hash `f9801135` → `f9801135`. All 267 owners' visits, invocations, medians, ordinary maxima and replay maxima are identical. Total invocations: 39,984 → 39,984.

| Counter group | Before | After | Equal |
|---|---|---|---|
| ticks | `720` | `720` | yes |
| impactDiag | `{"receiptsMaxPerTick":4,"carryMax":0,"carriedTotal":0,"foldedTotal":163,"padFullScans":1,"padAdditions":24}` | `{"receiptsMaxPerTick":4,"carryMax":0,"carriedTotal":0,"foldedTotal":163,"padFullScans":1,"padAdditions":24}` | yes |
| activityDiag | `{"s0":83,"s1":257,"s2":0,"s3":11,"s3Mobile":0,"physicsBodies":336,"setPieceRetains":11942}` | `{"s0":83,"s1":257,"s2":0,"s3":11,"s3Mobile":0,"physicsBodies":336,"setPieceRetains":11942}` | yes |
| aiDiag | `{"sensorFrames":723,"sensorBatches":213,"acceptedManeuvers":6164,"flushedManeuvers":5053,"contactBaseHit":10323,"contactBaseBuild":161,"contactBaseMiss":297,"hazardContactsSkipped":79341}` | `{"sensorFrames":723,"sensorBatches":213,"acceptedManeuvers":6164,"flushedManeuvers":5053,"contactBaseHit":10323,"contactBaseBuild":161,"contactBaseMiss":297,"hazardContactsSkipped":79341}` | yes |
| domainPaths | `[["combat.entities",16,5349702],["fields",574,4774661],["combat.trace",15,1391355],["world.sectors",2,171178],["replay.latestPoseSample",38,156973],["massline2.cloakTracks",35,79958],["masslineAcquisition",164,73022],["heroManeuverReadModel",129,46040],["sectorSim.field",1,24035],["careers",2,19374],["sites.worldById",1,18396],["simTime",775,14942]]` | `[["combat.entities",16,5349702],["fields",574,4774661],["combat.trace",15,1391355],["world.sectors",2,171178],["replay.latestPoseSample",38,156973],["massline2.cloakTracks",35,79958],["masslineAcquisition",164,73022],["heroManeuverReadModel",129,46040],["sectorSim.field",1,24035],["careers",2,19374],["sites.worldById",1,18396],["simTime",775,14942]]` | yes |
| fieldAffected | `76` | `76` | yes |
| fieldCount | `7` | `7` | yes |
| entsMean | `332` | `332` | yes |
| entsMax | `351` | `351` | yes |
| shipsMean | `8` | `8` | yes |
| shipsMax | `12` | `12` | yes |
| deaths | `150` | `150` | yes |
| spawned | `188` | `188` | yes |
| census | `[["station",263],["asteroid",28],["projectile:bullet",21],["ship",12],["wreck",10],["pickup:swarm_floor_pad",6],["prop",5],["debris",5]]` | `[["station",263],["asteroid",28],["projectile:bullet",21],["ship",12],["wreck",10],["pickup:swarm_floor_pad",6],["prop",5],["debris",5]]` | yes |
| run | `{"phase":"active","wave":6,"kind":"survival"}` | `{"phase":"active","wave":6,"kind":"survival"}` | yes |
| simTime | `13.55` | `13.55` | yes |
| physics | `{"bodies":336,"dynamic":73,"sleeping":0,"backend":"rapier-dynamic","ready":true}` | `{"bodies":336,"dynamic":73,"sleeping":0,"backend":"rapier-dynamic","ready":true}` | yes |
| dockingProxyCache | `null` | `null` | yes |

## Commands and provenance

Master baseline: `7e6ff3e57efc596f02a633e0ce0fc6079825c501`. Original counter instrumentation: `5257d7068b6c6f0cbb2a427696aaf9cc568bc8c2`. Empty and multi-sector baseline simulation source was pinned in memory to `6f0e6c906d0e2931fe38c2d4f5023062c9797555` (source tree `004477628eb1f2e852205636e50e51dd6831bb45`). After measurements use `a59877f2059b82d01e5be6c9914d897f8a919c5a` (source tree `2179b678679eda9da7c76ba84f94ac99388c8e23`) without a source-reference override. The shared checkout is never replaced for these measurements.

Captures began with HEAD `a59877f2059b82d01e5be6c9914d897f8a919c5a`. There were no uncommitted runtime source overrides. All 2537 distinct captured source-text hashes were checked against the final source commit and matched. These captures supersede the initial measurements against `72ddab8c68323432bfe5d981c5bca7ffcf580d33`; all five routes were repeated after the final save-serialization correction. Before the final captures, 15 tracked art fixture files were materialized from HEAD to complete the sparse checkout; their exact paths and SHA-256 values are retained in the JSON.

Route adapter SHA-256: `329a1ba9f01064089f51ab798ddaf3388458fdf36dadd241210b778e5bfe233c`. Profiler SHA-256: `9f008cea069e72595596bb771366e12a2b7c281f7bc5e68f2189e549685e4c61`. Both match the baseline bytes. The original before commands and source manifests remain in [S1](SIM_WORK_COUNTERS.md), [baseline rows](SIM_WORK_COUNTERS_BASELINE.json) and [route provenance](SIM_WORK_COUNTERS_ROUTES_BASELINE.json).

All five after commands ran under the existing game lock, one game at a time, with exit code 0:

```sh
node scripts/fleet/game-lock.mjs run -- node scripts/bench-sim-fight.mjs --scene=adventure --steps=720 --warm=0 --hash --work-counters=.devshots/pro-sim-dormancy/adventure-after-work.json --out=.devshots/pro-sim-dormancy/adventure-after-bench.json
```

```sh
node scripts/fleet/game-lock.mjs run -- node scripts/profile-dormancy-routes.mjs --mode=empty --steps=720 --out=.devshots/pro-sim-dormancy/empty-after-work.json
```

```sh
node scripts/fleet/game-lock.mjs run -- node scripts/profile-dormancy-routes.mjs --mode=multi --steps=720 --out=.devshots/pro-sim-dormancy/multi-after-work.json
```

```sh
node scripts/fleet/game-lock.mjs run -- node scripts/sf-sim.mjs run 47a --seed 47 --ticks 7200 --inputs test/47a.inputs.json --hash --work-counters .devshots/pro-sim-dormancy/47a-after-work.json
```

```sh
node scripts/fleet/game-lock.mjs run -- node scripts/bench-sim-fight.mjs --scene=swarm6 --steps=720 --warm=0 --hash --work-counters=.devshots/pro-sim-dormancy/swarm-after-work.json --out=.devshots/pro-sim-dormancy/swarm-after-bench.json
```

The fight benchmark calls `process.exit` after writing its report, so its summary embedded at `workCounters` is the retained evidence; no missing separate counter-file flush is treated as a successful capture. The route adapter and 47a output retain per-tick evidence locally. The JSON records SHA-256 values of all five retained after reports.

## Limits and remaining targets

- The requested 40% busy-sector work reduction remains unmet; the measured reduction is 0.0011%. Scope labels do not erase globally coupled work.
- The private dynamic-body owner and native solver internals are excluded by the requested source boundary; collection visits cannot establish complete CPU cost.
- The empty fixture has no authored sector content, but live owners may create entities. Its before/after population is retained above.
- The multi-sector route exercises the existing world-entry API and route graph. Normal travel input, render readiness and displayed state were not exercised here.
- Real frame pacing, action latency, the reference GPU and total synchronous entry spikes remain unverified on this VM.
