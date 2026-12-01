## Summary.

Reduce fixed-step simulation CPU and allocation costs while preserving exact results, fidelity, population, AI cadence, physics accuracy, and save shape. Base: master `7e6ff3e57efc596f02a633e0ce0fc6079825c501`. Branch: `pro/sim-hotpath`.

- [x] H1: import exactly the two requested deterministic counter commits.
- [x] H2: publish fixed-seed before profiles and top-15 tables.
- [ ] H3: remove steady-state allocation in the measured top allocators.
- [ ] H4: audit spatial consumers and share a grid with exact query order.
- [ ] H5: optimize the three measured most expensive systems, one commit each.
- [ ] H6: preserve the replay hash, Swarm counters/fingerprint, and focused 3,600-tick owned-state equality after every change.
- [ ] H7: publish after profiles, ten interleaved A/B runs per arm/scenario, and acceptance results.

## What the player feels (one paragraph, plain words).

The intended change is a steadier fight with the same enemies thinking, shooting, moving, and colliding on the same ticks. No player-visible improvement is claimed until measured. This machine cannot establish the owner's laptop frame pacing.

## H2 tables (before).

Published baseline: [SIM_HOTPATH_BEFORE.md](https://github.com/coldshalamov/SpaceFace/blob/pro/sim-hotpath/docs/SIM_HOTPATH_BEFORE.md); the adjacent JSON retains source hashes, run summaries, per-tick heap samples, cadence hashes, and rejected-capture provenance.

Ten alternating master/branch runs per scenario. Both H2 arms have identical gameplay source. Owner cost uses `process.hrtime.bigint` elapsed intervals; whole-step throughput uses `process.cpuUsage` user + system. Heap estimates use signed `v8.getHeapStatistics().used_heap_size` differences under documented GC flags, with no collection inside accepted brackets. Work probes run separately. The replay registers only 14 owners, so its tables contain all 14.

### Swarm round 20

Seed 73311; 3,600 measured ticks; 267 registered owners; fingerprint `76464842`.

All 120 sampled player states are alive; phases: active. Sampled ships range 6–17; sampled entities range 328–448. Population is sampled every 30 ticks. The scripted pilot retains the existing hull/shield refill used by this benchmark.

#### Top 15 by elapsed owner cost

| System | Invocations | Visits/tick | Median ms/tick | IQR ms/tick |
|---|---:|---:|---:|---:|
| physics | 3600 | 3,033.383 | 3.632213 | 0.244123 |
| tacticalAI | 3600 | 8,687.083 | 2.717535 | 0.186090 |
| fields | 3600 | 1,625.024 | 0.755386 | 0.058978 |
| flight | 3600 | 239.346 | 0.436204 | 0.023453 |
| weapons | 3600 | 851.069 | 0.410925 | 0.017675 |
| core | 7200 | 1,211.158 | 0.344059 | 0.031203 |
| tetherGameplay | 3600 | 712.513 | 0.197732 | 0.013213 |
| stuntGrammar | 3600 | 788.519 | 0.178116 | 0.003436 |
| swarmArena | 3600 | 2,565.551 | 0.169573 | 0.010173 |
| actions | 3600 | 617.324 | 0.142647 | 0.014513 |
| plants | 3600 | 752.541 | 0.115841 | 0.011697 |
| lineHeads | 3600 | 383.316 | 0.095868 | 0.008120 |
| swarmElites | 3600 | 543.278 | 0.088651 | 0.007938 |
| survivalArena | 3600 | 154.318 | 0.087578 | 0.006600 |
| capitalBossEncounters | 3600 | 51.567 | 0.080542 | 0.004844 |

#### Top 15 by observed owner heap growth

| System | Invocations | Raw bytes/tick | Bracket-adjusted bytes/tick |
|---|---:|---:|---:|
| physics | 3600 | 867,809.8 | 867,385.8 |
| tacticalAI | 3600 | 527,539.3 | 527,115.3 |
| fields | 3600 | 193,685.6 | 193,261.6 |
| stuntGrammar | 3600 | 105,222.5 | 104,798.5 |
| flight | 3600 | 89,506.3 | 89,082.3 |
| tetherGameplay | 3600 | 74,691.6 | 74,267.6 |
| weapons | 3600 | 50,768.1 | 50,344.1 |
| core | 7200 | 48,177.2 | 47,329.2 |
| aiPorts | 3600 | 44,756.3 | 44,332.3 |
| swarmArena | 3600 | 28,912.0 | 28,488.0 |
| survivalArena | 3600 | 27,067.6 | 26,643.6 |
| killReplay | 3600 | 23,363.2 | 22,939.2 |
| actions | 3600 | 16,970.6 | 16,546.6 |
| plants | 3600 | 14,535.0 | 14,111.0 |
| capitalBossEncounters | 3600 | 14,242.9 | 13,818.9 |

Allocation valid: **true**. GC-overlap ticks/invocations: 0/0; negative ticks/invocations: 0/0. Empty-bracket median/IQR: 424/0 bytes.

### Busy Adventure, Helios

Seed 4242; 720 measured ticks; 267 registered owners; fingerprint `c04d011f`.

All 24 sampled player states are alive; phases: inactive. Sampled ships range 23–27; sampled entities range 145–177. Population is sampled every 30 ticks. The scripted pilot retains the existing hull/shield refill used by this benchmark.

#### Top 15 by elapsed owner cost

| System | Invocations | Visits/tick | Median ms/tick | IQR ms/tick |
|---|---:|---:|---:|---:|
| physics | 720 | 1,639.146 | 3.164730 | 0.400361 |
| tacticalAI | 720 | 5,618.358 | 3.017229 | 0.436501 |
| plants | 720 | 696.507 | 0.780056 | 0.099020 |
| flight | 720 | 275.547 | 0.766911 | 0.124945 |
| core | 1440 | 646.531 | 0.469351 | 0.064655 |
| titles | 48 | 2,199.179 | 0.464429 | 0.085108 |
| world | 720 | 248.640 | 0.454397 | 0.083161 |
| weapons | 720 | 570.183 | 0.392844 | 0.067331 |
| tetherGameplay | 720 | 556.690 | 0.283661 | 0.042093 |
| npcJobsRuntime | 120 | 529.811 | 0.256724 | 0.054868 |
| reactiveMatter | 720 | 1,060.492 | 0.239679 | 0.039308 |
| traffic | 120 | 251.888 | 0.198776 | 0.041132 |
| stuntGrammar | 720 | 419.432 | 0.185723 | 0.020391 |
| archiveRedaction | 720 | 793.597 | 0.173595 | 0.041910 |
| vaelLiens | 720 | 544.979 | 0.163508 | 0.042462 |

#### Top 15 by observed owner heap growth

| System | Invocations | Raw bytes/tick | Bracket-adjusted bytes/tick |
|---|---:|---:|---:|
| physics | 720 | 548,375.6 | 547,711.6 |
| tacticalAI | 720 | 536,594.8 | 535,930.8 |
| titles | 48 | 218,909.6 | 218,865.3 |
| flight | 720 | 140,420.8 | 139,756.8 |
| stuntGrammar | 720 | 84,141.6 | 83,477.6 |
| core | 1440 | 68,903.5 | 67,575.5 |
| tetherGameplay | 720 | 60,208.8 | 59,544.8 |
| lawSecurity | 120 | 55,100.2 | 54,989.5 |
| plants | 720 | 54,737.7 | 54,073.7 |
| world | 720 | 49,929.2 | 49,265.2 |
| archiveRedaction | 720 | 40,944.9 | 40,280.9 |
| weapons | 720 | 39,390.6 | 38,726.6 |
| pitbornCull | 720 | 38,633.7 | 37,969.7 |
| npcJobsRuntime | 120 | 34,708.2 | 34,597.6 |
| fields | 720 | 28,421.8 | 27,757.8 |

Allocation valid: **true**. GC-overlap ticks/invocations: 0/0; negative ticks/invocations: 0/0. Empty-bracket median/IQR: 664/0 bytes.

### 47a input replay

Seed 47; 7,200 measured ticks; 14 registered owners; fingerprint `5bb5e69eb90c8e7ba1c69c1e48f0001ac35af274f4ded7cd0aca13227e8649e0`.

#### Top 14 by elapsed owner cost

| System | Invocations | Visits/tick | Median ms/tick | IQR ms/tick |
|---|---:|---:|---:|---:|
| physics | 7200 | 222.065 | 0.323979 | 0.026679 |
| flight | 7200 | 6.134 | 0.039931 | 0.003186 |
| combat | 7200 | 22.025 | 0.031967 | 0.002869 |
| weapons | 7200 | 88.293 | 0.017895 | 0.001495 |
| core | 14400 | 67.945 | 0.016294 | 0.001127 |
| missions | 7200 | 5.267 | 0.009840 | 0.001031 |
| story | 7200 | 2.040 | 0.006146 | 0.000553 |
| scenarioRuntime | 7200 | 12.298 | 0.003976 | 0.000399 |
| actions | 7200 | 4.919 | 0.003605 | 0.000186 |
| economy | 7200 | 3.203 | 0.002579 | 0.000277 |
| cargo | 7200 | 0.000 | 0.001273 | 0.000157 |
| save | 7200 | 0.000 | 0.000727 | 0.000082 |
| presentationAdapters | 0 | 0.000 | 0.000000 | 0.000000 |
| presentationOrchestrator | 0 | 0.000 | 0.000000 | 0.000000 |

#### Top 14 by observed owner heap growth

| System | Invocations | Raw bytes/tick | Bracket-adjusted bytes/tick |
|---|---:|---:|---:|
| physics | 7200 | 148,419.7 | 147,995.7 |
| flight | 7200 | 28,810.1 | 28,386.1 |
| combat | 7200 | 9,767.5 | 9,343.5 |
| weapons | 7200 | 3,063.3 | 2,639.3 |
| core | 14400 | 2,430.5 | 1,582.5 |
| story | 7200 | 1,353.3 | 929.3 |
| missions | 7200 | 1,032.5 | 608.5 |
| scenarioRuntime | 7200 | 1,016.9 | 592.9 |
| economy | 7200 | 883.0 | 459.0 |
| actions | 7200 | 289.9 | -134.1 |
| cargo | 7200 | 174.5 | -249.5 |
| save | 7200 | 137.2 | -286.8 |
| presentationAdapters | 0 | 0.0 | 0.0 |
| presentationOrchestrator | 0 | 0.0 | 0.0 |

Allocation valid: **true**. GC-overlap ticks/invocations: 0/0; negative ticks/invocations: 0/0. Empty-bracket median/IQR: 424/0 bytes.

## Changes (for each: system, technique, equivalence test).

Imported exactly `5257d7068b` and `6f0e6c906d`, with H1 commit prefixes and original provenance retained. No other dormancy changes.

H2 adds opt-in Node profiling and audited report generators. Source-byte identity, per-tick invocation schedules, deterministic outcomes, and GC boundaries are checked. Focused counter/profile tests pass 7/7. The profiler’s 3,600-tick observer comparison is exact. Runtime optimization changes follow these published measurements.

## Allocation per tick (before/after).

| Scenario/window | H2 whole-tick heap growth | After |
|---|---:|---:|
| Swarm round 20, ticks 600–3,600 | 2,366,649.2 bytes/tick | Pending |
| Busy Adventure, 720 ticks | 2,469,293.9 bytes/tick | Pending |
| 47a, 7,200 ticks | 200,635.2 bytes/tick | Pending |

These are collection-free V8 heap-growth estimates, including fixed measurement overhead; native/Wasm allocation is outside this measure. The 80% target will use the pinned H2 denominator. The after report will also include a fresh matched master capture.

## CPU A/B medians (before/after).

H2 calibration, median / IQR in process CPU milliseconds per tick:

| Scenario | Master | Identical-source H1 branch |
|---|---:|---:|
| Swarm round 20 | 13.052 / 0.676 | 12.748 / 1.615 |
| Busy Adventure | 19.536 / 2.525 | 19.170 / 0.723 |
| 47a | 0.631 / 0.039 | 0.634 / 0.026 |

These differences are calibration noise, not optimization gains. H7 will use a fresh ten-pair interleaved session for each scenario. The Swarm target remains at least 35% lower median process CPU per tick.

## p99/max tick (before/after).

Swarm H2 master: process CPU p99 median / IQR **41.402 / 4.585 ms**, maximum **327.298 ms**. Elapsed p99 median / IQR **25.671 / 5.969 ms**, maximum **697.596 ms**. These come from natural-GC CPU runs; the maximum is over all ten runs. The after comparison will use fresh interleaved controls.

## check:sim (master vs branch).

Master and every published simulation checkpoint retain SHA-256 **`1abc1d302514cd8c1df1173019efa7911a930ffeb9d47995d17f1aee6635cd2b`**. Latest H2 `npm run check:sim`: exit 0, twenty repeats and reload at tick 600. No golden has been re-recorded.

## Swarm counters and fingerprint (before/after).

Round-20 master and H1 branch control: **88,747,307 declared record visits**, fingerprint **`76464842`**, exact matching outcome diagnostics over 3,600 ticks. All 120 population samples remain active in round 20 with the player alive. Busy Adventure matches **15,152,157 visits**, fingerprint **`c04d011f`**. The 7,200-tick 47a replay matches **`5bb5e69eb90c8e7ba1c69c1e48f0001ac35af274f4ded7cd0aca13227e8649e0`**.

The separate default round-six benchmark baseline is **`32f7f5dc`**: spawned 900, deaths 859; 363 final physics bodies, including 100 dynamic bodies. Full diagnostic groups are retained for exact after comparisons. Runtime optimizations are pending.

## Not done.

Implementation and measurements are in progress. Failed equivalence candidates and unmet targets will be reported here, including failure output.

## Not verified (real laptop frame pacing: no GPU).

No GPU is available. Actual 30 fps pacing, presentation latency, and laptop performance remain unverified. Shared-CPU single-run timings are not performance evidence.

## Follow-ups.

Run the requested acceptance suite and report unrelated baseline failures without changing them. Validate final behavior and frame pacing on the owner's laptop.
