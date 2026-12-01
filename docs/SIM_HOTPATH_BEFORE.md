# Simulation hotpath — before changes

Runtime baseline: `7e6ff3e57efc596f02a633e0ce0fc6079825c501`. Candidate: `c2cd301883fdc01bf36c93df305bcbf72b5b4fe5`. Node: `v24.22.3`.

Environment: linux 6.18.64, x64; 9 logical CPUs, INTEL(R) XEON(R) PLATINUM 8573C. CPUs are shared and noisy.

## Method and boundaries

- Three fixed workloads: Swarm round 20, seed 73311, 3,600 measured ticks; busy Helios Adventure, seed 4242, 720 ticks; 47a seed 47 with test/47a.inputs.json, 7,200 ticks.
- The fight harness uses its existing swarmStartAtRound/requestCrucibleRun path with --scene=swarm20 and --warm=0. Ordinary asynchronous physics/startup preparation precedes the measured window. The separate default benchmark remains round 6 with 900 warm ticks.
- Each scenario alternates master then branch ten times in one serial session. Throughput is the median and IQR of ten run means: summed process.cpuUsage user+system time divided by measured ticks. Per-owner tables use process.hrtime.bigint elapsed intervals; these are elapsed cost attribution, not per-thread CPU counters.
- CPU passes use natural GC. All per-tick p99/max values below come from those CPU passes. Collection-loop probes are disabled in CPU and allocation passes. Deterministic visits come from a separate identical-state pass and are joined by owner ID.
- Visits retain the audited declared-collection scope in SIM_WORK_COUNTERS.md. They are deterministic work counters, not a count of every body traversal or all native work; excluded modules and unsupported collection forms remain outside that scope.
- Allocation passes use signed v8.getHeapStatistics().used_heap_size deltas. Full GC runs before capture and every 64 tick boundaries; minor GC runs at the other boundaries. GC remains outside measured brackets. Flags: --expose-gc --single-threaded --no-allocation-buffer-parking --max-semi-space-size=256 --no-incremental-marking --no-concurrent-marking --no-concurrent-sweeping.
- These are collection-free JavaScript heap-growth estimates, not exact object-allocation counts. Whole-tick raw growth includes fixed measurement getter/clock/dispatch overhead. It is the conservative allocation target denominator. Owner tables separately show raw and empty-bracket-adjusted estimates; residual allocation outside owner brackets is retained. External-memory deltas are net retention, not native/Wasm allocation totals.
- Small-owner bracket-adjusted estimates can be negative because the empty bracket does not perfectly reproduce optimized getter/clock overhead. Those signed estimates are retained as calibration noise, not interpreted as negative allocations. The target always uses raw whole-tick growth.
- Every signed sample is retained; negative deltas and any overlapping GC invalidate allocation evidence. GC entries are drained asynchronously before capture. Typed sample buffers are allocated before measurement. Steady state means measured ordinal ticks 600–3,600 inclusive (3,001 ticks).
- Master runtime source is read from git in memory. Only the existing H1 measurement seams in authoritativeSimStep.js and sim.js come from `6f0e6c906d0e2931fe38c2d4f5023062c9797555`; the same opt-in counter module and measurement harness serve both arms. No extra checkout is created. Source hashes, flags and raw-report hashes are in SIM_HOTPATH_BEFORE.json.

The two arms have identical gameplay source. Their timing difference is calibration noise, not a speed improvement. No performance target is claimed at H2.

### Allocation method validation

The first full-length allocation attempt forced only minor collections at tick boundaries. It was rejected because automatic major collections crossed measured brackets. The retained invalid capture is excluded from every table. Full collections every 64 boundaries then produced valid captures in both arms. A focused test also forces collection inside an owner while allocating enough retained objects to leave a positive net heap delta; the overlap audit still rejects it.

| Rejected capture | GC-crossed measured tick ordinals | GC-crossed owner calls | Negative tick/call deltas |
|---|---|---:|---:|
| swarm20-allocation-master-01 | 894, 2166, 3420 | 3 | 3/3 |

The compact JSON records the rejected capture hash and flags so the rejection can be audited independently.

The first otherwise-valid Swarm master allocation capture preceded measurement-harness hash metadata. It was preserved and repeated after the CPU session with complete provenance, unchanged measurement logic and identical flags. Both raw hashes and steady byte means remain in the compact JSON. The repeated capture supplies the allocation table; no CPU sample was replaced.

## What the baseline identifies

Swarm’s largest measured allocation owners are physics, tacticalAI, fields. Together they account for 71.0% of raw whole-window heap growth. The largest elapsed-cost owners are physics, tacticalAI, fields. These measurements determine the optimization candidates; an owner’s figures include synchronous work it calls.

## Swarm round 20

Seed 73311; 3,600 measured ticks; 267 registered owners; fingerprint `76464842`.

All 120 sampled player states are alive; phases: active. Sampled ships range 6–17; sampled entities range 328–448. Population is sampled every 30 ticks. The scripted pilot retains the existing hull/shield refill used by this benchmark.

### Top 15 by elapsed owner cost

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

### Top 15 by observed owner heap growth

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

## Busy Adventure, Helios

Seed 4242; 720 measured ticks; 267 registered owners; fingerprint `c04d011f`.

All 24 sampled player states are alive; phases: inactive. Sampled ships range 23–27; sampled entities range 145–177. Population is sampled every 30 ticks. The scripted pilot retains the existing hull/shield refill used by this benchmark.

### Top 15 by elapsed owner cost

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

### Top 15 by observed owner heap growth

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

## 47a input replay

Seed 47; 7,200 measured ticks; 14 registered owners; fingerprint `5bb5e69eb90c8e7ba1c69c1e48f0001ac35af274f4ded7cd0aca13227e8649e0`.

### Top 14 by elapsed owner cost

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

### Top 14 by observed owner heap growth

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

## Interleaved CPU medians and IQR

Values are **median / IQR**, milliseconds per tick, across ten run means per arm.

| Scenario | Master process CPU | Branch process CPU | Process CPU reduction | Master elapsed | Branch elapsed |
|---|---:|---:|---:|---:|---:|
| Swarm round 20 | 13.052 / 0.676 | 12.748 / 1.615 | 2.33% | 10.285 / 0.619 | 10.006 / 1.441 |
| Busy Adventure, Helios | 19.536 / 2.525 | 19.170 / 0.723 | 1.87% | 14.400 / 2.216 | 13.917 / 1.171 |
| 47a input replay | 0.631 / 0.039 | 0.634 / 0.026 | -0.53% | 0.470 / 0.039 | 0.471 / 0.020 |

## Allocation per tick

| Scenario/window | Master raw bytes | Branch raw bytes | Reduction | Master adjusted owner sum | Branch adjusted owner sum | Master raw unattributed | Branch raw unattributed |
|---|---:|---:|---:|---:|---:|---:|---:|
| Swarm round 20 / 600–3600 | 2,366,649.2 | 2,366,721.4 | -0.00% | 2,189,102.4 | 2,189,175.3 | 25,179.0 | 25,202.1 |
| Busy Adventure, Helios / all ticks | 2,469,293.9 | 2,469,431.0 | -0.01% | 2,357,407.3 | 2,357,526.5 | 39,554.9 | 39,572.8 |
| 47a input replay / all ticks | 200,635.2 | 200,634.4 | 0.00% | 191,866.2 | 191,865.3 | 3,257.0 | 3,257.1 |

Owner sums/residue are whole-window means; the Swarm target raw column uses the stated steady window. The compact JSON retains every whole-tick raw and residue sample so the steady subset is reproducible.

## Swarm single-tick tails

| Clock | Master p99 median / IQR | Branch p99 median / IQR | Master maximum | Branch maximum |
|---|---:|---:|---:|---:|
| Process CPU (ms) | 41.402 / 4.585 | 39.595 / 8.320 | 327.298 | 429.523 |
| Elapsed (ms) | 25.671 / 5.969 | 21.618 / 11.360 | 697.596 | 395.542 |

p99 is calculated within each natural-GC run and summarized across runs. Maximum is the largest observed single tick across all ten runs in that arm. Individual run summaries remain in the JSON.

## Limits

- No GPU was available. Actual frame delivery and input responsiveness on the owner’s laptop remain unverified.
- The 47a runner has 14 registered owners and uses the curated legacy profile. It is a replay equivalence route, not the full production scene.
- Node heap statistics do not count all native/Wasm allocations. The allocation target is evaluated only against the stated collection-free JavaScript heap-growth method.
- Per-owner elapsed time includes synchronous handlers called by that owner. Whole-tick process CPU also includes uncategorized step work; it remains the primary throughput comparison.

## Reproduction

Run the profile parent under the existing game lock; use a fresh output directory for each after session.

```sh
node scripts/fleet/game-lock.mjs run -- node scripts/profile-sim-hotpath.mjs --baseline-ref=7e6ff3e57efc596f02a633e0ce0fc6079825c501 --candidate-ref=c2cd301883fdc01bf36c93df305bcbf72b5b4fe5 --runs=10 --pass=all --outdir=<output-dir>
node scripts/report-sim-hotpath.mjs --manifest=<output-dir>/manifest-all.json --phase=before --out=docs/SIM_HOTPATH_BEFORE.md
```
