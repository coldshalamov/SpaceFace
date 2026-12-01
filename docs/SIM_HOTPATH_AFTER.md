# Simulation hotpath — after changes

This session establishes **no meaningful Swarm CPU gain**: the median is **0.10% lower**, against the requested 35%. Adventure and 47a process-CPU medians are **0.77% and 3.19% higher**. The Swarm allocation target is **UNVERIFIED** because the fresh master heap capture fails the unchanged audit. Swarm process-CPU p99 is lower, while elapsed p99 and both observed maximum tick costs are higher. These results do not establish smoother frame delivery on the owner’s laptop.

Runtime baseline: `7e6ff3e57efc596f02a633e0ce0fc6079825c501`. Candidate: `4039ffd651b0557cda628748ba1ae31f406a0db3`. Node: `v24.22.3`.

Environment: linux 6.18.64, x64; 9 logical CPUs, INTEL(R) XEON(R) PLATINUM 8573C. CPUs are shared and noisy.

## Method and boundaries

- Three fixed workloads: Swarm round 20, seed 73311, 3,600 measured ticks; busy Helios Adventure, seed 4242, 720 ticks; 47a seed 47 with test/47a.inputs.json, 7,200 ticks.
- The fight harness uses its existing swarmStartAtRound/requestCrucibleRun path with --scene=swarm20 and --warm=0. Ordinary asynchronous physics/startup preparation precedes the measured window. The separate default benchmark remains round 6 with 900 warm ticks.
- Each scenario alternates master then branch ten times in one serial session. Throughput is the median and IQR of ten run means: summed process.cpuUsage user+system time divided by measured ticks. Per-owner tables use process.hrtime.bigint elapsed intervals; these are elapsed cost attribution, not per-thread CPU counters.
- CPU passes use natural GC. All per-tick p99/max values below come from those CPU passes. Collection-loop probes are disabled in CPU and allocation passes. Deterministic visits come from a separate identical-state pass and are joined by owner ID.
- Visits retain the audited declared-collection scope in SIM_WORK_COUNTERS.md. They are deterministic work counters, not a count of every body traversal or all native work; excluded modules and unsupported collection forms remain outside that scope.
- H1 visit deltas also depend on syntax-probe coverage: two hoisted AI callbacks lose inline callback probes, the fields dense for(;;) loops still visit the same bodies outside the former loop shape, and the AI cached-gap loop can add newly visible indexed visits. These changes are not interpreted as removed logical scans. Explicit operation and body-visit evidence is recorded in SIM_HOTPATH_H5_WORK.md.
- Allocation passes use signed v8.getHeapStatistics().used_heap_size deltas. Full GC is requested before capture and every 64 tick boundaries; minor GC is requested at the other boundaries. Recorded overlaps still invalidate a capture. Flags: --expose-gc --single-threaded --no-allocation-buffer-parking --max-semi-space-size=256 --no-incremental-marking --no-concurrent-marking --no-concurrent-sweeping.
- The statistic measures net used-heap occupancy. Delayed lazy-sweep accounting can reduce it outside a recorded perf_hooks GC interval; positive brackets can also contain such accounting. A positive delta with no recorded overlap is therefore not guaranteed gross allocated bytes or collection-free growth. The requested threshold is evaluated only as this used-heap proxy when both arms pass the unchanged operational audit.
- Raw whole-tick deltas include measurement getter/clock/dispatch overhead. Owner tables separately show raw and empty-bracket-adjusted signed deltas, and the unassigned whole-tick residue is retained. External-memory deltas measure net retention and do not establish native/Wasm allocation totals.
- Small-owner bracket-adjusted values can be negative because empty-bracket calibration does not exactly reproduce owner overhead. This is distinct from a negative raw sample, which invalidates the operational audit. No signed value is clipped or replaced.
- Negative raw deltas and any recorded GC overlap still invalidate a capture. Opt-in invalid captures appear only as DIAGNOSTIC heap tables and cannot satisfy an allocation proxy target, even when their aggregate whole-tick delta is positive. GC entries are drained asynchronously before capture. Typed sample buffers are allocated before measurement. Steady state means measured ordinal ticks 600–3,600 inclusive (3,001 ticks).
- Master runtime source is read from git in memory. Only the existing H1 measurement seams in authoritativeSimStep.js and sim.js come from `6f0e6c906d0e2931fe38c2d4f5023062c9797555`; the same opt-in counter module and measurement harness serve both arms. No extra checkout is created. Source hashes, flags and raw-report hashes are in SIM_HOTPATH_AFTER.json.

Performance comparisons below use the fresh interleaved master/branch session in this report. The earlier H2 timing session is not reused as the timing control.

### Used-heap interpretation and version-matched sources

Node v24.22.3 documents [used_heap_size as current occupancy](https://nodejs.org/download/release/v24.22.3/docs/api/v8.html#v8getheapstatistics); its [V8 binding reads SizeOfObjects after freeing main-thread linear allocation areas](https://github.com/nodejs/node/blob/v24.22.3/deps/v8/src/api/api.cc#L10331-L10348). The allocation path can perform [lazy sweeping outside a GC call](https://github.com/nodejs/node/blob/v24.22.3/deps/v8/src/heap/main-allocator.cc#L778-L807), and [post-sweep accounting can decrease allocated bytes](https://github.com/nodejs/node/blob/v24.22.3/deps/v8/src/heap/paged-spaces.cc#L198-L216). Node's [GC interval reporting is tied to prologue/epilogue callbacks](https://github.com/nodejs/node/blob/v24.22.3/src/node_perf.cc#L151-L226).

This source audit supports a limitation of the proxy: reclamation/accounting need not be confined to an observed GC interval, and a positive net sample does not rule it out. It does not establish the cause of any particular negative sample. The current child probe, GC flags and validity rule are unchanged; no supported cheap complete-sweep barrier was established.

### Interpretation erratum for H2

The original H2 denominator and file hash are preserved in the target table and JSON. H2's collection-free heap-growth wording was too strong: these are signed net used-heap occupancy estimates under the stated operational audit. The earlier H3 impulseCharges sample of −1,368 bytes at measured ordinal 2,062 (state tick 2,155; invocation index 114,472) remains rejected despite having no recorded GC overlap. The source mechanism above is not a cause attribution for that sample. Positive captures retain the same interpretation limitation.

### Allocation method validation

These retained historical captures failed the unchanged GC/sign audit and remain rejected. Their hashes, flags and failure counts are preserved; no retry, clipping or accounting-cause inference is performed by this report. A focused test separately forces collection inside an owner while leaving a positive net heap delta and verifies that overlap still rejects the capture.

| Rejected capture | GC-crossed measured tick ordinals | GC-crossed owner calls | Negative tick/call deltas |
|---|---|---:|---:|
| swarm20-allocation-branch-01 |  | 0 | 0/1 |

The compact JSON records the rejected capture hash and flags so the rejection can be audited independently.

## Swarm round 20

Seed 73311; 3,600 measured ticks; 267 registered owners; fingerprint `76464842`.

All 120 sampled player states are alive; phases: active. Sampled ships range 6–17; sampled entities range 328–448. Population is sampled every 30 ticks. The scripted pilot retains the existing hull/shield refill used by this benchmark.

### Top 15 by elapsed owner cost

| System | Invocations | Visits/tick | Median ms/tick | IQR ms/tick |
|---|---:|---:|---:|---:|
| physics | 3600 | 3,033.383 | 3.331534 | 0.098178 |
| tacticalAI | 3600 | 8,767.208 | 2.606240 | 0.119735 |
| fields | 3600 | 1,624.966 | 0.714004 | 0.021755 |
| weapons | 3600 | 851.069 | 0.406625 | 0.011733 |
| flight | 3600 | 239.346 | 0.404499 | 0.006926 |
| core | 7200 | 1,211.158 | 0.312492 | 0.020506 |
| tetherGameplay | 3600 | 712.513 | 0.187800 | 0.006204 |
| stuntGrammar | 3600 | 788.519 | 0.155742 | 0.016640 |
| swarmArena | 3600 | 2,565.551 | 0.155330 | 0.010680 |
| actions | 3600 | 617.324 | 0.130083 | 0.003262 |
| plants | 3600 | 752.541 | 0.105451 | 0.004827 |
| lineHeads | 3600 | 383.316 | 0.086521 | 0.006405 |
| survivalArena | 3600 | 154.318 | 0.082119 | 0.001883 |
| input | 3600 | 33.001 | 0.076706 | 0.002050 |
| swarmElites | 3600 | 543.278 | 0.076511 | 0.006425 |

### Top 15 by signed owner used-heap delta — DIAGNOSTIC

| System | Invocations | Signed raw heap Δ bytes/tick | Bracket-adjusted Δ bytes/tick |
|---|---:|---:|---:|
| physics | 3600 | 821,785.1 | 821,361.1 |
| tacticalAI | 3600 | 492,034.4 | 491,610.4 |
| fields | 3600 | 159,745.6 | 159,321.6 |
| flight | 3600 | 89,553.1 | 89,129.1 |
| tetherGameplay | 3600 | 74,702.7 | 74,278.7 |
| stuntGrammar | 3600 | 60,173.1 | 59,749.1 |
| weapons | 3600 | 50,754.5 | 50,330.5 |
| core | 7200 | 48,191.9 | 47,343.9 |
| aiPorts | 3600 | 44,748.6 | 44,324.6 |
| swarmArena | 3600 | 28,960.9 | 28,536.9 |
| survivalArena | 3600 | 27,061.0 | 26,637.0 |
| killReplay | 3600 | 23,349.2 | 22,925.2 |
| actions | 3600 | 17,024.2 | 16,600.2 |
| plants | 3600 | 14,510.1 | 14,086.1 |
| capitalBossEncounters | 3600 | 14,224.1 | 13,800.1 |

Operational heap audit valid for this arm: **true**. GC-overlap ticks/invocations: 0/0; negative ticks/invocations: 0/0. Empty-bracket median/IQR: 424/0 bytes.

**DIAGNOSTIC:** at least one comparison capture failed the unchanged audit. These signed owner totals do not validate an allocation reduction. The JSON retains every invalid owner window with its exact signed delta, owner, measured ordinal and GC-overlap flag.

## Busy Adventure, Helios

Seed 4242; 720 measured ticks; 267 registered owners; fingerprint `c04d011f`.

All 24 sampled player states are alive; phases: inactive. Sampled ships range 23–27; sampled entities range 145–177. Population is sampled every 30 ticks. The scripted pilot retains the existing hull/shield refill used by this benchmark.

### Top 15 by elapsed owner cost

| System | Invocations | Visits/tick | Median ms/tick | IQR ms/tick |
|---|---:|---:|---:|---:|
| physics | 720 | 1,639.146 | 2.597483 | 0.136386 |
| tacticalAI | 720 | 5,594.414 | 2.494259 | 0.125430 |
| flight | 720 | 275.547 | 0.643213 | 0.023718 |
| plants | 720 | 696.507 | 0.642939 | 0.019786 |
| core | 1440 | 646.531 | 0.384135 | 0.018669 |
| world | 720 | 248.640 | 0.373211 | 0.020803 |
| titles | 48 | 2,199.179 | 0.347546 | 0.028038 |
| weapons | 720 | 570.183 | 0.332807 | 0.018849 |
| tetherGameplay | 720 | 556.690 | 0.221153 | 0.003307 |
| npcJobsRuntime | 120 | 529.811 | 0.200843 | 0.011117 |
| reactiveMatter | 720 | 1,060.492 | 0.198707 | 0.007126 |
| traffic | 120 | 251.888 | 0.167605 | 0.014372 |
| stuntGrammar | 720 | 419.432 | 0.145627 | 0.006007 |
| combat | 720 | 101.918 | 0.141201 | 0.004852 |
| fields | 720 | 230.464 | 0.135374 | 0.008450 |

### Top 15 by signed owner used-heap delta

| System | Invocations | Signed raw heap Δ bytes/tick | Bracket-adjusted Δ bytes/tick |
|---|---:|---:|---:|
| physics | 720 | 567,034.4 | 566,370.4 |
| tacticalAI | 720 | 518,243.3 | 517,579.3 |
| titles | 48 | 218,899.3 | 218,855.0 |
| flight | 720 | 140,395.5 | 139,731.5 |
| core | 1440 | 68,978.8 | 67,650.8 |
| tetherGameplay | 720 | 60,220.7 | 59,556.7 |
| lawSecurity | 120 | 55,061.9 | 54,951.2 |
| plants | 720 | 54,684.6 | 54,020.6 |
| world | 720 | 49,883.3 | 49,219.3 |
| stuntGrammar | 720 | 46,142.6 | 45,478.6 |
| archiveRedaction | 720 | 40,792.5 | 40,128.5 |
| weapons | 720 | 39,454.5 | 38,790.5 |
| pitbornCull | 720 | 38,607.0 | 37,943.0 |
| npcJobsRuntime | 120 | 34,697.7 | 34,587.1 |
| fields | 720 | 28,112.7 | 27,448.7 |

Operational heap audit valid for this arm: **true**. GC-overlap ticks/invocations: 0/0; negative ticks/invocations: 0/0. Empty-bracket median/IQR: 664/0 bytes.

## 47a input replay

Seed 47; 7,200 measured ticks; 14 registered owners; fingerprint `5bb5e69eb90c8e7ba1c69c1e48f0001ac35af274f4ded7cd0aca13227e8649e0`.

### Top 14 by elapsed owner cost

| System | Invocations | Visits/tick | Median ms/tick | IQR ms/tick |
|---|---:|---:|---:|---:|
| physics | 7200 | 222.065 | 0.338972 | 0.024776 |
| flight | 7200 | 6.134 | 0.042537 | 0.003540 |
| combat | 7200 | 22.025 | 0.033488 | 0.003395 |
| weapons | 7200 | 88.293 | 0.018538 | 0.001262 |
| core | 14400 | 67.945 | 0.016790 | 0.001045 |
| missions | 7200 | 5.267 | 0.010255 | 0.000584 |
| story | 7200 | 2.040 | 0.006231 | 0.000584 |
| scenarioRuntime | 7200 | 12.298 | 0.004142 | 0.000331 |
| actions | 7200 | 4.919 | 0.003633 | 0.000356 |
| economy | 7200 | 3.203 | 0.002823 | 0.000992 |
| cargo | 7200 | 0.000 | 0.001296 | 0.000169 |
| save | 7200 | 0.000 | 0.000712 | 0.000078 |
| presentationAdapters | 0 | 0.000 | 0.000000 | 0.000000 |
| presentationOrchestrator | 0 | 0.000 | 0.000000 | 0.000000 |

### Top 14 by signed owner used-heap delta

| System | Invocations | Signed raw heap Δ bytes/tick | Bracket-adjusted Δ bytes/tick |
|---|---:|---:|---:|
| physics | 7200 | 148,203.5 | 147,779.5 |
| flight | 7200 | 28,810.4 | 28,386.4 |
| combat | 7200 | 9,766.2 | 9,342.2 |
| weapons | 7200 | 3,064.7 | 2,640.7 |
| core | 14400 | 2,428.6 | 1,580.6 |
| story | 7200 | 1,354.3 | 930.3 |
| missions | 7200 | 1,032.5 | 608.5 |
| scenarioRuntime | 7200 | 1,018.5 | 594.5 |
| economy | 7200 | 883.1 | 459.1 |
| actions | 7200 | 288.3 | -135.7 |
| cargo | 7200 | 174.5 | -249.5 |
| save | 7200 | 137.2 | -286.8 |
| presentationAdapters | 0 | 0.0 | 0.0 |
| presentationOrchestrator | 0 | 0.0 | 0.0 |

Operational heap audit valid for this arm: **true**. GC-overlap ticks/invocations: 0/0; negative ticks/invocations: 0/0. Empty-bracket median/IQR: 424/0 bytes.

## Interleaved CPU medians and IQR

Values are **median / IQR**, milliseconds per tick, across ten run means per arm.

| Scenario | Master process CPU | Branch process CPU | Process CPU reduction | Master elapsed | Branch elapsed |
|---|---:|---:|---:|---:|---:|
| Swarm round 20 | 12.270 / 0.336 | 12.259 / 0.545 | 0.10% | 9.484 / 0.328 | 9.629 / 0.390 |
| Busy Adventure, Helios | 16.831 / 0.516 | 16.961 / 0.164 | -0.77% | 11.882 / 0.461 | 11.872 / 0.532 |
| 47a input replay | 0.632 / 0.038 | 0.652 / 0.040 | -3.19% | 0.471 / 0.032 | 0.494 / 0.038 |

## Used-heap proxy per tick

All byte values below are signed net-occupancy deltas. A DIAGNOSTIC row retains rejected measurements for inspection; its aggregate sign cannot override an invalid owner or tick window.

| Scenario/window | Audit master/branch | Master raw Δ bytes | Branch raw Δ bytes | Valid proxy reduction | Master adjusted owner sum | Branch adjusted owner sum | Master raw residue | Branch raw residue |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| Swarm round 20 / 600–3600 **DIAGNOSTIC** | INVALID / valid | 2,366,170.8 | 2,184,294.5 | UNVERIFIED | 2,188,555.9 | 2,028,521.8 | 25,166.3 | 25,273.1 |
| Busy Adventure, Helios / all ticks | valid / valid | 2,470,069.4 | 2,431,436.4 | 1.56% | 2,358,168.9 | 2,319,529.8 | 39,568.8 | 39,574.9 |
| 47a input replay / all ticks | valid / valid | 200,635.2 | 200,419.6 | 0.11% | 191,866.2 | 191,649.9 | 3,257.0 | 3,257.7 |

Owner sums/residue are whole-window means; the Swarm target raw column uses the stated steady window. The compact JSON retains every whole-tick raw and residue sample so the steady subset is reproducible.

### Requested used-heap proxy target against the pinned H2 capture

The 80% proxy threshold retains the exact original H2 denominator in SIM_HOTPATH_BEFORE.json (SHA-256 `b5427faab567d88f6bda3788d0b49698312e2f234b990a652a98a5256bfd5fd8`). The baseline numbers and file are not rewritten. Both fresh arms must pass the unchanged operational audit before this comparison is eligible; positive aggregate deltas cannot validate a rejected capture.

| Scenario/window | H2 raw heap Δ bytes/tick | After signed heap Δ bytes/tick | Valid H2-to-after proxy reduction |
|---|---:|---:|---:|
| Swarm round 20 / 600–3600 **DIAGNOSTIC** | 2,366,649.2 | 2,184,294.5 | UNVERIFIED |
| Busy Adventure, Helios / all ticks | 2,469,293.9 | 2,431,436.4 | 1.53% |
| 47a input replay / all ticks | 200,635.2 | 200,419.6 | 0.11% |

## Swarm single-tick tails

| Clock | Master p99 median / IQR | Branch p99 median / IQR | Master maximum | Branch maximum |
|---|---:|---:|---:|---:|
| Process CPU (ms) | 37.733 / 4.434 | 36.501 / 5.699 | 152.033 | 158.362 |
| Elapsed (ms) | 19.502 / 0.844 | 19.668 / 0.972 | 87.661 | 134.277 |

p99 is calculated within each natural-GC run and summarized across runs. Maximum is the largest observed single tick across all ten runs in that arm. Individual run summaries remain in the JSON.

## Targets

- Swarm process CPU reduction ≥35%: **NOT MET** (0.10%).
- Swarm steady requested used-heap proxy reduction ≥80%: **UNVERIFIED** (a required capture failed the operational audit). This evaluates the stated V8-delta proxy, not a guarantee of gross bytes allocated.
- Natural-GC Swarm process-CPU p99 lower: **PASS**.
- State fingerprints and captured benchmark outcome counters: identical in all matched arms. H1 syntax-probe visit counts are reported separately and are not evidence of removed logical scans when callback/loop coverage changes.

## Limits

- No GPU was available. Actual frame delivery and input responsiveness on the owner’s laptop remain unverified.
- The 47a runner has 14 registered owners and uses the curated legacy profile. It is a replay equivalence route, not the full production scene.
- Node heap statistics report net occupancy, omit some native/Wasm allocations, and can reflect delayed accounting outside recorded GC intervals. Positive audited captures remain estimates; invalid captures cannot establish the requested proxy threshold.
- Per-owner elapsed time includes synchronous handlers called by that owner. Whole-tick process CPU also includes uncategorized step work; it remains the primary throughput comparison.

## Reproduction

Run the profile parent under the existing game lock; use a fresh output directory for each after session.

```sh
node scripts/fleet/game-lock.mjs run -- node scripts/profile-sim-hotpath.mjs --baseline-ref=7e6ff3e57efc596f02a633e0ce0fc6079825c501 --candidate-ref=4039ffd651b0557cda628748ba1ae31f406a0db3 --runs=10 --pass=all --capture-order=pass --keep-invalid-allocation --outdir=<output-dir>
node scripts/report-sim-hotpath.mjs --manifest=<output-dir>/manifest-all.json --phase=after --before=docs/SIM_HOTPATH_BEFORE.json --include-invalid-heap-diagnostics --out=docs/SIM_HOTPATH_AFTER.md
```

## Supplemental audit and interpretation

This section and the leading outcome paragraph supplement the generated report. The core tables, numerical fields, target formulas, child probes, GC flags and validity rules above are unchanged. The JSON records the generated-core hashes and retains the exact audit receipts.

### Final session and equivalence

The final parent exited 0 after **72 captures: six work, six heap and 60 CPU captures**. Each CPU scenario retained ten alternating master/branch pairs. The published candidate replay also exited 0 with SHA256 `1abc1d302514cd8c1df1173019efa7911a930ffeb9d47995d17f1aee6635cd2b`. All six fresh work outcome objects, including full benchmark diagnostic groups, and every owner invocation schedule agree with original H2 master. Source/probe/harness checks cover all 72 captures.

The offline source audit checked **2,555 unique Git blobs (47,821,356 bytes)** across the four recorded inventories. Source hashes cover UTF-8-decoded loader text. One unchanged file, `src/features/breakwaterSpur/freight.js`, contains pre-existing invalid UTF-8 bytes; both arms use the same Git blob and the same decoded source hash. The raw-byte and decoded-text hashes are retained separately. No encoding normalization was written to the repository.

| Receipt | SHA256 |
|---|---|
| `after-work-before-equivalence.json` | `275f4fffd670bb82bcd5b779e6091fde4c21be84459cf2cd5a1cacf8e0ed555c` |
| `h6-published-check-sim.json` | `d4f370b443251ea773c997e6c680b368cbc03f10ae89eee14b21244f19f2759a` |
| `h7-final-session.json` | `f6bd3aa17409ca23f02b1c1a7fecd2a70d6db314feefa683dc678c31ab0f1b77` |
| `h7-source-blob-audit.json` | `65dd53c1853568b1d04acee588d53d74bfcd5b2a697858a45f6d1df8efea7b4c` |
| `h7-independent-audit.json` | `cf829728136a0e49320180969fa002b11a7eb3d4c5284965d07512a07fccb965` |

The independent audit recomputed process-CPU run means, quantiles and tick tails from the raw samples, checked all raw/result records, and independently checked the six signed heap captures and GC intervals. It found zero mismatches. Its report-snapshot hash predates attachment of this receipt; the generated numerical core is unchanged.

The [H6 acceptance report](SIM_HOTPATH_ACCEPTANCE.md) records all 694 selected files attempted, 24 focused tests passing, 179 failure events in 114 existing files reproduced on master, and three unavailable-browser blockers. It retains the interrupted first process and repaired-input reproductions; the selected suite is not green.

The [H4 spatial audit](SIM_HOTPATH_SPATIAL.md) remains explicitly partial: physics main/projectile views share coordinate storage while retaining distinct accepted membership and publication phases. The other independent domains listed there have not all moved onto one index. Exact deterministic work receipts for the H5 owners remain in [the H5 work report](SIM_HOTPATH_H5_WORK.md).

### Rejected fresh heap window

The fresh Swarm master capture has a signed **−520-byte** owner delta in `impulseCharges`, invocation index **89,482**, measured ordinal **1,612**, state tick **1,705**, with **no recorded GC overlap**. Its positive whole-tick or whole-window totals do not override that rejection. The branch steady signed delta is **2,184,294.539 bytes/tick**; the unchanged H2 denominator is **2,366,649.200 bytes/tick**. These remain diagnostic numbers and do not validate the 80% target. The earlier rejected H3 window is preserved separately above; no negative sample was clipped or retried.

### Paired CPU diagnostics

Each difference subtracts the immediately preceding master run mean from the branch run mean; positive means more process CPU. These paired summaries are diagnostics from the same ten pairs, with the existing quantile formula. The requested target continues to use the arm medians shown above.

| Scenario | Paired branch−master median / IQR, ms/tick | Branch slower / faster pairs |
|---|---:|---:|
| swarm20 | -0.124860 / 0.666932 | 4 / 6 |
| adventure | 0.145608 / 1.090237 | 6 / 4 |
| 47a | 0.006987 / 0.086681 | 6 / 4 |

### Earlier H3/H4 checkpoint: separate session

The [intermediate H5 selection report](SIM_HOTPATH_H5_RANKING.md) retains the earlier candidate `b0c6513cd027832813975ad14e2837ccce1be6de`. Its Swarm process-CPU median / IQR was **12.333090 / 0.366803 ms/tick** on master and **12.819629 / 0.255626 ms/tick** after H3/H4; the branch was slower in **8/10 pairs**. That regression is preserved as its own checkpoint. Those runs are not pooled with H7, and differences between sessions do not establish the contribution of any individual later change.
