## Summary.

This PR preserves exact deterministic results and reduces specific hot-loop operations, but **the performance objective was not achieved**. Swarm median process CPU is only **0.10% lower**, Adventure is **0.77% higher**, and 47a is **3.19% higher** in the final ten-pair comparisons. The 35% Swarm CPU target is not met; the 80% allocation target is unverified. H4 remains partial.

Base: master `7e6ff3e57efc596f02a633e0ce0fc6079825c501`. Branch: `pro/sim-hotpath`. Final measured candidate: `4039ffd651b0557cda628748ba1ae31f406a0db3`.

- [x] H1: import exactly the two requested deterministic-counter commits.
- [x] H2: publish the fixed-seed before profiles and all top-15 tables.
- [ ] H3: achieve the requested steady-state allocation target.
  - [x] Contact evidence, AI ports, perception and field allocation changes with exact owner-state proofs.
  - [x] Complete the controlled allocation assessment; retain rejected signed samples. The 80% target remains unverified.
- [ ] H4: move every independent search onto one shared query.
  - [x] Share main/projectile coordinate storage and preserve exact ordered publication views.
  - [ ] Distinct witness, law and compact/live/snapshot searches remain; this step is partial.
- [x] H5: change the three measured most expensive systems, one system per commit.
  - [x] Physics: cached ordered membership geometry terms (`11299991`).
  - [x] Tactical AI: retained hazard-gap cache with Float32 readback (`cce60166`).
  - [x] Fields: ordered private scratch indexes and dense traversal (`9a94a653`).
- [x] H6: preserve the replay SHA, Swarm semantic counters/fingerprints, and focused 3,600-tick equality after each runtime change.
- [x] H7: complete all 72 final captures, publish after tables, ten interleaved CPU runs per arm/scenario, and full acceptance findings.

## What the player feels (one paragraph, plain words).

These measurements have not established a smoother fight. The same enemies think, shoot, move and collide on the same ticks, but the final Swarm CPU result is essentially flat and some timing tails are worse. A smooth 30 fps on the owner's laptop remains unverified.

## H2 tables (before).

Published baseline: [SIM_HOTPATH_BEFORE.md](https://github.com/coldshalamov/SpaceFace/blob/pro/sim-hotpath/docs/SIM_HOTPATH_BEFORE.md); the adjacent JSON retains source hashes, run summaries, per-tick heap samples, cadence hashes, and rejected-capture provenance.

Ten alternating master/branch runs per scenario. Both H2 arms have identical gameplay source. Owner cost uses `process.hrtime.bigint` elapsed intervals; whole-step throughput uses `process.cpuUsage` user + system. Heap estimates use signed `v8.getHeapStatistics().used_heap_size` differences under documented GC flags, with no recorded GC overlap or negative raw deltas inside accepted brackets. This is an operational audit of net occupancy, not proof of gross allocated bytes. Work probes run separately. The replay registers only 14 owners, so its tables contain all 14.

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

H2 adds opt-in Node profiling and audited report generators. Pinned-source identity, per-tick invocation schedules, deterministic outcomes, and GC boundaries are checked. Focused counter/profile tests pass 7/7. The profiler’s 3,600-tick observer comparison is exact. Runtime changes cover the two H3 cohorts, the partial H4 grid, and the three separately committed H5 owners:

| System | Technique | Equivalence test |
|---|---|---|
| Physics | Lazy geometry checksum token; live ID and roster fold remain exact | `test/pro-hotpath-physics.test.mjs`: 6/6; 3,600 owned-state/query/event ticks on each of two backends plus coercion and invalidation cases |
| Tactical AI | Lazy eight-slot retained-gap cache from Float32 readback; private epoch invalidates nested use | `test/pro-hotpath-tactical-ai.test.mjs`: 3,600 exact pack-state/effect ticks; eight edge witnesses, including same-owner nested refresh |
| AI ports and perception | Reentrant private capability/options scratch, hoisted callbacks, key-only memory aging | `test/pro-hotpath-aiPorts.test.mjs`, `test/pro-hotpath-perception.test.mjs`: 3,600 ticks each, accessor/reentry/exception paths and retained public results |
| Fields | Retained ordered private membership indexes and dense force traversal; preserve logical membership writes, clear and lifetime semantics | `test/pro-hotpath-fields.test.mjs` and `test/pro-hotpath-fields-index.test.mjs`: 6/6; 3,600 exact owner ticks plus nested clear, rollover and reference-release cases |
| Shared physics grid | One coordinate table and exact pose-span cache; preserve separate accepted memberships and publication phases | `test/pro-hotpath-spatial.test.mjs`: 3,600 grid ticks plus 3,600 custom and 3,600 native physics frames; ordered queries, pickup-spawn boundary, retained results and reused IDs |
| Contact evidence, called by physics/AI/stunt grammar | Direct ordered pair key; key-only journal iteration; hoisted observer delivery with independent payloads | `test/pro-hotpath-stunt.test.mjs`: 3,600 strict owned-state/event/save frames, retained outputs, field variants, clock rollback, ID reuse and pruning limits |

Every published runtime checkpoint passes `check:sim` with the required SHA and the default Swarm benchmark with fingerprint `32f7f5dc` and all compared diagnostic groups unchanged. AI/field allocation commit `b0c6513c` passes all three focused proofs, the required replay SHA, and both default/round-20 Swarm diagnostics. An intermediate controlled allocation capture is rejected: one raw owner sample in unchanged `impulseCharges` is −1,368 bytes despite zero recorded GC overlaps. Its raw data is preserved, no sample was clipped or replaced, and it establishes no allocation target result. Shared-grid commit `12fde62c` also passes the required SHA, default Swarm `32f7f5dc`, and round-20 `76464842`, with all outcome diagnostics unchanged. Its focused fixture reduces repeated cell-coordinate calculations by 50.7%; that is a structural work count, not a timing claim.

### H5 selection after H3/H4

A fresh ten-pair session at runtime `b0c6513c` selects these owners:

| System | Median elapsed ms/tick | IQR ms/tick |
|---|---:|---:|
| physics | 3.488839 | 0.137450 |
| tacticalAI | 2.715802 | 0.116467 |
| fields | 0.747674 | 0.029311 |

This intermediate branch **regresses** whole-step process CPU: master median/IQR **12.333090 / 0.366803 ms/tick**, branch **12.819629 / 0.255626**, or **3.945% more CPU**. Eight of ten adjacent pairs are slower on the branch. Paired branch-minus-master median is +0.698240 ms/tick (IQR 0.563703). All twenty fingerprints remain `76464842`, with exact owner invocation schedules. This result is retained; lower structural work and allocation are not treated as proof of speed. [SIM_HOTPATH_H5_RANKING.md](https://github.com/coldshalamov/SpaceFace/blob/pro/sim-hotpath/docs/SIM_HOTPATH_H5_RANKING.md) retains this selection batch. The final H7 comparison below is essentially flat for Swarm CPU; it does not establish a useful speedup. Tactical-AI commit `cce60166` subsequently passes its focused 3,600-tick proof, the required replay SHA, and both Swarm fingerprints/diagnostic groups. The focused fixture computes 2,324,266 square roots versus 14,615,475 in the reference; this is fixture work evidence only.

Normal-route work is now published in [SIM_HOTPATH_H5_WORK.md](https://github.com/coldshalamov/SpaceFace/blob/pro/sim-hotpath/docs/SIM_HOTPATH_H5_WORK.md): physics geometry multiplications **3,769,415 → 64,995**, with **754,044 body visits** unchanged; AI total hazard-gap square roots **1,626,449 → 348,494**, with **7,006 refreshes** unchanged. Both work arms retain fingerprint `76464842` and all semantic diagnostics. Physics commit `11299991` also passes the required replay SHA and default Swarm gates. Fields commit `9a94a653` retains all **489,280 logical membership writes** while reducing backing-index insertions **489,280 → 1,940** and removing **489,280 map lookups**. Its six focused proofs, replay SHA and both Swarm diagnostic gates pass. These operation counts are separate from CPU and allocation targets.

## Allocation per tick (before/after).

Values below are **signed V8 used-heap deltas**, not cumulative allocation counts. The pinned H2 denominator is unchanged.

| Scenario/window | H2 bytes/tick | After bytes/tick | Assessment |
|---|---:|---:|---|
| Swarm round 20, ticks 600–3,600 | 2,366,649.2 | 2,184,294.5 | **DIAGNOSTIC; 80% target UNVERIFIED** |
| Busy Adventure, 720 ticks | 2,469,293.9 | 2,431,436.4 | Audited proxy: 1.53% lower |
| 47a, 7,200 ticks | 200,635.2 | 200,419.6 | Audited proxy: 0.11% lower |

The fresh Swarm master control contains a **−520-byte** `impulseCharges` invocation at measured ordinal **1,612**, state tick **1,705**, invocation index **89,482**, with zero recorded GC overlap. The unchanged audit rejects it. The branch's aggregate is arithmetically 7.71% below H2, but that is **diagnostic only**; the required paired audit did not pass. No clipping or retry was used. The earlier −1,368-byte H3 sample remains rejected and preserved.

V8 can update net occupancy outside recorded GC intervals, so positive audited samples also do not prove gross bytes allocated. Native/Wasm allocation is outside this measure. [SIM_HOTPATH_AFTER.md](https://github.com/coldshalamov/SpaceFace/blob/pro/sim-hotpath/docs/SIM_HOTPATH_AFTER.md) documents the exact GC flags, bracket calibration, source audit, invalid windows and version-matched interpretation. Zero-garbage steady state was not reached.

## CPU A/B medians (before/after).

Final session: **ten master runs and ten branch runs per scenario**, alternating master/branch in one serial parent. Natural GC; no overlapping game/test workload. Values are **median / IQR in process CPU milliseconds per tick**.

| Scenario | Fresh master | Branch | Median change |
|---|---:|---:|---:|
| Swarm round 20 | 12.270 / 0.336 | 12.259 / 0.545 | 0.10% lower |
| Busy Adventure | 16.831 / 0.516 | 16.961 / 0.164 | 0.77% higher |
| 47a replay | 0.632 / 0.038 | 0.652 / 0.040 | 3.19% higher |

The **35% Swarm reduction target is NOT MET**. Its 0.10% observed difference is small relative to run-to-run spread and does not establish a meaningful gain. The branch is faster in 6/10 Swarm pairs, and slower in 6/10 Adventure and 47a pairs. The complete per-run values, after owner tables and source/cadence checks are in [SIM_HOTPATH_AFTER.md](https://github.com/coldshalamov/SpaceFace/blob/pro/sim-hotpath/docs/SIM_HOTPATH_AFTER.md) and its JSON.

H2's identical-source timing session remains calibration evidence; it is not reused as the final timing control.

## p99/max tick (before/after).

Swarm values use the same final natural-GC interleaved session. p99 is computed within each run, then summarized across ten runs; maximum is the single largest observed tick across all ten runs in the arm.

| Metric, milliseconds | Fresh master | Branch |
|---|---:|---:|
| Process CPU p99, median / IQR | 37.733 / 4.434 | 36.501 / 5.699 |
| Process CPU maximum | 152.033 | 158.362 |
| Elapsed p99, median / IQR | 19.502 / 0.844 | 19.668 / 0.972 |
| Elapsed maximum | 87.661 | 134.277 |

The requested **process-CPU p99 comparison passes**, but elapsed p99 and both maxima worsen. These results do not establish improved frame pacing.

## check:sim (master vs branch).

Master and every published simulation checkpoint retain SHA-256 **`1abc1d302514cd8c1df1173019efa7911a930ffeb9d47995d17f1aee6635cd2b`**. Final runtime `npm run check:sim`: exit 0, twenty repeats and reload at tick 600. No golden has been re-recorded.

### Acceptance results

[SIM_HOTPATH_ACCEPTANCE.md](https://github.com/coldshalamov/SpaceFace/blob/pro/sim-hotpath/docs/SIM_HOTPATH_ACCEPTANCE.md) and its JSON preserve full evidence, failure messages, source audits and exact master comparisons (`4039ffd6`).

| Gate | Result |
|---|---|
| `npm ci` | Exit 0; 648 packages; package and lock unchanged |
| `npm run check:sim` | Exit 0; required SHA above |
| `npm run check:sim:long` | Exit 0 |
| Swarm causality, `--waves=3 --seconds=30` | Exit 0 |
| Source imports and syntax | Both exit 0; omitted tracked inputs restored byte-for-byte before the import rerun |
| All hotpath tests | **24/24 pass**, across ten files |
| Required existing-test selection | **684 files attempted**, plus ten hotpath files: **577 passed files, 114 existing files with 179 failure events exactly reproduced on master, three Chromium launch blockers** |

The full selected suite is not green. The original interrupted browser attempt, its continuation, fixture restoration, master reproduction, and repaired-input candidate reruns are preserved separately. No candidate-only failure or unresolved comparison remains; no unrelated test was fixed.

## Swarm counters and fingerprint (before/after).

All captured semantic outcome groups are exact. The default benchmark uses its unchanged round-six route, 3,600 measured ticks and 900 warm ticks; scenario (a) uses round 20, 3,600 measured ticks and no warm ticks.

| Counter | Before | After |
|---|---:|---:|
| Default fight: Fingerprint | 32f7f5dc | 32f7f5dc |
| Default fight: Spawned / deaths | 900 / 859 | 900 / 859 |
| Default fight: Physics bodies / dynamic | 363 / 100 | 363 / 100 |
| Default fight: Field affected / count | 110 / 15 | 110 / 15 |
| Default fight: AI sensor frames / batches | 15352 / 3823 | 15352 / 3823 |
| Default fight: Accepted / flushed maneuvers | 76652 / 52401 | 76652 / 52401 |
| Default fight: Contact-base hit / build / miss | 309085 / 1205 / 4017 | 309085 / 1205 / 4017 |
| Default fight: Hazard contacts skipped | 2006935 | 2006935 |
| Default fight: Impacts folded / carried | 52483 / 0 | 52483 / 0 |
| Default fight: Maximum receipts / carry | 39 / 0 | 39 / 0 |
| Default fight: Pad full scans / additions | 1 / 167 | 1 / 167 |
| Default fight: Activity S0 / S1 / S2 / S3 / mobile S3 | 113 / 255 / 0 / 24 / 0 | 113 / 255 / 0 / 24 / 0 |
| Default fight: Set-piece retains | 72733 | 72733 |
| Round 20: Fingerprint | 76464842 | 76464842 |
| Round 20: Spawned / deaths | 1011 / 895 | 1011 / 895 |
| Round 20: Physics bodies / dynamic | 407 / 143 | 407 / 143 |
| Round 20: Field affected / count | 105 / 1 | 105 / 1 |
| Round 20: AI sensor frames / batches | 7733 / 2744 | 7733 / 2744 |
| Round 20: Accepted / flushed maneuvers | 45876 / 45876 | 45876 / 45876 |
| Round 20: Contact-base hit / build / miss | 224380 / 1176 / 3549 | 224380 / 1176 / 3549 |
| Round 20: Hazard contacts skipped | 901109 | 901109 |
| Round 20: Impacts folded / carried | 106973 / 0 | 106973 / 0 |
| Round 20: Maximum receipts / carry | 97 / 0 | 97 / 0 |
| Round 20: Pad full scans / additions | 1 / 158 | 1 / 158 |
| Round 20: Activity S0 / S1 / S2 / S3 / mobile S3 | 124 / 287 / 0 / 30 / 0 | 124 / 287 / 0 / 30 / 0 |
| Round 20: Set-piece retains | 63404 | 63404 |

Full census, domain-path diagnostics, simulation time and every compared outcome field are retained in [SIM_HOTPATH_ACCEPTANCE.json](https://github.com/coldshalamov/SpaceFace/blob/pro/sim-hotpath/docs/SIM_HOTPATH_ACCEPTANCE.json). The six fresh H7 work captures also match the original H2 full outcome objects. All 72 final captures preserve their matched deterministic outcomes and owner invocation schedules.

H1 syntax-probe totals are a separate metric:

| Scenario | H2/master declared visits | Final branch declared visits | State fingerprint |
|---|---:|---:|---|
| Swarm round 20 | 88,747,307 | 89,035,549 | `76464842` |
| Busy Adventure | 15,152,157 | 15,134,919 | `c04d011f` |
| 47a replay | 3,126,164 | 3,126,164 | `5bb5e69eb90c8e7ba1c69c1e48f0001ac35af274f4ded7cd0aca13227e8649e0` |

Those visit deltas mix changed probe coverage and newly explicit maintenance work. They do not mean different logical body work: two hoisted AI callbacks leave inline-probe scope; dense field loops leave the former loop shape; explicit field-slot clearing adds 489,070 visits; cached-gap loops add newly visible indexed visits. Normal-route physics body visits, AI refreshes, and field logical membership writes remain exact, with separate operation counters in [SIM_HOTPATH_H5_WORK.md](https://github.com/coldshalamov/SpaceFace/blob/pro/sim-hotpath/docs/SIM_HOTPATH_H5_WORK.md).

## Not done.

- **35% lower Swarm median CPU:** not met; the final comparison is essentially flat.
- **80% fewer steady-state allocated bytes / zero-garbage steady state:** not established. The fresh Swarm control fails the unchanged heap audit, and the signed diagnostic difference is only 7.71% against H2.
- **One shared spatial query for every independent consumer:** partial. Main/projectile storage is shared, while distinct witness, law, compact-world and other live/snapshot queries remain. Their publication phases, membership and order constraints are documented in [SIM_HOTPATH_SPATIAL.md](https://github.com/coldshalamov/SpaceFace/blob/pro/sim-hotpath/docs/SIM_HOTPATH_SPATIAL.md). A blanket current-pose grid or ID sort would change existing results.
- A packed point-defense view was not implemented: both required fight routes call that query zero times, so maintaining a new view would add work.
- The full selected acceptance suite remains non-green: 114 existing files have 179 exactly reproduced master failure events; three browser files are environment-blocked. No unrelated failure or expected value was changed.

No runtime equivalence failure occurred, and no golden was re-recorded. The earlier H3/H4 CPU regression and both rejected heap captures remain in the evidence. Specific operation reductions have not produced a useful end-to-end CPU gain.

## Not verified (real laptop frame pacing: no GPU).

No GPU was available. Actual fixed 30 fps, worker delivery timing, presentation latency and input responsiveness on the owner's laptop remain unverified. Three browser tests could not execute their assertions because Chromium was unavailable. Shared-CPU single-run timings and acceptance-log durations are not performance evidence.

## Follow-ups.

Profile the remaining dominant work at function level, especially the protected native-body boundary and externally retained output allocations, before adding more caching. A broader shared-query design needs explicit phase and ordering contracts for the remaining consumers. Measure real worker and frame delivery on the owner's laptop at the requested fixed cadence; these VM results do not establish a smooth-play claim.
